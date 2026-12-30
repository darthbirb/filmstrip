import type { DestinationKey } from "../../ipc/bindings/DestinationKey";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { removeDestinationKey } from "../../ipc/commands";
import { DismissButton } from "../../ui/DismissButton";
import { KeyChip } from "../../ui/KeyChip";
import { PlaceButton } from "../../ui/PlaceButton";
import { BOX } from "../../ui/surface";
import { failed } from "../failure";
import { DIGITS } from "../keys";
import { refreshIndex, useIndex } from "../navigation/index-store";
import { MovePickerHost, openMovePicker } from "../pane/move-picker";
import { saidPath, saidWhere } from "../sorting-box";

/**
 * All ten destination keys, bound or free, so which are left is read at a glance: each its
 * folder as a button that picks another, and the way to free it. DECISIONS.md "Destination keys".
 */
export function Keys() {
  const { keys, sources } = useIndex();
  return (
    <>
      <div className="flex flex-col gap-2.5">
        {DIGITS.map((digit) => (
          <KeyRow
            key={digit}
            digit={digit}
            held={keys.find((one) => one.key === digit)}
            sources={sources ?? []}
          />
        ))}
      </div>
      <MovePickerHost inDialog />
    </>
  );
}

type RowProps = { digit: string; held?: DestinationKey; sources: readonly SourceSummary[] };

function KeyRow({ digit, held, sources }: RowProps) {
  const said = held ? saidPath(held.path, held.sourceId, sources) : [];
  const name = said.at(-1) ?? "";
  const parent = said.at(-2);
  const where = held ? saidWhere(said, held.sourceId, sources) : undefined;
  const choose = (element: HTMLElement) =>
    openMovePicker({
      binding: digit,
      folderId: held && !held.gone ? held.folderId : null,
      anchor: { element },
      inDialog: true,
    });
  return (
    <div
      className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 px-2.5 py-2 ${BOX}`}
    >
      <KeyChip digit={digit} broken={held?.gone} />
      <span className="flex min-w-0 narrow:col-span-full narrow:row-start-2">
        {held ? (
          <PlaceButton
            label={name}
            // Where it was, for one that has gone: an undo of the delete brings it back.
            detail={held.gone ? (parent ? `gone from ${where}` : "gone") : where}
            broken={held.gone}
            onClick={(event) => choose(event.currentTarget)}
          />
        ) : (
          <PlaceButton
            label="Choose Folder…"
            empty
            onClick={(event) => choose(event.currentTarget)}
          />
        )}
      </span>
      {/* Its place is kept, so the folders are as wide on every row. */}
      <span className="col-start-3 row-start-1 size-control">
        {held && (
          <DismissButton
            label={`Remove Key ${digit}`}
            title="Remove Key"
            onClick={() =>
              void removeDestinationKey(digit)
                .then(() => refreshIndex())
                .catch(failed(`Could not take key ${digit} off ${name}.`))
            }
          />
        )}
      </span>
    </div>
  );
}
