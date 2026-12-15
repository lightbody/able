// Neon Realtime live-query endpoints. The browser holds a WebSocket straight
// to Neon's Live SQL API, but it can only subscribe to queries this backend
// has *sealed*: signed and encrypted (SQL + parameters) with the branch's
// NEON_REALTIME_SECRET, valid for 60s. So authorization happens here, at seal
// time, and the client renews by calling back in before expiry.
//
// Clients ask for a view by name (POST /live/<name>) and never send SQL or
// parameters -- each view is a fixed query built server-side from the
// authenticated userId. A view either shows rows every signed-in user may
// see (`greetings`, which ignores userId), or is scoped to the user through
// userView(), which binds their id as $1 (`my-greetings`). For data a group
// shares, join through a membership table on `m.user_id = $1` inside the
// view, so removing a member revokes their access immediately (AGENTS.md,
// "Scoping live views").

import type { RawSqlQuery } from "@neon/realtime/server";
import { rawSql } from "@neon/realtime/server";
import type { FastifyInstance } from "fastify";
import { authenticate } from "../auth.js";
import type { AppContext } from "../context.js";
import { AppError } from "../errors.js";
import { appMetrics } from "../observability.js"; // able:only observability

export type View = (userId: string) => RawSqlQuery<unknown>;

/**
 * A view scoped to the signed-in user: `$1` in `sql` is always their id,
 * bound here from authenticate(), never taken from the request. Throws when
 * the view is defined if `sql` has no `$1`, so a scoped view that forgot its
 * filter fails every test rather than showing everyone's rows.
 */
export function userView(sql: string): View {
  if (!/\$1(?!\d)/.test(sql)) throw new Error(`userView needs $1 for the user id: ${sql}`);
  return (userId) => rawSql(sql, [userId]);
}

export const VIEWS: Record<string, View> = {
  // Shared: every signed-in user sees the same feed (GREET-6).
  greetings: () =>
    rawSql("SELECT id, message, created_by, created_at FROM greetings ORDER BY created_at, id"),
  // Mine: only the greetings this user posted (GREET-9).
  "my-greetings": userView(
    "SELECT id, message, created_by, created_at FROM greetings WHERE created_by = $1 ORDER BY created_at, id",
  ),
};

export function registerLiveRoutes(app: FastifyInstance, ctx: AppContext): void {
  // The Live SQL API URL is per Neon branch, so serve it from the backend's
  // own config rather than baking it into the frontend build -- a PR's
  // frontend is built before its preview branch's URL is known.
  app.get("/live/config", async (req, reply) => {
    await authenticate(ctx, req);
    return reply.send({ url: ctx.realtimeUrl });
  });

  app.post<{ Params: { view: string } }>("/live/:view", async (req, reply) => {
    const userId = await authenticate(ctx, req);
    const view = Object.hasOwn(VIEWS, req.params.view) ? VIEWS[req.params.view] : undefined;
    if (!view) throw AppError.badRequest("unknown_view");

    const sealed = await ctx.realtime.seal({ query: view(userId) });
    appMetrics.liveSeals.add(1, { view: req.params.view }); // able:only observability
    // A sealed query is a bearer token: never let anything cache it.
    reply.header("cache-control", "no-store");
    return reply.send(sealed);
  });
}
