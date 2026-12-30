import { type CSSProperties, Fragment, useLayoutEffect, useRef } from "react";

import type { Suggestion } from "../../ipc/bindings/Suggestion";
import type { SuggestionKind } from "../../ipc/bindings/SuggestionKind";
import { Glyph } from "../../ui/Glyph";
import type { GlyphName } from "../../ui/glyphs";
import { MARKS } from "../../ui/kinds";
import { OPTION, RULE, SURFACE, UNDER } from "../../ui/surface";
import { TermChip } from "../../ui/TermChip";

const KINDS: Record<SuggestionKind, { glyph: GlyphName; filled?: boolean; word: string }> = {
  words: { glyph: "words", word: "Words" },
  folder: { glyph: "folder", filled: true, word: "Folder" },
  tag: { glyph: "tag", word: "Tag" },
  label: { glyph: "label", word: "Label" },
};

type Props = {
  id: string;
  /** The field's anchor name: the list hangs under it, at its width. */
  anchor: string;
  rows: readonly Suggestion[];
  /** The words in the field, which the Words row runs as they are. */
  typed: string;
  /** The row ↓ and ↑ stand on; none until one of them is pressed. */
  chosen: number | null;
  onPick: (row: Suggestion) => void;
};

/** What a row writes, drawn as the field will show it once it is written. */
function Term({ row, typed }: { row: Suggestion; typed: string }) {
  if (row.shape.kind === "path") {
    const { titles } = row.shape;
    return (
      <>
        {titles.length > 1 && (
          <span className="min-w-0 truncate text-fg-dim">{titles.slice(0, -1).join(" › ")} ›</span>
        )}
        <span className="shrink-0">{titles.at(-1)}</span>
      </>
    );
  }
  if (row.shape.kind === "text") return <span className="truncate">{typed}</span>;
  return <TermChip shape={row.shape} text={row.text} />;
}

/**
 * The list under the search field: a term a row, its kind said at the row's end. The caret stays
 * in the field, so a row is pressed or chosen and never focused. Components › "The field holds the query".
 */
export function Suggestions({ id, anchor, rows, typed, chosen, onPick }: Props) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.showPopover();
  }, []);
  useLayoutEffect(() => {
    if (chosen !== null) {
      document.getElementById(`${id}-${chosen}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [id, chosen]);

  return (
    <div
      ref={list}
      id={id}
      popover="manual"
      role="listbox"
      aria-label="Suggestions"
      style={
        {
          positionAnchor: anchor,
          top: "anchor(bottom)",
          left: "anchor(left)",
          width:
            "max(anchor-size(width), min(var(--spacing-offers), 100dvw - 2 * var(--spacing-tile-inset)))",
          positionTryFallbacks: "flip-inline, --slide-across",
        } as CSSProperties
      }
      // A list that scrolls would be a stop of its own for Tab, which the field takes.
      tabIndex={-1}
      className={`max-h-[calc(100dvh-var(--spacing-caption)-var(--spacing-tile-gap)-2*var(--drop))] overflow-y-auto overflow-x-clip ${UNDER.start} ${SURFACE}`}
    >
      {rows.map((row, index) => (
        <Fragment key={`${row.kind} ${row.text}`}>
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keys stay in the field, which plates a row and picks it. */}
          <div
            id={`${id}-${index}`}
            role="option"
            aria-selected={chosen === index}
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(row)}
            className={`cursor-default ${OPTION} ${chosen === index ? "ground-chosen" : ""}`}
          >
            <Glyph
              name={KINDS[row.kind].glyph}
              filled={KINDS[row.kind].filled}
              className={`text-glyph ${MARKS.plain}`}
            />
            <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
              <Term row={row} typed={typed} />
            </span>
            <span className="shrink-0 text-fg-dim text-small">{KINDS[row.kind].word}</span>
          </div>
          {row.kind === "words" && rows.length > 1 && <div role="presentation" className={RULE} />}
        </Fragment>
      ))}
    </div>
  );
}
