import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../../dev/places";
import type { Failure } from "../../ipc/bindings/Failure";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import { setFavourites } from "../favourites";
import { loadFailures, resetWork } from "../navigation/work-store";
import { showInPane } from "../pane/pane-store";
import { setPlace } from "../place";
import { Grid } from "./Grid";
import { clearChecked, toggleChecked } from "./selection";

const root = document.documentElement;
const THEMES = ["dark", "light", "black"];
// A place of its own for each test, so what one made a favourite is not read by the next.
let base = 1000;
let failures: Failure[] = [];

function rows(count: number, shape = { width: 800, height: 600 }, durationMs?: number): ItemRow[] {
  return Array.from({ length: count }, (_, n) => ({
    id: base + n,
    uuid: `tile-${base + n}`,
    folderId: base,
    diskName: `tile-${n}`,
    ext: durationMs ? "mp4" : "png",
    kind: durationMs ? "video" : "image",
    sizeBytes: 1,
    mtime: 0,
    ...shape,
    durationMs: durationMs ?? null,
    favorite: false,
    thumb: `thumbs\\tile-${n}.webp`,
    scrub: null,
  }));
}

async function renderGrid(items: ItemRow[]) {
  mockIPC(
    (cmd) => (cmd === "folder_items" ? items : cmd === "index_failures" ? failures : undefined),
    { shouldMockEvents: true },
  );
  setPlace({ kind: "folder", sourceId: 1, path: [{ id: base, title: "Pictures" }] });
  await render(
    <div style={{ width: 1000, height: 600 }}>
      <Grid mode="justified" />
    </div>,
  );
  await expect.element(page.getByRole("button", { name: "tile-0" })).toBeVisible();
}

const tile = (n: number) =>
  page.getByRole("button", { name: `tile-${n}`, exact: true }).element() as HTMLElement;
const drawnBox = (n: number) =>
  page.getByRole("checkbox", { name: `Select tile-${n}`, exact: true }).element()
    .nextElementSibling as HTMLElement;
const mark = (n: number, icon: string) =>
  tile(n).querySelector(`[data-icon=${icon}]`)?.parentElement ?? null;
const check = (n: number) => drawnBox(n).querySelector("[data-icon=check]")?.parentElement ?? null;
const style = (element: Element) => getComputedStyle(element);
const box = (element: Element) => element.getBoundingClientRect();

/** A colour token as an element's computed colour writes it. */
function computed(role: string) {
  const probe = document.createElement("span");
  probe.style.color = `var(--color-${role})`;
  document.body.append(probe);
  const { color } = style(probe);
  probe.remove();
  return color;
}

type Emulating = { send: (method: string, params: object) => Promise<unknown> };
const motion = (value: "reduce" | "no-preference") =>
  (cdp() as unknown as Emulating).send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });

beforeEach(async () => {
  base += 1000;
  failures = [];
  await page.viewport(1000, 700);
  clearChecked();
  showInPane(null);
  resetWork();
});

afterEach(async () => {
  delete root.dataset.theme;
  await motion("no-preference");
});

test("the tile in the pane is ringed orange with an eye alone, a ticked one blue, and both keep the orange ring and the blue box", async () => {
  await renderGrid(rows(4));
  showInPane(base);
  toggleChecked(base + 1);
  await expect.poll(() => mark(0, "eye")).not.toBeNull();
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    await settled();
    const [orange, blue] = [computed("in-pane"), computed("move")];
    expect(style(tile(0)).boxShadow, theme).toBe(`${orange} 0px 0px 0px 4px`);
    expect(style(tile(1)).boxShadow, theme).toBe(`${blue} 0px 0px 0px 4px`);
    expect(style(tile(2)).boxShadow, theme).toMatch(/0px 0px 0px 0px$/);
    expect(style(mark(0, "eye") as Element).backgroundColor, theme).toBe(orange);
    expect(style(drawnBox(1)).backgroundColor, theme).toBe(blue);
    expect(style(drawnBox(2)).backgroundColor, theme).not.toBe(blue);
  }
  delete root.dataset.theme;
  expect(tile(0).textContent).not.toMatch(/[a-z]/i);

  toggleChecked(base);
  await expect.poll(() => check(0)).not.toBeNull();
  await settled();
  expect(style(tile(0)).boxShadow).toBe(`${computed("in-pane")} 0px 0px 0px 4px`);
  expect(style(drawnBox(0)).backgroundColor).toBe(computed("move"));
});

test("a picture is outlined in black, and neither the pointer nor a mark moves or resizes it", async () => {
  await renderGrid(rows(4));
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    await settled();
    expect([style(tile(0)).borderTopColor, style(tile(0)).borderTopWidth]).toEqual([
      computed("line"),
      "2px",
    ]);
  }
  const rest = box(tile(0)).toJSON();
  await userEvent.hover(tile(0));
  await settled();
  expect(box(tile(0)).toJSON()).toEqual(rest);
  expect([style(tile(0)).transform, style(tile(0)).scale]).toEqual(["none", "none"]);
  expect(style(tile(0)).boxShadow).toMatch(/0px 0px 0px 0px$/);

  showInPane(base);
  toggleChecked(base);
  await expect.poll(() => mark(0, "eye")).not.toBeNull();
  await settled();
  expect(box(tile(0)).toJSON()).toEqual(rest);
});

test("tiles stand 10px apart and 12px in, and the scrollbar 4px clear of the edge", async () => {
  await renderGrid(rows(12));
  const scroller = document.querySelector("[data-drop=grid]") as HTMLElement;
  const place = box(scroller);
  expect(1000 - place.width).toBe(4);
  expect([box(tile(0)).left - place.left, box(tile(0)).top - place.top]).toEqual([12, 12]);
  expect(box(tile(1)).left - box(tile(0)).right).toBeCloseTo(10, 0);
  const below = Array.from({ length: 12 }, (_, n) => tile(n)).find(
    (one) => box(one).top > box(tile(0)).top,
  ) as HTMLElement;
  expect(box(below).top - box(tile(0)).bottom).toBeCloseTo(10, 0);
});

test("the box, the star, the eye and the length sit 8px in from a corner each", async () => {
  await renderGrid(rows(3, { width: 1600, height: 900 }, 72_000));
  showInPane(base);
  setFavourites([{ id: base }], true);
  await expect.poll(() => mark(0, "star")).not.toBeNull();
  await settled();
  const edge = box(tile(0));
  const at = (element: Element | null) => {
    const { left, top, right, bottom, width, height } = box(element as Element);
    return [
      Math.round(Math.min(left - edge.left, edge.right - right)),
      Math.round(Math.min(top - edge.top, edge.bottom - bottom)),
      Math.round(width),
      Math.round(height),
      left - edge.left < edge.right - right ? "left" : "right",
      top - edge.top < edge.bottom - bottom ? "top" : "bottom",
    ];
  };
  expect(at(drawnBox(0))).toEqual([8, 8, 24, 24, "left", "top"]);
  expect(at(mark(0, "star"))).toEqual([8, 8, 26, 24, "right", "top"]);
  expect(at(mark(0, "eye"))).toEqual([8, 8, 28, 24, "left", "bottom"]);
  const length = at(mark(0, "play"));
  expect([length[0], length[1], length[3], length[4], length[5]]).toEqual([
    8,
    8,
    22,
    "right",
    "bottom",
  ]);
});

test("a favourite's star comes and goes as it is set, and the tile says so aloud", async () => {
  await renderGrid(rows(2));
  expect(mark(0, "star")).toBeNull();
  expect(tile(0).getAttribute("aria-description")).toBeNull();
  setFavourites([{ id: base }], true);
  await expect.poll(() => mark(0, "star")).not.toBeNull();
  await settled();
  expect(style(mark(0, "star") as Element).opacity).toBe("1");
  expect(tile(0).getAttribute("aria-description")).toBe("Favourite");
  expect(mark(1, "star")).toBeNull();

  setFavourites([{ id: base }], false);
  await expect.poll(() => style(mark(0, "star") as Element).visibility).toBe("hidden");
});

test("a mark turned on eases in, and one there from the start is simply there", async () => {
  const started: string[] = [];
  const note = (event: TransitionEvent) => started.push(event.propertyName);
  document.addEventListener("transitionrun", note);
  try {
    showInPane(base);
    const items = rows(4);
    await renderGrid(items.map((item, n) => ({ ...item, favorite: n === 0 })));
    toggleChecked(base + 1);
    await expect.poll(() => check(1)).not.toBeNull();
    await settled();
    // The ring, the box and its check.
    expect(started).toEqual(expect.arrayContaining(["box-shadow", "background-color", "scale"]));
    expect(mark(0, "eye")?.dataset.eased).toBeUndefined();
    expect(mark(0, "star")?.dataset.eased).toBeUndefined();
    expect(mark(0, "eye")?.getAnimations()).toEqual([]);
  } finally {
    document.removeEventListener("transitionrun", note);
  }
});

test("under reduced motion rings and marks come and go at once", async () => {
  await motion("reduce");
  await renderGrid(rows(3));
  const started: string[] = [];
  const note = (event: TransitionEvent) => started.push(event.propertyName);
  document.addEventListener("transitionrun", note);
  try {
    for (const on of [true, false]) {
      showInPane(on ? base : null);
      toggleChecked(base + 1);
      setFavourites([{ id: base }], on);
      const shown = on ? "visible" : "hidden";
      for (const one of [() => mark(0, "eye"), () => mark(0, "star"), () => check(1)]) {
        await expect.poll(() => one() && style(one() as Element).visibility).toBe(shown);
      }
      await expect.poll(() => tile(0).dataset.ring).toBe(on ? "shown" : undefined);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(started).toEqual([]);
  } finally {
    document.removeEventListener("transitionrun", note);
  }
});

test("nothing on a marked tile is blurred, filtered or given a layer of its own, which a scroll would pay for", async () => {
  await renderGrid(
    rows(3, { width: 1600, height: 900 }, 72_000).map((item) => ({ ...item, favorite: true })),
  );
  showInPane(base);
  toggleChecked(base);
  await expect.poll(() => mark(0, "eye")).not.toBeNull();
  await settled();
  const figure = tile(0).closest("figure") as Element;
  for (const one of [figure, ...figure.querySelectorAll("*")]) {
    const { filter, backdropFilter, willChange, textShadow, boxShadow } = style(one);
    expect([filter, backdropFilter, willChange, textShadow]).toEqual([
      "none",
      "none",
      "auto",
      "none",
    ]);
    expect(boxShadow).toMatch(/^none$|0px 0px 0px \d+px$/);
  }
});

test("tiles drawn already ticked, shown and starred start nothing", async () => {
  const items = rows(4).map((item) => ({ ...item, favorite: true }));
  await renderGrid(items);
  toggleChecked(base);
  showInPane(base + 1);
  await expect.poll(() => mark(1, "eye")).not.toBeNull();
  await settled();
  const started: string[] = [];
  const note = (event: TransitionEvent) => started.push(event.propertyName);
  document.addEventListener("transitionrun", note);
  try {
    // A second grid on the same place, as scrolling draws tiles that were not there.
    await render(
      <div style={{ width: 1000, height: 600 }}>
        <Grid mode="justified" />
      </div>,
    );
    await expect
      .poll(() => page.getByRole("button", { name: "tile-3", exact: true }).elements().length)
      .toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(started).toEqual([]);
  } finally {
    document.removeEventListener("transitionrun", note);
  }
});

test("the box shows and goes with the pointer at once, so a scroll under it eases nothing", async () => {
  await renderGrid(rows(4));
  const wrapper = () => drawnBox(0).parentElement as HTMLElement;
  await userEvent.hover(tile(2));
  // Ticked and cleared first: what that left behind must not ease either.
  toggleChecked(base);
  await expect.poll(() => style(wrapper()).opacity).toBe("1");
  await settled();
  clearChecked();
  await expect.poll(() => style(wrapper()).opacity).toBe("0");
  await settled();

  const started: string[] = [];
  const note = (event: TransitionEvent) => started.push(event.propertyName);
  document.addEventListener("transitionrun", note);
  try {
    await userEvent.hover(tile(0), { position: { x: 100, y: 100 } });
    await expect.poll(() => style(wrapper()).opacity).toBe("1");
    await userEvent.hover(drawnBox(0).previousElementSibling as Element);
    await userEvent.hover(tile(2));
    await expect.poll(() => style(wrapper()).opacity).toBe("0");
    expect(started).toEqual([]);
  } finally {
    document.removeEventListener("transitionrun", note);
  }
});

test("a file no picture could be made of says No Preview, and one still to be made is faded and says nothing", async () => {
  const items = rows(3).map((item) => ({ ...item, thumb: null }));
  const failed = { jobId: 1, path: [], folderId: null, reason: "unknown", attempts: 3 };
  failures = [
    { ...failed, kind: "thumb", itemId: base } as unknown as Failure,
    { ...failed, kind: "scrub", itemId: base + 1 } as unknown as Failure,
  ];
  await renderGrid(items);
  await loadFailures();
  await expect.poll(() => tile(0).textContent).toContain("No Preview");
  expect(tile(1).textContent).toBe("");
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    await settled();
    const [none, waiting] = [style(tile(0)), style(tile(1))];
    expect([none.backgroundColor, none.borderTopColor]).toEqual([
      computed("wash"),
      computed("line"),
    ]);
    expect(waiting.backgroundColor, theme).toMatch(/0\.6\)$/);
    expect(waiting.borderTopColor, theme).toMatch(/0\.6\)$/);
  }
});

test("the focus ring stands clear outside a tile's own ring, over the tiles beside it", async () => {
  await renderGrid(rows(4));
  showInPane(base);
  toggleChecked(base + 1);
  await expect.poll(() => mark(0, "eye")).not.toBeNull();
  tile(0).focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => document.activeElement).toBe(tile(1));
  const { outlineStyle, outlineOffset } = style(tile(1));
  expect(outlineStyle).toBe("solid");
  expect(outlineOffset).toBe("6px");
  expect(style(tile(1).closest("figure") as Element).zIndex).toBe("1");
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => document.activeElement).toBe(tile(2));
  expect(style(tile(2)).outlineOffset).toBe("3px");
});

const SHAPES: [string, { width: number; height: number }][] = [
  ["a landscape", { width: 1600, height: 900 }],
  ["a square", { width: 900, height: 900 }],
  ["a tall phone clip", { width: 900, height: 1600 }],
  ["a sliver", { width: 300, height: 1600 }],
];

for (const [what, shape] of SHAPES) {
  test(`on ${what} no mark lies over another or is cut, however long the clip`, async () => {
    for (const length of [72_000, 3_723_000, 36_723_000]) {
      base += 1000;
      const items = rows(6, shape, length).map((item) => ({ ...item, favorite: true }));
      root.style.fontSize = "";
      showInPane(base);
      await renderGrid(items);
      toggleChecked(base);
      toggleChecked(base + 1);
      await expect.poll(() => check(1)).not.toBeNull();
      await settled();
      for (const n of [0, 1]) {
        const edge = box(tile(n));
        const line = tile(n).querySelector(".flex-wrap") as HTMLElement;
        const plate = line.children[1] as HTMLElement;
        const shown = [drawnBox(n), mark(n, "star"), mark(n, "eye"), plate]
          .filter((one): one is HTMLElement => one !== null && style(one).display !== "none")
          // The length wraps out of its line's height where it has no room.
          .filter((one) => one !== plate || box(plate).top < box(line).bottom)
          .map(box);
        for (const [index, one] of shown.entries()) {
          expect(one.left, `${what}, ${length}`).toBeGreaterThanOrEqual(edge.left - 0.1);
          expect(one.right, `${what}, ${length}`).toBeLessThanOrEqual(edge.right + 0.1);
          for (const other of shown.slice(index + 1)) {
            const clear =
              one.right <= other.left + 0.1 ||
              other.right <= one.left + 0.1 ||
              one.bottom <= other.top + 0.1 ||
              other.bottom <= one.top + 0.1;
            expect(clear, `${what}, ${length}: ${JSON.stringify([one, other])}`).toBe(true);
          }
        }
      }
      clearChecked();
      document.body.replaceChildren();
    }
  });
}
