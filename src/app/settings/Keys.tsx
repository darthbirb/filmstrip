import type { DestinationKey } from "../../ipc/bindings/DestinationKey";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { removeDestinationKey } from "../../ipc/commands";
import { countText } from "../../ui/Count";
import { DismissButton } from "../../ui/DismissButton";
import { KeyChip } from "../../ui/KeyChip";
import { PlaceButton } from "../../ui/PlaceButton";
import { failed } from "../failure";
import { DIGITS } from "../keys";
import { refreshIndex, useIndex } from "../navigation/index-store";
import { MovePickerHost, openMovePicker } from "../pane/move-picker";
import { saidPath, sortingDetail } from "../sorting-box";

/**
 * All ten destination keys, bound or free, so which are left is read at a glance: each its
 * folder as a button that picks another, its count, and the way to free it. DECISIONS.md
 * "Destination keys".
 */
export function Keys() {
  const { keys, sources } = useIndex();
  return (
    <>
      <div className="flex flex-col rounded-control bg-inset inset-ring inset-ring-line-control">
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
  const choose = (element: HTMLElement) =>
    openMovePicker({
      binding: digit,
      folderId: held && !held.gone ? held.folderId : null,
      anchor: { element },
      inDialog: true,
    });
  return (
    <div className="flex min-h-toolbar items-center gap-2.5 border-line py-1.5 pr-1.5 pl-3 not-first:border-t">
      <KeyChip digit={digit} broken={held?.gone} />
      {held ? (
        <PlaceButton
          label={name}
          // Where it was, for one that has gone: an undo of the delete brings it back.
          detail={
            held.gone ? (parent ? `gone from ${parent}` : "gone") : where(said, held, sources)
          }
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
      {/* At least the column's width, and as wide as two figures need. */}
      <span className="min-w-count shrink-0 text-right text-fg-dim text-small tabular-nums">
        {held && !held.gone ? countText({ own: held.itemCount, all: held.allCount }) : ""}
      </span>
      {held ? (
        <DismissButton
          label={`Remove Key ${digit}`}
          title="Remove Key"
          onClick={() =>
            void removeDestinationKey(digit)
              .then(() => refreshIndex())
              .catch(failed(`Could not take key ${digit} off ${name}.`))
          }
        />
      ) : (
        <span aria-hidden="true" className="size-control shrink-0" />
      )}
    </div>
  );
}

/** The quiet words after a key's folder, as Move to… says them. */
function where(said: readonly string[], held: DestinationKey, sources: readonly SourceSummary[]) {
  const source = sources.find((one) => one.id === held.sourceId);
  const which = source?.kind === "sorting" ? sortingDetail(source, sources) : undefined;
  if (said.length === 1) return which;
  const parent = said.at(-2);
  return said.length === 2 && which ? `${parent} · ${which}` : parent;
}
