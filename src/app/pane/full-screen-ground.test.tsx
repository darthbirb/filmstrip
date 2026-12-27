import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { folderItems } from "../../ipc/commands";
import { contrast, type Rgb } from "../../lib/contrast";
import { App } from "../App";
import { loadIndex, resetIndex } from "../navigation/index-store";
import type { Place } from "../place";
import { updatePreferences } from "../preferences";
import { setFullScreen } from "./full-screen";
import { showFolderInPane, showInPane } from "./pane-store";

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
const THEMES = ["dark", "light", "black"];
const CLEAR = "rgba(0, 0, 0, 0)";
const BLACK = "rgb(0, 0, 0)";

beforeEach(async () => {
  await page.viewport(1200, 800);
  updatePreferences({ details: true });
  resetIndex();
  await loadIndex();
});

afterEach(() => {
  setFullScreen(false);
  showInPane(null);
  updatePreferences({ details: undefined });
  delete root.dataset.theme;
});

/** The nearest ground an element stands on, its own included. */
function ground(element: Element) {
  let at: Element | null = element;
  while (at && getComputedStyle(at).backgroundColor === CLEAR) at = at.parentElement;
  return at ? getComputedStyle(at).backgroundColor : CLEAR;
}

function token(name: string) {
  const probe = document.createElement("span");
  probe.className = name;
  document.body.append(probe);
  const { backgroundColor } = getComputedStyle(probe);
  probe.remove();
  return backgroundColor;
}

function rgb(colour: string): Rgb {
  const [red = 0, green = 0, blue = 0] = (colour.match(/\d+/g) ?? []).map(Number);
  return [red, green, blue];
}

async function pyramid() {
  const item = (await folderItems(6)).find((row) => row.diskName === "pyramid.jpg");
  if (!item) throw new Error("the mock has no pyramid.jpg");
  showInPane(item.id, CAIRO);
}

for (const [what, show, picture] of [
  ["a file", pyramid, "pyramid.jpg"],
  ["a folder", async () => showFolderInPane(6, 1), "Cover of Cairo"],
] as const) {
  test(`with ${what}, full screen's ground is black in every theme, and its bars are the theme's`, async () => {
    const screen = await render(<App />);
    await show();
    const pane = screen.getByRole("complementary", { name: "Pane" });
    await expect.element(pane.getByRole("img", { name: picture })).toBeVisible();
    const actions = pane.getByRole("toolbar", { name: "Actions" });
    const around = () => actions.element().previousElementSibling as Element;
    const bars = () => [
      pane.getByRole("region", { name: "Details" }).element(),
      actions.element(),
      pane.getByRole("listbox", { name: "Filmstrip" }).element(),
      pane.getByRole("button", { name: /Full Screen/ }).element().parentElement as Element,
    ];

    for (const theme of THEMES) {
      root.dataset.theme = theme;
      const panel = token("bg-panel");
      setFullScreen(false);
      await expect.poll(() => ground(around()), { message: `${theme}, docked` }).toBe(panel);
      setFullScreen(true);
      await expect.poll(() => ground(around()), { message: `${theme}, full` }).toBe(BLACK);
      expect(bars().map(ground), theme).toEqual(bars().map(() => panel));
    }
  });
}

test("what is written on full screen's ground reads on black in every theme", async () => {
  const screen = await render(<App />);
  showInPane(9999);
  setFullScreen(true);
  const words = screen.getByText("This File Has Gone");
  await expect.element(words).toBeVisible();
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    const element = words.element();
    expect(ground(element), theme).toBe(BLACK);
    const ink = getComputedStyle(element).color;
    expect(contrast(rgb(ink), [0, 0, 0]), theme).toBeGreaterThan(4.5);
  }
});
