# Changes to `postgres`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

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
