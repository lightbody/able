// Says so when the app is over a rate limit, for as long as it lasts. The
// element is always there, so that screen readers announce the text.

import { useSyncExternalStore } from "react";
import { rateLimitWait } from "./api";

export function RateLimitNotice() {
  const waiting = useSyncExternalStore(rateLimitWait.subscribe, rateLimitWait.get, rateLimitWait.get);
  return (
    <p className="rate-limit-notice" role="status">
      {waiting && `You're going a bit fast. Try again in ${waiting.seconds} ${waiting.seconds === 1 ? "second" : "seconds"}.`}
    </p>
  );
}
