import { Glyph } from "./Glyph";
import { Mark } from "./Mark";
import { Upright } from "./Upright";

/** The classes a tile's own button needs. `data-ring` rings it and `data-unmade` fades it. */
export const TILE_FRAME = "tile-frame focus-ring @container relative block w-full overflow-hidden";

/** A video under the pointer: how far across it is, and what it shows there. */
export type Scrubbing = {
  /** From 0 at the left edge to 1 at the right. */
  at: number;
  /** The time in the clip under the pointer. */
  time: string;
  /** The strip of frames and the cell to show; none for a video that has no scrub frames. */
  frames?: { src: string; count: number; cell: number };
};

type Props = {
  src?: string;
  /** No picture could be made of the file, and none is on its way. */
  none?: boolean;
  /** The pane is showing it. */
  current?: boolean;
  starred?: boolean;
  /** A video's length, written in the corner. */
  duration?: string;
  scrub?: Scrubbing;
};

const PLATE = "flex h-5.5 items-center whitespace-nowrap rounded-badge bg-tile-plate px-1.75";

/** What a tile draws inside its own button: the picture, or why there is none, and its marks. */
export function TileFace({
  src,
  none = false,
  current = false,
  starred = false,
  duration,
  scrub,
}: Props) {
  const frames = scrub?.frames;
  return (
    <>
      {src && (
        <img
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          className="size-full object-cover"
        />
      )}
      {none && (
        <span className="absolute inset-0 grid place-content-center justify-items-center gap-1.5 text-fg-mid text-small">
          <Glyph name="image" className="text-fg-dim text-glyph-none" />
          <span className="@max-star:hidden">No Preview</span>
        </span>
      )}
      {frames && (
        <img
          data-scrub-frames
          src={frames.src}
          alt=""
          draggable={false}
          decoding="async"
          className="absolute inset-0 size-full object-cover"
          style={{ objectViewBox: cellOf(frames.cell, frames.count) }}
        />
      )}
      {scrub && (
        <span
          data-scrub-track
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-1.5 bottom-8.5 h-1 rounded-thumb ${frames ? "bg-tile-track" : "track-dashed"}`}
        >
          {frames && (
            <span
              data-scrub-fill
              className="block h-full rounded-thumb bg-played"
              style={{ width: `${scrub.at * 100}%` }}
            />
          )}
        </span>
      )}
      <Mark
        on={starred}
        className="absolute top-1.5 right-1.5 grid h-box w-6.5 place-items-center rounded-badge bg-tile-star-plate text-tile-star @max-star:hidden"
      >
        <Glyph name="star" filled className="text-glyph" />
      </Mark>
      <Mark
        on={current}
        className="absolute bottom-1.5 left-[min(--spacing(1.5),(100%-(--spacing(7)))/2)] grid h-box w-7 place-items-center rounded-badge bg-in-pane text-on-act"
      >
        <Glyph name="view" filled className="text-glyph-bar" />
      </Mark>
      {(duration || (scrub && !frames)) && (
        // One line from the right, clear of the eye: what does not fit wraps out of its height.
        <span
          className={`pointer-events-none absolute inset-x-1.5 bottom-1.5 flex h-5.5 flex-row-reverse flex-wrap gap-1 overflow-hidden ${current ? "pl-8" : ""}`}
        >
          <span className="-ml-1 h-full" />
          {duration && (
            <span className={`${PLATE} gap-1.25 font-bold text-key text-on-veil tabular-nums`}>
              {frames && scrub ? (
                <span>
                  {scrub.time}
                  <span className="@max-total:hidden">
                    <Upright />
                    {duration}
                  </span>
                </span>
              ) : (
                <>
                  <Glyph name="play" filled className="@max-play:hidden text-glyph-play" />
                  {duration}
                </>
              )}
            </span>
          )}
          {scrub && !frames && !none && (
            <span className={`${PLATE} mr-auto text-key text-on-veil-mid`}>No Preview</span>
          )}
        </span>
      )}
    </>
  );
}

/** One cell of a strip laid side by side, as the part of the image the picture is cropped from. */
function cellOf(cell: number, count: number) {
  const step = 100 / count;
  return `inset(0% ${(count - 1 - cell) * step}% 0% ${cell * step}%)`;
}
