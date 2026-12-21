# Plan: analytics Module (product analytics, readable by the agent)

Status: approved by the owner (2026-12-21). Phase 1 is under way:
lightbody/family-hub#112.
Issue: Refs #41

Most of this Plan is deliberately unsettled.
We learn first by wiring PostHog into Famwich (`lightbody/family-hub`),
a real Able app that is caught up with Able
and has every Module (auth, backend, postgres, observability,
custom-domain, software-factory), plus an iOS app.
Only what survives real use becomes the Module.

## Goal

Answer "what do users do?" the way Grafana answers "how is the system
behaving?", on a free tier, readable by the agent through a skill.
And find out whether PostHog should sit next to Grafana,
take over part of its job, or replace it.

## Phases

1. **Trial in Famwich** (a PR there, not here). Hand-wired, unmarked,
   no Module machinery. Run it for a few weeks of real family use.
2. **Decide**, from what the trial showed, using the questions below.
   Update this Plan with the answers.
3. **Extract the Module into Able**, in this PR: only the parts that
   proved themselves, written the Able way (markers, `MODULE.md`,
   `SETUP.md`, change notes, `check.sh` combinations).
4. **Famwich pulls it back** with the `able` skill, which replaces its
   hand-wired version and tests the Module's setup on a real app.

## Phase 1: the Famwich trial

Smallest version that can answer the questions:

- A PostHog project on the free tier (1M events, 5K replays,
  1M flag requests a month, at the time of writing).
  US cloud.
- `posthog-js` in the frontend, initialized only when built with
  its project key (off in Development and tests, like Faro).
- Autocapture and pageviews on, plus a handful of named events for
  Famwich's core actions, so we can compare the two.
- `posthog.identify()` with the opaque WorkOS id only. No email or name.
- Every event carries the App Environment and the Preview number
  (a super property, like `deployment.environment.name`).
- PostHog's error tracking off: Grafana keeps errors for now.
- Session replay on, with input masking, to judge whether it earns
  its place next to Faro.
- A read-only personal API key as a Claude Code Token, injected by the
  proxy for the PostHog host, and a rough skill (or just curl and
  HogQL) to see whether the agent can answer real questions with it.
- Optional, cheap, and worth knowing: the backend's OpenTelemetry
  also exports logs (and maybe traces) to PostHog over OTLP/HTTP,
  alongside Grafana. The OTel SDK takes several exporters, so this is
  a few lines and comes out as easily.
- Not iOS, for now.
- No cookies or storage: `persistence: "memory"`, so no banner.
  PostHog's own `cookieless_mode` turns off session replay and
  `identify()` (posthog-js source), so the trial doesn't use it.
- Replay masks every text, not just inputs, since Famwich shows
  children's names; invite tokens and sign-in codes are scrubbed
  from everything sent.

## What the trial has to answer

Analytics:
- Does autocapture give useful answers, or do we need named events
  for everything? That decides what the Module ships as a pattern.
- Can the agent answer "what do people actually use?" from the API,
  with a key scoped tightly enough for a Baseline?
  What's the narrowest key PostHog offers?
- Does session replay show anything Faro and the traces don't?
- Do feature flags and experiments get used at all? If so, they might
  belong in this Module rather than one of their own.
- Consent: what does a cookie-free or consent-gated setup lose?
  Could `persistence: "memory"` until consent, or cookieless mode,
  make the banner unnecessary for an app like Famwich?

Grafana or PostHog or both:
- PostHog now takes OTLP logs, metrics and traces (traces in alpha
  as of late 2026). How do its logs and traces compare to Loki and
  Tempo for the `health-check` and `observability` skills?
- Would error tracking there (with its own source map upload)
  replace the fingerprint and the telemetry proxy, or lose something?
  The fingerprints' stable ids are what issues from telemetry hang on.
- What do the free tiers allow for logs and traces, and how close
  does one real app come to them? The Grafana Stack is shared by
  several apps; would a PostHog project be one per app?
- How much of the work is setup and Claude Code Tokens: one service
  instead of two is a real simplification for new apps.

## Where it might land (not decided)

- **Most likely, from what we know today:** both.
  `analytics` is a new, independent Module for product analytics;
  `observability` stays Grafana. Neither requires the other.
  Possibly the backend's OTel dual-exports when both are present,
  if the trial says that's useful (a combination for CI).
- **If PostHog's observability holds up:** `observability` gets a
  PostHog variant, or is replaced, and Grafana becomes optional.
  That's a much bigger change (the skills, the fingerprint, the
  telemetry proxy, step 1's Region Trio, every existing app's
  migration), and would be its own Plan.
- **If PostHog disappoints:** try another provider the same way,
  or close #41.

## Module sketch (if it goes ahead as a separate Module)

Only to show the shape; each line is up for change after the trial.

- `able/modules/analytics/`: `MODULE.md`, `SETUP.md`, `CHANGES.md`.
- `frontend/src/analytics.ts`: init, identify, environment tagging,
  and a typed `track()` helper. One marked line in `main.tsx`.
- Identify marked `able:only auth`.
- A consent banner component, if the trial says one is needed.
- `.claude/skills/analytics/`: read-only queries, modeled on
  `observability`. "Real usage before a feature" moves to it from
  `AGENTS.md` and the `observability` skill when the app has it.
- `deploy.env`: the project key and host. The key is public by
  design (it ships in the browser), so no CI Token is needed.
- Claude Code Token: a read-only personal API key for the PostHog
  host, with a Baseline row in `SECRETS.md`.
- Region: PostHog's US and EU clouds added to step 1's Region Trio.
- The background agents' telemetry sweep could read usage too,
  later, if that proves useful.

## Files

Not listed yet: they depend on the decision in phase 2.

## Verification

- Phase 1: by hand in Famwich, over a few weeks of real use,
  with the agent answering real questions through the API.
- Phase 3: `able/check.sh` for each new combination, `node able/lint.mjs`,
  a unit test that nothing is sent without a key, and one that
  identify sends only the WorkOS id.

## Open questions

None open. Answered: the trial includes OpenTelemetry but not iOS,
Famwich uses PostHog's US cloud, and it runs without cookies.
