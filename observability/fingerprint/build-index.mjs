#!/usr/bin/env node
// Builds the source map index for each chunk of the frontend's build, then
// deletes the source maps, so they're never deployed.
//
//   node observability/fingerprint/build-index.mjs frontend/dist frontend/sourcemap-index
//
// Run it from the repo root: the index names files relative to it
// (frontend/src/chores/Today.tsx). For each dist/assets/<chunk>.js.map it
// writes <out>/assets/<chunk>.js.json, the path the chunk is served at, which
// the telemetry proxy (frontend/functions/telemetry/collect.ts) looks up for
// each frame of a browser stack.
//
// An index is much smaller than its map: no source text, no columns, only
// what a stack frame needs. Each row is a range of the bundle, from
// [line, column] up to the next row:
//
//   { "v": 1, "files": [...], "names": [...],
//     "rows": [[line, column, file, name, original line], ...] }
//
// file and name index into "files" and "names"; -1 is "unknown" (bundler
// code with no source) or "no name" (an anonymous function outside any named
// one). Library code collapses to one file per package
// (node_modules/react-dom), with no names or lines.
//
// Function names come from the source itself, parsed with TypeScript:
// `function f`, `Class.method`, `const f = () => ...`. An anonymous
// function is named after the function around it, `Outer › <anonymous>`,
// which reads well in a stack but isn't a real name to the fingerprint.

import { readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import { SourceMapConsumer } from "source-map-js";
import ts from "typescript";

export const INDEX_VERSION = 1;

/** The package a node_modules path belongs to: node_modules/react-dom, node_modules/@scope/pkg. */
function libraryFile(file) {
  const rest = file.slice(file.lastIndexOf("node_modules/") + "node_modules/".length);
  const parts = rest.split("/");
  return `node_modules/${parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0]}`;
}

function scriptKind(file) {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** A function's own name, if the source gives it one. */
function ownName(node) {
  const parent = node.parent;
  const className = (cls) => (cls && cls.name ? `${cls.name.text}.` : "");
  if (ts.isConstructorDeclaration(node)) return node.parent.name?.text ?? null;
  if (node.name && (ts.isIdentifier(node.name) || ts.isPrivateIdentifier(node.name))) {
    const inClass = ts.isClassLike(parent) ? className(parent) : "";
    return inClass + node.name.text;
  }
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  if (parent && ts.isPropertyDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return className(parent.parent) + parent.name.text;
  }
  if (parent && ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  return null;
}

/** Every function in one source file, with its start, end and display name. */
function functionsOf(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const found = [];
  const visit = (node, outer) => {
    let name = outer;
    if (ts.isFunctionLike(node) && node.body) {
      const own = ownName(node);
      name = own ?? (outer ? `${outer.replace(/ › <anonymous>$/, "")} › <anonymous>` : null);
      found.push({ start: node.getStart(sf), end: node.end, name });
    }
    ts.forEachChild(node, (child) => visit(child, name));
  };
  visit(sf, null);
  return { sf, found };
}

/** The innermost function around a position. */
function enclosing(fns, line, column) {
  let pos;
  try {
    pos = fns.sf.getPositionOfLineAndCharacter(line - 1, column);
  } catch {
    return null;
  }
  let best = null;
  for (const f of fns.found) {
    if (f.start <= pos && pos < f.end && (!best || f.start >= best.start)) best = f;
  }
  return best ? best.name : null;
}

/** The index of one chunk, from its source map. `root` is what files are relative to. */
export function buildIndex(map, mapDir, root) {
  const consumer = new SourceMapConsumer(map);
  const files = [];
  const names = [];
  const idx = (list, value) => {
    let i = list.indexOf(value);
    if (i < 0) i = list.push(value) - 1;
    return i;
  };

  // Each source: its repo-relative path, and its functions unless it's a library.
  const sources = new Map();
  consumer.sources.forEach((source, i) => {
    const abs = path.resolve(mapDir, map.sourceRoot ?? "", map.sources[i]);
    const rel = path.relative(root, abs).split(path.sep).join("/");
    const library = rel.includes("node_modules/");
    const text = consumer.sourceContentFor(source, true);
    sources.set(source, {
      file: library ? libraryFile(rel) : rel,
      library,
      fns: library || text == null ? null : functionsOf(rel, text),
    });
  });

  const rows = [];
  let lastKey = null;
  let lastLine = -1;
  consumer.eachMapping((m) => {
    let row;
    const src = m.source == null ? null : sources.get(m.source);
    if (!src) {
      row = [m.generatedLine, m.generatedColumn, -1, -1, 0];
    } else if (src.library) {
      row = [m.generatedLine, m.generatedColumn, idx(files, src.file), -1, 0];
    } else {
      const name = src.fns ? enclosing(src.fns, m.originalLine, m.originalColumn) : null;
      row = [m.generatedLine, m.generatedColumn, idx(files, src.file), name == null ? -1 : idx(names, name), m.originalLine];
    }
    const key = `${row[2]}:${row[3]}:${row[4]}`;
    if (key === lastKey && m.generatedLine === lastLine) return;
    rows.push(row);
    lastKey = key;
    lastLine = m.generatedLine;
  });
  return { v: INDEX_VERSION, files, names, rows };
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function main([distDir, outDir]) {
  if (!distDir || !outDir) {
    console.error("usage: build-index.mjs <dist dir> <out dir>");
    process.exit(2);
  }
  const root = process.cwd();
  const all = walk(distDir);
  let count = 0;
  for (const mapFile of all.filter((f) => f.endsWith(".js.map"))) {
    const map = JSON.parse(readFileSync(mapFile, "utf8"));
    const index = buildIndex(map, path.dirname(mapFile), root);
    const served = path.relative(distDir, mapFile).slice(0, -".map".length);
    const out = path.join(outDir, `${served}.json`);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(index));
    count++;
    console.log(`${served}: ${index.rows.length} ranges, ${index.files.length} files, ${index.names.length} names`);
  }
  // The maps hold the app's source: they're never deployed.
  for (const f of all.filter((f) => f.endsWith(".map"))) rmSync(f);
  const left = walk(distDir).filter((f) => f.endsWith(".map"));
  if (left.length > 0) {
    console.error(`source maps left in ${distDir}: ${left.join(", ")}`);
    process.exit(1);
  }
  console.log(`${count} indexes in ${outDir}; source maps removed from ${distDir}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
