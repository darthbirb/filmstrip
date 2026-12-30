import { type RefObject, useLayoutEffect, useRef, useState } from "react";

import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { copyItemPaths, openItem, revealItem } from "../../ipc/commands";
import { Button } from "../../ui/Button";
import { GlyphButton } from "../../ui/GlyphButton";
import type { GlyphName } from "../../ui/glyphs";
import { Menu } from "../../ui/Menu";
import { failed } from "../failure";
import { setFavourite, useFavourite } from "../favourites";
import { whileFree } from "../key-free";
import { type FileKey, fileKey } from "../keys";
import { copyFiles } from "../paste/clipboard";
import { copiedFailed, openFailed, pathsFailed, shownFailed } from "../undo/lines";
import { answerOnBar, keepFocusThrough } from "./act-focus";
import { deleteFiles } from "./delete";
import { openMovePicker } from "./move-picker";
import { startRename } from "./rename";
import { restoreFiles } from "./restore";

type Action = {
  id: string;
  label: string;
  glyph: GlyphName;
  menuOnly?: boolean;
  /** The key that acts as it does, while this file is what the keys act on. */
  keyed?: FileKey;
  run: () => void;
};

/** The pane's bar under what it shows. Its groups keep the bar's own gap, which it measures by. */
export const BAR =
  "flex h-header shrink-0 items-center gap-2 border-line border-t-(length:--outline) bg-panel px-3.5";

/** What the app can do to the file the pane is showing. DECISIONS.md "The pane". */
export function Actions({ item }: { item: ItemDetail }) {
  return item.trashedAt === null ? <InLibrary item={item} /> : <InTrash item={item} />;
}

/**
 * A file in the Trash has the way back and nothing else, worded and from the left, with no ⋯
 * because there is nothing left for it to hold. Pane sheet "A file in the Trash".
 */
function InTrash({ item }: { item: ItemDetail }) {
  const bar = useRef<HTMLDivElement>(null);
  const restoreTo = useRef<HTMLButtonElement>(null);
  useAnswer(bar, item.id);
  return (
    <div ref={bar} role="toolbar" aria-label="Actions" className={BAR}>
      <Button
        glyph="putBack"
        kind="move"
        onClick={() => keepFocusThrough("Restore", restoreFiles([item.id]))}
      >
        Restore
      </Button>
      <Button
        ref={restoreTo}
        glyph="moveTo"
        kind="move"
        onClick={() => {
          const element = restoreTo.current;
          if (!element) return;
          openMovePicker({
            restoring: [item.id],
            folderId: item.folderId,
            anchor: { element },
            keepFocus: "Restore to…",
          });
        }}
      >
        Restore to…
      </Button>
    </div>
  );
}

function InLibrary({ item }: { item: ItemDetail }) {
  const bar = useRef<HTMLDivElement>(null);
  const kept = useRef<HTMLDivElement>(null);
  const moveTo = useRef<HTMLButtonElement>(null);
  const favorite = useFavourite(item.id, item.favorite);
  useAnswer(bar, item.id);

  // Written in the order the drawing writes them, which is also the order they leave the bar.
  const actions: Action[] = [
    {
      id: "reveal",
      label: "Show in Explorer",
      glyph: "folderOpen",
      run: () => void revealItem(item.id).catch(failed(shownFailed(item.diskName))),
    },
    {
      id: "copy",
      label: "Copy",
      glyph: "copy",
      keyed: "copy",
      run: () => void copyFiles([item.id]).catch(failed(copiedFailed(item.diskName))),
    },
    {
      id: "copy-path",
      label: "Copy as Path",
      glyph: "copy",
      menuOnly: true,
      keyed: "copyPath",
      run: () => void copyItemPaths([item.id]).catch(failed(pathsFailed(item.diskName))),
    },
    {
      id: "open",
      label: "Open with Default App",
      glyph: "openExternal",
      run: () => void openItem(item.id).catch(failed(openFailed(item.diskName))),
    },
  ];

  const keyOf = (keyed?: FileKey) => (keyed ? fileKey(keyed, [item.id]) : null);
  const buttons = actions.filter((action) => !action.menuOnly);
  const fits = useFitting(bar, kept, buttons.length);
  const shown = buttons.slice(0, fits);
  const folded = actions.filter((action) => action.menuOnly || !shown.includes(action));

  return (
    <div ref={bar} role="toolbar" aria-label="Actions" className={BAR}>
      {/* Favourite and Move to… never leave the bar: they are the two that change the library. */}
      <div ref={kept} className="flex shrink-0 items-center gap-2">
        <GlyphButton
          glyph="star"
          filled={favorite}
          swells
          pressed={favorite}
          kind={favorite ? "favourite" : "plain"}
          label={favorite ? "Remove Favourite" : "Favourite"}
          onClick={() => setFavourite(item, !favorite)}
        />
        <Button
          ref={moveTo}
          glyph="moveTo"
          kind="move"
          onClick={() => {
            const element = moveTo.current;
            if (element) {
              openMovePicker({
                itemIds: [item.id],
                folderId: item.folderId,
                anchor: { element },
                keepFocus: "Move to…",
              });
            }
          }}
        >
          Move to…
        </Button>
      </div>
      <div className="ml-auto flex items-center gap-2">
        {shown.map((action) => (
          <GlyphButton
            key={action.id}
            glyph={action.glyph}
            label={action.label}
            shortcut={whileFree(() => keyOf(action.keyed))}
            onClick={action.run}
          />
        ))}
        {/* Delete keeps its place beside the ⋯ at every width. DECISIONS.md "The pane". */}
        <GlyphButton
          glyph="trash"
          label="Delete"
          shortcut={whileFree(() => keyOf("delete"))}
          kind="danger"
          onClick={() => keepFocusThrough("Delete", deleteFiles([item.id]))}
        />
        {/* Always there: Rename lives in it, whatever else has left the bar. */}
        <Menu
          label="More"
          glyph="more"
          groups={() => [
            [
              ...folded.map((action) => ({
                id: action.id,
                label: action.label,
                glyph: action.glyph,
                shortcut: keyOf(action.keyed),
                onSelect: action.run,
              })),
              {
                id: "rename",
                label: "Rename",
                glyph: "rename",
                onSelect: () => startRename(item.id),
              },
            ],
          ]}
        />
      </div>
    </div>
  );
}

/** A bar drawn after an act took its file's bar away answers for the focus that act left. */
function useAnswer(bar: RefObject<HTMLElement | null>, shown: number) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a bar newly drawn answers.
  useLayoutEffect(() => {
    if (bar.current) answerOnBar(bar.current, shown);
  }, [bar]);
}

/**
 * How many of the glyph buttons the bar has room for beside what it always keeps: Favourite and
 * Move to…, Delete, and the ⋯. Measured, never a width written down.
 */
function useFitting(
  bar: RefObject<HTMLElement | null>,
  kept: RefObject<HTMLElement | null>,
  count: number,
) {
  const [fits, setFits] = useState(count);

  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      const gap = Number.parseFloat(style.columnGap) || 0;
      const padding =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      // Every glyph button is the same square, so one of them measures them all.
      const unit = element.querySelector("button")?.getBoundingClientRect().width ?? 0;
      const room = element.clientWidth - padding - (kept.current?.offsetWidth ?? 0) - gap;
      if (unit <= 0 || room <= 0) return;
      // The squares that fit, then Delete, then the ⋯.
      const width = (n: number) => (n + 2) * (unit + gap) - gap;
      let n = count;
      while (n > 0 && width(n) > room) n--;
      setFits(n);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [bar, kept, count]);

  return fits;
}
