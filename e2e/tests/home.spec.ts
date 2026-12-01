// The page every app starts with. Tagged @smoke, so it also runs against
// Production after each deploy, and @mobile, as the example of a test that
// runs at a phone's size too.
import { expect, test } from "../fixtures";

test("shows the app's name", { tag: ["@smoke", "@mobile"] }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "My App" })).toBeVisible();
});
