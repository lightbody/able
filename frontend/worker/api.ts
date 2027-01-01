// /api/*: the backend, on the app's own address. The path loses its /api, as
// with Vite's proxy in Development, and the rest passes through as it came.
//
// Two headers tell the backend (backend/src/edge.ts) what it can't see for
// itself. A client can send them too, so both are always replaced here:
// - x-edge-secret: proof that the request came through this Worker. The
//   backend refuses any that didn't.
// - x-edge-client-ip: the client's address. The backend would otherwise see
//   Cloudflare's.

import type { Route } from "./routes.ts";

interface ApiEnv {
  /** The backend's own address, on Fly.io. */
  BACKEND_ORIGIN: string;
  /** This deploy's own value, from .github/scripts/edge-secret.mjs. */
  EDGE_SECRET?: string;
}

async function proxyApi(request: Request, env: ApiEnv): Promise<Response> {
  const from = new URL(request.url);
  const to = new URL(env.BACKEND_ORIGIN);
  to.pathname = from.pathname.slice("/api".length);
  to.search = from.search;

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
    return { vars: { BACKEND_ORIGIN: `https://${env.FLY_BACKEND_APP}${pr ? `-pr-${pr}` : ""}.fly.dev` } };
  },
  handle: proxyApi,
};
