# Changes to `software-factory`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2026-12-20: The dependency agent keeps one security pull request

**Why:** it fixed one package per run, and replaced Dependabot's pull
requests, which now aren't opened at all (`able/CHANGES.md`). Now each
scheduled run fixes every open alert it can in one pull request, and
later runs add new alerts to that pull request while it's open, unless
you've approved it or are reviewing it. A package that needs your
decision is left out and filed as a `Decision needed:` issue, as
before. It also files one when the app's Node version is past or near
the end of its support. It no longer does routine updates, even ones
labelled `ready` on a Dependabot pull request: ask in a session, or
label an issue `ready`.

**Touches:** the `factory` skill ("Catch-up" and "Dependencies"),
AGENTS.md ("Background agents"), README.md and `MODULE.md`.

**Needs from you:** nothing. A run on an app still on Node 20 files a
decision issue about it on its first catch-up.

## 2026-12-16: The build agent fixes failing checks, CodeQL's included

**Build: continue** now also wakes on a failing check on its own pull
request, not only on the owner's reviews: CodeQL's alerts (a failing
`CodeQL` check and `github-advanced-security[bot]`'s line comments),
Browser tests and the rest. It fixes the finding, or explains a CodeQL
false positive on the bot's thread and leaves it a draft until you
dismiss the alert. Catch-up picks up a failing check whose wake-up was
missed. **Dependencies: continue** handles CodeQL the same way.

- **Why:** a failing check used to end the run with "nothing to do", so
  a draft that failed CodeQL sat there, never marked ready.
- **Touches:** `.claude/skills/factory/SKILL.md`. Follows the core's
  AGENTS.md "Code scanning" (2026-12-16 in `able/CHANGES.md`).
- **Needs from you:** nothing.

## 2026-12-16: A dependency agent fixes security alerts

Catch-up gains a procedure, **Dependencies** (in the `factory` skill),
which follows the core's new `dependencies` skill, one piece of work
per run, signed "Separate dependency agent":

- **Security first.** It reads the repo's open Dependabot alerts
  (`scripts/github-alerts`) and fixes the most urgent package (runtime
  before development, then by severity) at the lowest version that
  clears its alerts, preferring one at least 7 days old. It fixes the
  code the update breaks, within the upgrade, never changing how a
  feature behaves, and opens a pull request for review that names each
  advisory it fixes. It doesn't wait for Dependabot: an alert
  Dependabot failed to open a pull request for is fixed too. Where a
  Dependabot pull request overlaps, it keeps one status comment on it,
  saying which package is fixed where, and what's left for you.
- **Routine updates only when you ask.** A Dependabot version update
  (majors included) gets nothing until you label it `ready`. Then a run
  replaces it with the same update at exactly Dependabot's version,
  plus the code changes it needs, in a pull request that says
  `Replaces #<n>`. Dependabot closes its own once that merges.

It reads only a Dependabot PR's diff and commits, never its
description, which quotes the package publisher's release notes, and
treats advisory text the same way. Closing the agent's pull request
without merging it asks for another attempt: the next run reads the
closed one and its review, and tries another way if there is one. To
say no, close the Dependabot pull request, or dismiss the alert. Where
an upgrade would change something that must stay the same (error
fingerprints, say) and its guide offers a setting that keeps it, the
agent takes it and lists it under "Decisions I made". A package it
can't update without a decision of yours (a new Node version, say) is
left out: the agent files a `Decision needed:` issue (labelled
`triage`), names it in the run's last line, which the task's push
notification brings you, and later runs leave the package alone until
you answer or close the issue. If the alerts token on the Factory
Environment has expired, the run's last line says so. A pull request
of its own that conflicts with `main` once something else lands gets
`main` merged in and its lockfile redone, by the next catch-up.
Catch-up's review step skips Dependabot's pull requests.

- **Why:** Dependabot's pull requests get none of the repo's secrets, so
  no Preview and no Browser tests, and a major update often needs code
  changes. Dependabot's security pull requests also miss: they can fall
  short of a fix, jump further than needed, or never open. Driven by
  the alerts, the agent fixes what's vulnerable, and only that, unless
  you ask for more. Its pull requests are the Factory Owner's, so they
  get a Preview, Browser tests and a review agent's review.
- **Touches:** `.claude/skills/factory/SKILL.md`, `SETUP.md` (the
  Factory Environment's GitHub token), `SECRETS.md` ("The Factory
  Environment"), the "Background
  agents" sections of `AGENTS.md` and `README.md`, the footer list in
  `.claude/skills/spec-writing/SKILL.md`, and a comment in
  `.github/workflows/factory.yml`. Needs the core's
  `.github/dependabot.yml` and `dependencies` skill (2026-12-16 in
  `able/CHANGES.md`).
- **Needs from you:** one edit to the task's prompt on claude.ai, so a
  later run can push fixes to a dependency agent's pull request. Replace
  "the branch of an open draft pull request the factory opened (its
  description has the skill's `Build` footer)" with "the branch of an
  open pull request the factory opened (its description has the skill's
  build agent or dependency agent footer)". Without it, the run that
  opened the pull request can still fix it, but a later one can only say
  what it would change. And a GitHub token for the Factory Environment,
  so it can read the alerts: made as `SECRETS.md`, "GitHub security
  alerts", says, but named `<App Handle>-factory`. Claude's card can
  only save the Agent Environment's token, so you add this one by hand,
  in the Factory Environment's settings, as a network secret for
  `api.githubcopilot.com` (on Limited network access, add that host to
  its allowlist too). `SECRETS.md`, "The Factory Environment", now says
  how to open those settings from https://claude.ai/code. Dependencies
  is on by default, and fixing alerts is the first work a run starts
  without your `ready` label. To turn it off, add "Don't work on
  dependency updates." to the task's prompt.

## 2026-12-14: Agents name themselves by their job, and link their session

The agents stop calling themselves "the factory" once they're running.
What they post, and what Claude tells you about it, says "a separate
review agent" (or build, or telemetry agent), and links the run's
session. Every footer now reads like
`Separate review agent · session · set up with Able`.

- **Why:** "the factory's Review agent" told a reader nothing, and
  "factory" already means something in code. "Software factory" stays
  as Able's name for the setup. The session link lets the Factory
  Owner read what a run did; nobody else can open it.
- **Touches:** the `factory` skill's footers, its checks that find the
  agents' own posts, and a naming rule; `AGENTS.md` ("Background
  agents", and relaying an agent's post in "Messages to the user"),
  `README.md`, and marked lines in the `review`, `spec-writing`,
  `issues` and `health-check` skills; `SECRETS.md`; and `factory.yml`'s check,
  which pull requests now show as "Background agents / Start a
  background agent".
- **Needs from you:** nothing.

## 2026-12-02: First notes

The Module is new: agents that build issues labelled `ready`, review pull
requests, catch up on a schedule and, with `observability`, file bugs
they see in Production. They run on one Claude Code scheduled task owned
by one person, the Factory Owner, on its own Factory Environment with no
deploy tokens. A person still merges every pull request.

- **Why:** so the loop of issue, Spec or Plan, build and review moves
  without the owner starting each session. It suits a solo owner or a
  small team who trust each other: every run acts as the Factory Owner
  and uses their Claude plan. A run claims what it works on with a 👀
  reaction, which GitHub lets only one run add. It pushes to the branch
  its session gives it and, when it picks up the factory's own draft
  pull request, to that PR's branch, which the task's prompt allows.
- **Touches:** `.github/workflows/factory.yml`, `.claude/skills/factory/`,
  `FACTORY_TASK_ID` in `.github/deploy.env`, and marked lines in
  `AGENTS.md`, `README.md`, `SECRETS.md` and the `issues` and
  `spec-writing` skills.
- **Needs from you:** everything in its `SETUP.md`'s "Adding it to a live
  app", including a trial run once it's merged: a Factory Environment and a Grafana token for it, the scheduled
  task (finished in a web browser), the `FACTORY_FIRE_TOKEN` secret, and
  the `factory:working` label.
