import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../dev/places";
import { recording } from "../dev/recording";
import type { FolderDetail } from "../ipc/bindings/FolderDetail";
import type { Progress } from "../ipc/bindings/Progress";
import type { Stayed } from "../ipc/bindings/Stayed";
import { folderDetail, listSources } from "../ipc/commands";
import { App } from "./App";
import { setBandOpen } from "./grid/folder-detail";
import { deleteFolderAsking } from "./navigation/delete-folder";
import { setNews } from "./navigation/foot-slot";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { resetWork, watchWork } from "./navigation/work-store";
import { askNoBin, type NoBinAsking } from "./pane/no-bin";
import { showFolderInPane, showInPane } from "./pane/pane-store";
import { setPlace } from "./place";
import { updatePreferences } from "./preferences";
import { showReport } from "./undo/report-store";

// A folder's details, the messages over the grid and the foot, in the real window at its least, with
// text at its largest and holding what is longest. DECISIONS.md "The window".

const LONG = "a-name-that-goes-on-and-on-and-on-and-on-and-on-and-on-and-on";
const CAIRO = {
  kind: "folder" as const,
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: LONG },
  ],
};
const ROWS: Stayed[] = Array.from({ length: 40 }, (_, index) => ({
  kind: "file",
  id: index + 1,
  name: `${LONG}-${index}.jpg`,
  at: { kind: "folder", folderId: 4, path: ["Pictures", LONG] },
  reason: { kind: "nameTaken", place: LONG, name: LONG, folder: false },
}));
const WORKING: Progress = {
  phase: "working",
  pending: 412_360,
  running: 0,
  failed: 2,
  completed: 46_880,
  copies: [{ jobId: 5, folderId: 4, to: LONG, done: 10, whole: 40 }],
  moves: [{ jobId: 6, to: LONG, back: false, redo: false, done: 1, whole: 9 }],
  exports: [{ jobId: 7, zip: `${LONG}.zip`, path: `D:\\${LONG}.zip`, done: 1, whole: 9 }],
  deletes: [{ jobId: 8, kind: "folder", name: LONG, done: 1, whole: 9 }],
  walks: 0,
  walkedSource: null,
  thumbed: [],
} as unknown as Progress;

const root = document.documentElement;
beforeEach(async () => {
  resetIndex();
  await loadIndex();
});
afterEach(() => {
  root.style.fontSize = "";
  root.style.removeProperty("--frame-pane");
  root.style.removeProperty("--frame-nav");
  showReport(null);
  setNews(null);
  resetWork();
  setBandOpen(false);
  showInPane(null);
  updatePreferences({ details: undefined, hidden: undefined });
});

/** The app at a size, in Cairo with a long name, while `look` looks at it. */
async function inWindow(
  [width, height, size]: readonly [number, number, number],
  { nav = false, pane = false, work = false },
  look: () => Promise<void>,
) {
  await page.viewport(width, height);
  const detail = (await folderDetail(6)) as FolderDetail;
  const long = { ...detail, path: CAIRO.path };
  await recording(
    async () => {
      updatePreferences({ hidden: { nav: !nav, pane: !pane }, details: true });
      setPlace(CAIRO);
      await render(<App />);
      if (work) await watchWork();
      // After the preferences, which set the root's size themselves.
      root.style.fontSize = `${size}px`;
      await expect.element(page.getByRole("main")).toBeVisible();
      await settled();
      await look();
    },
    (cmd) => {
      if (cmd === "folder_detail") return long;
      if (!work) return undefined;
      if (cmd === "index_progress") return WORKING;
      if (cmd !== "index_failures") return undefined;
      return [1, 2].map((jobId) => ({
        jobId,
        kind: "read",
        path: [LONG, `${LONG}.jpg`],
        itemId: 5,
        folderId: null,
        attempts: 3,
        reason: { kind: "inUse" },
      }));
    },
  );
}

const box = (element: Element) => element.getBoundingClientRect();
const SIZES = [
  [1280, 800, 16],
  [640, 480, 16],
  [1280, 800, 32],
  [640, 480, 32],
] as const;
const called = ([width, height, size]: readonly [number, number, number]) =>
  `${width} by ${height} at ${size / 0.16}%`;

/** What is drawn past either side of `within`: a word, a control or a picture. */
function past(within: Element) {
  const edge = box(within);
  return [...within.querySelectorAll("*")]
    .filter((one) => !one.closest("[inert], [popover], .sr-only"))
    .filter((one) => one.checkVisibility({ visibilityProperty: true }))
    .filter((one) => {
      const { left, right, width } = box(one);
      return width > 0 && (left < edge.left - 0.5 || right > edge.right + 0.5);
    })
    .map((one) => `${one.tagName} ${one.textContent?.slice(0, 40)}`);
}

/** What of an element is in sight inside `within`, once each scroller between has cut it. */
function seen(one: Element, within: Element) {
  let { left, right, top, bottom } = box(one);
  for (let up = one.parentElement; up && within.contains(up); up = up.parentElement) {
    if (getComputedStyle(up).overflowY === "visible") continue;
    const edge = box(up);
    [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
    [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
  }
  return { left, right, top, bottom, name: one.getAttribute("aria-label") ?? one.textContent };
}

/** Pairs of buttons, boxes and radios inside `within` that lie over one another. */
function overlapping(within: Element) {
  const all = [...within.querySelectorAll("button, label")]
    .filter((one) => !one.closest("[inert], [popover]"))
    .map((one) => ({ one, ...seen(one, within) }))
    .filter((each) => each.right > each.left && each.bottom > each.top);
  return all.flatMap((a, index) =>
    all
      .slice(index + 1)
      .filter((b) => !a.one.contains(b.one) && !b.one.contains(a.one))
      .filter(
        (b) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5,
      )
      .map((b) => `${a.name} over ${b.name}`),
  );
}

/** The words of each status, as their own boxes. */
const statusWords = (within: Element) =>
  [...within.querySelectorAll("fieldset [data-words]")].map(box);

for (const text of [16, 32] as const) {
  test(`in the narrowest pane at ${text / 0.16}% the words of a folder's status stand apart`, async () => {
    root.style.setProperty("--frame-pane", "16rem");
    await inWindow([1280, 800, text], { pane: true }, async () => {
      showFolderInPane(6, 1);
      const details = page.getByRole("region", { name: "Details" });
      await expect.element(details.getByRole("radio", { name: "Working" })).toBeInTheDocument();
      await settled();
      const pane = page.getByRole("complementary", { name: "Pane" }).element();
      expect(box(pane).width).toBeCloseTo(16 * text, 0);
      const words = statusWords(details.element());
      expect(words).toHaveLength(3);
      for (const [index, word] of words.entries()) {
        for (const other of words.slice(index + 1)) {
          const across = Math.max(other.left - word.right, word.left - other.right);
          const down = Math.max(other.top - word.bottom, word.top - other.bottom);
          expect(Math.max(across, down)).toBeGreaterThan(2);
        }
      }
      expect(past(details.element())).toEqual([]);
      expect(overlapping(details.element())).toEqual([]);
    });
  });
}

test("with room, a status is one row, and the ground lies under the one it is on either way", async () => {
  await inWindow([1280, 800, 16], { pane: true }, async () => {
    setBandOpen(true);
    showFolderInPane(6, 1);
    const main = page.getByRole("main");
    await expect.element(main.getByRole("radio", { name: "Working" })).toBeInTheDocument();
    const details = page.getByRole("region", { name: "Details" });
    await expect.element(details.getByRole("radio", { name: "Working" })).toBeInTheDocument();
    await settled();
    const across = statusWords(main.element());
    expect(new Set(across.map((word) => word.top)).size).toBe(1);
    const down = statusWords(details.element());
    expect(new Set(down.map((word) => word.top)).size).toBe(3);
    for (const place of [main, details]) {
      const group = place.element().querySelector("fieldset") as Element;
      const ground = box(group.querySelector("[aria-hidden]") as Element);
      const on = box(group.querySelector("label:has(:checked)") as Element);
      expect(ground.left).toBeCloseTo(on.left, 0);
      expect(ground.top).toBeCloseTo(on.top, 0);
      expect(ground.height).toBeCloseTo(on.height, 0);
    }
  });
});

for (const size of SIZES) {
  test(`a folder's details stay in their column in ${called(size)}`, async () => {
    await inWindow(size, {}, async () => {
      setBandOpen(true);
      await expect.element(page.getByText("Path", { exact: true })).toBeVisible();
      await settled();
      const band = page.getByText("Path", { exact: true }).element().closest(".push-down");
      expect(past(band as Element)).toEqual([]);
      expect(overlapping(band as Element)).toEqual([]);
    });
  });

  test(`several messages at once leave the grid its room in ${called(size)}`, async () => {
    await inWindow(size, { work: true }, async () => {
      void deleteFolderAsking({ id: 4, name: LONG }, await listSources());
      const question = page.getByRole("region", { name: /holds 5 files/ });
      await expect.element(question).toHaveFocus();
      showReport({ sentence: `3 of 43 files moved to ${LONG}`, retry: () => {}, rows: ROWS });
      await expect.element(page.getByText("2 files could not be indexed")).toBeInTheDocument();
      await settled();
      const main = page.getByRole("main").element();
      const messages = question.element().parentElement?.parentElement as Element;
      expect(past(messages)).toEqual([]);
      expect(overlapping(messages)).toEqual([]);
      expect(box(messages).height).toBeLessThanOrEqual(box(main).height / 2 + 0.5);
      const grid = messages.nextElementSibling as Element;
      expect(box(grid).height).toBeGreaterThan(box(main).height / 5);
      await userEvent.keyboard("{Escape}");
      await expect.element(question).not.toBeInTheDocument();
    });
  });
}

test("a question asked while the messages are scrolled comes into sight", async () => {
  await inWindow([640, 480, 32], { work: true }, async () => {
    showReport({ sentence: "3 of 43 files moved to Lisbon", retry: () => {}, rows: ROWS });
    const report = page.getByText("3 of 43 files moved to Lisbon");
    await expect.element(report).toBeInTheDocument();
    await expect.element(page.getByText("2 files could not be indexed")).toBeInTheDocument();
    const messages = page.getByRole("main").element().children[1] as Element;
    messages.scrollTop = messages.scrollHeight;
    expect(messages.scrollTop).toBeGreaterThan(0);
    askNoBin({
      drives: [{ drive: "USB Drive (E:)", on: [], files: [{ id: 1, name: "a.jpg", bytes: 1 }] }],
      whole: 1,
      went: 0,
      back: null,
      onDelete: () => undefined,
    } as unknown as NoBinAsking);
    const said = page.getByText(/no Recycle Bin/).first();
    await expect.element(said).toBeInTheDocument();
    await settled();
    expect(box(said.element()).top).toBeGreaterThan(box(messages).top);
    expect(box(said.element()).top).toBeLessThan(box(messages).bottom);
    await expect.element(page.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
  });
});

for (const [name, news] of [
  ["a line", { kind: "done", line: `Moved 12 files to ${LONG}.`, batchId: "a" }],
  ["a refusal", { kind: "keyRefused", line: `${LONG} stayed.`, detail: LONG, path: LONG }],
  ["an export", { kind: "exported", line: `Exported ${LONG}.zip.`, path: LONG }],
] as const) {
  for (const text of [16, 32] as const) {
    test(`${name} over all the work there can be leaves the narrowest navigation whole at ${text / 0.16}%`, async () => {
      root.style.setProperty("--frame-nav", "10rem");
      await inWindow([1280, 800, text], { nav: true, work: true }, async () => {
        setNews(news);
        const nav = page.getByRole("navigation").first();
        await expect.element(nav.getByText("Indexing 412,360…")).toBeInTheDocument();
        await settled();
        const foot = nav
          .getByText("Indexing 412,360…")
          .element()
          .closest(".push-down")?.parentElement;
        expect(past(foot as Element)).toEqual([]);
        expect(overlapping(foot as Element)).toEqual([]);
        const region = box(nav.element());
        const count = nav.getByRole("button", { name: /files · / });
        expect(box(count.element()).bottom).toBeLessThanOrEqual(region.bottom + 0.5);
        expect(box(foot as Element).height).toBeLessThan(region.height * 0.67);
      });
    });
  }
}

test("folded, a refusal is a × in the rail with its words beside it, and a click under them lands", async () => {
  await inWindow([640, 480, 32], {}, async () => {
    setNews({
      kind: "keyRefused",
      line: "hotel.jpg stayed.",
      detail: "It is open.",
      path: "D:\\P",
    });
    const words = page.getByText(/^hotel\.jpg stayed\. It is open\./);
    await expect.element(words).toBeVisible();
    const line = words.element().closest("[popover]") as HTMLElement;
    expect(box(line).right).toBeLessThanOrEqual(window.innerWidth);
    expect(box(line).left).toBeGreaterThan(0);
    const { left, top, width, height } = box(line);
    const under = document.elementFromPoint(left + width / 2, top + height / 2);
    expect(line.contains(under)).toBe(false);
    await page.getByTitle(/^hotel\.jpg stayed/).click();
    await expect.element(words).not.toBeInTheDocument();
  });
});

for (const size of SIZES) {
  test(`the cover picker opens whole in ${called(size)}`, async () => {
    await inWindow(size, {}, async () => {
      setBandOpen(true);
      await settled();
      await page.getByRole("button", { name: /^(Choose|Change) Cover/ }).click();
      const picker = page.getByRole("listbox", { name: /^Cover for/ });
      await expect.element(picker).toBeVisible();
      await expect.element(picker.getByRole("option").first()).toHaveFocus();
      await settled();
      const panel = box(picker.element().closest("[popover]") as Element);
      expect(panel.left).toBeGreaterThanOrEqual(0);
      expect(panel.top).toBeGreaterThanOrEqual(0);
      expect(panel.right).toBeLessThanOrEqual(window.innerWidth);
      expect(panel.bottom).toBeLessThanOrEqual(window.innerHeight);
    });
  });
}
