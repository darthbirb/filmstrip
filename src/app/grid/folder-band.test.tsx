import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { failCommand } from "../../dev/mock";
import { settled } from "../../dev/places";
import { past } from "../../dev/room";
import { withoutGlyphs } from "../../dev/words";
import {
  createFolder,
  folderCoverChoices,
  folderDetail,
  listSources,
  moveFolder,
  removeFolderTag,
  setFolderCover,
  setFolderLabel,
  setFolderStatus,
  undoLast,
} from "../../ipc/commands";
import { Breadcrumb } from "../navigation/Breadcrumb";
import { getNews, setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { getPlace, type Place, setPlace } from "../place";
import { EmptyPlace } from "./EmptyPlace";
import { FolderBand, FolderFacts } from "./FolderBand";
import { resetFolderDetail } from "./folder-detail";

// Against the dev mock: Pictures holds cover.jpg, People (empty) and Trips, which holds two files,
// the tag travel and the label trip:egypt 2024, and Cairo, which holds three, the tag egypt, the
// label location:cairo, a note, and the status Working. Archive is offline and knows Scans.

const PICTURES = { id: 1, title: "Pictures" };
const TRIPS = { id: 4, title: "Trips" };
const folderAt = (sourceId: number, ...path: { id: number; title: string }[]): Place => ({
  kind: "folder",
  sourceId,
  path,
});
const CAIRO = folderAt(1, PICTURES, TRIPS, { id: 6, title: "Cairo" });
const PEOPLE = folderAt(1, PICTURES, { id: 5, title: "People" });
const ARCHIVE = { id: 3, title: "Archive" };

beforeEach(async () => {
  resetIndex();
  resetFolderDetail();
  setPlace(null);
  await loadIndex();
  await setFolderStatus(6, "wip");
});

async function renderHeader(place: Place) {
  setPlace(place);
  await page.viewport(1200, 800);
  return render(
    <div style={{ width: 1000, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", height: 44, alignItems: "center" }}>
        <Breadcrumb />
      </div>
      <FolderBand />
    </div>,
  );
}

const details = (screen: Awaited<ReturnType<typeof render>>) =>
  screen.getByRole("button", { name: "Details" });

/** A row of the band: its caption, then its value's text. */
function row(container: HTMLElement, term: string) {
  const caption = [...container.querySelectorAll("dt")].find((dt) => dt.textContent === term);
  return caption?.nextElementSibling as HTMLElement | undefined;
}

const chipTexts = (value: HTMLElement | undefined) =>
  [...(value?.querySelectorAll("[data-chip]") ?? [])].map((chip) =>
    withoutGlyphs(chip.textContent),
  );

/** Takes a tag a test added back off Cairo, so the next test starts from the mock's own. */
async function untag(value: string) {
  const tag = (await folderDetail(6))?.tags.find((one) => one.value === value && !one.from);
  if (tag) await removeFolderTag(6, tag.tagId);
}

test("a folder's header says its files in words, and its chevron opens the band", async () => {
  const screen = await renderHeader(CAIRO);
  await expect.element(screen.getByText("3 files")).toBeVisible();
  await expect.element(details(screen)).toHaveAttribute("aria-expanded", "false");
  const path = screen.getByText("Path", { exact: true });
  await expect.element(path).not.toBeVisible();

  await details(screen).click();
  await expect.element(details(screen)).toHaveAttribute("aria-expanded", "true");
  await expect.element(path).toBeVisible();
  expect(withoutGlyphs(row(screen.container, "Path")?.textContent)).toBe("D:\\PicturesTripsCairo");

  setPlace(folderAt(1, PICTURES, TRIPS));
  await expect.element(screen.getByText("2 here, 5 in all")).toBeVisible();
  setPlace(PEOPLE);
  await expect.element(screen.getByText("0 files")).toBeVisible();
});

test("the band reads in the pane's rhythm: status, labels, then tags, its own name first", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  await expect.poll(() => row(screen.container, "Note")?.textContent).toMatch(/^Four mornings/);

  await expect.element(screen.getByRole("radio", { name: "Working" })).toBeChecked();
  expect(withoutGlyphs(row(screen.container, "Status")?.textContent)).toMatch(
    /Completeset (today|yesterday).?Favourite$/u,
  );
  expect(chipTexts(row(screen.container, "Labels"))).toEqual(["locationcairo", "tripegypt 2024"]);
  expect(chipTexts(row(screen.container, "Tags"))).toEqual([
    "cairo",
    "egypt",
    "pictures",
    "trips",
    "travel",
  ]);
  const titled = (title: string) => withoutGlyphs(screen.getByTitle(title).element().textContent);
  expect(titled("Folder Name · Rename to Change")).toBe("cairo");
  await expect
    .element(screen.getByTitle("Folder Name · Rename to Change", { exact: true }))
    .toHaveAttribute("aria-description", "Only renaming the folder changes it.");
  expect(titled("The name of Trips")).toBe("trips");
  await expect.element(screen.getByTitle("From Trips").first()).toBeVisible();
});

test("a key Cairo holds hides the same key from a folder it is moved into", async () => {
  const { folderId: egypt } = await createFolder(1, "Egypt");
  await setFolderLabel(egypt, "location", "egypt");
  await moveFolder(6, egypt);
  try {
    const screen = await renderHeader(
      folderAt(1, PICTURES, { id: egypt, title: "Egypt" }, { id: 6, title: "Cairo" }),
    );
    await details(screen).click();
    await expect.poll(() => chipTexts(row(screen.container, "Labels"))).toEqual(["locationcairo"]);
  } finally {
    await undoLast();
    await undoLast();
  }
});

test("a key a folder below holds is refused, naming it, and so is one from above", async () => {
  const screen = await renderHeader(folderAt(1, PICTURES, TRIPS));
  await details(screen).click();
  await screen.getByRole("button", { name: "Add Label…" }).click();
  const key = screen.getByRole("combobox", { name: "Key" });
  await userEvent.keyboard("Location");
  await expect
    .element(screen.getByText("Cairo, inside Trips, already has a location."))
    .toBeVisible();
  await expect.element(key).toHaveAttribute("aria-invalid", "true");
  await userEvent.keyboard("{Enter}");
  await expect.element(key).toHaveFocus();
  await expect(setFolderLabel(4, "location", "egypt")).rejects.toMatchObject({
    kind: "invalid",
  });

  const cairo = (await folderDetail(6))?.tags.find((one) => one.key === "location");
  if (cairo) await removeFolderTag(6, cairo.tagId);
  await setFolderLabel(4, "location", "egypt");
  try {
    setPlace(CAIRO);
    await expect.element(screen.getByText("3 files")).toBeVisible();
    await screen.getByRole("button", { name: "Add Label…" }).click();
    await userEvent.keyboard("location");
    await expect.element(screen.getByText("location comes from Trips.")).toBeVisible();
    await expect(setFolderLabel(6, "location", "cairo")).rejects.toMatchObject({
      kind: "invalid",
    });
  } finally {
    const trips = (await folderDetail(4))?.tags.find((one) => one.key === "location");
    if (trips) await removeFolderTag(4, trips.tagId);
    await setFolderLabel(6, "location", "cairo");
  }
});

/** Once what follows a new width by measuring itself has been drawn, and has slid into place. */
const measured = async () => {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await settled();
};

for (const rem of [16, 32]) {
  test(`the day a status was set never shares a line with Favourite alone at ${rem / 0.16}%`, async () => {
    const root = document.documentElement;
    root.style.fontSize = `${rem}px`;
    try {
      const detail = await folderDetail(6);
      const source = (await listSources()).find((one) => one.id === 1);
      if (!detail || !source) throw new Error("the mock has no Cairo");
      const set = { ...detail, statusSetAt: Date.UTC(2019, 8, 24, 12) / 1000 };
      const screen = await render(
        <div className="@container">
          <FolderFacts detail={set} source={source} />
        </div>,
      );
      await Promise.all([...document.fonts].map((face) => face.load()));
      const place = screen.container.firstElementChild as HTMLElement;
      const status = screen.container.querySelector("fieldset") as Element;
      const day = screen.getByText(/^set \d+ \w+ 2019$/).element();
      const star = screen.getByRole("button", { name: "Favourite" }).element();
      const box = (one: Element) => one.getBoundingClientRect();
      const beside = (one: Element, other: Element) =>
        box(one).top < box(other).bottom && box(other).top < box(one).bottom;
      const widths = Array.from({ length: 46 }, (_, at) => 11 + at / 2);
      const seen = new Set<string>();
      // Narrowing and widening again: what it does at a width never depends on the width before.
      for (const width of [...widths, ...widths.toReversed()]) {
        place.style.width = `${width}rem`;
        await measured();
        if (beside(day, star)) expect(beside(day, status), `${width}rem`).toBe(true);
        expect(past(day.closest("dd") as Element), `${width}rem`).toEqual([]);
        seen.add(`${width}rem, ${box(status).height > 3 * rem ? "stacked" : "in a row"}`);
      }
      expect(seen.size).toBe(widths.length);
      expect(beside(day, status)).toBe(false);
      place.style.width = "40rem";
      await measured();
      expect([beside(day, status), beside(star, status)]).toEqual([true, true]);
      expect(box(day).left).toBeGreaterThan(box(status).right);
      expect(box(star).left).toBeGreaterThan(box(day).right);
    } finally {
      root.style.fontSize = "";
    }
  });
}

test("a step of the band's path goes there, and the status is set from its group", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  // A segment is its label: the radio inside it is out of sight.
  await screen.getByText("Complete", { exact: true }).click();
  await expect.element(screen.getByRole("radio", { name: "Complete" })).toBeChecked();

  await screen.getByText("No Status", { exact: true }).click();
  await expect.element(screen.getByRole("radio", { name: "No Status" })).toBeChecked();
  expect(row(screen.container, "Status")?.textContent).not.toMatch(/set /);

  await screen.getByRole("button", { name: "Trips", exact: true }).last().click();
  expect(getPlace()).toEqual(folderAt(1, PICTURES, TRIPS));
});

test("Favourite in the band marks the folder as navigation's menu does", async () => {
  const screen = await renderHeader(PEOPLE);
  await details(screen).click();
  const star = screen.getByRole("button", { name: "Favourite", exact: true });
  await expect.element(star).toHaveAttribute("aria-pressed", "false");
  await star.click();
  await expect.element(star).toHaveAttribute("aria-pressed", "true");
  await expect.element(star).toHaveAttribute("title", "Remove Favourite");
  await star.click();
  await expect.element(star).toHaveAttribute("aria-pressed", "false");
});

test("an empty folder's band frames no picture and leaves out what it has none of", async () => {
  const screen = await renderHeader(PEOPLE);
  await details(screen).click();
  await expect
    .element(screen.getByTitle("Nothing in People to use as a cover"))
    .toBeInTheDocument();
  await expect.poll(() => chipTexts(row(screen.container, "Tags"))).toEqual(["people", "pictures"]);
  const said = (term: string) => withoutGlyphs(row(screen.container, term)?.textContent);
  expect(said("Labels")).toBe("Add Label…");
  expect(said("Note")).toBe("Add Note…");
});

test("a note is written in its row: Ctrl+Enter keeps it, Escape leaves it, emptied it goes", async () => {
  const screen = await renderHeader(PEOPLE);
  await details(screen).click();
  await screen.getByRole("button", { name: "Add Note…" }).click();
  const box = screen.getByRole("textbox", { name: "Note on People" });
  await expect.element(box).toHaveFocus();
  // Empty, it is three of its own lines tall inside its padding.
  const empty = getComputedStyle(box.element());
  const inner =
    box.element().getBoundingClientRect().height -
    Number.parseFloat(empty.paddingTop) -
    Number.parseFloat(empty.paddingBottom);
  expect(inner).toBe(3 * Number.parseFloat(empty.lineHeight));
  await userEvent.keyboard("Faces{Enter}and names{Control>}{Enter}{/Control}");
  const note = screen.getByRole("button", { name: "Change Note on People" });
  const said = () => withoutGlyphs(note.query()?.textContent);
  await expect.poll(said).toBe("Faces\nand names");

  // Escape leaves the note as it was; the caret had landed after what was written.
  await note.click();
  await expect.element(box).toHaveFocus();
  expect((box.element() as HTMLTextAreaElement).selectionStart).toBe("Faces\nand names".length);
  await userEvent.keyboard(" and more{Escape}");
  await expect.poll(said).toBe("Faces\nand names");

  // A click away keeps what was written.
  await note.click();
  await userEvent.keyboard(" kept");
  await screen.getByText("Path", { exact: true }).click();
  await expect.poll(said).toBe("Faces\nand names kept");

  // Emptied and saved, the note is gone.
  await note.click();
  await userEvent.clear(box);
  await screen.getByRole("button", { name: "Save" }).click();
  await expect.element(screen.getByRole("button", { name: "Add Note…" })).toBeVisible();
});

test("a note that could not be saved keeps what was written and says it is not saved", async () => {
  setNews(null);
  failCommand("set_folder_note", { kind: "permissionDenied" });
  try {
    const screen = await renderHeader(PEOPLE);
    await details(screen).click();
    await screen.getByRole("button", { name: "Add Note…" }).click();
    await userEvent.keyboard("Faces{Control>}{Enter}{/Control}");

    const box = screen.getByRole("textbox", { name: "Note on People" });
    await expect.element(box).toHaveValue("Faces");
    await expect.element(box).toHaveFocus();
    await expect.element(screen.getByText("Not saved. Windows refused access.")).toBeVisible();
    expect(getNews()).toEqual({
      kind: "failed",
      line: "The note on People was not saved. Windows refused access.",
    });

    failCommand("set_folder_note", null);
    await screen.getByRole("button", { name: "Save" }).click();
    const note = screen.getByRole("button", { name: "Change Note on People" });
    await expect.poll(() => withoutGlyphs(note.query()?.textContent)).toBe("Faces");

    await note.click();
    await userEvent.clear(box);
    await screen.getByRole("button", { name: "Save" }).click();
    await expect.element(screen.getByRole("button", { name: "Add Note…" })).toBeVisible();
  } finally {
    failCommand("set_folder_note", null);
  }
});

test("a label and a tag that would not come off are named as a removal at the foot", async () => {
  await setFolderLabel(6, "camera", "x100");
  const own = (await folderDetail(6))?.tags.find((tag) => tag.key === "camera");
  failCommand("remove_folder_tag", { kind: "busy" });
  try {
    const screen = await renderHeader(CAIRO);
    await details(screen).click();
    for (const said of ["camera: x100", "egypt"]) {
      setNews(null);
      const cross = screen.getByRole("button", { name: `Remove ${said}`, includeHidden: true });
      await userEvent.hover(cross.element().closest("[data-chip]") as Element);
      await cross.click();
      await expect.poll(getNews).toEqual({
        kind: "failed",
        line: `Could not remove ${said} from Cairo. The index is busy. Try again in a moment.`,
      });
    }
  } finally {
    failCommand("remove_folder_tag", null);
    if (own) await removeFolderTag(6, own.tagId);
  }
});

test("a tag that could not be added is typed in the field again, and the foot says why", async () => {
  setNews(null);
  failCommand("add_folder_tag", { kind: "busy" });
  try {
    const screen = await renderHeader(CAIRO);
    await details(screen).click();
    await screen.getByRole("button", { name: "Add Tag…" }).click();
    await userEvent.keyboard("felucca{Enter}");
    const field = screen.getByRole("combobox", { name: "Add Tag to Cairo" });
    await expect.element(field).toHaveValue("felucca");
    expect(getNews()).toEqual({
      kind: "failed",
      line: "Could not add felucca to Cairo. The index is busy. Try again in a moment.",
    });
    expect(chipTexts(row(screen.container, "Tags"))).not.toContain("felucca");
  } finally {
    failCommand("add_folder_tag", null);
  }
});

test("the pencil picks a cover from the branch, the first standing in until one is chosen", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  const pencil = screen.getByRole("button", { name: "Choose Cover · First Picture Now" });
  await expect
    .element(pencil)
    .toHaveAttribute("aria-description", "Until one is chosen, the first picture is the cover.");
  await pencil.click();
  const picker = screen.getByRole("listbox", { name: "Cover for Cairo" });
  await expect.element(picker).toBeVisible();
  expect(picker.getByRole("option").elements()).toHaveLength(3);
  const first = picker.getByRole("option", { name: "Picture 1 · First" });
  await expect.element(first).toHaveFocus();
  expect(screen.getByText("Clear Cover").elements()).toHaveLength(0);

  await userEvent.keyboard("{ArrowRight}{Enter}");
  await expect.poll(() => picker.query()).toBeNull();
  const change = screen.getByRole("button", { name: "Change Cover" });
  await expect.element(change).toHaveFocus();
  await expect.element(screen.getByText("Cover", { exact: true }).first()).toBeVisible();

  // Opened again, the chosen one has the keyboard, and down from the last row is Clear Cover.
  await change.click();
  await expect.element(picker.getByRole("option", { name: "Picture 2 · Cover" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => picker.query()).toBeNull();
  await change.click();
  await expect.element(picker.getByRole("option", { name: "Picture 2 · Cover" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(screen.getByRole("button", { name: /^Clear Cover/ })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(pencil).toBeVisible();
  expect(screen.getByText("Cover", { exact: true }).elements()).toHaveLength(0);
});

test("the band's Cover plate and the picker's plates are one plate, and the pencil stays lifted while its picker is open", async () => {
  const [, second] = await folderCoverChoices(6);
  await setFolderCover(6, second?.itemId ?? null);
  try {
    const screen = await renderHeader(CAIRO);
    await details(screen).click();
    const pencil = screen.getByRole("button", { name: "Change Cover" });
    await pencil.click();
    const picker = screen.getByRole("listbox", { name: "Cover for Cairo" });
    await expect.element(picker.getByRole("option", { name: "Picture 2 · Cover" })).toHaveFocus();

    const root = getComputedStyle(document.documentElement);
    const rem = Number.parseFloat(root.fontSize);
    const badge = Number.parseFloat(root.getPropertyValue("--spacing-badge")) * rem;
    const plates = [
      ...screen.getByText("Cover", { exact: true }).elements(),
      ...screen.getByText("First", { exact: true }).elements(),
    ];
    expect(plates).toHaveLength(3);
    await settled();
    for (const plate of plates) expect(plate.getBoundingClientRect().height).toBe(badge);
    expect(new Set(plates.map((plate) => getComputedStyle(plate).fontSize)).size).toBe(1);

    // Away from the pointer, so the lift is the open state's and not the hover's.
    await details(screen).hover();
    await expect.element(picker).toBeVisible();
    await settled();
    const look = () => {
      const { backgroundColor, transform, boxShadow } = getComputedStyle(pencil.element());
      return { backgroundColor, transform, boxShadow };
    };
    const open = look();
    const lift = root.getPropertyValue("--lift").trim().replace("px", "");
    expect(open.transform).toBe(`matrix(1, 0, 0, 1, -${lift}, -${lift})`);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => picker.query()).toBeNull();
    await screen.getByText("Path", { exact: true }).hover();
    await settled();
    const rest = look();
    expect(rest.transform).toBe("none");
    expect(rest.boxShadow).not.toBe(open.boxShadow);
    expect(rest.backgroundColor).not.toBe(open.backgroundColor);
  } finally {
    await setFolderCover(6, null);
  }
});

test("Add Tag… becomes a field that adds what is typed and stays open for the next", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  await screen.getByRole("button", { name: "Add Tag…" }).click();
  const field = screen.getByRole("combobox", { name: "Add Tag to Cairo" });
  await expect.element(field).toHaveFocus();

  await userEvent.keyboard("pe");
  await expect.element(screen.getByRole("option", { name: /^people/ })).toBeVisible();
  await userEvent.clear(field);
  await userEvent.keyboard("Felucca");
  await expect.element(screen.getByRole("option", { name: "New tag “felucca”" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => chipTexts(row(screen.container, "Tags")))
    .toEqual(["cairo", "egypt", "felucca", "pictures", "trips", "travel"]);
  await expect.element(field).toHaveFocus();
  await expect.element(field).toHaveValue("");

  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("button", { name: "Add Tag…" })).toBeVisible();
  await untag("felucca");
});

test("a folder's tag of several words is kept lowercase with one space between them", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  await screen.getByRole("button", { name: "Add Tag…" }).click();
  await userEvent.keyboard("New  York");
  await expect.element(screen.getByRole("option", { name: "New tag “new york”" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => chipTexts(row(screen.container, "Tags")))
    .toEqual(["cairo", "egypt", "new york", "pictures", "trips", "travel"]);
  expect((await folderDetail(6))?.tags).toContainEqual(
    expect.objectContaining({ value: "new york", from: null }),
  );
  await untag("new york");
});

test("a tag the folder already carries is refused where it is typed, saying whose it is", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  await screen.getByRole("button", { name: "Add Tag…" }).click();
  const field = screen.getByRole("combobox", { name: "Add Tag to Cairo" });
  const refusals = [
    ["egypt", "Cairo already has egypt."],
    ["Travel", "Cairo already has travel, from Trips."],
    ["trips", "Cairo already has trips, the name of Trips."],
    ["cairo", "cairo is this folder’s name."],
  ];
  for (const [typed, line] of refusals) {
    await userEvent.clear(field);
    await userEvent.type(field, typed ?? "");
    await expect.element(screen.getByText(line ?? "")).toBeVisible();
    await expect.element(field).toHaveAttribute("aria-invalid", "true");
  }
  // Enter does nothing until the text changes.
  await userEvent.keyboard("{Enter}");
  expect(chipTexts(row(screen.container, "Tags")).filter((text) => text === "cairo")).toHaveLength(
    1,
  );
});

test("a folder's own tag is taken off with the keyboard; its name and what it inherits are not", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  await screen.getByRole("button", { name: "Add Tag…" }).click();
  await userEvent.keyboard("dusk{Enter}");
  await expect.poll(() => chipTexts(row(screen.container, "Tags"))).toContain("dusk");
  const removable = () =>
    [...(row(screen.container, "Tags")?.querySelectorAll("button[data-removable]") ?? [])].map(
      (chip) => withoutGlyphs(chip.textContent),
    );
  expect(removable()).toEqual(["egypt", "dusk"]);

  // Backspace in the empty field reaches the last own tag, and Delete takes it off.
  await userEvent.keyboard("{Backspace}");
  await expect.element(screen.getByRole("button", { name: "dusk", exact: true })).toHaveFocus();
  await userEvent.keyboard("{Delete}");
  await expect.poll(() => chipTexts(row(screen.container, "Tags"))).not.toContain("dusk");
  await expect.element(screen.getByRole("button", { name: "pictures" })).toHaveFocus();
  await userEvent.keyboard("{Delete}");
  expect(chipTexts(row(screen.container, "Tags"))).toContain("pictures");
});

test("Add Label… asks for the key, then its value, and a key the folder has is refused", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  await screen.getByRole("button", { name: "Add Label…" }).click();
  const key = screen.getByRole("combobox", { name: "Key" });
  await expect.element(key).toHaveFocus();

  await userEvent.keyboard("Location");
  await expect
    .element(screen.getByText("Cairo already has a location. Click its value to change it."))
    .toBeVisible();
  await userEvent.keyboard("{Tab}");
  await expect.element(key).toHaveFocus();
  await userEvent.clear(key);
  await userEvent.keyboard("trip");
  await expect.element(screen.getByText("trip comes from Trips.")).toBeVisible();

  await userEvent.clear(key);
  await userEvent.keyboard("Season");
  await expect.element(screen.getByRole("option", { name: "New key “season”" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("combobox", { name: "Value" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("combobox", { name: "Value" })).toHaveFocus();
  await userEvent.keyboard("Winter{Enter}");
  await expect
    .poll(() => chipTexts(row(screen.container, "Labels")))
    .toEqual(["locationcairo", "seasonwinter", "tripegypt 2024"]);
  await expect.element(screen.getByRole("button", { name: "Add Label…" })).toBeVisible();

  // Taken off with the keyboard from either half.
  (screen.getByRole("button", { name: "Change season: winter" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Delete}");
  await expect
    .poll(() => chipTexts(row(screen.container, "Labels")))
    .toEqual(["locationcairo", "tripegypt 2024"]);
});

test("a click on a label's own value changes it where it stands, and it cannot be emptied", async () => {
  const screen = await renderHeader(CAIRO);
  await details(screen).click();
  await screen.getByRole("button", { name: "Change location: cairo" }).click();
  const value = screen.getByRole("textbox", { name: "Value of location" });
  await expect.element(value).toHaveFocus();
  const field = value.element() as HTMLInputElement;
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, "cairo".length]);

  await userEvent.keyboard("{Backspace}{Enter}");
  await expect
    .element(screen.getByText("A label needs a value. Use × to remove it."))
    .toBeVisible();
  await userEvent.keyboard("Giza{Enter}");
  await expect
    .poll(() => chipTexts(row(screen.container, "Labels")))
    .toEqual(["locationgiza", "tripegypt 2024"]);

  await screen.getByRole("button", { name: "Change location: giza" }).click();
  await userEvent.keyboard("Luxor{Escape}");
  await expect
    .poll(() => chipTexts(row(screen.container, "Labels")))
    .toEqual(["locationgiza", "tripegypt 2024"]);
  await screen.getByRole("button", { name: "Change location: giza" }).click();
  await userEvent.keyboard("cairo{Enter}");
  await expect
    .poll(() => chipTexts(row(screen.container, "Labels")))
    .toEqual(["locationcairo", "tripegypt 2024"]);
});

test("a folder with nothing in it, or a drive that is away, has no pencil", async () => {
  const screen = await renderHeader(PEOPLE);
  await details(screen).click();
  await expect.element(screen.getByTitle("Nothing in People to use as a cover")).toBeVisible();
  expect(screen.getByRole("button", { name: /Cover/ }).elements()).toHaveLength(0);

  setPlace(folderAt(3, ARCHIVE));
  await expect
    .element(screen.getByRole("img", { name: "No Cover · Drive Offline" }))
    .toHaveAttribute("aria-description", "Archive is offline. Its pictures are on the drive.");
  expect(screen.getByRole("button", { name: /Cover/ }).elements()).toHaveLength(0);
});

test("a source's own band has no steps back, its path is its folder, and nothing comes down", async () => {
  const screen = await renderHeader(folderAt(1, PICTURES));
  await expect.element(screen.getByText("1 here, 6 in all")).toBeVisible();
  expect(
    screen.getByRole("navigation", { name: "Location" }).getByRole("button").elements(),
  ).toEqual([]);
  await details(screen).click();
  await expect.poll(() => row(screen.container, "Path")?.textContent).toBe("D:\\Pictures");
  expect(chipTexts(row(screen.container, "Tags"))).toEqual(["pictures"]);
  await expect
    .element(screen.getByTitle("Source Name · Rename to Change", { exact: true }))
    .toHaveAttribute(
      "aria-description",
      "Only renaming the source, in Settings or on its row, changes it.",
    );
});

test("an offline source says so in place of its counts, and its band says when it was read", async () => {
  const screen = await renderHeader(folderAt(3, ARCHIVE));
  await expect.element(screen.getByText("offline", { exact: true })).toBeVisible();
  expect(screen.getByText(/ here, /).elements()).toHaveLength(0);
  await details(screen).click();
  await expect
    .element(screen.getByRole("img", { name: "No Cover · Drive Offline" }))
    .toHaveAttribute("aria-description", "Archive is offline. Its pictures are on the drive.");
  expect(row(screen.container, "Path")?.textContent).toMatch(/^E:\\Archivelast indexed 4 Mar\b/);

  setPlace(folderAt(3, ARCHIVE, { id: 7, title: "Scans" }));
  await expect
    .element(screen.getByRole("img", { name: "No Cover · Drive Offline" }))
    .toHaveAttribute("aria-description", "Scans is on Archive, which is offline.");
  await expect
    .poll(() => row(screen.container, "Path")?.textContent)
    .toMatch(/^E:\\Archive\\Scanslast indexed/);
});

test("a folder below an offline source counts what it held when last indexed", async () => {
  const screen = await render(
    <EmptyPlace place={folderAt(3, ARCHIVE, { id: 7, title: "Scans" })} />,
  );
  await expect.element(screen.getByText("0 files in Scans when last indexed.")).toBeVisible();
});

test("the Sorting Box and the Trash keep a plain header with nothing to open", async () => {
  const screen = await renderHeader({ kind: "sorting" });
  await expect.element(screen.getByText("3 waiting")).toBeVisible();
  expect(screen.getByRole("button", { name: "Details" }).elements()).toHaveLength(0);

  setPlace({ kind: "trash" });
  await expect.element(screen.getByText("Trash", { exact: true })).toBeVisible();
  expect(screen.getByRole("button", { name: "Details" }).elements()).toHaveLength(0);
});
