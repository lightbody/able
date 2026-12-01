#!/usr/bin/env node
// Keeps the browser tests (e2e/) honest. Fails on:
//
// - skipping a test: .skip, .fixme, .only, test.fail. A brittle test is
//   fixed, never skipped or quarantined (AGENTS.md, "Browser tests").
// - fixed waits: waitForTimeout, networkidle. Wait through web-first
//   assertions (expect(locator).toBeVisible()) instead.
// - locators by CSS class or XPath. Use getByRole, getByLabel or
//   getByText, and getByTestId only where an element has no stable
//   accessible name.
//
// There's no way to switch a rule off for one line: that's the point.
//
//   node .github/scripts/e2e-check.mjs

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const rules = [
  [/\.(skip|fixme|only)\s*\(/, "skips a test (.skip, .fixme or .only): fix the test or the app instead"],
  [/\btest\.fail\s*\(/, "marks a test as expected to fail (test.fail): fix the test or the app instead"],
  [/\bwaitForTimeout\s*\(/, "waits a fixed time (waitForTimeout): wait with a web-first assertion instead"],
  [/networkidle/, "waits for networkidle: wait with a web-first assertion instead"],
  [
    /\.locator\(\s*["'`]\s*(\.|\/\/|\(\/\/|xpath=|css=)/,
    "locates by CSS class or XPath: use getByRole, getByLabel or getByText (getByTestId as a last resort)",
  ],
];

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "e2e"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.[cm]?[jt]sx?$/.test(f));

const problems = [];
for (const file of files) {
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      for (const [pattern, why] of rules) {
        if (pattern.test(line)) problems.push(`${file}:${i + 1} ${why}\n    ${line.trim()}`);
      }
    });
}

if (problems.length > 0) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
