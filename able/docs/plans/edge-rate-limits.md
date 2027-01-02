# Plan: rate limits at the edge, by route

Status: draft, awaiting approval
Issue: #163 (the last of three PRs: #164 and #165 came first)

No code is written until this Plan is approved,
by an approving review or a comment saying so.
It's deleted in the last commit before the PR is ready for review.

## Goal

- Cloudflare turns away API requests over a limit before they reach Fly.io.
  Live data still goes straight from Neon to the browser.
- Different routes get different limits, set in one short list.
- A new route gets a sensible limit without anyone doing anything.
- Someone who reaches a limit sees a clear message, and the app recovers.
- Nothing new to set up: no account, token or dashboard step.

Today the backend has one limit for every route, 300 a minute,
and the page treats a 429 like any other failure.

## The limits

Each is per minute.

| Limit | For | Number | Counted by |
|---|---|---|---|
| `standard` | reads, and renewing live queries | 300 | user |
| `write` | every other POST, PUT, PATCH and DELETE | 120 | user |
| `costly` | routes the app lists: AI calls, exports, email | 10 | user |
| Address ceiling | everything under `/api` together | 1,500 | IP address |
| Telemetry | the browser's error reports | 120 | IP address |

- The first three are counted apart, so a burst of writes
  never blocks reading.
- A request with no sign-in counts by IP address in its own limit.
- The ceiling is high because an office can share one address.
  It's there for floods, and for made-up sign-in tokens.
- An IPv6 address counts by its /64 network,
  since one person usually has a whole one.

### Choosing a route's limit

The method decides, so most routes need nothing.
The exceptions are one list, `shared/src/rate-limits.ts`:

```ts
export const ROUTE_LIMITS = [
  { method: "POST", path: "/live/:view", limit: "standard" },
  // { method: "POST", path: "/export", limit: "costly" },
];
```

- The Worker and the backend both read it, so they can't disagree.
- A test fails if a line matches no route, which catches typos.
- `costly` is counted for each route. The others are shared.
- An app adds a limit of its own by adding one line to the table of limits.

## Approach

### Two places check, for different reasons

| | The Worker | The backend |
|---|---|---|
| Stops | floods of API calls, before they reach Fly.io | one user going over, exactly |
| Knows the user by | a hash of their sign-in token | their verified user id |
| Counts | in each Cloudflare location, approximately | on each machine, exactly |

- The Worker uses Cloudflare's own rate limiter for Workers.
  It keeps counts nearby, so a check adds almost no delay.
- The Worker doesn't check whether a token is genuine.
  A hash of the whole token means nobody can use up
  another person's limit by claiming to be them.
- Someone sending a new made-up token each time gets a new count
  each time, so the address ceiling is what stops them.
  The backend also counts those by IP address, as today.
- If Cloudflare's limiter fails, requests go through,
  and the backend still counts them.
- The Worker refuses with the same answer as the backend:
  429, `{ "error": "rate_limited" }` and `Retry-After`.
  Cloudflare doesn't say when a count resets,
  so the Worker's `Retry-After` is always the full 60 seconds.

### Setup

- `config.ts` writes the limiters into the Worker's config on each deploy.
- Each limiter needs a number that's unique in the Cloudflare account.
  It's worked out from the App Handle, the limit's name
  and the pull request, so apps and Previews never share counts.

### In the page

- One function, `apiFetch()` in `frontend/src/api.ts`,
  replaces the separate `fetch` calls, so every feature gets this.
- Reads and live query renewals wait as long as `Retry-After` says,
  plus a random second or two, then try again, up to three times.
- A write isn't sent again by itself. What the person typed stays.
- Either way a short message says what's happening:
  "You're going a bit fast. Try again in 20 seconds."
  Screen readers announce it, and it goes away by itself.

### Seeing it

- The backend's count of refused requests stays as it is, by route.
- A browser refused by either one sends an event to Grafana,
  with the limit's name and no user id or address.
- Someone refused who isn't using a browser
  shows only in Cloudflare's own request charts.

## What this doesn't stop

- **Using up the free plan.** A request the Worker refuses still counts
  towards the account's 100,000 a day, shared by all its Workers.
  Past that, the API fails until midnight UTC.
  The paid plan ($5 a month) ends that risk, and a firewall rule
  lowers it (question 2).
- **An attack from many places at once.**
  Each address and each Cloudflare location counts apart.
  Cloudflare's own protection against such attacks is always on.
- **Opening many live connections to Neon.**
  The browser's WebSocket goes straight to Neon, as now.
  What's limited is asking the backend for a sealed query,
  which every view needs again at least once a minute.
  Within that minute, someone signed in could open
  the same sealed query many times, and only Neon's own limits apply.
- **Exact quotas**, such as 50 exports a day.
  Those need counts that are stored.

## Files

- `shared/src/rate-limits.ts` (new, `backend`): the limits and the list.
- `frontend/worker/rate-limit.ts` (new, core): the check, for any path.
- `frontend/worker/api.ts`, `telemetry.ts`, `routes.ts`, `config.ts`:
  use it, and write the limiters' config.
- `backend/src/rate-limit.ts`: takes each route's limit from the list.
  A route's own `rateLimit` setting still works, in the backend alone.
- `frontend/src/api.ts`, and a small message component;
  `Hello.tsx`, `Greetings.tsx` and `realtime.tsx` use them.
- `AGENTS.md` ("Rate limits"), the `review` skill's checks,
  and change notes, which tell a live app to look for costly routes.

## Verification

- **Unit tests:** each method and listed route gets its limit;
  counts are apart; a changed token doesn't escape the ceiling;
  forged address headers change nothing; a failing limiter lets
  requests through; the page waits, retries and keeps a draft.
- **In Cloudflare's own runtime, here and in CI:**
  a request over the limit never reaches the backend.
- **On a real app's Preview, before this merges:**
  that the limiter works on the free plan, which Cloudflare's docs
  don't say either way; that the narrow CI Token can deploy it;
  that a Preview counts apart from Production;
  and how far past a limit a burst gets.
- `able/check.sh` for the Module combinations it touches.

## Open questions

1. **Are these the right numbers?**
   I recommend them as they are. 120 writes a minute is two a second
   for a whole minute, which a person rarely reaches,
   but an app that saves on every keystroke could.
   The other option is 60, which I suggested earlier: it's stricter,
   and more likely to catch normal use.
2. **Should the docs suggest a Cloudflare firewall rule as well?**
   I recommend an optional note, and not a setup step.
   Cloudflare's free plan has one such rule for each domain.
   It should stop a flood before the Worker runs, so before it counts
   towards the 100,000. Cloudflare's docs imply that without saying so.
   It can't cover `workers.dev` addresses as far as I can tell,
   and every app on the domain would share it.
   The other options are a setup step, or leaving it out.
