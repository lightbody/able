// Shared by Able's own tooling: reads the module manifests
// (able/modules/<name>/MODULE.md) and finds the module markers in files.
// See able/README.md for the convention.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const OPEN = String.raw`(?:\/\/|#|<!--|\{\/\*|\/\*)`;
const CLOSE = String.raw`(?:-->|\*\/\}|\*\/)?`;
// One module, or several separated by commas (all of them are needed).
const NAME = String.raw`([a-z][a-z,-]*)`;
export const BEGIN = new RegExp(String.raw`^\s*${OPEN}\s*able:begin ${NAME}\s*${CLOSE}\s*$`);
export const END = new RegExp(String.raw`^\s*${OPEN}\s*able:end\s*${CLOSE}\s*$`);
export const ONLY = new RegExp(String.raw`\s*${OPEN}\s*able:only ${NAME}\s*${CLOSE}\s*$`);
/** Anything that looks like a marker, well formed or not. */
export const ANY = /able:(begin|end|only)\b/;

/** Files that describe the markers rather than use them. */
export function describesMarkers(file) {
  return file === "PLAYBOOK.md" || file.startsWith("able/");
}

/** The body of a "## <title>" section of a manifest. */
function sectionOf(text, title) {
  return new RegExp(`^## ${title}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(text)?.[1] ?? "";
}

/** { name: { requires, files, npm: { workspace: packages[] } } } for every module. */
export function loadModules() {
  const modules = {};
  const dir = path.join(root, "able/modules");
  for (const name of readdirSync(dir).sort()) {
    const manifest = path.join(dir, name, "MODULE.md");
    if (!existsSync(manifest)) continue;
    const text = readFileSync(manifest, "utf8");
    const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
    const field = (key) => new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(front)?.[1].trim() ?? "";
    const section = sectionOf(text, "Files");
    modules[name] = {
      declaredName: field("module"),
      requires: field("requires").split(",").map((s) => s.trim()).filter(Boolean),
      // A regular expression for words that name this module's service. An
      // app without the module shouldn't contain them (able/check.sh).
      mentions: field("mentions"),
      files: [...section.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]),
      // "## npm dependencies": one bullet per workspace, its name first, then
      // the packages (a trailing * matches a whole scope).
      npm: Object.fromEntries(
        [...sectionOf(text, "npm dependencies").matchAll(/^- `([^`]+)`:(.*(?:\n  .*)*)/gm)].map((m) => [
          m[1],
          [...m[2].matchAll(/`([^`]+)`/g)].map((p) => p[1]),
        ]),
      ),
    };
  }
  return modules;
}

/** The repo's files (tracked, or new and not ignored), relative to the repo root. */
export function trackedFiles() {
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  });
  return [...new Set(listed.split("\0").filter(Boolean))].filter((file) => existsSync(path.join(root, file)));
}

/**
 * The modules a file needs: every module that lists the file or a folder
 * containing it. Empty for core files.
 */
export function ownersOf(file, modules) {
  const owners = [];
  for (const [name, mod] of Object.entries(modules)) {
    if (mod.files.some((entry) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry))) {
      owners.push(name);
    }
  }
  return owners;
}

export function isText(file) {
  return !/\.(png|jpg|jpeg|gif|ico|woff2?|pdf)$/i.test(file) && file !== "package-lock.json";
}

/** The modules `names` need: themselves and everything they require, followed all the way down. */
export function closure(names, modules) {
  const seen = new Set();
  const add = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const dep of modules[name]?.requires ?? []) add(dep);
  };
  for (const name of names) add(name);
  return Object.keys(modules).filter((name) => seen.has(name));
}

/**
 * The combinations of modules CI builds (.github/workflows/able.yml), each
 * { name, modules, reasons }. `files` is [{ path, text }] for the repo's
 * text files. Rather than every combination, which doubles with each
 * module, it's:
 *
 * - none, and every module together;
 * - each module with what it requires;
 * - every combination some code needs all of, where that's more than one
 *   module's own needs: a marker naming several modules, a marker inside
 *   another module's block, or a marker in a file another module owns.
 *
 * The first two put every pair of modules in all four on/off states, which
 * catches one module's code using what another removes, code left unused,
 * and a service named in an app without it. The third builds code that
 * exists only when several modules are present, against the rest removed.
 * Modules with nothing to build (no files, no markers) get no job of their
 * own: an app with one is the same as an app without it.
 */
export function combinations(modules, files) {
  const optional = Object.keys(modules).filter((name) => name !== "template");
  const needs = []; // { names, file, line }: what each marker's lines need
  for (const { path: file, text } of files) {
    if (describesMarkers(file)) continue;
    const owners = ownersOf(file, modules);
    if (owners.includes("template")) continue;
    const open = [];
    text.split("\n").forEach((line, i) => {
      const begin = BEGIN.exec(line);
      if (begin) open.push(begin[1].split(","));
      else if (END.test(line)) open.pop();
      const named = begin?.[1] ?? ONLY.exec(line)?.[1];
      if (named) needs.push({ names: [...new Set([...owners, ...open.flat(), ...named.split(",")])], file, line: i + 1 });
    });
  }
  const buildable = new Set(
    optional.filter((name) => modules[name].files.length > 0 || needs.some((need) => need.names.includes(name))),
  );

  const found = new Map();
  const add = (names, label, reason) => {
    const mods = closure(names, modules);
    const key = mods.filter((name) => buildable.has(name)).join(",");
    if (!found.has(key)) found.set(key, { name: label ?? mods.join(","), modules: label ?? mods.join(","), reasons: [] });
    const { reasons } = found.get(key);
    if (!reasons.includes(reason)) reasons.push(reason);
  };
  add([], "none", "no modules: a static site");
  add(optional, "all", "every module");
  for (const name of optional) if (buildable.has(name)) add([name], undefined, `${name} with what it requires`);
  for (const { names, file } of needs) {
    const together = closure(names, modules).join(",");
    if (names.some((name) => closure([name], modules).join(",") === together)) continue;
    add(names, undefined, `${file} has lines that need ${closure(names, modules).join(", ")}`);
  }
  return [...found.values()];
}

/**
 * The 1-based numbers of a text's lines that only Able itself has: inside
 * an `able:begin template` block (its markers included), or marked
 * `able:only template`. Apps never receive them.
 */
export function templateLines(text) {
  const lines = new Set();
  const open = [];
  text.split("\n").forEach((line, i) => {
    const begin = BEGIN.exec(line);
    if (begin) open.push(begin[1].split(",").includes("template"));
    const only = ONLY.exec(line);
    if (open.includes(true) || only?.[1].split(",").includes("template")) lines.add(i + 1);
    if (END.test(line)) open.pop();
  });
  return lines;
}

/**
 * Whether a `git diff -U0` of one file, from `before` to `after`, changes
 * only lines that only Able itself has (templateLines).
 */
export function onlyTemplateChanged(before, after, diff) {
  const [old, now] = [templateLines(before ?? ""), templateLines(after ?? "")];
  const hunks = [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)];
  if (hunks.length === 0) return false; // a binary file, or a mode change: count it
  return hunks.every(([, a, b = "1", c, d = "1"]) => {
    const range = (start, count) => Array.from({ length: Number(count) }, (_, i) => Number(start) + i);
    return range(a, b).every((n) => old.has(n)) && range(c, d).every((n) => now.has(n));
  });
}

/**
 * The set of modules an app keeps, from a `--modules` list: comma-separated
 * names, or "none". Every optional module when the list is undefined.
 * Throws on an unknown module, or one whose requirements aren't kept too.
 */
export function parseModules(list, modules) {
  const optional = Object.keys(modules).filter((name) => name !== "template");
  const keep = new Set(
    list === undefined
      ? optional
      : list === "none"
        ? []
        : list.split(",").map((s) => s.trim()).filter(Boolean),
  );
  for (const name of keep) {
    if (!optional.includes(name)) throw new Error(`Unknown module "${name}".`);
    for (const dep of modules[name].requires) {
      if (!keep.has(dep)) throw new Error(`Module "${name}" requires "${dep}". Add it, or leave "${name}" out.`);
    }
  }
  return keep;
}

/** Whether a marker's module list is kept: a list needs every module it names. */
export function keeps(keep, names) {
  return names.split(",").every((name) => keep.has(name));
}

/**
 * A text as an app with the modules in `keep` gets it: drops the blocks and
 * lines of modules it doesn't keep, and strips the markers of those it does.
 * configure.mjs runs it on every file, and strip.mjs on one.
 */
export function strip(text, keep) {
  const out = [];
  const open = []; // one entry per enclosing block: is its module kept?
  let removedSomething = false;
  for (const line of text.split("\n")) {
    const begin = BEGIN.exec(line);
    if (begin) {
      open.push(keeps(keep, begin[1]));
      removedSomething = true;
      continue;
    }
    if (END.test(line)) {
      open.pop();
      removedSomething = true;
      continue;
    }
    if (open.includes(false)) continue;
    const only = ONLY.exec(line);
    if (only && !keeps(keep, only[1])) {
      removedSomething = true;
      continue;
    }
    const cleaned = only ? line.slice(0, only.index) : line;
    // Don't leave a doubled blank line, or a leading one, where something was removed.
    const previousBlank = out.length === 0 || out[out.length - 1].trim() === "";
    if (cleaned.trim() === "" && previousBlank && removedSomething) continue;
    if (cleaned.trim() !== "") removedSomething = false;
    out.push(cleaned);
  }
  return out.join("\n");
}

/** Problems with a text's blocks: an `able:end` with no block, or a block left open. */
export function blockProblems(text) {
  const problems = [];
  const open = [];
  text.split("\n").forEach((line, i) => {
    if (BEGIN.test(line)) open.push(i + 1);
    else if (END.test(line) && open.pop() === undefined) problems.push(`line ${i + 1}: able:end with no block open`);
  });
  for (const n of open) problems.push(`line ${n}: able:begin is never closed`);
  return problems;
}

// A comment opener directly followed by a marker word. Prose that names a
// marker (`able:only <module>`, "they start with `able:`") doesn't match:
// inline code spans are taken out first.
const MARKER_COMMENT = new RegExp(String.raw`${OPEN}\s*able:(begin|end|only)\b`);

/**
 * The 1-based numbers of lines that still look like a marker comment. After
 * strip(), those are markers the parser didn't accept: malformed ones.
 */
export function leftoverMarkers(text) {
  const lines = [];
  text.split("\n").forEach((line, i) => {
    if (MARKER_COMMENT.test(line.replace(/`[^`]*`/g, ""))) lines.push(i + 1);
  });
  return lines;
}
