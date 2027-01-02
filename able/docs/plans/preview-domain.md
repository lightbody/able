# Plan: Previews on the app's own domain

Status: draft, awaiting approval
Issue: #168

This Plan is the first commit of its PR, which stays a draft.
No code is written until the Plan is approved,
by a review or a line comment saying so.
The Plan is deleted in the last commit
before the PR is marked ready for review.

## Goal

An app with a Custom Domain gets its Previews on that domain too,
at addresses like `https://pr-8.previews.example.com`.
Today they're at `https://pr-8-<App Handle>.<account>.workers.dev`.
An app without a Custom Domain stays as it is.

## How it works

- Cloudflare can attach a domain to a Worker for Previews only.
  Every Preview `pr-<n>` then answers at `pr-<n>.<that domain>`.
  Cloudflare makes the wildcard DNS record and the certificate itself.
- We call that domain the **Preview Domain**, a new Term.
  It's one new line in `.github/deploy.env`, `PREVIEW_DOMAIN`,
  which only apps with `custom-domain` have.
- It's attached once, by Claude through Cloudflare's API,
  never by a deploy.
  Deploys already leave a Worker's domains alone,
  so the CI Token needs no new permission.

## Approach

### The address

- **Standard with `custom-domain`, not an option** (question 1).
- **The name** (question 2): `previews.example.com`
  when the app is on the bare domain `example.com`, and
  `todoable-previews.example.com`
  when it's on `todoable.example.com`.
  - A Preview Domain belongs to one Worker,
    so two apps on `example.com` can't both use
    `previews.example.com`.
  - Both names put Previews at the depth the issue's trial used.
    Cloudflare's docs say deeper names may need
    its paid certificate product.
- **One script works out a Preview's address,**
  `.github/scripts/preview-origin.mjs`.
  `frontend.yml` and `preview.yml` each build it themselves today.
  From it come the link in the PR comment,
  the address the browser tests use,
  and the origin the Preview's backend accepts.
- **Previews' `workers.dev` addresses are turned off**
  once `PREVIEW_DOMAIN` is set (question 3),
  as Production's already is once it has its own domain.

### Search engines

- Cloudflare adds `X-Robots-Tag: noindex` only on `workers.dev`.
- The "Deploy the Preview" job adds it instead,
  to the `_headers` file of the built page,
  after any rules the app has there.
  It does so for every Preview, whatever its address.
  Production's deploy never runs that step.
- Cloudflare applies `_headers` to files only,
  so `/api` answers don't get the header.
  They're data, and nothing links to them.

### The other services

- **WorkOS** (`auth`): `https://pr-*.<Preview Domain>` goes in
  Redirect URIs and in the allowed origins,
  in place of the `workers.dev` wildcard.
  WorkOS's docs allow a wildcard with a prefix in that position.
- **Grafana** (`observability`): `https://*.<Preview Domain>`
  goes in the Faro app's `corsOrigins`.
- **Neon** (`postgres`): nothing.
  The issue lists it, but each Preview's branch
  already allows any origin.
- **Limited network access:** `*.<Preview Domain>`
  joins the allowlist.

### New apps

- The Preview Domain is attached in step 5 (question 4),
  while Claude's Cloudflare token can still change the Worker.
  So step 10 tests Previews at their final address,
  and WorkOS gets one wildcard, not two.
- Production still moves to its domain last, in step 11.
- Before attaching, Claude checks nothing uses the name,
  or anything under it, in the domain's DNS.

### Live apps

The change notes give this order:

1. Claude's Cloudflare token gets **Workers → Admin**.
   Claude attaches the Preview Domain,
   and the token goes back to its Baseline.
2. The owner adds the new WorkOS addresses, and the Grafana one,
   keeping the old ones for now.
3. A pull request adds `PREVIEW_DOMAIN`.
   Its own Preview is already at the new address.
4. Merging it turns the old addresses off.
   Pull requests already open need one more push
   to get a Preview at the new address.
5. The old WorkOS and Grafana addresses come off.

An app can also skip the change, and nothing breaks.
Its users notice nothing either way.

## Worth knowing

- **Previews become part of the owner's own site.**
  `workers.dev` keeps each account's addresses apart in browsers.
  A Preview under `example.com` can set cookies
  that `example.com` also receives.
  Able itself sets no cookies, and keeps the sign-in session
  in storage only its own address can read.
  Only people who can push to the repo get a Preview.
  The change notes will say this,
  for apps that added cookies of their own.
- **The domain's Cloudflare rules now cover Previews.**
  A bot-blocking rule could also stop the browser tests,
  as it could already for the smoke tests on Production.
- **The first certificate takes a few minutes.**
  The issue's trial saw about 2.5.
  Setup waits for it, and the browser tests
  already wait up to 15 minutes for a Preview to answer.

## Files

- `.github/deploy.env`: `PREVIEW_DOMAIN`,
  in a `custom-domain` block.
- `.github/scripts/preview-origin.mjs`: new, with a test.
- `.github/workflows/frontend.yml`, `preview.yml`:
  use the script, add the header,
  and say what to check when Cloudflare
  doesn't list the address.
- `frontend/worker/config.ts` and its test:
  `workers.dev` Previews are off when `PREVIEW_DOMAIN` is set.
- `able/modules/custom-domain/`: `SETUP.md`, `MODULE.md`,
  which now has settings as well as steps, and `CHANGES.md`.
- `able/modules/auth/SETUP.md`,
  `able/modules/observability/SETUP.md`
  and `observability/faro-app.yaml`: which addresses to add.
- `PLAYBOOK.md` (Terms, steps 5, 8 and 10), `README.md`,
  `SECRETS.md`, `AGENTS.md`: the new address.
- `able/README.md`, and `able/CHANGES.md` for the header
  and the script.

Nothing changes in the teardown or the daily sweep:
they delete Previews by name, not by address.

## Verification

- Tests: the script with and without `PREVIEW_DOMAIN`,
  and the Worker's config with each.
- `able/check.sh` for `none`, `custom-domain`,
  `auth,backend` and `all`, then every combination in CI.
- On a real app (question 5): a Preview at the new address
  with browser tests passing, `noindex` on its pages
  and not on Production's, sign-in, browser telemetry,
  the old address off after the merge,
  and a later deploy leaving the Preview Domain attached.

## Open questions

1. Standard for every app with `custom-domain`, or an option?
2. What should the Preview Domain be called?
3. Should Previews' `workers.dev` addresses be turned off?
4. Attach it in step 5, or with Production's domain in step 11?
5. Who tries it on a real app, and when?
