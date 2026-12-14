# Setting up `observability`

**For Claude Code.** This is the `observability` Module's part of `PLAYBOOK.md`. Each
heading below names the playbook step it belongs to: when the playbook
reaches that step, and the app has this Module, do that section. The
playbook's ground rules, Terms and "How `request_credential` works" apply
here too.

Telemetry goes to a **Grafana Stack** on Grafana Cloud: Faro from the
frontend, and OpenTelemetry from the backend when the app has `backend`.
The browser's exceptions go through a small proxy on the frontend's own
origin first, which maps their minified stacks back to the source with an
index kept in a Cloudflare R2 bucket (steps 5 and 6).

## Step 1: Region

A Grafana Cloud region matters only if the user creates a new Grafana
Stack: suggest the one from the playbook's Region Trio table. An existing
stack is fine wherever it is.

## Step 2: Account and Grafana Stack

| Service | What it's for | Sign up |
|---|---|---|
| Grafana Cloud | Observability: traces, logs and metrics | https://grafana.com (**Create free account**) |

**Grafana Cloud: one Grafana Stack for all of the user's apps is the
norm.** Each app's telemetry is labelled with its App Handle, so apps
sharing a stack stay apart. If the user already has a stack, use it. If
they're new to Grafana Cloud, sign-up creates their first stack: any name
they like works (it becomes `<name>.grafana.net`, so something general,
such as their own name, suits a stack they'll reuse), and they pick the
Grafana Cloud region from the Region Trio rather than the default. Either
way, ask for the stack's URL, `https://<stack slug>.grafana.net`: it's
`GRAFANA_STACK_URL`, and isn't a secret, so chat is fine. Check that
`GET <url>/api/health` answers. A 404 or 503 there can be passing: retry
two or three times, a few seconds apart, before asking the user to check
the address. **Limited network only:** add the stack's
host to the allowlist first.

## Step 4: Claude Code Token

If the Agent Environment already has a credential for the Grafana Stack's
host, check it: `GET <stack>/api/user` shows a service-account login
(`sa-…`), `GET <stack>/api/datasources` lists data sources with the **UIDs**
`grafanacloud-logs`, `grafanacloud-traces` and `grafanacloud-prom` (match
on `uid`: their names start with the stack's slug), **and**
`GET <stack>/api/access-control/user/permissions` includes
`grafana-kowalski-app.apps:write` (the Frontend Observability role step 5
needs). A 403 on `/api/datasources`, with `folders:read` as the only
permission, means the role is still **None**: the role change wasn't saved
with **Update**. Either way the token is fine: have the user fix the roles
(step 3 of the steps below) and tap **Update**, no new card.

**Grafana token** (Viewer, plus one setup role until step 5)

A service account on the Grafana Stack from step 2. Its Baseline is
**Viewer**: Claude can read the app's telemetry but change nothing. Step 5
also creates the app's Faro app, which needs **Frontend Observability →
Editor**, so add that now too; step 5 removes it as soon as the app
exists. Tell the user that in one line, then give these steps:

1. Open `https://<stack slug>.grafana.net/org/serviceaccounts`
   (**Administration → Users and access → Service accounts**) and tap
   **Add service account**. You're creating it; it doesn't exist yet.
2. **Display name:** `<App Handle>-claude-code`, and tap **Create**.
3. On its page, set the roles. Grafana starts it at **None**, which can't
   read anything:
   1. Change **None** to **Viewer**.
   2. In the same **Role** picker, also add **Frontend Observability →
      Editor**. (The basic **Editor** role isn't enough.)
   3. Tap **Update**. This is easy to miss: Grafana doesn't save a role change until you tap **Update**.
      Check the page now shows **Viewer** plus the Frontend
      Observability role.
4. Still on its page, tap **Add service account token**. Name:
   `<App Handle>-claude-code`. **No expiration** is fine: after step 5 it
   only reads. Tap **Generate token**.
5. It's shown **only once**. Copy the `glsa_…` value and tell Claude it's
   copied.

**After the user confirms:** call `request_credential` with the stack's
host (`<stack slug>.grafana.net`). They paste the token into the card.

## Step 5: Provision

Do this after the playbook's core step 5 has created the Pages project:
the Faro app needs the Pages Subdomain.

Two things in the repo aren't filled in until step 8, and this step needs
them now:

- `scripts/gcx` reads the stack's address from `.github/deploy.env`,
  which is still empty. Until step 8, pass it in:
  `GRAFANA_SERVER=https://<stack slug>.grafana.net scripts/gcx …`.
- `observability/faro-app.yaml` still names the app `myapp-frontend`.
  Change both names in it to `<App Handle>-frontend` before creating the
  Faro app. Step 8's rename then leaves the file alone.

**Grafana: the OTLP endpoint and instance ID.** Derive them; don't ask
the user. Both come from the Grafana Stack, through Claude's token:

```bash
STACK=https://<stack slug>.grafana.net
curl -s $STACK/bootdata -H "Authorization: Bearer x" | jq -r '.settings.openFeatureContext.stackId'   # GRAFANA_OTLP_INSTANCE_ID
curl -s $STACK/api/datasources/uid/grafanacloud-prom -H "Authorization: Bearer x" | jq -r .url
#   The host names the region, e.g. …prod-us-east-0… -> prod-us-east-0. The
#   rest of the host's shape varies from stack to stack.
#   GRAFANA_OTLP_ENDPOINT=https://otlp-gateway-<region>.grafana.net/otlp
```

**Grafana: the Faro app** (frontend telemetry). Create it now that the
Pages Subdomain is known, with the Frontend Observability role step 4
added. Set `corsOrigins` in `observability/faro-app.yaml` to the Production
Origin and `https://*.<Pages Subdomain>`. Add the Custom Domain too, if
the user chose one; allowing it early is harmless. Run
`scripts/gcx frontend apps create -f observability/faro-app.yaml` (step 8
commits the file). `scripts/gcx frontend apps get <App Handle>-frontend -o json`
returns a **list** with the one app: `GRAFANA_FARO_URL` is
`<.[0].spec.collectEndpointURL>/<.[0].spec.appKey>`, and `.[0].metadata.name`
is the app's **slug-id**, `<App Handle>-frontend-<id>` (e.g.
`myapp-frontend-6445`). Updates need the slug-id, not the plain name, so
note it. The key isn't a secret: it ships in the
bundle.

Then narrow the Grafana token to its Baseline straight away, with nothing
to copy: have the user open `<App Handle>-claude-code` on the Grafana
Stack's **Service accounts** page, remove **Frontend Observability →
Editor** in its **Role** picker, leaving **Viewer**, and tap **Update**
(the change isn't saved otherwise). Check:
`scripts/gcx frontend apps update <slug-id> -f observability/faro-app.yaml`
(the whole, unchanged spec, so it changes nothing even if allowed) must now
fail with `missing grafana-kowalski-app.apps:write`. Don't test with any
other update.

### The source map bucket

A Cloudflare R2 bucket holds the index of each deploy's frontend chunks, which the
telemetry proxy uses to map a browser error's stack back to the source.
You create it, with the **Workers R2 Storage → Edit** permission the
playbook's step 4 put on Claude's Cloudflare token for this (step 12
removes it). Tell the user in one line what it's for.

`$A` is `CLOUDFLARE_ACCOUNT_ID`.

```bash
CF=https://api.cloudflare.com/client/v4/accounts/$A/r2/buckets
curl -s -X POST $CF -H "Authorization: Bearer x" -H "Content-Type: application/json" \
  -d '{"name":"<App Handle>-telemetry"}'
curl -s -X PUT $CF/<App Handle>-telemetry/lifecycle -H "Authorization: Bearer x" \
  -H "Content-Type: application/json" -d '{"rules":[
  {"id":"production","enabled":true,"conditions":{"prefix":"production/"},
   "deleteObjectsTransition":{"condition":{"type":"Age","maxAge":7776000}}},
  {"id":"previews","enabled":true,"conditions":{"prefix":"preview/"},
   "deleteObjectsTransition":{"condition":{"type":"Age","maxAge":1209600}}},
  {"id":"Default Multipart Abort Rule","enabled":true,"conditions":{"prefix":""},
   "abortMultipartUploadsTransition":{"condition":{"type":"Age","maxAge":604800}}}]}'
curl -s $CF/<App Handle>-telemetry/lifecycle -H "Authorization: Bearer x"   # check: the three rules
```

- `maxAge` is in seconds: 90 days for `production/`, 14 for `preview/`.
  Every deploy uploads its indexes again, so these only remove what no
  deploy serves any more. The `PUT` replaces every rule the bucket has,
  so it repeats R2's default rule for unfinished uploads.
- If the `POST` says R2 isn't enabled, the user turns it on once:
  `https://dash.cloudflare.com/<CLOUDFLARE_ACCOUNT_ID>/r2/overview`,
  filled in (**Storage & databases → R2 Object Storage**). It needs a
  payment method on file even for the free tier; this bucket stays far
  inside it, at a few kilobytes per deploy. Then run the `POST` again.
- An authentication error means the token lacks R2 Edit: have the user
  add it (**⋯ → Edit** on `<App Handle>-claude-code`, the Account
  policy), with no new card.
- If the bucket already exists (from an earlier attempt), check its
  rules and keep it.

Record `TELEMETRY_BUCKET` (`<App Handle>-telemetry`). The upload's token
is a CI Token: "The source map upload token" in step 6.

**An app that already has this Module** has its Claude Code Token at
the Baseline, without R2. Widen it for this one task, as `SECRETS.md`
says ("Widening a token for a task"), rather than sending the user to
make the bucket by hand: one checkbox now, one later, and Claude does the
rest.

1. Say why, and name the one permission: **Workers R2 Storage → Edit**,
   added to the Account policy of `<App Handle>-claude-code`
   (https://dash.cloudflare.com/profile/api-tokens → **⋯ → Edit**). The
   value doesn't change, so there's no card. Don't **Roll** it.
2. Check with `GET $CF`: it lists the account's buckets. If
   `<App Handle>-telemetry` is there already (an earlier attempt), check
   its rules and keep it; otherwise run the calls above.
3. Back to the Baseline straight away: the user removes **Workers R2
   Storage** from the token and saves. Check that `GET $CF` is now
   refused (an authentication error, not a list).

Only if the user won't widen the token do they make the bucket in the
dashboard: **Create bucket** on the R2 overview page above, named
`<App Handle>-telemetry`, location **Automatic**, storage class
**Standard**; then in the bucket, **Settings → Object lifecycle rules**,
two rules that delete uploaded objects after an age: `production`
(prefix `production/`, 90 days) and `previews` (prefix `preview/`, 14
days).

### The Grafana values

Record `GRAFANA_STACK_URL`, `GRAFANA_OTLP_ENDPOINT`,
`GRAFANA_OTLP_INSTANCE_ID` and `GRAFANA_FARO_URL` for
`.github/deploy.env`.

## Step 6: CI Tokens

### The source map upload token

**`R2_UPLOAD_SECRET`**: lets CI upload the source map indexes, and can
touch only the bucket from step 5. Cloudflare allows a token that
narrow only for R2's S3-compatible API, so it's an **R2 API token**, not
one from the account's API tokens page. It comes with two values: the
**Access Key ID** isn't a secret and goes in `.github/deploy.env`; the
**Secret Access Key** is the GitHub secret.

1. Open `https://dash.cloudflare.com/<CLOUDFLARE_ACCOUNT_ID>/r2/api-tokens`,
   filled in (**R2 Object Storage → Manage API tokens**). Tap **Create
   Account API token**.
2. **Token name:** `<App Handle>-ci-r2`. Not `<App Handle>-ci`: that's
   already the name of the account API token behind
   `CLOUDFLARE_API_TOKEN`, and Cloudflare lists both together.
3. **Permissions:** **Object Read & Write**. **Specify bucket(s):**
   **Apply to specific buckets only**, and pick `<App Handle>-telemetry`.
   **TTL:** Forever. No IP filtering.
4. Tap **Create Account API Token**. The page shows the values once.
5. Copy the **Access Key ID** and paste it in chat. It isn't a secret:
   like a username, it does nothing without the Secret Access Key, and
   it's committed in `.github/deploy.env`. (If the user would rather not,
   they can add it to `deploy.env` themselves.) Record it as
   `TELEMETRY_R2_ACCESS_KEY_ID`.
6. Copy the **Secret Access Key** (not the **Token value**) into the
   GitHub secret `R2_UPLOAD_SECRET`, the last thing they copy.

Without these, deploys still run, with a warning, and every browser
error is fingerprinted as `unmapped`.

### The Grafana token

Only with `backend`: **`GRAFANA_OTLP_TOKEN`** lets the backend send its
telemetry. A static site's telemetry comes from the browser, which needs
no token for it.

**`GRAFANA_OTLP_TOKEN`**: write-only, so the backend can send telemetry
to the Grafana Stack. Give the user the direct link: build it from
`GET <stack>/bootdata` → `.settings.openFeatureContext` (`gcomOrgSlug`
and `stackId`).
1. Open `https://grafana.com/orgs/<gcomOrgSlug>/stacks/<stackId>/otlp-info`,
   filled in. (By menu: grafana.com → **My Account** → the stack's
   **OpenTelemetry** tile → **Configure**.)
2. Under **Password / API Token**, tap **Generate now**. Name:
   `<App Handle>-ci`. Leave the scopes as they are: they're preset and
   write-only.
3. Copy the token (it starts with `glc_`). Ignore any ready-made
   `Authorization: Basic …` or `OTEL_…` snippets on that page: the
   deploy builds the header itself.

## Step 9: Check Production

Check with the `observability` skill, after the user has used the page:

- **Frontend:** Faro events (`session_start`, page load, Web Vitals) under
  `service_name="<App Handle>-frontend"`.

With `backend`, also:

- **Logs:** backend lines for those requests, with
  `deployment_environment_name="<App Handle>"` (Production's label), each with a
  `trace_id` (the first lines can take a few seconds). If there are none,
  look for a "Telemetry is off" warning in the backend deploy's log: it
  means `GRAFANA_OTLP_TOKEN` is missing or wrong.
- **Traces:** `scripts/gcx traces get <trace_id>` for the
  `POST /greetings` request shows the browser's `POST`, the backend's
  `POST /greetings` and its Postgres `INSERT`, in one trace.
- **Metrics,** after up to a minute (they're exported every 60s):
  `http_server_request_duration_seconds_count` for that route.
- **Frontend:** Faro events (`session_start`, page load, Web Vitals) under
  `service_name="<App Handle>-frontend"`.

Without `postgres` there's no `POST /greetings`: use the `GET /hello`
request instead, whose trace shows the browser's `GET` and the backend's
`GET /hello`.

## Step 10: Check a Preview

The Preview's telemetry arrives labelled
`deployment_environment_name="<App Handle>-pr<n>"`. With `backend`, the PR
comment's Telemetry row links to the Grafana Stack.

Check the telemetry proxy too:

- The frontend deploy's log shows the source map indexes uploaded, with
  no warning.
- Have the user open the Preview and run, in the browser's console,
  `setTimeout(() => { throw new Error("telemetry proxy check") })`. Its
  Loki line (`kind=exception`) should carry `context_error_fingerprint`
  and `context_error_fingerprint_layer`, and its trace an `exception`
  span with status ERROR. (A console error has no frames from the app's
  chunks, so it lands on the `type` layer.)

## Step 11: Custom Domain

The Custom Domain should already be in `observability/faro-app.yaml`'s
`corsOrigins` (step 5). If it isn't, add it and update the Faro app,
widening for that task as step 5 did (Frontend Observability → Editor, then
back to the Baseline and check). Until then, the browser's telemetry from
the Custom Domain is refused; the app itself is unaffected.

## Done

Tell the user where to see the app's telemetry (the Grafana Stack's URL),
and that later sessions read it through the `observability` skill to build
features and fix bugs. With `backend`, offer, in one line, Fly's own
metrics (machine CPU, memory and restarts, and Fly's edge view of
requests) in Grafana as well. If the user wants them, follow README
"Observability" ("Fly's metrics"): it needs the **Data sources → Writer**
role for the task, and a Fly org token that the user pastes into Grafana,
never into a card.

## Adding it to a live app

Skip this during setup. When the `able` skill adds this Module to an app
that's already in Production, do these sections: Step 1 (only for a new
Grafana Stack), 2, 4, 5, 6, then Step 10 on the pull request's Preview,
and Step 9 once it's merged.

- **Step 5:** `.github/deploy.env` is already filled in, but its
  Grafana values aren't until this Module's pull request adds them, so
  pass `GRAFANA_SERVER` to `scripts/gcx` as Step 5 says.
  `observability/faro-app.yaml` already has the App Handle (the skill
  renames it on the way over): check, and skip that edit. If the app is
  already on its Custom Domain, `PROD_FRONTEND_ORIGIN` is the domain, so
  Step 11 is done with it.
- **What users notice:** nothing.

### Readable browser stacks, for an app that already has this Module

An app that has this Module from before the telemetry proxy gets it from
the `able` skill. The code needs nothing from the user, but the index
upload does, once: "The source map bucket" in Step 5, by its steps for
an app that already has this Module (Claude makes the bucket, with the
token widened for the task), then "The source map upload token" in
Step 6. Skip the rest of both steps. Do them once
the user has taken the change and before the pull request opens, so the
two values in `.github/deploy.env` arrive with it; if the user would
rather wait, the pull request works without them and they can follow in
a later commit.

Why a bucket and a token: mapping a minified stack back to the source
needs each deploy's source maps, and publishing them would ship the
app's source to every visitor. So CI builds a small index from them,
deletes the maps, and uploads the index to a private Cloudflare R2 bucket that only
the telemetry proxy reads. The upload needs a token, and Cloudflare can
limit one to a single bucket only through R2's own token page, so it's a
separate token from `CLOUDFLARE_API_TOKEN`.

Once the token is widened, Claude can see whether the bucket already
exists (from an earlier attempt, say); don't ask the user. A
`SOURCEMAP_INDEXES` binding in the Cloudflare Pages project's
`deployment_configs`
is a sign of one: an earlier deploy of this change wrote it, not the
dashboard. If it exists, check its lifecycle rules and keep it; make the
upload token either way. Set
`TELEMETRY_BUCKET` and `TELEMETRY_R2_ACCESS_KEY_ID` together, or neither:
the bucket is bound only when both are there.

Before the steps, tell the user what they get:

- browser errors in Grafana with the source's files, functions and lines,
  instead of minified code;
- one fingerprint per bug, so the health check files one issue per bug,
  finds it again, and reopens it if a fixed bug comes back;
- Grafana's Frontend Observability Errors page grouping by the same
  fingerprint.

And what it asks of them: about five minutes in Cloudflare's dashboard
(R2 Edit on Claude's token for a moment, and the upload token),
and a payment method on file if R2 isn't on yet, even though this stays
far inside the free tier. It's optional: without it, deploys warn and
browser errors are fingerprinted as `unmapped`, and everything else
works. Then check on the pull request's Preview: the Frontend deploy's
log shows the indexes uploaded with no warning, and an error thrown from
the browser's console arrives with `context_error_fingerprint` (Step 10).
That works signed out: telemetry starts before sign-in.

## Limited network access

- Allowlist: the Grafana Stack's host (`<stack slug>.grafana.net`), added
  in step 2, before the first call to it. Also `github.com` and
  `release-assets.githubusercontent.com`: `scripts/gcx` downloads
  Grafana's CLI from GitHub releases on first use.
