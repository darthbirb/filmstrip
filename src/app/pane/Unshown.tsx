import { convertFileSrc } from "@tauri-apps/api/core";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { openItem } from "../../ipc/commands";
import { Glyph } from "../../ui/Glyph";
import { useShed } from "../../ui/shed";
import { failed, unasked } from "../failure";
import { refreshIndex, useIndex } from "../navigation/index-store";
import { openFailed } from "../undo/lines";
import { leadHeader } from "./header-extension";
import { STAND_IN_SHAPE } from "./zoom";

const OPEN = "Open with Default App";

// A video's own plate at rest. DESIGN.md "Shapes".
const PLATE =
  "flex h-control items-center gap-tile-gap whitespace-nowrap rounded-control glass font-bold text-small";

type Load = { file: string; path: string; away: boolean; attempt: number; failed: boolean };

/**
 * Whether the window failed to show this file as it is now. What fails is the file as its load
 * began: `attempt` is the element's key, and moves on when the file or its drive has since.
 * DECISIONS.md "The pane".
 */
export function useUnshown(item: ItemDetail) {
  const source = useIndex().sources?.find((one) => one.id === item.sourceId);
  const offline = source && !source.reachable ? source : null;
  const away = offline !== null;
  const file = [item.path, item.sizeBytes, item.mtime].join("\n");
  const begun = (attempt: number): Load => ({
    file,
    path: item.path,
    away,
    attempt,
    failed: false,
  });
  const [load, setLoad] = useState(() => begun(0));
  const stale = load.file !== file || (load.away && !away);

  if (load.failed && stale) setLoad(begun(load.attempt + 1));
  else if (load.failed && away && !load.away) setLoad({ ...load, away });
  // A new path is a new address, which the element loads by itself.
  else if (load.path !== item.path) setLoad(begun(load.attempt));

  const fail = () => {
    setLoad({ ...load, away: load.away || away, failed: true });
    if (!stale) void readAgain();
  };
  return { unshown: load.failed && !stale, offline, attempt: load.attempt, fail };
}

let reading = false;
let again = false;

/**
 * Reads the index again, since nothing else notices a drive unplugged or back. Failures that
 * arrive during a read share the one after it.
 */
async function readAgain() {
  again = true;
  if (reading) return;
  reading = true;
  while (again) {
    again = false;
    await refreshIndex().catch(unasked);
  }
  reading = false;
}

/** Why a file is not shown, in the words of its plate. */
export function unshownMessage(item: ItemDetail, offline: SourceSummary | null) {
  if (offline) return `${offline.title} is offline`;
  return item.kind === "video" ? "Can’t Play Here" : "Can’t Show Here";
}

/** What stands in for a file the window cannot show: its thumbnail, or the hatch where none was made. */
export function Still({ item, alt = "" }: { item: ItemDetail; alt?: string }) {
  const shape = "block size-full rounded-control";
  return item.thumb ? (
    <img
      className={`${shape} object-cover`}
      src={convertFileSrc(item.thumb)}
      alt={alt}
      draggable={false}
    />
  ) : (
    <span className={`${shape} hatch`} />
  );
}

/**
 * A file the window cannot show, alone in the pane: its still at the size the file would fit at,
 * and across its foot the plate that says so.
 */
export function Unshown({ item, area }: { item: ItemDetail; area: RefObject<HTMLElement | null> }) {
  const held = useRef<HTMLDivElement>(null);
  const known = item.width && item.height ? { width: item.width, height: item.height } : null;
  const { width, height } = known ?? STAND_IN_SHAPE;
  const fits = [`100cqw`, `100cqh * ${width / height}`, ...(known ? [`${width}px`] : [])];

  // Tried again, its button goes, and a focus on it would fall to the page.
  useLayoutEffect(() => {
    const element = held.current;
    return () => {
      if (element?.contains(document.activeElement)) area.current?.focus();
    };
  }, [area]);

  return (
    <div
      ref={held}
      className="absolute inset-0 grid place-items-center"
      style={{ containerType: "size" }}
    >
      <div
        className="relative"
        style={{ width: `min(${fits.join(", ")})`, aspectRatio: width / height }}
      >
        <Still item={item} alt={item.diskName} />
        <UnshownPlate item={item} />
      </div>
    </div>
  );
}

/**
 * The message, the extension, and the way to open the file elsewhere, which a file in the Trash has
 * none of. As it narrows the button's words go to its glyph, then the extension to the header; the
 * message never leaves, and runs past a picture narrower than itself.
 */
function UnshownPlate({ item }: { item: ItemDetail }) {
  const row = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const acts = item.trashedAt === null;
  const extension = item.ext ? `.${item.ext}` : null;
  const steps = (acts ? 1 : 0) + (extension ? 1 : 0);
  const shed = useShed({
    row,
    copy,
    steps,
    needs: (taken, { whole, widths, gap }) => {
      const without = (piece: string) => (widths.get(piece) ?? 0) + gap;
      let width = whole;
      if (acts) width -= without(taken === 0 ? "glyph" : "words");
      if (extension && taken === steps) width -= without("extension");
      return width;
    },
  });
  const leaves = extension !== null && shed === steps;

  useLayoutEffect(() => (leaves ? leadHeader(item.id) : undefined), [leaves, item.id]);

  const said = <span className="text-on-veil">{unshownMessage(item, null)}</span>;
  const extended = (
    <span data-piece="extension" className="text-key text-on-veil-mid">
      {extension}
    </span>
  );
  const edges = acts ? "pr-1 pl-2.5" : "px-2.5";
  return (
    <div ref={row} className="absolute inset-x-0 bottom-0 flex justify-center p-tile-gap">
      {/* The whole line out of sight, with both faces of the button, so what leaves is measured. */}
      <div
        inert
        aria-hidden
        className="pointer-events-none invisible absolute top-0 left-0 size-0 overflow-hidden"
      >
        <div ref={copy} className={`${PLATE} ${edges} w-max`}>
          {said}
          {extension && extended}
          {acts && (
            <>
              <Face piece="words">{OPEN}</Face>
              <Face piece="glyph">
                <Glyph name="openExternal" className="text-glyph" />
              </Face>
            </>
          )}
        </div>
      </div>
      <div data-plate="unshown" className={`${PLATE} ${edges} min-w-full shrink-0`}>
        {said}
        {extension && !leaves && extended}
        {acts && (
          <button
            type="button"
            aria-label={OPEN}
            title={OPEN}
            onClick={() => void openItem(item.id).catch(failed(openFailed(item.diskName)))}
            className={`focus-ring-inset ml-auto flex h-chip items-center rounded-badge text-on-veil-mid transition-colors duration-(--motion-quick) hover:text-on-veil motion-reduce:transition-none ${shed === 0 ? "px-1.5" : "px-1"}`}
          >
            {shed === 0 ? OPEN : <Glyph name="openExternal" className="text-glyph" />}
          </button>
        )}
      </div>
    </div>
  );
}

/** One face of the button, as wide as it is drawn. */
function Face({ piece, children }: { piece: "words" | "glyph"; children: ReactNode }) {
  return (
    <span data-piece={piece} className={`flex ${piece === "words" ? "px-1.5" : "px-1"}`}>
      {children}
    </span>
  );
}

/**
 * The same plate on one file of a set: the words alone, clear of the × above them. Where they do
 * not fit there is no plate, and a file with no thumbnail has its extension instead.
 */
export function UnshownInSet({ item, message }: { item: ItemDetail; message: string }) {
  const row = useRef<HTMLSpanElement>(null);
  const plate = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(false);

  useLayoutEffect(() => {
    const room = row.current;
    const words = plate.current;
    if (!room || !words) return;
    const measure = () => {
      const style = getComputedStyle(room);
      const within = room.getBoundingClientRect();
      const drawn = words.getBoundingClientRect();
      // Half a pixel, for sizes the browser rounds.
      setFits(
        drawn.right <= within.right - Number.parseFloat(style.paddingRight) + 0.5 &&
          drawn.bottom <= within.bottom - Number.parseFloat(style.paddingBottom) + 0.5,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(room);
    observer.observe(words);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <Still item={item} />
      {!fits && !item.thumb && (
        <span className="absolute inset-0 grid place-items-center text-fg-dim text-small">
          {item.ext.toUpperCase()}
        </span>
      )}
      <span
        ref={row}
        className="pointer-events-none absolute inset-0 flex flex-col gap-tile-gap overflow-hidden px-tile-gap pt-tile-inset pb-tile-gap"
      >
        <span className="h-badge shrink-0" />
        <span
          ref={plate}
          data-plate="unshown"
          className={`${PLATE} mt-auto min-w-max shrink-0 px-2.5 text-on-veil ${fits ? "" : "invisible"}`}
        >
          {message}
        </span>
      </span>
    </>
  );
}
