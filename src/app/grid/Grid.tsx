import { convertFileSrc } from "@tauri-apps/api/core";
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { FolderMatch } from "../../ipc/bindings/FolderMatch";
import type { Hit } from "../../ipc/bindings/Hit";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { Origin } from "../../ipc/bindings/Origin";
import type { Trashed } from "../../ipc/bindings/Trashed";
import { formatCount, formatDate, formatDuration } from "../../lib/format";
import { FolderCard } from "../../ui/FolderCard";
import { Glyph } from "../../ui/Glyph";
import { type HeadedMenu, useContextMenu } from "../../ui/Menu";
import { SelectBox } from "../../ui/SelectBox";
import { SkeletonTile } from "../../ui/Skeleton";
import { TILE_FRAME, TileFace } from "../../ui/TileFace";
import { type MarkSizes, markSizes, tileFit } from "../../ui/tile-fit";
import { inPixels } from "../../ui/token";
import { Upright } from "../../ui/Upright";
import { useFavourites } from "../favourites";
import { fromFocus, groundMenu, placeMenu } from "../menus/ground";
import { itemMenu, setMenu } from "../menus/item-menu";
import { useIndex } from "../navigation/index-store";
import { useFailures } from "../navigation/work-store";
import { answerOnGrid } from "../pane/act-focus";
import { setFullScreen } from "../pane/full-screen";
import { paneFollows, showInPane, usePaneItem, usePaneSet } from "../pane/pane-store";
import { startRename } from "../pane/rename";
import { useOutsideDrag } from "../paste/drop";
import { type Place, placeKey, setPlace, usePlace } from "../place";
import { usePreferences } from "../preferences";
import { useSearchOutcome } from "../search/results";
import { scopeTo } from "../search/search";
import { saidPath } from "../sorting-box";
import { pressTile } from "./drag";
import { EmptyPlace } from "./EmptyPlace";
import { FirstLaunch } from "./FirstLaunch";
import { whenReleased } from "./held-key";
import { rowOf, step } from "./keys";
import { type LayoutMode, rowAt } from "./layout";
import { inTrash } from "./place-items";
import { useScrub } from "./scrub";
import {
  checkRange,
  keepChecked,
  toggleChecked,
  useChecked,
  useSelection,
  useSelectionKeys,
} from "./selection";
import { tileSize, useTileWheel } from "./TileSize";
import { useGridItems } from "./useGridItems";
import { useLayout } from "./useLayout";

/** The current place's pictures, laid out in rows and drawn only where they can be seen. */
export function Grid({ mode }: { mode: LayoutMode }) {
  const place = usePlace();
  const items = useGridItems(place);
  const inPane = usePaneItem();
  const paneSet = usePaneSet();
  const shownHere = useMemo(() => new Set(paneSet), [paneSet]);
  const { tile } = usePreferences();
  const scroller = useRef<HTMLDivElement>(null);
  const view = useViewport(scroller);
  useTileWheel(scroller, place !== null);
  const { gap, inset } = view;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the tokens are read again as the text size changes.
  const marks = useMemo(markSizes, [view.rem]);
  const rowHeight = tileSize(tile) * view.rem;
  // The Trash runs newest first under a heading per day, each tile saying where it came from.
  // Only once its own rows have come: the place changes a render before the items do.
  const trashed =
    place?.kind === "trash" && items?.every((item) => "trashedAt" in item)
      ? (items as Trashed[])
      : null;
  const days = useMemo(() => (trashed ? byDay(trashed) : null), [trashed]);
  // A search's folders stand before its files, each file saying where it lives. Artboards › A
  // search is a place.
  const search = place?.kind === "search" ? place : null;
  const outcome = useSearchOutcome(search?.query);
  const found = (search && outcome?.kind === "found" && outcome.folders) || NO_FOLDERS;
  const { sources } = useIndex();
  const hits = search && items?.every((item) => "at" in item) ? (items as Hit[]) : null;
  const [block, setBlock] = useState<HTMLDivElement | null>(null);
  const foldersHeight = useHeight(block);
  const filesLead = found.length > 0 ? foldersHeight + gap + view.heading : 0;
  const sections = useMemo(() => {
    if (days) return { groups: days.starts, lead: view.heading, below: view.caption };
    if (hits) return { groups: Uint32Array.of(0), lead: filesLead, below: view.caption };
    return null;
  }, [days, hits, filesLead, view.heading, view.caption]);
  const result = useLayout(items ?? [], view.width - inset * 2, rowHeight, gap, mode, sections);
  const reading = place !== null && items === null;
  // Files from Explorer over a grid that takes them: its row's ring, inside its edge, and no wash.
  const outside = useOutsideDrag()?.over;
  const lit = outside?.rowId === null && outside.landing.kind !== "refuse";
  const selection = useSelection();
  const checked = new Set(selection.ids);
  const checkedRows = useChecked();
  const isFavourite = useFavourites();
  const failures = useFailures();
  const failed = useMemo(
    () => new Set(failures.flatMap((one) => (one.kind === "thumb" ? [one.itemId] : []))),
    [failures],
  );
  // On a checked tile the set's menu; on any other, that tile's own, and the set is kept.
  const setOf = () => setMenu(checkedRows, checkedRows.every(inTrash));
  // A checked tile carries the set, any other itself alone; a trashed file only goes by Restore.
  const press = (event: PointerEvent, item: ItemRow) =>
    pressTile(event, item, () => (checked.has(item.id) ? checkedRows : [item]));
  const order = useMemo(() => (items ?? []).map((item) => item.id), [items]);
  const indexOf = useMemo(() => new Map(order.map((id, index) => [id, index])), [order]);
  useSelectionKeys(order);

  // The grid is one tab stop: the tile the ring is on, else the one in the pane, else the first.
  const [ringed, setRinged] = useState<number | null>(null);
  const ring = [ringed, inPane, order[0]].find((id) => id != null && indexOf.has(id)) ?? null;
  const focusing = useRef<number | null>(null);

  // A file that leaves the grid leaves the set. Artboards › Selecting.
  useEffect(() => {
    if (items) keepChecked(items);
  }, [items]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each list drawn answers.
  useLayoutEffect(() => {
    if (scroller.current) answerOnGrid(scroller.current);
  }, [order]);

  // Once the ring has moved, its tile scrolls into view and takes the focus.
  useLayoutEffect(() => {
    const id = focusing.current;
    const element = scroller.current;
    const index = id === null ? undefined : indexOf.get(id);
    if (index === undefined || !element || !result) return;
    focusing.current = null;
    const row = rowOf(result, index);
    const top = result.rowTops[row] ?? 0;
    const bottom = top + (result.rowHeights[row] ?? 0) + (sections?.below ?? 0) + inset * 2;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (bottom > element.scrollTop + element.clientHeight) {
      element.scrollTop = bottom - element.clientHeight;
    }
    element.querySelector<HTMLElement>(`[data-item="${id}"]`)?.focus({ preventScroll: true });
  });

  /** The file F2 renames: the one whose tile has the focus, unless it is in the Trash. */
  const renamed = (focus: HTMLElement | null) => {
    const index = indexOf.get(Number(focus?.dataset.item));
    const item = index === undefined ? undefined : items?.[index];
    return item && !inTrash(item) ? item : null;
  };

  // The open pane goes where the ring goes; a key held takes it along only once it is let go, if
  // the focus is still in the grid and the grid still on that place. DECISIONS.md "The grid".
  const follow = (id: number) => {
    if (paneFollows()) showInPane(id, place);
  };
  const here = placeKey(place);
  const settle = useRef((_: string) => {});
  settle.current = (pressedIn) => {
    if (ring === null || pressedIn !== here) return;
    if (scroller.current?.contains(document.activeElement)) follow(ring);
  };
  const forgetHeld = useRef(() => {});
  useEffect(() => () => forgetHeld.current(), []);

  // The arrows move the ring; Space is the box, Enter shows the tile, F2 renames it.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const from = Number(target?.dataset.item);
    const index = indexOf.get(from);
    if (index === undefined || !result || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === "F2") {
      event.preventDefault();
      if (event.shiftKey || !renamed(target)) return;
      showInPane(from, place);
      startRename(from);
      return;
    }
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (event.shiftKey) return;
      if (event.key === " ") toggleChecked(from);
      else showInPane(from, place);
      return;
    }
    const next = step(result, order.length, index, event.key, view.height);
    const to = next === null ? undefined : order[next];
    if (to === undefined) return;
    event.preventDefault();
    setRinged(to);
    focusing.current = to;
    forgetHeld.current();
    if (event.shiftKey) checkRange(order, to, false, from);
    else if (event.repeat)
      forgetHeld.current = whenReleased(event.code, () => settle.current(here));
    else follow(to);
  };

  // A modified click changes only the set, and the pane stays where it is.
  const check = (event: MouseEvent, id: number) => {
    if (event.shiftKey) checkRange(order, id, event.ctrlKey);
    else toggleChecked(id);
  };

  // The place's own menu, on the ground between and under the tiles. DECISIONS.md "Right-click menus".
  const ground = useContextMenu();
  const grounded = place?.kind === "folder" || place?.kind === "sorting";
  const onGround = (event: MouseEvent<HTMLDivElement>) => {
    if (!place || (event.target as Element).closest("figure, button, [role=menu]")) return;
    const box = event.currentTarget.getBoundingClientRect();
    const at =
      event.button === -1
        ? { x: box.left + inset, y: box.top + inset }
        : { x: event.clientX, y: event.clientY };
    const menu = groundMenu(place, at);
    ground.open(event, menu.facts?.name ?? "", menu, at);
  };

  const tiles: ReactElement[] = [];
  if (items && result) {
    const draw = (index: number, row: number) => {
      const item = items[index];
      if (!item) return;
      tiles.push(
        <Tile
          key={item.id}
          item={item}
          at={index + 1}
          of={items.length}
          from={place}
          shown={shownHere.has(item.id)}
          starred={isFavourite(item.id, item.favorite)}
          failed={failed.has(item.id)}
          checked={checked.has(item.id)}
          boxes={checked.size > 0}
          ringed={item.id === ring}
          onCheck={check}
          setOf={setOf}
          renamed={renamed}
          onPress={inTrash(item) ? undefined : press}
          onRing={setRinged}
          onKeyDown={onKeyDown}
          left={(result.itemLeft[index] ?? 0) + inset}
          top={(result.rowTops[row] ?? 0) + inset}
          width={result.itemWidth[index] ?? 0}
          height={result.rowHeights[row] ?? 0}
          marks={marks}
          origin={trashed?.[index]?.from ?? hits?.[index]?.at}
          fromTrash={hits?.[index]?.trashedAt != null}
          below={sections?.below ?? 0}
        />,
      );
    };
    // A screen's height above and below is drawn ahead of the scroll, so a fling never shows gaps.
    const first = rowAt(result.rowTops, result.rows, view.top - view.height);
    const last = Math.min(
      rowAt(result.rowTops, result.rows, view.top + view.height * 2),
      result.rows - 1,
    );
    for (let row = first; row <= last; row += 1) {
      const start = result.rowStart[row] ?? 0;
      const end = Math.min(start + (result.rowLength[row] ?? 0), items.length);
      for (let index = start; index < end; index += 1) draw(index, row);
    }
    // The ringed tile is drawn wherever the scroll is, so the focus is never dropped with it.
    const at = ring === null ? undefined : indexOf.get(ring);
    if (at !== undefined) {
      const row = rowOf(result, at);
      if (row < first || row > last) draw(at, row);
    }
  }

  return (
    <div className="relative h-full">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the ground's menu is its place's row's, which the keyboard reaches there too. */}
      <div
        ref={scroller}
        aria-busy={reading || undefined}
        // Where a drag from Explorer finds the grid it rests on.
        data-drop="grid"
        // The menu key needs the focus here: a click on the ground keeps it, and Tab when no tile can.
        // An emptied pane hands the focus here too, so never no tabindex: DECISIONS.md "The pane".
        tabIndex={grounded && !items?.length ? 0 : -1}
        onContextMenu={onGround}
        className="focus-ring-inset mr-1 h-full overflow-auto [scrollbar-gutter:stable]"
      >
        {place === null && sources?.length === 0 ? (
          <FirstLaunch />
        ) : reading ? (
          <Reading
            width={view.width}
            height={view.height}
            rowHeight={rowHeight}
            gap={gap}
            inset={inset}
            mode={mode}
          />
        ) : items?.length === 0 && found.length === 0 && place ? (
          <EmptyPlace place={place} />
        ) : (
          <div
            className="relative"
            style={{
              height: Math.max(
                result && items?.length ? result.totalHeight + inset * 2 : 0,
                found.length > 0 ? foldersHeight + inset * 2 : 0,
              ),
            }}
          >
            {found.length > 0 && (
              <div
                ref={setBlock}
                className="absolute"
                style={{ top: inset, left: inset, right: inset }}
              >
                <h3 className={RUN}>
                  Folders <HeadingCount count={found.length} />
                </h3>
                <div className="flex flex-wrap gap-card-gap pb-2">
                  {found.map((folder) => (
                    <FolderCard
                      key={folder.id}
                      title={folder.title}
                      count={folder.count}
                      above={saidPath(folder.path, folder.sourceId, sources ?? []).slice(0, -1)}
                      matched={folder.matched}
                      cover={folder.cover ? convertFileSrc(folder.cover) : undefined}
                      onOpen={() =>
                        setPlace({ kind: "folder", sourceId: folder.sourceId, path: folder.path })
                      }
                      onMenu={(event) => {
                        const at: Place = {
                          kind: "folder",
                          sourceId: folder.sourceId,
                          path: folder.path,
                        };
                        const menu = placeMenu(at, fromFocus, {
                          folders: folder.childCount,
                          files: folder.ownCount,
                          allFiles: folder.count,
                        });
                        ground.open(event, folder.title, menu);
                      }}
                      onScope={() => void scopeTo(folder.path.map((crumb) => crumb.title))}
                    />
                  ))}
                </div>
              </div>
            )}
            {found.length > 0 && hits && hits.length > 0 && (
              <h3
                className={`absolute ${RUN}`}
                style={{ top: foldersHeight + gap + inset, left: inset, right: inset }}
              >
                Files <HeadingCount count={hits.length} />
              </h3>
            )}
            {/* Drawn once the layout that made room for them has come back. */}
            {result?.groupTops.length === days?.headings.length &&
              days?.headings.map((day, group) => (
                <h3
                  key={day}
                  className={`absolute ${RUN}`}
                  style={{
                    top: (result?.groupTops[group] ?? 0) + inset,
                    left: inset,
                    right: inset,
                  }}
                >
                  {day}
                </h3>
              ))}
            {items && items.length > 0 && (
              // biome-ignore lint/a11y/useSemanticElements: tiles placed by the layout are no table's rows and columns.
              <div
                role="grid"
                aria-label="Files"
                aria-multiselectable="true"
                aria-rowcount={items.length}
              >
                {tiles}
              </div>
            )}
          </div>
        )}
        {ground.menu}
      </div>
      {/* Over the tiles, which scroll under it. */}
      {lit && (
        <span
          aria-hidden="true"
          data-grid-lit
          className="pointer-events-none absolute inset-y-0 right-1 left-0 z-1 rounded-control inset-ring-2 inset-ring-move-ink"
        />
      )}
    </div>
  );
}

const NO_FOLDERS: FolderMatch[] = [];

/** The heading over a run of tiles, its space under it included. */
const RUN = "m-0 h-heading truncate text-fg text-run";

/** An element's height as it lays out, followed through every resize; nothing for no element. */
function useHeight(element: HTMLElement | null) {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!element) return setHeight(0);
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return height;
}

/** Where each day's run begins, newest first, and the heading it goes under. */
function byDay(items: readonly Trashed[]) {
  const starts: number[] = [];
  const headings: string[] = [];
  items.forEach((item, index) => {
    const day = formatDate(item.trashedAt);
    if (day === headings.at(-1)) return;
    starts.push(index);
    headings.push(day);
  });
  return { starts: Uint32Array.from(starts), headings };
}

// Common photograph shapes, so the stand-ins look like the rows that replace them.
const STAND_IN_SHAPES = [4 / 3, 3 / 2, 2 / 3, 16 / 9, 1, 3 / 4];

type ReadingProps = {
  width: number;
  height: number;
  rowHeight: number;
  gap: number;
  inset: number;
  mode: LayoutMode;
};

/** While a place is read, rows of stand-ins fill the view in the shape of what is coming. */
function Reading({ width, height, rowHeight, gap, inset, mode }: ReadingProps) {
  if (width <= 0 || rowHeight <= 0) return null;
  const count = Math.max(1, Math.ceil(height / (rowHeight + gap)));
  const rows = Array.from({ length: count }, (_, row) => ({
    key: `row-${row}`,
    shapes: standIns(row, width - inset * 2, rowHeight, gap, mode),
  }));
  return (
    <div
      data-testid="reading"
      aria-hidden="true"
      className="flex flex-col"
      style={{ padding: inset, gap }}
    >
      {rows.map((row) => (
        <div key={row.key} className="flex" style={{ height: rowHeight, gap }}>
          {row.shapes.map((shape) => (
            <SkeletonTile key={shape.key} grow={shape.grow} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A row's stand-ins: squares for the uniform layout, else photograph shapes until the row is full. */
function standIns(row: number, width: number, rowHeight: number, gap: number, mode: LayoutMode) {
  const grows: number[] = [];
  if (mode === "uniform") {
    const across = Math.max(1, Math.floor((width + gap) / (rowHeight + gap)));
    for (let at = 0; at < across; at += 1) grows.push(1);
  } else {
    let used = -gap;
    for (let at = row * 2; used < width || grows.length === 0; at += 1) {
      const shape = STAND_IN_SHAPES[at % STAND_IN_SHAPES.length] ?? 1;
      grows.push(shape);
      used += shape * rowHeight + gap;
    }
  }
  return grows.map((grow, at) => ({ key: `${row}-${at}`, grow }));
}

type TileProps = {
  item: ItemRow;
  /** Where it stands in the place, from 1, and how many the place holds. */
  at: number;
  of: number;
  /** The place it is listed in, which the pane's filmstrip then runs through. */
  from: Place | null;
  /** Whether the pane is showing it. */
  shown: boolean;
  starred: boolean;
  /** Its thumbnail could not be made, so none is on its way. */
  failed: boolean;
  checked: boolean;
  /** Something is checked, so every tile shows its box. */
  boxes: boolean;
  /** The grid's one tab stop. */
  ringed: boolean;
  onCheck: (event: MouseEvent, id: number) => void;
  /** The checked set's menu, which a right-click on a checked tile opens. */
  setOf: () => HeadedMenu;
  /** The file F2 renames with the focus there. */
  renamed: (focus: HTMLElement | null) => ItemRow | null;
  /** A press that may become a drag onto a folder; none where files cannot be dragged. */
  onPress?: (event: PointerEvent, item: ItemRow) => void;
  onRing: (id: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  left: number;
  top: number;
  width: number;
  height: number;
  /** What the marks on it measure. */
  marks: MarkSizes;
  /** The folder it lives in, or for a file in the Trash the one it came from, said under the tile. */
  origin?: Origin;
  /** Among results, a trashed file says it came from its folder, after the Trash's glyph. */
  fromTrash?: boolean;
  /** The room under the tile for that line. */
  below: number;
};

function Tile(props: TileProps) {
  const { item, at, of, from, shown, starred, failed, checked, boxes, ringed } = props;
  const { onCheck, setOf, renamed, onPress, onRing, onKeyDown } = props;
  const { left, top, width, height, marks, origin, fromTrash, below } = props;
  // Opening it moves nothing: the pane keeps what it shows until a verb says otherwise.
  const context = useContextMenu();
  const { scrub, handlers } = useScrub(item);
  const duration =
    item.kind === "video" && item.durationMs !== null ? formatDuration(item.durationMs) : undefined;
  const none = !item.thumb && failed;
  const time = scrub?.frames && scrub.time;
  const fit = tileFit({ width, height, current: shown, starred, duration, time }, marks);
  // A row of one cell per tile, the focus on the tile inside it. DECISIONS.md "The grid".
  return (
    // biome-ignore lint/a11y/useSemanticElements lint/a11y/useFocusableInteractive: the tile inside takes the focus, and a table row cannot be placed by the layout.
    <div role="row" aria-rowindex={at} aria-posinset={at} aria-setsize={of} aria-selected={checked}>
      {/* biome-ignore lint/a11y/useSemanticElements lint/a11y/useFocusableInteractive: as its row. */}
      <div role="gridcell">
        {/* Outside the figure, so moving over the menu does not scrub the tile under it. */}
        {context.menu}
        <figure
          title={item.diskName}
          // Over its neighbours while it has the focus, whose ring reaches into the gap between them.
          className="group/tile absolute m-0 focus-within:z-1"
          style={{ left, top, width, height: height + below }}
          {...handlers}
        >
          <button
            type="button"
            aria-label={item.diskName}
            aria-description={
              [starred && "Favourite", duration, none && "No Preview"].filter(Boolean).join(", ") ||
              undefined
            }
            data-item={item.id}
            data-ring={shown ? "shown" : checked ? "ticked" : undefined}
            data-unmade={(!item.thumb && !failed) || undefined}
            tabIndex={ringed ? 0 : -1}
            onFocus={() => onRing(item.id)}
            onPointerDown={onPress && ((event) => onPress(event, item))}
            onKeyDown={onKeyDown}
            onContextMenu={(event) => {
              if (!checked) {
                const focused = document.activeElement === event.currentTarget;
                const renameKey = focused && renamed(event.currentTarget) ? "F2" : null;
                context.open(event, item.diskName, {
                  groups: itemMenu(item, () => showInPane(item.id, from), { renameKey }),
                });
                return;
              }
              const set = setOf();
              context.open(event, set.heading ?? item.diskName, set);
            }}
            aria-current={shown || undefined}
            onClick={(event) => {
              if (event.ctrlKey || event.shiftKey) onCheck(event, item.id);
              else showInPane(item.id, from);
            }}
            // Folded or hidden, the pane has no header to hold the control, so the tile is the way in.
            onDoubleClick={(event) => {
              if (event.ctrlKey || event.shiftKey) return;
              showInPane(item.id, from);
              setFullScreen(true);
            }}
            className={TILE_FRAME}
            style={{ height }}
          >
            <TileFace
              src={item.thumb ? convertFileSrc(item.thumb) : undefined}
              none={none}
              current={shown}
              starred={starred}
              duration={duration}
              scrub={scrub}
              fit={fit}
            />
          </button>
          {/* Clicking the picture shows it; the box is the other target. Components › Selection checkbox. */}
          <SelectBox
            label={`Select ${item.diskName}`}
            checked={checked}
            shown={boxes}
            at={fit.box}
            onClick={(event) => onCheck(event, item.id)}
          />
          {origin && (
            // The folder's name only; its whole path is the tooltip, and the pane's From row.
            <figcaption
              title={origin.path.join(" › ")}
              // On the foot of its room, below the keyboard's ring, which a ticked tile puts furthest out.
              className="flex items-end text-small"
              style={{ height: below }}
            >
              <span className="flex h-4 min-w-0 items-center gap-1">
                {fromTrash && <Glyph name="trash" className="text-fg-dim text-glyph-small" />}
                <span className="truncate text-fg-mid">
                  {fromTrash && "from "}
                  {origin.path.at(-1)}
                  {origin.gone && (
                    <span className="text-fg-dim">
                      <Upright />
                      gone
                    </span>
                  )}
                </span>
              </span>
            </figcaption>
          )}
        </figure>
      </div>
    </div>
  );
}

/** How many stand under a heading, quieter than its word. */
function HeadingCount({ count }: { count: number }) {
  return (
    <span className="pl-1.25 font-semibold text-fg-dim tabular-nums">{formatCount(count)}</span>
  );
}

/** The scroller's size and position in pixels, with the root size and the tile gap they turn on. */
function useViewport(ref: RefObject<HTMLElement | null>) {
  const [view, setView] = useState({
    width: 0,
    height: 0,
    top: 0,
    rem: 16,
    gap: 0,
    inset: 0,
    heading: 0,
    caption: 0,
  });

  useLayoutEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    // A 1rem probe resizes with the root font size, which the scroller alone would not report.
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;width:1rem;height:0";
    document.body.append(probe);
    const measure = () => {
      const rem = probe.getBoundingClientRect().width;
      const root = getComputedStyle(document.documentElement);
      const token = (name: string) => Number.parseFloat(root.getPropertyValue(name)) * rem;
      setView({
        width: scroller.clientWidth,
        height: scroller.clientHeight,
        top: scroller.scrollTop,
        rem,
        gap: token("--spacing-grid-gap"),
        inset: token("--spacing-grid-inset"),
        heading: Math.max(token("--spacing-heading"), inPixels("--heading-least")),
        caption: Math.max(token("--spacing-tile-caption"), inPixels("--tile-caption-least")),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(probe);
    scroller.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      probe.remove();
      scroller.removeEventListener("scroll", measure);
    };
  }, [ref]);

  return view;
}
