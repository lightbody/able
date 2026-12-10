# Plan: Error fingerprints

Status: draft, awaiting approval
Spec: none (Able's own work gets a Plan, not a Spec)
Issue: #64, "health-check: not re-filing the same error, cheaply"

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Every error the app logs, in the backend or the browser,
carries a short **fingerprint**: the same bug gets the same one,
across requests, users and deploys.
Then a health check counts errors by fingerprint in one query,
and finds the issue for one with one GitHub search,
instead of grouping by message and reading open bugs.
A fingerprint whose issue was closed as fixed
is a regression: its issue is reopened, not filed again.

All of it belongs to the `observability` Module.

## Approach

### The fingerprint

- Two small functions, `errorFingerprint()`,
  one in the backend and one in the browser,
  with the same message normalization and the same hash.
  Not one function in `shared/`: `shared/` belongs to the
  `backend` Module, and an app with `observability`
  but no backend still needs the browser's.
  The two never have to agree on a value,
  since a backend error and a browser error are never the same bug,
  so each is tested on its own.
- Its input, joined and hashed:
  1. the error's type (`TypeError`, `error.name`);
  2. its message, normalized: UUIDs, long hex strings,
     numbers of 4 or more digits, URLs, emails and quoted strings
     become placeholders, whitespace is collapsed,
     and it's cut at 200 characters.
     Shorter numbers stay, so React's minified errors
     (`Minified React error #418`) and HTTP statuses stay apart;
  3. in the backend, the top **in-app** stack frame:
     the first frame not in `node_modules` or `node:` internals.
- From that frame it keeps the file and function, never the line
  or column, which move with every unrelated edit.
  The file drops what changes between builds:
  `dist/` versus `src/`, and `.js` versus `.ts`.

### The browser's build

- The production build is minified, and Vite bundles the app
  and its libraries into one `assets/index-<hash>.js`.
  So the browser can't tell in-app frames from library frames,
  its function names change on every build,
  and the file name says nothing (once its hash is removed).
- So a browser fingerprint is the error's type and its normalized
  message only. It's stable across deploys,
  but coarser: the same generic message
  (`Cannot read properties of undefined (reading 'map')`)
  from two places is one fingerprint, and one issue.
  The issue's sample stack trace is what tells them apart.
- That stack trace is minified. Reading it needs the build's
  source maps, which no step keeps today.
  That's a separate change (see "Not in this PR").
- Previews and Production run the same kind of build,
  and Development sends no telemetry, so there's no other case.
- The hash is 12 hex characters of a small non-cryptographic hash
  (cyrb53), with no dependency, and synchronous in both places.
  It identifies a group; it isn't a secret or a security boundary.
- Nothing user-specific goes in: the normalization strips ids,
  and the hash is all that's sent with the error.

### The backend

- A pino `mixin`, in `backend/src/observability.ts`,
  adds `error.fingerprint` to every line at level `error` or above
  that carries an error (`err`).
  `main.ts` registers it with one marked line.
- So every error line has it, wherever it's logged:
  the 500s in `errorHandler`, `boot failed`, and any future `req.log.error`.
- The pino instrumentation ships it as an OTLP log attribute,
  which Loki stores as structured metadata `error_fingerprint`.

### The browser

- Faro's `beforeSend` sets our fingerprint on each exception
  in two places:
  - `payload.fingerprint`: Grafana's Frontend Observability
    uses a fingerprint it's given in place of computing its own,
    so its Errors page groups exactly as the health check does.
  - `payload.context.fingerprint`: Faro sends an exception's context
    as `context_<key>` fields in its Loki line,
    so LogQL can group by `context_fingerprint`.
    Grafana's own fingerprint isn't documented as queryable,
    which is why we don't just use it.
- Faro itself (the SDK) never makes a fingerprint:
  Grafana computes one on its side, only for errors that arrive without one.
  With ours on every exception, that never happens.
- Grafana's free tier covers this: it's Faro's normal exception data.

### The same value, two field names

The value is the same kind of thing on both sides:
12 hex characters, made the same way.
The field it travels in differs, because each pipeline names it its own way:

| | Backend | Browser |
|---|---|---|
| Set by | the pino mixin | Faro's `beforeSend` |
| Sent as | OTLP log attribute `error.fingerprint` | exception context `fingerprint` |
| In Loki | structured metadata `error_fingerprint` | logfmt field `context_fingerprint` |
| Grouped by | `sum by (error_fingerprint)` | `\| logfmt \| sum by (context_fingerprint)` |
| In Grafana's UI | Logs, by that field | Frontend Observability's Errors page, too |

So the health check runs two queries, one per service:

```
sum by (error_fingerprint) (count_over_time(
  {service_name="myapp-backend", deployment_environment_name="myapp"}
  | error_fingerprint != "" [24h]))

sum by (context_fingerprint) (count_over_time(
  {service_name="myapp-frontend", deployment_environment_name="myapp"}
  | logfmt | kind="exception" [24h]))
```

Each returns a few rows: a fingerprint and its count.
From there on, the name of the field doesn't matter:
the issue holds the value and its service,
and the GitHub search is on the value.
The backend and browser can't share a fingerprint by accident,
since only the backend's includes a stack frame.
The field names are confirmed on the Preview before the skill
is written (see "Verification").

### The health check

- "Errors" becomes one query per service,
  `sum by (error_fingerprint)` for the backend
  and `sum by (context_fingerprint)` for the browser,
  over the window. A few rows, not every line.
- For each fingerprint worth reporting,
  one `logs query` with `limit 1` gets a sample line:
  its message, route and `service.version`.
- Lines without a fingerprint (deploys from before this PR)
  are counted in one more row, grouped by message as today,
  so nothing is missed while old deploys age out.
- "Before filing anything" searches by fingerprint first:
  `repo:<owner>/<repo> is:issue label:from-telemetry "<fingerprint>"`,
  open or closed, with no 30-day limit.
  - **Open:** mention it in the report, with the new counts.
    No comment.
  - **Closed as completed:** a regression.
    Comment on it (counts, window, the deploy it came back in)
    and reopen it, with `triage` added.
    If it still has `ready`, it loses it,
    so Build doesn't pick it up before the owner has looked.
    The factory's sweep does this unasked;
    run by hand, it's proposed in chat first.
  - **Closed as not planned or duplicate:** mention it, leave it closed.
  - **None:** a new problem, filed as today.
- The window stays as it is: since the last check,
  with overlap, or 24 hours.
  Fingerprints make the overlap harmless,
  since a repeated error matches its own issue.

### The issue

- A `from-telemetry` issue's body gains two lines,
  the issues skill's "From telemetry" says how:
  `Fingerprint: <12 hex>` and `Service: backend` (or `frontend`).
  The issue is the record; there's no checked-in file of fingerprints.
- Existing `from-telemetry` issues have none.
  When a check matches one by words, it adds the fingerprint
  in a comment, so the next search finds it.

## Files

- `backend/src/fingerprint.ts` and `frontend/src/fingerprint.ts`
  (new, `observability`): each side's `errorFingerprint()`.
- `backend/test/fingerprint.test.ts` and
  `frontend/src/fingerprint.test.ts` (new, `observability`):
  the normalization cases, the same table in both.
- `backend/src/observability.ts`: the pino mixin.
- `backend/src/main.ts`: one marked line registering it.
- `backend/test/fingerprint.test.ts` also checks
  that a route that throws logs a 500 line with `error.fingerprint`.
- `frontend/src/telemetry.ts`: the `beforeSend` hook,
  as an exported function so it can be tested.
- `frontend/src/telemetry.test.ts` (new, `observability`).
- `able/modules/observability/MODULE.md`: the new files.
- `.claude/skills/health-check/SKILL.md`:
  the queries, "Before filing anything", regressions.
- `.claude/skills/issues/SKILL.md`, "From telemetry":
  the body's two lines.
- `.claude/skills/factory/SKILL.md`, "Telemetry sweep":
  reopening a regression (adding `triage`, removing `ready`)
  is the one other thing it does unasked.
- `.claude/skills/observability/SKILL.md`: the two fields,
  and how to look up one fingerprint's lines.
- `AGENTS.md`, "Observability": one bullet on fingerprints,
  and one under "Adding telemetry": log errors as `err`
  so they get one.
- `able/modules/observability/CHANGES.md`: the entry.

## Verification

- Unit tests on both sides: the same error with different ids,
  numbers or line numbers gets the same fingerprint;
  a different type, message shape or function gets a different one;
  `src/x.ts` and `dist/x.js` agree;
  node_modules frames are skipped.
- A backend test: a route that throws logs `error.fingerprint`,
  the same on two requests.
- A frontend test: `beforeSend` sets both fields on an exception,
  and leaves other items alone.
- `able/check.sh` for the combinations `combinations.mjs` lists
  for `observability`, including the browser alone (no `backend`).
- On this PR's Preview, by hand, with a throwaway error route
  removed before the PR is ready:
  the backend's line in Loki has `error_fingerprint`,
  a browser exception has `context_fingerprint`,
  and both `sum by` queries return one row each.
  Frontend Observability's Errors page groups by our fingerprint.
- A GitHub search for a 12-hex string in an issue body finds it
  (checked on a test issue in this repo, then deleted).

## Not in this PR

- **Source maps.** They'd make a browser error's stack trace
  readable, for whoever fixes it. They wouldn't change the
  fingerprint, which the browser computes without them.
  See the open question on them.
- **Grafana's own fingerprint.** Its four-layer grouping is
  good, but nothing documents a way to query it with LogQL.
- **Sentry.** It groups errors well, but adds a service.
- **A metric per fingerprint.** It would break the rule that
  metric attributes come from small fixed sets.
- The rest of #64: key metrics, and the factory's review limit.

## Open questions

1. Source maps, in a later PR. Keep each build's source maps
   as a GitHub Actions artifact (`build.sourcemap: "hidden"`,
   uploaded by `frontend.yml`, kept 90 days, never deployed),
   so the agent maps a stack trace with the commit in
   `service.version` (recommended: no new token or service).
   Or upload them to Frontend Observability with Faro's Vite plugin,
   so Grafana's UI shows real frames, which needs a new CI Token.
   Or rebuild the commit with source maps when one's needed,
   which needs nothing kept, but only works if the rebuild
   is byte-for-byte the same.
