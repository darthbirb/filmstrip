import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { inSight } from "../../dev/in-sight";
import { LEAST } from "../../dev/least";
import { failCommand, holdBack, makeOutside } from "../../dev/mock";
import { SOURCES } from "../../dev/mock/library";
import { settled } from "../../dev/places";
import { holding, recording, theMock } from "../../dev/recording";
import { withoutGlyphs } from "../../dev/words";
import {
  actToUndo,
  createFolder,
  deleteFolder,
  destinationKeys,
  folderChildren,
  folderItems,
  listFolders,
  moveFolder,
  moveItems,
  redoBatch,
  removeDestinationKey,
  renameFolder,
  renameItem,
  trashItems,
  trashListing,
  undoLast,
} from "../../ipc/commands";
import { Foot } from "../navigation/Foot";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, refreshIndex, resetIndex } from "../navigation/index-store";
import { getPreferences, updatePreferences } from "../preferences";
import { ReportBanner } from "../undo/ReportBanner";
import { showReport } from "../undo/report-store";
import { MovePickerHost, type MoveRequest, openMovePicker } from "./move-picker";
import { watchMoves } from "./moves";

// Against the dev mock: Pictures (1) holds cover.jpg, People (5) and Trips (4) › Cairo (6), which
// holds felucca.mp4, pyramid.jpg and sphinx.jpg. The Sorting Box is 2, and Archive (3) is away.

const address = location.href;
const NAMES = ["felucca.mp4", "pyramid.jpg", "sphinx.jpg"];

beforeEach(async () => {
  while (await undoLast()) {}
  for (const one of await destinationKeys()) await removeDestinationKey(one.key);
  openMovePicker(null);
  setNews(null);
  showReport(null);
  updatePreferences({ recent: [] });
  resetIndex();
  await loadIndex();
});

afterEach(() => {
  holdBack([]);
  failCommand("fill_new_folder", null);
  history.replaceState(null, "", address);
  document.documentElement.style.fontSize = "";
});

const names = async (folderId: number) =>
  (await folderItems(folderId)).map((item) => item.diskName).sort();
const inFolder = async (parent: number) => (await folderChildren(parent)).map((node) => node.title);
const cairo = async () => (await folderItems(6)).map((item) => item.id);
/** The folder of this name, once it is made. */
async function made(title: string) {
  const found = (await listFolders()).find((one) => one.title === title);
  if (!found) throw new Error(`there is no ${title}`);
  return found.id;
}

type Asked = MoveRequest extends infer R ? (R extends unknown ? Omit<R, "anchor"> : never) : never;

/** The picker open against a button, for what a menu or a bar asks it. */
async function opened(asked: Asked) {
  const screen = await render(
    <div className="flex min-h-0 w-dialog flex-col">
      <button type="button">Opener</button>
      <ReportBanner />
      <MovePickerHost />
      <Foot />
    </div>,
  );
  const open = async (next: Asked = asked) => {
    const element = screen.getByRole("button", { name: "Opener" }).element() as HTMLElement;
    openMovePicker({ ...next, anchor: { element } } as MoveRequest);
    await expect.element(filter()).toHaveFocus();
    await settled();
  };
  await open();
  return { screen, open };
}
const forCairo = async () => ({ itemIds: await cairo(), folderId: 6 });

const filter = () => page.getByRole("combobox");
const field = () => page.getByRole("textbox", { name: "Folder Name" });
const option = (name: string | RegExp) => page.getByRole("option", { name });
const newFolder = () => page.getByRole("option", { name: /^New Folder/ });
const offered = () => withoutGlyphs(newFolder().element().textContent ?? "");
const lit = () =>
  withoutGlyphs(page.getByRole("option", { selected: true }).query()?.textContent ?? "");
/** The line under the name, as the field is described by it. */
const says = () => {
  const id = field().element().getAttribute("aria-describedby");
  return id === null ? null : document.getElementById(id)?.textContent;
};
const foot = (line: string) => expect.element(page.getByText(line, { exact: true })).toBeVisible();
const shut = () => expect.poll(() => page.getByRole("dialog").query()).toBeNull();

test("the row names the folder the keyboard is on, and Up from the first reaches it", async () => {
  await opened(await forCairo());
  expect(lit(), "the first folder is lit, so Enter alone moves there").toBe("Pictures");
  await expect.poll(offered).toBe("New Folder in Pictures…");

  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await expect.poll(offered).toBe("New Folder in Trips…");
  await userEvent.keyboard("{ArrowDown}");
  expect(lit(), "a folder that cannot be picked can hold a new one").toBe("Cairocurrent");
  await expect.poll(offered).toBe("New Folder in Cairo…");
  await userEvent.keyboard("{Enter}");
  await expect.element(filter()).toHaveFocus();
  expect(await names(6), "and Enter does not pick it").toEqual(NAMES);

  await filter().fill("peo");
  await expect.poll(offered).toBe("New Folder in People…");
  await filter().fill("");
  await userEvent.keyboard("{ArrowUp}");
  expect(lit()).toBe("New Folder in Pictures…");
  await userEvent.keyboard("{ArrowDown}");
  expect(lit()).toBe("Pictures");
});

test("files go into a folder made for them, in one act with one line, one Undo and one Redo", async () => {
  const { screen, open } = await opened(await forCairo());
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowUp>3/}{Enter}");
  await expect.element(field()).toHaveFocus();
  await expect.element(field()).toHaveValue("New folder");
  const typed = field().element() as HTMLInputElement;
  expect([typed.selectionStart, typed.selectionEnd]).toEqual([0, "New folder".length]);
  expect(says()).toBe("Enter makes it and moves 3 files in.");

  await userEvent.keyboard("Khan{Enter}");
  await shut();
  await foot("Created Khan in Pictures and moved 3 files to it.");
  expect(await names(await made("Khan"))).toEqual(NAMES);
  await expect.element(screen.getByRole("button", { name: "Opener" })).toHaveFocus();

  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("3 files are back in Cairo. Khan is gone from Pictures.");
  expect([await names(6), await inFolder(1)]).toEqual([NAMES, ["People", "Trips"]]);

  await screen.getByRole("button", { name: "Redo" }).click();
  await foot("Created Khan in Pictures and moved 3 files to it.");
  expect(await names(await made("Khan"))).toEqual(NAMES);

  await open({ itemIds: await cairo(), folderId: 6 });
  const recent = page.getByRole("group", { name: "Recent" }).getByRole("option").first();
  expect(withoutGlyphs(recent.element().textContent ?? "")).toBe("KhanPictures");
});

test("the pointer has a button at the end of the row it is on, in place of the words there", async () => {
  await opened(await forCairo());
  const button = (place: string) => page.getByTitle(`New Folder in ${place}`, { exact: true });
  for (const place of ["Pictures", "People", "Cairo"]) {
    expect(inSight(button(place)), place).toBe(false);
    await option(new RegExp(`^${place}`)).hover();
    expect(inSight(button(place)), place).toBe(true);
  }
  const words = option(/^Cairo/).getByText("current");
  expect(inSight(words)).toBe(false);
  await option(/^Trips/).hover();
  expect(inSight(words)).toBe(true);
  expect(button("Archive").elements(), "nothing can be made in a source that is away").toEqual([]);

  await option(/^People/).hover();
  await button("People").click();
  await expect.element(field()).toHaveFocus();
  const name = field().element().getBoundingClientRect();
  const parent = option(/^People/)
    .element()
    .getBoundingClientRect();
  expect(name.top, "inside its parent, which opened for it").toBeGreaterThanOrEqual(parent.bottom);
  expect(name.left).toBeGreaterThan(parent.left);
  expect(await names(5), "a click there moves nothing").toEqual([]);

  await userEvent.keyboard("Khan{Enter}");
  await foot("Created Khan in People and moved 3 files to it.");
  expect(await inFolder(5)).toEqual(["Khan"]);
});

test("what cannot be a name is said as it is typed, and Enter waits for one that can", async () => {
  await createFolder(1, "New folder");
  await opened(await forCairo());
  await userEvent.keyboard("{ArrowUp}{Enter}");
  await expect.element(field()).toHaveValue("New folder (2)");
  const makes = "Enter makes it and moves 3 files in.";
  await recording(async (calls) => {
    for (const [typed, line] of [
      ["trips", "Pictures already has a folder named trips."],
      ["Trips. ", "Pictures already has a folder named Trips."],
      ["Khan: day?", "A name cannot contain “:”."],
      ["Khan day?", "A name cannot contain “?”."],
      ["nul.txt", "Windows keeps the name nul.txt for itself."],
      ["k".repeat(256), "That name is too long."],
    ] as const) {
      await field().fill(typed);
      expect(says(), typed).toBe(line);
      await expect.element(field()).toHaveAttribute("aria-invalid", "true");
      await userEvent.keyboard("{Enter}");
      await expect.element(field()).toHaveFocus();
    }
    for (const empty of ["", " ", " . "]) {
      await field().fill(empty);
      expect(says(), "an empty name says nothing").toBeNull();
      await expect.element(field()).toHaveAttribute("aria-invalid", "false");
      await userEvent.keyboard("{Enter}");
    }
    await field().fill("Khan. ");
    expect(says()).toBe(makes);
    expect(calls.filter(([cmd]) => cmd === "fill_new_folder")).toEqual([]);
  });
  await userEvent.keyboard("{Enter}");
  await foot("Created Khan in Pictures and moved 3 files to it.");
});

test("a folder Windows refuses says so under its name, with the picker open and nothing moved", async () => {
  await opened(await forCairo());
  await userEvent.keyboard("{ArrowUp}{Enter}Khan");
  const refused = async (line: string) => {
    await userEvent.keyboard("{Enter}");
    await expect.poll(says).toBe(line);
    await expect.element(field()).toHaveValue("Khan");
    await expect.element(field()).toHaveFocus();
    await expect.element(field()).toHaveAttribute("aria-invalid", "true");
    expect(await names(6)).toEqual(NAMES);

    await recording(async (calls) => {
      await userEvent.keyboard("{Enter}");
      expect(calls.filter(([cmd]) => cmd === "fill_new_folder")).toEqual([]);
    });
    await userEvent.keyboard("s");
    expect(says(), "until the name changes").toBe("Enter makes it and moves 3 files in.");
    await userEvent.keyboard("{Backspace}");
  };
  failCommand("fill_new_folder", { kind: "permissionDenied" });
  await refused("Could not create Khan in Pictures. Windows refused access.");
  failCommand("fill_new_folder", null);
  // One made there since the picker opened.
  await createFolder(1, "khan");
  await refused("Pictures already has a folder named Khan.");
  await undoLast();
  await refreshIndex();
  await expect.poll(says).toBe("Enter makes it and moves 3 files in.");
  await userEvent.keyboard("{Enter}");
  await foot("Created Khan in Pictures and moved 3 files to it.");
});

test("words the filter finds nothing for become the name, in the folder lit before they were typed", async () => {
  await opened(await forCairo());
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await filter().fill("khan");
  await expect.element(page.getByText("Nothing Matches “khan”")).toBeVisible();
  expect(lit()).toBe("New Folder “khan” in Trips…");
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{Enter}");
  await expect.element(field()).toHaveValue("khan");
  await expect.element(filter()).toHaveValue("");
  expect(await inFolder(4), "still to be confirmed").toEqual(["Cairo"]);

  await userEvent.keyboard("{Enter}");
  await foot("Created khan in Trips and moved 3 files to it.");
  expect(await inFolder(4)).toEqual(["Cairo", "khan"]);
});

test("a match the filter lit by itself is not where the folder goes once nothing matches", async () => {
  await createFolder(1, "Khartoum");
  await opened(await forCairo());
  const types = async (keys: string, row: string) => {
    await userEvent.keyboard(keys);
    await expect.poll(offered, { message: keys }).toBe(row);
  };
  await types("Kha", "New Folder in Khartoum…");
  await types("n", "New Folder “Khan” in Pictures…");
  await types("{Backspace}", "New Folder in Khartoum…");
  await types("{ArrowUp}", "New Folder in Khartoum…");
  expect(lit(), "Up reaches the row, and it keeps the folder it named").toBe(offered());
  await types("n", "New Folder “Khan” in Pictures…");

  await filter().fill("");
  await types("i", "New Folder in Pictures…");
  await types("{ArrowDown}{ArrowDown}", "New Folder in Sorting Box…");
  await types("x", "New Folder “ix” in Sorting Box…");
  await types("{Backspace}zz", "New Folder “izz” in Sorting Box…");

  await filter().fill("");
  await types("{ArrowDown}{ArrowDown}", "New Folder in People…");
  await types(" ", "New Folder in People…");
  await types("Khan", "New Folder “Khan” in People…");
  await userEvent.keyboard("{Enter}{Enter}");
  await foot("Created Khan in People and moved 3 files to it.");
});

test("a folder gone from the tree since is not where the new one goes, but the one it opens on", async () => {
  await opened(await forCairo());
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await filter().fill("khan");
  await expect.poll(offered).toBe("New Folder “khan” in Trips…");
  const pictures = SOURCES.find((one) => one.id === 1);
  if (!pictures) throw new Error("Pictures is not in the mock");
  pictures.reachable = false;
  try {
    await refreshIndex();
    await expect.poll(offered).toBe("New Folder “khan” in Sorting Box…");
  } finally {
    pictures.reachable = true;
  }
});

test("no folder is made in a source that is away, which the row says why", async () => {
  await opened(await forCairo());
  const archive = option(/^Archive/);
  await expect.element(archive).toHaveAttribute("aria-disabled", "true");
  await userEvent.keyboard("{ArrowDown>9/}{ArrowUp}");
  expect(lit()).toBe("Archiveoffline");
  await expect.poll(offered).toBe("New Folder in Archive…");
  await expect.element(newFolder()).toHaveAttribute("aria-disabled", "true");
  await expect.element(newFolder()).toHaveAttribute("title", "Archive is offline");
  (newFolder().element() as HTMLElement).click();
  await userEvent.keyboard("{Enter}");
  expect(field().query()).toBeNull();

  await filter().fill("arch");
  expect(lit(), "nor does the filter pass over it").toBe("Archiveoffline");
  await userEvent.keyboard("{ArrowUp}{Enter}");
  expect(field().query()).toBeNull();
  await expect.element(filter()).toHaveFocus();
});

test("a folder goes into one made for it, but none is made in it or below it", async () => {
  const { screen } = await opened({ folder: { id: 4, name: "Trips" }, folderId: 1 });
  await option(/^Trips/)
    .getByText("Trips")
    .hover();
  for (const name of ["Trips", "Cairo"]) {
    expect(page.getByTitle(`New Folder in ${name}`).elements(), name).toEqual([]);
  }
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(offered).toBe("New Folder in Trips…");
  await expect.element(newFolder()).toHaveAttribute("title", "Trips cannot go inside itself");
  await userEvent.keyboard("{ArrowRight}{ArrowDown}");
  await expect.poll(offered).toBe("New Folder in Cairo…");
  await expect.element(newFolder()).toHaveAttribute("aria-disabled", "true");

  await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}{Enter}");
  expect(says()).toBe("Enter makes it and moves Trips in.");
  await userEvent.keyboard("Abroad{Enter}");
  await foot("Created Abroad in Pictures and moved Trips to it.");
  expect(await inFolder(await made("Abroad"))).toEqual(["Trips"]);
  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("Trips is back in Pictures. Abroad is gone from Pictures.");
  expect(await inFolder(1)).toEqual(["People", "Trips"]);
});

test("Restore to… puts files in a folder made for them, and its Undo sends them back to the Trash", async () => {
  const ids = (await cairo()).slice(0, 2);
  await trashItems(ids, 0);
  const { screen } = await opened({ restoring: ids, folderId: null });
  await userEvent.keyboard("{ArrowUp}{Enter}");
  expect(says()).toBe("Enter makes it and restores 2 files to it.");
  await userEvent.keyboard("Khan{Enter}");
  await foot("Created Khan in Pictures and restored 2 files to it.");
  expect((await folderItems(await made("Khan"))).length).toBe(2);
  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("2 files are back in the Trash. Khan is gone from Pictures.");
  expect((await trashListing()).length).toBe(2);
});

test("two files of one name restored to a folder made for them leave the second in the Trash, and say so", async () => {
  const [hotel] = (await folderItems(4)).filter((item) => item.diskName === "hotel.jpg");
  const [pyramid] = (await folderItems(6)).filter((item) => item.diskName === "pyramid.jpg");
  if (!hotel || !pyramid) throw new Error("the mock has neither file");
  await renameItem(hotel.id, "pyramid.jpg");
  await trashItems([hotel.id, pyramid.id], 0);
  const { screen } = await opened({ restoring: [hotel.id, pyramid.id], folderId: null });
  await filter().fill("khan");
  await userEvent.keyboard("{Enter}{Enter}");
  await foot("Created khan in Pictures and restored 1 of 2 files to it. 1 stayed in the Trash.");
  await expect.element(screen.getByText(/Name taken in khan/)).toBeVisible();
  expect(await names(await made("khan"))).toEqual(["pyramid.jpg"]);
});

test("a key given a folder made for it says only the folder, and waits out its Undo", async () => {
  const { screen } = await opened({ binding: "3", folderId: null });
  await userEvent.keyboard("{ArrowUp}{Enter}");
  expect(says()).toBe("Enter makes it and gives it key\u00a03.");
  await userEvent.keyboard("Khan{Enter}");
  await foot("Created Khan in Pictures.");
  const key = async () => {
    const [one] = await destinationKeys();
    return one && [one.key, one.path.at(-1)?.title, one.gone];
  };
  expect(await key()).toEqual(["3", "Khan", false]);
  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("Khan is gone from Pictures.");
  expect(await key()).toEqual(["3", "Khan", true]);
  await screen.getByRole("button", { name: "Redo" }).click();
  await foot("Created Khan in Pictures.");
  expect(await key()).toEqual(["3", "Khan", false]);
});

test("a key that could not be given says so after the folder that was made", async () => {
  await opened({ binding: "3", folderId: null });
  failCommand("set_destination_key", { kind: "busy" });
  try {
    await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
    await foot(
      "Created Khan in Pictures. Could not give it key 3. The index is busy. Try again in a moment.",
    );
  } finally {
    failCommand("set_destination_key", null);
  }
});

test("Escape drops the name and lights its folder again, and a second one closes the picker", async () => {
  updatePreferences({ recent: [5] });
  const { screen } = await opened(await forCairo());
  await option(/^People/)
    .last()
    .hover();
  await page.getByTitle("New Folder in People").last().click();
  await expect.element(field()).toHaveFocus();
  await userEvent.keyboard("Khan{Escape}");
  expect(field().query()).toBeNull();
  await expect.element(filter()).toHaveFocus();
  expect(lit()).toBe("People");
  const row = page.getByRole("option", { selected: true }).element();
  expect(row.closest('[role="group"]')?.getAttribute("aria-label"), "in the tree").toBe("Pictures");
  await expect.poll(offered).toBe("New Folder in People…");
  await userEvent.keyboard("{Escape}");
  await shut();
  await expect.element(screen.getByRole("button", { name: "Opener" })).toHaveFocus();
  expect(await inFolder(5)).toEqual([]);
});

test("the filter, its folder shut, or a click on another folder drops the name, and nothing is made", async () => {
  await opened(await forCairo());
  const start = async () => {
    await userEvent.keyboard("{ArrowUp>9/}{Enter}");
    await expect.element(field()).toHaveFocus();
  };
  await start();
  await filter().click();
  expect(field().query()).toBeNull();

  await start();
  await userEvent.click(
    option(/^Pictures/)
      .element()
      .querySelector("[aria-hidden]") as Element,
  );
  expect(field().query()).toBeNull();
  await expect.element(filter()).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");

  await start();
  await option(/^People/)
    .getByText("People")
    .click();
  await foot("Moved 3 files to People.");
  expect(await inFolder(1)).toEqual(["People", "Trips"]);
});

test("an Enter still held from starting the name does not make the folder", async () => {
  await opened(await forCairo());
  await recording(async (calls) => {
    await userEvent.keyboard("{ArrowUp}{Enter>4/}");
    await expect.element(field()).toHaveFocus();
    expect(calls.filter(([cmd]) => cmd === "fill_new_folder")).toEqual([]);
  });
});

test("an Enter still held from what opened the picker neither picks a folder nor starts a name", async () => {
  await opened(await forCairo());
  const repeats = async () => {
    const key = { key: "Enter", repeat: true, bubbles: true, cancelable: true };
    for (let at = 0; at < 3; at++)
      filter().element().dispatchEvent(new KeyboardEvent("keydown", key));
    await settled();
  };
  await repeats();
  await expect.element(filter()).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}");
  await repeats();
  expect(field().query()).toBeNull();
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await foot("Moved 3 files to Pictures.");
});

const BUSY = "Could not create Khan in Pictures. The index is busy. Try again in a moment.";
const chevron = (name: RegExp) => option(name).element().querySelector("[aria-hidden]") as Element;

test("while the folder is being made nothing in the picker does anything", async () => {
  await opened(await forCairo());
  await holding("fill_new_folder", async (held) => {
    await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}{Enter}");
    const nothingElse = async (what: string) => {
      await settled();
      await expect.element(field(), { message: what }).toHaveValue("Khan");
      await expect.element(filter(), { message: what }).toHaveValue("");
      expect(drawn(), what).toEqual(tree);
      expect(held, what).toHaveLength(1);
      expect(await names(5), what).toEqual([]);
      expect(await names(6), what).toEqual(NAMES);
    };
    const tree = drawn();
    await userEvent.keyboard("s{Enter}");
    await nothingElse("typing on");
    await option(/^People/)
      .getByText("People")
      .click();
    await nothingElse("a click on a folder");
    await userEvent.click(chevron(/^Pictures/));
    await nothingElse("shutting its folder");
    await userEvent.click(chevron(/^Trips/));
    await nothingElse("shutting another");
    await option(/^People/).hover();
    await page.getByTitle("New Folder in People").click();
    await nothingElse("the pointer's button");
    await filter().click();
    await userEvent.keyboard("peo{Enter}");
    await nothingElse("the filter, and Enter there");
    await userEvent.keyboard("{ArrowDown}{ArrowLeft}{ArrowRight}{Enter}{ArrowUp>9/}{Enter}");
    await nothingElse("the arrows, and the row over the list");

    await held[0]?.fail();
    expect(says()).toBe(BUSY);
    await expect.element(field(), { message: "to change the name" }).toHaveFocus();
  });
  await userEvent.keyboard("s{Enter}");
  await foot("Created Khans in Pictures and moved 3 files to it.");
});

test.each([
  ["Escape", async () => userEvent.keyboard("{Escape}")],
  ["a click outside", async () => page.getByRole("button", { name: "Opener" }).click()],
] as const)(
  "%s closes the picker while the folder is being made, and a refusal is said",
  async (_, close) => {
    await opened(await forCairo());
    await holding("fill_new_folder", async (held) => {
      await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
      await close();
      await shut();
      await held[0]?.fail();
    });
    await foot(BUSY);
  },
);

/** Pictures away for as long as `work` runs, as a drive unplugged. */
async function withoutPictures(work: () => Promise<void>) {
  const pictures = SOURCES.find((one) => one.id === 1);
  if (!pictures) throw new Error("Pictures is not in the mock");
  pictures.reachable = false;
  try {
    await refreshIndex();
    await work();
  } finally {
    pictures.reachable = true;
    await refreshIndex();
  }
}

test("a refusal is said where the name's row has gone from the picker as it waited", async () => {
  await opened(await forCairo());
  await holding("fill_new_folder", async (held) => {
    await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
    await withoutPictures(async () => {
      await expect.poll(() => field().query()).toBeNull();
      await held[0]?.fail();
      await foot(BUSY);
    });
  });
  await settled();
  expect(field().query(), "and the name does not come back with its folder").toBeNull();
});

test.each([
  ["made", "Created Khan in Pictures and moved 3 files to it."],
  ["refused", BUSY],
])("a folder %s once another picker is open leaves that one as it is", async (how, line) => {
  const { open } = await opened({ ...(await forCairo()), keepFocus: "Move to…" });
  const real = theMock();
  const { promise: answered, resolve: answer } = Promise.withResolvers<void>();
  await recording(
    async () => {
      await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}{Escape}");
      await shut();
      await open({ folder: { id: 4, name: "Trips" }, folderId: 1 });
      await userEvent.keyboard("{ArrowUp>9/}{Enter}Luxor");
      answer();
      await foot(line);
      await settled();
      await expect.element(field()).toHaveValue("Luxor");
      await expect.element(field()).toHaveFocus();
      expect(says()).toBe("Enter makes it and moves Trips in.");
    },
    (cmd, args) =>
      cmd !== "fill_new_folder"
        ? undefined
        : answered.then(() => {
            if (how === "made") return real(cmd, args);
            throw { kind: "io", reason: { kind: "busy" } };
          }),
  );
});

test("New Folder on another folder, or on the same one again, starts the name afresh", async () => {
  await opened(await forCairo());
  const press = async (folder: string) => {
    await option(new RegExp(`^${folder}`)).hover();
    await page.getByTitle(`New Folder in ${folder}`, { exact: true }).click();
    await expect.element(field()).toHaveFocus();
    await expect.element(field()).toHaveValue("New folder");
  };
  await press("People");
  await userEvent.keyboard("Kha");
  await press("Trips");
  await userEvent.keyboard("Lux");
  await expect.element(field(), { message: "all of it selected" }).toHaveValue("Lux");
  await press("Trips");
  await userEvent.keyboard("Luxor");
  await expect.element(field()).toHaveValue("Luxor");
  await userEvent.keyboard("{Enter}");
  await foot("Created Luxor in Trips and moved 3 files to it.");
});

test("a click beside the name, on its line or on a heading keeps the focus in the field", async () => {
  updatePreferences({ recent: [5] });
  await opened(await forCairo());
  await page.getByText("Recent").click();
  await expect.element(filter()).toHaveFocus();
  await option(/^Trips/).hover();
  await page.getByTitle("New Folder in Trips").click();
  await userEvent.keyboard("Khan");
  for (const line of ["Enter makes it and moves 3 files in.", "Recent"]) {
    await page.getByText(line).click();
    await expect.element(field(), { message: line }).toHaveFocus();
  }
  const row = field().element().parentElement as HTMLElement;
  await userEvent.click(row, { position: { x: 4, y: 4 } });
  await expect.element(field(), { message: "its row" }).toHaveFocus();
  await userEvent.click(field(), { position: { x: 8, y: 8 } });
  const typed = field().element() as HTMLInputElement;
  expect(typed.selectionStart, "and a click in it moves the caret").toBeLessThan(4);
});

test("a name being typed follows its folder as the library changes around it", async () => {
  await opened(await forCairo());
  await option(/^People/).hover();
  await page.getByTitle("New Folder in People").click();
  await userEvent.keyboard("Khan");
  const makes = "Enter makes it and moves 3 files in.";
  const kept = async (what: string) => {
    await settled();
    await expect.element(field(), { message: what }).toHaveValue("Khan");
    await expect.element(field(), { message: what }).toHaveFocus();
  };
  const { folderId } = await createFolder(5, "khan");
  await refreshIndex();
  await expect.poll(says).toBe("People already has a folder named Khan.");
  await kept("another of its name made there");

  await renameFolder(5, "Zoo");
  await refreshIndex();
  await expect.poll(says).toBe("Zoo already has a folder named Khan.");
  await kept("its folder renamed");
  expect(drawn().slice(0, 5)).toEqual(["Pictures", "Trips", "Cairocurrent", "Zoo", "khan"]);

  await renameFolder(folderId, "Luxor");
  await refreshIndex();
  await expect.poll(says).toBe(makes);
  // Into a folder of the Sorting Box, which is shut.
  await moveFolder(5, (await createFolder(2, "Day 1")).folderId);
  await refreshIndex();
  await expect
    .poll(() => drawn().slice(-5))
    .toEqual([...["Sorting Box", "Day 1", "Zoo", "Luxor", "[Khan]"]]);
  await kept("its folder moved");
  failCommand("fill_new_folder", { kind: "permissionDenied" });
  await userEvent.keyboard("{Enter}");
  await expect.poll(says).toBe("Could not create Khan in Zoo. Windows refused access.");
  failCommand("fill_new_folder", null);
  await userEvent.keyboard("s{Enter}");
  await foot("Created Khans in Zoo and moved 3 files to it.");
});

test("a name goes when its folder does into the one being moved", async () => {
  await opened({ folder: { id: 4, name: "Trips" }, folderId: 1 });
  await option(/^People/).hover();
  await page.getByTitle("New Folder in People").click();
  await expect.element(field()).toHaveFocus();
  await moveFolder(5, 4);
  await refreshIndex();
  await expect.poll(() => field().query()).toBeNull();
  await expect.element(filter()).toHaveFocus();
});

const WAYS: [string, string, () => Promise<Asked>, string][] = [
  ["files", "fill_new_folder", forCairo, "Created Khan in Pictures and moved 3 files to it."],
  [
    "a folder",
    "fill_new_folder",
    async () => ({ folder: { id: 6, name: "Cairo" }, folderId: 4 }),
    "Created Khan in Pictures and moved Cairo to it.",
  ],
  [
    "files from the Trash",
    "fill_new_folder",
    async () => {
      const ids = await cairo();
      await trashItems(ids, 0);
      return { restoring: ids, folderId: null };
    },
    "Created Khan in Pictures and restored 3 files to it.",
  ],
  [
    "a destination key",
    "create_folder",
    async () => ({ binding: "3", folderId: null }),
    "Created Khan in Pictures.",
  ],
];
test.each(WAYS)(
  "for %s the folder is asked for once, and a refusal says why on its row",
  async (_, command, asked, line) => {
    await opened(await asked());
    const before = { recent: getPreferences().recent, keys: await destinationKeys() };
    await holding(command, async (held) => {
      await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}{Enter}");
      await expect.poll(() => held.length).toBe(1);
      await option(/^People/)
        .getByText("People")
        .click();
      await filter().click();
      await userEvent.keyboard("{Enter}");
      await held[0]?.fail();
      expect(held).toHaveLength(1);
      expect(says()).toBe(BUSY);
      await expect.element(field()).toHaveFocus();
    });
    expect({ recent: getPreferences().recent, keys: await destinationKeys() }).toEqual(before);
    await userEvent.keyboard("s{Backspace}{Enter}");
    await foot(line);
  },
);

test("a name whose folder is deleted or goes offline goes with it, for good", async () => {
  await opened(await forCairo());
  const start = async (folder: string) => {
    await option(new RegExp(`^${folder}`)).hover();
    await page.getByTitle(`New Folder in ${folder}`).click();
    await userEvent.keyboard("Khan");
    await expect.element(field()).toHaveValue("Khan");
  };
  const gone = async () => {
    await expect.poll(() => field().query()).toBeNull();
    await expect.element(filter()).toHaveFocus();
  };
  await start("People");
  await deleteFolder(5, null, null);
  await refreshIndex();
  await gone();
  expect(drawn()).not.toContain("People");

  await start("Trips");
  await withoutPictures(gone);
  await settled();
  expect(field().query()).toBeNull();
  expect(drawn()).toContain("Trips");
});

test("files that cannot follow are listed, and the folder has the rest", async () => {
  holdBack(["felucca.mp4"]);
  const { screen } = await opened(await forCairo());
  await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
  await foot("Created Khan in Pictures and moved 2 of 3 files to it. 1 stayed in Cairo.");
  await expect.element(screen.getByText("2 of 3 files moved to Khan")).toBeVisible();
  await expect.element(screen.getByText("Not Moved")).toBeVisible();

  holdBack([]);
  await screen.getByRole("button", { name: "Retry" }).click();
  await foot("Moved felucca.mp4 to Khan.");
  expect(await names(await made("Khan"))).toEqual(NAMES);
  expect(await inFolder(1), "and no second folder is made").toEqual(["Khan", "People", "Trips"]);
});

test("where nothing can follow the folder is taken away again, and Retry makes it once more", async () => {
  holdBack(NAMES);
  const { screen } = await opened(await forCairo());
  await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
  await expect.element(screen.getByText("The 3 files could not go to Khan")).toBeVisible();
  expect(await inFolder(1)).toEqual(["People", "Trips"]);
  expect(getPreferences().recent, "nor is it remembered").toEqual([]);
  expect(page.getByRole("button", { name: "Undo" }).query()).toBeNull();

  holdBack([]);
  await screen.getByRole("button", { name: "Retry" }).click();
  await foot("Created Khan in Pictures and moved 3 files to it.");
  expect(await names(await made("Khan"))).toEqual(NAMES);
});

test.each([
  [
    "a folder",
    { folder: { id: 6, name: "Cairo" }, folderId: 4 },
    "Cairo could not go to Khan",
    "Created Khan in Pictures and moved Cairo to it.",
  ],
  [
    "Restore to…",
    null,
    "pyramid.jpg could not go to Khan",
    "Created Khan in Pictures and restored pyramid.jpg to it.",
  ],
] as const)(
  "%s that cannot follow is tried again with its folder",
  async (_, asked, banner, line) => {
    const [pyramid = 0] = (await folderItems(6))
      .filter((item) => item.diskName === "pyramid.jpg")
      .map((item) => item.id);
    if (!asked) await trashItems([pyramid], 0);
    holdBack(["Cairo", "pyramid.jpg"]);
    const { screen } = await opened(asked ?? { restoring: [pyramid], folderId: null });
    await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
    await expect.element(screen.getByText(banner)).toBeVisible();
    expect(await inFolder(1)).toEqual(["People", "Trips"]);
    holdBack([]);
    await screen.getByRole("button", { name: "Retry" }).click();
    await foot(line);
  },
);

test("a move between drives into a new folder is a job, and one nothing followed is tried again", async () => {
  await watchMoves();
  history.replaceState(null, "", "?across");
  holdBack(["pyramid.jpg"]);
  const pyramid = (await folderItems(6)).filter((item) => item.diskName === "pyramid.jpg");
  const { screen } = await opened({ itemIds: pyramid.map((item) => item.id), folderId: 6 });
  await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
  await shut();
  expect(await inFolder(1), "there while the files are on their way").toContain("Khan");
  await expect
    .element(screen.getByText("pyramid.jpg could not go to Khan"), { timeout: 5000 })
    .toBeVisible();
  expect(await inFolder(1)).toEqual(["People", "Trips"]);

  holdBack([]);
  history.replaceState(null, "", address);
  await screen.getByRole("button", { name: "Retry" }).click();
  await foot("Created Khan in Pictures and moved pyramid.jpg to it.");
});

test("an Undo leaves the folder with what else is in it, says so, and still has its Redo", async () => {
  const { screen } = await opened(await forCairo());
  await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
  await foot("Created Khan in Pictures and moved 3 files to it.");
  const [cover] = await folderItems(1);
  const other = await moveItems([cover?.id ?? 0], await made("Khan"));
  if (other.kind !== "done") throw new Error("the mock did not move it at once");

  await screen.getByRole("button", { name: "Undo" }).click();
  await foot("3 files are back in Cairo. Khan is not empty, so it stayed in Pictures.");
  expect(await names(await made("Khan"))).toEqual(["cover.jpg"]);
  await screen.getByRole("button", { name: "Redo" }).click();
  await foot("Moved 3 files to Khan.");
  expect(await names(await made("Khan"))).toEqual(["cover.jpg", ...NAMES]);

  // Emptied of what was not its own, it goes.
  const act = await actToUndo(null);
  for (let back = 0; back < 2; back++) await undoLast();
  await redoBatch(act?.batchId ?? "");
  await undoLast();
  expect(await inFolder(1)).toEqual(["People", "Trips"]);
});

test("a Redo whose folder's name was taken says so and moves nothing", async () => {
  const { screen } = await opened(await forCairo());
  await userEvent.keyboard("{ArrowUp}{Enter}Khan{Enter}");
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

const LONG = "Photographs from the long way round the lake, before the road was closed for good";

for (const [width, height, text] of LEAST)
  test(`at ${width} by ${height} with text at ${text}px the name, its line and the lit row stay in sight`, async () => {
    await page.viewport(width, height);
    document.documentElement.style.fontSize = `${text}px`;
    // Eight folders deep, with long names, under one with enough beside it to scroll.
    let parent = 4;
    for (let depth = 0; depth < 8; depth++) {
      parent = (await createFolder(parent, `${depth} ${LONG}`)).folderId;
    }
    for (let at = 0; at < 12; at++) await createFolder(5, `${at} ${LONG}`);
    const { screen } = await opened({ itemIds: await cairo(), folderId: parent });
    const picker = page.getByRole("dialog", { name: "Move to" }).element();
    const list = () => picker.querySelector("[data-rows]") as HTMLElement;
    // A scrollbar, which the test browser hides, takes this off the rows.
    list().style.paddingRight = "10px";

    const within = (inner: Element, said: string) => {
      const [a, b] = [inner.getBoundingClientRect(), list().getBoundingClientRect()];
      expect(a.top, `${said}: top`).toBeGreaterThanOrEqual(b.top - 0.5);
      expect(a.bottom, `${said}: bottom`).toBeLessThanOrEqual(b.bottom + 0.5);
      expect(a.right, `${said}: right`).toBeLessThanOrEqual(b.right + 0.5);
      expect(list().scrollWidth, `${said}: sideways`).toBeLessThanOrEqual(list().clientWidth);
    };
    /** Not only inside the list, but not under the heading stuck at its top. */
    const uncovered = (row: Element, said: string) => {
      within(row, said);
      const box = row.getBoundingClientRect();
      const seen = document.elementFromPoint(box.left + box.width / 2, box.top + 3);
      expect(row.contains(seen), `${said}: covered`).toBe(true);
    };
    const chosen = () => page.getByRole("option", { selected: true }).element();
    for (const [key, times] of [
      ["{ArrowDown}", 14],
      ["{ArrowUp}", 13],
    ] as const) {
      for (let press = 0; press < times; press++) {
        await userEvent.keyboard(key);
        uncovered(chosen(), `${key} ${press}`);
      }
    }

    // The deepest folder there is, whose name has the least room.
    await userEvent.keyboard(`{ArrowDown>${10}/}`);
    await expect.poll(offered).toBe(`New Folder in 7 ${LONG}…`);
    const words = newFolder().getByText(/^New Folder in/);
    await words.hover();
    await expect.element(words).toHaveAttribute("title", `New Folder in 7 ${LONG}…`);
    await newFolder().click();
    await expect.element(field()).toHaveFocus();
    await settled();
    const line = () => page.getByText(/^Enter makes it/).element();
    uncovered(field().element(), "the name");
    within(line(), "its line");
    expect(field().element().getBoundingClientRect().width).toBeGreaterThanOrEqual(2.5 * text);
    expect(screen.getByRole("dialog").element().getBoundingClientRect().bottom).toBeLessThan(
      height,
    );
    const cut = [...list().querySelectorAll<HTMLElement>("[role=option] .truncate")].filter(
      (one) => one.scrollWidth > one.clientWidth && inSight(one),
    );
    expect(cut.length).toBeGreaterThan(0);

    await userEvent.keyboard("{Escape}");
    uncovered(chosen(), "its folder lit again");
    await filter().fill("zzz");
    const none = page.getByText("Nothing Matches “zzz”");
    await expect.element(none).toBeVisible();
    expect(none.element().getBoundingClientRect().bottom).toBeLessThan(
      picker.getBoundingClientRect().bottom,
    );
  });

/** The tree as it is drawn, a name being typed in brackets. */
const drawn = () =>
  [...document.querySelectorAll("[data-rows] [role=option], [data-rows] input")].map((one) =>
    one instanceof HTMLInputElement ? `[${one.value}]` : withoutGlyphs(one.textContent ?? ""),
  );

test("the name is typed where the folder will be among its parent's, which all stay once each", async () => {
  await moveFolder(6, 1);
  // SQLite, which folds no accent, puts these two after Trips.
  for (const title of ["Århus", "📷 Cameras"]) await createFolder(1, title);
  await opened(await forCairo());
  const before = ["Pictures", "📷 Cameras", "Århus"];
  const after = ["People", "Trips"];
  const others = ["Archiveoffline", "Sorting Box"];
  expect(drawn()).toEqual([...before, "Cairocurrent", ...after, ...others]);
  for (const [typed, held] of [
    ["nubia", ["Cairocurrent", "[nubia]", ...after]],
    ["öland", ["Cairocurrent", "[öland]", ...after]],
    ["Zagreb", ["Cairocurrent", ...after, "[Zagreb]"]],
    ["bergen", ["[bergen]", "Cairocurrent", ...after]],
  ] as const) {
    await filter().fill(typed);
    await userEvent.keyboard("{Enter}");
    await expect.element(field()).toHaveValue(typed);
    expect(drawn(), typed).toEqual([...before, ...held, ...others]);
    await userEvent.keyboard("{Escape}");
    await expect.element(filter()).toHaveFocus();
    expect(drawn(), typed).toEqual([...before, "Cairocurrent", ...after, ...others]);
  }
});
