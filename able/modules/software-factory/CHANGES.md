# Changes to `software-factory`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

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
