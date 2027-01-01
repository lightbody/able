// What the Worker's runtime test (worker.test.ts) can't show: the client's
// address, which only Cloudflare can set, and a backend that can't be reached.

import { afterEach, expect, it, vi } from "vitest";
import { api } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

const env = { BACKEND_ORIGIN: "https://app-backend.example", EDGE_SECRET: "s" };

it("tells the backend the address Cloudflare saw, not one the client claims", async () => {
  const fetched = vi.fn(async (_request: Request) => new Response("ok"));
  vi.stubGlobal("fetch", fetched);
  const headers = { "CF-Connecting-IP": "203.0.113.1", "x-edge-client-ip": "198.51.100.9" };
  await api.handle(new Request("https://app.example/api/me", { headers }), env);
  expect(fetched.mock.calls[0][0].url).toBe("https://app-backend.example/me");
  expect(fetched.mock.calls[0][0].headers.get("x-edge-client-ip")).toBe("203.0.113.1");
});

it("answers in the app's own error shape when the backend can't be reached", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("connection refused")));
  const res = await api.handle(new Request("https://app.example/api/me"), env);
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ error: "upstream_error" });
});
