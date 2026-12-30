import type { ReactNode, Ref } from "react";

import { Glyph } from "./Glyph";

type Props = {
  children: ReactNode;
  onClick: () => void;
  /** A pill, as the tag it adds is, rather than a label's corner. */
  round?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

/** The way to add a value to a row, standing among those it has: dashed and grey, never raised. */
export function AddPill({ children, onClick, round = false, ref }: Props) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={`focus-ring inline-flex h-chip shrink-0 items-center gap-1.25 border-(length:--outline) border-line-strong border-dashed px-2.5 font-bold text-fg-mid text-small transition-colors duration-(--motion-quick) hover:bg-wash hover:text-fg motion-reduce:transition-none ${round ? "rounded-full" : "rounded-nested"}`}
    >
      <Glyph name="plus" className="text-glyph-small" />
      {children}
    </button>
  );
}
