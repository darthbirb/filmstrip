import type { KeyboardEvent, ReactNode } from "react";

import { Bar } from "./Bar";
import { BOX, UNDER_ROW } from "./surface";

/**
 * When it was taken and how, then its size in the `count` column, then the row's one button. Where
 * they do not fit, the last two go under it.
 */
const COLUMNS =
  "grid narrow:flex narrow:flex-wrap grid-cols-[minmax(0,1fr)_var(--spacing-count)_var(--spacing-row-action)] items-center gap-x-4";

/**
 * Backups in a box of their own under their headings, the list scrolling inside it so the dialog
 * never grows, but where the section is too low for that. DESIGN.md "Components".
 */
export function BackupGroup({ label, children }: { label: string; children: ReactNode }) {
  const heading = "flex h-chip items-center text-eyebrow text-fg-dim";
  return (
    <section aria-label={label} className={`flex min-h-0 flex-1 shallow:flex-none flex-col ${BOX}`}>
      <div
        className={`${COLUMNS} shrink-0 shallow:overflow-visible overflow-hidden border-rule border-b-(length:--outline) py-1 pr-2 narrow:pl-2 pl-3 [scrollbar-gutter:stable]`}
      >
        <span className={`${heading} narrow:basis-full`}>Taken</span>
        <span className={`${heading} narrow:w-count justify-end`}>Size</span>
        <span />
      </div>
      <div className="min-h-0 flex-1 shallow:overflow-visible overflow-auto [scrollbar-gutter:stable]">
        {children}
      </div>
    </section>
  );
}

type RowProps = {
  /** When it was taken, never cut. */
  when: string;
  /** How it was taken, or what is happening to it; the first to give way. */
  how: string;
  /** Its size, or the bar while it is being written. */
  size: ReactNode;
  /** Its button, or nothing for a row that has none. */
  action?: ReactNode;
  /** A row that will go at the next backup: its time steps back to `fg-mid`. */
  going?: boolean;
  /** What the row asks, or says while it is restored, under it. */
  asking?: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
};

/** One backup: when and how it was taken, its size, and Restore…. */
export function BackupRow({ when, how, size, action, going, asking, onKeyDown }: RowProps) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys a row answers arrive from its button and its question, which the keyboard reaches.
    <div
      data-question={asking ? "" : undefined}
      onKeyDown={onKeyDown}
      // The row being written, over the first, is a line of its own only while there is one.
      className="border-rule not-first:border-t-(length:--outline) [[data-open=false]+&]:border-t-0"
    >
      <div
        className={`${COLUMNS} min-h-row gap-y-1 py-1.5 pr-2 narrow:pl-2 pl-3 transition-colors duration-(--motion-quick) motion-reduce:transition-none ${asking ? "" : "hover:bg-wash"}`}
      >
        <span className="flex min-w-0 narrow:basis-full narrow:flex-wrap items-baseline gap-x-2">
          <span
            className={`shrink-0 whitespace-nowrap font-bold text-ui tabular-nums ${going ? "text-fg-mid" : "text-fg"}`}
          >
            {when}
          </span>
          <span title={how} className="min-w-0 truncate text-fg-dim text-small">
            {how}
          </span>
        </span>
        <span className="narrow:w-count whitespace-nowrap text-right text-fg-mid text-small tabular-nums">
          {size}
        </span>
        <span className="flex narrow:ml-auto justify-end">{action}</span>
      </div>
      {asking}
    </div>
  );
}

/** Work on the row, under it: what is happening, how far, and the bar. */
export function RowProgress({ sentence, percent }: { sentence: string; percent: number }) {
  return (
    <div className={`flex flex-col gap-1.5 ${UNDER_ROW}`}>
      <span className="flex items-baseline gap-2 text-fg-mid text-small">
        <span className="wrap-anywhere min-w-0 flex-1 text-pretty">{sentence}</span>
        <span className="text-fg tabular-nums">{percent}%</span>
      </span>
      <Bar percent={percent} />
    </div>
  );
}
