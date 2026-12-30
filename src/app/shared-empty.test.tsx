import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { serveFiles } from "../dev/media";
import { ITEMS, SOURCES } from "../dev/mock/library";
import { settled } from "../dev/places";
import { recording } from "../dev/recording";
import { past } from "../dev/room";
import { itemDetail } from "../ipc/commands";
import { App } from "./App";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { setFullScreen } from "./pane/full-screen";
import { showFolderInPane, showInPane } from "./pane/pane-store";
import { setPlace } from "./place";
import { updatePreferences } from "./preferences";
import { closeSettings, openSettings } from "./settings/settings-store";

// The empty places that have something else beside them, in Settings and in the pane: each is
// whole, or scrolls from its top. DESIGN.md "Components".

const root = document.documentElement;
const EVERY = [...SOURCES];
const box = (element: Element) => element.getBoundingClientRect();
let stopServing = () => {};

beforeEach(async () => {
  resetIndex();
  await loadIndex();
});
afterEach(() => {
  root.style.fontSize = "";
  closeSettings();
  setFullScreen(false);
  showInPane(null);
  stopServing();
  stopServing = () => {};
  updatePreferences({ hidden: undefined, details: undefined });
  SOURCES.splice(0, SOURCES.length, ...EVERY);
});

const BROKEN = "data:image/jpeg;base64,AAAA";
const PYRAMID = (ITEMS[6] ?? []).find((one) => one.diskName === "pyramid.jpg")?.id ?? 0;
let away: unknown;

type Shared = {
  what: string;
  title: string;
  show: () => Promise<void> | void;
  answer?: (cmd: string, args: unknown) => unknown;
};

const find = (name: string, words: string) => async () => {
  await userEvent.fill(page.getByRole("searchbox", { name }), words);
};

const PLACES: Shared[] = [
  {
    what: "Tags with a filter nothing matches",
    title: "Nothing Matches “zebra”",
    show: async () => {
      openSettings({ section: "tags" });
      await find("Filter tags and label keys", "zebra")();
    },
  },
  {
    what: "Tags with none in the library",
    title: "No Tags Yet",
    show: () => openSettings({ section: "tags" }),
    answer: (cmd) => (cmd === "list_tags" ? { tags: [], keys: [] } : undefined),
  },
  {
    what: "Find a setting with no match",
    title: "Nothing Matches “zebra”",
    show: async () => {
      openSettings({ section: "sources" });
      await find("Find a setting", "zebra")();
    },
  },
  {
    what: "Backups with none taken",
    title: "No Backups Yet",
    show: () => openSettings({ section: "backups" }),
    answer: (cmd) =>
      cmd === "list_backups"
        ? { backups: [], keep: 10, dir: "C:\\Backups", writing: false }
        : undefined,
  },
  {
    what: "Sources with none added",
    title: "No Sources Yet",
    show: async () => {
      SOURCES.splice(0, SOURCES.length);
      resetIndex();
      await loadIndex();
      openSettings({ section: "sources" });
    },
  },
  { what: "the pane with nothing chosen", title: "Nothing Chosen Yet", show: () => {} },
  {
    what: "the pane with a file that has gone",
    title: "This File Has Gone",
    show: () => showInPane(9999),
    answer: (cmd) =>
      cmd === "item_path" ? "C:\\Pictures\\Trips\\Lisbon in the spring\\IMG_4821.jpg" : undefined,
  },
  {
    what: "the pane with an offline source",
    title: "Archive is offline",
    show: () => {
      const source = EVERY.find((one) => one.title === "Archive");
      if (source) showFolderInPane(source.rootFolderId, source.id);
    },
  },
  {
    what: "the pane with a file on a drive that is away",
    title: "Archive is offline",
    show: () => {
      stopServing = serveFiles({ "pyramid.jpg": BROKEN });
      showInPane(PYRAMID);
    },
    answer: (cmd) => (cmd === "item_detail" ? away : undefined),
  },
];

/** The box that scrolls what is in `element`, or cuts it. */
function holder(element: Element) {
  let at = element.parentElement as HTMLElement;
  while (getComputedStyle(at).overflowY === "visible" && at.parentElement) at = at.parentElement;
  return at;
}

/** Short words drawn on more than one line. */
function broken(within: Element) {
  const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
  const split: string[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue ?? "";
    for (const word of text.matchAll(/[\p{L}’“”]+/gu)) {
      const range = document.createRange();
      range.setStart(walker.currentNode, word.index);
      range.setEnd(walker.currentNode, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((one) => Math.round(one.top))).size > 1) {
        split.push(word[0]);
      }
    }
  }
  return split;
}

/** What stands beside the empty place, at any depth up to the dialog or the pane, and lies on it. */
function under(empty: Element, scroller: Element) {
  const seen = box(empty);
  const edge = box(scroller);
  const [top, bottom] = [Math.max(seen.top, edge.top), Math.min(seen.bottom, edge.bottom)];
  const on: string[] = [];
  for (
    let at = empty;
    at.parentElement && !at.matches("dialog, [aria-label=Pane]");
    at = at.parentElement
  ) {
    for (const beside of at.parentElement.children) {
      if (beside === at || !beside.checkVisibility({ visibilityProperty: true })) continue;
      const other = box(beside);
      const across = Math.min(other.right, seen.right) - Math.max(other.left, seen.left);
      const down = Math.min(other.bottom, bottom) - Math.max(other.top, top);
      if (across > 0.5 && down > 0.5 && !beside.matches(".sr-only, .absolute")) {
        on.push(`${beside.tagName} ${beside.textContent?.slice(0, 30)}`);
      }
    }
  }
  return on;
}

for (const full of [false, true]) {
  for (const [width, height, size] of [
    [1280, 800, 16],
    [1280, 800, 32],
    [640, 480, 16],
    [640, 480, 32],
  ] as const) {
    for (const { what, title, show, answer } of PLACES) {
      if (full && !what.includes("drive") && !what.includes("source")) continue;
      if (full && what.startsWith("Sources")) continue;
      const where = full ? ", in full screen" : "";
      test(`at ${width} by ${height}, ${size / 0.16}%, ${what}${where} is whole or scrolls from its top`, async () => {
        await page.viewport(width, height);
        away ??= { ...(await itemDetail(PYRAMID)), sourceId: 3 };
        await recording(async () => {
          updatePreferences({ hidden: { nav: true, pane: false }, details: false });
          setPlace({ kind: "trash" });
          await render(<App />);
          await show();
          setFullScreen(full);
          // After the preferences, which set the root's size themselves.
          root.style.fontSize = `${size}px`;
          const words = () =>
            page
              .getByText(title, { exact: true })
              .elements()
              .find((one) => one.closest("dialog, [aria-label=Pane]"));
          await expect.poll(words).toBeTruthy();
          await settled();
          const empty = (words() as Element).parentElement as HTMLElement;
          const scroller = holder(empty);

          expect(broken(empty)).toEqual([]);
          expect(past(empty)).toEqual([]);
          expect(box(empty).left).toBeGreaterThanOrEqual(box(scroller).left);
          expect(box(empty).right).toBeLessThanOrEqual(box(scroller).right);
          expect(under(empty, scroller)).toEqual([]);
          expect(scroller.clientHeight).toBeGreaterThan(size * 4);
          const first = [...empty.children].find((one) => one.checkVisibility()) as Element;
          scroller.scrollTop = 0;
          expect(box(first).top).toBeGreaterThanOrEqual(box(scroller).top);
          scroller.scrollTop = scroller.scrollHeight;
          expect(box(empty).bottom).toBeLessThanOrEqual(box(scroller).bottom + 0.5);
          expect(getComputedStyle(scroller).overflowY).toBe("auto");
          for (let at = scroller; at.parentElement; at = at.parentElement) {
            const outer = holder(at);
            expect(box(at).bottom).toBeLessThanOrEqual(box(outer).bottom + 0.5);
          }
        }, answer);
      });
    }
  }
}
