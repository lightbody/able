import cors from "@fastify/cors";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { authenticate } from "./auth.js"; // able:only auth
import type { AppContext } from "./context.js"; // able:only auth
import { registerEdge, type EdgeOptions } from "./edge.js";
import { AppError, errorHandler } from "./errors.js";
import { registerRouteNaming } from "./observability.js"; // able:only observability
import { registerRateLimit } from "./rate-limit.js";
import { registerE2eRoutes } from "./routes/e2e.js"; // able:only auth
import { registerGreetingRoutes } from "./routes/greetings.js"; // able:only postgres
import { registerHealthRoutes } from "./routes/health.js";
import { registerHelloRoutes } from "./routes/hello.js";
import { registerLiveRoutes } from "./routes/live.js"; // able:only postgres
import { registerMeRoutes } from "./routes/me.js"; // able:only auth

export interface BuildAppOptions {
  /** A pino logger for request logs. Omitted (as in tests), Fastify logs nothing. */
  logger?: FastifyBaseLogger;
  /** POST /e2e/init/:dataset, for browser tests. Previews only (E2E_DATASETS=on). */
  e2eDatasets?: boolean; // able:only auth
  /** The check that requests came through the Worker. Omitted, there's none. */
  edge?: EdgeOptions;
  /** Requests per minute before a 429, on every route. Omitted, the limits in shared/src/rate-limits.ts. */
  rateLimitMax?: number;
}

/**
 * Keeps CORS preflights out of the request logs, like /health. @fastify/cors
 * answers them through its own `OPTIONS *` route, one per cross-origin API
 * call from the browser, so at "info" they double the log volume with lines
 * that say nothing new. Must be registered before the cors plugin adds that
 * route.
 */
function quietCorsPreflights(app: FastifyInstance): void {
  app.addHook("onRoute", (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    if (route.url === "*" && methods.includes("OPTIONS")) route.logLevel = "warn";
  });
}

export function buildApp(
  // Only read when a request arrives.
  ctx: AppContext, // able:only auth
  allowedOrigin: string,
  opts: BuildAppOptions = {},
): FastifyInstance {
  const app = Fastify(opts.logger ? { loggerInstance: opts.logger } : { logger: false });
  registerRouteNaming(app); // able:only observability
  quietCorsPreflights(app);
  app.setErrorHandler(errorHandler);
  registerEdge(app, opts.edge ?? {});

  app.register(cors, {
    origin: allowedOrigin,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    exposedHeaders: ["retry-after"],
  });

  registerRateLimit(app, {
    max: opts.rateLimitMax,
    userId: (req) => authenticate(ctx, req), // able:only auth
  });

  // Each feature registers its own routes here, one line each. They're in a
  // plugin so they load after the rate limit, which misses earlier routes.
  app.register(async (api) => {
    // The limit covers only routes, so unknown paths need it added: here,
    // not as the handler's own hook, which would run after the body is parsed.
    const limit = api.rateLimit();
    api.addHook("onRequest", async function (req, reply) {
      if (req.is404) await limit.call(this, req, reply);
    });
    api.setNotFoundHandler(async () => {
      throw AppError.notFound();
    });

    registerHealthRoutes(api, { edge: Boolean(opts.edge?.secret) });
    registerHelloRoutes(
      api,
      ctx, // able:only auth
    );
    registerMeRoutes(api, ctx); // able:only auth
    registerLiveRoutes(api, ctx); // able:only postgres
    registerGreetingRoutes(api, ctx); // able:only postgres
    if (opts.e2eDatasets) registerE2eRoutes(api, ctx); // able:only auth
  });

  return app;
}
