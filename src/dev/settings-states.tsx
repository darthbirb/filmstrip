import { emit } from "@tauri-apps/api/event";
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { setNews } from "../app/navigation/foot-slot";
import { loadIndex, resetIndex } from "../app/navigation/index-store";
import { setRefused } from "../app/navigation/refusal-store";
import { resetWork, watchWork } from "../app/navigation/work-store";
import { updatePreferences } from "../app/preferences";
import { Settings } from "../app/settings/Settings";
import {
  finishEmptying,
  finishRemove,
  finishRestore,
  restoreProgress,
  startEmptying,
  startRestore,
  takeRestoreEnd,
} from "../app/settings/settings-store";
import type { DestinationKey } from "../ipc/bindings/DestinationKey";
import type { Progress } from "../ipc/bindings/Progress";
import type { Shelved } from "../ipc/bindings/Shelved";
import type { SourceSummary } from "../ipc/bindings/SourceSummary";
import type { Vocabulary } from "../ipc/bindings/Vocabulary";
import { settled } from "./places";
import { recording } from "./recording";

// For tests: every section of Settings in each state it can stand in, with more in it than the dev
// mock has.

const root = document.documentElement;
export const LONG = "Pictures from the long weekend at grandmother's house in Alexandria";

const source = (id: number, title: string, more: Partial<SourceSummary> = {}): SourceSummary => ({
  id,
  root: `D:\\Media\\${title}`,
  title,
  kind: "library",
  addedAt: 0,
  indexedAt: 0,
  rootFolderId: id,
  reachable: true,
  itemCount: 1_234_567,
  rootCount: 0,
  childCount: 0,
  totalBytes: 0,
  trashCount: 0,
  favorite: false,
  ...more,
});
export const SOURCES = [
  source(1, "Pictures", { trashCount: 214 }),
  source(2, LONG),
  source(3, "Archive", { reachable: false }),
  source(4, `${LONG}, away`, { reachable: false, kind: "sorting" }),
  ...Array.from({ length: 8 }, (_, at) => source(5 + at, `Folder ${at}`, { itemCount: at })),
];

const crumbs = (...titles: string[]) => titles.map((title, at) => ({ id: at + 1, title }));
const key = (digit: string, path: string[], gone = false): DestinationKey => ({
  key: digit,
  folderId: 5,
  sourceId: 1,
  path: crumbs(...path),
  gone,
  reachable: true,
});
const KEYS = [
  key("1", ["Pictures", "Trips", "Lisbon"]),
  key("2", [LONG, LONG, LONG]),
  key("3", ["Pictures", "People"], true),
  key("4", [LONG, LONG], true),
];

const VOCABULARY: Vocabulary = {
  tags: [
    { tagId: 1, value: "dawn", files: 1_234_567, folders: 1_204, named: [], ownFiles: 9 },
    { tagId: 2, value: LONG, files: 3, folders: 1, named: crumbs(LONG), ownFiles: 3 },
    { tagId: 3, value: "winter", files: 0, folders: 0, named: [], ownFiles: 0 },
    ...Array.from({ length: 30 }, (_, at) => ({
      tagId: 10 + at,
      value: `tag-${at}`,
      files: at * 731,
      folders: at,
      named: [],
      ownFiles: at,
    })),
  ].map((tag) => ({ ...tag, handFolders: tag.folders })),
  keys: [
    {
      key: "location",
      files: 88_214,
      folders: 1_002,
      values: [
        { tagId: 100, value: "cairo", files: 88_200, folders: 1_001 },
        { tagId: 101, value: LONG, files: 14, folders: 1 },
      ],
    },
    {
      key: "a long key for the place it was taken",
      files: 3,
      folders: 2,
      values: [{ tagId: 102, value: "lisbon", files: 3, folders: 2 }],
    },
  ],
};

const DAY = 24 * 60 * 60;
const TAKEN = Date.UTC(2026, 10, 24, 9, 41) / 1000;
const SHELVED: Shelved = {
  backups: Array.from({ length: 16 }, (_, at) => ({
    name: `backup-${at}`,
    takenAt: TAKEN - at * DAY,
    how: (["hand", "launch", "restore"] as const)[at % 3] ?? "hand",
    bytes: 1_048_576_000 + at,
    readable: at !== 4,
  })),
  keep: 14,
  dir: `C:\\Users\\someone\\${LONG}\\Backups`,
  writing: false,
};

const TRASH = { count: 1_234_567, bytes: 98_765_432_100 };
const NONE = { count: 0, bytes: 0 };
const IDLE: Progress = {
  phase: "idle",
  pending: 0,
  running: 0,
  failed: 0,
  completed: 0,
  copies: [],
  exports: [],
  moves: [],
  deletes: [],
  walks: 0,
  walkedSource: null,
  thumbed: [],
};

export const ANSWERS: Record<string, unknown> = {
  list_sources: SOURCES,
  list_folders: [],
  folder_children: [],
  favourite_places: [],
  destination_keys: KEYS,
  library_totals: {
    pictures: NONE,
    videos: NONE,
    other: NONE,
    all: NONE,
    sorting: NONE,
    trash: TRASH,
  },
  list_tags: VOCABULARY,
  label_key_clashes: [],
  list_backups: SHELVED,
  restore_forgets: { sources: [LONG, "Incoming"], files: 1_204 },
  trash_to_empty: { files: [{ itemId: 1, binPath: null }], held: TRASH },
};

export const button = (name: string | RegExp) => page.getByRole("button", { name });
const more = async (row: string, choice: string) => {
  await button(`More for ${row}`).click();
  await page.getByRole("menuitem", { name: choice }).click();
};

export type State = {
  what: string;
  section: string;
  /** What is there once it is drawn. */
  shown: string | RegExp;
  open?: () => Promise<void> | void;
  answers?: Record<string, unknown>;
  /** Its question, which has the keyboard on Cancel. */
  asks?: boolean;
};

export const STATES: State[] = [
  { what: "Appearance", section: "appearance", shown: "Grid Layout" },
  { what: "Sources", section: "sources", shown: "Archive" },
  {
    what: "Sources with one being read",
    section: "sources",
    shown: /^Indexing/,
    open: async () => {
      await watchWork();
      const walking = { phase: "walking" as const, pending: 1_204_119, completed: 402_526 };
      await emit("job-progress", { ...IDLE, ...walking, walkedSource: 2 });
    },
  },
  {
    what: "Sources with a name being changed",
    section: "sources",
    shown: "Archive",
    open: () => button(LONG).first().click(),
  },
  {
    what: "Sources asking to remove one",
    section: "sources",
    shown: "Remove Source",
    open: () => button("Remove Pictures").click(),
    asks: true,
  },
  {
    what: "Sources asking to remove the last",
    section: "sources",
    shown: "Remove Source",
    open: () => button("Remove Folder 7").click(),
    asks: true,
  },
  {
    what: "Sources with a folder refused",
    section: "sources",
    shown: /^That folder contains/,
    open: () => setRefused({ why: "contains", path: `D:\\Media\\${LONG}`, clash: LONG }),
  },
  {
    what: "Sources with a removal that failed",
    section: "sources",
    shown: /was not removed/,
    open: () => finishRemove({ sentence: `${LONG} was not removed. The drive is busy.` }),
  },
  { what: "Destination Keys", section: "keys", shown: "Lisbon" },
  {
    what: "Destination Keys with one that would not go",
    section: "keys",
    shown: /^Could not remove/,
    open: () => setNews({ kind: "failed", line: `Could not remove key 2 from ${LONG}.` }),
  },
  { what: "Tags", section: "tags", shown: "dawn" },
  {
    what: "Tags sorted by folders",
    section: "tags",
    shown: "dawn",
    open: () => button("Sort by Folders").first().click(),
  },
  {
    what: "Tags with a key open",
    section: "tags",
    shown: "cairo",
    open: () => button("Show the values of location").click(),
  },
  {
    what: "Tags narrowed to a few",
    section: "tags",
    shown: "tag-7",
    open: () => page.getByRole("searchbox", { name: /^Filter tags/ }).fill("tag-"),
  },
  {
    what: "Tags with a filter nothing matches",
    section: "tags",
    shown: /^Nothing Matches/,
    open: () => page.getByRole("searchbox", { name: /^Filter tags/ }).fill("zebra"),
  },
  {
    what: "Tags with a name being changed",
    section: "tags",
    shown: "dawn",
    open: () => more("location", "Rename Label Key"),
  },
  {
    what: "Tags asking to delete one",
    section: "tags",
    shown: "Delete Tag",
    open: () => more("dawn", "Delete Tag"),
    asks: true,
  },
  {
    what: "Tags asking to delete the last",
    section: "tags",
    shown: "Delete Label Key",
    open: () => more("location", "Delete Label Key"),
    asks: true,
  },
  {
    what: "Tags asking to merge one",
    section: "tags",
    shown: "Merge Tags",
    open: async () => {
      await more("dawn", "Rename Tag");
      await userEvent.keyboard("winter{Enter}");
    },
    asks: true,
  },
  { what: "Backups", section: "backups", shown: "Taken" },
  {
    what: "Backups with one being written",
    section: "backups",
    shown: "Backing up…",
    answers: { list_backups: { ...SHELVED, writing: true } },
  },
  {
    what: "Backups asking to restore one",
    section: "backups",
    shown: "Restore Index",
    open: () => button("Restore…").nth(1).click(),
    asks: true,
  },
  {
    what: "Backups asking to restore the last",
    section: "backups",
    shown: "Restore Index",
    open: () => button("Restore…").last().click(),
    asks: true,
  },
  {
    what: "Backups with one being restored",
    section: "backups",
    shown: /^Restoring the index/,
    open: () => {
      startRestore("backup-1");
      restoreProgress("backup-1", 42);
    },
  },
  {
    what: "Backups with one that could not be restored",
    section: "backups",
    shown: /could not be read/,
    open: () =>
      finishRestore({
        kind: "band",
        sentence: "The backup from today, 09:41 could not be read. The index is as it was.",
        focus: "backup-1",
      }),
  },
  { what: "Trash", section: "trash", shown: "Empty Trash…" },
  {
    what: "Trash with nothing in it",
    section: "trash",
    shown: "Nothing in it",
    answers: { library_totals: { ...(ANSWERS.library_totals as object), trash: NONE } },
  },
  {
    what: "Trash asking to empty it",
    section: "trash",
    shown: "Empty Trash",
    open: () => button("Empty Trash…").click(),
    asks: true,
  },
  {
    what: "Trash being emptied",
    section: "trash",
    shown: /^Emptying/,
    open: () => startEmptying(1_234_567),
  },
];

export const calm = () => {
  resetWork();
  if (document.querySelector("dialog")) finishRestore({ kind: "line", sentence: "", focus: "" });
  takeRestoreEnd();
  finishRemove(null);
  finishEmptying();
  setRefused(null);
  setNews(null);
};

/** Everything a test here may have set, put back. */
export function putBack() {
  finishRestore({ kind: "line", sentence: "", focus: "" });
  calm();
  root.style.fontSize = "";
  delete root.dataset.theme;
  updatePreferences({ scale: 1, theme: undefined });
}

export const dialog = () => document.querySelector("dialog[open]") as HTMLElement;
export const section = () => dialog().querySelector("section[aria-label]") as HTMLElement;

/** Draws Settings in `state`, still and with the pointer off it, does `work` and takes it away. */
export async function standing(state: State, work: () => Promise<void> | void) {
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(
        <Settings open onClose={() => undefined} section={state.section} />,
      );
      const what = () => page.getByRole("dialog").getByText(state.shown, { exact: true }).first();
      if (state.section === "tags")
        await expect.element(button("Sort by Files").first()).toBeVisible();
      if (state.section === "backups")
        await expect.element(button("Restore…").first()).toBeVisible();
      await state.open?.();
      await expect.element(what()).toBeInTheDocument();
      if (state.asks) await expect.element(button("Cancel")).toHaveFocus();
      // Off whatever it clicked, whose ground would be read halfway.
      await page.getByRole("heading", { level: 3 }).hover({ force: true });
      await settled();
      await expect.poll(() => document.getAnimations().length).toBe(0);
      await work();
      await screen.unmount();
    },
    (cmd) => ({ ...ANSWERS, ...state.answers })[cmd],
  );
}
