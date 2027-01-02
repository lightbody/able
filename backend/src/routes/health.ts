import type { FastifyInstance } from "fastify";
import { cameThroughWorker } from "../edge.js";

/** `edge`: whether there's a Worker in front (edge.ts). */
export function registerHealthRoutes(app: FastifyInstance, { edge }: { edge: boolean }): void {
  // Fly polls this every 30s. Keep it out of the request logs so it doesn't
  // drown out real traffic.
  // telemetry.ts keeps it out of traces too. // able:only observability
  app.get("/health", { logLevel: "warn", config: { rateLimit: false } }, async (req, reply) => {
    // It's the one route that also answers requests sent straight here, so
    // those learn nothing but that it's up.
    if (edge && !cameThroughWorker(req)) return reply.send({ status: "ok" });
    // version: the commit this deploy runs (APP_VERSION, set by
    // deploy-backend), so browser tests can wait until a Preview serves the
    // commit they test.
    return reply.send({ status: "ok", version: process.env.APP_VERSION ?? "dev" });
  });
}
