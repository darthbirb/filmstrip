import type { FolderEntry } from "../../ipc/bindings/FolderEntry";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Stayed } from "../../ipc/bindings/Stayed";
import { restoreItems } from "../../ipc/commands";
import { sayFailed } from "../failure";
import { libraryChanged } from "../library";
import { actLine, restoredBannerLine, restoredFailed } from "../undo/lines";
import { showReport } from "../undo/report-store";
import { afterAct } from "../undo/undo";
import { moveOn, moveOnFrom } from "./move-on";

/**
 * Takes files out of the Trash, to where each came from or to a folder picked, and says what
 * happened: the line at the foot for what came back, the banner over the grid for what did not.
 * The pane moves on from a file that left the place it was shown in. DECISIONS.md "Undo".
 */
export async function restoreFiles(
  itemIds: number[],
  to: FolderEntry | null = null,
  earlier: readonly Stayed[] = [],
) {
  const pane = await moveOnFrom(itemIds);
  const done = await restoreItems(itemIds, to?.id ?? null).catch((error: unknown) => {
    sayFailed(restoredFailed(itemIds.length, to?.title ?? null), error);
    return null;
  });
  if (!done) return;
  const { batch, report } = done;
  if (batch) afterAct(batch, actLine(batch, report.refused));
  const left = report.refused.filter((row) => row.at.kind !== "recycleBin");
  const gone = [...earlier, ...report.refused.filter((row) => row.at.kind === "recycleBin")];
  const rows = [...left, ...gone];
  const whole = report.restored + rows.length;
  const [first] = rows;
  if (first) {
    // Where they were going: the folder picked, where the ones that came back went, or where
    // the one that stayed could not go.
    const went = batch?.act.kind === "restore" ? batch.act.to : null;
    const where = to?.title ?? went ?? placeOf(first.reason);
    const one = whole === 1 ? first.name : undefined;
    showReport({
      sentence: restoredBannerLine(report.restored, whole, where, to === null, one),
      rows,
      inTrash: "restoreTo",
      retry:
        left.length > 0
          ? () =>
              void restoreFiles(
                left.map((row) => row.id),
                to,
                gone,
              )
          : undefined,
    });
  } else {
    showReport(null);
  }
  if (pane.origin?.kind === "trash") moveOn(pane, report.refused);
  await libraryChanged();
}

function placeOf(reason: Reason) {
  if (reason.kind === "folderGone") return reason.name;
  if (reason.kind === "nameTaken" || reason.kind === "goneFromBin") return reason.place;
  return null;
}
