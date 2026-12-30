import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { formatCount } from "../lib/format";
import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { type HeadedMenu, useContextMenu } from "./Menu";
import { PushDown } from "./PushDown";
import { wholeWhenCut } from "./tooltip";

export type TreeRow = {
  id: string;
  label: string;
  /** Depth, from 1. */
  level: number;
  expandable: boolean;
  expanded?: boolean;
  glyph?: GlyphName;
  /** A bar across the whole panel, which stays at the top while the rows under it scroll. */
  heading?: boolean;
  /** How many files wait there; none at all shows no figure. */
  waiting?: number;
  /** Quieter words right after the name, as a favourite says which folder it is in. */
  note?: string;
  /** Its drive cannot be read: the row is quiet and says so. */
  offline?: boolean;
  /** Under a source that is away: as quiet as its heading, which says why. */
  quiet?: boolean;
  /** Set apart from the rows above it by a rule. */
  separated?: boolean;
  /** Where you are too, as a favourite's row is beside its own: drawn as the selected row is. */
  here?: boolean;
  /** Named, with nothing to open yet: quiet, no wash, no tab stop, no menu. */
  disabled?: boolean;
};

type Props = {
  label: string;
  rows: TreeRow[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onExpand: (id: string) => void;
  onCollapse: (id: string) => void;
  /** A row's right-click menu, and whether that row has the focus, which F2 acts on; an empty one opens nothing. */
  menuFor?: (id: string, focused: boolean) => HeadedMenu;
  /** The row whose name is a field for now, and what becomes of what is typed there. */
  renaming?: Renaming | null;
  /** F2 on a row: its name becomes a field, where the row can be renamed. */
  onRename?: (id: string) => void;
  /** The row a dragged ghost rests on and that will take it: tinted inside a blue ring. */
  accepting?: string | null;
  /** The row a dragged ghost rests on that will not take it: faded. */
  refusing?: string | null;
};

export type Renaming = {
  id: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
  /** Why the name typed cannot be used, said under the row until the name is edited. */
  taken?: string | null;
  onEdit?: () => void;
  /** A row not made yet, whose name as it stands is one to make rather than one to keep. */
  fresh?: boolean;
};

const RULE = "mx-3.5 my-2 h-(--outline) shrink-0 rounded-full bg-rule";

type Placed = { row: TreeRow; index: number };

/** The rows before any heading, then each heading with the rows under it. */
function sectioned(rows: readonly TreeRow[]) {
  const sections: { heading?: Placed; rows: Placed[] }[] = [];
  rows.forEach((row, index) => {
    if (row.heading) sections.push({ heading: { row, index }, rows: [] });
    else {
      if (sections.length === 0) sections.push({ rows: [] });
      sections.at(-1)?.rows.push({ row, index });
    }
  });
  return sections;
}

const show = (element: Element | null | undefined) => element?.scrollIntoView({ block: "nearest" });

/** An ARIA tree: one tab stop, arrows to move, Right and Left to open and close, Enter to go. */
export function Tree({
  label,
  rows,
  selectedId,
  onSelect,
  onExpand,
  onCollapse,
  menuFor,
  renaming,
  onRename,
  accepting,
  refusing,
}: Props) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const context = useContextMenu();
  const elements = useRef(new Map<string, HTMLElement>());
  const open = rows.filter((row) => !row.disabled);
  const has = (id: string | null) => id !== null && open.some((row) => row.id === id);
  const tabStop = has(focusId) ? focusId : has(selectedId) ? selectedId : (open[0]?.id ?? null);

  const focus = (id: string | undefined) => {
    if (id === undefined) return;
    setFocusId(id);
    elements.current.get(id)?.focus({ preventScroll: true });
    show(elements.current.get(id));
  };

  const parentOf = (index: number) => {
    const level = rows[index]?.level ?? 1;
    for (let at = index - 1; at >= 0; at--) {
      if ((rows[at]?.level ?? 1) < level) return rows[at]?.id;
    }
    return undefined;
  };

  // A heading that was stuck goes out of sight above the rows that were under it once they go.
  const toggled = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (toggled.current !== null) show(elements.current.get(toggled.current));
    toggled.current = null;
  });
  const toggle = (row: TreeRow) => {
    toggled.current = row.id;
    if (row.expanded) onCollapse(row.id);
    else onExpand(row.id);
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const row = rows[index];
    if (!row) return;
    const next = rows[index + 1];
    switch (event.key) {
      case "ArrowDown":
        focus(next?.id);
        break;
      case "ArrowUp":
        focus(rows[index - 1]?.id);
        break;
      case "Home":
        focus(rows[0]?.id);
        break;
      case "End":
        focus(rows.at(-1)?.id);
        break;
      case "ArrowRight":
        if (row.expandable && !row.expanded) toggle(row);
        else if (row.expanded && next && next.level > row.level) focus(next.id);
        break;
      case "ArrowLeft":
        if (row.expanded) toggle(row);
        else if (row.level > 1) focus(parentOf(index));
        break;
      case "Enter":
      case " ":
        onSelect(row.id);
        break;
      case "F2":
        if (!onRename || event.shiftKey || event.ctrlKey || event.altKey) return;
        onRename(row.id);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  /** `depth` is how far in it stands; `under`, whether a heading can lie over it. */
  const drawn = ({ row, index }: Placed, depth: number, under: boolean) => {
    const selected = row.id === selectedId || Boolean(row.here);
    const lit = row.id === accepting;
    const refused = row.id === refusing;
    const away = row.offline || row.quiet;
    const quiet = selected || lit ? "text-fg" : "text-fg-dim";
    const tone = lit
      ? "bg-drop text-fg inset-ring-2 inset-ring-move-ink"
      : selected
        ? "ground-chosen font-extrabold text-fg"
        : row.disabled
          ? "text-fg-dim"
          : `${away ? "text-fg-dim" : "text-fg"} ${refused ? "" : "hover:bg-wash hover:text-fg"} ${row.heading ? "bg-ground" : ""}`;
    const ink = lit
      ? "text-fg"
      : (row.offline || row.disabled) && !selected
        ? "text-fg-faint"
        : row.glyph === "star"
          ? "text-favourite-ink"
          : quiet;
    const indent = depth > 0 && (
      <span
        aria-hidden="true"
        className="-mr-2.25 min-w-0"
        style={{ width: `calc(var(--spacing-indent) * ${depth})` }}
      />
    );
    const chevron = "-mx-0.75 grid size-chevron shrink-0 place-items-center";
    const glyph = (name: GlyphName) => (
      // Filled, so a row reads as a thing; a control's outlined glyph reads as an action.
      <Glyph name={name} filled className={`text-icon ${ink}`} />
    );
    return (
      <Fragment key={row.id}>
        {row.separated && <span aria-hidden="true" data-rule className={RULE} />}
        <div
          ref={(element) => {
            if (element) elements.current.set(row.id, element);
            else elements.current.delete(row.id);
          }}
          role="treeitem"
          // Where a drag finds which row it rests on, and the heading that may lie over the others.
          data-row={row.id}
          data-heading={row.heading || undefined}
          aria-label={[
            row.label,
            row.waiting ? `${formatCount(row.waiting)} waiting` : null,
            row.offline ? "offline" : null,
          ]
            .filter(Boolean)
            .join(" ")}
          aria-description={row.note}
          aria-level={row.level}
          aria-expanded={row.expandable ? Boolean(row.expanded) : undefined}
          aria-selected={row.id === selectedId}
          aria-current={row.here ? "location" : undefined}
          aria-disabled={row.disabled}
          tabIndex={row.disabled ? undefined : row.id === tabStop ? 0 : -1}
          onFocus={(event) => {
            const { currentTarget: at, target } = event;
            if (target === at && at.matches(":focus-visible")) show(at);
          }}
          onClick={(event) => {
            if (row.disabled) return;
            setFocusId(row.id);
            const onChevron = (event.target as Element).closest("[data-chevron]");
            if (onChevron && row.expandable) toggle(row);
            else onSelect(row.id);
          }}
          onDoubleClick={() => {
            if (row.expandable) toggle(row);
          }}
          onKeyDown={(event) => onKeyDown(event, index)}
          onContextMenu={(event) => {
            if (!menuFor || row.disabled) return;
            const focused = document.activeElement === event.currentTarget;
            context.open(event, row.label, menuFor(row.id, focused));
          }}
          className={`focus-ring-inset flex shrink-0 cursor-default items-center gap-2.25 transition-colors duration-(--motion-quick) motion-reduce:transition-none ${
            row.heading
              ? "sticky top-0 z-1 h-source border-line border-y-(length:--outline) px-4.25 text-source [--ring-in:var(--outline)]"
              : `mx-row-inset h-row rounded-control px-2.25 text-row ${under ? "scroll-mt-source" : ""}`
          } ${refused ? "*:opacity-(--refused)" : ""} ${tone}`}
        >
          {indent}
          <span
            data-chevron
            aria-hidden="true"
            className={`${chevron} rounded-badge ${quiet} ${row.expandable && !refused ? "hover:ground-chosen" : ""}`}
          >
            {row.expandable && (
              <Glyph
                name="chevronRight"
                className={`text-glyph-small transition-[rotate] duration-(--motion-quick) ease-out motion-reduce:transition-none ${row.expanded ? "rotate-90" : ""}`}
              />
            )}
          </span>
          {row.glyph &&
            (row.offline ? (
              <>
                <span className="grid shrink-0 @max-offline:hidden">{glyph(row.glyph)}</span>
                <span className="hidden shrink-0 @max-offline:grid">{glyph("unplugged")}</span>
              </>
            ) : (
              // A folder about to take what is dragged stands open.
              glyph(lit && row.glyph === "folder" ? "folderOpen" : row.glyph)
            ))}
          {renaming?.id === row.id ? (
            <NameField
              id={row.id}
              name={row.label}
              renaming={renaming}
              // A draft row that was never made has no row left; its parent has.
              onDone={() => focus(elements.current.has(row.id) ? row.id : parentOf(index))}
            />
          ) : (
            <span
              // The Sorting Box's gives way before its count, which short of a digit is another figure.
              className={`truncate ${row.note ? "min-w-0" : `flex-1 ${row.waiting ? "min-w-0" : "min-w-row-name-min"}`}`}
              {...wholeWhenCut(row.label)}
            >
              {row.label}
            </span>
          )}
          {row.note && renaming?.id !== row.id && (
            <span className={`min-w-0 flex-1 truncate text-small ${quiet}`}>{row.note}</span>
          )}
          {Boolean(row.waiting) && (
            <span className={`shrink-0 text-small tabular-nums ${quiet}`}>
              {formatCount(row.waiting ?? 0)}
            </span>
          )}
          {row.offline && (
            <span className={`shrink-0 text-small @max-offline:hidden ${quiet}`}>offline</span>
          )}
        </div>
        {renaming?.id === row.id && (
          // Tight under its row: the tree's own gap would open before the reason does.
          <PushDown open={Boolean(renaming.taken)} className="mx-row-inset -mt-row-gap">
            {/* Under the name, or across the row where a word has no room there: it wraps, and what
                it stood after has no height. */}
            <p className="m-0 flex flex-wrap gap-x-2.25 px-2.25 pb-1 text-fg-dim text-small">
              <span aria-hidden="true" className="invisible flex h-0 min-w-0 gap-2.25">
                {indent}
                <span className={chevron} />
                {row.glyph && <Glyph name={row.glyph} filled className="shrink-0 text-icon" />}
              </span>
              <span
                id={`${row.id}-taken`}
                className="wrap-break-word min-w-0 grow basis-[min-content] px-1.5"
              >
                {renaming.taken}
              </span>
            </p>
          </PushDown>
        )}
      </Fragment>
    );
  };

  return (
    <div role="tree" aria-label={label} className="@container flex flex-col">
      {sectioned(rows).map(({ heading, rows: held }, at, all) => {
        const first = (heading?.row.level ?? 0) + 1;
        return (
          // The heading stays only as long as its own box is in sight, so the next pushes it out.
          <div
            key={heading?.row.id ?? "own"}
            role="presentation"
            className={`flex flex-col ${at > 0 && all[at - 1]?.heading ? "-mt-(--outline)" : ""}`}
          >
            {heading && drawn(heading, 0, false)}
            {held.length > 0 && (
              <div
                role="presentation"
                className={`flex flex-col gap-row-gap ${heading ? "py-2" : "pt-0.5 pb-2"}`}
              >
                {held.map((placed) =>
                  drawn(placed, placed.row.level - first, heading !== undefined),
                )}
              </div>
            )}
          </div>
        );
      })}
      {context.menu}
    </div>
  );
}

/** Words under a tree where rows of a kind it has none of will be, below the rule they come under. */
export function TreeNote({ children }: { children: ReactNode }) {
  return (
    // Over the tree's own foot, so the rule lies where the first of those rows will have it.
    <div className="-mt-2 flex flex-col pb-2">
      <span aria-hidden="true" data-rule className={RULE} />
      <p className="mx-row-inset my-0 px-2.25 py-1 text-fg-dim text-small">{children}</p>
    </div>
  );
}

/**
 * The row's name as a field, where it stands: the whole name selected, Enter or leaving it keeps
 * what was typed, Escape keeps the old name. A name taken holds Enter until it is edited, and
 * leaving then keeps the old one. DECISIONS.md "Right-click menus".
 */
function NameField({
  id,
  name,
  renaming,
  onDone,
}: {
  id: string;
  name: string;
  renaming: Renaming;
  onDone: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  const taken = renaming.taken ?? null;
  useEffect(() => {
    field.current?.select();
    show(field.current?.closest("[data-row]"));
  }, []);
  // The answer to Enter came back taken: the keyboard is where the name gets mended.
  useEffect(() => {
    if (taken) field.current?.focus();
  }, [taken]);
  // The reason eases open after the row was placed. Where both do not fit, the row is the one shown.
  useLayoutEffect(() => {
    const row = field.current?.closest("[data-row]");
    const reason = row?.nextElementSibling;
    if (!taken || !row || !reason) return;
    const place = () => {
      show(reason);
      show(row);
    };
    const growing = new ResizeObserver(place);
    growing.observe(reason);
    let live = true;
    const eased = reason.getAnimations().map((animation) => animation.finished);
    void Promise.allSettled(eased).then(() => {
      growing.disconnect();
      if (live) place();
    });
    return () => {
      live = false;
      growing.disconnect();
    };
  }, [taken]);
  // Closing a field that had the focus hands it back to the row, not to the page.
  const done = useRef(onDone);
  done.current = onDone;
  // A layout effect, so it runs before the field leaves the page and still sees the focus.
  useLayoutEffect(() => {
    const element = field.current;
    return () => {
      if (!element || document.activeElement !== element) return;
      queueMicrotask(() => {
        if (!element.isConnected) done.current();
      });
    };
  }, []);

  // Once committed, the field waits for the answer; a new edit lets it be committed again.
  const commit = () => {
    if (settled.current || taken) return;
    settled.current = true;
    const typed = field.current?.value.trim() ?? "";
    if (typed && (renaming.fresh || typed !== name)) renaming.onCommit(typed);
    else renaming.onCancel();
  };
  const cancel = () => {
    settled.current = true;
    renaming.onCancel();
  };

  return (
    <input
      ref={field}
      aria-label={renaming.fresh ? "Folder Name" : `Rename ${name}`}
      aria-invalid={taken !== null}
      aria-describedby={taken ? `${id}-taken` : undefined}
      defaultValue={name}
      onChange={() => {
        settled.current = false;
        renaming.onEdit?.();
      }}
      onBlur={() => (taken ? cancel() : commit())}
      // The row's own keys and clicks are the tree's; in here they are the field's.
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
      }}
      className="field focus-ring-field h-chip min-w-row-name-min flex-1 rounded-nested px-1.5 text-fg selection:bg-fg-mid selection:text-panel"
    />
  );
}
