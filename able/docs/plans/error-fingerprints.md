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

- One function, `errorFingerprint()`, in `shared/`,
  so the backend and the browser compute it the same way.
- Its input, joined and hashed:
  1. the error's type (`TypeError`, `error.name`);
  2. its message, normalized: UUIDs, long hex strings,
     numbers, URLs, emails and quoted strings
     become placeholders, whitespace is collapsed,
     and it's cut at 200 characters;
  3. the top **in-app** stack frame: the first frame
     not in `node_modules`, `node:` internals or a browser extension.
- From that frame it keeps the file and function, never the line
  or column, which move with every unrelated edit.
  The file drops what changes between builds:
  `dist/` versus `src/` and `.js` versus `.ts` in the backend,
  and Vite's content hash (`index-a1b2c3.js` → `index.js`) in the browser.
- In the browser, function names are minified and change between
  builds, so there it keeps only the file.
  That makes browser fingerprints coarser: two bugs with the same
  type and message in the same chunk share one.
  Source maps would fix that (see "Not in this PR").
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
12 hex characters from the same function.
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
since their stack frames differ.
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
    and reopen it. See the open question on regressions.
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

- `shared/src/fingerprint.ts` (new, `observability`):
  `errorFingerprint()` and its normalizers.
- `shared/src/fingerprint.test.ts` (new, `observability`).
- `shared/src/index.ts`: one marked export line.
- `backend/src/observability.ts`: the pino mixin.
- `backend/src/main.ts`: one marked line registering it.
- `backend/test/fingerprint.test.ts` (new, `observability`):
  a route that throws logs a 500 line with `error.fingerprint`.
- `frontend/src/telemetry.ts`: the `beforeSend` hook,
  as an exported function so it can be tested.
- `frontend/src/telemetry.test.ts` (new, `observability`).
- `able/modules/observability/MODULE.md`: the new files.
- `.claude/skills/health-check/SKILL.md`:
  the queries, "Before filing anything", regressions.
- `.claude/skills/issues/SKILL.md`, "From telemetry":
  the body's two lines.
- `.claude/skills/factory/SKILL.md`, "Telemetry sweep":
  reopening a regression is the one other thing it does unasked.
- `.claude/skills/observability/SKILL.md`: the two fields,
  and how to look up one fingerprint's lines.
- `AGENTS.md`, "Observability": one bullet on fingerprints,
  and one under "Adding telemetry": log errors as `err`
  so they get one.
- `able/modules/observability/CHANGES.md`: the entry.

## Verification

- `shared` unit tests: the same error with different ids,
  numbers or line numbers gets the same fingerprint;
  a different type, message shape or function gets a different one;
  `src/x.ts` and `dist/x.js` agree;
  Vite's chunk hashes are ignored;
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

- **Source maps.** Uploading them to Frontend Observability
  would give browser fingerprints real function names.
  It needs a Grafana API key in CI: a new CI Token.
- **Grafana's own fingerprint.** Its four-layer grouping is
  good, but nothing documents a way to query it with LogQL.
- **Sentry.** It groups errors well, but adds a service.
- **A metric per fingerprint.** It would break the rule that
  metric attributes come from small fixed sets.
- The rest of #64: key metrics, and the factory's review limit.

## Open questions

2. The stack frame: file and function, no line (recommended),
   or file only everywhere, or include the line?
3. A regression found by the factory's sweep:
   reopen the issue and add `triage` (recommended),
   or only comment and let the owner reopen it?
   Reopening an issue that still has `ready`
   would put it back in front of Build,
   so the sweep also removes `ready` when it reopens one.
