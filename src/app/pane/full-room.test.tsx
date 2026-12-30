import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { faint } from "../../dev/ink";
import { clip, serveFiles } from "../../dev/media";
import { settled } from "../../dev/places";
import { recording } from "../../dev/recording";
import { broken, cutOff, overlapping, past, slides, touching } from "../../dev/room";
import type { EffectiveTag } from "../../ipc/bindings/EffectiveTag";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { folderItems, itemDetail, itemTags } from "../../ipc/commands";
import { App } from "../App";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { setFullScreen } from "./full-screen";
import { addToPane, showFolderInPane, showInPane } from "./pane-store";

// Full screen with its bars in, in windows of every size and holding what is widest.
// DECISIONS.md "Full screen".

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};
const NAME = `${"a name that goes on ".repeat(5).trim()}.mp4`;
const WINDOWS = [
  [1280, 800, 16],
  [960, 600, 16],
  [640, 480, 16],
  [960, 540, 24],
  [1280, 800, 32],
  [960, 600, 32],
  [640, 480, 32],
] as const;

const root = document.documentElement;
let film = "";
const named: Record<string, ItemDetail> = {};
let tags: EffectiveTag[] = [];
beforeAll(async () => {
  film = await clip(160, 90, 300);
  for (const row of await folderItems(6)) {
    named[row.diskName] = (await itemDetail(row.id)) as ItemDetail;
  }
  const [first] = await itemTags(named["felucca.mp4"]?.id ?? -1);
  tags = Array.from({ length: 24 }, (_, index) => ({
    ...(first as EffectiveTag),
    tagId: 900 + index,
    value: index === 0 ? NAME : `tag number ${index}`,
  }));
});

let undoServe = () => {};
beforeEach(async () => {
  setNews(null);
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  undoServe = serveFiles({ "felucca.mp4": film });
});
afterEach(() => {
  undoServe();
  setNews(null);
  setFullScreen(false);
  showInPane(null);
  root.style.fontSize = "";
  delete root.dataset.theme;
  updatePreferences({ details: undefined, hidden: undefined });
});

const box = (element: Element) => element.getBoundingClientRect();
const pane = () => page.getByRole("complementary", { name: "Pane" }).element();
const bar = (name: string) => document.querySelector(`[data-bars="${name}"]`) as HTMLElement;
const id = (name: string) => (named[name] as ItemDetail).id;

/** Full screen in a window of this size with its bars in, while `look` looks at it. */
async function filled(
  [width, height, size]: readonly [number, number, number],
  show: () => void,
  look: () => Promise<void>,
  { details = false, item = {} }: { details?: boolean; item?: Partial<ItemDetail> } = {},
) {
  await page.viewport(width, height);
  await recording(
    async () => {
      updatePreferences({ details, hidden: { nav: true, pane: false } });
      await render(<App />);
      show();
      await expect.element(page.getByRole("button", { name: "Full Screen" })).toBeInTheDocument();
      // After the preferences, which set the root's size themselves.
      root.style.fontSize = `${size}px`;
      setFullScreen(true);
      for (const y of [height / 2, 3]) {
        await userEvent.hover(document.body, { position: { x: width / 2, y } });
      }
      await expect.poll(() => bar("top").inert).toBe(false);
      await settled();
      await look();
    },
    (cmd, args) => {
      if (cmd === "item_tags") return tags;
      const asked = (args as { itemId?: number } | undefined)?.itemId;
      if (cmd !== "item_detail" || asked !== id("felucca.mp4")) return undefined;
      return { ...named["felucca.mp4"], ...item };
    },
  );
}

/** But for the copies out of sight that rows are measured by. */
const slide = (within: Element) => slides(within).filter((one) => !one.includes(" invisible "));

/** What is wrong with how the bars, and all that stands with them, are laid out. */
function faults() {
  const all = pane();
  const within = [bar("top"), bar("details"), bar("foot")].filter(Boolean);
  return {
    past: past(all),
    overlapping: within.flatMap(overlapping),
    slides: slide(all),
    cutOff: cutOff(all),
    // A file's own name in the details may break anywhere, as it does beside the grid.
    broken: [bar("top"), bar("foot")].flatMap(broken),
    touching: within.flatMap((one) => touching(one)),
    faint: within.flatMap(faint),
  };
}
const NONE = {
  past: [],
  overlapping: [],
  slides: [],
  cutOff: [],
  broken: [],
  touching: [],
  faint: [],
};

/** One bar over another: each keeps to its own part of the window. */
function clash(...others: string[]) {
  const at = ["top", "details", "plate", ...others, "foot"]
    .map(bar)
    .filter((one) => one && box(one).height);
  return at.slice(1).flatMap((one, index) => {
    const over = box(at[index] as Element).bottom - box(one).top;
    return over > 0.5 ? [`${at[index]?.dataset.bars} over ${one.dataset.bars} by ${over}`] : [];
  });
}

for (const at of WINDOWS) {
  const [width, height, size] = at;
  const where = `${width} by ${height} at ${size / 0.16}%`;

  test(`in ${where} a film's bars and its plate have room, whatever they hold`, async () => {
    const item = {
      diskName: NAME,
      width: 1080,
      height: 1920,
      durationMs: 45_296_000,
      sizeBytes: 999_900_000,
    };
    const show = () => showInPane(id("felucca.mp4"), CAIRO);
    await filled(
      at,
      show,
      async () => {
        const plate = page.getByRole("toolbar", { name: "Playback" });
        await expect.element(plate).toBeVisible();
        expect(faults()).toEqual(NONE);
        expect(clash()).toEqual([]);
        const { left, right, width: wide } = box(plate.element());
        expect(left).toBeCloseTo(width - right, 0);
        expect(wide).toBeLessThanOrEqual(40 * size + 0.5);
        const drawn = box(pane().querySelector("video") as Element);
        expect(drawn.top + drawn.bottom).toBeCloseTo(height, 0);
        expect(drawn.height).toBeLessThanOrEqual(height);
      },
      { item },
    );
  });

  test(`in ${where} the details open over a film keep clear of its plate, and scroll`, async () => {
    const item = { diskName: NAME };
    await filled(
      at,
      () => showInPane(id("felucca.mp4"), CAIRO),
      async () => {
        const { past: _, ...rest } = faults();
        const { past: none, ...clean } = NONE;
        expect(rest).toEqual(clean);
        expect(past(bar("details"))).toEqual(none);
        await expect.element(page.getByRole("toolbar", { name: "Playback" })).toBeVisible();
        expect(clash()).toEqual([]);
        const details = page.getByRole("region", { name: "Details" }).element();
        expect(box(details).height).toBeGreaterThan(2 * size);
      },
      { details: true, item },
    );
  });

  test(`in ${where} what stands over a picture is clear of its open details`, async () => {
    await filled(
      at,
      () => showInPane(id("pyramid.jpg"), CAIRO),
      async () => {
        const area = page.getByRole("group", { name: "Zoom" });
        await expect.element(area).toHaveFocus();
        await userEvent.keyboard("+");
        await expect.poll(() => bar("zoom")).not.toBeNull();
        setNews({ kind: "failed", line: "Could not copy pyramid.jpg." });
        await expect.poll(() => pane().querySelector("[data-messages]")).not.toBeNull();
        await settled();
        expect(clash("zoom")).toEqual([]);
        const said = box(pane().querySelector("[data-messages]") as Element);
        expect(said.top).toBeGreaterThanOrEqual(box(bar("top")).bottom - 0.5);
        const zoom = box(bar("zoom"));
        expect(said.bottom <= zoom.top + 0.5 || said.left >= zoom.right - 0.5).toBe(true);
      },
      { details: true },
    );
  });

  for (const shape of [
    { width: 1920, height: 1080 },
    { width: 1080, height: 1920 },
  ]) {
    test(`in ${where} the words of a file ${shape.width} wide that cannot be shown are clear of its open details`, async () => {
      undoServe();
      undoServe = () => {};
      await filled(
        at,
        () => showInPane(id("felucca.mp4"), CAIRO),
        async () => {
          await expect.poll(() => pane().querySelector('[data-plate="unshown"]')).not.toBeNull();
          await settled();
          const words = box(pane().querySelector('[data-plate="unshown"]') as Element);
          expect(words.top).toBeGreaterThanOrEqual(box(bar("details")).bottom - 0.5);
          expect(words.bottom).toBeLessThanOrEqual(box(bar("foot")).top + 0.5);
        },
        { details: true, item: shape },
      );
    });
  }

  for (const [what, name] of [
    ["wide", "pyramid.jpg"],
    ["tall", "sphinx.jpg"],
  ] as const) {
    test(`in ${where} a ${what} picture fills the window whole under its bars`, async () => {
      await filled(
        at,
        () => showInPane(id(name), CAIRO),
        async () => {
          const picture = page.getByRole("img", { name }).last();
          await expect.element(picture).toBeVisible();
          await settled();
          const drawn = box(picture.element());
          expect(Math.min(width - drawn.width, height - drawn.height)).toBeCloseTo(0, 0);
          expect(faults()).toEqual(NONE);
        },
      );
    });
  }

  test(`in ${where} a folder, and several files, keep clear of the bars`, async () => {
    await filled(
      at,
      () => showFolderInPane(6, 1),
      async () => {
        expect(faults()).toEqual(NONE);
        const cover = box(page.getByRole("img", { name: "Cover of Cairo" }).element());
        expect(cover.top).toBeGreaterThanOrEqual(box(bar("top")).bottom - 0.5);
        expect(cover.bottom).toBeLessThanOrEqual(box(bar("foot")).top + 0.5);

        showInPane(id("pyramid.jpg"), CAIRO);
        addToPane([id("sphinx.jpg"), id("felucca.mp4")], CAIRO);
        await expect.element(page.getByRole("heading", { name: "3 Files" })).toBeInTheDocument();
        await expect.poll(() => pane().querySelectorAll("[data-file]").length).toBe(3);
        await settled();
        for (const one of pane().querySelectorAll("[data-file]")) {
          expect(box(one).top).toBeGreaterThanOrEqual(box(bar("top")).bottom - 0.5);
          expect(box(one).bottom).toBeLessThanOrEqual(box(bar("foot")).top + 0.5);
        }
      },
    );
  });

  test(`in ${where} a folder's cover is clear of its open details`, async () => {
    await filled(
      at,
      () => showFolderInPane(6, 1),
      async () => {
        const cover = box(page.getByRole("img", { name: "Cover of Cairo" }).element());
        expect(box(bar("details")).height).toBeGreaterThan(0);
        expect(cover.height).toBeGreaterThan(0);
        expect(cover.top).toBeGreaterThanOrEqual(box(bar("details")).bottom - 0.5);
        expect(cover.bottom).toBeLessThanOrEqual(box(bar("foot")).top + 0.5);
      },
      { details: true },
    );
  });

  test(`in ${where} a message holds its words and buttons, clear of the bar`, async () => {
    await filled(
      at,
      () => showInPane(id("pyramid.jpg"), CAIRO),
      async () => {
        const line = `Could not copy ${NAME}. The disk is full.`;
        setNews({ kind: "failed", line });
        const said = pane().getElementsByClassName("rounded-overlay");
        await expect.poll(() => pane().querySelector("[data-messages]")).not.toBeNull();
        await settled();
        const messages = pane().querySelector("[data-messages]") as HTMLElement;
        expect(said.length).toBeGreaterThan(0);
        expect([past(messages), cutOff(messages), slide(messages), faint(messages)]).toEqual([
          [],
          [],
          [],
          [],
        ]);
        expect(box(messages).top).toBeGreaterThanOrEqual(box(bar("top")).bottom - 0.5);
        expect(box(messages).bottom).toBeLessThanOrEqual(height);
      },
    );
  });
}
