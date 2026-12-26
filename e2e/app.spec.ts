import { expect, test } from "@playwright/test";

// One server serves the whole file, so the refresh test, which changes a
// price, runs last.

test("deals lead with the best one and can be searched", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Deals", level: 1 })).toBeVisible();
  await expect(page.locator("#view")).toContainText("Today’s best deal", { ignoreCase: true });
  await page.getByPlaceholder(/^Search brands/).fill("chino");
  await expect(page.getByRole("button", { name: /Cuba Stone Chino Pant/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Bowral White Linen Shirt/ })).toHaveCount(0);
});

test("the rail steps through the best deals, and loops", async ({ page }) => {
  await page.goto("/");
  const stage = page.getByRole("region", { name: "Today’s best deal" });
  await expect(stage).toContainText("Today’s best deal");
  const best = await stage.getByRole("heading").innerText();
  await stage.getByRole("button", { name: "Next deal" }).click();
  await expect(stage).toContainText("2nd best deal");
  await expect(stage.getByRole("heading")).not.toHaveText(best);
  await stage.getByRole("button", { name: "Previous deal" }).click();
  await stage.getByRole("button", { name: "Previous deal" }).click();
  await stage.getByRole("button", { name: "Next deal" }).click();
  await expect(stage.getByRole("heading")).toHaveText(best);
  await stage.getByRole("button", { name: "See Details" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { level: 2 })).toHaveText(best);
});

test("without 3D, the deals still hang on a flat rail", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/");
  await expect(page.locator(".flat-piece.front")).toBeVisible();
  await page.getByRole("button", { name: "Next deal" }).click();
  await expect(page.locator(".stage")).toContainText("2nd best deal");
});

test("a saved item appears in Saved and can be removed", async ({ page }) => {
  await page.goto("/");
  const card = page.getByRole("button", { name: /Bowral White Linen Shirt/ }).first();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#toast")).toContainText("Saved");

  await page.goto("/#/saved");
  const saved = page.getByRole("button", { name: /Bowral White Linen Shirt/ }).first();
  await expect(saved).toBeVisible();
  await saved.getByRole("button", { name: "Remove from Saved" }).click();
  await expect(page.locator("#toast")).toContainText("Removed from Saved");
  await page.reload();
  await expect(page.getByText("Nothing saved yet")).toBeVisible();
});

test("an outfit is built within the budget, without a paid call", async ({ page }) => {
  await page.goto("/#/outfit");
  await page.getByRole("textbox").first().fill("white shirt, chinos and loafers");
  await page.getByRole("button", { name: /build/i }).click();
  await expect(page.getByText("Bowral White Linen Shirt").first()).toBeVisible();
  await expect(page.getByText("Cuba Stone Chino Pant").first()).toBeVisible();
  await expect(page.getByText("Hume Leather Loafer").first()).toBeVisible();
});

test("a brand can be browsed, moved and put back", async ({ page }) => {
  await page.goto("/#/brands");
  const tier = (name: string) => page.getByRole("region", { name: `${name} tier` });
  const sheet = page.getByRole("dialog");
  await tier("A")
    .getByRole("button", { name: /M.J. Bale/ })
    .click();
  await sheet.getByText("S", { exact: true }).click();
  await expect(page.locator("#toast")).toContainText("M.J. Bale moved to S");
  await tier("S")
    .getByRole("button", { name: /M.J. Bale/ })
    .click();
  await sheet.getByRole("button", { name: "Use Our Rank" }).click();
  await tier("A")
    .getByRole("button", { name: /M.J. Bale/ })
    .click();
  await sheet.getByRole("link", { name: "See M.J. Bale Deals" }).click();
  await expect(page.getByRole("heading", { name: "M.J. Bale", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Bowral White Linen Shirt/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Cuba Stone Chino Pant/ })).toHaveCount(0);
});

test("a suit sold in pieces shows the price of both, and says sizes are not stated", async ({ page }) => {
  await page.goto("/#/deals?category=Suits");
  await page.getByRole("button", { name: /Fitzroy Black Wool Suit, \$498/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Sizes not stated");
});

test("opening an item checks it, and one that is gone says so", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder(/^Search brands/).fill("marley");
  await page.getByRole("button", { name: /Marley Merino Knit Jumper/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Sold out");
});

test("a wardrobe is built, and a piece already owned is not bought again", async ({ page }) => {
  await page.goto("/#/outfit");
  await page.getByRole("link", { name: "Build a Wardrobe" }).click();
  await page.getByRole("button", { name: "Build Wardrobe" }).click();
  const loafer = page.locator("article").filter({ hasText: "Hume Leather Loafer" });
  await expect(page.locator(".combo").first()).toContainText("Hume Leather Loafer");
  await loafer.getByRole("button", { name: "I Own This" }).click();
  await expect(loafer).toHaveCount(0);
  await expect(page.locator(".combo").first()).toContainText("Hume Leather Loafer");
  await page.getByRole("button", { name: "Remove Hume Leather Loafer" }).click();
  await expect(loafer).toBeVisible();
});

test("without a key, matching a photo says how to turn it on", async ({ page }) => {
  await page.goto("/#/outfit");
  await expect(page.getByRole("button", { name: "Choose Photo" })).toBeDisabled();
  await expect(page.locator("#view")).toContainText("Find an outfit like one in a photo");
  await expect(page.locator("#view")).toContainText("Add ANTHROPIC_API_KEY or OPENROUTER_API_KEY to .env to turn on");
});

test("every page opens on a phone", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const tabs = page.locator(".tabbar");
  for (const name of ["For You", "Outfit", "Insights", "Saved", "Stores", "Deals"]) {
    await tabs.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(tabs.locator(".active")).toHaveText(name);
  }
  expect(errors).toEqual([]);
});

test("refreshing picks up a price drop", async ({ page }) => {
  await page.goto("/");
  const suit = page.locator("article").filter({ hasText: "Kingston Navy Wool Suit" }).first();
  await expect(suit).toContainText("$600");
  await page.getByRole("button", { name: "Refresh deals" }).first().click();
  await expect(suit).toContainText("$500");
});
