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

/** Replaces the parts of a message that vary between occurrences of one bug. */
export function canonicalMessage(message) {
  return String(message ?? "")
    .replace(/^Uncaught\s+/, "")
    .replace(/^(?:\w*Error:\s+)?/, "")
    // V8's, Safari's and Firefox's null access errors, the same for any
    // property or expression. The quoted part can hold parentheses (Safari
    // quotes the whole expression), so it runs to the last quote.
    .replace(/Cannot read propert(?:y|ies) of (undefined|null)(?: \(reading '.*'\))?/g, "Cannot read properties of $1")
    .replace(/(undefined|null) is not an object \(evaluating '.*'\)/g, "Cannot read properties of $1")
    .replace(/can't access property .*, .* is (undefined|null)$/g, "Cannot read properties of $1")
    .replace(/\bhttps?:\/\/\S+/g, "<url>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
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
    .replace(/[?#].*$/, "");
  const m = /([^/]+)\/(?:src|dist)\/(.+)$/.exec(path);
  const rel = m ? `${m[1]}/src/${m[2]}` : path.replace(/^\/+/, "");
  return rel.replace(/\.(?:[cm]?js|[cm]?ts|jsx|tsx)$/, "");
}

/** Drops what isn't part of a function's name: V8's `async `, `new `, `[as x]`. */
export function normalizeFn(fn) {
  const name = String(fn ?? "")
    .replace(/^(?:async|new)\s+/, "")
    .replace(/\s*\[as [^\]]+\]$/, "")
    .trim();
  return isRealName(name) ? name : "";
}

// Not a name: V8's "<anonymous>" and "Object.<anonymous>", Faro's "?", and
// the source map index's "Outer › <anonymous>".
function isRealName(fn) {
  return fn !== "" && fn !== "?" && fn !== "anonymous" && !fn.endsWith("<anonymous>");
}

// "    at fn (file:line:col)", "    at file:line:col", "    at async fn (...)"
const V8_FRAME = /^\s*at (?:(.+?) \()?(.*?)(?::(\d+))?(?::(\d+))?\)?$/;

/** Frames from a Node (V8) stack, top first. */
export function parseV8Stack(stack) {
  if (!stack) return [];
  const frames = [];
  for (const line of String(stack).split("\n")) {
    if (!/^\s*at /.test(line)) continue;
    const m = V8_FRAME.exec(line);
    if (!m) continue;
    frames.push({
      fn: (m[1] ?? "").trim(),
      file: (m[2] ?? "").trim(),
      ...(m[3] ? { line: Number(m[3]) } : {}),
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
