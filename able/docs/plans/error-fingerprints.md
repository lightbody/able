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

A runtime exception leaves the same evidence
whether it happens in the backend or the browser:

- **The trace** shows clearly that there was an error:
  the span it happened in has status ERROR,
  an `exception` event with OpenTelemetry's
  `exception.type`, `exception.message` and `exception.stacktrace`,
  and the error's **fingerprint**.
- **A log line** carries the same:
  type, message, stack trace and fingerprint,
  linked to the trace by its `trace_id`.

The fingerprint groups errors: the same bug gets the same one,
across requests, users and deploys.
Then a health check counts errors by fingerprint,
and finds the issue for one with one GitHub search,
instead of grouping by message and reading open bugs.
A fingerprint whose issue was closed as fixed
is a regression: its issue is reopened, not filed again.

- **The browser** uses Grafana's own fingerprints where it can:
  Frontend Observability computes them.
- **The backend** computes its own, following the same four layers
  Grafana documents, under the **same attribute name**,
  so one name means "fingerprint" everywhere.

How much of this the browser can do is the least certain part,
so the work starts with a live test in Famwich
(see "The live test in Famwich"), and this Plan is updated
with what it shows before any of it is built here.

All of it belongs to the `observability` Module.

## Approach

### The browser: Grafana's fingerprint

- Frontend Observability fingerprints every exception Faro sends,
  in four layers ([Grafana's docs][fp]), so the Errors page
  groups them. We set no fingerprint of our own (`beforeSend` stays as is),
  so Grafana's grouping applies, and it gets better
  if source maps are ever uploaded (see "Not in this PR").
- What the docs don't say is where the fingerprint ends up:
  on the exception's line in Loki (and under which name),
  through an API, or only in the UI.
  The live test finds out (see "The live test in Famwich").

[fp]: https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/frontend-observability/configure/error-fingerprinting/

### One attribute name

- The backend's fingerprint goes in the attribute Grafana uses
  for the browser's, so both are queried by the same name.
  Loki turns an OTLP attribute's dots into underscores
  (`x.y` is stored as `x_y`), so the backend sets
  whatever name ends up the same as the browser's once stored.
- The backend's value also takes the same form as Grafana's
  (length and encoding), if the live test shows one.
- If Grafana's fingerprint isn't on the line at all,
  the backend uses `error.fingerprint` (`error_fingerprint` in Loki),
  next to OpenTelemetry's own `error.type`,
  and browser errors are counted by message, as today.

### The backend: Grafana's layers

`errorFingerprint(err)` in `backend/src/fingerprint.ts`
tries each layer in turn, as Grafana's docs describe them.
Where the docs leave a detail open, the choice is written here,
and in the file.

- **Library frames** are dropped first:
  a frame whose file contains `node_modules/`, starts with `node:`,
  is `native` or `<anonymous>`, or is empty.
  If every frame is a library frame, all of them are kept.
- **Layer 1, given.** An error with a string `fingerprint` property
  uses it as is, like Faro's `pushError(err, { fingerprint })`.
  It's for code that knows its errors are one group
  (every timeout from one upstream, say).
- **Layer 2, the stack.** When the top in-app frame has a real
  function name, the fingerprint is the in-app frames,
  top 10 at most, each as file and function.
  Like Grafana's, it leaves out the message.
  Normalized: no line or column, `dist/` and `src/` the same,
  `.js` and `.ts` the same, and V8's `async ` and `new ` prefixes dropped.
  A real name is anything but empty, `<anonymous>`
  or `Object.<anonymous>`.
- **Layer 3, files and message.** When the top in-app frame
  has no real name but frames have files
  (Fastify handlers are usually inline arrow functions,
  so many route errors land here):
  the in-app files in order, plus the canonical message.
- **Layer 4, type and message.** With no stack:
  the error's type and its canonical message.
- **The canonical message** replaces URLs, UUIDs, numeric ids
  (4 or more digits), timestamps, paths, emails
  and quoted values with placeholders,
  collapses Node's null access errors
  (`Cannot read properties of undefined (reading 'userId')`)
  into one pattern, as Grafana does for the browser's,
  and is cut at 200 characters.
- **The hash** is a small non-cryptographic one with no dependency,
  in Grafana's form if the live test shows it,
  otherwise 12 hex characters.
  It identifies a group; it isn't a secret.
- Nothing user-specific goes in: the canonical message drops ids,
  and only the hash leaves the process.

### The backend: where it's added

Only unexpected errors: the ones `errorHandler` turns into a 500.
An `AppError` (a 404, a 403) is an expected answer, not a bug,
and gets neither, as today it isn't logged as an error.

- **On the span.** A Fastify hook in `backend/src/observability.ts`,
  next to `registerRouteNaming`, on the request's server span:
  `recordException(err)` (the `exception` event, with
  `exception.type`, `exception.message`, `exception.stacktrace`),
  status ERROR, OpenTelemetry's `error.type`,
  and the fingerprint as a span attribute,
  so TraceQL finds every trace of one bug.
  Today none of this is there: the HTTP instrumentation marks a 500
  span as an error, but nothing records the exception.
- **On the log line.** A pino `mixin`, in the same file,
  adds the fingerprint, and the `exception.*` attributes
  under OpenTelemetry's names, to every line at level `error` or above
  that carries an error (`err`).
  `main.ts` registers it with one marked line.
  So every error line has them, wherever it's logged:
  the 500s in `errorHandler`, `boot failed`, and any future `req.log.error`.
- The pino instrumentation ships them as OTLP log attributes,
  which Loki keeps as structured metadata.

### The browser: what's possible

- Faro sends a JS error as an `exception` item,
  which becomes a Loki line (`kind=exception`) with its type,
  message and stack, and the trace and span ids if a span was active.
- Faro's spans cover page loads and `fetch` calls.
  A JS error isn't recorded on any span by default,
  so the trace shows no error unless code records one.
- The live test tries the ways to close that gap:
  recording the exception on the active span, or on a span made for it,
  and whether Grafana's fingerprint can be put on either.

### The health check

- "Errors" counts by fingerprint, one query per service,
  over the window: a few rows, not every line.
  (By message for the browser, if open question 1 goes that way.)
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
  `Fingerprint: <value>` and `Service: backend` (or `frontend`).
  The issue is the record; there's no checked-in file of fingerprints.
- Existing `from-telemetry` issues have none.
  When a check matches one by words, it adds the fingerprint
  in a comment, so the next search finds it.

### The live test in Famwich

Able has no app with real traffic,
so the change is tried first in Famwich (`lightbody/family-hub`),
an app made from Able.
A throwaway draft PR there, never merged, deploys a Preview with:

- **Backend endpoints that throw,** one per case:
  a named function (layer 2), an inline handler (layer 3),
  an error with no stack (layer 4), a given fingerprint (layer 1),
  one helper thrown from by two callers, and a message with an id in it.
  Each needs sign-in, like any route, and exists only on Previews.
- **The backend's first cut:** the fingerprint, and the span and log
  attributes above, so they can be seen on real Previews.
- **A browser page with buttons** that throw the same kinds of error:
  in a click handler, in an anonymous callback,
  an unhandled promise rejection, a failed `fetch`,
  and a call to a backend endpoint that throws,
  so one trace runs from the browser into a failing backend.
  Some buttons also record the exception on a span,
  to see what the browser can do.

You and I poke at the Preview, then look in Grafana at:
the trace (status, `exception` event, fingerprint),
the log line (type, message, stack, fingerprint),
whether and where Grafana puts its fingerprint on the browser's,
and the health check's queries.
What it shows comes back into this Plan:
the attribute name and form, what the browser can do,
and the queries that work. The Famwich PR is closed afterwards.
Bringing the finished change into Famwich for real
is a later "pull latest Able".

## Order of work

1. The live test in Famwich, and this Plan updated from it.
2. Approval of the updated Plan.
3. The backend fingerprint, span and log attributes, and tests, here.
4. The browser part, as far as the live test showed it can go.
5. The skills and docs, with the queries that worked.
6. Change notes, then the Plan is deleted.

## Files

- `backend/src/fingerprint.ts` (new, `observability`):
  `errorFingerprint()`, its layers and the canonical message.
- `backend/test/fingerprint.test.ts` (new, `observability`).
- `backend/src/observability.ts`: the pino mixin and the span hook.
- `backend/src/main.ts` and `backend/src/server.ts`:
  one marked line each, registering them.
- `able/modules/observability/MODULE.md`: the new files.
- `.claude/skills/health-check/SKILL.md`:
  the queries, "Before filing anything", regressions.
- `.claude/skills/issues/SKILL.md`, "From telemetry":
  the body's two lines.
- `.claude/skills/factory/SKILL.md`, "Telemetry sweep":
  reopening a regression (adding `triage`, removing `ready`)
  is the one other thing it does unasked.
- `.claude/skills/observability/SKILL.md`: the fingerprint attribute,
  and how to look up one fingerprint's lines.
- `AGENTS.md`, "Observability": one bullet on fingerprints,
  and one under "Adding telemetry": log errors as `err`
  so they get one.
- `able/modules/observability/CHANGES.md`: the entry.

The frontend's files depend on the live test.

## Verification

- Unit tests for each layer: a given fingerprint wins;
  the same error with different ids, numbers or line numbers
  gets the same value; a different function gets a different one
  in layer 2, a different message shape in layers 3 and 4;
  `src/x.ts` and `dist/x.js` agree;
  library frames are dropped, unless every frame is one.
- A backend test: a route that throws logs the fingerprint
  and the `exception.*` attributes, the same on two requests,
  and its span has the `exception` event, status ERROR and the fingerprint.
  An `AppError` gets none of them.
- `able/check.sh` for the combinations `combinations.mjs` lists
  for `observability`.
- The Famwich Preview, as above, and again once it's built here.
- A GitHub search for a fingerprint in an issue body finds it
  (checked on a test issue, then deleted).

## Not in this PR

- **Source maps.** With them uploaded, Grafana's fingerprints
  for the browser use real function names (its layer 2),
  and its stack traces are readable.
  Faro's Vite plugin uploads them, which needs a new CI Token.
- **Sentry.** It groups errors well, but adds a service.
- **A metric per fingerprint.** It would break the rule that
  metric attributes come from small fixed sets.
- The rest of #64: key metrics, and the factory's review limit.

## Open questions

None yet. The live test will raise some.
