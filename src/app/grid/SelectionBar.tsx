import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import { Files, formatBytes, formatCount } from "../../lib/format";
import { Button } from "../../ui/Button";
import { GlyphButton } from "../../ui/GlyphButton";
import { Menu, type MenuAction } from "../../ui/Menu";
import { PushDown } from "../../ui/PushDown";
import { Still } from "../../ui/Still";
import { type Drawn, useShed } from "../../ui/shed";
import { Upright } from "../../ui/Upright";
import { escapeKey } from "../escape";
import { exportChecked } from "../export/export";
import { failed } from "../failure";
import { setFavourites, useEveryFavourite } from "../favourites";
import { whileFree } from "../key-free";
import { fileKey } from "../keys";
import { deleteFiles } from "../pane/delete";
import { openMovePicker } from "../pane/move-picker";
import { restoreFiles } from "../pane/restore";
import { copyFiles } from "../paste/clipboard";
import { TagSheet, whenTagSheetAsked } from "../tags/TagSheet";
import { copiedFailed, nameOrCount } from "../undo/lines";
import { inTrash } from "./place-items";
import {
  type CheckedFile,
  checkAll,
  clearChecked,
  oneFolder,
  useChecked,
  useSelection,
} from "./selection";

/**
 * What acts on the files checked in the grid: a row of the grid's own column, under the pictures
 * and never over them, there while anything is checked. Artboards › Selecting.
 */
export function SelectionBar() {
  const rows = useChecked();
  // The set it last showed stays in it while it folds away, so its words do not blank as it goes.
  const last = useRef(rows);
  if (rows.length > 0) last.current = rows;
  const shown = last.current;
  // Trashed files go only by Restore, in the Trash and among a search's results alike.
  const trash = shown.every(inTrash);
  return (
    <PushDown open={rows.length > 0} flat className="shrink-0 bg-panel">
      {shown.length > 0 && (trash ? <InTrash rows={shown} /> : <InLibrary rows={shown} />)}
    </PushDown>
  );
}

// The line is drawn twice, once out of sight to be measured, so no piece holds a ref.
type Piece = {
  id: string;
  node: ReactNode;
  /** What stands for it once its words have gone, for the one verb that never leaves the bar. */
  square?: ReactNode;
  action?: MenuAction;
  group?: number;
};

/** What the bar holds open over the grid, and against which of its buttons. */
type Place = { anchor: HTMLElement; maxHeight?: number };
/** `opened` tells one opening from the next, and `closing` one that is still fading out. */
type Sheet = Place & { opened: number; closing: boolean };

const MORE = ':scope > [data-still] > button[aria-label="More"]';

const gridOf = (bar: HTMLElement) => bar.closest(".push-down")?.previousElementSibling ?? null;

/** Against Tag… while it is on the bar, else against More, which holds it; half the grid tall. */
function sheetPlace(bar: HTMLElement | null): Place | null {
  const anchor =
    bar?.querySelector<HTMLElement>(':scope > [data-piece="tag"] button') ??
    bar?.querySelector<HTMLElement>(MORE);
  if (!bar || !anchor) return null;
  const grid = gridOf(bar);
  return { anchor, maxHeight: grid ? grid.clientHeight / 2 : undefined };
}

function InLibrary({ rows }: { rows: readonly CheckedFile[] }) {
  const ids = rows.map((row) => row.id);
  const bar = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const openSheet = () => {
    const at = sheetPlace(bar.current);
    if (!at) return;
    setSheet((was) =>
      was && !was.closing
        ? { ...was, ...at }
        : { ...at, opened: (was?.opened ?? 0) + 1, closing: false },
    );
  };
  useEffect(() => whenTagSheetAsked(openSheet));
  const open = sheet !== null && !sheet.closing;
  useEffect(() => {
    const element = bar.current;
    if (!open || !element) return;
    const follow = () => {
      const at = sheetPlace(element);
      if (!at) return;
      setSheet((was) =>
        was && (was.anchor !== at.anchor || was.maxHeight !== at.maxHeight)
          ? { ...was, ...at }
          : was,
      );
    };
    const resized = new ResizeObserver(follow);
    resized.observe(element);
    const grid = gridOf(element);
    if (grid) resized.observe(grid);
    const moved = new MutationObserver(follow);
    moved.observe(element, { childList: true });
    return () => {
      resized.disconnect();
      moved.disconnect();
    };
  }, [open]);
  const live = useSelection().ids.length > 0;
  useEffect(() => {
    if (!live) setSheet(null);
  }, [live]);
  const favourite = useEveryFavourite(rows);
  const star = favourite ? "Remove Favourite" : "Favourite";
  const remove = `Delete ${Files(ids.length)}`;
  const move = (event: MouseEvent<HTMLButtonElement>) =>
    openMovePicker({
      itemIds: ids,
      folderId: oneFolder(rows),
      anchor: { element: event.currentTarget },
    });
  const run = {
    favourite: () => setFavourites(rows, !favourite),
    copy: () => void copyFiles(ids).catch(failed(copiedFailed(nameOrCount(rows)))),
    export: () => exportChecked(ids),
    delete: () => void deleteFiles(ids),
  };
  // Written in the bar's order; `sheds` is the order they leave it for More.
  const pieces: Piece[] = [
    {
      id: "favourite",
      group: 1,
      node: (
        <Button glyph="star" kind="favourite" filled={favourite} onClick={run.favourite}>
          {star}
        </Button>
      ),
      action: {
        id: "favourite",
        label: star,
        glyph: "star",
        kind: "favourite",
        filled: favourite,
        onSelect: run.favourite,
      },
    },
    {
      id: "tag",
      group: 1,
      node: (
        <Still>
          <Button
            glyph="tag"
            kind="tag"
            opens="dialog"
            expanded={open && sheet.anchor.closest('[data-piece="tag"]') !== null}
            onClick={() => {
              if (!open) openSheet();
            }}
          >
            Tag…
          </Button>
        </Still>
      ),
      action: { id: "tag", label: "Tag…", glyph: "tag", kind: "tag", onSelect: openSheet },
    },
    {
      id: "move",
      node: (
        <Button glyph="moveTo" kind="move" onClick={move}>
          Move to…
        </Button>
      ),
      square: <GlyphButton glyph="moveTo" kind="move" label="Move to…" onClick={move} />,
    },
    {
      id: "copy",
      group: 1,
      node: (
        <Button
          glyph="copy"
          title="Copy"
          shortcut={whileFree(() => fileKey("copy", ids))}
          onClick={run.copy}
        >
          Copy
        </Button>
      ),
      action: {
        id: "copy",
        label: "Copy",
        glyph: "copy",
        shortcut: fileKey("copy", ids),
        onSelect: run.copy,
      },
    },
    {
      id: "export",
      group: 1,
      node: (
        <Still>
          <Button glyph="zip" onClick={run.export}>
            Export…
          </Button>
        </Still>
      ),
      action: { id: "export", label: "Export…", glyph: "zip", onSelect: run.export },
    },

    {
      id: "delete",
      group: 2,
      node: (
        <Button
          kind="danger"
          glyph="trash"
          title={remove}
          shortcut={whileFree(() => fileKey("delete", ids))}
          onClick={run.delete}
        >
          {remove}
        </Button>
      ),
      action: {
        id: "delete",
        label: remove,
        glyph: "trash",
        kind: "danger",
        shortcut: fileKey("delete", ids),
        onSelect: run.delete,
      },
    },
  ];
  return (
    <>
      <Bar
        ref={bar}
        rows={rows}
        pieces={pieces}
        verb="move"
        sheds={["size", "selectAll", "export", "copy", "tag", "favourite", "delete"]}
      />
      {sheet && (
        <TagSheet
          key={sheet.opened}
          itemIds={ids}
          anchor={sheet.anchor}
          maxHeight={sheet.maxHeight}
          onClose={() => setSheet((was) => was && { ...was, closing: true })}
          onGone={() => setSheet((was) => (was?.opened === sheet.opened ? null : was))}
        />
      )}
    </>
  );
}

/** In the Trash the way back is all a set can do, as its pane's bar has it. */
function InTrash({ rows }: { rows: readonly CheckedFile[] }) {
  const ids = rows.map((row) => row.id);
  const bar = useRef<HTMLDivElement>(null);
  const restore = () => void restoreFiles(ids);
  const restoreTo = (element: HTMLElement | null | undefined) => {
    if (!element) return;
    openMovePicker({ restoring: ids, folderId: oneFolder(rows), anchor: { element } });
  };
  const pieces: Piece[] = [
    {
      id: "restore",
      node: (
        <Button glyph="putBack" kind="move" onClick={restore}>
          Restore
        </Button>
      ),
      square: <GlyphButton glyph="putBack" kind="move" label="Restore" onClick={restore} />,
    },
    {
      id: "restoreTo",
      group: 1,
      node: (
        <Button glyph="moveTo" kind="move" onClick={(event) => restoreTo(event.currentTarget)}>
          Restore to…
        </Button>
      ),
      action: {
        id: "restoreTo",
        label: "Restore to…",
        glyph: "moveTo",
        kind: "move",
        onSelect: () => restoreTo(bar.current?.querySelector<HTMLElement>(MORE)),
      },
    },
  ];
  return (
    <Bar
      ref={bar}
      rows={rows}
      pieces={pieces}
      verb="restore"
      sheds={["size", "selectAll", "restoreTo"]}
    />
  );
}

// Once every other verb is behind More: some of the space round what is left, the last verb's
// words, the line after the count, then the count's own word.
const LAST = ["space", "verb", "line", "word"];

type BarProps = {
  rows: readonly CheckedFile[];
  pieces: Piece[];
  /** The one verb that never leaves. */
  verb: string;
  /** What leaves for More, first to last. */
  sheds: string[];
  ref?: RefObject<HTMLDivElement | null>;
};

/**
 * The count and its size, Select All, the set's verbs, and the clear. What has no room leaves for
 * More in a fixed order; the count, one verb and the clear never leave. Measured, never guessed.
 */
function Bar({ rows, pieces, verb, sheds, ref }: BarProps) {
  const own = useRef<HTMLDivElement>(null);
  const bar = ref ?? own;
  const copy = useRef<HTMLDivElement>(null);
  const bytes = rows.reduce((sum, row) => sum + row.sizeBytes, 0);
  const selectAll: MenuAction = {
    id: "selectAll",
    label: "Select All",
    glyph: "checkAll",
    shortcut: "Ctrl+A",
    onSelect: () => checkAll(),
  };
  const steps = [...sheds, ...LAST];
  const shed = useShed({
    row: bar,
    copy,
    steps: steps.length,
    needs: (taken, drawn) => barNeeds(steps, verb, taken, drawn),
  });
  const gone = new Set(steps.slice(0, shed));
  const count = formatCount(rows.length);

  // Words on the panel, never a button's shape: the line after them parts them from what can be
  // pressed. DESIGN.md "Components".
  const line = (measured: boolean) => [
    <span
      key="count"
      data-piece="count"
      title={!measured && gone.has("word") ? `${count} selected` : undefined}
      className="flex shrink-0 items-center whitespace-nowrap tabular-nums"
    >
      {(measured || !gone.has("line")) && <span data-piece="lead" className="w-3" />}
      <span className="text-fg text-heading">
        {count}
        <span data-piece="word" className={!measured && gone.has("word") ? "sr-only" : ""}>
          {" "}
          selected
        </span>
      </span>
      {(measured || !gone.has("size")) && (
        <span data-piece="size" className="text-fg-dim text-small">
          <Upright />
          {formatBytes(bytes)}
        </span>
      )}
      {(measured || !gone.has("line")) && (
        <span
          data-piece="rule"
          aria-hidden="true"
          className={`flex ${!measured && gone.has("space") ? "pl-2" : "pr-1.5 pl-4"}`}
        >
          <span className="h-badge w-(--outline) bg-rule" />
        </span>
      )}
    </span>,
    (measured || !gone.has("selectAll")) && (
      <span key="selectAll" data-piece="selectAll" className="contents">
        <Button
          glyph="checkAll"
          title="Select All"
          shortcut={whileFree(() => "Ctrl+A")}
          onClick={() => checkAll()}
        >
          Select All
        </Button>
      </span>
    ),
    ...pieces
      .filter((piece) => measured || !gone.has(piece.id))
      .map((piece) => (
        <span key={piece.id} data-piece={piece.id} className="contents">
          {!measured && gone.has("verb") && piece.square ? piece.square : piece.node}
        </span>
      )),
  ];
  const spacer = <span data-piece="spacer" className="flex-1" />;

  // Select All, then a rule, then the verbs by their groups, as the drawing's More holds them.
  const folded: MenuAction[][] = [gone.has("selectAll") ? [selectAll] : []];
  for (const group of [1, 2]) {
    folded.push(
      pieces.flatMap((piece) =>
        piece.group === group && gone.has(piece.id) && piece.action ? [piece.action] : [],
      ),
    );
  }

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Selection"
      className={`relative flex h-tick-bar items-center overflow-hidden border-line border-t-(length:--outline) px-1.5 ${gone.has("space") ? "gap-[--spacing(1.125)]" : "gap-2.25"}`}
    >
      {/* The whole line as it would be drawn, out of sight, so what leaves is measured. */}
      <div
        ref={copy}
        inert
        aria-hidden
        className="invisible absolute flex w-max items-center gap-2.25"
      >
        {line(true)}
        <span data-piece="more" className="contents">
          <Menu label="More" glyph="more" groups={[]} />
        </span>
        {spacer}
        <span data-piece="clear" className="contents">
          <GlyphButton glyph="close" label="Clear Selection" onClick={() => undefined} />
        </span>
        {/* What the tighter spacing saves in the count's box and after ×, and a button with no words. */}
        <span data-piece="slack" className="absolute w-3.5" />
        <span data-piece="tail" className="absolute w-2" />
        <span data-piece="square" className="absolute w-control" />
      </div>
      {line(false)}
      {shed > 0 && <Menu label="More" glyph="more" groups={folded} />}
      {spacer}
      <span className={`flex shrink-0 ${gone.has("space") ? "" : "pr-2"}`}>
        <GlyphButton
          glyph="close"
          label="Clear Selection"
          shortcut={whileFree(() => escapeKey("selection"))}
          onClick={clearChecked}
        />
      </span>
    </div>
  );
}

/** How wide the bar is once it has taken the first `taken` of `steps`. */
function barNeeds(steps: readonly string[], verb: string, taken: number, drawn: Drawn) {
  const gone = new Set(steps.slice(0, taken));
  if (taken === 0) gone.add("more");
  const width = (piece: string) => drawn.widths.get(piece) ?? 0;
  const spaced = !gone.has("space");
  const gap = spaced ? drawn.gap : drawn.gap / 2;
  // These lie inside the count's box or stand for the room round it, so none is a box of its own.
  const parts = ["lead", "word", "size", "rule", "slack", "tail", "square"];
  const boxes = [...drawn.widths.keys()].filter((one) => !parts.includes(one) && !gone.has(one));
  let sum = boxes.reduce((total, one) => total + width(one), gap * (boxes.length - 1));
  if (gone.has("size")) sum -= width("size");
  sum += spaced ? width("tail") : -width("slack");
  if (gone.has("line")) sum -= width("lead") + width("rule") - width("slack");
  if (gone.has("verb")) sum -= width(verb) - width("square");
  if (gone.has("word")) sum -= width("word");
  return sum;
}
