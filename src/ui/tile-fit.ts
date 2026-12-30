import { inPixels } from "./token";

/** What a tile's marks measure, in pixels at the size the text is now. */
export type MarkSizes = ReturnType<typeof markSizes>;

export function markSizes() {
  return {
    outline: inPixels("--outline"),
    inset: inPixels("--spacing-tile-inset"),
    gap: inPixels("--spacing-tile-mark-gap"),
    box: inPixels("--spacing-box"),
    star: inPixels("--spacing-tile-star"),
    eye: inPixels("--spacing-tile-eye"),
    figure: inPixels("--spacing-tile-figure"),
    pad: inPixels("--spacing-tile-plate"),
    play: inPixels("--spacing-tile-play"),
    note: inPixels("--spacing-tile-note"),
    line: inPixels("--spacing-tile-line"),
    glyph: inPixels("--text-glyph-bar"),
    none: inPixels("--spacing-tile-none"),
  };
}

type Tile = {
  width: number;
  height: number;
  current: boolean;
  starred: boolean;
  /** A video's length, as it is written. */
  duration?: string;
  /** The time under the pointer while it is scrubbed, as it is written. */
  time?: string;
};

/**
 * What a tile has room for, and where, from its outer edge. The box and the eye come first, then the
 * star, then the length. Worked out rather than asked of the page. DECISIONS.md "The grid".
 */
export function tileFit(tile: Tile, sizes: MarkSizes) {
  const { width, height } = tile;
  const { inset, gap, box, eye, star, line } = sizes;
  // Two rows of marks with the scrub line between them, or else one line across the middle.
  const rows = 2 * inset + 2 * box + 2 * gap + line;
  const abreast = 2 * inset + box + gap + eye;
  const low = height < rows && width >= abreast;
  const second = low || height >= rows - gap - line;

  const middle = (height - box) / 2;
  const top = low ? middle : Math.min(inset, middle);
  const across = (of: number) => Math.min(inset, (width - of) / 2);
  const hasEye = tile.current && second;
  const afterEye = hasEye ? eye + gap : 0;
  const besideBox = inset + box + gap;
  // The eye outranks the star: a tile in the pane with no room for its eye wears neither.
  const hasStar =
    tile.starred &&
    (hasEye || !tile.current) &&
    width >= besideBox + (low ? afterEye : 0) + star + inset &&
    height >= box;

  const left = low ? besideBox + afterEye : inset + afterEye;
  const right = low && hasStar ? inset + star + gap : inset;
  const room = second ? width - left - right : 0;
  const written = (text = "") => text.length * sizes.figure;
  const plate = 2 * sizes.pad;
  const length = plate + written(tile.duration);
  const hasLength = tile.duration !== undefined && length <= room;
  const total = plate + written(tile.time) + written(tile.duration) + 2 * inset + sizes.outline;
  const play = hasLength && length + sizes.play <= room;
  const taken = hasLength ? length + (play ? sizes.play : 0) + gap : 0;

  // With no picture: the glyph over its words, or both in one line between the marks.
  const tall = height >= 2 * (inset + box + gap) + sizes.none;
  const side = low ? left : inset + eye + gap;
  const end = low ? right + taken : side;
  const between = width - side - end;
  return {
    /** The marks stand in one line across the middle. */
    low,
    box: { top, left: across(box) },
    hasStar,
    star: { top, right: inset },
    hasEye,
    eye: { top: low ? middle : height - inset - box, left: low ? besideBox : across(eye) },
    hasLength,
    /** Where what is written starts and ends. */
    written: { left, right },
    play,
    total: hasLength && total <= room,
    /** No Preview beside the length, for a video with no scrub frames. */
    note: taken + plate + sizes.note <= room,
    line: low ? height >= box + 2 * (gap + line) + inset : height >= rows,
    none: tall
      ? { tall, words: width >= sizes.note + 2 * inset, left: 0, right: 0 }
      : between >= sizes.glyph
        ? { tall, words: between >= sizes.glyph + gap + sizes.note, left: side, right: end }
        : null,
  };
}

export type TileFit = ReturnType<typeof tileFit>;
