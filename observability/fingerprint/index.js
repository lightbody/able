// Error fingerprints: the same bug gets the same short id, across requests,
// users, browsers and deploys, so the health check can count errors by it
// and find a bug's issue with one search.
//
// Plain JavaScript with its types in index.d.ts, so Node, the frontend's
// Pages Function (Cloudflare's runtime) and the tests all use this one file
// with no build step.
//
// DON'T CHANGE WHAT GOES INTO A FINGERPRINT. Apps keep their bugs' issues
// by fingerprint: a change here makes every known bug look new, in every
// app that pulls it in. test/golden.test.js holds fixed values, and has to
// keep passing unchanged.
//
// EVERY STEP TAKES TIME IN PROPORTION TO ITS INPUT. Anyone can send the
// telemetry proxy a message or a stack, so a regular expression that
// backtracks lets them burn its CPU time. Where one would, this uses string
// searches instead. test/linear-time.test.js times each on long inputs.
//
// The layers follow Grafana's for browser errors:
// https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/frontend-observability/configure/error-fingerprinting/
//
// 1. given:    the error names its own group (a `fingerprint` property).
// 2. stack:    the top in-app frame has a real function name: the in-app
//              frames, top 10, as file and function. The message is left out.
// 3. files:    in-app frames, but the top one has no name: their files in
//              order, plus the canonical message.
// 4. type:     no in-app frames: the type and the canonical message.
//    unmapped: a browser frame from the app's own bundle that couldn't be
//              mapped back to the source: layer 4's inputs, marked, so a
//              mapping gap never poses as a new bug in a stack-based group.

const MAX_FRAMES = 10;

/** FNV-1a, 64-bit, as 16 hex characters. Synchronous, and the same everywhere. */
function hash(input) {
  let h = 0xcbf29ce484222325n;
  const bytes = new TextEncoder().encode(input);
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

// What `.` in a regular expression doesn't match.
const LINE_BREAK = /([\n\r\u2028\u2029])/;

/**
 * V8's, Safari's and Firefox's null access errors, the same for any property
 * or expression:
 *
 *   Cannot read properties of undefined (reading '…')
 *   undefined is not an object (evaluating '…')
 *   can't access property …, … is undefined      (at the message's end)
 */
function foldNullAccess(message) {
  const lines = message.split(LINE_BREAK).map((line) => foldQuoted(foldQuoted(line, V8_NULL_ACCESS), SAFARI_NULL_ACCESS));
  lines.push(foldFirefoxNullAccess(lines.pop()));
  return lines.join("");
}

// Each up to its opening quote. V8's older messages have no quoted part.
const V8_NULL_ACCESS = /Cannot read propert(?:y|ies) of (undefined|null)( \(reading ')?/g;
const SAFARI_NULL_ACCESS = /(undefined|null) is not an object( \(evaluating ')/g;

/**
 * Folds each match of `start` in one line. The quoted part can hold quotes
 * and parentheses (Safari quotes the whole expression), so it runs to the
 * line's last `')`.
 */
function foldQuoted(line, start) {
  const close = line.lastIndexOf("')");
  let out = "";
  let from = 0;
  for (const m of line.matchAll(start)) {
    const end = m.index + m[0].length;
    const quoted = m[2] !== undefined && end <= close;
    // Safari's message is only folded with its quoted part.
    if (!quoted && start === SAFARI_NULL_ACCESS) continue;
    if (m.index < from) continue; // inside a quoted part already folded
    out += `${line.slice(from, m.index)}Cannot read properties of ${m[1]}`;
    from = quoted ? close + 2 : end - (m[2]?.length ?? 0);
  }
  return out + line.slice(from);
}

function foldFirefoxNullAccess(line) {
  const start = "can't access property ";
  const at = line.indexOf(start);
  const end = / is (undefined|null)$/.exec(line);
  if (at < 0 || !end) return line;
  const comma = line.indexOf(", ", at + start.length);
  if (comma < 0 || comma + 2 > end.index) return line;
  return `${line.slice(0, at)}Cannot read properties of ${end[1]}`;
}

/** Replaces the parts of a message that vary between occurrences of one bug. */
export function canonicalMessage(message) {
  const text = String(message ?? "")
    .replace(/^Uncaught\s+/, "")
    .replace(/^(?:\w*Error:\s+)?/, "");
  return foldNullAccess(text)
    .replace(/\bhttps?:\/\/\S+/g, "<url>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    // Matches each whole run of an address's characters, whether or not a
    // domain follows, so no run is read again from its second character.
    .replace(/[\w.+-]+(@[\w-]+\.[\w.-]+)?/g, (run, domain) => (domain ? "<email>" : run))
    .replace(/\d{4}-\d{2}-\d{2}[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?/g, "<timestamp>")
    .replace(/(?:\/[\w.-]+){2,}/g, "<path>")
    .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "<value>")
    .replace(/\b[0-9a-f]{8,}\b/gi, "<hex>")
    .replace(/\d{4,}/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** A frame that isn't the app's own code. */
export function isLibraryFrame(frame) {
  const file = frame.file ?? "";
  return (
    frame.library === true ||
    file === "" ||
    file === "native" ||
    file === "<anonymous>" ||
    file.includes("node_modules/") ||
    file.startsWith("node:")
  );
}

/**
 * Repo-relative, without extension, with `dist/` read as `src/`:
 * `/app/api/dist/routes/items.js` and `api/src/routes/items.ts`
 * are both `api/src/routes/items`.
 */
export function normalizeFile(file) {
  const path = String(file ?? "")
    .replace(/^file:\/\//, "")
    .split(/[?#]/, 1)[0];
  // Starts at a whole folder name, so none is read again from its second
  // character.
  const m = /(?:^|\/)([^/]+)\/(?:src|dist)\/(?=[^])/.exec(path);
  const rel = m ? `${m[1]}/src/${path.slice(m.index + m[0].length)}` : path.replace(/^\/+/, "");
  return rel.replace(/\.(?:[cm]?js|[cm]?ts|jsx|tsx)$/, "");
}

/** Drops what isn't part of a function's name: V8's `async `, `new `, `[as x]`. */
export function normalizeFn(fn) {
  const name = withoutAlias(String(fn ?? "").replace(/^(?:async|new)\s+/, "")).trim();
  return isRealName(name) ? name : "";
}

/** Without V8's `[as x]` at the end. */
function withoutAlias(name) {
  if (!name.endsWith("]")) return name;
  const start = name.indexOf("[as ", name.lastIndexOf("]", name.length - 2) + 1);
  const empty = start + "[as ".length === name.length - 1;
  return start < 0 || empty ? name : name.slice(0, start);
}

// Not a name: V8's "<anonymous>" and "Object.<anonymous>", Faro's "?", and
// the source map index's "Outer › <anonymous>".
function isRealName(fn) {
  return fn !== "" && fn !== "?" && fn !== "anonymous" && !fn.endsWith("<anonymous>");
}

// The end of a frame's place: ":line:col)", each part optional.
const V8_POSITION = /(?::(\d+))?(?::\d+)?\)?$/;

/**
 * Frames from a Node (V8) stack, top first: "    at fn (file:line:col)",
 * "    at file:line:col" or "    at async fn (...)".
 */
export function parseV8Stack(stack) {
  if (!stack) return [];
  const frames = [];
  for (const line of String(stack).split("\n")) {
    const text = line.trimStart();
    if (!text.startsWith("at ") || LINE_BREAK.test(text)) continue;
    const rest = text.slice("at ".length);
    const paren = rest.indexOf(" (", 1);
    const place = paren < 0 ? rest : rest.slice(paren + 2);
    const position = V8_POSITION.exec(place);
    frames.push({
      fn: paren < 0 ? "" : rest.slice(0, paren).trim(),
      file: place.slice(0, position.index).trim(),
      ...(position[1] ? { line: Number(position[1]) } : {}),
    });
  }
  return frames;
}

/**
 * The fingerprint of one error, from its type, message and frames (top
 * first). `given` wins when it's a non-empty string; `unmapped` marks a
 * browser stack that couldn't be mapped.
 */
export function fingerprint({ type, message, frames = [], given, unmapped = false }) {
  if (typeof given === "string" && given.trim() !== "") {
    return { fingerprint: given.trim().slice(0, 128), layer: "given" };
  }
  const t = String(type || "Error");
  const msg = canonicalMessage(message);
  if (unmapped) return { fingerprint: hash(`unmapped\n${t}\n${msg}`), layer: "unmapped" };

  const inApp = frames
    .filter((f) => !isLibraryFrame(f))
    .slice(0, MAX_FRAMES)
    .map((f) => ({ file: normalizeFile(f.file), fn: normalizeFn(f.fn) }));
  if (inApp.length === 0) return { fingerprint: hash(`type\n${t}\n${msg}`), layer: "type" };

  if (inApp[0].fn !== "") {
    const key = inApp.map((f) => `${f.file}:${f.fn}`).join("\n");
    return { fingerprint: hash(`stack\n${key}`), layer: "stack" };
  }
  const files = inApp.map((f) => f.file).join("\n");
  return { fingerprint: hash(`files\n${files}\n${msg}`), layer: "files" };
}

/** The fingerprint of an error thrown in Node: its own stack, type and message. */
export function errorFingerprint(err) {
  const e = err instanceof Error ? err : new Error(String(err));
  return fingerprint({
    type: e.name,
    message: e.message,
    frames: parseV8Stack(e.stack),
    given: e.fingerprint,
  });
}

/**
 * Looks up a bundle position (1-based line, 1-based column, as browsers
 * print them) in a chunk's source map index
 * (observability/fingerprint/build-index.mjs). Returns the original file,
 * function and line, or null when the position isn't covered.
 */
export function lookupFrame(index, line, column) {
  const rows = index.rows;
  const col = column - 1;
  let lo = 0;
  let hi = rows.length - 1;
  let hit = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [l, c] = rows[mid];
    if (l < line || (l === line && c <= col)) {
      hit = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (hit < 0 || rows[hit][0] !== line || rows[hit][2] < 0) return null;
  const [, , file, name, origLine] = rows[hit];
  const path = index.files[file];
  return {
    file: path,
    fn: name < 0 ? "" : index.names[name],
    ...(origLine > 0 ? { line: origLine } : {}),
    ...(path.startsWith("node_modules/") ? { library: true } : {}),
  };
}
