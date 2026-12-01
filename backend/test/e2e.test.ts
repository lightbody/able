// POST /e2e/init/:dataset: the route browser tests use to give a Test User
// a starting state. The datasets here are stand-ins; each feature tests its
// own where its data lives.
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppContext } from "../src/context.js";
import { E2E_CLAIM, registerE2eRoutes } from "../src/routes/e2e.js";
import { buildApp } from "../src/server.js";
import { mintKeys, type TestKeys } from "./support/auth.js";

let keys: TestKeys;
let ctx: AppContext;
let app: FastifyInstance;
const loaded: string[] = [];

beforeAll(async () => {
  keys = await mintKeys();
  ctx = { jwks: keys.jwks } as AppContext;
  app = buildApp(ctx, "http://localhost:5173");
  registerE2eRoutes(app, ctx, {
    starter: { description: "A stand-in.", load: async (_ctx, userId) => void loaded.push(userId) },
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

const init = async (name: string, claims?: Record<string, unknown>) =>
  app.inject({
    method: "POST",
    url: `/e2e/init/${name}`,
    headers: { authorization: `Bearer ${await keys.token("user_test", claims)}` },
  });

describe("POST /e2e/init/:dataset", () => {
  it("doesn't exist unless turned on, as in Production", async () => {
    const prod = buildApp(ctx, "http://localhost:5173");
    await prod.ready();
    const res = await prod.inject({
      method: "POST",
      url: "/e2e/init/starter",
      headers: { authorization: `Bearer ${await keys.token("user_test", { [E2E_CLAIM]: "true" })}` },
    });
    expect(res.statusCode).toBe(404);
    await prod.close();
  });

  it("is on when the app is built with e2eDatasets", async () => {
    const preview = buildApp(ctx, "http://localhost:5173", { e2eDatasets: true });
    await preview.ready();
    const res = await preview.inject({ method: "POST", url: "/e2e/init/nothing-here" });
    expect(res.statusCode).toBe(401);
    await preview.close();
  });

  it("refuses a user whose token doesn't say they're a Test User", async () => {
    expect((await init("starter")).statusCode).toBe(403);
    expect((await init("starter", { [E2E_CLAIM]: "false" })).statusCode).toBe(403);
  });

  it("refuses a dataset that isn't in the registry", async () => {
    const res = await init("toString", { [E2E_CLAIM]: "true" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "unknown_dataset" });
  });

  it("loads the dataset for the signed-in Test User", async () => {
    const res = await init("starter", { [E2E_CLAIM]: "true" });
    expect(res.statusCode).toBe(200);
    expect(loaded).toEqual(["user_test"]);
  });
});
