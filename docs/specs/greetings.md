# Spec: Greetings (example)

> **An example Spec, from the Able template.**
> It describes the greetings feed the app starts with.
> Delete this file when you delete the greetings code.

Status: approved
Prefix: GREET

## What and why

A shared feed of short greetings that every signed-in user can read and add to.
It exists to show the app's plumbing working end to end:
sign-in, a write through the backend,
and a list that updates live from Postgres.

## Criteria

- **GREET-1** Only a signed-in user can post a greeting.
- **GREET-2** An empty greeting, or one that's only spaces, is rejected.
- **GREET-3** A greeting is stored trimmed, and ending in "!"
  (one is added if it's missing).
- **GREET-4** Each greeting records the user who posted it.
- **GREET-5** Only a signed-in user can read the feed.
- **GREET-6** The "Everyone" view is the same for every signed-in user,
  oldest first.
- **GREET-7** A new greeting appears without a reload
  in every open copy of the page whose view includes it:
  "Everyone", and the poster's own "Mine".
  Live updates need a real Neon branch, so a browser test checks this
  on each Preview.
- **GREET-8** A signed-in user can switch the feed between everyone's
  greetings ("Everyone", the default) and only their own ("Mine"),
  oldest first either way.
- **GREET-9** "Mine" shows only greetings the user posted.
  Whose they are comes from the user's sign-in, never from the request.

<!-- able:begin analytics -->
## Analytics

- `greeting_posted` (no properties):
  do signed-in people post, or only read?

<!-- able:end -->
## Out of scope

- Editing or deleting greetings.
- Showing who posted each one.
- A feed per group.

## Open questions

None.
