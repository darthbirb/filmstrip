import { type CSSProperties, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import type { Naming } from "../../ipc/bindings/Naming";
import { Button } from "../../ui/Button";
import { focusOwner } from "../../ui/focus-back";
import { Glyph } from "../../ui/Glyph";
import { keepEscape } from "../../ui/Menu";
import { Segmented } from "../../ui/Segmented";
import { anchorTo } from "../../ui/Still";
import { HEADING, OVER, RULE, SURFACE, UNDER } from "../../ui/surface";
import { Figures } from "../../ui/Upright";
import { whenFaded } from "../../ui/when-faded";
import { getPreferences } from "../preferences";
import { closeSheet, openSheet, type Sheet, skippedNote, startSheet, useSheet } from "./export";

const NAMINGS = [
  { value: "keep", label: "Keep Names" },
  { value: "folders", label: "Folder and Date" },
] as const;

// Where it goes instead when it would leave the window. Edge tries five at most.
const IN_WINDOW = "flip-block, flip-inline, flip-block flip-inline, --slide, --corner";

/** The export sheet, while one is open. */
export function ExportSheetHost() {
  const { sheet, opened } = useSheet();
  return sheet ? <ExportSheet key={opened} sheet={sheet} /> : null;
}

/**
 * How the files are named, the first as it will be in the zip, the zip, and Export: against what
 * asked, in the menu's surface, `menu-facts` wide. DECISIONS.md "Exporting a zip".
 */
export function ExportSheet({ sheet }: { sheet: Sheet }) {
  const { plan, zip, anchor, below } = sheet;
  const name = `--export-sheet-${useId().replace(/[^\w-]/g, "")}`;
  const surface = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const [naming, setNaming] = useState<Naming>(() => getPreferences().exportNaming ?? "keep");

  useLayoutEffect(() => {
    const element = surface.current;
    if (!element) return;
    const loose = anchorTo(anchor, name);
    if (!element.matches(":popover-open")) element.showPopover();
    go.current?.focus();
    return loose;
  }, [anchor, name]);

  // The sheet goes with what it hangs from.
  useEffect(() => {
    if (!anchor.isConnected) openSheet(null);
  });

  const close = () => {
    if (surface.current?.matches(":popover-open")) surface.current.hidePopover();
  };
  const start = () => {
    close();
    void startSheet(sheet, naming);
  };

  return (
    <div
      ref={surface}
      popover="auto"
      role="dialog"
      aria-label={sheet.heading.join(" · ")}
      onToggle={(event) => {
        if (event.newState !== "closed") return;
        if (
          surface.current?.contains(document.activeElement) ||
          document.activeElement === document.body
        )
          focusOwner(anchor);
        whenFaded(surface.current, () => closeSheet(sheet));
      }}
      onKeyDown={(event) => {
        keepEscape(event);
        // Enter takes the naming shown, from the pair as from Export.
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          start();
        }
      }}
      style={
        {
          positionAnchor: name,
          left: "anchor(left)",
          ...(below ? { top: "anchor(bottom)" } : { bottom: "anchor(top)" }),
          positionTryFallbacks: IN_WINDOW,
        } as CSSProperties
      }
      className={`max-h-[calc(100dvh-2*var(--drop))] w-menu-facts ${(below ? UNDER : OVER).start} ${SURFACE}`}
    >
      <p className={HEADING}>
        <span className="truncate">
          <Figures parts={sheet.heading} />
        </span>
      </p>
      <div className="flex flex-col gap-2 px-1 pt-0.5 pb-1.5">
        <Segmented
          label="Names in the zip"
          options={NAMINGS}
          value={naming}
          onChange={setNaming}
          fill
        />
        <span className="flex flex-col gap-0.5 px-1 text-small">
          <span className="truncate text-fg-dim">{plan.first.dir}</span>
          <span className="truncate text-fg-mid">
            {naming === "keep" ? plan.first.keep : plan.first.folders}
          </span>
        </span>
      </div>
      <hr className={RULE} />
      <span title={zip.path} className="flex h-control items-center gap-2 px-2 text-ui">
        <Glyph name="zip" className="shrink-0 text-fg-dim text-glyph" />
        <span className="min-w-0 flex-1 truncate">{zip.zip}</span>
        <span className="shrink-0 text-fg-dim text-small">{zip.place}</span>
      </span>
      {plan.away > 0 && (
        <span className="flex items-start gap-2 px-2 py-1 text-fg-dim text-small">
          <Glyph name="unplugged" className="shrink-0 text-fg-faint text-glyph" />
          <span className="text-pretty">{skippedNote(plan)}</span>
        </span>
      )}
      <hr className={RULE} />
      <div className="flex gap-1.5 p-1">
        <Button ref={go} glyph="zip" onClick={start}>
          Export
        </Button>
        <Button onClick={close}>Cancel</Button>
      </div>
    </div>
  );
}
