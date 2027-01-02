// Rate limiting: a generous limit on every route, so a runaway client loop
// or one overactive user can't use up the backend (and the bill). Normal
// use never reaches it. Over it, a request gets a 429 `rate_limited` with
// Retry-After, before its route runs. Which limit a route has is in
// shared/src/rate-limits.ts.
//
// The Worker applies the same limits first, approximately, so most excess
// requests don't get this far. A caller using many connections at once can
// get past it, and this is what stops them, by verified user.
//
// Requests count by user where the app knows who sent them, else by IP
// address. Counts are in memory: each machine keeps its own, and forgets them when it
// stops. So this stops abuse; it's no good for exact quotas.
//
// A route can also set a limit here alone, counted apart, or none:
//   app.post("/export", { config: { rateLimit: { max: 10 } } }, handler)
//   app.get("/health", { config: { rateLimit: false } }, handler)

import rateLimit, { normalizeIP } from "@fastify/rate-limit";
import { limitFor, ROUTE_LIMITS, type RouteLimit } from "@myapp/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { clientIp } from "./edge.js";
import { AppError } from "./errors.js";
import { appMetrics } from "./observability.js"; // able:only observability

/**
 * Counts kept at once: one for each limit a caller has used. Past it, the
 * least recent are forgotten, so it has to be hard to reach. One limit used
 * from all 65,536 networks of an IPv6 /48 fits; two don't, and some of those
 * would start again early. Full, it takes about 35 MB, and the machine has
 * only 256 MB, so raise it only with more memory.
 */
const MAX_CALLERS = 100_000;
/** The same for each route with its own limit: smaller, as each keeps its own list (about 7 MB full). */
const MAX_CALLERS_PER_ROUTE = 20_000;

export interface RateLimitOptions {
  /** One number for every limit (tests). */
  max?: number;
  /** In place of ROUTE_LIMITS (tests). */
  routes?: RouteLimit[];
  /** The request's verified user id. Rejects when it has none. */
  userId?: (req: FastifyRequest) => Promise<string>;
}

/**
 * Covers only routes registered after the plugin has loaded, so server.ts
 * registers the routes in a plugin of their own, after this one.
 */
export function registerRateLimit(app: FastifyInstance, { max, userId, routes = ROUTE_LIMITS }: RateLimitOptions): void {
  // An unknown path has no route: its method alone decides.
  const limit = (req: FastifyRequest) => limitFor(req.method, req.routeOptions.url ?? "", routes);

  // The plugin doesn't pass `cache` on to a route's own limit, which would
  // fall back to remembering 5,000 callers. Runs before the plugin's hook.
  app.addHook("onRoute", (route) => {
    const own = route.config?.rateLimit;
    if (own) route.config = { ...route.config, rateLimit: { cache: MAX_CALLERS_PER_ROUTE, ...own } };
  });

  app.register(rateLimit, {
    max: (req) => max ?? limit(req).max,
    timeWindow: "1 minute",
    cache: MAX_CALLERS,
    keyGenerator: async (req) => {
      // Only a verified id counts: an unchecked one could be changed on
      // every request, or be somebody else's.
      const user = await userId?.(req).catch(() => undefined);
      return `${limit(req).counter}|${user ? `user:${user}` : `ip:${normalizeIP(clientIp(req))}`}`;
    },
    errorResponseBuilder: () => AppError.rateLimited(),
    onExceeded: (req) => appMetrics.rateLimited.add(1, { route: req.routeOptions.url ?? "unknown" }), // able:only observability
  });
}
