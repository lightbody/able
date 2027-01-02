// The rate limit: who it counts, what it refuses and what it leaves alone.

import { LIMITS, ROUTE_LIMITS } from "@myapp/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { beforeAll } from "vitest"; // able:only auth
import type { AppContext } from "../src/context.js"; // able:only auth
import { registerRateLimit } from "../src/rate-limit.js";
import { buildApp } from "../src/server.js";
import { mintKeys, type TestKeys } from "./support/auth.js"; // able:only auth

const ORIGIN = "http://localhost:5173";
const MAX = 3;

let app: FastifyInstance;
// able:begin auth
let keys: TestKeys;

beforeAll(async () => {
  keys = await mintKeys();
});
// able:end

beforeEach(async () => {
  app = buildApp(
    { jwks: keys.jwks } as AppContext, // able:only auth
    ORIGIN,
    { rateLimitMax: MAX },
  );
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

/** Sends GET /hello `times` times, and returns the last response. */
async function hello(headers: Record<string, string>, times = 1) {
  for (let i = 1; i < times; i++) await app.inject({ url: "/hello", headers });
  return app.inject({ url: "/hello", headers });
}

describe("rate limit", () => {
  it("refuses requests over the limit, saying when to retry", async () => {
    const headers = { origin: ORIGIN, "fly-client-ip": "203.0.113.1" };
    expect((await hello(headers, MAX)).statusCode).not.toBe(429);

    const res = await hello(headers);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: "rate_limited" });
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    // The browser can read both the response and the header.
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(res.headers["access-control-expose-headers"]).toBe("retry-after");
  });

  it("counts each IP address apart", async () => {
    expect((await hello({ "fly-client-ip": "203.0.113.1" }, MAX + 1)).statusCode).toBe(429);
    expect((await hello({ "fly-client-ip": "203.0.113.2" })).statusCode).not.toBe(429);
  });

  it("counts an IPv6 network as one client", async () => {
    expect((await hello({ "fly-client-ip": "2001:db8::1" }, MAX + 1)).statusCode).toBe(429);
    expect((await hello({ "fly-client-ip": "2001:db8::2" })).statusCode).toBe(429);
  });

  // able:begin auth
  it("counts a signed-in user wherever they are, apart from others at the same address", async () => {
    const ann = { authorization: `Bearer ${await keys.token("user_ann")}` };
    const bob = { authorization: `Bearer ${await keys.token("user_bob")}` };
    const ip = "203.0.113.1";
    expect((await hello({ ...ann, "fly-client-ip": ip }, MAX)).statusCode).toBe(200);
    expect((await hello({ ...ann, "fly-client-ip": "203.0.113.2" })).statusCode).toBe(429);
    expect((await hello({ ...bob, "fly-client-ip": ip })).statusCode).toBe(200);
  });

  it("counts a token it can't verify by IP address, never by the user it names", async () => {
    const other = await mintKeys();
    const ip = "203.0.113.1";
    for (let i = 0; i < MAX; i++) {
      await hello({ authorization: `Bearer ${await other.token(`user_${i}`)}`, "fly-client-ip": ip });
    }
    const forged = { authorization: `Bearer ${await other.token("user_ann")}`, "fly-client-ip": ip };
    expect((await hello(forged)).statusCode).toBe(429);

    const ann = { authorization: `Bearer ${await keys.token("user_ann")}`, "fly-client-ip": ip };
    expect((await hello(ann)).statusCode).toBe(200);
  });
  // able:end

  it("covers paths that match no route", async () => {
    const headers = { "fly-client-ip": "203.0.113.1" };
    for (let i = 0; i < MAX; i++) {
      const res = await app.inject({ url: "/nope", headers });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: "not_found" });
    }
    const res = await app.inject({ url: "/nope", headers });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: "rate_limited" });
    // One count with known paths, and each request counted once.
    expect((await hello(headers)).statusCode).toBe(429);
  });

  it("counts reads and writes apart", async () => {
    const headers = { "fly-client-ip": "203.0.113.1" };
    expect((await hello(headers, MAX + 1)).statusCode).toBe(429);
    expect((await app.inject({ method: "POST", url: "/nope", headers })).statusCode).toBe(404);
  });

  it("gives each route the limit it's listed with, and the rest their method's", async () => {
    const own = Fastify();
    registerRateLimit(own, { routes: [{ method: "POST", path: "/export/:id", limit: "costly" }] });
    own.register(async (api) => {
      for (const url of ["/export/:id", "/notes"]) api.post(url, async () => "ok");
    });
    const post = (url: string) => own.inject({ method: "POST", url, headers: { "fly-client-ip": "203.0.113.1" } });
    for (let i = 0; i < LIMITS.costly.max; i++) expect((await post(`/export/${i}`)).statusCode).toBe(200);
    expect((await post("/export/x")).statusCode).toBe(429);
    for (let i = 0; i < LIMITS.write.max; i++) expect((await post("/notes")).statusCode).toBe(200);
    expect((await post("/notes")).statusCode).toBe(429);
    await own.close();
  });

  it("lists only routes that exist", () => {
    for (const { method, path: url } of ROUTE_LIMITS) {
      expect(app.hasRoute({ method, url }), `${method} ${url} in shared/src/rate-limits.ts`).toBe(true);
    }
  });

  it("counts requests to unknown paths whose body can't be parsed", async () => {
    const bad = () =>
      app.inject({
        method: "POST",
        url: "/nope",
        headers: { "fly-client-ip": "203.0.113.1", "content-type": "application/json" },
        payload: "{bad",
      });
    for (let i = 0; i < MAX; i++) expect((await bad()).statusCode).toBe(400);
    expect((await bad()).statusCode).toBe(429);
  });

  it("still remembers a caller after thousands of others", async () => {
    expect((await hello({ "fly-client-ip": "203.0.113.1" }, MAX + 1)).statusCode).toBe(429);
    // More than the plugin keeps by default (5,000).
    for (let i = 0; i < 5_100; i++) await hello({ "fly-client-ip": `10.0.${i >> 8}.${i & 255}` });
    expect((await hello({ "fly-client-ip": "203.0.113.1" })).statusCode).toBe(429);
  });

  it("remembers as well for a route with its own limit", async () => {
    const own = Fastify();
    registerRateLimit(own, {});
    own.register(async (api) => {
      api.get("/costly", { config: { rateLimit: { max: 1 } } }, async () => "ok");
    });
    const costly = async (ip: string) =>
      (await own.inject({ url: "/costly", headers: { "fly-client-ip": ip } })).statusCode;
    expect(await costly("203.0.113.1")).toBe(200);
    expect(await costly("203.0.113.1")).toBe(429);
    for (let i = 0; i < 5_100; i++) await costly(`10.0.${i >> 8}.${i & 255}`);
    expect(await costly("203.0.113.1")).toBe(429);
    await own.close();
  });

  it("never limits /health or CORS preflights", async () => {
    for (let i = 0; i <= MAX; i++) {
      expect((await app.inject({ url: "/health" })).statusCode).toBe(200);
      const preflight = await app.inject({
        method: "OPTIONS",
        url: "/hello",
        headers: { origin: ORIGIN, "access-control-request-method": "GET" },
      });
      expect(preflight.statusCode).toBe(204);
    }
  });
});
