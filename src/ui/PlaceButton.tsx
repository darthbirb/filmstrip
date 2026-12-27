import type { MouseEvent } from "react";

import { Glyph } from "./Glyph";
import { KINDS } from "./kinds";

type Props = {
  /** The folder's name, or what choosing one will do when there is none. */
  label: string;
  /** Quieter words after the name: the folder it is in, or where it was. */
  detail?: string;
  /** Nothing chosen yet: its words quiet, and no caret. */
  empty?: boolean;
  /** What it names has gone: in the red. */
  broken?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
};

/**
 * A folder as a button that picks another, as a destination key's row names its folder. It reads
 * as the folder, a caret after it saying it opens a choice. DESIGN.md "Components".
 */
export function PlaceButton({ label, detail, empty = false, broken = false, onClick }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group focus-ring raise flex h-bar-field min-w-0 flex-1 items-center gap-1.5 whitespace-nowrap rounded-nested px-2 text-left font-bold text-ui ${KINDS.plain} ${broken ? "[--edge:var(--color-danger-ink)]" : ""}`}
    >
      {empty ? (
        <Glyph name="moveTo" className="text-fg-dim text-glyph" />
      ) : (
        <Glyph
          name={broken ? "folderGone" : "folder"}
          filled
          className={`text-glyph ${broken ? "text-danger-ink" : "text-fg-dim"}`}
        />
      )}
      <span
        className={`min-w-0 truncate ${empty ? "text-fg-dim" : broken ? "text-danger-ink group-hover:text-fg" : ""}`}
      >
        {label}
      </span>
      {detail && <span className="min-w-0 flex-1 truncate text-fg-dim text-small">{detail}</span>}
      {!empty && <Glyph name="chevronDown" className="ml-auto text-fg-dim text-glyph-small" />}
    </button>
  );
}
