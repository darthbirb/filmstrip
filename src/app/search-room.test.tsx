import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { faint } from "../dev/ink";
import { LEAST } from "../dev/least";
import { settled } from "../dev/places";
import { recording } from "../dev/recording";
import { overlapping, past, shortened, slides } from "../dev/room";
import type { FolderMatch } from "../ipc/bindings/FolderMatch";
import type { Matched } from "../ipc/bindings/Matched";
import type { QueryTerm } from "../ipc/bindings/QueryTerm";
import type { Shape } from "../ipc/bindings/Shape";
import type { Suggestion } from "../ipc/bindings/Suggestion";
import { App } from "./App";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { type Place, setPlace } from "./place";
import { updatePreferences } from "./preferences";
import { resetSearches } from "./search/results";

// A search in the real window at every size it is held to, with the longest names and the most
// terms. DECISIONS.md "The window".

const LONG = "a-name-that-goes-on-and-on-and-on-and-on-and-on-and-on-and-on";
const TRIPS: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: LONG },
  ],
};
const SHAPES: [string, Shape][] = [
  ["path:Pictures/Trips", { kind: "path", titles: ["Pictures", "Trips"], exact: false }],
  ["dahab", { kind: "text" }],
  ["tag:dawn", { kind: "tag", value: "dawn" }],
  [`tag:${LONG}`, { kind: "tag", value: LONG }],
  ["location:cairo", { kind: "label", key: "location", value: "cairo" }],
  [`${LONG}:${LONG}`, { kind: "label", key: LONG, value: LONG }],
  ["tag:reef", { kind: "tag", value: "reef" }],
];
const TERMS: QueryTerm[] = [];
for (const [text, shape] of SHAPES) {
  const start = (TERMS.at(-1)?.end ?? -1) + 1;
  TERMS.push({ text, shape, start, end: start + text.length });
}
const QUERY = SHAPES.map(([text]) => text).join(" ");

const found = (id: number, title: string, count: number, matched: Matched): FolderMatch => ({
  id,
  sourceId: 1,
  title,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: LONG },
    { id, title },
  ],
  count,
  ownCount: count,
  childCount: 0,
  cover: null,
  matched,
});
const FOLDERS = [
  found(6, "Cairo", 1, { kind: "name", value: "Cairo" }),
  found(7, LONG, 1_241_236, { kind: "label", key: LONG, value: LONG }),
  ...Array.from({ length: 6 }, (_, at) =>
    found(20 + at, `Red Sea ${at}`, 612, { kind: "tag", value: LONG }),
  ),
];
const ROWS: Suggestion[] = [
  { kind: "words", text: "re", shape: { kind: "text" } },
  {
    kind: "folder",
    text: "path:a",
    shape: { kind: "path", titles: ["Pictures", LONG, "Red Sea"], exact: false },
  },
  { kind: "label", text: "a:b", shape: { kind: "label", key: LONG, value: LONG } },
  ...Array.from(
    { length: 8 },
    (_, at): Suggestion => ({
      kind: "tag",
      text: `tag:reef-${at}`,
      shape: { kind: "tag", value: at === 0 ? LONG : `reef-${at}` },
    }),
  ),
];

const root = document.documentElement;
beforeEach(async () => {
  resetSearches();
  resetIndex();
  await loadIndex();
});
afterEach(() => {
  root.style.fontSize = "";
  updatePreferences({ hidden: undefined });
  setPlace(null);
});

const box = (element: Element) => element.getBoundingClientRect();
const main = () => page.getByRole("main").element();
const grid = () => document.querySelector("[data-drop=grid]") as HTMLElement;
const field = () => page.getByRole("combobox", { name: "Search" });
const frame = () => field().element().closest(".cursor-text") as HTMLElement;

/** Each term that is cut through: neither whole in its line nor whole on the one out of sight. */
function cutThrough(line: Element) {
  const { left, right, top, bottom, width } = box(line);
  // All of them gave way; `standing` looks for the … that then stands alone.
  if (width === 0) return [];
  return [...line.children]
    .map((one) => ({ at: box(one), name: one.textContent }))
    .filter(({ at }) => {
      const whole = at.left >= left - 0.5 && at.right <= right + 0.5 && at.bottom <= bottom + 0.5;
      const away = at.top >= bottom - 0.5 || at.bottom <= top + 0.5;
      return !whole && !away;
    })
    .map(({ name }) => name);
}
const termLine = (within: Element) =>
  [...within.querySelectorAll("[data-terms]")].filter((one) => !one.closest("[inert]"));

/** The terms of a line in sight, and what stands for the others: a … whose tooltip is all of them. */
function standing(within: Element) {
  const [line] = termLine(within);
  if (!line) return "no line of terms";
  const at = box(line);
  const seen = [...line.children].filter(
    (one) => at.width > 0 && box(one).top < at.bottom && box(one).bottom > at.top,
  );
  const least = Number.parseFloat(getComputedStyle(root).fontSize) * 4.4;
  if (seen.some((one) => shortened(one) && box(one).width < least)) return "a term cut to a letter";
  if (seen.length === line.children.length) return "every term";
  const dots = line.parentElement?.querySelector("[data-terms-cut]") as HTMLElement;
  const whole = box(dots);
  const edge = box(within);
  if (whole.width === 0 || !dots.checkVisibility()) return "terms with nothing for them";
  if (whole.left < edge.left || whole.right > edge.right) return "a … out of sight";
  return dots.title.split(" ").length < line.children.length ? "a … that names too few" : "a …";
}

/** The empty room a cut line of terms keeps beside the last of those in sight. */
function idle(line: Element) {
  const { left, right, bottom, width } = box(line);
  if (width === 0) return 0;
  const shown = [...line.children]
    .map(box)
    .filter((at) => at.top < bottom && at.bottom > box(line).top);
  return (
    right -
    left -
    (Math.max(...shown.map((at) => at.right)) - Math.min(...shown.map((at) => at.left)))
  );
}

/** What stands in the field, from left to right, and whether each ends before the next begins. */
function touching() {
  const parts = [...frame().children]
    .filter((one) => !one.matches("[popover]") && box(one).width > 0)
    .map((one) => box(one));
  const edge = box(frame());
  return parts.filter(
    (part, at) => part.right > Math.min(parts[at + 1]?.left ?? edge.right, edge.right) + 0.5,
  );
}

function inWindow(element: Element, shadow = 0) {
  const { left, top, right, bottom } = box(element);
  expect(left).toBeGreaterThanOrEqual(0);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(right + shadow).toBeLessThanOrEqual(root.clientWidth);
  expect(bottom + shadow).toBeLessThanOrEqual(root.clientHeight);
}

const SIZES = [
  [1280, 800, 16],
  [960, 600, 16],
  [640, 480, 16],
  [1280, 800, 32],
  [960, 600, 32],
  [640, 480, 32],
  ...LEAST,
] as const;

for (const [width, height, size] of SIZES) {
  for (const list of ["open", "folded"]) {
    test(`at ${width} by ${height}, ${size / 0.16}%, the folder list ${list}, a search is whole`, async () => {
      await page.viewport(width, height);
      await recording(
        async () => {
          updatePreferences({ hidden: { nav: list === "folded", pane: true } });
          setPlace({ kind: "search", query: QUERY, back: TRIPS });
          await render(<App />);
          // After the preferences, which set the root's size themselves.
          root.style.fontSize = `${size}px`;
          await expect.element(page.getByRole("heading", { name: /^Folders/ })).toBeVisible();
          await settled();

          // The header cuts between two terms, and the cards keep inside the grid.
          expect(standing(main())).toBe("a …");
          await expect.poll(() => termLine(main()).flatMap(cutThrough)).toEqual([]);
          for (const line of termLine(main())) expect(idle(line)).toBeLessThan(2);
          expect(past(grid())).toEqual([]);
          expect(slides(grid())).toEqual([]);
          for (const one of page.getByRole("button", { name: /^Search in/ }).elements()) {
            const card = one.parentElement as HTMLElement;
            const ring = 7;
            expect(box(card).left - ring).toBeGreaterThanOrEqual(box(grid()).left);
            const edge = box(grid()).left + grid().clientWidth;
            expect(box(card).right + ring).toBeLessThanOrEqual(edge);
          }
          // Each glass lies on its card, and nothing else on anything.
          expect(overlapping(grid()).filter((pair) => !/ over Search in /.test(pair))).toEqual([]);

          // The last card is brought into sight with its ring by the keyboard.
          const last = page.getByRole("button", { name: /^Red Sea 5/ }).element() as HTMLElement;
          last.focus();
          await expect
            .poll(
              () =>
                box(last).top - 7 >= box(grid()).top - 0.5 || box(last).height > box(grid()).height,
            )
            .toBe(true);
          await expect
            .poll(
              () =>
                box(last).bottom + 7 <= box(grid()).bottom + 0.5 ||
                box(last).height > box(grid()).height,
            )
            .toBe(true);

          // The field: terms whole or away, none on the glass or the words.
          await expect.element(field()).toHaveValue("dahab");
          await expect.poll(() => termLine(frame()).flatMap(cutThrough)).toEqual([]);
          for (const line of termLine(frame())) expect(idle(line)).toBeLessThan(2);
          expect(standing(frame())).toBe("a …");
          expect(touching()).toEqual([]);
          await field().click();
          await userEvent.keyboard("{End} re");
          const listbox = page.getByRole("listbox", { name: "Suggestions" });
          await expect.element(listbox).toBeVisible();
          await settled();
          expect(standing(frame())).toBe("a …");
          expect(termLine(frame()).flatMap(cutThrough)).toEqual([]);
          expect(touching()).toEqual([]);
          inWindow(listbox.element(), 4);
          expect(past(listbox.element())).toEqual([]);
          for (let press = 0; press < ROWS.length; press += 1) {
            await userEvent.keyboard("{ArrowDown}");
          }
          const lit = listbox.element().querySelector('[aria-selected="true"]') as Element;
          expect(lit.textContent).toContain("reef-7");
          await expect.poll(() => box(lit).bottom <= box(listbox.element()).bottom).toBe(true);
          expect(box(lit).top).toBeGreaterThanOrEqual(box(listbox.element()).top);

          // Backspace at the start lights the last term, which is then in sight.
          await userEvent.keyboard("{Escape}{Home}{Backspace}");
          const lastTerm = () => frame().querySelector(".bg-fg-mid") as Element;
          await expect.poll(lastTerm).not.toBeNull();
          await expect.poll(() => termLine(frame()).flatMap(cutThrough)).toEqual([]);
          expect(box(lastTerm()).width).toBeGreaterThan(size);
          expect(box(lastTerm()).top).toBeLessThan(box(frame()).bottom);

          await userEvent.keyboard("{End} (sphinx{Enter}");
          const alert = page.getByRole("alert");
          await expect.element(alert).toBeVisible();
          await settled();
          inWindow(alert.element());
          expect(past(alert.element())).toEqual([]);
          expect(standing(frame())).toBe("a …");
          expect(touching()).toEqual([]);
        },
        (cmd, args) => {
          if (cmd === "read_query") {
            return (args as { text: string }).text === QUERY
              ? { terms: TERMS, fault: null }
              : undefined;
          }
          if (cmd === "search") return { kind: "found", terms: TERMS, folders: FOLDERS, items: [] };
          if (cmd === "search_suggestions") return { from: 6, rows: ROWS };
          return undefined;
        },
      );
    });
  }
}

test("a field holding one folder and no words says so at every size, focused and at rest", async () => {
  await render(<App />);
  for (const [width, height, size] of SIZES) {
    await page.viewport(width, height);
    root.style.fontSize = `${size}px`;
    for (const words of ["", " giza"]) {
      setPlace({ kind: "search", query: `path:Pictures/Trips${words}`, back: TRIPS });
      await expect.element(field()).toHaveValue(words.trim());
      await expect.poll(() => termLine(frame())).toHaveLength(1);
      await expect.element(page.getByRole("banner").getByText("Trips")).toBeInTheDocument();
      for (const focus of [true, false]) {
        if (focus) await field().click();
        else (field().element() as HTMLElement).blur();
        await settled();
        const at = `${width} by ${height} at ${size}px${words}, ${focus ? "focused" : "at rest"}`;
        await expect.poll(() => standing(frame()), { message: at }).toMatch(/^(every term|a …)$/);
        expect(touching(), at).toEqual([]);
        const input = field().element() as HTMLInputElement;
        expect(input.scrollWidth, at).toBeLessThanOrEqual(input.clientWidth);
        // While there is a term's width to spare at rest, the term itself is there.
        if (!focus && box(frame()).width > size * 10)
          expect(standing(frame()), at).toBe("every term");
      }
    }
  }
});

test("where you stand is offered beside the words at every size, its long name cut and never them", async () => {
  await render(<App />);
  for (const [width, height, size] of SIZES) {
    await page.viewport(width, height);
    root.style.fontSize = `${size}px`;
    setPlace(TRIPS);
    await field().click();
    await userEvent.fill(field(), "giza");
    const offer = page.getByRole("button", { name: /^Search Only in/, includeHidden: true });
    await expect.poll(() => offer.elements().length).toBe(1);
    await settled();
    const at = `${width} by ${height} at ${size}px`;
    expect(touching(), at).toEqual([]);
    const input = field().element() as HTMLInputElement;
    expect(input.scrollWidth, at).toBeLessThanOrEqual(input.clientWidth);
    const wide = box(offer.element()).width;
    if (wide > 0) expect(wide, at).toBeGreaterThan(size * 4);
    if (width / size >= 40) expect(wide, at).toBeGreaterThan(0);
    for (const theme of ["dark", "light", "black"]) {
      root.dataset.theme = theme;
      await settled();
      expect(faint(frame()), theme).toEqual([]);
    }
    delete root.dataset.theme;
  }
});

test("in every theme a search's words and marks can be read, in the field, the list and the results", async () => {
  await page.viewport(1280, 800);
  await recording(
    async () => {
      updatePreferences({ hidden: { nav: true, pane: true } });
      setPlace({ kind: "search", query: QUERY, back: TRIPS });
      await render(<App />);
      await expect.element(page.getByRole("heading", { name: /^Folders/ })).toBeVisible();
      await field().click();
      await userEvent.keyboard("{End} re");
      await expect.element(page.getByRole("listbox", { name: "Suggestions" })).toBeVisible();
      await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
      for (const theme of ["dark", "light", "black"]) {
        root.dataset.theme = theme;
        for (const spot of [
          frame().querySelector("[aria-label='Remove tag:reef']"),
          page.getByRole("option").nth(2).element(),
        ]) {
          await userEvent.hover(spot as Element);
          await settled();
          expect(faint(frame()), theme).toEqual([]);
          expect(faint(main()), theme).toEqual([]);
        }
      }
    },
    (cmd) => {
      if (cmd === "read_query") return { terms: TERMS, fault: null };
      if (cmd === "search") return { kind: "found", terms: TERMS, folders: FOLDERS, items: [] };
      if (cmd === "search_suggestions") return { from: 6, rows: ROWS };
      return undefined;
    },
  );
  delete root.dataset.theme;
});
