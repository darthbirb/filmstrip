import { expect, type Locator, test } from "@playwright/test";

/** Where a menu stands once it has opened: while it grows its box measures short. */
async function placed(menu: Locator) {
  await menu.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  return menu.boundingBox();
}

test("a real right-click on a tile opens its menu at the pointer, and Favourite reaches the bar", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto("/");
  const tile = page.getByRole("button", { name: "cover.jpg" });
  await tile.click();
  const box = await tile.boundingBox();
  if (!box) throw new Error("the grid is not showing cover.jpg");

  await page.mouse.click(box.x + 30, box.y + 40, { button: "right" });
  const menu = page.getByRole("menu", { name: "cover.jpg" });
  await expect(menu).toBeVisible();
  const opened = await placed(menu);
  expect(opened?.x).toBeCloseTo(box.x + 30, 0);
  expect(opened?.y).toBeCloseTo(box.y + 40, 0);

  await menu.getByRole("menuitem", { name: "Favourite" }).click();
  await expect(menu).toHaveCount(0);
  const bar = page.getByRole("toolbar", { name: "Actions" });
  await expect(bar.getByRole("button", { name: "Remove Favourite" })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [what, name] of [
  ["folder's row", "Trips"],
  ["source's heading", "Pictures"],
] as const) {
  test(`Shift+F10 on a focused ${what} opens its menu under it, and Escape gives it back`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.goto("/");
    const heading = page.getByRole("treeitem", { name: "Pictures" });
    await heading.focus();
    if ((await heading.getAttribute("aria-expanded")) !== "true")
      await page.keyboard.press("ArrowRight");
    const row = page.getByRole("treeitem", { name, exact: true });
    await expect(row).toBeVisible();
    await row.focus();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Show in Pane" })).toBeFocused();

    const [under, opened] = [await row.boundingBox(), await placed(menu)];
    const rem = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
    // A folder's row stands a tile-inset in, where its menu meets it. A heading runs to the window's
    // edge, which a menu keeps the same tile-inset clear of.
    expect(under?.x).toBeCloseTo(name === "Pictures" ? 0 : 0.5 * rem, 0);
    expect(opened?.x).toBeCloseTo(0.5 * rem, 0);
    // The ring's 3px and its 3px gap, then a tile-gap.
    expect((opened?.y ?? 0) - ((under?.y ?? 0) + (under?.height ?? 0))).toBeCloseTo(
      6 + 0.375 * rem,
      0,
    );

    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(row).toBeFocused();
  });
}
