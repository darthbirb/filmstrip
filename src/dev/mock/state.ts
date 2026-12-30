import type { Backup } from "../../ipc/bindings/Backup";
import type { Crumb } from "../../ipc/bindings/Crumb";
import type { Deleting } from "../../ipc/bindings/Deleting";
import type { Exporting } from "../../ipc/bindings/Exporting";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import type { Forgets } from "../../ipc/bindings/Forgets";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { Moving } from "../../ipc/bindings/Moving";
import type { Reason } from "../../ipc/bindings/Reason";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";

/** What the trash holds: when each went, and the folder it left, named as it was then. */
export type Trashing = { at: number; folders: Crumb[]; home: SourceSummary };
export const trashed = new Map<number, Trashing>();

/** What every restore forgets of the Trash, as Archive added since with three files there;
 * `unknown` has asking what it forgets fail. */
export type Forgetting = { forgets: Forgets; unknown?: boolean };

/** What the mock sets afresh rather than changes in place, for any of its files to set. */
export const state = {
  nextFolderId: 100,
  nextMoveJob: 8000,
  backups: [] as Backup[],
  backupsKept: 7,
  launchRefusal: null as Reason | null,
  forgetting: null as Forgetting | null,
  /** Files the Recycle Bin refuses when Delete sends them there. */
  binRefuses: new Set<number>(),
  /** Files permanently deleted, which only a test's reset brings back. */
  goneForGood: [] as ItemRow[],
  /** Folders deleted with nothing journalled, every file in them permanently deleted. */
  foldersGoneForGood: [] as { node: FolderNode; parent: number }[],
  /** Files and folders open in another app, by name, which a move leaves where they are. */
  staysPut: new Set<string>(),
  undoFailing: false,
  lookupFailing: false,
  redoFailing: false,
  redoStopsAfter: null as number | null,
  redoStays: 0,
  /** The source the walk is reading, while one runs, and how many walks have ended. */
  walkedSource: null as number | null,
  walks: 0,
  /** Thumbnails still to make, how many jobs are done, and what was made since the last report. */
  thumbsLeft: 0,
  completed: 0,
  thumbed: [] as number[],
};

/** Trashed files emptied from the bin outside the app, which an undo still finds gone. */
export const emptiedOutside = new Set<number>();
/** Files on a drive with no Recycle Bin, by the drive's name. `?no-bin` puts Cairo's on one. */
export const binless = new Map<number, string>();
/** Folders on such a drive, so what is copied or restored into them is on it too. */
export const binlessFolders = new Map<number, string>();
/** Files that would not go when permanently deleted, as one open in another app. */
export const undeletable = new Set<number>();
/** Folders open in another app, whose directory will not go though what is in it does. */
export const heldOpen = new Set<number>();

/** The lines of the jobs under way, as `index_progress` reports them. */
export const moving = new Map<number, Moving>();
export const exporting = new Map<number, Exporting>();
export const deleting = new Map<number, Deleting>();
/** How to cancel each move, and each undo or redo that moves files, by its job. */
export const cancelMoves = new Map<number, () => void>();
