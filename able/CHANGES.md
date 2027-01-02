# Changes to Able's core

Notes for apps made from Able, newest first. The core is everything no
Module owns: the frontend on Cloudflare Workers, Previews, the workflows'
shared parts and the agent's guidance files. Each Module keeps its own
notes in `able/modules/<name>/CHANGES.md`.

An app's agent reads these when its owner asks to "pull latest Able"
(`.claude/skills/able/SKILL.md`). Write each entry for that reader and
the app's owner:

- a dated heading that says what changed
- **Why:** what it's for, and when an app would or wouldn't want it
- **Touches:** the files or areas it changes in an app
- **Needs from you:** anything the owner must do (a token, an account, a
  dashboard setting, a value in `.github/deploy.env`), or "nothing"

Name a service in full the first time an entry mentions it (Cloudflare
Workers, Cloudflare R2, Fly.io, Neon, WorkOS, Grafana Cloud), and say
whose dashboard a setting is in. The owner reads these through the
agent, which tends to keep a note's own words.

## 2027-01-02: The Cloudflare Worker can limit requests

Code in `frontend/worker/` can now refuse requests over a rate limit,
using Cloudflare's own limiter for Workers. The `backend` and
`observability` Modules use it (their notes of the same day). A static
site has nothing to limit, and nothing changes for it.

- **Why:** the other half of the move to one Cloudflare Worker, below:
  abuse is stopped before it costs anything further on.
- **Touches:** `frontend/worker/rate-limit.ts` (new), `routes.ts` and
  `config.ts`, which gives each app and Preview limiters of its own.
- **Needs from you:** nothing.

## 2027-01-01: One Cloudflare Worker in front of the app, instead of Cloudflare Pages

Cloudflare Workers now serves the page, in place of Cloudflare Pages. The
same Worker sends `/api/…` to the backend and `/telemetry/…` to the
telemetry proxy, if the app has those Modules, so the browser only ever
talks to the app's own address. A backend refuses requests that come
straight to its `fly.dev` address. Previews are the Worker's own, at
`https://pr-<n>-<App Handle>.<account>.workers.dev`.

- **Why:** everything passes through Cloudflare before it reaches the
  backend, which is where abuse and floods are best stopped. Pages can't
  use Cloudflare's rate limiter, and a Worker can: limits there come in a
  later change, which needs this one. Every app should want it. For a static site
  it changes little today, but later changes assume it.
- **Touches:** `frontend/worker/` (new), `frontend/package.json` (Wrangler,
  at an exact version), `frontend/src/api.ts`, `frontend/public/_redirects`
  (deleted), every workflow that deploys, tests or tears down a Preview,
  `.github/scripts/` (`worker-previews.js` in place of
  `cleanup-cf-pages.js`), `.github/deploy.env`, `SECRETS.md`, `AGENTS.md`.
- **Needs from you:** about 20 minutes of dashboard steps in Cloudflare
  and GitHub, and in WorkOS and Grafana Cloud if the app uses them, plus a
  second, small pull request: a day or so later with `backend`, or the same
  day without it. The steps are below. An
  app with a Custom Domain keeps its address, and people stay signed in.
  An app on its `pages.dev` address gets a new one, and people sign in
  again.

### If your domain's DNS isn't on Cloudflare

Cloudflare puts a domain in front of a Worker only when it runs that
domain's DNS. Check first: nameservers (`NS` records) ending in
`.ns.cloudflare.com` mean it does. If it doesn't, the owner chooses:

1. **Move the DNS to Cloudflare** (recommended). It's free, and the domain
   stays registered where it is. `able/modules/custom-domain/SETUP.md`,
   "Step 1", has the steps and what to check, email records above all.
2. **Stay on Cloudflare Pages. This is unsupported.** Tell the owner that
   plainly before they choose. The app keeps working as it is, but gets no
   limits at the edge, every later change assumes the Worker and has to be
   adapted by hand, and over time the gap may become too much to close.
   If they choose it, skip this whole change and the other Modules' notes
   of the same day, and record it in `ABLE.md`:
   `- **Unsupported:** still on Cloudflare Pages since <date>, because the domain's DNS isn't on Cloudflare`.

### Look for these in your own code first

- **Callers of the `fly.dev` address** other than the page: webhooks,
  sign-in callbacks, a phone app, another service. They get a 403 once the
  move is finished. Change each to `<PROD_FRONTEND_ORIGIN>/api/…` between
  the two pull requests.
- **`VITE_API_URL` or `E2E_API_URL`:** both are gone. The page uses `/api`
  (`frontend/src/api.ts`), and so do browser tests, on the address they test.
- **Your own Cloudflare Pages Functions** (`frontend/functions/`): each
  becomes an entry in `frontend/worker/routes.ts`.
- **`frontend/public/_redirects`:** delete the line `/* /index.html 200`.
  Workers refuses it, and does the same job itself. Your other redirects, and
  a `_headers` file, work as before.
- **`frontend/public/404.html`:** if the app has one, unknown addresses still
  get it with status 404, as on Pages (`config.ts` looks for the file).
  One difference: Pages sent it with `Cache-Control: no-store`, and Workers
  sends `public, max-age=0, must-revalidate`, so browsers check again each
  time instead of never keeping it. That held on a Custom Domain too: on one
  live app, whose zone had browsers keep files from Pages for a day, the
  Worker's 404s and images arrived with `max-age=0`. So it needs no fix and
  no Cache Rule.
- **Uploads over 100 MB:** Cloudflare's free plan refuses them.

### Moving a live app

Everything can be undone until step 7. `<Handle>` is the App Handle and
`$A` is `CLOUDFLARE_ACCOUNT_ID`.

**What the owner does in dashboards, and when,** so it takes as few
sittings as possible. The steps below have the details. Give the owner each
sitting's whole list at once. This order is put together from real moves,
but no app has followed it from start to end yet.

- **First:** Claude's Cloudflare token gets **Workers → Admin**. Your agent
  then creates the empty Worker.
- **Then, in one sitting, before the pull request opens:** the CI Token gets
  **Editor** on that Worker; two addresses in WorkOS (`auth`); the Grafana role (`observability`),
  which goes back as soon as your agent has updated the app there. With no
  Custom Domain, Claude's **Workers** goes back to **Metadata Read** too.

With a Custom Domain:

- **Once the merge has deployed:** Claude's token gets **DNS → Edit**, and
  **Cloudflare Pages → Edit** comes off both tokens.
- **Once the domain is checked:** on Claude's token, **DNS** goes back to
  **Read** and **Workers** to **Metadata Read**, together.
- **Last:** merge the second pull request, then step 7's clean-up. With
  `observability`, if the `pages.dev` addresses were kept in step 2, that
  includes the Grafana role again, to remove them.

On a `pages.dev` address:

- **After the second pull request:** with `auth`, the new default addresses
  in WorkOS (step 6). Once your agent has redirected the old address,
  **Cloudflare Pages → Edit** comes off both tokens. In the same sitting,
  with `observability`, the Grafana role again, for step 7's clean-up.

**When each permission is last used,** so none stays longer than it has to:

| Permission | Last used |
|---|---|
| Claude's **Workers → Admin** | with a Custom Domain, moving it (step 5), or moving it back; otherwise, creating the Worker (step 1) |
| Claude's **DNS → Edit** | moving the domain (step 5), or moving it back |
| The CI Token's **Cloudflare Pages → Edit** | the last deploy from `main` before the merge (step 4) |
| Claude's **Cloudflare Pages → Edit** | the redirect from `pages.dev` (step 6); never, with a Custom Domain |
| Claude's **Frontend Observability → Editor**, in Grafana | updating the app there (step 2), or, if the `pages.dev` addresses were kept, removing them (step 7) |

1. **Permissions, before the pull request opens.** In this order, and
   the values don't change, so there's nothing to paste again.
   - Claude's token (Cloudflare → **My Profile → API Tokens** →
     `<Handle>-claude-code` → **⋯ → Edit**): add **Workers → Admin**, for
     this task.
   - Your agent then finds or registers the account's `workers.dev`
     subdomain, and creates the app's Worker, empty: `PLAYBOOK.md` in
     Able's repo, "Step 5", has the calls, and the check that no other
     Worker has the name.
   - The CI Token (**Manage account → Account API tokens** →
     `<Handle>-ci` → **⋯ → Edit**): under **Workers**, limit it to
     **Specified Workers** → `<Handle>`, and tick **Editor** under
     **Individual Workers**. Keep **Cloudflare Pages → Edit** until the
     merge has deployed (step 4): `main` still deploys to Pages. CI can then
     deploy this one Worker and no other.
   - With no Custom Domain, change Claude's **Workers** from **Admin** to
     **Metadata Read**, its new Baseline (`SECRETS.md`), once the Worker
     exists.
   - With `observability`: widen Claude's Grafana service account too, as
     that Module's note of the same day says.
2. **Addresses.**
   - In `.github/deploy.env`, set `CLOUDFLARE_WORKERS_SUBDOMAIN`, delete
     `CLOUDFLARE_PAGES_PROJECT`, leave `PROD_FRONTEND_ORIGIN` as it is,
     and add the line `MOVING_FROM_PAGES=on`. While that's there, the
     backend also accepts calls that come straight to it, so pages people
     already have open keep working, and the Worker answers at its
     `workers.dev` address whatever the domain does.
   - Add the new addresses where the app's Modules need them: the notes
     of the same day in `auth`, `postgres` and `observability`. Keep
     the old ones, except where `observability`'s note says otherwise.
3. **Open the pull request.** Its Preview is already on the Worker, so
   check it well. Other open pull requests need `main` merged into them
   afterwards, or their Previews fail.
4. **Merge.** The Worker goes live beside Pages, which still serves the
   app's address. Check everything at
   `https://<Handle>.<account>.workers.dev`, signed in too. With a Custom
   Domain, nothing needs **Cloudflare Pages → Edit** from here: the owner
   takes it off both tokens, in the same sitting as step 5's change. Moving
   only the domain back doesn't need it. Deploying to Pages again would, on
   the CI Token.
5. **Move the Custom Domain,** if the app has one. Cloudflare won't
   attach a domain that still has the DNS record Pages made, so that one
   record has to go first. Done in one script, the two changes are about a
   second apart. Able's tests, one of them on a live app's real domain, had
   no failed requests. Old and new pages mixed for a minute or two, when a
   page could come up blank until it's reloaded. One of its scripts can
   answer 404 for a moment too, which a reload also fixes. So pick a quiet
   time. Leave the domain on the Pages project for now: that's the way back.

   First the owner changes Claude's token (**My Profile → API Tokens** →
   `<Handle>-claude-code` → **⋯ → Edit**): in the Zone policy for the
   domain's zone, **DNS** from **Read** to **Edit**. It can then change
   every record in that zone, so it's for this step only. Then run this,
   for each domain the app has:

   ```bash
   set -euo pipefail
   DOMAIN="<domain>" ZONE="<its zone, such as example.com>" WORKER="<Handle>" A="<CLOUDFLARE_ACCOUNT_ID>"
   CF=https://api.cloudflare.com/client/v4
   cf() { curl -sS "$@" -H "Authorization: Bearer x" -H "Content-Type: application/json"; }
   Z=$(cf "$CF/zones?name=$ZONE" | jq -er '.result[0].id')
   # Exactly one record, and it's the one Pages made. Otherwise, stop.
   OLD=$(cf "$CF/zones/$Z/dns_records?name=$DOMAIN" | jq -ec '.result
     | map(select(.type | IN("A", "AAAA", "CNAME")))
     | if length == 1 and .[0].type == "CNAME" and (.[0].content | endswith(".pages.dev")) then .[0] else empty end') \
     || { echo "Nothing changed: $DOMAIN doesn't have just a Pages record."; exit 1; }
   echo "$OLD" | jq '{type, name, content, proxied, ttl}' | tee "old-record-$DOMAIN.json"   # for the way back
   cf -X DELETE "$CF/zones/$Z/dns_records/$(jq -r .id <<< "$OLD")" | jq -e .success
   if ! cf -X PUT "$CF/accounts/$A/workers/domains" \
     -d "{\"hostname\":\"$DOMAIN\",\"service\":\"$WORKER\",\"environment\":\"production\"}" | jq -e '.success or (.errors | halt_error)'; then
     echo "Not moved: putting the Pages record back."
     cf -X POST "$CF/zones/$Z/dns_records" -d "@old-record-$DOMAIN.json" | jq -e .success
     exit 1
   fi
   ```

   Check the domain serves the Worker: with `backend`,
   `https://<domain>/api/health` shows the commit. Later deploys leave the
   domain attached. Once you're happy, delete the `old-record-<domain>.json`
   files, and the owner changes Claude's token once: **DNS** back to
   **Read**, and **Workers** from **Admin** to **Metadata Read**, its new
   Baseline (`SECRETS.md`).

   **To go back,** while `MOVING_FROM_PAGES` is still on (after step 6, undo
   that step first, or the old page's API calls are refused), find the
   domain's `id` with
   `GET $CF/accounts/$A/workers/domains?hostname=<domain>`, `DELETE
   $CF/accounts/$A/workers/domains/<id>`, and `POST` the domain's own
   `old-record-<domain>.json` as the script does. If the file is gone, the
   record is a proxied `CNAME` from the domain to `<project>.pages.dev`. In
   the test that took about a minute, with errors until Pages answered
   again. If Claude's token has been narrowed, the owner first sets **DNS**
   to **Edit** and **Workers** to **Admin** again.
6. **Finish,** in a second pull request. With `backend`, wait a day or so,
   for pages that were open before the move and still call `fly.dev`.
   Without it there's nothing to wait for: do it once step 5's domain, or
   the `workers.dev` address, is checked. Delete the
   `MOVING_FROM_PAGES` line, and for an app on `pages.dev`, set
   `PROD_FRONTEND_ORIGIN` to `https://<Handle>.<account>.workers.dev` too.
   Once it's merged, calls straight to `fly.dev` get a 403, and a page
   still open from before the move needs a reload.
   With `postgres`, Neon Realtime's allowed origins go back to
   `PROD_FRONTEND_ORIGIN` alone (that Module's note of the same day).
   **To undo this step,** put the line back and deploy, the backend
   included.
   For an app that was on `pages.dev`, with `auth`, the owner adds the
   new address in WorkOS under **Redirects → Sign-out URIs**, and makes it
   the default there and under **Redirect URIs**. Do that before step 7
   removes the old one, or signing out ends on an error page.
   Then redirect the old address to the new one, with a last deploy to
   Pages: a folder holding only a `_redirects` file with
   `/* https://<Handle>.<account>.workers.dev/:splat 302`, deployed with
   `npx wrangler pages deploy <folder> --project-name <project> --branch main`.
   That's the last use of **Cloudflare Pages → Edit**, so the owner takes it
   off both tokens.
7. **Clean up.** Delete the Pages project (**Settings → Delete project**),
   unless it's redirecting, and the old addresses added for it elsewhere.
   That removes the way back, so it can wait as long as the owner likes.
   Check both Cloudflare tokens are at their Baseline (`SECRETS.md`): no
   **Cloudflare Pages**, and Claude's at **DNS → Read** and **Workers →
   Metadata Read**.

## 2027-01-01: Backends get a rate limit

**Why:** to stop a runaway loop or one overactive user from using up the
backend. The `backend` Module's note of the same day has the whole change.
An app without `backend` can skip this.

**Touches:** `AGENTS.md` (a "Rate limits" section), `package-lock.json`.

**Needs from you:** no account or setting, but it isn't fully automatic.
Your agent has to move your app's own routes under the limit, and you
choose which costly ones get a lower limit. The `backend` note has the
steps.

## 2026-12-30: A security fix in the browser telemetry's packages

**Why:** a medium-severity alert on ua-parser-js
(GHSA-xmcr-vgrj-vxj8), which only comes with Grafana Faro, the browser
half of the `observability` Module. That Module's note of the same day
has the whole change. An app without `observability` doesn't have the
package and can skip this.

**Touches:** `frontend/package.json`, `package-lock.json`.

**Needs from you:** nothing.

## 2026-12-30: Workflows ask for the least access to the repo

**Why:** jobs that didn't say what their `GITHUB_TOKEN` may do got the
repo's default, which on some repos is write access to everything. Every
workflow now starts from `permissions: contents: read`, and the jobs that
need more (commenting on a pull request, recording a deployment) ask for
it themselves, as they already did. If GitHub's CodeQL is on, this fixes
its `actions/missing-workflow-permissions` alerts. If your app added a job
to one of these workflows that writes to GitHub (a comment, a label, a
release), give that job its own `permissions` block, or it will fail with
"Resource not accessible by integration".

**Touches:** `.github/workflows/frontend.yml`, `specs.yml`,
`docs-only.yml` and `deploy-config.yml`.

**Needs from you:** nothing.

## 2026-12-30: Docs that are true of a small app

**Why:** an app with few Modules, such as a static site, got a README
that said "Hello world … working end to end", and an `AGENTS.md` and
`SECRETS.md` that listed a custom domain's permissions on Claude's
Cloudflare token even with no domain. The README now opens with a plain
line that's true of any new app, and those permission lines belong to the
`custom-domain` Module. Only wording changes: no token or setting does.
If your app has its own domain but `ABLE.md` doesn't list
`custom-domain`, keep the lines, and add the Module to that list. If your
README already describes your app, skip that part.

**Touches:** `README.md` (its opening), `AGENTS.md` (the Cloudflare
entry in the list of Claude Code Token hosts), `SECRETS.md` ("The
baseline").

**Needs from you:** nothing.

## 2026-12-22: The `able` skill's stripper handles package.json, and privacy tests keep the app's paths

**Why:** two things an app adding a Module tripped over. JSON files have
no markers, so `.claude/skills/able/strip.mjs` used to pass a
`package.json` through whole, with every Module's npm packages in it.
It now drops the packages of Modules the app doesn't have, as setup
does, and warns when setup also edits that file in code (workspaces,
`allowScripts`), naming the Module whose `MODULE.md` says how. And
`frontend/src/privacy.test.ts` emptied `SECRET_PATHS` after each test,
which hid an app's own registered paths from later tests: tests now put
the app's list back, use prefixes no app is likely to register, and
check each of the app's own prefixes is redacted. An app that registered
its own paths and tests them will get merge conflicts in
`frontend/src/privacy.test.ts` and `backend/test/observability.test.ts`:
keep the app's own tests and Able's generic one, and drop Able's example
`/invite/` and `/invites/` pushes where the app already tests a real
prefix.

**Touches:** `.claude/skills/able/strip.mjs`,
`frontend/src/privacy.test.ts`, and the observability test's
"secrets in URLs" block (`backend/test/observability.test.ts`).

**Needs from you:** nothing.

## 2026-12-21: The deploy's name in every build

**Why:** the build now always sets `VITE_DEPLOY_ENVIRONMENT`
(`<APP_HANDLE>` or `<APP_HANDLE>-pr<n>`) alongside `VITE_APP_VERSION`,
which were only set with `observability`, so anything the frontend
reports can say which deploy it came from. Also, in `AGENTS.md`'s list
of Claude Code Token hosts, `api.workos.com` sat inside the
`observability` block, so an app with `auth` but not `observability`
lost it: it's now marked `auth` alone.

**Touches:** `frontend/src/vite-env.d.ts`, `.github/workflows/frontend.yml`,
`AGENTS.md`, the `spec-writing` skill's Spec template (an "Analytics"
section, with `analytics`).

**Needs from you:** nothing.

## 2026-12-21: The security advisory check no longer stops at 30

**Why:** `scripts/github-alerts` checks fixes against every published
advisory (the 2026-12-20 note), but GitHub's tool returns at most 30 at a
time, can't be asked for more, and doesn't say so. `plan` could suggest a
version with a known vulnerability, and `pr` could leave one out of
`newlyVulnerable`. Vite, with 31 advisories, was already past the limit.
Now an answer of 30 is asked for again in smaller parts, by package and
then by severity. If a part still can't be read whole, the script stops
with an error.

**Touches:** `scripts/github-alerts`.

**Needs from you:** nothing.

## 2026-12-21: Closed PRs' Previews are always deleted, conflicts or not

**Why:** GitHub starts no `pull_request` workflow for a PR with merge
conflicts, so closing one left its Preview behind. A new daily workflow,
`preview-sweep.yml`, deletes Previews whose PR closed over an hour ago,
so those now last a day at most. It touches nothing GitHub can't confirm
is closed, each deletion is a warning on the run, and a failure fails it.
You can also run it by hand from GitHub's Actions tab. Teardown for every
other PR still runs as it closes, now in its own workflow,
`preview-teardown.yml`. Modules add their own steps to both: see the
`backend` and `postgres` notes of the same day.

**Touches:** `.github/workflows/preview-teardown.yml`,
`.github/workflows/preview-sweep.yml` and
`.github/scripts/sweep-previews.js` (all new),
`.github/scripts/cleanup-cf-pages.js` (a failed delete is now an error),
`.github/workflows/preview.yml` (its `cleanup` job is gone, and the rest
now belongs to `backend`: an app without a backend deletes the file),
`AGENTS.md`, `.claude/skills/review/SKILL.md`. If your app added steps to
the `cleanup` job, or changed its `runs-on`, carry them over to both new
workflows. If you took an earlier version of `preview-teardown.yml` that
runs on `pull_request_target`, take this one: GitHub blocks that trigger
on public repos by default, so there it never ran.

**Needs from you:** run "Preview Sweep" once by hand after merging. It
also deletes what earlier PRs left behind, so if you want to see the list
first, ask your agent for it before you merge.

## 2026-12-21: A scrubber for secrets in URLs, and frontend tests in CI

**Why:** URLs can carry secrets (a sign-in's `code` and `state`, a token
in a link), and whatever reports on the app to another service sends its
URLs too. `frontend/src/privacy.ts` has `scrub()`, which redacts them
from any string, object or array: the query parameters in
`SECRET_PARAMS`, and the path segment after each prefix in
`SECRET_PATHS`, which starts empty. `observability` uses it (its own note
of the same day). CI also runs the frontend's unit tests now, which
nothing did before.

**Touches:** `frontend/src/privacy.ts` and its test (new),
`.github/workflows/frontend.yml`, `README.md`, `AGENTS.md`.

**Needs from you:** if a route of yours carries a secret in its path, such
as `/invite/<token>`, add its prefix (`"/invite/"`) to `SECRET_PATHS`. If
your frontend already has tests, check they pass: CI now requires it.

## 2026-12-20: Security fixes checked against every advisory, not just the alerts

**Why:** `scripts/github-alerts` picked each fix as the lowest version no
open alert covered. An advisory against only the version an app moves
to isn't an alert until the app is on it, so a fix could land straight
on a known vulnerability. Able's own React Router 7.18.3 and Fastify
5.12.5 did that, and four new alerts opened on merge. Now `plan` also
skips any version that an advisory in GitHub's advisory database
covers. `pr` adds `newlyVulnerable`: each version the lockfile moves to
that an advisory already covers. The `dependencies` skill says to keep
that empty. React Router moves to 7.18.5 for the three advisories it
missed.

**Touches:** `scripts/github-alerts`, `.claude/skills/dependencies/SKILL.md`,
`frontend/package.json` (react-router-dom), `package-lock.json`.

**Needs from you:** nothing. The alerts token reads the advisory
database too, since GitHub's advisories are public.

## 2026-12-20: Vite 6, Vitest 4 and React Router 7, for security fixes

**Why:** open Dependabot alerts on Vite 5 (one critical), Vitest 2 (one
critical, with tinypool and `@vitest/mocker` inside it), esbuild inside
Vite, and React Router 6 (one high), none of which have fixes on those
majors. Each moves to its lowest fixed version: Vite 6.4.6, Vitest
4.1.12 (the higher of its own fix and `@vitest/mocker`'s), React Router
7.18.3. `@vitejs/plugin-react` 4.7.0 already accepts Vite 6, and the
existing tests and config run unchanged on Vitest 4. React Router 7's
new defaults (relative splat paths, `startTransition`) change nothing in
Able's one splat route. If your app has added routes, look for relative
links inside a splat route (`path="/*"`), whose meaning v7 changes
(React Router's "Upgrading from v6" guide).

**Touches:** `frontend/package.json` (vite, vitest, react-router-dom),
`shared/package.json` (vitest), `package-lock.json`.

**Needs from you:** nothing. If npm leaves a second copy of Vite in your
lockfile (`npm ls vite`), Vitest and the build may load different ones.

## 2026-12-20: Browser tests say why they're waiting

**Why:** the step that waits for a deploy to serve this commit printed
nothing until it gave up, so a 6-minute stall looked like a slow deploy.
It now prints curl's error, or the version a URL reports, whenever that
changes, and how long the wait took. Its timeout error ends with the last
reason. curl gets `--max-time 20` and the wait is bounded by 15 minutes
of elapsed time, not a number of attempts, so a host that accepts the
connection and hangs can't hold the runner for 45 minutes. It works in
macOS's bash 3.2 and with BSD tools, for apps on self-hosted runners.

**Touches:** `.github/actions/browser-tests/action.yml`

**Needs from you:** nothing.

## 2026-12-20: npm 11 in every cloud session, and approved install scripts

**Why:** npm 10's resolver crashes on some dependency trees: `npm
install` of vitest 4 fails with "Cannot read properties of null
(reading 'edgesOut')". Cloud sessions already get npm 11 with Node 24,
but a container without `/opt/node24` stayed on its own Node and npm 10.
The session-start hook now upgrades npm to 11 when it's older (pinned to
major 11), so `npm install` works in every cloud session, background
agents' included. npm 11 also checks dependencies' install scripts
against a new `allowScripts` field in `package.json`. It warns about
any script that field doesn't list, and says a future release will
block them. The root `package.json` now approves the ones Able needs, by
name: esbuild (through Vite and tsx) and fsevents (macOS only, through
Vite). A new dependency with an install script still shows up in the
warning, and the `dependencies` skill has Claude name it in the PR for
you to approve, never approve it itself.

**Touches:** `.claude/hooks/session-start.sh`, `package.json`
(`allowScripts`), the `dependencies` skill ("Making the update").

**Needs from you:** nothing. If npm warns about install scripts of a
package your app added, approve it once you've checked what it runs:
`npm approve-scripts --no-allow-scripts-pin <package>`.

## 2026-12-20: Node 24 everywhere, cloud sessions included

**Why:** Node 20 reached its end of life on 2026-04-30 and gets no more
security fixes. Able now runs Node 24 (supported until 2028-04-30) in
CI and in Claude Code cloud sessions. Node 26 is newer, but cloud
sessions' containers don't ship it, and the session-start hook can only
pick a Node the container has: on 26, Claude would build and test on a
different Node from the one CI and Production run. Cloud sessions used
to run the container's default Node 22, with npm 10. Now the
session-start hook puts the container's Node 24 first on PATH, for the
hook and every later command in the session, so they get npm 11 too, as
CI does. `scripts/github-alerts runtime` now also finds the Node
version in `.github/actions/` and in the session-start hook, and lists
the Node lines a cloud session's container ships (`cloudSession`). The
`dependencies` skill moves to the newest of those that's in LTS by
default.

**Touches:** `node-version` in `.github/workflows/frontend.yml`,
`specs.yml` and `.github/actions/browser-tests/action.yml`,
`.claude/hooks/session-start.sh`, `@types/node` (`^24.19.5`) in
`e2e/package.json` and `package-lock.json`, `scripts/github-alerts`,
and the `dependencies` skill ("Node and the Docker base image").

**Needs from you:** nothing.

## 2026-12-20: Dependabot is down to its alerts; routine upgrades when you ask

**Why:** Dependabot's pull requests cost more than they gave. Each one
ran CI, got no Preview (GitHub gives them none of the repo's secrets),
and was often wrong: a version that left part of an alert open, or a
major further than the fix needed. Claude fixed the alerts in its own
pull requests anyway. Now Dependabot opens none: its alerts stay on,
as the source of truth, and Claude fixes every alert it can in one
pull request. Routine upgrades with no security reason happen when you
ask ("what's out of date?", "update what's safe", "move to Node 24").
And since no alert covers Node itself, `scripts/github-alerts runtime`
says where the app sets Node's version and when its support ends:
Node 20, Able's version so far, ended on 2026-04-30.

**Touches:** `.github/dependabot.yml` (deleted), the `dependencies`
skill (rewritten: one security PR, made one package at a time, each
checked to clear its alerts; a "Routine upgrades" procedure on request;
and "Node and the Docker base image"),
`scripts/github-alerts` (a new `runtime` command), AGENTS.md and
README.md ("Dependency updates"), and two comments in
`deploy-config.yml` and `factory.yml`.

**Needs from you:** in the repo's **Settings → Advanced Security** on
GitHub, turn **Dependabot security updates** off (and **Dependabot
version updates**, if it shows as on); leave **Dependabot alerts** on.
Close any Dependabot pull requests still open: their alerts stay in
the Security tab, and Claude fixes them from there. If the app is on
Node 20, ask Claude to move it to a supported version.

## 2026-12-16: Security defaults: Dependabot, CodeQL and secret scanning

Security fixes are now driven by the repo's **Dependabot alerts**, the
source of truth for what's vulnerable and which version fixes it. A new
`scripts/github-alerts` reads them through GitHub's MCP server, with a
read-only token of their own (Claude Code's GitHub access can't read
alerts), and tells a Dependabot pull request's security fixes from its
routine updates. A new `dependencies` skill fixes alerts at the lowest
version that clears them, in Claude's own pull request, with the code
the update breaks fixed. Dependabot's own security pull requests are
only suggestions: on Able, one never opened (Dependabot's update
failed), and others missed part of a fix or jumped a major further than
needed (one wanted Node 22; the fix didn't).

A new file, `.github/dependabot.yml`, turns on Dependabot version
updates: weekly, grouped into one pull request per kind of dependency
for minor and patch updates, one per major version, with packages that
must move together (fastify and `@fastify/*`, react-router and
react-router-dom, vite and `@vitejs/*`) kept in one. A new version waits
7 days before it's proposed. These routine updates are reminders, not
work: Claude takes one on only when you ask, at exactly the version
Dependabot proposed, so the week-long wait still applies. Dependabot's
pull requests get no Preview: `deploy-config.yml` skips deploys for runs
Dependabot started, because GitHub gives them none of the repo's
secrets. Browser tests skip with the Preview, and the builds and unit
tests still run; Claude's own pull request gets both. A package that
needs a decision of yours (a new Node version, say) is left out, and
Claude offers to file the decision as a `Decision needed:` issue.

- **Why:** dependencies with known vulnerabilities, and malicious
  releases, are the cheapest attacks on a web app. Turning these on for
  Able itself found 68 known vulnerabilities in its dependencies.
  Every app wants this.
- **Touches:** `.github/dependabot.yml` (new), its Docker part only with
  `backend`; `.claude/skills/dependencies/` and `scripts/github-alerts`
  (new); `SECRETS.md` (a GitHub row in the Baseline, and "GitHub
  security alerts"); `.github/workflows/deploy-config.yml`;
  `.claude/skills/review/` (CodeQL); `AGENTS.md`
  ("Dependency updates" and "Code scanning", new) and `README.md` ("Dependency updates",
  new). Expect a burst of Dependabot pull requests once it merges: the
  majors among them may need code changes (fastify 5 does).
- **Needs from you:** four settings on GitHub, in the repo's
  **Settings → Advanced Security** (Claude can't change them from a
  cloud session):
  1. **Dependabot alerts:** Enable, then **Malware alerts:** Enable.
  2. **Dependabot security updates:** Enable.
  3. **Secret Protection:** Enable, then **Push protection:** Enable.
  4. **CodeQL analysis:** Set up → Default → Enable CodeQL.

  On a private repo, GitHub charges for CodeQL and secret scanning;
  skip those if they aren't offered.

  Then a **GitHub token** for Claude to read the alerts: SECRETS.md,
  "GitHub security alerts", has the steps (a fine-grained token, this
  repo only, **Dependabot alerts** and **Code scanning alerts**
  Read-only). Claude shows you the card for `api.githubcopilot.com` to
  paste it into, on the Agent Environment, then checks it with
  `scripts/github-alerts dependabot`. (The `able` skill now takes any
  new token this way, on its own, rather than as a checklist box.)

  If you turned CodeQL on, also make its results required, so a pull
  request that adds a serious security alert can't merge: **Settings →
  Rules → Rulesets → New branch ruleset**, named "CodeQL must pass",
  **Enforcement: Active**, targeting the default branch, with **Require
  code scanning results**, tool `CodeQL`, **Alerts: Errors** and
  **Security alerts: High or higher**. (Only with CodeQL on: otherwise
  it blocks every merge.) AGENTS.md's new "Code scanning" section says
  what Claude does with a finding, and the `review` skill now checks
  CodeQL's results.

## 2026-12-16: A "Built with Able" link, and a README line crediting Able

Able now has a license, MIT-0: free for any use, with no conditions. In
place of a required attribution, new apps get two small credits, which
setup asks about and the owner may remove: a "Built with Able" link at
the foot of every page (`frontend/src/BuiltWithAble.tsx`, added in
`main.tsx`, so it shows signed in and signed out), and a "Credits"
section at the end of the README.

- **Why:** credit helps Able reach more people, and it's a request,
  never a condition. Take it if you're glad to credit Able; skip it
  otherwise. Nothing else depends on it. Able's `LICENSE` isn't brought
  over: your app's license is yours to choose.
- **Touches:** a new `frontend/src/BuiltWithAble.tsx`, two lines in
  `frontend/src/main.tsx`, `.built-with` in `frontend/src/App.css`, and
  the end of `README.md`. With `auth`, the sign-in page is a little
  shorter (`.landing` in `App.css`), so the link shows without
  scrolling.
- **Needs from you:** nothing, beyond saying whether to keep them.

## 2026-12-14: "Pull latest Able" strips files with the app's own stripper

The marker stripper is now a core file, `.claude/skills/able/strip.mjs`,
next to the `able` skill. The skill runs the app's own copy, pointed at
its clone of Able with `--able <clone>`, instead of running
`able/strip.mjs` from the freshly downloaded clone. The skill checks the
app's copy against Able's, updates it first when Able has changed it
(it has no markers or placeholders, so it's copied as it is). When the
app's copy can't be used, it asks the user to run Able's copy from the
clone instead, and strips by hand, whole files included, only as a last
resort.

- **Why:** Claude Code refused to run code from the downloaded clone, as
  the skill's own rules say it should, and the skill had no fallback
  (issue #76). The stripper also warns now about any line that still
  looks like a marker, so a kind of marker a newer Able adds isn't
  dropped silently by an older copy.
- **Touches:** `.claude/skills/able/SKILL.md` (step 5 and "Adding a
  Module"), and a new `.claude/skills/able/strip.mjs`, which the next
  pull runs: review it as code that runs on your machine. It needs only
  Node and git.
- **Needs from you:** nothing.

## 2026-12-12: Smaller fixes to the `able` skill, from dry runs

Dry runs of the `able` skill on a real app turned up:

- "Never ask for a token in chat" read as contradicting a Module's
  `SETUP.md` asking the user to paste a value that isn't secret, such as
  an R2 token's Access Key ID. It now says never a *secret*.
- Step 2 showed the skill's own changes "before anything else", so the
  user's first news was about tooling. A one-paragraph overview of what's
  new for the app may come first.
- `strip.mjs --at <learned>` exits 2 for a file that's new since then;
  the skill now says to take the stripped latest.
- `package-lock.json` is never merged: bring the `package.json` changes
  over and run `npm install`.
- A conflict a change note predicts is settled as the note says.
- Services are named in full (Cloudflare Pages, not Pages), even where a
  note shortens them: "the Pages project" read as something else.
- `strip.mjs` reads the clone's working tree, so the clone must stay
  checked out at latest; a clone left on another commit gave the wrong
  files with no warning.

- **Why:** each one made a run stall, guess, or do something wrong.
- **Touches:** `.claude/skills/able/SKILL.md`, steps 1, 2, 4 and 5.
- **Needs from you:** nothing.

## 2026-12-11: Backend stack traces name the TypeScript source, and Pages deploys from `frontend/`

The backend now runs with Node's `--enable-source-maps`, and `tsc` writes
source maps, so an error's stack names `src/*.ts` and its lines instead of
the compiled `dist/*.js`. The frontend deploy runs `wrangler pages deploy`
from `frontend/`, so Pages Functions in `frontend/functions/` deploy with
the site (the `observability` Module's telemetry proxy is one).

- **Why:** readable stacks, in `fly logs` and wherever logs go. The cost
  is only when a stack is printed.
- **Touches:** `backend/tsconfig.json` (`sourceMap`),
  `backend/package.json`'s `start` script, the `CMD` in
  `backend/Dockerfile`, and the Deploy step of
  `.github/workflows/frontend.yml` (`workingDirectory: frontend`,
  `pages deploy dist`, and `--commit-dirty=true`, which silences
  Wrangler's warning about files the build leaves uncommitted).
- **Needs from you:** nothing.

## 2026-12-10: The `review` skill checks more of Able's rules

The `review` skill's "Able's rules" grew from a handful of lines to the
pitfalls Able's own guidance already warns about, grouped by area: Specs,
Plans and issues; browser tests (locators, waits, nothing skipped,
read-only `@smoke` tests, datasets); backend routes; data (live views,
migrations that are never edited once merged, columns dropped only after
the code stops using them); deploys and secrets (`deploy.env`, no new
GitHub secrets, the Baseline); and observability (`req.log`, metric
attributes, `UNTRACED_PATHS`). Each section lists only what this app's
Modules have. A new section, "Where the rules come from", says "Able's
rules" change only through "pull latest Able", and the app's own go in
"This app's checks".

- **Why:** reviews, by hand or the software factory's, caught only the
  few rules the skill named. Keeping Able's rules and the app's apart
  lets new ones arrive from Able without merging into the app's.
- **Touches:** `.claude/skills/review/SKILL.md`. If this app added lines
  to "Able's rules", move them to "This app's checks" before taking
  Able's version.
- **Needs from you:** nothing.

## 2026-12-10: A Module can come in the same pull request as latest Able

When the owner asks to pull latest Able and add a Module, the `able`
skill now asks whether to do both in one pull request or the Module in
its own. It suggests one PR when the gap is large or the Module needs
core changes from the same pull, and its own PR when the pull is small.
Together, the Module's changes go in their own commits, and the PR
description splits into "From Able's latest" and "Adding <Module>".

- **Why:** owners usually hear about a new Module by pulling latest, and
  ask for both at once. A Module can also depend on a core change in the
  same pull (the `software-factory` Module needed optional `deploy.env`
  values), which a separate PR would have to wait for.
- **Touches:** `.claude/skills/able/SKILL.md` (end of step 4, and step 3
  of "Adding a Module").
- **Needs from you:** nothing.

## 2026-12-09: The `able` skill no longer loses Able's placeholder names

Setup renamed Able's placeholders everywhere, including the `able`
skill's own sentence about them. So in this app, step 5 of
`.claude/skills/able/SKILL.md` names this app's own App Name and App
Handle as the placeholders to replace. Able's placeholders are really
`My App` (the App Name) and `myapp` (the App Handle). The skill now says
to read them from Able's own files (the title of `AGENTS.md`,
`APP_HANDLE` in `.github/deploy.env`), which no rename can break.

- **Why:** with the old wording, the agent can't tell from the skill
  which names to replace in what it brings over from Able.
- **Touches:** `.claude/skills/able/SKILL.md` (step 5's first bullet).
  If this app's copy says its own names are "Able's placeholders", take
  Able's version of that bullet as it is. Rename nothing in it.
- **Needs from you:** nothing.

## 2026-12-09: "Pull latest Able" strips markers with Able's own tool

The `able` skill now runs Able's `able/strip.mjs`, from its clone of
Able, to turn each file it brings over into this app's version: the
lines of Modules the app lacks dropped, the markers stripped, the
placeholders renamed. Where the app has edited a file itself, it strips
both Able commits and merges them with `git merge-file`.

- **Why:** the agent used to write its own marker stripper on each pull,
  which was slow and easy to get subtly wrong (comma lists, JSX markers,
  nested blocks). The tool uses the same code setup did.
- **Touches:** `.claude/skills/able/SKILL.md` (step 5 and "Adding a
  Module"). The tool itself stays in Able.
- **Needs from you:** nothing.

## 2026-12-04: `deploy.env` values can be optional

A value in `.github/deploy.env` whose comment just above it says
`(optional)` may stay empty: the deploy config check no longer skips
deploys, or fails a pull request, because of it.

- **Why:** the software factory's `FACTORY_TASK_ID` is optional. Left
  empty, it used to skip every Production deploy and fail every pull
  request on a live app.
- **Touches:** `.github/workflows/deploy-config.yml`,
  `.github/deploy.env`'s header, `AGENTS.md` ("Deploys") and
  `PLAYBOOK.md`.
- **Needs from you:** nothing.

## 2026-12-02: "Pull latest Able" uses a fresh branch name

The `able` skill now names its branch uniquely (with the date), so a
pull doesn't reuse an earlier pull's branch name.

- **Why:** a reused name brings up the old branch's CI runs and pull
  requests next to the new one.
- **Touches:** `.claude/skills/able/SKILL.md`.
- **Needs from you:** nothing.

## 2026-12-02: A `review` skill, and the software factory

A new core skill, `review`, for "review #14": it checks the pull request
against its Spec (each criterion it touches has a test), uses Claude
Code's built-in code review for general bugs, then checks a short list of
Able's own rules for the Modules your app has, such as `authenticate()`
first on every route and parameterized SQL. It ends with "This app's
checks", for your own: when you change it, "pull latest Able" brings
Able's new lines in alongside yours.

Able also has a new Module, `software-factory`: agents that build issues
you label `ready`, review pull requests and, with `observability`, file
bugs from telemetry, on a Claude Code scheduled task. "Pull latest Able"
lists it with the Modules you could add.

- **Why:** a review that knows the app's rules catches what general code
  review misses. It's a first version, and will improve
  (lightbody/able#64).
- **Touches:** `.claude/skills/review/` (new), and a paragraph in
  `AGENTS.md`'s "Specs and Plans" and `README.md`'s "Issues".
- **Needs from you:** nothing.

## 2026-12-01: "Pull latest Able" suggests Modules for your plans

When you pull what's new in Able, the `able` skill now ends by asking
what you plan to do with the app next. It then lists every Module your
app doesn't have yet, marks the ones new to Able, and suggests those that
fit your plans, saying why. Adding one is still your call, in its own
pull request.

- **Why:** most Modules will reach apps after setup, and you shouldn't
  have to know Able's catalog to find the one your next feature needs.
- **Touches:** `.claude/skills/able/SKILL.md`.
- **Needs from you:** nothing.

## 2026-12-01: Adding a Module to a live app, and no silent skipped deploys

The `able` skill's "Adding a Module" now follows a Module's new "Adding
it to a live app" section in its `SETUP.md`. It tells you what the app's
users will notice once the Module is merged, gives the Module's
migrations your app's next numbers, fills in every new value in
`.github/deploy.env` in the same pull request, and checks the Module on
the pull request's Preview before you merge.

`deploy-config.yml` also changes: once your app is live (`main`'s
`.github/deploy.env` has every value), a pull request that leaves a value
empty fails, naming it. Before, it skipped every deploy, Production's
included, while CI stayed green.

- **Why:** most Modules will reach apps that are already in Production,
  and a missed value should be a red check, not a quiet no-op.
- **Touches:** `.claude/skills/able/SKILL.md`,
  `.github/workflows/deploy-config.yml`.
- **Needs from you:** nothing. If a pull request of yours fails "Check
  deploy config", fill in the value it names.

## 2026-12-01: "Pull latest Able" works only from Able, `main` and you

The `able` skill no longer talks about branches or labels left "from an
earlier attempt", and it gains a rule: work from Able, the app's default
branch and the user, never from other branches or pull requests on the
app's repo. What it can't check with a read-only call, it asks you.

- **Why:** the old wording implied that upgrades get tried and thrown
  away, which led an agent to read and build on closed, unmerged upgrade
  pull requests.
- **Touches:** `.claude/skills/able/SKILL.md`.
- **Needs from you:** nothing.

## 2026-12-01: Browser tests on every Preview, healed instead of skipped

The app gets Playwright browser tests in `e2e/`, a new npm workspace.
Every pull request's Preview runs all of them once it serves the PR's
commit, and the pull request can merge only once they pass. After each
deploy to `main`, the tests tagged `@smoke` (read-only ones) check
Production. When one fails, a new `e2e` skill has Claude work out from
the Spec whether the app regressed or the test is out of date, and fix
that one in the same PR. A test is never skipped, `fixme`d or
quarantined to get green: a new lint fails on that, on fixed waits, and
on CSS-class or XPath locators.

- **Why:** a Preview proves a change works only if someone clicks
  through it. Browser tests do that on every push. Tests locate elements
  by role, label and text (what a user, and Claude, sees on the page), so
  refactors don't break them. Tests cite Spec criteria, which lets Claude
  tell a real regression from an out-of-date test. Flaky tests are named
  in the report every time, never hidden by a retry.
- **Touches:** `e2e/` (new: config, fixtures, tests), root
  `package.json` (`e2e` in `workspaces`), `.gitignore`,
  `frontend/vite.config.ts` (builds a `version.json` with the commit),
  `frontend.yml` (`VITE_APP_VERSION` for every build, a lint and
  typecheck step, and a new **Browser tests** job),
  `.github/actions/browser-tests/` (new), `.github/scripts/e2e-check.mjs`
  and `e2e-report.js` (new), `.claude/skills/e2e/` and
  `.claude/skills/playwright-trace/` (new; the latter vendored from
  Playwright), and "Browser tests" sections in `AGENTS.md` and the
  README.
- **Adapting:** the example tests are written for Able's starting
  screens: `home.spec.ts` for the page's heading, and with Modules,
  `hello.spec.ts`, `greetings.spec.ts` and `auth.spec.ts`. Keep each one
  only if the app still shows that screen, and adjust it to the app's
  wording. Where the app has its own main screens instead, write tests
  for those. A harness page, if the app has one, gives tests that run
  without deploying.
- **Needs from you:** make **Browser tests** a required check on `main`
  (a branch ruleset; Claude can add it with your yes, using
  `gh api repos/<owner>/<repo>/rulesets`; on a private repo GitHub needs a
  paid plan for it). With `auth`, also the `WORKOS_API_KEY` CI Token: see
  `auth`'s notes. In a Claude Code cloud
  session nothing needs installing; locally, run
  `npx playwright install chromium` in `e2e/` once.

## 2026-11-30: Issues on GitHub, with forms and labels

Bugs and ideas are GitHub issues in the app's repo. People file them
through two forms, a bug report and a feature request, and each form
labels the issue with its type and `triage`. Blank issues are off for
anyone without write access. A new `issues` skill shows Claude how to
file, triage, label, work from and close them. Claude does none of this
on its own: only when the user asks.

- **Why:** reports arrive with the details needed to act on them, and
  labelled, so nothing new slips past triage. Issue text from strangers is
  a prompt-injection channel, so the skill checks who wrote an issue or a
  comment before acting on it. An issue is the request: a feature request
  becomes a Spec PR, and the PR that finishes it says `Fixes #n`. The
  labels (`triage`, `ready`, and GitHub's `bug`, `enhancement`,
  `duplicate`, `wontfix` and `question`) are the ones later automation
  will start from.
- **Touches:** `.github/ISSUE_TEMPLATE/` (new: `bug.yml`, `feature.yml`,
  `config.yml`), `.claude/skills/issues/` (new), an "Issue" section in
  `.github/pull_request_template.md`, an "Issues" section in `AGENTS.md`
  and in `README.md` (plus the `.github/` row of its Layout), and a line
  each in the `spec-writing` and `able` skills.
- **Needs from you:** nothing. Labels live on GitHub, not in the repo, so
  when you take this, Claude creates any that are missing (with your
  agreement), using the skill's "Make sure they exist" step. It never
  deletes or changes a label you already have.

## 2026-11-29: Specs and Plans

Features start from Markdown files in the repo, reviewed in pull request
line comments (which work in GitHub's mobile app). A **Spec**
(`docs/specs/`) says what a feature does and why, with numbered criteria
that test titles cite. A **Plan** (`docs/plans/`) says how one PR will
build it: it's the PR's first commit, no code is written until the user
approves it, and it's deleted before the PR is ready for review.

- **Why:** the user decides what gets built before any code exists, and
  can do it from a phone. Specs keep a record of what each feature is
  meant to do, and tests point back to it.
- **Touches:** `.claude/skills/spec-writing/` (new: the procedure and
  templates), `docs/README.md` (new), `.github/pull_request_template.md`
  (new), `.github/workflows/specs.yml` (new: fails a ready PR that still
  has a Plan, and any PR where a criterion has no test, using
  `.github/scripts/criteria-check.mjs`), `.github/workflows/docs-only.yml` (new: a PR that changes
  only `docs/` skips the builds and the Preview, used by `frontend.yml`
  and `preview.yml`), a "Specs and Plans" section, a "Messages to the user"
  section (when an agent watching a PR should stay quiet) and two Terms
  in `AGENTS.md`, a `docs/` row in `README.md`'s Layout, and a line each in
  the `able` and `observability` skills.
- **Needs from you:** nothing. If `main` requires status checks, they
  keep working: a docs-only PR's skipped jobs count as passing.

## 2026-11-12: Modules, and learning from Able

Able is now built from Modules, and an app can pull in what's new.

- **Why:** an app can take only the parts it needs, add a Module later,
  and keep learning from Able without depending on it.
- **Touches:** `ABLE.md` (new: the app's record of what it has learned),
  `.claude/skills/able/` (new: how to pull in changes and add Modules), a
  "Learning from Able" section in `AGENTS.md`, and a hello-world page
  where each feature adds one line (`frontend/src/App.tsx`).
- **Needs from you:** nothing.

## 2026-11-12: Preview cleanup passes the branch name as data

`preview.yml`'s cleanup step handed the pull request's branch name and the
Cloudflare token to its script by pasting them into the script text. It
now passes both through the environment.

- **Why:** a branch name is text someone chose. Pasted into a script, a
  crafted name could run as code in a job that holds a deploy token.
- **Touches:** `.github/workflows/preview.yml`, the "Delete Cloudflare
  Pages preview deployments" step.
- **Needs from you:** nothing.
