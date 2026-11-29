#!/usr/bin/env node
// Checks that every Spec criterion has an automated test, and that every
// test cites a real criterion. A criterion is a bullet in docs/specs/*.md
// that starts with its id in bold (`- **NOTES-2** ...`); a test cites it in
// its title (`it("[NOTES-2] ...")`). A criterion is exempt when it's struck
// through as removed, or says "checked by hand" with the reason.
//
//   node .github/scripts/criteria-check.mjs

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
const specs = files.filter((f) => /^docs\/specs\/[^/]+\.md$/.test(f));
const tests = files.filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f));

// Each bullet, with its continuation lines, as one string.
function bullets(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (/^\s*[-*]\s/.test(line)) out.push(line);
    else if (out.length > 0 && /^\s+\S/.test(line)) out[out.length - 1] += ` ${line.trim()}`;
    else if (out.length > 0) out.push("");
  }
  return out.filter(Boolean);
}

const criteria = new Map(); // id -> { spec, exempt }
const problems = [];
for (const spec of specs) {
  for (const bullet of bullets(readFileSync(spec, "utf8"))) {
    const m = bullet.match(/^\s*[-*]\s+(~~)?\*\*([A-Z][A-Z0-9]*-\d+)\*\*/);
    if (!m) continue;
    const id = m[2];
    if (criteria.has(id)) problems.push(`${id} is defined twice (${criteria.get(id).spec} and ${spec})`);
    const exempt = Boolean(m[1]) || /checked by hand/i.test(bullet);
    criteria.set(id, { spec, exempt });
  }
}

const cited = new Map(); // id -> first file citing it
for (const test of tests) {
  for (const m of readFileSync(test, "utf8").matchAll(/\[([A-Z][A-Z0-9]*-\d+)\]/g)) {
    if (!cited.has(m[1])) cited.set(m[1], test);
  }
}

for (const [id, { spec, exempt }] of criteria) {
  if (!exempt && !cited.has(id)) {
    problems.push(`${id} (${spec}) has no test. Cite it in a test title as [${id}], or mark it "checked by hand" with the reason.`);
  }
}
for (const [id, test] of cited) {
  if (!criteria.has(id)) problems.push(`${test} cites [${id}], which no Spec defines.`);
}

if (problems.length > 0) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
const tested = [...criteria.values()].filter((c) => !c.exempt).length;
console.log(`criteria-check: ${criteria.size} criteria in ${specs.length} Spec(s), ${tested} with tests, ${criteria.size - tested} exempt.`);
