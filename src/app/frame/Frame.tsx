import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect } from "react";

import { SidePanel } from "./SidePanel";
import { useFrameLayout } from "./useFrameLayout";

/** What fills the frame. Each region belongs to a later slice. */
export type Regions = {
  nav?: ReactNode;
  /** Beside navigation's caption, in its header row. */
  navControl?: ReactNode;
  /** Navigation's foot, its folded rail, and that foot's narrower shape. */
  navFoot?: ReactNode;
  navRail?: ReactNode;
  navRailFoot?: ReactNode;
  location?: ReactNode;
  /** Under the grid's header row, on its ground: a folder's details, when opened. */
  band?: ReactNode;
  /** Above the grid, where something needing a decision waits until it is dealt with. */
  notices?: ReactNode;
  grid?: ReactNode;
  /** Under the grid, in its own column: what acts on the files checked in it. */
  gridFoot?: ReactNode;
  pane?: ReactNode;
  /** Beside the pane's fold button, in its header row. */
  paneHeader?: ReactNode;
  /** Over the whole pane while it is open: a drop's ring. */
  paneOverlay?: ReactNode;
  /** Subscribes to the pane being given something to show, which opens it if folded or hidden. */
  revealPane?: (listener: () => void) => () => void;
  /** Told whether the pane is in sight, neither folded nor hidden, as it changes. */
  onPaneOpen?: (open: boolean) => void;
  /** Whether the pane has the window to itself. */
  full?: boolean;
};

/**
 * The grid's column: the header, a folder's details, the messages, the grid and the bar for ticked
 * files. The two in the middle grow alike up to what they hold, on what the rest leaves them, and
 * where even the least of each is too tall the column scrolls.
 * DECISIONS.md "The window".
 */
const ROWS =
  "grid-rows-[calc(var(--spacing-header)-var(--outline))_fit-content(calc(50%-var(--spacing-header)+var(--outline)))_fit-content(50%)_minmax(var(--spacing-grid-least),1fr)_max-content]";

/** Navigation, the grid and the pane as docked columns, each with its own header row. DECISIONS.md "The frame". */
export function Frame({
  nav,
  navControl,
  navFoot,
  navRail,
  navRailFoot,
  location,
  band,
  notices,
  grid,
  gridFoot,
  pane,
  paneHeader,
  paneOverlay,
  revealPane,
  onPaneOpen,
  full = false,
}: Regions) {
  const layout = useFrameLayout();
  const reveal = useEffectEvent(() => layout.show("pane"));
  useEffect(() => revealPane?.(reveal), [revealPane]);
  const paneOpen = full || !layout.folded.pane || layout.open === "pane";
  useLayoutEffect(() => {
    onPaneOpen?.(paneOpen);
    return () => onPaneOpen?.(false);
  }, [onPaneOpen, paneOpen]);

  return (
    <div ref={layout.frameRef} className="relative flex min-h-0 flex-1">
      {/* Faded rather than dropped, so nothing either column holds is rebuilt on the way back. */}
      <SidePanel
        layout={layout}
        side="nav"
        headerControl={navControl}
        foot={navFoot}
        rail={navRail}
        railFoot={navRailFoot}
        behind={full}
      >
        {nav}
      </SidePanel>
      <main
        inert={full}
        className={`grid min-w-0 flex-1 overflow-y-auto overflow-x-hidden grid-cols-[minmax(0,1fr)] ${ROWS} ${full ? "opacity-0" : "opacity-100"} ${
          layout.settled
            ? "transition-opacity duration-(--motion-swap) ease-out motion-reduce:transition-none"
            : ""
        }`}
      >
        <div className="flex items-center bg-panel">{location}</div>
        <div className="flex min-h-0 flex-col border-line border-b-(length:--outline) bg-panel has-[.push-down[data-open=true]]:min-h-band-least">
          {band}
        </div>
        <div
          data-messages
          className="min-h-0 overflow-y-auto overflow-x-hidden not-empty:min-h-messages-least"
        >
          {notices}
        </div>
        <div className="min-h-0 overflow-auto">{grid}</div>
        {gridFoot}
      </main>
      <SidePanel
        layout={layout}
        side="pane"
        header={paneHeader}
        full={full}
        drop="pane"
        overlay={paneOverlay}
      >
        {pane}
      </SidePanel>
    </div>
  );
}
