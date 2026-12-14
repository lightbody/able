# Changes to `software-factory`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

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
  `issues` and `health-check` skills; `SECRETS.md`; the
  `factory:working` label's description; and `factory.yml`'s check,
  which pull requests now show as "Background agents / Start a
  background agent".
- **Needs from you:** nothing. Optionally, change the `factory:working`
  label's description on GitHub to the new one: the `issues` skill only
  creates missing labels.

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
