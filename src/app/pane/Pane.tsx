import { useLayoutEffect } from "react";

import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { Files, formatBytes, formatDimensions, formatDuration } from "../../lib/format";
import { EmptyState } from "../../ui/EmptyState";
import { GlyphButton } from "../../ui/GlyphButton";
import { whileFree } from "../key-free";
import { useIndex } from "../navigation/index-store";
import { usePreferences } from "../preferences";
import { Actions } from "./Actions";
import { answerOnEmpty, keepFocusForGrid } from "./act-focus";
import { useFullBars } from "./bars";
import { Details } from "./Details";
import { DetailsToggle } from "./DetailsToggle";
import { FolderPane, FolderPaneHeader } from "./FolderPane";
import {
  fullScreenKey,
  setFullScreen,
  useFullScreen,
  useFullScreenFocus,
  useFullScreenKey,
} from "./full-screen";
import { HeaderFigures } from "./HeaderFigures";
import { useHeaderExtension } from "./header-extension";
import { Media } from "./Media";
import { Gone, PaneDetails, PaneFoot, Stage } from "./PaneBars";
import { PaneSet } from "./PaneSet";
import { usePaneDetail, usePaneFolderDetail, usePaneSetDetail } from "./pane-detail";
import { usePaneItem, usePaneSet } from "./pane-store";
import { Strip } from "./Strip";

/**
 * The pane's header row: the way into full screen, then the item's shape and size, opening onto
 * everything else known about it, which then says them. Both go with the item, so an empty pane's
 * header holds only its fold, and in full screen only the way out.
 */
export function PaneHeader() {
  const shown = usePaneDetail();
  const set = usePaneSet();
  const several = usePaneSetDetail();
  const folder = usePaneFolderDetail();
  const full = useFullScreen();
  const led = useHeaderExtension();
  const open = usePreferences().details ?? false;
  const into = (
    <GlyphButton
      glyph={full ? "leaveFullScreen" : "fullScreen"}
      label={full ? "Exit Full Screen" : "Full Screen"}
      pressed={full}
      shortcut={whileFree(fullScreenKey)}
      onClick={() => setFullScreen(!full)}
    />
  );
  if (folder.status === "ready") return <FolderPaneHeader shown={folder} into={into} />;
  if (folder.status !== "empty") return full ? into : null;
  // Details are about one file, so a set's header counts them and is not a disclosure.
  if (set.length > 1) {
    return (
      <div className="flex min-w-0 items-center gap-2.25">
        {into}
        <span className="flex h-control min-w-0 flex-1 items-center font-semibold text-fg-mid text-ui tabular-nums">
          <HeaderFigures parts={setSummary(set.length, several)} />
        </span>
      </div>
    );
  }
  if (shown.status !== "ready") return full ? into : null;
  return (
    <DetailsToggle into={into}>
      {open ? (
        <span className="min-w-0 flex-1 truncate">Details</span>
      ) : (
        <HeaderFigures parts={summary(shown.item, led === shown.item.id)} />
      )}
    </DetailsToggle>
  );
}

/** The item last clicked: its details when opened, the picture, and the strip it was chosen from. PRODUCT.md "The three panels". */
export function Pane() {
  const shown = usePaneDetail();
  const set = usePaneSet();
  const several = usePaneSetDetail();
  const folder = usePaneFolderDetail();
  useFullBars();
  useFullScreenFocus();
  useFullScreenKey(folder.status === "ready" || set.length > 1 || shown.status === "ready");
  if (folder.status !== "empty") return <FolderPane shown={folder} />;
  if (set.length > 1) {
    // The bar goes, as wherever there is no one file to act on. Pane › several.
    return (
      <div className="flex h-full flex-col">
        <h2 className="sr-only">{Files(set.length)}</h2>
        <Stage place="between">{several && <PaneSet items={several} />}</Stage>
        <PaneFoot>
          <Strip />
        </PaneFoot>
      </div>
    );
  }
  if (shown.status === "loading") return null;
  if (shown.status !== "ready") return <Empty gone={shown.status === "gone" ? shown : null} />;
  const { item, tags } = shown;
  return (
    <div className="flex h-full flex-col">
      <h2 className="sr-only">{item.diskName}</h2>
      <PaneDetails>
        <Details item={item} tags={tags} />
      </PaneDetails>
      <Stage place="whole" inset>
        <Media key={item.id} item={item} fill />
      </Stage>
      <PaneFoot>
        <Actions key={item.id} item={item} />
        <Strip />
      </PaneFoot>
    </div>
  );
}

function Empty({ gone }: { gone: { path: string | null } | null }) {
  const { sources } = useIndex();
  const full = useFullScreen();
  const nothing = usePaneItem() === null;
  // With nothing to look at there is nothing to fill the screen with, and the grid has the focus next.
  useLayoutEffect(() => {
    if (full && nothing) {
      keepFocusForGrid();
      setFullScreen(false);
    } else answerOnEmpty();
  }, [full, nothing]);
  // With no sources there is nothing to choose, so the pane is as bare as its header.
  if (sources?.length === 0) return null;
  return gone ? (
    <Gone>
      <EmptyState glyph="image" title="This File Has Gone" path={gone.path ?? undefined} />
    </Gone>
  ) : (
    <EmptyState glyph="image" title="Nothing Chosen Yet" />
  );
}

/** How many files a set holds, and once they are read, what they weigh together. */
function setSummary(count: number, items: readonly ItemDetail[] | null) {
  if (!items) return [Files(count)];
  return [Files(count), formatBytes(items.reduce((sum, item) => sum + item.sizeBytes, 0))];
}

/**
 * Shape, length and size: what the header row says before the details are opened, after the
 * extension of a file whose plate has no room for it.
 */
function summary(item: ItemDetail, led: boolean) {
  return [
    led ? `.${item.ext}` : null,
    item.width !== null && item.height !== null ? formatDimensions(item.width, item.height) : null,
    item.durationMs !== null ? formatDuration(item.durationMs) : null,
    formatBytes(item.sizeBytes),
  ].filter((part) => part !== null);
}
