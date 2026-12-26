import { expect, test } from "@playwright/test";

// One server serves the whole file, so the refresh test, which changes a
// price, runs last.

test("deals open on the grid and can be searched", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Deals", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Bowral White Linen Shirt/ })).toBeInViewport();
  await page.getByPlaceholder(/^Search brands/).fill("chino");
  await expect(page.getByRole("button", { name: /Cuba Stone Chino Pant/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Bowral White Linen Shirt/ })).toHaveCount(0);
});

test("filters apply at once, and their counts match what they show", async ({ page }) => {
  await page.goto("/");
  const filters = page.getByRole("complementary", { name: "Filters" });
  const cards = page.locator(".grid article");
  await filters.locator("label").filter({ hasText: "Navy" }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Kingston Navy Wool Suit");
  await expect(filters.locator("label").filter({ hasText: "Navy" })).toContainText("1");
  await expect(filters.getByRole("link", { name: /^Suits/ })).toContainText("1");
  await page.getByRole("button", { name: "Remove filter: Navy" }).click();
  await expect(cards).toHaveCount(7);

  await filters.getByLabel("Maximum price").fill("70");
  await expect(cards).toHaveCount(2);
  await page.reload();
  await expect(cards).toHaveCount(2);
  await expect(filters.getByLabel("Maximum price")).toHaveValue("70");
});

test("on a phone, filters open in a sheet that says how many deals are left", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Filters" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: "Show 7 Deals" })).toBeVisible();
  await sheet.getByText("50%", { exact: true }).click();
  await sheet.getByRole("button", { name: "Show 4 Deals" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator(".grid article")).toHaveCount(4);
});

test("the arrow keys step through the deals in an open sheet", async ({ page }) => {
  await page.goto("/");
  const names = page.locator(".grid .card-name");
  await names.first().click();
  const title = page.getByRole("dialog").getByRole("heading", { level: 2 });
  await expect(title).toHaveText(await names.nth(0).innerText());
  await expect(page.getByRole("button", { name: "Previous deal" })).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(title).toHaveText(await names.nth(1).innerText());
  await page.getByRole("button", { name: "Previous deal" }).click();
  await expect(title).toHaveText(await names.nth(0).innerText());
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

test("Deals can be kept to a theme, with its brands and a reason on each card", async ({ page }) => {
  await page.goto("/");
  const filters = page.getByRole("complementary", { name: "Filters" });
  const cards = page.locator(".grid article");
  await filters.locator("label").filter({ hasText: "Tech" }).click();
  await expect(cards.first()).toContainText("Arc'teryx is a tech staple");
  await expect(page.locator(".theme-note")).toContainText("Known for Arc'teryx, Patagonia, lululemon");
  await expect(cards.filter({ hasText: "Kingston Navy Wool Suit" })).toHaveCount(0);
  await expect(filters.locator("label").filter({ hasText: "Tech" })).toContainText(String(await cards.count()));
  await page.getByRole("button", { name: "Remove filter: Tech" }).click();
  await expect(cards).toHaveCount(7);
});

test("an outfit can be built for a theme, picked or typed", async ({ page }) => {
  await page.goto("/#/outfit");
  await page.getByRole("button", { name: "Tech", exact: true }).click();
  await page.getByRole("button", { name: "Build Outfit" }).click();
  await expect(page.locator(".slot").first()).toContainText("Arc'teryx is a tech staple");
  await expect(page.locator(".theme-note")).toContainText("Patagonia");
  await page.getByRole("button", { name: "Tech", exact: true }).click();
  await page.getByRole("textbox").first().fill("finance professional");
  await page.getByRole("button", { name: "Build Outfit" }).click();
  await expect(page.locator(".summary")).toContainText("Finance");
  await page.getByRole("link", { name: "See All Finance Deals" }).click();
  await expect(page.locator(".theme-note")).toContainText("Charles Tyrwhitt");
});

test("without a key, a theme we do not know offers the ones we do", async ({ page }) => {
  await page.goto("/#/outfit");
  await page.getByRole("textbox").first().fill("Melbourne barista");
  await page.getByRole("button", { name: "Build Outfit" }).click();
  const empty = page.locator(".empty");
  await expect(empty).toContainText("We don’t know that one yet");
  await empty.getByRole("button", { name: "Creative" }).click();
  await expect(page.locator(".summary")).toContainText("Creative");
});

test("For You takes a theme", async ({ page }) => {
  await page.goto("/#/foryou");
  await page.getByRole("button", { name: "Tech", exact: true }).click();
  for (const name of ["Next", "Skip", "Next", "Show My Looks"]) {
    await page.getByRole("button", { name }).click();
  }
  await expect(page.locator(".look").first()).toContainText("Beta Shell Jacket");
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

for (const way of ["chosen", "pasted", "dropped"]) {
  test(`a ${way} photo shows with its matches, and a missing garment stays empty`, async ({ page }) => {
    await page.route("**/api/status", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...((await response.json()) as object), ai: true } });
    });
    // The paid reading is faked; the free matching of what it saw is real.
    await page.route("**/api/photo", async (route) => {
      const { budget } = route.request().postDataJSON() as { budget: number };
      const brief = "white linen shirt and black puffer vest";
      const response = await route.fetch({ url: "/api/outfit", postData: { brief, budget, my_sizes: false } });
      await route.fulfill({ response });
    });
    await page.goto("/#/outfit");
    await expect(page.getByRole("button", { name: "Choose Photo" })).toBeEnabled();
    await page.evaluate(async (how) => {
      const canvas = document.createElement("canvas");
      const blob = await new Promise<Blob | null>((done) => {
        canvas.toBlob(done);
      });
      const data = new DataTransfer();
      if (blob) data.items.add(new File([blob], "outfit.png", { type: "image/png" }));
      const input = document.querySelector<HTMLInputElement>("input[type=file]");
      if (how === "pasted") document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data }));
      if (how === "dropped") input?.closest(".group")?.dispatchEvent(new DragEvent("drop", { dataTransfer: data }));
      if (how === "chosen" && input) {
        input.files = data.files;
        input.dispatchEvent(new Event("change"));
      }
    }, way);
    await expect(page.getByRole("img", { name: "Your outfit photo" })).toBeVisible();
    await expect(page.locator(".slot").first()).toContainText("Bowral White Linen Shirt");
    await expect(page.locator(".slot").last()).toContainText("No puffer vest in these shops right now");
    await expect(page.locator(".slot").last()).not.toContainText("null");
  });
}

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

test("a shop that refuses the hosted app is read by the page instead", async ({ page }) => {
  const feed = "https://shop.example/products.json";
  await page.route(/\/api\/sync\/[a-z]+$/, async (route) => {
    const refused = route.request().url().endsWith("/gazman");
    await route.fulfill({ json: refused ? { error: "limiting requests", feed } : {} });
  });
  await page.route(`${feed}*`, async (route) => {
    const variants = [{ option1: "M", price: "70", compare_at_price: "140", available: true }];
    const shirt = { handle: "tilba", title: "Tilba Linen Shirt", product_type: "Shirts", options: [{ name: "Size" }] };
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { products: [{ ...shirt, tags: [], variants, images: [] }] },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Refresh deals" }).first().click();
  await expect(page.locator("article").filter({ hasText: "Tilba Linen Shirt" })).toContainText("$70");
});
