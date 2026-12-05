import { expect, test } from "@playwright/test";

// The guided tour is laid out for a laptop: the console, the scoreboard and a phone side by side.
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

test("the guided tour walks through the happy path, and Back undoes a step", async ({ page }) => {
  await page.goto("/guided/happy-path");
  const bubble = page.locator(".guided-bubble");
  const count = page.locator(".guided-count");
  const next = page.getByRole("button", { name: /next/i });
  const blanket = page.frameLocator("#guided-console").locator('.lc-gifts li[aria-label="Heated blanket"]');

  await expect(count).toContainText("1 / 50");
  await expect(bubble).toBeVisible({ timeout: 15_000 });

  // Through the opening to just after the first steal (step 12), a bubble at every step.
  for (let step = 2; step <= 12; step++) {
    await expect(next).toBeEnabled({ timeout: 15_000 });
    await next.click();
    await expect(count).toContainText(`${step} / 50`);
    await expect(bubble).toBeVisible({ timeout: 15_000 });
  }
  await expect(blanket).toContainText("Cat", { timeout: 15_000 });

  // Back to "Cat steals": a fresh Game, built up to just before the steal.
  await page.getByRole("button", { name: /back/i }).click();
  await expect(count).toContainText("11 / 50");
  await expect(bubble).toBeVisible({ timeout: 30_000 });
  await expect(blanket).toContainText("Ann", { timeout: 15_000 });
  await expect(blanket).not.toContainText("Cat");
});

test("?autoplay starts the tour playing by itself, and Pause stops it", async ({ page }) => {
  await page.goto("/guided/happy-path?autoplay");
  const count = page.locator(".guided-count");
  const pause = page.getByRole("button", { name: /pause/i });
  await expect(pause).toBeVisible({ timeout: 15_000 });
  await expect(count).toContainText("2 / 50", { timeout: 30_000 }); // nobody pressed Next
  await pause.click();
  await expect(page.getByRole("button", { name: /autoplay/i })).toBeVisible();
});

test("pressing Next while it plays itself pauses it, so it stops where they pressed", async ({ page }) => {
  await page.goto("/guided/host-quick?autoplay");
  const count = page.locator(".guided-count");
  await expect(page.getByRole("button", { name: /pause/i })).toBeVisible({ timeout: 15_000 });
  const next = page.getByRole("button", { name: /next/i });
  await expect(next).toBeEnabled({ timeout: 15_000 });
  await next.click();
  await expect(page.getByRole("button", { name: /autoplay/i })).toHaveAttribute("aria-pressed", "false");
  await expect(count).toContainText("2 / 10");
  await page.waitForTimeout(6000); // longer than a bubble's hold: autoplay would have moved on by now
  await expect(count).toContainText("2 / 10");
});

test.describe("on a smaller laptop", () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("the quick tour says it's setting up rather than showing a blank console, and keeps a row's bubble beside it", async ({ page }) => {
    await page.goto("/guided/host-quick");
    await expect(page.getByText("Setting up the swap…")).toBeVisible();
    await expect(page.locator(".guided-bubble")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Setting up the swap…")).toBeHidden();

    // Step 7 points at Ann's row: the bubble goes beside it, not below it over the other players.
    await page.getByLabel("Go to step").selectOption("6");
    const bubble = page.locator(".guided-bubble");
    await expect(bubble).toContainText(/goes again/i, { timeout: 30_000 });
    await expect(bubble).toHaveClass(/guided-bubble-right/, { timeout: 5_000 });
  });
});
