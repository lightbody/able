# Changes to `backend`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2026-12-21: A step for PostHog in deploy-backend

With `analytics` and `observability`, and `.github/deploy.env`'s
`POSTHOG_OTEL=on`, `deploy-backend` sets `OTEL_SECONDARY_ENDPOINT` and
`OTEL_SECONDARY_HEADERS`, so a copy of the backend's telemetry goes to
PostHog too (`analytics`'s note of the same day).

- **Why:** `analytics`'s option to send backend telemetry to PostHog.
- **Touches:** `.github/actions/deploy-backend/action.yml`.
- **Needs from you:** nothing, unless you add `analytics` and turn the
  option on.

## 2026-12-21: A daily sweep for leftover Previews

`preview-sweep.yml` runs once a day, or by hand from GitHub's Actions tab,
and deletes Fly.io apps named `<FLY_BACKEND_APP>-pr-<n>` whose PR closed
over an hour ago (and Neon branches named `preview/pr-<n>`, in an app with
`postgres`). It touches nothing GitHub can't confirm is closed. Each
deletion is a warning on the run, and a failure fails it.

- **Why:** teardown gets one try, when the PR closes. If its run never
  starts (a GitHub billing hold did this to one app), or Fly is down,
  nothing tried again.
- **Touches:** `.github/workflows/preview-sweep.yml` and
  `.github/scripts/sweep-previews.js` (both new), `AGENTS.md`.
- **Needs from you:** run it once by hand after merging. It also deletes
  what earlier teardowns left behind, so if you want to see the list
  first, ask your agent for it before you merge.

## 2026-12-21: A Preview's Fly app that can't be destroyed fails the job

Teardown ignored every Fly.io error, so an expired token would have left
each closed PR's app running with nothing showing it. Now "Tear down
preview" fails, unless Fly's list of apps shows there's no such app. PRs
with merge conflicts get torn down too (see the core note of the same day).

- **Why:** leftover apps cost money, and one app made from Able had two.
- **Touches:** `.github/workflows/preview-teardown.yml` (new, core),
  `.github/workflows/preview.yml`, which this Module now owns.
- **Needs from you:** a look for apps left behind already. Your agent can
  list the Fly apps named `<FLY_BACKEND_APP>-pr-<n>` whose PR is closed,
  and delete them once you say so.

## 2026-12-20: Fastify 5.12.6

Fastify moves from 5.12.5 to 5.12.6 for GHSA-389g-gv7q-r4x8 (low), an
advisory against 5.12.2 to 5.12.5 that only became an alert once the
backend was on Fastify 5. See the core note of the same day on how
fixes are now checked against every advisory.

- **Why:** the new alert.
- **Touches:** `backend/package.json`, `package-lock.json`.
- **Needs from you:** nothing.

## 2026-12-20: Fastify 5, for security fixes

The backend moves from Fastify 4.29.1 to 5.12.5, and `@fastify/cors`
from 9 to 10.0.0, the oldest that supports Fastify 5. Its Vitest moves to
4.1.12 with the core's (see the core note of the same day).

- **Why:** nine Dependabot alerts on Fastify 4 (five high), with no fix
  on Fastify 4, plus find-my-way, fast-uri and semver inside it.
- **Touches:** `backend/package.json`, `package-lock.json`,
  `backend/src/server.ts`: Fastify 5 takes a ready-made pino logger as
  `loggerInstance`, not `logger`, and without that the backend throws at
  boot. If your app passes a logger to `Fastify()` anywhere else, change
  it the same way. Fastify's "V5 Migration Guide" lists the rest; nothing
  else in Able used what it changes.
- **Needs from you:** nothing.

## 2026-12-20: Browser tests wait for the Preview's backend deploy

On a pull request, Browser tests now waits for `preview.yml`'s `Deploy
preview` check to pass on the PR's head commit before anything looks up
the Preview backend's name.

- **Why:** Browser tests only waited for the frontend's deploy, so on a
  PR's first push it looked up `<app>-backend-pr-<n>.fly.dev` before
  Fly.io had published it. The "no such host" answer gets cached (fly.dev
  says for 300s), and on self-hosted runners (macOS's resolver, or a
  router behind it) that held the tests for about 6 minutes after the
  backend was live. Now a first push waits only as long as the deploy
  takes. It fails at once, as an Environment failure, if the deploy
  failed, and gives up after 15 minutes. On GitHub-hosted runners it
  costs a few seconds at most.
- **Touches:** `.github/workflows/frontend.yml` (a step in the Browser
  tests job, and `checks: read` for its token), a comment in
  `.github/workflows/preview.yml` (the step finds the check by the job's
  name, `Deploy preview`).
- **Needs from you:** nothing. If you've renamed the `Deploy preview`
  job, rename it in the new step too.

## 2026-12-20: Node 24

The backend's image and CI move from Node 20, past its end of life, to
Node 24, with Able's core (see its note of the same day).

- **Why:** Node 20 gets no more security fixes.
- **Touches:** `backend/Dockerfile` (`FROM node:24-slim`, both stages),
  `.github/workflows/backend.yml` (`node-version: 24`), `@types/node`
  (`^24.19.5`) in `backend/package.json`.
- **Needs from you:** nothing. The next deploy builds on Node 24.

## 2026-12-01: `/health` reports the commit; smoke tests after deploys

`/health` now returns `version`, the commit the backend runs
(`APP_VERSION`, set by `deploy-backend`). Browser tests wait until a
Preview's backend reports the PR's commit before testing it. After a
backend deploy to Production, `backend.yml` runs the `@smoke` browser
tests against Production ("Smoke tests" job). There's a new example
browser test, "Hello from the API!" appears.

- **Why:** browser tests must never test the previous commit's deploy.
- **Touches:** `backend/src/routes/health.ts`, `backend/test/server.test.ts`,
  `.github/actions/deploy-backend/action.yml`, `.github/workflows/backend.yml`,
  `e2e/tests/hello.spec.ts` (new).
- **Also:** `AppError.notFound()` takes an optional code, and there's an
  `AppError.forbidden(code)` (`backend/src/errors.ts`).
- **Needs from you:** nothing.

## 2026-11-12: One deploy step per feature

`deploy-backend` no longer knows about each service. It creates the Fly
app, runs one step per feature, then deploys. Each step stages its own Fly
secrets and appends its runtime settings to `$RUNNER_TEMP/backend.env`.

- **Why:** a feature that needs a secret or a setting at runtime adds one
  step, without editing the deploy command.
- **Touches:** `.github/actions/deploy-backend/`, and the calls to it in
  `backend.yml` and `preview.yml`.
- **Needs from you:** nothing. Check the first deploy after taking it.

## 2026-11-12: A hello route, and boot split by feature

`GET /hello` returns a greeting the page shows. `main.ts` and `server.ts`
now have one line per feature, with the details in each feature's own
file. Tests are split the same way.

- **Why:** proves the page can reach the API, and makes a feature easy to
  find, add or remove.
- **Touches:** `backend/src/main.ts`, `server.ts`, `routes/hello.ts`,
  `backend/test/`, `frontend/src/Hello.tsx`.
- **Needs from you:** nothing.
