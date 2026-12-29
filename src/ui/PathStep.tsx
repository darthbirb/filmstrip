import type { ReactNode } from "react";

import { Glyph } from "./Glyph";

type Props = {
  children: ReactNode;
  /** Goes there; without it the folder is only named. */
  onClick?: () => void;
  /** The folder the path ends at, with no arrow after it. */
  last?: boolean;
};

/** One folder of a path written in the details, and the arrow to the next. DESIGN.md "Components". */
export function PathStep({ children, onClick, last = false }: Props) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="focus-ring-inset -mx-1 min-w-0 rounded-badge px-1 text-left leading-6 transition-colors duration-(--motion-quick) hover:bg-wash motion-reduce:transition-none"
        >
          {children}
        </button>
      ) : (
        <span className="min-w-0">{children}</span>
      )}
      {!last && <Glyph name="chevronRight" className="text-fg-dim text-glyph-path" />}
    </span>
  );
}
