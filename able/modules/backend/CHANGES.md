# Changes to `backend`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2026-12-18: Vitest 4

The backend's tests run on Vitest 4.1.12 (from 2), for its security
fixes; see the core's note of the same date. No test changed.

- **Why:** the advisories against Vitest 2 and `@vitest/mocker`.
- **Touches:** `vitest` in `backend/package.json`, and `package-lock.json`.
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
