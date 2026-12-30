import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../dev/places";
import { contrast, type Rgb } from "../lib/contrast";
import { Band } from "./Band";
import { Banner, LIST_HEADING, LIST_ROW, LIST_WHY, ListName, listRow } from "./Banner";
import { Button } from "./Button";
import { Line } from "./Line";
import { Question } from "./Question";
import { Segmented } from "./Segmented";
import { WorkLine } from "./WorkLine";

// A message is flat and only its buttons are raised, in every theme. DESIGN.md "Elevation & Depth".

const none = () => undefined;
const THEMES = ["dark", "light", "black"];

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

/** A colour as the browser paints it, read back from one canvas pixel. */
function painted(colour: string): Rgb {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2d canvas");
  context.fillStyle = colour;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}
const token = (role: string) =>
  painted(getComputedStyle(document.documentElement).getPropertyValue(`--color-${role}`).trim());
const ink = (element: Element) => painted(getComputedStyle(element).color);

/** The nearest ground behind an element, its own included. */
function ground(element: Element) {
  let at: Element | null = element;
  while (at && getComputedStyle(at).backgroundColor === "rgba(0, 0, 0, 0)") at = at.parentElement;
  return painted(getComputedStyle(at ?? document.body).backgroundColor);
}

const All = () => (
  <div className="flex w-[40rem] flex-col bg-panel">
    <Banner sentence="3 files stayed" retry={none} open onToggle={none} onDismiss={none}>
      <div className={`${listRow("control")} ${LIST_HEADING}`}>
        <span>Still in Trips</span>
        <span>Reason</span>
      </div>
      <div className={`${listRow("control")} ${LIST_ROW}`} data-testid="row">
        <ListName>ferry.jpg</ListName>
        <span className={LIST_WHY}>It is open in another app</span>
      </div>
    </Banner>
    <Question
      sentence="Trips holds 5 files"
      detail="Undo cannot bring them back."
      choices={[{ id: "a", label: "Move Files to Inbox", short: "Inbox", onChoose: none }]}
      choiceGlyph="moveTo"
      fold="Move Files to…"
      last={{ label: "Delete Files Too", onChoose: none }}
      box={{ label: "Always Move", checked: false, onChange: none }}
      onDismiss={none}
    />
    <Line
      glyph="done"
      sentence="Moved 3 files to Lisbon."
      action={<Button onClick={none}>Undo</Button>}
      onDismiss={none}
    />
    <Line glyph="undo" sentence="Nothing to undo." onDismiss={none} />
    <Band sentence="hotel.jpg stayed." detail="It is open." path="D:\Trips" onDismiss={none} />
    <WorkLine
      what="Copying to Lisbon"
      percent={40}
      cancel={{ label: "Cancel Copy", onCancel: none }}
    />
  </div>
);

const PRESSED = "button, a, input, label, [inert]";

test("in a message, a question and a line at the foot, nothing but a button casts a shadow", async () => {
  const screen = await render(<All />);
  const flat = [...screen.container.querySelectorAll("*")].filter((one) => !one.closest(PRESSED));
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    await settled();
    for (const one of flat) {
      expect(getComputedStyle(one).boxShadow, `${theme}: ${one.outerHTML}`).toBe("none");
    }
    for (const button of screen.getByRole("button", { name: /^(Retry|Undo|Delete)/ }).elements()) {
      expect(getComputedStyle(button).boxShadow).not.toBe("none");
    }
  }
});

test("a message is outlined as every surface is, and the lines between its rows are the quiet ones", async () => {
  const screen = await render(<All />);
  const message = screen.getByRole("region", { name: "Trips holds 5 files" }).element();
  const banner = screen.getByText("3 files stayed").element().closest(".rounded-overlay");
  const row = screen.getByTestId("row").element();
  const last = screen.getByText("Copying to Lisbon…").element().closest(".border-line");
  const width = getComputedStyle(document.documentElement).getPropertyValue("--outline").trim();
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    await settled();
    for (const one of [message, banner as Element, last as Element]) {
      const { borderTopColor, borderTopWidth } = getComputedStyle(one);
      expect(painted(borderTopColor), theme).toEqual(token("line"));
      expect(borderTopWidth).toBe(width);
    }
    expect(painted(getComputedStyle(row).borderTopColor), theme).toEqual(token("rule"));
    expect(getComputedStyle(row).borderTopWidth).toBe(width);
  }
});

test("red marks what stayed, green what is done, and a question and nothing to undo neither", async () => {
  const screen = await render(<All />);
  const OWN = ".glyph:not(button *)";
  const mark = (words: string) => {
    let at: Element | null = screen.getByText(words).element();
    while (at && !at.querySelector(OWN)) at = at.parentElement;
    return at?.querySelector(OWN) as Element;
  };
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    await settled();
    for (const [words, role] of [
      ["3 files stayed", "danger-ink"],
      ["hotel.jpg stayed.", "danger-ink"],
      ["Moved 3 files to Lisbon.", "add-ink"],
      ["Trips holds 5 files", "fg-mid"],
      ["Nothing to undo.", "fg-mid"],
    ] as const) {
      const glyph = mark(words);
      expect(ink(glyph), `${words} in ${theme}`).toEqual(token(role));
      expect(contrast(ink(glyph), ground(glyph)), `${words} in ${theme}`).toBeGreaterThan(3);
    }
  }
});

test("every word in a message can be read, a row's under the pointer too", async () => {
  const screen = await render(<All />);
  const row = screen.getByTestId("row");
  const walker = document.createTreeWalker(screen.container, NodeFilter.SHOW_TEXT);
  const words: Element[] = [];
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement;
    if (parent && !parent.closest("[inert], [aria-hidden], .sr-only")) words.push(parent);
  }
  expect(words.length).toBeGreaterThan(12);
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    for (const lit of [false, true]) {
      if (lit) await userEvent.hover(row);
      else await userEvent.unhover(row);
      await expect.poll(() => row.element().matches(":hover")).toBe(lit);
      await settled();
      for (const one of words) {
        const said = `${one.textContent} in ${theme}`;
        expect(contrast(ink(one), ground(one)), said).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test("the × is seen at rest and under the pointer, and says it has the keyboard", async () => {
  await render(<WorkLine what="Copying" percent={4} cancel={{ label: "Stop", onCancel: none }} />);
  const stop = page.getByRole("button", { name: "Stop" });
  const glyph = stop.element().querySelector(".glyph") as Element;
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    await userEvent.unhover(stop);
    await settled();
    expect(contrast(ink(glyph), token("panel")), theme).toBeGreaterThan(3);
    await userEvent.hover(stop);
    await expect.poll(() => stop.element().matches(":hover")).toBe(true);
    await settled();
    expect(contrast(ink(glyph), ground(stop.element())), theme).toBeGreaterThan(3);
  }
  await userEvent.tab();
  await expect.element(stop).toHaveFocus();
  expect(getComputedStyle(stop.element()).outlineStyle).toBe("solid");
});

test("answers that may stack do so only when their place is too narrow, and go back", async () => {
  const wide = (width: string) => (
    <div style={{ width }}>
      <Segmented
        label="Status"
        stacks
        options={[
          { value: "none", label: "No Status" },
          { value: "working", label: "Working" },
          { value: "done", label: "Complete" },
        ]}
        value="working"
        onChange={none}
      />
    </div>
  );
  const screen = await render(wide("30rem"));
  const rows = () =>
    new Set(
      [...screen.container.querySelectorAll("label")].map((one) => one.getBoundingClientRect().top),
    ).size;
  await expect.poll(rows).toBe(1);
  await screen.rerender(wide("11rem"));
  await expect.poll(rows).toBe(3);
  await screen.rerender(wide("30rem"));
  await expect.poll(rows).toBe(1);
});
