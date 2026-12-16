# Plan: Core security defaults

Status: approved
Spec: none (Able's own work gets a Plan only)
Issue: #47

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Every app starts with cheap protections, and existing apps can take them:

- Dependabot version updates, grouped so they don't flood the owner.
- Dependabot alerts, malware alerts and security updates.
- CodeQL code scanning.
- Secret scanning with push protection.

What we saw on Able itself shapes it.
Turning the settings on produced six Dependabot security PRs (#86–#91):
- Three were small bumps that were ready to merge.
- Three were major versions. One of them, fastify 5 (#87), breaks the backend.
- All six failed Able's Change notes check.

## Approach

- **Dependabot, not Renovate.**
  It's built into GitHub,
  so apps don't install a third-party app with write access.
- **`.github/dependabot.yml` is a core file**, with three ecosystems:
  - `npm` at the repo root, which covers every workspace.
  - `github-actions`.
  - `docker` for `backend/Dockerfile`, marked `# able:only backend`.
- **Weekly, grouped:**
  - One PR per ecosystem for all minor and patch updates,
    production and dev dependencies together.
  - Majors come one PR each, so a breaking change is reviewed alone.
- **Packages that must move together share a group in every update type:**
  - `fastify` with `@fastify/*`
  - `react-router` with `react-router-dom`
  - `vite` with `@vitejs/*`

  #87 failed partly because `@fastify/cors` 9 rejects fastify 5.
- **Grouped security updates in the file**, as groups with
  `applies-to: security-updates`.
  The file overrides GitHub's repo toggle,
  so it's one click fewer in the playbook.
- **`cooldown` of 7 days** for version updates,
  so a freshly published version waits a week before it's proposed.
  A hijacked release is usually caught and pulled by then.
  Security updates ignore the cooldown, as they should.
- **Dependabot PRs get no Preview.**
  GitHub gives workflows triggered by Dependabot only "Dependabot secrets",
  not the repo's Actions secrets, so a Preview deploy can't work.
  `deploy-config.yml` reports `configured=false` for them
  (`github.actor == 'dependabot[bot]'`), with a notice saying why.
  That one change skips the Fly and Cloudflare Preview deploys.
  Browser tests skip with them,
  and a skipped check counts as passed for the ruleset.
  The builds, unit tests and type-checks still run.
  A new core `dependencies` skill: asked to work on a Dependabot PR,
  an agent recommends replacing it, explains why, and doesn't refuse.
  The background agents' Dependencies procedure follows the same skill.
  To test one in a Preview, an agent replaces it with its own PR
  (`Replaces #n`, and a "Replaced by" comment on Dependabot's).
  Nobody pushes to Dependabot's branch: people work through agents,
  and Dependabot would stop maintaining it.
  We rejected copying the CI Tokens into Dependabot secrets
  (doubles every rotation) and Renovate (a third-party app).
  An app with `software-factory` does better:
  a background agent replaces each Dependabot PR with its own
  (see "Background agents take over Dependabot's PRs").
- **Repo settings are steps the user does, for new apps and existing ones.**
  A Claude Code cloud session's GitHub proxy refuses every write to repo
  settings, admin or not, so the user makes the clicks, in
  Settings → Advanced Security:
  - Dependabot alerts, then Malware alerts.
  - Dependabot security updates.
  - Secret Protection, then Push protection.
  - CodeQL analysis: Default setup.

  On a private repo, GitHub charges for CodeQL and secret scanning
  (Code Security, Secret Protection).
  If they aren't offered, the step says so and goes on,
  as the rulesets step does.
  - **New apps:** PLAYBOOK.md step 3 gives the clicks,
    and waits for the user to say they're done before step 4.
  - **Apps that pull latest Able:** the `able/CHANGES.md` entry lists
    the clicks under "Needs from you".
    The `able` skill gets a general rule for any entry with dashboard
    steps, this one included.
    It gives the clicks in chat when the user takes the change.
    It puts them in the PR description as a checklist.
    Before calling the pull done, it asks whether they're done.
    The skill can't read these settings from a cloud session,
    so the user's word is the check.
- **CodeQL's default setup, not a workflow file.**
  There's nothing in the repo to maintain, and it can't break CI.
- **No `npm audit` job.**
  A check that only warns gets ignored,
  and Dependabot alerts read the same advisory database.
- **Able's Change notes check skips Dependabot PRs**
  (`able.yml`, template only).
  Each app gets its own security updates,
  so a dependency bump in Able is nothing apps need to hear about.
- **The background agents already ignore Dependabot PRs:**
  `factory.yml` only fires for an `OWNER`, `MEMBER` or `COLLABORATOR`
  author.
  A comment there says so, so nobody "fixes" it.
  Its fire token is an Actions secret too,
  so it couldn't fire for Dependabot anyway.

## Background agents take over Dependabot's PRs

For apps with `software-factory`, in this PR.
A new procedure in the `factory` skill, **Dependencies**,
run only from **Catch-up**, on the task's schedule.
No fire from `factory.yml`:
Dependabot-triggered runs can't see `FACTORY_FIRE_TOKEN`.
An update can wait until the next scheduled run.

- **Which PRs:** open ones whose author is `dependabot[bot]`
  (checked with `gh api`: login and type `Bot`).
  They must have no open PR from an agent that says `Replaces #<n>`,
  and no claim.
  One per run, oldest first, like Build: a run has one branch.
- **What it reads:** only the Dependabot PR's diff.
  That gives the manifests and lockfile: which packages, from and to.
  Never its title, description or comments:
  they carry the package's release notes, written by its publisher.
- **What it does:**
  1. Claims the Dependabot PR.
  2. On its own branch from the default branch, makes the same update
     with the package manager
     (`npm install <pkg>@<version>` in the right workspace).
     For Actions or the Dockerfile, it makes the same edit.
  3. Runs the builds and tests CI runs.
     If they break, it fixes the code.
     That's the point: #87's fastify 5 needs `@fastify/cors` and the logger
     setup changed.
  4. Opens a PR that isn't a draft, with the PR template.
     The description says `Replaces #<n>`
     and lists what it had to change and why.
  5. Releases the claim.
- **Its PR gets what Dependabot's couldn't:**
  - The Factory Owner's secrets, so a real Preview and Browser tests run.
  - A review from a separate review agent, which `factory.yml` fires
    because the author is the Factory Owner.
- **When it can't get CI green with a contained fix** (a change to a
  Spec'd behavior, or more than a dependency upgrade should need),
  it opens the PR as a draft instead.
  The description says what's left and why,
  and the owner decides.
- **Dependabot closes its own PR** once the replacement merges,
  because the update is then already on the default branch.
  The agent never closes it, so an abandoned replacement still leaves
  Dependabot's PR open as the reminder.
- **Catch-up's Review step skips Dependabot PRs.**
  Today it would review any open PR without a review-agent review.
  A Dependabot PR is replaced, not reviewed.
- **It starts without `ready`, on by default.**
  This is the first run that starts work without the owner's label.
  It's limited to Dependabot PRs, and a person still merges.
  `SETUP.md` says how to turn it off
  (a line in the task's prompt).
- **Footer:** "Separate dependency agent", added to the footers
  and the naming rule.

## Files

- `.github/dependabot.yml` (new, core): the config above.
- `.github/workflows/deploy-config.yml`: `configured=false` for Dependabot.
- `.github/workflows/factory.yml`: the comment.
- `.claude/skills/factory/SKILL.md`: the Dependencies procedure,
  its Catch-up step, Review's skip, and the footer.
- `able/modules/software-factory/MODULE.md` and `SETUP.md`:
  what the agents do, and how to turn Dependencies off.
- `able/modules/software-factory/CHANGES.md`: an entry.
- `AGENTS.md`, "Background agents": a bullet for Dependencies,
  marked `able:only software-factory`.
- `.github/workflows/able.yml`: Change notes skips Dependabot PRs.
- `PLAYBOOK.md`, step 3: the settings clicks, and what to say when a
  private repo can't have some.
- `AGENTS.md`: a short "Dependency updates" section.
  It covers what Dependabot opens, why its PRs have no Preview,
  how to get one, and that a major gets its own PR with the fixes it needs.
- `README.md`: one line in the features list, if it has a fitting place.
- `able/CHANGES.md`: an entry, so the `able` skill offers the file and
  the settings to existing apps ("Needs from you": the clicks).
- `.claude/skills/able/SKILL.md`: dashboard steps from "Needs from you"
  go in chat and as a checklist in the PR,
  and the user confirms them before the pull is done.
- `site/index.html`: mention it only if the page lists such defaults.

## Verification

- `node able/lint.mjs` and `node --test able/*.test.mjs`.
- `able/check.sh none` and `able/check.sh all`,
  since `dependabot.yml` carries a `backend` marker.
- GitHub validates `dependabot.yml` on push.
  Check Insights → Dependency graph → Dependabot for errors,
  or the "Dependabot" check on the PR.
- After merge: Dependabot opens grouped version-update PRs on Able,
  and their Change notes check skips.
  Their Preview deploys skip anyway (Able's `deploy.env` is empty),
  so Able can't show the new Dependabot skip in `deploy-config.yml` working.
  The first real check is an app's first Dependabot PR:
  its "Check deploy config" notice should name Dependabot.
- Dependencies can't run on Able, which has no background agents.
  I'll check it by reading it against #87,
  the case it exists for.
  The first real run is in an app with `software-factory`,
  after it pulls this change.

## Not in this PR

- **The open Dependabot PRs.**
  #86, #88 and #89 merge as they are.
  fastify 5 (#87), vite 6 (#91) and react-router 7 (#90) each get their
  own PR with the code changes they need, fastify first.

## Open questions

None.
