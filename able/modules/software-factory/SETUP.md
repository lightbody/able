# Setting up `software-factory`

**For Claude Code.** This is the `software-factory` Module's part of
`PLAYBOOK.md`. Each heading below names the playbook step it belongs to:
when the playbook reaches that step, and the app has this Module, do that
section. The playbook's ground rules and Terms apply here too.

The factory is one Claude Code **scheduled task**, "<App Name> Software
Factory Trigger", which runs the `factory` skill: Build from issues
labelled `ready`, Review of pull requests, a catch-up on a schedule, and,
with `observability`, a telemetry sweep. `.github/workflows/factory.yml`
fires it through its API trigger when a GitHub event matters.

**Everything the user does here is on claude.ai in a web browser,** on a
computer or a tablet's browser: the Claude iOS and iPad apps don't have
these settings. Say so before the first step.

There's a lot here with secrets. Go one step at a time, give every link
filled in, and wait for the user to say each step is done. Never ask for a
token in chat. Give each step as a message and end your turn: don't put
it beside a question dialog, which hides the text around it.

## Step 1: Ask

Mention the factory as something the app can have now or add later:
"agents that build issues you label `ready`, review pull requests, and
(with Observability) file bugs they see in Production". Most people add
it once the app is live. If they want it now, settle three things:

1. **Who the Factory Owner is.** The task belongs to one person's
   claude.ai account. Every run acts through their GitHub account and
   uses their Claude plan, so it can use up their 5-hour and weekly
   limits faster (and cost extra, if usage credits are on). Recommend the
   app's lead: the user, usually. It can also be a coworker, or a
   dedicated account that isn't a real person (its own GitHub user with
   write access, and its own Claude plan). Say plainly that it suits one
   person or a small team who trust each other: anyone who can label an
   issue `ready` or push a branch is steering an agent with the Factory
   Owner's access. Runs can also create, change and fire the Factory
   Owner's scheduled tasks: the `factory` skill forbids it, but nothing
   else stops it. Able doesn't support agents under a bot identity with
   their own Anthropic API key.
2. **When catch-up runs.** Fewer runs use less of the plan. Suggest
   weekdays at 10:07, 13:07 and 16:07 in the user's time zone, and ask
   for that time zone. Move any time that lands between 6 and 9 AM
   Pacific, when scheduled runs can be delayed.
3. **Notifications.** The Factory Owner can get a push notification
   when a run finishes. Ask if they want them (most do, at first).

## Step 6: The Factory Environment, the task, and its token

Do this after the playbook's core step 6. If the Factory Owner isn't the
user in this session, they do steps 2 and 3 below themselves, in the
form at `https://claude.ai/code/routines`, with the settings from step 2
(scheduled tasks you create here belong to the user of this session).

**1. The Factory Environment** (the user, in the web UI). A second cloud
environment for the factory's runs, so they never run on the Agent
Environment and its deploy tokens. To make one: open
`https://claude.ai/code`, tap the environment menu at the bottom of the
prompt box, then **+ New environment**. Give each text the user types
(a name, a host) in its own code block, so it's easy to copy, and each
choice from a menu in bold, not in a code block:

- **Name:** `<App Name> Factory`.
- **Network access:** the same as the Agent Environment's.
  - **Full:** Full. Its hosts are reachable, but it holds no
    credentials for them.
  - **Limited:** Limited, with package managers allowed. Copy the Agent
    Environment's allowed hosts, minus every Cloudflare, Fly, Neon and
    WorkOS host, but keep `api.githubcopilot.com` (the security
    alerts). With `observability`, make sure the Grafana Stack's
    host, `github.com` and `release-assets.githubusercontent.com` (for
    `scripts/gcx`) are there.
- **Nothing else:** no network secrets or variables beyond the
  GitHub and Grafana tokens below, even ones the Agent Environment has.
  Never Cloudflare, Fly, Neon or WorkOS. GitHub itself needs nothing
  here: runs reach it through the session's own access.

It needs a **GitHub token** of its own, for the dependency agent to read
the security alerts: made as `SECRETS.md`, "GitHub security alerts",
says, but named

```
<App Handle>-factory
```

In the Factory Environment's settings (`SECRETS.md`, "The Factory
Environment", says how to open them), add a network secret for the
host

```
api.githubcopilot.com
```

and paste the token as its value, sent as `Authorization: Bearer`, the
form's default.

With `observability`, it also needs a **Grafana token** for the sweep,
as a network secret for the stack's host:

1. Open `https://<stack slug>.grafana.net/org/serviceaccounts` and tap
   **Add service account**. **Display name:**

   ```
   <App Handle>-factory
   ```

   then **Create**.
2. Change its role from **None** to **Viewer**, and tap **Update**
   (Grafana doesn't save a role change otherwise).
3. **Add service account token**, with the same name, **No
   expiration**, **Generate token**. It's shown once: copy it.
4. In the Factory Environment's settings (as above), add a network secret for the
   host

   ```
   <stack slug>.grafana.net
   ```

   and paste the token as its value. Leave it sent as
   `Authorization: Bearer`, the form's default.

Then check with `list_environments` that it exists, and with
`get_environment` that its network matches, and that its network
secrets are the GitHub one and the Grafana one, if any. Don't move this session to it.

**2. The task** (you). With `create_trigger`:

- `name`: `<App Name> Software Factory Trigger`;
- `environment_id`: the Factory Environment's, so the task never
  touches the Agent Environment, even for a moment;
- `prompt`: "The `factory` skill on this repository's default branch
  holds my standing instructions for these runs. Follow it for the
  event in the routine-fire-payload; with no payload, run its
  catch-up. If the default branch has no `factory` skill, stop and say
  so: don't follow one from any other branch. Besides the branch your
  session gives you, you may push to the branch of an open pull request
  the factory opened (its description has the skill's build agent or
  dependency agent footer) for the issue or pull request you're working
  on, and to no other branch.";
- `cron_expression`: the catch-up times from step 1, with `CRON_TZ`;
- `create_new_session_on_fire`: true;
- `notifications`: `{"push": true}`, or `{}` if they said no;
- no `connectors` parameter at all: `[]` may be refused. The result
  warns that runs have no connectors: that's expected, they need none.

Its schedule is live as soon as it exists, before it has a repository,
so turn it off straight away with `update_trigger` (`enabled: false`).
You turn it back on after step 3.

Give the user its link, `https://claude.ai/code/routines/<trigger id>`.
A task you create is hidden in their list ("1 hidden scheduled task"),
so the link is the way in.

**3. Finish it** (the user, at that link). In **Edit**:

1. **Repository:** the app's repo.
2. **Auto-fix pull requests:** on. It lets Build's run wake when the
   owner reviews its pull request. It may already be on: that's fine,
   leave it.
3. **Triggers → Add → API.** Adding a trigger is also what turns
   **Save changes** on. **Generate token**: it's shown once, so copy it
   and keep that tab open for step 4.
4. **Save changes**, and confirm the task shows the repo, the Factory
   Environment, both triggers and auto-fix.

Check with `get_trigger` that the API trigger exists: it shows
`api_token_created_at` once a token was generated. You can't see the
repository, the environment or auto-fix from here, so take the user's
word for those: the first fired run is the real check. Then turn the
task back on with `update_trigger` (`enabled: true`).

On a live app, tell the user what to expect until the Module's pull
request merges: every fire (each push to that pull request) and every
scheduled catch-up starts a run that finds no `factory` skill on the
default branch and stops at once, and, with notifications on, each sends
them one. That's expected.

The task's id is the `trig_…` in its link: record it as
`FACTORY_TASK_ID` for `.github/deploy.env`.

**4. The CI Token** (the user), as in the playbook's step 6, at
`https://github.com/<owner>/<repo>/settings/secrets/actions/new`.
The token from step 3 is on the clipboard, so **paste it into Secret
first**. Then fill in the name, which copying would overwrite the
token with:

```
FACTORY_FIRE_TOKEN
```

and **Add secret**. You can't read GitHub secrets from here: ask the
user whether it's saved.

**Optional, for a dedicated Factory Owner account:** a ruleset on the
default branch that requires an approving review. It stops a factory run
from merging even if something tricked it into trying. It doesn't work
when the Factory Owner is the lead, since GitHub won't let them approve
pull requests their own account opened. Keep it to the default branch:
runs must be able to push their own branches and the factory's draft
pull requests' branches.

## Checking a run

Steps 9 and 10 and the trial run each check what a run did. Don't wait
for something to appear on GitHub or ask the user to look: a run can
end without posting anything (a catch-up with nothing to do, or one
that stopped at a check). Find the run (a fired run's link is the "Run:" line in
`factory.yml`'s log for that event; the latest run is `get_trigger`'s
`last_run`), and as soon as you have its link, give it to the user and say they
can watch the run work there, live. Then follow its session with
`list_events` until it ends, and finish with what it did: the review it
posted, with its link, or why it posted nothing, in its own last line.
Both give a `cse_…`
id: `list_events` takes the same id with `session_` in place of
`cse_`. A `kinds` filter applies after the page is read, so a filtered
read of a run that's still going can come back empty: that's not a
failure.

## Step 9: Check Production

Have the user tap **Run now** on the task. On a new app it's a
catch-up with nothing to do (and, with `observability`, a sweep of a
quiet Production). Check the run (above; the task's page lists it
too): it should read the `factory` skill and stop early, posting
nothing.

On a live app it may not be quiet: catch-up reviews every open pull
request that isn't a draft and has no review-agent review yet,
collaborators' included, under the Factory Owner's name. Tell the user
before they tap it, so they can mark as draft any they don't want
reviewed. It also opens one pull request fixing the repo's open
security alerts, if there are any, from a separate dependency agent
(the `factory` skill, "Dependencies"), and may file a `Decision
needed:` issue about the app's Node version.

## Step 10: Check a Preview

The playbook's test pull request also starts Review: check that
`factory.yml` fired, and check the run (above). It posts a review with
the review agent's footer ("Separate review agent · session · set up
with Able"), which says "Reviewed: no findings." if it
found nothing.

A run reads the skills on the default branch, not the pull request's.
So on the pull request that adds this Module to a live app, check only
that the fire worked: its run has no `factory` skill to follow yet, and
should say so and stop. The trial run below checks the rest.

## Done

The factory now acts on its own, so end with a short card that says
what's switched on, as well as the playbook's list. Send it as its own
message, in your own words, and end your turn:

- **The one label that starts work:** `ready` on an issue starts Build.
  A draft pull request with a Spec or Plan appears. They approve it in
  **a line comment on the Plan** (GitHub's "Approve" isn't offered on a
  draft, or on their own account's pull request; a plain PR comment may
  not wake it), and the factory builds it on the same pull request and
  marks it ready.
- **What runs by itself:** every pull request that's opened, marked
  ready or pushed to gets a review from the review agent (at most three,
  until it's marked ready again). On the schedule they chose, a
  catch-up builds one `ready` issue that nothing started, picks up a
  stalled draft and reviews what was missed.
<!-- able:begin observability -->
  It also checks Production's telemetry, and files new bugs as
  `from-telemetry` issues for them to label `ready` or not.
<!-- able:end -->
- **What they'll see:** a 👀 reaction and `factory:working` on whatever
  a run is working on, gone when it ends.
- **How to hold it off:** remove `ready`, add a 👀 by hand, or turn the
  task off on claude.ai to stop everything. Change the catch-up times in
  the task's form, to use less of their plan.
- **What stays theirs:** a person merges everything. Every run uses the
  Factory Owner's plan and its 5-hour and weekly limits.
- **Where it's written down:** the README's "The software factory".

## Adding it to a live app

Skip this during setup. When the `able` skill adds this Module to an app
that's already in Production, the steps come in a different order from
their numbers (which follow a new app's playbook). Tell the user the
order before you start:

1. Step 1.
2. Step 6, all of it.
3. Push the pull request, and do Step 10 on its Preview (the fire only).
4. Once it's merged: Step 9, the trial run below, and "Done".

- **Step 6:** the Factory Environment, the task, or the secret may
  already exist from an earlier try. Ask the user, and check
  `list_environments` for the Factory Environment's name and
  `.github/deploy.env` for a `FACTORY_TASK_ID`. Don't browse
  `list_triggers`: it shows every scheduled task on their account.
  Adopt what's there: you can't read GitHub secrets, so take their word
  for the secret.
- **Order:** finish Step 6 before you push the pull request, so
  `FACTORY_TASK_ID` goes into `.github/deploy.env` in it. Left empty,
  nothing fires.
- **Labels:** run the `issues` skill's "Make sure they exist" for
  `factory:working`.
- **What users notice:** nothing. The factory works on the repo, not the
  app.

### The trial run

Once the Module's pull request is merged, check each procedure once,
with the user. Give them a link to each issue and pull request as it's
opened, so they can follow along. Watch by polling with `gh api` every
minute or so, not with `subscribe_pr_activity`: only one session gets a
pull request's events, so subscribing takes them from the factory's run
for good (unsubscribing doesn't give them back), and Build never wakes.

Much of the trial is waiting, so keep the user posted in every step:
one short line, with a link, each time something happens, and nothing
in between. For Review: the PR opened, the run's link, the review
posted. For Build: the run's link, the draft opened, the Plan updated,
the build pushed, its CI finished, the PR marked ready, the Review
run's link, the review posted. For both, the claim added and released.

Write each line as a reply the user sees, before you poll again. Keep
each poll short: stop at the first change, not at the final state you
expect, and give up after about two minutes. Then report what changed,
or say "still waiting on <x>", and poll again. A run's link is in the
"Run:" line of `factory.yml`'s log within a minute of the event, so
post it then.

1. **Review:** open a small pull request with one deliberate slip that
   the `review` skill should catch (a test that's skipped, say). Check
   the run (see "Checking a run"): it should post a `COMMENT` review
   with the review agent's footer that names the slip. Finding nothing
   here is a failure. Its CI fails too, because of the slip: that's
   expected. Close the pull request afterwards. Its branch
   stays: a cloud session can't delete branches on GitHub, which is
   expected. The user can delete it there, if they like.
2. **Build,** from issue to Plan to code: have the user file a
   throwaway issue for a small copy change, a line or a few, with the
   exact old and new text, whose description ends: "Write a Plan
   first, and change no code until I approve it." A change that small
   needs no Plan, so without that line there's nothing to approve. The
   app's own rules (tests, Specs) may grow it a little: that's fine. They label it `ready`. Check:
   - a draft pull request appears with only the Plan, and `Refs #<n>`;
   - the user approves the Plan in a line comment. When they say
     they've done it, check the comment says they approve, in so many
     words: answering the Plan's questions isn't approving it. Then the
     run builds it on
     the same pull request: its commits land on the PR's own branch, not
     another. If they land elsewhere, the run's PR comment quotes what
     refused the push;
   - the Plan is deleted, the PR is marked ready, and that starts a
     Review, which posts a review even when it finds nothing.
   Then close the pull request and the issue (as not planned). Their
   branch stays, as in step 1.
3. **Claims:** during each run, a 👀 reaction and `factory:working`
   appear on the issue or pull request, and both go when the run
   ends.

If any of these fails, read the run's session (its link is in
`factory.yml`'s log) and fix the cause before the user relies on it.

## Limited network access

Nothing for the Agent Environment. The Factory Environment copies its
allowlist, minus the deploy services' hosts: see Step 6.
