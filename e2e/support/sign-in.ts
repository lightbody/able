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
import type {
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType,
} from "@playwright/test";

/** What fixtures.ts hands us: Playwright's test, plus its `dataset` option. */
type Test = TestType<
  PlaywrightTestArgs & PlaywrightTestOptions & { dataset: string | undefined },
  PlaywrightWorkerArgs & PlaywrightWorkerOptions
>;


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

/**
 * A signed-in user for tests, with its session saved for Playwright. Either
 * a Test User made for this run (TestUser.make), or the app's long-lived
 * smoke user (TestUser.smoke).
 */
export class TestUser {
  private userId?: string;
  private sessionId?: string;
  private accessToken?: string;
  private readonly marker: string;
  readonly file: string;

  private constructor(
    private readonly baseURL: string,
    readonly name: string,
    private readonly kind: "made" | "smoke",
  ) {
    mkdirSync(authDir, { recursive: true });
    this.file = path.join(authDir, `${name}.json`);
    this.marker = path.join(authDir, `${name}.user`);
  }

  /** A Test User made for this run, deleted by dispose(). */
  static make(baseURL: string, name: string): TestUser {
    return new TestUser(baseURL, name, "made");
  }

  /**
   * The smoke user: a real account the app's owner set up, in a state they
   * chose (SECRETS.md, "The smoke user"). Never changed or deleted here.
   */
  static smoke(baseURL: string, name: string): TestUser {
    return new TestUser(baseURL, name, "smoke");
  }

  /** Signs in (making the user first, if it's a Test User). Returns the storageState file. */
  async signIn(): Promise<string> {
    const clientId = env("WORKOS_CLIENT_ID");
    let email: string;
    let password: string;
    if (this.kind === "smoke") {
      email = smokeEnv("SMOKE_USER_EMAIL");
      password = smokeEnv("SMOKE_USER_PASSWORD");
    } else {
      const run = process.env.GITHUB_RUN_ID ?? `local${Date.now().toString(36)}`;
      // example.com: WorkOS never needs to reach it, since the user is made
      // verified. The name says which run and worker made it.
      email = `e2e+${run}-${this.name}-${randomBytes(3).toString("hex")}@example.com`;
      password = `${randomBytes(24).toString("base64url")}aA1!`;
      // metadata.e2e: WorkOS's JWT template copies it into the access token
      // as urn:able:e2e, the claim POST /e2e/init checks. Only this key can
      // set it.
      const user = await workos("POST", "/user_management/users", {
        email,
        password,
        email_verified: true,
        metadata: { e2e: "true" },
      });
      this.userId = String(user.id);
      // So the run's teardown can delete it even if this worker dies.
      writeFileSync(this.marker, this.userId);
    }

    const session = await workos("POST", "/user_management/authenticate", {
      client_id: clientId,
      client_secret: env("WORKOS_API_KEY"),
      grant_type: "password",
      email,
      password,
    });
    this.accessToken = String(session.access_token);
    this.sessionId = (JSON.parse(Buffer.from(this.accessToken.split(".")[1], "base64url").toString()) as { sid?: string }).sid;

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

  /**
   * Loads a dataset (backend/src/e2e/datasets.ts) for this user, through
   * POST /e2e/init/:dataset on the Preview's backend. Test Users only.
   */
  async load(dataset: string): Promise<void> {
    if (this.kind !== "made" || !this.accessToken) throw new Error("Only a signed-in Test User can load a dataset.");
    const api = process.env.E2E_API_URL;
    if (!api) throw new Error("E2E_API_URL isn't set: datasets need a deployed backend (a Preview).");
    const res = await fetch(`${api}/e2e/init/${encodeURIComponent(dataset)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`Loading dataset "${dataset}" failed: ${res.status} ${body.error ?? ""}`);
    }
  }

  /** Ends the session, and deletes the user if this run made it. */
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

function smokeEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} isn't set, so this @smoke @signed-in test can't sign in as the smoke user. ` +
        "Set up the smoke user (SECRETS.md, \"The smoke user\"), or make the test signed-out.",
    );
  }
  return value;
}

export async function deleteTestUser(userId: string): Promise<void> {
  await workos("DELETE", `/user_management/users/${encodeURIComponent(userId)}`);
}

type Lazy = { get: () => Promise<string>; user: TestUser; used: () => boolean };

function lazy(user: TestUser): Lazy {
  let file: Promise<string> | undefined;
  return { user, get: () => (file ??= user.signIn()), used: () => file !== undefined };
}

/**
 * Signs in tests tagged @signed-in:
 * - a @smoke test as the smoke user, wherever it runs;
 * - a test with a dataset (test.use({ dataset: "…" })) as a fresh Test User
 *   of its own, with that dataset loaded;
 * - any other as the worker's shared Test User.
 */
export function withSignIn<T extends Test>(test: T): T {
  return test.extend<{ keepSession: void; ownUser: TestUser | undefined }, { shared: Lazy; smokeUser: Lazy }>({
    shared: [
      // eslint-disable-next-line no-empty-pattern
      async ({}, use, workerInfo) => {
        const l = lazy(TestUser.make(baseUrl(workerInfo), `${workerInfo.project.name}-${workerInfo.parallelIndex}`));
        // Made the first time a test asks, so runs with no @signed-in test
        // make no user.
        await use(l);
        if (l.used()) await l.user.dispose();
      },
      { scope: "worker" },
    ],
    smokeUser: [
      // eslint-disable-next-line no-empty-pattern
      async ({}, use, workerInfo) => {
        const l = lazy(TestUser.smoke(baseUrl(workerInfo), `smoke-${workerInfo.project.name}-${workerInfo.parallelIndex}`));
        await use(l);
        if (l.used()) await l.user.dispose();
      },
      { scope: "worker" },
    ],
    ownUser: async ({ dataset, baseURL }, use, testInfo) => {
      if (!dataset) return use(undefined);
      const user = TestUser.make(baseURL!, `dataset-${testInfo.workerIndex}-${testInfo.testId.slice(0, 8)}`);
      try {
        await use(user);
      } finally {
        await user.dispose();
      }
    },
    storageState: async ({ shared, smokeUser, ownUser, dataset, storageState }, use, testInfo) => {
      const tags = testInfo.tags;
      if (dataset && !tags.includes(SIGNED_IN)) throw new Error(`A test with a dataset must be ${SIGNED_IN}.`);
      if (!tags.includes(SIGNED_IN)) return use(storageState);
      // Signing in needs a deployed app, and local runs leave out @deployed.
      if (!tags.includes("@deployed")) {
        throw new Error(`Tag this test @deployed too: every ${SIGNED_IN} test needs a deployed app.`);
      }
      if (tags.includes("@smoke")) {
        // Datasets exist only on Previews, and smoke tests also run against Production.
        if (dataset) throw new Error("A @smoke test can't use a dataset: it signs in as the smoke user.");
        return use(await smokeUser.get());
      }
      if (ownUser && dataset) {
        const file = await ownUser.signIn();
        await ownUser.load(dataset);
        return use(file);
      }
      await use(await shared.get());
    },
    keepSession: [
      async ({ page, shared, smokeUser, ownUser }, use, testInfo) => {
        await use();
        if (!testInfo.tags.includes(SIGNED_IN) || ownUser) return;
        // Keep the newest refresh token for the worker's next test.
        const l = testInfo.tags.includes("@smoke") ? smokeUser : shared;
        if (l.used()) await page.context().storageState({ path: await l.get() });
      },
      { auto: true },
    ],
  }) as unknown as T;
}

function baseUrl(workerInfo: { project: { use: { baseURL?: string } } }): string {
  const baseURL = workerInfo.project.use.baseURL;
  if (!baseURL) throw new Error("No baseURL in playwright.config.ts");
  return baseURL;
}
