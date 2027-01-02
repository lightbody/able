import { createRealtimeClient, type RealtimeClient, type SealedLiveQuery } from "@neon/realtime/client";
import { RealtimeProvider } from "@neon/realtime-react";
import { useAuth } from "@workos-inc/authkit-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { apiFetch } from "./api";

// Live data comes from Neon Realtime: the browser holds one WebSocket to
// Neon's Live SQL API, but can only subscribe to queries the backend has
// sealed (POST /live/<view>, see backend/src/routes/live.ts). Sealed queries
// expire after 60s, so useLiveQuery renews them through refreshQuery.

/**
 * Renewals start 10 seconds before the sealed query expires, and only one
 * runs at a time. Refused by a rate limit, one that waited the minute it's
 * asked to would leave live updates stopped long after the limit has cleared.
 * With the 1 to 2 seconds apiFetch() adds, this tries again before the expiry.
 */
const RENEWAL_RETRY_SECONDS = 5;

// One client (and so one WebSocket) per URL for the life of the page, so
// StrictMode's double mount doesn't open a second socket.
const clients = new Map<string, RealtimeClient>();

function clientFor(url: string): RealtimeClient {
  let client = clients.get(url);
  if (!client) {
    client = createRealtimeClient({ url });
    clients.set(url, client);
  }
  return client;
}

/**
 * Provides the Realtime client to everything below it. Must render inside a
 * signed-in subtree: the Live SQL API URL comes from the backend (it differs
 * per Neon branch, so it isn't baked into the build), behind auth.
 */
export function RealtimeGate({ children }: { children: ReactNode }) {
  const { getAccessToken } = useAuth();
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const gone = new AbortController();
    (async () => {
      const headers = async () => ({ Authorization: `Bearer ${await getAccessToken()}` });
      const res = await apiFetch("/live/config", { headers, signal: gone.signal });
      if (!res.ok) throw new Error(`GET /live/config failed: ${res.status}`);
      const config = (await res.json()) as { url: string };
      if (!gone.signal.aborted) setUrl(config.url);
    })().catch(() => {
      if (!gone.signal.aborted) setFailed(true);
    });
    return () => gone.abort();
  }, [getAccessToken]);

  if (failed) return <p className="status">Couldn't connect to live updates.</p>;
  if (!url) return <p className="status">Loading…</p>;
  return <RealtimeProvider client={clientFor(url)}>{children}</RealtimeProvider>;
}

export interface SealedView<Row> {
  sealedQuery?: SealedLiveQuery<Row>;
  refreshQuery: () => Promise<SealedLiveQuery<Row>>;
  error?: unknown;
}

/**
 * Fetches the sealed query for a named server-side view, plus the
 * refreshQuery callback useLiveQuery needs to keep it renewed. Render the
 * component that calls useLiveQuery only once `sealedQuery` is set.
 */
export function useSealedView<Row>(view: string): SealedView<Row> {
  const { getAccessToken } = useAuth();
  const [state, setState] = useState<{ sealedQuery?: SealedLiveQuery<Row>; error?: unknown }>({});

  // Aborted when the view is no longer shown, for renewals too.
  const shown = useRef<AbortSignal>();

  const seal = useCallback(
    async (retryWithin?: number) => {
      const headers = async () => ({ Authorization: `Bearer ${await getAccessToken()}` });
      const res = await apiFetch(`/live/${view}`, { method: "POST", headers, signal: shown.current, retryWithin });
      if (!res.ok) throw new Error(`POST /live/${view} failed: ${res.status}`);
      return (await res.json()) as SealedLiveQuery<Row>;
    },
    [getAccessToken, view],
  );
  const refreshQuery = useCallback(() => seal(RENEWAL_RETRY_SECONDS), [seal]);

  useEffect(() => {
    const gone = new AbortController();
    shown.current = gone.signal;
    // The first one waits as long as it's asked to: if it fails, the view does.
    seal().then(
      (sealedQuery) => {
        if (!gone.signal.aborted) setState({ sealedQuery });
      },
      (error: unknown) => {
        if (!gone.signal.aborted) setState({ error });
      },
    );
    return () => gone.abort();
  }, [seal]);

  return { ...state, refreshQuery };
}
