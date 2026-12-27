import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Picker, type PickerRow, type PickerSection } from "./Picker";

const nothing = () => undefined;

const row = (id: number, label: string, more: Partial<PickerRow> = {}): PickerRow => ({
  id,
  label,
  glyph: "folder",
  depth: 0,
  ...more,
});

const folders = (from: number, count: number) =>
  Array.from({ length: count }, (_, at) => row(from + at, `Folder ${from + at}`));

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
  const picker = page.getByRole("dialog", { name: "Move to…" });
  await expect.element(picker).toBeVisible();
  return picker;
}

test("a long picker stops half a rem clear of the window's edges with its shadow, and its list scrolls", async () => {
  await page.viewport(800, 480);
  const picker = await opened([{ rows: folders(0, 60) }]);
  expect(picker.element().getBoundingClientRect().height).toBeCloseTo(480 - 16 - 4, 0);
  const list = page.getByRole("listbox", { name: "Move to…" }).element();
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
});

const SOURCES: PickerSection[] = [
  { heading: "Recent", rows: [row(9, "Luxor")] },
  { source: row(100, "Pictures", { glyph: "source" }), rows: folders(101, 30) },
  { source: row(200, "Archive", { glyph: "source" }), rows: folders(201, 30) },
  { source: row(300, "Scans", { glyph: "source" }), rows: [] },
  { source: row(400, "Sorting Box", { glyph: "sortingBox" }), rows: [] },
];

const option = (name: string) => page.getByRole("option", { name, exact: true }).element();
const list = () => page.getByRole("listbox", { name: "Move to…" }).element();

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
