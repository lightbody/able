# Plan: Core security defaults

Status: draft, awaiting approval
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
  - One PR per ecosystem for all minor and patch updates.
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
  Pushing a commit to a Dependabot branch yourself gives it a Preview,
  because the actor is then you.
  We rejected copying the CI Tokens into Dependabot secrets
  (doubles every rotation) and Renovate (a third-party app).
  A later `software-factory` PR can replace Dependabot's PRs with ones
  a background agent opens, fixes and gets a real Preview for
  (see "Not in this PR").
- **Repo settings are a playbook step, done by the user.**
  A Claude Code cloud session's GitHub proxy refuses every write to repo
  settings, admin or not, so step 3 lists the clicks, in
  Settings → Advanced Security:
  - Dependabot alerts, then Malware alerts.
  - Dependabot security updates.
  - Secret Protection, then Push protection.
  - CodeQL analysis: Default setup.

  On a private repo, GitHub charges for CodeQL and secret scanning
  (Code Security, Secret Protection).
  If they aren't offered, the step says so and goes on,
  as the rulesets step does.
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

## Files

- `.github/dependabot.yml` (new, core): the config above.
- `.github/workflows/deploy-config.yml`: `configured=false` for Dependabot.
- `.github/workflows/factory.yml`: the comment
  (`software-factory`, so its `CHANGES.md` gets a line).
- `.github/workflows/able.yml`: Change notes skips Dependabot PRs.
- `PLAYBOOK.md`, step 3: the settings clicks, and what to say when a
  private repo can't have some.
- `AGENTS.md`: a short "Dependency updates" section.
  It covers what Dependabot opens, why its PRs have no Preview,
  how to get one, and that a major gets its own PR with the fixes it needs.
- `README.md`: one line in the features list, if it has a fitting place.
- `able/CHANGES.md`: an entry, so the `able` skill offers the file and
  the settings to existing apps ("Needs from you": the clicks).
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

## Not in this PR

- **The open Dependabot PRs.**
  #86, #88 and #89 merge as they are.
  fastify 5 (#87), vite 6 (#91) and react-router 7 (#90) each get their
  own PR with the code changes they need, fastify first.
- **A background agent for dependency updates** (`software-factory`).
  A run takes each Dependabot PR's package and versions from its diff,
  never from its description (release notes are untrusted text).
  It opens the same update as the Factory Owner, fixes what breaks,
  and gets a real Preview and a review.
  Dependabot closes its own PR once the replacement merges.
  Open questions there:
  - Fire on the scheduled catch-up only, or also store
    `FACTORY_FIRE_TOKEN` as a Dependabot secret.
  - Whether a run that starts without the owner's `ready` is acceptable.

## Open questions

1. Should the grouped minor/patch PR also cover dev dependencies,
   or should those be a separate group?
   Recommended: one group. Fewer PRs, and CI covers both.
