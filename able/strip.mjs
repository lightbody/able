#!/usr/bin/env node
// Able's own way to run the stripper apps carry,
// .claude/skills/able/strip.mjs, on this checkout: the same arguments,
// with --able defaulting to this repo. See that file for what it does.
//
//   node able/strip.mjs --modules backend,auth AGENTS.md
//
// Apps made before that file existed run this from their clone of Able;
// the `able` skill now runs the app's own copy instead.

import { cli } from "../.claude/skills/able/strip.mjs";
import { root } from "./lib.mjs";

cli(process.argv.slice(2), { able: root });
