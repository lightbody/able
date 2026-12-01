---
name: e2e
description: Write, run and fix My App's browser tests (Playwright, in e2e/), and work out why one failed. Use when adding or changing a test, when a feature needs one, when the "Browser tests" check fails on a pull request, when a test is flaky, or when a Production @smoke run failed.
---

# Browser tests

The tests are in `e2e/`, an npm workspace with Playwright Test.
AGENTS.md, "Browser tests", has the rules.
This skill is how to follow them.

## Where they run

| Where | What runs | How |
|---|---|---|
| This session, or Development | Tests that need nothing deployed: harness pages and pages you can see signed out | `npm test --workspace=e2e`, which starts Vite itself |
| Each Preview | Every test | CI, on every push to a PR: the "Browser tests" job in `frontend.yml` |
| Production | Only the tests tagged `@smoke`, which must be read-only | CI, after each deploy to `main` |

<!-- able:begin auth -->
Tests tagged `@signed-in` start signed in as a **Test User**: each test
worker makes one for the run with `WORKOS_API_KEY`, already verified,
signs it in through WorkOS's API, and deletes it afterwards
(`e2e/support/sign-in.ts`). Nothing automates WorkOS's hosted sign-in
page: it asks a browser in CI to prove it's human. The key is a CI Token
only CI has, so in a session signed-in tests can't run: push, and let CI
run them. Never ask the user for the key, and never add a sign-in bypass
to the app. A test that needs its own session, such as one that signs
out, makes its own (`TestUser.make`).

A test tagged both `@smoke` and `@signed-in` signs in as the **Smoke
User** instead: the real account the owner set up by hand
(`SMOKE_USER_EMAIL` and `SMOKE_USER_PASSWORD`, `SECRETS.md`), wherever the
test runs. The state that account is in is written at the top of the
smoke test files. Rely only on that, and leave it as you found it: a
smoke test that changes anything undoes it in a `finally`. If the app has
no Smoke User yet, smoke tests stay signed-out.

### Datasets

A signed-in test should start from a **dataset**, not from an empty
account or from clicking through setup. That's the default: an empty
account is the exception, for tests of first use. The app should always
have at least one dataset for its main feature. When a feature lands
without one, add it (with a backend test), and give the feature a browser
test that uses it:

```ts
test.describe("with a family", () => {
  test.use({ dataset: "family-with-kids" });
  test("…", { tag: ["@deployed", "@signed-in"] }, async ({ page }) => { … });
});
```

It gets a fresh Test User of its own, with the dataset loaded through
`POST /e2e/init/:dataset` on the Preview's backend. The registry,
`backend/src/e2e/datasets.ts`, lists each dataset with a one-line
description: pick from it before writing a new one. A dataset is a
function run in the backend with the Test User's id. Build it from the
app's own domain functions, so seeded data follows the app's rules, and
write SQL only where no function exists. Give each new one a backend
test that loads it and checks what it made. People a dataset adds
besides the Test User (a family's kids, say) are data only: nobody signs
in as them. Add them through the app's own functions too (its invite or
join flow, say), with made-up ids, so its rules still apply. A test that
must act as a second person makes a second `TestUser` and has it join
through a dataset.

The first browser test that loads a dataset is also what proves the
WorkOS JWT template is in place: without it, `/e2e/init` answers
`not_a_test_user` (an Environment failure: `SECRETS.md`, "Test Users", says what the template must hold).

The route exists only on Previews, and accepts only Test Users (a claim
WorkOS's JWT template copies from their metadata). So a dataset can't
run here, in Development or against Production, and a `@smoke` test
never uses one.
<!-- able:end -->

In Claude Code cloud sessions, Chromium is preinstalled and
`playwright.config.ts` uses it. Never run `playwright install` there.
Traces are off by default. Turn them on (`--trace on`) only to debug one
failure: recording every test is slow.

```bash
npm test --workspace=e2e                                 # what can run here
npm test --workspace=e2e -- tests/home.spec.ts --trace on  # one file, with a trace
```

## Writing a test

- **Import from `../fixtures`**, not `@playwright/test`.
- **Tag it** (`test("…", { tag: ["@deployed"] }, …)`):
  - `@deployed`: needs something only a deployed app has, so it can't
    run on localhost.
  - `@signed-in`: starts signed in (see "Where they run"). Always add `@deployed` with it. <!-- able:only auth -->
  - `@smoke`: also runs against Production after each deploy. It reads,
    and anything it changes, it undoes.
  - `@mobile`: also runs at a phone's size (the `mobile` project).
- **Cite the Spec.** A test that covers a criterion starts its title with
  it: `test("[NOTES-2] shows the author's name", …)`.
  `criteria-check.mjs` checks the citations. The citation is also what
  tells a regression from an out-of-date test (see "When a test fails").
- **Locate by role, label or text**: `getByRole("button", { name: "Add" })`,
  `getByLabel("Email")`, `getByText(…)`. These are what a user sees, and
  what you read in an accessibility snapshot, so they survive refactors.
  Use `getByTestId` only where an element has no stable accessible name
  (a list row whose text changes, a canvas). Never locate by CSS class or
  XPath: the lint fails on it.
- **Give the UI the names tests need.** If a control has no accessible
  name, fix the component (a `<label>`, an `aria-label` or visible text),
  not the test. A list row whose text changes gets
  `data-testid={`<thing>-${id}`}`, keyed by a stable id.
- **Wait through assertions only.** `await expect(locator).toBeVisible()`
  and the other web-first assertions retry until they pass. Never
  `waitForTimeout`, and never `networkidle`. For a live update, assert on
  the row you expect.
- **Hold time and data still.** Use `page.clock` for anything that depends
  on the time of day. Give data a test creates a unique name
  (`Date.now().toString(36)`), so a retry never finds its own earlier row.
  <!-- able:begin postgres -->
  A Preview's database starts as a copy of Production's and is thrown away
  with the Preview.
  <!-- able:end -->
- **Know the screen before a `@deployed` test.** Those run only in CI,
  and each try costs a Preview deploy (minutes). Read the feature's Spec
  first, and look at the screen through a harness page where there is
  one, so the first push is right. Spec details (a finished section that
  folds away, say) are exactly what a guess gets wrong.
- **Screens with many states** are easier to test through a harness page
  (AGENTS.md, "Verifying UI changes"): stubbed data, nothing deployed,
  and it runs here.
- **Ask about other sizes and browsers.** When a feature is used on a
  phone or a tablet, offer the user a test tagged `@mobile`, or a tablet
  project (`devices["iPad Pro 11"]`). Offer WebKit or Firefox only when
  the feature leans on something that differs between browsers: each
  browser adds a full run to CI.
- **Never type a secret into a page.** A failing test's report keeps a
  snapshot of the page, fields included, and a trace records the text
  `fill()` typed. Both are uploaded.
- Run `node .github/scripts/e2e-check.mjs` and
  `npm run typecheck --workspace=e2e` before you push.

## When a test fails

On a pull request you opened, a failing **Browser tests** check wakes you.
Work out which of four kinds of failure it is, with evidence, before you
change anything.

### 1. Get the report

The job summary and the PR comment name each failure and its first error
line. For more, download the run's artifact
(`e2e-report-<attempt>`, kept for 7 days):

```bash
run=<run id, from the check's details URL>
gh api "repos/{owner}/{repo}/actions/runs/$run/artifacts" --jq '.artifacts[] | "\(.id) \(.name)"'
gh api "repos/{owner}/{repo}/actions/artifacts/<id>/zip" > report.zip   # in your scratchpad
```

Each failing test has a folder in `test-results/` with an
`error-context.md`, a screenshot and, from its retry, a `trace.zip`. Read
the trace with the `playwright-trace` skill
(`npx playwright trace open <trace.zip>`, then `actions --errors-only`,
`snapshot <id>`). A trace records network traffic, tokens included: never
quote request headers or bodies from one, in chat or on GitHub.

### 2. Read what the test claims

- The criterion its title cites, in `docs/specs/`, on this branch and on
  `main` (`git diff origin/main -- docs/specs/`).
- The PR's diff of the code behind the failing step.

### 3. Classify it

| Kind | The evidence | What you change |
|---|---|---|
| **Regression** | The criterion is unchanged, and the app no longer does what it says. | The app. Never the test. |
| **Drift** | This PR changed the criterion, or changed copy, labels or layout that no criterion pins down, and the test still expects the old. | The test, to match. |
| **Test bug** | The trace shows the test racing the app, or targeting the wrong element, with the app behaving correctly. | How the test waits or locates. |
| **Environment** | The Preview wasn't up, or a service the app runs on failed. | Nothing yet: re-run the job once. If it fails again, report it. |
| **Environment: Smoke User missing on this Preview** | A `@smoke @signed-in` test fails on a Preview because the Smoke User's data isn't there: the Preview's database was copied from Production before the Smoke User was set up. | Reset that Preview's database from Production: `neon branches reset preview/pr-<n> --parent` (with `NEON_API_KEY=proxy-injected`), then re-run. Check its Realtime setting survived. | <!-- able:only postgres -->

A WorkOS API call that failed while making a Test User is an Environment failure too. <!-- able:only auth -->

If the code and the Spec disagree and you can't tell which the user meant,
the Spec wins: treat it as a regression and say so on the PR. Never change
a Spec to make a test pass. A Spec changes only when the user decides how
the feature should behave.

### 4. Act, in the same PR

- Fix whatever the table says, run what you can here, push, and let CI
  judge the rest.
- The commit message names the kind and the evidence: "Drift: GREET-3 now
  says …, so the test expects …", or "Regression: GREET-6 says oldest
  first, and the query sorted newest first".
- Send the user one message: the kind, the evidence, and what you pushed.

### Never

- Skip, `fixme`, `test.fail`, quarantine or delete a failing test, or
  `.only` the others. The lint fails on all of them, and so does a
  reviewer.
- Loosen an assertion until it matches a regression.
- Add a fixed wait, or more retries, to quiet a flaky test.
- Change a Spec, or a criterion's id, to make a test pass.

## Flaky tests

CI retries a failing test twice. One that passes on a retry is **flaky**:
the PR comment names it, and it's a bug. If this PR's change made it
flaky, fix it in this PR, as a test bug or a regression. If it was flaky
before, tell the user, and with their yes, file an issue (the `issues`
skill) naming the test and the run.

## A failed @smoke run on Production

It runs after a deploy to `main`, so no PR session is watching it. When
the user asks about one, investigate it as above, using the run on `main`
and Production's telemetry (the `observability` skill). <!-- able:only observability -->
Fix it in a new PR. Don't re-run it repeatedly against Production.

## Playwright's own agents

`npx playwright init-agents` generates planner, generator and healer
agents. Don't use the healer: it marks a test `test.fixme()` when it
can't fix it, which breaks the rules above. The planner and generator can
help draft tests from a Spec, if the user wants them. Their MCP server
(`npx playwright run-test-mcp-server`) can step through a test that runs
here. Whatever they write follows this skill.
