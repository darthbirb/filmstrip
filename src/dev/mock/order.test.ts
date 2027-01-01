import { afterEach, expect, test } from "vitest";

import {
  createFolder,
  folderChildren,
  listFolders,
  renameFolder,
  undoLast,
} from "../../ipc/commands";

afterEach(async () => {
  while (await undoLast()) {}
});

test("folders come as SQLite orders them: level by level, an accent and an emoji after z", async () => {
  for (const title of ["Århus", "📷 Cameras", "zoo"]) await createFolder(1, title);
  const children = async () => (await folderChildren(1)).map(({ title }) => title);
  const all = async () => (await listFolders()).map(({ title }) => title);
  const inPictures = ["People", "Trips", "zoo", "Århus", "📷 Cameras"];
  expect(await children()).toEqual(inPictures);
  expect(await all()).toEqual([
    ...["Archive", "Incoming", "Pictures"],
    ...["People", "Scans", "Trips", "zoo", "Århus", "📷 Cameras"],
    "Cairo",
  ]);

  await renameFolder(5, "Zebra");
  expect((await children()).slice(0, 3)).toEqual(["Trips", "Zebra", "zoo"]);
  await undoLast();
  expect(await children(), "and an undone rename goes back to its place").toEqual(inPictures);
});
