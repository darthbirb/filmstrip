import { convertFileSrc } from "@tauri-apps/api/core";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";

import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { EmptyState } from "../../ui/EmptyState";
import { useContextMenu } from "../../ui/Menu";
import { itemMenu } from "../menus/item-menu";
import { useBars } from "./bars";
import { useFullScreen } from "./full-screen";
import { holdPicture, reachPicture } from "./picture-focus";
import { Unshown, unshownMessage, useUnshown } from "./Unshown";
import { useZoom, ZoomPlate } from "./useZoom";
import { Video } from "./VideoPlate";
import { type Size, STAND_IN_SHAPE } from "./zoom";

type Props = {
  item: ItemDetail;
  /** Fill the space given, or take the item's own shape across the width. */
  fill?: boolean;
};

// The picture sizes itself and carries the corner and the outline. DECISIONS.md "The pane".
const FITS = "pane-arrive max-h-full max-w-full";
const PICTURE = `pane-picture ${FITS}`;

/**
 * The ring of what fills the window, a video's drawn round the window as a picture's is. At rest there is
 * only the picture, so it comes with the bars. DECISIONS.md "Full screen".
 */
const RING = {
  docked: "focus-ring rounded-control",
  in: "focus-ring-window",
  out: "outline-none",
};

/** The item itself: a picture once its original is in, a video over its poster, or what stands in for either. */
export function Media({ item, fill = false }: Props) {
  const [shown, setShown] = useState(false);
  const { unshown, offline, attempt, fail } = useUnshown(item);
  const area = useRef<HTMLDivElement>(null);
  // Only the pane's picture zooms, and only once the original is in: a thumbnail has no pixels to spare.
  const [own, setOwn] = useState<Size | null>(null);
  const known = item.width && item.height ? { width: item.width, height: item.height } : null;
  const zoom = useZoom(area, fill && item.kind === "image" ? (own ?? known) : null, own !== null);
  // The item is already the one shown, so its menu's Full screen only has to go there.
  const context = useContextMenu();
  const onError = () => {
    // What fails may hold the focus, and is about to go.
    if (area.current?.contains(document.activeElement)) area.current.focus();
    setShown(false);
    setOwn(null);
    fail();
  };

  useEffect(() => {
    if (!fill || !area.current) return;
    return holdPicture(item.id, area.current);
  }, [fill, item.id]);

  const full = useFullScreen();
  const bars = useBars();
  const picture = full && fill ? FITS : PICTURE;
  // A file that cannot be shown has no picture to keep clear of it.
  const ring = RING[fill ? (unshown && full ? "in" : bars) : "docked"];
  // biome-ignore lint/correctness/useExhaustiveDependencies: entering full screen is what brings a folded pane within reach.
  useEffect(() => {
    if (fill && area.current) reachPicture(item.id, area.current);
  }, [fill, item.id, full]);

  // The picture is too large to hang a menu or a picker off, so both stand where it was asked: at
  // the pointer, or in its middle for the keyboard.
  const openMenu = (event: MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at =
      event.button === -1
        ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
        : { x: event.clientX, y: event.clientY };
    const groups = itemMenu(item, () => {}, { against: at });
    context.open(event, item.diskName, { groups }, at);
  };

  // The figure that was pressed goes with the zoom, and may have had the focus.
  const toFit = () => {
    zoom.fit();
    area.current?.focus({ preventScroll: true });
  };

  let body: ReactNode;
  if (unshown) {
    body = offline ? (
      <EmptyState glyph="unplugged" title={unshownMessage(item, offline)} />
    ) : (
      <Unshown item={item} area={area} />
    );
  } else if (item.kind === "video") {
    body = (
      <Video
        key={attempt}
        className={picture}
        ring={full && fill ? "outline-none" : ring}
        style={{ aspectRatio: aspect(item) }}
        src={convertFileSrc(item.path)}
        poster={item.thumb ? convertFileSrc(item.thumb) : undefined}
        durationMs={item.durationMs}
        frameUs={item.frameUs}
        onError={onError}
      />
    );
  } else if (item.kind === "image") {
    body = (
      // Nothing stands in while it loads, so it never flashes low. DECISIONS.md "The pane".
      <img
        key={attempt}
        className={`${zoom.zoomed ? `${full ? "" : "pane-picture"} max-w-none` : picture} ${shown ? "" : "opacity-0"}`}
        style={zoom.style}
        src={convertFileSrc(item.path)}
        alt={item.diskName}
        decoding="async"
        draggable={false}
        onLoad={(event) => {
          setShown(true);
          const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
          if (fill) setOwn({ width, height });
        }}
        onError={onError}
      />
    );
  } else {
    body = (
      <span className="in-[.bg-stage]:text-on-veil-mid text-fg-dim text-ui">
        {item.ext.toUpperCase() || "File"}
      </span>
    );
  }

  return (
    <figure
      className={`m-0 flex flex-col ${fill ? "min-h-0 min-w-0 flex-1" : "w-full"} ${
        full && fill
          ? "has-data-empty:pt-header has-data-empty:pb-(--bars-foot,0px)"
          : "has-data-empty:min-h-fit"
      }`}
    >
      {/* A box that can be smaller than what it holds, so a tall picture shrinks to it rather than
          running past the actions below. DESIGN.md "Shapes". */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the right-click menu repeats the bar's verbs, which the keyboard reaches there; a zoomable picture is a focusable group */}
      <div
        ref={area}
        tabIndex={fill ? -1 : undefined}
        {...zoom.handlers}
        onContextMenu={(event) => openMenu(event)}
        className={`relative flex min-h-0 items-center justify-center ${fill ? "flex-1" : "max-h-(--pane-media-max) w-full"} ${
          full && fill ? "has-data-empty:overflow-auto" : "has-data-empty:min-h-fit"
        } ${ring} ${zoom.zoomed ? "overflow-clip" : ""} ${zoom.cursor}`}
      >
        {body}
        {zoom.zoomed && <ZoomPlate percent={zoom.percent} onFit={toFit} />}
      </div>
      {/* Beside the area, not in it: a wheel over the open menu is not a wheel over the picture. */}
      {context.menu}
    </figure>
  );
}

function aspect(item: ItemDetail) {
  return item.width && item.height
    ? item.width / item.height
    : STAND_IN_SHAPE.width / STAND_IN_SHAPE.height;
}
