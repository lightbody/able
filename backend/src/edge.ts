// The backend's side of the Worker in front of it (frontend/worker/api.ts).
// Requests are meant to come through the Worker, where Cloudflare can turn
// abuse away first, so one sent straight to this app's own address is
// refused before anything else runs.
//
// The Worker proves itself with a secret only it and this app have
// (EDGE_SECRET, set by deploy-backend). It also passes on the client's
// address, which is believed only from the Worker.
//
// In Development there's no Worker and no secret, so nothing is checked.

import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { AppError } from "./errors.js";

export interface EdgeOptions {
  /** What the Worker sends as x-edge-secret. Omitted, nothing is checked. */
  secret?: string;
  /** Also serve requests that come straight here, while an app moves from Cloudflare Pages. */
  allowDirect?: boolean;
}

/** The options from this process's environment. Throws if a deployed app has no secret. */
export function edgeOptions(env: NodeJS.ProcessEnv): EdgeOptions {
  const secret = env.EDGE_SECRET || undefined;
  // Fly.io sets FLY_APP_NAME on every machine.
  if (env.FLY_APP_NAME && !secret) {
    throw new Error("EDGE_SECRET isn't set: without it, anyone could skip the Worker (SECRETS.md)");
  }
  return { secret, allowDirect: env.EDGE_ALLOW_DIRECT === "on" };
}

/** Requests that proved they came through the Worker. */
const throughWorker = new WeakSet<FastifyRequest>();

export function cameThroughWorker(req: FastifyRequest): boolean {
  return throughWorker.has(req);
}

/** The client's address, as whoever is in front of this app saw it. */
export function clientIp(req: FastifyRequest): string {
  const ip = throughWorker.has(req) ? req.headers["x-edge-client-ip"] : req.headers["fly-client-ip"];
  return typeof ip === "string" ? ip : req.ip;
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Runs before every other hook, so register it first. */
export function registerEdge(app: FastifyInstance, { secret, allowDirect = false }: EdgeOptions): void {
  if (!secret) return;
  const expected = digest(secret);
  app.addHook("onRequest", async (req) => {
    const given = req.headers["x-edge-secret"];
    if (typeof given === "string" && timingSafeEqual(digest(given), expected)) {
      throughWorker.add(req);
      return;
    }
    // Fly.io's own check calls /health straight.
    if (allowDirect || req.routeOptions.url === "/health") return;
    throw AppError.forbidden("forbidden");
  });
}
