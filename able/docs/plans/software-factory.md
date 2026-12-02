# Plan: the `software-factory` Module

Status: draft, awaiting approval
Issue: #37 (roadmap #31)
Spec: none. Able's own work gets a Plan only.

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Today every step of the loop waits for the owner to start a session.
The core skills already describe the loop:
Specs and Plans (#48), issues (#49) and browser tests (#51).
This Module makes it run by itself:

1. **Build.** The owner labels an issue `ready`.
   A session opens a draft PR with a Spec and/or Plan,
   asks its questions, and builds once the owner approves.
2. **Review.** A PR is opened or marked ready, or gets a push,
   and isn't a draft.
   A fresh session reviews it and posts line comments.
3. **Telemetry sweep** (only with `observability`).
   On a schedule the owner picks,
   a session follows the `health-check` skill
   and files new bugs as `from-telemetry` issues.

Two new skills that are useful without the factory,
and that the factory follows (decided in review):
`review` (core) and `health-check` (`observability`).
Both start skinny and grow after this PR lands (#64).

It's one Claude Code **scheduled task** (formerly "routine"),
"My App Software Factory Trigger", with two triggers:
- **a schedule**, a few times a day, which the owner tunes
  to control token use. Each run catches up on all three jobs;
- **its API trigger**, for work that shouldn't wait.
  A scheduled task can't watch GitHub itself
  (its own GitHub triggers allow one action each),
  so a small workflow in the repo calls the API trigger
  when a GitHub event matters.
  Decided in review: keep the workflow, for fast turnaround
  (Build and Review start within about a minute,
  not at the next scheduled run).
The owner still decides what gets built, approves each Plan,
and merges. Nothing merges by itself.

## How it fits together

```
GitHub event ──> .github/workflows/factory.yml
                   filters with `if:` (who, which label, draft…)
                   POST /v1/claude_code/routines/<id>/fire
                   body: {"text": "<event as JSON>"}
                         │
                         v
            the Factory task (one per app, the Factory Owner's)
              prompt: "Follow the factory skill for the event
                       in the routine-fire-payload."
              repo: the app's · env: the Factory Environment
              auto-fix: on · connectors: none
              schedule: a few times a day (catch-up)
                         │
                         v
            .claude/skills/factory/SKILL.md
              claims · Build · Review · Telemetry sweep
                │            │            │
                │      skills/review  skills/health-check
                v
            .claude/skills/spec-writing (Build's Spec and Plan)
```

## What testing showed

Tried on this repo on 2026-12-02, with probe tasks that only
printed what they received, and two throwaway PRs (#57, #58).

**GitHub triggers on the task itself** (the form's own):

- One trigger per task, and each picks **one** action
  ("opened", "ready for review", …) or "any pull request event".
  Review alone would need three tasks, each with its own filters.
  That's too much for the owner to set up and keep in step,
  so this Plan doesn't use them.
- A run gets only a pointer: event, action, repo, number,
  also as `CCR_TRIGGER_*` variables. No sender, no labels.

**API triggers, fired from a workflow** (this Plan's design):

- The workflow calls the task's fire URL,
  `https://api.anthropic.com/v1/claude_code/routines/<task id>/fire`,
  with the task's token as a bearer token
  and `anthropic-beta: experimental-cc-routine-2026-04-01`.
  It answers in about a second with the new session's link.
- The run gets the workflow's JSON as its own message,
  in a `<routine-fire-payload>` block marked as data.
  The prompt has to say to read it.
  No `CCR_TRIGGER_*` variables on API fires.
- Tested and working: `pull_request` opened (draft),
  ready_for_review, converted to draft, synchronize, labeled;
  `pull_request_review` submitted (a comment review),
  with `review_state` and the reviewer's association.
- `closed` and `reopened` on #58 started no run
  within a few minutes. The factory doesn't need `closed`;
  `reopened` should be checked again when building.
- Events made by Claude sessions start workflows too:
  a `git push`, a label added through the API,
  and marking ready or draft through the API all fired.
  So Build marking its own PR ready will start Review.
- GitHub Actions took from 8 seconds to about 6 minutes
  to start a run after the event,
  so a run can arrive after a later event on the same PR.
  The skill reads the PR's current state, not the payload's.
- Fork PRs get no secrets, so they can't fire.
  The workflow also checks the head repo, so they don't try.
- `issues` and `issue_comment` workflows only run
  from the default branch, so their probe went in through #59.
  Tested and working on a throwaway issue (#60):
  opened, labeled, unlabeled, a comment on the issue,
  and a comment on a PR.
  - `labeled` and `unlabeled` name the one label changed
    (`label`), as well as all the issue's labels.
  - The sender and the issue's and comment's author associations
    are in the event. The sender's own association isn't,
    but only people with triage access can change a label.
  - A comment on a PR arrives as `issue_comment`
    with `issue.pull_request` set,
    so "a comment saying so" can approve a Plan.

**The run itself:**

- It acts through the Factory Owner's GitHub account (`lightbody`).
- It starts on the **default branch**, on a fresh `claude/…` branch,
  even for a PR event. The skill checks out what it works on.
- It runs in Auto mode, with read-only memory.
- It has the scheduled-task tools (create, update, delete, fire).
  The skill must never use them.
- Even a run that does almost nothing loads about 40k tokens
  of context, so most events must stop in the workflow,
  not in a run.

**Making the task:**

- A task Claude creates with its tools
  is **hidden** in the owner's list
  ("1 hidden scheduled task that Claude set up … · Show"),
  and has **no repository**, which Claude can't set.
  Its runs couldn't push:
  "lightbody/able is not in this session's authorized repository set".
- The owner can finish it in the form, at its own link,
  `https://claude.ai/code/routines/<task id>`:
  that's how the auto-fix probe got its repository.
- Editing the Claude-made probe task in the form:
  **Save changes** stayed greyed out at first
  (see the quirk below).
- **The form is only on claude.ai in a web browser**
  (claude.ai/code/routines).
  The iOS and iPad apps don't offer these settings,
  so setup tells the owner to use a browser for this step.
- "Auto-fix pull requests" watches CI
  and review comments on PRs the task opens,
  and lets Claude push fixes.
  The Claude-made task's runs reported it on
  (`autofix_on_pr_create: true`), while its form showed it off.
- Tested on a throwaway PR (#61) that a task's run opened:
  - Opening the PR **subscribed the run to it automatically**.
  - A comment review saying "Approved" **woke the idle run
    6 seconds later**, with the reviewer, their association
    (`OWNER`), the review's state (`commented`) and its text.
    The run has to read the text: the state isn't `approved`.
  - A plain PR comment did **not** wake it
    (nothing after several minutes).
- So approving a Plan needs no workflow event:
  the owner submits a review, and the run that opened the PR
  wakes and builds.
- Editing a task in the form: **Save changes** stays greyed out
  until a trigger changes. Adding an API trigger
  (without generating a token) was enough.
  A schedule of "Manual" can't be chosen again
  once changed to something else.
- The fire token is shown once, in the task's form.
  The fire URL contains the task's ID, which isn't secret.

## Approach

### Who it's for: one Factory Owner

- The task belongs to one person's claude.ai account,
  and every run acts through their GitHub account and plan.
  That person is the **Factory Owner** (a new Term).
- Recommended: the app's lead, usually its owner.
- It can be someone else:
  a coworker, or a dedicated account that isn't a real person
  (its own GitHub user with write access, and its own Claude plan).
  A dedicated account has a side benefit:
  Build's PRs aren't the lead's,
  so the lead can approve them on GitHub.
- It suits one person or a small team who trust each other.
  Each run acts with the Factory Owner's rights and uses their plan,
  so anyone the workflow lets fire it
  is steering an agent with that access.
  As a team grows, that trust, one plan's limits,
  and depending on one person are what give out.
- Able supports only this. Running agents under a bot identity
  with its own Anthropic API key isn't part of this Module.
- The site, the README, `SETUP.md` and the skill all say so,
  in a few lines each,
  and setup asks who the Factory Owner will be.

### One task, one workflow

- **The task**, made once (decided in review):
  - Claude creates it with its tools,
    on the Factory Environment, which the owner made first:
    name "My App Software Factory Trigger";
    prompt: "Follow the `factory` skill
    for the event in the routine-fire-payload.
    With no payload, run its catch-up.";
    the schedule; no connectors.
  - The owner finishes it in the form, at its link:
    the app's repository, auto-fix on,
    and an API trigger, whose token they generate.
  - The environment comes first because
    `create_trigger` otherwise attaches the task to the
    calling session's, the Agent Environment,
    which holds the deploy tokens.
    A scheduled run could fire there before it was moved.
- **The workflow**, `.github/workflows/factory.yml`,
  owned by the Module, is only the API trigger's caller.
  Everything about which events fire,
  and who may fire them, is in the repo, reviewed like code,
  and reaches apps through "pull latest Able".
- **Config:** the task's ID in `.github/deploy.env`
  as `FACTORY_TASK_ID` (not a secret),
  and its token as the GitHub secret `FACTORY_FIRE_TOKEN`,
  a CI Token like the others.
  The workflow skips itself while either is missing.

### Which events fire, and who may fire them

The workflow sends only structured fields
(event, action, number, draft, head branch and commit,
author and their association, sender, label, review state),
never titles, bodies or comment text.

| Event | Fires when | Procedure |
|---|---|---|
| `issues.labeled` | the label is `ready` | Build: start |
| `pull_request` opened, reopened, ready_for_review, synchronize | not a draft; author is `OWNER`, `MEMBER` or `COLLABORATOR`; head is in this repo | Review |
| schedule (on the task) | no payload | Catch-up |

- Everything else never reaches a run.
- Only people with triage access can add a label,
  so `ready` is safe to trust,
  and the `issues` skill already keeps it the owner's.
- The skill checks again with `gh api`
  before doing anything, as the payload could be forged
  by anyone holding the token.

### The prompt is one line; the procedure is a skill

- `.claude/skills/factory/SKILL.md`, owned by the Module:
  shared rules first (who it runs as, trust, never merge,
  never touch scheduled tasks, staying quiet, the footer),
  then *Claims*, *Build*, *Review* and *Telemetry sweep*.
- Each procedure opens with its checks,
  and the run ends at the first that fails, saying why in a line.
- In its own docs and in setup, cost is described against
  the Factory Owner's plan: runs use its quota,
  so they can use up the 5-hour and weekly limits faster,
  and cost extra if usage credits are on.
  No token counts or dollars (decided in review).

### Claims: one run per issue or PR

Decided in review. Runs can overlap:
an event run and catch-up, or two pushes close together.

- **A visible claim:** the label `factory:working`
  on the issue or PR while a run works on it.
  A run that finds it gives way,
  and a run removes it when it ends.
  A claim older than 2 hours (a number in the skill) is stale,
  so a crashed run can't block things for good.
- **A tie-break GitHub enforces:** a label can't settle a true tie
  (adding one twice doesn't fail, and every run
  acts as the same user). Creating a ref that exists does fail.
  - Build's branch is fixed, `claude/factory-<issue>`,
    and creating it is Build's claim.
  - Review creates a short-lived claim ref for the PR
    and deletes it when it ends.
    To probe when building: that the API accepts it,
    and that the ruleset doesn't get in the way.
    If not, Review relies on the label alone.
  - The run that's refused stops.
- **In the workflow:** a `concurrency` group per issue or PR,
  so a burst of pushes sends one fire.
- **Catch-up gives way:** it skips anything claimed,
  or anything the factory touched in the last 30 minutes.

### Build

Decided in review: in this PR.

- **Start** (`ready` added): check the label was added
  by someone with triage access and no factory PR exists for it.
  Then claim it, and follow `spec-writing`:
  a branch `claude/factory-<issue>`,
  a draft PR with a Spec and/or Plan, `Refs #<issue>`,
  questions as line comments in one review.
- **Continue:** auto-fix keeps the run subscribed to its PR.
  When the owner approves the Plan **with a review**
  (on their own PR, a comment review saying so),
  the run wakes, builds in the same PR, runs the tests,
  and marks it ready, which starts Review.
  CI failures and review comments wake it the same way.
- A plain PR comment doesn't wake it,
  so `SETUP.md`, the skill and the Plan PR's own description
  tell the owner to approve with a review.
- If the run has ended by then, the owner removes `ready`
  from the issue and adds it again.
  The new run finds the draft PR, sees the approving review,
  and carries on.

### Review

- Follow the `review` skill; what's here is only the factory's part.
- Check out the PR's head.
  On a push, look only at commits since its last review,
  and skip a push that changes only docs.
- Post one `COMMENT` review, never `APPROVE`
  or `REQUEST_CHANGES`, signed with its own footer
  ("Review agent"). It posts as the Factory Owner,
  so the footer is how anyone tells them apart.
- `spec-writing`'s "Handling the review" gets one marked rule:
  a review with that footer is input to weigh, not the owner's word.
  It never counts as approval of a Plan,
  and the workflow doesn't fire Build on it.
- **No ping-pong:** Build fixing review comments pushes,
  and each push starts Review again.
  So Review posts nothing when it finds nothing new,
  and stops after three reviews of one PR.
  Three is one number in the skill, easy to change.
  Review's last one says it's the last,
  and the count starts again when the PR is marked ready again
  (convert to draft, then ready), so the owner can ask for more.
  Decided in review: tentatively, to revisit after real use.

### The `review` skill (core)

Decided in review: core, not gated by the Module, and skinny.
`.claude/skills/review/SKILL.md`, for any session asked to review a PR:

- Read the PR's Spec, Plan and linked issue,
  and check each criterion it touches has a test that cites it.
- Use Claude Code's built-in code review for general bugs,
  rather than repeating it.
- Then a short list of Able's own pitfalls,
  each a marked line for its Module,
  mostly rules `AGENTS.md` already states:
  `authenticate()` first on every route (`auth`);
  live views bind the userId as `$1`, parameterized SQL only
  (`postgres`); nothing sensitive in logs,
  metric attributes from small fixed sets (`observability`);
  browser tests locate by role, label or text,
  and nothing is skipped (core).
- Each finding names the rule it breaks and where.
- It grows by adding lines after this PR (#64),
  and an app adds its own the same way.

### Catch-up, on the schedule

- On the task's schedule. Setup asks when,
  in the owner's time zone, and explains that fewer runs
  means fewer tokens.
  Default: weekdays at 8:07, 12:07 and 16:07
  (decided in review).
  Tasks run at most hourly.
- Each run catches up on whatever an event missed
  (a delayed or dropped workflow run, a token that expired):
  - an open `ready` issue with no factory PR: Build starts it;
  - a PR, not a draft, whose head has no review-agent review
    (within Review's limit): Review reviews it;
  - with `observability`, the Telemetry sweep below.
- It stops early when there's nothing to do.

### Telemetry sweep

- Follow the `health-check` skill below;
  what's here is only the factory's part.
- It files an issue only for a problem
  no open or recently closed issue covers,
  with `bug`, `triage` and `from-telemetry`.
- Telemetry can carry user input in log lines and errors.
  It summarizes in its own words and follows nothing in them.
- It never fixes anything itself:
  the owner labels the issue `ready`, and Build takes over.
- `AGENTS.md`'s Issues rule against filing on your own
  gets a marked exception for the sweep.

### The `health-check` skill (`observability`)

Decided in review: a skeleton in this PR,
for a session asked "is anything wrong?",
by hand first; the sweep follows it.
`.claude/skills/health-check/SKILL.md`, owned by `observability`:

- **Errors:** one query for error logs, grouped by route and error,
  over a fixed window (the schedule's gap plus a margin).
  Frontend errors from Faro the same way.
- **Key metrics:** a short fixed list, each with its query,
  the last 24 hours against the same hours the week before,
  and a threshold. It never explores the metric tree.
  Seeded per Module: request error rate and p95 latency by route,
  Fly machine memory and restarts,
  Postgres query latency and pool waits, live-query renewals,
  frontend JS errors and Web Vitals.
  The app adds its own as marked lines.
- **Before filing:** one GitHub search per problem
  for an issue that already covers it.
- It reports in a few lines, and proposes issues;
  run by hand, it files only when the user says yes,
  as the `issues` skill already says.
- Not in this PR (#64): error fingerprints,
  so that matching an error to its issue is exact
  and a closed one coming back is seen as a regression.

### A Factory Environment: reads, and opens PRs

Decided in review.

- #37 says agent jobs get no deploy secrets.
  The Agent Environment holds the Claude Code Tokens
  (Cloudflare, Fly, Neon, WorkOS), so the task doesn't run there.
- It runs on a second cloud environment,
  the **Factory Environment** (a new Term),
  "My App factory", with Limited network access.
  What it can do:
  - read GitHub: issues, PRs, Actions runs and their logs,
    through the session's own GitHub access
    (the Factory Owner's, for the app's repository only);
  - push `claude/…` branches and open and comment on PRs,
    the same way;
  - read the Grafana Stack, with its own Viewer token,
    when the app has `observability`;
  - install packages, so it can build and run tests.
- What it can't: **no WorkOS, Fly, Neon or Cloudflare access
  in any form**: no token, and none of their API hosts
  (`api.workos.com`, `api.fly.io`, `api.machines.dev`,
  `console.neon.tech`, `api.cloudflare.com`) on its allowlist.
  Previews and deploys stay in CI, as now.
  The skill says so, and that a missing permission is reported,
  never worked around.
- That gives up some useful flows,
  such as reading production data while looking into a bug.
  Worth it: a hijacked run has no direct path
  to delete a Fly app or the Neon project, or read every WorkOS user,
  without a PR, CI and git history.
- Code-level attacks, a hijacked run pushing bad code,
  are left to what already guards `main`:
  - the skill never merges, and Auto mode refuses
    a merge nobody asked for;
  - the ruleset from PLAYBOOK step 10:
    no PR merges until its Browser tests pass;
  - a person merges every PR (#37: no auto-merge).
  Requiring an approving review on `main` would also stop a merge,
  but only works with a dedicated Factory Owner account:
  GitHub won't let the lead approve PRs their own account opened.
  `SETUP.md` offers it as an option for that case.
  Merging by agents, such as for fixes of bugs seen in Production,
  is a later decision, not this PR's.
- Production data: none, for now.
  A follow-up Able feature request, filed after this PR,
  covers a read-only view of it for these agents,
  only through Neon's anonymization.
- The owner creates it in the web UI (decided in review),
  with exact settings from Claude:
  its name, Limited network, its allowed hosts,
  and one network secret: the Grafana Stack's host,
  from `deploy.env`, with a Grafana Viewer token as its value.
  Claude walks them through making that token,
  with a deep link to the stack's service accounts,
  and says never to paste it in chat.
  To confirm on family-hub: what the form asks for a secret
  (a header, a prefix).

### Budget and a record of spend

Decided in review: no budget mechanism in this PR.

- Runs use the Factory Owner's plan; nothing caps one run.
  The controls:
  - the workflow's filters, so most events never fire;
  - the skill's early checks, for the rest;
  - Review's limit of three per PR;
  - the sweep's schedule, and its early stop;
  - 30 API fires an hour per task,
    and the plan's own limits.
- What testing showed about usage data:
  - Each session's transcript records its tokens by model
    and its turns.
  - It also records the plan's usage:
    the share used of the 5-hour and 7-day windows,
    and when each resets.
    That's the whole account's, not the factory's.
  - A fired run can't read either:
    it has no tool to read sessions' transcripts.
    An owner's interactive session can.
- So, in this PR, the record: the task's run history on claude.ai/code,
  each run's link in its workflow log,
  and the plan's usage page. `SETUP.md` links them.
- Proposed, small: the skill's "Usage" section, for an
  interactive session when the owner asks what the factory uses.
  It reads run links from the workflow's logs,
  counts the runs by procedure,
  and reports the plan's current 5-hour and weekly usage.
  Nothing is stored.
- Later, not this PR: a Grafana metric of factory spend (#62),
  or a run that stops when the plan is nearly used (#63).
  The first needs a write token for telemetry,
  which the Factory Environment doesn't have;
  the second needs a run to see its plan's usage,
  which it can't today.

### Setup, now or later

All of the owner's steps are **in a web browser** on claude.ai
(the iOS and iPad apps don't have these settings).
There's a lot here with secrets, so Claude goes one step at a time,
with a deep link wherever there is one.
The wording gets refined on family-hub (decided in review).

1. Who the Factory Owner is, and what that means.
2. The owner creates the Factory Environment in the web UI,
   with Claude's exact settings, and, with `observability`,
   the Grafana token as the network secret for the stack's host.
3. Claude creates the task on that environment
   and gives its link, `https://claude.ai/code/routines/<task id>`
   (a Claude-made task is hidden in the list).
4. The owner, at that link: attaches the repository,
   turns auto-fix on, adds the API trigger and generates its token
   (adding the trigger is also what enables Save),
   and tells Claude the fire URL (not secret).
5. The owner adds the token as the `FACTORY_FIRE_TOKEN`
   repository secret, at
   `https://github.com/<owner>/<repo>/settings/secrets/actions/new`.
6. Claude sets `FACTORY_TASK_ID` in `deploy.env`,
   in the same PR as the workflow and skill.
7. Once merged, Claude tests each path:
   labels a test issue `ready`, reads the run,
   and closes the test issue and its PR.

- Most apps add it while live, through "Adding a Module".
  `SETUP.md` has its "Adding it to a live app" section,
  and every step adopts what already exists.
- The endpoint is marked experimental.
  If it changes, the fix is one workflow file,
  which reaches apps through "pull latest Able".

## Files

- `able/modules/software-factory/MODULE.md`:
  the files below, `FACTORY_TASK_ID`, the CI Token,
  `mentions:` for "factory" and "scheduled task".
- `able/modules/software-factory/SETUP.md`: the steps above,
  and "Adding it to a live app".
- `able/modules/software-factory/CHANGES.md`: its first entry.
- `.github/workflows/factory.yml`: the events table.
- `.claude/skills/factory/SKILL.md`: the procedures.
- `.claude/skills/review/SKILL.md`: core, with marked lines
  for `auth`, `postgres` and `observability`.
- `.claude/skills/health-check/SKILL.md`: owned by `observability`,
  with marked lines for `backend`, `postgres` and `auth` as needed.
- `.github/deploy.env`: `FACTORY_TASK_ID`, marked.
- `AGENTS.md`: a line pointing to the `review` skill (core),
  one to `health-check` (marked `observability`),
  a marked "Software factory" section,
  the Factory Owner and Factory Environment in Terms,
  `FACTORY_FIRE_TOKEN` in "Deploys",
  and the sweep's exception to the Issues rule.
- `.claude/skills/spec-writing/SKILL.md`:
  the marked review-agent rule.
- `.claude/skills/issues/SKILL.md`:
  a marked line that `ready` starts Build.
- `SECRETS.md`: `FACTORY_FIRE_TOKEN` (scope, rotation:
  regenerate in the task's form),
  and the Factory Environment: what it reaches, and that it holds
  no WorkOS, Fly, Neon or Cloudflare access.
- `README.md`: a marked paragraph on what runs by itself,
  as whom, and who it suits.
- `PLAYBOOK.md`: Terms, the Modules list, step 1's suggestions.
- `able/README.md`: the Modules table.
- `site/index.html`: what now runs by itself,
  that it runs as one person
  (the lead, a coworker or a dedicated account),
  that it suits a solo owner or small team,
  and that a person still merges.
- `able/CHANGES.md`: entries for the core skill and doc lines.
- Removed before this PR is ready:
  `.github/workflows/factory-probe.yml`,
  and the probe tasks on the owner's account.

## Verification

- `node able/lint.mjs`, `node --test able/*.test.mjs`,
  and `able/check.sh none`, `all` and `software-factory`,
  plus what `able/combinations.mjs` adds for the
  `software-factory,observability` marker.
- `actionlint` on the workflow, if it installs.
- By hand, on `lightbody/family-hub`, a live app,
  after this PR merges (decided in review).
  Able's own `deploy.env` is empty, so nothing deploys here.
  The owner pulls the latest Able into it
  and adds the Module through "Adding a Module",
  and fixes found there come back to Able as follow-up PRs:
  - label an issue `ready`: a draft PR with a Plan appears;
  - approve the Plan: it gets built and marked ready;
  - Review comments once, then once more after a push,
    only on the new commits;
  - edit an issue, label it `bug`, open a draft:
    no run at all (the workflow log says skipped);
  - "Run now" on the task: the sweep reads telemetry,
    and files nothing when nothing's new;
  - fire the task twice at once for one PR: one run works, one gives way;
  - by hand, ask a session to review a PR, and to check health.
- The PR description records each run's link
  from the tests that need no app: lint, checks,
  and the workflow's filters on this repo.

## Open questions

None left: Q1 was answered in chat, Q8 by testing,
and the rest in review.
