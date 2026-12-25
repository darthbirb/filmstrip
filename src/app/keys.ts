import { useEffect } from "react";

import { copyItemPaths, itemDetail } from "../ipc/commands";
import type { Key } from "../ui/tooltip";
import { failed } from "./failure";
import { inTrash } from "./grid/place-items";
import { getChecked, getSelection } from "./grid/selection";
import { keyIsFree } from "./key-free";
import { setNews } from "./navigation/foot-slot";
import { getIndex } from "./navigation/index-store";
import { deleteFiles } from "./pane/delete";
import { moveFiles } from "./pane/move-picker";
import { getPaneSet } from "./pane/pane-store";
import { copyFiles } from "./paste/clipboard";
import { getPlace } from "./place";
import { saidPath } from "./sorting-box";
import { copiedFailed, deletedFailed, movedFailed, nameOrCount, pathsFailed } from "./undo/lines";

// Destination keys: the ten digits, each bound to a folder a press moves files into.
// DECISIONS.md "Destination keys".

/** The keys in the order they sit on the keyboard, 1 to 9 then 0. */
export const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const;

/** The digit a key is, on the top row or the number pad, whatever the layout types there. */
function digitOf(event: KeyboardEvent) {
  const found = /^(?:Digit|Numpad)(\d)$/.exec(event.code);
  return found?.[1] ?? null;
}

/**
 * A digit moves what is checked, or the pane's file when nothing is, to the folder it is bound
 * to. It does nothing in a field, over a menu, a question or Settings, or in the Trash; held, it
 * moves once.
 */
export function useDestinationKeys() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const digit = digitOf(event);
      if (digit === null || event.repeat || !keyIsFree(event)) return;
      if (getPlace()?.kind === "trash") return;
      event.preventDefault();
      void press(digit);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export type FileKey = "delete" | "copy" | "copyPath";

function fileKeyOf(event: KeyboardEvent): FileKey | null {
  if (event.altKey || event.metaKey) return null;
  if (event.key === "Delete" && !event.ctrlKey && !event.shiftKey) {
    return event.repeat ? null : "delete";
  }
  if (event.key.toLowerCase() !== "c" || !event.ctrlKey) return null;
  return event.shiftKey ? "copyPath" : "copy";
}

/**
 * Explorer's keys for files: Delete, Ctrl+C and Ctrl+Shift+C do what the bar's Delete, Copy and
 * Copy as Path do, to what is checked, or the pane's file when nothing is. Held, Delete deletes
 * once.
 */
export function useFileKeys() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = fileKeyOf(event);
      if (key === null || !keyIsFree(event, { modifiers: true })) return;
      event.preventDefault();
      void actOn(key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

const WRITTEN: Record<FileKey, Key> = {
  delete: "Delete",
  copy: "Ctrl+C",
  copyPath: "Ctrl+Shift+C",
};

/** The key a row or a button for these files names: none while a press would act on any others. */
export function fileKey(key: FileKey, ids: readonly number[]): Key | null {
  const chosen = chosenIds();
  if (!chosen || chosen.length === 0 || chosen.length !== ids.length) return null;
  return chosen.every((id, at) => id === ids[at]) ? WRITTEN[key] : null;
}

const oneFailed = (key: FileKey) => {
  if (key === "delete") return deletedFailed(1);
  return key === "copy" ? copiedFailed(1) : pathsFailed(1);
};

async function actOn(key: FileKey) {
  const chosen = await chosenFiles(oneFailed(key));
  // A trashed file goes only by Restore, as the bar in the Trash has nothing else.
  if (!chosen || chosen.files.length === 0 || chosen.files.every(inTrash)) return;
  const ids = chosen.files.map((file) => file.id);
  const what = nameOrCount(chosen.files);
  if (key === "delete") await deleteFiles(ids);
  else if (key === "copy") await copyFiles(ids).catch(failed(copiedFailed(what)));
  else await copyItemPaths(ids).catch(failed(pathsFailed(what)));
}

/** What is checked, else the pane's one file; null when the pane shows several and none is checked. */
function chosenIds(): readonly number[] | null {
  const { ids } = getSelection();
  if (ids.length > 0) return ids;
  const shown = getPaneSet();
  return shown.length > 1 ? null : shown;
}

/** The files behind those ids. `what` says what could not be done when the pane's cannot be read. */
async function chosenFiles(what: string) {
  const ids = chosenIds();
  if (!ids) return null;
  const { checked, listed } = getChecked();
  if (getSelection().ids.length > 0) return { files: checked };
  const [shown] = ids;
  const file =
    shown === undefined
      ? null
      : (listed.find((row) => row.id === shown) ?? (await itemDetail(shown).catch(failed(what))));
  return { files: file ? [file] : [] };
}

/** A press of one key, answered as Artboards › Destination keys draws each case. */
export async function press(digit: string) {
  const { keys, sources } = getIndex();
  const bound = keys.find((one) => one.key === digit);
  // A key with no folder means nothing yet, like any key the app does not use.
  if (!bound) return;
  const said = saidPath(bound.path, bound.sourceId, sources ?? []);
  const name = said.at(-1) ?? "";
  if (bound.gone) {
    const parent = said.at(-2);
    setNews({
      kind: "keyRefused",
      line: `Key ${digit} has no folder.`,
      detail: parent ? `${name} has gone from ${parent}.` : `${name} has gone.`,
    });
    return;
  }
  const chosen = await chosenFiles(movedFailed(1, name));
  // A pane showing several has no one file for a key to move, as it has no bar.
  if (!chosen) {
    setNews({
      kind: "keyRefused",
      line: `The pane shows ${getPaneSet().length} files.`,
      detail: `Check the ones to move to ${name}.`,
    });
    return;
  }
  const going = chosen.files;
  // A trashed file among a search's results goes only by Restore, as in the Trash.
  if (going.length === 0 || going.every(inTrash)) return;
  if (going.every((file) => file.folderId === bound.folderId)) {
    setNews({ kind: "keyRefused", line: `Already in ${name}.` });
    return;
  }
  const to = { id: bound.folderId, title: name };
  await moveFiles(
    going.map((file) => file.id),
    to,
  );
}
