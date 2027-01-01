import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { LEAST } from "../dev/least";
import { onDriveWithoutBin, resetBin } from "../dev/mock";
import { settled } from "../dev/places";
import { recording } from "../dev/recording";
import { broken, overlapping, past, shortened, slides } from "../dev/room";
import type { EffectiveTag } from "../ipc/bindings/EffectiveTag";
import type { FolderDetail } from "../ipc/bindings/FolderDetail";
import type { Progress } from "../ipc/bindings/Progress";
import type { SourceSummary } from "../ipc/bindings/SourceSummary";
import type { Stayed } from "../ipc/bindings/Stayed";
import { folderDetail, folderItems, listSources } from "../ipc/commands";
import { App } from "./App";
import { exportChecked, exportFiles, openSheet } from "./export/export";
import { setBandOpen } from "./grid/folder-detail";
import { checkAll, clearChecked } from "./grid/selection";
import { deleteFolderAsking } from "./navigation/delete-folder";
import { setNews } from "./navigation/foot-slot";
import { loadIndex, refreshIndex, resetIndex } from "./navigation/index-store";
import { resetWork, watchWork } from "./navigation/work-store";
import { askNoBin, type NoBinAsking, resetNoBinQuestion } from "./pane/no-bin";
import { showFolderInPane, showInPane } from "./pane/pane-store";
import { setPlace } from "./place";
import { updatePreferences } from "./preferences";
import { closeSettings, openSettings } from "./settings/settings-store";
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

/** What the folder says of itself besides, for a test to change. */
let folder: Partial<FolderDetail> = {};

/** The library's sources, when a test has its own. */
let sources: SourceSummary[] | undefined;

/** What the queue answers with, for a test to move on. */
let working = WORKING;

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
  working = WORKING;
  folder = {};
  sources = undefined;
  resetNoBinQuestion();
  resetBin();
  clearChecked();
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
  const long = { ...detail, path: CAIRO.path, ...folder };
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
      if (cmd === "list_sources") return sources;
      if (!work) return undefined;
      if (cmd === "index_progress") return working;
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
const SIZES = [[1280, 800, 16], [640, 480, 16], [1280, 800, 32], [640, 480, 32], ...LEAST] as const;
const called = ([width, height, size]: readonly [number, number, number]) =>
  `${width} by ${height} at ${size / 0.16}%`;

/** The scroller the messages over the grid share. */
const messagesIn = () =>
  page.getByRole("main").element().querySelector("[data-messages]") as HTMLElement;

/** Delete's question about files on a drive with no Recycle Bin. */
function askAbout(files: number) {
  askNoBin({
    drives: [
      {
        drive: "USB Drive (E:)",
        on: [],
        files: Array.from({ length: files }, (_, index) => ({
          id: index + 1,
          name: `${LONG}-${index}.jpg`,
          bytes: 1e6,
        })),
      },
    ],
    whole: files,
    went: 0,
    back: null,
    onDelete: () => undefined,
  } as unknown as NoBinAsking);
}

/** That an element and the room its focus ring takes are in sight inside `within`. */
function expectWhole(one: Element, within: Element, ring = 6) {
  const [a, b] = [box(one), box(within)];
  expect(a.top - ring).toBeGreaterThanOrEqual(b.top - 0.5);
  expect(a.bottom + ring).toBeLessThanOrEqual(b.bottom + 0.5);
}

/** The words of each status, as their own boxes. */
const statusWords = (within: Element) =>
  [...within.querySelectorAll("fieldset [data-words]")].map(box);

const LONG_AGO = Date.UTC(2019, 8, 24, 12) / 1000;

for (const text of [16, 32] as const) {
  test(`in the narrowest pane at ${text / 0.16}% the words of a folder's status stand apart`, async () => {
    folder = { statusSetAt: LONG_AGO };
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
      const set = details.getByText(/^set \d+ \w+ 2019$/).element();
      const star = details.getByRole("button", { name: "Favourite" }).element();
      const status = details.element().querySelector("fieldset") as Element;
      expect(box(set).top).toBeGreaterThanOrEqual(box(status).bottom);
      expect(box(star).top).toBeGreaterThanOrEqual(box(set).bottom);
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

const own = (tagId: number, key: string | null, value: string): EffectiveTag => ({
  tagId,
  key,
  value,
  from: null,
  name: false,
});
const HELD: [string, Partial<FolderDetail>][] = [
  ["nothing added", { tags: [], note: null }],
  [
    "a long label, tag and note",
    { tags: [own(901, LONG, LONG), own(902, "place", "Oslo"), own(903, null, LONG)], note: LONG },
  ],
];
for (const size of [...LEAST, [640, 480, 32], [672, 480, 32], [752, 399, 32]] as const) {
  for (const [what, held] of HELD) {
    test(`a folder's details with ${what} end inside their box beside a scrollbar in ${called(size)}`, async () => {
      folder = held;
      await inWindow(size, {}, async () => {
        setBandOpen(true);
        const path = page.getByText("Path", { exact: true });
        await expect.element(path).toBeVisible();
        const scroller = path.element().closest(".overflow-y-auto") as HTMLElement;
        const whole = box(scroller).width;
        const note = held.note ? /^Change Note on/ : "Add Note…";
        const inside = async (said: string) => {
          // This browser's scrollbars take no room: the column's own, then the details' with it.
          for (const taken of [10, 20]) {
            scroller.style.width = `${whole - taken}px`;
            await settled();
            expect(past(scroller), `${said}, ${taken}px gone`).toEqual([]);
            expect(scroller.scrollWidth, said).toBe(scroller.clientWidth);
          }
        };
        await inside("at rest");
        await page.getByRole("button", { name: "Add Label…" }).click();
        await inside("adding a label");
        await userEvent.keyboard("{Escape}");
        await page.getByRole("main").getByRole("button", { name: note }).click();
        await inside("writing a note");
        await userEvent.keyboard("{Escape}");
      });
    });
  }
}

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
      showReport({
        sentence: `3 of 43 files moved to ${LONG}`,
        retry: async () => false,
        rows: ROWS,
      });
      await expect.element(page.getByText("2 files could not be indexed")).toBeInTheDocument();
      await settled();
      const main = page.getByRole("main").element();
      const messages = question.element().parentElement?.parentElement as Element;
      expect(past(messages)).toEqual([]);
      expect(overlapping(messages)).toEqual([]);
      expect(slides(messages)).toEqual([]);
      expect(box(messages).height).toBeLessThanOrEqual(box(main).height / 2 + 0.5);
      const grid = messages.nextElementSibling as Element;
      expect(box(grid).height).toBeGreaterThan(box(main).height / 5);
      await userEvent.keyboard("{Escape}");
      await expect.element(question).not.toBeInTheDocument();
    });
  });
}

for (const size of LEAST) {
  test(`the question on a folder with no Recycle Bin is whole beside a scrollbar in ${called(size)}`, async () => {
    const files = await folderItems(6);
    onDriveWithoutBin(
      files.map((file) => file.id),
      "USB Drive (E:)",
    );
    await inWindow(size, {}, async () => {
      void deleteFolderAsking({ id: 6, name: "Lisbon" }, await listSources());
      const question = page.getByRole("region", {
        name: "Lisbon holds 3 files. Where should they go?",
      });
      await expect.element(question).toBeInTheDocument();
      const messages = messagesIn();
      // This browser's scrollbars take no room, so theirs is taken for them.
      messages.style.width = `${box(messages).width - 10}px`;
      await settled();
      const asked = question.element();
      expect(past(messages)).toEqual([]);
      expect(overlapping(messages)).toEqual([]);
      expect(slides(messages)).toEqual([]);
      // Beside × at 200% a line of a message is shorter than its longest word.
      if (size !== LEAST[1]) expect(broken(asked)).toEqual([]);
      const cut = [...asked.querySelectorAll("[data-label], label")].filter((one) =>
        shortened(one),
      );
      expect(cut.map((one) => one.textContent)).toEqual([]);
      for (const said of [/Where should they go\?/, /will be deleted permanently\./]) {
        const words = question.getByText(said).element();
        expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
      }
      await expect
        .element(question.getByRole("checkbox", { name: "Move Without Asking Next Time" }))
        .toBeInTheDocument();
      messages.scrollTop = messages.scrollHeight;
      expect(box(asked).bottom).toBeLessThanOrEqual(box(messages).bottom + 0.5);
      await userEvent.keyboard("{Escape}");
      await expect.element(question).not.toBeInTheDocument();
    });
  });

  for (const nav of [true, false])
    test(`an offline source's line in the totals is whole with navigation ${nav ? "open" : "folded"} in ${called(size)}`, async () => {
      const indexedAt = Date.UTC(2025, 8, 23, 12) / 1000;
      sources = (await listSources()).map((one) =>
        one.reachable ? one : { ...one, itemCount: 1_234_567, indexedAt },
      );
      await inWindow(size, { nav }, async () => {
        await refreshIndex();
        await page.getByRole("button", { name: /^\d+ files · / }).click();
        const totals = page.getByRole("dialog", { name: "Library" });
        const line = totals.getByText(/^Archive is offline\. Its .+ last indexed on /);
        await expect.element(line).toBeInTheDocument();
        await settled();
        const surface = totals.element() as HTMLElement;
        surface.style.paddingRight = `calc(${getComputedStyle(surface).paddingRight} + 10px)`;
        expect(past(surface)).toEqual([]);
        expect(slides(surface)).toEqual([]);
        expect(broken(line.element())).toEqual([]);
        expect(box(surface).right).toBeLessThanOrEqual(window.innerWidth);
        line.element().scrollIntoView({ block: "end" });
        expect(box(line.element()).bottom).toBeLessThanOrEqual(window.innerHeight);
        expect(box(line.element()).top).toBeGreaterThanOrEqual(0);
        await userEvent.keyboard("{Escape}");
      });
    });
}

/** The nearest box round an element that can scroll down. */
const scrollerOf = (element: Element) => {
  for (let up = element.parentElement; up; up = up.parentElement)
    if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
  throw new Error("nothing scrolls it");
};

test("answers that stack stand in a scroller that keeps its scrollbar's room", async () => {
  await inWindow([1280, 800, 16], { pane: true }, async () => {
    setBandOpen(true);
    showFolderInPane(6, 1);
    openSettings({ section: "appearance" });
    const groups = [
      page.getByRole("main").getByRole("group", { name: "Status" }),
      page.getByRole("region", { name: "Details" }).getByRole("group", { name: "Status" }),
      page.getByRole("dialog", { name: "Settings" }).getByRole("group", { name: "Theme" }),
    ];
    for (const group of groups) {
      await expect.element(group).toBeInTheDocument();
      // Kept or not, no scrollbar here takes any: without it, answers that stack beside one flip.
      expect(getComputedStyle(scrollerOf(group.element())).scrollbarGutter).toBe("stable");
    }
    closeSettings();
  });
});

for (const [width, height, text] of [[1280, 800, 32], ...LEAST] as const) {
  test(`in the narrowest pane a folder's rows fit beside a scrollbar in ${called([width, height, text])}`, async () => {
    folder = { statusSetAt: LONG_AGO };
    root.style.setProperty("--frame-pane", "16rem");
    await inWindow([width, height, text], { pane: true }, async () => {
      showFolderInPane(6, 1);
      const details = page.getByRole("region", { name: "Details" });
      await expect.element(details.getByRole("radio", { name: "Working" })).toBeInTheDocument();
      const scroller = details.element() as HTMLElement;
      const whole = box(scroller).width;
      for (const taken of [10, 20]) {
        scroller.style.width = `${whole - taken}px`;
        await settled();
        expect(past(scroller), `${taken}px gone`).toEqual([]);
        expect(scroller.scrollWidth, `${taken}px gone`).toBe(scroller.clientWidth);
      }
    });
  });
}

for (const size of SIZES) {
  for (const from of ["the bar", "a folder"] as const) {
    test(`the names an export gives keep their padding, opened from ${from} in ${called(size)}`, async () => {
      await inWindow(size, {}, async () => {
        const main = page.getByRole("main").element();
        if (from === "the bar") {
          checkAll();
          await expect.element(page.getByRole("toolbar", { name: "Selection" })).toBeVisible();
          exportChecked((await folderItems(6)).map((row) => row.id));
        } else
          void exportFiles({
            scope: { kind: "branch", folderId: 6 },
            name: "Cairo",
            folder: "Cairo",
            anchor: () => main.querySelector<HTMLElement>("button"),
            below: true,
          });
        const pair = page.getByRole("group", { name: "Names in the zip" });
        await expect.element(pair).toBeInTheDocument();
        await Promise.all([...document.fonts].map((face) => face.load()));
        await settled();
        const sheet = pair.element().closest("[popover]") as HTMLElement;
        for (const answer of pair.element().querySelectorAll("label")) {
          const { paddingLeft, paddingRight } = getComputedStyle(answer);
          const words = box(answer.querySelector("[data-words]") as Element);
          const room = `${answer.textContent} in ${box(answer).width}px`;
          expect(words.left - box(answer).left, room).toBeGreaterThanOrEqual(
            Number.parseFloat(paddingLeft) - 0.5,
          );
          expect(box(answer).right - words.right, room).toBeGreaterThanOrEqual(
            Number.parseFloat(paddingRight) - 0.5,
          );
        }
        expect(box(sheet).left).toBeGreaterThanOrEqual(0);
        expect(box(sheet).right).toBeLessThanOrEqual(window.innerWidth);
        expect(box(sheet).top).toBeGreaterThanOrEqual(0);
        expect(box(sheet).bottom).toBeLessThanOrEqual(window.innerHeight);
        expect(slides(sheet)).toEqual([]);
        openSheet(null);
      });
    });
  }
}

const CROWDED = [
  [960, 600, 16],
  [640, 480, 16],
  [1280, 800, 16],
  [960, 600, 32],
  [640, 480, 32],
  ...LEAST,
  [1280, 800, 32],
] as const;
for (const size of CROWDED) {
  test(`details open, files ticked and a question up all have room in ${called(size)}`, async () => {
    await inWindow(size, {}, async () => {
      setBandOpen(true);
      await expect.element(page.getByText("Path", { exact: true })).toBeVisible();
      checkAll();
      const bar = page.getByRole("toolbar", { name: "Selection" });
      await expect.element(bar).toBeVisible();
      await settled();
      askAbout(5);
      const cancel = page.getByRole("button", { name: "Cancel", exact: true });
      await expect.element(cancel).toHaveFocus();
      await settled();
      const main = page.getByRole("main").element();
      const grid = messagesIn().nextElementSibling as Element;
      expectWhole(cancel.element(), main);
      // At 200% in the window at its least the rows are taller than the column, which scrolls.
      if (size === LEAST[1]) main.scrollTop = main.scrollHeight;
      else expect(main.scrollHeight).toBe(main.clientHeight);
      expect(box(bar.element()).bottom).toBeLessThanOrEqual(box(main).bottom + 0.5);
      expect(box(bar.element()).top).toBeGreaterThanOrEqual(box(grid).bottom - 0.5);
      expect(box(grid).height).toBeGreaterThanOrEqual(56);
      expect(box(messagesIn()).bottom).toBeLessThanOrEqual(box(grid).top + 0.5);
      expectWhole(cancel.element(), messagesIn());
      const band = page.getByText("Path", { exact: true }).element().closest(".push-down");
      expect(box(band as Element).height).toBeGreaterThan(size === LEAST[1] ? 64 : 0);
      expect(box(band as Element).bottom).toBeLessThanOrEqual(box(messagesIn()).top + 0.5);
    });
  });
}

for (const size of SIZES) {
  test(`a question asked while the messages are scrolled comes into sight with what has the keyboard in ${called(size)}`, async () => {
    await inWindow(size, { work: true }, async () => {
      showReport({
        sentence: "3 of 43 files moved to Lisbon",
        retry: async () => false,
        rows: ROWS,
      });
      await expect.element(page.getByText("3 of 43 files moved to Lisbon")).toBeInTheDocument();
      await expect.element(page.getByText("2 files could not be indexed")).toBeInTheDocument();
      const messages = messagesIn();
      messages.scrollTop = messages.scrollHeight;
      askAbout(1);
      const cancel = page.getByRole("button", { name: "Cancel", exact: true });
      await expect.element(cancel).toHaveFocus();
      await settled();
      expectWhole(cancel.element(), messages);
      const said = page.getByText(/no Recycle Bin/).first();
      // With no room for both, the sentence is the one that gives way.
      if (box(cancel.element()).bottom + 6 - box(said.element()).top <= box(messages).height)
        expectWhole(said.element(), messages, 0);
      else expect(box(messages).height).toBeLessThan(200);
    });
  });
}

for (const size of [[640, 480, 32], LEAST[1]] as const)
  test(`a banner that arrives while the messages are scrolled comes into sight, and leaves the focus in ${called(size)}`, async () => {
    await inWindow(size, { work: true }, async () => {
      showReport({
        sentence: "3 of 43 files moved to Lisbon",
        retry: async () => false,
        rows: ROWS,
      });
      await expect.element(page.getByText("3 of 43 files moved to Lisbon")).toBeInTheDocument();
      const failed = page.getByText("2 files could not be indexed");
      await expect.element(failed).toBeInTheDocument();
      const messages = messagesIn();
      const tile = page.getByRole("grid").getByRole("button").first().element() as HTMLElement;
      tile.focus();
      messages.scrollTop = messages.scrollHeight;
      const low = messages.scrollTop;
      expect(low).toBeGreaterThan(0);

      // More of the same work is no news, so whoever scrolled is left where they are.
      working = { ...WORKING, completed: WORKING.completed + 500 };
      await watchWork();
      await settled();
      expect(messages.scrollTop).toBe(low);

      showReport({ sentence: "7 of 9 files moved to Oslo", retry: async () => false, rows: ROWS });
      const said = page.getByText("7 of 9 files moved to Oslo");
      await expect.element(said).toBeInTheDocument();
      await settled();
      // Taller than the room there is, it is read from its first line.
      if (size[1] === 480) expectWhole(said.element(), messages, 0);
      else expect(Math.abs(box(said.element()).top - box(messages).top)).toBeLessThan(1);
      expect(document.activeElement).toBe(tile);
    });
  });

test("a banner that arrives below what is seen comes up to it, but never takes a question's answer away", async () => {
  await inWindow([640, 480, 16], {}, async () => {
    showReport({ sentence: "3 of 43 files moved to Lisbon", retry: async () => false, rows: ROWS });
    await expect.element(page.getByText("3 of 43 files moved to Lisbon")).toBeInTheDocument();
    const messages = messagesIn();
    expect(messages.scrollTop).toBe(0);
    await recording(
      () => watchWork(),
      (cmd) => {
        if (cmd === "index_progress") return WORKING;
        if (cmd !== "index_failures") return undefined;
        return [
          {
            jobId: 1,
            kind: "read",
            path: ["a.jpg"],
            itemId: 5,
            folderId: null,
            attempts: 3,
            reason: { kind: "inUse" },
          },
        ];
      },
    );
    const failed = page.getByText("1 file could not be indexed");
    await expect.element(failed).toBeInTheDocument();
    await settled();
    expectWhole(failed.element(), messages, 0);

    askAbout(5);
    const cancel = page.getByRole("button", { name: "Cancel", exact: true });
    await expect.element(cancel).toHaveFocus();
    showReport({ sentence: "7 of 9 files moved to Oslo", retry: async () => false, rows: ROWS });
    await expect.element(page.getByText("7 of 9 files moved to Oslo")).toBeInTheDocument();
    await settled();
    expect(document.activeElement).toBe(cancel.element());
    expectWhole(cancel.element(), messages);
  });
});

test("news that arrives while the foot is scrolled comes into sight, and nothing else moves it", async () => {
  await inWindow([1280, 800, 32], { nav: true, work: true }, async () => {
    const nav = page.getByRole("navigation").first();
    const walk = nav.getByText("Indexing 412,360…");
    await expect.element(walk).toBeInTheDocument();
    const foot = walk.element().closest(".overflow-y-auto") as HTMLElement;
    foot.scrollTop = foot.scrollHeight;
    const low = foot.scrollTop;
    expect(low).toBeGreaterThan(0);

    working = { ...WORKING, completed: WORKING.completed + 60_000 };
    await watchWork();
    await expect.element(nav.getByText("21%")).toBeInTheDocument();
    await settled();
    expect(foot.scrollTop).toBe(low);

    const tile = page.getByRole("grid").getByRole("button").first().element() as HTMLElement;
    tile.focus();
    for (const line of ["hotel.jpg stayed.", "alpha.jpg stayed."]) {
      foot.scrollTop = foot.scrollHeight;
      setNews({ kind: "keyRefused", line });
      const said = nav.getByText(line).first();
      await expect.element(said).toBeInTheDocument();
      await settled();
      expectWhole(said.element(), foot, 0);
      expect(document.activeElement).toBe(tile);
    }
    // The same line, its Undo gone since the act has left the journal.
    const line = "Moved 3 files to Lisbon.";
    setNews({ kind: "done", line, batchId: "a" });
    await expect.element(nav.getByRole("button", { name: "Undo" }).first()).toBeInTheDocument();
    await settled();
    foot.scrollTop = 40;
    setNews({ kind: "said", line });
    await expect.element(nav.getByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    await settled();
    expect(foot.scrollTop).toBeGreaterThan(0);
    expect(slides(foot)).toEqual([]);
  });
});

test("news arriving in the foot leaves the button that has the keyboard in sight", async () => {
  working = { ...WORKING, deletes: [] };
  await inWindow([1280, 800, 32], { nav: true, work: true }, async () => {
    const nav = page.getByRole("navigation").first();
    const copy = nav.getByRole("button", { name: "Cancel Copy" });
    await expect.element(copy).toBeInTheDocument();
    const foot = copy.element().closest(".overflow-y-auto") as HTMLElement;
    const cancels = [...foot.querySelectorAll<HTMLElement>("button")];
    expect(cancels.length).toBe(3);

    for (const [at, cancel] of cancels.entries()) {
      // One that eases open, pushing the button down, then one that takes its place at once.
      for (const line of [`${LONG} ${at} stayed.`, `${at} stayed.`]) {
        cancel.focus();
        setNews({ kind: "keyRefused", line });
        const said = nav.getByText(line).first();
        await expect.element(said).toBeInTheDocument();
        await settled();
        expect(document.activeElement).toBe(cancel);
        expectWhole(cancel, foot);
        // No further than the button takes, so as much of the news shows as can.
        const under = box(foot).bottom - box(cancel).bottom;
        if (foot.scrollTop > 0) expect(under).toBeLessThan(18);
        else expectWhole(said.element(), foot, 0);
      }
      setNews(null);
      await expect.element(nav.getByText(`${at} stayed.`)).not.toBeInTheDocument();
      await settled();
    }
  });
});

for (const [name, news] of [
  ["a line", { kind: "done", line: `Moved 12 files to ${LONG}.`, batchId: "a" }],
  ["a refusal", { kind: "keyRefused", line: `${LONG} stayed.`, detail: LONG, path: LONG }],
  ["an export", { kind: "exported", line: `Exported ${LONG}.zip.`, path: LONG }],
] as const) {
  for (const text of [16, 32] as const) {
    test(`${name} over all the work there can be leaves the narrowest navigation whole at ${text / 0.16}%`, async () => {
      root.style.setProperty("--frame-nav", "12rem");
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
        const cut = broken(foot as Element).filter((word) => !LONG.includes(word));
        expect(cut).toEqual([]);
        const region = box(nav.element());
        const count = nav.getByRole("button", { name: /files · / });
        expect(box(count.element()).bottom).toBeLessThanOrEqual(region.bottom + 0.5);
        expect(box(foot as Element).height).toBeLessThan(region.height * 0.67);
      });
    });
  }
}

test("folded, a refusal is a × in the rail with its words beside it, and a click under them lands", async () => {
  await inWindow(LEAST[1], {}, async () => {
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

test("put away, the words beside the folded rail take no room and draw nothing", async () => {
  await inWindow([640, 480, 16], {}, async () => {
    for (const news of [
      { kind: "keyRefused", line: "It stayed." },
      { kind: "undoFailed", line: "It stayed." },
      { kind: "nothing" },
    ] as const) {
      setNews(news);
      const said = news.kind === "nothing" ? "Nothing to undo." : "It stayed.";
      const beside = () =>
        [...document.querySelectorAll<HTMLElement>("nav [popover=manual]")].filter(
          (one) => one.textContent?.includes(said) && !one.closest("[inert]"),
        );
      await expect.poll(() => beside().map((one) => one.checkVisibility())).toEqual([true]);
      await userEvent.keyboard("{Shift}");
      await expect
        .poll(() => beside().map((one) => getComputedStyle(one).display))
        .toEqual(["none"]);
      setNews(null);
    }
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
