import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { crowded, marksOn } from "../dev/marks";
import { SelectBox } from "./SelectBox";
import { type Scrubbing, TILE_FRAME, TileFace } from "./TileFace";
import { markSizes, tileFit } from "./tile-fit";

const root = document.documentElement;

afterEach(() => {
  root.style.fontSize = "";
});

type Shown = {
  current?: boolean;
  starred?: boolean;
  duration?: string;
  scrub?: Scrubbing;
  none?: boolean;
};

const FRAMES = { src: "", count: 10, cell: 3 };
const WIDTHS = [11, 24, 40, 58, 69, 72, 90, 101, 102, 128, 150, 170, 190, 205, 220, 300, 486, 900];
const HEIGHTS = [16, 24, 36, 47, 49, 61, 67, 68, 75, 76, 90, 115, 116, 128, 240];

function Tile({ width, height, ...shown }: Shown & { width: number; height: number }) {
  const { current = false, starred = false, duration, scrub } = shown;
  const time = scrub?.frames && scrub.time;
  const fit = tileFit({ width, height, current, starred, duration, time }, markSizes());
  return (
    <div data-size={`${width}x${height}`} className="relative m-3" style={{ width, height }}>
      <button type="button" className={TILE_FRAME} style={{ height }}>
        <TileFace {...shown} fit={fit} />
      </button>
      <SelectBox label="Select" checked shown at={fit.box} onClick={() => undefined} />
    </div>
  );
}

const STATES: [string, Shown][] = [
  ["a picture", {}],
  ["a clip", { duration: "12:34:56" }],
  ["a short clip", { duration: "0:12" }],
  [
    "a scrubbed clip",
    { duration: "12:34:56", scrub: { at: 0.4, time: "12:34:56", frames: FRAMES } },
  ],
  ["a scrubbed short clip", { duration: "0:12", scrub: { at: 0.4, time: "0:04", frames: FRAMES } }],
  ["a clip with no frames", { duration: "12:34:56", scrub: { at: 0.4, time: "4:00:00" } }],
  ["no preview", { none: true }],
  [
    "a clip with no preview",
    { none: true, duration: "12:34:56", scrub: { at: 0.4, time: "0:04" } },
  ],
];

for (const size of [12.8, 16, 32]) {
  for (const [what, state] of STATES) {
    test(`${what} at ${size}px: no two marks touch and none is cut, on a tile of any size`, async () => {
      root.style.fontSize = `${size}px`;
      for (const current of [true, false]) {
        const screen = await render(
          WIDTHS.flatMap((width) =>
            HEIGHTS.map((height) => (
              <Tile
                key={`${width}x${height}`}
                width={(width * size) / 16}
                height={(height * size) / 16}
                current={current}
                starred
                {...state}
              />
            )),
          ),
        );
        const tiles = screen.getByRole("button").elements() as HTMLElement[];
        expect(tiles).toHaveLength(WIDTHS.length * HEIGHTS.length);
        const wrong = tiles.flatMap((tile) =>
          crowded(tile).map((one) => `${tile.parentElement?.dataset.size}: ${one}`),
        );
        expect(wrong).toEqual([]);
        await screen.unmount();
      }
    });
  }
}

test("what matters most stays longest: the box and the eye, then the star, then the length", async () => {
  const all = { current: true, starred: true, duration: "12:34:56" };
  const names = async (width: number, height: number, state: Shown = all) => {
    const screen = await render(<Tile width={width} height={height} {...state} />);
    const shown = marksOn(screen.getByRole("button").element() as HTMLElement);
    await screen.unmount();
    return shown.map(([name]) => name).sort();
  };
  const [three, whole] = [
    ["box", "eye", "star"],
    ["box", "eye", "length", "star"],
  ];
  expect(await names(292, 49)).toEqual(whole);
  expect(await names(486, 61)).toEqual(whole);
  expect(await names(170, 61)).toEqual(three);
  expect(await names(101, 61)).toEqual(["box", "eye"]);
  for (const width of [70, 71]) {
    expect(await names(width, 61)).toEqual(["box"]);
    expect(await names(width, 61, { starred: true })).toEqual(["box", "star"]);
  }
  expect(await names(72, 61)).toEqual(["box", "eye"]);
  expect(await names(24, 128)).toEqual(["box", "eye"]);
  expect(await names(240, 160)).toEqual(whole);
});

test("a low tile's marks stand in one line across its middle", async () => {
  const screen = await render(<Tile width={292} height={49} current starred duration="12:34:56" />);
  const tile = screen.getByRole("button").element() as HTMLElement;
  const edge = tile.getBoundingClientRect();
  for (const [name, one] of marksOn(tile)) {
    expect((one.top + one.bottom) / 2, name).toBeCloseTo((edge.top + edge.bottom) / 2, 0);
  }
});

test("the room words are given is no less than they take, and not much more", async () => {
  await page.viewport(1000, 700);
  for (const size of [12.8, 16, 32]) {
    root.style.fontSize = `${size}px`;
    const sizes = markSizes();
    const screen = await render(
      <div className="flex flex-col items-start whitespace-nowrap">
        {["0:12", "59:59", "12:34:56", "120:34:56"].map((text) => (
          <span key={text} data-text={text} className="font-bold text-key tabular-nums">
            {text}
          </span>
        ))}
        <span data-note className="text-key">
          No Preview
        </span>
        <span data-note className="text-small">
          No Preview
        </span>
      </div>,
    );
    const width = (one: Element) => one.getBoundingClientRect().width;
    for (const one of screen.container.querySelectorAll<HTMLElement>("[data-text]")) {
      const given = (one.dataset.text?.length ?? 0) * sizes.figure;
      expect(given, one.dataset.text).toBeGreaterThanOrEqual(width(one));
      expect(given, one.dataset.text).toBeLessThan(width(one) * 1.25);
    }
    for (const one of screen.container.querySelectorAll("[data-note]")) {
      expect(sizes.note).toBeGreaterThanOrEqual(width(one));
      expect(sizes.note).toBeLessThan(width(one) * 1.15);
    }
    await screen.unmount();
  }
});
