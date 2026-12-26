import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { inTime } from "../../dev/in-time";
import { clip, photograph, serveFiles } from "../../dev/media";
import { failCommand } from "../../dev/mock";
import { recording } from "../../dev/recording";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import type { Progress } from "../../ipc/bindings/Progress";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { folderItems, itemDetail, listSources } from "../../ipc/commands";
import { getNews, setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { setFullScreen } from "./full-screen";
import { Pane, PaneHeader } from "./Pane";
import { PaneSet } from "./PaneSet";
import { PaneDetailProvider } from "./pane-detail";
import { showInPane } from "./pane-store";
import { focusPicture } from "./picture-focus";

// Against the dev mock, whose videos never decode: Cairo holds felucca.mp4 (6000 × 2000),
// pyramid.jpg (4000 × 3000) and sphinx.jpg (3000 × 4000). A picture fails once its bytes are these.
const BROKEN = "data:image/jpeg;base64,AAAA";

const IDLE: Progress = {
  phase: "idle",
  pending: 0,
  running: 0,
  failed: 0,
  completed: 1,
  copies: [],
  exports: [],
  moves: [],
  deletes: [],
  walks: 0,
  walkedSource: null,
  thumbed: [],
};

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

let undoServe = () => {};
let cairo: Record<string, ItemDetail> = {};

beforeEach(async () => {
  showInPane(null);
  setPlace(CAIRO);
  setFullScreen(false);
  setNews(null);
  updatePreferences({ details: undefined });
  cairo = {};
  for (const row of await folderItems(6)) {
    const item = await itemDetail(row.id);
    if (item) cairo[row.diskName] = item;
  }
  await page.viewport(1200, 800);
});

afterEach(() => {
  undoServe();
  undoServe = () => {};
  failCommand("open_item", null);
  resetIndex();
});

function named(name: string) {
  const item = cairo[name];
  if (!item) throw new Error(`the mock has no ${name} in Cairo`);
  return item;
}

function Harness({ width }: { width: number }) {
  return (
    <PaneDetailProvider>
      <aside
        aria-label="Pane"
        style={{ display: "flex", flexDirection: "column", width, height: 640 }}
      >
        <PaneHeader />
        <div style={{ flex: 1, minHeight: 0 }}>
          <Pane />
        </div>
      </aside>
    </PaneDetailProvider>
  );
}

const plate = () => document.querySelector<HTMLElement>("[data-plate='unshown']");
/** What the plate says, its glyph aside. */
const words = () =>
  [...(plate()?.children ?? [])]
    .filter((part) => !part.querySelector("[data-icon]"))
    .map((part) => part.textContent)
    .join(" ");
const opener = () => plate()?.querySelector("button") ?? null;
const box = (element: Element | null) => {
  if (!element) throw new Error("nothing is drawn there");
  return element.getBoundingClientRect();
};
const toggle = () => document.querySelector<HTMLElement>("[aria-controls='pane-details']");
const summary = () => toggle()?.lastElementChild?.textContent ?? "";

/** The pane on one file at a width, its detail as the index would give it with `over` laid on. */
async function showing(
  name: string,
  width: number,
  over: Partial<ItemDetail>,
  work: (calls: [string, unknown][]) => Promise<void>,
) {
  const item = named(name);
  await recording(
    async (calls) => {
      showInPane(item.id, CAIRO);
      const screen = await render(<Harness width={width} />);
      await expect.poll(plate).not.toBeNull();
      await document.fonts.load("600 12px Archivo");
      await document.fonts.load("700 12px Archivo");
      await document.fonts.ready;
      await work(calls);
      await screen.unmount();
    },
    (cmd, args) =>
      cmd === "item_detail" && (args as { itemId: number }).itemId === item.id
        ? { ...item, ...over }
        : undefined,
  );
}

test("a clip that cannot play says so across its still's foot, with its extension and the way out", () =>
  showing("felucca.mp4", 400, {}, async () => {
    expect(words()).toBe("Can’t Play Here .mp4 Open with Default App");
    expect(document.querySelector("aside video")).toBeNull();
    const extension = plate()?.querySelector(":scope > [data-piece='extension']") as HTMLElement;
    expect(getComputedStyle(extension).fontFamily).toMatch(/^"?Archivo/);
    expect(page.getByRole("toolbar", { name: "Playback" }).elements()).toHaveLength(0);
    expect(document.querySelector("figcaption")).toBeNull();

    const still = document.querySelector("aside figure img") as HTMLImageElement;
    expect(still.alt).toBe("felucca.mp4");
    const picture = box(still);
    const drawn = box(plate());
    // The clip's own shape, across the pane, and the plate a tile gap in from its edges.
    expect(picture.width).toBeCloseTo(384, 0);
    expect(picture.width / picture.height).toBeCloseTo(3, 1);
    expect(drawn.left - picture.left).toBeCloseTo(6, 0);
    expect(picture.right - drawn.right).toBeCloseTo(6, 0);
    expect(picture.bottom - drawn.bottom).toBeCloseTo(6, 0);
    expect(drawn.height).toBeCloseTo(32, 0);
    expect(summary()).toMatch(/^6000 × 2000/);
  }));

test("a picture that cannot be drawn says it cannot be shown, over its thumbnail, and does not zoom", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  await showing("pyramid.jpg", 400, { ext: "tiff" }, async () => {
    expect(words()).toBe("Can’t Show Here .tiff Open with Default App");
    const still = document.querySelector("aside figure img") as HTMLImageElement;
    expect(still.src).toMatch(/^data:image\/svg/);
    // Its thumbnail is 320 wide, and stands at the size the picture would have had.
    expect(box(still).width).toBeCloseTo(384, 0);
    expect(document.querySelector("[aria-label='Zoom']")).toBeNull();

    // The longest message and a long extension are whole, with the words, at the pane's own width.
    (document.querySelector("aside") as HTMLElement).style.width = "320px";
    await expect.poll(() => box(still).width).toBeCloseTo(304, 0);
    expect(words()).toBe("Can’t Show Here .tiff Open with Default App");
    expect(plate()?.scrollWidth).toBe(plate()?.clientWidth);
  });
});

test("a file never drawn past its own pixels keeps the message whole past its edges", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  await showing("pyramid.jpg", 400, { width: 48, height: 48 }, async () => {
    const still = box(document.querySelector("aside figure img"));
    expect(still.width).toBeCloseTo(48, 0);
    expect(words()).toBe("Can’t Show Here");
    const drawn = box(plate());
    expect((plate() as HTMLElement).scrollWidth).toBe((plate() as HTMLElement).clientWidth);
    expect(drawn.left + drawn.width / 2).toBeCloseTo(still.left + still.width / 2, 0);
  });
});

test("with no thumbnail the hatch stands in, in the file's shape or 4:3", async () => {
  for (const [over, shape] of [
    [{ thumb: null }, 3],
    [{ thumb: null, width: null, height: null }, 4 / 3],
  ] as const) {
    await showing("felucca.mp4", 400, over, async () => {
      const hatch = document.querySelector("aside figure .hatch");
      expect(document.querySelector("aside figure img")).toBeNull();
      expect(box(hatch).width).toBeCloseTo(384, 0);
      expect(box(hatch).width / box(hatch).height).toBeCloseTo(shape, 1);
      expect(words()).toContain("Can’t Play Here");
    });
    showInPane(null);
  }
});

test("as it narrows the words go to the glyph, then the extension to the header, never the message", async () => {
  const seen: string[] = [];
  for (const width of [400, 224, 150]) {
    await showing("felucca.mp4", width, {}, async () => {
      const button = opener() as HTMLElement;
      const glyph = button.querySelector("[data-icon='arrow-square-out']") !== null;
      const said = plate()?.querySelector("span")?.textContent;
      const extension =
        plate()?.querySelector(":scope > [data-piece='extension']")?.textContent ?? "none";
      const led = summary().startsWith(".mp4 · 6000 × 2000");
      seen.push(`${said}, ${extension}, ${glyph ? "glyph" : "words"}${led ? ", led" : ""}`);
      expect(button.getAttribute("aria-label")).toBe("Open with Default App");
      expect(button.title).toBe("Open with Default App");
      expect((plate() as HTMLElement).scrollWidth).toBe((plate() as HTMLElement).clientWidth);
    });
    showInPane(null);
  }
  expect(seen).toEqual([
    "Can’t Play Here, .mp4, words",
    "Can’t Play Here, .mp4, glyph",
    "Can’t Play Here, none, glyph, led",
  ]);
});

test("the header lets the extension go with the file it was said for", async () => {
  await showing("felucca.mp4", 150, {}, async () => {
    expect(summary()).toMatch(/^\.mp4 · /);
    showInPane(named("pyramid.jpg").id, CAIRO);
    await expect.poll(summary).toMatch(/^4000 × 3000/);
    showInPane(named("felucca.mp4").id, CAIRO);
    await expect.poll(summary).toMatch(/^\.mp4 · 6000 × 2000/);
  });
});

test("the button opens that very file, by the pointer and by Space, and is the picture's one tab stop", () =>
  showing("felucca.mp4", 400, {}, async (calls) => {
    const { id } = named("felucca.mp4");
    const opened = () => calls.filter(([cmd]) => cmd === "open_item").map(([, args]) => args);
    await userEvent.click(opener() as HTMLElement);
    expect(opened()).toEqual([{ itemId: id }]);

    toggle()?.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(opener());
    await userEvent.keyboard(" ");
    expect(opened()).toEqual([{ itemId: id }, { itemId: id }]);
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "Favourite" })).toHaveFocus();

    // On the picture itself there is nothing to play, so Space does nothing.
    focusPicture(id);
    expect(document.activeElement).toBe(document.querySelector("aside figure > div"));
    await userEvent.keyboard(" ");
    expect(opened()).toHaveLength(2);
  }));

test("a file nothing will open says so at the foot, as the bar's button does", () =>
  showing("felucca.mp4", 400, {}, async () => {
    failCommand("open_item", { kind: "permissionDenied" });
    await userEvent.click(opener() as HTMLElement);
    await expect
      .poll(getNews)
      .toEqual({ kind: "failed", line: "Could not open felucca.mp4. Windows refused access." });
  }));

test("a file in the Trash says it cannot be shown and has nothing to open", () =>
  showing("felucca.mp4", 400, { trashedAt: 1_750_000_000 }, async () => {
    expect(words()).toBe("Can’t Play Here .mp4");
    expect(opener()).toBeNull();
  }));

test("a step away and back says it again, and the file between them carries nothing over", () =>
  showing("felucca.mp4", 400, {}, async () => {
    showInPane(named("pyramid.jpg").id, CAIRO);
    const pyramid = page.getByRole("img", { name: "pyramid.jpg" });
    await expect.poll(() => pyramid.elements().length).toBe(1);
    await expect.poll(() => getComputedStyle(pyramid.element()).opacity).toBe("1");
    expect(plate()).toBeNull();
    showInPane(named("felucca.mp4").id, CAIRO);
    await expect.poll(words).toBe("Can’t Play Here .mp4 Open with Default App");
  }));

test("a file replaced on disk is tried again, and its failure goes", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  const over: Partial<ItemDetail> = {};
  await showing("pyramid.jpg", 400, over, async () => {
    (opener() as HTMLElement).focus();
    undoServe();
    undoServe = serveFiles({ "pyramid.jpg": await photograph(400, 300) });
    // Read again with the same bytes, as once its shape is known, it is not tried again.
    Object.assign(over, { width: 4001 });
    await emit("job-progress", IDLE);
    await expect.poll(summary).toMatch(/^4001 × 3000/);
    expect(plate()).not.toBeNull();

    Object.assign(over, { sizeBytes: 1_234_567, mtime: 1_760_000_000 });
    await emit("job-progress", IDLE);
    await expect.poll(plate).toBeNull();
    const picture = page.getByRole("img", { name: "pyramid.jpg" });
    await expect.poll(() => getComputedStyle(picture.element()).opacity).toBe("1");
    // The button went with the failure, and the focus stays in the pane.
    expect(document.activeElement).toBe(document.querySelector("aside figure > div"));
  });
});

test("a clip that fails as it plays keeps the focus in the pane", async ({ task }) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 400));
  undoServe = serveFiles({ "felucca.mp4": url });
  showInPane(named("felucca.mp4").id, CAIRO);
  await render(<Harness width={400} />);
  await expect.element(page.getByRole("toolbar", { name: "Playback" })).toBeVisible();
  const video = document.querySelector("aside video") as HTMLVideoElement;
  video.focus();
  video.dispatchEvent(new Event("error"));
  await expect.poll(plate).not.toBeNull();
  expect(page.getByRole("toolbar", { name: "Playback" }).elements()).toHaveLength(0);
  expect(document.activeElement).toBe(document.querySelector("aside figure > div"));
});

test("on a drive that is away a file says whose drive it is, and is tried again once it is back", async () => {
  await loadIndex();
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  const item = named("pyramid.jpg");
  const over = { sourceId: 3 };
  await recording(
    async () => {
      showInPane(item.id, CAIRO);
      await render(<Harness width={400} />);
      await expect.element(page.getByText("Archive is offline", { exact: true })).toBeVisible();
      expect(plate()).toBeNull();

      undoServe();
      undoServe = () => {};
      Object.assign(over, { sourceId: 1 });
      await emit("job-progress", IDLE);
      const picture = page.getByRole("img", { name: "pyramid.jpg" });
      await expect.poll(() => getComputedStyle(picture.element()).opacity).toBe("1");
      // Its still carries the same name, and stands only under the plate.
      expect(plate()).toBeNull();
    },
    (cmd) => (cmd === "item_detail" ? { ...item, ...over } : undefined),
  );
});

/** How many times the index has been read. */
const reads = (calls: [string, unknown][]) =>
  calls.filter(([cmd]) => cmd === "list_sources").length;

/** Once every read asked for has been answered, that nothing asks for another. */
async function settles(calls: [string, unknown][], count: number) {
  await expect.poll(() => reads(calls)).toBe(count);
  await loadIndex();
  await loadIndex();
  expect(reads(calls)).toBe(count + 2);
}

/** The mock's sources, with the drive Pictures is on as the test says it is now. */
async function drives() {
  const sources = await listSources();
  const drive = { there: true };
  const answer = (): SourceSummary[] =>
    sources.map((one) => (one.id === 1 ? { ...one, reachable: drive.there } : one));
  return { drive, answer };
}

test("a clip written over while it is shown is loaded afresh when its old load fails", async ({
  task,
}) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 400));
  undoServe = serveFiles({ "felucca.mp4": url });
  const item = named("felucca.mp4");
  let over: Partial<ItemDetail> = {};
  await recording(
    async () => {
      showInPane(item.id, CAIRO);
      await render(<Harness width={400} />);
      const playback = page.getByRole("toolbar", { name: "Playback" });
      await expect.element(playback).toBeVisible();
      const old = document.querySelector("aside video") as HTMLVideoElement;

      over = { width: 6001, sizeBytes: 1_234_567, mtime: 1_760_000_000 };
      await emit("job-progress", IDLE);
      await expect.poll(summary).toMatch(/^6001 × 2000/);
      expect(document.querySelector("aside video")).toBe(old);

      old.dispatchEvent(new Event("error"));
      await expect.poll(() => document.querySelector("aside video") === old).toBe(false);
      await expect.element(playback).toBeVisible();
      expect(plate()).toBeNull();

      // The new load is the file as it is now, so its own failure counts.
      document.querySelector("aside video")?.dispatchEvent(new Event("error"));
      await expect.poll(words).toContain("Can’t Play Here");
    },
    (cmd) => (cmd === "item_detail" ? { ...item, ...over } : undefined),
  );
});

test("a picture written over while it is shown is loaded afresh when its old load fails", async () => {
  const item = named("pyramid.jpg");
  let over: Partial<ItemDetail> = {};
  await recording(
    async () => {
      showInPane(item.id, CAIRO);
      await render(<Harness width={400} />);
      const picture = () => page.getByRole("img", { name: "pyramid.jpg" }).element();
      await expect.poll(() => getComputedStyle(picture()).opacity).toBe("1");
      const old = picture();
      over = { width: 4001, sizeBytes: 1_234_567, mtime: 1_760_000_000 };
      await emit("job-progress", IDLE);
      await expect.poll(summary).toMatch(/^4001 × 3000/);
      old.dispatchEvent(new Event("error"));
      await expect.poll(() => picture() === old).toBe(false);
      await expect.poll(() => getComputedStyle(picture()).opacity).toBe("1");
      expect(plate()).toBeNull();
    },
    (cmd) => (cmd === "item_detail" ? { ...item, ...over } : undefined),
  );
});

test("a clip asked for while its drive was away is loaded afresh once the drive is back", async ({
  task,
}) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 400));
  undoServe = serveFiles({ "felucca.mp4": url });
  const { drive, answer } = await drives();
  await recording(
    async (calls) => {
      drive.there = false;
      await loadIndex();
      showInPane(named("felucca.mp4").id, CAIRO);
      await render(<Harness width={400} />);
      const playback = page.getByRole("toolbar", { name: "Playback" });
      await expect.element(playback).toBeVisible();
      const old = document.querySelector("aside video") as HTMLVideoElement;

      drive.there = true;
      await loadIndex();
      old.dispatchEvent(new Event("error"));
      await expect.poll(() => document.querySelector("aside video") === old).toBe(false);
      await expect.element(playback).toBeVisible();
      expect(plate()).toBeNull();
      // Two reads are the test's own: a failure of the file as it was asks for nothing.
      expect(reads(calls)).toBe(2);

      // The fresh load's own failure is one the window cannot decode, on a drive that is there.
      document.querySelector("aside video")?.dispatchEvent(new Event("error"));
      await expect.poll(words).toBe("Can’t Play Here .mp4 Open with Default App");
      await settles(calls, 3);
      expect(plate()).not.toBeNull();
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("a drive unplugged since the index was read is noticed by the file that fails", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  const { drive, answer } = await drives();
  await recording(
    async (calls) => {
      await loadIndex();
      drive.there = false;
      showInPane(named("pyramid.jpg").id, CAIRO);
      await render(<Harness width={400} />);
      await expect.element(page.getByText("Pictures is offline", { exact: true })).toBeVisible();
      expect(plate()).toBeNull();
      expect(opener()).toBeNull();
      // One read is the test's own, and one the failure's.
      await settles(calls, 2);

      undoServe();
      undoServe = () => {};
      drive.there = true;
      await loadIndex();
      const picture = page.getByRole("img", { name: "pyramid.jpg" });
      await expect.poll(() => getComputedStyle(picture.element()).opacity).toBe("1");
      // Its still carries the same name, and stands only under the plate.
      expect(plate()).toBeNull();
      expect(reads(calls)).toBe(5);
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("a file on a drive that stays away asks once, and settles as offline", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  const { drive, answer } = await drives();
  drive.there = false;
  await loadIndex();
  await recording(
    async (calls) => {
      await loadIndex();
      showInPane(named("pyramid.jpg").id, CAIRO);
      await render(<Harness width={400} />);
      const offline = page.getByText("Pictures is offline", { exact: true });
      await expect.element(offline).toBeVisible();
      const said = offline.element();
      await settles(calls, 2);
      expect(offline.element()).toBe(said);
      expect(plate()).toBeNull();
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("a file the window cannot decode says so once its drive is back, though the index had it away", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  const { drive, answer } = await drives();
  await loadIndex();
  await recording(
    async (calls) => {
      drive.there = false;
      showInPane(named("pyramid.jpg").id, CAIRO);
      await render(<Harness width={400} />);
      const offline = page.getByText("Pictures is offline", { exact: true });
      await expect.element(offline).toBeVisible();
      expect(reads(calls)).toBe(1);

      // Plugged in again, which nothing has noticed when the next file is clicked.
      drive.there = true;
      showInPane(named("felucca.mp4").id, CAIRO);
      await expect.poll(words).toBe("Can’t Play Here .mp4 Open with Default App");
      expect(offline.elements()).toHaveLength(0);
      const said = plate();
      // Its failure finds the drive back, and the try after that asks once more.
      await settles(calls, 3);
      expect(plate()).toBe(said);
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("a file that can be shown is, on a drive the index still has away, and asks for nothing", async () => {
  const { drive, answer } = await drives();
  await recording(
    async (calls) => {
      drive.there = false;
      await loadIndex();
      drive.there = true;
      showInPane(named("pyramid.jpg").id, CAIRO);
      await render(<Harness width={400} />);
      const picture = page.getByRole("img", { name: "pyramid.jpg" });
      await expect.poll(() => getComputedStyle(picture.element()).opacity).toBe("1");
      await settles(calls, 1);
      expect(plate()).toBeNull();
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("a drive back and gone again before the file is tried afresh leaves it offline", async ({
  task,
}) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 400));
  undoServe = serveFiles({ "felucca.mp4": url });
  const { drive, answer } = await drives();
  await recording(
    async (calls) => {
      drive.there = false;
      await loadIndex();
      showInPane(named("felucca.mp4").id, CAIRO);
      await render(<Harness width={400} />);
      await expect.element(page.getByRole("toolbar", { name: "Playback" })).toBeVisible();
      const old = document.querySelector("aside video") as HTMLVideoElement;
      drive.there = true;
      await loadIndex();
      drive.there = false;
      old.dispatchEvent(new Event("error"));
      await expect.poll(() => document.querySelector("aside video") === old).toBe(false);
      document.querySelector("aside video")?.dispatchEvent(new Event("error"));
      await expect.element(page.getByText("Pictures is offline", { exact: true })).toBeVisible();
      await settles(calls, 3);
      expect(plate()).toBeNull();
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("a drive that goes while a file loads is offline, and the file is tried again once it is back", async ({
  task,
}) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 400));
  undoServe = serveFiles({ "felucca.mp4": url });
  const { drive, answer } = await drives();
  await recording(
    async (calls) => {
      await loadIndex();
      showInPane(named("felucca.mp4").id, CAIRO);
      await render(<Harness width={400} />);
      const playback = page.getByRole("toolbar", { name: "Playback" });
      await expect.element(playback).toBeVisible();
      drive.there = false;
      await loadIndex();
      document.querySelector("aside video")?.dispatchEvent(new Event("error"));
      await expect.element(page.getByText("Pictures is offline", { exact: true })).toBeVisible();
      await settles(calls, 3);

      drive.there = true;
      await loadIndex();
      await expect.element(playback).toBeVisible();
      expect(plate()).toBeNull();
      expect(reads(calls)).toBe(6);
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("a file that fails for good asks for the drives once, and settles", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  await loadIndex();
  await showing("pyramid.jpg", 400, {}, async (calls) => {
    const asked = () => calls.filter(([cmd]) => cmd === "list_sources").length;
    await expect.poll(asked).toBe(1);
    const settled = plate();
    // A whole read of the index later, with everything as it was, nothing has been asked or tried again.
    await loadIndex();
    await loadIndex();
    expect(asked()).toBe(3);
    expect(plate()).toBe(settled);
  });
});

test("full screen shows the same plate across the same picture", () =>
  showing("felucca.mp4", 400, {}, async () => {
    const button = opener();
    const aside = document.querySelector("aside") as HTMLElement;
    setFullScreen(true);
    aside.style.width = "1200px";
    await expect
      .poll(() => box(document.querySelector("aside figure img")).width)
      .toBeGreaterThan(1100);
    expect(words()).toBe("Can’t Play Here .mp4 Open with Default App");
    const picture = box(document.querySelector("aside figure img"));
    expect(picture.bottom - box(plate()).bottom).toBeCloseTo(6, 0);
    expect(picture.right - box(plate()).right).toBeCloseTo(6, 0);
    expect(opener()).toBe(button);
  }));

/** A set in a room this size, laid out as the pane does. */
function renderSet(items: ItemDetail[], width: number, height: number) {
  return render(
    <div style={{ display: "flex", width, height }}>
      <PaneSet items={items} />
    </div>,
  );
}

test("in a set the plate is the words alone, and the file is still the button that shows it", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN });
  await renderSet([named("sphinx.jpg"), named("felucca.mp4"), named("pyramid.jpg")], 900, 700);
  const said = (name: string) => {
    const file = page.getByRole("button", { name, exact: true }).element();
    const drawn = file.querySelector<HTMLElement>("[data-plate='unshown']");
    return drawn && getComputedStyle(drawn).visibility === "visible" ? drawn.textContent : null;
  };
  await expect.poll(() => said("felucca.mp4")).toBe("Can’t Play Here");
  await expect.poll(() => said("pyramid.jpg")).toBe("Can’t Show Here");
  expect(said("sphinx.jpg")).toBeNull();
  const felucca = page.getByRole("button", { name: "felucca.mp4", exact: true });
  await expect.element(felucca).toHaveAttribute("aria-description", "Can’t Play Here");
  expect(felucca.element().querySelector("button")).toBeNull();
  expect(page.getByRole("button", { name: "Unmute" }).elements()).toHaveLength(0);

  const picture = box(felucca.element());
  const drawn = box(felucca.element().querySelector("[data-plate='unshown']"));
  expect(drawn.left - picture.left).toBeCloseTo(6, 0);
  expect(picture.right - drawn.right).toBeCloseTo(6, 0);
  expect(picture.bottom - drawn.bottom).toBeCloseTo(6, 0);
});

test("in a set several failing on a drive that went say so on each, and share the asking", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN, "sphinx.jpg": BROKEN });
  await loadIndex();
  const { drive, answer } = await drives();
  drive.there = false;
  const names = ["sphinx.jpg", "felucca.mp4", "pyramid.jpg"];
  const file = (name: string) => page.getByRole("button", { name, exact: true });
  const first = Promise.withResolvers<void>();
  await recording(
    async (calls) => {
      const asked = () => calls.filter(([cmd]) => cmd === "list_sources").length;
      await renderSet(names.map(named), 900, 700);
      for (const name of names) {
        const description = () => file(name).element().getAttribute("aria-description");
        await expect.poll(description).toMatch(/^Can’t/);
      }
      expect(asked()).toBe(1);
      first.resolve();
      for (const name of names) {
        await expect.element(file(name)).toHaveAttribute("aria-description", "Pictures is offline");
        const drawn = file(name).element().querySelector("[data-plate='unshown']") as HTMLElement;
        expect(drawn.textContent).toBe("Pictures is offline");
        await expect.poll(() => getComputedStyle(drawn).visibility).toBe("visible");
      }
      // The two that failed during the first read shared one more.
      await expect.poll(asked).toBe(2);
      await loadIndex();
      expect(asked()).toBe(3);
    },
    (cmd) => (cmd === "list_sources" ? first.promise.then(answer) : undefined),
  );
});

test("in a set files that cannot be decoded say so once their drive is back, and settle", async () => {
  undoServe = serveFiles({ "pyramid.jpg": BROKEN, "sphinx.jpg": BROKEN });
  const { drive, answer } = await drives();
  const names = ["sphinx.jpg", "felucca.mp4", "pyramid.jpg"];
  await recording(
    async (calls) => {
      drive.there = false;
      await loadIndex();
      drive.there = true;
      const before = reads(calls);
      await renderSet(names.map(named), 900, 700);
      for (const name of names) {
        const file = page.getByRole("button", { name, exact: true });
        await expect.poll(() => file.element().getAttribute("aria-description")).toMatch(/^Can’t/);
      }
      // Each file fails twice, and no failure asks for more than one read.
      await loadIndex();
      await loadIndex();
      const asked = reads(calls);
      expect(asked - before - 2).toBeLessThanOrEqual(2 * names.length);
      await loadIndex();
      expect(reads(calls)).toBe(asked + 1);
    },
    (cmd) => (cmd === "list_sources" ? answer() : undefined),
  );
});

test("in a set a file written over while it is shown is loaded afresh when its old load fails", async ({
  task,
}) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 400));
  undoServe = serveFiles({ "felucca.mp4": url });
  const set = (over: Partial<ItemDetail>) => (
    <div style={{ display: "flex", width: 900, height: 700 }}>
      <PaneSet
        items={["felucca.mp4", "pyramid.jpg"].map((name) => ({ ...named(name), ...over }))}
      />
    </div>
  );
  const screen = await render(set({}));
  const shown = () => [
    document.querySelector("video") as HTMLElement,
    page.getByRole("button", { name: "pyramid.jpg", exact: true }).element().querySelector("img"),
  ];
  const old = shown();
  await screen.rerender(set({ sizeBytes: 1, mtime: 1_760_000_000 }));
  expect(shown()).toEqual(old);
  for (const element of old) element?.dispatchEvent(new Event("error"));
  await expect.poll(() => shown().some((element, at) => element === old[at])).toBe(false);
  expect(plate()).toBeNull();
  await expect.poll(() => (document.querySelector("video") as HTMLVideoElement).paused).toBe(false);
});

test("in a set a file too small for the words has no plate, and with no thumbnail its extension", async () => {
  const felucca = { ...named("felucca.mp4"), thumb: null };
  const screen = await renderSet([felucca, named("sphinx.jpg")], 400, 300);
  const file = page.getByRole("button", { name: "felucca.mp4", exact: true });
  await expect.poll(() => file.element().querySelector("[data-plate='unshown']")).not.toBeNull();
  const seen = () => {
    const drawn = file.element().querySelector("[data-plate='unshown']") as HTMLElement;
    return `${getComputedStyle(drawn).visibility}, ${file.getByText("MP4").elements().length}`;
  };
  await expect.poll(seen).toBe("visible, 0");
  await screen.unmount();
  await renderSet([felucca, named("sphinx.jpg")], 110, 300);
  await expect.poll(seen).toBe("hidden, 1");
});

test("in a set a clip replaced on disk is tried again, and plays", async ({ task }) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 400));
  const felucca = named("felucca.mp4");
  const others = [named("sphinx.jpg")];
  const set = (item: ItemDetail) => (
    <div style={{ display: "flex", width: 900, height: 700 }}>
      <PaneSet items={[item, ...others]} />
    </div>
  );
  const screen = await render(set(felucca));
  await expect.poll(plate).not.toBeNull();
  undoServe = serveFiles({ "felucca.mp4": url });
  await screen.rerender(set({ ...felucca, sizeBytes: 1, mtime: 1_760_000_000 }));
  await expect.poll(plate).toBeNull();
  const video = document.querySelector("video") as HTMLVideoElement;
  await expect.poll(() => video.paused).toBe(false);
});
