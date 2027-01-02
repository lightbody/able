// "Hello world" for the API: shows the greeting the backend returns, which
// proves the page can reach it. Replace it with real features.

import { useAuth } from "@workos-inc/authkit-react"; // able:only auth
import { useEffect, useState } from "react";
import { apiFetch } from "./api";

export function Hello() {
  const { getAccessToken } = useAuth(); // able:only auth
  const [message, setMessage] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const gone = new AbortController();
    (async () => {
      const headers = async () => {
        const values: Record<string, string> = {};
        values.Authorization = `Bearer ${await getAccessToken()}`; // able:only auth
        return values;
      };
      const res = await apiFetch("/hello", { headers, signal: gone.signal });
      if (!res.ok) throw new Error(`GET /hello failed: ${res.status}`);
      const body = (await res.json()) as { message: string };
      if (!gone.signal.aborted) setMessage(body.message);
    })().catch(() => {
      if (!gone.signal.aborted) setFailed(true);
    });
    return () => gone.abort();
  }, [
    getAccessToken, // able:only auth
  ]);

  if (failed) return <p role="alert">Couldn't reach the API.</p>;
  return <p className="subtitle">{message ?? "Loading…"}</p>;
}
