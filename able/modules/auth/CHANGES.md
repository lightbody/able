# Changes to `auth`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2027-01-01: New addresses in WorkOS, for the Cloudflare Worker

Part of the core's move to one Cloudflare Worker (`able/CHANGES.md`, same
day).

- **Why:** Previews, and Production until it has a Custom Domain, move from
  `pages.dev` to `workers.dev`, and WorkOS signs people in only at
  addresses it knows.
- **Touches:** `e2e/support/sign-in.ts` (datasets load through `/api`).
- **Needs from you:** in WorkOS (**Production** environment →
  **Applications** → the app), add two addresses in two places: the
  **Redirects** tab, under **Redirect URIs**, and the **Session** tab, under
  **Manage**, which holds the CORS origins. Save each, with no trailing
  slash, before the pull request opens: `https://<App Handle>.<account>.workers.dev` and
  `https://pr-*-<App Handle>.<account>.workers.dev`. Keep the old ones,
  and the default, as they are until the move is finished.
  An app that was on `pages.dev` has one more address to add at the end,
  under **Sign-out URIs** (the core's note, step 6).
  Your agent then runs both checks in this Module's `SETUP.md`, "Step 7"
  (**Verify**), for each address. Each place has its own check, and one
  passing says nothing about the other.

## 2026-12-21: Signed-in users identified to PostHog

With `analytics`, `<AuthGate>` tells PostHog who is signed in, by their
WorkOS user id alone, and forgets them on sign-out
(`useAnalyticsUser`, one line in `frontend/src/auth.tsx`;
`analytics`'s note of the same day).

- **Why:** so events count people, not page loads.
- **Touches:** `frontend/src/auth.tsx`.
- **Needs from you:** nothing. Without `analytics` there's no change.

## 2026-12-16: The sign-in page leaves room for the "Built with Able" link

`.landing` in `frontend/src/App.css` is now 7rem shorter than the
window, so the "Built with Able" link (see `able/CHANGES.md`, same date)
shows below the sign-in card without scrolling.

- **Why:** the sign-in page is the one every visitor sees.
- **Touches:** `.landing` in `frontend/src/App.css`. If you don't take
  the link, skip this too.
- **Needs from you:** nothing.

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
  the WorkOS Production environment
  (https://dashboard.workos.com/api-keys, a long expiry or none), added
  at `https://github.com/<owner>/<repo>/settings/secrets/actions/new`. It can manage every user in that environment (WorkOS
  has no narrower key), so only CI gets it.

## 2026-12-01: Datasets for Test Users, and an optional Smoke User

**Datasets.** A signed-in browser test can start from a named state,
`test.use({ dataset: "…" })`, instead of clicking through setup. It gets a
fresh Test User of its own, and `POST /e2e/init/:dataset` loads the
dataset for it: code in `backend/src/e2e/`, run with the user's id, using
the app's own domain functions. Three things keep the route to Test Users
on Previews:
- it exists only where `deploy-backend` sets `E2E_DATASETS=on`, which
  `preview.yml` does and Production never does;
- the caller's token must carry `urn:able:e2e: "true"`, which a WorkOS JWT
  template copies from metadata that only `WORKOS_API_KEY` can set;
- it seeds only the caller's own account.

**Smoke User.** Smoke tests tagged `@signed-in` sign in as an optional,
long-lived real account the owner sets up by hand, wherever they run.
Without one, smoke tests stay signed-out.

- **Why:** tests stop repeating onboarding and seeding, and Production can
  get signed-in checks without seeding Production.
- **Touches:**
  - backend: `backend/src/routes/e2e.ts`, `backend/src/e2e/datasets.ts` and
    `backend/test/e2e.test.ts` (new); `identify()` in `backend/src/auth.ts`;
    marked lines in `server.ts`, `main.ts`, `deploy-backend` and `preview.yml`;
    a `token(sub, claims)` option in `backend/test/support/auth.ts`
  - tests: `e2e/support/sign-in.ts` (Test Users get metadata, plus datasets
    and the Smoke User)
  - CI: two more optional secrets passed to the browser-tests action, and a
    `concurrency` group so smoke runs never overlap
  - docs: `AGENTS.md`, `SECRETS.md` ("The smoke user", and a WorkOS row in
    "The baseline") and the `e2e` skill
- **Adapting:** write at least one dataset for the app's own main feature
  (with the app's own functions, and a backend test), plus a browser test
  that uses it. The `greetings` dataset is only an example: leave it out
  if the app doesn't show greetings. The first test that loads a dataset
  is what proves the JWT template below.
- **Needs from you:**
  - **A WorkOS Claude Code Token** for `api.workos.com`: a second API key
    from the WorkOS Production environment
    (https://dashboard.workos.com/api-keys), with a short expiry such as
    1 hour: Claude asks for a fresh one whenever there's WorkOS work.
    Claude asks for it with a card, then uses it to set **the JWT
    template**: it adds
    `"urn:able:e2e": "{{ user.metadata.e2e || 'false' }}"`, merged into any
    template already there, and shows you the result first if there was
    one. Real users' tokens just carry `"false"`. `SETUP.md` step 7, Parts
    4 and 5, has the steps.
  - **A Smoke User (recommended):** sign up on Production with a real
    inbox, set the account up, say what the signed-in smoke tests should
    prove, and add `SMOKE_USER_EMAIL` and `SMOKE_USER_PASSWORD` at
    `https://github.com/<owner>/<repo>/settings/secrets/actions/new`.
    Claude should offer this during the upgrade, not just mention it: it
    asks whether you have one, and you set one up or say no. `SETUP.md`
    step 10 walks through it. A Smoke User set up mid-PR isn't in that PR's
    Preview database yet: the `e2e` skill says how to fix it.

## 2026-11-12: Sign-in lives in one place on each side

The frontend's sign-in is one component, `<AuthGate>`, in
`frontend/src/auth.tsx`. The backend's JWKS loading moved into
`backend/src/auth.ts` (`loadJwks`).

- **Why:** the rest of the app no longer needs to know how sign-in works.
- **Touches:** `frontend/src/auth.tsx`, `main.tsx`, `App.tsx`;
  `backend/src/auth.ts`, `context.ts`, `main.ts`.
- **Needs from you:** nothing.
