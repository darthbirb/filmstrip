import type { ReactNode } from "react";

import { DismissButton } from "./DismissButton";
import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";

type Props = {
  glyph: GlyphName;
  /** The glyph's colour. */
  ink: string;
  /** What is said. */
  children: ReactNode;
  /** A way on from it, under what is said. */
  action?: ReactNode;
  /** Outlined all round, where it stands among other things and not at the foot of a panel. */
  boxed?: boolean;
  onDismiss: () => void;
};

const EDGES = {
  foot: "border-t-(length:--outline)",
  boxed: "rounded-control border-(length:--outline)",
};

/**
 * What Line and Band are drawn as: flat, a glyph, what is said, and × to put it away. Where a word
 * has no room between the two, what is said wraps under them. DESIGN.md "Components".
 */
export function Note({ glyph, ink, children, action, boxed = false, onDismiss }: Props) {
  return (
    <div
      className={`@container relative flex flex-wrap items-start gap-x-2 border-line pt-2 pr-2 pb-3 pl-3.5 ${boxed ? EDGES.boxed : EDGES.foot}`}
    >
      <span className="grid h-control place-items-center">
        <Glyph name={glyph} className={`text-icon ${ink}`} />
      </span>
      <div className="flex min-w-0 grow basis-[min-content] flex-col gap-1.5">
        {/* Keeps the ×'s room beside the glyph and none under it, where this is as wide as the note.
            Left to the layout: measured and kept in state, a scrollbar flips the answer without end. */}
        <span className="wrap-break-word flex min-h-control flex-col gap-0.5 py-1.5 pr-[min(var(--spacing-control)+--spacing(2),(100cqi-100%)*9)]">
          {children}
        </span>
        <span className="absolute top-2 right-2">
          <DismissButton label="Dismiss" onClick={onDismiss} />
        </span>
        {/* Its words ask for no room, so a button never sends what is said under the glyph. */}
        {action && <span className="flex w-0 min-w-full">{action}</span>}
      </div>
    </div>
  );
}
