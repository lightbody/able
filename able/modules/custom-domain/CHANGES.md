# Changes to `custom-domain`

Notes for apps that have this Module, newest first. `able/CHANGES.md`
says how to write an entry.

## 2027-01-01: The domain's DNS has to be on Cloudflare

Part of the core's move to one Cloudflare Worker (`able/CHANGES.md`, same
day), whose steps move the domain.

- **Why:** Cloudflare puts a domain in front of a Worker only when it runs
  the domain's DNS. It makes the DNS record and certificate itself.
- **Touches:** `AGENTS.md` and `SECRETS.md` (the Zone permissions row).
- **Needs from you:** nothing beyond the core's steps, if the DNS is on
  Cloudflare. If it's elsewhere, read "If your domain's DNS isn't on
  Cloudflare" in the core's note before taking any of this.

## 2026-12-30: The domain's token permissions are marked as this Module's

**Why:** the lines about DNS and Zone permissions on Claude's Cloudflare
token were in every app's docs, domain or not. They're now this Module's,
so only apps that have it get them. The `SECRETS.md` row also says it
applies only when the domain's DNS is on Cloudflare in the same account:
otherwise the token has no Zone policy. If yours is elsewhere, you can
leave the row out.

**Touches:** `AGENTS.md` (the Cloudflare entry in the list of Claude Code
Token hosts) and `SECRETS.md` ("The baseline").

**Needs from you:** nothing. The token itself doesn't change.

## 2026-11-12: First notes

Nothing has changed since this Module was written.
