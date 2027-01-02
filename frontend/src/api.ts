// Calls to the backend, on the page's own origin: the Worker sends /api on
// to it (worker/api.ts), as Vite does in Development. Always call it through
// apiFetch(), which copes with the rate limits (shared/src/rate-limits.ts).

import { limitFor } from "@myapp/shared";
import { recordRateLimited } from "./telemetry"; // able:only observability

const BASE = `${window.location.origin}/api`;

const RETRIES = 3;
/** The longest wait, whatever's asked: more than the Worker's 65 seconds (worker/rate-limit.ts). */
const MAX_WAIT_SECONDS = 90;

/** fetch()'s options. Headers that can expire come from a function, called before each try. */
export type ApiRequest = Omit<RequestInit, "headers"> & { headers?: HeadersInit | (() => Promise<HeadersInit>) };

/** The backend, or the Worker in front of it, refused a request for now. The user has been told (RateLimitNotice). */
export class RateLimitedError extends Error {}

type Listener = () => void;
const listeners = new Set<Listener>();
/** How long the last refusal asked the user to wait, until that's over. */
let waiting: { seconds: number } | undefined;
let clear: ReturnType<typeof setTimeout> | undefined;

/** For RateLimitNotice's useSyncExternalStore. */
export const rateLimitWait = {
  get: () => waiting,
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

function setWaiting(next: typeof waiting): void {
  waiting = next;
  for (const listener of listeners) listener();
}

function tellUser(seconds: number): void {
  clearTimeout(clear);
  setWaiting({ seconds });
  clear = setTimeout(() => setWaiting(undefined), seconds * 1000);
}

const sleep = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });

/**
 * fetch() for a backend path, such as "/notes". Over the "standard" limit,
 * which is for reads, it waits and tries again by itself. Over another, or
 * when it's still refused, it throws a RateLimitedError: a write is the
 * user's to send again.
 */
export async function apiFetch(path: string, { headers, ...init }: ApiRequest = {}): Promise<Response> {
  const { name } = limitFor((init.method ?? "GET").toUpperCase(), path.split("?")[0]);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path, { ...init, headers: typeof headers === "function" ? await headers() : headers });
    if (res.status !== 429) return res;

    recordRateLimited(res.headers.get("x-rate-limited-by") ?? name); // able:only observability
    const asked = Math.ceil(Number(res.headers.get("retry-after")));
    const seconds = Math.min(Math.max(asked || 60, 1), MAX_WAIT_SECONDS);
    tellUser(seconds);
    if (name !== "standard" || attempt === RETRIES) throw new RateLimitedError(`${path}: rate limited`);
    // The extra keeps every tab from coming back at the same moment.
    await sleep(seconds * 1000 + 1000 + Math.random() * 1000, init.signal);
  }
}
