# Changes to `auth`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2026-12-01: Browser tests sign in as a Test User

Browser tests tagged `@signed-in` sign in through the real AuthKit page,
as a dedicated **Test User**: a real account in the WorkOS Production
environment. There's no auth bypass anywhere. Each test worker signs in
once and passes the session on from test to test, since WorkOS may
rotate the refresh token on every use. After the run, every session it
signed in with is ended, so tokens in uploaded traces are worthless. Two
example tests: the sign-in page shows signed out, and signing in then
**Sign out** works.

- **Why:** signed-in screens are most of an app. Signing in the real way
  also tests sign-in itself, on every Preview.
- **Touches:** `e2e/support/sign-in.ts`, `e2e/support/revoke-sessions.ts`
  and `e2e/tests/auth.spec.ts` (new), plus marked lines in
  `e2e/fixtures.ts`, `e2e/playwright.config.ts`, the browser-tests action
  and `frontend.yml`, `AGENTS.md` (the Test User term, the secrets line)
  and `SECRETS.md` ("The Test User").
- **Needs from you:** a Test User and its two GitHub secrets,
  `E2E_USER_EMAIL` and `E2E_USER_PASSWORD`. Make the user in the WorkOS
  dashboard (Production environment: **Users → Create user**), with a
  real inbox you control as its email (it may be sent a code) and a long
  random password. Only CI gets them. Claude never sees the password.

## 2026-11-12: Sign-in lives in one place on each side

The frontend's sign-in is one component, `<AuthGate>`, in
`frontend/src/auth.tsx`. The backend's JWKS loading moved into
`backend/src/auth.ts` (`loadJwks`).

- **Why:** the rest of the app no longer needs to know how sign-in works.
- **Touches:** `frontend/src/auth.tsx`, `main.tsx`, `App.tsx`;
  `backend/src/auth.ts`, `context.ts`, `main.ts`.
- **Needs from you:** nothing.
