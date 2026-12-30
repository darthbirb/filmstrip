import type { ReactNode } from "react";

import { Glyph } from "../../ui/Glyph";
import { KINDS } from "../../ui/kinds";
import { updatePreferences, usePreferences } from "../preferences";
import { useFullScreen } from "./full-screen";

/** The details' section, whichever the pane shows; one at a time, so one id. */
export const DETAILS_ID = "pane-details";

/**
 * What the details lie on, under the header and over the picture. The scrollbar's room is kept: a
 * folder's rows that turn shorter as they narrow flip without end beside it.
 */
export const DETAILS =
  "relative h-full overflow-auto border-line border-b-(length:--outline) bg-panel pt-1 pr-1.5 pb-4 pl-4 [scrollbar-gutter:stable]";

/** The box they open in: half the pane at most, and less where the rows under it need the room. */
export const DETAILS_BOX = "max-h-1/2 shrink [--push-floor:var(--spacing-details-least)]";

/** Where what is shown stands. It keeps the room a video's plate takes, and past that the pane scrolls. An empty place there keeps all of its own height. */
export const STAGE =
  "min-h-[calc(var(--spacing-plate)+2*var(--spacing-stage))] flex-1 has-data-empty:min-h-fit";

/**
 * The pane header's row: the way into full screen, then what is shown summed up, as the disclosure
 * that opens onto its details. The open state is the saved preference.
 */
export function DetailsToggle({ into, children }: { into: ReactNode; children: ReactNode }) {
  const open = usePreferences().details ?? false;
  const full = useFullScreen();
  return (
    <div className="flex min-w-0 items-center gap-2.25">
      {into}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={DETAILS_ID}
        onClick={() => updatePreferences({ details: !open })}
        className={`focus-ring raise flex h-control min-w-0 items-center gap-1.75 rounded-control px-2.75 text-left font-bold text-ui tabular-nums ${full ? "" : "w-full"} ${KINDS.plain}`}
      >
        <Glyph
          name="chevronDown"
          className={`text-fg-dim text-glyph-small transition-[rotate] duration-(--motion-quick) ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
        {children}
      </button>
    </div>
  );
}
