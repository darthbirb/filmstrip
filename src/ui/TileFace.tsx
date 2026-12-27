import type { CSSProperties } from "react";

import { Glyph } from "./Glyph";
import { Mark } from "./Mark";
import type { TileFit } from "./tile-fit";
import { Upright } from "./Upright";

/** The classes a tile's own button needs. `data-ring` rings it and `data-unmade` fades it. */
export const TILE_FRAME = "tile-frame focus-ring relative block w-full overflow-hidden";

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
  /** What there is room for: `tileFit`. */
  fit: TileFit;
};

const PLATE =
  "flex h-tile-length items-center whitespace-nowrap rounded-badge bg-tile-plate px-tile-plate";

/**
 * What a tile draws inside its own button: the picture, or why there is none, and its marks. `fit`
 * counts from the tile's outer edge, and what is placed here from inside its outline.
 */
export function TileFace({
  src,
  none = false,
  current = false,
  starred = false,
  duration,
  scrub,
  fit,
}: Props) {
  const frames = scrub?.frames;
  const bare = none && !frames ? fit.none : null;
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
      {bare && (
        <span
          className={`absolute inset-y-0 flex items-center justify-center whitespace-nowrap text-fg-mid text-small ${bare.tall ? "flex-col gap-1.5" : "gap-tile-mark-gap"}`}
          style={inside(bare)}
        >
          <Glyph
            name="image"
            className={`text-fg-dim ${bare.tall ? "text-glyph-none" : "text-glyph-bar"}`}
          />
          {bare.words && <span>No Preview</span>}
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
      {scrub && fit.line && !bare && (
        <span
          data-scrub-track
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-[calc(var(--spacing-tile-inset)-var(--outline))] h-tile-line rounded-thumb ${fit.low ? "bottom-[calc(var(--spacing-tile-inset)/2-var(--outline))]" : "bottom-[calc(var(--spacing-tile-inset)+var(--spacing-box)+var(--spacing-tile-mark-gap)-var(--outline))]"} ${frames ? "bg-tile-track" : "track-dashed"}`}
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
        on={starred && fit.hasStar}
        className="absolute grid h-box w-tile-star place-items-center rounded-badge bg-tile-star-plate text-tile-star"
        style={inside(fit.star)}
      >
        <Glyph name="star" filled className="text-glyph" />
      </Mark>
      <Mark
        on={current && fit.hasEye}
        className="absolute grid h-box w-tile-eye place-items-center rounded-badge bg-in-pane text-on-act"
        style={inside(fit.eye)}
      >
        <Glyph name="view" filled className="text-glyph-bar" />
      </Mark>
      {duration && fit.hasLength && (
        <span
          data-length
          className={`${PLATE} ${LINE} ${fit.low ? "inset-y-0 my-auto" : FOOT} font-bold text-key text-on-veil tabular-nums`}
          style={inside({ right: fit.written.right })}
        >
          {frames && scrub ? (
            <span>
              {scrub.time}
              {fit.total && (
                <>
                  <Upright />
                  {duration}
                </>
              )}
            </span>
          ) : (
            <>
              {fit.play && (
                <span className="flex w-tile-play">
                  <Glyph name="play" filled className="text-glyph-play" />
                </span>
              )}
              {duration}
            </>
          )}
        </span>
      )}
      {scrub && !frames && !none && fit.note && (
        <span
          className={`${PLATE} ${LINE} ${fit.low ? "inset-y-0 my-auto" : FOOT} text-key text-on-veil-mid`}
          style={inside({ left: fit.written.left })}
        >
          No Preview
        </span>
      )}
    </>
  );
}

const LINE = "pointer-events-none absolute";
const FOOT = "bottom-[calc(var(--spacing-tile-inset)-var(--outline))]";

/** A place counted from the tile's outer edge, as the browser counts it from inside the outline. */
function inside(place: { top?: number; left?: number; right?: number }): CSSProperties {
  return Object.fromEntries(
    Object.entries(place).map(([edge, at]) => [edge, `calc(${at}px - var(--outline))`]),
  );
}

/** One cell of a strip laid side by side, as the part of the image the picture is cropped from. */
function cellOf(cell: number, count: number) {
  const step = 100 / count;
  return `inset(0% ${(count - 1 - cell) * step}% 0% ${cell * step}%)`;
}
