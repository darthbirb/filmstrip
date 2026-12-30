import { expect, test } from "@playwright/test";

test("in full screen the wheel zooms, the figure sits over the bar, and a drag pans", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto("/");
  await page.getByRole("button", { name: "cover.jpg" }).click();
  const pane = page.getByRole("complementary", { name: "Pane" });
  await pane.getByRole("button", { name: "Full Screen" }).click();
  const area = pane.getByRole("group", { name: "Zoom" });
  await expect(area).toBeVisible();
  await page.waitForTimeout(300);

  const box = await area.boundingBox();
  if (!box) throw new Error("the pane is not showing a picture that can zoom");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let notch = 0; notch < 6; notch++) await page.mouse.wheel(0, -100);

  // The wheel does not wait for the page, so the last notches can land after the plate first shows:
  // wait for the figure six notches from fit reach, or a late one moves the picture mid-drag.
  const six = await area.evaluate((element) => {
    const own = element.querySelector("img[alt='cover.jpg']") as HTMLImageElement;
    const fit = Math.min(
      1,
      element.clientWidth / own.naturalWidth,
      element.clientHeight / own.naturalHeight,
    );
    return Math.round(fit * 1.12 ** 6 * 100);
  });
  // The figure stays while the bars are in: at the window's left, a tile-inset over the one at its foot.
  const nearFoot = () => page.mouse.move(box.x + box.width / 2, box.y + box.height - 4);
  await nearFoot();
  const plate = pane.getByRole("button", { name: `Zoom to Fit · ${six}% Now`, exact: true });
  await expect(plate).toBeVisible();
  const at = await plate.boundingBox();
  const inset = await page.evaluate(
    () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.5,
  );
  expect(at?.x).toBeCloseTo(box.x + inset, 0);
  const foot = (await page.locator('[data-bars="foot"]').boundingBox())?.height ?? 0;
  expect(foot).toBeGreaterThan(0);
  expect((at?.y ?? 0) + (at?.height ?? 0)).toBeCloseTo(box.y + box.height - foot - inset, 0);

  const picture = pane.getByRole("img", { name: "cover.jpg" });
  const before = await picture.boundingBox();
  await expect(area).toHaveCSS("cursor", "grab");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  const after = await picture.boundingBox();
  expect((after?.x ?? 0) - (before?.x ?? 0)).toBeCloseTo(80, 0);
  expect((after?.y ?? 0) - (before?.y ?? 0)).toBeCloseTo(30, 0);

  await nearFoot();
  await plate.click();
  await expect(plate).toHaveCount(0);
});
