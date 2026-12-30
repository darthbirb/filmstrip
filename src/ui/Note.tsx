import {
  type ReactNode,
  type RefObject,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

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
 * has no room between the two, what is said goes under them. DESIGN.md "Components".
 */
export function Note({ glyph, ink, children, action, boxed = false, onDismiss }: Props) {
  const words = useRef<HTMLSpanElement>(null);
  const under = useUnder(words);
  return (
    <div
      className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 border-line pt-2 pr-2 pb-3 pl-3.5 ${boxed ? EDGES.boxed : EDGES.foot}`}
    >
      <span className="grid h-control place-items-center">
        <Glyph name={glyph} className={`text-icon ${ink}`} />
      </span>
      <span
        ref={words}
        className={`wrap-break-word flex min-w-0 flex-col gap-0.5 ${under ? "col-span-3 row-start-2 pb-1.5" : "py-1.5"}`}
      >
        {children}
      </span>
      <span className="col-start-3 row-start-1">
        <DismissButton label="Dismiss" onClick={onDismiss} />
      </span>
      {action && (
        <span className={`flex min-w-0 ${under ? "col-span-3" : "col-span-2 col-start-2"}`}>
          {action}
        </span>
      )}
    </div>
  );
}

/** Whether the longest word of what is said is wider than the room between the glyph and the ×. */
function useUnder(words: RefObject<HTMLElement | null>) {
  const [under, setUnder] = useState(false);
  const measure = () => {
    const said = words.current;
    const note = said?.parentElement;
    if (!said || !note || note.clientWidth === 0) return;
    const wide = (one: Element | null) => one?.getBoundingClientRect().width ?? 0;
    const { paddingLeft, paddingRight, columnGap } = getComputedStyle(note);
    let room = note.clientWidth;
    room -= wide(said.previousElementSibling) + wide(said.nextElementSibling);
    for (const taken of [paddingLeft, paddingRight, columnGap, columnGap])
      room -= Number.parseFloat(taken);
    said.style.width = "min-content";
    const longest = wide(said);
    said.style.width = "";
    // Widths come in fractions, and a hair is no word cut.
    setUnder(longest > room + 0.1);
  };
  useLayoutEffect(measure);
  const resized = useEffectEvent(measure);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => resized());
    const note = words.current?.parentElement;
    if (note) observer.observe(note);
    void document.fonts.ready.then(() => resized());
    return () => observer.disconnect();
  }, [words]);
  return under;
}
