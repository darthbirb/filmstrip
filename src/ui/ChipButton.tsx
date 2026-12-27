import type { ReactNode, Ref } from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { KINDS, type Kind } from "./kinds";

type Props = {
  children: ReactNode;
  onClick: () => void;
  kind?: Kind;
  glyph?: GlyphName;
  /** The glyph's filled family, for a state that is on. */
  filled?: boolean;
  /** For a toggle: whether it is on. */
  pressed?: boolean;
  title?: string;
  ref?: Ref<HTMLButtonElement>;
};

const SHAPE =
  "focus-ring inline-flex h-chip shrink-0 items-center gap-1.25 px-2.5 font-bold text-small";

/** A raised button a chip high, for an act in a row of the details. DESIGN.md "Components". */
export function ChipButton({
  children,
  onClick,
  kind = "plain",
  glyph,
  filled = false,
  pressed,
  title,
  ref,
}: Props) {
  return (
    <button
      ref={ref}
      type="button"
      title={title}
      aria-pressed={pressed}
      onClick={onClick}
      className={`${SHAPE} raise rounded-nested ${KINDS[kind]}`}
    >
      {glyph && <Glyph name={glyph} filled={filled} className="text-glyph" />}
      {children}
    </button>
  );
}

type AddProps = {
  children: ReactNode;
  onClick: () => void;
  /** A pill, as the tag it adds is, rather than a label's corner. */
  round?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

/** The way to add a value to a row, standing among those it has: dashed and grey, never raised. */
export function AddPill({ children, onClick, round = false, ref }: AddProps) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={`${SHAPE} border-(length:--outline) border-line-strong border-dashed text-fg-mid transition-colors duration-(--motion-quick) hover:bg-wash hover:text-fg motion-reduce:transition-none ${round ? "rounded-full" : "rounded-nested"}`}
    >
      <Glyph name="plus" className="text-glyph-small" />
      {children}
    </button>
  );
}
