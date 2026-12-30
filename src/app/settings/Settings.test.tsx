import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../../dev/places";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { Progress } from "../../ipc/bindings/Progress";
import { Grid } from "../grid/Grid";
import { DEFAULT_LAYOUT } from "../grid/layout";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { resetWork, watchWork } from "../navigation/work-store";
import { setPlace } from "../place";
import { getPreferences, updatePreferences, usePreferences } from "../preferences";
import { Settings } from "./Settings";

const SHAPES = [
  [900, 600],
  [600, 900],
  [1400, 500],
];

const items: ItemRow[] = Array.from({ length: 12 }, (_, n) => {
  const [width, height] = SHAPES[n % SHAPES.length] as [number, number];
  return {
    id: n + 1,
    uuid: `item-${n}`,
    folderId: 1,
    diskName: `item-${n}.png`,
    ext: "png",
    kind: "image",
    sizeBytes: 1,
    mtime: 0,
    width,
    height,
    durationMs: null,
    favorite: false,
    thumb: null,
    scrub: null,
  };
});

/** Settings over the grid, joined by the saved preferences as the app joins them. */
function Harness() {
  const [open, setOpen] = useState(true);
  const layout = usePreferences().layout ?? DEFAULT_LAYOUT;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open settings
      </button>
      <div style={{ width: 1000, height: 600 }}>
        <Grid mode={layout} />
      </div>
      <Settings open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const widths = () =>
  [...document.querySelectorAll("figure")].map((tile) => (tile as HTMLElement).style.width);

beforeEach(() => {
  setPlace({ kind: "folder", sourceId: 1, path: [{ id: 1, title: "Pictures" }] });
  mockIPC((cmd) => (cmd === "folder_items" ? items : undefined), { shouldMockEvents: true });
  updatePreferences({ layout: undefined, scale: 1 });
});

afterEach(() => {
  updatePreferences({ scale: 1, theme: undefined });
});

test("the grid's layout is chosen in Settings, and the grid follows and remembers it", async () => {
  await page.viewport(1100, 700);
  const screen = await render(<Harness />);
  await expect.poll(() => widths().length).toBe(12);
  expect(new Set(widths()).size).toBeGreaterThan(1);

  await screen.getByRole("button", { name: "Grid Layout: Rows" }).click();
  await screen.getByRole("option", { name: "Squares" }).click();
  await expect.poll(() => new Set(widths()).size).toBe(1);
  expect(getPreferences().layout).toBe("uniform");
});

test("the theme is one of four, Dark until another is chosen, and the page wears it", async () => {
  const screen = await render(<Harness />);
  const themes = screen.getByRole("group", { name: "Theme" }).getByRole("radio");
  await expect.element(themes.first()).toBeInTheDocument();
  expect(themes.elements().map((one) => one.parentElement?.textContent)).toEqual([
    "System",
    "Dark",
    "Light",
    "Black",
  ]);
  await expect.element(screen.getByRole("radio", { name: "Dark" })).toBeChecked();

  await screen.getByRole("group", { name: "Theme" }).getByText("Light").click();
  await expect.element(screen.getByRole("radio", { name: "Light" })).toBeChecked();
  await expect.poll(() => document.documentElement.dataset.theme).toBe("light");
  expect(getPreferences().theme).toBe("light");
});

test("the interface size is one of five named steps, and choosing one scales everything", async () => {
  const screen = await render(<Harness />);
  await screen.getByRole("button", { name: "Interface Size: 100%" }).click();
  const sizes = screen.getByRole("listbox", { name: "Interface Size" }).getByRole("option");
  expect(sizes.elements().map((option) => option.firstChild?.textContent)).toEqual([
    "80%",
    "100%",
    "125%",
    "150%",
    "200%",
  ]);

  await screen.getByRole("option", { name: "125%" }).click();
  expect(document.documentElement.style.fontSize).toBe("125%");
  expect(getPreferences().scale).toBe(1.25);
});

test("Settings is modal, and Escape or a click on the backdrop puts it away", async () => {
  await page.viewport(1100, 700);
  const screen = await render(<Harness />);
  const dialog = screen.getByRole("dialog", { name: "Settings" });
  await expect.element(dialog).toBeVisible();
  const element = dialog.element() as HTMLDialogElement;
  expect(element.matches(":modal")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => element.open).toBe(false);

  await screen.getByRole("button", { name: "Open settings" }).click();
  await expect.element(dialog).toBeVisible();
  await userEvent.click(dialog, { position: { x: -40, y: -40 } });
  await expect.poll(() => element.open).toBe(false);
});

test("a click on the outline is a click on Settings, and leaves it open", async () => {
  await page.viewport(1100, 700);
  const screen = await render(<Harness />);
  const dialog = screen.getByRole("dialog", { name: "Settings" });
  await expect.element(dialog).toBeVisible();
  await settled();
  const element = dialog.element() as HTMLDialogElement;
  const { left, top, right, height } = element.getBoundingClientRect();
  const heard: EventTarget[] = [];
  element.addEventListener("click", (event) => event.target && heard.push(event.target));
  for (const x of [left + 1, right - 1]) {
    // Positions count from inside the outline.
    await userEvent.click(dialog, { position: { x: x - left - 2, y: height / 2 } });
    expect(document.elementFromPoint(x, top + height / 2)).toBe(element);
  }
  expect(heard).toEqual([element, element]);
  expect(element.open).toBe(true);
});

test("Settings and its scrim fade in and out together, and it keeps what it shows until it is gone", async () => {
  await page.viewport(1100, 700);
  document.documentElement.style.setProperty("--motion-size", "60s");
  try {
    const screen = await render(<Harness />);
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    await expect.element(dialog).toBeInTheDocument();
    const element = dialog.element() as HTMLDialogElement;
    const moving = () =>
      element
        .getAnimations({ subtree: true })
        .filter(({ effect }) => (effect as KeyframeEffect).target === element)
        .map((animation) => {
          const { transitionProperty, effect } = animation as CSSTransition;
          return `${(effect as KeyframeEffect).pseudoElement ?? ""} ${transitionProperty}`.trim();
        });
    const both = ["opacity", "scale", "::backdrop opacity"];
    expect(moving()).toEqual(expect.arrayContaining(both));
    const end = () => {
      for (const animation of element.getAnimations({ subtree: true })) animation.finish();
    };
    end();
    await screen.getByRole("button", { name: "Sources" }).click();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => element.open).toBe(false);
    await expect.poll(moving).toEqual(expect.arrayContaining(both));
    expect(element.querySelector("h3")?.textContent).toBe("Sources");
    end();
    await expect.poll(() => element.childElementCount).toBe(0);

    // Opened again, it starts from its first section.
    await screen.getByRole("button", { name: "Open settings" }).click();
    await expect.poll(() => element.querySelector("h3")?.textContent).toBe("Appearance");
    end();
  } finally {
    document.documentElement.style.removeProperty("--motion-size");
  }
});

test("under reduced motion Settings and its scrim are there and gone at once", async () => {
  type Emulating = { send: (method: string, params: object) => Promise<unknown> };
  const motion = (value: "reduce" | "no-preference") =>
    (cdp() as unknown as Emulating).send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  await motion("reduce");
  document.documentElement.style.setProperty("--motion-size", "60s");
  try {
    const screen = await render(<Harness />);
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    await expect.element(dialog).toBeVisible();
    const element = dialog.element() as HTMLDialogElement;
    const moving = () =>
      element
        .getAnimations({ subtree: true })
        .filter(({ effect }) => (effect as KeyframeEffect).target === element);
    expect(moving()).toHaveLength(0);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => element.childElementCount).toBe(0);
    expect(moving()).toHaveLength(0);
  } finally {
    document.documentElement.style.removeProperty("--motion-size");
    await motion("no-preference");
  }
});

test("a section's icon is quiet until it is the one shown, and then as strong as its name", async () => {
  const screen = await render(<Harness />);
  const sections = screen.getByRole("navigation", { name: "Sections" }).getByRole("button");
  await expect.element(sections.first()).toBeVisible();
  await settled();
  const root = getComputedStyle(document.documentElement);
  const probe = document.body.appendChild(document.createElement("i"));
  const ink = (role: string) => {
    probe.style.color = root.getPropertyValue(`--color-${role}`);
    return getComputedStyle(probe).color;
  };
  const inks = sections
    .elements()
    .map((one) => getComputedStyle(one.querySelector("[data-icon]") as Element).color);
  expect(inks).toEqual([ink("fg"), ...inks.slice(1).map(() => ink("fg-dim"))]);
  probe.remove();
});

test("Escape in an open menu closes the menu and leaves Settings open", async () => {
  const screen = await render(<Harness />);
  await screen.getByRole("button", { name: "Grid Layout: Rows" }).click();
  const menu = screen.getByRole("listbox", { name: "Grid Layout" });
  await expect.element(menu).toBeVisible();
  const opened = menu.element();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => opened.matches(":popover-open")).toBe(false);
  const dialog = screen.getByRole("dialog", { name: "Settings" }).element() as HTMLDialogElement;
  expect(dialog.open).toBe(true);
});

test("the filter narrows Settings to the rows that match, and says when none do", async () => {
  const screen = await render(<Harness />);
  const filter = screen.getByRole("searchbox", { name: "Find a setting" });
  await filter.fill("layout");
  await expect.element(screen.getByText("Grid Layout", { exact: true })).toBeVisible();
  expect(screen.getByText("Interface Size", { exact: true }).elements()).toHaveLength(0);

  await filter.fill("nothing like it");
  await expect
    .element(screen.getByText("Nothing Matches “nothing like it”", { exact: true }))
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Appearance" }).elements()).toHaveLength(0);
});

test("Settings fits the smallest window at the largest interface size", async () => {
  await page.viewport(624, 326);
  updatePreferences({ scale: 2 });
  const screen = await render(<Harness />);
  const dialog = screen.getByRole("dialog", { name: "Settings" });
  await expect.element(dialog).toBeVisible();
  const box = dialog.element().getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(624);
  expect(box.bottom).toBeLessThanOrEqual(326);
  const name = screen.getByRole("heading", { name: "Settings" }).element();
  expect(name.clientHeight).toBeGreaterThanOrEqual(name.scrollHeight);
});

test("the outline runs round the whole of Settings, and the list of sections stops inside it", async () => {
  await page.viewport(1100, 700);
  const screen = await render(<Harness />);
  const dialog = screen.getByRole("dialog", { name: "Settings" });
  await expect.element(dialog).toBeVisible();
  await settled();
  const drawn = getComputedStyle(dialog.element());
  const sides = ["top", "right", "bottom", "left"].map((side) =>
    drawn.getPropertyValue(`border-${side}`),
  );
  expect(sides).toEqual(Array(4).fill("2px solid rgb(0, 0, 0)"));
  expect(drawn.boxShadow).toBe("rgb(0, 0, 0) 4px 4px 0px 0px");

  const box = dialog.element().getBoundingClientRect();
  const rail = screen.getByRole("navigation", { name: "Sections" }).element();
  const { left, top, bottom } = rail.getBoundingClientRect();
  expect([left - box.left, top - box.top, box.bottom - bottom]).toEqual([2, 2, 2]);
});

test("each section is under its own name beside the close button, which has the focus first", async () => {
  await page.viewport(1100, 700);
  const screen = await render(<Harness />);
  const close = screen.getByRole("button", { name: "Close Settings", exact: true });
  await expect.element(close).toHaveFocus();
  const sections = screen.getByRole("navigation", { name: "Sections" }).getByRole("button");
  for (const name of ["Appearance", "Sources", "Destination Keys", "Tags", "Backups", "Trash"]) {
    await sections.filter({ hasText: name }).click();
    const heading = screen.getByRole("heading", { level: 3 });
    await expect.element(heading).toHaveTextContent(name);
    expect(heading.elements()).toHaveLength(1);
    expect(heading.element().getBoundingClientRect().top).toBeLessThan(
      close.element().getBoundingClientRect().bottom,
    );
  }
});

const SOURCES = [
  {
    id: 1,
    root: "D:Pictures",
    title: "Pictures",
    kind: "library" as const,
    addedAt: 0,
    rootFolderId: 1,
    reachable: true,
    itemCount: 6,
    totalBytes: 0,
    trashCount: 0,
  },
  {
    id: 2,
    root: "E:Archive",
    title: "Archive",
    kind: "library" as const,
    addedAt: 0,
    rootFolderId: 2,
    reachable: false,
    itemCount: 1,
    totalBytes: 0,
    trashCount: 0,
  },
];

/** Settings open on Sources, against two folders: one read, one on a drive that is away. */
async function onSources(removed: number[] = []) {
  mockIPC(
    (cmd, payload) => {
      if (cmd === "list_sources") return SOURCES;
      if (cmd === "folder_items") return items;
      if (cmd === "remove_source") {
        removed.push((payload as { id: number }).id);
        return { kind: "removed" };
      }
      return undefined;
    },
    { shouldMockEvents: true },
  );
  resetIndex();
  await loadIndex();
  const screen = await render(<Harness />);
  await screen.getByRole("button", { name: "Sources" }).click();
  return screen.getByRole("region", { name: "Sources" });
}

// These replace the dev mock's library, so they stay last.
test("Sources lists every folder read, and an offline one keeps remove but loses reveal", async () => {
  const section = await onSources();

  // Its path, its count and its kind: what only a source has.
  await expect.element(section.getByText("D:Pictures")).toBeVisible();
  await expect.element(section.getByText("6 files")).toBeVisible();
  await expect.element(section.getByText("1 file", { exact: true })).toBeVisible();
  await expect
    .element(section.getByRole("button", { name: "Kind of Pictures: Library", exact: true }))
    .toBeVisible();

  await expect
    .element(section.getByRole("button", { name: "Show Pictures in Explorer" }))
    .toBeVisible();
  await expect.element(section.getByRole("button", { name: "Remove Pictures" })).toBeVisible();
  // The folder is not there to open, so the reveal goes and the remove stays.
  expect(section.getByRole("button", { name: "Show Archive in Explorer" }).elements()).toHaveLength(
    0,
  );
  await expect.element(section.getByRole("button", { name: "Remove Archive" })).toBeVisible();
});

test("an offline source's kind and remove stand in the column of the rows above it", async () => {
  await page.viewport(1100, 700);
  const section = await onSources();
  const kind = (title: string) =>
    section.getByRole("button", { name: new RegExp(`^Kind of ${title}:`) });
  const remove = (title: string) => section.getByRole("button", { name: `Remove ${title}` });
  const left = (at: { element: () => Element }) => at.element().getBoundingClientRect().left;
  await expect.element(kind("Archive")).toBeVisible();
  await expect.element(remove("Archive")).toBeVisible();

  expect(left(kind("Archive"))).toBeCloseTo(left(kind("Pictures")), 0);
  expect(left(remove("Archive"))).toBeCloseTo(left(remove("Pictures")), 0);
});

test("only the source a walk is reading says Indexing, and only it gives up its kind", async () => {
  const section = await onSources();
  await watchWork();
  const kind = (title: string) =>
    section.getByRole("button", { name: new RegExp(`^Kind of ${title}:`) });
  const walking: Progress = {
    phase: "walking",
    pending: 4119,
    running: 1,
    failed: 0,
    completed: 2526,
    copies: [],
    exports: [],
    moves: [],
    deletes: [],
    walks: 0,
    walkedSource: 1,
    thumbed: [],
  };
  try {
    await emit("job-progress", walking);
    await expect.poll(() => section.element().textContent).toContain("Indexing 4,120…");
    expect(section.getByText(/Indexing/).elements()).toHaveLength(1);
    expect(kind("Pictures").query()).toBeNull();
    await expect.element(kind("Archive")).toBeVisible();

    await emit("job-progress", { ...walking, phase: "working", walkedSource: null });
    await expect.element(kind("Pictures")).toBeVisible();
    expect(section.getByText(/Indexing/).elements()).toHaveLength(0);
  } finally {
    resetWork();
  }
});

test("a source's name is a field where it stands, with no button of its own", async () => {
  const section = await onSources();

  expect(section.getByRole("button", { name: /^Rename/ }).elements()).toHaveLength(0);
  await section.getByRole("button", { name: "Pictures" }).click();
  await expect.element(section.getByRole("textbox", { name: "Rename Pictures" })).toBeVisible();
});

test("the section explains nothing: the rows are the count, and the warning waits for remove", async () => {
  const section = await onSources();
  await expect.element(section.getByText("D:Pictures")).toBeVisible();
  expect(section.getByText(/Added here/).elements()).toHaveLength(0);
  expect(section.getByText(/drops what Filmstrip knows/).elements()).toHaveLength(0);
});

test("pressing remove asks on the row, and Cancel or Escape puts the row back", async () => {
  const removed: number[] = [];
  const section = await onSources(removed);
  await section.getByRole("button", { name: "Remove Pictures" }).click();

  const question = section.getByRole("group", { name: /^Remove Pictures\?/ });
  await expect.element(question.getByText(/The folder and its files stay on disk\./)).toBeVisible();
  // The row stays whole over it; its kind, reveal and remove cannot be pressed meanwhile.
  await expect.element(section.getByText("Pictures", { exact: true })).toBeVisible();
  await expect.element(section.getByText("6 files")).toBeVisible();
  for (const name of [/^Kind of Pictures:/, "Show Pictures in Explorer", "Remove Pictures"]) {
    await expect.element(section.getByRole("button", { name })).toBeVisible();
    await expect.element(section.getByRole("button", { name })).toBeDisabled();
  }
  await expect.element(question.getByRole("button", { name: "Cancel" })).toHaveFocus();
  expect(removed).toEqual([]);

  await question.getByRole("button", { name: "Cancel" }).click();
  await expect.element(section.getByRole("button", { name: "Remove Pictures" })).toHaveFocus();

  await section.getByRole("button", { name: "Remove Pictures" }).click();
  await expect.element(section.getByRole("group", { name: /^Remove Pictures\?/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(section.getByRole("button", { name: "Remove Pictures" })).toHaveFocus();
  // Escape answered the question, so it does not also put Settings away.
  await expect.element(section).toBeVisible();
  expect(removed).toEqual([]);
});

test("Remove Source is the answer that removes it", async () => {
  const removed: number[] = [];
  const section = await onSources(removed);
  await section.getByRole("button", { name: "Remove Pictures" }).click();
  await section.getByRole("button", { name: "Remove Source" }).click();
  await expect.poll(() => removed).toEqual([1]);
});

test("Sources sits under Library, and is headed by its name", async () => {
  const section = await onSources();
  await expect
    .element(section.getByRole("heading", { name: "Sources", exact: true }))
    .toBeVisible();
  // A group's heading, then the name of each section under it, in the order the rail draws them.
  const rail = [...document.querySelectorAll("dialog nav > p, dialog nav button .truncate")].map(
    (entry) => entry.textContent,
  );
  expect(rail.indexOf("Library")).toBeGreaterThan(rail.indexOf("Appearance"));
  expect(rail.indexOf("Sources")).toBeGreaterThan(rail.indexOf("Library"));
});

test("the close button names Esc, and not while a question on a row has it", async () => {
  await page.viewport(1100, 700);
  const section = await onSources([]);
  const close = page.getByRole("button", { name: "Close Settings", exact: true });
  await close.hover();
  await expect.element(close).toHaveAttribute("title", "Close Settings · Esc");

  await section.getByRole("button", { name: "Remove Pictures" }).click();
  await expect.element(section.getByRole("button", { name: "Remove Source" })).toBeVisible();
  await expect.poll(() => document.activeElement?.closest("[data-question]")).not.toBeNull();
  await close.hover();
  await expect.element(close).toHaveAttribute("title", "Close Settings");
});

test("Escape or Enter in a source's name field leaves the field alone, with the keyboard on the name", async () => {
  const section = await onSources();
  const name = section.getByRole("button", { name: "Pictures", exact: true });
  const field = section.getByRole("textbox", { name: "Rename Pictures" });
  for (const key of ["{Escape}", "{Enter}"]) {
    await name.click();
    await expect.element(field).toHaveFocus();
    await userEvent.keyboard(key);
    await expect.element(field).not.toBeInTheDocument();
    await expect.element(name).toHaveFocus();
    await expect.element(section).toBeVisible();
  }
});
