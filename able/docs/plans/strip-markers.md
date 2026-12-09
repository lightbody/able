# Plan: A tool that strips Module markers from one file

Status: draft, awaiting approval
Spec: none (Able's own tooling: a Plan only, as `AGENTS.md` says)
Issue: #68

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by an approving review or a comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

When the `able` skill brings a shared file over from Able,
it has to keep the lines for the app's Modules,
drop the rest and strip the markers.
Today every pull improvises its own stripper,
and gets comma lists, JSX markers and nested blocks subtly wrong.

This PR adds `able/strip.mjs`,
which prints one Able file as a given app should get it.
It uses the exact same code as `configure.mjs`, so the two can't drift.
The `able` skill's step 5 and "Adding a Module" then run it
from the scratch clone of Able, so apps don't carry it.

## Approach

- **Move `strip()` out of `configure.mjs` into `able/lib.mjs`,**
  as `strip(text, keep)` where `keep` is the set of Modules kept.
  `configure.mjs` imports it, and behaves exactly as before.
  The comma-list rule (a marker needs every Module it names)
  moves with it.
- **`able/strip.mjs` is a small CLI over it:**

  ```
  node <scratch>/able/able/strip.mjs --modules auth,backend [--at <commit>] \
    [--name "<App Name>" --handle <app-handle>] <file>
  ```

  - `<file>` is a path relative to Able's root,
    since which Modules own a file depends on its path.
    It's read from the clone Able's own `strip.mjs` sits in.
  - `--modules` is the app's list from `ABLE.md` (`none` for none).
    It's checked like `configure.mjs` checks it:
    unknown names and missing requirements are errors.
    `template` is never kept.
  - `--at <commit>` reads the file as it was at that Able commit
    (`git show <commit>:<file>`), so the skill can strip
    both "learned up to" and latest the same way,
    then three-way merge them into the app's copy
    (`git merge-file <app file> <old> <new>`),
    as the family-hub run did by hand.
  - `--name` and `--handle` rename `My App` and `myapp`,
    as `configure.mjs` does, so the output can be diffed
    against the app's file directly.
  - The result goes to stdout, exactly; nothing in the clone changes.
- **A whole file the app shouldn't have is an error, not empty output.**
  If any Module that owns the file isn't kept,
  it exits 3 and says which Module, on stderr,
  so the skill can't mistake "drop this file" for "the file is empty".
- **Broken marker structure is an error.**
  An `able:end` without a block, or a block left open,
  exits 1 with the line number, rather than guessing.
  (`lint.mjs` already stops Able from shipping one,
  but the tool can be run on any commit.)
- **Prose that mentions markers is left alone.**
  The parser only accepts a marker that is a comment of its own
  (`<!-- able:only auth -->`, `# able:begin x`, `{/* able:only x */}`),
  exactly as `configure.mjs` does today.
  So "they start with `able:`" in the `able` skill,
  or `` `able:only <module>` `` in backticks, passes through as text.
  A test pins this down.
- **Its leftover check doesn't trip on that prose either.**
  After stripping, it warns on stderr (exit 0)
  only about a line where a comment opener is directly followed
  by `able:begin`, `able:end` or `able:only`
  and the parser didn't accept it: a malformed marker.
  It doesn't use `lib.mjs`'s broader `ANY` pattern,
  which matches marker names in backticked prose.
- **The `able` skill points to it.** Step 5's "Leave Able's marker
  comments out" says to run `strip.mjs` on each file taken,
  diff its output against the app's copy,
  and, where the app has edited the file itself,
  strip both Able commits and use `git merge-file`.
  "Adding a Module" step 3 points to the same thing.
  The skill also says not to write a marker stripper of its own.
- **Change notes:** the `able` skill is core,
  so `able/CHANGES.md` gets an entry.
  `strip.mjs` and the `lib.mjs` change are in `able/` (`template`),
  so they need none.

## Files

- `able/lib.mjs`: gains `strip(text, keep)`
  and a `parseModules(list, modules)` that validates `--modules`.
- `able/configure.mjs`: uses both from `lib.mjs`; no behavior change.
- `able/strip.mjs`: new, the CLI above.
- `able/strip.test.mjs`: new, `node --test` tests (below).
- `able/README.md`: "The scripts" lists `strip.mjs`.
- `.claude/skills/able/SKILL.md`: step 5 and "Adding a Module" step 3.
- `able/CHANGES.md`: an entry for the skill change.
- `.github/workflows/able.yml`: only if `node --test able/*.test.mjs`
  isn't already run there (it picks up the new test file by glob).

## Verification

- `able/strip.test.mjs`, on small fixture texts and on real files:
  - a block kept and dropped; nested blocks (outer kept, inner dropped)
  - an end-of-line marker, in Markdown, shell, TS and JSX
    (`{/* able:only auth */}`)
  - a comma list kept only when every Module is kept
  - a Markdown table row with an end-of-line marker
  - prose mentioning `able:` and `` `able:only x` `` left untouched,
    and no leftover warning for it
  - a malformed marker warned about; unbalanced blocks an error
  - a file owned by a Module not kept: exit 3
  - `--at` reading an older commit; `--name`/`--handle` renaming
  - agreement with `configure.mjs`: for `none` and `all`,
    `strip.mjs` on every text file of the repo gives what
    `configure.mjs` writes in a scratch copy
- `node able/lint.mjs`, and `able/check.sh none` and `all`,
  since `configure.mjs` changed.
- By hand: run it on `AGENTS.md` and the `able` skill
  for `--modules backend,auth,observability`,
  and read the output.

## Open questions

1. Should `strip.mjs` take several files at once?
   Recommended: no, one file per run, so stdout is exactly one file
   and the skill's diff is simple.
   Option: several, writing each into an output folder.
2. Should `--at` be there, or should the skill check out
   each commit in the clone itself?
   Recommended: keep `--at`, since checking out commits back and forth
   would also swap `strip.mjs` itself for an older one, or none.
