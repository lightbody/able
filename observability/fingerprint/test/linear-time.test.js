// Anyone can send the telemetry proxy an error report, so long inputs must
// not take long: time grows in proportion to the input's length, never with
// its square. Each input here is the worst case for one step. The regular
// expressions these steps once used took from 2 seconds to over 45 on them.
// All finish in milliseconds now; the limit is loose for a busy machine.
import { describe, expect, it } from "vitest";
import { canonicalMessage, normalizeFile, normalizeFn, parseV8Stack } from "../index.js";

const LENGTH = 200_000;
const LIMIT_MS = 500;
const long = (part) => part.repeat(Math.ceil(LENGTH / part.length));

const cases = [
  ["an address with no domain", canonicalMessage, long("a")],
  ["V8's null access, never closed", canonicalMessage, long("Cannot read property of null (reading '")],
  ["Safari's null access, never closed", canonicalMessage, long("null is not an object (evaluating '")],
  ["Firefox's null access, never finished", canonicalMessage, long("can't access property , ")],
  ["a file of question marks", normalizeFile, `${long("?")}\n`],
  ["a file with one long name", normalizeFile, long("a")],
  ["a file of src/ folders", normalizeFile, `${long("a/src/")}\n`],
  ["a function name with a long gap", normalizeFn, `x${long(" ")}x`],
  ["a function name of open aliases", normalizeFn, long("[as ")],
  ["a frame of open parentheses", parseV8Stack, `at ${long("x (")}\r`],
];

describe("long inputs finish quickly", () => {
  for (const [name, run, input] of cases) {
    it(name, () => {
      const start = performance.now();
      run(input);
      expect(performance.now() - start).toBeLessThan(LIMIT_MS);
    });
  }
});
