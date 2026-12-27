import boldCss from "@phosphor-icons/web/bold/style.css?raw";
import fillCss from "@phosphor-icons/web/fill/style.css?raw";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { withoutGlyphs } from "../dev/words";
import { Band } from "./Band";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { DismissButton } from "./DismissButton";
import { Dropdown } from "./Dropdown";
import { Glyph } from "./Glyph";
import { GLYPHS } from "./glyphs";
import { Line } from "./Line";
import { restingBox } from "./Still";
import { TILE_FRAME, TileFace } from "./TileFace";
import { markSizes, tileFit } from "./tile-fit";

/** The codepoint Phosphor's own stylesheet gives an icon in one family. */
function codeIn(css: string, family: string, icon: string) {
  const at = css.indexOf(`.${family}.ph-${icon}:before`);
  const match = at < 0 ? null : css.slice(at).match(/content:\s*"\\([0-9a-f]+)"/);
  return match?.[1] === undefined ? undefined : Number.parseInt(match[1], 16);
}

test("every glyph is the Phosphor icon it names, in both families", () => {
  for (const [name, { icon, code }] of Object.entries(GLYPHS)) {
    expect(codeIn(boldCss, "ph-bold", icon), `${name} outlined`).toBe(code);
    expect(codeIn(fillCss, "ph-fill", icon), `${name} filled`).toBe(code);
  }
});

test("a glyph draws from a bundled face, one square across, even inside capitals", async () => {
  const folder = String.fromCodePoint(GLYPHS.folder.code);
  for (const face of ["Phosphor-Bold", "Phosphor-Fill"]) {
    const faces = await document.fonts.load(`18px "${face}"`, folder);
    expect(faces.length, face).toBeGreaterThan(0);
  }
  const screen = await render(
    <span className="text-eyebrow uppercase">
      <Glyph name="folder" filled className="text-icon" />
    </span>,
  );
  const glyph = screen.container.querySelector(".glyph") as HTMLElement;
  expect(getComputedStyle(glyph).fontFamily).toMatch(/^"?Phosphor-Fill/);
  const ink = document.createRange();
  ink.selectNodeContents(glyph);
  await expect.poll(() => ink.getBoundingClientRect().width).toBeCloseTo(18, 0);
});

test("the tile in the pane has an eye and no words, whole at any width", async () => {
  const screen = await render(
    [24, 80, 240].map((width) => (
      <button key={width} type="button" className={TILE_FRAME} style={{ width, height: 120 }}>
        <TileFace
          current
          fit={tileFit({ width, height: 120, current: true, starred: false }, markSizes())}
        />
      </button>
    )),
  );
  const eyes = screen.getByRole("button").elements();
  expect(eyes.map((tile) => tile.querySelectorAll("[data-icon=eye]").length)).toEqual([1, 1, 1]);
  expect(eyes.map((tile) => withoutGlyphs(tile.textContent))).toEqual(["", "", ""]);
  // Centred on a tile narrower than itself, else 8px in from the corner.
  const from = eyes.map((tile) => {
    const eye = tile.querySelector("[data-icon=eye]")?.parentElement as HTMLElement;
    return Math.round(eye.getBoundingClientRect().left - tile.getBoundingClientRect().left);
  });
  expect(from).toEqual([-2, 8, 8]);
});

test("a label chip always shows its key, and a tag has none", async () => {
  const screen = await render(
    <>
      <Chip value="cairo" tagKey="location" />
      <Chip value="trips" inherited />
    </>,
  );
  await expect.element(screen.getByText("location", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("cairo", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("trips", { exact: true })).toBeVisible();
});

const LAYOUTS = [
  { value: "rows", label: "Rows" },
  { value: "squares", label: "Squares" },
] as const;

/** A dropdown that keeps what it is given, as its callers keep it in the preferences. */
function Choice({ onChange, align }: { onChange: (value: string) => void; align?: "end" }) {
  const [value, setValue] = useState<"rows" | "squares">("rows");
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: 80 }}>
      <Dropdown
        label="Layout"
        options={LAYOUTS}
        value={value}
        align={align}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
    </div>
  );
}

test("a dropdown names its choice, opens onto all of them, and reports the one picked", async () => {
  const chose = vi.fn();
  const screen = await render(<Choice onChange={chose} />);
  await screen.getByRole("button", { name: "Layout: Rows" }).click();
  const menu = screen.getByRole("listbox", { name: "Layout" });
  await expect.element(menu).toBeVisible();
  const opened = menu.element();
  await expect
    .element(menu.getByRole("option", { name: "Rows" }))
    .toHaveAttribute("aria-selected", "true");

  await menu.getByRole("option", { name: "Squares" }).click();
  expect(chose).toHaveBeenCalledWith("squares");
  await expect.poll(() => opened.matches(":popover-open")).toBe(false);
  await expect.element(screen.getByRole("button", { name: "Layout: Squares" })).toHaveFocus();
});

test("the keyboard opens a dropdown, moves through it, and Escape puts it away", async () => {
  const chose = vi.fn();
  const screen = await render(<Choice onChange={chose} />);
  const menu = screen.getByRole("listbox", { name: "Layout" });
  await userEvent.tab();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(menu.getByRole("option", { name: "Rows" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(chose).toHaveBeenCalledWith("squares");

  await userEvent.keyboard("{ArrowDown}");
  await expect.element(menu).toBeVisible();
  const opened = menu.element();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => opened.matches(":popover-open")).toBe(false);
  await expect.element(screen.getByRole("button", { name: "Layout: Squares" })).toHaveFocus();
});

test("an open menu sits just under its button, lined up with the edge it is given", async () => {
  const screen = await render(<Choice onChange={() => undefined} align="end" />);
  const button = screen.getByRole("button", { name: "Layout: Rows" });
  await button.click();
  const below = restingBox(button.element() as HTMLElement);
  const list = screen.getByRole("listbox", { name: "Layout" }).element();
  const menu = (list.closest("[popover]") as HTMLElement).getBoundingClientRect();
  expect(menu.top).toBeGreaterThanOrEqual(below.bottom);
  expect(menu.top - below.bottom).toBeLessThan(8);
  expect(Math.abs(menu.right - below.right)).toBeLessThan(1);
  expect(menu.width).toBeGreaterThanOrEqual(below.width);
});

test("a button keeps its label on one line, however little room it is given", async () => {
  const screen = await render(
    <div style={{ width: "5rem" }}>
      <Button glyph="plus" onClick={() => {}}>
        Add Source…
      </Button>
    </div>,
  );
  const button = screen.getByRole("button").element() as HTMLElement;
  const line = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) * 2;
  expect(button.getBoundingClientRect().height).toBeCloseTo(line, 0);
  // Narrower than the label, so what it cannot show it ends rather than wrapping.
  const label = button.querySelector(".truncate") as HTMLElement;
  expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
});

test("the Line and the Band put themselves away with the quiet dismiss: no ground and no ring at rest", async () => {
  const screen = await render(
    <>
      <Line glyph="done" sentence="Moved pyramid.jpg to People." onDismiss={() => {}} />
      <Band sentence="pyramid.jpg was not moved." onDismiss={() => {}} />
      <DismissButton label="Clear Selection" onClick={() => {}} />
    </>,
  );
  const rest = (element: Element) => {
    const style = getComputedStyle(element);
    return { ground: style.backgroundColor, ring: style.boxShadow };
  };
  const quiet = rest(screen.getByRole("button", { name: "Clear Selection" }).element());
  expect(quiet).toEqual({ ground: "rgba(0, 0, 0, 0)", ring: "none" });
  const dismisses = screen.getByRole("button", { name: "Dismiss" }).elements();
  expect(dismisses).toHaveLength(2);
  for (const dismiss of dismisses) expect(rest(dismiss)).toEqual(quiet);
});

test("an opened button stays raised-hi under the pointer, and loses its fill when disabled", async () => {
  const screen = await render(
    <>
      <span data-testid="opened" className="bg-raised-hi" />
      <Button expanded onClick={() => {}}>
        Hide Files
      </Button>
      <Button expanded disabled onClick={() => {}}>
        Show Files
      </Button>
    </>,
  );
  const ground = (element: Element) => getComputedStyle(element).backgroundColor;
  const opened = ground(screen.getByTestId("opened").element());
  const hide = screen.getByRole("button", { name: "Hide Files" });
  await userEvent.hover(hide);
  await expect.poll(() => ground(hide.element())).toBe(opened);

  const show = screen.getByRole("button", { name: "Show Files" });
  await userEvent.hover(show, { force: true });
  await expect.poll(() => ground(show.element())).toBe("rgba(0, 0, 0, 0)");
});

test("a disabled button keeps no fill, reads in fg-dim and takes no click", async () => {
  const clicked = vi.fn();
  const screen = await render(
    <>
      <span data-testid="off" className="text-fg-dim" />
      <Button kind="danger" disabled onClick={clicked}>
        Empty Trash…
      </Button>
      <Button disabled onClick={clicked}>
        Cancel
      </Button>
      <Button small disabled onClick={clicked}>
        Restore…
      </Button>
    </>,
  );
  const off = getComputedStyle(screen.getByTestId("off").element());
  for (const name of ["Empty Trash…", "Cancel", "Restore…"]) {
    const button = screen.getByRole("button", { name });
    await expect.element(button).toBeDisabled();
    await userEvent.hover(button, { force: true });
    const drawn = getComputedStyle(button.element());
    expect([drawn.backgroundColor, drawn.color], name).toEqual([off.backgroundColor, off.color]);
    await userEvent.click(button, { force: true });
  }
  expect(clicked).not.toHaveBeenCalled();
});
