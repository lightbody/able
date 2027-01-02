# Setting up `auth`

**For Claude Code.** This is the `auth` Module's part of `PLAYBOOK.md`. Each
heading below names the playbook step it belongs to: when the playbook
reaches that step, and the app has this Module, do that section. The
playbook's ground rules, Terms and "How `request_credential` works" apply
here too.

Sign-in runs on **WorkOS AuthKit**. Most of it is set up by the user in
the WorkOS dashboard, in step 7. Its API keys come at the end of that
step, once the WorkOS project exists: one as a Claude Code Token, so you
can set up and check WorkOS yourself, and one as the CI Token
`WORKOS_API_KEY`, for browser tests.

## Step 2: Account

| Service | What it's for | Sign up |
|---|---|---|
| WorkOS | sign-in (AuthKit) | https://dashboard.workos.com |

## Step 7: WorkOS dashboard

WorkOS has no step you can automate here. The user does it in
**https://dashboard.workos.com**. Give them these steps, in your own
words, in three short parts: find the application, add the addresses,
send the Client ID.

**Only the WorkOS Production environment.** Tell the user that the app
uses WorkOS's **Production** environment for everything: Production and
every Preview sign in against it, sharing one user pool (`WORKOS_CLIENT_ID`
is the Production client ID). WorkOS's Staging and Development
environments aren't used, so nothing needs setting up there, and a Client ID from
them won't work.

**Part 1: find the application.**

1. Open **https://dashboard.workos.com** and sign in.
2. Make sure there's a **Project** for this app. If the dashboard asks
   to create one, name it with the App Name. The
   application lives inside the project.
3. Switch to the **Production** environment with the environment
   switcher at the top left.
4. Open **Applications**, then the app's application, to reach its
   **Application details** page. If there's no application yet, create
   one first. The page has tabs, including **Redirects** and, just to
   its right, **Session**.

**Part 2: add the addresses.** They go into these places on that same
page:

- **Redirects** tab → **Redirect URIs**: both addresses below.
- **Redirects** tab → **Sign-out URIs**: the Production Origin only.
  The app's **Sign out** button doesn't name a return address, so WorkOS
  sends the user to the default sign-out URI. With none set, signing out
  ends on WorkOS's `app-homepage-url-not-found` error page.
- **Session** tab → **Manage** (the CORS allowed origins): both
  addresses below.

The Redirects tab has six address settings: Redirect URIs, Initiate
login URI, Sign-out URIs, Sign-up URL, User invitation URL and Password
reset URL. Tell the user only the first and third are needed, and to
leave the other four empty, so they aren't left wondering.

Then, one address at a time, copied from your message, with **no
trailing slash**: copy it, add it everywhere it goes and save each, and
only then copy the next one. After saving, have the user look at each
saved entry: if it ends in `/`, edit it and delete the slash. This
applies to **every** entry, the Production Origin as much as the
wildcard: WorkOS compares the redirect URI as an exact string, the app
sends the bare origin (`window.location.origin`, which has no trailing
slash), and an entry ending in `/` fails sign-in with
`redirect-uri-invalid`. A slash can creep in from the paste or the form,
so check rather than assume.

1. `<PROD_FRONTEND_ORIGIN>`: into **Redirect URIs**, **Sign-out URIs**
   and **Session → Manage**. Add it to Redirect URIs **first**: WorkOS
   makes the first one the **default**, and the default must be the
   Production Origin, never the Preview wildcard. If another entry is
   marked default, in either list, tell the user to make this one the
   default.
2. Into **Redirect URIs** and **Session → Manage** only:
   `https://pr-*-<App Handle>.<Workers Subdomain>`, for example
   `https://pr-*-todoable.someone.workers.dev`, which covers every PR
   Preview of this app, and none of the user's other apps, which share
   the Workers Subdomain. Never shorten it to `*.<Workers Subdomain>`. Signing out of a Preview lands on Production,
   because the default sign-out URI is Production's. That's expected.

3. Only with `custom-domain`: `https://<Custom Domain>`, into **Redirect
   URIs** and **Session → Manage** only, added last so it isn't the
   default. Adding it now saves the user a trip in step 11, which then
   only adds the Sign-out URI and makes the domain the default. Sign-in
   at the domain still only works once the app has moved to it.

**Part 3: the Client ID.** Last, because it's another copy: on the same
Application details page, near the top, the Client ID (`client_…`) is
shown in grey text. Tapping it copies it. Have the user paste it in
chat. It isn't a secret.

**Verify** each redirect without signing in. Probe both the Production Origin
and an invented Preview origin such as `https://pr-0-<App Handle>.<Workers Subdomain>`:

```bash
curl -s -o /dev/null -w "%{redirect_url}\n" "https://api.workos.com/user_management/authorize?client_id=$CID&redirect_uri=$(python3 -c 'import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=""))' "$ORIGIN")&response_type=code&provider=authkit"
```

A redirect to `error.workos.com/redirect-uri-invalid` means the origin isn't
registered. The usual culprit is a trailing `/` on that entry, Production or
wildcard alike: WorkOS matches exactly, and the app sends the bare
origin. If the origin with a trailing `/` (`$ORIGIN/`) passes but the
version without it fails, that's the cause: have the user edit that
Redirect URI and delete the slash (and check the Sign-out URI and
Session entries for the same address while they're there), then probe
again. Also check the client is real:
`curl -s https://api.workos.com/sso/jwks/$CID` should list at least one
key.

**Then verify the CORS origins**, the other half. The probe above can't
see them, and without one, sign-in works but the session is lost when it
refreshes. Use the same two origins:

```bash
curl -s -o /dev/null -D - -X POST https://api.workos.com/user_management/authenticate \
  -H "Origin: $ORIGIN" -H "Content-Type: application/json" \
  -d "{\"client_id\":\"$CID\",\"grant_type\":\"refresh_token\",\"refresh_token\":\"invalid\"}" \
  | grep -i '^access-control-allow-origin' || echo "NOT ALLOWED: $ORIGIN"
```

The call itself always fails, since the token is invalid. What counts is
the header: WorkOS sends it only for an origin it allows. If one isn't
allowed, it's missing from the **Session** tab → **Manage**, wasn't saved,
or ends in `/`. Don't check with an `OPTIONS` request instead: WorkOS
answers that the same for every origin.

Record the Client ID as `WORKOS_CLIENT_ID` for `.github/deploy.env`.

**Part 4: the WorkOS API keys.** Explain both, then do Claude's first.
WorkOS has no narrower kind of key: each can manage every user in the
WorkOS Production environment. So Claude's is used only for setup and
checks (`SECRETS.md`, "The baseline"), and the CI one only by browser
tests, which make Test Users for each run, already verified, through
WorkOS's API (WorkOS's hosted page asks a browser in CI to prove it's
human, so tests never use it).

WorkOS keys have no scopes, only an expiry, so make **two keys**, one per
step below, at https://dashboard.workos.com/api-keys (check the
environment switcher says **Production**):

- `<App Handle>-claude-code`, with a **short expiry, such as 1 hour**.
  You need it now, for Part 5, and again only when there's new WorkOS
  work: then you ask for a fresh one the same way. Let the user pick a
  longer expiry, or none, if they prefer.
- `<App Handle>-ci`, with a long expiry or none: browser tests need it on
  every run. When it expires, signed-in tests fail with a WorkOS 401, and
  the fix is a new key in the same secret.

1. **Claude Code Token** for `api.workos.com`, following "How
   `request_credential` works" (two turns: the steps, then the card),
   with `display_name` `<App Handle>-claude-code`. Check it with a
   read-only call that prints only the status, which should be `200`:

   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" "https://api.workos.com/user_management/users?limit=1"
   ```

2. **CI Token** `WORKOS_API_KEY`, as in step 6: the user opens
   `https://github.com/<owner>/<repo>/settings/secrets/actions/new`
   (give it filled in) in its own tab, pastes `WORKOS_API_KEY` (from its
   own code block in your message) into **Name**, then the key into
   **Secret**, and taps **Add secret**. It never goes in chat or a card. You can't read it back: the
   Preview's browser tests in step 10 prove it.

**Part 5: the JWT template, which you set.** Tests can give their Test
User a starting state through `POST /e2e/init/:dataset` (Previews only).
The backend lets only Test Users use it, by a claim in their access
token: Test Users are made with private metadata `e2e: "true"`, and a
WorkOS **JWT template** copies it into every token. Tell the user you're
adding it, that it applies to every sign-in in the WorkOS Production
environment, and that real users' tokens simply carry
`"urn:able:e2e": "false"`. Then:

1. Read the current template:
   `curl -s https://api.workos.com/user_management/jwt_template`.
   A 404 means there's none.
2. Write the template you'll send to a file in your scratch directory,
   `jwt-template.liquid`. With none, it's this:

   ```
   {
     "urn:able:e2e": "{{ user.metadata.e2e || 'false' }}"
   }
   ```

   If there is one, there's only one per environment, so add the line to
   it and keep everything else. Show the user the merged template before
   you send it. For example, an existing

   ```
   {
     "urn:myapp:plan": "{{ user.metadata.plan || 'free' }}"
   }
   ```

   becomes

   ```
   {
     "urn:myapp:plan": "{{ user.metadata.plan || 'free' }}",
     "urn:able:e2e": "{{ user.metadata.e2e || 'false' }}"
   }
   ```

   A template is Liquid, not always valid JSON (an unquoted
   `{{ user.email }}` is allowed), so edit it as text.
3. Send it, letting Node build the JSON body so no quoting can break:

   ```bash
   node -e 'process.stdout.write(JSON.stringify({ content: require("fs").readFileSync(process.argv[1], "utf8") }))' \
     <scratch>/jwt-template.liquid \
     | curl -s -X PUT https://api.workos.com/user_management/jwt_template \
         -H "Content-Type: application/json" --data-binary @-
   ```

4. Read it again and check the line is there. WorkOS rejects a template
   it can't parse, so a 200 with the line in place is done. The first
   browser test that loads a dataset, in step 10, proves the claim
   reaches the backend.

## Step 9: Check Production

- `/hello` and `/me` on the backend, without a token, return 401.
- Re-run step 7's authorize probe and CORS check for the Production Origin.

**What the user sees:** the page at `PROD_FRONTEND_ORIGIN` asks them to
sign in. After signing in, it shows the App Name, "Hello from the API!" and
a **Sign out** link. Have them tap **Sign out**: it should land back on the
app's sign-in page.

## Step 10: Check a Preview

Signing in on the Preview's URL works through the wildcard Redirect URI
from step 7. Signing out of a Preview lands on Production, because the
default Sign-out URI is Production's. That's expected.

The Preview's **Browser tests** check makes Test Users with
`WORKOS_API_KEY`. If its signed-in tests fail with "WORKOS_API_KEY isn't
set" or a WorkOS 401, the key is missing or wrong: redo step 7's Part 4.
If a test with a dataset fails with `not_a_test_user`, the JWT template
is missing its line: redo Part 5.

**The smoke user (recommended).** Smoke tests run against Production
after every deploy. Signed out, they can only check the app is up. With a
**smoke user**, they can also check signed-in screens. Explain it and
recommend it. If the user isn't ready, raise it again at the end of setup,
and in later sessions, until they set one up or say no. Then:

1. They sign up on the Production Origin as a new user, with a real inbox
   they control (a plus address works), and a password from their
   password manager.
2. They set the account up the way smoke tests should find it: whatever
   onboarding the app has, and any data the tests will look at. Ask them
   to describe it: that description is what the tests rely on.
3. Ask now what the signed-in smoke tests should prove ("my chores page
   loads", "the wishlist shows my three items"), while the account's
   state is fresh in their mind.
4. Two GitHub secrets, one at a time, as in step 6, at
   `https://github.com/<owner>/<repo>/settings/secrets/actions/new`
   (filled in): `SMOKE_USER_EMAIL`, then `SMOKE_USER_PASSWORD`. The email
   is a secret too, so it never appears in the repo. Neither goes in chat.
5. Write the tests they described, tagged `@smoke` and `@signed-in`, in a
   pull request, with the account's state written down in a comment at
   the top of the file. Smoke tests sign in as the smoke user wherever
   they run, on Previews too (a Preview's database starts as a copy of
   Production's). They should only read. One that changes anything must
   undo it in a `finally`, so the next run finds the same state.
   A Preview whose database was copied before the smoke user existed
   (this very PR's, say) doesn't have its data: see the `e2e` skill's
   "Environment" row for the fix.

Without a smoke user, smoke tests stay signed-out. That's fine.

## Adding it to a live app

Skip this during setup. When the `able` skill adds this Module to an app
that's already in Production, do these sections: Step 2 and Step 7, then
Step 10 on the pull request's Preview, and Step 9 once it's merged.
It needs `backend` first.

- **Step 7:** the user may already have a WorkOS project for this app,
  and the JWT template may have lines of its own: Part 1 and Part 5
  already allow for both. `PROD_FRONTEND_ORIGIN` is the Production
  Origin, so if the app is already on its Custom Domain, that's the
  domain, and Part 2's third item is skipped.
- **What users notice:** everyone has to sign in to see the app, and
  nothing is shown until they do. Tell the user before they merge.

## Limited network access

- Allowlist: `api.workos.com` (step 7's checks) and `workos.com` (docs).
