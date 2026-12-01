// Tests for which changes need change notes (able/changes-check.mjs):
// templateLines() and onlyTemplateChanged() in able/lib.mjs.
// Run: node --test able/*.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { onlyTemplateChanged, templateLines } from "./lib.mjs";

/** `git diff -U0` from `before` to `after`, as changes-check reads it. */
function diff(before, after) {
  const dir = mkdtempSync(path.join(tmpdir(), "changes-"));
  try {
    writeFileSync(path.join(dir, "a"), before ?? "");
    writeFileSync(path.join(dir, "b"), after ?? "");
    try {
      return execFileSync("git", ["diff", "--no-index", "-U0", "a", "b"], { cwd: dir, encoding: "utf8" });
    } catch (e) {
      return e.stdout; // exit code 1: they differ
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const changedOnlyTemplate = (before, after) => onlyTemplateChanged(before, after, diff(before, after));

const doc = ["# Doc", "<!-- able:begin template -->", "Able only.", "<!-- able:end -->", "For apps.", ""].join("\n");

test("templateLines covers template blocks, their markers, and able:only template", () => {
  assert.deepEqual([...templateLines(doc)], [2, 3, 4]);
  assert.deepEqual([...templateLines("a\nb <!-- able:only template -->\nc\n")], [2]);
  const nested = "<!-- able:begin template -->\n<!-- able:begin auth -->\nx\n<!-- able:end -->\ny\n<!-- able:end -->\nz\n";
  assert.deepEqual([...templateLines(nested)], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...templateLines("<!-- able:begin auth -->\nx\n<!-- able:end -->\n")], []);
});

test("a change inside a template block needs no notes", () => {
  assert.equal(changedOnlyTemplate(doc, doc.replace("Able only.", "Able only, reworded.")), true);
  assert.equal(changedOnlyTemplate(doc, doc.replace("Able only.", "Able only.\nAnd more.")), true);
  assert.equal(changedOnlyTemplate(doc, doc.replace("Able only.\n", "")), true);
});

test("a change apps receive needs notes", () => {
  assert.equal(changedOnlyTemplate(doc, doc.replace("For apps.", "For apps, reworded.")), false);
  assert.equal(changedOnlyTemplate(doc, doc.replace("# Doc", "# Doc\nNew line.")), false);
  assert.equal(changedOnlyTemplate(doc, doc + "Appended.\n"), false);
  // Both at once still needs them.
  assert.equal(changedOnlyTemplate(doc, doc.replace("Able only.", "X").replace("For apps.", "Y")), false);
});

test("moving a line out of a template block needs notes", () => {
  const moved = ["# Doc", "<!-- able:begin template -->", "<!-- able:end -->", "Able only.", "For apps.", ""].join("\n");
  assert.equal(changedOnlyTemplate(doc, moved), false);
});

test("a new or deleted file outside the template needs notes", () => {
  assert.equal(changedOnlyTemplate(undefined, "x\n"), false);
  assert.equal(changedOnlyTemplate("x\n", undefined), false);
});
