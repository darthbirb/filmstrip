import {
  type CSSProperties,
  type KeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { type MenuAnchor, placement } from "./Menu";
import { SUBHEADING, SURFACE } from "./surface";
import { inPixels } from "./token";
import { whenFaded } from "./when-faded";

export type PickerRow = {
  id: number;
  label: string;
  glyph: GlyphName;
  /** How far in the row sits, from 0. */
  depth: number;
  /** Quieter words at the row's end: where it is, or why it cannot be picked. */
  detail?: string;
  /**
   * The detail is cut before the label is and fills the room after it: a sorting source's name
   * after the Sorting Box.
   */
  yields?: boolean;
  disabled?: boolean;
  /** Open or shut, for a row with rows under it; absent for one with none. */
  expanded?: boolean;
};

export type PickerSection = {
  heading?: string;
  /** A place that heads the rows under it and can itself be picked: a bar that stays while they scroll. */
  source?: PickerRow;
  rows: PickerRow[];
};

type Keyed = { row: PickerRow; key: string };

type Props = {
  label: string;
  placeholder: string;
  anchor: MenuAnchor;
  sections: PickerSection[];
  filter: string;
  onFilter: (text: string) => void;
  onPick: (id: number) => void;
  onToggle: (id: number) => void;
  onClose: () => void;
};

/** The least height a picker is of use at: its field, and a source with two of its folders. */
function least(surface: HTMLElement, list: HTMLElement) {
  return (
    surface.offsetHeight -
    list.offsetHeight +
    inPixels("--spacing-source") +
    inPixels("--spacing-tile-gap") +
    2 * inPixels("--spacing-control")
  );
}

/**
 * A place to send something, picked from a filtered list: a menu with a field at its head, opened
 * against what asked for it. Typing filters, the arrows move, Enter picks and Right and Left open
 * and shut a row. DESIGN.md "Components".
 */
export function Picker({
  label,
  placeholder,
  anchor,
  sections,
  filter,
  onFilter,
  onPick,
  onToggle,
  onClose,
}: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState<CSSProperties | null>(null);
  const [active, setActive] = useState(0);
  const listId = useId();

  const keyed = sections.map(({ heading, source, rows }, index) => {
    const named = (row: PickerRow): Keyed => ({ row, key: `${index}-${row.id}` });
    return { heading, source: source && named(source), rows: rows.map(named) };
  });
  const choices = keyed
    .flatMap(({ source, rows }) => (source ? [source, ...rows] : rows))
    .filter(({ row }) => !row.disabled);
  const current = choices[Math.min(active, choices.length - 1)];
  const lit = current && `${listId}-${current.key}`;

  useLayoutEffect(() => {
    const element = surface.current;
    if (!element || !list.current) return;
    const focus = document.activeElement;
    if ("element" in anchor) back.current = anchor.element;
    else if (focus instanceof HTMLElement && focus !== document.body) back.current ??= focus;
    if (!element.matches(":popover-open")) element.showPopover();
    setAt(placement(anchor, element, least(element, list.current)));
  }, [anchor]);

  // Hidden until it is placed, and a hidden field cannot take the focus.
  useLayoutEffect(() => {
    if (at) field.current?.focus({ preventScroll: true });
  }, [at]);

  const show = (id: string | undefined) => {
    if (id) document.getElementById(id)?.scrollIntoView({ block: "nearest" });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: a filter can leave the same row lit in another place.
  useLayoutEffect(() => show(lit), [lit, filter]);

  // The rows under one that was shut take its place on screen, and it goes out of sight with them.
  const toggled = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    show(toggled.current);
    toggled.current = undefined;
  });
  const toggle = ({ row, key }: Keyed) => {
    toggled.current = `${listId}-${key}`;
    onToggle(row.id);
  };

  const pick = (id: number) => {
    back.current?.focus({ preventScroll: true });
    surface.current?.hidePopover();
    onPick(id);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      setActive(Math.max(0, Math.min(choices.length - 1, active + step)));
    } else if (event.key === "Enter" && current) {
      event.preventDefault();
      pick(current.row.id);
    } else if (
      current?.row.expanded !== undefined &&
      ((event.key === "ArrowRight" && !current.row.expanded) ||
        (event.key === "ArrowLeft" && current.row.expanded))
    ) {
      event.preventDefault();
      toggle(current);
    } else if (event.key === "Escape") {
      // Escape closes the picker and nothing else: full screen listens on the window.
      event.stopPropagation();
    }
  };

  const option = ({ row, key }: Keyed, source?: { last: boolean }) => {
    const chosen = key === current?.key;
    const rest = source ? "bg-ground" : "";
    return (
      <div
        key={key}
        id={`${listId}-${key}`}
        role="option"
        // The field keeps the focus and names the active row; a row is never tabbed to.
        tabIndex={-1}
        aria-selected={chosen}
        aria-disabled={row.disabled || undefined}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!row.disabled) pick(row.id);
        }}
        className={`flex shrink-0 cursor-default items-center gap-2 pr-2 ${
          source
            ? `sticky top-0 h-source border-line ${source.last ? "border-t-(length:--outline)" : "border-y-(length:--outline)"} pl-2.5 text-source`
            : "mx-1.5 h-control scroll-mt-source rounded-nested text-row"
        } ${row.disabled ? `text-fg-dim ${rest}` : `hover:ground-chosen ${chosen ? "ground-chosen" : rest}`}`}
        style={
          source
            ? undefined
            : { paddingLeft: `calc(var(--spacing-chevron) * ${row.depth} + var(--spacing))` }
        }
      >
        <span
          className="grid size-chevron shrink-0 place-items-center text-fg-dim text-glyph"
          onClick={(event) => {
            if (row.expanded === undefined) return;
            event.stopPropagation();
            toggle({ row, key });
          }}
          aria-hidden
        >
          {row.expanded !== undefined && (
            <Glyph name={row.expanded ? "chevronDown" : "chevronRight"} />
          )}
        </span>
        <Glyph name={row.glyph} filled className="shrink-0 text-fg-dim text-glyph" />
        <span className={`min-w-0 truncate ${row.yields ? "" : "flex-1"}`}>{row.label}</span>
        {row.detail && (
          <span
            className={`whitespace-nowrap text-small ${row.yields ? "min-w-0 flex-1 truncate text-right" : "shrink-0"} ${row.disabled ? "" : "text-fg-dim"}`}
          >
            {row.detail}
          </span>
        )}
      </div>
    );
  };

  return (
    <div
      ref={surface}
      popover="auto"
      role="dialog"
      aria-label={label}
      onToggle={(event) => {
        if (event.newState !== "closed") return;
        if (surface.current?.contains(document.activeElement)) back.current?.focus();
        whenFaded(surface.current, onClose);
      }}
      style={at ? { position: "fixed", ...at } : { position: "fixed", visibility: "hidden" }}
      className={`max-h-[calc(100dvh-2*var(--spacing-tile-inset)-var(--drop))] w-menu ${SURFACE}`}
    >
      <label className="relative mb-1.5 flex shrink-0">
        <span className="sr-only">{placeholder}</span>
        <Glyph
          name="search"
          className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-fg-dim text-glyph"
        />
        <input
          ref={field}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={lit}
          value={filter}
          onChange={(event) => {
            setActive(0);
            onFilter(event.target.value);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="field focus-ring-field h-control w-full min-w-0 rounded-control pr-2 pl-7 text-fg text-ui placeholder:text-fg-dim"
        />
      </label>
      <div
        ref={list}
        id={listId}
        role="listbox"
        aria-label={label}
        className="-mx-1.5 -mb-1.5 flex min-h-0 flex-col overflow-y-auto"
      >
        {keyed.map(({ heading, source, rows }, index) => (
          // biome-ignore lint/a11y/useSemanticElements: a group of options, which a fieldset is not.
          <div
            key={source?.key ?? heading ?? "rows"}
            role="group"
            aria-label={source?.row.label ?? heading}
            className={`flex shrink-0 flex-col ${source && index > 0 ? "-mt-(--outline)" : ""}`}
          >
            {heading && <p className={`mx-1.5 ${SUBHEADING}`}>{heading}</p>}
            {source && option(source, { last: index === keyed.length - 1 && rows.length === 0 })}
            {rows.length > 0 && (
              <div role="presentation" className="flex flex-col gap-px py-1.5">
                {rows.map((row) => option(row))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
