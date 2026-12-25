// Real media for tests that need the window to decode and play something: the mock draws only SVG.

/** A JPEG of this size, as an object URL. */
export async function photograph(width: number, height: number, hue = 30) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d canvas");
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, `hsl(${hue} 45% 55%)`);
  gradient.addColorStop(1, `hsl(${hue + 60} 45% 25%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9),
  );
  if (!blob) throw new Error("the canvas made no JPEG");
  return URL.createObjectURL(blob);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const STALL = 300;
const TRIES = 3;

let encoder: Promise<unknown> | undefined;

/**
 * A WebM clip of this size, at least this long, recorded from a canvas as it changes colour.
 * DECISIONS.md "Several files in the pane".
 */
export async function clip(width: number, height: number, ms: number) {
  // The page's first recording loses frames while the encoder starts, so one is thrown away.
  encoder ??= record(320, 180, 1).catch((error: unknown) => {
    encoder = undefined;
    throw error;
  });
  await encoder;
  for (let attempt = 1; ; attempt += 1) {
    const { blob, pushed } = await record(width, height, Math.ceil(ms / 37));
    const times = await frameTimes(blob);
    if (times.length === 0) throw new Error("the recorded clip has no frame that can be read");
    const stall = longestWait(times, pushed);
    if (stall < STALL) return URL.createObjectURL(blob);
    const stalled = `the recording stalled for ${Math.round(stall)}ms`;
    if (attempt === TRIES) throw new Error(`${stalled}, ${TRIES} tries running`);
    console.warn(`${stalled}: recording it again`);
  }
}

// `pushed` spans the pushes, so frames the encoder left out at either end count as a wait too.
function longestWait(times: number[], pushed: number) {
  const first = times[0] ?? 0;
  const gaps = times.slice(1).map((at, index) => at - (times[index] ?? at));
  return Math.max(pushed - ((times.at(-1) ?? first) - first), ...gaps);
}

/** The times of a recorded WebM's frames, in ms, as the file stamps them. */
export async function frameTimes(webm: Blob) {
  const bytes = new Uint8Array(await webm.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let at = 0;
  // An EBML number is as long as its first byte's leading zeros say; an id keeps that marker.
  const number = (marked: boolean) => {
    const first = bytes[at] ?? 0;
    const length = Math.clz32(first) - 23;
    let value = marked ? first : first & (0xff >> length);
    for (let i = 1; i < length; i += 1) value = value * 256 + (bytes[at + i] ?? 0);
    at += length;
    return value;
  };
  const times: number[] = [];
  let cluster = 0;
  while (at < bytes.length) {
    const id = number(true);
    const size = number(false);
    // Segment, Cluster and BlockGroup hold what follows; the first two give no size as recorded.
    if (id === 0x18538067 || id === 0x1f43b675 || id === 0xa0) continue;
    if (id === 0xe7) {
      cluster = 0;
      for (let i = 0; i < size; i += 1) cluster = cluster * 256 + (bytes[at + i] ?? 0);
    }
    // A Block or SimpleBlock: a one-byte track, then its time from the cluster's.
    if (id === 0xa1 || id === 0xa3) times.push(cluster + view.getInt16(at + 1));
    at += size;
  }
  return times;
}

// Counted in frames, not by the clock: a late timer makes the clip longer, never shorter of frames.
async function record(width: number, height: number, frames: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d canvas");
  // Frames are pushed by hand until the encoder has written some: on a loaded machine it can fall
  // so far behind that a clip stopped on time holds no frame and will not open.
  const stream = canvas.captureStream(0);
  const [track] = stream.getVideoTracks() as CanvasCaptureMediaStreamTrack[];
  if (!track) throw new Error("the canvas gave no video track");
  let recorder: MediaRecorder | undefined;
  try {
    recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const running = recorder;
    const stopped = new Promise((resolve) => {
      running.onstop = resolve;
    });
    const written = () => chunks.reduce((sum, chunk) => sum + chunk.size, 0);
    recorder.start(100);
    const start = performance.now();
    let last = start;
    for (let count = 0; count < frames || written() < 1000; count += 1) {
      last = performance.now();
      if (written() < 1000 && last - start > 30_000) {
        throw new Error("the encoder wrote no frame in 30 seconds");
      }
      context.fillStyle = `hsl(${((last - start) / 4) % 360} 50% 45%)`;
      context.fillRect(0, 0, width, height);
      track.requestFrame();
      // Frames drop if a gap is under the 33.3ms a window at 30 a second takes, and stamps sit off
      // their pushes. The steady wait is two timers, as one past 36ms can land on Windows' 15.6ms
      // tick; the first gap can spare that. DECISIONS.md "Several files in the pane".
      if (count === 0) await wait(37);
      await wait(30);
      await wait(7);
    }
    recorder.stop();
    await stopped;
    return { blob: new Blob(chunks, { type: "video/webm" }), pushed: last - start };
  } finally {
    recorder?.stop();
    track.stop();
  }
}

type Internals = { __TAURI_INTERNALS__: { convertFileSrc: (path: string) => string } };

/**
 * Serves these files' paths, by the name they end in, from the URLs given, and every other path as
 * the mock does. Returns the way back.
 */
export function serveFiles(urls: Record<string, string>) {
  const internals = (window as unknown as Internals).__TAURI_INTERNALS__;
  const mock = internals.convertFileSrc;
  internals.convertFileSrc = (path: string) => {
    const name = Object.keys(urls).find((one) => path.endsWith(`\\${one}`));
    return name ? (urls[name] as string) : mock(path);
  };
  return () => {
    internals.convertFileSrc = mock;
  };
}
