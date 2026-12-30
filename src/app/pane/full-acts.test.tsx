import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { inTime } from "../../dev/in-time";
import { clip, serveFiles } from "../../dev/media";
import { settled } from "../../dev/places";
import { recording } from "../../dev/recording";
import { folderItems, itemDetail, undoLast } from "../../ipc/commands";
import { App } from "../App";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { waitFor } from "./bars";
import { getFullScreen, setFullScreen } from "./full-screen";
import { openMovePicker } from "./move-picker";
import { addToPane, showFolderInPane, showInPane } from "./pane-store";
import { focusPicture, holdPicture } from "./picture-focus";

// What is done from full screen: where it opens, what it leaves, and who has the focus after.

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
beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  openMovePicker(null);
  updatePreferences({ details: false, hidden: { nav: false, pane: false } });
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  await page.viewport(1280, 800);
});

afterEach(() => {
  vi.useRealTimers();
  undoServe();
  undoServe = () => {};
  openMovePicker(null);
  setNews(null);
  setFullScreen(false);
  showInPane(null);
});

const pane = () => page.getByRole("complementary", { name: "Pane" });
const area = () => pane().getByRole("group", { name: "Zoom" });
const box = (element: Element) => element.getBoundingClientRect();
const bar = (name: string) => document.querySelector(`[data-bars="${name}"]`) as HTMLElement;
const moveTo = (x: number, y: number) =>
  userEvent.hover(page.elementLocator(document.body), { position: { x, y } });
const id = async (name: string) =>
  (await folderItems(6)).find((row) => row.diskName === name)?.id ?? -1;

async function entered(name = "pyramid.jpg") {
  await render(<App />);
  showInPane(await id(name), CAIRO);
  await expect.element(pane().getByRole("heading", { name })).toBeInTheDocument();
  await moveTo(640, 400);
  await userEvent.keyboard("{F11}");
  expect(getFullScreen()).toBe(true);
}

const motion = (value: "reduce" | "no-preference") =>
  cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });

const picker = () => page.getByRole("dialog", { name: "Move to" });

test("Move to… from the picture's menu opens its picker where the menu was", async () => {
  await entered();
  await area().click({ button: "right", position: { x: 700, y: 300 } });
  await userEvent.click(page.getByRole("menuitem", { name: "Move to…" }));
  await expect.element(picker()).toBeVisible();
  await settled();
  const { left, top } = box(picker().element());
  expect(Math.abs(left - 700)).toBeLessThan(12);
  expect(Math.abs(top - 300)).toBeLessThan(12);
  await userEvent.keyboard("{Escape}");
  await expect.element(picker()).not.toBeInTheDocument();
  await expect.element(area()).toHaveFocus();
  expect(getFullScreen()).toBe(true);
});

test("asked by the keyboard, that menu and its picker open in the picture's middle", async () => {
  await entered();
  await expect.element(area()).toHaveFocus();
  await settled();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await userEvent.click(page.getByRole("menuitem", { name: "Move to…" }));
  await expect.element(picker()).toBeVisible();
  await settled();
  const { left, top } = box(picker().element());
  expect(Math.abs(left - 640)).toBeLessThan(12);
  expect(top).toBeGreaterThan(20);
  expect(top).toBeLessThan(412);
});

test("Move to… on the bar opens its picker against the button", async () => {
  await entered();
  await moveTo(640, 795);
  const button = pane().getByRole("button", { name: "Move to…" });
  await settled();
  await userEvent.click(button);
  await expect.element(picker()).toBeVisible();
  await settled();
  const from = box(button.element());
  const { left, right, top, bottom } = box(picker().element());
  expect(left).toBeLessThan(from.right);
  expect(right).toBeGreaterThan(from.left);
  expect(Math.min(Math.abs(bottom - from.top), Math.abs(top - from.bottom))).toBeLessThan(12);
  expect(bottom).toBeLessThanOrEqual(800);
});

test("the last file of its place deleted leaves full screen, and the grid has the focus", async () => {
  await render(<App />);
  showInPane(await id("pyramid.jpg"), CAIRO);
  await expect.element(area()).toBeVisible();
  await userEvent.keyboard("{F11}");
  for (const next of ["sphinx.jpg", "felucca.mp4"]) {
    await userEvent.keyboard("{Delete}");
    await expect.element(pane().getByRole("heading", { name: next })).toBeInTheDocument();
    expect(getFullScreen()).toBe(true);
  }
  await userEvent.keyboard("{Delete}");
  await expect.poll(getFullScreen).toBe(false);
  await expect.element(page.getByText("Nothing Chosen Yet")).toBeVisible();
  await expect.poll(() => document.activeElement?.closest("main") != null).toBe(true);
});

test("full screen from a folded pane gives the focus back to what had it", async () => {
  await render(<App />);
  showInPane(await id("pyramid.jpg"), CAIRO);
  const tile = page.getByRole("button", { name: "sphinx.jpg" }).first();
  await expect.element(area()).toBeVisible();
  // The pane came out to show the file, and goes back.
  await userEvent.click(page.getByRole("button", { name: "Hide Pane" }));
  await expect.poll(() => area().element().closest("[inert]")).not.toBeNull();
  (tile.element() as HTMLElement).focus();
  setFullScreen(true);
  await expect.element(area()).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.activeElement).toBe(tile.element());
});

for (const [verb, then] of [
  ["Rename", "nav input"],
  ["New Subfolder", "nav input"],
  ["Delete", "main [data-question]"],
] as const) {
  test(`${verb} on a folder leaves full screen, where what it opens cannot be seen`, async () => {
    await render(<App />);
    showFolderInPane(6, 1);
    await expect.element(pane().getByRole("heading", { name: "Cairo" })).toBeInTheDocument();
    await moveTo(640, 400);
    setFullScreen(true);
    await moveTo(640, 795);
    await expect.poll(() => bar("foot").inert).toBe(false);
    await userEvent.click(pane().getByRole("button", { name: "More" }));
    await userEvent.click(page.getByRole("menuitem", { name: verb }));
    await expect.poll(getFullScreen).toBe(false);
    await expect.poll(() => document.activeElement?.closest(then)?.checkVisibility()).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.querySelector(then)).toBeNull();
  });
}

test("Ctrl+F leaves full screen for the search field", async () => {
  await entered();
  await userEvent.keyboard("{Control>}f{/Control}");
  expect(getFullScreen()).toBe(false);
  await expect.element(page.getByRole("combobox", { name: "Search" })).toHaveFocus();
});

test("a set in full screen has the focus, and its files keep their own buttons", async () => {
  await render(<App />);
  const [pyramid, sphinx] = [await id("pyramid.jpg"), await id("sphinx.jpg")];
  showInPane(pyramid, CAIRO);
  addToPane([sphinx], CAIRO);
  await expect.poll(() => pane().element().querySelectorAll("[data-file]").length).toBe(2);
  await moveTo(640, 400);
  await userEvent.keyboard("{F11}");
  await expect.poll(() => document.activeElement?.hasAttribute("data-file")).toBe(true);
  expect(bar("foot").inert).toBe(true);
  const [first] = pane().getByRole("button", { name: "Remove from Pane" }).elements();
  expect(first?.closest("[inert]")).toBeNull();
});

test("a file that cannot be shown keeps its words and its ring, and lifts them clear of the bar", async () => {
  await entered("felucca.mp4");
  const open = pane().getByRole("button", { name: "Open with Default App" }).first();
  const words = pane().getByText("Can’t Play Here").last();
  await expect.element(words).toBeVisible();
  await settled();
  expect(words.element().closest("[inert]")).toBeNull();
  const held = document.activeElement as Element;
  expect(held.contains(words.element())).toBe(true);
  expect(getComputedStyle(held, "::after").content).not.toBe("none");
  await expect.element(open).toBeInTheDocument();
  await moveTo(640, 795);
  await expect.poll(() => bar("foot").inert).toBe(false);
  await settled();
  expect(box(words.element()).bottom).toBeLessThanOrEqual(box(bar("foot")).top);
});

test("a file on a drive that is away says so clear of the bars", async () => {
  const pyramid = await id("pyramid.jpg");
  const item = await itemDetail(pyramid);
  undoServe = serveFiles({ "pyramid.jpg": "data:image/jpeg;base64,AAAA" });
  updatePreferences({ details: true });
  await recording(
    async () => {
      await render(<App />);
      showInPane(pyramid, CAIRO);
      const said = pane().getByText(/is offline/);
      await expect.element(said).toBeVisible();
      await moveTo(640, 400);
      setFullScreen(true);
      await moveTo(640, 795);
      await expect.poll(() => bar("foot").inert).toBe(false);
      await settled();
      expect(box(said.element()).top).toBeGreaterThanOrEqual(box(bar("details")).bottom);
      expect(box(said.element()).bottom).toBeLessThanOrEqual(box(bar("foot")).top);
      expect(said.element().closest("[inert]")).toBeNull();
    },
    (cmd) => (cmd === "item_detail" ? { ...item, sourceId: 3 } : undefined),
  );
});

test("a film plays on as the bars go, with its plate over the one at the foot", async ({
  task,
}) => {
  const url = await inTime(task, "the recorded test clip", clip(320, 180, 600));
  undoServe = serveFiles({ "felucca.mp4": url });
  await entered("felucca.mp4");
  const video = pane().element().querySelector("video") as HTMLVideoElement;
  await expect.poll(() => video.readyState).toBeGreaterThan(1);
  await expect.poll(() => bar("plate")?.inert).toBe(true);
  expect(video.controls).toBe(false);
  video.loop = true;
  video.muted = true;

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await moveTo(640, 795);
  await userEvent.click(pane().getByRole("button", { name: "Play" }));
  await expect.poll(() => video.paused).toBe(false);
  await settled();
  const plate = box(page.getByRole("toolbar", { name: "Playback" }).element());
  expect(plate.bottom).toBeCloseTo(box(bar("foot")).top - 16, 0);
  expect(plate.left).toBeCloseTo(1280 - plate.right, 0);
  const drawn = JSON.stringify(box(video));
  let halts = 0;
  video.addEventListener("pause", () => halts++);
  video.addEventListener("emptied", () => halts++);

  await moveTo(640, 400);
  vi.advanceTimersByTime(waitFor("--linger"));
  await expect.poll(() => bar("plate").inert).toBe(true);
  expect(bar("foot").inert).toBe(true);
  await settled();
  expect([video.paused, halts, JSON.stringify(box(video))]).toEqual([false, 0, drawn]);
  // The click left the focus on Play, which has gone out of reach.
  await expect.poll(() => document.activeElement).toBe(video);
  await userEvent.keyboard(" ");
  await expect.poll(() => video.paused).toBe(true);
});

test("Space plays and pauses a video entered or stepped to, and the arrows still step", async ({
  task,
}) => {
  const url = await inTime(task, "the recorded test clip", clip(160, 90, 600));
  undoServe = serveFiles({ "felucca.mp4": url });
  await entered("felucca.mp4");
  const video = () => pane().element().querySelector("video") as HTMLVideoElement;
  const answers = async () => {
    await expect.poll(() => video()?.readyState).toBeGreaterThan(1);
    video().loop = true;
    video().muted = true;
    await expect.poll(() => document.activeElement).toBe(video());
    await userEvent.keyboard(" ");
    await expect.poll(() => video().paused).toBe(false);
    await userEvent.keyboard(" ");
    await expect.poll(() => video().paused).toBe(true);
  };
  await answers();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(pane().getByRole("img", { name: "pyramid.jpg" })).toBeVisible();
  await expect.element(area()).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(pane().getByRole("heading", { name: "felucca.mp4" })).toBeInTheDocument();
  await answers();
  expect(bar("foot").inert).toBe(true);
});

test("the empty ground beside a set takes no focus in the docked pane, and Escape keeps the set", async () => {
  await render(<App />);
  showInPane(await id("pyramid.jpg"), CAIRO);
  addToPane([await id("sphinx.jpg")], CAIRO);
  await expect.poll(() => pane().element().querySelectorAll("[data-file]").length).toBe(2);
  await settled();
  const stage = pane().element().querySelector("[data-stage]") as HTMLElement;
  const { left, bottom } = box(stage);
  await userEvent.click(document.body, { position: { x: left + 2, y: bottom - 2 } });
  const ground = document.elementFromPoint(left + 2, bottom - 2);
  expect(stage.contains(ground) && !ground?.closest("[data-file]")).toBe(true);
  expect(stage.contains(document.activeElement)).toBe(false);
  await userEvent.keyboard("{Escape}");
  expect(pane().element().querySelectorAll("[data-file]").length).toBe(2);

  // Out of full screen the ground it had there takes no focus along.
  setFullScreen(true);
  await expect.poll(() => document.activeElement?.closest("[data-stage]") != null).toBe(true);
  stage.focus();
  setFullScreen(false);
  await expect.poll(() => stage.hasAttribute("tabindex")).toBe(false);
  expect(document.activeElement).not.toBe(stage);
});

test("the zoom's figure comes with a change of scale, and goes with the bars", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await entered();
  await userEvent.wheel(area(), { delta: { y: -100 } });
  await expect.poll(() => bar("zoom")?.inert).toBe(false);
  expect(bar("foot").inert).toBe(true);
  vi.advanceTimersByTime(waitFor("--linger"));
  await expect.poll(() => bar("zoom").inert).toBe(true);
  await moveTo(640, 795);
  await expect.poll(() => bar("zoom").inert).toBe(false);
  await settled();
  expect(box(bar("zoom")).bottom).toBeLessThanOrEqual(box(bar("foot")).top);
  await userEvent.click(pane().getByRole("button", { name: /^Zoom to Fit/ }));
  await expect.poll(() => bar("zoom")).toBeNull();
  await expect.element(area()).toHaveFocus();
});

test("the bars slide in, and under reduced motion are there at once", async () => {
  const moving = () =>
    ["top", "foot"].map((name) => getComputedStyle(bar(name)).transitionProperty);
  await entered();
  expect(moving()).toEqual(["translate", "translate"]);
  await motion("reduce");
  try {
    expect(moving()).toEqual(["none", "none"]);
    await moveTo(640, 795);
    await expect.poll(() => bar("foot").inert).toBe(false);
    expect(box(bar("foot")).bottom).toBe(800);
  } finally {
    await motion("no-preference");
  }
});

test("a picture that goes stops waiting for a focus it was asked to take", () => {
  const area = document.createElement("div");
  area.tabIndex = -1;
  area.style.visibility = "hidden";
  document.body.append(area);
  showInPane(7);
  const listened = vi.spyOn(document, "removeEventListener");
  try {
    focusPicture(7);
    const release = holdPicture(7, area);
    listened.mockClear();
    release();
    expect(listened).toHaveBeenCalledWith("transitionend", expect.any(Function));
    area.style.visibility = "";
    area.dispatchEvent(new TransitionEvent("transitionend", { bubbles: true }));
    expect(document.activeElement).not.toBe(area);
  } finally {
    listened.mockRestore();
    area.remove();
  }
});
