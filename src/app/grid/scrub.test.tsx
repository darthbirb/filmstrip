import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { withoutGlyphs } from "../../dev/words";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import { showInPane } from "../pane/pane-store";
import { setPlace } from "../place";
import { Grid } from "./Grid";

function video(id: number, frames: boolean, shape = { width: 1600, height: 900 }): ItemRow {
  return {
    id,
    uuid: `clip-${id}`,
    folderId: 1,
    diskName: `clip-${id}.mp4`,
    ext: "mp4",
    kind: "video",
    sizeBytes: 1,
    mtime: 0,
    ...shape,
    durationMs: 72_000,
    favorite: false,
    thumb: `thumbs\\clip-${id}.webp`,
    scrub: frames ? { path: `thumbs\\clip-${id}.frames.webp`, frames: 10 } : null,
  };
}

async function renderGrid(rows: ItemRow[]) {
  mockIPC((cmd) => (cmd === "folder_items" ? rows : undefined), { shouldMockEvents: true });
  await page.viewport(1000, 700);
  return render(
    <div style={{ width: 1000, height: 600 }}>
      <Grid mode="justified" />
    </div>,
  );
}

const strips = () => [...document.querySelectorAll<HTMLImageElement>("[data-scrub-frames]")];
const box = (locator: Locator) => locator.element().getBoundingClientRect();
const part = (name: string) => document.querySelector<HTMLElement>(`[data-scrub-${name}]`);
const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

/** Puts the pointer `at` the way across a tile, from 0 at its left edge to 1 at its right. */
async function across(tile: HTMLElement, at: number) {
  const box = tile.getBoundingClientRect();
  await userEvent.hover(tile, { position: { x: box.width * at, y: box.height / 2 } });
}

const internals = (
  window as unknown as { __TAURI_INTERNALS__: { convertFileSrc: (path: string) => string } }
).__TAURI_INTERNALS__;
const drawn = internals.convertFileSrc;

beforeEach(() => {
  setPlace({ kind: "folder", sourceId: 1, path: [{ id: 1, title: "Pictures" }] });
  showInPane(null);
  // Each path stays itself, so which strip a tile asked for can be read off its source.
  internals.convertFileSrc = (path) => `/assets/${encodeURIComponent(path)}`;
});

afterEach(() => {
  internals.convertFileSrc = drawn;
});

test("the pointer across a video's tile shows the frame and the time under it", async () => {
  const screen = await renderGrid([video(1, true)]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  expect(withoutGlyphs(tile.element().textContent)).toBe("1:12");

  await across(tile.element() as HTMLElement, 0.38);
  await expect.poll(() => strips().length).toBe(1);
  expect(strips()[0]?.style.getPropertyValue("object-view-box")).toBe("inset(0% 60% 0% 30%)");
  expect(strips()[0]?.src).toContain("clip-1.frames.webp");
  expect(tile.element().textContent).toBe("0:27, 1:12");

  await across(tile.element() as HTMLElement, 0.99);
  await expect
    .poll(() => strips()[0]?.style.getPropertyValue("object-view-box"))
    .toBe("inset(0% 0% 0% 90%)");
  expect(tile.element().textContent).toBe("1:11, 1:12");
});

test("leaving the tile puts the poster frame and the length back", async () => {
  const screen = await renderGrid([video(1, true), video(2, true)]);
  const first = screen.getByRole("button", { name: "clip-1.mp4" });
  const second = screen.getByRole("button", { name: "clip-2.mp4" });
  await expect.element(second).toBeVisible();
  await across(first.element() as HTMLElement, 0.5);
  await expect.poll(() => strips().length).toBe(1);

  await across(second.element() as HTMLElement, 0.5);
  await expect.poll(() => strips()[0]?.src).toContain("clip-2.frames.webp");
  expect(strips()).toHaveLength(1);
  expect(withoutGlyphs(first.element().textContent)).toBe("1:12");
});

test("a video without scrub frames says so, and keeps its length", async () => {
  const screen = await renderGrid([video(1, false)]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  await across(tile.element() as HTMLElement, 0.6);

  await expect.element(screen.getByText("No Preview")).toBeVisible();
  expect(strips()).toHaveLength(0);
  expect(withoutGlyphs(tile.element().textContent)).toBe("1:12No Preview");
  const [note, length] = [screen.getByText("No Preview"), screen.getByText(/1:12$/)].map(box);
  expect(note?.right).toBeLessThan(length?.left ?? 0);
  expect(note?.top).toBe(length?.top);
});

test("on the tile the pane shows, No Preview and the length stand clear of the eye", async () => {
  showInPane(1);
  const screen = await renderGrid([video(1, false)]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  await across(tile.element() as HTMLElement, 0.6);

  const eye = tile.element().querySelector("[data-icon=eye]")?.parentElement as HTMLElement;
  await expect
    .poll(() => box(screen.getByText("No Preview")).left)
    .toBeGreaterThan(eye.getBoundingClientRect().right);
});

test("frames are asked for by the tile under the pointer and no other", async () => {
  const rows = Array.from({ length: 2_000 }, (_, n) => video(n + 1, true));
  const screen = await renderGrid(rows);
  const tile = screen.getByRole("button", { name: "clip-3.mp4" });
  await expect.element(tile).toBeVisible();
  expect(strips()).toHaveLength(0);

  await across(tile.element() as HTMLElement, 0.2);
  await expect.poll(() => strips().length).toBe(1);
  expect(strips()[0]?.src).toContain("clip-3.frames.webp");
});

test("a line over the tile's length fills to the pointer, clear of the tile's edges", async () => {
  const screen = await renderGrid([video(1, true)]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  expect(part("track")).toBeNull();

  await across(tile.element() as HTMLElement, 0.38);
  await expect.poll(() => part("fill")).not.toBeNull();
  const edge = box(tile);
  // A position in an element is counted from inside its outline.
  const at = (edge.width * 0.38 + 2) / edge.width;
  const track = (part("track") as HTMLElement).getBoundingClientRect();
  const fill = (part("fill") as HTMLElement).getBoundingClientRect();
  expect(track.left - edge.left).toBeCloseTo(8, 0);
  expect(edge.right - track.right).toBeCloseTo(8, 0);
  expect(edge.bottom - track.bottom).toBeCloseTo(36, 0);
  expect(track.height).toBeCloseTo(4, 0);
  expect(track.bottom).toBeLessThan(box(screen.getByText(/0:27/).first()).top);
  expect(getComputedStyle(part("track") as HTMLElement).backgroundImage).toBe("none");
  expect(fill.width).toBeCloseTo(track.width * at, 0);
});

test("a video without scrub frames draws a dashed track with nothing filling it", async () => {
  const screen = await renderGrid([video(1, false)]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  await across(tile.element() as HTMLElement, 0.6);

  await expect.poll(() => part("track")).not.toBeNull();
  expect(getComputedStyle(part("track") as HTMLElement).backgroundImage).toContain("gradient");
  expect(part("fill")).toBeNull();
});

test("a tile too narrow for No Preview leaves it out and keeps the length", async () => {
  const screen = await renderGrid([video(1, false, { width: 700, height: 1600 })]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  expect(tile.element().getBoundingClientRect().width).toBeLessThan(10 * rem());
  await across(tile.element() as HTMLElement, 0.6);

  await expect.poll(() => part("track")).not.toBeNull();
  // Wrapped under the length's line, whose own height is all that shows.
  const line = box(screen.getByText(/1:12$/));
  expect(box(screen.getByText("No Preview")).top).toBeGreaterThanOrEqual(line.bottom);
  const row = screen.getByText(/1:12$/).element().parentElement as HTMLElement;
  expect(getComputedStyle(row).overflow).toBe("hidden");
  expect(row.getBoundingClientRect().height).toBeCloseTo(line.height, 0);
  expect(line.left).toBeGreaterThanOrEqual(row.getBoundingClientRect().left);
});

test("moving onto the selection box goes on scrubbing the tile", async () => {
  const screen = await renderGrid([video(1, true)]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  await across(tile.element() as HTMLElement, 0.5);
  await expect.poll(() => strips().length).toBe(1);

  await userEvent.hover(screen.getByRole("checkbox", { name: "Select clip-1.mp4" }));
  expect(strips()).toHaveLength(1);
  expect(withoutGlyphs(tile.element().textContent)).not.toBe("1:12");
});

test("moving onto the tile's menu stops scrubbing it", async () => {
  const screen = await renderGrid([video(1, true)]);
  const tile = screen.getByRole("button", { name: "clip-1.mp4" });
  await expect.element(tile).toBeVisible();
  await across(tile.element() as HTMLElement, 0.3);
  await userEvent.click(tile, { button: "right", position: { x: 40, y: 40 } });
  const row = screen.getByRole("menuitem").first();
  await expect.element(row).toBeVisible();

  await userEvent.hover(row);
  await expect.poll(() => strips().length).toBe(0);
});
