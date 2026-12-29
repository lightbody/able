# Plan: No stale text in static-site apps

Status: draft, awaiting approval
Issue: #27
Spec: none (Able's own work has no Spec)

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by a review or a line comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

An app made with few Modules, such as a static site,
gets a README, `AGENTS.md` and `SECRETS.md` that are true of it.

## What's still stale

Checked by configuring a copy of `main` with `--modules none`:

1. **README's "Hello world … working end to end": still there.**
2. **README's test command: already fixed.**
   The README now says `npm test --workspace=frontend`,
   and it passes in a static site (1 file, 6 tests):
   `frontend/src/privacy.test.ts` is core, so there's always a test.
   `able/check.sh none` runs it in CI too.
   Nothing to do, and no `--passWithNoTests`,
   which would hide a run that wrongly finds no tests.
3. **The custom domain's DNS and Zone permissions: still there,**
   in one place in `AGENTS.md` and two in `SECRETS.md`.

## Approach

### README's opening

- Reword it so it's true of every app, with no marker:

  > A new app, set up and deployed, with no features of its own yet.
  > Replace this with what the app does as features land.

### The custom domain's lines

- Mark them `able:only custom-domain`, like any other Module's lines.
- The issue says `configure.mjs` can't strip them,
  because the Module owns no files. It can:
  markers need only the Module's name.
  `custom-domain` is chosen in step 1 and passed to `--modules`
  in step 8, so waiting until step 11 isn't a problem.
  Tried in a scratch copy: the marked lines go with `none`
  and stay with `custom-domain`.
- `SECRETS.md`'s "During setup some of them start wider" ends in a colon,
  and its list would be empty in a static site.
  Reword it as a full sentence that needs no list after it,
  and make each bullet stand on its own.
- The Zone row in `SECRETS.md` will also say it applies only when
  the domain's DNS is on Cloudflare in the same account:
  otherwise setup never adds that policy.
- Keep the README's "To move it (e.g. to a custom domain)".
  It tells an app without a domain how to get one.

### What marking them brings

- `custom-domain` then has something to build, so by the rule in
  `able/README.md` it gets a CI job of its own: 17 instead of 16.
  It builds the same code as `none`, but checks the marked text.
- A `mentions:` pattern (`\bDNS\b`) in its `MODULE.md`,
  so `able/check.sh` fails if an app without the Module
  mentions a domain's DNS again.

## Files

- `README.md`: the opening.
- `AGENTS.md`: the Cloudflare entry in the token hosts list.
- `SECRETS.md`: the Zone row, the DNS bullet and the sentence above it.
- `able/modules/custom-domain/MODULE.md`: `mentions:`,
  and that it now has marked lines.
- `able/modules/custom-domain/SETUP.md`: "Adding it to a live app"
  says `SECRETS.md` already has the Zone row. It won't any more:
  adding the Module brings it.
- `able/README.md`: it names `custom-domain` as the example
  of a Module with no markers and no CI job.
- `able/combinations.test.mjs`: the new combination.
- `able/CHANGES.md` and `able/modules/custom-domain/CHANGES.md`:
  change notes. They tell a live app that has a domain, but whose
  `ABLE.md` doesn't list the Module, to keep these lines.

## Verification

- `node able/lint.mjs`, `node --test able/*.test.mjs`
  and `node able/changes-check.mjs origin/main`.
- `able/check.sh none`, `custom-domain` and `all`.
- Read the three files as `none`, `custom-domain` and `all` get them,
  with `able/strip.mjs`: no cut sentences or empty lists.
- CI's combinations. Able has no Preview to check.

## Open questions

1. Mark the custom domain's lines, or edit them in step 11?
   Recommended: mark them.
2. Is the README's new opening right?
   Recommended: the wording above.
