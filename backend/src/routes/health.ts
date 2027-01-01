import type { FastifyInstance } from "fastify";

export function registerHealthRoutes(app: FastifyInstance): void {
  // Fly polls this every 30s. Keep it out of the request logs so it doesn't
  // drown out real traffic.
  // telemetry.ts keeps it out of traces too. // able:only observability
  app.get("/health", { logLevel: "warn", config: { rateLimit: false } }, async (_req, reply) => {
    // version: the commit this deploy runs (APP_VERSION, set by
    // deploy-backend), so browser tests can wait until a Preview serves the
    // commit they test.
    return reply.send({ status: "ok", version: process.env.APP_VERSION ?? "dev" });
  });
}
