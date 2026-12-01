// Browser tests (Playwright). E2E_BASE_URL picks what they run against:
//
// - unset: this checkout, served by Vite (`webServer` below). Only the tests
//   that need nothing deployed run here: those tagged @deployed need
//   something only a deployed app has, so they're left out.
// - a Preview's or Production's URL: every test. In CI, the browser-tests
//   action sets it (.github/actions/browser-tests).
//
// AGENTS.md, "Browser tests", has the rules; the `e2e` skill has the how-to.
import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const target = process.env.E2E_BASE_URL;
const ci = Boolean(process.env.CI);
// Locally, leave out what only a deployed app can do. This chooses where
// tests run; it never skips a test that fails.
const deployedOnly = target ? undefined : /@deployed/;

// Claude Code cloud sessions come with one Chromium, matched to their own
// Playwright version, and can't download another. Use it whatever version
// this repo pins.
const cloudChromium = "/opt/pw-browsers/chromium";
const executablePath =
  process.env.CLAUDE_CODE_REMOTE === "true" && existsSync(cloudChromium) ? cloudChromium : undefined;

export default defineConfig({
  testDir: "tests",
  forbidOnly: ci,
  // A test that passes on a retry is reported as flaky, by name: see
  // .github/scripts/e2e-report.mjs. Retries never hide a failure.
  retries: ci ? 2 : 0,
  workers: ci ? 2 : undefined,
  // Deployed apps can start cold (a server may be asleep), so allow a
  // little more than the defaults.
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: ci
    ? [["list"], ["html", { open: "never" }], ["json", { outputFile: "test-results/results.json" }]]
    : "list",
  globalTeardown: "./support/delete-test-users.ts", // able:only auth
  use: {
    baseURL: target ?? "http://localhost:5173",
    // Traces are expensive to record: only on a retry in CI, and off
    // locally unless asked for (--trace on) to debug one failure.
    trace: ci ? "on-first-retry" : "off",
    screenshot: "only-on-failure",
    launchOptions: { executablePath },
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      grepInvert: deployedOnly,
    },
    {
      // A phone-sized Chromium, for the tests tagged @mobile.
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      grep: /@mobile/,
      grepInvert: deployedOnly,
    },
  ],
  webServer: target
    ? undefined
    : {
        command: "npm run dev --workspace=frontend -- --port 5173 --strictPort",
        cwd: "..",
        url: "http://localhost:5173",
        reuseExistingServer: !ci,
        // able:begin auth
        // The app won't start without a WorkOS Client ID. Signing in can't
        // work on localhost anyway, so any value does for the signed-out pages.
        env: { VITE_WORKOS_CLIENT_ID: process.env.VITE_WORKOS_CLIENT_ID ?? "client_e2e_local" },
        // able:end
      },
});
