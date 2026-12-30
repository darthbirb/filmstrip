import type { MouseEvent, ReactNode, Ref } from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { KINDS, type Kind } from "./kinds";
import { type AskKey, tooltip } from "./tooltip";

type Props = {
  /** The label, which never wraps: too little room ends it in an ellipsis instead. */
  children: ReactNode;
  /** The label holds a name of the user's, so no panel is held open for it. DECISIONS.md "The frame". */
  named?: boolean;
  glyph?: GlyphName;
  filled?: boolean;
  /** After the label, quieter than it: a count, or where the button leads. */
  detail?: ReactNode;
  kind?: Kind;
  /** For a button a row offers: a chip high, in `small`. */
  small?: boolean;
  /** Where nothing can give it more room, its label goes over lines rather than be cut. */
  wraps?: boolean;
  expanded?: boolean;
  /** For a toggle: whether it is on. */
  pressed?: boolean;
  /** What it opens and shuts, which it stays lifted for while `expanded`. */
  opens?: "dialog" | "menu";
  /** Flat and out of reach while what it starts is already asking. */
  disabled?: boolean;
  /** A tooltip, for a button whose key is worth knowing. */
  title?: string;
  /** The key that tooltip names after its words. */
  shortcut?: AskKey;
  /** The click, whose button a picker opened from it anchors to. */
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  ref?: Ref<HTMLButtonElement>;
};

// A label keeps to one line unless the button `wraps`: a panel stops before one would be cut.
// DECISIONS.md "The frame".
const SHAPE = "focus-ring raise flex max-w-full shrink-0 items-center gap-1.5 font-bold";

const SIZES = {
  control: "h-control whitespace-nowrap rounded-control px-2.5 text-ui",
  wrapped: "min-h-control rounded-control px-2.5 py-1 text-left text-ui",
  chip: "h-chip whitespace-nowrap rounded-nested px-2 text-small",
};

/** A named move, in words. Every text button in the app is one of these. DESIGN.md "Shapes". */
export function Button({
  children,
  named = false,
  glyph,
  filled,
  detail,
  kind = "plain",
  small = false,
  wraps = false,
  expanded,
  pressed,
  opens,
  disabled = false,
  title,
  shortcut,
  onClick,
  ref,
}: Props) {
  return (
    <button
      ref={ref}
      type="button"
      {...tooltip(title, shortcut)}
      aria-haspopup={opens}
      aria-expanded={expanded}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`${SHAPE} ${SIZES[small ? "chip" : wraps ? "wrapped" : "control"]} ${KINDS[kind]}`}
    >
      {glyph && <Glyph name={glyph} filled={filled} className="text-glyph" />}
      <span
        data-label={!named || undefined}
        className={`min-w-0 ${wraps ? "wrap-anywhere" : "truncate"}`}
      >
        {children}
      </span>
      {detail && (
        <span className="flex shrink-0 items-center text-fg-dim tabular-nums">{detail}</span>
      )}
    </button>
  );
}
