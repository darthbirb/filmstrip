import { type CSSProperties, type KeyboardEvent, useId, useRef, useState } from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { KINDS, MARKS } from "./kinds";
import { IN_WINDOW, keepEscape } from "./Menu";
import { PLATE_BUTTON } from "./Plate";
import { Still } from "./Still";
import { CHOSEN, OPTION, OVER, RULE, SURFACE, UNDER } from "./surface";
import { Tick } from "./Tick";
import { wholeWhenCut } from "./tooltip";

type Option<T extends string> = { value: T; label: string; glyph?: GlyphName };

/** The one act among the choices, after a rule at the menu's foot, as Clear Cover follows pictures. */
type Act = { label: string; hint: string; glyph: GlyphName; onSelect: () => void };

type Props<T extends string> = {
  /** What is being chosen; the button reads as this and then the choice made. */
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  /** A glyph before the choice, naming what it sets. */
  glyph?: GlyphName;
  /** The trigger's edge the menu lines up with. */
  align?: "start" | "end";
  /** The tooltip, where the label alone does not say it. */
  title?: string;
  act?: Act;
  /**
   * In the grid's header, what it shows beside its glyph, and the name its measured copy goes by.
   * Without its caret it is a glyph button.
   */
  shows?: { word: boolean; caret: boolean; piece: string };
  /**
   * On a video's plate: the choice alone as a figure, with the menu opening upward, its right edge
   * on the plate's.
   */
  plate?: boolean;
  /** As wide on every choice as on its longest, so nothing beside it moves as it changes. */
  steady?: boolean;
  disabled?: boolean;
};

const RAISED = `group/trigger focus-ring raise shrink-0 rounded-control ${KINDS.plain}`;

const TRIGGER = {
  control: `${RAISED} flex h-control min-w-0 max-w-full items-center whitespace-nowrap pr-2 pl-2.5 font-bold text-ui`,
  glyph: `${RAISED} grid size-control place-items-center`,
  plate: `${PLATE_BUTTON} hover-wash tabular-nums`,
};

/** One named choice among a few: a button showing it, opening a menu of all of them. DESIGN.md "Components". */
export function Dropdown<T extends string>({
  label,
  options,
  value,
  onChange,
  glyph,
  align = "start",
  title,
  act,
  shows,
  plate = false,
  steady = false,
  disabled = false,
}: Props<T>) {
  const id = useId();
  const listId = `${id}-list`;
  // The menu sits in the top layer, so nothing clips it; anchor positioning ties it to the box.
  const anchor = `--dropdown-${id.replace(/[^\w-]/g, "")}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value) ?? options[0];
  const shape = plate ? "plate" : shows?.caret === false ? "glyph" : "control";

  const targets = () => [
    ...(menu.current?.querySelectorAll<HTMLElement>('[role="option"], [data-act]') ?? []),
  ];

  const close = () => {
    menu.current?.hidePopover();
    trigger.current?.focus();
  };

  const choose = (next: T) => {
    close();
    if (next !== value) onChange(next);
  };

  const onMenuKeyDown = (event: KeyboardEvent) => {
    keepEscape(event);
    const list = targets();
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
  };

  return (
    <Still anchor={anchor} tall={plate}>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        title={title ?? label}
        disabled={disabled}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          if (!menu.current?.matches(":popover-open")) menu.current?.showPopover();
        }}
        className={TRIGGER[shape]}
        data-piece={shows?.piece}
      >
        <span className="sr-only">{label}: </span>
        {glyph && <Glyph name={glyph} className="text-glyph" />}
        {steady ? (
          <span className="grid min-w-0">
            {options.map((option) => (
              <span
                key={option.value}
                aria-hidden={option !== chosen || undefined}
                className={`truncate [grid-area:1/1] ${option === chosen ? "" : "invisible"}`}
                {...wholeWhenCut(option.label)}
              >
                {option.label}
              </span>
            ))}
          </span>
        ) : (
          <span
            data-piece={shows && `${shows.piece}Word`}
            className={shows?.word === false ? "sr-only" : `truncate ${glyph ? "pl-2" : ""}`}
            {...wholeWhenCut(chosen?.label ?? "")}
          >
            {chosen?.label}
          </span>
        )}
        {!plate && shows?.caret !== false && (
          <Glyph
            name="chevronDown"
            className="ml-2 text-fg-dim text-glyph-small transition-[rotate] duration-(--motion-quick) ease-out group-aria-expanded/trigger:rotate-180 motion-reduce:transition-none"
          />
        )}
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        onToggle={(event) => {
          const opened = event.newState === "open";
          setOpen(opened);
          if (opened) menu.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
        }}
        style={
          (plate
            ? {
                positionAnchor: anchor,
                bottom: "anchor(top)",
                right: "anchor(right)",
                positionTryFallbacks: IN_WINDOW,
              }
            : {
                positionAnchor: anchor,
                top: "anchor(bottom)",
                [align === "end" ? "right" : "left"]:
                  align === "end" ? "anchor(right)" : "anchor(left)",
                minWidth: "anchor-size(width)",
                positionTryFallbacks: IN_WINDOW,
              }) as CSSProperties
        }
        className={`max-h-[calc(100dvh-2*var(--drop))] max-w-[calc(100dvw-2*var(--drop))] ${SURFACE} ${plate ? `-mr-3.5 ${OVER.end}` : UNDER[align]}`}
      >
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className="flex flex-col gap-px"
        >
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                onClick={() => choose(option.value)}
                className={selected ? CHOSEN : OPTION}
              >
                {option.glyph && (
                  <Glyph name={option.glyph} className={`text-glyph ${MARKS.plain}`} />
                )}
                <span className="min-w-0 truncate" {...wholeWhenCut(option.label)}>
                  {option.label}
                </span>
                {selected && <Tick />}
              </button>
            );
          })}
        </div>
        {act && (
          <>
            <span className={RULE} />
            <button
              type="button"
              data-act
              tabIndex={-1}
              onKeyDown={onMenuKeyDown}
              onClick={() => {
                close();
                act.onSelect();
              }}
              className={OPTION}
            >
              <Glyph name={act.glyph} className={`text-glyph ${MARKS.plain}`} />
              <span className="flex-1">{act.label}</span>
              <span className="text-fg-dim text-key">{act.hint}</span>
            </button>
          </>
        )}
      </div>
    </Still>
  );
}
