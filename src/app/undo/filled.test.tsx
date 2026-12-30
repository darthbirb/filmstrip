import { beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { makeOutside } from "../../dev/mock";
import {
  fillNewFolder,
  folderChildren,
  folderItems,
  moveItems,
  redoBatch,
  undoLast,
} from "../../ipc/commands";
import { Foot } from "../navigation/Foot";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { ReportBanner } from "./ReportBanner";
import { showReport } from "./report-store";
import { afterAct } from "./undo";

// Against the dev mock: Pictures (1) holds cover.jpg, People and Trips (4) › Cairo (6), which holds
// felucca.mp4, pyramid.jpg and sphinx.jpg.

const NAMES = ["felucca.mp4", "pyramid.jpg", "sphinx.jpg"];
const names = async (folderId: number) =>
  (await folderItems(folderId)).map((item) => item.diskName).sort();
const inPictures = async () => (await folderChildren(1)).map((node) => node.title);

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  resetIndex();
  await loadIndex();
});

/** Khan made in Pictures and Cairo's files moved to it, with its line at the foot. */
async function filled() {
  const screen = await render(
    <div>
      <ReportBanner />
      <Foot />
    </div>,
  );
  const itemIds = (await folderItems(6)).map((item) => item.id);
  const done = await fillNewFolder(1, "Khan", { kind: "files", itemIds });
  if (done.kind !== "done" || !done.batch || done.folderId === null)
    throw new Error("the mock did not fill the folder at once");
  afterAct(done.batch);
  return { screen, khan: done.folderId, batchId: done.batch.batchId };
}
const foot = (line: string) => expect.element(page.getByText(line, { exact: true })).toBeVisible();

test("a folder made for files goes and comes back with them, a line each time", async () => {
  const { screen, khan } = await filled();
  await foot("Created Khan in Pictures and moved 3 files to it.");
  expect(await names(khan)).toEqual(NAMES);

  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("3 files are back in Cairo. Khan is gone from Pictures.");
  expect(await names(6)).toEqual(NAMES);
  expect(await inPictures()).not.toContain("Khan");

  await screen.getByRole("button", { name: "Redo" }).click();
  await foot("Created Khan in Pictures and moved 3 files to it.");
  expect(await names(khan)).toEqual(NAMES);
});

test("a folder with something else in it since stays, and the line says so and has its Redo", async () => {
  const { screen, khan, batchId } = await filled();
  const [cover] = await folderItems(1);
  await moveItems([cover?.id ?? 0], khan);

  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("3 files are back in Cairo. Khan is not empty, so it stayed in Pictures.");
  expect(await names(khan)).toEqual(["cover.jpg"]);

  await screen.getByRole("button", { name: "Redo" }).click();
  await foot("Moved 3 files to Khan.");
  expect(await names(khan)).toEqual(["cover.jpg", ...NAMES]);

  // Emptied of what the act did not bring, it goes.
  await undoLast();
  await undoLast();
  await redoBatch(batchId);
  await undoLast();
  expect(await inPictures()).not.toContain("Khan");
});

test("a redo whose folder's name was taken says so and moves nothing, until it is free", async () => {
  const { screen } = await filled();
  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("3 files are back in Cairo. Khan is gone from Pictures.");
  const unmake = makeOutside(1, "khan");
  try {
    await screen.getByRole("button", { name: "Redo" }).click();
    await expect.element(screen.getByText("Khan could not come back to Pictures")).toBeVisible();
    await expect.element(screen.getByText("Not Made")).toBeVisible();
    await expect.element(screen.getByText("Name taken in Pictures")).toBeVisible();
    expect(await names(6)).toEqual(NAMES);
  } finally {
    unmake();
  }
  await screen.getByRole("button", { name: "Retry" }).click();
  await foot("Created Khan in Pictures and moved 3 files to it.");
});
