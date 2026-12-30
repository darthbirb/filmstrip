import { convertFileSrc } from "@tauri-apps/api/core";
import {
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ItemRow } from "../../ipc/bindings/ItemRow";
import { useContextMenu } from "../../ui/Menu";
import { StepButton } from "../../ui/StepButton";
import { useGridItems } from "../grid/useGridItems";
import { keyIsFree } from "../key-free";
import { itemMenu } from "../menus/item-menu";
import { type Place, placeKey } from "../place";
import { answerOnStrip } from "./act-focus";
import { getFullScreen } from "./full-screen";
import { pressedByPointer } from "./last-press";
import { showInPane, usePaneItem, usePaneOrigin, usePaneSet } from "./pane-store";
import { focusPicture } from "./picture-focus";

const still = window.matchMedia("(prefers-reduced-motion: reduce)");

/** A frame for each item in the place the shown one was chosen in, stepped through in order. */
export function Strip() {
  // The item asked for, not the one loaded, so a second step taken mid-load starts from the first.
  const current = usePaneItem();
  const from = usePaneOrigin();
  const items = useGridItems(from);
  if (current === null || !items || items.length < 2) return null;
  return <Track items={items} current={current} from={from} />;
}

/** A folder's own files, none of them shown yet: a frame or the forward step shows the first. */
export function FolderStrip({ place }: { place: Place }) {
  const items = useGridItems(place);
  if (!items || items.length === 0) return null;
  return <Track items={items} current={null} from={place} />;
}

/** `current` is none while the pane shows the place itself, standing before its first frame. */
type TrackProps = { items: ItemRow[]; current: number | null; from: Place | null };

function Track({ items, current, from }: TrackProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const cellProbe = useRef<HTMLSpanElement>(null);
  const gapProbe = useRef<HTMLSpanElement>(null);
  const { view, step, at, look } = useTrackView(scroller, cellProbe, gapProbe);
  // Every file the pane shows wears the ring; the first is the one the strip stands on.
  const inPane = new Set(usePaneSet());
  const refocus = useRef(false);
  // A frame is a tile, and gets the tile's menu.
  const context = useContextMenu();
  const index = useMemo(() => items.findIndex((item) => item.id === current), [items, current]);
  const place = placeKey(from);
  const stood = useRef<{ current: number | null; place: string } | null>(null);

  const show = (at: number, toFrame = false) => {
    const item = items[Math.min(Math.max(at, 0), items.length - 1)];
    if (!item) return;
    showInPane(item.id, from);
    // A folder's strip, or a set's, is taken down with it, and the focus with that.
    if (inPane.size === 1) refocus.current = toFrame;
    else focusPicture(item.id);
  };

  // A step at the end it reaches is off, and would drop the focus. DECISIONS.md "The pane".
  const stepTo = (at: number) => show(at, at <= 0 || at >= items.length - 1);

  // The shown frame comes to the middle whenever it changes or the strip is resized: gliding there
  // after a click, and at once otherwise. DECISIONS.md "The pane".
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || step === 0 || index < 0) return;
    const before = stood.current;
    stood.current = { current, place };
    const middle = view.pad + index * step + view.cell / 2 - view.width / 2;
    const to = Math.min(Math.max(middle, 0), element.scrollWidth - view.width);
    const glides =
      before !== null &&
      before.current !== current &&
      before.place === place &&
      pressedByPointer() &&
      !still.matches;
    if (glides) {
      // From further than it is wide it starts one width short, so no strip is run through whole.
      const away = to - element.scrollLeft;
      if (Math.abs(away) > view.width) {
        element.scrollTo({ left: to - Math.sign(away) * view.width, behavior: "instant" });
      }
    }
    element.scrollTo({ left: to, behavior: glides ? "smooth" : "instant" });
    look();
  }, [current, place, index, step, view, look]);

  // The focus goes to the frame shown, once it is drawn.
  useEffect(() => {
    const frame = scroller.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? null;
    answerOnStrip(frame, index < 0 ? current : null, current);
    if (!refocus.current || !frame) return;
    frame.focus({ preventScroll: true });
    refocus.current = false;
  });

  const shown = useRef(current);
  shown.current = current;
  useEffect(() => () => answerOnStrip(null, shown.current), []);

  const moves: Record<string, number> = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    Home: 0,
    End: items.length - 1,
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    show(target, true);
  };

  // The same keys from anywhere else in the pane, or anywhere in full screen, when one file is shown.
  // They take the focus to the picture, as the strip keeps it on its frame. DECISIONS.md "The pane".
  const fromElsewhere = useRef<(event: globalThis.KeyboardEvent) => void>(() => undefined);
  fromElsewhere.current = (event) => {
    const target = moves[event.key];
    const item = target === undefined ? undefined : items[target];
    if (!item || index < 0 || target === index || inPane.size !== 1) return;
    if (!stepsFrom(event, scroller.current)) return;
    event.preventDefault();
    showInPane(item.id, from);
    focusPicture(item.id);
  };
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => fromElsewhere.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const frames: ReactElement[] = [];
  if (step > 0) {
    // A strip's width either side is drawn ahead of the scroll, so a step never shows a gap.
    const across = Math.ceil(view.width / step);
    const first = Math.max(0, at - across);
    const last = Math.min(items.length - 1, at + 2 * across + 1);
    const stop = index >= 0 ? index : first;
    const drawn = new Set<number>();
    for (let each = first; each <= last; each += 1) drawn.add(each);
    drawn.add(stop);
    for (const each of drawn) {
      const item = items[each];
      if (!item) continue;
      frames.push(
        <div
          key={item.id}
          className="absolute top-0 h-full aspect-strip"
          style={{ left: each * step }}
        >
          <button
            type="button"
            role="option"
            aria-selected={each === index}
            aria-posinset={each + 1}
            aria-setsize={items.length}
            aria-label={item.diskName}
            title={item.diskName}
            tabIndex={each === stop ? 0 : -1}
            onClick={() => show(each)}
            onContextMenu={(event) =>
              context.open(event, item.diskName, { groups: itemMenu(item, () => show(each)) })
            }
            // A layer of its own, so its focus ring is drawn over the picture and not under it.
            className="focus-ring-inset isolate block size-full rounded-box [--ring-in:var(--outline)]"
          >
            <span
              data-shown={inPane.has(item.id) || undefined}
              className="strip-frame block size-full overflow-hidden"
            >
              {item.thumb && (
                <img
                  src={convertFileSrc(item.thumb)}
                  alt=""
                  draggable={false}
                  decoding="async"
                  className="size-full object-cover"
                />
              )}
            </span>
          </button>
        </div>,
      );
    }
  }

  return (
    <div className="flex shrink-0 items-start gap-1 bg-panel px-3.5 pt-1 pb-2">
      {context.menu}
      <StepButton
        side="start"
        label="Previous"
        disabled={index <= 0}
        onClick={() => stepTo(index - 1)}
      />
      <div
        ref={scroller}
        role="listbox"
        aria-label="Filmstrip"
        aria-orientation="horizontal"
        data-keys={!pressedByPointer() || undefined}
        onKeyDown={onKeyDown}
        onWheel={(event) => {
          // A wheel turned up and down runs the strip along, as it has no height to scroll.
          if (scroller.current && Math.abs(event.deltaY) > Math.abs(event.deltaX))
            scroller.current.scrollLeft += event.deltaY;
        }}
        // The scrollbar's room is kept with nothing to scroll, so no picture is another height for it.
        className="strip-ends min-w-0 flex-1 overflow-x-scroll overflow-y-hidden px-strip-gap pt-1.25 pb-strip-gap"
      >
        <div
          className="relative mx-auto h-strip-frame"
          style={{ width: Math.max(0, items.length * step - view.gap) }}
        >
          <span
            ref={cellProbe}
            aria-hidden="true"
            className="invisible absolute h-full aspect-strip"
          />
          <span ref={gapProbe} aria-hidden="true" className="invisible absolute w-strip-gap" />
          {frames}
        </div>
      </div>
      <StepButton
        side="end"
        label="Next"
        disabled={(current !== null && index < 0) || index >= items.length - 1}
        onClick={() => stepTo(index + 1)}
      />
    </div>
  );
}

/**
 * Whether a key is the pane's to step with: its strip is in sight, the focus is in the pane or the
 * pane is full screen, and the key is free: no field, menu, question, dialog or modifier has it.
 */
function stepsFrom(event: globalThis.KeyboardEvent, strip: HTMLElement | null) {
  // In full screen the strip is out of sight with its bar, and steps all the same.
  if (!strip || (strip.closest("[inert]") && !getFullScreen())) return false;
  if (!keyIsFree(event)) return false;
  const target = event.target instanceof Element ? event.target : null;
  return getFullScreen() || target?.closest('[aria-label="Pane"]') != null;
}

/**
 * The track's width, the frame and gap sizes the stylesheet gives, in pixels, and the first frame in
 * sight, which is all a scroll changes: it draws again only once another frame is the first.
 */
function useTrackView(
  scroller: RefObject<HTMLElement | null>,
  cellProbe: RefObject<HTMLElement | null>,
  gapProbe: RefObject<HTMLElement | null>,
) {
  const [view, setView] = useState({ width: 0, cell: 0, gap: 0, pad: 0 });
  const [at, setAt] = useState(0);
  const step = view.cell + view.gap;

  useLayoutEffect(() => {
    const element = scroller.current;
    const cell = cellProbe.current;
    const gap = gapProbe.current;
    if (!element || !cell || !gap) return;
    const measure = () => {
      const next = {
        width: element.clientWidth,
        cell: cell.getBoundingClientRect().width,
        gap: gap.getBoundingClientRect().width,
        pad: Number.parseFloat(getComputedStyle(element).paddingLeft) || 0,
      };
      setView((held) => (JSON.stringify(held) === JSON.stringify(next) ? held : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(cell);
    observer.observe(gap);
    return () => observer.disconnect();
  }, [scroller, cellProbe, gapProbe]);

  const look = useCallback(() => {
    if (scroller.current && step > 0) setAt(Math.floor(scroller.current.scrollLeft / step));
  }, [scroller, step]);
  useLayoutEffect(() => {
    const element = scroller.current;
    // Frames of another size put others in sight, and nothing need have scrolled.
    look();
    element?.addEventListener("scroll", look, { passive: true });
    return () => element?.removeEventListener("scroll", look);
  }, [scroller, look]);

  return { view, step, at, look };
}
