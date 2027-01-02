// POST /telemetry/collect: the telemetry proxy, on the app's own address. The browser sends Faro's exception reports
// here (frontend/src/telemetry.ts), and everything else straight to Grafana.
//
// For each exception it maps the minified stack back to the source with the
// chunk's index, adds the error's fingerprint and an exception span, and
// forwards the report to the Grafana Stack's Faro collector
// (observability/fingerprint/proxy.js does the work). If anything goes wrong
// with that, the report is forwarded as it came: telemetry is never lost
// to a bug here.
//
// Config, which config.ts writes at deploy time from deploy.env's values:
// - FARO_COLLECTOR_URL: where reports go. Only ever this one URL.
// - INDEX_PREFIX: "production" or "preview", the indexes' folder in R2.
// - SOURCEMAP_INDEXES: the R2 bucket holding the indexes (optional: without
//   it, every exception is fingerprinted on the "unmapped" layer).

import type { SourcemapIndex } from "../../observability/fingerprint/index.js";
import { processPayload } from "../../observability/fingerprint/proxy.js";
import { addressKey, type Limiter, overLimit, tooManyRequests } from "./rate-limit.ts";
import type { Route } from "./routes.ts";

/** Reports a minute from one address. A page sends a few, even when it's failing. */
const REPORTS_PER_MINUTE = 120;

interface R2ObjectBody {
  json<T>(): Promise<T>;
}
interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
}
interface TelemetryEnv {
  FARO_COLLECTOR_URL?: string;
  INDEX_PREFIX?: string;
  SOURCEMAP_INDEXES?: R2Bucket;
  TELEMETRY_LIMIT?: Limiter;
}

/** Faro batches; exception reports are small. Anything bigger isn't Faro's. */
const MAX_BODY_BYTES = 64 * 1024;
/** Indexes by key, kept between requests while this isolate lives. */
const indexes = new Map<string, SourcemapIndex>();
const MAX_CACHED = 50;

async function loadIndex(env: TelemetryEnv, path: string): Promise<SourcemapIndex | null> {
  if (!env.SOURCEMAP_INDEXES || !/^\/[\w./-]+\.js$/.test(path) || path.includes("..")) return null;
  const key = `${env.INDEX_PREFIX ?? "production"}${path}.json`;
  const cached = indexes.get(key);
  if (cached) return cached;
  try {
    const object = await env.SOURCEMAP_INDEXES.get(key);
    if (!object) return null;
    const index = await object.json<SourcemapIndex>();
    if (indexes.size >= MAX_CACHED) indexes.delete(indexes.keys().next().value as string);
    indexes.set(key, index);
    return index;
  } catch {
    return null;
  }
}

async function collect(request: Request, env: TelemetryEnv): Promise<Response> {
  if (new URL(request.url).pathname !== "/telemetry/collect") return new Response("not found", { status: 404 });
  if (request.method !== "POST") return new Response("method not allowed", { status: 405, headers: { Allow: "POST" } });
  if (!env.FARO_COLLECTOR_URL) return new Response("telemetry isn't configured", { status: 503 });

  // Only this site's own pages send here.
  const origin = new URL(request.url).origin;
  if (request.headers.get("Origin") !== origin) return new Response("forbidden", { status: 403 });
  if (await overLimit(env.TELEMETRY_LIMIT, addressKey(request))) return tooManyRequests("telemetry");

  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > MAX_BODY_BYTES) return new Response("too large", { status: 413 });
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return new Response("too large", { status: 413 });

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return new Response("not a Faro payload", { status: 400 });
  }
  if (!payload || typeof payload !== "object" || !("meta" in payload)) {
    return new Response("not a Faro payload", { status: 400 });
  }

  let body = text;
  try {
    await processPayload(payload, { origin, loadIndex: (path) => loadIndex(env, path) });
    body = JSON.stringify(payload);
  } catch {
    // Forward it as it came.
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  for (const name of ["User-Agent", "X-Faro-Session-Id"]) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  // The browser's own address, for Grafana's location data.
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) headers["X-Forwarded-For"] = ip;

  const upstream = await fetch(env.FARO_COLLECTOR_URL, { method: "POST", headers, body });
  return new Response(upstream.body, { status: upstream.status });
}

export const telemetry: Route = {
  prefix: "/telemetry/",
  settings: (env, pr) => {
    const { GRAFANA_FARO_URL = "", TELEMETRY_BUCKET: bucket, TELEMETRY_R2_ACCESS_KEY_ID: keyId } = env;
    const vars = { FARO_COLLECTOR_URL: GRAFANA_FARO_URL, INDEX_PREFIX: pr ? "preview" : "production" };
    const limits = { TELEMETRY_LIMIT: REPORTS_PER_MINUTE };
    // The user sets the two together, after making the bucket and its token,
    // so one alone means the setup isn't finished, and binding a bucket that
    // may not exist could fail the deploy. Without it the proxy still
    // forwards exceptions, fingerprinted as unmapped.
    if (bucket && keyId) return { vars, limits, r2_buckets: [{ binding: "SOURCEMAP_INDEXES", bucket_name: bucket }] };
    if (bucket || keyId) {
      console.error(
        "::warning::Only one of TELEMETRY_BUCKET and TELEMETRY_R2_ACCESS_KEY_ID is set: they go together, so the bucket isn't bound.",
      );
    }
    return { vars, limits };
  },
  handle: collect,
};
