# Changes to `postgres`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2027-01-02: Live queries and the form cope with the rate limits

Part of the `backend` Module's limits by route (its note of the same
day). Renewing a live query counts as a read, and waits and tries again
when it's refused. The greetings form keeps the draft when a write is.

- **Why:** several views and tabs renew at least once a minute each, and
  shouldn't use up the lower limit on writes.
- **Touches:** `frontend/src/realtime.tsx`, `frontend/src/Greetings.tsx`,
  and the `/live/:view` line in `shared/src/rate-limits.ts`.
- **Needs from you:** nothing.

## 2027-01-01: Neon Realtime allows the Cloudflare Worker's address

Part of the core's move to one Cloudflare Worker (`able/CHANGES.md`, same
day). The browser still connects straight to Neon for live queries.

- **Why:** Neon Realtime accepts Production only from the addresses it was
  given. Previews accept any, as before.
- **Touches:** nothing in the app's code.
- **Needs from you:** nothing. Before the merge, your agent runs
  `neon realtime enable` on the default branch with `--allowed-origin`
  twice: once for the address the app has now, and once for
  `https://<App Handle>.<account>.workers.dev`. Each run replaces the
  list. After the move, it runs it again with `PROD_FRONTEND_ORIGIN` alone.

## 2026-12-21: The greetings example sends an analytics event

With `analytics`, posting a greeting sends `greeting_posted` once the
write succeeds, and `docs/specs/greetings.md` has an "Analytics" section
planning it: the example of how a feature plans and sends its events
(`analytics`'s note of the same day).

- **Why:** shows the `analytics` skill's conventions on a real feature.
- **Touches:** `frontend/src/Greetings.tsx`, `docs/specs/greetings.md`.
- **Needs from you:** nothing. Without `analytics` there's no change.

## 2026-12-21: Preview branches are deleted through Neon's API

Neon's delete action installs its CLI globally, which a self-hosted runner
may refuse, and the error was ignored. One app made from Able kept every
closed PR's branch that way, until Neon refused to create the next
Preview's. `delete-neon-branch.js` calls Neon's API instead, with nothing
to install, and accepts only names like `preview/pr-12`. A branch that
can't be deleted fails "Tear down preview".

- **Why:** a project holds a limited number of branches, and at the limit
  no new Preview deploys.
- **Touches:** `.github/scripts/delete-neon-branch.js` (new),
  `.github/workflows/preview-teardown.yml` and
  `.github/workflows/preview-sweep.yml` (new, core).
- **Needs from you:** nothing beyond the core note of the same day, whose
  daily sweep deletes branches left behind already.

## 2026-12-20: Node 24 in the Neon steps

`postgres-stage` and `postgres-preview-up` ran Neon's CLI on Node 22.
They now use Node 24, like the rest of the app (see Able's core note of
the same day).

- **Why:** one Node everywhere.
- **Touches:** `.github/actions/postgres-stage/action.yml`,
  `.github/actions/postgres-preview-up/action.yml`.
- **Needs from you:** nothing.

## 2026-12-15: Live views scoped to the user ("Mine"), and how to scope one to a group

Live views can now show one user's own rows. `userView(sql)` in
`backend/src/routes/live.ts` builds a view whose `$1` is always the
signed-in user's id, taken from their token, never from the request. It
refuses SQL with no `$1`, so a view meant to be scoped can't quietly
show everyone's rows. The greetings feed shows it working: a new
`my-greetings` view, and an "Everyone" / "Mine" switch above the list
("Everyone" stays the default).

- **Why:** almost every real app shows people their own data. Until now
  the template's only view was shared by everyone, and the docs said
  "auth gates access, not rows yet". `AGENTS.md`'s section on this is
  now "Who can see what". It covers shared, per-user ("Mine") and
  per-group ("Ours") views. Groups use a join through a membership
  table inside the live query, so leaving a group revokes access at
  once.
- **Also:** an index on `greetings (created_by)` (migration `003`). The
  greetings Spec gains GREET-8 and GREET-9, GREET-7 now covers both
  views, and GREET-6 now says it's the "Everyone" view that every user
  shares. The `[GREET-6]` browser test waits for the last "Welcome back!"
  in the feed: other Test Users' datasets leave rows with the same text on
  a Preview, which made it fail Playwright's strict mode from a PR's
  second run on. The greetings form now sits above the list, so switching
  views keeps what the user is typing. The `review` skill checks that a group's view joins its
  membership table inside the live query, and that a write naming a
  group checks membership on the server. Its rules no longer write SQL
  placeholders as a dollar sign and a digit, which Claude Code replaced
  with the skill's argument when it was run as, for example, "PR 12".
- **Touches:** `backend/src/routes/live.ts`,
  `backend/migrations/003_greetings_created_by_index.sql` (new),
  `backend/test/postgres.test.ts`, `frontend/src/Greetings.tsx`,
  `frontend/src/App.css`, `e2e/tests/greetings.spec.ts`,
  `docs/specs/greetings.md`, `AGENTS.md`, `README.md`,
  `.claude/skills/review/SKILL.md`.
- **Needs from you:** nothing. If you've replaced the greetings example
  with your own tables, take `userView()` and the docs, and leave the
  rest.

## 2026-12-01: Browser tests for the greetings feed

`e2e/tests/greetings.spec.ts` adds a greeting on the Preview and checks
it appears, trimmed and ending in "!", in two open copies of the page
(`[GREET-3]`, `[GREET-7]`), and that an empty one can't be added
(`[GREET-2]`). GREET-7 was "checked by hand"; a browser test covers it
now. The tests write, so they run only on Previews, whose Neon branch is
thrown away, never on Production.

- **Why:** live updates only happen on a real Neon branch, so until now
  nothing tested them.
- **Also:** a `greetings` dataset (`backend/src/e2e/greetings.ts`): three
  greetings posted by the Test User, used by the `[GREET-6]` browser test.
  `createGreeting()` moved out of the route into a function, so the
  dataset stores greetings exactly as the route does.
- **Touches:** `e2e/tests/greetings.spec.ts` and `backend/src/e2e/greetings.ts`
  (new), `backend/src/routes/greetings.ts`, `backend/test/postgres.test.ts`,
  `docs/specs/greetings.md`.
- **Needs from you:** nothing.

## 2026-11-29: An example Spec for the greetings feed

`docs/specs/greetings.md` describes the greetings feed as a Spec, with
criteria `GREET-1` to `GREET-7`, and the tests in
`backend/test/postgres.test.ts` cite them in their titles. `GREET-7` (live
updates) is marked "checked by hand", since only a real Neon branch shows
it.

- **Why:** a working example of a Spec and of tests that trace to it (see
  the core's "Specs and Plans" entry).
- **Touches:** `docs/specs/greetings.md` (new),
  `backend/test/postgres.test.ts` (test titles only).
- **Needs from you:** nothing. Delete the Spec along with the greetings
  code when you replace it with your own features.

## 2026-11-12: Database setup in one place, and its own deploy steps

`backend/src/db.ts` (`initDb`) creates the pool, runs migrations and sets
up sealing. Deploys use two actions: `postgres-stage` (credentials for a
deploy) and `postgres-preview-up` (a Preview's branch). The live list
moved to `frontend/src/Greetings.tsx`.

- **Why:** the database is one line in the boot sequence and one step in
  each workflow.
- **Touches:** `backend/src/db.ts`, `main.ts`;
  `.github/actions/postgres-stage/`, `postgres-preview-up/`,
  `preview.yml`; `frontend/src/Greetings.tsx`.
- **Needs from you:** nothing. Check the first Preview after taking it.
