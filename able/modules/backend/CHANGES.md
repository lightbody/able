# Changes to `backend`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2027-01-02: A smaller backend image, and Node set up first

The backend's Docker image no longer carries development packages: its
`node_modules` goes from 488 MB to 192 MB. `deploy-backend` now sets up
Node 24 before its first step that runs `node`.

- **Why:** a smaller image is quicker to build, push and start, and
  Production doesn't hold tools it never uses. Every app with a backend
  should want it. Setting up Node matters only to an app that runs GitHub
  Actions on its own machines: without Node on them, a Production deploy
  would fail. GitHub's runners have it already.
- **Touches:** `backend/Dockerfile` (one `npm prune --omit=dev` after the
  build) and `.github/actions/deploy-backend/action.yml` (one
  `setup-node` step, first).
- **Check first:** that every package the backend imports when it runs is
  in `dependencies`, not `devDependencies`, in the `package.json` of the
  workspace that imports it. One that isn't is now missing from the
  image, and the backend fails to start. If your app uses another Node
  version, use that one in the new step.
- **Needs from you:** nothing.

## 2027-01-02: Limits by route, at Cloudflare first

Reads may be made 300 times a minute as before, other requests 120, and
routes you list as costly 10. The Cloudflare Worker refuses requests over a limit before
they reach Fly.io. Its counts are approximate, and a caller using many
connections at once can get past them, so the backend still counts behind
it, exactly on each machine: with two running, up to twice the limit. The
Worker also stops one IP address making over 1,500 requests a minute.
Someone over a limit sees "You're going a bit fast" in the page, and
reads carry on by themselves.

- **Why:** most requests over a limit never reach Fly.io, and one person's
  burst of writes doesn't block their reading. Every app with a backend
  should want it. It needs the move to one Cloudflare Worker
  (2027-01-01, below).
- **Touches:** `shared/src/rate-limits.ts` (new: the limits, and which
  routes differ), `shared/src/index.ts`, `backend/src/rate-limit.ts`,
  `backend/src/server.ts`, `frontend/worker/api.ts`,
  `frontend/src/api.ts` (`apiFetch()` in place of `BASE`),
  `frontend/src/RateLimitNotice.tsx` (new), `App.tsx`, `App.css`, and the
  components that call the backend. `AGENTS.md` ("Rate limits"), and a
  check in the `review` skill.
- **Your app's own code:** replace each `` fetch(`${BASE}/…`) `` with
  `apiFetch("/…")`. Give a read its sign-in token from a function, as
  `Hello.tsx` does: the wait can outlast a token. Where it writes, catch
  `RateLimitedError` and keep what the person typed. Put `<RateLimitNotice />` on every page that
  calls the backend, or in the layout they share.
- **Your app's own routes:** list any that cost more than most (an AI
  call, an export, an email) in `ROUTE_LIMITS` as `costly`, and move each
  route's own `config.rateLimit` there too, so the Worker applies it.
  `REQUESTS_PER_MINUTE` is gone: if you raised it, change `LIMITS`.
- **Check first:** whether a person could write more than 120 times a
  minute, as an app that saves on each keystroke might, or whether another
  service calls the app that often, such as a webhook. Give those routes
  a higher limit of their own.
- **Needs from you:** no account or setting. Decide which routes are costly.

## 2027-01-01: The backend answers only through the Cloudflare Worker

Part of the core's move to one Cloudflare Worker (`able/CHANGES.md`, same
day), which has the steps for a live app. Take the two together.

The browser calls `/api/…` on the app's own address, and the Worker sends
it on to Fly.io with a secret header. Without that header the backend
answers 403 `forbidden`, before it looks at a token or the database. The
rate limit counts by the client's address as Cloudflare saw it, since
Fly.io now sees only Cloudflare's.

- **Why:** limits and firewall rules at Cloudflare are no use if anyone can
  go round them.
- **Touches:** `backend/src/edge.ts` (new), `server.ts`, `main.ts`,
  `rate-limit.ts` and `routes/health.ts`, `frontend/worker/api.ts` (new),
  `.github/scripts/edge-secret.mjs` (new),
  `.github/actions/deploy-backend/action.yml`, `backend.yml` and
  `preview.yml`.
- **Your app's own code:** a route that reads the client's address from
  `fly-client-ip` or `request.ip` uses `clientIp(request)` from `edge.ts`
  instead. WebSockets, streamed answers and Fly.io's own request headers pass
  through the Worker unchanged, and `fly-replay` works as before.
  `/health` now gives its commit only through the Worker, so a monitor that
  reads it uses `<PROD_FRONTEND_ORIGIN>/api/health`.
- **Needs from you:** nothing new. Each deploy works the secret out from the
  `FLY_API_TOKEN` you already have, so replacing that token now means
  running both the Frontend and Backend workflows again (`SECRETS.md`,
  "Rotating a CI Token").

## 2027-01-01: A rate limit on every backend route

Each user can make 300 requests a minute, counted by IP address when a
request has no valid sign-in. Over that, the backend answers 429
`rate_limited` with `Retry-After`, before the route runs. Unknown
paths count too, and their 404 body is now `{ "error": "not_found" }`, like
the app's other errors. Counts are in
memory on each Fly.io machine, so it needs no new service. It stops
runaway loops and abuse, and isn't meant for exact quotas.

- **Why:** without one, a looping browser tab or one overactive user can
  use up the backend and database, and run up the bill. Every app with a
  backend should want it. CodeQL's `js/missing-rate-limiting` rule
  recognizes it, for routes registered inside the plugin (see below).
- **Touches:** `backend/src/rate-limit.ts` and
  `backend/test/rate-limit.test.ts` (new), `backend/src/server.ts`,
  `errors.ts`, `observability.ts` (a count of refused requests, by route),
  `auth.ts` (a token is verified once per request, though the limit and
  the route both ask), `routes/health.ts` (no limit there), `AGENTS.md`
  ("Rate limits"), `@fastify/rate-limit` in `backend/package.json`.
- **Your app's own routes:** in `server.ts`, routes now register inside a
  plugin, as `api` rather than `app`. Move every route line your app
  added in there too: the limit silently misses a route registered
  outside it. Once there, a route is covered with no change of its own,
  and so is any you add later. Then look for routes that cost more than
  most (an AI call, an export, an email, a paid API), and propose a lower
  limit for each: `{ config: { rateLimit: { max: 10 } } }`.
- **Check first:** whether anything calls your backend more than 300
  times a minute as one user or from one address, such as another
  server, a webhook or a poller. Raise `REQUESTS_PER_MINUTE` (`LIMITS`, if
  you take the 2027-01-02 change too), or give
  that route its own limit. Without the `auth` Module everyone behind
  one address, such as an office, shares a limit.
- **Needs from you:** no account or setting. Decide the lower limits for
  costly routes, if your app has any.

## 2026-12-30: Backend workflows ask for the least access to the repo

`backend.yml` and `preview.yml` now start from `permissions: contents:
read`, like the core's workflows (its note of the same day, which says
what to do if your app added a job that writes to GitHub).

- **Why:** their jobs got the repo's default access, which may be write.
  It fixes CodeQL's `actions/missing-workflow-permissions` alerts there.
- **Touches:** `.github/workflows/backend.yml`,
  `.github/workflows/preview.yml`.
- **Needs from you:** nothing.

## 2026-12-21: A step for PostHog in deploy-backend

With `analytics` and `observability`, and `.github/deploy.env`'s
`POSTHOG_OTEL=on`, `deploy-backend` sets `OTEL_SECONDARY_ENDPOINT` and
`OTEL_SECONDARY_HEADERS`, so a copy of the backend's telemetry goes to
PostHog too (`analytics`'s note of the same day).

- **Why:** `analytics`'s option to send backend telemetry to PostHog.
- **Touches:** `.github/actions/deploy-backend/action.yml`.
- **Needs from you:** nothing, unless you add `analytics` and turn the
  option on.

## 2026-12-21: A Preview's Fly app that can't be destroyed fails the job

Teardown ignored every Fly.io error, so an expired token would have left
each closed PR's app running with nothing showing it. Now "Tear down
preview" fails, unless Fly's list of apps shows there's no such app. The
new daily sweep (see the core note of the same day) destroys apps named
`<FLY_BACKEND_APP>-pr-<n>` that a teardown missed.

- **Why:** leftover apps cost money, and one app made from Able had two.
- **Touches:** `.github/workflows/preview-teardown.yml`,
  `.github/workflows/preview-sweep.yml` and
  `.github/scripts/sweep-previews.js` (new, core),
  `.github/workflows/preview.yml`, which this Module now owns.
- **Needs from you:** nothing beyond the core note.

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
