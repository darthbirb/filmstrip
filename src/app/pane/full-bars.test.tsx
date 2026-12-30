import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { colour } from "../../dev/ink";
import { settled } from "../../dev/places";
import { folderItems, undoLast } from "../../ipc/commands";
import { App } from "../App";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { closeSettings } from "../settings/settings-store";
import { showReport } from "../undo/report-store";
import { waitFor } from "./bars";
import { getFullScreen, setFullScreen } from "./full-screen";
import { openMovePicker } from "./move-picker";
import { showFolderInPane, showInPane } from "./pane-store";
import { startRename, stopRename } from "./rename";

// The bars over the picture in full screen. Against the dev mock: Cairo (6) holds felucca.mp4,
// pyramid.jpg (4000 × 3000) and sphinx.jpg (3000 × 4000). Only the app's own waits are faked, so
// each pause ends when a test says so, however slow the machine is.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

const root = document.documentElement;

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  closeSettings();
  openMovePicker(null);
  updatePreferences({ details: false, hidden: { nav: false, pane: false } });
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  await page.viewport(1280, 800);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  stopRename();
  setFullScreen(false);
  showInPane(null);
  root.style.fontSize = "";
});

const pane = () => page.getByRole("complementary", { name: "Pane" });
const area = () => pane().getByRole("group", { name: "Zoom" });
const bar = (name: string) => {
  const found = document.querySelector<HTMLElement>(`[data-bars="${name}"]`);
  if (!found) throw new Error(`no ${name} bar is drawn`);
  return found;
};
const button = (name: string | RegExp) =>
  document.querySelector<HTMLElement>(`[data-bars] button[aria-label="${name}"]`) as HTMLElement;

/** Whether the bars are where they can be pressed and read, or out of reach of both. */
const reachable = () => {
  const inert = ["top", "foot"].map((name) => bar(name).inert);
  if (inert[0] !== inert[1]) throw new Error("one bar is in and the other is not");
  return !inert[0];
};
const pause = () => vi.advanceTimersByTime(waitFor("--linger"));
const moveTo = (x: number, y: number) =>
  userEvent.hover(page.elementLocator(document.body), { position: { x, y } });
const middle = () => moveTo(window.innerWidth / 2, window.innerHeight / 2);

async function show(name = "pyramid.jpg") {
  const item = (await folderItems(6)).find((row) => row.diskName === name);
  if (!item) throw new Error(`the mock has no ${name} in Cairo`);
  showInPane(item.id, CAIRO);
  return item.id;
}

/** The app with a picture in the pane, then full screen by its key, the pointer away from the edges. */
async function entered(name = "pyramid.jpg") {
  await render(<App />);
  await show(name);
  await expect.element(area()).toBeVisible();
  await middle();
  await userEvent.keyboard("{F11}");
  await expect.element(area()).toHaveFocus();
  expect(getFullScreen()).toBe(true);
}

/** What is on top at points all over the window, as a click would find it. */
function onTopEverywhere() {
  const found = new Set<Element | null>();
  for (let x = 0.02; x < 1; x += 0.08) {
    for (let y = 0.02; y < 1; y += 0.08) {
      found.add(document.elementFromPoint(x * window.innerWidth, y * window.innerHeight));
    }
  }
  return found;
}

test("at rest there is only the picture, on black, at its full size in the window", async () => {
  await entered("sphinx.jpg");
  await settled();
  expect(reachable()).toBe(false);
  const picture = pane().getByRole("img", { name: "sphinx.jpg" }).element();
  const { top, height, left, right } = picture.getBoundingClientRect();
  expect([top, height]).toEqual([0, window.innerHeight]);
  expect(left).toBeCloseTo(window.innerWidth - right, 0);
  expect([...onTopEverywhere()].every((one) => one && area().element().contains(one))).toBe(true);
  const { boxShadow, borderRadius } = getComputedStyle(picture);
  expect([boxShadow, borderRadius]).toEqual(["none", "0px"]);
  for (const name of ["top", "foot"]) {
    const { bottom, top: from } = bar(name).getBoundingClientRect();
    expect(bottom <= 0 || from >= window.innerHeight, name).toBe(true);
  }
  await expect.element(page.getByRole("banner")).not.toBeInTheDocument();
});

test("the bars come over the picture near either edge, and go after a pause away from them", async () => {
  await entered();
  for (const y of [4, window.innerHeight - 4]) {
    await moveTo(640, y);
    expect(reachable(), `at ${y}`).toBe(true);
    // Never while the pointer is there.
    pause();
    pause();
    expect(reachable(), `still at ${y}`).toBe(true);
    await middle();
    expect(reachable(), "just left").toBe(true);
    pause();
    await expect.poll(reachable).toBe(false);
  }
});

test("the picture keeps its element, its size, its place and its zoom as the bars come and go", async () => {
  await entered();
  await settled();
  await userEvent.wheel(area(), { delta: { y: -100 } });
  const picture = pane().getByRole("img", { name: "pyramid.jpg" }).element() as HTMLImageElement;
  const box = () => JSON.stringify(picture.getBoundingClientRect());
  await expect.element(pane().getByRole("button", { name: /^Zoom to Fit/ })).toBeVisible();
  const before = box();

  let sized = -1;
  const sizes = new ResizeObserver(() => sized++);
  sizes.observe(area().element());
  let loads = 0;
  picture.addEventListener("load", () => loads++);
  // Only what the compositor moves alone: anything else would lay the picture out or draw it again.
  const eased = new Set<string>();
  const note = (event: TransitionEvent) => {
    if ((event.target as Element).matches("[data-bars]")) eased.add(event.propertyName);
  };
  document.addEventListener("transitionrun", note);
  try {
    await moveTo(640, 4);
    expect(reachable()).toBe(true);
    await settled();
    expect(box()).toBe(before);
    await middle();
    pause();
    await expect.poll(reachable).toBe(false);
    await settled();
    expect(box()).toBe(before);
  } finally {
    sizes.disconnect();
    document.removeEventListener("transitionrun", note);
  }
  expect(sized).toBeLessThan(1);
  expect(loads).toBe(0);
  expect([...eased].sort()).toEqual(["opacity", "translate"]);
  for (const name of ["top", "foot"]) {
    const { transitionDuration, transitionTimingFunction, willChange } = getComputedStyle(
      bar(name),
    );
    expect([transitionDuration, transitionTimingFunction, willChange]).toEqual([
      "0.18s",
      "cubic-bezier(0.23, 1, 0.32, 1)",
      "translate",
    ]);
  }
});

test("Tab reaches the bars from the picture, which stay while a button there has the keyboard", async () => {
  await entered();
  await userEvent.keyboard("{Tab}");
  expect(reachable()).toBe(true);
  expect(document.activeElement).toBe(button("Favourite"));
  pause();
  pause();
  expect(reachable()).toBe(true);
  // The bar slides in from past the window's edge, and nothing scrolls to meet it.
  await settled();
  expect(bar("foot").getBoundingClientRect().bottom).toBe(window.innerHeight);

  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.element(area()).toHaveFocus();
  pause();
  await expect.poll(reachable).toBe(false);
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(reachable()).toBe(true);
  expect(bar("top").contains(document.activeElement)).toBe(true);
});

test("the picture's ring comes and goes with the bars, with a dark line beside it", async () => {
  await entered();
  const ring = () => getComputedStyle(area().element(), "::after").boxShadow;
  expect(ring()).toBe("none");
  // Back on the picture by the keyboard.
  await userEvent.keyboard("{Tab}{Shift>}{Tab}{/Shift}");
  await expect.element(area()).toHaveFocus();
  expect(reachable()).toBe(true);
  // The light line stands against the dark one on a white picture; tokens.test.ts measures the two.
  expect(ring()).toContain(colour("focus-on-veil"));
  expect(ring()).toContain(colour("veil"));
  await middle();
  pause();
  await expect.poll(reachable).toBe(false);
  expect(ring()).toBe("none");
});

test("a bar that goes hands the focus a click left in it to the picture, never to the page", async () => {
  await entered();
  await moveTo(640, 795);
  await userEvent.click(button("Favourite"));
  await expect.poll(() => bar("foot").contains(document.activeElement)).toBe(true);
  await middle();
  pause();
  await expect.poll(reachable).toBe(false);
  await expect.element(area()).toHaveFocus();

  // A press on a bar's own ground takes the focus to the page.
  await moveTo(900, 20);
  await userEvent.click(document.body, { position: { x: 900, y: 20 } });
  expect(document.activeElement).toBe(document.body);
  await middle();
  pause();
  await expect.poll(reachable).toBe(false);
  await expect.element(area()).toHaveFocus();
});

test("the bars stay while a menu or the picker opened from them is up", async () => {
  await entered();
  await moveTo(640, 795);
  await userEvent.click(button("More"));
  await expect.element(page.getByRole("menu", { name: "More" })).toBeVisible();
  await middle();
  pause();
  pause();
  expect(reachable()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(getFullScreen()).toBe(true);
  pause();
  // The keyboard put the menu away, so its button has the keyboard now.
  expect(reachable()).toBe(true);

  await userEvent.click(pane().getByRole("button", { name: "Move to…" }));
  await expect.element(page.getByRole("dialog", { name: "Move to" })).toBeVisible();
  await middle();
  pause();
  pause();
  expect(reachable()).toBe(true);
});

test("the picture's own menu brings no bars", async () => {
  await entered();
  await area().click({ button: "right" });
  await expect.element(page.getByRole("menu")).toBeVisible();
  pause();
  expect(reachable()).toBe(false);
});

test("Rename brings the details with its field, and they stay while it is open", async () => {
  await entered();
  const id = await show();
  expect(bar("details").inert).toBe(true);
  startRename(id);
  const field = pane().getByRole("textbox", { name: "Rename pyramid.jpg" });
  await expect.element(field).toHaveFocus();
  pause();
  pause();
  expect(reachable()).toBe(true);
  expect(bar("details").inert).toBe(false);
  // Its field has the keys, F11's too.
  await userEvent.keyboard("{F11}");
  expect(getFullScreen()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(getFullScreen()).toBe(true);
  await userEvent.click(area(), { position: { x: 640, y: 400 } });
  pause();
  await expect.poll(reachable).toBe(false);
});

test("a drag that pans the picture past an edge brings nothing", async () => {
  await entered();
  await userEvent.wheel(area(), { delta: { y: -100 } });
  await userEvent.wheel(area(), { delta: { y: -100 } });
  const held: boolean[] = [];
  const note = (event: PointerEvent) => {
    if (event.buttons === 1 && event.clientY > 780) held.push(reachable());
  };
  window.addEventListener("pointermove", note);
  try {
    await userEvent.dragAndDrop(area(), area(), {
      sourcePosition: { x: 640, y: 400 },
      targetPosition: { x: 640, y: 795 },
    });
  } finally {
    window.removeEventListener("pointermove", note);
  }
  expect(held.length).toBeGreaterThan(0);
  expect(held).not.toContain(true);
  // Let go of there, the pointer is only near the edge.
  expect(reachable()).toBe(true);
});

test("F11 with the pointer resting at an edge shows the picture alone until it moves", async () => {
  await render(<App />);
  await show();
  await expect.element(area()).toBeVisible();
  await moveTo(640, 4);
  await userEvent.keyboard("{F11}");
  await expect.element(area()).toHaveFocus();
  await settled();
  expect(reachable()).toBe(false);
  await moveTo(641, 5);
  expect(reachable()).toBe(true);
});

test("entered by a click near an edge, the bars stay until the pointer has left them, and Exit is a click", async () => {
  await render(<App />);
  await show();
  await expect.element(area()).toBeVisible();
  const { x, y } = area().element().getBoundingClientRect();
  await moveTo(x + 20, y + 20);
  await userEvent.click(pane().getByRole("button", { name: "Full Screen" }));
  await expect.element(area()).toHaveFocus();
  await moveTo(1000, 20);
  expect(reachable()).toBe(true);
  await middle();
  pause();
  await expect.poll(reachable).toBe(false);

  await moveTo(1000, 4);
  await userEvent.click(pane().getByRole("button", { name: "Exit Full Screen" }));
  expect(getFullScreen()).toBe(false);
  await expect.element(pane().getByRole("button", { name: "Full Screen" })).toBeVisible();
});

test("Next steps from a bar and from a key, and the bars stand where they stood", async () => {
  await entered();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(pane().getByRole("img", { name: "sphinx.jpg" })).toBeVisible();
  expect(reachable()).toBe(false);
  await userEvent.keyboard("{Home}");
  await expect.element(pane().getByRole("heading", { name: "felucca.mp4" })).toBeInTheDocument();
  await moveTo(640, 795);
  await userEvent.click(button("Next"));
  await expect.element(pane().getByRole("img", { name: "pyramid.jpg" })).toBeVisible();
  expect(reachable()).toBe(true);
});

test("a folder's cover keeps clear of the bars' room, and full screen has its focus", async () => {
  await render(<App />);
  showFolderInPane(6, 1);
  const cover = pane().getByRole("img", { name: "Cover of Cairo" });
  await expect.element(cover).toBeVisible();
  await middle();
  await userEvent.keyboard("{F11}");
  await expect.poll(() => document.activeElement?.hasAttribute("data-stage")).toBe(true);
  await settled();
  const { top, bottom } = cover.element().getBoundingClientRect();
  expect(top).toBeGreaterThanOrEqual(bar("top").offsetHeight);
  expect(bottom).toBeLessThanOrEqual(window.innerHeight - bar("foot").offsetHeight);
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(reachable()).toBe(true);
});
