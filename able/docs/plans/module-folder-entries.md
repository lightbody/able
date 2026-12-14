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
  from a short fixed list:
  `scripts`, `pages`, `components`, `src`, `lib`, `utils`, `hooks`,
  `test`, `tests`, `support`, `docs`, `e2e`, `.github`, `.claude`,
  `actions`, `workflows`, `skills`.
  The message says to list the files instead (see Open questions).
- `able/README.md` gets one sentence under "Rules for changing Able":
  list a folder whole only when it's named for what the Module brings,
  and a file at a time in a folder core could use.
- The stripper stays at `.claude/skills/able/strip.mjs` (see Open
  questions).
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

1. How should lint judge a folder entry?
   Recommended: the fixed list of generic names above. It's simple and
   catches both cases in #78, but a generic name it doesn't list gets
   through.
   Other options: (b) require a folder entry's last part to contain the
   Module's name, with an explicit exception list for the rest
   (`backend/`, `shared/`, `site/`, `able/`, `health-check/`,
   `factory/`, `migrations/`, `deploy-backend/`); stricter, but most
   entries would be exceptions. (c) No lint, just the two manifest
   fixes and the README sentence.
2. Move the stripper to `scripts/` now that it would stay core?
   Recommended: no. It's the `able` skill's own tool, apps already have
   it at `.claude/skills/able/strip.mjs` after #77, and moving it means
   a change note and a step for every app, for no gain.
   Other option: move it, with a change note, and keep a stub at the old
   path for one release.
