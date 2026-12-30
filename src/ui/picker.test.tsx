import { useState } from "react";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../dev/places";
import type { MenuAnchor } from "./Menu";
import { Picker, type PickerRow, type PickerSection } from "./Picker";

const nothing = () => undefined;
const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

const row = (id: number, label: string, more: Partial<PickerRow> = {}): PickerRow => ({
  id,
  label,
  glyph: "folder",
  depth: 0,
  ...more,
});

const folders = (from: number, count: number) =>
  Array.from({ length: count }, (_, at) => row(from + at, `Folder ${from + at}`));

async function shown() {
  const picker = page.getByRole("dialog", { name: "Move to…" });
  await expect.element(picker).toBeVisible();
  await settled();
  return picker;
}

async function opened(sections: PickerSection[], picked: (id: number) => void = nothing) {
  await render(
    <Picker
      label="Move to…"
      placeholder="Folder"
      anchor={{ x: 40, y: 40 }}
      sections={sections}
      filter=""
      onFilter={nothing}
      onPick={picked}
      onToggle={nothing}
      onClose={nothing}
    />,
  );
  return shown();
}

test("a long picker stops half a rem clear of the window's edges with its shadow, and its list scrolls", async () => {
  await page.viewport(800, 480);
  const picker = await opened([{ rows: folders(0, 60) }]);
  expect(picker.element().getBoundingClientRect().height).toBeCloseTo(480 - 16 - 4, 0);
  expect(list().scrollHeight).toBeGreaterThan(list().clientHeight);
});

const SOURCES: PickerSection[] = [
  { heading: "Recent", rows: [row(9, "Luxor")] },
  { source: row(100, "Pictures", { glyph: "source" }), rows: folders(101, 30) },
  { source: row(200, "Archive", { glyph: "source" }), rows: folders(201, 30) },
  { source: row(300, "Scans", { glyph: "source" }), rows: [] },
  { source: row(400, "Sorting Box", { glyph: "sortingBox" }), rows: [] },
];

const option = (name: string) => page.getByRole("option", { name, exact: true }).element();
/** The rows that scroll, under the row for a new folder where there is one. */
const list = () => {
  const rows = page
    .getByRole("listbox", { name: "Move to…" })
    .element()
    .querySelector("[data-rows]");
  if (!rows) throw new Error("the picker lists nothing");
  return rows;
};
const nothingMatches = (typed: string) =>
  expect.element(page.getByText(`Nothing Matches “${typed}”`)).toBeVisible();

test("a source heads its folders across the whole list, and stays while they scroll under it", async () => {
  await page.viewport(800, 480);
  const picker = await opened(SOURCES);
  const inner = picker.element().clientWidth;
  const source = option("Pictures");
  expect(source.getBoundingClientRect().width).toBeCloseTo(list().clientWidth, 0);
  expect(list().getBoundingClientRect().width).toBeCloseTo(inner, 0);
  expect(option("Luxor").getBoundingClientRect().width).toBeLessThan(
    source.getBoundingClientRect().width,
  );

  option("Folder 120").scrollIntoView({ block: "center" });
  const top = () => list().getBoundingClientRect().top;
  await expect.poll(() => source.getBoundingClientRect().top).toBeCloseTo(top(), 0);
  option("Folder 220").scrollIntoView({ block: "center" });
  await expect.poll(() => option("Archive").getBoundingClientRect().top).toBeCloseTo(top(), 0);
  expect(source.getBoundingClientRect().bottom).toBeLessThan(top());

  // Two sources with nothing shown between them share one line.
  expect(option("Sorting Box").getBoundingClientRect().top).toBeCloseTo(
    option("Scans").getBoundingClientRect().bottom - 2,
    0,
  );
  // The last one ends on the picker's own outline.
  expect(getComputedStyle(option("Scans")).borderBottomWidth).toBe("2px");
  expect(getComputedStyle(option("Sorting Box")).borderBottomWidth).toBe("0px");
});

test("the arrows go through a source like any other row, and the lit one is never out of sight", async () => {
  await page.viewport(800, 480);
  const picked: number[] = [];
  await opened(SOURCES, (id) => picked.push(id));
  const lit = () => page.getByRole("option", { selected: true }).element();
  await userEvent.keyboard("{ArrowDown}");
  expect(lit()).toBe(option("Pictures"));

  const inSight = () => {
    const box = lit().getBoundingClientRect();
    const seen = document.elementFromPoint(box.left + box.width / 2, box.top + 2);
    return lit().contains(seen);
  };
  for (const [key, times] of [
    ["{ArrowDown}", 30],
    ["{ArrowUp}", 20],
  ] as const) {
    for (let step = 0; step < times; step++) {
      await userEvent.keyboard(key);
      expect(inSight(), `${lit().textContent} after ${key}`).toBe(true);
    }
  }
  expect(lit()).toBe(option("Folder 110"));
  await userEvent.keyboard("{ArrowUp>10/}{Enter}");
  expect(picked).toEqual([100]);
});

const TREE = [
  { id: 100, label: "Pictures", inside: folders(101, 30) },
  { id: 200, label: "Archive", inside: folders(201, 30) },
];

/** A picker whose sources open and shut, and whose rows are filtered, as Move to… has them. */
function Places({ anchor, start = [] }: { anchor: MenuAnchor; start?: number[] }) {
  const [open, setOpen] = useState(start);
  const [filter, setFilter] = useState("");
  const every = TREE.flatMap(({ inside }) => inside);
  return (
    <Picker
      label="Move to…"
      placeholder="Folder"
      anchor={anchor}
      sections={
        filter
          ? [{ rows: every.filter((one) => one.label.includes(filter)) }]
          : TREE.map(({ id, label, inside }) => ({
              source: row(id, label, { glyph: "source", expanded: open.includes(id) }),
              rows: open.includes(id) ? inside : [],
            }))
      }
      filter={filter}
      onFilter={setFilter}
      onPick={nothing}
      onToggle={(id) =>
        setOpen((was) => (was.includes(id) ? was.filter((one) => one !== id) : [...was, id]))
      }
      onClose={nothing}
    />
  );
}

const chevron = (name: string) => option(name).firstElementChild as HTMLElement;
const within = (inner: Element, outer: Element) => {
  const [a, b] = [inner.getBoundingClientRect(), outer.getBoundingClientRect()];
  return a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
};

test("a source shut while it is stuck at the top stays in sight, by the pointer and by the keyboard", async () => {
  await page.viewport(800, 480);
  await render(<Places anchor={{ x: 40, y: 40 }} start={[100, 200]} />);
  await shown();
  option("Folder 120").scrollIntoView({ block: "center" });
  await userEvent.click(chevron("Pictures"));
  expect(option("Pictures").getAttribute("aria-expanded")).toBeNull();
  await expect.poll(() => page.getByRole("option", { name: "Folder 120" }).elements()).toEqual([]);
  expect(within(option("Pictures"), list())).toBe(true);

  // The second, reached with the arrows and then scrolled away from.
  await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowDown}");
  expect(option("Archive").getAttribute("aria-selected")).toBe("true");
  option("Folder 220").scrollIntoView({ block: "center" });
  await userEvent.keyboard("{ArrowLeft}");
  await expect.poll(() => page.getByRole("option", { name: "Folder 220" }).elements()).toEqual([]);
  expect(within(option("Archive"), list())).toBe(true);
});

test("typing brings the first match into sight, though it is the row that was lit", async () => {
  await page.viewport(800, 480);
  await render(<Places anchor={{ x: 40, y: 40 }} />);
  await shown();
  await userEvent.keyboard("Folder");
  await expect.poll(() => list().childElementCount).toBe(1);
  option("Folder 220").scrollIntoView({ block: "center" });
  expect(within(option("Folder 101"), list())).toBe(false);
  await userEvent.keyboard(" ");
  expect(within(option("Folder 101"), list())).toBe(true);
});

/** The picker against a button at this height, or a box of this size, as a tile's menu opens it. */
function Hung({ top, ...size }: { top: number; left?: number; width?: number; height?: number }) {
  const [button, setButton] = useState<HTMLElement | null>(null);
  return (
    <>
      <button ref={setButton} type="button" style={{ position: "fixed", left: 300, top, ...size }}>
        Opener
      </button>
      {button && <Places anchor={{ element: button }} />}
    </>
  );
}

test.each([
  ["over", 640, 480, 100, 430],
  ["over", 1440, 900, 200, 800],
  ["under", 640, 480, 100, 30],
  ["under", 1440, 900, 200, 30],
] as const)(
  "a picker opened %s its button at %i by %i and %i% keeps to it and to the window as it grows and shrinks",
  async (side, width, height, size, top) => {
    await page.viewport(width, height);
    document.documentElement.style.fontSize = `${size}%`;
    try {
      await render(<Hung top={top} />);
      const picker = (await shown()).element();
      const button = page.getByRole("button", { name: "Opener" }).element().getBoundingClientRect();
      const box = () => picker.getBoundingClientRect();
      const met = () => (side === "over" ? box().bottom : box().top);
      const kept = met();
      const small = box().height;
      const stands = (said: string) => {
        expect(met(), said).toBeCloseTo(kept, 0);
        expect(box().top, said).toBeGreaterThanOrEqual(rem() / 2 - 0.5);
        expect(box().bottom + 4, said).toBeLessThanOrEqual(height - rem() / 2 + 0.5);
        if (side === "over") expect(box().bottom, said).toBeLessThan(button.top);
        else expect(box().top, said).toBeGreaterThan(button.bottom);
      };
      stands("as it opens");
      await userEvent.click(chevron("Pictures"));
      await expect.poll(() => box().height).toBeGreaterThan(small);
      stands("with a source open");
      expect(list().scrollHeight).toBeGreaterThan(list().clientHeight);
      await userEvent.keyboard("Folder 12");
      await expect.poll(() => list().scrollHeight).toBeLessThan(30 * 2 * rem());
      stands("filtered");
      await userEvent.keyboard("zzz");
      await nothingMatches("Folder 12zzz");
      stands("with nothing in it");
    } finally {
      document.documentElement.style.fontSize = "";
    }
  },
);

test("a picker with no room for all of it on either side takes the larger, and leaves its button clear", async () => {
  await page.viewport(640, 480);
  await render(<Hung top={280} />);
  const picker = (await shown()).element();
  await userEvent.click(chevron("Pictures"));
  await expect.poll(() => list().scrollHeight).toBeGreaterThan(480);
  const button = page.getByRole("button", { name: "Opener" }).element().getBoundingClientRect();
  const { top, bottom } = picker.getBoundingClientRect();
  expect(top >= button.bottom || bottom <= button.top).toBe(true);
  expect(bottom + 4).toBeLessThanOrEqual(480 - rem() / 2 + 0.5);
});

test.each([
  ["a tile", 640, 480, 200, { left: 100, top: 162, width: 430, height: 323 }],
  ["a picture", 640, 480, 100, { left: 9, top: 89, width: 623, height: 218 }],
  ["the window", 1440, 900, 100, { left: 0, top: 0, width: 1440, height: 900 }],
  ["the window", 640, 480, 200, { left: 0, top: 0, width: 640, height: 480 }],
  ["a button", 640, 480, 200, { left: 88, top: 206, height: 64 }],
  ["the window", 624, 326, 200, { left: 0, top: 0, width: 624, height: 326 }],
  ["a button", 624, 326, 200, { left: 88, top: 131, height: 64 }],
  ["a picture", 480, 326, 100, { left: 58, top: 80, width: 364, height: 202 }],
] as const)(
  "a picker from %s with no room beside it, at %i by %i and %i%, goes over it and has the window's height",
  async (_, width, height, size, place) => {
    await page.viewport(width, height);
    document.documentElement.style.fontSize = `${size}%`;
    try {
      await render(<Hung {...place} />);
      const picker = (await shown()).element();
      const box = () => picker.getBoundingClientRect();
      const inset = rem() / 2;
      const inside = (said: string) => {
        expect(box().top, said).toBeCloseTo(inset, 0);
        expect(box().left, said).toBeGreaterThanOrEqual(inset - 0.5);
        expect(box().right + 4, said).toBeLessThanOrEqual(width - inset + 0.5);
        expect(box().bottom + 4, said).toBeLessThanOrEqual(height - inset + 0.5);
      };
      inside("as it opens");
      await userEvent.click(chevron("Pictures"));
      await expect.poll(() => list().scrollHeight).toBeGreaterThan(height);
      inside("with a source open");
      expect(box().height).toBeCloseTo(height - 2 * inset - 4, 0);

      for (let press = 0; press < 8; press++) await userEvent.keyboard("{ArrowDown}");
      expect(option("Folder 108").getAttribute("aria-selected")).toBe("true");
      expect(within(option("Folder 108"), list())).toBe(true);

      await userEvent.keyboard("zzz");
      await nothingMatches("zzz");
      inside("with nothing in it");
      await userEvent.keyboard("{Backspace}{Backspace}{Backspace}");
      await expect.poll(() => list().scrollHeight).toBeGreaterThan(height);
      inside("with all of it back");
    } finally {
      document.documentElement.style.fontSize = "";
    }
  },
);

test("a picker keeps clear of its button where a side has room for a source and two of its folders", async () => {
  await page.viewport(640, 480);
  document.documentElement.style.fontSize = "200%";
  try {
    await render(<Hung top={356} height={64} />);
    const picker = (await shown()).element();
    await userEvent.click(chevron("Pictures"));
    await expect.poll(() => list().scrollHeight).toBeGreaterThan(480);
    expect(picker.getBoundingClientRect().bottom).toBeLessThan(356);
    list().scrollTop = 0;
    for (const name of ["Pictures", "Folder 101", "Folder 102"]) {
      expect(within(option(name), list()), name).toBe(true);
    }
  } finally {
    document.documentElement.style.fontSize = "";
  }
});

test("a picker that fits under its button with its sources shut, and not with one open, opens over it", async () => {
  await page.viewport(640, 480);
  await render(<Hung top={300} height={24} />);
  const picker = (await shown()).element();
  const { height, bottom } = picker.getBoundingClientRect();
  // It would fit: this is no picker that had to go over.
  expect(324 + 12 + height + 4).toBeLessThanOrEqual(480 - rem() / 2);
  expect(bottom).toBeLessThan(300);
  await userEvent.click(chevron("Pictures"));
  await expect.poll(() => picker.getBoundingClientRect().height).toBeGreaterThan(height * 2);
  expect(picker.getBoundingClientRect().bottom).toBeCloseTo(bottom, 0);
});
