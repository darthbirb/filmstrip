import { type MouseEvent, useEffect, useRef, useState } from "react";

import { Glyph } from "./Glyph";
import { Mark } from "./Mark";

type Props = {
  label: string;
  checked: boolean;
  /** Something in the place is checked, so every box shows and none is invisible. */
  shown: boolean;
  /** Where it stands, from its tile's outer edge in pixels. */
  at: { top: number; left: number };
  /** A click, with its keys: Shift takes a range, which a change event would not say. */
  onClick: (event: MouseEvent<HTMLInputElement>) => void;
};

/**
 * A tile's selection box, top-left, under the pointer and on every tile once one is checked.
 * Space on the tile is the keyboard's box, so this is never a tab stop. DESIGN.md "Components".
 */
export function SelectBox({ label, checked, shown, at, onClick }: Props) {
  const [was, setWas] = useState({ checked, shown, eased: false });
  if (was.checked !== checked || was.shown !== shown) setWas({ checked, shown, eased: true });
  const box = useRef<HTMLSpanElement>(null);
  // Eased only until it settles, so the pointer never sets one easing as the grid scrolls under it.
  useEffect(() => {
    if (!was.eased) return;
    let again = false;
    const running = box.current?.getAnimations({ subtree: true }) ?? [];
    void Promise.allSettled(running.map((one) => one.finished)).then(() => {
      if (!again) setWas((now) => ({ ...now, eased: false }));
    });
    return () => {
      again = true;
    };
  }, [was]);
  return (
    <span
      ref={box}
      data-shown={checked || shown}
      data-eased={was.eased || undefined}
      className="tile-box absolute grid size-box"
      style={at}
    >
      {/* The real box lies unseen over the drawn one; what it holds is the set's, not its own. */}
      <input
        type="checkbox"
        tabIndex={-1}
        aria-label={label}
        checked={checked}
        readOnly
        // The focus stays where the keyboard left it: a box is never where the ring goes.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        className="absolute inset-0 m-0 size-full opacity-0"
      />
      <span aria-hidden="true" className="pointer-events-none grid place-items-center">
        {/* Outlined: Phosphor's filled check is a square of its own, a box inside the box. */}
        <Mark on={checked} className="grid [--mark-from:var(--check-from)]">
          <Glyph name="done" className="text-glyph-check" />
        </Mark>
      </span>
    </span>
  );
}
