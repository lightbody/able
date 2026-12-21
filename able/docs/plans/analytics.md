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

## Decided after the trial (2026-12-21)

- **PostHog for product analytics, and Grafana stays.** `analytics` is
  its own Module; `observability` is unchanged by it.
- **Product events are the Module's core,** on whenever it's set up:
  pageviews and named events through a typed `track()`, users
  identified by the WorkOS id only, nothing stored on the device
  (`persistence: "memory"`), so no consent banner.
- **Two options, both off by default,** that an app turns on during
  setup or an upgrade:
  - sending the backend's OpenTelemetry to PostHog as well as Grafana;
  - session replay (all inputs and text masked).
  The owner found replay useful but invasive, so it's a choice.
- **Shared privacy rules** with `observability`: one `scrub()` for
  secrets in URLs (#144), the same replay masking, the same identity
  rule. In core, so neither Module requires the other. Optional replay
  in `observability` is #145.
- **Feature flags are out of scope,** for a later `feature-flag`
  Module. Until then `analytics` stops posthog-js from requesting
  flags, which would count against the free flag requests.
- **No "capture everything, make sense of it later".** Autocapture,
  dead and rage clicks, heatmaps and PostHog's Web Vitals (Faro has
  them) are off. What the app records is designed, like its code:
  - Pageviews on route changes, and named events through a typed
    `track()` whose registry lists every event and its properties.
  - An `analytics` skill with firm conventions: names are
    `object_action`, past tense, snake_case (`task_completed`); one
    event per meaningful user outcome, not per click; properties are
    shapes from small fixed sets (counts, booleans, enums), never
    content, names or ids; no event without a question it answers.
  - Every new feature gets its events, planned in its Spec (a short
    "Analytics" section naming each event and the question it answers)
    and added with the code.
  - The `review` skill checks for a feature that adds no events, an
    event that breaks the conventions, and an event the Spec doesn't
    name: the backstop.
- **The agent reads PostHog through its MCP server**
  (`mcp.posthog.com`, read-only), plus a skill modeled on
  `observability`. Its key is a Claude Code Token. To try out on
  Famwich's data first.
- **The Famwich trial (lightbody/family-hub#112) is closed** without
  merging once the Module work starts.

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
