// Fixed fingerprints. These values must never change: apps keep their bugs'
// issues by fingerprint, so a different value for the same error makes a
// known bug look new in every app that pulls the change in. If one of these
// fails, change the code back, not the value.
import { describe, expect, it } from "vitest";
import { fingerprint } from "../index.js";

const cases = [
  { name: "a named browser function", input: { type: "Error", message: "save failed", frames: [{ fn: "handleSave", file: "frontend/src/chores/today.ts" }, { fn: "completeTask", file: "frontend/src/chores/today.ts" }, { fn: "", file: "frontend/src/main.tsx" }] } },
  { name: "a class method under a library frame", input: { type: "TypeError", message: "x", frames: [{ fn: "dispatch", file: "node_modules/react-dom/cjs/react-dom.production.min.js" }, { fn: "WishlistStore.redeem", file: "frontend/src/wishlist/items.ts" }] } },
  { name: "a server route in dist/", input: { type: "Error", message: "boom", frames: [{ fn: "loadItem", file: "file:///app/api/dist/routes/items.js" }, { fn: "async Object.<anonymous>", file: "/app/api/dist/server.js" }, { fn: "process.processTicksAndRejections", file: "node:internal/process/task_queues" }] } },
  { name: "an inline handler", input: { type: "Error", message: "item 12345 not found for 3fa85f64-5717-4562-b3fc-2c963f66afa6", frames: [{ fn: "", file: "/app/api/dist/routes/items.js" }, { fn: "handle", file: "/app/api/dist/server.js" }] } },
  { name: "no stack", input: { type: "RangeError", message: "Invalid time value at 2026-12-11T10:00:00Z" } },
  { name: "a null access in Safari", input: { type: "TypeError", message: "undefined is not an object (evaluating 'a.userId')" } },
  { name: "unmapped", input: { type: "Error", message: "save failed", unmapped: true } },
  { name: "given", input: { type: "Error", message: "x", given: "upstream-timeout" } },
];

const expected = {
  "a named browser function": { fingerprint: "ed53f51a4bdf4745", layer: "stack" },
  "a class method under a library frame": { fingerprint: "3e3c7b9045f6482d", layer: "stack" },
  "a server route in dist/": { fingerprint: "afd54a84dc3b6076", layer: "stack" },
  "an inline handler": { fingerprint: "5ec2c2d1c22c1c7a", layer: "files" },
  "no stack": { fingerprint: "98686a29c676961e", layer: "type" },
  "a null access in Safari": { fingerprint: "43b4b1e300cf9500", layer: "type" },
  unmapped: { fingerprint: "509d23b49e5217b1", layer: "unmapped" },
  given: { fingerprint: "upstream-timeout", layer: "given" },
};

describe("golden fingerprints", () => {
  for (const c of cases) {
    it(c.name, () => {
      expect(fingerprint(c.input)).toEqual(expected[c.name]);
    });
  }
  it("covers every case", () => {
    expect(Object.keys(expected).sort()).toEqual(cases.map((c) => c.name).sort());
  });
});
