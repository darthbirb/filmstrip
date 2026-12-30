import type { ReactNode } from "react";

import { PushDown } from "../../ui/PushDown";
import { usePreferences } from "../preferences";
import { useBarRoom, useBars } from "./bars";
import { DETAILS, DETAILS_BOX, DETAILS_ID, STAGE } from "./DetailsToggle";
import { OVER, SLIDES } from "./over";

/** What is known about what the pane shows, opened under its header; in full screen a part of the top bar. */
export function PaneDetails({ children }: { children: ReactNode }) {
  const open = usePreferences().details ?? false;
  const bars = useBars();
  const room = useBarRoom("--bars-details");
  const place =
    bars === "docked"
      ? "contents"
      : `top-header flex max-h-[min(50%,100%-var(--spacing-header)-var(--bars-foot,0px)-var(--spacing-over-foot))] flex-col ${OVER} ${SLIDES} ${bars === "out" ? "-translate-y-[calc(100%+var(--spacing-header))]" : ""}`;
  return (
    <div
      ref={room}
      data-bars={bars === "docked" ? undefined : "details"}
      inert={bars === "out"}
      className={place}
    >
      <PushDown open={open} className={DETAILS_BOX}>
        <section id={DETAILS_ID} aria-label="Details" className={DETAILS}>
          {children}
        </section>
      </PushDown>
    </div>
  );
}

/** The actions and the filmstrip: rows under the picture, and in full screen the bar at its foot. */
export function PaneFoot({ children }: { children: ReactNode }) {
  const bars = useBars();
  const room = useBarRoom("--bars-foot");
  return (
    <div
      ref={room}
      data-bars={bars === "docked" ? undefined : "foot"}
      inert={bars === "out"}
      className={
        bars === "docked"
          ? "shrink-0"
          : `bottom-0 not-has-[>[role=toolbar]]:not-empty:border-t-(length:--outline) border-line ${OVER} ${SLIDES} ${bars === "out" ? "translate-y-full" : ""}`
      }
    >
      {children}
    </div>
  );
}

const PLACES = {
  /** One picture has the whole window, and the bars come in over it. */
  whole: "absolute inset-0",
  /** What has controls of its own at its edges keeps to the room between the bars, open details one of them. */
  between:
    "absolute inset-x-0 top-[calc(var(--spacing-header)+var(--bars-details,0px))] bottom-(--bars-foot,0px) has-data-empty:overflow-auto",
};

/** Where what is shown stands. DECISIONS.md "Full screen". */
export function Stage({
  place,
  inset = false,
  layout = "flex",
  children,
}: {
  place: keyof typeof PLACES;
  /** The pane's own inset round it, which a picture alone in the window has none of. */
  inset?: boolean;
  layout?: "flex" | "grid";
  children: ReactNode;
}) {
  const full = useBars() !== "docked";
  const gap = inset && !(full && place === "whole") ? "p-stage" : "";
  return (
    <div
      data-stage
      tabIndex={full ? -1 : undefined}
      className={`outline-none ${layout} ${gap} ${full ? PLACES[place] : STAGE}`}
    >
      {children}
    </div>
  );
}

/** What says that something has gone, clear of the bar over it in full screen. */
export function Gone({ children }: { children: ReactNode }) {
  const full = useBars() !== "docked";
  return full ? (
    <div data-stage tabIndex={-1} className={`outline-none ${PLACES.between}`}>
      {children}
    </div>
  ) : (
    children
  );
}
