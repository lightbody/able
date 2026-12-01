#!/usr/bin/env node
// Checks that a change to files apps receive comes with change notes:
// able/CHANGES.md for the core, able/modules/<name>/CHANGES.md for a
// module. Apps read those notes when they pull in what's new.
//
// Changes apps never receive need none: files the `template` module owns,
// and lines only inside `able:begin template` blocks. For a change apps
// receive but that's too small to tell them about, a commit in the PR can
// say so with a trailer, which this prints:
//
//   No-change-notes: <why apps don't need to hear about it>
//
//   node able/changes-check.mjs <base ref>     e.g. origin/main

import { execFileSync } from "node:child_process";
import { loadModules, onlyTemplateChanged, ownersOf, root } from "./lib.mjs";

const base = process.argv[2];
if (!base) {
  console.error("usage: node able/changes-check.mjs <base ref>");
  process.exit(2);
}
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const fork = git("merge-base", base, "HEAD").trim();
const changed = git("diff", "--name-only", `${fork}...HEAD`).split("\n").filter(Boolean);
const show = (rev, file) => {
  try {
    return git("show", `${rev}:${file}`);
  } catch {
    return undefined; // not there: added or deleted
  }
};

const waived = [...git("log", "--format=%B", `${fork}..HEAD`).matchAll(/^No-change-notes:[ \t]*(\S.*)$/gm)];
if (waived.length > 0) {
  console.log("able changes-check: no change notes needed, a commit says:");
  for (const [, why] of waived) console.log(`  ${why}`);
  process.exit(0);
}
const modules = loadModules();

const needed = new Set();
for (const file of changed) {
  const owners = ownersOf(file, modules);
  if (owners.includes("template")) continue;
  if (onlyTemplateChanged(show(fork, file), show("HEAD", file), git("diff", "-U0", `${fork}...HEAD`, "--", file))) continue;
  // A file several modules need is noted under the last one listed.
  needed.add(owners.length === 0 ? "able/CHANGES.md" : `able/modules/${owners[owners.length - 1]}/CHANGES.md`);
}
const missing = [...needed].filter((notes) => !changed.includes(notes));
if (missing.length > 0) {
  console.error("This change touches files that apps receive, without change notes. Add an entry to:");
  for (const notes of missing) console.error(`  ${notes}`);
  console.error("See able/CHANGES.md for how to write one. If apps don't need to hear about this change, say");
  console.error("why in a commit trailer instead: No-change-notes: <why>");
  process.exit(1);
}
console.log(`able changes-check: ${needed.size} set(s) of notes needed, all present.`);
