// Signing in and out. Nothing drives AuthKit's hosted page (see
// support/sign-in.ts): a signed-out visitor sees the app's own sign-in
// button, and a signed-in one can sign out.
import { expect, test } from "../fixtures";
import { TestUser } from "../support/sign-in";

test("asks a signed-out visitor to sign in", { tag: ["@smoke", "@mobile"] }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

// A user of its own: signing out ends a session, and the worker's shared
// one has to outlive this test.
test("Sign out ends the session", { tag: "@deployed" }, async ({ browser, baseURL }, testInfo) => {
  const user = TestUser.make(baseURL!, `sign-out-${testInfo.parallelIndex}`);
  try {
    const context = await browser.newContext({ storageState: await user.signIn() });
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "Sign out" }).click();
    // WorkOS sends a signed-out user to the default Sign-out URI, which is
    // Production's: from a Preview, this lands on Production's sign-in page.
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await context.close();
  } finally {
    await user.dispose();
  }
});
