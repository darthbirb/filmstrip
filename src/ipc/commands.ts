import { invoke } from "@tauri-apps/api/core";
import type { AddOutcome } from "./bindings/AddOutcome";
import type { AskedDrive } from "./bindings/AskedDrive";
import type { AskedFolder } from "./bindings/AskedFolder";
import type { Backup } from "./bindings/Backup";
import type { Batch } from "./bindings/Batch";
import type { BinlessDrive } from "./bindings/BinlessDrive";
import type { Carried } from "./bindings/Carried";
import type { Contents } from "./bindings/Contents";
import type { CopyStart } from "./bindings/CopyStart";
import type { Counted } from "./bindings/Counted";
import type { Coverage } from "./bindings/Coverage";
import type { CoverChoice } from "./bindings/CoverChoice";
import type { DestinationKey } from "./bindings/DestinationKey";
import type { EffectiveTag } from "./bindings/EffectiveTag";
import type { ExportStart } from "./bindings/ExportStart";
import type { Failure } from "./bindings/Failure";
import type { FavouritePlace } from "./bindings/FavouritePlace";
import type { Filled } from "./bindings/Filled";
import type { Filling } from "./bindings/Filling";
import type { FolderDeleted } from "./bindings/FolderDeleted";
import type { FolderDetail } from "./bindings/FolderDetail";
import type { FolderEntry } from "./bindings/FolderEntry";
import type { FolderHolds } from "./bindings/FolderHolds";
import type { FolderMade } from "./bindings/FolderMade";
import type { FolderNode } from "./bindings/FolderNode";
import type { FolderStatus } from "./bindings/FolderStatus";
import type { Forgets } from "./bindings/Forgets";
import type { ItemDetail } from "./bindings/ItemDetail";
import type { ItemRow } from "./bindings/ItemRow";
import type { ItemsGone } from "./bindings/ItemsGone";
import type { ItemsMoved } from "./bindings/ItemsMoved";
import type { ItemsRestored } from "./bindings/ItemsRestored";
import type { ItemsTrashed } from "./bindings/ItemsTrashed";
import type { KeyClashFor } from "./bindings/KeyClashFor";
import type { LabelOffer } from "./bindings/LabelOffer";
import type { LibraryTotals } from "./bindings/LibraryTotals";
import type { Looked } from "./bindings/Looked";
import type { Naming } from "./bindings/Naming";
import type { Plan } from "./bindings/Plan";
import type { Progress } from "./bindings/Progress";
import type { Reading } from "./bindings/Reading";
import type { Reason } from "./bindings/Reason";
import type { Restored } from "./bindings/Restored";
import type { Scope } from "./bindings/Scope";
import type { SearchOutcome } from "./bindings/SearchOutcome";
import type { Shelved } from "./bindings/Shelved";
import type { Sort } from "./bindings/Sort";
import type { SourceKind } from "./bindings/SourceKind";
import type { SourceSummary } from "./bindings/SourceSummary";
import type { Suggestions } from "./bindings/Suggestions";
import type { TagOffer } from "./bindings/TagOffer";
import type { Theme } from "./bindings/Theme";
import type { ToDelete } from "./bindings/ToDelete";
import type { ToEmpty } from "./bindings/ToEmpty";
import type { Trashed } from "./bindings/Trashed";
import type { Undoing } from "./bindings/Undoing";
import type { Vocabulary } from "./bindings/Vocabulary";
import type { ZipPick } from "./bindings/ZipPick";
import { FIRST_SORT } from "./sort";

// One wrapper per Rust command, each typed invoke on one line: a Rust test reads this file.
// DEVELOPMENT.md "The command boundary".

/** What a failed command rejects with; `kind` mirrors `AppError::kind` in Rust. */
export type AppError = {
  kind: "io" | "db" | "json" | "invalid" | "media" | "refused";
  /** Why, in terms the interface words itself: what the error said went to the log. */
  reason: Reason;
};

export const listSources = () => invoke<SourceSummary[]>("list_sources");

export const addSource = (root: string, kind: SourceKind, title?: string) =>
  invoke<AddOutcome>("add_source", { root, kind, title });

export const pickFolder = () => invoke<string | null>("pick_folder");

export const renameSource = (id: number, title: string) =>
  invoke<void>("rename_source", { id, title });

export const setSourceKind = (id: number, kind: SourceKind) =>
  invoke<void>("set_source_kind", { id, kind });

export const revealSource = (id: number) => invoke<void>("reveal_source", { id });

export const removeSource = (id: number) => invoke<void>("remove_source", { id });

export const revealFolder = (folderId: number) => invoke<void>("reveal_folder", { folderId });

export const revealHeld = (folderId: number) => invoke<void>("reveal_held", { folderId });

export const readFolderAgain = (folderId: number) =>
  invoke<void>("read_folder_again", { folderId });

export const createFolder = (parentId: number, title: string) =>
  invoke<FolderMade>("create_folder", { parentId, title });

/** Makes a folder and puts `filling` in it as one act; nothing is left of it when none could go. */
export const fillNewFolder = (parentId: number, title: string, filling: Filling) =>
  invoke<Filled>("fill_new_folder", { parentId, title, filling });

export const renameFolder = (folderId: number, title: string) =>
  invoke<Batch | null>("rename_folder", { folderId, title });

export const moveFolder = (folderId: number, parentId: number) =>
  invoke<Batch | null>("move_folder", { folderId, parentId });

export const moveItems = (itemIds: number[], folderId: number) =>
  invoke<ItemsMoved>("move_items", { itemIds, folderId });

export const renameItem = (itemId: number, name: string) =>
  invoke<Batch | null>("rename_item", { itemId, name });

export const trashItems = (itemIds: number[], asked: number) =>
  invoke<ItemsTrashed>("trash_items", { itemIds, asked });

export const binlessItems = (itemIds: number[]) =>
  invoke<BinlessDrive[]>("binless_items", { itemIds });

export const deleteForGood = (itemIds: number[], drives: readonly AskedDrive[]) =>
  invoke<ItemsGone>("delete_for_good", { itemIds, drives });

export const restoreItems = (itemIds: number[], folderId: number | null) =>
  invoke<ItemsRestored>("restore_items", { itemIds, folderId });

export const folderFileCount = (folderId: number) =>
  invoke<number>("folder_file_count", { folderId });

/** Asked `again`, by Retry or by an answer that found another file, it opens each file to read it. */
export const folderToDelete = (folderId: number, again = false) =>
  invoke<ToDelete>("folder_to_delete", { folderId, again });

/** With what was `asked` about, nothing goes once the folder holds another file. */
export const deleteFolder = (
  folderId: number,
  contents: Contents | null,
  asked: AskedFolder | null = null,
) => invoke<FolderDeleted>("delete_folder", { folderId, contents, asked });

export const undoLast = () => invoke<Undoing | null>("undo_last");

export const undoBatch = (batchId: string) => invoke<Undoing>("undo_batch", { batchId });

export const canUndo = (batchId: string) => invoke<boolean>("can_undo", { batchId });

export const actToUndo = (batchId: string | null) =>
  invoke<Batch | null>("act_to_undo", { batchId });

export const redoLast = () => invoke<Undoing | null>("redo_last");

export const redoBatch = (batchId: string) => invoke<Undoing>("redo_batch", { batchId });

export const actToRedo = (batchId: string | null) =>
  invoke<Batch | null>("act_to_redo", { batchId });

export const canRedo = (batchId: string) => invoke<boolean>("can_redo", { batchId });

export const clipboardFiles = () => invoke<Carried | null>("clipboard_files");

export const countCarried = (paths: string[]) => invoke<Carried>("count_carried", { paths });

export const pasteFiles = (folderId: number) => invoke<CopyStart>("paste_files", { folderId });

export const dropFiles = (folderId: number, paths: string[]) =>
  invoke<CopyStart>("drop_files", { folderId, paths });

export const cancelCopy = (jobId: number) => invoke<boolean>("cancel_copy", { jobId });

export const cancelMove = (jobId: number) => invoke<boolean>("cancel_move", { jobId });

export const cancelDelete = (jobId: number) => invoke<boolean>("cancel_delete", { jobId });

export const exportPlan = (scope: Scope) => invoke<Plan>("export_plan", { scope });

export const pickExportZip = (name: string, dir: string | null) =>
  invoke<ZipPick>("pick_export_zip", { name, dir });

export const startExport = (scope: Scope, naming: Naming, path: string) =>
  invoke<ExportStart>("start_export", { scope, naming, path });

export const cancelExport = (jobId: number) => invoke<boolean>("cancel_export", { jobId });

export const revealPath = (path: string) => invoke<void>("reveal_path", { path });

export const folderChildren = (folderId: number) =>
  invoke<FolderNode[]>("folder_children", { folderId });

export const listFolders = () => invoke<FolderEntry[]>("list_folders");

export const setFolderFavorite = (folderId: number, favorite: boolean) =>
  invoke<void>("set_folder_favorite", { folderId, favorite });

export const folderDetail = (folderId: number) =>
  invoke<FolderDetail | null>("folder_detail", { folderId });

export const setFolderStatus = (folderId: number, status: FolderStatus | null) =>
  invoke<void>("set_folder_status", { folderId, status });

export const setFolderNote = (folderId: number, note: string | null) =>
  invoke<void>("set_folder_note", { folderId, note });

export const folderCoverChoices = (folderId: number) =>
  invoke<CoverChoice[]>("folder_cover_choices", { folderId });

export const setFolderCover = (folderId: number, itemId: number | null) =>
  invoke<void>("set_folder_cover", { folderId, itemId });

export const tagOffers = (typed: string) => invoke<TagOffer[]>("tag_offers", { typed });

export const addFolderTag = (folderId: number, value: string) =>
  invoke<void>("add_folder_tag", { folderId, value });

export const removeFolderTag = (folderId: number, tagId: number) =>
  invoke<void>("remove_folder_tag", { folderId, tagId });

export const labelKeyOffers = (typed: string) =>
  invoke<LabelOffer[]>("label_key_offers", { typed });

export const labelValueOffers = (key: string, typed: string) =>
  invoke<LabelOffer[]>("label_value_offers", { key, typed });

export const setFolderLabel = (folderId: number, key: string, value: string) =>
  invoke<void>("set_folder_label", { folderId, key, value });

export const favouritePlaces = () => invoke<FavouritePlace[]>("favourite_places");

export const destinationKeys = () => invoke<DestinationKey[]>("destination_keys");

export const setDestinationKey = (key: string, folderId: number) =>
  invoke<void>("set_destination_key", { key, folderId });

export const removeDestinationKey = (key: string) =>
  invoke<void>("remove_destination_key", { key });

export const folderItems = (folderId: number, sort: Sort = FIRST_SORT) =>
  invoke<ItemRow[]>("folder_items", { folderId, sort });

export const folderHolds = (folderId: number) => invoke<FolderHolds>("folder_holds", { folderId });

export const itemTags = (itemId: number) => invoke<EffectiveTag[]>("item_tags", { itemId });

export const addItemTag = (itemId: number, value: string) =>
  invoke<void>("add_item_tag", { itemId, value });

export const removeItemTag = (itemId: number, tagId: number) =>
  invoke<void>("remove_item_tag", { itemId, tagId });

export const selectionTagCoverage = (itemIds: number[]) =>
  invoke<Coverage>("selection_tag_coverage", { itemIds });

export const addItemsTag = (itemIds: number[], value: string) =>
  invoke<Batch | null>("add_items_tag", { itemIds, value });

export const removeItemsTag = (itemIds: number[], tagId: number) =>
  invoke<Batch | null>("remove_items_tag", { itemIds, tagId });

export const listTags = () => invoke<Vocabulary>("list_tags");

export const renameTag = (tagId: number, value: string) =>
  invoke<Batch | null>("rename_tag", { tagId, value });

export const mergeTags = (fromId: number, intoId: number) =>
  invoke<Batch | null>("merge_tags", { fromId, intoId });

export const deleteTag = (tagId: number) => invoke<Batch | null>("delete_tag", { tagId });

export const labelKeyClashes = (key: string) => invoke<KeyClashFor[]>("label_key_clashes", { key });

export const renameLabelKey = (key: string, to: string) =>
  invoke<Batch | null>("rename_label_key", { key, to });

export const mergeLabelKeys = (key: string, into: string) =>
  invoke<Batch | null>("merge_label_keys", { key, into });

export const deleteLabelKey = (key: string) => invoke<Batch | null>("delete_label_key", { key });

export const renameLabelValue = (tagId: number, value: string) =>
  invoke<Batch | null>("rename_label_value", { tagId, value });

export const mergeLabelValues = (fromId: number, intoId: number) =>
  invoke<Batch | null>("merge_label_values", { fromId, intoId });

export const deleteLabelValue = (tagId: number) =>
  invoke<Batch | null>("delete_label_value", { tagId });

export const itemDetail = (itemId: number) => invoke<ItemDetail | null>("item_detail", { itemId });

/** Several items in full, in the order asked, with `null` for each one gone. */
export const itemsDetail = (itemIds: readonly number[]) =>
  invoke<(ItemDetail | null)[]>("items_detail", { itemIds });

export const itemPath = (itemId: number) => invoke<string | null>("item_path", { itemId });

export const sortingItems = (sort: Sort = FIRST_SORT) =>
  invoke<ItemRow[]>("sorting_items", { sort });

export const trashListing = () => invoke<Trashed[]>("trash_listing");

/** Settles the Trash with the Recycle Bin: what was emptied from it outside the app, or put back. */
export const lookInBin = () => invoke<Looked>("look_in_bin");

/** The files in the Trash as Empty Trash… asks about them, and what they weigh. */
export const trashToEmpty = () => invoke<ToEmpty>("trash_to_empty");

/** Empties the files counted that are still in the Trash as a job, whose line counts them. */
export const emptyTrash = (counted: Counted[]) => invoke<number>("empty_trash", { counted });

export const libraryTotals = () => invoke<LibraryTotals>("library_totals");

export const readQuery = (text: string) => invoke<Reading>("read_query", { text });

export const search = (query: string, sort: Sort = FIRST_SORT) =>
  invoke<SearchOutcome>("search", { query, sort });

export const searchSuggestions = (scope: string | null, text: string) =>
  invoke<Suggestions>("search_suggestions", { scope, text });

export const setItemFavorite = (itemIds: number[], favorite: boolean) =>
  invoke<void>("set_item_favorite", { itemIds, favorite });

export const revealItem = (itemId: number) => invoke<void>("reveal_item", { itemId });

export const openItem = (itemId: number) => invoke<void>("open_item", { itemId });

export const copyItems = (itemIds: number[]) => invoke<void>("copy_items", { itemIds });

export const copyItemPaths = (itemIds: number[]) => invoke<void>("copy_item_paths", { itemIds });

export const startIndex = () => invoke<void>("start_index");

export const indexProgress = () => invoke<Progress>("index_progress");

export const indexFailures = () => invoke<Failure[]>("index_failures");

export const retryFailedJobs = () => invoke<number>("retry_failed_jobs");

export const uiPreferences = () => invoke<unknown>("ui_preferences");

export const setUiPreferences = (preferences: unknown) =>
  invoke<void>("set_ui_preferences", { preferences });

export const dressWindow = (theme: Theme) => invoke<void>("dress_window", { theme });

export const setInterfaceSize = (size: number) => invoke<void>("set_interface_size", { size });

export const listBackups = () => invoke<Shelved>("list_backups");

export const backUpNow = () => invoke<Backup | null>("back_up_now");

export const restoreBackup = (name: string) => invoke<Restored>("restore_backup", { name });

export const restoreForgets = (name: string) => invoke<Forgets>("restore_forgets", { name });

export const setBackupsKept = (kept: number) => invoke<void>("set_backups_kept", { kept });

export const launchBackupRefusal = () => invoke<Reason | null>("launch_backup_refusal");
