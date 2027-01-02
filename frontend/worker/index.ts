// The Cloudflare Worker in front of the whole app, on one address: the built
// page, and the paths in routes.ts. config.ts writes its config.
// A static site has no routes, so none of this is deployed: only its files.

import { routes } from "./routes.ts";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const route = routes.find(({ prefix }) => pathname.startsWith(prefix));
    return route ? route.handle(request, env) : env.ASSETS.fetch(request);
  },
};
