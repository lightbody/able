---
module: analytics
provider: PostHog
requires:
mentions: posthog|analytics\.ts|analytics skill|\btrack\(
---

# analytics

Product analytics with PostHog: which features people use, and how.
Events are designed, not collected: the app sends a pageview on each
route change and the named events its Specs plan, and nothing else (no
autocapture, heatmaps or surveys). The `analytics` skill holds the rules
for naming and adding events, and how a session reads PostHog through its
MCP server. The `review` skill checks a feature has its events.

Two options, both off unless the owner turns them on, at setup or later:

- **Session replay** (`POSTHOG_SESSION_REPLAY=on`), with every input, every
  text and every attribute but layout masked, and no console logs.
- **Backend telemetry to PostHog too** (`POSTHOG_OTEL=on`, with `backend`
  and `observability`): a copy of the backend's OpenTelemetry traces,
  metrics and logs, through observability's second OTLP destination.

Nothing is stored on the device (no cookies), signed-in users are known
by their opaque WorkOS id only, and secrets in URLs are scrubbed
(`frontend/src/privacy.ts`, core).

## Files

- `frontend/src/analytics.ts`
- `frontend/src/analytics.test.ts`
- `.mcp.json`
- `.claude/skills/analytics/`

## npm dependencies

- `frontend`: `posthog-js`

## Edits markers can't express

- `package.json`: `core-js` in `allowScripts`, set to `false`
  (posthog-js pulls it in; its install script only prints a banner).

## Deploy

- `deploy.env`: `POSTHOG_HOST`, `POSTHOG_PROJECT_KEY` (public by design),
  and the options `POSTHOG_SESSION_REPLAY` and `POSTHOG_OTEL` (`on` or
  `off`, default `off`).
- No CI Token: the project key isn't a secret.
- Claude Code Token host: `mcp.posthog.com`, a PostHog personal API key
  limited to the app's project, read-only (`SETUP.md`, step 4).
- The frontend build reads the `POSTHOG_*` values; with `POSTHOG_OTEL=on`,
  `deploy-backend` sets `OTEL_SECONDARY_ENDPOINT` and
  `OTEL_SECONDARY_HEADERS` for the backend.
