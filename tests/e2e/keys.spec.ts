import { expect, test } from "@playwright/test";

test("a key bound in Settings moves the file in the pane there, and Ctrl+Z brings it back", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto("/");

  await page.getByRole("button", { name: "Settings" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "Destination Keys" }).click();
  await settings.getByRole("button", { name: "Choose Folder…" }).first().click();
  await expect(page.getByRole("dialog", { name: "Folder for Key 1" })).toBeVisible();
  await page.keyboard.type("people");
  await page.keyboard.press("Enter");
  await expect(settings.getByRole("button", { name: /People/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();

  const tree = page.getByRole("tree", { name: "Places" });
  await tree.getByRole("treeitem", { name: "Pictures" }).click();
  await page.keyboard.press("ArrowRight");
  await tree.getByRole("treeitem", { name: "Trips" }).click();
  const grid = page.getByRole("main");
  await grid.getByRole("button", { name: "hotel.jpg" }).click();
  await page.keyboard.press("1");

  await expect(page.getByText("Moved hotel.jpg to People.")).toBeVisible();
  await expect(grid.getByRole("button", { name: "hotel.jpg" })).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(page.getByText("hotel.jpg is back in Trips.")).toBeVisible();
  await expect(grid.getByRole("button", { name: "hotel.jpg" })).toBeVisible();
  expect(errors).toEqual([]);
});
