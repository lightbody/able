// The frontend reaches the backend.
import { expect, test } from "../fixtures";

const tags = [
  "@smoke",
  "@deployed",
  "@signed-in", // able:only auth
];

test("shows the greeting from the API", { tag: tags }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Hello from the API!")).toBeVisible();
});
