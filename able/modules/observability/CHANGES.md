# Changes to `observability`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2026-12-02: A `health-check` skill

A new skill for "is anything wrong in Production?": a fixed set of
questions (errors grouped by where they happen, and a short list of key
metrics against the same hours a week earlier) and one issue search per
problem before proposing a bug. It doesn't explore the whole stack, so a
check costs about the same each time. It ends with "This app's key
metrics", for your own. The `software-factory` Module's sweep follows it.

- **Why:** the `observability` skill is for digging into a problem you
  already know about; this is for finding one. It's a first version, and
  will improve (lightbody/able#64).
- **Touches:** `.claude/skills/health-check/` (new), a paragraph in
  `AGENTS.md`'s "Querying it from a session", and a line in `README.md`.
- **Needs from you:** nothing. If a query's labels don't match what your
  app sends, the skill says so in its report, so you can fix it.

## 2026-11-30: Issues from telemetry

With the core's GitHub issues: the `issues` skill's "From telemetry"
section and a `from-telemetry` label, for issues Claude files from what
it found in the app's telemetry. Claude proposes such an issue in chat
and files it only when the user says yes. It describes the pattern, never
user ids or user content.

- **Why:** a problem found in telemetry can be tracked like any other
  bug, without leaking user data into a (possibly public) issue.
- **Touches:** `.claude/skills/issues/SKILL.md` (marked lines),
  `.claude/skills/observability/SKILL.md` ("Mind privacy"), and a line in
  `README.md`'s "Issues".
- **Needs from you:** nothing. Claude creates the `from-telemetry` label
  with the core's labels.

## 2026-11-29: Record Preview checks in the PR

The `observability` skill's "Verify your own PRs" now says to write what
was checked on the Preview into the PR description's "Verified on the
Preview" section, without user ids.

- **Why:** part of the core's "Specs and Plans": the PR records how each
  criterion was checked.
- **Touches:** `.claude/skills/observability/SKILL.md`.
- **Needs from you:** nothing.

## 2026-11-12: Telemetry preloads through NODE_OPTIONS, with its own deploy step

The backend's Dockerfile sets `NODE_OPTIONS` to preload `telemetry.js`,
where the start command used to carry a flag. `observability-stage` is the
deploy step that turns export on.

- **Why:** the start command is the same with or without telemetry.
- **Touches:** `backend/Dockerfile`,
  `.github/actions/observability-stage/`, `deploy-backend`.
- **Needs from you:** nothing. After the first deploy, check telemetry
  still arrives.
