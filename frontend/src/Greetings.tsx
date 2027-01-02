// The live list of greetings, and the form that adds one. Reads come from a
// Neon Realtime live query; the write is a plain REST call. A switch picks
// the view: everyone's greetings, or only the user's own ("Mine"), which the
// backend scopes to the signed-in user (backend/src/routes/live.ts).

import { formatGreeting } from "@myapp/shared";
import type { SealedLiveQuery } from "@neon/realtime/client";
import { useLiveQuery } from "@neon/realtime-react";
import { useAuth } from "@workos-inc/authkit-react";
import { type MutableRefObject, useEffect, useRef, useState } from "react";
import { track } from "./analytics"; // able:only analytics
import { apiFetch, RateLimitedError } from "./api";
import { RealtimeGate, useSealedView } from "./realtime";

interface Greeting {
  id: string;
  message: string;
  created_by: string | null;
  created_at: Date;
}

/** Resolves with the write's transaction id, for the live query's awaitTxId(). */
async function postGreeting(message: string, token: string): Promise<{ txid: string }> {
  const res = await apiFetch("/greetings", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message }),
  });
  if (!res.ok) throw new Error(`POST /greetings failed: ${res.status}`);
  return (await res.json()) as { txid: string };
}

/** The backend's live views of the feed (GREET-8), "Everyone" first: the default. */
const FEEDS = [
  { view: "greetings", label: "Everyone", empty: "No greetings yet." },
  { view: "my-greetings", label: "Mine", empty: "You haven't posted any greetings yet." },
] as const;

type Feed = (typeof FEEDS)[number];

/** Waits until a write's transaction has synced into the live list on show. */
type AwaitSync = (txid: string) => Promise<unknown>;

export function Greetings() {
  const [feed, setFeed] = useState<Feed>(FEEDS[0]);
  // The list on show registers its live query's awaitTxId here, so the form
  // (which outlives a switch of view) can wait for its write to sync.
  const syncRef = useRef<AwaitSync>();

  return (
    <RealtimeGate>
      <div className="feed-switch" role="group" aria-label="Show greetings from">
        {FEEDS.map((f) => (
          <button key={f.view} type="button" aria-pressed={f === feed} onClick={() => setFeed(f)}>
            {f.label}
          </button>
        ))}
      </div>
      <GreetingForm awaitSync={(txid) => syncRef.current?.(txid) ?? Promise.resolve()} />
      {/* Keyed by view, so switching starts a fresh live query. */}
      <SealedGreetings key={feed.view} feed={feed} syncRef={syncRef} />
    </RealtimeGate>
  );
}

/** Adds a greeting. Lives above the list, so switching views keeps the draft. */
function GreetingForm({ awaitSync }: { awaitSync: AwaitSync }) {
  const { getAccessToken } = useAuth();
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || submitting) return;
    setSubmitting(true);
    try {
      const token = await getAccessToken();
      const { txid } = await postGreeting(draft, token);
      track("greeting_posted", {}); // able:only analytics
      setDraft("");
      // Hold the form until our own write has synced back into the list.
      await awaitSync(txid).catch(() => {});
    } catch (err) {
      // RateLimitNotice says so, and the draft is still there to send again.
      if (!(err instanceof RateLimitedError)) throw err;
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="greeting-form" onSubmit={handleSubmit}>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Say hello"
        aria-label="New greeting"
      />
      <button type="submit" disabled={submitting || !draft.trim()}>
        Add
      </button>
    </form>
  );
}

interface SealedGreetingsProps {
  feed: Feed;
  syncRef: MutableRefObject<AwaitSync | undefined>;
}

function SealedGreetings({ feed, syncRef }: SealedGreetingsProps) {
  const { sealedQuery, refreshQuery, error } = useSealedView<Greeting>(feed.view);

  return sealedQuery ? (
    <GreetingList sealedQuery={sealedQuery} refreshQuery={refreshQuery} empty={feed.empty} syncRef={syncRef} />
  ) : error ? (
    <p role="alert">Couldn't load greetings.</p>
  ) : (
    <p>Loading…</p>
  );
}

interface GreetingListProps {
  sealedQuery: SealedLiveQuery<Greeting>;
  refreshQuery: () => Promise<SealedLiveQuery<Greeting>>;
  /** Shown in place of an empty list. */
  empty: string;
  syncRef: MutableRefObject<AwaitSync | undefined>;
}

function GreetingList({ sealedQuery, refreshQuery, empty, syncRef }: GreetingListProps) {
  const { data: greetings, status, error, utils } = useLiveQuery(sealedQuery, { refreshQuery });

  useEffect(() => {
    const awaitSync: AwaitSync = (txid) => utils.awaitTxId(txid, 10_000);
    syncRef.current = awaitSync;
    return () => {
      if (syncRef.current === awaitSync) syncRef.current = undefined;
    };
  }, [utils, syncRef]);

  return status === "error" ? (
    <p role="alert">Live updates stopped: {error.message}</p>
  ) : greetings === undefined ? (
    <p>Loading…</p>
  ) : (
    <>
      {status === "stale" && <p role="status">Reconnecting…</p>}
      {greetings.length === 0 ? (
        <p>{empty}</p>
      ) : (
        <ul className="greeting-list">
          {greetings.map((g) => (
            <li key={g.id}>{formatGreeting(g.message)}</li>
          ))}
        </ul>
      )}
    </>
  );
}
