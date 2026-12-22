// What must never leave the app in what it reports about itself: secrets
// that ride in URLs. Anything that sends page URLs, request URLs, logs or
// replay data to another service runs what it sends through scrub() first.
//
// - Query values named in SECRET_PARAMS: an OAuth return carries
//   ?code=…&state=… until the app removes them, and a link may carry a
//   ?token=….
// - The path segment after each prefix in SECRET_PATHS: add the app's own
//   when a route takes a secret, such as an invite link ("/invite/") or a
//   password reset. Better still, keep secrets out of paths.

/** Query parameters whose values are secrets. */
export const SECRET_PARAMS = [
  "code",
  "state",
  "token",
  "access_token",
  "id_token",
  "refresh_token",
  "invitation_token",
];

/** Path prefixes whose next segment is a secret, e.g. "/invite/". */
export const SECRET_PATHS: string[] = [];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Replaces the secrets in one string. */
export function scrubText(text: string): string {
  let out = text;
  for (const prefix of SECRET_PATHS) {
    out = out.replace(new RegExp(`(${escapeRegExp(prefix)})[^/?#\\s"'<>]+`, "g"), "$1:redacted");
  }
  // "^" is for a query string on its own, without its "?"; "#" for values
  // carried in the fragment.
  const params = SECRET_PARAMS.map(escapeRegExp).join("|");
  return out.replace(new RegExp(`((?:^|[?&#])(?:${params})=)[^&#\\s"'<>]*`, "g"), "$1:redacted");
}

/**
 * Returns `value` with the secrets replaced in every string inside it,
 * however deeply nested: event properties, page metadata, replay
 * snapshots. Only arrays and plain objects are walked; anything else (a
 * Date, a typed array, an Error) passes through as it is.
 */
export function scrub<T>(value: T): T {
  if (typeof value === "string") return scrubText(value) as T;
  if (Array.isArray(value)) return value.map(scrub) as T;
  const proto = value && typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (proto === Object.prototype || proto === null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as object)) out[k] = scrub(v);
    return out as T;
  }
  return value;
}
