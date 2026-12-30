import { describe, expect, it } from "vitest";
import {
  canonicalMessage,
  errorFingerprint,
  fingerprint,
  normalizeFile,
  normalizeFn,
  parseV8Stack,
} from "../index.js";

const frame = (fn, file) => ({ fn, file });

describe("fingerprint", () => {
  it("uses a given fingerprint as is", () => {
    expect(fingerprint({ type: "Error", message: "x", given: "upstream-timeout" })).toEqual({
      fingerprint: "upstream-timeout",
      layer: "given",
    });
    expect(fingerprint({ type: "Error", message: "x", given: "  " }).layer).toBe("type");
  });

  it("uses the stack when the top in-app frame has a name, and leaves out the message", () => {
    const frames = [frame("handleSave", "frontend/src/chores/today.ts")];
    const a = fingerprint({ type: "Error", message: "save failed", frames });
    const b = fingerprint({ type: "TypeError", message: "something else", frames });
    expect(a.layer).toBe("stack");
    expect(a.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(b.fingerprint).toBe(a.fingerprint);
  });

  it("tells two functions of one name in two files apart", () => {
    const a = fingerprint({ frames: [frame("handleSave", "frontend/src/chores/today.ts")] });
    const b = fingerprint({ frames: [frame("handleSave", "frontend/src/wishlist/items.ts")] });
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });

  it("tells two callers of one helper apart", () => {
    const a = fingerprint({ frames: [frame("shared", "api/src/x.ts"), frame("a", "api/src/x.ts")] });
    const b = fingerprint({ frames: [frame("shared", "api/src/x.ts"), frame("b", "api/src/x.ts")] });
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });

  it("uses only the top 10 in-app frames", () => {
    const top = Array.from({ length: 10 }, (_, i) => frame(`f${i}`, "api/src/x.ts"));
    const a = fingerprint({ frames: [...top, frame("caller1", "api/src/y.ts")] });
    const b = fingerprint({ frames: [...top, frame("caller2", "api/src/y.ts")] });
    expect(a.fingerprint).toBe(b.fingerprint);
  });

  it("uses the files and message when the top frame has no name", () => {
    const frames = [frame("", "api/src/routes/items.ts"), frame("handle", "api/src/server.ts")];
    const a = fingerprint({ message: "item 12345 not found", frames });
    const b = fingerprint({ message: "item 67890 not found", frames });
    const c = fingerprint({ message: "a different message", frames });
    expect(a.layer).toBe("files");
    expect(b.fingerprint).toBe(a.fingerprint);
    expect(c.fingerprint).not.toBe(a.fingerprint);
  });

  it("uses the type and message with no in-app frames", () => {
    const a = fingerprint({ type: "RangeError", message: "bad 1234" });
    expect(a.layer).toBe("type");
    expect(fingerprint({ type: "RangeError", message: "bad 5678" }).fingerprint).toBe(a.fingerprint);
    expect(fingerprint({ type: "TypeError", message: "bad 5678" }).fingerprint).not.toBe(a.fingerprint);
  });

  it("drops library frames, and keeps none when every frame is one", () => {
    const app = frame("handleSave", "frontend/src/chores/today.ts");
    const lib = frame("commitRoot", "node_modules/react-dom/cjs/react-dom.production.min.js");
    expect(fingerprint({ frames: [lib, app] }).fingerprint).toBe(fingerprint({ frames: [app] }).fingerprint);
    expect(fingerprint({ type: "Error", message: "m", frames: [lib] }).layer).toBe("type");
    expect(fingerprint({ frames: [{ ...app, library: true }] }).layer).toBe("type");
    expect(fingerprint({ frames: [frame("x", "node:internal/process")] }).layer).toBe("type");
  });

  it("marks an unmapped stack, apart from the same error's type layer", () => {
    const a = fingerprint({ type: "Error", message: "m", unmapped: true });
    expect(a.layer).toBe("unmapped");
    expect(a.fingerprint).not.toBe(fingerprint({ type: "Error", message: "m" }).fingerprint);
  });

  it("reads src/ and dist/, .ts and .js, as the same file", () => {
    const a = fingerprint({ frames: [frame("f", "file:///app/api/dist/routes/items.js")] });
    const b = fingerprint({ frames: [frame("f", "/home/me/app/api/src/routes/items.ts")] });
    expect(a.fingerprint).toBe(b.fingerprint);
  });
});

describe("errorFingerprint", () => {
  function named() {
    return new Error("failed for user 123456");
  }
  it("is the same for one function, whatever the ids in the message", () => {
    const a = errorFingerprint(named());
    expect(a.layer).toBe("stack");
    expect(errorFingerprint(named()).fingerprint).toBe(a.fingerprint);
  });
  it("uses an error's own fingerprint property", () => {
    expect(errorFingerprint(Object.assign(new Error("x"), { fingerprint: "mine" })).fingerprint).toBe("mine");
  });
  it("handles an error with no stack, and a thrown non-error", () => {
    const e = new TypeError("no stack");
    e.stack = undefined;
    expect(errorFingerprint(e).layer).toBe("type");
    expect(errorFingerprint("a string").fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("canonicalMessage", () => {
  it("folds every null access in a message, before and after a quoted one", () => {
    const one = "Cannot read property of null";
    expect(canonicalMessage(`${one}, ${one} (reading 'a'), ${one}`)).toBe(
      "Cannot read properties of null, Cannot read properties of null, Cannot read properties of null",
    );
  });

  it("replaces what varies between occurrences", () => {
    expect(
      canonicalMessage(
        "user 3fa85f64-5717-4562-b3fc-2c963f66afa6 (a@b.co) at https://x.io/a?b=1 id 12345 code 404 on 2026-12-11T10:00:00Z",
      ),
    ).toBe("user <uuid> (<email>) at <url> id <n> code 404 on <timestamp>");
    expect(canonicalMessage("missing '/var/data/file.json' with key \"abc\" hash deadbeef12")).toBe(
      "missing <value> with key <value> hash <hex>",
    );
  });
  it("makes V8's and Safari's null access errors one message", () => {
    const v8 = canonicalMessage("Cannot read properties of undefined (reading 'userId')");
    expect(v8).toBe("Cannot read properties of undefined");
    expect(canonicalMessage("undefined is not an object (evaluating 'a.userId')")).toBe(v8);
    expect(canonicalMessage("Uncaught TypeError: Cannot read properties of undefined (reading 'x')")).toBe(v8);
    // Seen live: Safari quotes the whole expression, parentheses included.
    expect(
      canonicalMessage(`undefined is not an object (evaluating '(void 0)[Math.random()<.5?"userId":"email"]')`),
    ).toBe(v8);
    expect(canonicalMessage("Cannot read properties of undefined (reading 'Symbol(Symbol.iterator)')")).toBe(v8);
    expect(canonicalMessage(`can't access property "userId", missing is undefined`)).toBe(v8);
    expect(canonicalMessage(`can't access property "userId", (void 0) is undefined`)).toBe(v8);
    expect(canonicalMessage("null is not an object (evaluating 'a.b')")).toBe(
      canonicalMessage("Cannot read properties of null (reading 'b')"),
    );
  });
  it("is cut at 200 characters", () => {
    expect(canonicalMessage("x ".repeat(300)).length).toBe(200);
  });
});

describe("normalizing", () => {
  it("files", () => {
    expect(normalizeFile("frontend/src/chores/Today.tsx")).toBe("frontend/src/chores/Today");
    expect(normalizeFile("file:///app/api/dist/main.js")).toBe("api/src/main");
    expect(normalizeFile("/scripts/thing.mjs")).toBe("scripts/thing");
  });
  it("function names", () => {
    expect(normalizeFn("async handleSave")).toBe("handleSave");
    expect(normalizeFn("new Store")).toBe("Store");
    expect(normalizeFn("Object.save [as handler]")).toBe("Object.save");
    expect(normalizeFn("Object.<anonymous>")).toBe("");
    expect(normalizeFn("?")).toBe("");
  });
  it("V8 stacks", () => {
    const frames = parseV8Stack(
      [
        "Error: boom",
        "    at handleSave (/app/api/dist/routes/items.js:12:9)",
        "    at async Object.<anonymous> (/app/api/dist/server.js:40:3)",
        "    at /app/api/dist/main.js:5:1",
        "    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)",
      ].join("\n"),
    );
    expect(frames).toEqual([
      { fn: "handleSave", file: "/app/api/dist/routes/items.js", line: 12 },
      { fn: "async Object.<anonymous>", file: "/app/api/dist/server.js", line: 40 },
      { fn: "", file: "/app/api/dist/main.js", line: 5 },
      { fn: "process.processTicksAndRejections", file: "node:internal/process/task_queues", line: 95 },
    ]);
  });
});
