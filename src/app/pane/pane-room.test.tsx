import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { LEAST } from "../../dev/least";
import { clip, serveFiles } from "../../dev/media";
import { settled } from "../../dev/places";
import { recording } from "../../dev/recording";
import { overlapping } from "../../dev/room";
import type { EffectiveTag } from "../../ipc/bindings/EffectiveTag";
import type { FolderDetail } from "../../ipc/bindings/FolderDetail";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import {
  folderChildren,
  folderDetail,
  folderItems,
  itemDetail,
  itemTags,
  listSources,
} from "../../ipc/commands";
import { App } from "../App";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { showFolderInPane, showInPane } from "./pane-store";

// The pane in the real window at its least, and holding what is widest. DECISIONS.md "The window".

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};
const LONG = "a-name-that-goes-on-and-on-and-on-and-on-and-on-and-on-and-on";

let felucca: ItemDetail;
let tags: EffectiveTag[];
let folder: FolderDetail;
let cairo: FolderNode;
let sources: SourceSummary[];
let film = "";
beforeAll(async () => {
  const row = (await folderItems(6)).find((one) => one.diskName === "felucca.mp4");
  felucca = (await itemDetail(row?.id ?? -1)) as ItemDetail;
  tags = await itemTags(felucca.id);
  folder = (await folderDetail(6)) as FolderDetail;
  sources = await listSources();
  cairo = (await folderChildren(4))[0] as FolderNode;
  film = await clip(160, 90, 300);
});

const root = document.documentElement;
let undoServe = () => {};
beforeEach(async () => {
  resetIndex();
  await loadIndex();
  undoServe = serveFiles({ "felucca.mp4": film });
});
afterEach(() => {
  undoServe();
  showInPane(null);
  root.style.fontSize = "";
  updatePreferences({ details: undefined, hidden: undefined });
});

type Asked = {
  size?: number;
  details?: boolean;
  item?: Partial<ItemDetail>;
  tags?: EffectiveTag[];
};

/** The app with the film in its pane, while `look` looks at it. */
async function inWindow(
  [width, height]: [number, number],
  { size = 16, details = false, item = {}, tags: carried = tags }: Asked,
  look: () => Promise<void>,
) {
  await page.viewport(width, height);
  await recording(
    async () => {
      updatePreferences({ details, hidden: { nav: true, pane: false } });
      setPlace(CAIRO);
      await render(<App />);
      showInPane(felucca.id, CAIRO);
      // After the preferences, which set the root's size themselves.
      root.style.fontSize = `${size}px`;
      await expect.element(page.getByRole("toolbar", { name: "Playback" })).toBeVisible();
      await settled();
      await look();
    },
    (cmd) => {
      if (cmd === "item_detail") return { ...felucca, ...item };
      return cmd === "item_tags" ? carried : undefined;
    },
  );
}

const box = (element: Element) => element.getBoundingClientRect();
const pane = () => page.getByRole("complementary", { name: "Pane" }).element();
const plate = () => page.getByRole("toolbar", { name: "Playback" }).element();

/** What can be pressed in the pane, outside its details, that some edge of the pane cuts. */
function cut() {
  const edge = box(pane());
  return [...pane().querySelectorAll("button, [role=slider], [role=toolbar]")]
    .filter((one) => !one.closest("[inert], [popover], [role=listbox], #pane-details"))
    .filter((one) => {
      const { left, right, top, bottom, width } = box(one);
      return (
        width > 0 &&
        (left < edge.left - 0.5 ||
          right > edge.right + 0.5 ||
          top < edge.top - 0.5 ||
          bottom > edge.bottom + 0.5)
      );
    })
    .map((one) => one.getAttribute("aria-label") ?? one.textContent);
}

/** How far the pane scrolls, less the row of readings under it, which only a dev build has. */
function scrolls() {
  const row = page.getByTestId("display-readout").element().closest("footer") as Element;
  const over = [...pane().querySelectorAll("*")]
    .filter((one) => !one.closest("[role=listbox], #pane-details"))
    .filter((one) => /auto|scroll/.test(getComputedStyle(one).overflowY))
    .map((one) => one.scrollHeight - one.clientHeight);
  expect(over.length).toBeGreaterThan(0);
  return Math.max(0, Math.max(...over) - box(row).height);
}

for (const [size, details] of [
  [16, false],
  [16, true],
  [24, false],
  [24, true],
  [32, false],
] as const) {
  test(`in the least window at ${size / 0.16}%, details ${details ? "open" : "shut"}, the pane holds everything unscrolled`, async () => {
    const item = { width: 1080, height: 1920, durationMs: 45_296_000, sizeBytes: 999_900_000 };
    await inWindow([640, 480], { size, details, item }, async () => {
      expect(box(pane()).left).toBeGreaterThanOrEqual(0);
      expect(scrolls()).toBe(0);
      if (!details) expect(cut()).toEqual([]);
    });
  });
}

for (const [width, height, size] of LEAST) {
  for (const details of [false, true]) {
    test(`in ${width} by ${height} at ${size / 0.16}%, details ${details ? "open" : "shut"}, all the pane holds can be reached`, async () => {
      const item = { width: 1080, height: 1920, durationMs: 45_296_000, sizeBytes: 999_900_000 };
      await inWindow([width, height], { size, details, item }, async () => {
        if (size === 16) expect(scrolls()).toBe(0);
        expect(overlapping(pane())).toEqual([]);
        for (const one of pane().querySelectorAll("button, [role=slider]")) {
          if (one.closest("[inert], [popover], [role=listbox]") || !box(one).width) continue;
          one.scrollIntoView({ block: "nearest" });
          const { top, bottom } = box(one);
          expect(top, one.outerHTML).toBeGreaterThanOrEqual(box(pane()).top - 0.5);
          expect(bottom, one.outerHTML).toBeLessThanOrEqual(box(pane()).bottom + 0.5);
        }
      });
    });
  }
}

test("open details give way before the rows under them do", async () => {
  await inWindow([640, 480], { details: true }, async () => {
    const details = page.getByRole("region", { name: "Details" }).element();
    expect(box(details).height).toBeGreaterThanOrEqual(79);
    expect(details.scrollHeight).toBeGreaterThan(details.clientHeight);
    expect(cut()).toEqual([]);
  });
});

/** 84 characters, as a folder or a file may be called. */
const NAME = "a name that goes on ".repeat(5).slice(0, 84);

const MANY = 40;

/**
 * Counts how often a panel folds, as it happens: one that never stops leaves the page no moment to
 * look at it or to end the test, so past many the labels that hold it open are let go.
 */
function countFolds() {
  let folds = 0;
  const { setAttribute } = Element.prototype;
  Element.prototype.setAttribute = function (name, value) {
    setAttribute.call(this, name, value);
    if (name !== "inert") return;
    folds += 1;
    if (folds < MANY) return;
    for (const label of document.querySelectorAll("[data-label]")) {
      label.removeAttribute("data-label");
    }
  };
  return () => {
    Element.prototype.setAttribute = setAttribute;
    return folds;
  };
}

/** The side panels' widths once they stand still. */
async function columns() {
  await expect.poll(() => document.getAnimations().length).toBe(0);
  for (let frame = 0; frame < 20; frame += 1) await new Promise(requestAnimationFrame);
  const nav = page.getByRole("navigation", { name: "Navigation" }).element();
  return { nav: box(nav).width, pane: box(pane()).width };
}

/** The side panels' widths with this name on a button in the grid, and on the pane's for a folder. */
async function called(name: string, shows: "folder" | "file") {
  resetIndex();
  await loadIndex();
  setPlace({
    kind: "folder",
    sourceId: 1,
    path: [
      { id: 1, title: name },
      { id: 4, title: name },
    ],
  });
  if (shows === "folder") showFolderInPane(6, 1);
  else showInPane(felucca.id, CAIRO);
  const folds = countFolds();
  const { unmount } = await render(<App />);
  try {
    const inGrid = page.getByRole("main").getByRole("button", { name, exact: true });
    await expect.element(inGrid.last()).toBeVisible();
    for (const one of inGrid.elements()) {
      const edge = box(one.closest("main") as Element);
      expect(box(one).left).toBeGreaterThanOrEqual(edge.left);
      expect(box(one).right).toBeLessThanOrEqual(edge.right);
    }
    if (shows === "folder") {
      const open = page.getByRole("button", { name: `Open ${name}` });
      await expect.element(open).toBeInTheDocument();
    }
    const stood = await columns();
    expect(folds()).toBeLessThan(MANY);
    return stood;
  } finally {
    folds();
    await unmount();
  }
}

for (const width of [1000, 1600]) {
  for (const nav of [true, false]) {
    test(`at ${width}px, navigation ${nav ? "shown" : "hidden"}, no name on a button holds a panel open`, async () => {
      await page.viewport(width, 800);
      updatePreferences({ details: true, hidden: { nav: !nav, pane: false } });
      let name = "";
      const rename = <T extends { title: string }>(one: T) => ({ ...one, title: name });
      const answers: Record<string, () => unknown> = {
        list_sources: () => sources.map(rename),
        folder_children: () => [rename(cairo)],
        folder_detail: () => ({ ...folder, path: folder.path.map(rename) }),
        folder_items: () => [],
        item_detail: () => ({ ...felucca, diskName: `${name}.mp4` }),
      };
      await recording(
        async () => {
          for (const shows of ["folder", "file"] as const) {
            name = "Cairo";
            const short = await called(name, shows);
            name = NAME;
            expect(await called(name, shows), shows).toEqual(short);
          }
        },
        (cmd) => answers[cmd]?.(),
      );
    });
  }
}

test("a long tag is cut short and never widens the pane, and a label's key keeps one line", async () => {
  const [first] = tags as [EffectiveTag];
  const long = [
    { ...first, tagId: 901, key: null, value: LONG },
    { ...first, tagId: 902, key: LONG, value: LONG },
  ];
  await inWindow([1000, 700], { details: true, tags: long }, async () => {
    const least = 16 * 21.125;
    expect(box(pane()).width).toBeCloseTo(least, 0);
    const chips = [...pane().querySelectorAll("[data-chip]")];
    expect(chips).toHaveLength(2);
    for (const chip of chips) {
      expect(box(chip).right).toBeLessThanOrEqual(box(pane()).right);
      for (const words of chip.querySelectorAll(".truncate")) {
        expect(box(words).height).toBeLessThanOrEqual(box(chip).height);
      }
    }
    await settled();
    expect(box(pane()).width).toBeCloseTo(least, 0);
  });
});

test("over a picture shorter than itself the plate stands across its middle, clear of the header", async () => {
  await inWindow([640, 480], { size: 32, item: { width: 9000, height: 700 } }, async () => {
    const picture = box(pane().querySelector("video") as Element);
    const drawn = box(plate());
    expect(picture.height).toBeLessThan(drawn.height);
    expect(drawn.top + drawn.height / 2).toBeCloseTo(picture.top + picture.height / 2, 0);
    expect(cut()).toEqual([]);
  });
});

test("on a clip narrower than the plate only play, the time and the track are left, inside the pane", async () => {
  const item = { width: 300, height: 9000, durationMs: 45_296_000 };
  await inWindow([1440, 860], { item }, async () => {
    expect(box(pane().querySelector("video") as Element).width).toBeLessThan(40);
    const shown = [...plate().querySelectorAll("button, [role=slider]")]
      .filter((one) => !one.closest("[inert]"))
      .map((one) => one.getAttribute("aria-label"));
    expect(shown).toEqual(["Play", "Seek"]);
    expect(cut()).toEqual([]);
  });
});

test("the volume rises whole over a clip too short to hold it", async () => {
  await inWindow([1440, 860], { item: { width: 9000, height: 700 } }, async () => {
    await userEvent.hover(page.getByRole("button", { name: "Mute" }));
    const column = page.getByRole("slider", { name: "Volume" });
    await expect.element(column).toBeVisible();
    const { left, right, top, bottom, width } = box(column.element());
    expect(bottom).toBeLessThan(box(plate()).top + 1);
    for (const y of [top + 4, bottom - 4]) {
      const under = document.elementFromPoint((left + right) / 2, y);
      expect(column.element().contains(under) || under?.contains(column.element())).toBe(true);
    }
    expect(width).toBeGreaterThan(0);
  });
});
