#!/usr/bin/env node
// Prints one of Able's files as an app with the given Modules gets it: the
// blocks and lines of Modules it doesn't have dropped, the markers of those
// it has stripped, and optionally the placeholders renamed. It uses the
// same code as configure.mjs (strip() in lib.mjs), so the two agree.
//
// Apps don't carry it: the `able` skill runs it from its scratch clone of
// Able, on each file it brings over.
//
//   node <clone>/able/strip.mjs --modules backend,auth AGENTS.md
//   node <clone>/able/strip.mjs --modules none --at <commit> README.md
//   node <clone>/able/strip.mjs --modules backend --name "Todoable" --handle todoable SECRETS.md
//
// <file> is a path relative to Able's root (the clone this script is in),
// since which Modules own a file depends on where it is. --at reads it as it
// was at that Able commit, through git, so this script does the stripping
// even for commits from before it existed; which Modules own a file still
// comes from this clone's manifests.
//
// The file goes to stdout, exactly. Nothing in the clone changes.
// Exit codes: 0 done (a warning on stderr for a line that still looks like a
// marker: a malformed one); 1 a block that doesn't open and close properly;
// 2 a usage error; 3 the app shouldn't have this file at all (a Module that
// owns it isn't kept), with the Modules on stderr.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { blockProblems, keeps, leftoverMarkers, loadModules, ownersOf, parseModules, root, strip } from "./lib.mjs";

export class StripError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/**
 * One file as an app gets it: { text, warnings }. Throws a StripError, whose
 * code is the exit code, when it can't.
 */
export function render(file, { modules = loadModules(), keep, at, name, handle }) {
  const missing = ownersOf(file, modules).filter((owner) => !keeps(keep, owner));
  if (missing.length > 0) {
    throw new StripError(`${file} belongs to ${missing.join(", ")}, which the app doesn't have: leave the whole file out.`, 3);
  }
  let text;
  try {
    text =
      at === undefined
        ? readFileSync(path.join(root, file), "utf8")
        : execFileSync("git", ["show", `${at}:${file}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    throw new StripError(`Can't read ${file}${at === undefined ? "" : ` at ${at}`}: ${error.stderr?.trim() || error.message}`, 2);
  }
  const problems = blockProblems(text);
  if (problems.length > 0) throw new StripError(`${file}: ${problems.join("; ")}`, 1);
  let out = strip(text, keep);
  const warnings = leftoverMarkers(out).map((n) => `${file}: line ${n} of the output still looks like a marker`);
  if (name !== undefined) out = out.replaceAll("My App", name).replaceAll("myapp", handle);
  return { text: out, warnings };
}

function main(args) {
  const modules = loadModules();
  const optional = Object.keys(modules).filter((n) => n !== "template");
  const usage = (problem) => {
    throw new StripError(
      `${problem}\nusage: node able/strip.mjs --modules ${optional.join(",")} | none [--at <commit>] [--name "<App Name>" --handle <app-handle>] <file>`,
      2,
    );
  };
  const options = {};
  const files = [];
  for (let i = 0; i < args.length; i += 1) {
    const key = /^--(modules|at|name|handle)$/.exec(args[i])?.[1];
    if (key) {
      if (args[i + 1] === undefined) usage(`${args[i]} needs a value.`);
      options[key] = args[(i += 1)];
    } else if (args[i].startsWith("--")) usage(`Unexpected argument "${args[i]}".`);
    else files.push(args[i]);
  }
  if (options.modules === undefined) usage("Give --modules: the app's Modules, from ABLE.md, or none.");
  if (files.length !== 1) usage("Give exactly one file.");
  if ((options.name === undefined) !== (options.handle === undefined)) usage("Give --name and --handle together.");
  let keep;
  try {
    keep = parseModules(options.modules, modules);
  } catch (error) {
    usage(error.message);
  }
  const file = path.posix.normalize(files[0].replaceAll(path.sep, "/")).replace(/^\.\//, "");
  return render(file, { modules, keep, at: options.at, name: options.name, handle: options.handle });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { text, warnings } = main(process.argv.slice(2));
    for (const warning of warnings) console.error(`warning: ${warning}`);
    process.stdout.write(text);
  } catch (error) {
    if (!(error instanceof StripError)) throw error;
    console.error(error.message);
    process.exit(error.code);
  }
}
