# Setting up `custom-domain`

**For Claude Code.** This is the `custom-domain` Module's part of `PLAYBOOK.md`. Each
heading below names the playbook step it belongs to: when the playbook
reaches that step, and the app has this Module, do that section. The
playbook's ground rules, Terms and "How `request_credential` works" apply
here too.

Production on a domain of the user's own, whose DNS is on Cloudflare. This
Module has no code: it's these steps, and two read-only permissions on the
Cloudflare Claude Code Token.

## Step 1: Ask

Ask now, not later: the answer decides which permissions the Cloudflare
token needs in step 4, and creating it with the right ones the first time
saves the user a second trip to Cloudflare. Ask which domain, e.g.
`todoable.example.com`.

Then find out where its DNS is, without asking: look up the apex domain's
NS records (`dig +short NS <apex>`, or
`curl -s -H 'accept: application/dns-json' 'https://cloudflare-dns.com/dns-query?name=<apex>&type=NS'`).
Nameservers ending in `.ns.cloudflare.com` mean the DNS is on Cloudflare.
Then the user already has a Cloudflare account, so leave Cloudflare out of
step 2's sign-up table, and confirm in one line that the app should use
that same account: a domain only works in the account it's in.

**If the DNS is somewhere else,** the domain can't be used yet: Cloudflare
puts a domain in front of a Worker only when it runs the domain's DNS. Say
so now, and let the user choose:

1. **Start without it** (recommended). The app works fully at its
   `workers.dev` address, and "Adding it to a live app" adds the domain
   whenever it's ready.
2. **Move the domain's DNS to Cloudflare** first. It's free, and the
   domain stays registered where it is. The user adds the domain at
   https://dash.cloudflare.com (**Add a domain**, the Free plan).
   Cloudflare copies the DNS records it finds, and **the user compares
   them with the old provider's list before going on**. It can miss some,
   and a missing one stops what it was for: email (`MX`, and the `TXT`
   records for SPF, DKIM and DMARC) is the one people notice. If DNSSEC is
   on at the registrar, they turn it off first. Then they change the
   nameservers at the registrar to the two Cloudflare shows. It can take
   up to a day to switch.
3. **Use another domain** that's already on Cloudflare.

Tell them in a sentence or two how it goes, so they aren't left wondering
when it'll come up: the app first goes live on its `workers.dev` address, and
the domain is switched on **last** (step 11), once Production and Previews
are tested, so a domain problem can't be mistaken for anything else.

## Step 4: Claude Code Token

The Cloudflare token gets a **Zone policy** for the domain's zone, as the
playbook's Cloudflare token steps describe. Check it after the card:
`GET /client/v4/zones?name=<apex>` lists the zone, in the same account.

## Step 9: Check Production

Remind the user in one line that the Custom Domain isn't forgotten: it's
switched on in step 11, after Previews.

## Step 11: Switch it on

Use the domain from step 1. Before starting, remind the user in one line
what changes: the app moves to the domain, and Production's
`workers.dev` address is turned off. Previews stay on `workers.dev`.

1. **Attach the domain.**
   - **Limited network only:** first add `<domain>` to the allowlist
     ("Limited network access", at the end of the playbook).
   - Find the zone with `GET /zones?name=<apex>`, then see what the name
     is used for today: `GET /zones/<zone id>/dns_records?name=<domain>`.
     Look only at `A`, `AAAA` and `CNAME` records. If there's one,
     something is already there: show the user what it is, and go on only
     once they've said it can go and deleted it (**DNS → Records** for the
     domain). Every other type stays, whatever it says: `MX` and `TXT`
     records carry the domain's email, and don't get in the Worker's way.
   - `PUT /accounts/$A/workers/domains` with
     `{"hostname":"<domain>","service":"<App Handle>"}`. Cloudflare makes
     the DNS record and the certificate itself. It needs **Workers →
     Admin**, which the token has until step 12. If it's refused even so,
     Cloudflare's docs also ask for **Workers Routes → Edit** on the
     domain's zone: the user adds it to the Zone policy for this call,
     and removes it after.
   - If that's refused too, the user does it: **Workers & Pages →
     `<App Handle>` → Settings → Domains & Routes → Add → Custom domain**.
   - Check with `GET /accounts/$A/workers/domains?hostname=<domain>`, then
     that `https://<domain>` serves the app's `<title>`. The certificate
     can take a few minutes.
2. **You:** set `PROD_FRONTEND_ORIGIN=https://<domain>` in
   `.github/deploy.env` and push. The deploy also turns off Production's
   `workers.dev` address, so nobody can go round rules set on the domain.
   With `postgres`, also do that Module's "Step 11" section.
3. **With `auth`, the user:** in WorkOS (**Production** environment → **Applications** →
   the app's **Application details**), add `https://<domain>` under
   **Redirects → Sign-out URIs**. Step 7 already added it under
   **Redirects → Redirect URIs** and **Session → Manage**; if it's
   missing from either, add it there too. Have them make it the **default** in both
   Redirect URIs and Sign-out URIs, since it's now the Production
   Origin. As in step 7, it goes in with no trailing slash, and they
   check each saved entry for one. Then have them sign in at the domain and tap **Sign out**:
   it should land back on the app. Tell them to leave the `workers.dev` entries in
   place: the wildcard one still serves every Preview. You verify it
   with the authorize probe and the CORS check (step 7, **Verify**).
4. **Check** the app's address is now only the domain: once the deploy
   from item 2 is done, `https://<App Handle>.<Workers Subdomain>` no
   longer serves it.

With `observability`, also do that Module's "Step 11" section.

## Step 12: Narrow the Cloudflare token

Nothing extra here: the token's **Zone** policy is read-only from the
start, and stays.

## Adding it to a live app

Skip this during setup. When the `able` skill adds this Module to an app
that's already in Production, do Step 1, Step 4 and Step 11.

- **Step 4:** the Cloudflare Claude Code Token is at its Baseline, with
  no Zone policy. Add one, with **DNS → Read** and **Zone → Read**: that
  stays, as part of the Baseline for an app with a Custom Domain (adding
  this Module brings its row into `SECRETS.md`). Attaching the domain also
  needs **Workers → Admin** for that one call: follow `SECRETS.md`,
  "Widening a token for a task", and go back to **Metadata Read** straight
  after.
- **Step 11, item 2:** the new `PROD_FRONTEND_ORIGIN` goes in a pull
  request like any other change, not a push to `main`.
- **Order:** attach the domain before the pull request merges, since its
  merge turns off Production's `workers.dev` address.
- **What users notice:** the app moves to the domain, the `workers.dev`
  address stops working, and people sign in again. Tell the user before
  they merge.

## Limited network access

- Allowlist: the Custom Domain itself, added at the start of step 11.
