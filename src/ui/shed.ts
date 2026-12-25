import { type RefObject, useEffectEvent, useLayoutEffect, useState } from "react";

/** A row as it would be drawn whole: how wide it is, each piece in it, and the gap between two. */
export type Drawn = { whole: number; widths: ReadonlyMap<string, number>; gap: number };

type Shedding = {
  /** The row on screen, whose width is the room there is. */
  row: RefObject<HTMLElement | null>;
  /** The whole line drawn out of sight, each piece marked with `data-piece`. */
  copy: RefObject<HTMLElement | null>;
  /** How many steps the row can take, and how wide it is once it has taken some of them. */
  steps: number;
  needs: (taken: number, drawn: Drawn) => number;
};

/**
 * How many steps a row has to take before the rest of it fits: each only once what the one before
 * left still has no room. Measured, never a width written down. DESIGN.md "Components".
 */
export function useShed({ row, copy, steps, needs }: Shedding) {
  const [shed, setShed] = useState(0);

  const measure = () => {
    const element = row.current;
    const line = copy.current;
    if (!element || !line) return;
    const style = getComputedStyle(element);
    const room =
      element.getBoundingClientRect().width -
      (Number.parseFloat(style.paddingLeft) || 0) -
      (Number.parseFloat(style.paddingRight) || 0);
    if (room <= 0) return;
    const drawn = draw(line);
    let taken = 0;
    while (taken < steps && needs(taken, drawn) > room) taken += 1;
    setShed(taken);
  };

  // After every render, so new words are never painted before what they push out has gone.
  useLayoutEffect(measure);
  const resized = useEffectEvent(measure);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => resized());
    if (row.current) observer.observe(row.current);
    // The copy too: a face that loads late, or a new text size, changes it alone.
    if (copy.current) observer.observe(copy.current);
    return () => observer.disconnect();
  }, [row, copy]);

  return shed;
}

function draw(line: HTMLElement): Drawn {
  const widths = new Map<string, number>();
  for (const piece of line.querySelectorAll<HTMLElement>("[data-piece]")) {
    // A `contents` wrapper has no box of its own; its button does.
    const box = piece.classList.contains("contents") ? piece.firstElementChild : piece;
    widths.set(piece.dataset.piece ?? "", box?.getBoundingClientRect().width ?? 0);
  }
  return {
    whole: line.getBoundingClientRect().width,
    widths,
    gap: Number.parseFloat(getComputedStyle(line).columnGap) || 0,
  };
}
