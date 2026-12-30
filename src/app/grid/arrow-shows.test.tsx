import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeAll, beforeEach, expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { type Invoke, theMock } from "../../dev/recording";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { SearchOutcome } from "../../ipc/bindings/SearchOutcome";
import { folderItems, itemDetail } from "../../ipc/commands";
import { App } from "../App";
import { Frame } from "../frame/Frame";
import { useFileKeys } from "../keys";
import { libraryChanged } from "../library";
import { loadIndex } from "../navigation/index-store";
import { moveOn } from "../pane/move-on";
import { Pane, PaneHeader } from "../pane/Pane";
import { PaneDetailProvider } from "../pane/pane-detail";
import {
  addToPane,
  getPaneFolder,
  getPaneItem,
  getPaneOrigin,
  getPaneSet,
  setPaneOpen,
  showFolderInPane,
  showInPane,
  whenShownInPane,
} from "../pane/pane-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { Grid } from "./Grid";
import type { LayoutMode } from "./layout";
import { clearChecked, getSelection } from "./selection";

// The grid's arrows with the pane beside it, as the frame joins the two. DECISIONS.md "The grid".

const folder = (id: number): Place => ({
  kind: "folder",
  sourceId: 1,
  path: [{ id, title: `Folder ${id}` }],
});
const HERE = folder(1);
const ELSEWHERE = folder(2);
const TRASH: Place = { kind: "trash" };
const SORTING: Place = { kind: "sorting" };
const FOUND: Place = { kind: "search", query: "frame", back: null };
/** Two frames whose length in the index makes them clips. */
const CLIPS = [4, 5];

let row: ItemRow;
let detail: ItemDetail;
let theirs: Invoke;
let rows: ItemRow[] = [];
/** Every command the app has sent, with what it asked for. */
let calls: [string, Record<string, unknown>][] = [];

const nameOf = (id: number) => `frame-${id}.${CLIPS.includes(id) ? "mp4" : "jpg"}`;
const SHAPES = [
  [1600, 900],
  [900, 1600],
  [1200, 1200],
  [2400, 800],
] as const;

function facts(id: number) {
  const [width, height] = SHAPES[id % SHAPES.length] ?? SHAPES[0];
  const clip = CLIPS.includes(id);
  return {
    id,
    diskName: nameOf(id),
    ext: clip ? "mp4" : "jpg",
    kind: clip ? ("video" as const) : ("image" as const),
    durationMs: clip ? 72_000 : null,
    width,
    height,
    thumb: null,
    scrub: null,
  };
}

beforeAll(async () => {
  theirs = theMock();
  await loadIndex();
  row = (await folderItems(6)).find((one) => one.kind === "image") as ItemRow;
  detail = (await itemDetail(row.id)) as ItemDetail;
});

beforeEach(async () => {
  rows = Array.from({ length: 60 }, (_, n) => ({ ...row, ...facts(n + 1) }));
  calls = [];
  const from = { folderId: 1, path: ["Pictures"], gone: false };
  const found = (): SearchOutcome => ({
    kind: "found",
    terms: [],
    folders: [],
    items: rows.map((one) => ({ ...one, at: from, trashedAt: null })),
  });
  mockIPC(
    (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      calls.push([cmd, args]);
      if (cmd === "folder_items") return args.folderId === 1 ? rows : rows.slice(20, 40);
      if (cmd === "sorting_items") return rows;
      if (cmd === "trash_listing") return rows.map((one) => ({ ...one, trashedAt: 1, from }));
      if (cmd === "search") return found();
      if (cmd === "item_detail") return { ...detail, ...facts(args.itemId as number) };
      if (cmd === "items_detail")
        return (args.itemIds as number[]).map((id) => ({ ...detail, ...facts(id) }));
      if (cmd === "item_tags" || cmd === "binless_items") return [];
      if (cmd === "trash_items") return null;
      return theirs(cmd, payload);
    },
    { shouldMockEvents: true },
  );
  updatePreferences({ widths: undefined, hidden: undefined });
  clearChecked();
  showInPane(null);
  setPlace(HERE);
  await page.viewport(1400, 800);
});

function Harness({ mode }: { mode: LayoutMode }) {
  useFileKeys();
  return (
    <PaneDetailProvider>
      <div className="flex h-dvh flex-col">
        <Frame
          grid={<Grid mode={mode} />}
          pane={<Pane />}
          paneHeader={<PaneHeader />}
          revealPane={whenShownInPane}
          onPaneOpen={setPaneOpen}
        />
      </div>
    </PaneDetailProvider>
  );
}

const tileAt = (id: number) =>
  document.querySelector<HTMLElement>(`[role=grid] [data-item="${id}"]`);
/** The file whose tile the keyboard is on. */
const ringed = () => {
  const item = (document.activeElement as HTMLElement | null)?.dataset.item;
  return item === undefined ? null : Number(item);
};
/** The file the pane has drawn. */
const heading = () => document.querySelector("aside h2")?.textContent ?? null;

/** The grid drawn in this place, with this file in the pane and the keyboard on its tile, or the first. */
async function renderAt(id: number | null, place: Place = HERE, mode: LayoutMode = "uniform") {
  setPlace(place);
  if (id !== null) showInPane(id, place);
  const screen = await render(<Harness mode={mode} />);
  const start = id ?? 1;
  await expect.poll(() => tileAt(start)).not.toBeNull();
  if (id !== null) await expect.poll(heading).toBe(nameOf(id));
  tileAt(start)?.focus();
  calls.length = 0;
  return screen;
}

/** The files the pane has read since the grid was drawn, in order. */
const read = () => calls.flatMap(([cmd, args]) => (cmd === "item_detail" ? [args.itemId] : []));

/**
 * What the pane, the tile it marks and the strip's frame said at every change of the page, each run
 * of the same said once.
 */
function watching() {
  const seen: { drawn: string | null; tile: string | null; frame: string | null }[] = [];
  const look = () => {
    const label = (selector: string) =>
      document.querySelector(selector)?.getAttribute("aria-label") ?? null;
    const now = {
      drawn: heading(),
      tile: label("[role=grid] [aria-current=true]"),
      frame: label("[aria-label=Filmstrip] [aria-selected=true]"),
    };
    if (JSON.stringify(now) !== JSON.stringify(seen.at(-1))) seen.push(now);
  };
  look();
  const observer = new MutationObserver(look);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  onTestFinished(() => observer.disconnect());
  return seen;
}

for (const mode of ["uniform", "justified"] as const) {
  test(`each key that moves the ring shows the tile it lands on, in ${mode}`, async () => {
    await renderAt(null, HERE, mode);
    for (const key of [
      "ArrowRight",
      "ArrowDown",
      "ArrowLeft",
      "ArrowUp",
      "PageDown",
      "PageUp",
      "End",
      "Home",
    ]) {
      const from = ringed();
      await userEvent.keyboard(`{${key}}`);
      expect(ringed(), key).not.toBeNull();
      expect(ringed(), key).not.toBe(from);
      expect(getPaneItem(), key).toBe(ringed());
      await expect.poll(heading, { message: key }).toBe(nameOf(ringed() ?? 0));
    }
  });
}

test("in the whole app an arrow in the grid shows the file in the pane", async () => {
  await render(<App />);
  await expect.poll(() => tileAt(1)).not.toBeNull();
  tileAt(1)?.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(getPaneItem()).toBe(2);
  await expect.poll(heading).toBe(nameOf(2));
});

for (const [where, place] of [
  ["a folder", HERE],
  ["a search", FOUND],
  ["the Trash", TRASH],
  ["the Sorting Box", SORTING],
] as const) {
  test(`in ${where} an arrow shows the file, the strip running through that place`, async () => {
    await renderAt(1, place);
    await userEvent.keyboard("{ArrowRight}");
    expect(getPaneItem()).toBe(2);
    expect(getPaneOrigin()).toEqual(place);
    await expect.poll(heading).toBe(nameOf(2));
  });
}

test("a key held loads only the file it settles on, and nothing changes in the pane until then", async () => {
  await renderAt(1);
  const seen = watching();
  await userEvent.keyboard("{ArrowRight>12}");
  expect(ringed()).toBe(13);
  // The first press is a press like any other; the rest are held.
  expect(getPaneItem()).toBe(2);
  await expect.poll(heading).toBe(nameOf(2));
  expect(read()).toEqual([2]);

  await userEvent.keyboard("{/ArrowRight}");
  expect(getPaneItem()).toBe(13);
  await expect.poll(heading).toBe(nameOf(13));
  expect(ringed()).toBe(13);
  expect(read()).toEqual([2, 13]);
  // The mark on the tile and the frame in the strip never stood on a file passed over, or apart.
  for (const { drawn, tile, frame } of seen) {
    expect([1, 2, 13].map(nameOf)).toContain(drawn);
    if (tile !== null && frame !== null) expect(tile).toBe(frame);
  }
  expect([...new Set(seen.map((one) => one.frame))]).toEqual([1, 2, 13].map(nameOf));
});

test("a key held past the last file settles on it", async () => {
  await renderAt(57);
  await userEvent.keyboard("{ArrowRight>9}{/ArrowRight}");
  expect(ringed()).toBe(60);
  expect(getPaneItem()).toBe(60);
  await expect.poll(heading).toBe(nameOf(60));
  expect(read()).toEqual([58, 60]);
});

test("another arrow pressed while one is held shows its own file, never the one passed over", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>5}{ArrowLeft>}");
  expect(ringed()).toBe(5);
  expect(getPaneItem()).toBe(5);
  await userEvent.keyboard("{/ArrowRight}{/ArrowLeft}");
  expect(getPaneItem()).toBe(5);
  await expect.poll(heading).toBe(nameOf(5));
  expect(read()).toEqual([2, 5]);
});

test("a window that loses the focus settles, since the key's release is never heard", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>6}");
  expect(getPaneItem()).toBe(2);
  window.dispatchEvent(new FocusEvent("blur"));
  expect(getPaneItem()).toBe(7);
});

test("Delete pressed while an arrow is held takes the ringed file, not the one the pane left on", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>6}{Delete}");
  await expect.poll(() => calls.find(([cmd]) => cmd === "trash_items")?.[1].itemIds).toEqual([7]);
  expect(getPaneItem()).toBe(7);
});

test("Shift with an arrow ticks and leaves the pane, and Ctrl with one does nothing, as before", async () => {
  await renderAt(3);
  await userEvent.keyboard("{Shift>}{ArrowRight>3}{/ArrowRight}{/Shift}");
  expect(ringed()).toBe(6);
  expect(getSelection().ids).toEqual([3, 4, 5, 6]);
  expect(getPaneItem()).toBe(3);

  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  expect(ringed()).toBe(6);
  expect(getPaneItem()).toBe(3);

  // A plain arrow shows the file and leaves what is ticked alone.
  await userEvent.keyboard("{ArrowRight}");
  expect(getPaneItem()).toBe(7);
  expect(getSelection().ids).toEqual([3, 4, 5, 6]);
  await userEvent.keyboard(" ");
  expect(getSelection().ids).toEqual([3, 4, 5, 6, 7]);
  await expect.poll(heading).toBe(nameOf(7));
  expect(read()).toEqual([7]);
});

test("Shift pressed onto a held arrow settles first, then only ticks", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>4}{Shift>}");
  expect(getPaneItem()).toBe(5);
  await userEvent.keyboard("{/ArrowRight}{ArrowRight}{/Shift}");
  expect(ringed()).toBe(6);
  expect(getPaneItem()).toBe(5);
});

test("several files in the pane stay while the arrows move, and Enter shows one alone", async () => {
  await renderAt(1);
  addToPane([2, 3], HERE);
  await userEvent.keyboard("{ArrowRight>5}{/ArrowRight}{ArrowDown}");
  expect(getPaneSet()).toEqual([1, 2, 3]);
  const on = ringed();
  expect(on).toBeGreaterThan(6);
  await userEvent.keyboard("{Enter}");
  expect(getPaneSet()).toEqual([on]);
  await userEvent.keyboard("{ArrowRight}");
  expect(getPaneSet()).toEqual([(on ?? 0) + 1]);
});

test("a folder in the pane stays while the arrows move, and Enter shows the file", async () => {
  await renderAt(1);
  showFolderInPane(6, 1);
  await userEvent.keyboard("{ArrowRight>3}{/ArrowRight}");
  expect(ringed()).toBe(4);
  expect(getPaneFolder()?.folderId).toBe(6);
  await userEvent.keyboard("{Enter}");
  expect(getPaneFolder()).toBeNull();
  expect(getPaneItem()).toBe(4);
});

test("with the pane folded the arrows move only the ring, and opened again it shows what it held", async () => {
  const screen = await renderAt(1);
  await screen.getByRole("button", { name: "Hide Pane" }).click();
  await expect.element(screen.getByRole("button", { name: "Show Pane" })).toBeVisible();
  tileAt(1)?.focus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight>4}{/ArrowRight}{End}{Home}{ArrowRight}");
  expect(ringed()).toBe(2);
  expect(getPaneItem()).toBe(1);
  expect(read()).toEqual([]);
  await expect.element(screen.getByRole("button", { name: "Show Pane" })).toBeVisible();

  await screen.getByRole("button", { name: "Show Pane" }).click();
  await expect.element(screen.getByRole("button", { name: "Hide Pane" })).toBeVisible();
  expect(getPaneItem()).toBe(1);
  expect(heading()).toBe(nameOf(1));
  expect(tileAt(1)?.getAttribute("aria-current")).toBe("true");
  tileAt(2)?.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(getPaneItem()).toBe(3);
  await expect.poll(heading).toBe(nameOf(3));
  expect(read()).toEqual([3]);
});

test("in a window too narrow for the pane, Enter opens it over the grid and the arrows then go on in it", async () => {
  await page.viewport(640, 700);
  const screen = await renderAt(null);
  await expect.element(screen.getByRole("button", { name: "Show Pane" })).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  expect(getPaneItem()).toBeNull();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("button", { name: "Hide Pane" })).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  expect(getPaneItem()).toBe(3);

  // Escape folds it again, and a key held across that opens nothing.
  await userEvent.keyboard("{Escape}{ArrowRight>3}{/ArrowRight}");
  expect(ringed()).toBe(6);
  expect(getPaneItem()).toBe(3);
  await expect.element(screen.getByRole("button", { name: "Show Pane" })).toBeVisible();
});

test("a place left while a key is held is not followed by a late file", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>25}");
  expect(ringed()).toBe(26);
  setPlace(ELSEWHERE);
  // The new place lists the ringed file too, and has it drawn before the key is let go.
  await expect.poll(() => tileAt(40)).not.toBeNull();
  await userEvent.keyboard("{/ArrowRight}");
  expect(getPaneItem()).toBe(2);
  expect(getPaneOrigin()).toEqual(HERE);
  expect(read()).toEqual([2]);
});

test("the ringed file gone before the key is let go is not shown", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>6}");
  rows = rows.filter((one) => one.id !== 7);
  await libraryChanged();
  await expect.poll(() => tileAt(7)).toBeNull();
  await userEvent.keyboard("{/ArrowRight}");
  expect(getPaneItem()).toBe(2);
  expect(read()).not.toContain(7);
});

test("a file clicked while a key is held is the one shown", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>6}");
  await page
    .getByRole("button", { name: nameOf(12), exact: true })
    .first()
    .click();
  await userEvent.keyboard("{/ArrowRight}");
  expect(getPaneItem()).toBe(12);
  await expect.poll(heading).toBe(nameOf(12));
});

test("a frame of the strip clicked while a key is held is the one shown", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>6}");
  await expect.poll(heading).toBe(nameOf(2));
  await page.getByRole("option", { name: nameOf(3), exact: true }).click();
  await userEvent.keyboard("{/ArrowRight}");
  expect(getPaneItem()).toBe(3);
  await expect.poll(heading).toBe(nameOf(3));
  expect(read()).toEqual([2, 3]);
});

test("a tile right-clicked while a key is held opens its menu, and the pane stays when the key is let go", async () => {
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>6}");
  await expect.poll(heading).toBe(nameOf(2));
  const tile = page.getByRole("button", { name: nameOf(9), exact: true }).first();
  await tile.click({ button: "right" });
  await expect.element(page.getByRole("menu", { name: nameOf(9) })).toBeVisible();
  await userEvent.keyboard("{/ArrowRight}");
  expect(getPaneItem()).toBe(2);
  expect(read()).toEqual([2]);
});

test("a click on the grid's ground while a key is held leaves the pane where it was", async () => {
  rows = rows.slice(0, 12);
  await renderAt(1);
  await userEvent.keyboard("{ArrowRight>6}");
  await expect.poll(heading).toBe(nameOf(2));
  const ground = document.querySelector("[data-drop=grid]") as HTMLElement;
  const at = { x: ground.clientWidth / 2, y: ground.clientHeight - 20 };
  const box = ground.getBoundingClientRect();
  expect(document.elementFromPoint(box.left + at.x, box.top + at.y)?.closest("figure")).toBeNull();
  await userEvent.click(ground, { position: at });
  await userEvent.keyboard("{/ArrowRight}");
  expect(getPaneItem()).toBe(2);
  expect(read()).toEqual([2]);
});

test("a clip arrived at rests, and none is made for those passed over", async () => {
  await renderAt(3);
  const clips: HTMLVideoElement[] = [];
  const observer = new MutationObserver(() => {
    for (const one of document.querySelectorAll("video")) if (!clips.includes(one)) clips.push(one);
  });
  observer.observe(document.body, { subtree: true, childList: true });
  onTestFinished(() => observer.disconnect());
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => clips.length).toBe(1);
  expect(heading()).toBe(nameOf(4));
  expect(clips[0]?.paused).toBe(true);
  expect(clips[0]?.autoplay).toBe(false);

  await userEvent.keyboard("{ArrowRight>4}{/ArrowRight}");
  await expect.poll(heading).toBe(nameOf(8));
  // The one the first press stops on, which rests as the first did, and no other.
  expect(clips.every((clip) => clip.paused)).toBe(true);
  expect(read()).toEqual([4, 5, 8]);
});

test("the focus stays on the tile, whose name is all there is to hear", async () => {
  await renderAt(1);
  const focused: (string | null)[] = [];
  const onFocus = (event: FocusEvent) =>
    focused.push((event.target as HTMLElement).getAttribute("aria-label"));
  document.addEventListener("focusin", onFocus);
  onTestFinished(() => document.removeEventListener("focusin", onFocus));
  // Marked before it takes the focus, so the name and that it is shown are said together.
  const current: (string | null)[] = [];
  const onCurrent = (event: FocusEvent) =>
    current.push((event.target as HTMLElement).getAttribute("aria-current"));
  document.addEventListener("focusin", onCurrent);
  onTestFinished(() => document.removeEventListener("focusin", onCurrent));

  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(heading).toBe(nameOf(2));
  expect(focused).toEqual([nameOf(2)]);
  expect(current).toEqual(["true"]);
  expect(ringed()).toBe(2);
  const live = "[aria-live], [role=status], [role=alert], [role=log], output";
  expect(document.querySelectorAll(`aside :is(${live})`)).toHaveLength(0);
});

test("a tile not yet drawn is shown as it comes into view", async () => {
  await renderAt(1, HERE, "justified");
  expect(tileAt(60)).toBeNull();
  await userEvent.keyboard("{End}");
  expect(ringed()).toBe(60);
  expect(getPaneItem()).toBe(60);
  await expect.poll(heading).toBe(nameOf(60));
});

test("a delete that lands after the arrows went on leaves the pane where they took it", async () => {
  await renderAt(1);
  const pane = { shown: 1, origin: HERE, next: 2, going: [1], order: [1, 2, 3, 4] };
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  moveOn(pane, []);
  expect(getPaneItem()).toBe(3);

  showInPane(1, HERE);
  moveOn(pane, []);
  expect(getPaneItem()).toBe(2);
});

test("a delete that could not take the file the pane went to leaves the pane on it", async () => {
  const pane = { shown: 1, origin: HERE, next: 4, going: [1, 2, 3], order: [1, 2, 3, 4] };
  showInPane(2, HERE);
  moveOn(pane, [{ id: 2 }]);
  expect(getPaneItem()).toBe(2);

  // The file it was on stayed, but the one it went to is gone.
  moveOn(pane, [{ id: 1 }]);
  expect(getPaneItem()).toBe(4);
});
