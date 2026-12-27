import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { KINDS, type Kind, MARKS } from "./kinds";
import { restingBox, Still } from "./Still";
import { HEADING, OPTION, RULE, SURFACE, UNDER } from "./surface";
import { inPixels } from "./token";
import { type Key, spokenKey } from "./tooltip";
import { Figures, type Wording } from "./Upright";
import { whenFaded } from "./when-faded";

export type MenuAction = {
  id: string;
  label: string;
  glyph?: GlyphName;
  /** The glyph drawn filled, for a row that undoes a state the item is in. */
  filled?: boolean;
  /** The glyph mirrored, as the pane's panel glyph is the navigation's. */
  flip?: boolean;
  /** What it does, as the colour of its glyph alone; `plain` where it is not said. */
  kind?: Kind;
  /** The key that would do the same to the same thing, at the row's end; none when it would not. */
  shortcut?: Key | null;
  /** Quieter words after the label, in `small` `fg-dim`, cut before the label is: which sorting source a Sorting Box row is. */
  detail?: string;
  onSelect: () => void;
};

/** Rows in groups. A rule stands between two groups only when both hold something. */
export type MenuGroups = readonly (readonly MenuAction[])[];

/** What a menu's subject is and holds, said above its options and never one of them. */
export type MenuFacts = {
  name: string;
  glyph: GlyphName;
  /** One quiet word after the name, as Source. */
  mark?: string;
  /** Figures a line, an upright line between each two. */
  lines: readonly Wording[];
  /** The same lines with what takes a moment to read, asked for once the menu is open. */
  read?: () => Promise<readonly Wording[] | null>;
};

/** A menu that says what it is about above its rows: a name alone, or a block of facts. */
export type HeadedMenu = { heading?: string; facts?: MenuFacts; groups: MenuGroups };

/** Where a menu hung from a button goes instead when it would leave the window there. */
export const IN_WINDOW =
  "flip-block, flip-inline, flip-block flip-inline, --slide, --slide flip-inline";

/** Named as the menu's description, since the arrows move past it. */
function Facts({ id, facts }: { id: string; facts: MenuFacts }) {
  const [read, setRead] = useState<{ of: MenuFacts; lines: readonly Wording[] } | null>(null);
  useEffect(() => {
    let left = false;
    void facts.read?.().then((lines) => {
      // As many lines as there were, or the options would move under the pointer.
      if (!left && lines?.length === facts.lines.length) setRead({ of: facts, lines });
    });
    return () => {
      left = true;
    };
  }, [facts]);
  const lines = read?.of === facts ? read.lines : facts.lines;
  return (
    <div
      id={id}
      className="-mx-1.5 -mt-1.5 mb-1.5 flex shrink-0 flex-col gap-1 border-line border-b-(length:--outline) bg-panel px-3.5 pt-2.75 pb-3"
    >
      <p className="m-0 flex items-center gap-2 text-heading">
        <Glyph name={facts.glyph} filled className="text-fg-dim text-icon" />
        <span className="min-w-0 flex-1 truncate">{facts.name}</span>
        {facts.mark && <span className="shrink-0 text-fg-dim text-small">{facts.mark}</span>}
      </p>
      {lines.map((line, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a line has no other name, and keeps its place.
        <p key={at} className="m-0 pl-6.5 text-fg-mid text-small tabular-nums">
          <Figures parts={line} />
        </p>
      ))}
    </div>
  );
}

/** The heading or the facts, the rows, their rules, and the arrows that move between them. */
function MenuList({
  menu,
  heading,
  groups,
  onChoose,
}: Omit<HeadedMenu, "facts"> & {
  menu: RefObject<HTMLDivElement | null>;
  onChoose: (action: MenuAction) => void;
}) {
  const filled = groups.filter((group) => group.length > 0);
  const rows = filled.map((group, index) => (
    <Fragment key={group[0]?.id}>
      {index > 0 && <hr className={RULE} />}
      {group.map((action) => (
        <button
          key={action.id}
          type="button"
          role="menuitem"
          tabIndex={-1}
          aria-keyshortcuts={action.shortcut ? spokenKey(action.shortcut) : undefined}
          onClick={() => onChoose(action)}
          onKeyDown={(event) => moveWithin(menu, event)}
          className={OPTION}
        >
          {action.glyph && (
            <Glyph
              name={action.glyph}
              filled={action.filled}
              flip={action.flip}
              className={`text-glyph ${MARKS[action.kind ?? "plain"]}`}
            />
          )}
          {/* The label shrinks from its own width and the detail grows from none, so the detail goes first. */}
          <span className={`min-w-0 truncate ${action.detail === undefined ? "flex-1" : ""}`}>
            {action.label}
          </span>
          {action.detail !== undefined && (
            <span className="min-w-0 flex-1 truncate text-right text-fg-dim text-small">
              {action.detail}
            </span>
          )}
          {/* The row's name is its label alone; the key is told by aria-keyshortcuts. */}
          {action.shortcut && (
            <span aria-hidden="true" className="shrink-0 pl-2 text-fg-dim text-key">
              {action.shortcut}
            </span>
          )}
        </button>
      ))}
    </Fragment>
  ));
  return heading ? (
    <>
      <p className={HEADING}>{heading}</p>
      {rows}
    </>
  ) : (
    rows
  );
}

const rows = (menu: RefObject<HTMLDivElement | null>) => [
  ...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
];

// Escape closes the surface and nothing else: full screen and a floating panel listen on the window.
export function keepEscape(event: KeyboardEvent) {
  if (event.key === "Escape") event.stopPropagation();
}

/**
 * An open auto popover closes at Escape wherever the focus is, so the press is its alone. A manual
 * one never closes at Escape, so it leaves the press to whatever else wants it.
 */
export function autoPopoverOpen() {
  return document.querySelector('[popover="auto"]:popover-open') !== null;
}

function moveWithin(menu: RefObject<HTMLDivElement | null>, event: KeyboardEvent) {
  const list = rows(menu);
  const at = list.indexOf(document.activeElement as HTMLElement);
  const moves: Record<string, number> = {
    ArrowDown: at + 1,
    ArrowUp: at - 1,
    Home: 0,
    End: list.length - 1,
  };
  const target = moves[event.key];
  if (target === undefined) return;
  event.preventDefault();
  list[Math.min(Math.max(target, 0), list.length - 1)]?.focus();
}

type Props = {
  /** What the trigger is called, and the menu's own name. */
  label: string;
  glyph: GlyphName;
  /** Its rows; a function is asked again each time the menu opens, for the keys they end in. */
  groups: MenuGroups | (() => MenuGroups);
  /** The trigger's edge the menu lines up with. */
  align?: "start" | "end";
  /** Quiet stands among a line's words, a chip high, with no ground until the pointer is on it. */
  tone?: keyof typeof TRIGGER;
};

const TRIGGER = {
  raised: `raise size-control rounded-control text-icon has-[+:popover-open]:ground-lit ${KINDS.plain}`,
  quiet:
    "size-chip rounded-nested text-fg-mid text-glyph transition-colors duration-(--motion-quick) hover:ground-chosen hover:text-fg has-[+:popover-open]:ground-chosen has-[+:popover-open]:text-fg motion-reduce:transition-none",
};

/** A menu of actions, where a dropdown offers a choice: nothing here is selected. DESIGN.md "Components". */
export function Menu({ label, glyph, groups, align = "end", tone = "raised" }: Props) {
  const id = useId();
  // The menu sits in the top layer, so nothing clips it; anchor positioning ties it to the box.
  const anchor = `--menu-${id.replace(/[^\w-]/g, "")}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [, askAgain] = useReducer((asked: number) => asked + 1, 0);

  const choose = (action: MenuAction) => {
    menu.current?.hidePopover();
    trigger.current?.focus();
    action.onSelect();
  };

  return (
    <Still anchor={anchor}>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-haspopup="menu"
        aria-controls={id}
        aria-label={label}
        title={label}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          if (!menu.current?.matches(":popover-open")) menu.current?.showPopover();
        }}
        className={`focus-ring grid shrink-0 place-items-center ${TRIGGER[tone]}`}
      >
        <Glyph name={glyph} />
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        onBeforeToggle={(event) => {
          if (event.newState === "open") askAgain();
        }}
        onToggle={(event) => {
          if (event.newState === "open") rows(menu)[0]?.focus();
        }}
        onKeyDown={keepEscape}
        style={
          {
            positionAnchor: anchor,
            top: "anchor(bottom)",
            [align === "end" ? "right" : "left"]:
              align === "end" ? "anchor(right)" : "anchor(left)",
            positionTryFallbacks: IN_WINDOW,
          } as CSSProperties
        }
        className={`max-h-[calc(100dvh-2*var(--drop))] w-menu ${UNDER[align]} ${SURFACE}`}
      >
        <MenuList
          menu={menu}
          groups={typeof groups === "function" ? groups() : groups}
          onChoose={choose}
        />
      </div>
    </Still>
  );
}

/**
 * Where a right-click menu opens: at the pointer, or against the element the keyboard is on.
 * `held` says the button was still down, as it is wherever the menu opens on press.
 */
export type MenuAnchor =
  { x: number; y: number; held?: boolean } | { element: HTMLElement; align?: "start" | "end" };

type ContextProps = HeadedMenu & {
  label: string;
  anchor: MenuAnchor;
  onClose: () => void;
};

/**
 * The same list opened by a right-click. Against an element it hangs one tile-gap off the focus
 * ring, flips above when there is no room below, and slides along the window's edge rather than
 * shrinking. DECISIONS.md "Right-click menus".
 */
export function ContextMenu({ label, heading, facts, groups, anchor, onClose }: ContextProps) {
  const about = useId();
  const menu = useRef<HTMLDivElement>(null);
  // Where the focus goes back to: the element the keyboard opened it on, or wherever it was.
  const back = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    back.current =
      "element" in anchor ? anchor.element : (document.activeElement as HTMLElement | null);
    const show = () => {
      if (!element.matches(":popover-open")) element.showPopover();
      setAt(placement(anchor, element));
    };
    if (!("held" in anchor && anchor.held)) return show();
    // Opened on press (Linux, macOS), the release would light-dismiss it: show once that is over.
    let timer = 0;
    const released = () => {
      timer = window.setTimeout(show);
    };
    window.addEventListener("pointerup", released, { once: true });
    return () => {
      window.removeEventListener("pointerup", released);
      window.clearTimeout(timer);
    };
  }, [anchor]);

  // Hidden until it is placed, and a hidden row cannot take the focus.
  useLayoutEffect(() => {
    if (at) rows(menu)[0]?.focus({ preventScroll: true });
  }, [at]);

  // Escape or a click away: the focus goes back only if the menu still held it.
  const close = () => {
    const inside = menu.current?.contains(document.activeElement);
    if (inside || document.activeElement === document.body)
      back.current?.focus({ preventScroll: true });
    whenFaded(menu.current, onClose);
  };

  // Back first, so a verb that takes the focus somewhere of its own, as Rename does, keeps it.
  const choose = (action: MenuAction) => {
    back.current?.focus({ preventScroll: true });
    menu.current?.hidePopover();
    action.onSelect();
  };

  return (
    <div
      ref={menu}
      popover="auto"
      role="menu"
      aria-label={label}
      aria-describedby={facts && about}
      onToggle={(event) => {
        if (event.newState === "closed") close();
      }}
      onKeyDown={keepEscape}
      style={at ? { position: "fixed", ...at } : { position: "fixed", visibility: "hidden" }}
      className={`max-h-[calc(100dvh-2*var(--spacing-tile-inset)-var(--drop))] ${facts ? "w-menu-facts" : "w-menu"} ${SURFACE}`}
    >
      {facts && <Facts id={about} facts={facts} />}
      <MenuList menu={menu} heading={heading} groups={groups} onChoose={choose} />
    </div>
  );
}

/**
 * Where a menu goes against its anchor, clear of the window's edges with its shadow, and the point
 * it grows from. It is held by the edge next to its anchor, so one opened above grows upward. One
 * that scrolls gives the `least` height it can be used at, and keeps to the room on one side of an
 * element that has as much; with less on both, it goes over the element.
 */
export function placement(
  anchor: MenuAnchor,
  // Not the box on screen, which is still growing.
  { offsetWidth: width, offsetHeight: height }: HTMLElement,
  least?: number,
): CSSProperties {
  const inset = inPixels("--spacing-tile-inset");
  const right = window.innerWidth - inset - inPixels("--drop");
  const bottom = window.innerHeight - inset - inPixels("--drop");

  const hung = "element" in anchor;
  const box = hung ? restingBox(anchor.element) : new DOMRect(anchor.x, anchor.y);
  // Measured from where the ring ends, not the element: its width, its gap, then a tile-gap. A tile
  // with a ring of its own holds the focus ring further out.
  const clear = hung
    ? inPixels("--focus-width") +
      inPixels("--focus-gap", anchor.element) +
      inPixels("--spacing-tile-gap")
    : 0;
  const atEnd = hung && anchor.align === "end";
  const met = atEnd ? box.right : box.left;
  const left = Math.max(inset, Math.min(atEnd ? met - width : met, right - width));

  const under = Math.max(inset, box.bottom + clear);
  const over = Math.min(bottom, box.top - clear);
  const room = { under: bottom - under, over: over - inset };
  const across = `${met - left}px`;
  const needed = hung && least !== undefined ? least : Math.max(height, least ?? 0);
  if (room.under < needed && room.over < needed) {
    return { left, top: inset, transformOrigin: across };
  }
  const upward = room.under < Math.max(height, least ?? 0) && room.over > room.under;
  return {
    left,
    ...(upward ? { bottom: window.innerHeight - over } : { top: under }),
    transformOrigin: `${across} ${upward ? "bottom" : "top"}`,
    maxHeight: least === undefined ? undefined : upward ? room.over : room.under,
  };
}

type Opened = HeadedMenu & { label: string; anchor: MenuAnchor };

/**
 * Right-click menus for a surface: `open` from its context menu event, with the menu for whatever
 * was clicked. The menu key and Shift+F10 arrive with no button (-1), placed at the element's
 * centre, so the element is the anchor rather than that point.
 */
export function useContextMenu() {
  const [open, setOpen] = useState<Opened | null>(null);

  const show = (
    event: MouseEvent<HTMLElement>,
    label: string,
    { groups, ...about }: HeadedMenu,
    /** Where the keyboard's menu opens, for an element too large to hang one off. */
    keyed?: MenuAnchor,
  ) => {
    const filled = groups.filter((group) => group.length > 0);
    // An empty menu opens nothing at all; the browser's own stays suppressed.
    if (filled.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const anchor =
      event.button === -1
        ? (keyed ?? { element: event.currentTarget })
        : { x: event.clientX, y: event.clientY, held: event.buttons !== 0 };
    setOpen({ ...about, label, anchor, groups: filled });
  };

  const menu: ReactNode = open && (
    <ContextMenu
      label={open.label}
      heading={open.heading}
      facts={open.facts}
      groups={open.groups}
      anchor={open.anchor}
      // A second right-click may already have opened it again before the first one's close lands.
      onClose={() => setOpen((now) => (now === open ? null : now))}
    />
  );
  return { open: show, menu };
}
