import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { failCommand } from "../../dev/mock";
import { recording } from "../../dev/recording";
import { withoutGlyphs } from "../../dev/words";
import {
  createFolder,
  deleteFolder,
  destinationKeys,
  listSources,
  removeDestinationKey,
  setDestinationKey,
  undoLast,
} from "../../ipc/commands";
import { getNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { Settings } from "./Settings";

// Against the dev mock: Pictures holds People (5, empty) and Trips (4), and Trips holds Cairo (6),
// which holds three files.

beforeEach(async () => {
  while (await undoLast()) {}
  for (const one of await destinationKeys()) await removeDestinationKey(one.key);
  await setDestinationKey("1", 6);
  await setDestinationKey("4", 5);
  await deleteFolder(5, null);
  resetIndex();
  await loadIndex();
});

const opened = () => render(<Settings open onClose={() => undefined} section="keys" />);
const keyRows = () =>
  [...document.querySelectorAll("section [title^='Destination Key']")].map(
    (chip) => chip.parentElement as HTMLElement,
  );
const words = (row: HTMLElement | undefined) => withoutGlyphs(row?.textContent);
const place = (at: number) =>
  [...(keyRows()[at]?.querySelectorAll("button > span:not([aria-hidden])") ?? [])].map(
    (part) => part.textContent,
  );

test("Destination Keys lists all ten, bound or free, and a gone one in the red with where it was", async () => {
  await opened();
  await expect.element(page.getByRole("button", { name: /^Cairo/ })).toBeVisible();
  const rows = keyRows();
  expect(rows.map((row) => row.querySelector("[title^='Destination Key']")?.textContent)).toEqual([
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "0",
  ]);
  expect(words(rows[0])).toBe("1CairoTrips");
  expect(words(rows[1])).toBe("2Choose Folder…");
  expect(words(rows[3])).toBe("4Peoplegone from Pictures");
  const inkOf = (row: Element | undefined, text: string) =>
    getComputedStyle(
      [...(row?.querySelectorAll("button span") ?? [])].find(
        (part) => part.textContent === text,
      ) as Element,
    ).color;
  expect(inkOf(rows[3], "People")).toBe("rgb(255, 141, 133)");
  expect(inkOf(rows[0], "Cairo")).not.toBe("rgb(255, 141, 133)");
});

test("× frees a key, and its row is free again", async () => {
  await opened();
  await userEvent.click(page.getByRole("button", { name: "Remove Key 1" }));
  await expect.poll(async () => (await destinationKeys()).map((one) => one.key)).toEqual(["4"]);
  await expect.poll(() => words(keyRows()[0])).toBe("1Choose Folder…");
});

test("a free key's Choose Folder… opens the picker inside Settings, and a pick binds it", async () => {
  await opened();
  await userEvent.click(page.getByRole("button", { name: "Choose Folder…" }).first());
  const picker = page.getByRole("dialog", { name: "Folder for Key 2" });
  await expect.element(picker).toBeVisible();
  await userEvent.keyboard("tri");
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(async () => (await destinationKeys()).map((one) => [one.key, one.folderId]))
    .toEqual([
      ["1", 6],
      ["2", 4],
      ["4", 5],
    ]);
  await expect.poll(() => words(keyRows()[1])).toBe("2TripsPictures");
});

test("a key on a sorting source's folder reads as Move to… does, naming the source among several", async () => {
  const every = await listSources();
  const incoming = every.find((source) => source.kind === "sorting");
  if (!incoming) throw new Error("the mock has no sorting source");
  const day2 = await createFolder(incoming.rootFolderId, "Day 2");
  const day3 = await createFolder(incoming.rootFolderId, "Day 3");
  await setDestinationKey("2", incoming.rootFolderId);
  await setDestinationKey("3", day2.folderId);
  await setDestinationKey("5", day3.folderId);
  await deleteFolder(day3.folderId, null);
  resetIndex();
  await loadIndex();
  await opened();
  await expect.element(page.getByRole("button", { name: /^Day 2/ })).toBeVisible();
  expect(place(1)).toEqual(["Sorting Box"]);
  expect(place(2)).toEqual(["Day 2", "Sorting Box"]);
  expect(place(4)).toEqual(["Day 3", "gone from Sorting Box"]);

  const cards = { ...incoming, id: 9, title: "Cards", root: "E:\\Cards", rootFolderId: 99 };
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      await expect.poll(() => place(1)).toEqual(["Sorting Box", "Incoming"]);
      expect(place(2)).toEqual(["Day 2", "Sorting Box · Incoming"]);
      expect(place(4)).toEqual(["Day 3", "gone from Sorting Box · Incoming"]);
    },
    (cmd) => (cmd === "list_sources" ? [...every, cards] : undefined),
  );
});

test("a key that would not come off its folder is named as a removal", async () => {
  failCommand("remove_destination_key", { kind: "busy" });
  try {
    await render(<Settings open onClose={() => undefined} section="keys" />);
    await page.getByRole("button", { name: "Remove Key 1" }).click();
    await expect.poll(getNews).toMatchObject({
      line: "Could not remove key 1 from Cairo. The index is busy. Try again in a moment.",
    });
  } finally {
    failCommand("remove_destination_key", null);
  }
});

test("a key taken off its folder leaves the keyboard on its row", async () => {
  await render(<Settings open onClose={() => undefined} section="keys" />);
  await page.getByRole("button", { name: "Remove Key 1" }).click();
  await expect.element(page.getByRole("button", { name: "Choose Folder…" }).first()).toHaveFocus();
});
