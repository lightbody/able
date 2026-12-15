# Plan: Per-user live views, and groups through a membership join

Status: draft, awaiting approval
Spec: `docs/specs/greetings.md` (new criteria GREET-8, GREET-9),
and a new example Spec, `docs/specs/groups.md` (GROUP-1…GROUP-9)
Issue: #44

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

Today the only live view, `greetings`, ignores the `userId` it's given,
and `AGENTS.md` and README say "auth gates access, not rows yet".
This PR makes the template show, working, both shapes real apps need:

- **Mine** (owner-scoped):
  a "Mine" view of the greetings feed,
  through a small helper that binds the user id as `$1`.
- **Ours** (shared by a group):
  small groups that people create and join,
  with greetings posted to a group seen only by its members,
  through a join on a membership table inside the live query.
  Leaving a group revokes access at once,
  rather than when the 60s sealed query next fails to renew.

Groups are an example for apps to grow into their own
(households, shared lists, teams), not a finished feature.
No Teams Module, as the issue decided.

## Approach

### Mine

- **Extend the greetings example** (decided).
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
  `SELECT … FROM greetings WHERE created_by = $1 ORDER BY created_at, id`.
- **An index on `greetings (created_by)`** (decided).

### Ours

- **Tables** (migration `003`):
  - `groups`: `id`, `name`, `invite_code` (unique), `created_by`,
    `created_at`.
  - `memberships`: `group_id` (cascades when the group goes),
    `user_id`, `created_at`; primary key `(group_id, user_id)`,
    plus an index on `user_id`, which every scoped view filters on.
  - `greetings.group_id`: nullable, cascades when the group goes.
    `NULL` means the shared feed.
- **Live views, all through `userView`, all joining `memberships`
  on `m.user_id = $1`:**
  - `my-groups`: the groups I'm in, with their invite codes
    and member counts.
  - `group-greetings`: greetings in every group I'm in, with `group_id`,
    oldest first.
    The page filters these by group itself:
    every row in it is one I may see, and a view still takes nothing
    from the request but its name.
- **Writes, through REST, each checking membership on the server:**
  - `POST /groups` `{ name }`: makes the group,
    with a random invite code, and its creator's membership,
    in one transaction.
  - `POST /groups/join` `{ inviteCode }`: adds my membership
    (joining twice is a no-op).
  - `DELETE /groups/:id/membership`: removes mine.
    The last member leaving deletes the group and its greetings.
  - `POST /greetings` takes an optional `groupId`,
    refused with 403 unless I'm a member.
    A write that names a group must check membership:
    the live view only guards reads.
- **"Everyone" leaves group greetings out** (`WHERE group_id IS NULL`):
  they're for the group's members only.
  "Mine" shows every greeting I posted, a group's included,
  since I wrote them.
- **Joining by invite code**, not email:
  it needs no `email` from sign-in, and the code is shown to members
  for them to pass on however they like.
  It's a bearer secret, so it's random (at least 64 bits),
  and never logged.
- **The page:** a switch above the list,
  "Everyone", "Mine", then one button per group I'm in
  (buttons with `aria-pressed`, found by role in tests).
  "Everyone" stays the default (decided).
  On a group, the form posts to that group,
  and the group's invite code and a "Leave group" button show.
  Below the switch: "New group" (a name) and "Join a group" (a code).
  New code in `frontend/src/Groups.tsx`; `Greetings.tsx` uses it.
- **Out of scope**, said so in the Spec:
  roles, removing someone else, renaming a group,
  changing its invite code, email invites.

### Docs

- `AGENTS.md`'s "Auth gates access, not rows yet" becomes
  "Scoping live views":
  `userView` for "Mine"; the membership join for "Ours",
  pointing at `group-greetings` as the example;
  why the join revokes at once and a plain `WHERE` doesn't;
  that writes naming a group check membership themselves;
  and the existing rules (deterministic `SELECT`, primary key, the test).
  It says why there's no Teams Module
  (households and small groups belong on the app's own tables;
  WorkOS Organizations suits B2B).
- README's "Views don't yet scope rows…" sentence,
  and `live.ts`'s header comment.
- The `review` skill's "Data" check gains one line:
  a write that names a group checks membership.
- Change notes in `able/modules/postgres/CHANGES.md`.
  Everything is in `postgres`'s files or inside its marked blocks,
  so no new combination for CI.
  `able/modules/postgres/MODULE.md` lists the new files.

## Files

- `docs/specs/greetings.md`: GREET-8, GREET-9;
  GREET-6 says the shared feed leaves out group greetings;
  "A feed per user or per group" leaves "Out of scope".
- `docs/specs/groups.md` (new, marked as an example like greetings):
  - GROUP-1 A signed-in user can create a group with a name,
    and becomes its first member.
  - GROUP-2 A member sees the group's invite code;
    a signed-in user who enters it joins the group.
  - GROUP-3 A wrong invite code joins nothing.
  - GROUP-4 A member can post a greeting to the group;
    a non-member can't.
  - GROUP-5 A group's greetings are seen by its members only,
    oldest first, and not in the shared feed.
  - GROUP-6 A group's greetings appear for every member
    without a reload.
  - GROUP-7 A member can leave;
    from then on they don't see the group or its greetings,
    on a page that's already open too.
  - GROUP-8 When the last member leaves, the group and its greetings
    are deleted.
  - GROUP-9 A user sees only the groups they're in.
- `backend/migrations/003_groups.sql`: the tables, column and indexes.
- `backend/src/routes/live.ts`: `userView()`, the three views,
  `group_id IS NULL` on `greetings`, and a new header comment.
- `backend/src/routes/groups.ts` (new): the three group routes,
  and `createGroup()` / `joinGroup()` for datasets.
  Registered in `backend/src/server.ts` (one line, in `postgres`'s block).
- `backend/src/routes/greetings.ts`: optional `groupId`,
  with the membership check.
- `backend/src/e2e/groups.ts` (new): a `group` dataset —
  the Test User in a group with greetings,
  including one from another (made-up) member.
  `backend/src/e2e/datasets.ts`: one line.
- `backend/test/groups.test.ts` (new):
  each GROUP criterion on the routes;
  each view's capability decrypted, asserting its SQL
  and that its parameters are exactly the signed-in user's id;
  each view's SQL run against Postgres for two users,
  before and after one leaves.
- `backend/test/postgres.test.ts`: `[GREET-8]`, `[GREET-9]`,
  `userView()` refusing SQL without `$1`,
  and the `greetings` capability's new SQL.
- `frontend/src/Groups.tsx` (new), `frontend/src/Greetings.tsx`.
- `e2e/tests/greetings.spec.ts`: `[GREET-8] [GREET-9]`.
- `e2e/tests/groups.spec.ts` (new): create, post, see it live
  in a second copy of the page, leave and see it go;
  and from the `group` dataset, the other member's greeting.
- `AGENTS.md`, `README.md`, `.claude/skills/review/SKILL.md`,
  `able/modules/postgres/MODULE.md`, `able/modules/postgres/CHANGES.md`.

## Verification

- Every GREET and GROUP criterion has a backend test,
  and the ones about the page or live updates
  (GREET-8, GROUP-5, GROUP-6, GROUP-7) a browser test on the Preview.
- Two people in one group can't be tested in a browser:
  a browser test has one Test User.
  The `group` dataset's made-up member stands in for the second person,
  and the backend tests cover two real users.
- `npm test` in `backend/`, `npm run build` in `frontend/`,
  `npm run typecheck --workspace=e2e`, `node .github/scripts/e2e-check.mjs`,
  `node .github/scripts/criteria-check.mjs`, `node able/lint.mjs`,
  and `able/check.sh` for the combinations
  `node able/combinations.mjs` lists for `postgres`.
- By hand on the Preview, with two accounts:
  one creates a group, the other joins by code,
  both post, one leaves and watches the group vanish.

## Decided

- "Mine" extends greetings, not a new table.
- "Everyone" is the default view.
- "Ours" is a working example, not only docs.
- The `created_by` index is included.

## Open questions

1. Many groups per person, or one?
   Recommended: many. The tables are the same either way,
   small groups often overlap, and a household app can cap it at one.
   Other option: one group per person (a household),
   which makes the page simpler (one "Ours" tab, no picking).
2. How people join: invite code, or email invites?
   Recommended: an invite code, as above.
   Other option: invite by email, which needs the user's email
   from sign-in and a pending-invite table.
3. Should group greetings stay out of "Everyone"?
   Recommended: yes, they're private to the group.
   Other option: show them to everyone too, which makes "Ours" pointless.
4. A separate example Spec for groups, or more criteria in greetings?
   Recommended: separate (`docs/specs/groups.md`),
   so an app can keep groups and drop greetings, or the reverse.
