# Changes to `observability`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2027-01-02: Each backend machine has its own metrics

With `backend`, telemetry now carries `service.instance.id`, the Fly.io
machine's id, and Grafana Cloud makes the `instance` label on metrics
from it. Before, when an app ran more than one machine, they all wrote to
the same series: counts jumped between one machine's and another's, and
rates came out wrong. Logs and traces were right already, and now say
which machine they came from too.

- **Why:** to get right numbers whenever more than one machine is
  running. Every app with a backend should want it.
- **Touches:** `backend/src/telemetry.ts`,
  `backend/test/observability.test.ts`, `AGENTS.md` ("Observability") and
  the `observability` skill.
- **Your app's own queries:** any that reads a backend metric as one
  series needs a `sum` around it: look in the `health-check` skill's "This
  app's key metrics", and in Grafana's dashboards and alerts. Able's own
  queries add up already.
- **Good to know:** each extra machine adds about as many active series as
  the first. Grafana Cloud's free tier allows about 10,000 for the whole
  Grafana Stack.
- **Needs from you:** nothing.

## 2027-01-02: A limit on browsers' error reports

The telemetry proxy takes 120 reports a minute from one IP address, and
refuses more. With `backend`, the page also sends a `rate_limited` event
when a limit refuses one of its requests, with the limit's name and no
user id or IP address in the event itself.

- **Why:** the proxy is open to anyone, so a flood could use up the
  Grafana Stack's free allowance.
- **Touches:** `frontend/worker/telemetry.ts`, `frontend/src/telemetry.ts`.
- **Needs from you:** nothing.

## 2027-01-01: The telemetry proxy is part of the Cloudflare Worker

Part of the core's move to one Cloudflare Worker (`able/CHANGES.md`, same
day). The proxy does the same work at the same path, but runs in the
Worker instead of as a Cloudflare Pages Function.

- **Why:** Cloudflare Pages is gone, and its Functions with it.
- **Touches:** `frontend/worker/telemetry.ts` (moved from
  `frontend/functions/telemetry/collect.ts`), `frontend/src/telemetry.ts`
  (the backend is on the page's own address now, so traces join up with no
  setting), `observability/fingerprint/write-wrangler-config.mjs` (deleted:
  `frontend/worker/config.ts` does it), `observability/faro-app.yaml`.
- **Needs from you:** Grafana Cloud's Frontend Observability app has to
  accept the new addresses, or browsers' telemetry is refused. Your agent
  adds `https://*.<account>.workers.dev` to `corsOrigins` in
  `observability/faro-app.yaml` and updates the app with `scripts/gcx`.
  For that, you widen its Grafana service account to **Frontend
  Observability → Editor** and back again (`SECRETS.md`, "Widening a token
  for a task"), before the pull request opens.
  If Production is already on a Custom Domain and no other pull request is
  open, drop the `pages.dev` addresses in the same update. Otherwise keep
  them until the move is finished, or telemetry from them is refused, which
  takes the same role a second time.

## 2027-01-01: A count of rate-limited requests

With `backend`, the new metric `app.rate_limited` counts requests the
backend's rate limit refused, by route (`backend`'s note of the same day).
It holds no user ids or IP addresses.

- **Why:** to see whether the limit is stopping abuse, or is too low for
  normal use.
- **Touches:** `backend/src/observability.ts`.
- **Needs from you:** nothing.

## 2026-12-30: Grafana Faro 2.16.1, for a security fix

Grafana Faro, which reports from the browser to Grafana Cloud, goes from
2.13.0 to 2.16.1: the first release that uses ua-parser-js 1.0.42, which
fixes a medium-severity alert (GHSA-xmcr-vgrj-vxj8). Faro asks for an
exact version of ua-parser-js, so updating that package alone doesn't
work.

Faro 2.16 also starts sending a `faro.navigation` event, with the old and
new URLs, each time the page changes without a reload.
`frontend/src/telemetry.ts` turns that off with `trackNavigation: false`,
so what the app sends stays the same. If your app already wants those
events, leave the option out.

- **Why:** the alert is on a package that runs in every visitor's
  browser.
- **Touches:** `frontend/package.json`, `package-lock.json` (run
  `npm install` rather than copying Able's),
  `frontend/src/telemetry.ts` and its test.
- **Needs from you:** nothing.

## 2026-12-30: Long error reports can't tie up the telemetry proxy

Error fingerprints were worked out with regular expressions that got much
slower as their input got longer: one crafted error message of 64 KB could
take many seconds. They're rewritten so the time grows only in proportion
to the input. **No fingerprint changes:** `test/golden.test.js` passes as
it was, and old and new gave the same answer on 12 million random inputs.
So every known bug keeps its issue.

- **Why:** the telemetry proxy (a Cloudflare Pages Function) takes error
  reports from anyone who can reach it, so a few crafted ones could waste
  its CPU time and lose real reports. It exposed no data. If GitHub's
  CodeQL is on, this fixes its `js/polynomial-redos` alerts in
  `observability/fingerprint/index.js`.
- **Touches:** `observability/fingerprint/index.js` and its tests, with a
  new one, `test/linear-time.test.js`. If your app changed the regular
  expressions in `index.js`, keep what they match.
- **Needs from you:** nothing.

## 2026-12-21: A second OTLP destination for the backend

The backend can send a copy of its traces, metrics and logs to a second
OTLP endpoint, as well as the Grafana Stack: set `OTEL_SECONDARY_ENDPOINT`
(a base URL; each signal goes to `<base>/v1/<signal>`) and
`OTEL_SECONDARY_HEADERS` (the same format as `OTEL_EXPORTER_OTLP_HEADERS`).
The primary's own headers are blanked for it, so Grafana's credentials
never reach the second destination. The scrubbers for secrets in URLs
(the note below) run first, so the second destination only ever gets
the scrubbed copy. `analytics`'s `POSTHOG_OTEL=on`
option uses it for PostHog. `observability-stage` now writes
`OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` on every deploy, even
without Grafana's token, so a second destination still sees whose
telemetry it is. `VITE_DEPLOY_ENVIRONMENT` moves to the core (its note
of the same day).

- **Why:** the `analytics` Module's option to send backend telemetry to
  PostHog too, without telemetry.ts knowing about PostHog.
- **Touches:** `backend/src/telemetry.ts`,
  `backend/test/observability.test.ts`,
  `.github/actions/observability-stage/action.yml`,
  `frontend/src/vite-env.d.ts`, `.github/workflows/frontend.yml`.
- **Needs from you:** nothing. With neither variable set, nothing
  changes.

## 2026-12-21: Secrets in URLs no longer reach Grafana

Grafana Faro put the page's full URL on every item it sent to Grafana
Cloud, so with `auth` that included WorkOS's sign-in `code` and `state`.
The backend's traces and logs carried each request's path and query the
same way. Both now run everything they send through `scrub()` (the core's
note of the same day): the browser in Faro's `beforeSend`, the backend in
a span processor and a log processor ahead of the exporters.

- **Why:** a secret in a URL was readable by anyone with access to the
  Grafana Stack (lightbody/able#144). Sign-in codes are single-use, but
  an app's own invite or reset links last longer.
- **Touches:** `frontend/src/telemetry.ts` and its test (new),
  `backend/src/telemetry.ts`, `backend/src/privacy.ts` (new, a copy of
  `frontend/src/privacy.ts`; a test checks they match),
  `backend/test/observability.test.ts`, `AGENTS.md`.
- **Needs from you:** if a page or API path carries a secret, such as
  `/invite/<token>`, add its prefix to `SECRET_PATHS` in both copies of
  `privacy.ts`: paths aren't scrubbed until you do. What was sent before
  stays in Grafana until its retention ends, so consider replacing any
  long-lived links it holds. The backend's own output (`fly logs`) isn't
  scrubbed.

## 2026-12-20: Fingerprint tests on Vite 6 and Vitest 4, for security fixes

`observability/fingerprint/` moves to Vite 6.4.6 and Vitest 4.1.12 with
the core (its note of the same day), and source-map-js to ^1.2.2 for a
high-severity alert.

- **Why:** the alerts on Vite 5, Vitest 2 and source-map-js 1.2.1.
- **Touches:** `observability/fingerprint/package.json`,
  `test/observability.test.ts` in the backend (Fastify 5's
  `loggerInstance`, see `backend`'s note), `package-lock.json`.
- **Needs from you:** nothing. Fingerprints don't change.

## 2026-12-20: protobufjs's install script approved

OpenTelemetry's gRPC exporter pulls in protobufjs, whose install script
npm 11 warns about unless `package.json`'s `allowScripts` approves it
(Able's core note of the same day). `allowScripts` now lists it.

- **Why:** a quiet install today, and one that keeps working once npm
  blocks unapproved install scripts.
- **Touches:** `package.json` (`allowScripts.protobufjs`).
- **Needs from you:** nothing.

## 2026-12-11: Error fingerprints, and readable browser stacks

Every unexpected error gets a **fingerprint**, a short id that's the same
for every occurrence of one bug: the backend's 500s and error log lines,
and the browser's exceptions. A runtime error leaves the same evidence on
both sides: an `exception` event and status ERROR on its trace, and a log
line with its type, message, stack and fingerprint (`error.fingerprint`;
`context_error_fingerprint` on the browser's Loki lines).

The browser's exceptions go through a **telemetry proxy**, a Cloudflare Pages
Function at `/telemetry/collect` on the frontend's own origin. It maps
their minified stacks back to the original files, functions and lines,
with an index of each chunk that CI builds from hidden source maps and
uploads to a Cloudflare R2 bucket. The source maps are never deployed. It also sets
Faro's own `fingerprint` field, so Grafana's Frontend Observability groups
errors by the same fingerprint as the health check. Everything else Faro
sends still goes straight to Grafana.

The `health-check` skill counts errors by fingerprint, finds each one's
issue with one search, and reopens a fixed bug that comes back as a
regression. Issues from telemetry carry `Fingerprint:` and `Service:`
lines.

- **Why:** the health check grouped errors by message, so the same bug
  with different ids looked like many, and it had to read open issues to
  avoid filing one twice (lightbody/able#64). Minified browser stacks
  weren't readable, and would have given a different fingerprint in each
  browser and build.
- **Touches:** `observability/fingerprint/` (new workspace package:
  the fingerprint, the index builder, the proxy's logic, with golden
  tests that must never change), `frontend/functions/telemetry/` (new),
  `frontend/src/telemetry.ts`, `frontend/vite.config.ts`
  (`sourcemap: "hidden"`), `frontend/tsconfig.json`,
  `backend/src/observability.ts`, `backend/src/errors.ts`,
  `backend/src/main.ts`, `backend/Dockerfile`, the root `package.json`,
  `.github/workflows/frontend.yml` and `backend.yml`, `.github/deploy.env`,
  `.gitignore`, `SECRETS.md`, `AGENTS.md`, and the `health-check`,
  `observability`, `issues` and `factory` skills.
- **The software factory** (with `software-factory`): its telemetry
  sweep now also reopens a fixed bug that comes back, adding `triage` and
  removing `ready`, without asking. That's a new thing it does unasked.
- **The Cloudflare Pages project's settings:** once `TELEMETRY_BUCKET` is set, each
  deploy writes a `wrangler.toml` with the proxy's variables and its R2
  binding, which makes that file the source of the project's Functions
  settings: variables or bindings added in the Cloudflare dashboard are
  replaced, and its compatibility date becomes the one in
  `write-wrangler-config.mjs` (2026-12-01). Before taking the change, check the Cloudflare Pages project
  (`GET /accounts/<id>/pages/projects/<project>`, its
  `deployment_configs`) and tell the user about any variables or
  bindings set there. A `SOURCEMAP_INDEXES` binding is from an earlier
  deploy of this change, not the dashboard. The deploy's existing Pages
  Edit token is enough for the binding.
- **`frontend/vite.config.ts`:** if the app's config already has a
  `build` block (a harness page's `rollupOptions`, say), add
  `sourcemap: "hidden"` to it rather than a second `build` key.
- **Needs from you:** optional, about five minutes, and the only way to
  get readable, mapped browser stacks: a Cloudflare R2 bucket, `<App Handle>-telemetry`,
  with two lifecycle rules, which Claude makes once you add Workers R2
  Storage Edit to its Cloudflare token for the task (and remove it after),
  and an R2 token that can touch only that bucket
  (`<App Handle>-ci-r2`): its Access Key ID as `TELEMETRY_R2_ACCESS_KEY_ID`
  in `.github/deploy.env`, its Secret Access Key as the GitHub secret
  `R2_UPLOAD_SECRET`. Turning R2 on in the Cloudflare dashboard asks for a payment method, even though
  this stays far inside the free tier. `able/modules/observability/SETUP.md`,
  "Readable browser stacks, for an app that already has this Module", has
  the steps and what to tell the user. Until then, deploys warn, and
  browser errors are fingerprinted as `unmapped`; everything else works.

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
