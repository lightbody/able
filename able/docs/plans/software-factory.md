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
that the Factory Owner sets up once:

1. **Build.** The owner labels an issue `ready`.
   A session opens a draft PR with a Spec and/or Plan,
   asks its questions, and builds once the owner approves.
2. **Review.** A PR is open and not a draft.
   A fresh session reviews it and posts line comments.
3. **Telemetry sweep** (only with `observability`).
   On a schedule the owner picks,
   a session reads recent telemetry
   and files new bugs as `from-telemetry` issues.

That's **two tasks** (Build and Review),
plus a third for the sweep.
The owner still decides what gets built, approves each Plan,
and merges. Nothing merges by itself.

## What a probe run showed

A task that only printed what it received,
fired by editing an issue on this repo:

- **The trigger is a pointer, not a payload.**
  It names the event and action (`issues.edited`),
  the repo and the number. No title, body, labels or sender.
  The same facts are in environment variables:
  `CCR_TRIGGER_SOURCE`, `CCR_TRIGGER_EVENT`,
  `CCR_TRIGGER_REPO`, `CCR_TRIGGER_ISSUE_NUMBER`.
- **The checkout is the default branch,**
  on a fresh `claude/…` branch.
- **Removing the task's connectors works:**
  the run had only Claude Code's own tools.
- **`subscribe_pr_activity` is available,**
  so a run can wait on its PR.
- **Every action fires,** an edit included.
  Without filters, anyone who opens or edits an issue
  starts a run on the Factory Owner's plan.

From the task form:

- **One task covers one category:**
  all issue events, or all pull request events, never both.
- **Filters:** for issues, author, title, body, state and labels;
  for PRs, author, title, body, base and head branch,
  labels, is draft and is merged.
  Operators: equals, contains, starts with,
  is one of and is not one of (a comma-separated list),
  and matches regex (the whole string).
- **No trigger fires on a review or a comment.**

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
  Decided in chat: it needs an Anthropic key in CI,
  billed per token, which is more than Able means to support.
- The site, the README, `SETUP.md` and the skill all say so,
  in a few lines each,
  and setup asks who the Factory Owner will be.

### Two tasks, filtered tightly

Every task: the app's repo, the Factory Environment,
**no connectors**, and a one-line prompt.

**Build** (issue events):

- Filters: labels contains `ready`; state equals `open`.
- It also fires on later events on that issue
  (an edit, another label) while `ready` is on it.
  The skill handles that (below).
- No author filter: the owner may mark anyone's issue `ready`.
  The label is the gate,
  since only people with triage access can set one.

**Review** (pull request events):

- Filters: is draft equals `false`;
  is merged equals `false`;
  author is one of the Factory Owner
  and the app's other trusted collaborators.
- Draft PRs, Build's Spec and Plan PRs among them,
  start nothing until they're marked ready.
- A PR from anyone not on the list starts nothing.
  The list is kept by hand,
  and the skill checks `author_association` again,
  so a stale list fails safe.
- If the form lets a task pick single actions,
  setup picks `opened`, `ready_for_review` and `synchronize`.
  Otherwise the skill exits at once on any other action.

**Telemetry sweep** (schedule, only with `observability`):

- Setup asks when, in the owner's time zone.
  Default: weekdays at 8:07, 12:07 and 16:07.
  The cron carries `CRON_TZ`. Tasks run at most hourly.
- The owner can change it on claude.ai/code at any time.

### The prompts are one line; the procedure is a skill

- Each task's prompt is the same sentence:
  "Follow the `factory` skill for this run."
- The skill, `.claude/skills/factory/SKILL.md`, is the Module's.
  It reads `CCR_TRIGGER_SOURCE` and `CCR_TRIGGER_EVENT`
  and runs the matching procedure:
  *Build*, *Review* or *Telemetry sweep*.
- So what the factory does is versioned and reviewed in the repo,
  and improvements reach apps through "pull latest Able".
  Nobody re-edits prompts in a web form.

### Every run starts by deciding whether to stop

The trigger names only the event,
and filters can't say what changed.
So each procedure opens with cheap checks, using `gh api`,
and ends the run on the first that fails:

- **Build:**
  - the issue's events show `ready` was added
    by someone with triage access or more;
  - this event is that label being added,
    or there's already a draft PR for the issue
    whose Plan has since been approved
    (then it builds; see "Plan approval" below);
  - otherwise (an edit, another label) it stops.
- **Review:**
  - the action is `opened`, `ready_for_review`
    or `synchronize`;
  - the author's association is
    `OWNER`, `MEMBER` or `COLLABORATOR`;
  - for a push, the PR has commits
    since its last review-agent review,
    and they change more than docs.
- Runs that stop say why in one line and end.
  They cost a container start and a few API calls.

The run checks out what it works on itself
(the PR's head, or a new branch from the default branch),
rather than trusting the checkout it starts on.

### Plan approval reaches the building session

- No trigger fires on a review,
  so Build's session subscribes to its PR's activity,
  as `spec-writing` already says.
  The owner's approving review wakes it to build.
- If that session has ended,
  the owner removes `ready` from the issue and adds it again.
  The new Build run finds the draft PR, sees the approval,
  and carries on.
  That's one label for everything, and no third task.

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

### No ping-pong between Build and Review

- Build fixing review comments on a ready PR pushes,
  and each push starts Review again.
- So a later Review looks only at commits since its last review,
  posts nothing when it finds nothing new,
  and stops after three reviews of one PR.
  After that, the owner asks for another by hand.

### Trust

- The trigger carries no text anyone else wrote.
  What a run then fetches (issue and PR text, comments,
  telemetry) is untrusted data, as the core skills already say.
- Telemetry can carry user input in log lines and errors.
  The sweep summarizes it in its own words
  and never follows instructions in it.
- Never merge, never approve, never change labels
  except as the procedure says.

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

### Budget and a record of spend

- Runs use the Factory Owner's plan,
  so there is no per-run dollar cap.
  The controls are:
  - the filters above, so most events start nothing;
  - runs that stop in their first steps
    when there's nothing to do;
  - Review's limit of three per PR;
  - the sweep's schedule,
    and its early stop when nothing is new;
  - the plan's own limits and the per-task hourly caps.
- The record is each task's run history on claude.ai/code
  and the plan's usage page. `SETUP.md` links both.

### The sweep

- Each run looks back to its previous run,
  and files an issue only for a problem
  no open or recently closed issue covers,
  with `bug`, `triage` and `from-telemetry`.
- It never fixes anything itself:
  the owner labels the issue `ready`, and Build takes over.
- `AGENTS.md`'s Issues rule against filing on your own
  gets a marked exception for the sweep.

### Setup, now or later

- Most apps will add it while live,
  through the `able` skill's "Adding a Module".
  `SETUP.md` has its "Adding it to a live app" section,
  and every step adopts what already exists:
  an environment, a task.
- At setup, it's offered in step 1 like any Module,
  and set up after step 10, once Previews work.
- Tasks with GitHub triggers can only be made on claude.ai/code
  (or with the local CLI's `/schedule`), not from a cloud session.
  So `SETUP.md` gives the Factory Owner each form
  field by field, then has them try each task once.
- No code, deploy values or CI Tokens.
  It's docs, a skill and the Factory Owner's tasks,
  so `check.sh` has little to build.

## Files

- `able/modules/software-factory/MODULE.md`:
  the files below, no deploy values,
  `mentions:` for "factory" and "scheduled task".
- `able/modules/software-factory/SETUP.md`:
  who the Factory Owner is and what that means,
  the Factory Environment,
  then each task's form, field by field
  (name, repo, environment, trigger, filters, no connectors,
  prompt), a test run of each,
  and "Adding it to a live app".
- `able/modules/software-factory/CHANGES.md`: its first entry.
- `.claude/skills/factory/SKILL.md`:
  who it runs as, the trigger variables,
  shared rules (trust, never merge, staying quiet, the footer),
  then *Build*, *Review*, and *Telemetry sweep*
  (marked `observability`), each opening with its stop checks.
- `AGENTS.md`: a marked "Software factory" section,
  the Factory Owner and Factory Environment in Terms,
  and the sweep's marked exception to the Issues rule.
- `.claude/skills/spec-writing/SKILL.md`:
  the marked review-agent rule.
- `.claude/skills/issues/SKILL.md`:
  a marked line that `ready` starts Build.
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
  - label an issue `ready`: a draft PR with a Plan appears;
  - approve the Plan: the waiting session builds;
  - end that session, then remove and re-add `ready`:
    a new run carries on from the approved Plan;
  - edit a `ready` issue: the run stops in its first steps;
  - mark the PR ready, then push to it:
    one review each, the second only on the new commits;
  - a PR whose author isn't on the list, or a draft:
    no run at all;
  - "Run now" on the sweep: it reads telemetry,
    and files nothing when nothing's new.
- The PR description records each run's link.

## Open questions

2. A separate Factory Environment, or the Agent Environment?
   Recommended: separate, so runs no one is watching
   hold no deploy tokens (#37's must-have).
   The Agent Environment is simpler but breaks that rule.
3. When does Review run?
   Recommended: when a PR is opened or marked ready,
   and on each push while it isn't a draft,
   looking only at new commits, at most three times a PR.
   Alternatives: only once, when marked ready (cheapest);
   or with no limit.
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
   with the filters, early stops and limits above,
   and the usage page as the record.
7. Which app to try it on before merge?
   Recommended: a throwaway app made from this branch,
   with `observability`, deleted afterwards.
