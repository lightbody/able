# Changes to Able's core

Notes for apps made from Able, newest first. The core is everything no
Module owns: the frontend on Cloudflare Pages, Previews, the workflows'
shared parts and the agent's guidance files. Each Module keeps its own
notes in `able/modules/<name>/CHANGES.md`.

An app's agent reads these when its owner asks to "pull latest Able"
(`.claude/skills/able/SKILL.md`). Write each entry for that reader and
the app's owner:

- a dated heading that says what changed
- **Why:** what it's for, and when an app would or wouldn't want it
- **Touches:** the files or areas it changes in an app
- **Needs from you:** anything the owner must do (a token, an account, a
  dashboard setting, a value in `.github/deploy.env`), or "nothing"

## 2026-11-30: Issues on GitHub, with forms and labels

Bugs and ideas are GitHub issues in the app's repo. People file them
through two forms, a bug report and a feature request, and each form
labels the issue with its type and `triage`. Blank issues are off for
anyone without write access. A new `issues` skill shows Claude how to
file, triage, label, work from and close them. Claude does none of this
on its own: only when the user asks.

- **Why:** reports arrive with the details needed to act on them, and
  labelled, so nothing new slips past triage. Issue text from strangers is
  a prompt-injection channel, so the skill checks who wrote an issue or a
  comment before acting on it. An issue is the request: a feature request
  becomes a Spec PR, and the PR that finishes it says `Fixes #n`. The
  labels (`triage`, `ready`, and GitHub's `bug`, `enhancement`,
  `duplicate`, `wontfix` and `question`) are the ones later automation
  will start from.
- **Touches:** `.github/ISSUE_TEMPLATE/` (new: `bug.yml`, `feature.yml`,
  `config.yml`), `.claude/skills/issues/` (new), an "Issue" section in
  `.github/pull_request_template.md`, an "Issues" section in `AGENTS.md`
  and in `README.md` (plus the `.github/` row of its Layout), and a line
  each in the `spec-writing` and `able` skills.
- **Needs from you:** nothing. Labels live on GitHub, not in the repo, so
  when you take this, Claude creates any that are missing (with your
  agreement), using the skill's "Make sure they exist" step. It never
  deletes or changes a label you already have.

## 2026-11-29: Specs and Plans

Features start from Markdown files in the repo, reviewed in pull request
line comments (which work in GitHub's mobile app). A **Spec**
(`docs/specs/`) says what a feature does and why, with numbered criteria
that test titles cite. A **Plan** (`docs/plans/`) says how one PR will
build it: it's the PR's first commit, no code is written until the user
approves it, and it's deleted before the PR is ready for review.

- **Why:** the user decides what gets built before any code exists, and
  can do it from a phone. Specs keep a record of what each feature is
  meant to do, and tests point back to it.
- **Touches:** `.claude/skills/spec-writing/` (new: the procedure and
  templates), `docs/README.md` (new), `.github/pull_request_template.md`
  (new), `.github/workflows/specs.yml` (new: fails a ready PR that still
  has a Plan, and any PR where a criterion has no test, using
  `.github/scripts/criteria-check.mjs`), `.github/workflows/docs-only.yml` (new: a PR that changes
  only `docs/` skips the builds and the Preview, used by `frontend.yml`
  and `preview.yml`), a "Specs and Plans" section, a "Messages to the user"
  section (when an agent watching a PR should stay quiet) and two Terms
  in `AGENTS.md`, a `docs/` row in `README.md`'s Layout, and a line each in
  the `able` and `observability` skills.
- **Needs from you:** nothing. If `main` requires status checks, they
  keep working: a docs-only PR's skipped jobs count as passing.

## 2026-11-12: Modules, and learning from Able

Able is now built from Modules, and an app can pull in what's new.

- **Why:** an app can take only the parts it needs, add a Module later,
  and keep learning from Able without depending on it.
- **Touches:** `ABLE.md` (new: the app's record of what it has learned),
  `.claude/skills/able/` (new: how to pull in changes and add Modules), a
  "Learning from Able" section in `AGENTS.md`, and a hello-world page
  where each feature adds one line (`frontend/src/App.tsx`).
- **Needs from you:** nothing.

## 2026-11-12: Preview cleanup passes the branch name as data

`preview.yml`'s cleanup step handed the pull request's branch name and the
Cloudflare token to its script by pasting them into the script text. It
now passes both through the environment.

- **Why:** a branch name is text someone chose. Pasted into a script, a
  crafted name could run as code in a job that holds a deploy token.
- **Touches:** `.github/workflows/preview.yml`, the "Delete Cloudflare
  Pages preview deployments" step.
- **Needs from you:** nothing.
