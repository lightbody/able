# Plan: Modules own named folders, not generic ones

Status: draft, awaiting approval
Spec: none (Able's own tooling, issue #78)

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

A `MODULE.md` entry ending in `/` gives the Module everything under that
folder, including files added later.
Two entries list generic folders that core files could land in:
`scripts/` (`observability`) and `frontend/src/pages/` (`auth`).
A core file added there would be deleted from every app without that
Module, and nothing would say so.

This PR lists those two by file, and makes lint refuse a generic folder
entry, so the next one is caught when it's written.

## Approach

- `observability` lists `scripts/gcx` instead of `scripts/`.
- `auth` lists `frontend/src/pages/Landing.tsx`
  instead of `frontend/src/pages/`.
- Every other folder entry stays whole. Each is named for what it holds
  (`backend/`, `shared/`, `observability/`, `site/`, `able/`,
  `backend/migrations/`, the `.github/actions/<name>/` folders and the
  `.claude/skills/<name>/` folders), so a file added there belongs to
  that Module anyway.
- `lint.mjs` fails a folder entry whose last part is a generic name,
  from a fixed list (decided in review).
  Generic folder names in Able today, where another Module or core
  could add a file:
  - top level: `.github`, `.claude`, `frontend`, `e2e`, `docs`, `scripts`;
  - under `.github` and `.claude`: `workflows`, `actions`, `skills`,
    `hooks`, `ISSUE_TEMPLATE`;
  - in code: `src`, `pages`, `routes`, `test`, `tests`, `support`,
    `public`;
  - in docs: `specs`, `plans`, `templates`.
  Plus common names not in Able yet, so a new one is caught too:
  `components`, `lib`, `utils`, `assets`, `styles`.
  The check matches the folder's last part, so `frontend/src/pages/` and
  `scripts/` fail, and `.claude/skills/health-check/` passes.
  The message names the entry and says to list its files instead.
- `able/README.md` gets one sentence under "Rules for changing Able":
  list a folder whole only when it's named for what the Module brings,
  and a file at a time in a folder core could use.
- The stripper stays at `.claude/skills/able/strip.mjs`: it's the
  `able` skill's own tool, and moving it would cost every app a change
  note and a step for no gain (decided in review).
- No change notes: `able/` is the `template` Module, so apps receive
  none of these files. Ownership of every file apps receive is the same
  before and after (checked below).

## Files

- `able/modules/observability/MODULE.md`: `scripts/` → `scripts/gcx`.
- `able/modules/auth/MODULE.md`: `frontend/src/pages/` →
  `frontend/src/pages/Landing.tsx`.
- `able/lint.mjs`: the generic-folder check, in the manifest loop.
- `able/README.md`: the sentence above.

## Verification

- `node able/lint.mjs` passes, and fails with the old `scripts/` entry
  put back (checked by hand, then reverted).
- A before/after diff of `ownersOf()` for every tracked file shows no
  change, so no app gains or loses a file.
- `able/check.sh none` and `able/check.sh observability`: the
  combinations where `scripts/gcx` and the auth page come and go.
- CI's usual combinations.

## Open questions

None.
