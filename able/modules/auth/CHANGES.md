# Changes to `auth`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2026-12-01: Browser tests sign in as Test Users, through WorkOS's API

Browser tests tagged `@signed-in` start signed in. Each test worker makes
a **Test User** for the run with WorkOS's API, already marked verified
(an `@example.com` address: no inbox, no codes), signs it in through the
API, and puts the session where the app keeps one (`localStorage`, since
AuthKit runs in devMode). After the run, the session is ended and the
user deleted. Nothing automates WorkOS's hosted sign-in page, as WorkOS
recommends: it asks a browser in CI to prove it's human. Two example
tests: the sign-in button shows when signed out, and **Sign out** ends a
session. Signed-in tests never run against Production.

- **Why:** signed-in screens are most of an app. The app keeps no auth
  bypass anywhere; only the tests' way of getting a session differs.
  Users made per run need no password to look after, and nothing secret
  is ever typed into a page, so no report or trace can hold one.
- **Touches:** `e2e/support/sign-in.ts`, `e2e/support/delete-test-users.ts`
  and `e2e/tests/auth.spec.ts` (new), plus marked lines in
  `e2e/fixtures.ts`, `e2e/playwright.config.ts`, the browser-tests action
  and `frontend.yml`, `AGENTS.md` (the Test Users term, the CI Tokens
  line) and `SECRETS.md` (a `WORKOS_API_KEY` row, "Test Users").
- **Needs from you:** a new CI Token, `WORKOS_API_KEY`: an API key from
  the WorkOS Production environment (dashboard → **API Keys**), added as
  a GitHub secret. It can manage every user in that environment (WorkOS
  has no narrower key), so only CI gets it.

## 2026-11-12: Sign-in lives in one place on each side

The frontend's sign-in is one component, `<AuthGate>`, in
`frontend/src/auth.tsx`. The backend's JWKS loading moved into
`backend/src/auth.ts` (`loadJwks`).

- **Why:** the rest of the app no longer needs to know how sign-in works.
- **Touches:** `frontend/src/auth.tsx`, `main.tsx`, `App.tsx`;
  `backend/src/auth.ts`, `context.ts`, `main.ts`.
- **Needs from you:** nothing.
