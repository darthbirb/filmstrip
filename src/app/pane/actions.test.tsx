import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { folderItems, itemDetail } from "../../ipc/commands";
import { Actions } from "./Actions";

// Read from the dev mock before any test replaces it with a recorder.
let sample: ItemDetail;
beforeAll(async () => {
  const [first] = await folderItems(6);
  if (!first) throw new Error("the mock has nothing in Cairo");
  sample = (await itemDetail(first.id)) as ItemDetail;
});

let sent: { cmd: string; payload: unknown }[] = [];

beforeEach(() => {
  sent = [];
  mockIPC((cmd, payload) => {
    sent.push({ cmd, payload });
    return null;
  });
});

const rows = (menu: ReturnType<Awaited<ReturnType<typeof render>>["getByRole"]>) =>
  menu
    .getByRole("menuitem")
    .elements()
    .map((row) => row.querySelector(".truncate")?.textContent);

/** The bar at a width the pane might give it. */
async function renderBar(width: number) {
  await page.viewport(1000, 700);
  return render(
    <div style={{ width }}>
      <Actions item={sample} />
    </div>,
  );
}

test("each button does its own thing to the file the pane is showing", async () => {
  const screen = await renderBar(400);
  await screen.getByRole("button", { name: "Show in Explorer" }).click();
  await screen.getByRole("button", { name: "Copy" }).click();
  await screen.getByRole("button", { name: "Open with Default App" }).click();

  // Copy reads the clipboard back, so Paste can count what it now holds.
  await expect.poll(() => sent.some((call) => call.cmd === "clipboard_files")).toBe(true);
  const acts = sent.map((call) => call.cmd).filter((cmd) => cmd !== "clipboard_files");
  expect(acts).toEqual(["reveal_item", "copy_items", "open_item"]);
  expect(sent[0]?.payload).toEqual({ itemId: sample.id });
  await expect.element(screen.getByRole("button", { name: "Move to…" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Delete" })).toBeVisible();
});

test("Delete stays beside the ⋯ when the other glyph buttons have left the bar", async () => {
  const screen = await renderBar(200);
  await expect.element(screen.getByRole("button", { name: "Delete" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Show in Explorer" }).elements()).toHaveLength(0);
  await expect.element(screen.getByRole("button", { name: "More" })).toBeVisible();
});

test("favourite reports itself, and says so by its filled star and by turning yellow", async () => {
  const screen = await renderBar(400);
  await screen.getByRole("button", { name: "Favourite" }).click();

  expect(sent.at(-1)).toEqual({
    cmd: "set_item_favorite",
    payload: { itemIds: [sample.id], favorite: true },
  });
  const marked = screen.getByRole("button", { name: "Remove Favourite" });
  await expect.element(marked).toHaveAttribute("aria-pressed", "true");
  expect(marked.element().querySelector(".glyph-fill")).not.toBeNull();
  await userEvent.unhover(marked);
  await expect
    .poll(() => getComputedStyle(marked.element()).backgroundColor)
    .toBe("rgb(255, 213, 79)");
});

test("the star swells as it is turned on, and not where it was on already or is turned off", async () => {
  const screen = await render(<Actions item={{ ...sample, id: 9_000, favorite: false }} />);
  const swells = (name: string) => {
    const star = screen.getByRole("button", { name, exact: true }).element().firstElementChild;
    return getComputedStyle(star as Element).animationName;
  };
  expect(swells("Favourite")).toBe("none");
  await screen.getByRole("button", { name: "Favourite" }).click();
  await expect.element(screen.getByRole("button", { name: "Remove Favourite" })).toBeVisible();
  expect(swells("Remove Favourite")).toBe("star-swell");
  await screen.unmount();

  const again = await render(<Actions item={{ ...sample, id: 9_001, favorite: true }} />);
  const on = again.getByRole("button", { name: "Remove Favourite" });
  expect(getComputedStyle(on.element().firstElementChild as Element).animationName).toBe("none");
  await on.click();
  const off = again.getByRole("button", { name: "Favourite", exact: true });
  await expect.element(off).toBeVisible();
  expect(getComputedStyle(off.element().firstElementChild as Element).animationName).toBe("none");
});

test("what does not fit moves into the menu, and stays out of the bar", async () => {
  const screen = await renderBar(300);
  await expect.element(screen.getByRole("button", { name: "Show in Explorer" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Copy" }).elements()).toHaveLength(0);

  await screen.getByRole("button", { name: "More" }).click();
  const menu = screen.getByRole("menu", { name: "More" });
  await expect.element(menu.getByRole("menuitem", { name: "Copy" })).toBeVisible();
  expect(rows(menu)).toEqual(["Copy", "Copy as Path", "Open with Default App", "Rename"]);
  await menu.getByRole("menuitem", { name: "Open with Default App" }).click();
  expect(sent.map((call) => call.cmd)).toEqual(["open_item"]);
});

test("with room for all of them the menu holds Copy as Path and Rename", async () => {
  const screen = await renderBar(400);
  await expect.element(screen.getByRole("button", { name: "Open with Default App" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Copy as Path" }).elements()).toHaveLength(0);
  await screen.getByRole("button", { name: "More" }).click();
  const menu = screen.getByRole("menu", { name: "More" });
  expect(rows(menu)).toEqual(["Copy as Path", "Rename"]);
  await menu.getByRole("menuitem", { name: "Copy as Path" }).click();
  expect(sent).toEqual([{ cmd: "copy_item_paths", payload: { itemIds: [sample.id] } }]);
});
