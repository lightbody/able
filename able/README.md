# How Able is put together

This folder exists only in the Able template. Setup removes it from a new
app, along with `PLAYBOOK.md`.

Able is one complete, working app. Everything beyond a static frontend is
grouped into **modules**, so a new app can take only the ones it wants:

| Module | Provider | Requires |
|---|---|---|
| `backend` | Fly.io | |
| `auth` | WorkOS AuthKit | `backend` |
| `postgres` | Neon, with Neon Realtime | `backend`, `auth` |
| `observability` | Grafana Cloud | |
| `analytics` | PostHog | |
| `custom-domain` | Cloudflare DNS (setup steps and marked lines in docs, no code) | |
| `software-factory` | Claude Code scheduled tasks | |
| `template` | Able's own files, removed from every new app | |

The core, which every app has, is whatever no module claims: the React
frontend on Cloudflare Workers, a Preview for every pull request, and the
agent's guidance files.

## A module is whole files plus a few marked lines

Each module has a folder here, `able/modules/<name>/`, with two files:

- `MODULE.md` lists the files the module owns and what else it brings.
- `SETUP.md` is the module's part of `PLAYBOOK.md`: one section per
  playbook step, which the playbook runs only for an app that has the
  module.

On the files: A file needs every
module that lists it or a folder containing it: `backend/src/telemetry.ts`
is listed by `observability` and sits in `backend/`, so it's kept only in
an app with both.

Shared files mark the places a module touches, with comments in the file's
own comment syntax:

```ts
// able:begin postgres
const db = await initDb(path.join(backendRoot, "migrations"));
log.info("migrations applied");
// able:end

registerMeRoutes(app, ctx); // able:only auth
```

- **Block:** a line holding only `able:begin <module>` in a comment, down
  to the next line holding only `able:end`. Blocks can nest.
- **Line:** a comment `able:only <module>` at the end of a line. Use it for
  single lines, and for table rows, where a comment line would break the
  table. In JSX, write `{/* able:only auth */}`.
- A marker inside a file that a module owns needs both: the file's module
  and the marker's.
- A marker can name several modules, separated by commas
  (`able:only backend,observability`): the line needs all of them.
- Inside a fenced code block in Markdown, use the code's own comment
  syntax (`# able:only auth` in a shell block), since an HTML comment would
  show up in the rendered page.

Removing a module means deleting its files and its marked regions. Keeping
one means deleting only the marker comments. Either way, an app ends up
with no markers at all.

## Rules for changing Able

- **Keep markers few.** Give each module one registration line in a shared
  file, and put the rest in files the module owns. If a file collects many
  markers, split it.
- **A new file belongs to a module unless it's core.** Add it to that
  module's `MODULE.md`.
- **List a folder whole only when it's named for what the module
  brings** (`observability/`, `.claude/skills/health-check/`). A folder
  entry owns every file added there later, so in a folder core could use
  too (`scripts/`, `frontend/src/pages/`), list the files one by one.
  `lint.mjs` refuses common generic folder names.
- **JSON can't hold comments.** `MODULE.md` lists the npm dependencies and
  other JSON edits a module needs.
- **Run `node able/lint.mjs`** before committing. CI runs it too
  (`.github/workflows/able.yml`).
- **Docs are marked too.** `README.md`, `AGENTS.md`, `SECRETS.md` and the
  skills carry markers, so an app's guidance never describes a service it
  doesn't have. `MODULE.md`'s `mentions:` line is a pattern for words that
  name the module's service; `able/check.sh` fails if an app without the
  module still contains one.
- **Setup steps for a service go in its module's `SETUP.md`,** not in
  `PLAYBOOK.md`, which holds only the core steps (GitHub, the Agent
  Environment, Cloudflare Workers).
- **Every combination has to build.** `able/check.sh <modules>` configures
  a copy of the repo as an app with those modules (`none` for a static
  site, `all` for the full app), then installs, builds, tests and lints
  it. Removing lines can leave an import or a variable unused, which fails
  the build: when it does, move the code into a file the module owns.
- **CI builds the combinations where modules can interact**, not all of
  them, which would double with each module. `node able/combinations.mjs`
  lists them, with why each is there:
  - `none`, and every module together (`all`);
  - each module with what it requires;
  - each set of modules some code needs together, beyond what one module
    requires: a marker naming several modules, a marker inside another
    module's block, or a marker in a file another module owns.

  The first two put every pair of modules in all four on/off states, which
  catches one module using what another removes, code left unused, and a
  service named in an app without it. The third builds code that exists
  only when several modules are present, with the rest removed. So a
  marker inside another module's block or file costs a CI job: prefer
  files the module owns. A module with nothing to build (no files, no
  markers) gets no job of its own, and one with only marked lines in docs,
  like `custom-domain`, still gets one, which checks its text. CI computes the
  list from each commit, so a change that adds a marker also builds the
  combination it creates.

## Modules are added to live apps too

Most Modules will reach an app that's already in Production, through the
`able` skill's "Adding a Module", rather than being chosen at setup. So
every Module must work both ways. When you write or change one:

- **Each `SETUP.md` has a section "Adding it to a live app",** near the
  end, opening with "Skip this during setup". It says which playbook
  steps apply, what the app may already have, and in a line what the
  app's users will notice once it's merged. Keep after-setup notes there,
  not mixed into the steps a new setup reads.
- **Every step is idempotent.** It checks for what the app already has (a
  token, an account, a project, a setting) and skips or adopts it.
- **One pull request adds all of it,** code and every value in
  `.github/deploy.env`, with its CI Tokens in GitHub, before it merges.
  `deploy-config.yml` fails a pull request that leaves a value empty in a
  live app (where the base branch's `deploy.env` is complete), since
  skipping would show green and deploy nothing.
- **Migrations are safe against existing data:** add tables and columns,
  and give a new `NOT NULL` column on an existing table a default.
- **A Module's migrations have no app-wide number:** `<module>_<what>.sql`,
  such as `billing_initial.sql`, named so the Module's own files sort in
  the order they must run. `migrate.ts` applies files in name order, so a
  number chosen in Able could land before migrations an app already ran,
  or clash with another Module's. The `able` skill gives each one the
  app's next number when it brings it over. `postgres`'s own
  `001_initial.sql` and `002_greeting_author.sql` keep theirs: they're
  always an app's first. `configure.mjs` doesn't number them at setup
  yet: add that with the first Module that ships a migration.
- **What a Preview needs is created on every deploy,** not only when the
  pull request opens, so a Preview opened before the Module merged picks
  it up on its next push (as `postgres-preview-up` does).

## The scripts

- `able/configure.mjs` turns the template into an app's repo: it removes
  the modules the app doesn't want, strips the markers, edits the JSON
  files markers can't reach, and renames `My App` and `myapp` in every
  file it keeps. So a file apps receive can't name those two as
  placeholders: the rename turns them into the app's own names. Say where
  they live in Able instead (the title of `AGENTS.md`, `APP_HANDLE` in
  `.github/deploy.env`). `PLAYBOOK.md` step 8 runs it.
- `.claude/skills/able/strip.mjs` prints one file as an app with the
  given modules gets it, reading a clone of Able given with `--able`. It's
  a core file, so apps carry it: the `able` skill runs the app's own copy
  on each file it brings over, never code from its clone. It holds the
  marker functions (`strip()`, `parseModules()`, `ownersOf()` and the
  rest), which `lib.mjs` re-exports, so `configure.mjs` uses the same
  code. It must stay free of markers and placeholders, even in its own
  source, so apps get it as it is (`able/strip.test.mjs` checks).
- `able/strip.mjs` runs it on this checkout, for apps whose `able` skill
  predates it.
- `able/lint.mjs` checks the manifests and markers, and fails on a
  paragraph in a file apps receive that names `My App` or `myapp` as a
  placeholder.
- `able/check.sh` proves one combination.
- `able/combinations.mjs` lists the combinations CI builds
  (`able/combinations.test.mjs` tests it).
- `able/changes-check.mjs` checks a pull request has change notes.
- `node --test able/*.test.mjs` tests the scripts.

## Change notes

Apps made from Able can ask their agent to "pull latest Able". The agent
reads what changed since the app last looked, and the notes that explain
it: `able/CHANGES.md` for the core and `able/modules/<name>/CHANGES.md`
for each module. Any change to a file apps receive needs an entry, written
for the app's owner: what changed, why, what it touches, and what it needs
from them. `able/CHANGES.md` shows the format. CI fails a pull request
that's missing one (`able/changes-check.mjs`).

Changes apps never receive need no entry: files the `template` module
owns, and lines only inside `able:begin template` blocks (such as the
template-only sections of `AGENTS.md`). A change apps do receive but
don't need to hear about, such as a typo fix, can skip the entry with a
trailer on one of the pull request's commits, saying why:

```
No-change-notes: fixes a typo in the able skill
```

When in doubt, write the entry: it's how an app learns what changed.

The skill apps use is `.claude/skills/able/SKILL.md`. It's a core file, so
every app has it, and it describes this folder's layout to the app's
agent. Keep the two in step.
