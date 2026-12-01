# Plan: Modules can be added to an app that's already live

Status: approved; being built
Spec: none (Able's own work gets a Plan only). Issue #36.

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Billing, analytics, LLM, email and the like will mostly arrive
in apps already in Production,
through the `able` skill's "Adding a Module",
not by being picked in playbook step 1.
Every Module's `SETUP.md` was written for a new app.
This PR makes "add it later" a first-class path:
a written checklist for Module authors,
a skill section that follows it,
the five existing `SETUP.md` files brought in line,
and a CI check so a missed config value can't pass unnoticed.

## What I found

- **A missed config value is silent.**
  A PR that adds a Module is meant to fill in all its config before it
  merges. If one is missed, `deploy-config.yml` prints a notice and the
  deploy jobs skip themselves. GitHub counts a skipped job as passing,
  so CI stays green while nothing deploys, the Production frontend
  included, since the gate is all-or-nothing.
- **Some steps assume setup order.**
  `observability` step 5 says `deploy.env` is "still empty until step 8",
  and that step 8's rename fixes `faro-app.yaml`.
  After setup, `deploy.env` is full and no rename runs.
- **Steps that are already idempotent:**
  most Claude Code Token checks ("if the Agent Environment already has a
  credential…"), Neon's "adopt an existing project",
  the WorkOS JWT template merge,
  and `deploy-backend` creating the Fly app if it's missing.
- **Open Previews already pick a new Module up.**
  `pull_request` workflows run on GitHub's merge of the PR into `main`,
  and `preview.yml` creates a Preview's resources (Fly app, Neon branch)
  on every push, not only when the PR opens.
- **Migrations are numbered and applied in name order.**
  `migrate.ts` applies every file not yet in `_migrations`, sorted by
  name. A Module's `002_…` added to an app already at `005_…` would run
  last while its name says second, and two Modules' `003_…` would
  collide. No Module has a migration yet, but LLM and billing will.

## Approach

- **The checklist** goes in `able/README.md` (template-only, so new
  apps never read it), as a section "Modules are added to live apps
  too", next to "Rules for changing Able". For Module authors:
  - Every `SETUP.md` step is idempotent:
    it checks for what the app already has, and skips or adopts it.
  - A Module's config is all filled in by the PR that adds it.
    CI fails a PR that leaves a value empty in a live app.
  - Migrations are safe against existing data
    (additive; no `NOT NULL` without a default on an existing table),
    and a Module's migrations have no number:
    `<module>_<what>.sql`. The `able` skill gives each one the app's
    next number when it brings it over.
    `postgres`'s `001_initial.sql` and `002_greeting_author.sql`
    stay numbered: they're always an app's first migrations.
    `configure.mjs` should number them at setup too, but no Module has
    one yet to test it with, so the README says that comes with the
    first Module that ships a migration.
  - What a Preview needs is created on every deploy,
    not only when the PR opens.
  - `SETUP.md` says in a line what users of a live app will notice
    when it's merged.
- **Each `SETUP.md` gets one section, "Adding it to a live app"**,
  at the end (before "Limited network access"), opening with
  "Skip this during setup". (Moved from the top while building it:
  setup reads a file from the top, and this keeps it out of the way.)
  It says only what differs after setup: which playbook steps apply,
  what's already there to skip, and what users will notice, in a line.
  The existing steps' wording stays as it is,
  so a new setup reads nothing new.
  `custom-domain` already runs last, so its section is short.
- **The `able` skill's "Adding a Module"** follows the checklist:
  read that section; fill in every `deploy.env` value and CI Token
  in the same PR; number the Module's migrations;
  check the Module on the PR's Preview before the user merges;
  tell the owner what users will notice;
  then the Production checks after merge.
- **CI: a live app can't merge empty deploy config.**
  In `deploy-config.yml`, on a pull request, if the base branch's
  `deploy.env` has no empty values but the PR's has some, fail and name
  them, instead of skipping. A new app mid-setup (empty on `main`) and
  Able itself are unaffected.
- **Change notes:** `able/CHANGES.md` for the skill and CI change,
  and each Module's `CHANGES.md` for its `SETUP.md`.

## Files

- `able/README.md`: the checklist section.
- `.claude/skills/able/SKILL.md`: "Adding a Module" follows it.
- `able/modules/{backend,auth,postgres,observability,custom-domain}/SETUP.md`:
  "Adding it to a live app".
- `.github/workflows/deploy-config.yml`: the live-app check.
- `able/CHANGES.md` and each Module's `CHANGES.md`: entries.

## Verification

- `node able/lint.mjs` and `node --test able/*.test.mjs`.
- `able/check.sh none` and `all`, since the docs are marked.
- The CI check's script, run locally against a complete base file and
  an emptied PR file (fails), and against Able's own (skips).
  On this PR, Able's `deploy.env` is empty on `main`, so it must skip as
  before.
- A critical read of each `SETUP.md` as an agent setting up a new app
  would: anywhere the change adds steps or could confuse.
- No automated "add a Module later" test: later, as a sub-agent run
  from a session rather than CI.
