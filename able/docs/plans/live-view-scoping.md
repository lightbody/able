# Plan: Per-user live views, and the membership-join pattern

Status: draft, awaiting approval
Spec: `docs/specs/greetings.md` (new criteria GREET-8, GREET-9)
Issue: #44

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Today the only live view, `greetings`, ignores the `userId` it's given,
and `AGENTS.md` and README say "auth gates access, not rows yet".
This PR makes the template show both shapes real apps need:

- **Mine** (owner-scoped), working in code:
  a "Mine" view of the greetings feed,
  through a small helper that binds the user id as `$1`,
  with a test that decrypts the sealed capability
  and asserts its SQL and parameters.
- **Ours** (shared by a group), documented:
  a join through a membership table inside the live query,
  so deleting a membership revokes access at once,
  rather than when the 60s sealed query next fails to renew.

No Teams Module, as the issue decided.

## Approach

- **Extend the greetings example, rather than add a new table.**
  `greetings.created_by` already records the poster (GREET-4),
  so a `my-greetings` view is one query,
  and apps delete it with the rest of the example.
- **A helper in `live.ts`, `userView(sql)`.**
  It returns a view that seals `rawSql(sql, [userId])`.
  It throws when the module loads if `sql` has no `$1`,
  so a "scoped" view that forgot its filter fails every test,
  not silently in Production.
  `$1` is always the authenticated user:
  the route already takes nothing but the view's name from the request.
- **`my-greetings`:**
  `SELECT id, message, created_by, created_at FROM greetings`
  `WHERE created_by = $1 ORDER BY created_at, id`.
  Read-only, deterministic, on a table with a primary key,
  as the live-query rules require.
- **An index on `greetings (created_by)`** (migration `003`),
  as an app's own owner column would want.
- **The page:** an "Everyone" / "Mine" switch above the list
  (two buttons with `aria-pressed`, so tests find them by role).
  "Everyone" stays the default,
  so the existing tests and GREET-6 don't change.
  Switching seals the other view through the existing `useSealedView`.
- **"Ours" is documented, not built.**
  `AGENTS.md`'s "Auth gates access, not rows yet" becomes
  "Scoping live views", with:
  the `userView` helper for "Mine";
  the membership join for "Ours", with its SQL
  (`… JOIN memberships m ON m.group_id = t.group_id WHERE m.user_id = $1`);
  why the join revokes at once and a plain `WHERE` doesn't;
  and the existing rules (deterministic `SELECT`, primary key, the test).
  It also says why there's no Teams Module (households and small groups
  belong on the app's own tables; WorkOS Organizations suits B2B).
- **Docs that change with it:**
  README's "Views don't yet scope rows…" sentence,
  and `live.ts`'s header comment.
  The `review` skill's "Data" check already says the right thing.
- **Change notes** in `able/modules/postgres/CHANGES.md`:
  apps with `postgres` get the helper, the view, the switch and the docs.
  Everything changed is in the `postgres` Module's files
  or inside its marked blocks, so no new combination for CI.

## Files

- `docs/specs/greetings.md`: GREET-8 and GREET-9;
  "A feed per user or per group" in "Out of scope" becomes
  "A feed per group".
- `backend/src/routes/live.ts`: `userView()`, the `my-greetings` view,
  and a new header comment.
- `backend/migrations/003_greetings_created_by_index.sql`: the index.
- `backend/test/postgres.test.ts`:
  `[GREET-9]` decrypts the `my-greetings` capability
  and asserts its SQL and that its parameters are exactly `["user_123"]`;
  a second user gets their own id;
  `userView()` throws for SQL without `$1`;
  `[GREET-8]` inserts greetings by two users,
  runs the view's SQL with its parameters against Postgres,
  and gets only one user's, oldest first.
- `frontend/src/Greetings.tsx`: the switch.
- `e2e/tests/greetings.spec.ts`: `[GREET-8] [GREET-9]`,
  with the `greetings` dataset:
  "Mine" shows exactly the Test User's three greetings, oldest first,
  though the shared feed holds others' (at least the seed row).
- `AGENTS.md`, `README.md`: the docs above.
- `able/modules/postgres/CHANGES.md`: the change note.

## Verification

- GREET-8: the backend test (the query's rows)
  and the browser test on the Preview.
- GREET-9: the backend capability test, and the browser test.
- GREET-1 to GREET-7: unchanged, still covered by their tests.
- `npm test` in `backend/`, `npm run build` in `frontend/`,
  `npm run typecheck --workspace=e2e`, `node .github/scripts/e2e-check.mjs`,
  `node .github/scripts/criteria-check.mjs`, `node able/lint.mjs`,
  and `able/check.sh` for the combinations
  `node able/combinations.mjs` lists for `postgres`.
- By hand on the Preview: switch to "Mine" and back,
  and post a greeting while on "Mine" to see it arrive live.

## Open questions

1. Show "Mine" by extending greetings, or with a new example table?
   Recommended: extend greetings (one query, nothing new to delete).
   Other option: a separate owner-scoped example, such as `notes`,
   which is clearer on its own but is more example code in every app.
2. Which tab is the default?
   Recommended: "Everyone", so nothing existing changes.
   Other option: "Mine".
3. "Ours": docs only, or a working example?
   Recommended: docs only, as the issue says.
   Other option: example `groups` and `memberships` tables and a view,
   which every app would then delete or adapt.
4. Add the `created_by` index?
   Recommended: yes, it's what an owner column needs at any real size.
   Other option: skip it, since the example table stays tiny.
