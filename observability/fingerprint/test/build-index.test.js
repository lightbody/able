// The index, end to end: a minified Vite build of a small app, its real
// stack traces from Node, and each frame mapped back to its source.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildIndex } from "../build-index.mjs";
import { lookupFrame } from "../index.js";

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixture");
let out;
let bundle;
let mapFile;

beforeAll(async () => {
  out = mkdtempSync(path.join(tmpdir(), "fingerprint-index-"));
  await build({
    root: fixture,
    logLevel: "silent",
    build: {
      outDir: out,
      sourcemap: "hidden",
      rolldownOptions: {
        input: path.join(fixture, "src/main.ts"),
        preserveEntrySignatures: "exports-only",
        // As frontend/vite.config.ts: no inlining, so every function keeps its frame.
        output: { entryFileNames: "assets/[name]-[hash].js", minify: { compress: false, mangle: true } },
      },
    },
  });
  const assets = readdirSync(path.join(out, "assets"));
  bundle = path.join(out, "assets", assets.find((f) => f.endsWith(".js")));
  mapFile = `${bundle}.map`;
}, 30_000);

afterAll(() => rmSync(out, { recursive: true, force: true }));

/** Runs one export of the built bundle, and maps its stack with the index. */
async function mappedStack(name) {
  const index = buildIndex(JSON.parse(readFileSync(mapFile, "utf8")), path.dirname(mapFile), fixture);
  const mod = await import(pathToFileURL(bundle).href);
  let err;
  try {
    mod[name]();
  } catch (e) {
    err = e;
  }
  // "at u (/tmp/…/main-abc.js:1:58)" or "at /tmp/…/main-abc.js:1:90": the bundle's frames only
  return err.stack
    .split("\n")
    .filter((l) => l.includes(path.basename(bundle)))
    .map((l) => /at (?:(.+?) \()?\S+?:(\d+):(\d+)\)?$/.exec(l))
    .filter(Boolean)
    .map(([, fn, line, col]) => ({ minified: fn ?? "", ...lookupFrame(index, Number(line), Number(col)) }));
}

describe("the source map index", () => {
  it("is built from a minified bundle", () => {
    expect(readFileSync(bundle, "utf8")).not.toContain("handleSave");
  });

  it("maps each frame to its original file, function and line", async () => {
    const frames = await mappedStack("runChores");
    expect(frames.map(({ file, fn, line }) => ({ file, fn, line }))).toEqual([
      { file: "src/chores/today.ts", fn: "handleSave", line: 2 },
      { file: "src/chores/today.ts", fn: "completeTask", line: 6 },
      { file: "src/main.ts", fn: "runChores", line: 5 },
    ]);
  });

  it("tells two functions of one name in two files apart, and names class methods", async () => {
    const frames = await mappedStack("runWishlist");
    expect(frames.slice(0, 2).map(({ file, fn }) => ({ file, fn }))).toEqual([
      { file: "src/wishlist/items.ts", fn: "handleSave" },
      { file: "src/wishlist/items.ts", fn: "WishlistStore.redeem" },
    ]);
  });

  it("names an anonymous function after the one around it", async () => {
    const frames = await mappedStack("runAnonymous");
    expect(frames[0]).toMatchObject({ file: "src/main.ts", fn: "runAnonymous › <anonymous>" });
  });

  it("keeps no source text", () => {
    const index = buildIndex(JSON.parse(readFileSync(mapFile, "utf8")), path.dirname(mapFile), fixture);
    expect(JSON.stringify(index)).not.toContain("could not save");
  });
});
