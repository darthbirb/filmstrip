import { useLayoutEffect, useRef, useState } from "react";

import { Glyph } from "./Glyph";
import { inPixels } from "./token";

type Props = {
  /** The pointer's tip, in the window's pixels. */
  x: number;
  y: number;
  /** The top file's picture, when it has one. */
  thumb?: string;
  /** More than one file rides under it, stacked behind the picture. */
  stacked: boolean;
  /** The row under it will not take the drop: the red prohibit, then why. */
  refused: boolean;
  /** The count, the act it will be, or the reason it will not. */
  label: string;
};

/**
 * What a drag carries, following the pointer: the top picture with the rest stacked behind it, and
 * words that say what letting go will do. It goes to the pointer's left, or over it, where the
 * window has no room on the side it keeps to, and never past an edge; a window too low for all the
 * words on either side of the pointer has two lines of them. DESIGN.md "Components".
 */
export function DragGhost({ x, y, thumb, stacked, refused, label }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const [side, setSide] = useState({ left: false, over: false, cut: false });

  useLayoutEffect(() => {
    const ghost = ref.current;
    if (!ghost || !words.current) return;
    const { clientWidth, clientHeight } = document.documentElement;
    const inset = inPixels("--spacing-tile-inset");
    const left = x + inPixels("--ghost-x") + ghost.offsetWidth > clientWidth - inset;
    const over = y + inPixels("--ghost-y") + ghost.offsetHeight > clientHeight - inset;
    // From what the words need and not what they have, or cutting them would undo itself for ever.
    const { scrollHeight, clientHeight: shown } = words.current;
    const whole = ghost.offsetHeight + scrollHeight - shown;
    const cut = whole + inPixels("--ghost-y") + inset > clientHeight / 2;
    if (left !== side.left || over !== side.over || cut !== side.cut) setSide({ left, over, cut });
  });

  const across = side.left ? `${x}px - var(--ghost-x) - 100%` : `${x}px + var(--ghost-x)`;
  const down = side.over ? `${y}px - var(--ghost-x) - 100%` : `${y}px + var(--ghost-y)`;
  const inside = (at: string, whole: string) =>
    `clamp(var(--spacing-tile-inset), ${at}, ${whole} - 100% - var(--spacing-tile-inset))`;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-(--z-overlay) flex w-max max-w-[min(var(--spacing-ghost),100dvw-2*var(--spacing-tile-inset))] items-center gap-2.25 rounded-control border-(length:--outline) border-line bg-card py-1.5 pr-3 pl-1.5 font-bold text-fg text-ui tabular-nums"
      style={{ transform: `translate(${inside(across, "100dvw")}, ${inside(down, "100dvh")})` }}
    >
      <span
        className={`hatch h-ghost-thumb-height w-ghost-thumb shrink-0 rounded-mark-badge border-(length:--outline) border-line ${stacked ? "shadow-[var(--ghost-stack)_calc(var(--ghost-stack)*-1)_0_0_var(--color-line-strong)]" : ""}`}
      >
        {thumb && <img src={thumb} alt="" draggable={false} className="size-full object-cover" />}
      </span>
      {refused && <Glyph name="prohibit" className="text-danger-ink text-glyph" />}
      <span
        ref={words}
        className={`wrap-anywhere min-w-0 text-pretty ${side.cut ? "line-clamp-2" : ""}`}
      >
        {label}
      </span>
    </div>
  );
}
