import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { clip, serveFiles } from "../../dev/media";
import { settled } from "../../dev/places";
import { recording } from "../../dev/recording";
import type { EffectiveTag } from "../../ipc/bindings/EffectiveTag";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { folderItems, itemDetail, itemTags } from "../../ipc/commands";
import { App } from "../App";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { showInPane } from "./pane-store";

// The pane in the real window at its least, and holding what is widest. DECISIONS.md "The window".

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};
const LONG = "a-name-that-goes-on-and-on-and-on-and-on-and-on-and-on-and-on";

let felucca: ItemDetail;
let tags: EffectiveTag[];
let film = "";
beforeAll(async () => {
  const row = (await folderItems(6)).find((one) => one.diskName === "felucca.mp4");
  felucca = (await itemDetail(row?.id ?? -1)) as ItemDetail;
  tags = await itemTags(felucca.id);
  film = await clip(160, 90, 300);
});

const root = document.documentElement;
let undoServe = () => {};
beforeEach(async () => {
  resetIndex();
  await loadIndex();
  undoServe = serveFiles({ "felucca.mp4": film });
});
afterEach(() => {
  undoServe();
  showInPane(null);
  root.style.fontSize = "";
  updatePreferences({ details: undefined, hidden: undefined });
});

type Asked = {
  size?: number;
  details?: boolean;
  item?: Partial<ItemDetail>;
  tags?: EffectiveTag[];
};

/** The app with the film in its pane, while `look` looks at it. */
async function inWindow(
  [width, height]: [number, number],
  { size = 16, details = false, item = {}, tags: carried = tags }: Asked,
  look: () => Promise<void>,
) {
  await page.viewport(width, height);
  await recording(
    async () => {
      updatePreferences({ details, hidden: { nav: true, pane: false } });
      setPlace(CAIRO);
      await render(<App />);
      showInPane(felucca.id, CAIRO);
      // After the preferences, which set the root's size themselves.
      root.style.fontSize = `${size}px`;
      await expect.element(page.getByRole("toolbar", { name: "Playback" })).toBeVisible();
      await settled();
      await look();
    },
    (cmd) => {
      if (cmd === "item_detail") return { ...felucca, ...item };
      return cmd === "item_tags" ? carried : undefined;
    },
  );
}

const box = (element: Element) => element.getBoundingClientRect();
const pane = () => page.getByRole("complementary", { name: "Pane" }).element();
const plate = () => page.getByRole("toolbar", { name: "Playback" }).element();

/** What can be pressed in the pane, outside its details, that some edge of the pane cuts. */
function cut() {
  const edge = box(pane());
  return [...pane().querySelectorAll("button, [role=slider], [role=toolbar]")]
    .filter((one) => !one.closest("[inert], [popover], [role=listbox], #pane-details"))
    .filter((one) => {
      const { left, right, top, bottom, width } = box(one);
      return (
        width > 0 &&
        (left < edge.left - 0.5 ||
          right > edge.right + 0.5 ||
          top < edge.top - 0.5 ||
          bottom > edge.bottom + 0.5)
      );
    })
    .map((one) => one.getAttribute("aria-label") ?? one.textContent);
}

for (const [name, size] of [
  ["the least window", 16],
  ["the least window at 200%", 32],
] as const) {
  test(`in ${name} nothing the pane holds leaves it`, async () => {
    const item = { width: 1080, height: 1920, durationMs: 45_296_000, sizeBytes: 999_900_000 };
    await inWindow([640, 480], { size, item }, async () => {
      expect(box(pane()).left).toBeGreaterThanOrEqual(0);
      expect(cut()).toEqual([]);
    });
  });
}

test("open details give way before the rows under them do", async () => {
  await inWindow([640, 480], { details: true }, async () => {
    const details = page.getByRole("region", { name: "Details" }).element();
    expect(box(details).height).toBeGreaterThanOrEqual(79);
    expect(details.scrollHeight).toBeGreaterThan(details.clientHeight);
    expect(cut()).toEqual([]);
  });
});

test("a long tag is cut short and never widens the pane, and a label's key keeps one line", async () => {
  const [first] = tags as [EffectiveTag];
  const long = [
    { ...first, tagId: 901, key: null, value: LONG },
    { ...first, tagId: 902, key: LONG, value: LONG },
  ];
  await inWindow([1000, 700], { details: true, tags: long }, async () => {
    const least = 16 * 21.125;
    expect(box(pane()).width).toBeCloseTo(least, 0);
    const chips = [...pane().querySelectorAll("[data-chip]")];
    expect(chips).toHaveLength(2);
    for (const chip of chips) {
      expect(box(chip).right).toBeLessThanOrEqual(box(pane()).right);
      for (const words of chip.querySelectorAll(".truncate")) {
        expect(box(words).height).toBeLessThanOrEqual(box(chip).height);
      }
    }
    await settled();
    expect(box(pane()).width).toBeCloseTo(least, 0);
  });
});

test("over a picture shorter than itself the plate stands across its middle, clear of the header", async () => {
  await inWindow([640, 480], { size: 32, item: { width: 9000, height: 700 } }, async () => {
    const picture = box(pane().querySelector("video") as Element);
    const drawn = box(plate());
    expect(picture.height).toBeLessThan(drawn.height);
    expect(drawn.top + drawn.height / 2).toBeCloseTo(picture.top + picture.height / 2, 0);
    expect(cut()).toEqual([]);
  });
});

test("on a clip narrower than the plate only play, the time and the track are left, inside the pane", async () => {
  const item = { width: 300, height: 9000, durationMs: 45_296_000 };
  await inWindow([1440, 860], { item }, async () => {
    expect(box(pane().querySelector("video") as Element).width).toBeLessThan(40);
    const shown = [...plate().querySelectorAll("button, [role=slider]")]
      .filter((one) => !one.closest("[inert]"))
      .map((one) => one.getAttribute("aria-label"));
    expect(shown).toEqual(["Play", "Seek"]);
    expect(cut()).toEqual([]);
  });
});

test("the volume rises whole over a clip too short to hold it", async () => {
  await inWindow([1440, 860], { item: { width: 9000, height: 700 } }, async () => {
    await userEvent.hover(page.getByRole("button", { name: "Mute" }));
    const column = page.getByRole("slider", { name: "Volume" });
    await expect.element(column).toBeVisible();
    const { left, right, top, bottom, width } = box(column.element());
    expect(bottom).toBeLessThan(box(plate()).top + 1);
    for (const y of [top + 4, bottom - 4]) {
      const under = document.elementFromPoint((left + right) / 2, y);
      expect(column.element().contains(under) || under?.contains(column.element())).toBe(true);
    }
    expect(width).toBeGreaterThan(0);
  });
});
