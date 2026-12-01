# Plan: Functional testing (core)

Status: draft, awaiting approval
Spec: none.
This is Able's own work, which gets a Plan but no Spec
(AGENTS.md, "Able's own Plans").
It adds `[GREET-n]` citations to tests of the existing
`docs/specs/greetings.md` example.

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Every app gets Playwright browser tests.
They run in CI against each Preview once it serves the PR's commit,
and a read-only smoke set runs against Production after each deploy.
Tests sign in through the real AuthKit page as a dedicated test user.
When a test fails, the agent decides from the Spec
whether the app regressed or the test is out of date,
and fixes whichever is wrong.
A test is never skipped, quarantined or marked `fixme` to get green.

## Approach

### Where tests run

- **Preview:** the full suite, in CI, on every push to a PR.
  Tests may write data: the Preview's Neon branch is thrown away.
- **Production:** only tests tagged `@smoke`, all read-only,
  after each merge to `main`.
  The deploy workflows run it after deploying Production
  (`frontend.yml`, and `backend.yml`'s "Smoke tests" job):
  the same commit gate waits until Production serves the merged commit,
  then runs `--grep @smoke` against the Production Origin.
  That run belongs to the commit on `main`, not to the PR.
- A smoke failure gets GitHub's failed-run notification, nothing more,
  for now.
  The PR's agent has usually stopped watching by then,
  and the run isn't tied to the PR anyway.
  Noticing and acting on it is left to the software factory (#37),
  like other Production signals.
- **Development and agent sessions:** harness pages,
  and pages that need no sign-in, against `vite`
  (Playwright's `webServer`).
  Signing in can't work there:
  WorkOS Production won't redirect to `localhost`.
- In cloud sessions, Playwright uses the preinstalled Chromium
  (`/opt/pw-browsers/chromium` when the pinned version differs)
  and runs with `--trace off` unless debugging one failure.
- Chromium only.
  A desktop project runs everything.
  A `mobile` project (Chromium at a phone's viewport,
  such as Playwright's `Pixel 7`) runs the tests tagged `@mobile`.
  Able ships one, as the example of testing a phone layout.
- When writing new tests, the `e2e` skill offers the user
  a phone or tablet viewport, or another browser,
  where the feature calls for it.

### Waiting for the Preview

- The two halves of a Preview deploy in separate workflows
  (Pages in `frontend.yml`, Fly and Neon in `preview.yml`).
- The frontend build writes `version.json` with the commit SHA.
  The backend's `/health` adds `version` (marked `able:only backend`).
- A **Browser tests** job in `frontend.yml`, after the Pages deploy
  (which knows the Preview's URL), polls both until they report the
  run's commit, with a timeout.
  Both workflows build the same commit for one push.
  It never waits a fixed time, and never tests a previous commit.
- PRs that change only docs skip it, as the other jobs do.
  It skips itself rather than using `paths-ignore`,
  so it can be a required check.
- **Required before merge.**
  The Preview run is a required status check on `main`.
  A new playbook step adds a ruleset requiring it,
  with `gh api`, and checks it took.
  A skipped job counts as passing,
  so docs-only PRs and fork PRs aren't blocked.

### Signing in (`auth`)

- A **test user** in the WorkOS Production environment,
  with a password.
  Its email should be a real inbox the user controls,
  such as a plus address on their own domain.
  WorkOS may send it a verification code,
  at sign-up or when Radar challenges a new device.
  An `example.com` address can never receive one,
  which would leave the flow stuck.
  The dry run shows whether a code is ever sent.
- Able sets up one test user.
  An app that needs more roles (family-hub's admin and kid)
  adds more, following the same pattern.
  `E2E_USER_EMAIL` and `E2E_USER_PASSWORD` are GitHub secrets
  and nowhere else: not in the Agent Environment, not in the repo.
- These are the first GitHub secrets that aren't API tokens.
  AGENTS.md's "only API tokens" line and `SECRETS.md` say so,
  including how to rotate the password.
- `e2e/support/sign-in.ts` opens the app, clicks **Sign in**,
  fills in the hosted AuthKit form and waits for a session.
  It then saves Playwright's `storageState`.
  AuthKit runs in `devMode`, which keeps the refresh token in
  `localStorage`, so the saved state carries the session.
- There's no auth bypass in any App Environment.
- WorkOS bot protection is handled as it comes up.
  If the dry run needs WorkOS's API instead,
  for example to create sessions without the sign-in page,
  that's a new path.
  Then a separate issue streamlines the playbook to capture
  a WorkOS API key, as a CI Token and a Claude Code Token.
- WorkOS may rotate refresh tokens, so a saved state can die after
  one use.
  Each worker signs in once (a worker-scoped fixture) into its own file,
  and saves the context back to it after every signed-in test,
  so the next test starts from the newest token.
  The dry run shows whether rotation happens.
- After the run, a global teardown ends every session it signed in with
  (as AuthKit's `signOut()` does), so tokens in uploaded traces are
  worthless.
- The AuthKit page's markup belongs to WorkOS.
  Its locators live only in `signIn()`.
  A failure there is classed as Environment, not Regression.
- Previews branch their database from Production.
  So whatever the test user owns in Production
  is already in every Preview.
- PRs from forks get no secrets and no Preview.
  The report says "not run", never "passed".

### Preventing brittleness

- **Locators:** `getByRole`, `getByLabel` and `getByText` first.
  `data-testid` only where an element has no stable accessible name,
  such as a list row whose text changes.
  No CSS-class or XPath selectors.
- **The UI earns its locators.**
  AGENTS.md gains a rule:
  every control has an accessible name
  (a `<label>`, `aria-label` or visible text).
- **Waiting** only through web-first assertions
  (`expect(locator).toBeVisible()`).
  Never `waitForTimeout` or `networkidle`.
- **Time and data:** `page.clock` for anything that depends on the time,
  and a per-run suffix on data a test creates.
- **Harness pages** (AGENTS.md, "Verifying UI changes") for screen-level
  checks, which run anywhere with no sign-in.
- **A lint,** `.github/scripts/e2e-check.mjs`.
  It fails on `.skip`, `.fixme`, `.only`, `test.fail`,
  `waitForTimeout`, `networkidle`, and CSS-class or XPath selectors
  under `e2e/`.
  The config also sets `forbidOnly`.
- **Retries:** 2 in CI.
  A test that passes on retry is reported as flaky, by name,
  in the job summary and the PR comment.

### Healing: the `e2e` skill

- The session that opened the PR is subscribed to it,
  so a failing `e2e` check wakes it.
- The skill's procedure:
  1. Download the run's report and each failure's `trace.zip`,
     and read them with `npx playwright trace`.
  2. Read the criterion the test cites (`[GREET-2]`),
     on the PR's branch and on `main`,
     and the PR's diff of the code that step touches.
  3. Classify the failure, with that evidence:
     - **Regression:** the criterion is unchanged,
       and the app no longer meets it.
     - **Drift:** the PR changed the criterion,
       or changed copy or structure the Spec doesn't pin down.
     - **Test bug:** the trace shows the test racing the app,
       or targeting the wrong element.
     - **Environment:** the Preview, AuthKit or Neon wasn't ready.
  4. Act in the same PR.
     For a regression, fix the app.
     For drift or a test bug, fix the test.
     For an environment failure, re-run once, then report.
     Then send the user one message with the class and the evidence.
- Never: skip, `fixme`, quarantine, loosen an assertion
  to match a regression, or change a Spec to make a test pass.
- Playwright's healer agent (`init-agents`) isn't shipped:
  it marks a test `test.fixme()` when it can't fix it,
  and is told to "do the most reasonable thing possible
  to pass the test".
- Playwright's `playwright-trace` skill is vendored.
  Its test MCP server (`run-test-mcp-server`) is offered
  for live debugging of tests that need no sign-in,
  and its planner and generator for writing tests from a Spec.

### Traceability

- Test titles cite criteria.
  `criteria-check.mjs` already reads `*.spec.ts`.
- Each Module's example feature gets one test.

## Files

- `e2e/` (core): a new npm workspace with `@playwright/test`
  pinned to an exact version, and `playwright.config.ts`
  with `desktop` and `mobile` projects.
  `E2E_BASE_URL` picks the target; when it's unset, the config starts
  `vite` and leaves out tests tagged `@deployed`.
  `e2e/fixtures.ts` is what tests import (`test`, `expect`).
- `e2e/tests/home.spec.ts` (core): the page loads with its App Name
  heading. Tagged `@smoke` and `@mobile`.
- `e2e/support/sign-in.ts`, `e2e/support/revoke-sessions.ts`,
  `e2e/tests/auth.spec.ts` (`auth`):
  sign in, and **Sign out** returns to the Landing page.
- `e2e/tests/hello.spec.ts` (`backend`):
  "Hello from the API!" appears.
- `e2e/tests/greetings.spec.ts` (`postgres`):
  a greeting that's added appears in the live list. Cites `[GREET-n]`.
- `.github/actions/browser-tests/` (core, with marked lines):
  wait, run, report, upload traces.
  A composite action, not a reusable workflow, so the check keeps one
  name ("Browser tests") whether it runs or skips.
- `frontend.yml` (core): the **Browser tests** job,
  for each Preview and, on `main`, the `@smoke` run.
  `backend.yml` (`backend`): a "Smoke tests" job after its deploy.
- `.github/scripts/e2e-report.js` (core): the job summary and PR comment.
- `frontend/vite.config.ts` (core): writes `version.json`.
- `backend/src/routes/health.ts` (`backend`): returns `version`.
- `.github/actions/deploy-backend` (`backend`):
  passes the commit SHA to the backend.
- `.github/scripts/e2e-check.mjs` (core): the lint.
- `.claude/skills/e2e/SKILL.md` (core):
  writing tests, running them, and triage.
- `.claude/skills/playwright-trace/` (core): vendored from Playwright.
- `.claude/hooks/session-start.sh`: nothing to install
  (Chromium is preinstalled in cloud sessions).
- `able/check.sh` (`template`): every combination also runs
  the tests that need no sign-in, against `vite preview`.
- `able/modules/*/MODULE.md`: list the Module-owned `e2e/` files.
- Docs:
  - AGENTS.md: a "Browser tests" section,
    and an updated "Verifying UI changes".
  - README: "Tests".
  - `SECRETS.md`: the test user.
  - `auth`'s `SETUP.md`, step 7: create the test user
    and store its secrets.
  - PLAYBOOK.md Terms: add **Test User**.
  - PLAYBOOK.md: a step that makes `e2e` a required check on `main`.
  - `site/`: the FAQ's "There's no browser test suite yet",
    and the "Tests on every change" bullet.
  - Change notes: `able/CHANGES.md`
    and each affected Module's `CHANGES.md`.

## Verification

- In this repo: `node able/lint.mjs`,
  `able/check.sh` for `none` and for the full app,
  and the e2e lint.
  The suite passes against `vite preview`.
  Able has no `deploy.env` values,
  so it can't run against a Preview here.
- **Dry run in family-hub**, brought in through the `able` skill,
  in one PR:
  1. Sign-in from GitHub runners isn't challenged by WorkOS,
     over at least 5 runs in a row.
  2. Two or more workers stay signed in, despite refresh-token rotation.
  3. No test runs against the previous commit's Preview.
  4. Two staged failures, each in a throwaway commit:
     - a button renamed, with its Spec updated:
       the skill must say Drift and fix the test.
     - chores behaviour the Spec describes, broken:
       the skill must say Regression and fix the app.
  5. The `@smoke` run against Production after merge.

## Open questions

None. The first round's answers are in the body above.
