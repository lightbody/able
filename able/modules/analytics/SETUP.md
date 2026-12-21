# Setting up `analytics`

**For Claude Code.** This is the `analytics` Module's part of `PLAYBOOK.md`. Each
heading below names the playbook step it belongs to: when the playbook
reaches that step, and the app has this Module, do that section. The
playbook's ground rules, Terms and "How `request_credential` works" apply
here too.

Product analytics goes to a **PostHog** project: a pageview on each route
change, and the named events each feature's Spec plans. Nothing is
provisioned by API: the user makes the project, and its key goes in
`deploy.env`.

## Step 1: Ask

If the user wants product analytics, say in a sentence or two what it is:
PostHog records which features people use, from events each feature
plans, with nothing stored on people's devices (so no cookie banner).
Then ask two questions, both default **off**, and say each can be turned
on later in `.github/deploy.env`:

1. **Session replay?** Recordings of what people do on a page, with every
   text and input masked, so they show layout and clicks, not content.
   Useful for finding where people get stuck; some find it invasive.
   `POSTHOG_SESSION_REPLAY=on` or `off`.
2. **Backend telemetry to PostHog too?** Only if the app has `backend`
   and `observability`. A copy of the backend's traces, metrics and logs
   goes to PostHog as well as the Grafana Stack, so they sit next to the
   product events. Grafana stays the place for errors and health.
   `POSTHOG_OTEL=on` or `off`.

PostHog has two clouds, **US** and **EU**. Pick the one nearest the
user's users (from question 5 of the playbook's step 1, or ask). It sets
`POSTHOG_HOST`: `https://us.i.posthog.com` or `https://eu.i.posthog.com`.

## Step 2: Account and project

| Service | What it's for | Sign up |
|---|---|---|
| PostHog | Product analytics | https://posthog.com (**Get started - free**) |

**One PostHog project per app.** Its events, people and keys are the
app's own. Ask whether the user already has a PostHog organization:

- **No:** sign-up creates an organization and its first project, in the
  cloud chosen in step 1. Name the project with the App Name. The free
  plan needs no card.
- **Yes, with a card on file:** in PostHog, the project switcher at the
  top left, **New project**, named with the App Name. PostHog's free
  plan allows a few projects per organization, but only with a card on
  file.
- **Yes, without a card:** make a **new organization** for this app
  (the organization switcher, **New organization**), whose first project
  is free. A separate organization also suits an app whose audience or
  collaborators differ from the user's other apps.

Skip PostHog's onboarding wizard (it suggests autocapture and session
replay, which the app sets itself). Then ask for the **project key**,
PostHog → **Settings → Project → General → Project API key**
(`phc_…`). It's public by design (it ships in the frontend bundle and
can only send events), so chat is fine. It's `POSTHOG_PROJECT_KEY`.
Also note the project's numeric **ID** from the same page, for step 4.

With `POSTHOG_OTEL=on`: in the same project settings, turn on
**Metrics** if PostHog lists it as an opt-in beta, so the backend's
metrics are kept. Logs and traces need nothing.

## Step 4: Claude Code Token

**PostHog key** (read-only, this project only)

A personal API key that PostHog's MCP server accepts. Its Baseline is
read-only, on this app's project only. Tell the user that in one line,
then give these steps:

1. Open PostHog → **Settings → User → Personal API keys** (or
   `https://us.posthog.com/settings/user-api-keys?preset=mcp_server`,
   `eu.posthog.com` for the EU cloud) and tap **Create personal API
   key**.
2. **Label:** `<App Handle>-claude-code`. Choose the **MCP Server**
   preset.
3. **Organization & project access:** this app's project only, not
   "All".
4. Set every scope it allows to **Read**, none to **Write**.
5. Tap **Create key**. It's shown **only once**. Copy the `phx_…` value
   and tell Claude it's copied.

**After the user confirms:** call `request_credential` with the host
`mcp.posthog.com`, `suggested_type: "bearer"`. They paste the key into
the card. (For the EU cloud, PostHog's MCP docs name the server's EU
address: use that host here and in `.mcp.json`.)

`.mcp.json` connects the `posthog` MCP server with
`x-posthog-read-only: true`, which hides every tool that creates,
changes or deletes (tried on a live project: 493 tools down to 482); the
key's own Read scopes are what actually keep it read-only. The server
loads when a session starts, so this setup session may not have it: check
with one call to the server's endpoint instead
(`POST https://mcp.posthog.com/mcp`, a JSON-RPC `initialize`, with
`Authorization: Bearer proxy-injected`): anything but a 401 means the
key works.

Until this key is saved, every session on the Agent Environment shows
the `posthog` MCP server failing to connect with a 401 (`.mcp.json`
loads it in every session). Tell the user that's expected until this
step, and that it clears from the next session after. An app that adds
the Module later sees the same thing on its pull request's branch until
step 4 is done.

## Step 8: Configuration

`.github/deploy.env`: `POSTHOG_HOST`, `POSTHOG_PROJECT_KEY`, and
`POSTHOG_SESSION_REPLAY` and `POSTHOG_OTEL` as the user chose in step 1
(`on` or `off`).

Run the Module's checks with the playbook's: `npm test --workspace=frontend`.

## Step 9: Check Production

Visit the Production Origin once with a browser that isn't headless
(PostHog drops headless ones, so a browser test sends nothing), or ask
the user to. Then check PostHog has a `$pageview` with
`deployment_environment` set to the App Handle: through the MCP server
if this session has it, otherwise ask the user to look in PostHog's
**Activity** page. With `POSTHOG_OTEL=on`, also check the backend's logs
reach PostHog's **Logs**.

## Step 10: Check a Preview

Not needed: Previews use the same project, tagged
`<App Handle>-pr<n>`.

## Done

Tell the user:

- that PostHog shows which features people use, from events each
  feature plans in its Spec, and that Claude adds them as it builds
  (the `analytics` skill);
- which options they chose, and that either can be turned on or off
  later in `.github/deploy.env`;
- that Previews' events carry their own `deployment_environment`, so
  filter on the App Handle for Production's numbers.

## Adding it to a live app

Skip this during setup. When the `able` skill adds this Module to an app
that's already in Production, do Step 1, Step 2, Step 4, Step 8 and
Step 9.

- **Step 8:** the `deploy.env` values go in the same pull request as the
  Module's files. Its Preview sends events tagged `<App Handle>-pr<n>`:
  check one arrives before it merges.
- **Existing features have no events.** Offer to plan events for the
  app's main features, one Spec at a time, in their own pull requests:
  don't add events nobody planned.
- **What users notice:** nothing on screen. Nothing is stored on their
  devices, so there's no cookie banner to add. If the app has a privacy
  policy, the user may want to mention PostHog in it.

## Limited network access

- Allowlist: `mcp.posthog.com` (or the EU server's host), added in step 4
  before `request_credential`. The frontend's events go from people's
  browsers, not from sessions.
