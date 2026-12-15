// The greetings feed (docs/specs/greetings.md), on a Preview's own Neon
// branch. These tests write, so they're never @smoke: Production only gets
// read-only tests.
import { expect, test } from "../fixtures";

test(
  "[GREET-3] [GREET-7] a new greeting appears, trimmed and ending in \"!\", in every open copy of the page, on \"Everyone\" and on \"Mine\"",
  { tag: ["@deployed", "@signed-in"] },
  async ({ page }) => {
    // Unique per run, so a retry never finds its own earlier row.
    const text = `Hi from a browser test ${Date.now().toString(36)}`;

    await page.goto("/");
    await expect(page.getByRole("button", { name: "Add" })).toBeVisible();

    // A second copy of the page, opened once the first has its session,
    // showing only this user's own greetings.
    const other = await page.context().newPage();
    await other.goto("/");
    await other.getByRole("button", { name: "Mine" }).click();
    await expect(other.getByRole("button", { name: "Mine" })).toHaveAttribute("aria-pressed", "true");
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

test.describe("starting from a dataset", () => {
  // A fresh Test User of this test's own, with three greetings already
  // posted (backend/src/e2e/greetings.ts), instead of typing them in.
  test.use({ dataset: "greetings" });

  test("[GREET-6] the feed lists greetings oldest first", { tag: ["@deployed", "@signed-in"] }, async ({ page }) => {
    await page.goto("/");
    const items = page.getByRole("listitem");
    // Other Test Users' datasets leave their own "Welcome back!" rows in the
    // shared feed, so wait for the last one: this user's, the newest.
    await expect(items.filter({ hasText: "Welcome back!" }).last()).toBeVisible();
    // The feed is shared, so other tests' greetings may sit in between.
    const texts = await items.allTextContents();
    const order = ["Good morning!", "Hello from the dataset!", "Welcome back!"].map((t) => texts.lastIndexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  test(
    "[GREET-8] [GREET-9] \"Mine\" shows only the user's own greetings, oldest first, and \"Everyone\" is the default",
    { tag: ["@deployed", "@signed-in"] },
    async ({ page }) => {
      await page.goto("/");
      const items = page.getByRole("listitem");
      const othersGreeting = items.filter({ hasNotText: /^(Good morning|Hello from the dataset|Welcome back)!$/ }).first();
      await expect(page.getByRole("button", { name: "Everyone" })).toHaveAttribute("aria-pressed", "true");
      // The shared feed holds greetings that aren't this user's: at least the
      // seed row. (Other Test Users' datasets add rows with the same text as
      // this one's, so "Everyone" is checked only for a greeting that isn't.)
      await expect(othersGreeting).toBeVisible();

      // "Mine" is this user's alone, so its list is exact.
      await page.getByRole("button", { name: "Mine" }).click();
      await expect(items).toHaveText(["Good morning!", "Hello from the dataset!", "Welcome back!"]);

      await page.getByRole("button", { name: "Everyone" }).click();
      await expect(othersGreeting).toBeVisible();
    },
  );
});
