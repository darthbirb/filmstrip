import type { Failure } from "../../ipc/bindings/Failure";
import type { Reason } from "../../ipc/bindings/Reason";
import {
  allItems,
  attach,
  backupsDrawn,
  detach,
  FOLDERS,
  folder,
  ITEMS,
  OWN,
  recount,
  SOURCES,
  UNUSED,
} from "./library";
import {
  binless,
  binlessFolders,
  emptiedOutside,
  type Forgetting,
  heldOpen,
  state,
  trashed,
  undeletable,
} from "./state";

// The URL toggles, read where the mock answers, and the controls tests call.

/** Whether the page's address carries this toggle, as `?across` or `?fails=…` does. */
export const toggled = (name: string) => new URLSearchParams(location.search).has(name);

// `?failures` fills the list of what the walk could not read, one of each kind of row.
const FAILURES: Failure[] = [
  {
    jobId: 1,
    kind: "thumb",
    path: ["Trips", "Cairo", "_DSC4411.ARW"],
    itemId: 1,
    folderId: 6,
    reason: { kind: "unsupported" },
    attempts: 1,
  },
  {
    jobId: 2,
    kind: "thumb",
    path: ["Trips", "Cairo", "clip_0007.mov"],
    itemId: 2,
    folderId: 6,
    reason: { kind: "noFfmpeg" },
    attempts: 1,
  },
  {
    jobId: 3,
    kind: "thumb",
    path: ["People", "scan 03.tif"],
    itemId: 3,
    folderId: 5,
    reason: { kind: "permissionDenied" },
    attempts: 2,
  },
  {
    jobId: 4,
    kind: "index_folder",
    path: ["People"],
    itemId: null,
    folderId: 5,
    reason: { kind: "busy" },
    attempts: 2,
  },
  {
    jobId: 5,
    kind: "index",
    path: [],
    itemId: null,
    folderId: null,
    reason: { kind: "other" },
    attempts: 2,
  },
];
export const failures = () => (toggled("failures") ? FAILURES : []);

// `?walking` has a walk reading the first source, so its row in Settings says so.
export const walkingSource = () => (toggled("walking") ? (SOURCES[0]?.id ?? null) : null);

// `?undo-fails` has every undo fail on a full disk, its act left in the journal.
export const undoFails = () => state.undoFailing || toggled("undo-fails");

// `?across` makes every move of files one between drives: a job with its line, so its Cancel
// can be reached.
export const movesAcross = () => toggled("across");

// `?stays=felucca.mp4,Cairo` has those files and folders open in another app, so a move or a restore
// leaves them: with some of what goes named it is done in part, with all of it nothing follows.
state.staysPut = new Set(new URLSearchParams(location.search).get("stays")?.split(",") ?? []);

/** Has the files and folders of these names, and no others, open in another app when they are moved. */
export function holdBack(names: readonly string[]) {
  state.staysPut = new Set(names);
}

// `?picks=D:\Filmstrip,D:\Pictures` has the folder picker answer with each of these in turn, as
// long as `PICKING_MS` after it opens, then with nothing, as one cancelled. The first of them is
// the app's own folder, which is refused. `?no-sources` alone picks D:\Pictures.
const picks = (
  new URLSearchParams(location.search).get("picks") ?? (toggled("no-sources") ? "D:\\Pictures" : "")
)
  .split(",")
  .filter(Boolean);
export const PICKING_MS = 1000;
export const nextPick = () => picks.shift() ?? null;

// Commands made to fail with a reason, for tests and for looking: `?fails=reveal_item` has each
// one named fail as Windows refusing access.
const failing = new Map<string, Reason>();

/** Has a command fail with this reason, or work again with `null`. */
export function failCommand(cmd: string, reason: Reason | null) {
  if (reason) failing.set(cmd, reason);
  else failing.delete(cmd);
}

export function failureOf(cmd: string): Reason | undefined {
  const named = new URLSearchParams(location.search).get("fails")?.split(",") ?? [];
  return failing.get(cmd) ?? (named.includes(cmd) ? { kind: "permissionDenied" } : undefined);
}

/** Puts the backups back as drawn, for tests, and says how the launch's backup ended. */
export function resetBackups(refused: Reason | null = null) {
  state.backups = backupsDrawn();
  state.backupsKept = 7;
  state.launchRefusal = refused;
  state.forgetting = null;
}

/** Has every restore forget files in the Trash, for tests. */
export function forgetOnRestore(next: Forgetting | null) {
  state.forgetting = next;
}

/** A folder made in another as Explorer would, with nothing journalled; hands back what removes it. */
export function makeOutside(parent: number, title: string) {
  const node = folder(state.nextFolderId++, title, 0, 0);
  attach(node, parent);
  return () => detach(node);
}

/** Has every redo fail on a full disk, or succeed again. */
export function failRedo(failing: boolean) {
  state.redoFailing = failing;
}

/**
 * Has every redo stop after this many rows, as a newer act journalled meanwhile does, the first
 * `stays` of them open in another app; or not.
 */
export function stopRedoAfter(rows: number | null, stays = 0) {
  state.redoStopsAfter = rows;
  state.redoStays = stays;
}

/** Has every undo fail, or succeed again, as `?undo-fails` does; and the look for its act, too. */
export function failUndo(failing: boolean, lookupToo = false) {
  state.undoFailing = failing;
  state.lookupFailing = failing && lookupToo;
}

/** Has the Recycle Bin refuse these files when Delete sends them there. */
export function refuseRecycling(itemIds: readonly number[]) {
  state.binRefuses = new Set(itemIds);
}

/** Empties these trashed files from the Recycle Bin behind the app's back, as Explorer would. */
export function emptyOutside(itemIds: readonly number[]) {
  for (const id of itemIds) if (trashed.has(id)) emptiedOutside.add(id);
}

/** Puts these files on a drive with no Recycle Bin. */
export function onDriveWithoutBin(itemIds: readonly number[], drive: string) {
  for (const id of itemIds) binless.set(id, drive);
}

/** Has these files, and no others, refuse to be permanently deleted. */
export function refuseDeleting(itemIds: readonly number[]) {
  undeletable.clear();
  for (const id of itemIds) undeletable.add(id);
}

/** Has these folders, and no others, open in another app, so a delete stops at the folder itself. */
export function holdOpen(folderIds: readonly number[]) {
  heldOpen.clear();
  for (const id of folderIds) heldOpen.add(id);
}

/** The Recycle Bin as it starts: it takes everything, and nothing was emptied from it. */
export function resetBin() {
  heldOpen.clear();
  state.binRefuses = new Set();
  emptiedOutside.clear();
  binless.clear();
  binlessFolders.clear();
  undeletable.clear();
  for (const item of state.goneForGood) {
    ITEMS[item.folderId] = [...(ITEMS[item.folderId] ?? []), item];
  }
  state.goneForGood = [];
  for (const { node, parent } of state.foldersGoneForGood) attach(node, parent);
  state.foldersGoneForGood = [];
  recount();
}

// `?no-sources` empties the library, as before the first source is added.
if (toggled("no-sources")) {
  SOURCES.length = 0;
  for (const held of [FOLDERS, ITEMS]) for (const id of Object.keys(held)) delete held[Number(id)];
  OWN.clear();
  UNUSED.clear();
}
// `?no-backups` empties the folder, `?backup-refused` refuses the launch's and Back Up Now.
resetBackups(toggled("backup-refused") ? { kind: "diskFull" } : null);
if (toggled("no-backups")) state.backups = [];
// `?restore-forgets` has every restore forget Archive's three files in the Recycle Bin.
if (toggled("restore-forgets")) forgetOnRestore({ forgets: { sources: ["Archive"], files: 3 } });
// The Recycle Bin as far as the Trash sees it: `?bin-refuses` has it refuse whatever Delete sends.
if (toggled("bin-refuses")) refuseRecycling(allItems().map((item) => item.id));
if (toggled("no-bin")) {
  onDriveWithoutBin(
    (ITEMS[6] ?? []).map((item) => item.id),
    "USB Drive (E:)",
  );
  binlessFolders.set(6, "USB Drive (E:)");
}
