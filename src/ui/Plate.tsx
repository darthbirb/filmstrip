import type { ReactNode } from "react";

// Dark glass, so it reads over any photograph. DESIGN.md "Shapes".
const SHAPE =
  "flex h-badge items-center gap-1 whitespace-nowrap rounded-badge glass px-1.75 text-on-veil";

/** What can be pressed on a video's plate: no wider in its row than its glyph, its ground reaching past. */
export const PLATE_BUTTON =
  "focus-ring-inset -mx-1.5 flex h-7 shrink-0 items-center whitespace-nowrap rounded-badge px-1.5";

type Props = {
  children: ReactNode;
  /** Where it sits on the picture; a plate is always placed by what holds it. */
  className?: string;
};

/** A word laid over a picture that marks what it is: *Cover*, *First*. */
export function Plate({ children, className = "" }: Props) {
  return <span className={`${SHAPE} text-eyebrow ${className}`}>{children}</span>;
}

type ButtonProps = Props & { label: string; onClick: () => void };

/** A fact on a picture that is also the way to act on it, as a zoom's figure in the pane is. */
export function PlateButton({ children, className = "", label, onClick }: ButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`focus-ring hover-wash ${SHAPE} text-small tabular-nums ${className}`}
    >
      {children}
    </button>
  );
}
