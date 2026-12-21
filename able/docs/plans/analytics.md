# Plan: the `analytics` Module (PostHog)

Status: draft, awaiting approval
Issue: Refs #41

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

A new optional Module, `analytics`: product analytics with PostHog,
designed rather than collected, and readable by the agent.
It answers "what do people do?", next to `observability`'s
"how is the system behaving?", and neither Module requires the other.

What it learned from trying PostHog on Famwich
(lightbody/family-hub#112, closed without merging) is in "Decisions".

## Decisions

- **PostHog, and Grafana stays.** `analytics` doesn't change what
  `observability` does.
- **Named events by design, no "capture everything".** Autocapture,
  dead and rage clicks, heatmaps, surveys, PostHog's error tracking and
  its Web Vitals (Faro has them) are all off.
  What the app sends:
  - a pageview on each route change;
  - named events through a typed `track()`, whose registry lists every
    event and its properties. An event that isn't in it can't be sent.
- **Conventions, in the `analytics` skill:**
  - names are `object_action`, past tense, snake_case
    (`task_completed`, `invite_accepted`);
  - one event per meaningful user outcome, sent once it has happened
    (after the write succeeds), not per click;
  - properties are shapes from small fixed sets (counts, booleans,
    enums), never content, names, emails or ids;
  - every event answers a question someone has asked.
- **Every feature plans its events in its Spec:** a short "Analytics"
  section names each event and the question it answers, and the code
  adds them. The `review` skill checks for a feature that adds none, an
  event that breaks the conventions, and one the Spec doesn't name.
- **Privacy:**
  - nothing stored on the device (`persistence: "memory"`), so no
    consent banner. Not PostHog's `cookieless_mode`, which turns off
    `identify()` and replay;
  - users identified by the opaque WorkOS id only (with `auth`);
  - secrets in URLs scrubbed from everything sent, by a shared
    `scrub()` (#144);
  - feature-flag requests off, until a `feature-flag` Module wants them.
- **Two options, off by default,** each a `deploy.env` value marked
  `(optional)`, chosen at setup or later:
  - `POSTHOG_SESSION_REPLAY=on`: session replay, every input and every
    text masked;
  - `POSTHOG_OTEL=on`: the backend's OpenTelemetry also goes to
    PostHog (needs `backend` and `observability`).
- **Environments:** every event carries `deployment_environment`
  (`<App Handle>` or `<App Handle>-pr<n>`) and `app_version`, so Previews
  stay out of Production's numbers. PostHog drops headless browsers, so
  browser tests add nothing.
- **The agent reads PostHog through PostHog's MCP server**
  (`mcp.posthog.com`), read-only, with a personal API key as a new
  Claude Code Token, at a read-only Baseline.
- **Region:** PostHog's US or EU cloud joins step 1's Region Trio.

## Approach

1. **Learn the MCP server first,** on Famwich's real data, before
   writing the skill: a session on the Famwich environment, with a
   personal API key the owner makes (MCP Server preset, Famwich's
   project only) saved as a network secret through `request_credential`.
   It finds the narrowest key that works, whether the read-only header
   holds, which tools answer the questions the skill should cover,
   and how the key reaches `.mcp.json` through the proxy.
2. **Core privacy layer** (core, so both Modules can use it):
   `frontend/src/privacy.ts`, the `scrub()` from the trial, with tests.
   Wiring it into Faro is #144's own PR, and replay in `observability`
   is #145.
3. **The frontend:** `frontend/src/analytics.ts`, loaded as its own
   chunk only when the project key is set, so an app without it pays
   nothing. One registration line in `main.tsx`, and one identify line
   in `auth.tsx`.
4. **The backend's second destination,** for `POSTHOG_OTEL`, without an
   `analytics` marker in `observability`'s file: `backend/src/telemetry.ts`
   learns a generic optional second OTLP destination
   (`OTEL_SECONDARY_ENDPOINT` and `OTEL_SECONDARY_HEADERS`, its own
   `Authorization` replacing Grafana's). `analytics`' deploy step sets
   them to `https://<region>.i.posthog.com/i` and the project key.
   That's an `observability` change, with its own change notes.
5. **Deploys:** `deploy.env` gets `POSTHOG_HOST` and
   `POSTHOG_PROJECT_KEY` (public by design: it ships in the bundle), and
   the two options. `frontend.yml` passes them to the build;
   `deploy-backend` gets one step for the OTel option. No new CI Token.
6. **Docs and skills,** each marked `analytics`: the `analytics` skill,
   an "Analytics" section in the Spec template and in `spec-writing`,
   checks in `review`, `AGENTS.md` (Stack, Commands, a short
   "Analytics" section, and "real usage before a feature" moved here
   from `observability`), `README.md`, `SECRETS.md`'s Baseline,
   and the playbook's Modules table.
7. **Setup:** `able/modules/analytics/SETUP.md`: step 1 (region),
   step 2 (PostHog account and project), step 4 (Claude Code Token),
   step 5 (project settings, the options), step 8 (`deploy.env`), and
   "Adding it to a live app".

## Files

- `able/modules/analytics/MODULE.md`, `SETUP.md`, `CHANGES.md` (new).
- `able/docs/plans/analytics.md`: this Plan, deleted at the end.
- `frontend/src/privacy.ts`, `frontend/src/privacy.test.ts` (new, core).
- `frontend/src/analytics.ts`, `frontend/src/analytics.test.ts`
  (new, `analytics`).
- `frontend/src/main.tsx`, `frontend/src/auth.tsx`,
  `frontend/src/vite-env.d.ts`: marked lines.
- `frontend/package.json`: `posthog-js` (listed in `MODULE.md`).
- `backend/src/telemetry.ts`, `backend/test/observability.test.ts`:
  the generic second destination (`observability`).
- `.github/deploy.env`, `.github/workflows/frontend.yml`,
  `.github/actions/deploy-backend/action.yml`: marked lines.
- `.mcp.json` (new, `analytics`; JSON, so listed in `MODULE.md`).
- `.claude/skills/analytics/SKILL.md` (new).
- `.claude/skills/spec-writing/SKILL.md`, `templates/spec.md`,
  `.claude/skills/review/SKILL.md`, `.claude/skills/observability/SKILL.md`:
  marked sections.
- `AGENTS.md`, `README.md`, `SECRETS.md`, `PLAYBOOK.md`,
  `able/README.md`: the new Module, marked where apps receive it.
- `able/CHANGES.md`, `able/modules/observability/CHANGES.md`:
  change notes for the core and `observability` changes.
- `site/index.html`: the Module in the page's list, if it lists them.

## Verification

- Unit tests: nothing is sent without a key; `persistence` is memory
  and autocapture is off; identify sends only the id; `scrub()` on
  events, nested replay data and `Date`s; `track()` accepts only
  registered events (a type test); the backend's second destination
  never gets Grafana's header.
- `node able/lint.mjs`, `able/check.sh` for `analytics` alone, `all`,
  and the combinations `node able/combinations.mjs` lists.
- On this PR's Preview (Able's own app): pageviews arrive tagged
  `myapp-pr<n>`, nothing stored on the device. Able's Preview needs a
  PostHog project of its own for this: see question 3.
- The MCP learning session's findings, written into the skill.

## Open questions

1. Scope of the privacy work: this PR adds the core `scrub()` and uses
   it in `analytics` only, leaving Faro's fix to #144 and replay in
   `observability` to #145. Recommended. The alternative is fixing
   #144 here too (one line in `observability`, plus its notes).
2. The backend option: a generic second OTLP destination in
   `observability`'s `telemetry.ts` (recommended: no cross-Module
   marker, reusable for any OTLP vendor), or an `analytics` block
   inside that file (simpler, but one more CI combination).
3. Able's own PostHog project, for this PR's Preview and Able's
   Production: create one (recommended, so the Module is tried on Able
   itself), or verify on Famwich later through "pull latest Able".
4. The MCP learning session: on the Famwich environment, with a key
   you create for Famwich's project. Recommended, since it has real
   data. It needs the key from you when it starts.
