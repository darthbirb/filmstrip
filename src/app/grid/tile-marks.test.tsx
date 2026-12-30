import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { crowded, marksOn } from "../../dev/marks";
import { settled } from "../../dev/places";
import type { Failure } from "../../ipc/bindings/Failure";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import { inPixels } from "../../ui/token";
import { setFavourites } from "../favourites";
import { loadFailures, resetWork } from "../navigation/work-store";
import { addToPane, showInPane } from "../pane/pane-store";
import { setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { Grid } from "./Grid";
import type { LayoutMode } from "./layout";
import { checkAll, clearChecked, toggleChecked } from "./selection";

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
  updatePreferences({ tile: undefined });
  root.style.fontSize = "";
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
  const length = at(tile(0).querySelector("[data-length]"));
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

test("everything a tile shows is read aloud with its name", async () => {
  const [clip, still] = [rows(1, { width: 1600, height: 900 }, 72_000), rows(2)];
  const items = [clip[0], { ...still[1], thumb: null }] as ItemRow[];
  failures = [
    {
      jobId: 1,
      path: [],
      folderId: null,
      reason: "unknown",
      attempts: 3,
      kind: "thumb",
      itemId: base + 1,
    },
  ] as unknown as Failure[];
  await renderGrid(items);
  const said = (n: number) => tile(n).getAttribute("aria-description");
  expect(said(0)).toBe("1:12");
  expect(said(1)).toBeNull();
  await loadFailures();
  await expect.poll(() => said(1)).toBe("No Preview");
  setFavourites([{ id: base }, { id: base + 1 }], true);
  await expect.poll(() => said(0)).toBe("Favourite, 1:12");
  expect(said(1)).toBe("Favourite, No Preview");
});

test("a menu the keyboard opens hangs a tile-gap below the focus ring, ringed or not", async () => {
  await renderGrid(rows(4));
  showInPane(base);
  await expect.poll(() => mark(0, "eye")).not.toBeNull();
  tile(0).focus();
  for (const [n, ring] of [
    [0, 9],
    [2, 6],
  ] as const) {
    if (n === 2) await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    await expect.poll(() => document.activeElement).toBe(tile(n));
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();
    await settled();
    expect(box(menu.element()).top - box(tile(n)).bottom).toBeCloseTo(ring + 6, 0);
    await userEvent.keyboard("{Escape}");
    await expect.element(menu).not.toBeInTheDocument();
  }
});

const SHAPES: [string, { width: number; height: number }][] = [
  ["a landscape", { width: 1600, height: 900 }],
  ["a square", { width: 900, height: 900 }],
  ["a tall phone clip", { width: 900, height: 1600 }],
  ["a sliver", { width: 300, height: 1600 }],
  ["a panorama", { width: 6000, height: 1000 }],
  ["a longer panorama", { width: 8000, height: 1000 }],
  ["a wide clip", { width: 6000, height: 2000 }],
];

const LONGEST = 45_296_000;
const framed = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))),
  );

/** A grid as wide as given, once its tiles stand where they will: laid out twice alike. */
async function resized(column: HTMLElement, width: number) {
  column.style.width = `${width}px`;
  const places = () =>
    tiles()
      .map((one) => Object.values(box(one).toJSON()).join())
      .join(";");
  let last = "";
  await expect
    .poll(async () => {
      await framed();
      const now = places();
      const still = now === last && now !== "";
      last = now;
      return still;
    })
    .toBe(true);
  // A mark that lost its room eases out.
  await settled();
}
const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-item]")];

type Where = "folder" | "trash" | "search";
const FROM = { folderId: 1, path: ["Pictures", "Tropyjgåqp"], gone: true };

/** Goes where these files are: in the Trash and a search a line stands under each. */
function goTo(
  where: Where,
  items: ItemRow[],
  trashedAt = (_: number) => Math.floor(Date.now() / 1000),
) {
  const binned = items.map((one, n) => ({ ...one, trashedAt: trashedAt(n), from: FROM }));
  const hits = binned.map(({ from, ...one }) => ({ ...one, at: from }));
  const answers: Record<string, unknown> = {
    folder_items: items,
    trash_listing: binned,
    search: { kind: "found", terms: [], folders: [], items: hits },
  };
  mockIPC((cmd) => answers[cmd], { shouldMockEvents: true });
  if (where === "folder") {
    setPlace({ kind: "folder", sourceId: 1, path: [{ id: base, title: "Pictures" }] });
  } else if (where === "trash") setPlace({ kind: "trash" });
  else setPlace({ kind: "search", query: `tropy ${base}`, back: null });
}

/** Every mark on at once, on a grid of these files: ticked, starred and in the pane by turns. */
async function renderMarked(
  items: ItemRow[],
  mode: LayoutMode,
  height = 600,
  where: Where = "folder",
) {
  goTo(where, items);
  const screen = await render(
    <div data-testid="column" style={{ width: 1000, height }}>
      <Grid mode={mode} />
    </div>,
  );
  await expect.poll(() => tiles().length).toBeGreaterThan(0);
  addToPane(
    items.filter((_, n) => n % 2 === 0).map((item) => item.id),
    null,
  );
  checkAll();
  await expect.poll(() => tiles().every((one) => one.dataset.ring)).toBe(true);
  return { screen, column: screen.getByTestId("column").element() as HTMLElement };
}

/** Scrubs the first tiles at each width a grid of one shape can have, and checks every mark on them. */
async function checkShape(what: string, shape: { width: number; height: number }, where: Where) {
  let lines = 0;
  for (const size of [16, 32]) {
    for (const length of [72_000, 3_723_000, LONGEST]) {
      base += 1000;
      root.style.fontSize = `${size}px`;
      const items = rows(4, shape, length).map((item, n) => ({
        ...item,
        favorite: true,
        scrub: n < 2 ? { path: "frames.webp", frames: 10 } : null,
      }));
      const { screen, column } = await renderMarked(items, "justified", 600, where);
      expect(document.querySelectorAll("figcaption").length > 0).toBe(where !== "folder");
      // At its least the window leaves the grid 364 at 100% and 392 at 200%; 236 is less than either.
      for (const width of [330, 524, 236, 1000]) {
        await resized(column, width);
        const at = `${what}, ${length}, ${width}px at ${size}px`;
        for (const one of tiles()) {
          expect(crowded(one), at).toEqual([]);
          const kept = marksOn(one).map(([name]) => name);
          expect(kept, at).toContain("box");
          if (one.dataset.ring === "shown") expect(kept, at).toContain("eye");
        }
        for (const one of tiles().slice(0, 3)) {
          one.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              clientX: box(one).left + box(one).width * 0.7,
            }),
          );
          await framed();
          await settled();
          expect(crowded(one), `${at}, scrubbed`).toEqual([]);
          if (one.querySelector("[data-scrub-track]")) lines += 1;
        }
      }
      clearChecked();
      await screen.unmount();
    }
  }
  expect(lines).toBeGreaterThan(0);
}

for (const [what, shape] of SHAPES) {
  test(`on ${what} no mark lies over another or is cut, however long the clip`, () =>
    checkShape(what, shape, "folder"));
}

for (const where of ["trash", "search"] as const) {
  for (const [what, shape] of SHAPES.slice(-3)) {
    test(`on ${what} with a line under it, in the ${where}, no mark lies over another`, () =>
      checkShape(what, shape, where));
  }
}

for (const mode of ["justified", "uniform"] as const) {
  for (const size of [12.8, 16, 32]) {
    test(`${mode} at ${size}px and every tile size, no mark lies over another on files of every shape`, async () => {
      base += 1000;
      root.style.fontSize = `${size}px`;
      const each = [...SHAPES, ...SHAPES].flatMap(([, shape]) => rows(1, shape, LONGEST));
      const items = each.map((item, n) => ({
        ...item,
        id: base + n,
        uuid: `mixed-${base + n}`,
        diskName: `tile-${n}`,
        favorite: true,
        thumb: n % 5 === 4 ? null : item.thumb,
      }));
      const { column } = await renderMarked(items, mode, 2000);
      let low = 0;
      for (const step of [8, 11, 15, 20]) {
        updatePreferences({ tile: step });
        root.style.fontSize = `${size}px`;
        for (const width of [236, 330, 524, 1000]) {
          await resized(column, width);
          const wrong = tiles().flatMap((one) =>
            crowded(one).map((mark) => `${Math.round(box(one).width)}x${box(one).height}: ${mark}`),
          );
          expect(wrong, `${step}rem tiles in ${width}px`).toEqual([]);
          low += tiles().filter((one) => box(one).height < 4 * size).length;
        }
      }
      // Rows of panoramas are the low ones; squares never are.
      expect(low > 0).toBe(mode === "justified");
    });
  }
}

/** The words an element holds, as the page draws them. */
function wordsOf(element: Element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

test("the keyboard's ring covers no words under or over a tile, and stays inside the grid", async () => {
  const now = Math.floor(Date.now() / 1000);
  for (const [where, mode, size] of [
    ["trash", "justified", 12.8],
    ["trash", "justified", 16],
    ["trash", "uniform", 16],
    ["trash", "justified", 32],
    ["search", "justified", 12.8],
    ["search", "justified", 16],
    ["search", "justified", 32],
  ] as const) {
    base += 1000;
    root.style.fontSize = `${size}px`;
    // Three days, so tiles stand under a heading, under another tile's words and over the foot.
    const items = rows(12);
    goTo(where, items, (n) => now - Math.floor(n / 5) * 86_400);
    const screen = await render(
      <div data-testid="column" style={{ width: 700, height: 500 }}>
        <Grid mode={mode} />
      </div>,
    );
    await expect.poll(() => tiles().length).toBeGreaterThan(3);
    checkAll();
    await expect.poll(() => tiles().every((one) => one.dataset.ring)).toBe(true);
    await resized(screen.getByTestId("column").element() as HTMLElement, 700);
    const scroller = document.querySelector("[data-drop=grid]") as HTMLElement;
    let reached = 0;
    for (const item of items) {
      const one = document.querySelector<HTMLElement>(`[data-item="${item.id}"]`);
      if (!one) continue;
      reached += 1;
      // As the arrows bring it into sight, then a ring's width at most cut by the scroll's own ends.
      one.scrollIntoView({ block: "center" });
      await framed();
      one.focus();
      const out = inPixels("--focus-width") + inPixels("--focus-gap", one);
      expect(out).toBe(9);
      const { left, top, right, bottom } = box(one);
      const ring = { left: left - out, top: top - out, right: right + out, bottom: bottom + out };
      const edge = box(scroller);
      const at = `tile ${item.id - base}, ${where}, ${mode} at ${size}px`;
      expect(ring.left, at).toBeGreaterThanOrEqual(edge.left);
      expect(ring.right, at).toBeLessThanOrEqual(edge.left + scroller.clientWidth + 0.1);
      expect(top + scroller.scrollTop - edge.top, at).toBeGreaterThanOrEqual(out);
      expect(bottom + scroller.scrollTop - edge.top, at).toBeLessThanOrEqual(
        scroller.scrollHeight - out,
      );
      for (const words of document.querySelectorAll("figcaption .truncate, h3")) {
        const said = wordsOf(words);
        const clear =
          said.right <= ring.left ||
          said.left >= ring.right ||
          said.bottom <= ring.top + 0.1 ||
          said.top >= ring.bottom - 0.1;
        expect(clear, `${at}: ${words.textContent} ${JSON.stringify([ring, said])}`).toBe(true);
      }
    }
    expect(reached).toBeGreaterThan(5);
    clearChecked();
    await screen.unmount();
  }
});
