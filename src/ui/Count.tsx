import { formatCount } from "../lib/format";

type Figures = {
  /** Files directly in the place. */
  own: number;
  /** Files at or below it; the same as `own` for a place with nothing under it. */
  all?: number;
};

/** A count as text, always both figures: "3/9", "3/3", "0/0". DECISIONS.md "Navigation". */
export function countText({ own, all = own }: Figures) {
  return `${formatCount(own)}/${formatCount(all)}`;
}

/** The same two figures in words, as a folder's header says them: "3 here", then "9 in all". */
export function hereWords({ own }: Figures) {
  return `${formatCount(own)} here`;
}

export function inAllWords({ own, all = own }: Figures) {
  return `${formatCount(all)} in all`;
}

/** A count as a screen reader says it: "3 of 9". */
export function countLabel({ own, all = own }: Figures) {
  return `${formatCount(own)} of ${formatCount(all)}`;
}

type Props = Figures & {
  /** `barred` on a row that cannot be picked, `sunk` on what is raised itself. */
  tone?: "rest" | "barred" | "sunk";
};

const TONES = {
  rest: {
    pill: "bg-raised text-fg-mid",
    slash: "text-fg-dim",
  },
  barred: { pill: "bg-raised text-fg-dim", slash: "" },
  sunk: { pill: "bg-ground text-fg-mid", slash: "text-fg-dim" },
};

/**
 * A place's own files, then everything at or below it, the slash a step quieter where the ink
 * allows so the pair reads as one count. DESIGN.md "Components".
 */
export function CountPill({ own, all = own, tone = "rest" }: Props) {
  const { pill, slash } = TONES[tone];
  return (
    <span
      className={`flex h-badge shrink-0 items-center rounded-badge px-1.5 text-small tabular-nums ${pill}`}
    >
      {/* Read as "3 of 9": a slash between figures is not a word. */}
      <span aria-hidden="true">
        {formatCount(own)}
        <span className={slash}>/</span>
        {formatCount(all)}
      </span>
      <span className="sr-only">{countLabel({ own, all })}</span>
    </span>
  );
}
