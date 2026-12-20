---
module: software-factory
provider: Claude Code scheduled tasks
requires:
mentions: software.factory|factory skill|factory\.yml|factory_|factory owner|factory environment
---

# software-factory

Agents that run by themselves, on one Claude Code scheduled task, "My App
Software Factory Trigger", owned by one person (the **Factory Owner**):

- **Build:** an issue labelled `ready` gets a draft pull request with a
  Spec and/or Plan, and is built once the owner approves it.
- **Review:** a pull request that's opened, marked ready or pushed to
  gets a review that follows the `review` skill.
- **Telemetry sweep** (with `observability`): on the task's schedule, a
  run follows the `health-check` skill and files new bugs.
- **Catch-up:** on the same schedule, anything an event missed.
- **Dependencies:** on the same schedule, every open security alert in
  the app's dependencies that can be fixed without the owner is fixed
  in one pull request of the Factory Owner's, at the lowest version
  that clears each, with the code changes they need, a Preview and a
  review; later runs add new alerts to it while it's open. A Node
  version near the end of its support becomes a decision issue. On by
  default; a sentence in the task's prompt turns it off.

A workflow calls the task's API trigger when a GitHub event matters, and
the task runs on its own cloud environment, the **Factory Environment**,
which has no deploy tokens. A person still merges every pull request.

## Files

- `.github/workflows/factory.yml`
- `.claude/skills/factory/`

## Deploy

- `deploy.env`: `FACTORY_TASK_ID`, the scheduled task's id (`trig_…`).
- CI Token: `FACTORY_FIRE_TOKEN`, the task's API trigger token.
  No Claude Code Token: the task runs on the Factory Environment, which
  holds only a Grafana Viewer token (with `observability`).
