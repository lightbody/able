---
module: custom-domain
provider: Cloudflare
requires:
mentions: \bDNS\b
---

# custom-domain

Production on the user's own domain. This module is setup steps only: the
playbook's Custom Domain step, and the read-only Zone permissions on the
Cloudflare Claude Code Token. It owns no files,
only a few marked lines about those permissions, in `AGENTS.md` and
`SECRETS.md`.

## Files
