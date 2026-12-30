import { afterEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../dev/places";
import { Dropdown } from "./Dropdown";
import type { Kind } from "./kinds";
import { Menu, type MenuFacts, type MenuGroups, useContextMenu } from "./Menu";

const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** One element with a right-click menu, placed where the test says. */
function Surface({
  groups,
  facts,
  at = { left: 40, top: 40 },
}: {
  groups: MenuGroups;
  facts?: MenuFacts;
  at?: { left?: number; top?: number; right?: number; bottom?: number };
}) {
  const context = useContextMenu();
  return (
    <>
      <button
        type="button"
        style={{ position: "fixed", width: 120, height: 80, ...at }}
        onContextMenu={(event) => context.open(event, "Thing", { groups, facts })}
      >
        thing
      </button>
      {context.menu}
    </>
  );
}

const rows = (onSelect = () => {}): MenuGroups => [
  [{ id: "a", label: "Full Screen", glyph: "fullScreen", onSelect }],
  [],
  [
    { id: "b", label: "Copy", glyph: "copy", onSelect },
    { id: "c", label: "Delete", glyph: "trash", kind: "danger", onSelect },
  ],
];

async function openByKeyboard(screen: Awaited<ReturnType<typeof render>>) {
  const thing = screen.getByRole("button", { name: "thing" });
  (thing.element() as HTMLElement).focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  const menu = screen.getByRole("menu", { name: "Thing" });
  await expect.element(menu).toBeVisible();
  await settled();
  return { thing: thing.element().getBoundingClientRect(), menu };
}

test("a menu is the drawn shape: 14rem wide, 2rem rows, one rule between groups that hold something", async () => {
  await page.viewport(1000, 700);
  const screen = await render(<Surface groups={rows()} />);
  const { menu } = await openByKeyboard(screen);
  const box = menu.element().getBoundingClientRect();
  expect(box.width).toBeCloseTo(14 * rem(), 0);
  const [first] = menu.getByRole("menuitem").elements();
  expect(first?.getBoundingClientRect().height).toBeCloseTo(2 * rem(), 0);
  // The empty group between the other two leaves no second rule behind.
  expect(menu.element().querySelectorAll("hr")).toHaveLength(1);
  expect(getComputedStyle(menu.element()).backgroundColor).toBe(hexToRgb(token("--color-card")));
});

test("the ⋯ menu wears the same shape", async () => {
  const screen = await render(<Menu label="More" glyph="more" groups={rows()} align="start" />);
  await screen.getByRole("button", { name: "More" }).click();
  const menu = screen.getByRole("menu", { name: "More" });
  await expect.element(menu).toBeVisible();
  await settled();
  expect(menu.element().getBoundingClientRect().width).toBeCloseTo(14 * rem(), 0);
  expect(getComputedStyle(menu.element()).backgroundColor).toBe(hexToRgb(token("--color-card")));
});

test("a right-click opens the menu where the pointer is", async () => {
  await page.viewport(1000, 700);
  const screen = await render(<Surface groups={rows()} />);
  const thing = screen.getByRole("button", { name: "thing" });
  await thing.click({ button: "right" });
  const menu = screen.getByRole("menu", { name: "Thing" });
  await expect.element(menu).toBeVisible();
  await settled();
  const box = thing.element().getBoundingClientRect();
  const opened = menu.element().getBoundingClientRect();
  // Playwright clicks the middle of the element.
  expect(opened.left).toBeCloseTo(box.left + box.width / 2, 0);
  expect(opened.top).toBeCloseTo(box.top + box.height / 2, 0);
});

test("the keyboard's menu meets the element's left edge, one tile-gap clear of its ring", async () => {
  await page.viewport(1000, 700);
  const screen = await render(<Surface groups={rows()} />);
  const { thing, menu } = await openByKeyboard(screen);
  const opened = menu.element().getBoundingClientRect();
  const ring = Number.parseFloat(token("--focus-width")) + Number.parseFloat(token("--focus-gap"));
  expect(opened.left).toBeCloseTo(thing.left, 0);
  expect(opened.top - thing.bottom).toBeCloseTo(ring + 0.375 * rem(), 0);
});

test("with no room below it flips above the element, and at the window's edge slides along it", async () => {
  await page.viewport(1000, 700);
  const screen = await render(<Surface groups={rows()} at={{ right: 8, bottom: 8 }} />);
  const { thing, menu } = await openByKeyboard(screen);
  const opened = menu.element().getBoundingClientRect();
  const ring = Number.parseFloat(token("--focus-width")) + Number.parseFloat(token("--focus-gap"));
  expect(thing.bottom + ring + opened.height).toBeGreaterThan(window.innerHeight);
  expect(thing.top - opened.bottom).toBeCloseTo(ring + 0.375 * rem(), 0);
  // A tile-inset from the window's edge, and the shadow's own depth inside that.
  expect(opened.right).toBeCloseTo(window.innerWidth - 0.5 * rem() - 4, 0);
  expect(opened.width).toBeCloseTo(14 * rem(), 0);
});

test("Escape closes it and the focus goes back; a choice runs and the focus goes back too", async () => {
  const chosen = vi.fn();
  const screen = await render(<Surface groups={rows(chosen)} />);
  const thing = screen.getByRole("button", { name: "thing" });
  await openByKeyboard(screen);
  await expect.element(screen.getByRole("menuitem", { name: "Full Screen" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("menu", { name: "Thing" })).not.toBeInTheDocument();
  await expect.element(thing).toHaveFocus();

  await openByKeyboard(screen);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(chosen).toHaveBeenCalledOnce();
  await expect.element(thing).toHaveFocus();
});

test("a menu with nothing in it opens nothing", async () => {
  const screen = await render(<Surface groups={[[], []]} />);
  await screen.getByRole("button", { name: "thing" }).click({ button: "right" });
  await new Promise((settle) => setTimeout(settle, 100));
  expect(screen.getByRole("menu").elements()).toHaveLength(0);
});

const painted = (value: string) => {
  const probe = document.createElement("i");
  probe.style.color = value;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
};

test("it is outlined on all four sides in the colour of its hard shadow, in every theme", async () => {
  const screen = await render(<Surface groups={rows()} />);
  const { menu } = await openByKeyboard(screen);
  try {
    for (const theme of ["dark", "light", "black"]) {
      document.documentElement.dataset.theme = theme;
      const line = painted("var(--color-line)");
      const drawn = getComputedStyle(menu.element());
      for (const side of ["top", "right", "bottom", "left"]) {
        expect(drawn.getPropertyValue(`border-${side}-color`), `${side} in ${theme}`).toBe(line);
        expect(drawn.getPropertyValue(`border-${side}-width`)).toBe("2px");
      }
      expect(drawn.boxShadow).toBe(`${line} 4px 4px 0px 0px`);
      expect(drawn.borderRadius).toBe("12px");
    }
  } finally {
    delete document.documentElement.dataset.theme;
  }
});

test("what an option does colours its icon alone, over the same grey as every other", async () => {
  const kinds = ["add", "favourite", "tag", "move", "danger"] as const;
  const act = (kind?: Kind) => ({
    id: kind ?? "none",
    label: kind ?? "none",
    glyph: "folder" as const,
    kind,
    onSelect: () => {},
  });
  const screen = await render(<Surface groups={[[act(), ...kinds.map(act)]]} />);
  const { menu } = await openByKeyboard(screen);
  const option = (name: string) => menu.getByRole("menuitem", { name }).element();
  const icon = (name: string) =>
    getComputedStyle(option(name).querySelector(".glyph") as Element).color;
  expect(icon("none")).toBe(painted("var(--color-fg-mid)"));
  for (const kind of kinds) {
    expect(getComputedStyle(option(kind)).color).toBe(painted("var(--color-fg)"));
    expect(icon(kind)).toBe(painted(`var(--color-${kind}-ink)`));
    await userEvent.hover(option(kind));
    expect(getComputedStyle(option(kind)).backgroundColor).toBe(painted("var(--color-chosen)"));
    expect(icon(kind)).toBe(painted(`var(--color-${kind}-ink)`));
  }
});

const DAHAB: MenuFacts = {
  name: "Dahab",
  glyph: "source",
  mark: "Source",
  lines: [
    ["3 folders", "41 files"],
    ["136,410 files in all", "1.27 TB"],
  ],
};

test("facts stand over the options: the arrows pass them and they are the menu's description", async () => {
  await page.viewport(1000, 700);
  const screen = await render(<Surface groups={rows()} facts={DAHAB} />);
  const { menu } = await openByKeyboard(screen);
  await expect
    .element(menu)
    .toHaveAccessibleDescription(
      /^Dahab\s+Source\s+3 folders\s*, 41 files\s+136,410 files in all\s*, 1\.27 TB$/,
    );
  await expect.element(menu.getByRole("menuitem").first()).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(menu.getByRole("menuitem").first()).toHaveFocus();
  await userEvent.keyboard("{Home}{ArrowDown}");
  await expect.element(menu.getByRole("menuitem", { name: "Copy" })).toHaveFocus();

  // It meets the outline on three sides, over the first option, each line of figures whole.
  const box = menu.element().getBoundingClientRect();
  const block = menu.getByText("Dahab").element().closest("div") as HTMLElement;
  const facts = block.getBoundingClientRect();
  expect([facts.left - box.left, facts.top - box.top, box.right - facts.right]).toEqual([2, 2, 2]);
  expect(facts.bottom).toBeLessThan(
    menu.getByRole("menuitem").first().element().getBoundingClientRect().top,
  );
  expect(block.querySelectorAll(".upright")).toHaveLength(2);
  const [, ...lines] = [...block.querySelectorAll("p")].map((line) => line.clientHeight);
  expect(lines).toEqual([rem(), rem()]);
});

test("a long name in the facts is cut before the word at its end is", async () => {
  const name = "Photos from the old phone, before it was wiped and sold";
  const screen = await render(<Surface groups={rows()} facts={{ ...DAHAB, name }} />);
  const { menu } = await openByKeyboard(screen);
  const said = menu.getByText(name).element();
  expect(said.scrollWidth).toBeGreaterThan(said.clientWidth);
  const mark = menu.getByText("Source", { exact: true }).element();
  expect(mark.scrollWidth).toBeLessThanOrEqual(mark.clientWidth);
  expect(menu.element().scrollWidth).toBeLessThanOrEqual(menu.element().clientWidth);
});

function hexToRgb(hex: string) {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}

test("a row's quieter words are cut before its label is", async () => {
  const screen = await render(
    <Surface
      groups={[
        [
          {
            id: "pick",
            label: "Sorting Box",
            detail: "Photos from the old phone, before it was wiped and sold",
            glyph: "sortingBox",
            onSelect: () => {},
          },
        ],
      ]}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "thing" }), { button: "right" });
  const row = screen.getByRole("menuitem").element();
  const [label, detail] = [...row.querySelectorAll<HTMLElement>("span.truncate")];
  expect(label?.textContent).toBe("Sorting Box");
  expect(label && label.scrollWidth <= label.clientWidth).toBe(true);
  expect(detail && detail.scrollWidth > detail.clientWidth).toBe(true);
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
});

test("a long label with quieter words is cut at the row's edge rather than spilling past it", async () => {
  const screen = await render(
    <Surface
      groups={[
        [
          {
            id: "pick",
            label: "Photos from the old phone, before it was wiped and sold",
            detail: "Incoming",
            glyph: "sortingBox",
            onSelect: () => {},
          },
        ],
      ]}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "thing" }), { button: "right" });
  const row = screen.getByRole("menuitem").element();
  const [label] = [...row.querySelectorAll<HTMLElement>("span.truncate")];
  expect(label && label.scrollWidth > label.clientWidth).toBe(true);
  const inner =
    row.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(row).paddingRight);
  expect(label?.getBoundingClientRect().right).toBeLessThanOrEqual(inner + 0.5);
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
});

const root = document.documentElement;
type Emulating = { send: (method: string, params: object) => Promise<unknown> };
const motion = (value: "reduce" | "no-preference") =>
  (cdp() as unknown as Emulating).send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });
afterEach(async () => {
  root.style.removeProperty("--motion-quick");
  await motion("no-preference");
});

const moving = (element: Element) =>
  element
    .getAnimations()
    .map((animation) => (animation as CSSTransition).transitionProperty)
    .filter((property) => ["opacity", "scale"].includes(property))
    .sort();
const end = (element: Element) => {
  for (const animation of element.getAnimations()) animation.finish();
};

test("a menu fades and grows in from where it was asked for, and fades out before it goes", async () => {
  root.style.setProperty("--motion-quick", "60s");
  const screen = await render(<Surface groups={rows()} />);
  const thing = screen.getByRole("button", { name: "thing" });
  await thing.click({ button: "right" });
  const menu = screen.getByRole("menu", { name: "Thing" });
  await expect.element(menu).toBeInTheDocument();
  const element = menu.element() as HTMLElement;
  expect(moving(element)).toEqual(["opacity", "scale"]);
  expect(Number(getComputedStyle(element).scale)).toBeLessThan(1);
  expect(getComputedStyle(element).transformOrigin).toBe("0px 0px");
  end(element);

  await userEvent.keyboard("{Escape}");
  await expect.poll(() => element.matches(":popover-open")).toBe(false);
  await expect.element(thing).toHaveFocus();
  expect(moving(element)).toEqual(["opacity", "scale"]);
  expect(getComputedStyle(element).display).toBe("flex");
  // What is on its way out takes no click meant for what is under it.
  expect(getComputedStyle(element).pointerEvents).toBe("none");
  end(element);
  await expect.element(menu).not.toBeInTheDocument();
});

test("a menu asked for again while it fades out stays", async () => {
  root.style.setProperty("--motion-quick", "60s");
  const screen = await render(<Surface groups={rows()} />);
  const thing = screen.getByRole("button", { name: "thing" });
  await thing.click({ button: "right" });
  const menu = screen.getByRole("menu", { name: "Thing" });
  await expect.element(menu).toBeInTheDocument();
  const element = menu.element();
  end(element);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => element.matches(":popover-open")).toBe(false);

  await thing.click({ button: "right" });
  await expect.poll(() => menu.element().matches(":popover-open")).toBe(true);
  end(menu.element());
  await settled();
  expect(menu.element().matches(":popover-open")).toBe(true);
});

test("under reduced motion a menu is there and gone at once", async () => {
  await motion("reduce");
  root.style.setProperty("--motion-quick", "60s");
  const screen = await render(<Surface groups={rows()} />);
  await screen.getByRole("button", { name: "thing" }).click({ button: "right" });
  const menu = screen.getByRole("menu", { name: "Thing" });
  await expect.element(menu).toBeVisible();
  const element = menu.element();
  expect(element.getAnimations()).toHaveLength(0);
  expect(getComputedStyle(element).opacity).toBe("1");
  await userEvent.keyboard("{Escape}");
  await expect.element(menu).not.toBeInTheDocument();
});

const ORDER = [
  { value: "name", label: "Name" },
  { value: "date", label: "Date" },
  { value: "size", label: "Size" },
];

test("the choice already made is the bold one and ends in a tick", async () => {
  await render(<Dropdown label="Sort" options={ORDER} value="date" onChange={() => {}} />);
  await page.getByRole("button", { name: /^Sort/ }).click();
  const all = page.getByRole("option");
  await expect.element(all.first()).toBeVisible();
  // The option under the pointer has the same ground, and still neither the weight nor the tick.
  await userEvent.hover(all.first());
  const told = all.elements().map((one) => ({
    weight: getComputedStyle(one).fontWeight,
    tick: one.querySelector('[data-icon="check"]') !== null,
  }));
  expect(told).toEqual([
    { weight: "600", tick: false },
    { weight: "800", tick: true },
    { weight: "600", tick: false },
  ]);
  const [, chosen] = all.elements();
  await settled();
  const tick = chosen?.querySelector('[data-icon="check"]')?.getBoundingClientRect();
  const row = chosen?.getBoundingClientRect();
  expect((row?.right ?? 0) - (tick?.right ?? 0)).toBeCloseTo(0.5 * rem(), 0);
});

test("a menu that only just fits under its button opens over it, since its shadow would not", async () => {
  await page.viewport(800, 480);
  const hung = (top: number) => (
    <div style={{ position: "fixed", left: 40, top }}>
      <Dropdown label="Sort" options={ORDER} value="date" onChange={() => {}} />
    </div>
  );
  const screen = await render(hung(40));
  const button = page.getByRole("button", { name: /^Sort/ });
  await button.click();
  const list = page.getByRole("listbox", { name: "Sort" });
  await expect.element(list).toBeVisible();
  const menu = list.element().closest("[popover]") as HTMLElement;
  await settled();
  const [height, foot] = [menu.offsetHeight, menu.getBoundingClientRect().bottom - 40];
  await userEvent.keyboard("{Escape}");

  // The lowest its button can be with the shadow in the window, then a pixel under that.
  for (const [top, under] of [
    [480 - 4 - foot, true],
    [480 - 4 - foot + 1, false],
  ] as const) {
    await settled();
    await screen.rerender(hung(top));
    await button.click();
    await expect.poll(() => menu.matches(":popover-open")).toBe(true);
    await settled();
    const box = menu.getBoundingClientRect();
    expect(box.height).toBeCloseTo(height, 0);
    expect(box.top > top, `from ${top}`).toBe(under);
    expect(box.bottom + 4).toBeLessThanOrEqual(480);
    await userEvent.keyboard("{Escape}");
  }
});

const LONG = "Pictures from the long weekend at grandmother's house in Alexandria and after it";

test("a dropdown says the whole of a choice it cuts, on its button and in its list, and of no other", async () => {
  await page.viewport(320, 480);
  await render(
    <div style={{ width: 200 }}>
      <Dropdown
        label="Folder"
        options={[
          { value: "long", label: LONG },
          { value: "short", label: "Lisbon" },
        ]}
        value="long"
        onChange={() => {}}
      />
    </div>,
  );
  const button = page.getByRole("button", { name: /^Folder:/ });
  const shown = button.getByText(LONG);
  await userEvent.hover(shown);
  await expect.element(shown).toHaveAttribute("title", LONG);
  await button.click();
  const option = page.getByRole("option", { name: LONG }).getByText(LONG);
  await userEvent.hover(option);
  await expect.element(option).toHaveAttribute("title", LONG);
  const whole = page.getByRole("option", { name: "Lisbon" }).getByText("Lisbon");
  await userEvent.hover(whole);
  await expect.element(option).not.toHaveAttribute("title");
  expect(whole.element().hasAttribute("title")).toBe(false);
});

test("a steady dropdown is as wide on each choice, names only the one it is on, and can be off", async () => {
  const KIND = [
    { value: "library", label: "Library" },
    { value: "sorting", label: "Sorting Box" },
  ];
  const kind = (value: string, disabled = false) => (
    <Dropdown
      label="Kind"
      steady
      disabled={disabled}
      options={KIND}
      value={value}
      onChange={() => {}}
    />
  );
  const width = () => page.getByRole("button").element().getBoundingClientRect().width;
  const screen = await render(kind("library"));
  await expect
    .element(page.getByRole("button", { name: "Kind: Library", exact: true }))
    .toBeVisible();
  const library = width();
  await screen.rerender(kind("sorting"));
  await expect
    .element(page.getByRole("button", { name: "Kind: Sorting Box", exact: true }))
    .toBeVisible();
  expect(width()).toBe(library);
  await screen.rerender(kind("sorting", true));
  await expect.element(page.getByRole("button")).toBeDisabled();
  (page.getByRole("button").element() as HTMLElement).click();
  expect(page.getByRole("listbox").query()).toBeNull();
});
