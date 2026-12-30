import { lookInBin } from "../../ipc/commands";
import { unasked } from "../failure";
import { libraryChanged } from "../library";
import { getPlace, whenPlaceChanges } from "../place";
import { settleLine } from "../undo/undo";

/**
 * Settles the Trash with the Recycle Bin each time the Trash opens: what was emptied from the bin
 * outside the app leaves it, and what was put back from Explorer is restored.
 * DECISIONS.md "The Trash is the Recycle Bin".
 */
export function watchTrashOpening() {
  let inTrash = getPlace()?.kind === "trash";
  return whenPlaceChanges(() => {
    const now = getPlace()?.kind === "trash";
    if (now && !inTrash) void settleTrash();
    inTrash = now;
  });
}

/**
 * Looks in the bin, and has the library look again when that changed anything: once the window
 * has opened, and each time the Trash opens.
 */
export async function settleTrash() {
  const looked = await lookInBin().catch(unasked);
  if (!looked || looked.retired + looked.restored === 0) return;
  await libraryChanged();
  await settleLine();
}
