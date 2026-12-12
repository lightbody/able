// The telemetry proxy's work on one Faro payload, apart from the request
// itself (frontend/functions/telemetry/collect.ts is the Pages Function that
// calls it). For each exception, it:
//
// 1. maps each frame from the app's own minified chunks back to the source,
//    with that chunk's index (build-index.mjs),
// 2. computes the fingerprint from the mapped frames,
// 3. replaces the frames with the mapped ones, keeping the raw stack in the
//    exception's context as `raw_stack`,
// 4. adds `error_fingerprint` and `error_fingerprint_layer` to its context
//    (on the Loki line: `context_error_fingerprint`), and sets Faro's own
//    `fingerprint` field to it, which Grafana's Frontend Observability groups
//    errors by,
// 5. adds a span to the payload's traces: status ERROR, OpenTelemetry's
//    `exception` event and `error.fingerprint`, in the exception's own trace
//    when Faro sent one, so the trace shows the error too.

import { fingerprint, lookupFrame } from "./index.js";

const MAX_RAW_STACK = 4000;
const SPAN_KIND_INTERNAL = 1;
const STATUS_ERROR = 2;

function frameText(f) {
  const where = [f.filename, f.lineno, f.colno].filter((x) => x != null && x !== "").join(":");
  return f.function && f.function !== "?" ? `at ${f.function} (${where})` : `at ${where}`;
}

function stackText(type, message, frames) {
  return [`${type}: ${message}`, ...frames.map((f) => `    ${frameText(f)}`)].join("\n");
}

function randomHex(bytes) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function attr(key, value) {
  return { key, value: { stringValue: String(value) } };
}

function timeNanos(timestamp) {
  const ms = Date.parse(timestamp);
  return `${BigInt(Number.isNaN(ms) ? Date.now() : ms) * 1_000_000n}`;
}

/** The resource Faro's own traces carry, from the payload's meta. */
function resourceOf(meta) {
  const app = meta?.app ?? {};
  const attrs = [];
  if (app.name) attrs.push(attr("service.name", app.name));
  if (app.namespace) attrs.push(attr("service.namespace", app.namespace));
  if (app.version) attrs.push(attr("service.version", app.version));
  if (app.environment) {
    attrs.push(attr("deployment.environment.name", app.environment));
    attrs.push(attr("deployment.environment", app.environment));
  }
  attrs.push(attr("telemetry.distro.name", "faro-web-sdk"));
  return { attributes: attrs };
}

/** The span that marks the error in its trace. */
function exceptionSpan(ex, meta, fp, stacktrace) {
  const time = timeNanos(ex.timestamp);
  const fpAttrs = [attr("error.fingerprint", fp.fingerprint), attr("error.fingerprint.layer", fp.layer)];
  const attributes = [...fpAttrs];
  if (meta?.session?.id) attributes.push(attr("session.id", meta.session.id));
  if (meta?.user?.id) attributes.push(attr("user.id", meta.user.id));
  if (meta?.page?.url) attributes.push(attr("url.full", meta.page.url));
  return {
    traceId: ex.trace?.trace_id || randomHex(16),
    spanId: randomHex(8),
    ...(ex.trace?.span_id ? { parentSpanId: ex.trace.span_id } : {}),
    name: "exception",
    kind: SPAN_KIND_INTERNAL,
    startTimeUnixNano: time,
    endTimeUnixNano: time,
    attributes,
    events: [
      {
        name: "exception",
        timeUnixNano: time,
        attributes: [
          attr("exception.type", ex.type || "Error"),
          attr("exception.message", ex.value ?? ""),
          attr("exception.stacktrace", stacktrace),
          attr("error.fingerprint", fp.fingerprint),
        ],
      },
    ],
    status: { code: STATUS_ERROR, message: String(ex.value ?? "") },
  };
}

/**
 * Maps one exception's frames. `origin` is the frontend's own origin;
 * `loadIndex(path)` resolves to a chunk's index, or null if there's none.
 */
async function mapFrames(frames, origin, loadIndex) {
  let unmapped = false;
  const out = [];
  for (const f of frames) {
    let url;
    try {
      url = new URL(f.filename);
    } catch {
      url = null;
    }
    const ours = url && url.origin === origin && url.pathname.endsWith(".js");
    if (!ours) {
      // Another origin (an extension, another site's script): not the app's code.
      out.push({ shown: f, frame: { file: f.filename, fn: f.function, library: true } });
      continue;
    }
    const index = await loadIndex(url.pathname);
    const mapped = index && f.lineno != null ? lookupFrame(index, f.lineno, f.colno ?? 1) : null;
    if (!index) unmapped = true;
    if (!mapped) {
      out.push({ shown: f, frame: { file: url.pathname, fn: f.function, library: !!index } });
      continue;
    }
    out.push({
      shown: {
        filename: mapped.file,
        // A library's minified names mean nothing to a reader.
        ...(mapped.library ? {} : { function: mapped.fn || "<anonymous>" }),
        ...(mapped.line ? { lineno: mapped.line } : {}),
      },
      frame: mapped,
    });
  }
  return { unmapped, frames: out };
}

// The stored stack shows a run of frames inside one library (React calls
// itself a dozen times between the app's frames) as one line. Only what's
// shown: the fingerprint has every frame.
function collapseLibraryRuns(frames) {
  const shown = [];
  let previous = null;
  for (const f of frames) {
    if (!(f.frame.library && previous?.frame.library && previous.shown.filename === f.shown.filename)) {
      shown.push(f.shown);
    }
    previous = f;
  }
  return shown;
}

/**
 * Rewrites a Faro payload's exceptions in place, and returns it. Never
 * throws for a bad exception: that one is left as it came.
 */
export async function processPayload(payload, { origin, loadIndex }) {
  const exceptions = Array.isArray(payload?.exceptions) ? payload.exceptions : [];
  const spans = [];
  for (const ex of exceptions) {
    try {
      const rawFrames = Array.isArray(ex.stacktrace?.frames) ? ex.stacktrace.frames : [];
      const { unmapped, frames } = await mapFrames(rawFrames, origin, loadIndex);
      const fp = fingerprint({
        type: ex.type,
        message: ex.value,
        frames: frames.map((f) => f.frame),
        given: ex.fingerprint,
        unmapped,
      });
      const shown = collapseLibraryRuns(frames);
      // Grafana groups its Errors pages by this field when it's set (seen
      // live: two errors alike but for it got two groups), so they group as
      // the health check does. A fingerprint the code gave is the same value.
      ex.fingerprint = fp.fingerprint;
      ex.context = {
        ...(ex.context ?? {}),
        error_fingerprint: fp.fingerprint,
        error_fingerprint_layer: fp.layer,
        ...(rawFrames.length > 0 && !unmapped
          ? { raw_stack: stackText(ex.type, ex.value, rawFrames).slice(0, MAX_RAW_STACK) }
          : {}),
      };
      if (rawFrames.length > 0) ex.stacktrace = { frames: shown };
      spans.push(exceptionSpan(ex, payload.meta, fp, stackText(ex.type, ex.value, shown)));
    } catch {
      // Left as it came: a bug here must never lose the report.
    }
  }
  if (spans.length > 0) {
    const traces = payload.traces ?? {};
    traces.resourceSpans = [
      ...(traces.resourceSpans ?? []),
      { resource: resourceOf(payload.meta), scopeSpans: [{ scope: { name: "telemetry-proxy" }, spans }] },
    ];
    payload.traces = traces;
  }
  return payload;
}
