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
   text, input and attribute but layout masked (labels and links too),
   and no console logs, so they show layout and clicks, not content.
   Useful for finding where people get stuck; some find it invasive.
   `POSTHOG_SESSION_REPLAY=on` or `off`.
2. **Backend telemetry to PostHog too?** Only if the app has `backend`
   and `observability`. A copy of the backend's traces, metrics and logs
   goes to PostHog as well as the Grafana Stack, so they sit next to the
   product events. Grafana stays the place for errors and health. Say
   that the traces carry each visitor's IP address (`client.address`)
   and, when the app knows who they are, their user id. PostHog keeps logs and
   traces for 14 days by default (separate from its event retention,
   and longer for a fee), and its "Discard client IP data" setting
   doesn't apply to them. `POSTHOG_OTEL=on` or `off`.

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
- **An existing project for this app** (from a trial, say): reuse it, but
  don't trust its settings. Check them as below before anyone opens a
  Preview, with the MCP server's `project-get` once step 4's key works
  (`anonymize_ips` must be true; with replay on,
  `session_recording_opt_in` too), or by asking the user to look. Events
  sent before "Discard client IP data" was on keep their addresses.

Skip PostHog's onboarding wizard (it suggests autocapture and session
replay, which the app sets itself). Then, in PostHog → **Settings →
Project → General**:

1. **Project name:** sign-up calls the first project "Default project".
   Rename it to the App Name, so it's clear which app it belongs to.
2. **Discard client IP data:** turn it on. The app already asks PostHog
   not to look up a location from the IP address (`$geoip_disable`);
   this makes PostHog drop the address itself, so events and people carry
   nothing but the opaque user id.
3. **Project API key** (`phc_…`): ask the user for it. It's public by
   design (it ships in the frontend bundle and can only send events), so
   chat is fine. It's `POSTHOG_PROJECT_KEY`. If this session already has
   a working MCP key (step 4, or an app adding the Module later), read
   it instead: `project-get` returns it as `api_token` (`projects-get`,
   the list, leaves it out). Have the user confirm it.
4. **Project ID** (a number): note it. Step 4 uses it to check the
   Claude Code Token reaches this project and no other.
5. **With replay on:** PostHog → **Settings → Project → Replay**, turn
   on recording. The app turns recording on or off for itself, but the
   project must allow it. Leave the console, network and canvas settings
   as they are: the app overrides them, and never records the console,
   network headers or bodies, or canvas.

## Step 4: Claude Code Token

**PostHog key** (read-only, this project only)

A personal API key that PostHog's MCP server accepts. Its Baseline is
read-only, on this app's project only.

**First, check for one already saved** on the Agent Environment (a user
with other apps may have one): call the server's endpoint as below. If
it answers, check what the key reaches before using it (see "Checking
the key" below), and skip making a new one if it passes.

Otherwise tell the user what it's for in one line, then give these
steps:

1. Open PostHog → **Settings → User → Personal API keys** (or
   `https://us.posthog.com/settings/user-api-keys?preset=mcp_server`,
   `eu.posthog.com` for the EU cloud) and tap **Create personal API
   key**.
2. **Label:** `<App Handle>-claude-code` is the suggestion, matching
   the other Claude Code Tokens; any label the user will recognize is
   fine. Choose the **MCP Server** preset.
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
`x-posthog-read-only: true`, which hides the tools that create, change
or delete; the key's own Read scopes are what actually keep it
read-only. It sends
`POSTHOG_PERSONAL_API_KEY` when that's set, for Development on the
user's own machine; in cloud sessions it falls back to the placeholder
`proxy-injected`, which the network proxy replaces with the saved key.

**Checking the key.** The server loads when a session starts, so this
setup session may not have it: call the server's endpoint instead
(`POST https://mcp.posthog.com/mcp`, JSON-RPC, with
`Authorization: Bearer proxy-injected`). The server offers one `exec`
tool, which calls the others by name: `{"command": "call project-get
{}"}`. An `initialize` that isn't a 401 only proves the key is valid,
not what it reaches, so also:

- **One project:** `call projects-get {}` lists the projects it can
  reach. Only the project ID from step 2 should be there.
  (`organizations-get` may still list the user's other organizations:
  that's expected.)
- **Read-only:** without the read-only header, call a write tool aimed
  at something that doesn't exist, such as `insight-update` on an
  insight id that isn't there. A missing-scope or permission error
  (HTTP 403) is right; so is the tool not being offered at all. "Not
  found" means the key can write. Don't test with a real write.

If either fails, have the user narrow the key (its project access, or a
scope still on **Write**) and check again.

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

Previews use the same project, with events tagged
`deployment_environment` = `<App Handle>-pr<n>`. Browser tests send
nothing (PostHog drops headless browsers), so the check needs a person.
Ask the user, in their own browser with ad blockers off for the
Preview's address (they block PostHog), to:

1. open the Preview's link and sign in, if the app has sign-in;
2. visit two or three of the app's pages;
3. open a made-up secret link, such as `<Preview>/invites/test-s3cret`
   for each prefix in `SECRET_PATHS`, and `<Preview>/?token=test-s3cret`.

Allow about three minutes: pageviews can take that long to be queryable,
while recordings and backend telemetry show up sooner. Then check, with
the MCP server or by asking the user to look in PostHog's **Activity**:

- `$pageview`s tagged with the Preview arrived, with no `$ip` and no
  location;
- `test-s3cret` appears nowhere: every one of them reads `:redacted`;
- with replay on, a recording arrived, and the user watched part of it
  and saw only masked text and no link addresses;
- with `POSTHOG_OTEL=on`, the backend's logs and traces arrived.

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
that's already in Production, work in this order:

1. Step 1 (ask), then the Module's files on a branch, without opening
   the pull request yet.
2. Step 2 (the project) and Step 4 (the key). With the key working, the
   project key can be read through the MCP server, and an existing
   project's settings checked.
3. Step 8: the `deploy.env` values. Empty values fail CI, so they go in
   before the pull request opens.
4. Open the pull request, and do Step 10 on its Preview.
5. Step 9 once it's merged.

- **Secrets in the app's own paths:** before anything is sent, look
  through the app's routes (the frontend's router, and the backend's
  routes if it has one) for a secret in a path, such as an invite or
  reset link (`/invites/<token>`). Add each prefix to `SECRET_PATHS` in
  `frontend/src/privacy.ts` (and its backend copy, if the app has one),
  in the same pull request, and check on the Preview that it arrives
  redacted.
- **The greetings example is optional.** `greeting_posted` and the
  "Analytics" section in `docs/specs/greetings.md` come with `postgres`'s
  example feature. If no screen of the app shows it any more (even if
  `Greetings.tsx` is still there), leave both out: `AnalyticsEvents`
  may start empty.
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
