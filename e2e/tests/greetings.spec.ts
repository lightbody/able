// The greetings feed (docs/specs/greetings.md), on a Preview's own Neon
// branch. These tests write, so they're never @smoke: Production only gets
// read-only tests.
import { expect, test } from "../fixtures";

test(
  "[GREET-3] [GREET-7] a new greeting appears, trimmed and ending in \"!\", in every open copy of the page",
  { tag: ["@deployed", "@signed-in"] },
  async ({ page }) => {
    // Unique per run, so a retry never finds its own earlier row.
    const text = `Hi from a browser test ${Date.now().toString(36)}`;

    await page.goto("/");
    await expect(page.getByRole("button", { name: "Add" })).toBeVisible();

    // A second copy of the page, opened once the first has its session.
    const other = await page.context().newPage();
    await other.goto("/");
    await expect(other.getByRole("button", { name: "Add" })).toBeVisible();

    await page.getByRole("textbox", { name: "New greeting" }).fill(`  ${text}  `);
    await page.getByRole("button", { name: "Add" }).click();

    for (const p of [page, other]) {
      await expect(p.getByRole("listitem").filter({ hasText: text })).toHaveText(`${text}!`);
    }
  },
);

test("[GREET-2] can't add an empty greeting", { tag: ["@deployed", "@signed-in"] }, async ({ page }) => {
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "New greeting" });
  await input.fill("   ");
  await expect(page.getByRole("button", { name: "Add" })).toBeDisabled();
});
