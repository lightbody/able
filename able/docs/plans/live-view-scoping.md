# Plan: Per-user live views

Status: draft, awaiting approval
Spec: `docs/specs/greetings.md` (new criteria GREET-8, GREET-9)
Issue: #44 (this PR refs it; a later `groups` Module PR fixes it)

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Today the only live view, `greetings`, ignores the `userId` it's given,
and `AGENTS.md` and README say "auth gates access, not rows yet".
This PR shows the owner-scoped ("Mine") shape working in `postgres`,
and documents the membership-join ("Ours") shape.
A working "Ours" example comes later, as its own `groups` Module
(requires `postgres` and `auth`), in a separate PR with its own Plan.

## Approach

- **Extend the greetings example** rather than add a table.
  `greetings.created_by` already records the poster (GREET-4),
  so a `my-greetings` view is one query.
- **A helper in `live.ts`, `userView(sql)`.**
  It returns a view that seals `rawSql(sql, [userId])`.
  It throws when the module loads if `sql` has no `$1`,
  so a "scoped" view that forgot its filter fails every test,
  not silently in Production.
  `$1` is always the authenticated user:
  the route takes nothing but the view's name from the request.
- **`my-greetings`:**
  `SELECT id, message, created_by, created_at FROM greetings`
  `WHERE created_by = $1 ORDER BY created_at, id`.
- **An index on `greetings (created_by)`**, migration `003`.
- **The page:** an "Everyone" / "Mine" switch above the list
  (two buttons with `aria-pressed`, found by role in tests).
  "Everyone" is the default, so GREET-6 and its tests don't change.
  Switching seals the other view through the existing `useSealedView`.
  "Mine" with nothing in it says so, rather than showing an empty list.
- **Docs.** `AGENTS.md`'s "Auth gates access, not rows yet"
  becomes "Scoping live views":
  - "Mine": `userView`, with `my-greetings` as the example.
  - "Ours": the membership join, with its SQL
    (`… JOIN memberships m ON m.group_id = t.group_id WHERE m.user_id = $1`),
    why it revokes access at once when a plain `WHERE` doesn't,
    and that a write naming a group checks membership itself,
    since the live view only guards reads.
  - The rules that stay: deterministic `SELECT`, a primary key,
    and a test that decrypts the capability.
  README's "Views don't yet scope rows…" sentence
  and `live.ts`'s header comment change to match.
  The `review` skill's "Data" check gains one line:
  a write that names a group checks membership.
- **Change notes** in `able/modules/postgres/CHANGES.md`.
  Everything is in `postgres`'s files or inside its marked blocks,
  so no new combination for CI.

## Files

- `docs/specs/greetings.md`: GREET-8, GREET-9
  (in this PR's Spec commit, before this Plan).
- `backend/src/routes/live.ts`: `userView()`, `my-greetings`,
  the header comment.
- `backend/migrations/003_greetings_created_by_index.sql`.
- `backend/test/postgres.test.ts`:
  - `[GREET-9]` decrypts the `my-greetings` capability,
    asserting its SQL and that its parameters are exactly `["user_123"]`,
    and that another user's token gets their own id.
  - `[GREET-8] [GREET-9]` inserts greetings by two users,
    runs the view's SQL with its parameters against Postgres,
    and gets only the one user's, oldest first.
  - `userView()` throws for SQL without `$1`.
- `frontend/src/Greetings.tsx`: the switch.
- `e2e/tests/greetings.spec.ts`: `[GREET-8] [GREET-9]`,
  from the `greetings` dataset:
  "Mine" lists exactly the Test User's three greetings, oldest first,
  though "Everyone" holds others' (at least the seed row);
  and "Everyone" is what the page opens on.
- `AGENTS.md`, `README.md`, `.claude/skills/review/SKILL.md`,
  `able/modules/postgres/CHANGES.md`.

## Verification

- GREET-8 and GREET-9: the backend tests above,
  and the browser test on the Preview.
- GREET-1 to GREET-7: unchanged, still covered by their tests.
- `npm test` in `backend/`, `npm run build` in `frontend/`,
  `npm run typecheck --workspace=e2e`, `node .github/scripts/e2e-check.mjs`,
  `node .github/scripts/criteria-check.mjs`, `node able/lint.mjs`,
  and `able/check.sh` for the combinations
  `node able/combinations.mjs` lists for `postgres`.
- By hand on the Preview: switch to "Mine" and back,
  and post a greeting while on "Mine" to see it arrive live.

## Decided

- "Mine" extends greetings, not a new table.
- "Everyone" is the default.
- The `created_by` index is included.
- "Ours" gets a working example later, as a `groups` Module,
  not in `postgres`.

## Open questions

1. Until the `groups` Module exists, should the docs mention it?
   Recommended: no. Apps get `AGENTS.md`, and a Module Able doesn't
   have yet means nothing to them. The `groups` PR adds the pointer,
   inside its own marked block.
   Other option: say a `groups` Module is planned.
2. Does "Mine" update live like the shared feed (GREET-7)?
   Recommended: yes, and say so by widening GREET-7 to
   "every open copy of the page, in either view",
   covered by extending its browser test to a copy on "Mine".
   Other option: leave GREET-7 as is; "Mine" is live anyway,
   just not promised by the Spec.
