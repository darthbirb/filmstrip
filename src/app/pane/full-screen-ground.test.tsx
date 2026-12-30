import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { recording } from "../../dev/recording";
import { folderItems, itemDetail, listSources } from "../../ipc/commands";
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

async function inCairo() {
  const item = (await folderItems(6)).find((row) => row.diskName === "pyramid.jpg");
  if (!item) throw new Error("the mock has no pyramid.jpg");
  return item;
}

const pyramid = async () => showInPane((await inCairo()).id, CAIRO);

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
    const around = () => pane.element().querySelector("[data-stage]") as Element;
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

const GONE = "C:\\Pictures\\Trips\\IMG_4821.jpg";

async function archive() {
  const source = (await listSources()).find((one) => one.title === "Archive");
  if (!source) throw new Error("the mock has no Archive");
  showFolderInPane(source.rootFolderId, source.id);
}

type Written = {
  what: string;
  show: () => Promise<void>;
  /** Answers a command in place of the mock. */
  answer?: (cmd: string, bare: unknown) => unknown;
  words: unknown[];
  glyphs: number;
};

const WRITTEN: Written[] = [
  {
    what: "a file that has gone, and where it was,",
    show: async () => showInPane(9999),
    answer: (cmd) => (cmd === "item_path" ? GONE : undefined),
    words: ["This File Has Gone", GONE],
    glyphs: 1,
  },
  {
    what: "a folder whose drive is away, and what it held,",
    show: archive,
    words: ["Archive is offline", expect.stringMatching(/when last indexed\.$/)],
    glyphs: 1,
  },
  {
    what: "a file with only its extension to draw",
    show: pyramid,
    answer: (cmd, bare) => (cmd === "item_detail" ? bare : undefined),
    words: ["PSD"],
    glyphs: 0,
  },
];

/** What is drawn straight on the ground: every element there with words of its own, and the glyphs. */
function onTheGround() {
  const all = [...document.querySelectorAll(".bg-stage *:not(.sr-only)")].filter(
    (element) =>
      [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent,
      ) && ground(element) === BLACK,
  );
  const isGlyph = (element: Element) => element.classList.contains("glyph");
  return { words: all.filter((element) => !isGlyph(element)), glyphs: all.filter(isGlyph) };
}

const inks = (elements: Element[]) => elements.map((element) => getComputedStyle(element).color);

for (const { what, show, answer, words, glyphs } of WRITTEN) {
  test(`${what} reads on full screen's black, in the same inks in every theme`, async () => {
    const bare = { ...(await itemDetail((await inCairo()).id)), kind: "other", ext: "psd" };
    await recording(
      async () => {
        await render(<App />);
        await show();
        setFullScreen(true);
        await expect
          .poll(() => onTheGround().words.map((element) => element.textContent))
          .toEqual(words);
        const drawn = onTheGround();
        expect(drawn.glyphs).toHaveLength(glyphs);

        const dark = [inks(drawn.words), inks(drawn.glyphs)];
        for (const theme of THEMES) {
          root.dataset.theme = theme;
          for (const ink of inks(drawn.words))
            expect(contrast(rgb(ink), [0, 0, 0]), theme).toBeGreaterThanOrEqual(4.5);
          for (const ink of inks(drawn.glyphs))
            expect(contrast(rgb(ink), [0, 0, 0]), theme).toBeGreaterThanOrEqual(3);
          expect([inks(drawn.words), inks(drawn.glyphs)], theme).toEqual(dark);
        }
      },
      (cmd) => answer?.(cmd, bare),
    );
  });
}
