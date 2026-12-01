// Signing in as the Test User, for tests tagged @signed-in.
//
// Tests sign in through the real AuthKit page, as a user would. There's no
// bypass in any App Environment. The Test User's email and password come
// from E2E_USER_EMAIL and E2E_USER_PASSWORD, GitHub secrets that only CI
// holds (SECRETS.md, "The Test User").
//
// AuthKit runs in devMode, so the session is a refresh token in
// localStorage, and Playwright's storageState carries it. WorkOS may rotate
// that token on every use, which would leave a saved copy dead after one
// test. So each worker signs in once, keeps its own file, and saves the
// context back to it after every signed-in test, so the next test starts
// from the newest token.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, type Browser, type Page, type test as baseTest } from "@playwright/test";

type Test = typeof baseTest;

export const SIGNED_IN = "@signed-in";
export const authDir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", ".auth");

class Session {
  private file: string | undefined;

  constructor(
    private readonly browser: Browser,
    private readonly baseURL: string,
    private readonly name: string,
  ) {}

  /** The worker's saved session, signing in the first time it's asked for. */
  async storageState(): Promise<string> {
    if (!this.file) {
      mkdirSync(authDir, { recursive: true });
      const file = path.join(authDir, `${this.name}.json`);
      const context = await this.browser.newContext({ baseURL: this.baseURL });
      try {
        await signIn(await context.newPage());
        await context.storageState({ path: file });
      } finally {
        await context.close();
      }
      this.file = file;
    }
    return this.file;
  }

  /** Keep the newest refresh token for the worker's next test. */
  async save(page: Page): Promise<void> {
    if (this.file) await page.context().storageState({ path: this.file });
  }
}

function credentials(): { email: string; password: string } {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "E2E_USER_EMAIL and E2E_USER_PASSWORD aren't set, so this @signed-in test can't sign in. " +
        "They're GitHub secrets that only CI has (SECRETS.md, \"The Test User\"): push and let CI run it.",
    );
  }
  return { email, password };
}

/**
 * Signs the Test User in on `page`, starting from the app's own sign-in
 * button. Also used directly by tests that need a session of their own, such
 * as signing out, which would end the worker's shared one.
 */
export async function signIn(page: Page): Promise<void> {
  const { email, password } = credentials();
  await page.goto("/");
  // The app's Landing page (frontend/src/pages/Landing.tsx).
  await page.getByRole("button", { name: "Sign in" }).click();

  // AuthKit's hosted page. Its markup is WorkOS's, not ours, so it's kept
  // to this one function. If WorkOS changes it, this is the only place to
  // fix, and a failure here is an Environment failure, not a regression.
  try {
    await page.getByLabel(/email/i).fill(email);
    await page.getByRole("button", { name: /^continue$/i }).click();
    await page.getByLabel(/password/i).fill(password);
    await page.getByRole("button", { name: /^(sign in|continue)$/i }).click();
    // Back in the app, holding a session.
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("workos:refresh-token"))), {
        timeout: 30_000,
      })
      .toBe(true);
  } catch (e) {
    const heading = await page
      .getByRole("heading")
      .first()
      .textContent({ timeout: 1_000 })
      .catch(() => null);
    throw new Error(
      `Signing in through AuthKit didn't finish (an Environment failure, not a regression). ` +
        `It stopped at ${new URL(page.url()).host}${new URL(page.url()).pathname}` +
        (heading ? `, on a page headed "${heading.trim()}"` : "") +
        `. If WorkOS asked for a code, its bot protection challenged the sign-in.`,
      { cause: e },
    );
  }
}

/** Adds the Test User's session to tests tagged @signed-in. */
export function withSignIn(test: Test): Test {
  return test.extend<{ keepSession: void }, { session: Session }>({
    session: [
      async ({ browser }, use, workerInfo) => {
        const baseURL = workerInfo.project.use.baseURL;
        if (!baseURL) throw new Error("No baseURL in playwright.config.ts");
        await use(new Session(browser, baseURL, `${workerInfo.project.name}-${workerInfo.parallelIndex}`));
      },
      { scope: "worker" },
    ],
    storageState: async ({ session, storageState }, use, testInfo) => {
      if (!testInfo.tags.includes(SIGNED_IN)) return use(storageState);
      // Signing in needs a deployed app, and local runs leave out @deployed.
      if (!testInfo.tags.includes("@deployed")) {
        throw new Error(`Tag this test @deployed too: every ${SIGNED_IN} test needs a deployed app.`);
      }
      await use(await session.storageState());
    },
    keepSession: [
      async ({ page, session }, use, testInfo) => {
        await use();
        if (testInfo.tags.includes(SIGNED_IN)) await session.save(page);
      },
      { auto: true },
    ],
  }) as unknown as Test;
}
