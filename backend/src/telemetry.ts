// OpenTelemetry bootstrap: traces, metrics and logs over OTLP (Grafana Cloud
// in production). Loaded *before* the app with `node --import` (NODE_OPTIONS
// in the Dockerfile, and the package.json scripts) so instrumentation can patch `http`,
// and `pino` before anything imports them. main.ts imports it again for
// shutdownTelemetry(); that's the same module instance, not a second SDK.
//
// Configured entirely by the standard OTEL_* environment variables, which
// .github/actions/deploy-backend sets on Fly:
//   OTEL_EXPORTER_OTLP_ENDPOINT  e.g. https://otlp-gateway-prod-us-east-0.grafana.net/otlp
//   OTEL_EXPORTER_OTLP_HEADERS   Authorization=Basic%20<base64 instanceId:token>  (a Fly secret)
//   OTEL_SERVICE_NAME            myapp-backend
//   OTEL_RESOURCE_ATTRIBUTES     service.namespace=<app>,deployment.environment.name=<app>[-pr<n>],service.version=<sha>
// and by FLY_MACHINE_ID, which Fly.io sets on each machine (see machineResource).
// A second destination gets a copy of everything when both of these are set
// (another service that takes OTLP, such as a product analytics one):
//   OTEL_SECONDARY_ENDPOINT      base URL; each signal goes to <base>/v1/<signal>
//   OTEL_SECONDARY_HEADERS       same format as OTEL_EXPORTER_OTLP_HEADERS
// With no endpoint set (local dev, tests, an app that hasn't set up Grafana
// yet) the SDK never starts: the @opentelemetry/api calls elsewhere in the
// code are no-ops and nothing is exported.

import { register } from "node:module";
import type { IncomingMessage } from "node:http";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-proto";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg"; // able:only postgres
import { PinoInstrumentation } from "@opentelemetry/instrumentation-pino";
import { RuntimeNodeInstrumentation } from "@opentelemetry/instrumentation-runtime-node";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { defaultResource, type Resource, resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, type LogRecordProcessor } from "@opentelemetry/sdk-logs";
import { type MetricReader, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor, type SpanProcessor } from "@opentelemetry/sdk-trace";
import { scrub } from "./privacy.js";

/** Paths that are polled by infrastructure, not used by people: no spans. */
const UNTRACED_PATHS = new Set(["/health"]);

function scrubInPlace(attributes: Record<string, unknown> | undefined): void {
  for (const key in attributes) attributes[key] = scrub(attributes[key]);
}

/**
 * Takes secrets in URLs (privacy.ts) out of every span: the request's path
 * and query, and any URL in an error's message or stack. Goes before the
 * processors that export, which run in order. Exported for tests.
 */
export const scrubSpans: SpanProcessor = {
  onStart() {},
  onEnd(span) {
    scrubInPlace(span.attributes);
    for (const event of span.events) scrubInPlace(event.attributes);
    if (span.status.message) span.status.message = scrub(span.status.message);
  },
  forceFlush: async () => {},
  shutdown: async () => {},
};

/** The same for log records: Fastify logs each request's URL. */
export const scrubLogs: LogRecordProcessor = {
  onEmit(record) {
    record.setAttributes(scrub(record.attributes));
    record.setBody(scrub(record.body));
  },
  forceFlush: async () => {},
  shutdown: async () => {},
};

type Signal = "traces" | "metrics" | "logs";

/** One place telemetry is exported to. */
export interface Destination {
  /** Undefined: the exporter reads OTEL_EXPORTER_OTLP_ENDPOINT and _HEADERS. */
  url?: (signal: Signal) => string;
  /** Override OTEL_EXPORTER_OTLP_HEADERS key by key, so set every one it has. */
  headers?: Record<string, string>;
}

/** Parses "k1=v1,k2=v2" (values URL-encoded), as OTEL_EXPORTER_OTLP_HEADERS. */
function parseHeaders(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split(",")) {
    const i = pair.indexOf("=");
    if (i > 0) out[decodeURIComponent(pair.slice(0, i).trim())] = decodeURIComponent(pair.slice(i + 1).trim());
  }
  return out;
}

/** Where telemetry goes, from the environment. Exported for tests. */
export function destinations(env: NodeJS.ProcessEnv = process.env): Destination[] {
  const out: Destination[] = [];
  if (env.OTEL_EXPORTER_OTLP_ENDPOINT) out.push({});
  const base = env.OTEL_SECONDARY_ENDPOINT?.replace(/\/+$/, "");
  if (base && env.OTEL_SECONDARY_HEADERS) {
    const headers = parseHeaders(env.OTEL_SECONDARY_HEADERS);
    // The exporters fall back to OTEL_EXPORTER_OTLP_HEADERS for any key not
    // given here, so blank out the primary's own: Grafana's credentials must
    // never reach the second destination.
    for (const key of Object.keys(parseHeaders(env.OTEL_EXPORTER_OTLP_HEADERS ?? ""))) {
      if (!(key in headers)) headers[key] = "";
    }
    out.push({ url: (signal) => `${base}/v1/${signal}`, headers });
  }
  return out;
}

/**
 * Tells this machine's telemetry from the others'. Grafana Cloud makes the
 * `instance` label from service.instance.id: without it, every machine
 * writes to the same metric series, and their counts overwrite each other.
 * The machine's id, not a random one: it survives stops, starts and deploys,
 * so those don't begin new series. Empty anywhere but on Fly.io.
 */
function machineResource(): Resource {
  const id = process.env.FLY_MACHINE_ID;
  return resourceFromAttributes(id ? { "service.instance.id": id } : {});
}

function startTelemetry(): NodeSDK | undefined {
  const to = destinations();
  if (to.length === 0 || process.env.OTEL_SDK_DISABLED === "true") {
    return undefined;
  }

  // The backend is ESM, so an instrumentation needs the
  // import-in-the-middle loader hook to see a package being imported.
  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);

  const sdk = new NodeSDK({
    // Service name, version and environment come from OTEL_SERVICE_NAME and
    // OTEL_RESOURCE_ATTRIBUTES (read by the SDK's default env detector, and
    // merged over this).
    resource: defaultResource().merge(machineResource()),
    // The scrubbers run first, so every destination gets the scrubbed copy.
    spanProcessors: [
      scrubSpans,
      ...to.map(
        (d): SpanProcessor =>
          new BatchSpanProcessor({
            exporter: new OTLPTraceExporter({ url: d.url?.("traces"), headers: d.headers }),
          }),
      ),
    ],
    metricReaders: to.map(
      (d): MetricReader =>
        new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter({ url: d.url?.("metrics"), headers: d.headers }),
          // Grafana Cloud's free tier bills on active series, not samples;
          // 60s keeps the DPM (data points per minute) at 1 per series.
          exportIntervalMillis: 60_000,
        }),
    ),
    logRecordProcessors: [
      scrubLogs,
      ...to.map(
        (d): LogRecordProcessor =>
          new BatchLogRecordProcessor({
            exporter: new OTLPLogExporter({ url: d.url?.("logs"), headers: d.headers }),
          }),
      ),
    ],
    instrumentations: [
      new HttpInstrumentation({
        // CORS preflights (one per cross-origin API call from the frontend)
        // would double the trace count while saying nothing new.
        ignoreIncomingRequestHook: (req: IncomingMessage) =>
          req.method === "OPTIONS" || UNTRACED_PATHS.has((req.url ?? "").split("?")[0]),
      }),
      // Outgoing fetch().
      new UndiciInstrumentation(),
      // able:begin postgres
      new PgInstrumentation({
        // Spans for queries made while serving a request only, so boot-time
        // migrations and pool housekeeping don't create orphan root traces.
        requireParentSpan: true,
        // Never record bound parameters: they're user content (greetings,
        // WorkOS user ids).
        enhancedDatabaseReporting: false,
      }),
      // able:end
      // Ships every Fastify/pino log line as an OTLP log record, and stamps
      // trace_id/span_id onto the stdout copy too, so `fly logs` lines can be
      // pasted into Grafana's trace search.
      new PinoInstrumentation(),
      // Event loop delay/utilization, GC, heap.
      new RuntimeNodeInstrumentation(),
    ],
  });
  sdk.start();
  return sdk;
}

const sdk = startTelemetry();

/** True when telemetry is being exported (an OTLP endpoint is configured). */
export const telemetryEnabled = sdk !== undefined;

/**
 * Flushes buffered spans, metrics and logs. Call on shutdown: Fly stops idle
 * machines (auto_stop_machines), and without a flush the last minute of
 * telemetry before each stop would be lost.
 */
export async function shutdownTelemetry(): Promise<void> {
  await sdk?.shutdown();
}
