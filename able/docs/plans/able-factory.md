# Plan: Run the software factory on Able itself

Status: draft, awaiting approval
Spec: none (Able's own work has no Spec)

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Able's background agents work on Able: they review its pull requests,
build issues labelled `ready`, and keep its dependencies patched.
They follow the same `factory` and `review` skills that apps get,
plus instructions only Able has.
Nothing changes for apps made from Able.

What's in the way today:

- `factory.yml` already runs here, but finds no `FACTORY_TASK_ID`
  and fires nothing. The ID can't go in `.github/deploy.env`,
  because every new app starts from that file.
- The skills assume an app with a Production and Previews.
  Able deploys nothing.
- `review`'s section on Able's own files is mostly bookkeeping.
  It doesn't ask whether a change would break someone's app.

## Approach

### The task's ID

- It goes in a GitHub repository variable, `FACTORY_TASK_ID`,
  on `lightbody/able`. A repo made from a template
  doesn't get its variables or secrets.
- `factory.yml` uses the variable when `deploy.env` has no ID.
  The lines that do this are marked `template`, so apps never get them
  and keep `deploy.env` as their one place for the ID.

### One skill that only Able has

- `.claude/skills/able-dev/`, owned by the `template` Module,
  so setup deletes it from new apps.
- The generic skills point to it with one marked line each.
  Where they differ, `able-dev` wins.
- The generic skills aren't forked: Able's agents run what apps get,
  so Able meets their problems first.
  The cost is that a bad edit to `factory` or `review`
  affects Able's own agents as soon as it merges.

What it says about **reviewing**:

- The rules now in `review`'s "Able's own files" move here,
  so there's one list.
- Read the changed shared files as an app gets them,
  with `able/strip.mjs`: once for a static site, and once with
  the Modules the change concerns. Does what's left still make sense?
- Read the change notes as an app's agent would. Could it make
  this change in a live app from the notes and the diff?
- The playbook, each `SETUP.md`, `SECRETS.md` and the skills still
  agree with each other and with the code.
- A new setup step works for a live app too, and can be run twice.
- No value of Able's own (an ID, a host, an account)
  is in a file apps receive.
- Leave building the Module combinations to CI: read its result.

What it says about **building**:

- A Plan goes in `able/docs/plans/`, and there's no Spec.
- Run `able/lint.mjs`, the script tests, and `able/check.sh`
  for the combinations the change touches.
- Write the change notes, or a `No-change-notes:` trailer.
- There's no Preview: "verified" means CI's combinations passed.

What it says about **catch-up**:

- Skip the telemetry sweep: Able has no Production.
- Keep Dependencies: every new app starts with Able's lockfile.
  Its pull request needs change notes, since live apps read them.
- The task here is named "Able Software Factory Trigger", not the
  placeholder name the generic skills use.

### Setup, once this has merged

Runs follow the skills on `main`, so the task comes after the merge.

1. **Factory Environment,** "Able Factory" (you, on claude.ai):
   its only secret is a GitHub token that reads security alerts.
   No Grafana token, since there's no telemetry sweep.
2. **The task** (Claude): made with no schedule at first.
3. **Finish the task** (you): add the repo, turn on auto-fix,
   and generate the API trigger's token.
4. **On GitHub** (you): the `FACTORY_FIRE_TOKEN` secret
   and the `FACTORY_TASK_ID` variable.
5. **The `factory:working` label** (Claude): it doesn't exist here yet.

### Turning it on in stages

1. **Review.** Open a small pull request with a deliberate slip
   that only `able-dev` would catch, and check the review names it.
2. **Build.** You label one small issue `ready`.
3. **Catch-up.** Add the schedule.

## Files

- `.claude/skills/able-dev/SKILL.md`: new.
- `able/modules/template/MODULE.md`: lists the skill's folder.
- `.github/workflows/factory.yml`: reads the variable (marked lines).
- `.claude/skills/review/SKILL.md`: "Able's own files" becomes a pointer.
- `.claude/skills/factory/SKILL.md` and
  `.claude/skills/spec-writing/SKILL.md`: a pointer each.
- `AGENTS.md`: a short template-only section on Able's own agents.

Every line changed in a file apps receive is marked `template`,
so this needs no change notes.

## Verification

- `able/lint.mjs`, the script tests and `able/changes-check.mjs` pass.
- An app configured from this branch is identical to one configured
  from `main`, for `none`, for `software-factory` and for `all`
  (apart from the Able commit in `ABLE.md`).
- `able/combinations.mjs` lists the same combinations as before.
- `factory.yml`'s choice of ID, run locally: only `deploy.env` set,
  only the variable set, both, and neither.
- After the merge: the three stages above.

## Out of scope

- `able-site` proposing a "pull latest Able" pull request by itself
  when Able changes. Worth doing next, as its own change.
- Limits based on how much of the Claude plan is left (#63).

## Open questions

1. Should pull requests by other committers
   be reviewed too? Recommended: yes, as the skill already does.
   It posts under your name and uses your Claude plan.
   The alternative is only yours.
2. When should catch-up run? Recommended: weekdays at 10:07 AM Pacific.
   Three times a day, as new apps are offered, would use more of the
   plan these runs share with your other apps' agents.
3. Which issue should Build try first? Recommended: #27 (stale text in
   static-site apps), because it's small and exercises `able-dev`.
   Any other small issue works.
