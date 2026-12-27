import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Chip } from "./Chip";
import { Dropdown } from "./Dropdown";
import { FilterField } from "./FilterField";
import { LabelField, LabelValueField } from "./LabelField";
import { Segmented } from "./Segmented";

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const ringOf = (element: Element) => {
  const style = getComputedStyle(element);
  return { width: style.outlineWidth, offset: style.outlineOffset, style: style.outlineStyle };
};

const outside = () => ({
  width: token("--focus-width"),
  offset: token("--focus-gap"),
  style: "solid",
});

/** A field's ring stands closer: it has no shadow to clear. */
const round = () => ({ ...outside(), offset: token("--focus-gap-field") });

const none = () => undefined;

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

/** A token as the browser paints it. */
const painted = (name: string) => {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
};

test("a focused field's ring is the focus colour in every theme, never the danger one", async () => {
  const screen = await render(<FilterField label="Filter" value="" onChange={none} />);
  await userEvent.tab();
  const field = screen.getByRole("searchbox", { name: "Filter" });
  await expect.element(field).toHaveFocus();
  for (const theme of ["dark", "light", "black"]) {
    document.documentElement.dataset.theme = theme;
    const { outlineColor, outlineStyle } = getComputedStyle(field.element());
    expect(outlineStyle).toBe("solid");
    expect(outlineColor, theme).toBe(painted("--color-focus"));
    expect(outlineColor, theme).not.toBe(painted("--color-danger"));
    expect(outlineColor, theme).not.toBe(painted("--color-danger-ink"));
  }
});

test("on the glass over a picture the ring keeps one colour, and a menu opened from it does not", async () => {
  document.documentElement.dataset.theme = "light";
  const screen = await render(
    <div className="glass" style={{ marginTop: 300 }}>
      <Dropdown
        label="Speed"
        options={[{ value: "1", label: "1×" }]}
        value="1"
        onChange={none}
        plate={{ active: false }}
      />
    </div>,
  );
  await userEvent.tab();
  const figure = screen.getByRole("button", { name: "Speed: 1×" });
  await expect.element(figure).toHaveFocus();
  const ring = (of: { element: () => Element }) => getComputedStyle(of.element()).outlineColor;
  await expect.poll(() => ring(figure)).toBe(painted("--color-focus-on-veil"));
  await userEvent.keyboard("{ArrowDown}");
  const option = screen.getByRole("option", { name: "1×" });
  await expect.element(option).toHaveFocus();
  await expect.poll(() => ring(option)).toBe(painted("--color-focus"));
});

test("a raised control's ring stands clear of its shadow", () => {
  const px = (name: string) => Number.parseFloat(token(name));
  expect(px("--focus-width")).toBe(3);
  expect(px("--focus-gap")).toBeGreaterThan(px("--raise"));
});

test("a split label chip draws the focus ring around the whole, at the focus width", async () => {
  const screen = await render(
    <Chip value="cairo" tagKey="location" onSearch={none} onRemove={none} onEdit={none} />,
  );
  await userEvent.tab();
  const chip = screen.container.querySelector("[data-chip]") as HTMLElement;
  expect(chip.contains(document.activeElement)).toBe(true);
  expect(ringOf(chip)).toEqual(outside());
});

test("a removable tag pill draws the focus ring at the focus width", async () => {
  const screen = await render(<Chip value="trips" onSearch={none} onRemove={none} />);
  await userEvent.tab();
  const chip = screen.container.querySelector("[data-chip]") as HTMLElement;
  expect(chip.contains(document.activeElement)).toBe(true);
  expect(ringOf(chip)).toEqual(outside());
});

test("Add Label's two halves draw one focus ring at the focus width", async () => {
  const screen = await render(
    <LabelField
      of="cairo"
      keyOffers={async () => []}
      valueOffers={async () => []}
      refuseKey={() => null}
      onAdd={async () => {}}
      onEcho={none}
    />,
  );
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  const key = screen.getByRole("combobox", { name: "Key" });
  await expect.element(key).toHaveFocus();
  expect(ringOf(key.element().closest("fieldset") as HTMLElement)).toEqual(round());
});

test("a label's value changed in place draws the focus ring at the focus width", async () => {
  const screen = await render(
    <LabelValueField tagKey="location" value="cairo" onCommit={none} onCancel={none} />,
  );
  const field = screen.getByRole("textbox", { name: "Value of location" });
  await expect.element(field).toHaveFocus();
  expect(ringOf(field.element().parentElement as HTMLElement)).toEqual(round());
});

test("a segmented option draws the focus ring inside itself, at the focus width", async () => {
  const screen = await render(
    <Segmented
      label="Kind"
      options={[
        { value: "a", label: "Pictures" },
        { value: "b", label: "Videos" },
      ]}
      value="a"
      onChange={none}
      size="chip"
    />,
  );
  await userEvent.tab();
  const radio = screen.getByRole("radio", { name: "Pictures" });
  await expect.element(radio).toHaveFocus();
  const width = token("--focus-width");
  expect(ringOf(radio.element().closest("label") as HTMLElement)).toEqual({
    width,
    offset: `-${width}`,
    style: "solid",
  });
});
