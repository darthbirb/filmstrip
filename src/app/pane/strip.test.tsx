import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../../dev/places";
import { type Invoke, theMock } from "../../dev/recording";
import type { FolderDetail } from "../../ipc/bindings/FolderDetail";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import { folderDetail, folderItems, itemDetail } from "../../ipc/commands";
import { libraryChanged } from "../library";
import { loadIndex } from "../navigation/index-store";
import type { Place } from "../place";
import { Pane } from "./Pane";
import { PaneDetailProvider } from "./pane-detail";
import { addToPane, getPaneItem, showFolderInPane, showInPane } from "./pane-store";

// The filmstrip under the pane: its steps, its ends, its ring and how it moves. DECISIONS.md "The pane".

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 6, title: "Cairo" },
  ],
};
const TRIPS: Place = { ...CAIRO, path: [{ id: 4, title: "Trips" }] };

let row: ItemRow;
let detail: ItemDetail;
let folder: FolderDetail;
let theirs: Invoke;
beforeAll(async () => {
  theirs = theMock();
  await loadIndex();
  row = (await folderItems(6))[0] as ItemRow;
  detail = (await itemDetail(row.id)) as ItemDetail;
  folder = (await folderDetail(6)) as FolderDetail;
});

type Emulating = { send: (method: string, params: object) => Promise<unknown> };
const motion = (value: "reduce" | "no-preference") =>
  (cdp() as Emulating).send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });

beforeEach(() => page.viewport(1000, 800));
afterEach(async () => {
  await motion("no-preference");
  showInPane(null);
  document.documentElement.style.fontSize = "";
  delete document.documentElement.dataset.theme;
});

let rows: ItemRow[] = [];
const fill = (count: number) => {
  rows = Array.from({ length: count }, (_, index) => ({
    ...row,
    id: index + 1,
    diskName: `frame-${index + 1}.jpg`,
  }));
};

/** The pane on this frame, or on the folder itself where `at` is none. */
async function renderStrip(count: number, at: number | null, width = 338) {
  fill(count);
  mockIPC(
    (cmd, payload) => {
      if (cmd === "folder_items") return rows;
      if (cmd === "folder_detail") return folder;
      if (cmd === "item_detail") {
        const { itemId: id } = payload as { itemId: number };
        return { ...detail, id, diskName: `frame-${id}.jpg` };
      }
      if (cmd === "items_detail") {
        const { itemIds } = payload as { itemIds: number[] };
        return itemIds.map((id) => ({ ...detail, id, diskName: `frame-${id}.jpg` }));
      }
      return cmd === "item_tags" ? [] : theirs(cmd, payload);
    },
    { shouldMockEvents: true },
  );
  if (at === null) showFolderInPane(6, 1);
  else showInPane(at, CAIRO);
  await render(
    <PaneDetailProvider>
      <main aria-label="Pane" style={{ width, height: 600 }}>
        <Pane />
      </main>
    </PaneDetailProvider>,
  );
  if (at === null) await expect.element(frame(1)).toBeVisible();
  else if (at <= count) await expect.element(frame(at)).toHaveAttribute("aria-selected", "true");
  else await expect.element(frame(1)).toBeInTheDocument();
}

const strip = () => page.getByRole("listbox", { name: "Filmstrip" }).element() as HTMLElement;
const frame = (at: number) => page.getByRole("option", { name: `frame-${at}.jpg`, exact: true });
const step = (name: "Previous" | "Next") => page.getByRole("button", { name, exact: true });
const box = (element: Element) => element.getBoundingClientRect();
/** How far a frame's middle is from the strip's. */
const off = (at: number) => {
  const [one, all] = [box(frame(at).element()), box(strip())];
  return Math.abs((one.left + one.right - all.left - all.right) / 2);
};
/** Every scroll the strip is asked for from now on, still carried out. */
function asked() {
  const element = strip();
  const scrollTo = element.scrollTo.bind(element);
  const seen: ScrollToOptions[] = [];
  element.scrollTo = (to?: ScrollToOptions | number) => {
    seen.push(to as ScrollToOptions);
    scrollTo(to as ScrollToOptions);
  };
  return { seen, how: () => seen.splice(0).map((one) => one.behavior) };
}
const drawnFrames = () =>
  [...strip().querySelectorAll("[role=option]")].map((one) =>
    Number(one.getAttribute("aria-posinset")),
  );

test("the steps stand either side of the strip, level with its frames, and are off at its ends", async () => {
  await renderStrip(20, 1);
  await expect.element(step("Previous")).toBeDisabled();
  await expect.element(step("Next")).toBeEnabled();
  for (const size of [16, 32]) {
    document.documentElement.style.fontSize = `${size}px`;
    await expect.poll(() => box(frame(1).element()).left).toBeGreaterThan(box(strip()).left + 3);
    const [previous, next] = [box(step("Previous").element()), box(step("Next").element())];
    const [track, first] = [box(strip()), box(frame(1).element())];
    expect(previous.right).toBeLessThan(track.left);
    expect(next.left).toBeGreaterThan(track.right);
    for (const one of [previous, next]) {
      expect(one.top).toBeCloseTo(first.top, 1);
      expect(one.height).toBeCloseTo(first.height, 1);
    }
  }
  showInPane(20, CAIRO);
  await expect.element(step("Next")).toBeDisabled();
  await expect.element(step("Previous")).toBeEnabled();
});

test("the strip has a scrollbar, whose room it keeps, and its ends fade over no frame at rest", async () => {
  await renderStrip(20, 1);
  const style = getComputedStyle(strip());
  expect([style.overflowX, style.overflowY]).toEqual(["scroll", "hidden"]);
  const bar = getComputedStyle(strip(), "::-webkit-scrollbar");
  expect([bar.display, bar.height]).not.toContain("none");
  expect(bar.height).toBe("10px");
  expect(style.maskImage).toMatch(
    /^linear-gradient\(90deg, rgba\(0, 0, 0, 0\), rgb\(0, 0, 0\) 9px/,
  );
  expect(box(frame(1).element()).left - box(strip()).left).toBeCloseTo(9, 1);
  showInPane(20, CAIRO);
  await expect.poll(() => box(strip()).right - box(frame(20).element()).right).toBeCloseTo(9, 0);
});

test("a frame is outlined and sits back, and the one in the pane has an orange ring clear of the edges", async () => {
  await renderStrip(20, 5);
  const face = (at: number) => frame(at).element().firstElementChild as HTMLElement;
  await userEvent.hover(step("Next"));
  await settled();
  const [shown, other] = [getComputedStyle(face(5)), getComputedStyle(face(6))];
  expect([box(face(6)).width, box(face(6)).height]).toEqual([74, 58]);
  expect([other.borderWidth, other.borderRadius, other.opacity]).toEqual(["2px", "7px", "0.55"]);
  expect(shown.opacity).toBe("1");
  expect(shown.boxShadow).toBe("rgb(255, 171, 94) 0px 0px 0px 3px");
  expect(box(face(5)).top - box(strip()).top).toBeGreaterThanOrEqual(3);
  await userEvent.hover(frame(6));
  await expect.poll(() => getComputedStyle(face(6)).opacity).toBe("1");
  expect(getComputedStyle(face(6)).boxShadow).not.toContain("3px");
  expect(getComputedStyle(frame(6).element()).transform).toBe("none");
});

test("after a click it glides to the frame, and for a key it is there at once", async () => {
  await renderStrip(60, 20);
  const { how } = asked();
  await step("Next").click();
  await expect.element(frame(21)).toHaveAttribute("aria-selected", "true");
  expect(how()).toEqual(["smooth"]);
  await expect.poll(() => off(21)).toBeLessThan(1);

  await frame(22).click();
  await expect.element(frame(22)).toHaveAttribute("aria-selected", "true");
  expect(how()).toEqual(["smooth"]);
  await expect.poll(() => off(22)).toBeLessThan(1);
  const eases = (at: number) =>
    getComputedStyle(frame(at).element().firstElementChild as Element).transitionDuration;
  expect(eases(22)).toBe("0.12s, 0.18s");
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(frame(23)).toHaveAttribute("aria-selected", "true");
  expect(how()).toEqual(["instant"]);
  expect(off(23)).toBeLessThan(1);
  expect(eases(23)).toBe("0.12s, 0.06s");
});

test("under reduced motion, and in another place, a click is there at once", async () => {
  await renderStrip(60, 20);
  await frame(21).click();
  await expect.poll(() => off(21)).toBeLessThan(1);
  showInPane(24, TRIPS);
  await expect.element(frame(24)).toHaveAttribute("aria-selected", "true");
  expect(off(24)).toBeLessThan(1);

  await motion("reduce");
  const { how } = asked();
  await step("Next").click();
  await expect.element(frame(25)).toHaveAttribute("aria-selected", "true");
  expect(how()).toEqual(["instant"]);
  expect(off(25)).toBeLessThan(1);
});

test("a glide to a frame far along starts a strip short of it, and draws only what is near either end", async () => {
  await renderStrip(40_000, 20);
  await frame(21).click();
  await expect.poll(() => off(21)).toBeLessThan(1);
  const { seen: scrolls } = asked();
  const seen = new Set<number>();
  const watch = new MutationObserver(() => {
    for (const at of drawnFrames()) seen.add(at);
  });
  watch.observe(strip(), { childList: true, subtree: true });
  showInPane(30_000, CAIRO);
  await expect.element(frame(30_000)).toHaveAttribute("aria-selected", "true");
  expect(scrolls.map((one) => one.behavior)).toEqual(["instant", "smooth"]);
  const [from, to] = scrolls.map((one) => one.left ?? 0) as [number, number];
  expect(to - from).toBeCloseTo(strip().clientWidth, 0);
  await expect.poll(() => off(30_000)).toBeLessThan(1);
  watch.disconnect();
  expect(seen.size).toBeLessThan(60);
  expect([...seen].filter((at) => at > 60 && at < 29_900)).toEqual([]);
});

/** Frames cover the strip from edge to edge, as they do wherever it is scrolled to. */
const covered = () => {
  const all = box(strip());
  const frames = [...strip().querySelectorAll("[role=option]")].map(box);
  const gap = 0.75 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  for (let x = all.left + gap; x < all.right - gap; x += gap) {
    if (!frames.some((one) => one.left - gap <= x && one.right + gap >= x)) return false;
  }
  return true;
};

for (const [what, at] of [
  ["a folder", null],
  ["a file that has left the place", 9_999],
] as const) {
  test(`with ${what} in the pane, a strip run along is never blank as its size or its files change`, async () => {
    await page.viewport(1000, 480);
    await renderStrip(2_000, at);
    strip().scrollTo({ left: 100_000, behavior: "instant" });
    await expect.poll(covered).toBe(true);
    const holder = strip().closest("main") as HTMLElement;
    for (const change of [
      () => page.viewport(1000, 900),
      () => document.documentElement.style.setProperty("font-size", "32px"),
      () => page.viewport(1000, 480),
      () => document.documentElement.style.setProperty("font-size", "16px"),
      () => page.viewport(1000, 240),
      () => page.viewport(1000, 900),
      () => holder.style.setProperty("width", "900px"),
      () => holder.style.setProperty("width", "300px"),
      () => holder.style.setProperty("display", "none"),
      () => holder.style.removeProperty("display"),
    ]) {
      await change();
      if (holder.checkVisibility())
        await expect.poll(covered, { message: String(change) }).toBe(true);
    }
    strip().scrollTo({ left: 100_000, behavior: "instant" });
    await expect.poll(covered).toBe(true);
    fill(40);
    libraryChanged();
    await expect.poll(() => frame(40).elements().length).toBe(1);
    await expect.poll(covered).toBe(true);
  });
}

const inPane = () => document.activeElement?.closest('[aria-label="Pane"]') != null;

test("a step pressed onto the strip's end leaves the focus where Left and Right still work", async () => {
  await renderStrip(3, 2);
  for (const [name, end, back] of [
    ["Next", 3, "{ArrowLeft}"],
    ["Previous", 1, "{ArrowRight}"],
  ] as const) {
    (step(name).element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(frame(end)).toHaveAttribute("aria-selected", "true");
    await expect.element(step(name)).toBeDisabled();
    await expect.element(frame(end)).toHaveFocus();
    await userEvent.keyboard(back);
    await expect.element(frame(2)).toHaveAttribute("aria-selected", "true");
  }
});

test("a step pressed short of the end keeps the focus on itself", async () => {
  await renderStrip(5, 2);
  (step("Next").element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(frame(3)).toHaveAttribute("aria-selected", "true");
  await expect.element(step("Next")).toHaveFocus();
});

test("Next pressed from several files keeps the focus in the pane", async () => {
  await renderStrip(5, 2);
  addToPane([4], CAIRO);
  await expect.element(page.getByRole("heading", { name: "2 Files" })).toBeInTheDocument();
  await expect.element(step("Next")).toBeEnabled();
  (step("Next").element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(getPaneItem).toBe(3);
  await expect.element(page.getByRole("heading", { name: "frame-3.jpg" })).toBeInTheDocument();
  await expect.poll(inPane).toBe(true);
});

for (const count of [1, 3]) {
  test(`Next pressed from a folder of ${count} keeps the focus in the pane`, async () => {
    await renderStrip(count, null);
    (step("Next").element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(getPaneItem).toBe(1);
    await expect.element(page.getByRole("heading", { name: "frame-1.jpg" })).toBeInTheDocument();
    await expect.poll(inPane).toBe(true);
    if (count === 1) return;
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(frame(2)).toHaveAttribute("aria-selected", "true");
  });
}

test("the wheel runs the strip, and it draws the frames it comes to", async () => {
  await renderStrip(200, 1);
  const wheel = (delta: object) =>
    strip().dispatchEvent(new WheelEvent("wheel", { bubbles: true, ...delta }));
  wheel({ deltaY: 700 });
  expect(strip().scrollLeft).toBe(700);
  await expect.poll(drawnFrames).toContain(12);
  wheel({ deltaY: -200 });
  expect(strip().scrollLeft).toBe(500);
});

test("the keyboard's ring lies inside the frame's outline, where the strip cannot cut it", async () => {
  await renderStrip(20, 5);
  await frame(5).click();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(frame(6)).toHaveFocus();
  const { outlineWidth, outlineOffset, isolation } = getComputedStyle(frame(6).element());
  expect([outlineWidth, outlineOffset, isolation]).toEqual(["3px", "-5px", "isolate"]);
});
