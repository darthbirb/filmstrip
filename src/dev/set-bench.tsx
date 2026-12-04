import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";

import { KEEP } from "../app/pane/keep-time";
import { Pane } from "../app/pane/Pane";
import { PaneDetailProvider } from "../app/pane/pane-detail";
import { addToPane, showInPane } from "../app/pane/pane-store";
import type { ItemDetail } from "../ipc/bindings/ItemDetail";
import { clip, photograph, serveFiles } from "./media";

// Frame rate, and the dropped frames and pace of the clips the pane settles on playing: what
// `pane-set` and the pane's measure are held to. It runs in a timing test, or a headed browser on
// the dev server by importing this module there. DECISIONS.md "Several files in the pane".

const PHOTO = { width: 6000, height: 4000 };
const VIDEO = { width: 1920, height: 1080 };

/** Of the frames a clip was due to show, how many it dropped. */
export type Frames = { dropped: number; due: number };

/**
 * Of the frames the playing clips were due to show over a span of the count, how many they
 * dropped, and how far their clocks moved against the window's, each loop's restart left out:
 * 1 keeps time. `nearLoops`, the frames left out for falling within one of the pane's spans of a
 * loop.
 */
export type Span = Frames & { pace: number; nearLoops: Frames };

/** A clip's frame counts, read at a frame the window drew `at` ms. */
export type Sample = Frames & { at: number };

/**
 * A clip's frames over (`from`, `to`] in ms, and apart those within one of the pane's spans of a
 * loop, at `loops` in ms, before or after it. DECISIONS.md "Several files in the pane".
 */
export function framesIn(
  samples: readonly Sample[],
  loops: readonly number[],
  from: number,
  to: number,
): Frames & { nearLoops: Frames } {
  const kept = { dropped: 0, due: 0 };
  const near = { dropped: 0, due: 0 };
  samples.forEach((now, index) => {
    const was = samples[index - 1];
    if (!was || now.at <= from || now.at > to) return;
    const into = loops.some((loop) => Math.abs(now.at - loop) < KEEP.span) ? near : kept;
    into.dropped += now.dropped - was.dropped;
    into.due += now.due - was.due;
  });
  return { ...kept, nearLoops: near };
}

/**
 * A clip's clock read at every frame the window draws: how far it moved, and over how many of the
 * window's seconds, since it was first read. `wrapped`, in ms, from a loop until it moves again;
 * `loops`, how many times it went back.
 */
export type Clock = {
  time: number;
  at: number;
  moved: number;
  seconds: number;
  wrapped: number | null;
  loops: number;
};

export function clock(time: number, at: number): Clock {
  return { time, at, moved: 0, seconds: 0, wrapped: null, loops: 0 };
}

/**
 * The clock read again at `at`, in ms. A loop's restart, from the frame the clock went back until
 * it moves again or one of the pane's spans has passed, is not counted; any other stall is.
 * DECISIONS.md "Several files in the pane".
 */
export function tick(was: Clock, time: number, at: number): Clock {
  const next = { ...was, time, at };
  if (time < was.time) return { ...next, wrapped: at, loops: was.loops + 1 };
  if (was.wrapped !== null && at - was.wrapped < KEEP.span) {
    return { ...next, wrapped: time === was.time ? was.wrapped : null };
  }
  return {
    ...next,
    wrapped: null,
    moved: was.moved + time - was.time,
    seconds: was.seconds + (at - was.at) / 1000,
  };
}

/** Frames a second, the median gap between them, how many came late, and the clips' own frames. */
export type Bench = {
  rate: number;
  median: number;
  late: number;
  intervals: number;
  /**
   * Of the frames the clips were due to show over the whole count, how many they dropped, those
   * near a loop left out and counted in `nearLoops`.
   */
  dropped: number;
  due: number;
  pace: number;
  nearLoops: Frames;
  /** The same, span by span. */
  spans: Span[];
  /** How many clips the pane settled on playing through the count. */
  playing: number;
  /** The most times any playing clip looped inside the count. */
  loops: number;
};

/**
 * What the timing tests hold the clips the pane settles on to: frames dropped across every span,
 * of those kept, under `dropped`; the middle span's pace over `pace`; no clip looping more than
 * `loops` times. Not the pane's own measure, `KEEP`. DECISIONS.md "Several files in the pane".
 */
export const BOUNDS = { dropped: 0.03, pace: 0.95, loops: 1 } as const;

/** The bounds a count missed; none when its clips kept time. */
export function judge({ spans, playing, loops }: Pick<Bench, "spans" | "playing" | "loops">) {
  const missed: string[] = [];
  if (playing < 1) missed.push("no clip played");
  if (spans.length === 0 || spans.some((span) => span.due <= 0)) {
    missed.push("a span had no frames due");
  }
  if (loops > BOUNDS.loops) missed.push(`a clip looped ${loops} times`);
  const dropped = spans.reduce((all, span) => all + span.dropped, 0);
  const due = spans.reduce((all, span) => all + span.due, 0);
  if (due > 0 && dropped / due >= BOUNDS.dropped) {
    missed.push(`dropped ${dropped} of ${due}, ${((100 * dropped) / due).toFixed(2)}%`);
  }
  const paces = spans.map((span) => span.pace).sort((a, b) => a - b);
  const pace = paces[Math.floor(paces.length / 2)] ?? 0;
  if (!(pace > BOUNDS.pace)) missed.push(`middle pace ${pace.toFixed(3)}`);
  return missed;
}

/** What the window does while its frames are counted. */
export type Motion =
  /** Nothing moves but the clips. */
  | "still"
  /** The pane is resized every frame, so the set is laid out and drawn again at a new scale. */
  | "resize";

/** A clip already made, played in place of the recorded one. */
export type Clip = { url: string; ms: number; width: number; height: number; ext: string };

export type BenchOptions = {
  /**
   * How many of the files are clips, of which the pane plays those it keeps time with; the rest
   * are 6000 × 4000 photographs.
   */
  clips?: number;
  /** The clip they play; the 1080p recording when none is given. */
  clip?: Clip;
  motion?: Motion;
  /** How long each span of the count lasts. */
  ms?: number;
  /** How many spans the count runs, one after another. */
  spans?: number;
  width?: number;
  height?: number;
};

// A recorded clip runs this far past the count, so it loops in it at most once.
const PAST = 1000;
// The timing test's count, three five-second spans, and the second past it.
const LEAST = 15_000 + PAST;

// The pane holds its count this long only once every clip plays or it waits on a count that fell.
const SETTLED = (KEEP.calm + 2) * KEEP.span;
const SETTLE_MOST = 300_000;

/** A clip's length, and its object URL once recorded. */
export type Recording = { ms: number; url: Promise<string> };

/**
 * A clip at least as long as asked, recorded `least` long or longer by `record` and kept for the
 * next ask it is long enough for. A recording that fails is not kept.
 */
export function recordings(record: (ms: number) => Promise<string>, least: number) {
  let kept: Recording | undefined;
  return (ms: number): Recording => {
    if (kept && kept.ms >= ms) return kept;
    const length = Math.max(ms, least);
    const made = { ms: length, url: record(length) };
    kept = made;
    made.url.catch(() => {
      if (kept === made) kept = undefined;
    });
    return made;
  };
}

/** One clip for every bench, recorded the first time: it records in real time. */
const movie = recordings((ms) => clip(VIDEO.width, VIDEO.height, ms), LEAST);

function detail(id: number, video: Clip | null, durationMs: number): ItemDetail {
  const shape = video ?? PHOTO;
  const ext = video ? video.ext : "jpg";
  const name = video ? `clip-${id}.${ext}` : `photo-${id}.jpg`;
  return {
    id,
    uuid: `set-${id}`,
    folderId: 6,
    diskName: name,
    ext,
    kind: video ? "video" : "image",
    sizeBytes: 4_000_000,
    mtime: 1_750_000_000,
    width: shape.width,
    height: shape.height,
    durationMs: video ? durationMs : null,
    favorite: false,
    thumb: null,
    scrub: null,
    codec: null,
    bitrate: null,
    frameUs: null,
    capturedAt: null,
    capturedSrc: null,
    addedAt: 1_750_000_000,
    trashedAt: null,
    sourceId: 1,
    sourceKind: "library",
    folders: [{ id: 6, title: "Cairo" }],
    path: `D:\\Pictures\\${name}`,
  };
}

/**
 * Puts `count` originals in a pane `width` by `height`, `clips` of them `clip` spread among the
 * photographs, waits until every one is drawn and the pane has settled on how many play, and times
 * the frames the window draws over `spans` spans of `ms` while `motion` goes on. A change in the
 * clips playing starts the wait over. It replaces the IPC mock and the pane's contents.
 */
export async function benchSet(
  count: number,
  {
    clips = 0,
    clip,
    motion = "still",
    ms = 3000,
    spans = 1,
    width = 1500,
    height = 900,
  }: BenchOptions = {},
): Promise<Bench> {
  const take = clips > 0 && !clip ? movie(spans * ms + PAST) : null;
  const recorded = take ? await take.url : null;
  const played: Clip | null =
    clip ?? (recorded && take ? { ...VIDEO, url: recorded, ms: take.ms, ext: "webm" } : null);
  if (played && played.ms <= spans * ms) {
    throw new Error(`a ${played.ms}ms clip would loop in more than one span of the count`);
  }
  const isClip = (at: number) =>
    Math.floor(((at + 1) * clips) / count) > Math.floor((at * clips) / count);
  const files = Array.from({ length: count }, (_, at) =>
    detail(at + 1, isClip(at) ? played : null, played?.ms ?? 0),
  );
  const urls: Record<string, string> = {};
  for (const file of files) {
    urls[file.diskName] =
      file.kind === "video" && played
        ? played.url
        : await photograph(PHOTO.width, PHOTO.height, (file.id * 47) % 360);
  }
  const unserve = serveFiles(urls);
  mockIPC(
    (cmd, payload) => {
      if (cmd === "item_detail") {
        const id = (payload as { itemId: number }).itemId;
        return files.find((file) => file.id === id) ?? null;
      }
      if (cmd === "items_detail") {
        const ids = (payload as { itemIds: number[] }).itemIds;
        return ids.map((id) => files.find((file) => file.id === id) ?? null);
      }
      if (cmd === "folder_items") return [];
      return cmd === "item_tags" ? [] : undefined;
    },
    { shouldMockEvents: true },
  );
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;top:0;right:0;z-index:9999;display:flex;flex-direction:column;width:${width}px;height:${height}px;background:var(--color-panel)`;
  document.body.append(host);
  const react = createRoot(host);
  const [first, ...rest] = files.map((file) => file.id);
  showInPane(first ?? 1, null);
  addToPane(rest, null);
  react.render(
    <PaneDetailProvider>
      <Pane />
    </PaneDetailProvider>,
  );
  try {
    const wanted = (kind: string) => files.filter((file) => file.kind === kind).length;
    await until(() => {
      const images = [...host.querySelectorAll<HTMLImageElement>("[data-file] img")];
      const videos = [...host.querySelectorAll<HTMLVideoElement>("[data-file] video")];
      return (
        images.filter((image) => image.complete && image.naturalWidth > 0).length ===
          wanted("image") &&
        videos.filter((video) => video.readyState >= 2).length === wanted("video")
      );
    });
    await Promise.all(
      [...host.querySelectorAll("img")].map((image) => image.decode().catch(() => undefined)),
    );
    const videos = [...host.querySelectorAll<HTMLVideoElement>("[data-file] video")];
    await frames(1000);
    const deadline = performance.now() + SETTLE_MOST;
    for (;;) {
      if (videos.length > 0) await settle(videos, deadline);
      const counted = await countFrames(host, videos, { motion, ms, spans, width });
      if (counted) return counted;
    }
  } finally {
    react.unmount();
    host.remove();
    showInPane(null);
    unserve();
    for (const url of new Set(Object.values(urls)))
      if (url !== played?.url) URL.revokeObjectURL(url);
  }
}

const playingNow = (videos: readonly HTMLVideoElement[]) =>
  videos.map((one) => (one.paused ? "-" : "+")).join("");

/** Waits until the clips playing have not changed for `SETTLED`, each of them a second in. */
async function settle(videos: readonly HTMLVideoElement[], deadline: number) {
  let held = playingNow(videos);
  let since = performance.now();
  await until(
    () => {
      const now = playingNow(videos);
      if (now !== held) {
        held = now;
        since = performance.now();
      }
      const going = videos.filter((one) => !one.paused);
      return (
        performance.now() - since >= SETTLED &&
        going.every((one) => one.getVideoPlaybackQuality().totalVideoFrames >= 30)
      );
    },
    deadline - performance.now(),
    () => `the pane never settled on the clips it plays: ${playingNow(videos)}`,
  );
}

type Counting = { motion: Motion; ms: number; spans: number; width: number };

/**
 * The count itself, or null when the clips playing changed inside it. A loop just before or after
 * the count is placed by the clip's clock as though it ran at rate 1, so for a slow clip it lands
 * a little off.
 */
async function countFrames(
  host: HTMLElement,
  videos: readonly HTMLVideoElement[],
  { motion, ms, spans, width }: Counting,
): Promise<Bench | null> {
  const held = playingNow(videos);
  const going = videos.flatMap((one, index) => (one.paused ? [] : [index]));
  type Mark = { at: number; clocks: Clock[] };
  const sample = (one: HTMLVideoElement, at: number): Sample => {
    const quality = one.getVideoPlaybackQuality();
    return { at, dropped: quality.droppedVideoFrames, due: quality.totalVideoFrames };
  };
  const begun = performance.now();
  let clocks = videos.map((one) => clock(one.currentTime, begun));
  const samples = videos.map((one) => [sample(one, begun)]);
  const loopsAt = videos.map((one) => [begun - one.currentTime * 1000]);
  const opening: Mark = { at: Number.NEGATIVE_INFINITY, clocks };
  const marks = [opening];
  let changed = false;
  let start: number | undefined;
  const drawn = await frames(spans * ms, (now) => {
    start ??= now;
    if (motion === "resize") {
      // Down to half the width and back each second: a new scale every frame.
      const swing = (1 + Math.cos((now / 1000) * 2 * Math.PI)) / 2;
      host.style.width = `${Math.round(width * (0.5 + 0.5 * swing))}px`;
    }
    if (playingNow(videos) !== held) changed = true;
    clocks = clocks.map((was, index) => {
      const next = tick(was, videos[index]?.currentTime ?? was.time, now);
      if (next.loops > was.loops) loopsAt[index]?.push(now);
      return next;
    });
    for (const index of going) {
      const one = videos[index];
      if (one) samples[index]?.push(sample(one, now));
    }
    if (now - start >= marks.length * ms && marks.length < spans) marks.push({ at: now, clocks });
  });
  marks.push({ at: Number.POSITIVE_INFINITY, clocks });
  if (changed) return null;
  const ended = performance.now();
  videos.forEach((one, index) => {
    loopsAt[index]?.push(ended + (one.duration - one.currentTime) * 1000);
  });
  const span = (from: Mark, to: Mark): Span => {
    const clocked = (pick: (one: Clock) => number) =>
      going.reduce((sum, index) => {
        const end = to.clocks[index];
        const was = from.clocks[index];
        return end !== undefined && was !== undefined ? sum + pick(end) - pick(was) : sum;
      }, 0);
    const shown = going.map((index) =>
      framesIn(samples[index] ?? [], loopsAt[index] ?? [], from.at, to.at),
    );
    const sum = (pick: (one: (typeof shown)[number]) => number) =>
      shown.reduce((all, one) => all + pick(one), 0);
    const seconds = clocked((one) => one.seconds);
    return {
      dropped: sum((one) => one.dropped),
      due: sum((one) => one.due),
      pace: seconds > 0 ? clocked((one) => one.moved) / seconds : 1,
      nearLoops: {
        dropped: sum((one) => one.nearLoops.dropped),
        due: sum((one) => one.nearLoops.due),
      },
    };
  };
  const each = marks.slice(1).map((to, index) => span(marks[index] ?? opening, to));
  const whole = span(opening, marks.at(-1) ?? opening);
  const intervals = drawn.slice(1).map((at, index) => at - (drawn[index] ?? at));
  const sorted = [...intervals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const late = intervals.filter((gap) => gap > median * 1.5).length;
  const rate = (drawn.length - 1) / (((drawn.at(-1) ?? 0) - (drawn[0] ?? 0)) / 1000);
  return {
    rate,
    median,
    late,
    intervals: intervals.length,
    ...whole,
    spans: each,
    playing: going.length,
    loops: Math.max(0, ...going.map((index) => clocks[index]?.loops ?? 0)),
  };
}

/** The display's own frame rate, counted over a second with nothing else drawn. */
export async function displayRate() {
  const idle = await frames(1000);
  return (idle.length - 1) / (((idle.at(-1) ?? 0) - (idle[0] ?? 0)) / 1000);
}

/** The time of every frame the window draws over this long, calling `each` at every one. */
export function frames(ms: number, each?: (now: number) => void) {
  return new Promise<number[]>((resolve) => {
    const drawn: number[] = [];
    const step = (now: number) => {
      drawn.push(now);
      each?.(now);
      if (now - (drawn[0] ?? now) < ms) requestAnimationFrame(step);
      else resolve(drawn);
    };
    requestAnimationFrame(step);
  });
}

function never() {
  const media = [...document.querySelectorAll<HTMLMediaElement>("[data-file] video")];
  const state = media.map((one) => `${one.paused ? "paused" : "playing"} ${one.readyState}`);
  return `the set was never drawn: ${state.join(", ")}`;
}

function until(done: () => boolean, timeout = 60_000, why = never) {
  const start = performance.now();
  return new Promise<void>((resolve, reject) => {
    const check = () => {
      if (done()) resolve();
      else if (performance.now() - start > timeout) reject(new Error(why()));
      else setTimeout(check, 50);
    };
    check();
  });
}
