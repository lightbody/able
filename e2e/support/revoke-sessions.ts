// After a run, end every session the Test User signed in with, then delete
// the saved files. CI uploads traces of failing tests, and a trace records
// network traffic, tokens included. Ending the sessions makes any token in
// a trace worthless.
//
// This is what AuthKit's own signOut() does: trade the refresh token for an
// access token, read the session id (sid) from it, and call WorkOS's
// logout URL with it. It's best effort: a failure is reported, never fatal.
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { authDir } from "./sign-in";

const WORKOS = "https://api.workos.com";

interface StorageState {
  origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
}

async function revoke(clientId: string, refreshToken: string, origin: string): Promise<boolean> {
  const res = await fetch(`${WORKOS}/user_management/authenticate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ client_id: clientId, grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  if (!res.ok) return false;
  const { access_token: accessToken } = (await res.json()) as { access_token: string };
  const payload = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()) as { sid?: string };
  if (!payload.sid) return false;
  const logout = new URL("/user_management/sessions/logout", WORKOS);
  logout.searchParams.set("session_id", payload.sid);
  const out = await fetch(logout, { redirect: "manual", headers: { Origin: origin } });
  return out.status < 400;
}

export default async function revokeSessions(): Promise<void> {
  if (!existsSync(authDir)) return;
  let ended = 0;
  let failed = 0;
  for (const file of readdirSync(authDir).filter((f) => f.endsWith(".json"))) {
    const state = JSON.parse(readFileSync(path.join(authDir, file), "utf8")) as StorageState;
    for (const { origin, localStorage } of state.origins) {
      for (const { name, value } of localStorage) {
        const m = name.match(/^workos:refresh-token:(.+)$/);
        if (!m) continue;
        try {
          if (await revoke(m[1], value, origin)) ended++;
          else failed++;
        } catch {
          failed++;
        }
      }
    }
  }
  rmSync(authDir, { recursive: true, force: true });
  if (ended + failed > 0) {
    console.log(`Test User sessions: ${ended} ended${failed ? `, ${failed} couldn't be ended` : ""}.`);
  }
}
