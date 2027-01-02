# Changes to `analytics`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2027-01-02: Signed-in people no longer collect a new PostHog id on every page load

PostHog's `identify()` no longer joins each page load's anonymous id to
the signed-in person (`reuseAnonymousId: true`). Still nothing is stored
on the device. The browser's `bootstrap.distinctID` warning goes away.

What a page load sends before the person is identified, often its first
pageview, is no longer linked to them: it counts as a separate anonymous
visitor. To count people, filter on `properties.$is_identified = true`,
as the `analytics` skill now says. Any PostHog insight that counts unique
users on pageviews needs that filter too, or its numbers go up.

- **Why:** the ids piled up on each person, and past PostHog's limit
  someone's events stop showing on their person page. Any app where
  people sign in should want this. In one where nobody is identified, it
  changes nothing.
- **Touches:** `frontend/src/analytics.ts` and its test, and
  `.claude/skills/analytics/SKILL.md`.
- **Needs from you:** nothing for the fix. If you have PostHog insights
  that count unique users, add the filter `$is_identified` = `true` to
  them. Ids already joined to a person stay joined.

## 2026-12-21: Product analytics with PostHog

The new `analytics` Module. PostHog records which features people use:
a pageview on each route change, and the named events each feature's
Spec plans, sent with `track()` from `frontend/src/analytics.ts`. There's
no autocapture, heatmaps, surveys, error tracking or feature flags. The
`analytics` skill says how to name and add events and how to read
PostHog through its MCP server; Specs get an "Analytics" section, and
the `review` skill checks for missing events.

Nothing is stored on the device, so there's no cookie banner: a reload
starts a new anonymous id, which signing in joins to the person again.
Users are identified by their WorkOS id alone, PostHog doesn't look up
a location from their IP address (and setup turns on the project's
"Discard client IP data"), and secrets in URLs
(sign-in codes, tokens, any path the app registers in `privacy.ts`) are
scrubbed from everything sent. Previews' events carry their own
`deployment_environment`, so they stay out of Production's numbers.

Two options, off unless the owner turns them on in `.github/deploy.env`:
`POSTHOG_SESSION_REPLAY=on` (session replay, with all text, inputs and
attributes but layout masked, and no console, network bodies or canvas) and `POSTHOG_OTEL=on` (a copy of the backend's OpenTelemetry
traces, metrics and logs to PostHog, with `backend` and
`observability`).

- **Why:** Grafana answers how the system behaves; nothing answered
  which features people use (lightbody/able#41). Trialled on a live
  app first.
- **Touches:** `frontend/src/analytics.ts` and its test (new),
  `frontend/src/main.tsx`, `frontend/src/auth.tsx` (one line each),
  `frontend/src/Greetings.tsx` (the example event),
  `frontend/src/vite-env.d.ts`, `frontend/package.json` (posthog-js),
  `package.json` (`allowScripts`), `.github/deploy.env`,
  `.github/workflows/frontend.yml`,
  `.github/actions/deploy-backend/action.yml`, `.mcp.json` (new),
  `.claude/skills/analytics/` (new), the `spec-writing` and `review`
  skills, `docs/specs/greetings.md`, `AGENTS.md`, `README.md`,
  `SECRETS.md`.
- **Needs from you:** a PostHog project (a new organization on the free
  plan, or a new project in one with a card on file), its project key
  and region in `deploy.env`, and a read-only personal API key for
  Claude's MCP access: `able/modules/analytics/SETUP.md`, "Adding it to a
  live app". Say whether you want either option on. If the app has
  routes with a secret in their path (an invite link), they're added to
  `SECRET_PATHS` in the same pull request. The greetings example event
  comes only if the app still has that example.
