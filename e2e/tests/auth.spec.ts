// Signing in and out, through the real AuthKit page.
import { expect, test } from "../fixtures";
import { signIn } from "../support/sign-in";

test("asks a signed-out visitor to sign in", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

// Uses a session of its own: signing out ends a session, and the worker's
// shared one has to outlive this test.
test("signs in, and Sign out ends the session", { tag: "@deployed" }, async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  // WorkOS sends a signed-out user to the default Sign-out URI, which is
  // Production's: from a Preview, this lands on Production's sign-in page.
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});
