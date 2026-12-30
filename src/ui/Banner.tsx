import { type ReactNode, useLayoutEffect, useRef } from "react";

import { Button } from "./Button";
import { DismissButton } from "./DismissButton";
import { Glyph } from "./Glyph";
import { comeIntoSight, NOTICE, NOTICE_PLACE, NoticeHead, NoticeList } from "./Notice";
import { wholeWhenCut } from "./tooltip";

type Props = {
  /** One line: what happened, counted. */
  sentence: string;
  retry?: () => void;
  /** Whether the list under the line is showing. */
  open: boolean;
  onToggle: () => void;
  /** The list holds folders, so its toggle names neither files nor folders alone. */
  all?: boolean;
  onDismiss: () => void;
  /** The list: a heading row and the rows under it, laid out by `listRow`. */
  children: ReactNode;
};

/**
 * Something only you can settle, above the grid until it is: a line, its buttons, and the files
 * it is about, in a list that opens under it. DESIGN.md "Components".
 */
export function Banner({ sentence, retry, open, onToggle, all, onDismiss, children }: Props) {
  const head = useRef<HTMLDivElement>(null);
  // As it arrives and never after: more rows, or another count, are no reason to move who is reading.
  useLayoutEffect(() => {
    if (head.current) comeIntoSight(head.current);
  }, []);
  return (
    <div className={NOTICE_PLACE}>
      <div className={NOTICE}>
        <NoticeHead
          ref={head}
          glyph="warning"
          bad
          sentence={sentence}
          actions={
            <>
              {retry && <Button onClick={retry}>Retry</Button>}
              <FilesToggle open={open} onToggle={onToggle} all={all} />
            </>
          }
          end={<DismissButton label="Dismiss" onClick={onDismiss} />}
        />
        {open && <NoticeList>{children}</NoticeList>}
      </div>
    </div>
  );
}

/** Show Files or Hide Files, or Show All and Hide All over folders: opens and closes the list. */
export function FilesToggle({
  open,
  onToggle,
  all = false,
}: {
  open: boolean;
  onToggle: () => void;
  all?: boolean;
}) {
  return (
    <Button
      expanded={open}
      detail={open && <Glyph name="chevronDown" className="rotate-180 text-glyph-small" />}
      onClick={onToggle}
    >
      {`${open ? "Hide" : "Show"} ${all ? "All" : "Files"}`}
    </Button>
  );
}

const END = {
  control: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_var(--spacing-control)]",
  figureControl: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_--spacing(14)_var(--spacing-control)]",
  sizeControl: "grid-cols-[minmax(0,2fr)_minmax(0,1fr)_var(--spacing-control)]",
};

/**
 * A list row's columns: the name, why, and narrow end columns. `end` is their widths: a control's,
 * or a figure's then a control's. A size stands where a reason would, and needs less of the room.
 */
export const listRow = (end: keyof typeof END) => `grid ${END[end]} items-center gap-3.5 px-3.5`;

/** The headings over a list's columns, and over each group after the first. */
export const LIST_HEADING =
  "min-h-7 border-rule wrap-anywhere py-1.5 text-eyebrow text-fg-dim not-first:border-t-(length:--outline)";

/** One row of a list. */
export const LIST_ROW =
  "min-h-control border-rule border-t-(length:--outline) font-semibold text-ui hover:bg-wash";

/** Why, in a row: whole, on as many lines as it takes. */
export const LIST_WHY = "wrap-anywhere text-pretty py-1.5 text-fg-mid";

/** The name a row is about, cut short in a narrow list and then whole in its tooltip. */
export function ListName({ children }: { children: string }) {
  return (
    <span className="min-w-0 truncate text-fg" {...wholeWhenCut(children)}>
      {children}
    </span>
  );
}
