// App-side telemetry: request route naming, the app's own (business)
// metrics, and the evidence an unexpected error leaves. Everything here goes through
// @opentelemetry/api, which is a no-op until telemetry.ts starts the SDK, so
// it's safe to call in tests and in local dev.

import { context, metrics, SpanStatusCode, trace } from "@opentelemetry/api";
import { getRPCMetadata, RPCType } from "@opentelemetry/core";
import { errorFingerprint } from "@myapp/fingerprint";
import type { FastifyInstance } from "fastify";

/** Create the app's own metrics from this. */
export const meter = metrics.getMeter("myapp-backend");

/**
 * The app's own metrics. Keep attribute values to small fixed sets (a view
 * name, an outcome) -- never ids or user input -- since every distinct
 * combination is a separate billed series in Grafana Cloud.
 */
export const appMetrics = {
  /** Requests refused by the rate limit (a 429), by route template. */
  rateLimited: meter.createCounter("app.rate_limited", {
    description: "Requests refused by the rate limit, by route",
  }),
  // able:begin postgres
  /** Live queries sealed, by view. Each signed-in tab renews every ~60s, so this tracks active viewers. */
  liveSeals: meter.createCounter("app.live.seals", {
    description: "Neon Realtime live queries sealed, by view",
  }),
  /** Greetings written. */
  greetingsCreated: meter.createCounter("app.greetings.created", {
    description: "Greetings created",
  }),
  // able:end
};

// able:begin auth
/** Records the authenticated WorkOS user id on the current request's span. */
export function setSpanUser(userId: string): void {
  trace.getActiveSpan()?.setAttribute("user.id", userId);
}
// able:end

/**
 * Names each request's server span and http.server.request.duration series by
 * its route template ("POST /live/:view"), not its raw URL. Without a
 * framework instrumentation the http instrumentation only knows the method,
 * so every span would just be "POST". It reads the route back from the
 * context's RPC metadata when the response ends.
 */
export function registerRouteNaming(app: FastifyInstance): void {
  app.addHook("onRequest", async (req) => {
    const route = req.routeOptions.url;
    if (!route) return; // 404: leave it unnamed rather than invent a route
    const rpc = getRPCMetadata(context.active());
    if (rpc?.type === RPCType.HTTP) rpc.route = route;
  });
}

/**
 * For an unexpected error (one `errorHandler` turns into a 500): the
 * exception on the request's server span, as OpenTelemetry's `exception`
 * event, with the fingerprint on the event and the span, and status ERROR.
 * `errorHandler` calls it before replying: Fastify's onError hook runs after
 * the reply, when the span has already ended.
 */
export function recordServerError(error: unknown): void {
  const span = trace.getActiveSpan();
  if (!span) return;
  const err = error instanceof Error ? error : new Error(String(error));
  const fp = errorFingerprint(err);
  span.addEvent("exception", {
    "exception.type": err.name,
    "exception.message": err.message,
    ...(err.stack ? { "exception.stacktrace": err.stack } : {}),
    "error.fingerprint": fp.fingerprint,
  });
  span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
  span.setAttributes({ "error.fingerprint": fp.fingerprint, "error.fingerprint.layer": fp.layer });
}

/**
 * pino's mixin: every line at level `error` or above that carries an error
 * (`log.error(err, ...)` or `{ err }`) gets its fingerprint. The pino
 * instrumentation sends `err` itself as `exception.type`, `.message` and
 * `.stacktrace`, so the line has the same evidence as the span.
 */
export function errorLogMixin(mergeObject: object, level: number): Record<string, string> {
  if (level < 50) return {};
  const err = (mergeObject as { err?: unknown }).err;
  if (!(err instanceof Error)) return {};
  const fp = errorFingerprint(err);
  return { "error.fingerprint": fp.fingerprint, "error.fingerprint.layer": fp.layer };
}
