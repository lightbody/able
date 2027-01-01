# Plan: One Cloudflare Worker in front of the app

Status: draft, awaiting approval
Issue: #163 (this is step 2 of 3)

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Today the page is on Cloudflare Pages,
and the browser calls the backend at `fly.dev` directly.
Nothing in front of the backend can turn abuse away.

After this PR, one Cloudflare Worker serves everything:

```
browser -> myapp.<account>.workers.dev, or the Custom Domain
             /*            the built frontend
             /telemetry/*  the telemetry proxy (today's Pages Function)
             /api/*        the backend on Fly.io
```

- The browser uses one origin, and never sees `fly.dev`.
- The backend turns away requests that didn't come through the Worker.
- Limits at the edge come next, in a PR of their own.
  Pages can't use Cloudflare's rate limiter; a Worker can.

**Not in this PR:** limits at the edge, limits by route,
handling a 429 in the frontend, firewall rules,
and live queries, which still go straight from the browser to Neon.

## Approach

### The Worker

- Cloudflare serves the built files itself, without running our code.
  Those requests are free and unlimited.
- Our code runs only for `/api/*` and `/telemetry/*`
  (`run_worker_first`).
  Any other unknown path gets `index.html`, as now.
- `/api/*` drops the `/api` prefix and goes to the backend,
  as Vite's proxy already does in Development.
  So the frontend uses `/api` everywhere, and `VITE_API_URL` goes.
- Method, body, status and headers pass through,
  including `traceparent`, so traces still join up.
  API responses are never cached at the edge.
- If the backend can't be reached, the Worker answers
  502 `upstream_error`, in the app's usual error shape.
- Every app's files are served by Workers, static sites included.
  How much of our code runs depends on its Modules:

| App | Our code runs for | Counts towards the daily limit |
|---|---|---|
| Static site | nothing | nothing |
| Static + `observability` | `/telemetry/*` | browser error reports only |
| With `backend` | `/api/*` (and `/telemetry/*`) | API calls and error reports |

### Closing the direct way in

- A new CI Token, `EDGE_SECRET`: a long random value made at setup.
- CI derives a different value for each deploy
  (HMAC of the backend app's name),
  so a Preview's value is no use against Production.
- The Worker adds it as a header, replacing any the client sent.
  The backend compares it in constant time,
  and answers 403 `forbidden` without it,
  before checking a token or touching the database.
- On Fly.io, a backend with the check on but no secret refuses to start.
  Development has no Worker in front, so no check.
- This stops direct use, not direct traffic:
  a flood at `fly.dev` can still wake a machine.
  Closing that needs a private network (Cloudflare Workers VPC, in beta),
  which is left for later.

### The client's address

- Behind the Worker, `Fly-Client-IP` is Cloudflare's address.
  Left alone, #164's limit would put unrelated visitors together.
- So the Worker sends the address Cloudflare saw in a header of ours,
  and the limit uses it only when the secret is right.

### `/health`

- Fly.io's own check calls it without the secret,
  so it stays open there, and answers only `{"status":"ok"}`.
- With the secret (through `/api/health`) it also has the commit,
  which CI waits for before testing.
- The commit isn't hidden in Production:
  the frontend's `version.json` already shows it, and smoke tests use it.

### Previews

- One Worker per pull request, `<App Handle>-pr-<n>`,
  like the Fly.io app beside it, pointing at that app.
- Teardown and the daily sweep delete it by name.
  The sweep's special case for Pages branches goes.
- The free plan allows 100 Workers per account, across all apps.
- **Not using Cloudflare's own Worker Previews yet.**
  It keeps every branch's Preview under one Worker. Compared:

| | A Worker per PR (proposed) | Worker Previews |
|---|---|---|
| Status | ordinary deploys | open beta: commands may change |
| Limit (free plan) | 100 Workers, shared by the account | 100 Previews for each app |
| At the limit | the deploy fails, and says so | the oldest is deleted, even if its PR is open |
| Secrets | each Worker has only its own | set per Preview, beside Production's |
| On a Custom Domain | stays on `workers.dev` | can be `pr-12.app.example.com`, under its firewall rules |
| Dashboard | one entry per open PR | one entry per app |

- A bad command here breaks every app's Previews at once,
  which is why the beta matters.
  Revisit when it's out of beta:
  the switch is the deploy, teardown and sweep steps,
  and one WorkOS address.

### Addresses and sign-in

- Production's first address is
  `https://<App Handle>.<account>.workers.dev`.
- WorkOS gets `https://<App Handle>-pr-*.<account>.workers.dev`
  for Previews. It matches only this app,
  though other apps in the account share the `workers.dev` name.
- A Custom Domain's DNS must be on Cloudflare (agreed).
  Setup checks this first, and says what moving DNS involves,
  including copying email records.
- A live app whose DNS stays elsewhere can stay on Pages,
  but that's **unsupported**, and the agent says so plainly
  before the owner chooses:
  it gets no limits at the edge,
  later updates assume the Worker,
  and over time the drift may become too much to reconcile.
  `ABLE.md` records the choice, so later pulls repeat the warning.
- Once the Custom Domain works, Production's `workers.dev` address is
  turned off, so nobody can go round rules set on the domain.

### Token permissions

| Token | Today | After |
|---|---|---|
| CI, `CLOUDFLARE_API_TOKEN` | Cloudflare Pages: Edit | Workers Scripts: Edit |
| Claude Code, Baseline | Cloudflare Pages: Edit | Workers Scripts: Read |
| Claude Code, during setup | Cloudflare Pages: Edit | Workers Scripts: Edit |

- As with Pages today, I found no way to limit either
  to one app's Workers.
- Claude's Baseline gets narrower: it can look, but not deploy.
- The Custom Domain is attached once, in setup, not by CI,
  so the CI Token should need no permission on the domain.
- To confirm in the trial: whether binding the R2 bucket
  or attaching the domain needs anything more.

### Cost

- Static files are free.
  API and telemetry requests count towards the free plan's
  100,000 a day, shared by the whole account.
  Past that, they fail until midnight UTC.
- Cloudflare's paid plan is $5 a month, with 10 million requests.
  Setup doesn't ask for it, but notes that it's good value,
  and worth having once the app has real users.

## Moving a live app

The change notes give these steps, in this order.
Each can be undone until the last.

1. **Permissions.** Add Workers Scripts: Edit to the CI Token,
   keeping Pages: Edit. Add `EDGE_SECRET`.
2. **Merge, with `EDGE_ONLY=off`** in `.github/deploy.env`.
   The Worker goes live beside Pages.
   The backend accepts both ways in, so open tabs keep working.
3. **Check** the app at its `workers.dev` address,
   after adding that address to WorkOS, Neon Realtime and Grafana.
4. **Move the Custom Domain** from Pages to the Worker.
   The origin doesn't change, so people stay signed in.
   Cloudflare warns there can be a gap while DNS changes.
   A temporary Worker Route on the domain should avoid it.
5. **Set `EDGE_ONLY=on`** in a second PR, a day or so later.
   Tabs still open on the old page then need a reload.
6. **Delete the Pages project**, and remove Pages: Edit.

- An app still on `pages.dev` has no domain to move.
  Its address changes, so people sign in again.
  A last Pages deploy redirects the old address to the new one.
- New apps start with `EDGE_ONLY=on`, and skip all this.

## Files

- `frontend/worker/index.ts` (new, core): sends each path on its way.
- `frontend/worker/api.ts` (new, `backend`): the `/api` proxy.
- `frontend/worker/telemetry.ts` (`observability`):
  today's `frontend/functions/telemetry/collect.ts`, moved.
- `.github/scripts/worker-config.mjs` (new, core):
  writes the Worker's config from `deploy.env`,
  replacing `observability/fingerprint/write-wrangler-config.mjs`.
- `backend/src/edge.ts` (new, `backend`): the secret and the address.
- `backend/src/rate-limit.ts`, `server.ts`, `routes/health.ts`:
  use it.
- `frontend/src/api.ts`, `telemetry.ts`, `public/_redirects`:
  one origin.
- `.github/workflows/frontend.yml`, `backend.yml`, `preview*.yml`,
  `.github/actions/deploy-backend`, `.github/scripts/`:
  deploy, wait for, tear down and sweep Workers.
- `.github/deploy.env`: `CLOUDFLARE_PAGES_PROJECT` goes;
  `CLOUDFLARE_WORKERS_SUBDOMAIN` and `EDGE_ONLY` are new.
- `PLAYBOOK.md`, each `SETUP.md`, `SECRETS.md`, `README.md`,
  `AGENTS.md`, the skills, and change notes.
  The Term **Pages Subdomain** becomes **Workers Subdomain**:
  the account's `<account>.workers.dev`.
- `@fastify/cors` stays while `EDGE_ONLY=off` needs it.
  Removing it is a later cleanup.

Outside this repo: https://able.lightbody.net names Cloudflare Pages
and shows its token steps, so `able-site` needs an update.

## Verification

- **Unit tests:** the proxy's paths, headers and errors;
  a client can't forge the secret or its address;
  the backend's 403, `/health` with and without the secret,
  and `EDGE_ONLY` on and off; the config for each set of Modules;
  the sweep never picks Production's Worker.
- **The real thing, locally and in CI:** the built app in Cloudflare's
  own runtime (`wrangler dev`), in front of a running backend.
- Every Module combination, with `able/check.sh`.
- **Trials on real apps,** before this merges (below).

### Trials

Able has no Preview or Production, so its own tests can't prove
the deploys, sign-in addresses, token permissions or domain move.
The owner's apps can:

1. **Able Site,** for a static app.
2. **Tree,** for the full stack, including every step of
   "Moving a live app". Some are hard to undo or repeat,
   and it's brand new, so it goes first.
3. **Famwich,** if Tree leaves something unproven.

- This session starts one session per app,
  in that app's own Claude Code environment.
- Each follows the `able` skill, with one change, said in its prompt:
  read this PR's branch instead of Able's `main`, and treat everything
  on it that isn't on `main` as **one commit**,
  since it'll be squashed into one.
- So the trial also tests the change notes:
  an app's agent has to manage with what they say.
- Each opens a pull request in its app, and reports back.
  The owner merges it, and makes any token or dashboard change.
- What a trial finds is fixed here first, then pulled again.
- `ABLE.md` in a trial app gets the real commit once this merges,
  since the branch's own commits won't be on `main`.

## Open questions

None.
