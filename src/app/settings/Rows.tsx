import type { ReactNode } from "react";

/**
 * What a section stands in: the scrollbar's room is kept beside it, so nothing moves across as it
 * comes to need one.
 */
export const ROOM =
  "flex min-h-0 flex-1 flex-col overflow-auto narrow:pl-2.5 narrow:pr-1.5 pt-1.5 pr-3.5 pb-4 pl-6 [scrollbar-gutter:stable]";

/** What is said at a panel's foot, which never takes the room of what it is about. */
export function Said({ children }: { children: ReactNode }) {
  return (
    <div className="max-h-[max(100%/3,var(--spacing-said-least))] shrink-0 overflow-y-auto">
      {children}
    </div>
  );
}

export type Row = { label: string; control: ReactNode };

/** A section's caption: what the rows under it are about. */
export function Caption({ children }: { children: ReactNode }) {
  return <h4 className="m-0 shrink-0 text-eyebrow text-fg-dim">{children}</h4>;
}

/**
 * Settings on the dialog's own ground, each a label and its control with a line between two, the
 * control under its label where they do not fit side by side. DESIGN.md "Components".
 */
export function Rows({ rows }: { rows: readonly Row[] }) {
  return (
    <div className="flex shrink-0 flex-col">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex flex-wrap items-center gap-x-4.5 gap-y-2 border-rule not-first:border-t-(length:--outline) py-3.5"
        >
          <span data-setting className="min-w-0 flex-auto font-bold text-fg text-row">
            {row.label}
          </span>
          {row.control}
        </div>
      ))}
    </div>
  );
}
