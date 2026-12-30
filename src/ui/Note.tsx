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

/** What Line and Band are drawn as: flat, a glyph, what is said, and × to put it away. */
export function Note({ glyph, ink, children, action, boxed = false, onDismiss }: Props) {
  return (
    <div
      className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 border-line pt-2 pr-2 pb-3 pl-3.5 ${boxed ? EDGES.boxed : EDGES.foot}`}
    >
      <span className="grid h-control place-items-center">
        <Glyph name={glyph} className={`text-icon ${ink}`} />
      </span>
      <span className="wrap-anywhere flex min-w-0 flex-col gap-0.5 py-1.5">{children}</span>
      <DismissButton label="Dismiss" onClick={onDismiss} />
      {action && <span className="col-span-2 col-start-2 flex min-w-0">{action}</span>}
    </div>
  );
}
