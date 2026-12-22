// Tests for the stripper apps carry (.claude/skills/able/strip.mjs), Able's
// able/strip.mjs that runs it here, and the strip() configure.mjs shares.
// Run: node --test able/*.test.mjs

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { blockProblems, isText, leftoverMarkers, loadModules, parseModules, root, strip, trackedFiles } from "./lib.mjs";
import { rename, render } from "../.claude/skills/able/strip.mjs";

const keep = (...names) => new Set(names);
const lines = (...l) => l.join("\n");
const script = path.join(root, "able/strip.mjs");
const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });

test("a block is kept without its markers, or dropped whole", () => {
  const text = lines("a", "// able:begin auth", "b", "// able:end", "c");
  assert.equal(strip(text, keep("auth")), lines("a", "b", "c"));
  assert.equal(strip(text, keep()), lines("a", "c"));
});

test("nested blocks: the outer kept, the inner dropped", () => {
  const text = lines("<!-- able:begin backend -->", "x", "<!-- able:begin auth -->", "y", "<!-- able:end -->", "z", "<!-- able:end -->");
  assert.equal(strip(text, keep("backend")), lines("x", "z"));
  assert.equal(strip(text, keep("backend", "auth")), lines("x", "y", "z"));
  assert.equal(strip(text, keep("auth")), "");
});

test("an end-of-line marker in Markdown, shell, TS and JSX", () => {
  const text = lines(
    "- `FLY_API_TOKEN`, <!-- able:only backend -->",
    "fly deploy # able:only backend",
    "registerMe(app); // able:only backend",
    "      <Me /> {/* able:only backend */}",
    "end",
  );
  assert.equal(strip(text, keep("backend")), lines("- `FLY_API_TOKEN`,", "fly deploy", "registerMe(app);", "      <Me />", "end"));
  assert.equal(strip(text, keep()), "end");
});

test("a comma list is kept only when every Module it names is", () => {
  const text = lines("a", "both <!-- able:only observability,software-factory -->", "b");
  assert.equal(strip(text, keep("observability", "software-factory")), lines("a", "both", "b"));
  assert.equal(strip(text, keep("observability")), lines("a", "b"));
  const block = lines("// able:begin backend,observability", "x", "// able:end", "y");
  assert.equal(strip(block, keep("backend")), "y");
  assert.equal(strip(block, keep("backend", "observability")), lines("x", "y"));
});

test("a Markdown table row with an end-of-line marker", () => {
  const text = lines("| A | B |", "|---|---|", "| `x` | y | <!-- able:only auth -->", "| `z` | w |");
  assert.equal(strip(text, keep("auth")), lines("| A | B |", "|---|---|", "| `x` | y |", "| `z` | w |"));
  assert.equal(strip(text, keep()), lines("| A | B |", "|---|---|", "| `z` | w |"));
});

test("prose that mentions markers is left alone, and not warned about", () => {
  const text = lines(
    "the marker comments (they start with `able:`) show which lines",
    "- **Line:** a comment `able:only <module>` at the end of a line.",
    "In JSX, write `{/* able:only auth */}`, or `<!-- able:begin x -->`.",
  );
  assert.equal(strip(text, keep()), text);
  assert.deepEqual(leftoverMarkers(strip(text, keep())), []);
});

test("a malformed marker is warned about", () => {
  const text = lines("ok", "<!-- able:only auth --> trailing text", "// able:begins auth", "# able:end extra");
  assert.deepEqual(leftoverMarkers(strip(text, keep("auth"))), [2, 3, 4]);
});

test("unbalanced blocks are problems", () => {
  assert.deepEqual(blockProblems(lines("a", "// able:end")), ["line 2: able:end with no block open"]);
  assert.deepEqual(blockProblems(lines("// able:begin auth", "a")), ["line 1: able:begin is never closed"]);
  assert.deepEqual(blockProblems(lines("// able:begin auth", "// able:end")), []);
});

test("parseModules checks names and requirements", () => {
  const modules = loadModules();
  assert.deepEqual([...parseModules("none", modules)], []);
  assert.deepEqual([...parseModules("backend, auth", modules)], ["backend", "auth"]);
  assert.throws(() => parseModules("auth", modules), /requires "backend"/);
  assert.throws(() => parseModules("template", modules), /Unknown module "template"/);
  assert.ok(!parseModules(undefined, modules).has("template"));
});

test("the CLI prints the file, and exits 3 for a file the app shouldn't have", () => {
  const ok = run("--modules", "backend,auth,observability", ".claude/skills/able/SKILL.md");
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stderr, "");
  assert.doesNotMatch(ok.stdout, /able:(begin|end)/);
  assert.match(ok.stdout, /start with `able:`/); // prose, kept
  const owned = run("--modules", "backend", "able/lib.mjs");
  assert.equal(owned.status, 3);
  assert.match(owned.stderr, /belongs to template/);
  assert.equal(owned.stdout, "");
});

test("the CLI's usage errors exit 2", () => {
  assert.equal(run("AGENTS.md").status, 2); // no --modules
  assert.equal(run("--modules", "auth", "AGENTS.md").status, 2); // auth needs backend
  assert.equal(run("--modules", "none", "AGENTS.md", "README.md").status, 2); // one file only
  assert.equal(run("--modules", "none", "--name", "X", "AGENTS.md").status, 2); // --name without --handle
  assert.equal(run("--modules", "none", "no-such-file.md").status, 2);
});

test("--at reads the file at an Able commit; --name and --handle rename", () => {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const committed = execFileSync("git", ["show", `HEAD:AGENTS.md`], { cwd: root, encoding: "utf8" });
  const modules = loadModules();
  const { text } = render("AGENTS.md", { able: root, modules, keep: keep(), at: head });
  assert.equal(text, strip(committed, keep()));
  const renamed = render("AGENTS.md", { able: root, modules, keep: keep(), at: head, name: "Todoable", handle: "todoable" }).text;
  assert.match(renamed, /^# Todoable$/m);
  assert.doesNotMatch(renamed, /My App|myapp/);
});

test("the handle is renamed only as a whole word", () => {
  const placeholder = { name: "My App", handle: "myapp" };
  const app = { name: "Todo", handle: "todo" };
  assert.equal(rename("myapp myapps @myapp/shared myapp-ci xmyapp", placeholder, app), "todo myapps @todo/shared todo-ci xmyapp");
  // The handle isn't matched inside the name just put in.
  assert.equal(rename("# My App", placeholder, { name: "Not myapp", handle: "x" }), "# Not myapp");
});

test("names with $ in them go in exactly as given", () => {
  const placeholder = { name: "My App", handle: "myapp" };
  const app = { name: "Cash $& $$ $` $'", handle: "cash$$" };
  assert.equal(rename("My App (myapp)", placeholder, app), "Cash $& $$ $` $' (cash$$)");
});

test("the app's copy reads Able from --able, and needs it", () => {
  const app = mkdtempSync(path.join(tmpdir(), "able-app-"));
  try {
    const copy = path.join(app, "strip.mjs");
    copyFileSync(path.join(root, ".claude/skills/able/strip.mjs"), copy);
    const fromApp = (...args) => spawnSync(process.execPath, [copy, ...args], { cwd: app, encoding: "utf8" });
    const ok = fromApp("--able", root, "--modules", "none", "--name", "Todoable", "--handle", "todoable", "AGENTS.md");
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, run("--modules", "none", "--name", "Todoable", "--handle", "todoable", "AGENTS.md").stdout);
    assert.match(ok.stdout, /^# Todoable$/m);
    assert.equal(fromApp("--modules", "none", "AGENTS.md").status, 2); // no --able
    assert.equal(fromApp("--able", app, "--modules", "none", "AGENTS.md").status, 2); // not a clone of Able
    assert.equal(fromApp("--able", root, "--modules", "none", "../AGENTS.md").status, 2); // outside the clone
    assert.equal(fromApp("--able", root, "--modules", "none", "--at", "--output=x", "AGENTS.md").status, 2);
  } finally {
    rmSync(app, { recursive: true, force: true });
  }
});

test("apps get the stripper exactly as Able has it", () => {
  // No markers and no placeholders, so the `able` skill can copy it over
  // as it is, and setup's rename can't change what it replaces.
  const file = ".claude/skills/able/strip.mjs";
  const text = readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /able:(begin|end|only)|My App|myapp/);
  const { text: rendered } = render(file, { able: root, keep: keep(), name: "Todoable", handle: "todoable" });
  assert.equal(rendered, text);
});

test("a marker this copy doesn't know is warned about, not dropped silently", () => {
  const clone = mkdtempSync(path.join(tmpdir(), "able-clone-"));
  try {
    mkdirSync(path.join(clone, "able/modules/auth"), { recursive: true });
    writeFileSync(path.join(clone, "able/modules/auth/MODULE.md"), "---\nmodule: auth\nrequires:\n---\n\n## Files\n");
    writeFileSync(path.join(clone, "notes.md"), lines("a", "<!-- able:unless auth -->", "<!-- able:only auth --> b", ""));
    const { text, warnings } = render("notes.md", { able: clone, keep: keep() });
    assert.equal(text, lines("a", "<!-- able:unless auth -->", "<!-- able:only auth --> b", ""));
    assert.deepEqual(warnings, [
      "notes.md: line 2 of the output still looks like a marker",
      "notes.md: line 3 of the output still looks like a marker",
    ]);
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
});

// The point of sharing strip(): strip.mjs gives each file exactly what
// configure.mjs writes. JSON files are left out, since configure.mjs also
// edits those in ways markers can't express (MODULE.md lists them).
for (const modules of ["none", "backend,auth,postgres,observability,custom-domain,software-factory"]) {
  test(`strip.mjs agrees with configure.mjs for ${modules === "none" ? "none" : "all"}`, () => {
    const copy = mkdtempSync(path.join(tmpdir(), "able-strip-"));
    try {
      const files = trackedFiles();
      for (const file of files) {
        mkdirSync(path.join(copy, path.dirname(file)), { recursive: true });
        copyFileSync(path.join(root, file), path.join(copy, file));
      }
      execFileSync("git", ["init", "-q"], { cwd: copy });
      execFileSync(process.execPath, ["able/configure.mjs", "--modules", modules], { cwd: copy, stdio: "ignore" });
      const all = loadModules();
      const kept = parseModules(modules, all);
      for (const file of files) {
        // JSON has no markers; a workspace's package.json loses the npm
        // dependencies of Modules left out, as setup removes them.
        if (!isText(file) || (file.endsWith(".json") && !/^[^/]+\/package\.json$/.test(file))) continue;
        const configured = path.join(copy, file);
        let rendered;
        try {
          rendered = render(file, { able: root, modules: all, keep: kept }).text;
        } catch (error) {
          assert.equal(error.code, 3, `${file}: ${error.message}`);
          assert.ok(!existsSync(configured), `${file}: strip.mjs leaves it out, configure.mjs kept it`);
          continue;
        }
        assert.equal(rendered, readFileSync(configured, "utf8"), file);
        if (!file.endsWith(".json")) {
          assert.deepEqual(render(file, { able: root, modules: all, keep: kept }).warnings, [], file);
        }
      }
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
}

test("package.json loses a left-out Module's packages, with a warning for what setup does in code", () => {
  const all = loadModules();
  const withAnalytics = render("frontend/package.json", { able: root, modules: all, keep: keep("analytics") });
  assert.match(withAnalytics.text, /"posthog-js"/);
  const without = render("frontend/package.json", { able: root, modules: all, keep: keep() });
  assert.doesNotMatch(without.text, /"posthog-js"/);
  const rootPkg = render("package.json", { able: root, modules: all, keep: keep() });
  // Leaving out only backend still warns about its workspaces.
  const noBackend = render("package.json", { able: root, modules: all, keep: keep("analytics", "observability") });
  assert.deepEqual(
    noBackend.warnings.map((w) => /modules\/([a-z-]+)\//.exec(w)?.[1]).filter(Boolean),
    ["backend"],
    noBackend.warnings.join("\n"),
  );
  for (const name of ["analytics", "backend", "observability"]) {
    assert.ok(rootPkg.warnings.some((w) => w.includes(`able/modules/${name}/MODULE.md`)), `${name}: ${rootPkg.warnings.join("\n")}`);
  }
});
