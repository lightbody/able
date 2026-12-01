# Plan: Modules can be added to an app that's already live

Status: draft, awaiting approval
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
and the five existing `SETUP.md` files brought in line.

## What I found

- **Half a Module's config stops every deploy, not just its own.**
  `deploy-config.yml` skips all deploy jobs
  while any value in `.github/deploy.env` is empty.
  For a new app mid-setup that's right.
  For a live app, a merged PR that adds `FLY_ORG=` empty
  would silently stop Production frontend deploys too,
  and the PR adding the Module gets no Preview at all
  until every value is filled in.
- **Some steps assume setup order.**
  `observability` step 5 says `deploy.env` is "still empty until step 8",
  and that step 8's rename fixes `faro-app.yaml`.
  After setup, `deploy.env` is full and no rename runs.
- **Some steps assume nothing is live.**
  Adding `auth` puts the whole app behind sign-in on merge:
  nothing tells the user that existing visitors will be asked to sign in.
  Adding `backend` to a static site changes what the page shows.
- **Steps that are already idempotent:**
  most Claude Code Token checks ("if the Agent Environment already has a
  credential…"), Neon's "adopt an existing project",
  the WorkOS JWT template merge,
  and `deploy-backend` creating the Fly app if it's missing.
- **Migrations:** `postgres` is the only Module with a database,
  and adding it starts a new Neon project, so its first migration
  never meets existing data. A future Module that adds tables
  to an existing database would.

## Approach

- **The checklist** goes in `able/README.md`,
  as a new section "Modules are added to live apps too",
  next to "Rules for changing Able". It's a rule for Module authors:
  - Every `SETUP.md` step is idempotent:
    it checks for what the app already has, and skips or adopts it.
  - No step depends on another core playbook step having just run
    (no "until step 8", no "the rename will fix it").
    Name the file or value directly.
  - A Module's deploy config is filled in before it's merged.
    Production never sees half of it (see the CI change below).
  - Migrations are safe against existing data:
    additive, no rewrite of a table that could already be large,
    no `NOT NULL` without a default on an existing table.
  - Open Previews keep working:
    a PR that doesn't have the Module yet must still deploy
    after `main` gets it (e.g. a new required secret
    is read only when the code that needs it is there).
  - Say what users of the live app will notice on merge
    (sign-in appearing, a new section on the page), in `SETUP.md`,
    so the agent can tell the owner before merging.
- **Each `SETUP.md` gets an "Adding it to a live app" section**
  at the top, short, saying only what differs after setup:
  which playbook steps apply
  (2, 4, 5, 6, 8, 9, 10, and 11 if there's a Custom Domain;
  1 only where it picks a region),
  what's already there to skip,
  and what users will notice.
  Plus the in-place fixes above (`observability` step 5's wording).
  `custom-domain` already runs last, so it gets one line.
- **The `able` skill's "Adding a Module"** follows the checklist:
  read that section first; fill in every `deploy.env` value
  and CI Token in the same PR before marking it ready;
  check the Module on the PR's Preview before the user merges;
  tell the owner what users will notice;
  then the Production checks after merge.
- **CI: an app that's live can't merge empty deploy config.**
  In `deploy-config.yml`, on a pull request, if `main`'s `deploy.env`
  has no empty values but the PR's has some, fail with a message naming
  them, instead of skipping. A new app mid-setup (empty on `main`)
  is unaffected. This keeps the all-or-nothing gate,
  which is simple, while making it safe after setup.
  (The alternative, gating each Module's deploy on its own values,
  is a bigger change across every workflow: see Open questions.)
- **Change notes:** `able/CHANGES.md` for the skill and CI change,
  and each Module's `CHANGES.md` for its `SETUP.md`.

## Files

- `able/README.md`: the checklist section.
- `.claude/skills/able/SKILL.md`: "Adding a Module" rewritten to follow it.
- `able/modules/{backend,auth,postgres,observability,custom-domain}/SETUP.md`:
  "Adding it to a live app", and the in-place fixes.
- `.github/workflows/deploy-config.yml`: the live-app check.
- `able/CHANGES.md` and each Module's `CHANGES.md`: entries.

## Verification

- `node able/lint.mjs` and `node --test able/*.test.mjs`.
- `able/check.sh none` and `all`, since the docs are marked.
- The CI change, by hand on this PR: its `deploy.env` matches `main`
  (template, all empty), so it must still skip as before.
  I'll also run the check's script locally against
  a filled `main` file and an emptied PR file, and show the output.
- No automated "configure without X, then add X" test in this PR
  (the issue allows a written rule first).

## Open questions

1. Is the CI check above the right fix for half-filled config?
   Recommended: yes, fail the PR.
   Options: per-Module deploy gating (each workflow skips only its own
   Module's steps; more work, more markers);
   or no CI change, just the written rule.
2. An automated "add a Module later" test:
   later, as its own issue, or in this PR?
   Recommended: later. It needs a fake "app" history
   and an agent following prose, which `check.sh` can't do.
