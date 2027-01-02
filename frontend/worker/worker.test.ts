// The Worker in Cloudflare's own runtime, run by Wrangler from the config a
// deploy uses, with stand-ins for what's behind it.

import { createHash } from "node:crypto"; // able:only backend
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { workerConfig } from "./config.ts";

const frontend = path.resolve(import.meta.dirname, "..");
/** What reached the stand-in server behind the Worker. */
const seen: Array<{ method?: string; url?: string; headers: IncomingMessage["headers"]; body: string }> = [];

let dir: string;
let behind: Server;
let wrangler: ChildProcess;
let origin: string;

const listen = (server: Server) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

beforeAll(async () => {
  behind = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.url === "/moved") return res.writeHead(302, { Location: "/elsewhere" }).end();
      res.writeHead(req.url === "/limited" ? 429 : 200, { "Content-Type": "application/json", "Retry-After": "7" });
      res.end('{"from":"behind"}');
    });
  });
  // able:begin backend
  // A WebSocket that says which path it was opened on.
  behind.on("upgrade", (req, socket) => {
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`);
    socket.on("error", () => {});
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept.digest("base64")}\r\n\r\n`,
    );
    const text = Buffer.from(`${req.url} ${req.headers["x-edge-secret"]}`);
    socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
  });
  // able:end
  const port = await listen(behind);
  const spare = createServer();
  const workerPort = await listen(spare);
  await new Promise((resolve) => spare.close(resolve));
  origin = `http://127.0.0.1:${workerPort}`;

  // The real config, in a folder of its own with a small built app.
  // (npm may have hoisted everything out of this workspace's node_modules.)
  mkdirSync(path.join(frontend, "node_modules"), { recursive: true });
  dir = mkdtempSync(path.join(frontend, "node_modules", ".worker-test-"));
  mkdirSync(path.join(dir, "dist"));
  writeFileSync(path.join(dir, "dist/index.html"), "<title>The app</title>");
  writeFileSync(path.join(dir, "dist/version.json"), '{"version":"abc"}');
  symlinkSync(path.join(frontend, "worker"), path.join(dir, "worker"));
  const config = workerConfig({
    APP_HANDLE: "app",
    PROD_FRONTEND_ORIGIN: origin,
    FLY_BACKEND_APP: "app", // able:only backend
  });
  // The settings that are addresses, each with its path on the stand-in.
  const standIns: Record<string, string> = {
    BACKEND_ORIGIN: "", // able:only backend
    FARO_COLLECTOR_URL: "/faro", // able:only observability
  };
  config.vars = {
    ...config.vars,
    ...Object.fromEntries(Object.entries(standIns).map(([name, at]) => [name, `http://127.0.0.1:${port}${at}`])),
    EDGE_SECRET: "the-secret", // able:only backend
  };
  // able:begin backend
  // Lower, so the tests reach them quickly.
  for (const one of config.ratelimits ?? []) {
    if (one.name === "API_LIMIT_WRITE") one.simple.limit = 20;
    if (one.name === "API_LIMIT_ADDRESS") one.simple.limit = 150;
  }
  // able:end
  writeFileSync(path.join(dir, "wrangler.json"), JSON.stringify(config));

  const bin = path.join(path.dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js");
  wrangler = spawn(process.execPath, [bin, "dev", "--port", String(workerPort), "--ip", "127.0.0.1", "--inspector-port", "0"], {
    cwd: dir,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
  });
  let output = "";
  wrangler.stdout?.on("data", (chunk) => (output += chunk));
  wrangler.stderr?.on("data", (chunk) => (output += chunk));
  const deadline = Date.now() + 55_000;
  while (!(await fetch(`${origin}/version.json`).then((res) => res.ok).catch(() => false))) {
    if (Date.now() > deadline || wrangler.exitCode !== null) throw new Error(`The Worker didn't start:\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}, 60_000);

afterAll(async () => {
  if (wrangler?.exitCode === null) {
    const stopped = new Promise((resolve) => wrangler.once("exit", resolve));
    wrangler.kill();
    await stopped;
  }
  behind?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

it("serves built files, and index.html for the app's own pages", async () => {
  expect(await (await fetch(`${origin}/version.json`)).json()).toEqual({ version: "abc" });
  for (const page of ["/", "/notes/12"]) {
    const res = await fetch(`${origin}${page}`, { headers: { "Sec-Fetch-Mode": "navigate" } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("The app");
  }
});

// able:begin backend
it("sends /api to the backend without the prefix, and brings its answer back", async () => {
  const res = await fetch(`${origin}/api/notes?page=2&q=a%2Fb`, {
    method: "POST",
    headers: { Authorization: "Bearer token", traceparent: "00-abc-def-01", "Content-Type": "application/json" },
    body: '{"text":"hi"}',
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ from: "behind" });
  const got = seen.at(-1);
  expect(got).toMatchObject({ method: "POST", url: "/notes?page=2&q=a%2Fb", body: '{"text":"hi"}' });
  expect(got?.headers).toMatchObject({ authorization: "Bearer token", "x-edge-secret": "the-secret" });
  expect(got?.headers.traceparent).toBeTruthy();
});

it("passes on errors, their headers and redirects as they are", async () => {
  const limited = await fetch(`${origin}/api/limited`);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("7");
  expect((await fetch(`${origin}/api/moved`, { redirect: "manual" })).status).toBe(302);
});

it("replaces the headers the backend trusts, whatever the client sent", async () => {
  await fetch(`${origin}/api/me`, { headers: { "x-edge-secret": "guess", "x-edge-client-ip": "198.51.100.9" } });
  const headers = seen.at(-1)?.headers;
  expect(headers?.["x-edge-secret"]).toBe("the-secret");
  expect(headers?.["x-edge-client-ip"]).not.toBe("198.51.100.9");
});

it("carries WebSockets", async () => {
  const socket = new WebSocket(`${origin.replace("http", "ws")}/api/live`);
  const message = await new Promise((resolve, reject) => {
    socket.onmessage = (event) => resolve(event.data);
    socket.onerror = () => reject(new Error("the WebSocket failed"));
  });
  socket.close();
  expect(message).toBe("/live the-secret");
});

it("never leaves the backend's own host", async () => {
  await fetch(`${origin}/api//evil.example/x`);
  expect(seen.at(-1)?.url).toBe("//evil.example/x");
});
// able:end

// able:begin observability
it("forwards the page's error reports, and refuses anyone else's", async () => {
  const report = { method: "POST", body: JSON.stringify({ meta: {}, exceptions: [] }) };
  const own = await fetch(`${origin}/telemetry/collect`, { ...report, headers: { Origin: origin } });
  expect(own.status).toBe(200);
  expect(seen.at(-1)).toMatchObject({ method: "POST", url: "/faro" });

  const other = await fetch(`${origin}/telemetry/collect`, { ...report, headers: { Origin: "https://evil.example" } });
  expect(other.status).toBe(403);
  expect((await fetch(`${origin}/telemetry/collect`)).status).toBe(405);
  expect((await fetch(`${origin}/telemetry/other`)).status).toBe(404);
});
// able:end

// able:begin backend
/** Writes `times` at once, and returns the statuses. Twice a limit, plus one, goes over it even if a minute ends partway. */
const write = (times: number, token: (i: number) => string) =>
  Promise.all(
    Array.from({ length: times }, (_, i) =>
      fetch(`${origin}/api/notes`, { method: "POST", headers: { Authorization: token(i) } }),
    ),
  );

it("refuses a caller over a route's limit before the backend hears of it, and nobody else", async () => {
  const before = seen.length;
  const answers = await write(41, () => "Bearer ann");
  const refused = answers.filter((res) => res.status === 429);
  expect(refused.length).toBeGreaterThan(0);
  expect(seen.length - before).toBe(41 - refused.length);
  expect(await refused[0].json()).toEqual({ error: "rate_limited" });
  expect(refused[0].headers.get("Retry-After")).toBe("65");
  expect(refused[0].headers.get("X-Rate-Limited-By")).toBe("write");

  expect((await write(1, () => "Bearer bob"))[0].status).toBe(200);
  expect((await fetch(`${origin}/api/notes`, { headers: { Authorization: "Bearer ann" } })).status).toBe(200);
});

// Last, as it uses up the address's limit for the tests after it.
it("refuses a flood from one address, whatever tokens and addresses it makes up", async () => {
  const answers = await write(301, (i) => `Bearer made-up-${i}`);
  expect(answers.some((res) => res.headers.get("X-Rate-Limited-By") === "address")).toBe(true);
});
// able:end
