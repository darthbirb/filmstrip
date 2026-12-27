import { useState } from "react";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Tree, type TreeRow } from "./Tree";

/** Pictures › Trips › Cairo, Pictures › People, and Trash, opened as the tree asks. */
function Harness() {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const open = (id: string) => expanded.has(id);

  const rows: TreeRow[] = [
    { id: "pictures", label: "Pictures", level: 1, expandable: true, expanded: open("pictures") },
  ];
  if (open("pictures")) {
    rows.push({ id: "trips", label: "Trips", level: 2, expandable: true, expanded: open("trips") });
    if (open("trips")) rows.push({ id: "cairo", label: "Cairo", level: 3, expandable: false });
    rows.push({ id: "people", label: "People", level: 2, expandable: false });
  }
  rows.push({ id: "trash", label: "Trash", level: 1, expandable: false });

  return (
    <Tree
      label="Places"
      rows={rows}
      selectedId={selected}
      onSelect={setSelected}
      onExpand={(id) => setExpanded(new Set(expanded).add(id))}
      onCollapse={(id) => {
        const next = new Set(expanded);
        next.delete(id);
        setExpanded(next);
      }}
    />
  );
}

test("the tree is one tab stop, and the arrow keys move through it", async () => {
  const screen = await render(<Harness />);
  const row = (name: string) => screen.getByRole("treeitem", { name });

  await userEvent.tab();
  await expect.element(row("Pictures")).toHaveFocus();
  expect(
    screen
      .getByRole("treeitem")
      .elements()
      .filter((el) => el.getAttribute("tabindex") === "0"),
  ).toHaveLength(1);

  await userEvent.keyboard("{ArrowDown}");
  await expect.element(row("Trash")).toHaveFocus();
  await userEvent.keyboard("{Home}");
  await expect.element(row("Pictures")).toHaveFocus();
  await userEvent.keyboard("{End}");
  await expect.element(row("Trash")).toHaveFocus();
});

test("Right opens a row, then steps into it; Left steps out, then closes it", async () => {
  const screen = await render(<Harness />);
  const row = (name: string) => screen.getByRole("treeitem", { name });

  await userEvent.tab();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(row("Pictures")).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(row("Trips")).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  await expect.element(row("Cairo")).toHaveFocus();
  await expect.element(row("Cairo")).toHaveAttribute("aria-level", "3");

  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(row("Trips")).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(row("Trips")).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(row("Pictures")).toHaveFocus();
});

test("Enter and a click select a row, and the chevron opens one without selecting it", async () => {
  const screen = await render(<Harness />);
  const row = (name: string) => screen.getByRole("treeitem", { name });

  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  await expect.element(row("Pictures")).toHaveAttribute("aria-selected", "true");

  await row("Trash").click();
  await expect.element(row("Trash")).toHaveAttribute("aria-selected", "true");

  const chevron = row("Pictures").element().querySelector("[data-chevron]") as HTMLElement;
  await userEvent.click(chevron);
  await expect.element(row("Pictures")).toHaveAttribute("aria-expanded", "true");
  await expect.element(row("Trash")).toHaveAttribute("aria-selected", "true");
});

const FOLDERS = 20;
const SOURCES = ["Pictures", "Videos", "Music"];

/** Three sources of twenty folders in a panel eight rows tall, its first folder three deep. */
function Panel({
  width = 240,
  renaming,
  sources = SOURCES,
}: {
  width?: number;
  renaming?: string;
  sources?: readonly string[];
}) {
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const rows: TreeRow[] = [
    { id: "box", label: "Sorting Box", level: 1, expandable: false, glyph: "sortingBox" },
  ];
  for (const source of sources) {
    const expanded = !shut.has(source);
    rows.push({
      id: source,
      label: source,
      level: 1,
      expandable: true,
      expanded,
      glyph: "source",
      heading: true,
    });
    if (!expanded) continue;
    for (let at = 1; at <= FOLDERS; at++) {
      rows.push({
        id: `${source} ${at}`,
        label: `${source} ${at}`,
        level: 2,
        expandable: false,
        glyph: "folder",
      });
    }
  }
  const toggle = (id: string) =>
    setShut((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <div data-panel className="scroll-column overflow-y-auto" style={{ width, height: 300 }}>
      <Tree
        label="Places"
        rows={rows}
        selectedId={selected}
        onSelect={setSelected}
        onExpand={toggle}
        onCollapse={toggle}
        renaming={
          renaming ? { id: renaming, onCommit: () => undefined, onCancel: () => undefined } : null
        }
      />
    </div>
  );
}

const panel = () => document.querySelector("[data-panel]") as HTMLElement;
const rowOf = (id: string) => document.querySelector(`[data-row="${id}"]`) as HTMLElement;
const boxOf = (id: string) => rowOf(id).getBoundingClientRect();
const scrolledTo = (top: number) => {
  panel().scrollTop = top;
};
/** Wholly in the panel, and under no heading but its own. */
function clear(id: string) {
  const box = boxOf(id);
  const all = panel().getBoundingClientRect();
  const middle = document.elementFromPoint(box.left + 20, box.top + 3);
  return box.top >= all.top && box.bottom <= all.bottom && rowOf(id).contains(middle);
}

test("a source's heading runs across the panel and holds its top until the next pushes it out", async () => {
  await render(<Panel />);
  const top = panel().getBoundingClientRect().top;
  const heading = boxOf("Pictures");
  expect(heading.width).toBe(panel().clientWidth);

  scrolledTo(300);
  expect(boxOf("Pictures").top).toBe(top);
  expect(boxOf("Pictures 1").top).toBeLessThan(top);
  expect(document.elementFromPoint(heading.left + 30, top + 5)?.closest("[data-row]")).toBe(
    rowOf("Pictures"),
  );

  // The next has come halfway up: the first is that much out of the panel.
  scrolledTo(300 + boxOf("Videos").top - top - heading.height / 2);
  expect(boxOf("Videos").top - top).toBeCloseTo(heading.height / 2, 0);
  expect(boxOf("Pictures").bottom).toBeLessThanOrEqual(boxOf("Videos").top + 2);
  expect(boxOf("Pictures").top).toBeLessThan(top);

  panel().scrollTop += heading.height;
  expect(boxOf("Videos").top).toBe(top);
  expect(boxOf("Pictures").bottom).toBeLessThanOrEqual(top + 2);
});

test("a row the arrows reach is never under the heading held over it, going up or down", async () => {
  await render(<Panel />);
  await userEvent.click(rowOf("box"));
  const walk = async (key: string, steps: number) => {
    for (let at = 0; at < steps; at++) {
      await userEvent.keyboard(key);
      const id = document.activeElement?.getAttribute("data-row") ?? "";
      expect(clear(id), `${key} to ${id}`).toBe(true);
    }
  };
  await walk("{ArrowDown}", FOLDERS + 6);
  await walk("{ArrowUp}", FOLDERS + 6);
  await walk("{End}", 1);
  await walk("{Home}", 1);
});

test("a heading held at the top steps down to its own first row", async () => {
  await render(<Panel />);
  scrolledTo(300);
  rowOf("Pictures").focus({ preventScroll: true });
  await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(rowOf("Pictures 1"));
  expect(clear("Pictures 1")).toBe(true);
});

test("a row whose name becomes a field comes out from under the heading", async () => {
  const screen = await render(<Panel />);
  // Its top half is under the heading.
  scrolledTo(boxOf("Pictures 6").top - panel().getBoundingClientRect().top - 18);
  expect(clear("Pictures 6")).toBe(false);
  await screen.rerender(<Panel renaming="Pictures 6" />);
  await expect.element(screen.getByRole("textbox")).toHaveFocus();
  await expect.poll(() => clear("Pictures 6")).toBe(true);
});

for (const [how, shutting] of [
  [
    "its chevron",
    () => userEvent.click(rowOf("Videos").querySelector("[data-chevron]") as Element),
  ],
  ["Left", () => userEvent.keyboard("{ArrowLeft}")],
] as const) {
  test(`a source shut by ${how} while its heading is held stays in sight`, async () => {
    await render(<Panel />);
    const videos = 45 + 21 * 39;
    scrolledTo(videos + 400);
    expect(boxOf("Videos").top).toBe(panel().getBoundingClientRect().top);
    rowOf("Videos").focus({ preventScroll: true });
    await shutting();
    await expect.poll(() => rowOf("Videos").getAttribute("aria-expanded")).toBe("false");
    await expect.poll(() => clear("Videos")).toBe(true);
  });
}

test("a source's chevron turns rather than changes, and a row with nothing under it keeps the room for one", async () => {
  await render(<Panel />);
  const glyph = () => rowOf("Pictures").querySelector("[data-chevron] > *") as HTMLElement;
  const before = glyph();
  expect(getComputedStyle(before).rotate).toBe("90deg");
  await userEvent.click(rowOf("Pictures").querySelector("[data-chevron]") as Element);
  await expect.poll(() => getComputedStyle(glyph()).rotate).toMatch(/^(none|0deg)$/);
  expect(glyph()).toBe(before);
  const room = rowOf("box").querySelector("[data-chevron]") as Element;
  expect(room.childElementCount).toBe(0);
  expect(room.getBoundingClientRect().width).toBe(before.parentElement?.offsetWidth);
});

test("a row and a heading a drag rests on are tinted if they take it and faded if they do not", async () => {
  const rows: TreeRow[] = [
    { id: "a", label: "Pictures", level: 1, expandable: true, expanded: true, heading: true },
    { id: "b", label: "Trips", level: 2, expandable: false },
  ];
  const at = (over: { accepting?: string; refusing?: string }) => (
    <Tree
      label="Places"
      rows={rows}
      selectedId={null}
      onSelect={() => undefined}
      onExpand={() => undefined}
      onCollapse={() => undefined}
      {...over}
    />
  );
  const token = (name: string) => {
    const probe = document.createElement("i");
    probe.style.color = `var(--color-${name})`;
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  };
  const ground = (id: string) => getComputedStyle(rowOf(id)).backgroundColor;
  const kept = (id: string) =>
    [...rowOf(id).children].map((part) => Number(getComputedStyle(part).opacity));

  const screen = await render(at({}));
  const resting = { a: token("ground"), b: "rgba(0, 0, 0, 0)" };
  for (const id of ["a", "b"] as const) {
    // The pointer carries the ghost, so it is on the row all the while.
    await userEvent.hover(rowOf(id));
    await screen.rerender(at({ accepting: id }));
    await expect.poll(() => ground(id)).toBe(token("drop"));
    expect(kept(id).every((opacity) => opacity === 1)).toBe(true);
    await screen.rerender(at({ refusing: id }));
    await expect.poll(() => ground(id)).toBe(resting[id]);
    expect(kept(id).every((opacity) => opacity === 0.55)).toBe(true);
    // Only what is on it: a heading faded whole would show the rows it lies over.
    expect(getComputedStyle(rowOf(id)).opacity).toBe("1");
  }

  const chevron = rowOf("a").querySelector("[data-chevron]") as HTMLElement;
  const lit = () => getComputedStyle(chevron).backgroundColor;
  await userEvent.hover(chevron);
  await screen.rerender(at({}));
  await expect.poll(lit).toBe(token("chosen"));
  await screen.rerender(at({ refusing: "a" }));
  await expect.poll(lit).toBe("rgba(0, 0, 0, 0)");
});

test("four thousand folders under one source keep its heading held and the arrows in step", async () => {
  const rows: TreeRow[] = [
    { id: "s", label: "Pictures", level: 1, expandable: true, expanded: true, heading: true },
  ];
  for (let at = 0; at < 4000; at++)
    rows.push({ id: `f${at}`, label: `Folder ${at}`, level: 2, expandable: false });
  await render(
    <div data-panel className="scroll-column overflow-y-auto" style={{ width: 240, height: 300 }}>
      <Tree
        label="Places"
        rows={rows}
        selectedId={null}
        onSelect={() => undefined}
        onExpand={() => undefined}
        onCollapse={() => undefined}
      />
    </div>,
  );
  rowOf("s").focus();
  await userEvent.keyboard("{End}");
  expect(document.activeElement).toBe(rowOf("f3999"));
  expect(boxOf("s").top).toBe(panel().getBoundingClientRect().top);
  await userEvent.keyboard("{ArrowUp}");
  expect(clear("f3998")).toBe(true);
});
