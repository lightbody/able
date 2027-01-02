#!/usr/bin/env node
// Prints the secret one deploy's Worker and backend share, worked out from
// the FLY_API_TOKEN CI Token and the backend app's name:
//
//   FLY_API_TOKEN=... node .github/scripts/edge-secret.mjs <Fly app>
//
// The two deploy from different jobs, and both work out the same value. Each
// app gets its own, so a Preview's is no use against Production. It can't be
// turned back into the token, which never leaves CI, and whoever has the token
// controls the backend anyway.

import { createHmac } from "node:crypto";

const app = process.argv[2];
const key = process.env.FLY_API_TOKEN ?? "";
if (!app) {
  console.error("usage: FLY_API_TOKEN=... node .github/scripts/edge-secret.mjs <Fly app>");
  process.exit(2);
}
if (key.length < 32) {
  console.error(
    `::error::The FLY_API_TOKEN secret is ${key ? "shorter than 32 characters" : "missing"}. Add it in the repo's Actions secrets (SECRETS.md, "The CI Tokens").`,
  );
  process.exit(1);
}
console.log(createHmac("sha256", key).update(`edge-secret:${app}`).digest("hex"));
