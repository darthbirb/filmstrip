import type { ReactNode, Ref } from "react";

import { Glyph, glyphInk } from "./Glyph";
import type { GlyphName } from "./glyphs";

type Props = {
  children: ReactNode;
  onClick: () => void;
  /**
   * Raised for an act on the row, primary and secondary for a field's Save and Cancel, outline
   * for the way to add a value the row has none of yet.
   */
  look?: "raised" | "primary" | "secondary" | "outline";
  /** A pill, as a tag is, rather than the nested corner. */
  round?: boolean;
  glyph?: GlyphName;
  /** The glyph's filled family, for a state that is on. */
  filled?: boolean;
  /** For a toggle: whether it is on. */
  pressed?: boolean;
  title?: string;
  ref?: Ref<HTMLButtonElement>;
};

const RAISED = "bg-raised text-fg-mid inset-ring-line hover:ground-lit hover:text-fg";

const LOOKS = {
  raised: RAISED,
  secondary: RAISED,
  primary: "ground-lit text-fg inset-ring-line hover:ground-chosen",
  outline: "text-fg-dim inset-ring-line hover:text-fg hover:inset-ring-line-strong",
};

/** A button a chip high, for an act in a row of the details. DESIGN.md "Components". */
export function ChipButton({
  children,
  onClick,
  look = "raised",
  round = false,
  glyph,
  filled = false,
  pressed,
  title,
  ref,
}: Props) {
  const roomy = round || look === "primary" || look === "secondary";
  return (
    <button
      ref={ref}
      type="button"
      title={title}
      aria-pressed={pressed}
      onClick={onClick}
      className={`focus-ring inline-flex h-chip shrink-0 items-center gap-1.25 font-bold text-small inset-ring transition-colors duration-(--motion-quick) motion-reduce:transition-none ${LOOKS[look]} ${roomy ? "px-2.5" : "px-2"} ${round ? "rounded-full" : "rounded-nested"}`}
    >
      {glyph && (
        <Glyph name={glyph} filled={filled} className={`text-glyph ${glyphInk(glyph, filled)}`} />
      )}
      {children}
    </button>
  );
}
