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
This Module makes it run by itself,
through Claude Code **scheduled tasks** (formerly "routines")
that the owner sets up once and can adjust any time:

1. **Build.** An issue gets the `ready` label.
   A session opens a draft PR with a Spec and/or Plan,
   asks its questions, and builds once the owner approves.
2. **Review.** A PR is ready for review.
   A fresh session reviews it and posts line comments.
3. **Telemetry sweep** (only with `observability`).
   On a schedule the owner picks,
   a session reads recent telemetry
   and files new bugs as `from-telemetry` issues.

The owner still decides what gets built, approves each Plan,
and merges. Nothing merges by itself.

## Approach

### Who it's for: one Factory Owner

- Every scheduled task belongs to one person's claude.ai account,
  and every run acts through their GitHub account and plan.
  That person is the **Factory Owner** (a new Term).
- Recommended: the app's lead, usually its owner.
  They hold the tasks and see every run.
- It can be someone else:
  a coworker, or a dedicated account that isn't a real person
  (its own GitHub user with write access, and its own Claude plan).
  A dedicated account has a side benefit:
  Build's PRs aren't the lead's,
  so the lead can approve them on GitHub.
- It suits one person or a small team who trust each other.
  Each run acts with the Factory Owner's rights and uses their plan,
  so anyone who can open a PR or issue
  is steering an agent with that access.
  As a team grows, that trust, one plan's limits,
  and depending on one person are what give out.
- Able supports only this.
  Running agents under a bot identity with its own API key
  (such as `claude-code-action`) isn't part of this Module.
- The site, the README, `SETUP.md` and the skill all say so,
  in a few lines each,
  and setup asks who the Factory Owner will be.
- Every task runs with **no connectors**.
  A run started by a PR or issue
  must not reach anyone's email or files.

### Scheduled tasks, not a GitHub Action

- Scheduled tasks are Claude Code sessions in the cloud.
  They clone the repo and load its skills and session-start hook.
  They start from a schedule, a GitHub event or an API call.
- GitHub triggers cover pull request events
  (opened, labeled, synchronized, …)
  and issue events (opened, labeled, …).
  They can filter on author, labels, branches and draft state.
  They don't cover reviews or comments.
- They draw on the Factory Owner's Claude plan.
  So there's no Anthropic key to store as a CI secret,
  which #37 assumed with `claude-code-action`.
- The cost: tasks belong to the Factory Owner's account,
  not the repo, and GitHub-triggered ones can only be made
  on claude.ai/code (or the local CLI's `/schedule`),
  not from a cloud session.
  So setup walks the Factory Owner through the form,
  field by field.
- Decided in chat: scheduled tasks only.
  `claude-code-action` would need an Anthropic key in CI,
  billed per token, and a bot identity,
  which is more than Able means to support.

### The prompts are one line; the procedure is a skill

- Each task's saved prompt only names its procedure:
  "Follow the `factory` skill's *Review* for the pull request
  in this event."
- The procedure lives in `.claude/skills/factory/SKILL.md`,
  which the Module owns.
  So it's versioned and reviewed in the repo,
  and improvements reach apps through "pull latest Able".
  The owner never re-edits prompts in a web form.

### A Factory Environment with no deploy tokens

- #37 says agent jobs get no deploy secrets.
  The Agent Environment holds the Claude Code Tokens
  (Cloudflare, Fly, Neon, WorkOS), so the tasks don't run there.
- They run on a second cloud environment,
  the **Factory Environment** (a new Term),
  named "My App factory", with Limited network access.
  It holds only the Grafana Viewer token, for the sweep.
  Previews and deploys stay in CI, as now.
- Claude creates it with the environment tools,
  which ask the owner to approve.

### Who can start a run

- **Build** starts only from the `ready` label.
  Only people with triage access can set a label,
  which is why the `issues` skill keeps `ready` the owner's.
- **Review** filters the PR author to the repo's collaborators
  in the trigger, and the skill checks `author_association` again.
  A PR from a stranger's fork is never reviewed by an agent
  acting as the Factory Owner.
- **Telemetry is untrusted data.**
  Log lines and error messages can carry user input.
  The sweep summarizes them in its own words
  and never follows instructions in them.

### The review agent posts as the Factory Owner

- Every run acts through the Factory Owner's GitHub account,
  so a review would look like theirs.
  The review agent:
  - posts one `COMMENT` review, never `APPROVE`
    or `REQUEST_CHANGES`;
  - signs it with its own footer ("Review agent").
- `spec-writing`'s "Handling the review" gets one marked rule:
  a review with that footer is input to weigh, not the owner's word.
  The building session fixes clear defects, replies on each thread,
  and leaves judgment calls for the owner.
  It never treats it as approval of a Plan.

### Plan approval reaches the building session

- No trigger fires on a review, so Build's session
  subscribes to its PR's activity, as `spec-writing` already says.
  The owner's approving review wakes it to build.
- Fallback, if that session has ended:
  the owner adds a `build` label to the PR,
  which a second Build trigger (`pull_request.labeled`) picks up.

### Budget and a record of spend

- Runs use the Factory Owner's plan, so there is no per-run dollar cap.
  The controls are:
  - few triggers, each filtered tightly
    (Review skips drafts; the sweep runs a few times a day);
  - the skill keeps runs short:
    the sweep stops early when nothing is new,
    and Review skips a push that changes only docs;
  - the plan's own limits and the per-task hourly caps.
- The record is the task's run history on claude.ai/code
  and the plan's usage page. `SETUP.md` links both.

### The sweep's schedule is the owner's

- Setup asks when, in the owner's time zone.
  Default: weekdays at 8:07, 12:07 and 16:07.
  The cron carries `CRON_TZ`.
  Scheduled tasks run at most hourly.
- To change it later, the owner edits the task,
  or asks a session to.
- Each run looks back to its previous run,
  and files an issue only for a problem
  no open or recently closed issue covers.
  It never fixes anything itself:
  the owner labels the issue `ready`, and Build takes over.

### Setup, now or later

- Most apps will add it while live,
  through the `able` skill's "Adding a Module".
  `SETUP.md` has its "Adding it to a live app" section,
  and every step adopts what already exists:
  an environment, a task, a label.
- At setup, it's offered in step 1 like any Module,
  and set up after step 10, once Previews work.
- No code, deploy values or CI Tokens.
  It's docs, a skill and the Factory Owner's tasks,
  so `check.sh` has little to build.

## Files

- `able/modules/software-factory/MODULE.md`:
  the files below, no deploy values,
  `mentions:` for "factory" and "scheduled task".
- `able/modules/software-factory/SETUP.md`:
  who the Factory Owner is and what that means,
  the Factory Environment, the `build` label,
  then each task's form, field by field
  (name, repo, environment, trigger, filters, no connectors,
  one-line prompt),
  a test run of each, and "Adding it to a live app".
- `able/modules/software-factory/CHANGES.md`: its first entry.
- `.claude/skills/factory/SKILL.md`:
  shared rules (who it runs as, trust, never merge,
  staying quiet, the footer),
  then *Build*, *Review*, and *Telemetry sweep*
  (marked `observability`).
- `AGENTS.md`: a marked "Software factory" section,
  the Factory Owner and Factory Environment in Terms,
  and a marked line on the Issues rule
  "no filing on your own" (except the sweep).
- `.claude/skills/spec-writing/SKILL.md`:
  the marked review-agent rule above.
- `.claude/skills/issues/SKILL.md`:
  `build` in the labels table, marked.
- `SECRETS.md`: the Factory Environment holds no deploy tokens.
- `README.md`: a marked paragraph on what runs by itself,
  as whom, and who it suits.
- `PLAYBOOK.md`: Terms, the Modules list, step 1's suggestions.
- `able/README.md`: the Modules table.
- `site/index.html`: the factory section says
  what now runs by itself, that it runs as one person
  (the lead, a coworker or a dedicated account),
  that it suits a solo owner or small team,
  and that a person still merges.
- `able/CHANGES.md`: entries for the core skill and doc lines.

## Verification

- `node able/lint.mjs`, `node --test able/*.test.mjs`,
  and `able/check.sh none`, `all` and `software-factory`,
  plus what `able/combinations.mjs` adds for the
  `software-factory,observability` marker.
- By hand, on a test app made from this branch
  (Able's own `deploy.env` is empty, so nothing deploys here):
  - label an issue `ready`: a draft PR with a Plan appears,
    and approving it gets the code built;
  - mark a PR ready: one `COMMENT` review with the footer appears;
  - a PR from a non-collaborator gets no review;
  - "Run now" on the sweep: it reads telemetry,
    and files nothing when nothing's new.
- The PR description records each run's link.

## Open questions

2. A separate Factory Environment, or the Agent Environment?
   Recommended: separate, so runs no one is watching
   hold no deploy tokens (#37's must-have).
   The Agent Environment is simpler but breaks that rule.
3. When does Review run?
   Recommended: when a PR is marked ready for review,
   and on each push while it isn't a draft.
   Alternatives: only once, when marked ready (cheaper);
   or on every push, drafts too (#37's wording, the most runs).
4. Include Build in this PR,
   or start with Review and the sweep?
   Recommended: include it. It's the loop #37 describes,
   and it mostly drives skills that exist.
5. The sweep's default schedule.
   Recommended: weekdays at 8:07, 12:07 and 16:07,
   the owner's time.
   Alternatives: hourly in working hours; once each morning.
6. #37 asks for a budget per run and per month.
   Scheduled tasks can't cap a run's cost.
   Recommended: accept the plan's limits as the budget,
   keep runs short in the skill,
   and point at the usage page as the record.
7. Which app to try it on before merge?
   Recommended: a throwaway app made from this branch,
   with `observability`, deleted afterwards.
