// How many requests each caller may make a minute, by route. The Worker
// (frontend/worker/api.ts) and the backend (backend/src/rate-limit.ts) both
// read this, so they can't disagree.
//
// A route needs nothing here: its method decides. List one that differs in
// ROUTE_LIMITS, above all one that costs money or time to answer.

interface Limit {
  /** Requests a minute. */
  max: number;
  /** Counted for each route, rather than for all the routes that share the limit. */
  perRoute?: boolean;
}

/** To add a limit, add a line: both places pick it up. */
export const LIMITS = {
  /** Reads, and whatever is safe for the page to send again by itself. */
  standard: { max: 300 },
  /** Everything else that isn't a GET. */
  write: { max: 120 },
  /** AI calls, exports, email. */
  costly: { max: 10, perRoute: true },
} satisfies Record<string, Limit>;

export type LimitName = keyof typeof LIMITS;

export interface RouteLimit {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** As the backend registers it, such as "/notes/:id". */
  path: string;
  limit: LimitName;
}

/** The first match wins. */
export const ROUTE_LIMITS: RouteLimit[] = [
  { method: "POST", path: "/live/:view", limit: "standard" }, // able:only postgres
  // { method: "POST", path: "/export", limit: "costly" },
];

/** Whether `path` is one the pattern `route` covers. A pattern covers itself. */
function matches(route: string, path: string): boolean {
  const want = route.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((part, i) => (part.startsWith(":") ? got[i] !== "" : part === got[i]));
}

export interface AppliedLimit {
  name: LimitName;
  max: number;
  /** What to count under, with the caller: requests with the same one share a count. */
  counter: string;
}

/** The limit on a request, by its path or by its route's pattern. */
export function limitFor(method: string, path: string, routes: RouteLimit[] = ROUTE_LIMITS): AppliedLimit {
  // The backend answers HEAD with the GET route.
  const verb = method === "HEAD" ? "GET" : method;
  const listed = routes.find((route) => route.method === verb && matches(route.path, path));
  const name = listed?.limit ?? (verb === "GET" || verb === "OPTIONS" ? "standard" : "write");
  const limit: Limit = LIMITS[name];
  return { name, max: limit.max, counter: limit.perRoute && listed ? `${name} ${verb} ${listed.path}` : name };
}
