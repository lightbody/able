// Only the Worker in front may call the backend (src/edge.ts).

import { execFileSync } from "node:child_process";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { AppContext } from "../src/context.js"; // able:only auth
import { type EdgeOptions, edgeOptions } from "../src/edge.js";
import { buildApp } from "../src/server.js";

const SECRET = "the-secret";
const fromWorker = { "x-edge-secret": SECRET };
const MAX = 2;

let app: FastifyInstance;
async function start(edge: EdgeOptions): Promise<void> {
  app = buildApp(
    { jwks: new Map() } as unknown as AppContext, // able:only auth
    "http://localhost:5173",
    { edge, rateLimitMax: MAX },
  );
  await app.ready();
}
afterEach(() => app?.close());

const status = async (url: string, headers: Record<string, string> = {}) =>
  (await app.inject({ url, headers })).statusCode;

describe("requests that didn't come through the Worker", () => {
  it("are refused, whatever the path", async () => {
    await start({ secret: SECRET });
    for (const url of ["/hello", "/nope"]) {
      const res = await app.inject({ url });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: "forbidden" });
      expect(await status(url, { "x-edge-secret": "a guess" })).toBe(403);
      expect(await status(url, fromWorker)).not.toBe(403);
    }
  });

  it("are refused before their body is read", async () => {
    await start({ secret: SECRET });
    const headers = { "content-type": "application/json" };
    expect((await app.inject({ method: "POST", url: "/hello", headers, payload: "{bad" })).statusCode).toBe(403);
  });

  it("are served while an app moves from Cloudflare Pages", async () => {
    await start({ secret: SECRET, allowDirect: true });
    expect(await status("/hello")).not.toBe(403);
  });

  it("learn from /health only that it's up", async () => {
    await start({ secret: SECRET });
    expect((await app.inject({ url: "/health" })).json()).toEqual({ status: "ok" });
    expect((await app.inject({ url: "/health", headers: fromWorker })).json()).toHaveProperty("version");
  });
});

describe("the client's address", () => {
  it("is the one the Worker passed on, so its visitors are counted apart", async () => {
    await start({ secret: SECRET });
    // Every request arrives from the same Cloudflare address.
    const visitor = (ip: string) => ({ ...fromWorker, "fly-client-ip": "192.0.2.1", "x-edge-client-ip": ip });
    for (let i = 0; i < MAX; i++) await status("/hello", visitor("203.0.113.1"));
    expect(await status("/hello", visitor("203.0.113.1"))).toBe(429);
    expect(await status("/hello", visitor("203.0.113.2"))).not.toBe(429);
  });

  it("is never one a direct caller claims", async () => {
    await start({ secret: SECRET, allowDirect: true });
    const claim = (ip: string) => ({ "fly-client-ip": "203.0.113.1", "x-edge-client-ip": ip });
    for (let i = 0; i < MAX; i++) await status("/hello", claim(`198.51.100.${i}`));
    expect(await status("/hello", claim("198.51.100.99"))).toBe(429);
  });
});

describe("edgeOptions", () => {
  it("won't let a deployed app start without the secret", () => {
    expect(() => edgeOptions({ FLY_APP_NAME: "app" })).toThrow("EDGE_SECRET");
    expect(edgeOptions({ FLY_APP_NAME: "app", EDGE_SECRET: SECRET })).toEqual({ secret: SECRET, allowDirect: false });
    expect(edgeOptions({})).toEqual({ secret: undefined, allowDirect: false });
  });
});

describe("edge-secret.mjs", () => {
  const script = path.resolve(import.meta.dirname, "../../.github/scripts/edge-secret.mjs");
  const derive = (app: string, key: string) =>
    execFileSync(process.execPath, [script, app], { env: { FLY_API_TOKEN: key }, encoding: "utf8", stdio: "pipe" }).trim();

  it("gives each app its own secret, the same every time", () => {
    const key = "k".repeat(32);
    expect(derive("app", key)).toBe(derive("app", key));
    expect(derive("app", key)).toMatch(/^[0-9a-f]{64}$/);
    expect(derive("app", key)).not.toBe(derive("app-pr-1", key));
  });

  it("refuses a missing or short key", () => {
    expect(() => derive("app", "")).toThrow("missing");
    expect(() => derive("app", "short")).toThrow("32 characters");
  });
});
