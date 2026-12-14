import { describe, expect, it } from "vitest";
import { processPayload } from "../proxy.js";

const origin = "https://app.example";
// An index for /assets/main-abc.js: two handleSave functions in two files,
// a class method, and a library.
const index = {
  v: 1,
  files: ["frontend/src/chores/today.ts", "frontend/src/wishlist/items.ts", "node_modules/react-dom"],
  names: ["handleSave", "completeTask", "WishlistStore.redeem"],
  rows: [
    [1, 0, 0, 0, 2],
    [1, 50, 0, 1, 6],
    [1, 100, 1, 0, 2],
    [1, 150, 1, 2, 7],
    [1, 200, 2, -1, 0],
  ],
};
const loadIndex = async (path) => (path === "/assets/main-abc.js" ? index : null);
const url = `${origin}/assets/main-abc.js`;

function payload(frames, extra = {}) {
  return {
    meta: { app: { name: "myapp-frontend", namespace: "myapp", version: "abc123", environment: "myapp" }, session: { id: "s1" } },
    exceptions: [
      { type: "Error", value: "could not save item 12345", timestamp: "2026-12-11T17:00:00.000Z", stacktrace: { frames }, ...extra },
    ],
  };
}

// The same error as two browsers print it: Chromium names the method
// `a.redeem`, Safari just `redeem`; Rollup renamed the functions.
const chromium = [
  { filename: url, function: "l", lineno: 1, colno: 120 },
  { filename: url, function: "a.redeem", lineno: 1, colno: 160 },
  { filename: url, function: "Gd", lineno: 1, colno: 210 },
];
const safari = [
  { filename: url, function: "l", lineno: 1, colno: 121 },
  { filename: url, function: "redeem", lineno: 1, colno: 161 },
  { filename: url, function: "?", lineno: 1, colno: 211 },
];

describe("processPayload", () => {
  it("maps the frames back to the source", async () => {
    const p = await processPayload(payload(chromium), { origin, loadIndex });
    expect(p.exceptions[0].stacktrace.frames).toEqual([
      { filename: "frontend/src/wishlist/items.ts", function: "handleSave", lineno: 2 },
      { filename: "frontend/src/wishlist/items.ts", function: "WishlistStore.redeem", lineno: 7 },
      { filename: "node_modules/react-dom" },
    ]);
    expect(p.exceptions[0].context.raw_stack).toContain("at a.redeem (https://app.example/assets/main-abc.js:1:160)");
  });

  it("shows a run of frames inside one library as one line", async () => {
    const inReact = [210, 220, 230].map((colno, i) => ({ filename: url, function: `r${i}`, lineno: 1, colno }));
    const frames = [chromium[0], ...inReact, chromium[1], ...inReact];
    const p = await processPayload(payload(frames), { origin, loadIndex });
    expect(p.exceptions[0].stacktrace.frames.map((f) => f.function ?? f.filename)).toEqual([
      "handleSave",
      "node_modules/react-dom",
      "WishlistStore.redeem",
      "node_modules/react-dom",
    ]);
    // Only what's shown: the fingerprint is the same as without the run.
    const q = await processPayload(payload([chromium[0], ...inReact, chromium[1]]), { origin, loadIndex });
    expect(q.exceptions[0].context.error_fingerprint).toBe(p.exceptions[0].context.error_fingerprint);
  });

  it("gives one error the same fingerprint in Chromium and Safari", async () => {
    const a = await processPayload(payload(chromium), { origin, loadIndex });
    const b = await processPayload(payload(safari), { origin, loadIndex });
    expect(a.exceptions[0].context.error_fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(a.exceptions[0].context.error_fingerprint_layer).toBe("stack");
    expect(b.exceptions[0].context.error_fingerprint).toBe(a.exceptions[0].context.error_fingerprint);
  });

  it("sets Faro's own fingerprint field, so Grafana groups by it too", async () => {
    const p = await processPayload(payload(chromium), { origin, loadIndex });
    expect(p.exceptions[0].fingerprint).toBe(p.exceptions[0].context.error_fingerprint);
    const q = await processPayload(payload(chromium, { fingerprint: "mine" }), { origin, loadIndex });
    expect(q.exceptions[0].fingerprint).toBe("mine");
  });

  it("tells two handleSave functions in two files apart", async () => {
    const chores = [{ filename: url, function: "u", lineno: 1, colno: 20 }];
    const a = await processPayload(payload(chores), { origin, loadIndex });
    const b = await processPayload(payload(chromium.slice(0, 1)), { origin, loadIndex });
    expect(a.exceptions[0].context.error_fingerprint).not.toBe(b.exceptions[0].context.error_fingerprint);
  });

  it("adds a span with the exception, in the exception's own trace", async () => {
    const trace = { trace_id: "0af7651916cd43dd8448eb211c80319c", span_id: "b7ad6b7169203331" };
    const p = await processPayload(payload(chromium, { trace }), { origin, loadIndex });
    const rs = p.traces.resourceSpans[0];
    expect(rs.resource.attributes).toContainEqual({ key: "service.name", value: { stringValue: "myapp-frontend" } });
    const span = rs.scopeSpans[0].spans[0];
    expect(span).toMatchObject({ traceId: trace.trace_id, parentSpanId: trace.span_id, name: "exception", status: { code: 2 } });
    const fp = p.exceptions[0].context.error_fingerprint;
    expect(span.attributes).toContainEqual({ key: "error.fingerprint", value: { stringValue: fp } });
    const event = span.events[0];
    expect(event.name).toBe("exception");
    const stack = event.attributes.find((a) => a.key === "exception.stacktrace").value.stringValue;
    expect(stack).toContain("at WishlistStore.redeem (frontend/src/wishlist/items.ts:7)");
  });

  it("starts a new trace when the exception has none, and keeps Faro's own traces", async () => {
    const p = payload(chromium);
    p.traces = { resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [] }] };
    await processPayload(p, { origin, loadIndex });
    expect(p.traces.resourceSpans).toHaveLength(2);
    expect(p.traces.resourceSpans[1].scopeSpans[0].spans[0].traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it("marks a chunk with no index as unmapped, and leaves its frames as they came", async () => {
    const frames = [{ filename: `${origin}/assets/old-xyz.js`, function: "l", lineno: 1, colno: 120 }];
    const p = await processPayload(payload(frames), { origin, loadIndex });
    expect(p.exceptions[0].context.error_fingerprint_layer).toBe("unmapped");
    expect(p.exceptions[0].stacktrace.frames).toEqual(frames);
  });

  it("leaves frames from other origins alone, and keeps a given fingerprint", async () => {
    const frames = [{ filename: "chrome-extension://abc/content.js", function: "x", lineno: 1, colno: 1 }];
    const p = await processPayload(payload(frames, { fingerprint: "mine" }), { origin, loadIndex });
    expect(p.exceptions[0].context.error_fingerprint).toBe("mine");
    expect(p.exceptions[0].stacktrace.frames).toEqual(frames);
    const q = await processPayload(payload(frames), { origin, loadIndex });
    expect(q.exceptions[0].context.error_fingerprint_layer).toBe("type");
  });

  it("leaves a payload without exceptions, or a broken one, as it came", async () => {
    const p = { meta: {}, logs: [{ message: "hi" }] };
    expect(await processPayload(structuredClone(p), { origin, loadIndex })).toEqual(p);
    const broken = { meta: {}, exceptions: [null] };
    expect(await processPayload(structuredClone(broken), { origin, loadIndex })).toEqual(broken);
  });
});
