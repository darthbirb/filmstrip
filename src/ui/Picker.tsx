import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { NothingMatches } from "./EmptyState";
import { Glyph } from "./Glyph";
import { GlyphButton } from "./GlyphButton";
import type { GlyphName } from "./glyphs";
import { keepShown } from "./keep-shown";
import { type MenuAnchor, placement } from "./Menu";
import { PushDown } from "./PushDown";
import { SUBHEADING, SURFACE } from "./surface";
import { inPixels } from "./token";
import { wholeWhenCut } from "./tooltip";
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
  /** No folder can be made in it, and why. */
  closed?: string;
};

/** The picker a new folder is made from, as the name's Enter finds it. */
export type OpenPicker = {
  /** Whether the name's row is there still, to say why its folder was not made. */
  hasName: () => boolean;
  /** Shuts it, the focus back on what it was opened from. */
  close: () => void;
};

/** The row a new folder's name is typed on, at its place among those of the folder it will be in. */
export type PickerName = {
  /** The row of that folder, lit again when the name is dropped. */
  inside: number;
  depth: number;
  /** The name it began with, whose place among the folder's the row keeps. */
  started: string;
  name: string;
  /** Under the name: what Enter does, or why the name cannot be used. */
  says: string | null;
  refused: boolean;
  onType: (name: string) => void;
  onMake: (picker: OpenPicker) => void;
  onDrop: () => void;
};

export type PickerSection = {
  heading?: string;
  /** A place that heads the rows under it and can itself be picked: a bar that stays while they scroll. */
  source?: PickerRow;
  rows: (PickerRow | PickerName)[];
};

type Keyed = { row: PickerRow; key: string };

const keyed = (index: number, row: PickerRow): Keyed => ({ row, key: `${index}-${row.id}` });

/** What the arrows stop on: a row that cannot be picked too, since a folder can be made in some. */
const stops = (sections: PickerSection[]) =>
  sections.flatMap(({ source, rows }, index) =>
    [source, ...rows].flatMap((row) => (row && !("inside" in row) ? [keyed(index, row)] : [])),
  );

/** The row lit until another is: the first that can be picked, or else the first. */
const first = (choices: Keyed[]) => choices.find(({ row }) => !row.disabled) ?? choices[0];

/** The row a picker of these opens on. */
export const opensOn = (sections: PickerSection[]) => first(stops(sections))?.row;

type Props = {
  label: string;
  placeholder: string;
  anchor: MenuAnchor;
  sections: PickerSection[];
  filter: string;
  onFilter: (text: string) => void;
  onPick: (id: number) => void;
  onToggle: (id: number) => void;
  /**
   * Starts a folder in the lit one, or in the row whose button was clicked, on a `PickerName` row
   * the caller adds; `name` is what was typed when the filter found nothing.
   */
  onNew?: (inside: number, name: string | null) => void;
  /**
   * Where a name the filter finds nothing for goes, by the folder chosen before it: that one while
   * it is there, else the one the picker opens on.
   */
  newIn?: (chosen: number | null) => PickerRow | undefined;
  /** A folder is being made: until it is, or was not, the picker can only be closed. */
  waiting?: boolean;
  onClose: () => void;
};

/** The row over the list, among the keys the lit row is told by. */
const NEW = "new";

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
 * and shut a row. With `onNew` it makes a folder that is not there yet. DESIGN.md "Components".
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
  onNew,
  newIn,
  waiting = false,
  onClose,
}: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState<CSSProperties | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [last, setLast] = useState<PickerRow | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [names, setNames] = useState(0);
  const listId = useId();

  const naming = sections.flatMap(({ rows }) => rows).find((row) => "inside" in row);
  const choices = stops(sections);
  const words = filter.trim();
  const nothing = words !== "" && choices.length === 0;
  const onNewRow = !naming && onNew !== undefined && (active === NEW || nothing);
  const current =
    naming || onNewRow ? undefined : (choices.find(({ key }) => key === active) ?? first(choices));
  const lit = onNewRow ? `${listId}-${NEW}` : current && `${listId}-${current.key}`;
  if (current && current.row.id !== last?.id) setLast(current.row);
  // A match the filter lit by itself, on the way to finding nothing, was never chosen.
  const byChoice = words === "" || current?.key === active;
  if (current && byChoice && current.row.id !== chosen) setChosen(current.row.id);
  // Where New Folder makes one: the lit row or the last that was, and with none left, the chosen.
  const inside = nothing
    ? newIn?.(chosen)
    : (current?.row ?? choices.find(({ row }) => row.id === last?.id)?.row ?? last);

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

  // The name row went, as its folder was shut or left the list, and took the focus with it.
  const typing = naming !== undefined;
  useLayoutEffect(() => {
    if (
      !typing &&
      surface.current?.matches(":popover-open") &&
      !document.activeElement?.matches("input")
    )
      field.current?.focus({ preventScroll: true });
  }, [typing]);

  // Refused, the name is what to change, wherever in the picker the focus went as it waited.
  useLayoutEffect(() => {
    if (!waiting && surface.current?.contains(document.activeElement))
      nameField.current?.focus({ preventScroll: true });
  }, [waiting]);

  // The rows under one that was shut take its place on screen, and it goes out of sight with them.
  const toggled = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    show(toggled.current);
    toggled.current = undefined;
  });
  const toggle = ({ row, key }: Keyed) => {
    if (waiting) return;
    toggled.current = `${listId}-${key}`;
    setActive(key);
    onToggle(row.id);
  };

  const isOpen = () => surface.current?.matches(":popover-open") ?? false;
  const close = () => {
    if (!isOpen()) return;
    back.current?.focus({ preventScroll: true });
    surface.current?.hidePopover();
  };
  const pick = (row: PickerRow) => {
    if (row.disabled || waiting) return;
    close();
    onPick(row.id);
  };
  const start = (row: PickerRow | null | undefined) => {
    if (!row || row.closed !== undefined || waiting) return;
    setNames(names + 1);
    onNew?.(row.id, nothing ? words : null);
  };
  // The field drops the name as it takes the focus.
  const backToFolder = () => {
    setActive(choices.findLast(({ row }) => row.id === naming?.inside)?.key ?? null);
    field.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Escape") {
      // Escape closes the picker and nothing else: full screen listens on the window.
      event.stopPropagation();
    } else if (waiting) {
      return;
    } else if (step !== undefined) {
      event.preventDefault();
      const at = (current ? choices.indexOf(current) : -1) + step;
      if (at < 0) setActive(onNew ? NEW : active);
      else setActive(choices[Math.min(at, choices.length - 1)]?.key ?? null);
    } else if (event.key === "Enter") {
      event.preventDefault();
      // Held since what opened the picker, it would pick before a row is read.
      if (event.repeat) return;
      if (onNewRow) start(inside);
      else if (current) pick(current.row);
    } else if (
      current?.row.expanded !== undefined &&
      ((event.key === "ArrowRight" && !current.row.expanded) ||
        (event.key === "ArrowLeft" && current.row.expanded))
    ) {
      event.preventDefault();
      toggle(current);
    }
  };

  const newFolder = ({ label: where }: PickerRow) =>
    nothing ? `New Folder “${words}” in ${where}…` : `New Folder in ${where}…`;

  const option = ({ row, key }: Keyed, source?: { last: boolean }) => {
    const isLit = key === current?.key;
    const rest = source ? "bg-ground" : "";
    const makes = onNew !== undefined && row.closed === undefined;
    return (
      <div
        key={key}
        id={`${listId}-${key}`}
        role="option"
        // The field keeps the focus and names the active row; a row is never tabbed to.
        tabIndex={-1}
        aria-selected={isLit}
        aria-disabled={row.disabled || undefined}
        onKeyDown={onKeyDown}
        onClick={() => pick(row)}
        className={`group/row flex shrink-0 cursor-default items-center gap-2 pr-2 ${
          source
            ? `sticky top-(--source-top) h-source border-line ${source.last ? "border-t-(length:--outline)" : "border-y-(length:--outline)"} pl-2.5 text-source`
            : "mx-1.5 h-control scroll-mt-source-stuck rounded-nested pl-1 text-row"
        } ${row.disabled ? "text-fg-dim" : "hover:ground-chosen"} ${isLit ? "ground-chosen" : rest}`}
      >
        {indent(row.depth)}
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
        <span
          className={`truncate ${row.yields ? "min-w-0" : "min-w-row-name-min flex-1"}`}
          {...wholeWhenCut(row.label)}
        >
          {row.label}
        </span>
        {row.detail && (
          <span
            className={`whitespace-nowrap text-small ${row.yields ? "min-w-0 flex-1 truncate text-right" : "shrink-0"} ${makes ? "group-hover/row:hidden" : ""} ${row.disabled ? "" : "text-fg-dim"}`}
            {...wholeWhenCut(row.detail)}
          >
            {row.detail}
          </span>
        )}
        {makes && (
          // The pointer's own way in, since a click on the row picks it.
          <span
            className="ml-auto hidden shrink-0 group-hover/row:grid"
            onClick={(event) => event.stopPropagation()}
            aria-hidden
          >
            <GlyphButton
              glyph="plus"
              label={`New Folder in ${row.label}`}
              kind="add"
              small
              pointerOnly
              onClick={() => start(row)}
            />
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
      // The fields keep the focus through a click on anything else.
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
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
          readOnly={waiting}
          value={filter}
          onChange={(event) => {
            // A space alone leaves the same rows, and the one the arrows chose.
            if (event.target.value.trim() !== words) setActive(null);
            onFilter(event.target.value);
          }}
          onFocus={() => {
            if (!waiting) naming?.onDrop();
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="field focus-ring-field h-control w-full min-w-0 rounded-control pr-2 pl-7 text-fg text-ui placeholder:text-fg-dim"
        />
      </label>
      <div
        id={listId}
        role="listbox"
        aria-label={label}
        className={`-mx-1.5 flex flex-col ${nothing ? "shrink-0" : "-mb-1.5 min-h-0"}`}
      >
        {onNew && inside && !naming && (
          <div
            id={`${listId}-${NEW}`}
            role="option"
            tabIndex={-1}
            aria-selected={onNewRow}
            aria-disabled={inside.closed !== undefined || undefined}
            title={inside.closed}
            onKeyDown={onKeyDown}
            onClick={() => start(inside)}
            className={`mx-1.5 mb-1.5 flex h-control shrink-0 cursor-default items-center gap-2 rounded-nested px-2 text-row ${
              inside.closed === undefined ? "hover:ground-chosen" : "text-fg-dim"
            } ${onNewRow ? "ground-chosen" : ""}`}
          >
            <Glyph
              name="plus"
              className={`shrink-0 text-glyph ${inside.closed === undefined ? "text-add-ink" : ""}`}
            />
            <span
              // Its words change under a pointer that rests on it, and its tooltip with them.
              key={newFolder(inside)}
              className="min-w-0 truncate"
              {...(inside.closed === undefined ? wholeWhenCut(newFolder(inside)) : {})}
            >
              {newFolder(inside)}
            </span>
          </div>
        )}
        {!nothing && (
          <div ref={list} data-rows className="flex min-h-0 flex-col overflow-y-auto">
            {sections.map(({ heading, source, rows }, index) => (
              // biome-ignore lint/a11y/useSemanticElements: a group of options, which a fieldset is not.
              <div
                key={source?.id ?? heading ?? "rows"}
                role="group"
                aria-label={source?.label ?? heading}
                className={`flex shrink-0 flex-col ${source && index > 0 ? "-mt-(--outline)" : ""}`}
              >
                {heading && <p className={`mx-1.5 ${SUBHEADING}`}>{heading}</p>}
                {source &&
                  option(keyed(index, source), {
                    last: index === sections.length - 1 && rows.length === 0,
                  })}
                {rows.length > 0 && (
                  <div role="presentation" className="flex flex-col gap-px py-1.5">
                    {rows.map((one) =>
                      "inside" in one ? (
                        <NameRow
                          key={`name-${names}`}
                          row={one}
                          field={nameField}
                          waiting={waiting}
                          onMake={() =>
                            one.onMake({ hasName: () => isOpen() && !!nameField.current, close })
                          }
                          onBack={backToFolder}
                        />
                      ) : (
                        option(keyed(index, one))
                      ),
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {nothing && (
        <div className="min-h-0 shrink basis-picker-none overflow-y-auto [container-type:size]">
          <NothingMatches term={words} />
        </div>
      )}
    </div>
  );
}

/** The room a row leaves before it, a chevron's square for each level: it gives way before a name does. */
const indent = (depth: number) =>
  depth > 0 && (
    <span
      aria-hidden="true"
      className="-mr-2 min-w-0"
      style={{ width: `calc(var(--spacing-chevron) * ${depth})` }}
    />
  );

/** A new folder's name as a field, all of it selected, over the line that says what Enter does. */
function NameRow({
  row,
  field,
  waiting,
  onMake,
  onBack,
}: {
  row: PickerName;
  field: RefObject<HTMLInputElement | null>;
  waiting: boolean;
  onMake: () => void;
  onBack: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const line = useId();
  // Drawn anew where its folder moves to another source, a name partly typed stays as it is.
  const [untouched] = useState(row.name === row.started);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    if (untouched) field.current?.select();
  }, [field, untouched]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: other words can take another height.
  useLayoutEffect(() => {
    const under = box.current?.nextElementSibling;
    if (box.current && under) return keepShown(box.current, under);
  }, [row.says]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      // Held since the row that started the name, it would make the folder before it is seen.
      if (!event.repeat) onMake();
    } else if (event.key === "Escape") {
      event.stopPropagation();
      if (waiting) return;
      event.preventDefault();
      onBack();
    }
  };

  const square = <span className="size-chevron shrink-0" />;
  return (
    <>
      <div
        ref={box}
        className="mx-1.5 flex h-control shrink-0 scroll-mt-source-stuck items-center gap-2 pr-2 pl-1 text-row"
      >
        {indent(row.depth)}
        {square}
        <Glyph name="folder" filled className="shrink-0 text-fg-dim text-glyph" />
        <input
          ref={field}
          aria-label="Folder Name"
          aria-invalid={row.refused}
          aria-describedby={row.says ? line : undefined}
          readOnly={waiting}
          value={row.name}
          onChange={(event) => row.onType(event.target.value)}
          onKeyDown={onKeyDown}
          className="field focus-ring-field h-chip min-w-row-name-min flex-1 rounded-nested px-1.5 text-fg selection:bg-fg-mid selection:text-panel"
        />
      </div>
      <PushDown open={row.says !== null} arrives className="mx-1.5 scroll-mt-source-stuck">
        {/* Under the name, or across the row where a word has no room there: it wraps, and what it
            stood after has no height. */}
        <p className="m-0 flex flex-wrap gap-x-2 pt-0.5 pr-2 pb-1 pl-1 text-fg-dim text-small">
          <span aria-hidden="true" className="invisible flex h-0 min-w-0 gap-2">
            {indent(row.depth)}
            {square}
            <Glyph name="folder" filled className="shrink-0 text-glyph" />
          </span>
          <span id={line} className="wrap-break-word min-w-0 grow basis-[min-content] px-1.5">
            {row.says}
          </span>
        </p>
      </PushDown>
    </>
  );
}
