import type { MouseEvent, ReactNode } from "react";

import type { Matched } from "../ipc/bindings/Matched";
import { files } from "../lib/format";
import { Glyph } from "./Glyph";
import { KINDS } from "./kinds";
import { Upright } from "./Upright";

type Props = {
  title: string;
  /** Every file at or below it. */
  count: number;
  /** The folders above it, its source's first. */
  above: readonly string[];
  matched: Matched;
  /** The picture that stands for it, as a URL the window can load. */
  cover?: string;
  onOpen: () => void;
  /** Its folder's menu, from a right-click or the menu key on the card. */
  onMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** Asks the same question again inside this folder. */
  onScope: () => void;
};

const COVER = "h-card-cover-height w-card-cover shrink-0";

/**
 * A folder a search found: its cover, its name, where it is and what it holds, and what it
 * matched on. Two targets: the card is the folder, so a click goes into it; the glass is the
 * search, so a click asks again inside it. DESIGN.md "Components".
 */
export function FolderCard({
  title,
  count,
  above,
  matched,
  cover,
  onOpen,
  onMenu,
  onScope,
}: Props) {
  return (
    <div className="@container relative w-card max-w-full shrink-0">
      <button
        type="button"
        title={`Open ${title}`}
        onClick={onOpen}
        onContextMenu={onMenu}
        className={`focus-ring raise raise-card flex w-full @max-card:flex-col scroll-my-grid-inset gap-3 rounded-overlay p-2.5 text-left ${KINDS.plain}`}
      >
        <span className={COVER} />
        <span className="flex min-w-0 max-w-full flex-1 flex-col gap-0.75 pr-10 text-fg-mid @max-card:pr-0 text-small">
          <span className="truncate text-fg text-heading">{title}</span>
          <span className="flex min-w-0 items-center">
            {above.length > 0 && (
              <>
                <span className="truncate">in {above.join(" › ")}</span>
                <span className="shrink-0">
                  <Upright />
                </span>
              </>
            )}
            <span className="shrink-0 tabular-nums">{files(count)}</span>
          </span>
          <Match matched={matched} />
        </span>
      </button>
      {/* Beside the button, not in it: a picture never moves, and the card lifts and goes down. */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-2.5 left-2.5 grid place-items-center overflow-clip rounded-box border-(length:--outline) border-line bg-wash text-fg-dim text-glyph-none ${COVER}`}
      >
        {cover && (
          <img
            src={cover}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full object-cover"
          />
        )}
        {count === 0 && !cover && <Glyph name="noCover" />}
      </span>
      {/* A button cannot hold a button. */}
      <button
        type="button"
        title="Search in Folder"
        aria-label={`Search in ${title}`}
        onClick={onScope}
        className="focus-ring absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-box text-fg-mid text-glyph transition-colors duration-(--motion-quick) hover:ground-chosen hover:text-fg motion-reduce:transition-none"
      >
        <Glyph name="search" />
      </button>
    </div>
  );
}

/** What it matched on, as words: "Name: cairo", "Label location: cairo". */
function Match({ matched }: { matched: Matched }) {
  if (matched.kind === "name") return <Said by="Name" value={matched.value} />;
  if (matched.kind === "tag") return <Said by="Tag" value={matched.value} />;
  return <Said by={<>Label {matched.key}</>} value={matched.value} />;
}

function Said({ by, value }: { by: ReactNode; value: string }) {
  return (
    <span className="flex min-w-0 gap-1">
      <span className="flex max-w-1/2 shrink-0">
        <span className="truncate">{by}</span>
        {/* Drawn and not read, so the card's name stays plain words. */}
        <span aria-hidden="true">:</span>{" "}
      </span>
      <span className="truncate font-bold text-fg">{value}</span>
    </span>
  );
}
