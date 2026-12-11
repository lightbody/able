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
  a span with status ERROR,
  an `exception` event with OpenTelemetry's
  `exception.type`, `exception.message` and `exception.stacktrace`,
  and the error's **fingerprint** in `error.fingerprint`.
- **A log line** carries the same:
  type, message, stack trace and fingerprint,
  linked to the trace by its `trace_id`.
- **The stack trace is readable** on both sides:
  original files, function names and lines, never minified code.

The fingerprint groups errors: the same bug gets the same one,
across requests, users, browsers and deploys.
Then a health check counts errors by fingerprint,
and finds the issue for one with one GitHub search,
instead of grouping by message and reading open bugs.
A fingerprint whose issue was closed as fixed
is a regression: its issue is reopened, not filed again.

**One algorithm, set once.** Both sides compute the fingerprint
with the same code, from the same inputs: the in-app frames'
original file and function. Changing it later would make every
app's health check see its known bugs as new ones,
so its inputs are fixed by tests (see "Verification").

- **The backend** reads its frames from Node's own stack.
- **The browser's** frames are minified, so a small proxy
  in front of Grafana maps them back to the original
  with an index built from the source maps at build time,
  then computes the fingerprint and rewrites the stack
  before Grafana stores it.
  The source maps themselves are never served, and never leave CI.

All of it belongs to the `observability` Module.
The live test in Famwich came first, and showed what Grafana
does and doesn't give us (see "What the live test showed").

## Approach

### What the live test showed

From the throwaway Famwich PR (lightbody/family-hub#72):

- Grafana's own fingerprint for browser errors
  isn't on the Loki line, and gcx has no API for it,
  so it can't be used to count or search. The browser needs ours.
- A Faro exception's `context` lands on its Loki line
  as `context_<key>`; the backend's OTLP attributes
  land as structured metadata, dots turned to underscores.
- On the backend, Fastify's `onError` runs after the reply,
  when the request's span has ended,
  so the span work has to happen in `errorHandler`.
- The backend's fingerprint held steady across requests,
  users and ids; two callers of one helper got two fingerprints.
- A fingerprint from the minified browser stack
  would depend on the minifier and the browser
  (Rollup renames duplicates to `handleSave$1`;
  Chromium prints `a.redeem`, Firefox and Safari `redeem`).
  That's what the index fixes.

### The fingerprint

`errorFingerprint(frames, type, message)`
in the `@myapp/fingerprint` package (see "Where the code lives").
Each side turns its stack into frames of `{ file, fn }`,
then calls it. It tries Grafana's four layers in turn
([Grafana's docs][fp]), with these details settled here,
and in the code:

- **Library frames** are dropped first:
  files under `node_modules/`, Node's `node:` files,
  `native`, `<anonymous>`, empty, and in the browser
  anything not from the app's own origin (extensions, other scripts).
  If every frame is a library frame, all of them are kept.
- **Layer 1, given.** An error with a string `fingerprint` property
  uses it as is (Faro's `pushError(err, { fingerprint })` works too).
  It's for code that knows its errors are one group.
- **Layer 2, the stack.** When the top in-app frame
  has a real function name: the in-app frames, top 10 at most,
  each as file and function. It leaves out the message.
- **Layer 3, files and message.** When the top in-app frame
  has no name (an inline handler or callback):
  the in-app files in order, plus the canonical message.
- **Layer 4, type and message.** With no in-app frames at all:
  the type and the canonical message.
- **Unmapped** (browser only): a frame from the app's own chunks
  the proxy can't map (its index is missing). Layer 4's inputs,
  marked `unmapped`, so a mapping gap shows as one, and never
  poses as a new bug in a stack-based group.
- **Files** are repo-relative, without extension,
  `dist/` read as `src/` (`backend/src/routes/items`).
- **Function names**: V8's `async ` and `new ` prefixes and
  `[as x]` suffixes dropped. A real name is anything but empty,
  `<anonymous>` or `Object.<anonymous>`.
  In the browser, names come from the index, so they're the
  source's names (`WishlistStore.redeem`) in every browser.
- **The canonical message** replaces URLs, UUIDs, emails,
  timestamps, paths, quoted values, hex of 8 or more
  and numbers of 4 or more digits with placeholders,
  drops a leading `Uncaught `, collapses null access errors
  (V8's `Cannot read properties of undefined (reading 'x')`
  and Safari's `undefined is not an object (evaluating 'a.x')`)
  into one pattern, and is cut at 200 characters.
- **The hash** is FNV-1a 64-bit, as 16 hex characters:
  synchronous (pino's mixin can't wait), no dependency,
  and the same in Node and in Cloudflare's runtime.
  It identifies a group; it isn't a secret.
- Nothing user-specific goes in: the message's ids are replaced,
  and only the hash leaves the process.

[fp]: https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/frontend-observability/configure/error-fingerprinting/

### Where the code lives

- `observability/fingerprint/`, a new npm workspace package,
  `@myapp/fingerprint`: the algorithm, with no dependencies.
  The backend uses it (built like `shared/`),
  and so does the proxy (Cloudflare bundles it).
  Not in `shared/`: that belongs to the `backend` Module,
  and the proxy works with no backend at all.
- `observability/sourcemaps/build-index.mjs`:
  the CI script that builds the index.

### The backend

Only unexpected errors: the ones `errorHandler` turns into a 500.
An `AppError` (a 404, a 403) is an expected answer, not a bug,
and gets none of this.

- **On the span.** `recordServerError(err)`
  in `backend/src/observability.ts`, called from `errorHandler`
  before it replies: the `exception` event
  (with `exception.type`, `.message`, `.stacktrace`
  and `error.fingerprint`), status ERROR,
  and `error.fingerprint` on the span, so TraceQL finds
  every trace of one bug.
- **On the log line.** A pino `mixin`, in the same file,
  adds `error.fingerprint` and `error.fingerprint.layer`
  to every line at level `error` or above that carries an `err`.
  `main.ts` registers it with one marked line.
  The pino instrumentation already sends `err` as
  `exception.type`, `.message` and `.stacktrace`.
- **TypeScript lines.** The backend runs with
  `--enable-source-maps` (and `tsc` writes maps),
  so its stacks name `src/*.ts` lines, as the browser's will.
  The cost is only when a stack is printed.

### The browser: the index

Built in CI by `build-index.mjs`, right after `vite build`.

- Vite builds with `sourcemap: "hidden"`:
  maps are written, but the bundle doesn't point to them.
- For each chunk, the script reads its map and the original
  sources inside it, parses each source with TypeScript's parser,
  and writes rows of
  `[bundle line, bundle column, file, function, original line]`:
  a new row wherever the file, enclosing function or line changes.
  Library code collapses to one row per package.
  Function names come from the source:
  `function f`, `Class.method`, `const f = () =>`;
  an unnamed function is `<anonymous>`, shown in the stack
  with the name around it (`TaskSheet › <anonymous>`),
  but not a real name for layer 2.
- No source text, no columns. On Famwich's largest chunk,
  an 861 kB map gave a 39 kB index (10 kB gzipped),
  which parses in under half a millisecond.
- Then the maps are deleted from `dist/`, and the build fails
  if any `.map` is left, so they can't be deployed.
- The indexes are uploaded **before** the deploy goes live,
  so the new chunks' first errors can be mapped.

### The browser: where the indexes are kept

- A Cloudflare R2 bucket for telemetry, `<app handle>-telemetry`,
  made once at setup (the Module's `SETUP.md`).
- Keyed by chunk file name, which Vite names by content hash:
  `production/assets/Today-D5WAMLP_.js.json`,
  and `preview/…` for every Preview.
- Every deploy uploads all of its indexes again,
  even unchanged ones, so a chunk still served is never
  older than the retention.
- A lifecycle rule on the bucket deletes old objects:
  Production after 90 days, Previews after 14.
  No delete job, no delete permission:
  a closed PR's indexes simply age out.
- An open tab on an old deploy still names its old chunks,
  whose indexes are still there, so its errors keep
  the fingerprint they had.

### The browser: the proxy

A Cloudflare Pages Function in the frontend's own project,
`frontend/functions/telemetry/collect.ts`,
at `/telemetry/collect` on the frontend's own origin.
Not on Fly: it works with no backend,
costs nothing on the Workers Free plan,
and keeps browser telemetry independent of the backend.

- **Only exceptions go through it.**
  Faro's other items (page loads, Web Vitals, logs, traces)
  go straight to Grafana as today. A small Faro transport in
  `frontend/src/telemetry.ts` sends exception items
  to `/telemetry/collect`, and the rest to the collector.
- **For each exception**, it:
  1. reads Faro's structured frames (file URL, line, column),
  2. loads the index for each frame's chunk from R2
     (cached in memory between requests),
  3. maps each frame to file, function and line,
  4. computes the fingerprint,
  5. replaces the frames with the mapped ones,
     keeping the raw stack in `context.raw_stack`,
  6. adds `context.error_fingerprint`
     and `context.error_fingerprint_layer`,
  7. adds an OTLP span to the payload's traces:
     status ERROR, the `exception` event (OpenTelemetry's names,
     the mapped stack, `error.fingerprint`) and `error.fingerprint`,
     with the exception's trace and span as its parent
     when Faro sent them, so it joins that trace,
  8. forwards the payload to the collector URL,
     with the browser's `User-Agent`.
- **It fails open.** If anything goes wrong in steps 1–7,
  it forwards the payload unchanged, fingerprinted on the
  `unmapped` layer where it can be, so a bug in the proxy
  loses nothing.
- **Within the Free plan's limits.** 10 ms of CPU a request:
  mapping a stack costs microseconds and parsing an index
  well under a millisecond (measured above).
  100,000 requests a day, shared by the account's Workers:
  only exception batches count. `_routes.json` limits the Function
  to `/telemetry/*`, so the site's pages and assets never invoke it.
- **Against abuse:** POST only; `Origin` must be the frontend's own;
  a 64 kB body limit; only the shape Faro sends;
  and it forwards only to the one configured collector,
  never to a URL from the request.
  The collector URL is as public today, so a flood costs
  no more than it can now; on the Free plan the worst case
  is that exception reports stop until the next day,
  with no bill. Cloudflare's rate limiting can come later if needed.
- **Config:** the collector URL and the environment
  (`production` or `preview`) are the Function's variables,
  and the R2 bucket its binding, in `frontend/wrangler.toml`,
  which `frontend.yml` fills from `deploy.env`.
- **In Development** (`npm run dev`) nothing changes:
  Faro is off without its URL, so neither the Function
  nor the index is involved.

### Grafana's own source maps

So Grafana's Frontend Observability pages show good data too,
not only the lines the skills read:

- The same build uploads its source maps to Grafana,
  with Faro's bundler plugin (or its CLI),
  which tags the bundle so Grafana knows which upload
  a frame belongs to.
- That gives Grafana the app's source, which is accepted:
  browser code is public in any case, only minified.
- It needs a new CI Token, `GRAFANA_SOURCEMAP_TOKEN`,
  a Grafana Cloud access policy token with only
  the source map scopes. The Claude Code Tokens don't change.
- The proxy already rewrites exception frames before Grafana
  stores them, so the upload matters where the proxy didn't
  (an `unmapped` error), and for anything Grafana shows
  from the source itself. The live test checks how Grafana
  treats frames the proxy has already mapped.
- Previews upload too, so a Preview's pages look right.
  How their maps are removed when the PR closes
  (Grafana's API, or its own retention) is settled in the live test.

### One attribute name

- The span attribute is `error.fingerprint` on both sides,
  on the span and on its `exception` event.
- On log lines, Loki stores the backend's as `error_fingerprint`.
  The browser's goes through Faro's `context`,
  which Loki prefixes, so it's `context_error_fingerprint`.
  That prefix is the one difference, and the health check
  queries each service by its own name.
- `error.fingerprint.layer` (`given`, `stack`, `files`, `type`,
  `unmapped`) goes alongside, the same way.

### The health check

- "Errors" counts by fingerprint, one query per service,
  over the window: a few rows, not every line.
- For each fingerprint worth reporting,
  one `logs query` with `limit 1` gets a sample line:
  its message, stack, route and `service.version`.
- Lines without a fingerprint (deploys from before this PR)
  are counted in one more row, grouped by message as today,
  so nothing is missed while old deploys age out.
- A rising `unmapped` count is reported on its own:
  it means indexes are missing (a failed upload, say).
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

### The live test in Famwich, round 3

The proxy and the index are new, so Famwich's throwaway PR
(lightbody/family-hub#72) gets them before anything is built here:
the index step in its frontend build, an R2 bucket,
the Function, and the transport.
You click the lab page's buttons in Chrome on a computer
and in Safari on a phone, and we check in Grafana that:

- the same error gets **the same fingerprint in both browsers**,
  and two `handleSave`s in two files get two;
- the stored stack shows original files, functions and lines;
- the proxy's span joins the trace, with status ERROR,
  the `exception` event and `error.fingerprint`;
- an error from a deploy before the latest
  (a tab left open across a push) still maps;
- deleting one index gives `unmapped`, not a broken report;
- what forwarding costs: whether Grafana's per-session view
  and location still look right for proxied exceptions.

What it shows comes back into this Plan.
The Famwich PR is closed afterwards.
Bringing the finished change into Famwich for real
is a later "pull latest Able".

## Order of work

1. Approval of this Plan.
2. Round 3 of the live test in Famwich, and this Plan updated from it.
3. `@myapp/fingerprint`, with its tests.
4. The backend: span, log line, source maps, tests.
5. The browser: the index script, the Function, the transport,
   the bucket's setup, and `frontend.yml`.
6. The skills and docs, with the queries that worked.
7. Change notes, then the Plan is deleted.

## Files

- `observability/fingerprint/` (new): the package,
  `package.json`, `src/index.ts`, and its tests.
- `observability/sourcemaps/build-index.mjs` (new),
  and its test with a small fixture bundle.
- `package.json`: the new workspace, marked `observability`.
- `backend/src/observability.ts`: `recordServerError`
  and the pino mixin.
- `backend/src/errors.ts`, `backend/src/main.ts`:
  one marked line each.
- `backend/package.json`, `backend/tsconfig.json`:
  `--enable-source-maps`, source maps, the package.
- `frontend/functions/telemetry/collect.ts` (new), its tests,
  `frontend/functions/_routes.json` (new)
  and `frontend/wrangler.toml` (new).
- `frontend/src/telemetry.ts`: the exception transport.
- `frontend/vite.config.ts`: `sourcemap: "hidden"`
  and Faro's source map plugin, marked `observability`.
- `.github/workflows/frontend.yml`: build, index,
  check no maps are left, upload, then deploy.
- `.github/deploy.env`: `TELEMETRY_BUCKET`.
- `SECRETS.md`, `PLAYBOOK.md`: the R2 upload credential
  (open question 1) and `GRAFANA_SOURCEMAP_TOKEN`.
- `able/modules/observability/MODULE.md`, `SETUP.md`:
  the new files, the bucket and its lifecycle rule.
- `.claude/skills/health-check/SKILL.md`:
  the queries, "Before filing anything", regressions, `unmapped`.
- `.claude/skills/issues/SKILL.md`, "From telemetry":
  the body's two lines.
- `.claude/skills/factory/SKILL.md`, "Telemetry sweep":
  reopening a regression (adding `triage`, removing `ready`)
  is the one other thing it does unasked.
- `.claude/skills/observability/SKILL.md`:
  the fingerprint attributes, and one fingerprint's lines.
- `AGENTS.md`, "Observability": fingerprints and the proxy;
  under "Adding telemetry": log errors as `err`.
- `able/modules/observability/CHANGES.md`: the entry.

## Verification

- **Golden values.** A fixed list of stacks and messages,
  each with its expected fingerprint, written once.
  Any change to the algorithm fails it.
  That's what keeps fingerprints the same across Able updates.
- Unit tests for each layer: a given fingerprint wins;
  the same error with other ids, numbers or line numbers
  gets the same value; another function another value;
  `src/x.ts` and `dist/x.js` agree;
  library frames are dropped, unless every frame is one;
  V8's and Safari's null access messages agree.
- The index: on a fixture bundle with two `handleSave`s
  and a class method, each minified frame maps to
  its original file, function and line.
- The Function: a Chromium and a Safari stack of one error
  give one fingerprint; the span and context are added;
  a missing index gives `unmapped`; a broken payload
  is forwarded unchanged; a wrong `Origin`
  or an oversized body is refused.
- A backend test: a route that throws logs the fingerprint
  and the `exception.*` attributes, the same on two requests,
  and its span has the `exception` event, status ERROR
  and the fingerprint. An `AppError` gets none.
- `frontend.yml` fails a build that leaves a `.map` in `dist/`.
- `able/check.sh` for the combinations `combinations.mjs` lists
  for `observability`, including `observability` without `backend`.
- The Famwich Preview, as above, and again once it's built here.
- A GitHub search for a fingerprint in an issue body finds it
  (checked on a test issue, then deleted).

## Not in this PR

- **The `storage` Module** (#46): user uploads, through the backend.
  This PR's bucket is the `observability` Module's own,
  for telemetry only. When #46 is built, it unifies
  the two approaches and their code, if there's anything to share
  (noted on #46).
- **Full source maps in R2,** for debugging Production in devtools.
  Nothing here needs them.
- **Sentry.** It groups errors well, but adds a service.
- **A metric per fingerprint.** It would break the rule that
  metric attributes come from small fixed sets.
- The rest of #64: key metrics, and the factory's review limit.

## Open questions

1. **How CI uploads the indexes.**
   A bucket-scoped R2 token works only through R2's S3 API,
   not the Cloudflare API that `wrangler` and the existing
   `CLOUDFLARE_API_TOKEN` use. So:
   recommended, a separate R2 token with Object Read & Write
   on this one bucket: its Access Key ID (not secret) in
   `deploy.env`, its Secret Access Key as one new CI secret,
   `R2_UPLOAD_SECRET`, uploading with the S3 API.
   Or: `Workers R2 Storage` → `Edit` added to
   `CLOUDFLARE_API_TOKEN`: no new secret,
   but every bucket in the account.
