import { convertFileSrc } from "@tauri-apps/api/core";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { EmptyState } from "../../ui/EmptyState";
import { useContextMenu } from "../../ui/Menu";
import { itemMenu } from "../menus/item-menu";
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
const PICTURE = "pane-picture pane-arrive max-h-full max-w-full";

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
  // biome-ignore lint/correctness/useExhaustiveDependencies: entering full screen is what brings a folded pane within reach.
  useEffect(() => {
    if (fill && area.current) reachPicture(item.id, area.current);
  }, [fill, item.id, full]);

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
        className={PICTURE}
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
        className={`${zoom.zoomed ? "pane-picture max-w-none" : PICTURE} ${shown ? "" : "opacity-0"}`}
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
      className={`m-0 flex flex-col ${fill ? "min-h-0 min-w-0 flex-1 has-data-empty:min-h-fit" : "w-full"}`}
    >
      {/* A box that can be smaller than what it holds, so a tall picture shrinks to it rather than
          running past the actions below. DESIGN.md "Shapes". */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the right-click menu repeats the bar's verbs, which the keyboard reaches there; a zoomable picture is a focusable group */}
      <div
        ref={area}
        tabIndex={fill ? -1 : undefined}
        {...zoom.handlers}
        onContextMenu={(event) =>
          context.open(event, item.diskName, { groups: itemMenu(item, () => {}) })
        }
        className={`relative flex min-h-0 items-center justify-center ${fill ? "flex-1 has-data-empty:min-h-fit" : "max-h-(--pane-media-max) w-full"} ${own ? "focus-ring rounded-control" : ""} ${zoom.zoomed ? "overflow-hidden" : ""} ${zoom.cursor}`}
      >
        {body}
        {zoom.zoomed && <ZoomPlate percent={zoom.percent} onFit={zoom.fit} />}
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
