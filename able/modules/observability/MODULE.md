---
module: observability
provider: Grafana Cloud
requires:
mentions: grafana|opentelemetry|\botel|telemetry|faro|gcx|observability
---

# observability

Telemetry to a Grafana Stack: Grafana Faro from the frontend, and
OpenTelemetry traces, metrics and logs from the backend when there is one.
Every unexpected error gets a fingerprint, and the browser's exceptions go
through a telemetry proxy (in the app's Cloudflare Worker) that maps their stacks back to
the source with indexes kept in an R2 bucket. It also brings `scripts/gcx`
and the `observability` and `health-check` skills, which sessions use to
query it.

## Files

- `backend/src/telemetry.ts`
- `backend/src/observability.ts`
- `backend/src/privacy.ts` (a copy of `frontend/src/privacy.ts`, which is core)
- `backend/test/observability.test.ts`
- `frontend/src/telemetry.ts`
- `frontend/src/telemetry.test.ts`
- `frontend/worker/telemetry.ts`
- `observability/`
- `scripts/gcx`
- `.claude/skills/observability/`
- `.claude/skills/health-check/`
- `.github/actions/observability-stage/`

## npm dependencies

- `backend`: `@opentelemetry/*`, `@myapp/fingerprint`
- `frontend`: `@grafana/faro-web-sdk`, `@grafana/faro-web-tracing`,
  `@opentelemetry/api`

## Edits markers can't express

- `backend/package.json`: the `--import ./dist/telemetry.js` and
  `--import ./src/telemetry.ts` flags in the `start` and `dev` scripts.
- `package.json`: the `observability/fingerprint` workspace, and
  `protobufjs` in `allowScripts` (OpenTelemetry's gRPC exporter pulls it in).

## Deploy

- `deploy.env`: `GRAFANA_STACK_URL`, `GRAFANA_OTLP_ENDPOINT`,
  `GRAFANA_OTLP_INSTANCE_ID`, `GRAFANA_FARO_URL`.
- `deploy.env` (optional): `TELEMETRY_BUCKET` and
  `TELEMETRY_R2_ACCESS_KEY_ID`, for the source map indexes.
- CI Tokens: `GRAFANA_OTLP_TOKEN`, and `R2_UPLOAD_SECRET` (an R2 token
  that can touch only `TELEMETRY_BUCKET`). Claude Code Token host: the
  Grafana Stack's.
- An R2 bucket, `<App Handle>-telemetry`, with lifecycle rules: made by
  Claude, with R2 Edit on its Cloudflare token: until step 12 during
  setup, or widened for that one task in an app that already has this
  Module (`SETUP.md`, step 5).
- `observability-stage` turns on the backend's export. The frontend build
  reads `GRAFANA_FARO_URL`, builds the source map indexes, and uploads
  them. `frontend/worker/telemetry.ts` names the settings and the bucket
  the proxy needs, which go in the Worker's config.
