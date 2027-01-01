#!/usr/bin/env node
// Prints the secret one deploy's Worker and backend share, worked out from
// the EDGE_SECRET CI Token and the backend app's name:
//
//   EDGE_SECRET=... node .github/scripts/edge-secret.mjs <Fly app>
//
// The two deploy from different jobs, and both work out the same value. Each
// app gets its own, so a Preview's is no use against Production.

import { createHmac } from "node:crypto";

const app = process.argv[2];
const key = process.env.EDGE_SECRET ?? "";
if (!app) {
  console.error("usage: EDGE_SECRET=... node .github/scripts/edge-secret.mjs <Fly app>");
  process.exit(2);
}
if (key.length < 32) {
  console.error(
    `::error::The EDGE_SECRET secret is ${key ? "shorter than 32 characters" : "missing"}. Add it in the repo's Actions secrets (SECRETS.md, "The CI Tokens").`,
  );
  process.exit(1);
}
console.log(createHmac("sha256", key).update(app).digest("hex"));
