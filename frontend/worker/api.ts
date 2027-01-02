// /api/*: the backend, on the app's own address. The path loses its /api, as
// with Vite's proxy in Development, and the rest passes through as it came.
//
// Two headers tell the backend (backend/src/edge.ts) what it can't see for
// itself. A client can send them too, so both are always replaced here:
// - x-edge-secret: proof that the request came through this Worker. The
//   backend refuses any that didn't.
// - x-edge-client-ip: the client's address. The backend would otherwise see
//   Cloudflare's.
//
// Before that, two rate limits (rate-limit.ts): a high one on everything from
// one address, then the route's own, for each caller (shared/src/rate-limits.ts).

import { limitFor, LIMITS } from "../../shared/src/rate-limits.ts";
import { addressKey, type Limiter, overLimit, tooManyRequests } from "./rate-limit.ts";
import type { Route } from "./routes.ts";

/**
 * Requests a minute from one address, whoever they say they are. High, as
 * an office can share one: it's for floods, and for made-up tokens.
 */
const ADDRESS_LIMIT = 1_500;

interface ApiEnv {
  /** The backend's own address, on Fly.io. */
  BACKEND_ORIGIN: string;
  /** This deploy's own value, from .github/scripts/edge-secret.mjs. */
  EDGE_SECRET?: string;
}

const binding = (limit: string) => `API_LIMIT_${limit.toUpperCase()}`;

/**
 * Who a request counts as: a hash of its whole token, or its address. The
 * token isn't verified here, so never the user it names: anyone could claim
 * to be them, and use up their limit.
 */
async function caller(request: Request): Promise<string> {
  const token = request.headers.get("Authorization");
  if (!token) return `ip:${addressKey(request)}`;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return `token:${Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** The path as the backend matches it, which is decoded. */
function decoded(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** The name of the limit this request is over, if any. */
async function limitReached(request: Request, path: string, env: object): Promise<string | undefined> {
  const limiter = (name: string) => (env as Record<string, Limiter | undefined>)[binding(name)];
  if (await overLimit(limiter("address"), addressKey(request))) return "address";
  const { name, counter } = limitFor(request.method, decoded(path));
  return (await overLimit(limiter(name), `${counter}|${await caller(request)}`)) ? name : undefined;
}

async function proxyApi(request: Request, env: ApiEnv): Promise<Response> {
  const from = new URL(request.url);
  const to = new URL(env.BACKEND_ORIGIN);
  to.pathname = from.pathname.slice("/api".length);
  to.search = from.search;

  const reached = await limitReached(request, to.pathname, env);
  if (reached) return tooManyRequests(reached);

  const headers = new Headers(request.headers);
  headers.delete("x-edge-secret");
  headers.delete("x-edge-client-ip");
  if (env.EDGE_SECRET) headers.set("x-edge-secret", env.EDGE_SECRET);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) headers.set("x-edge-client-ip", ip);

  try {
    // no-store: Cloudflare never caches an API response. manual: a redirect
    // is the browser's to follow.
    return await fetch(new Request(to, new Request(request, { headers })), { cache: "no-store", redirect: "manual" });
  } catch {
    return Response.json({ error: "upstream_error" }, { status: 502 });
  }
}

export const api: Route = {
  prefix: "/api/",
  settings: (env, pr) => {
    if (!env.FLY_BACKEND_APP) throw new Error("FLY_BACKEND_APP is missing");
    return {
      vars: { BACKEND_ORIGIN: `https://${env.FLY_BACKEND_APP}${pr ? `-pr-${pr}` : ""}.fly.dev` },
      limits: {
        [binding("address")]: ADDRESS_LIMIT,
        ...Object.fromEntries(Object.entries(LIMITS).map(([name, { max }]) => [binding(name), max])),
      },
    };
  },
  handle: proxyApi,
};
