# Plan: CI tests the Module combinations that can interact

Status: draft, awaiting approval
Spec: none (Able's own tooling). Issue: #35, part of the roadmap #31.

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

`.github/workflows/able.yml` hard-codes all 8 valid combinations of
Modules.
That list doubles with each new Module, and the roadmap adds about nine.
Replace it with a list computed from the repo on every run:
small enough to stay roughly linear in the number of Modules,
and still catching the ways Modules actually break each other.
Today's computed list must come out as exactly today's 8, so nothing
is lost now.

## Why the issue's pair rule needs narrowing

The issue proposes a job for every pair of Modules that touch the same
file.
Measured on today's repo, every pair already does:
`AGENTS.md`, `README.md`, `.github/deploy.env`,
`backend/src/server.ts` and `backend/src/main.ts` carry lines for nearly
every Module.
Each new Module adds its registration line to the same files, so with
~14 Modules that rule gives up to ~90 pair jobs: quadratic.

Most of those pairs can't break each other.
The ways a combination fails are:

1. A Module's code uses something another Module removes
   (A on, B off): an import, a type, a file.
2. Code left unused once its users are removed (all of them off).
3. A word naming a Module's service left in an app without it
   (the `mentions` check).
4. Code that exists only when two Modules are both present,
   which can reference a third (A and B on, C off).

`none`, every Module, and each Module alone (with what it requires)
already cover every pair in all four on/off states, which catches 1–3.
Pair jobs only add something for case 4.
So pairs run only where such code exists.

## Approach

- **The list.** Deduplicated, in this order:
  - `none`, and every Module together;
  - each Module with its dependency closure (`requires`, recursively);
  - each **conjunction**: the closure of A ∪ B, for every pair A, B
    where code exists only when both are present.
    That's a marker naming both (`able:begin auth,postgres`),
    a marker for A inside B's block,
    or a marker for A in a file B owns.
    A pair already implied by one Module's closure adds nothing
    (`auth` in a `backend` file is just `auth`).
- **Today** this gives `none`; all four together; `observability`,
  `backend`, `backend,auth`, `backend,auth,postgres` alone;
  and the conjunctions `backend,observability`
  (e.g. `able:only observability` lines in `backend/src/main.ts`)
  and `backend,auth,observability` (`backend/src/auth.ts`).
  That is today's 8 exactly. I checked this with a throwaway script.
- **Docs count too.** A marker in `AGENTS.md` nested in another
  Module's block is a conjunction like any other: the `mentions` and
  leftover-marker checks run on docs. Files that describe markers
  (`describesMarkers`) are skipped, as `lint.mjs` does.
- **Modules with nothing to build** (no files, no markers, such as
  `custom-domain`) get no job of their own, as today.
  They stay in the "every Module" job.
- **Computed at CI time from the PR's own head**, so a PR that adds a
  marker gets the combinations it creates.
  That replaces the issue's optional "combinations the files a PR
  touches": nothing extra to build.
- **"Edits markers can't express"** (code in `configure.mjs` keyed to a
  Module, editing another Module's file) are already covered by the
  single-Module jobs: `backend` alone exercises "observability's flags
  removed from `backend/package.json`".
  No special case.
- **Workflow shape.** A small `plan` job runs
  `node able/combinations.mjs --json` and outputs the matrix;
  `combinations` reads it with `fromJSON`.
  Jobs stay named `App with <modules>`, with `all` for every Module
  (its list grows too long to read).
  A final `Module combinations` job `needs` the matrix and fails if any
  leg failed, so branch protection can require one stable name.
- **`able/combinations.mjs --explain`** prints each combination with why
  it's there (which file and line made a conjunction), for reviewing a
  new Module's footprint.
- **Logic in `lib.mjs`, pure**: `closure(names, modules)` and
  `combinations(modules, files)` take data, not the filesystem,
  so they can be tested on made-up Modules.

## Files

- `able/lib.mjs`: add `closure()` and `combinations()`.
- `able/combinations.mjs` (new): prints the list, as JSON for CI or with
  reasons for people.
- `able/combinations.test.mjs` (new): `node:test` cases on synthetic
  Modules: closures, dedup, a nested marker, a multi-name marker,
  a marker in another Module's file, a Module with nothing to build.
  Plus one against the real repo asserting today's 8.
- `.github/workflows/able.yml`: the `plan` job, the computed matrix,
  the summary job; the `lint` job also runs `node --test able/`.
- `able/check.sh`: accept `all` as well as nothing; fix the
  "every valid combination" comment.
- `able/README.md`: "Every combination has to build" says which ones CI
  runs and why, and how to see them (`--explain`).
- `AGENTS.md` (template-only block): replace "CI runs all eight" with
  the computed list, and tell agents adding a Module to run
  `node able/combinations.mjs --explain` and the new ones it lists.
- `able/CHANGES.md`: a short entry, because CI requires notes for any
  `AGENTS.md` change, even in a template-only block. It says apps
  need do nothing.

## Verification

- `node --test able/` passes, including "today's list is the 8".
- `node able/lint.mjs` passes.
- `able/check.sh all` and `able/check.sh none` pass locally.
- On the PR, the Able workflow shows the `plan` job, 8 `App with …`
  jobs with the same Modules as before, and `Module combinations`
  green.
- `actionlint` on the workflow.

## Open questions

1. Is any `App with …` check required on `main`?
   I can't read branch protection from here.
   Recommended: require only the new `Module combinations` job, so
   adding a Module never changes the required names.
   You'd change that in Settings after this merges; I'll remind you.
2. Should a Module's PR fail if it creates many conjunctions,
   say more than 3 new ones, to push code into files it owns?
   Recommended: no cap now; `--explain` makes the count visible and
   the roadmap will tell us if it's needed.
