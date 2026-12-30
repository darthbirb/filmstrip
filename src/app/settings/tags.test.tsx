import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { failRedo, failUndo } from "../../dev/mock";
import { UNUSED } from "../../dev/mock/library";
import { settled } from "../../dev/places";
import { type Held, holding, recording, theMock } from "../../dev/recording";
import { rowKeys, withoutGlyphs } from "../../dev/words";
import {
  addItemTag,
  listTags,
  mergeTags,
  removeFolderTag,
  removeItemTag,
  renameTag,
  setFolderLabel,
  undoLast,
} from "../../ipc/commands";
import { libraryChanged } from "../library";
import { getNews, setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { getPlace, setPlace } from "../place";
import { Settings } from "./Settings";
import { getSettingsRequest, openSettings } from "./settings-store";
import { clashLine } from "./tags/KeyRow";

// Against the dev mock: Pictures holds People and Trips, Trips holds Cairo with three files.
// Trips carries travel and `trip: egypt 2024`, Cairo egypt and `location: cairo`, and winter is a
// tag nothing carries.

beforeEach(async () => {
  await page.viewport(1280, 820);
  while (await undoLast()) {}
  setNews(null);
  setPlace(null);
  resetIndex();
  await loadIndex();
});

const opened = () => render(<Settings open onClose={() => undefined} section="tags" />);
const row = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("section[aria-label] [data-chip]")]
    .find((chip) => withoutGlyphs(chip.textContent) === name)
    ?.closest<HTMLElement>(".grid") ?? null;
const words = (name: string) => withoutGlyphs(row(name)?.textContent);
const values = async () => (await listTags()).tags.map((tag) => tag.value);
const more = (name: string) => page.getByRole("button", { name: `More for ${name}` });
const menuRow = (name: string) => page.getByRole("menuitem", { name });

test("the list counts what carries each tag, says whose name one is and marks the unused", async () => {
  await opened();
  await expect.element(page.getByText("10 tags, 2 label keys")).toBeVisible();
  await expect.poll(() => words("egypt")).toBe("egypt31");
  expect(words("cairo")).toBe("caironame of Cairo31");
  expect(words("winter")).toBe("winterunused00");
  expect(words("trip")).toBe("trip1 value51");
  expect(row("cairo")?.querySelector("[aria-label^='More for']")).toBeNull();
  expect(row("egypt")?.querySelector("[aria-label='More for egypt']")).not.toBeNull();
});

test("the headings sort, and a second click reverses; the filter counts what it shows", async () => {
  await opened();
  const names = () =>
    [...document.querySelectorAll("section[aria-label='Tags in the library'] [data-chip]")].map(
      (chip) => withoutGlyphs(chip.textContent),
    );
  await expect.poll(names).toContain("winter");
  expect(names().slice(0, 3)).toEqual(["archive", "cairo", "egypt"]);
  await userEvent.click(page.getByRole("button", { name: "Sort by Files" }).first());
  expect(names()[0]).toBe("pictures");
  await userEvent.click(page.getByRole("button", { name: "Sort by Files" }).first());
  expect(names().at(-1)).toBe("pictures");

  await userEvent.fill(page.getByRole("searchbox", { name: "Filter tags and label keys" }), "cai");
  await expect.element(page.getByText("2 of 14")).toBeVisible();
  expect(names()).toEqual(["cairo"]);
  expect(words("location")).toBe("location1 value31");
  await expect.element(page.getByTitle("Search location:cairo")).toBeVisible();

  await userEvent.fill(
    page.getByRole("searchbox", { name: "Filter tags and label keys" }),
    "zebra",
  );
  await expect.element(page.getByText("Nothing Matches “zebra”", { exact: true })).toBeVisible();
});

test("Rename Tag renames a tag everywhere, its line has Undo, and Undo puts it back", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  const field = page.getByRole("textbox", { name: "Rename egypt" });
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard("Nile  Valley{Enter}");
  await expect.poll(values).toContain("nile valley");
  await expect
    .element(page.getByText("Renamed the tag egypt to nile valley on 3 files and 1 folder."))
    .toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.poll(values).toContain("egypt");
  await expect.element(page.getByText("The tag nile valley is egypt again.")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Redo", exact: true }));
  await expect.poll(values).toContain("nile valley");
  await expect
    .element(page.getByText("Renamed the tag egypt to nile valley on 3 files and 1 folder."))
    .toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.poll(values).toContain("egypt");
  await userEvent.keyboard("{Control>}y{/Control}");
  await expect.poll(values).toContain("nile valley");
});

test("Enter on the line's Undo leaves the focus on its Redo", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("nile{Enter}");
  await expect.poll(values).toContain("nile");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect.element(undo).toBeVisible();
  (undo.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(values).toContain("egypt");
  await expect.element(page.getByRole("button", { name: "Redo", exact: true })).toHaveFocus();
});

test("a failed Undo or Redo here says why in the section, with the button to try again", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("nile{Enter}");
  await expect.poll(values).toContain("nile");
  const act = "Renamed the tag egypt to nile on 3 files and 1 folder";

  failUndo(true);
  try {
    await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
    await expect
      .element(page.getByText(`Could not undo “${act}”. The disk is full.`, { exact: true }))
      .toBeVisible();
  } finally {
    failUndo(false);
  }
  await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
  await expect
    .element(page.getByText("The tag nile is egypt again.", { exact: true }))
    .toBeVisible();

  failRedo(true);
  try {
    await userEvent.click(page.getByRole("button", { name: "Redo", exact: true }));
    await expect
      .element(page.getByText(`Could not redo “${act}”. The disk is full.`, { exact: true }))
      .toBeVisible();
  } finally {
    failRedo(false);
  }
  await userEvent.click(page.getByRole("button", { name: "Redo", exact: true }));
  await expect.element(page.getByText(`${act}.`, { exact: true })).toBeVisible();
  await expect.poll(values).toContain("nile");
});

test("Ctrl+Z in the section tries a failed undo again", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("nile{Enter}");
  await expect.poll(values).toContain("nile");
  const act = "Renamed the tag egypt to nile on 3 files and 1 folder";

  failUndo(true);
  try {
    more("nile").element().focus();
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect
      .element(page.getByText(`Could not undo “${act}”. The disk is full.`, { exact: true }))
      .toBeVisible();
  } finally {
    failUndo(false);
  }
  more("nile").element().focus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(values).toContain("egypt");
  await expect
    .element(page.getByText("The tag nile is egypt again.", { exact: true }))
    .toBeVisible();
});

test("Ctrl+Y in the section tries a failed redo again", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("nile{Enter}");
  await expect.poll(values).toContain("nile");
  const act = "Renamed the tag egypt to nile on 3 files and 1 folder";
  await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
  await expect.poll(values).toContain("egypt");

  failRedo(true);
  try {
    more("egypt").element().focus();
    await userEvent.keyboard("{Control>}y{/Control}");
    await expect
      .element(page.getByText(`Could not redo “${act}”. The disk is full.`, { exact: true }))
      .toBeVisible();
  } finally {
    failRedo(false);
  }
  more("egypt").element().focus();
  await userEvent.keyboard("{Control>}y{/Control}");
  await expect.poll(values).toContain("nile");
  await expect.element(page.getByText(`${act}.`, { exact: true })).toBeVisible();
});

test("a rename that worked keeps its line when the list cannot be read again after it", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  let renamed = false;
  await recording(
    async () => {
      await userEvent.keyboard("nile{Enter}");
      await expect.poll(() => getNews()?.kind === "failed").toBe(true);
    },
    (cmd) => {
      if (cmd === "rename_tag") renamed = true;
      if (cmd === "list_tags" && renamed)
        return Promise.reject({ kind: "io", reason: { kind: "busy" } });
      return undefined;
    },
  );
  expect(getNews()).toEqual({
    kind: "failed",
    line: "Could not read the tags. The index is busy. Try again in a moment.",
  });
  await expect.poll(values).toContain("nile");
});

test("a rename that failed still says so when the list cannot be read again after it", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  const busy = { kind: "io", reason: { kind: "busy" } };
  const rereads: Promise<unknown>[] = [];
  await recording(
    async () => {
      await userEvent.keyboard("nile{Enter}");
      await expect.poll(() => rereads.length).toBe(1);
      await Promise.allSettled(rereads);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    (cmd) => {
      if (cmd === "rename_tag") return Promise.reject(busy);
      if (cmd !== "list_tags") return undefined;
      const reread = Promise.reject(busy);
      rereads.push(reread);
      return reread;
    },
  );
  expect(getNews()).toEqual({
    kind: "failed",
    line: "Could not rename egypt to nile. The index is busy. Try again in a moment.",
  });
});

test("renaming onto a tag that exists asks to merge on the row, and Escape puts the row back", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("{Control>}a{/Control}Travel{Enter}");
  const question = page.getByText(/travel is already a tag, on 5 files\. Merge egypt into it\?/);
  await expect.element(question).toBeVisible();
  await expect.element(page.getByText("Travel", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(question).not.toBeInTheDocument();
  await expect.element(more("egypt")).toHaveFocus();
  expect(await values()).toContain("egypt");

  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("{Control>}a{/Control}travel{Enter}");
  await userEvent.click(page.getByRole("button", { name: "Merge Tags" }));
  await expect.poll(values).not.toContain("egypt");
  await expect
    .element(page.getByText("Merged the tag egypt into travel on 3 files and 1 folder."))
    .toBeVisible();
});

test("Merge Into… offers the library's tags, the row's own left out, and asks before it merges", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Merge Into…"));
  await userEvent.keyboard("tr");
  const offers = page.getByRole("listbox");
  await expect.element(offers).toBeVisible();
  expect(withoutGlyphs(offers.element().textContent)).toBe("travelon 5 filestripson 5 files");
  await userEvent.click(page.getByRole("option", { name: /trips/ }));
  await expect.element(page.getByText(/trips is already a tag/)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Merge Tags" }));
  await expect.poll(values).not.toContain("egypt");
});

test("Delete asks with its count first; an unused tag goes without asking", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Delete Tag"));
  await expect
    .element(page.getByText("Delete egypt? It comes off 1 folder and the 3 files that carry it."))
    .toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  expect(await values()).toContain("egypt");
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Delete Tag"));
  await userEvent.click(page.getByRole("button", { name: "Delete Tag" }));
  await expect.poll(values).not.toContain("egypt");

  await userEvent.click(more("winter"));
  await userEvent.click(menuRow("Delete Tag"));
  await expect.poll(values).not.toContain("winter");
  await expect.element(page.getByText("Deleted the tag winter.", { exact: true })).toBeVisible();
});

test("from the keyboard F2 renames and Delete asks, and Ctrl+Z in the section takes the act back", async () => {
  await opened();
  await expect.element(more("egypt")).toBeVisible();
  more("egypt").element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menu")).toBeVisible();
  expect(rowKeys(page.getByRole("menu").element())).toEqual({
    "Rename Tag": "F2",
    "Delete Tag": "Delete",
  });
  await userEvent.keyboard("{Escape}");
  await expect.element(more("egypt")).toHaveFocus();
  await userEvent.keyboard("{F2}");
  await expect.element(page.getByRole("textbox", { name: "Rename egypt" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(more("egypt")).toHaveFocus();
  expect(document.querySelector("dialog[open]")).not.toBeNull();

  await userEvent.keyboard("{Delete}");
  await userEvent.click(page.getByRole("button", { name: "Delete Tag" }));
  await expect.poll(values).not.toContain("egypt");
  await userEvent.fill(page.getByRole("searchbox", { name: "Filter tags and label keys" }), "e");
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(await values()).not.toContain("egypt");
  await userEvent.fill(page.getByRole("searchbox", { name: "Filter tags and label keys" }), "");
  (
    document.querySelector("section[aria-label='Tags in the library'] [data-chip]") as HTMLElement
  ).focus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(values).toContain("egypt");
  await expect
    .element(page.getByText("The tag egypt is back on 3 files and 1 folder."))
    .toBeVisible();
});

test("a rename is named for what its row holds, with no ellipsis, since it opens nothing", async () => {
  await opened();
  await userEvent.click(page.getByRole("button", { name: "Show the values of location" }));
  for (const [row, choice, gone] of [
    ["egypt", "Rename Tag", "Delete Tag"],
    ["location", "Rename Label Key", "Delete Label Key"],
    ["location: cairo", "Rename Value", "Delete Value"],
  ] as const) {
    await userEvent.click(page.getByRole("button", { name: `More for ${row}`, exact: true }));
    await expect.element(menuRow("Merge Into…")).toBeVisible();
    expect(rowKeys(page.getByRole("menu").element())).toEqual({ [choice]: "F2", [gone]: "Delete" });
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  }
});

test("a click on a chip closes Settings and searches for it", async () => {
  openSettings({ section: "tags" });
  await opened();
  await userEvent.click(page.getByTitle("Search trip:*"));
  await expect.poll(() => getSettingsRequest()).toBeNull();
  const place = getPlace();
  expect(place?.kind === "search" ? place.query : null).toBe("trip:*");
});

test("a key merged where a branch would hold it twice is refused in the band's words", async () => {
  await opened();
  await userEvent.click(more("trip"));
  await userEvent.click(menuRow("Rename Label Key"));
  await userEvent.keyboard("{Control>}a{/Control}location");
  await expect
    .element(page.getByText("Trips has a trip, and Cairo, inside Trips, already has a location."))
    .toBeVisible();
  await userEvent.keyboard("{Enter}");
  expect((await listTags()).keys.map((key) => key.key)).toEqual(["location", "trip"]);

  await userEvent.keyboard("{Control>}a{/Control}journey{Enter}");
  await expect
    .poll(async () => (await listTags()).keys.map((key) => key.key))
    .toEqual(["journey", "location"]);
  await expect
    .element(page.getByText("Renamed the label key trip to journey on 5 files and 1 folder."))
    .toBeVisible();
});

test("Merge Into… leaves out a key it cannot merge into, and Enter on it says why", async () => {
  await opened();
  await userEvent.click(more("trip"));
  await userEvent.click(menuRow("Merge Into…"));
  await userEvent.keyboard("loc");
  await expect.element(page.getByRole("option", { name: /location/ })).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(page.getByText("Trips has a trip, and Cairo, inside Trips, already has a location."))
    .toBeVisible();
  expect(document.body.textContent).not.toContain("location is already a label key");
  expect((await listTags()).keys.map((key) => key.key)).toEqual(["location", "trip"]);
});

test("Enter on a word a merge field offers nothing for says so", async () => {
  await opened();
  await userEvent.click(more("trip"));
  await userEvent.click(menuRow("Merge Into…"));
  await userEvent.keyboard("zz{Enter}");
  await expect.element(page.getByText("No label key begins with zz.")).toBeVisible();
  await userEvent.keyboard("{Escape}");

  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Merge Into…"));
  await userEvent.keyboard("zz{Enter}");
  await expect.element(page.getByText("No tag begins with zz.")).toBeVisible();
  await userEvent.keyboard("{Backspace}");
  await expect.element(page.getByText("No tag begins with zz.")).not.toBeInTheDocument();
});

test("a value's Merge Into… offers only its key's other values, and the merge asks first", async () => {
  await setFolderLabel(5, "location", "lisbon");
  try {
    await opened();
    await userEvent.click(page.getByRole("button", { name: "Show the values of location" }));
    await userEvent.click(more("location: lisbon"));
    await userEvent.click(menuRow("Merge Into…"));
    const offers = page.getByRole("listbox");
    await expect.element(offers).toBeVisible();
    expect(withoutGlyphs(offers.element().textContent)).toBe("cairoon 1 folder");
    await userEvent.keyboard("{Enter}");
    await expect
      .element(page.getByText(/location: cairo is already a value, on 1 folder/))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Merge Values" }));
    await expect
      .poll(async () => (await listTags()).keys[0]?.values.map((value) => value.value))
      .toEqual(["cairo"]);
  } finally {
    while (await undoLast()) {}
    const lisbon = (await listTags()).keys[0]?.values.find((value) => value.value === "lisbon");
    if (lisbon) await removeFolderTag(5, lisbon.tagId);
  }
});

test("a value's Merge Into… offers the values on most folders first, then by name", async () => {
  const given: [number, string][] = [
    [5, "lisbon"],
    [2, "lisbon"],
    [7, "porto"],
    [2, "évora"],
  ];
  for (const [folder, value] of given.slice(0, 3)) await setFolderLabel(folder, "location", value);
  const offered = async (value: string) => {
    await userEvent.click(more(`location: ${value}`));
    await userEvent.click(menuRow("Merge Into…"));
    const offers = page.getByRole("listbox");
    await expect.element(offers).toBeVisible();
    const said = withoutGlyphs(offers.element().textContent);
    await userEvent.keyboard("{Escape}");
    return said;
  };
  try {
    await opened();
    await userEvent.click(page.getByRole("button", { name: "Show the values of location" }));
    expect(await offered("porto")).toBe("lisbonon 2 folderscairoon 1 folder");
    // The list comes in code-point order, which puts é after every plain letter.
    await setFolderLabel(2, "location", "évora");
    await libraryChanged();
    await expect.element(more("location: évora")).toBeVisible();
    expect(await offered("cairo")).toBe("évoraon 1 folderlisbonon 1 folderportoon 1 folder");
  } finally {
    const location = (await listTags()).keys.find((key) => key.key === "location");
    for (const [folder, value] of given) {
      const tag = location?.values.find((one) => one.value === value);
      if (tag) await removeFolderTag(folder, tag.tagId);
    }
  }
});

test("a key clash reads in the band's words, whichever way it runs", () => {
  expect(clashLine({ kind: "both", folder: "Lisbon", deleted: false }, "season", "location")).toBe(
    "Lisbon already has a location.",
  );
  expect(clashLine({ kind: "both", folder: "Lisbon", deleted: true }, "season", "location")).toBe(
    "Lisbon, which was deleted, already has a location.",
  );
  expect(clashLine({ kind: "above", folder: "Family", above: "People" }, "place", "owner")).toBe(
    "Family has a place, and owner comes from People.",
  );
});

test("in a small window the counts keep their columns and a long name ends in an ellipsis", async () => {
  const long = "the long weekend at grandmother's house in alexandria";
  await addItemTag(1, long);
  try {
    await page.viewport(640, 480);
    await opened();
    await expect.poll(() => row(long)).not.toBeNull();
    await settled();
    const line = row(long) as HTMLElement;
    const chip = line.querySelector("[data-chip]") as HTMLElement;
    const [files, folders] = [...line.children].slice(1, 3) as HTMLElement[];
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    expect(files?.getBoundingClientRect().width).toBeCloseTo(3.25 * rem, 0);
    expect(folders?.getBoundingClientRect().width).toBeCloseTo(3.25 * rem, 0);
    expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(
      files?.getBoundingClientRect().left ?? 0,
    );
    const text = chip.querySelector(".truncate") as HTMLElement;
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    expect(chip.title).toBe(`Search tag:"${long}"`);
  } finally {
    const own = (await listTags()).tags.find((tag) => tag.value === long);
    if (own) await removeItemTag(1, own.tagId);
  }
});

test("a key merged into another asks first and each folder keeps its value; Delete Label Key asks with its count", async () => {
  await setFolderLabel(5, "season", "winter");
  try {
    await opened();
    await userEvent.click(more("season"));
    await userEvent.click(menuRow("Merge Into…"));
    await userEvent.keyboard("loc{Enter}");
    await expect
      .element(
        page.getByText(
          "location is already a label key, on 1 folder. Merge season into it? Its 1 folder keeps its value, as location: winter.",
        ),
      )
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Merge Keys" }));
    await expect
      .poll(async () => (await listTags()).keys.map((key) => key.key))
      .toEqual(["location", "trip"]);

    await userEvent.click(more("trip"));
    await userEvent.click(menuRow("Delete Label Key"));
    await expect
      .element(page.getByText("Delete trip? It comes off 1 folder and the 5 files under it."))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Delete Label Key" }));
    await expect
      .poll(async () => (await listTags()).keys.map((key) => key.key))
      .toEqual(["location"]);
  } finally {
    while (await undoLast()) {}
    const season = (await listTags()).keys.find((key) => key.key === "season")?.values[0];
    if (season) await removeFolderTag(5, season.tagId);
  }
});

const TAGS = "Tags in the library";
const LABELS = "Labels in the library";
const listed = (group: string) =>
  [...document.querySelectorAll(`section[aria-label='${group}'] [aria-haspopup='menu']`)].map(
    (button) => button.getAttribute("aria-label") ?? "",
  );
const filtering = () => page.getByRole("searchbox", { name: "Filter tags and label keys" });
const section = () => document.querySelector("section[aria-label='Tags'] > div");
const deleteUnused = async (name: string) => {
  await userEvent.click(more(name));
  await userEvent.click(menuRow("Delete Tag"));
  await expect.poll(values).not.toContain(name);
};

test("an unused tag deleted last in its list hands the focus to the one before", async () => {
  await opened();
  await expect.element(more("winter")).toBeVisible();
  expect(listed(TAGS).slice(-2)).toEqual(["More for travel", "More for winter"]);
  await deleteUnused("winter");
  await expect.element(more("travel")).toHaveFocus();
});

test("an unused tag deleted above other rows hands the focus to the next", async () => {
  await opened();
  await userEvent.click(page.getByRole("button", { name: "Sort by Tag" }));
  expect(listed(TAGS).slice(0, 2)).toEqual(["More for winter", "More for travel"]);
  await deleteUnused("winter");
  await expect.element(more("travel")).toHaveFocus();
});

test("the only row shown leaves the focus on the section", async () => {
  await opened();
  await userEvent.fill(filtering(), "winter");
  await deleteUnused("winter");
  await expect.poll(() => document.activeElement).toBe(section());
});

test("the library's last term leaves the focus on the section, where Ctrl+Z still reaches", async () => {
  await opened();
  await expect.element(more("winter")).toBeVisible();
  let gone = false;
  await recording(
    async () => {
      await deleteUnused("winter");
      await expect.element(page.getByText("No Tags Yet")).toBeVisible();
      await expect.poll(() => document.activeElement).toBe(section());
    },
    (cmd) => {
      if (cmd === "delete_tag") gone = true;
      return cmd === "list_tags" && gone ? { tags: [], keys: [] } : undefined;
    },
  );
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(values).toContain("winter");
});

test("a delete that asks first hands the focus to the next row", async () => {
  await opened();
  await expect.element(more("egypt")).toBeVisible();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Delete Tag"));
  await userEvent.click(page.getByRole("button", { name: "Delete Tag" }));
  await expect.poll(values).not.toContain("egypt");
  await expect.element(more("travel")).toHaveFocus();
});

test("a merge that takes the row away hands the focus to the next row", async () => {
  await opened();
  await expect.element(more("egypt")).toBeVisible();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("{Control>}a{/Control}travel{Enter}");
  await userEvent.click(page.getByRole("button", { name: "Merge Tags" }));
  await expect.poll(values).not.toContain("egypt");
  await expect.element(more("travel")).toHaveFocus();
});

test("a value that goes, and its key with it, hands the focus to the next key", async () => {
  await opened();
  await userEvent.click(page.getByRole("button", { name: "Show the values of location" }));
  await userEvent.click(more("location: cairo"));
  await userEvent.click(menuRow("Delete Value"));
  await userEvent.click(page.getByRole("button", { name: "Delete Value" }));
  await expect.element(more("location")).not.toBeInTheDocument();
  await expect.element(more("trip")).toHaveFocus();
});

test("a key that goes with its values hands the focus to the key before", async () => {
  await opened();
  await userEvent.click(page.getByRole("button", { name: "Show the values of trip" }));
  expect(listed(LABELS).at(-1)).toBe("More for trip: egypt 2024");
  await userEvent.click(more("trip"));
  await userEvent.click(menuRow("Delete Label Key"));
  await userEvent.click(page.getByRole("button", { name: "Delete Label Key" }));
  await expect.element(more("trip")).not.toBeInTheDocument();
  await expect.element(more("location")).toHaveFocus();
});

test("a delete that fails leaves the focus on its own row", async () => {
  await opened();
  await recording(
    async () => {
      await userEvent.click(more("winter"));
      await userEvent.click(menuRow("Delete Tag"));
      await expect.poll(() => getNews()?.kind).toBe("failed");
      await expect.element(more("winter")).toHaveFocus();
    },
    (cmd) =>
      cmd === "delete_tag" ? Promise.reject({ kind: "io", reason: { kind: "busy" } }) : undefined,
  );
});

test("a delete that fails after its question leaves the focus on its own row", async () => {
  await opened();
  await recording(
    async () => {
      await userEvent.click(more("egypt"));
      await userEvent.click(menuRow("Delete Tag"));
      await userEvent.click(page.getByRole("button", { name: "Delete Tag" }));
      await expect.poll(() => getNews()?.kind).toBe("failed");
      await expect.element(more("egypt")).toHaveFocus();
    },
    (cmd) =>
      cmd === "delete_tag" ? Promise.reject({ kind: "io", reason: { kind: "busy" } }) : undefined,
  );
});

test("undo puts an unused tag back after a rename or a merge", async () => {
  const idOf = async (name: string) =>
    (await listTags()).tags.find((tag) => tag.value === name)?.tagId as number;
  await renameTag(await idOf("winter"), "snow");
  await undoLast();
  expect(await values()).toContain("winter");
  expect(await values()).not.toContain("snow");

  await mergeTags(await idOf("winter"), await idOf("egypt"));
  await undoLast();
  expect(await values()).toContain("winter");
});

const answer = () => page.getByRole("button", { name: "Delete Tag" });
/** Runs `work`, whose act is `cmd`, until every read of the list after it has been drawn. */
const rereadAfter = async (act: string, work: () => Promise<void>) => {
  const mock = theMock();
  const reads: Promise<unknown>[] = [];
  let acted = false;
  await recording(
    async () => {
      await work();
      await expect.poll(() => reads.length).toBe(2);
      await Promise.all(reads);
      await new Promise((resolve) => setTimeout(resolve, 50));
    },
    (cmd, args) => {
      if (cmd === act) acted = true;
      if (cmd !== "list_tags" || !acted) return undefined;
      const read = mock(cmd, args);
      reads.push(read);
      return read;
    },
  );
};
/** A held key's next keydown, where the focus is; false when its press was refused. */
const repeated = (key: string) =>
  document.activeElement?.dispatchEvent(
    new KeyboardEvent("keydown", { key, repeat: true, bubbles: true, cancelable: true }),
  );
const withSpares = async (work: () => Promise<void>) => {
  UNUSED.add("spring").add("summer");
  try {
    await work();
  } finally {
    while (await undoLast()) {}
    UNUSED.delete("spring");
    UNUSED.delete("summer");
  }
};

test("a held Delete deletes one unused tag and no more", async () => {
  await withSpares(async () => {
    await opened();
    await expect.element(more("spring")).toBeVisible();
    (more("spring").element() as HTMLElement).focus();
    await userEvent.keyboard("{Delete}");
    await expect.element(more("summer")).toHaveFocus();
    repeated("Delete");
    repeated("Delete");
    expect(await values()).toContain("summer");
  });
});

test("Enter held on an answer button does not press the row the focus goes to", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Delete Tag"));
  (answer().element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(more("travel")).toHaveFocus();
  expect(repeated("Enter")).toBe(false);
});

test("Enter held on a menu item does not press the row the focus goes to", async () => {
  await opened();
  await userEvent.click(more("winter"));
  (menuRow("Delete Tag").element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(more("travel")).toHaveFocus();
  expect(repeated("Enter")).toBe(false);
});

test("a held Enter on a row's ⋯ opens its menu and chooses nothing", async () => {
  await opened();
  await expect.element(more("egypt")).toBeVisible();
  (more("egypt").element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter>3/}");
  await expect.element(page.getByRole("menu")).toBeVisible();
  await expect.element(page.getByRole("textbox", { name: "Rename egypt" })).not.toBeInTheDocument();
});

for (const held of ["delete_tag", "list_tags"]) {
  for (const [name, asks] of [
    ["winter", false],
    ["egypt", true],
  ] as const) {
    test(`a field moved to while ${held} is out keeps the focus, deleting ${name}`, async () => {
      await opened();
      await expect.element(more(name)).toBeVisible();
      const mock = theMock();
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let deleting = false;
      let waiting = false;
      await recording(
        async () => {
          await userEvent.click(more(name));
          await userEvent.click(menuRow("Delete Tag"));
          if (asks) await userEvent.click(answer());
          await expect.poll(() => waiting).toBe(true);
          await userEvent.click(filtering());
          release();
          await expect.element(more(name)).not.toBeInTheDocument();
          await expect.element(filtering()).toHaveFocus();
        },
        (cmd, args) => {
          if (cmd === "delete_tag") deleting = true;
          if (cmd !== held || !deleting) return undefined;
          waiting = true;
          return gate.then(() => mock(cmd, args));
        },
      );
    });
  }
}

test("with its own table emptied, a row hands the focus to the other table", async () => {
  await setFolderLabel(5, "winterkey", "x");
  try {
    await opened();
    await userEvent.fill(filtering(), "winter");
    await deleteUnused("winter");
    await expect.element(more("winterkey")).toHaveFocus();
  } finally {
    while (await undoLast()) {}
    const own = (await listTags()).keys.find((key) => key.key === "winterkey")?.values[0];
    if (own) await removeFolderTag(5, own.tagId);
  }
});

test("Ctrl+Y carrying a delete out again hands the focus on, so Ctrl+Z still reaches", async () => {
  await opened();
  await userEvent.click(more("winter"));
  await userEvent.click(menuRow("Delete Tag"));
  await expect.element(more("travel")).toHaveFocus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.element(more("winter")).toBeVisible();
  (more("winter").element() as HTMLElement).focus();
  await userEvent.keyboard("{Control>}y{/Control}");
  await expect.element(more("winter")).not.toBeInTheDocument();
  await expect.element(more("travel")).toHaveFocus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(values).toContain("winter");
});

test("Ctrl+Y carrying a merge out again hands the focus on", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  await userEvent.keyboard("{Control>}a{/Control}travel{Enter}");
  await userEvent.click(page.getByRole("button", { name: "Merge Tags" }));
  await expect.element(more("travel")).toHaveFocus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.element(more("egypt")).toBeVisible();
  (more("egypt").element() as HTMLElement).focus();
  await userEvent.keyboard("{Control>}y{/Control}");
  await expect.element(more("egypt")).not.toBeInTheDocument();
  await expect.element(more("travel")).toHaveFocus();
});

test("a row that stays, its uses taken again by Ctrl+Y, keeps the focus on its chip", async () => {
  await addItemTag(1, "cairo");
  try {
    await opened();
    await userEvent.click(more("cairo"));
    await userEvent.click(menuRow("Delete Tag"));
    await userEvent.click(answer());
    await expect.element(more("cairo")).not.toBeInTheDocument();
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect.element(more("cairo")).toBeVisible();
    const chip = row("cairo")?.querySelector("[data-chip]") as HTMLElement;
    chip.focus();
    await rereadAfter("redo_batch", () => userEvent.keyboard("{Control>}y{/Control}"));
    await expect.element(more("cairo")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(chip);
  } finally {
    while (await undoLast()) {}
    const cairo = (await listTags()).tags.find((tag) => tag.value === "cairo");
    if (cairo) await removeItemTag(1, cairo.tagId);
  }
});

for (const [choice, name] of [
  ["Rename Tag", "Rename egypt"],
  ["Merge Into…", "Merge egypt into"],
] as const) {
  test(`a click on the filter with ${choice} open keeps what is typed next`, async () => {
    await opened();
    await userEvent.click(more("egypt"));
    await userEvent.click(menuRow(choice));
    const field = page.getByRole("textbox", { name }).or(page.getByRole("combobox", { name }));
    await expect.element(field).toHaveFocus();
    await userEvent.click(filtering());
    await userEvent.keyboard("tra");
    await expect.element(field).not.toBeInTheDocument();
    await expect.element(filtering()).toHaveFocus();
    await expect.element(filtering()).toHaveValue("tra");
  });
}

test("a rename closed by leaving the window hands the focus back to its row", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Rename Tag"));
  const field = page.getByRole("textbox", { name: "Rename egypt" });
  await expect.element(field).toHaveFocus();
  // The window's own blur: the field hears it and stays the document's focus.
  field.element().dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await expect.element(field).not.toBeInTheDocument();
  await expect.element(more("egypt")).toHaveFocus();
});

test("Cancel on a question hands the focus back to its row", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Delete Tag"));
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await expect.element(more("egypt")).toHaveFocus();
});

const busy = { kind: "io", reason: { kind: "busy" } };

test("a delete whose list cannot be read again hands the focus to its row, still listed", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Delete Tag"));
  let deleted = false;
  await recording(
    async () => {
      await userEvent.click(answer());
      await expect.poll(() => getNews()?.kind).toBe("failed");
      await expect.element(more("egypt")).toHaveFocus();
    },
    (cmd) => {
      if (cmd === "delete_tag") deleted = true;
      return cmd === "list_tags" && deleted ? Promise.reject(busy) : undefined;
    },
  );
});

test("a delete that fails on a row already gone hands the focus to the next", async () => {
  await opened();
  await expect.element(more("winter")).toBeVisible();
  const { tags, keys } = await listTags();
  const without = { tags: tags.filter((tag) => tag.value !== "winter"), keys };
  let failing = false;
  await recording(
    async () => {
      await userEvent.click(more("winter"));
      await userEvent.click(menuRow("Delete Tag"));
      await expect.element(more("winter")).not.toBeInTheDocument();
      await expect.element(more("travel")).toHaveFocus();
    },
    (cmd) => {
      if (cmd === "delete_tag") failing = true;
      if (cmd === "delete_tag") return Promise.reject(busy);
      return cmd === "list_tags" && failing ? without : undefined;
    },
  );
});

test("Ctrl+Y that takes the focused heading away leaves the focus on the section", async () => {
  await opened();
  await userEvent.fill(filtering(), "winter");
  await deleteUnused("winter");
  await expect.poll(() => document.activeElement).toBe(section());
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.element(more("winter")).toBeVisible();
  (page.getByRole("button", { name: "Sort by Tag" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Control>}y{/Control}");
  await expect.element(more("winter")).not.toBeInTheDocument();
  await expect.poll(() => document.activeElement).toBe(section());
});

test("an older read of the list that ends last leaves the newer one's", async () => {
  const list = await listTags();
  const named = (value: string) => ({
    keys: [],
    tags: list.tags.filter((tag) => tag.value === "egypt").map((tag) => ({ ...tag, value })),
  });
  await holding("list_tags", async (held) => {
    await opened();
    await expect.poll(() => held.length).toBe(1);
    await libraryChanged();
    await libraryChanged();
    expect(held.length).toBe(3);
    const [older, failing, newer] = held as [Held, Held, Held];
    await newer.answer(named("newer"));
    await expect.element(more("newer")).toBeVisible();
    await older.answer(named("older"));
    await failing.fail();
    expect(row("older")).toBeNull();
    await expect.element(more("newer")).toBeVisible();
    expect(getNews(), "an overtaken read that fails says nothing").toBeNull();
  });
});

test("a newer read of the list that fails says so and leaves the older one's to show", async () => {
  const list = await listTags();
  await holding("list_tags", async (held) => {
    await opened();
    await expect.poll(() => held.length).toBe(1);
    await libraryChanged();
    await held[1]?.fail();
    expect(getNews()?.kind).toBe("failed");
    await held[0]?.answer(list);
    await expect.element(more("egypt")).toBeVisible();
  });
});

test("a delete whose own read is shown first keeps the focus on the next row and its line", async () => {
  await opened();
  await userEvent.click(more("winter"));
  const before = await listTags();
  const after = await without("tags", "winter");
  await holding("list_tags", async (held) => {
    await libraryChanged();
    await userEvent.click(menuRow("Delete Tag"));
    await expect.poll(() => held.length).toBe(3);
    const [older, told, own] = held as [Held, Held, Held];
    await own.answer(after);
    await expect.element(more("travel")).toHaveFocus();
    await older.answer(before);
    await told.fail();
    expect(row("winter")).toBeNull();
    await expect.element(more("travel")).toHaveFocus();
    expect(getNews()?.kind).toBe("done");
  });
});

test("a delete whose own read is overtaken still hands the focus to the next row", async () => {
  await opened();
  await userEvent.click(more("winter"));
  const before = await listTags();
  const after = await without("tags", "winter");
  await holding("list_tags", async (held) => {
    await userEvent.click(menuRow("Delete Tag"));
    await expect.poll(() => held.length).toBe(2);
    await libraryChanged();
    await held[2]?.answer(after);
    await expect.element(more("winter")).not.toBeInTheDocument();
    await held[1]?.answer(before);
    expect(row("winter")).toBeNull();
    await expect.element(more("travel")).toHaveFocus();
  });
});

const without = async (kind: "tags" | "keys" | "values", name: string) => {
  const { tags, keys } = await listTags();
  if (kind === "tags") return { keys, tags: tags.filter((tag) => tag.value !== name) };
  if (kind === "keys") return { tags, keys: keys.filter((key) => key.key !== name) };
  return {
    tags,
    keys: keys.map((key) => ({
      ...key,
      values: key.values.filter((value) => value.value !== name),
    })),
  };
};
/** The library read again as another act or a walk leaves it. */
const readAs = (list: Awaited<ReturnType<typeof without>>) =>
  recording(
    () => libraryChanged(),
    (cmd) => (cmd === "list_tags" ? list : undefined),
  );

test("a key picked to merge into, gone before its clashes are read, puts the row back", async () => {
  await setFolderLabel(5, "season", "winter");
  try {
    await opened();
    await userEvent.click(more("season"));
    await holding("label_key_clashes", async (held) => {
      await userEvent.click(menuRow("Merge Into…"));
      await userEvent.keyboard("loc{Enter}");
      await readAs(await without("keys", "location"));
      await expect.poll(() => row("location")).toBeNull();
      await held[0]?.answer([]);
    });
    await expect.element(more("season")).toHaveFocus();
    await userEvent.keyboard("{F2}");
    await expect.element(page.getByRole("textbox", { name: "Rename season" })).toHaveFocus();
  } finally {
    const season = (await listTags()).keys.find((key) => key.key === "season")?.values[0];
    if (season) await removeFolderTag(5, season.tagId);
  }
});

for (const [kind, name, into, renames] of [
  ["tags", "egypt", "travel", "Rename egypt"],
  ["keys", "season", "location", "Rename season"],
  ["values", "location: lisbon", "cairo", "Rename location: lisbon"],
] as const) {
  const asking = async () => {
    await opened();
    if (kind === "values")
      await userEvent.click(page.getByRole("button", { name: "Show the values of location" }));
    await userEvent.click(more(name));
    await userEvent.click(menuRow("Merge Into…"));
    await userEvent.keyboard(`${into}{Enter}`);
    await expect.element(page.getByRole("button", { name: "Cancel" })).toHaveFocus();
  };
  const [key, value] = kind === "values" ? ["location", "lisbon"] : ["season", "x"];

  test(`a merge question whose target goes puts the row back, for ${kind}`, async () => {
    await setFolderLabel(5, key, value);
    try {
      await asking();
      await readAs(await without(kind, into));
      await expect.element(page.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
      await expect.element(more(name)).toHaveFocus();
      await userEvent.keyboard("{F2}");
      await expect.element(page.getByRole("textbox", { name: renames })).toHaveFocus();
    } finally {
      const own = (await listTags()).keys
        .find((one) => one.key === key)
        ?.values.find((one) => one.value === value);
      if (own) await removeFolderTag(5, own.tagId);
    }
  });
}

test("a merge question whose target goes leaves the focus in a field moved to since", async () => {
  await opened();
  await userEvent.click(more("egypt"));
  await userEvent.click(menuRow("Merge Into…"));
  await userEvent.keyboard("travel{Enter}");
  await expect.element(page.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await userEvent.click(filtering());
  await readAs(await without("tags", "travel"));
  await expect.element(page.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  await expect.element(filtering()).toHaveFocus();
  (more("egypt").element() as HTMLElement).focus();
  await userEvent.keyboard("{F2}");
  await expect.element(page.getByRole("textbox", { name: "Rename egypt" })).toHaveFocus();
});

test("the line's Undo names Ctrl+Z only while the focus is in the section, where the key is heard", async () => {
  await opened();
  await expect.element(more("egypt")).toBeVisible();
  more("winter").element().focus();
  await userEvent.keyboard("{Delete}");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect.element(undo).toBeVisible();
  await expect.poll(() => document.activeElement?.closest("section")).not.toBeNull();
  await userEvent.hover(undo);
  await expect.element(undo).toHaveAttribute("title", "Undo · Ctrl+Z");

  await userEvent.unhover(undo);
  page.getByRole("button", { name: "Close Settings" }).element().focus();
  await userEvent.hover(undo);
  await expect.element(undo).toHaveAttribute("title", "Undo");
});
