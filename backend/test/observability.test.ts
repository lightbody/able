// The evidence an unexpected error leaves: the exception on the request's
// span, and the fingerprint on its span and log line.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { context, type Span, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import Fastify, { type FastifyInstance } from "fastify";
import { pino } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppError, errorHandler } from "../src/errors.js";
import { errorLogMixin } from "../src/observability.js";
import { destinations, scrubLogs, scrubSpans } from "../src/telemetry.js";
import { SECRET_PATHS } from "../src/privacy.js";

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
const tracer = provider.getTracer("test");
const lines: Array<Record<string, unknown>> = [];
let app: FastifyInstance;
const spans = new Map<string, Span>();

function loadItem(): never {
  throw new Error("could not load item 123456");
}

beforeAll(async () => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  const logger = pino({ level: "info", mixin: errorLogMixin }, { write: (l: string) => void lines.push(JSON.parse(l)) });
  app = Fastify({ loggerInstance: logger });
  app.setErrorHandler(errorHandler);
  // A server span per request, active while it's handled, as the http
  // instrumentation makes in production (inject() doesn't carry a caller's
  // context in).
  app.addHook("onRequest", (req, _reply, done) => {
    const span = tracer.startSpan(`GET ${req.url}`);
    spans.set(req.id, span);
    context.with(trace.setSpan(context.active(), span), done);
  });
  app.addHook("onResponse", async (req) => {
    spans.get(req.id)?.end();
  });
  app.get("/boom", async () => loadItem());
  app.get("/missing", async () => {
    throw AppError.notFound();
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  context.disable();
});

beforeEach(() => {
  exporter.reset();
  lines.length = 0;
});

/** One request, and its server span. */
async function request(url: string) {
  exporter.reset();
  const res = await app.inject({ method: "GET", url });
  await provider.forceFlush();
  return { res, span: exporter.getFinishedSpans().at(-1)! };
}

describe("an unexpected error", () => {
  it("records the exception and fingerprint on the request's span", async () => {
    const { res, span } = await request("/boom");
    expect(res.statusCode).toBe(500);
    expect(span.status.code).toBe(2); // ERROR
    const fp = span.attributes["error.fingerprint"];
    expect(fp).toMatch(/^[0-9a-f]{16}$/);
    expect(span.attributes["error.fingerprint.layer"]).toBe("stack");
    const event = span.events.find((e) => e.name === "exception");
    expect(event?.attributes).toMatchObject({
      "exception.type": "Error",
      "exception.message": "could not load item 123456",
      "error.fingerprint": fp,
    });
    expect(String(event?.attributes?.["exception.stacktrace"])).toContain("loadItem");
  });

  it("logs the same fingerprint, the same on every request", async () => {
    const first = await request("/boom");
    const second = await request("/boom");
    const errors = lines.filter((l) => l.level === 50);
    expect(errors).toHaveLength(2);
    expect(errors[0]["error.fingerprint"]).toBe(first.span.attributes["error.fingerprint"]);
    expect(errors[1]["error.fingerprint"]).toBe(errors[0]["error.fingerprint"]);
    expect(second.span.attributes["error.fingerprint"]).toBe(errors[0]["error.fingerprint"]);
    expect(errors[0].err).toMatchObject({ type: "Error", message: "could not load item 123456" });
  });
});

describe("an expected error (AppError)", () => {
  it("leaves no exception, fingerprint or error line", async () => {
    const { res, span } = await request("/missing");
    expect(res.statusCode).toBe(404);
    expect(span.status.code).not.toBe(2);
    expect(span.events).toHaveLength(0);
    expect(span.attributes["error.fingerprint"]).toBeUndefined();
    expect(lines.filter((l) => l.level === 50)).toHaveLength(0);
  });
});

describe("errorLogMixin", () => {
  it("adds nothing below the error level, or without an error", () => {
    expect(errorLogMixin({ err: new Error("x") }, 40)).toEqual({});
    expect(errorLogMixin({ msg: "x" }, 50)).toEqual({});
    expect(errorLogMixin({ err: new Error("x") }, 60)).toHaveProperty("error.fingerprint");
  });
});

describe("telemetry destinations", () => {
  const grafana = {
    OTEL_EXPORTER_OTLP_ENDPOINT: "https://otlp.example.net/otlp",
    OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Basic%20Z3JhZmFuYQ==,X-Scope=team",
  };

  it("is off with nothing configured", () => {
    expect(destinations({})).toEqual([]);
  });

  it("sends to the standard OTEL_* endpoint alone by default", () => {
    expect(destinations(grafana)).toEqual([{}]);
  });

  it("adds a second destination, per signal, with its own headers", () => {
    const [primary, second] = destinations({
      ...grafana,
      OTEL_SECONDARY_ENDPOINT: "https://otlp.second.example/i/",
      OTEL_SECONDARY_HEADERS: "Authorization=Bearer%20second_key",
    });
    expect(primary).toEqual({});
    expect(second.url?.("traces")).toBe("https://otlp.second.example/i/v1/traces");
    expect(second.url?.("logs")).toBe("https://otlp.second.example/i/v1/logs");
    // The primary's other headers are blanked, never inherited.
    expect(second.headers).toEqual({ Authorization: "Bearer second_key", "X-Scope": "" });
  });

  it("needs both the endpoint and its headers", () => {
    expect(destinations({ ...grafana, OTEL_SECONDARY_ENDPOINT: "https://otlp.second.example/i" })).toHaveLength(1);
    expect(destinations({ OTEL_SECONDARY_HEADERS: "Authorization=Bearer%20x" })).toEqual([]);
  });
});

describe("the machine's id", () => {
  /** What a backend process exports as metrics, as raw OTLP (strings in it are plain text). */
  async function exportedMetrics(env: NodeJS.ProcessEnv): Promise<string> {
    const bodies: Buffer[] = [];
    const collector = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      if (req.url === "/v1/metrics") bodies.push(Buffer.concat(chunks));
      res.end();
    });
    await once(collector.listen(0, "127.0.0.1"), "listening");
    try {
      const script = `
        const { metrics } = await import("@opentelemetry/api");
        const { shutdownTelemetry } = await import("./src/telemetry.ts");
        metrics.getMeter("test").createCounter("test.count").add(1);
        await shutdownTelemetry();`;
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "--import", "./src/telemetry.ts", "--input-type=module", "-e", script],
        {
          cwd: new URL("..", import.meta.url),
          env: {
            PATH: process.env.PATH,
            OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${(collector.address() as AddressInfo).port}`,
            OTEL_SERVICE_NAME: "test-backend",
            ...env,
          },
          stdio: ["ignore", "ignore", "inherit"],
        },
      );
      const [code] = await once(child, "exit");
      expect(code).toBe(0);
    } finally {
      collector.close();
    }
    const sent = Buffer.concat(bodies).toString("latin1");
    expect(sent).toContain("test.count");
    expect(sent).toContain("test-backend");
    return sent;
  }

  it("is on every metric, so each machine has its own series", async () => {
    expect(await exportedMetrics({ FLY_MACHINE_ID: "machine-a1" })).toMatch(/service\.instance\.id[^a-z]*machine-a1/);
  }, 30_000);

  it("is left out where there's none, rather than made up", async () => {
    expect(await exportedMetrics({})).not.toContain("service.instance.id");
  }, 30_000);
});

describe("secrets in URLs", () => {
  // The app's own prefixes, put back afterwards.
  const registered = [...SECRET_PATHS];
  beforeAll(() => void SECRET_PATHS.push("/invites/"));
  afterAll(() => void SECRET_PATHS.splice(0, SECRET_PATHS.length, ...registered));

  it("are scrubbed from spans before they're exported", async () => {
    const out = new InMemorySpanExporter();
    const spansOut = new TracerProvider({ spanProcessors: [scrubSpans, new SimpleSpanProcessor({ exporter: out })] });
    const span = spansOut.getTracer("test").startSpan("GET");
    span.setAttributes({ "url.path": "/invites/s3cret", "url.query": "code=s3cret&x=1", "server.port": 80 });
    span.addEvent("exception", { "exception.message": "bad link /invites/s3cret" });
    span.setStatus({ code: 2, message: "bad link /invites/s3cret" });
    span.end();
    await spansOut.forceFlush();
    const [sent] = out.getFinishedSpans();
    expect(sent.attributes).toEqual({
      "url.path": "/invites/:redacted",
      "url.query": "code=:redacted&x=1",
      "server.port": 80,
    });
    expect(sent.events[0].attributes).toEqual({ "exception.message": "bad link /invites/:redacted" });
    expect(sent.status.message).toBe("bad link /invites/:redacted");
  });

  it("are scrubbed before every destination, the second one too", async () => {
    // startTelemetry() puts scrubSpans ahead of one exporter per destination.
    const grafana = new InMemorySpanExporter();
    const second = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [
        scrubSpans,
        new SimpleSpanProcessor({ exporter: grafana }),
        new SimpleSpanProcessor({ exporter: second }),
      ],
    });
    const span = provider.getTracer("test").startSpan("GET");
    span.setAttributes({ "url.path": "/invites/s3cret", "url.query": "token=s3cret" });
    span.end();
    await provider.forceFlush();
    for (const out of [grafana, second]) {
      expect(out.getFinishedSpans()[0].attributes).toEqual({
        "url.path": "/invites/:redacted",
        "url.query": "token=:redacted",
      });
    }
  });

  it("are scrubbed from log records before they're exported", async () => {
    const out = new InMemoryLogRecordExporter();
    const logs = new LoggerProvider({ processors: [scrubLogs, new SimpleLogRecordProcessor({ exporter: out })] });
    logs.getLogger("test").emit({
      body: "GET /invites/s3cret",
      attributes: { req: { method: "GET", url: "/invites/s3cret?token=s3cret" } },
    });
    await logs.forceFlush();
    const [sent] = out.getFinishedLogRecords();
    expect(sent.body).toBe("GET /invites/:redacted");
    expect(sent.attributes.req).toEqual({ method: "GET", url: "/invites/:redacted?token=:redacted" });
  });
});
