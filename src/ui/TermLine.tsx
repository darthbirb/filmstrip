import { type ReactNode, useEffectEvent, useLayoutEffect, useRef } from "react";

import { inPixels } from "./token";
import { wholeWhenCut } from "./tooltip";

type Props = {
  /** Which end stays in sight: the first term where they are read, the last where one is added. */
  keep: "first" | "last";
  /** As tall as the results' header has them; else as the field does. */
  tall?: boolean;
  /** What the header measures it as. */
  piece?: string;
  /** The term in sight is lit, so it stays however little of it there is room for. */
  held?: boolean;
  /** The terms in words, for the tooltip of the … that stands for those with no room. */
  whole: string;
  children: ReactNode;
};

/** Whether its words end in an ellipsis; `scrollWidth` is in whole pixels, and a hair is enough. */
const cut = (term: Element) =>
  [term, ...term.querySelectorAll(".truncate")]
    .filter((one) => one.matches(".truncate"))
    .some((one) => {
      const words = document.createRange();
      words.selectNodeContents(one);
      return words.getBoundingClientRect().width > one.getBoundingClientRect().width + 0.01;
    });

/**
 * Terms on one line, cut between two of them and never through one: those with no room wrap onto a
 * line out of sight, and a … stands where they were. What it sits in must have a width of its own.
 * DESIGN.md "Components".
 */
export function TermLine({ keep, tall = false, piece, held = false, whole, children }: Props) {
  const all = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const dots = useRef<HTMLSpanElement>(null);

  // Begins as if nothing were hidden each time, so a width settles one way whatever came before it.
  const measure = () => {
    if (!all.current || !line.current || !dots.current) return;
    const { style } = line.current;
    const terms = [...line.current.children] as HTMLElement[];
    const shown = () => {
      const top = Math.min(...terms.map((one) => one.offsetTop));
      return terms.filter((one) => one.offsetTop === top);
    };
    dots.current.hidden = true;
    dots.current.title = "";
    style.width = "";
    let seen = shown();
    const small = () => {
      const [only] = seen;
      if (held || !only || seen.length > 1) return false;
      const least = only.matches(".truncate") ? "--text-title" : "--spacing-header-name-min";
      return only.clientWidth < inPixels(least) && cut(only);
    };
    all.current.removeAttribute("data-alone");
    if (seen.length === terms.length && !small()) return;
    dots.current.hidden = false;
    dots.current.title = whole;
    seen = shown();
    if (small()) {
      all.current.setAttribute("data-alone", "");
      style.width = "0";
    } else if (seen.length < terms.length) {
      const edges = seen.map((one) => one.getBoundingClientRect());
      const right = Math.max(...edges.map((one) => one.right));
      style.width = `${Math.ceil(right - Math.min(...edges.map((one) => one.left)))}px`;
    }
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
  return (
    <span
      ref={all}
      data-piece={piece}
      className={`group flex items-center ${tall ? "min-w-(--text-title)" : "min-w-(--text-ui)"} ${last ? "" : "flex-row-reverse justify-end"}`}
    >
      {/* The terms it stands for are read where they are, out of sight or not. */}
      <span
        ref={dots}
        aria-hidden="true"
        data-terms-cut
        className={`shrink-0 cursor-default text-fg-mid group-data-alone:px-0 ${last ? "pr-1.5" : "pl-1.5"} ${tall ? "text-title" : "text-ui"}`}
      >
        …
      </span>
      <span
        ref={line}
        data-terms
        className={`flex min-w-0 gap-x-1.5 gap-y-2 overflow-clip ${height} ${last ? "flex-row-reverse flex-wrap justify-end" : "flex-wrap"}`}
      >
        {children}
      </span>
    </span>
  );
}

/** Words of the query as they were typed, among terms that are chips. */
export function TermWords({ children }: { children: string }) {
  return (
    <span
      className="max-w-full shrink-0 truncate text-fg text-title leading-(--spacing-chip)"
      {...wholeWhenCut(children)}
    >
      {children}
    </span>
  );
}
