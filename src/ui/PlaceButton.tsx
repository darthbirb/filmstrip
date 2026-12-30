import type { MouseEvent, Ref } from "react";

import { Glyph } from "./Glyph";
import { KINDS } from "./kinds";
import { wholeWhenCut } from "./tooltip";

type Props = {
  /** The folder's name, or what choosing one will do when there is none. */
  label: string;
  /** Quieter words after the name: the folder it is in, or where it was. */
  detail?: string;
  /** Nothing chosen yet: the words alone, quieter. */
  empty?: boolean;
  /** What it names has gone: in the red. */
  broken?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  ref?: Ref<HTMLButtonElement>;
};

/**
 * A folder as a button that picks another, as a destination key's row names its folder. It reads
 * as the folder, a caret after it saying it opens a choice. DESIGN.md "Components".
 */
export function PlaceButton({ label, detail, empty = false, broken = false, onClick, ref }: Props) {
  const ink = empty ? "text-fg-mid" : broken ? "text-danger-ink" : "";
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={`group focus-ring raise flex h-control min-w-0 flex-1 items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 text-left font-bold text-ui ${KINDS.plain} ${broken ? "[--edge:var(--color-danger-ink)]" : ""}`}
    >
      {!empty && <Glyph name={broken ? "folderGone" : "folder"} className={`text-glyph ${ink}`} />}
      <span
        className={`min-w-0 truncate ${ink} ${broken ? "group-hover:text-fg" : ""}`}
        {...wholeWhenCut(label)}
      >
        {label}
      </span>
      {detail && (
        <span className="min-w-0 flex-1 truncate text-fg-dim text-small" {...wholeWhenCut(detail)}>
          {detail}
        </span>
      )}
      {!empty && <Glyph name="chevronDown" className="ml-auto text-fg-dim text-glyph-small" />}
    </button>
  );
}
