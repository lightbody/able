# Changes to `backend`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2026-12-20: Fastify 5

The backend moves from Fastify 4.29.1 to 5.12.5, the lowest version that
clears Fastify's open Dependabot alerts (five of them high), and those of
the packages it brings (find-my-way, fast-uri, semver). `@fastify/cors`
moves to 10.0.0, the first that supports Fastify 5. `buildApp` passes
the request logger as `loggerInstance`: Fastify 5 refuses a ready-made
logger as `logger`.

- **Why:** security fixes. Every app with `backend` has the same alerts.
- **Touches:** `backend/package.json`, `backend/src/server.ts`,
  `package-lock.json`. An app that has added its own Fastify code should
  check it against Fastify's v5 migration guide
  (https://fastify.dev/docs/latest/Guides/Migration-Guide-V5/): routes
  need full JSON schemas, and `reply.redirect` takes its status second.
- **Needs from you:** nothing.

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
