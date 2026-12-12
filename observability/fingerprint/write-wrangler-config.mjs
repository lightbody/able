#!/usr/bin/env node
// Prints the frontend's wrangler.toml, the telemetry proxy's config
// (frontend/functions/telemetry/collect.ts), from deploy.env's values in the
// environment. frontend.yml runs it just before `wrangler pages deploy`:
//
//   node observability/fingerprint/write-wrangler-config.mjs > frontend/wrangler.toml
//
// Production deployments read their indexes from production/ in the bucket,
// and Previews from preview/. The bucket is bound only once both
// TELEMETRY_BUCKET and TELEMETRY_R2_ACCESS_KEY_ID are set: the user sets
// them together, after making the bucket and its token, so one alone means
// the setup isn't finished, and binding a bucket that may not exist could
// fail the deploy. Without the binding the proxy still forwards exceptions,
// fingerprinted as unmapped.

const {
  CLOUDFLARE_PAGES_PROJECT,
  GRAFANA_FARO_URL = "",
  TELEMETRY_BUCKET: bucket = "",
  TELEMETRY_R2_ACCESS_KEY_ID: keyId = "",
} = process.env;
if (!CLOUDFLARE_PAGES_PROJECT) {
  console.error("CLOUDFLARE_PAGES_PROJECT is missing");
  process.exit(1);
}
if (Boolean(bucket) !== Boolean(keyId)) {
  console.error(
    "::warning::Only one of TELEMETRY_BUCKET and TELEMETRY_R2_ACCESS_KEY_ID is set: they go together, so the bucket isn't bound.",
  );
}
const TELEMETRY_BUCKET = bucket && keyId ? bucket : "";

const str = (s) => JSON.stringify(s);
function environment(prefix, section) {
  const lines = [`[${section ? `${section}.` : ""}vars]`, `FARO_COLLECTOR_URL = ${str(GRAFANA_FARO_URL)}`, `INDEX_PREFIX = ${str(prefix)}`];
  if (TELEMETRY_BUCKET) {
    lines.push("", `[[${section ? `${section}.` : ""}r2_buckets]]`, `binding = "SOURCEMAP_INDEXES"`, `bucket_name = ${str(TELEMETRY_BUCKET)}`);
  }
  return lines.join("\n");
}

console.log(`# Written by observability/fingerprint/write-wrangler-config.mjs at deploy time.
name = ${str(CLOUDFLARE_PAGES_PROJECT)}
pages_build_output_dir = "dist"
compatibility_date = "2026-12-01"

${environment("production", "")}

${environment("preview", "env.preview")}`);
