// Tests for combinations() in able/lib.mjs, the list of module
// combinations CI builds. Run: node --test able/*.test.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { closure, combinations, isText, loadModules, root, trackedFiles } from "./lib.mjs";

const mod = (requires = [], files = []) => ({ requires, files, npm: {}, mentions: "" });
const names = (modules, files) => combinations(modules, files).map((c) => c.name);

test("closure follows requires all the way down, in module order", () => {
  const modules = { a: mod(), b: mod(["a"]), c: mod(["b"]), d: mod() };
  assert.deepEqual(closure(["c"], modules), ["a", "b", "c"]);
  assert.deepEqual(closure(["d", "b"], modules), ["a", "b", "d"]);
  assert.deepEqual(closure([], modules), []);
});

test("none, all, and each module with what it requires", () => {
  const modules = { a: mod([], ["a.ts"]), b: mod(["a"], ["b.ts"]), c: mod([], ["c.ts"]), template: mod([], ["able/"]) };
  assert.deepEqual(names(modules, []), ["none", "all", "a", "a,b", "c"]);
});

test("a module with nothing to build gets no job of its own", () => {
  const modules = { a: mod([], ["a.ts"]), c: mod([], ["c.ts"]), setup: mod() };
  assert.deepEqual(names(modules, []), ["none", "all", "a", "c"]);
});

test("a module with only markers still gets its job", () => {
  const modules = { a: mod(), b: mod(), c: mod([], ["c.ts"]) };
  const files = [{ path: "x.ts", text: "x(); // able:only a\n" }];
  assert.deepEqual(names(modules, files), ["none", "all", "a", "c"]);
});

test("a marker naming several modules builds them together", () => {
  const modules = { a: mod(), b: mod(), c: mod() };
  const files = [{ path: "x.ts", text: "// able:begin a,b\nx();\n// able:end\ny(); // able:only c\n" }];
  assert.deepEqual(names(modules, files), ["none", "all", "a", "b", "c", "a,b"]);
});

test("a marker inside another module's block builds them together", () => {
  const modules = { a: mod(), b: mod(), c: mod() };
  const files = [{ path: "x.ts", text: "// able:begin a\nx(); // able:only b\n// able:end\ny(); // able:only c\n" }];
  assert.deepEqual(names(modules, files), ["none", "all", "a", "b", "c", "a,b"]);
});

test("a marker in a file another module owns builds them together", () => {
  const modules = { a: mod([], ["a.ts"]), b: mod(), c: mod([], ["c.ts"]) };
  const files = [{ path: "a.ts", text: "x(); // able:only b\n" }];
  const list = combinations(modules, files);
  assert.deepEqual(list.map((c) => c.name), ["none", "all", "a", "b", "c", "a,b"]);
  assert.deepEqual(list.at(-1).reasons, ["a.ts has lines that need a, b"]);
});

test("a pair a module's requires already imply adds nothing", () => {
  const modules = { a: mod([], ["a.ts"]), b: mod(["a"]), c: mod([], ["c.ts"]) };
  const files = [{ path: "a.ts", text: "x(); // able:only b\n" }];
  assert.deepEqual(names(modules, files), ["none", "all", "a", "a,b", "c"]);
});

test("a combination of every buildable module is the all job", () => {
  const modules = { a: mod(), b: mod(), setup: mod() };
  const files = [{ path: "x.ts", text: "x(); // able:only a,b\n" }];
  const list = combinations(modules, files);
  assert.deepEqual(list.map((c) => c.name), ["none", "all", "a", "b"]);
  assert.equal(list[1].reasons.length, 2);
});

test("template files and files that describe markers are left out", () => {
  const modules = { a: mod(), b: mod(), template: mod([], ["own/"]) };
  const files = [
    { path: "own/x.html", text: "<!-- able:only a,b -->\n" },
    { path: "able/README.md", text: "x // able:only a,b\n" },
    { path: "x.ts", text: "x(); // able:only a\ny(); // able:only b\n" },
  ];
  assert.deepEqual(names(modules, files), ["none", "all", "a", "b"]);
});

test("today's repo gives the combinations CI builds", () => {
  const files = trackedFiles()
    .filter(isText)
    .map((file) => ({ path: file, text: readFileSync(path.join(root, file), "utf8") }));
  assert.deepEqual(names(loadModules(), files).sort(), [
    "all", // every module
    "analytics",
    "analytics,auth,backend",
    "analytics,auth,backend,postgres",
    "analytics,backend,observability",
    "analytics,observability",
    "auth,backend",
    "auth,backend,observability",
    "auth,backend,observability,postgres", // all but analytics and software-factory
    "auth,backend,postgres",
    "backend",
    "backend,observability",
    "custom-domain", // no files, only marked lines in docs
    "none",
    "observability",
    "observability,software-factory",
    "software-factory",
  ]);
});
