#!/usr/bin/env node
// Lists the combinations of modules CI builds, with able/check.sh. See
// combinations() in able/lib.mjs for which ones, and why.
//
//   node able/combinations.mjs            # each one, with why it's there
//   node able/combinations.mjs --json     # the matrix for .github/workflows/able.yml

import { readFileSync } from "node:fs";
import path from "node:path";
import { combinations, isText, loadModules, root, trackedFiles } from "./lib.mjs";

const files = trackedFiles()
  .filter(isText)
  .map((file) => ({ path: file, text: readFileSync(path.join(root, file), "utf8") }));
const list = combinations(loadModules(), files);

if (process.argv[2] === "--json") {
  console.log(JSON.stringify({ include: list.map(({ name, modules }) => ({ name, modules })) }));
} else if (process.argv[2] === undefined || process.argv[2] === "--explain") {
  for (const { name, reasons } of list) {
    console.log(name);
    for (const reason of reasons.slice(0, 5)) console.log(`  ${reason}`);
    if (reasons.length > 5) console.log(`  ...and ${reasons.length - 5} more`);
  }
  console.log(`\n${list.length} combinations. Run one with: able/check.sh <name>`);
} else {
  console.error("usage: node able/combinations.mjs [--json | --explain]");
  process.exit(2);
}
