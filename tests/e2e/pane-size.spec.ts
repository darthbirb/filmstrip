import { expect, type Page, test } from "@playwright/test";

/** A tall picture in the pane: the shape whose height, not width, decides what fits. */
async function showThePortrait(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "cover.jpg" }).click();
  const pane = page.getByRole("complementary", { name: "Pane" });
  await expect(pane.getByRole("img", { name: "cover.jpg" })).toBeVisible();
  return pane;
}

/** Where the picture starts and ends, against the actions below it: the pane's claim about its own room. */
async function clears(page: Page) {
  const pane = page.getByRole("complementary", { name: "Pane" });
  const picture = await pane.getByRole("img", { name: "cover.jpg" }).boundingBox();
  const actions = await page.getByRole("toolbar", { name: "Actions" }).boundingBox();
  if (!picture || !actions) throw new Error("the pane is not showing a picture and its actions");
  return {
    top: picture.y,
    bottom: picture.y + picture.height,
    height: picture.height,
    actions: actions.y,
  };
}

/** The same, once every transition has finished: full screen and the details both change size over time. */
async function settled(page: Page) {
  await page.evaluate(async () => {
    // A frame first, so a transition the last click started has been created before it is waited on.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await Promise.all(document.getAnimations().map((animation) => animation.finished));
  });
  return clears(page);
}

test("a picture has the window to itself in full screen, and its bars come over it", async ({
  page,
}) => {
  const pane = await showThePortrait(page);
  await pane.getByRole("button", { name: "Full Screen" }).click();
  await page.mouse.move(640, 400);
  const bars = page.locator('[data-bars="top"], [data-bars="foot"]');
  await expect(bars).toHaveCount(2);
  for (const bar of await bars.all()) await expect(bar).not.toBeInViewport();
  const alone = await settled(page);
  expect(alone.top).toBeCloseTo(0, 0);
  expect(alone.bottom).toBeCloseTo(800, 0);

  await page.mouse.move(640, 2);
  for (const bar of await bars.all()) await expect(bar).toBeInViewport({ ratio: 1 });
  await pane.getByRole("button", { expanded: false }).first().click();
  await expect(page.locator("#pane-details")).toBeInViewport();
  const under = await settled(page);
  expect(under.top).toBeCloseTo(alone.top, 0);
  expect(under.height).toBeCloseTo(alone.height, 0);
  expect(under.actions).toBeLessThan(under.bottom);

  await page.mouse.move(640, 400);
  for (const bar of await bars.all()) await expect(bar).not.toBeInViewport();
});

test("a picture keeps to its own room in the docked pane", async ({ page }) => {
  await showThePortrait(page);
  const docked = await clears(page);
  expect(docked.bottom).toBeLessThanOrEqual(docked.actions);
});
