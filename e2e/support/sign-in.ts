// Signing in, for tests tagged @signed-in.
//
// As WorkOS recommends for automated tests, nothing drives the hosted
// AuthKit page: it shows a "verify you are human" check that a browser in
// CI can't pass. Instead, each test worker gets a test user of its own,
// made through WorkOS's API for this run and already marked verified (no
// inbox, no codes). It's signed in through the API, and its session goes
// where the app keeps one: AuthKit runs in devMode, so that's a refresh
// token in localStorage. After the run, the session is ended and the user
// deleted.
//
// This needs WORKOS_API_KEY, a CI Token that only CI holds (SECRETS.md),
// and WORKOS_CLIENT_ID from .github/deploy.env. The key and each user's
// password stay in this Node process: neither is ever typed into a page,
// so neither can appear in a trace or a report.
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { test as baseTest } from "@playwright/test";

type Test = typeof baseTest;

export const SIGNED_IN = "@signed-in";
export const authDir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", ".auth");
const WORKOS = "https://api.workos.com";

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} isn't set, so this @signed-in test can't make its test user. ` +
        "WORKOS_API_KEY is a GitHub secret that only CI has, and WORKOS_CLIENT_ID comes from " +
        ".github/deploy.env (SECRETS.md, \"Test users\"). Push, and let CI run it.",
    );
  }
  return value;
}

async function workos(method: string, apiPath: string, body?: object, withKey = true): Promise<Record<string, unknown>> {
  const res = await fetch(WORKOS + apiPath, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(withKey ? { Authorization: `Bearer ${env("WORKOS_API_KEY")}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  const json = (text.startsWith("{") ? JSON.parse(text) : {}) as Record<string, unknown>;
  if (res.status >= 400) {
    // Never echo the request: it holds the key or a password.
    const why = [json.error ?? json.code, json.error_description ?? json.message].filter(Boolean).join(": ");
    throw new Error(`WorkOS ${method} ${apiPath.split("?")[0]} failed: ${res.status} ${why} (an Environment failure, not a regression)`);
  }
  return json;
}

/** A test user, made for this run, signed in, with its session saved for Playwright. */
export class TestUser {
  private userId?: string;
  private sessionId?: string;
  private readonly marker: string;
  readonly file: string;

  constructor(
    private readonly baseURL: string,
    readonly name: string,
  ) {
    mkdirSync(authDir, { recursive: true });
    this.file = path.join(authDir, `${name}.json`);
    this.marker = path.join(authDir, `${name}.user`);
  }

  /** Makes the user and signs it in. Returns the storageState file. */
  async signIn(): Promise<string> {
    const clientId = env("WORKOS_CLIENT_ID");
    const run = process.env.GITHUB_RUN_ID ?? `local${Date.now().toString(36)}`;
    // example.com: WorkOS never needs to reach it, since the user is made
    // verified. The name says which run and worker made it.
    const email = `e2e+${run}-${this.name}-${randomBytes(3).toString("hex")}@example.com`;
    const password = `${randomBytes(24).toString("base64url")}aA1!`;

    const user = await workos("POST", "/user_management/users", { email, password, email_verified: true });
    this.userId = String(user.id);
    // So the run's teardown can delete it even if this worker dies.
    writeFileSync(this.marker, this.userId);

    const session = await workos("POST", "/user_management/authenticate", {
      client_id: clientId,
      client_secret: env("WORKOS_API_KEY"),
      grant_type: "password",
      email,
      password,
    });
    const accessToken = String(session.access_token);
    this.sessionId = (JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()) as { sid?: string }).sid;

    // Where authkit-js keeps a session in devMode.
    writeFileSync(
      this.file,
      JSON.stringify({
        cookies: [],
        origins: [
          {
            origin: new URL(this.baseURL).origin,
            localStorage: [{ name: `workos:refresh-token:${clientId}`, value: String(session.refresh_token) }],
          },
        ],
      }),
    );
    return this.file;
  }

  /** Ends the session and deletes the user. */
  async dispose(): Promise<void> {
    if (this.sessionId) {
      await workos("GET", `/user_management/sessions/logout?session_id=${encodeURIComponent(this.sessionId)}`, undefined, false).catch(() => {});
    }
    if (this.userId) {
      await deleteTestUser(this.userId);
      rmSync(this.marker, { force: true });
    }
    rmSync(this.file, { force: true });
  }
}

export async function deleteTestUser(userId: string): Promise<void> {
  await workos("DELETE", `/user_management/users/${encodeURIComponent(userId)}`);
}

/** Gives tests tagged @signed-in a session as the worker's test user. */
export function withSignIn(test: Test): Test {
  return test.extend<{ keepSession: void }, { testUser: { get: () => Promise<string> } }>({
    testUser: [
      // eslint-disable-next-line no-empty-pattern
      async ({}, use, workerInfo) => {
        const baseURL = workerInfo.project.use.baseURL;
        if (!baseURL) throw new Error("No baseURL in playwright.config.ts");
        const user = new TestUser(baseURL, `${workerInfo.project.name}-${workerInfo.parallelIndex}`);
        let file: Promise<string> | undefined;
        // Made the first time a test asks, so runs with no @signed-in test
        // make no user.
        await use({ get: () => (file ??= user.signIn()) });
        if (file) await user.dispose();
      },
      { scope: "worker" },
    ],
    storageState: async ({ testUser, storageState }, use, testInfo) => {
      if (!testInfo.tags.includes(SIGNED_IN)) return use(storageState);
      // Signing in needs a deployed app, and local runs leave out @deployed.
      if (!testInfo.tags.includes("@deployed")) {
        throw new Error(`Tag this test @deployed too: every ${SIGNED_IN} test needs a deployed app.`);
      }
      // Each run makes its own users, and signing in can write (a first
      // visit may create a user's data), so never against Production.
      if (testInfo.tags.includes("@smoke")) {
        throw new Error(`A ${SIGNED_IN} test can't be @smoke: Production only gets signed-out, read-only tests.`);
      }
      await use(await testUser.get());
    },
    keepSession: [
      async ({ page, testUser }, use, testInfo) => {
        await use();
        // Keep the newest refresh token for the worker's next test.
        if (testInfo.tags.includes(SIGNED_IN)) await page.context().storageState({ path: await testUser.get() });
      },
      { auto: true },
    ],
  }) as unknown as Test;
}
