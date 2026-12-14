---
module: auth
provider: WorkOS AuthKit
requires: backend
mentions: workos|authkit|jwks|sign[- ]in|signed[- ]in|sign[- ]out
---

# auth

Sign-in. The frontend signs in with WorkOS AuthKit and sends a bearer token
with every backend call; the backend checks it against WorkOS's JWKS.
It also brings the request context (`AppContext`), which holds what routes
need to check a token, and later the database.

## Files

- `backend/src/auth.ts`
- `backend/src/context.ts`
- `backend/src/routes/me.ts`
- `backend/src/routes/e2e.ts`
- `backend/src/e2e/datasets.ts`
- `backend/test/e2e.test.ts`
- `backend/test/auth.test.ts`
- `backend/test/support/auth.ts`
- `frontend/src/auth.tsx`
- `frontend/src/authReturn.ts`
- `frontend/src/pages/Landing.tsx`
- `frontend/.env.local.example`
- `e2e/support/sign-in.ts`
- `e2e/support/delete-test-users.ts`
- `e2e/tests/auth.spec.ts`

## npm dependencies

- `backend`: `jose`
- `frontend`: `@workos-inc/authkit-react`

## Deploy

- `deploy.env`: `WORKOS_CLIENT_ID`.
- CI Token: `WORKOS_API_KEY`, used only by browser tests to make Test
  Users. Claude Code Token host: `api.workos.com`, for WorkOS setup (the
  JWT template) and checks.
