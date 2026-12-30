import { type ReactNode, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import { inPixels } from "./token";

type Props = {
  /** Which end stays in sight: the first term where they are read, the last where one is added. */
  keep: "first" | "last";
  /** As tall as the results' header has them; else as the field does. */
  tall?: boolean;
  /** What the header measures it as. */
  piece?: string;
  /** Where it gives way whole. */
  className?: string;
  /** The terms in words, for the tooltip of the … that stands for those with no room. */
  whole: string;
  children: ReactNode;
};

/**
 * Terms on one line, cut between two of them and never through one: those with no room wrap onto a
 * line out of sight, and a … stands where they were. What it sits in must have a width of its own.
 * DESIGN.md "Components".
 */
export function TermLine({ keep, tall = false, piece, className = "", whole, children }: Props) {
  const all = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const [dotted, setDotted] = useState(false);

  const measure = () => {
    if (!all.current || !line.current) return;
    // Given all the room there is, then no more than the terms in sight take of it.
    line.current.style.width = "";
    const room = all.current.clientWidth;
    const terms = [...line.current.children] as HTMLElement[];
    const top = Math.min(...terms.map((one) => one.offsetTop));
    const shown = terms.filter((one) => one.offsetTop === top);
    const cut = shown.length < terms.length;
    if (cut) {
      const edges = shown.map((one) => one.getBoundingClientRect());
      const right = Math.max(...edges.map((one) => one.right));
      line.current.style.width = `${Math.ceil(right - Math.min(...edges.map((one) => one.left)))}px`;
    }
    setDotted(cut && room > inPixels("--spacing-header-name-min"));
  };
  useLayoutEffect(measure);
  const resized = useEffectEvent(measure);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => resized());
    if (all.current?.parentElement) observer.observe(all.current.parentElement);
    return () => observer.disconnect();
  }, []);

  const height = tall ? "h-chip *:h-chip" : "h-term *:h-term";
  const last = keep === "last";
  const dots = dotted && (
    <span
      title={whole}
      className={`shrink-0 cursor-default text-fg-mid ${tall ? "text-title" : "text-ui"}`}
    >
      …
    </span>
  );
  return (
    <span ref={all} data-piece={piece} className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      {last && dots}
      <span
        ref={line}
        data-terms
        className={`flex min-w-0 gap-x-1.5 gap-y-2 overflow-clip ${height} ${last ? "flex-row-reverse flex-wrap justify-end" : "flex-wrap"}`}
      >
        {children}
      </span>
      {!last && dots}
    </span>
  );
}
