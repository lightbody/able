// Rate limits at the edge, for any path in routes.ts: a request over one is
// refused here, before it costs anything further on.
//
// Cloudflare keeps the counts, and they're approximate: each running copy of
// the Worker checks its own, and shares it with the others in the same
// Cloudflare location in the background. That's what makes a check nearly
// free. One connection is held close to the limit. A caller using many at
// once can get well past it, so a limit that has to hold needs a check
// behind this one, and exact quotas need counts that are stored.

/** Cloudflare's rate limiter, as a binding. */
export interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** Whether `key` has gone over. A limiter that's missing or failing lets everything through. */
export async function overLimit(limiter: Limiter | undefined, key: string): Promise<boolean> {
  try {
    return limiter ? !(await limiter.limit({ key })).success : false;
  } catch {
    return false;
  }
}

/** The address to count a request by, as Cloudflare saw it. */
export function addressKey(request: Request): string {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!ip.includes(":")) return ip;
  // One person usually has a whole /64 network of IPv6 addresses.
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const missing = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(missing).fill("0"), ...right].slice(0, 4).join(":");
}

/** The refusal. `limit` says which one. */
export function tooManyRequests(limit: string): Response {
  return Response.json(
    { error: "rate_limited" },
    // Cloudflare doesn't say when a count resets. It can take a little over
    // a minute (62 seconds, measured).
    { status: 429, headers: { "Retry-After": "65", "X-Rate-Limited-By": limit, "Cache-Control": "no-store" } },
  );
}
