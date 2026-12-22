#!/usr/bin/env node
// Prints one of Able's files as this app gets it: the blocks and lines of
// Modules the app doesn't have dropped, the markers of those it has
// stripped, and optionally Able's placeholder names replaced with the
// app's. The `able` skill runs it on each file it brings over from Able.
//
// It's the app's own code, reviewed like the rest: it reads a clone of
// Able as data (Module lists, files, and `git show` for older commits) and
// never runs anything from it. It needs only Node and git. Able's setup
// uses these same functions, so a file comes out exactly as setup made it.
//
//   node .claude/skills/able/strip.mjs --able <clone> --modules <Modules, from ABLE.md> AGENTS.md
//   node .claude/skills/able/strip.mjs --able <clone> --modules none --at <commit> README.md
//   node .claude/skills/able/strip.mjs --able <clone> --modules none --name "Todoable" --handle todoable README.md
//
// <file> is a path relative to the clone's root, since which Modules own a
// file depends on where it is. --at reads it as it was at that Able commit;
// which Modules own a file still comes from the clone's checked-out
// manifests. --name and --handle replace Able's placeholders (the handle
// only as a whole word), which it reads from the clone: the title of
// AGENTS.md, and APP_HANDLE in .github/deploy.env.
//
// The file goes to stdout, exactly. Nothing in the clone changes.
// Exit codes: 0 done (a warning on stderr for a line that still looks like a
// marker: a malformed one, or a kind this copy doesn't know, so check it's
// up to date); 1 a block that doesn't open and close properly; 2 a usage
// error; 3 the app shouldn't have this file at all (a Module that owns it
// isn't kept), with the Modules on stderr.
//
// This file has no markers and names no placeholder, so apps get it as it
// is in Able. See able/README.md in Able for the marker convention.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Spelled in two parts so this file holds no marker, even in its own source.
const MARK = "able:";
const OPEN = String.raw`(?:\/\/|#|<!--|\{\/\*|\/\*)`;
const CLOSE = String.raw`(?:-->|\*\/\}|\*\/)?`;
// One Module, or several separated by commas (all of them are needed).
const NAME = String.raw`([a-z][a-z,-]*)`;
export const BEGIN = new RegExp(String.raw`^\s*${OPEN}\s*${MARK}begin ${NAME}\s*${CLOSE}\s*$`);
export const END = new RegExp(String.raw`^\s*${OPEN}\s*${MARK}end\s*${CLOSE}\s*$`);
export const ONLY = new RegExp(String.raw`\s*${OPEN}\s*${MARK}only ${NAME}\s*${CLOSE}\s*$`);

/** The body of a "## <title>" section of a manifest. */
function sectionOf(text, title) {
  return new RegExp(`^## ${title}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(text)?.[1] ?? "";
}

/** { name: { requires, files, npm: { workspace: packages[] } } } for every Module in Able at `able`. */
export function loadModules(able) {
  const modules = {};
  const dir = path.join(able, "able/modules");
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
      // A regular expression for words that name this Module's service. An
      // app without the Module shouldn't contain them (able/check.sh).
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
      // "## Edits markers can't express": the JSON files whose other edits
      // (workspaces, allowScripts, tsconfig) setup makes in code.
      // The file is a bullet's first code span ("- Root `package.json`: …").
      otherEdits: [...sectionOf(text, "Edits markers can't express").matchAll(/^- [^`\n]*`([^`]+)`/gm)].map((m) => m[1]),
    };
  }
  return modules;
}

/**
 * The Modules a file needs: every Module that lists the file or a folder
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

/**
 * The set of Modules an app keeps, from a `--modules` list: comma-separated
 * names, or "none". Every optional Module when the list is undefined.
 * Throws on an unknown Module, or one whose requirements aren't kept too.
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

/** Whether a marker's Module list is kept: a list needs every Module it names. */
export function keeps(keep, names) {
  return names.split(",").every((name) => keep.has(name));
}

/**
 * A text as an app with the Modules in `keep` gets it: drops the blocks and
 * lines of Modules it doesn't keep, and strips the markers of those it does.
 * Able's configure.mjs runs it on every file at setup, and this script on one.
 */
export function strip(text, keep) {
  const out = [];
  const open = []; // one entry per enclosing block: is its Module kept?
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

/** Problems with a text's blocks: an end with no block, or a block left open. */
export function blockProblems(text) {
  const problems = [];
  const open = [];
  text.split("\n").forEach((line, i) => {
    if (BEGIN.test(line)) open.push(i + 1);
    else if (END.test(line) && open.pop() === undefined) problems.push(`line ${i + 1}: ${MARK}end with no block open`);
  });
  for (const n of open) problems.push(`line ${n}: ${MARK}begin is never closed`);
  return problems;
}

// A comment opener directly followed by a marker word: any word, so a kind
// of marker a later Able adds is caught too. Prose that names a marker in an
// inline code span doesn't match: those are taken out first.
const MARKER_COMMENT = new RegExp(String.raw`${OPEN}\s*${MARK}[a-z]`);

/**
 * The 1-based numbers of lines that still look like a marker comment. After
 * strip(), those are markers the parser didn't accept: malformed ones, or a
 * kind this copy of the script doesn't know.
 */
export function leftoverMarkers(text) {
  const lines = [];
  text.split("\n").forEach((line, i) => {
    if (MARKER_COMMENT.test(line.replace(/`[^`]*`/g, ""))) lines.push(i + 1);
  });
  return lines;
}

export class StripError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/**
 * Able's placeholder names, { name, handle }, read from the clone: the title
 * of its AGENTS.md and APP_HANDLE in its .github/deploy.env.
 */
export function placeholdersOf(able) {
  const read = (file) => {
    try {
      return readFileSync(path.join(able, file), "utf8");
    } catch {
      return "";
    }
  };
  const name = /^# (.+)$/m.exec(read("AGENTS.md"))?.[1].trim();
  const handle = /^APP_HANDLE=(\S+)$/m.exec(read(".github/deploy.env"))?.[1];
  if (!name || !handle) {
    throw new StripError(`Can't find Able's placeholder names in ${able} (the title of AGENTS.md, APP_HANDLE in .github/deploy.env).`, 2);
  }
  return { name, handle };
}

/**
 * Replaces Able's placeholder name and handle with the app's, in one pass,
 * so neither replacement is matched inside text the other put in. The
 * handle is replaced only as a whole word, and the app's names go in
 * exactly as given (a function replacement, so `$` is never a pattern).
 */
export function rename(text, placeholder, app) {
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escape(placeholder.name)}|\\b${escape(placeholder.handle)}\\b`, "g");
  return text.replace(pattern, (match) => (match === placeholder.name ? app.name : app.handle));
}

/**
 * A package.json without the npm dependencies of the Modules in `left`, as
 * configure.mjs removes them. Unchanged text if none of them is there.
 */
function dropPackages(text, file, left) {
  const workspace = path.posix.dirname(file);
  const packages = left.flatMap(([, mod]) => mod.npm[workspace] ?? []);
  if (packages.length === 0) return text;
  const matches = (dep) => packages.some((p) => (p.endsWith("*") ? dep.startsWith(p.slice(0, -1)) : dep === p));
  const pkg = JSON.parse(text);
  let changed = false;
  for (const group of ["dependencies", "devDependencies"]) {
    for (const dep of Object.keys(pkg[group] ?? {})) {
      if (matches(dep)) {
        delete pkg[group][dep];
        changed = true;
      }
    }
  }
  return changed ? `${JSON.stringify(pkg, null, 2)}\n` : text;
}

/**
 * One file as an app gets it: { text, warnings }. `able` is the root of a
 * clone of Able. Throws a StripError, whose code is the exit code, when it
 * can't.
 */
export function render(file, { able, modules = loadModules(able), keep, at, name, handle }) {
  if (path.posix.isAbsolute(file) || file === ".." || file.startsWith("../")) {
    throw new StripError(`${file}: give a path inside the clone of Able, relative to its root.`, 2);
  }
  if (at !== undefined && (at === "" || at.startsWith("-"))) throw new StripError(`"${at}" isn't a commit.`, 2);
  const missing = ownersOf(file, modules).filter((owner) => !keeps(keep, owner));
  if (missing.length > 0) {
    throw new StripError(`${file} belongs to ${missing.join(", ")}, which the app doesn't have: leave the whole file out.`, 3);
  }
  let text;
  try {
    text =
      at === undefined
        ? readFileSync(path.join(able, file), "utf8")
        : execFileSync("git", ["-C", able, "show", `${at}:${file}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    throw new StripError(`Can't read ${file}${at === undefined ? "" : ` at ${at}`}: ${error.stderr?.trim() || error.message}`, 2);
  }
  const problems = blockProblems(text);
  if (problems.length > 0) throw new StripError(`${file}: ${problems.join("; ")}`, 1);
  let out = strip(text, keep);
  const warnings = leftoverMarkers(out).map((n) => `${file}: line ${n} of the output still looks like a marker`);
  // JSON has no comments, so no markers: apply what MODULE.md says instead.
  if (file.endsWith(".json")) {
    const left = Object.entries(modules).filter(([name]) => !keep.has(name));
    if (path.posix.basename(file) === "package.json") out = dropPackages(out, file, left);
    for (const [name, mod] of left) {
      if (mod.otherEdits.includes(file)) {
        warnings.push(`${file}: without ${name}, setup also makes edits this can't: see able/modules/${name}/MODULE.md, "Edits markers can't express"`);
      }
    }
  }
  if (name !== undefined) {
    out = rename(out, placeholdersOf(able), { name, handle });
  }
  return { text: out, warnings };
}

/**
 * Parses the command line and renders the file. `defaults.able` is used
 * when there's no --able (Able's own able/strip.mjs passes its root).
 */
export function main(args, defaults = {}) {
  const usage = (problem) => {
    throw new StripError(
      `${problem}\nusage: node .claude/skills/able/strip.mjs --able <clone of Able> --modules <Modules> | none [--at <commit>] [--name "<App Name>" --handle <app-handle>] <file>`,
      2,
    );
  };
  const options = { ...defaults };
  const files = [];
  for (let i = 0; i < args.length; i += 1) {
    const key = /^--(able|modules|at|name|handle)$/.exec(args[i])?.[1];
    if (key) {
      if (args[i + 1] === undefined) usage(`${args[i]} needs a value.`);
      options[key] = args[(i += 1)];
    } else if (args[i].startsWith("--")) usage(`Unexpected argument "${args[i]}".`);
    else files.push(args[i]);
  }
  if (options.able === undefined) usage("Give --able: the path of your clone of Able.");
  const able = path.resolve(options.able);
  if (!existsSync(path.join(able, "able/modules"))) usage(`${options.able} isn't a clone of Able: it has no able/modules.`);
  const modules = loadModules(able);
  if (options.modules === undefined) usage("Give --modules: the app's Modules, from ABLE.md, or none.");
  if (files.length !== 1) usage("Give exactly one file.");
  if ((options.name === undefined) !== (options.handle === undefined)) usage("Give --name and --handle together.");
  let keep;
  try {
    keep = parseModules(options.modules, modules);
  } catch (error) {
    const optional = Object.keys(modules).filter((n) => n !== "template");
    usage(`${error.message} The Modules are ${optional.join(", ")}.`);
  }
  const file = path.posix.normalize(files[0].replaceAll(path.sep, "/")).replace(/^\.\//, "");
  return render(file, { able, modules, keep, at: options.at, name: options.name, handle: options.handle });
}

/** Runs main() as a command: prints the file, or the error and its exit code. */
export function cli(args, defaults) {
  try {
    const { text, warnings } = main(args, defaults);
    for (const warning of warnings) console.error(`warning: ${warning}`);
    process.stdout.write(text);
  } catch (error) {
    if (!(error instanceof StripError)) throw error;
    console.error(error.message);
    process.exit(error.code);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2));
}
