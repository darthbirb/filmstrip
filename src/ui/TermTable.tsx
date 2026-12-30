import type { KeyboardEvent, MouseEvent, ReactNode, Ref } from "react";

import { formatCount } from "../lib/format";
import { Glyph } from "./Glyph";
import { BOX } from "./surface";

/**
 * The name, then two counts at the `count` column's width, then the row's ⋯. Where they do not fit,
 * the counts are on a line of their own.
 */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_var(--spacing-count)_var(--spacing-count)_var(--spacing-bar-field)] items-center gap-x-4";
const NARROW =
  "narrow:grid-cols-[var(--spacing-count)_minmax(0,1fr)_var(--spacing-bar-field)] narrow:gap-x-2";
/** Narrow, the headings share their line by their own widths: the one with the arrow is the wider. */
const HEADINGS = "narrow:grid-cols-[minmax(0,1fr)_auto] narrow:gap-x-3";
const PLACES = {
  name: "narrow:col-span-2",
  files: "narrow:row-start-2",
  folders: "narrow:col-span-2 narrow:row-start-2",
  more: "narrow:col-start-3 narrow:row-start-1",
};

export type SortColumn = "name" | "files" | "folders";
export type TermSort = { by: SortColumn; dir: "asc" | "desc" };

/** Name runs A to Z first, a count most first; a second click on the same heading reverses it. */
export function nextSort(sort: TermSort, by: SortColumn): TermSort {
  if (sort.by === by) return { by, dir: sort.dir === "asc" ? "desc" : "asc" };
  return { by, dir: by === "name" ? "asc" : "desc" };
}

type GroupProps = {
  /** What the group is, for the keyboard and a screen reader. */
  label: string;
  /** What the name column holds: Tag, or Label. */
  heading: string;
  sort: TermSort;
  onSort: (sort: TermSort) => void;
  children: ReactNode;
};

/**
 * Terms in a box of their own under headings that sort them, each count in a column of its own so
 * the figures line up from row to row. DESIGN.md "Components".
 */
export function TermGroup({ label, heading, sort, onSort, children }: GroupProps) {
  const column = (by: SortColumn, label: string, end = false) => {
    const on = sort.by === by;
    return (
      <button
        type="button"
        aria-label={`Sort by ${label}`}
        aria-pressed={on}
        onClick={() => onSort(nextSort(sort, by))}
        className={`focus-ring-inset -mr-1 flex h-chip items-center whitespace-nowrap rounded-badge pr-1 text-eyebrow transition-colors duration-(--motion-quick) hover:bg-wash hover:text-fg motion-reduce:transition-none ${end ? "justify-end gap-0.5 pl-0.5" : "-ml-1 gap-1 pl-1"} ${on ? "text-fg-mid" : "text-fg-dim"}`}
      >
        {label}
        {on && (
          <Glyph
            name={sort.dir === "asc" ? "sortAscending" : "sortDescending"}
            className="text-glyph-small"
          />
        )}
      </button>
    );
  };
  return (
    <section aria-label={label} className={`flex shrink-0 flex-col ${BOX}`}>
      <div
        className={`${COLUMNS} ${HEADINGS} border-rule border-b-(length:--outline) py-1 narrow:pl-2 pr-1.5 pl-3`}
      >
        <span className={`flex ${PLACES.name}`}>{column("name", heading)}</span>
        <span className={`flex justify-end ${PLACES.files}`}>{column("files", "Files", true)}</span>
        <span className="flex narrow:col-start-2 narrow:row-start-2 justify-end">
          {column("folders", "Folders", true)}
        </span>
        <span className="narrow:hidden" />
      </div>
      {children}
    </section>
  );
}

type RowProps = {
  /** The chip, or the field it becomes, and what is said after it. */
  name: ReactNode;
  files: number;
  folders: number;
  /** A value under its key, set in under it. */
  nested?: boolean;
  /** The row's ⋯, or nothing for a row that has no acts. */
  more?: ReactNode;
  /** What the row asks, under it. */
  asking?: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
};

/** One term: its chip, the files carrying it and the folders holding it, and its ⋯. */
export function TermRow({ name, files, folders, nested, more, asking, onKeyDown }: RowProps) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys a row answers arrive from its chip, its ⋯ and its question, which the keyboard reaches.
    <div
      data-question={asking ? "" : undefined}
      onKeyDown={onKeyDown}
      className="border-rule not-first:not-nth-2:border-t-(length:--outline)"
    >
      <div
        className={`${COLUMNS} ${NARROW} min-h-row gap-y-1 py-1.5 pr-1.5 transition-colors duration-(--motion-quick) motion-reduce:transition-none ${nested ? "narrow:pl-4 pl-8" : "narrow:pl-2 pl-3"} ${asking ? "" : "hover:bg-wash has-[[data-open]]:bg-wash"}`}
      >
        <span className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 ${PLACES.name}`}>
          {name}
        </span>
        <Figure count={files} place={PLACES.files} />
        <Figure count={folders} place={PLACES.folders} />
        <span className={`flex justify-end ${PLACES.more}`}>
          {more ?? <span aria-hidden="true" className="size-bar-field" />}
        </span>
      </div>
      {asking}
    </div>
  );
}

function Figure({ count, place }: { count: number; place: string }) {
  return (
    <span
      className={`whitespace-nowrap text-right text-small tabular-nums ${place} ${count === 0 ? "text-fg-dim" : "text-fg-mid"}`}
    >
      {formatCount(count)}
    </span>
  );
}

type MoreProps = {
  label: string;
  open: boolean;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
  ref?: Ref<HTMLButtonElement>;
};

/** A row's ⋯: there at rest in `fg-dim`, before the pointer is, and `chosen` under it or while it is open. */
export function MoreButton({ label, open, onOpen, ref }: MoreProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      aria-haspopup="menu"
      aria-expanded={open}
      data-open={open || undefined}
      onClick={onOpen}
      className="focus-ring-inset grid size-bar-field place-items-center rounded-nested text-fg-dim text-icon transition-colors duration-(--motion-quick) hover:ground-chosen hover:text-fg aria-expanded:ground-chosen aria-expanded:text-fg motion-reduce:transition-none"
    >
      <Glyph name="more" />
    </button>
  );
}
