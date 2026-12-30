import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { painted } from "../dev/ink";
import { settled } from "../dev/places";
import { broken, past } from "../dev/room";
import { contrast } from "../lib/contrast";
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
  document.documentElement.style.fontSize = "";
});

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
      sentence="Trips holds 5 files. Where should they go?"
      detail="Undo cannot bring them back."
      choices={[{ id: "a", label: "Move Files to Inbox", short: "Inbox", onChoose: none }]}
      choiceGlyph="moveTo"
      fold="Move Files to…"
      last={{ label: "Delete Files Too", onChoose: none }}
      box={{ label: "Move Without Asking Next Time", checked: false, onChange: none }}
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
  const message = screen
    .getByRole("region", { name: "Trips holds 5 files. Where should they go?" })
    .element();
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
      ["Trips holds 5 files. Where should they go?", "fg-mid"],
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

/** The lines each word of what an element says is drawn on. */
function linesOf(element: Element) {
  const text = element.firstChild as Text;
  return [...text.data.matchAll(/\S+/g)].map(({ index, 0: word }) => {
    const range = document.createRange();
    range.setStart(text, index);
    range.setEnd(text, index + word.length);
    return { word, at: [...range.getClientRects()] };
  });
}

for (const [what, sentence, line] of [
  [
    "what was done",
    "Created Originals in Photographs.",
    <Line
      key="line"
      glyph="done"
      sentence="Created Originals in Photographs."
      action={<Button onClick={none}>Undo</Button>}
      onDismiss={none}
    />,
  ],
  [
    "what failed",
    "Photographs stayed.",
    <Band
      key="band"
      sentence="Photographs stayed."
      detail="Something in it is unfortunately open."
      path="D:\\Pictures\\2026\\Trips\\Cairo\\Rooftops at dusk"
      onDismiss={none}
    />,
  ],
  [
    "what failed among other things",
    "Photographs stayed.",
    <Band key="boxed" boxed sentence="Photographs stayed." onDismiss={none} />,
  ],
] as const) {
  test(`the line of ${what} breaks no word that fits its panel, and stands beside its glyph with room`, async () => {
    await page.viewport(900, 700);
    const within = (width: string) => <div style={{ width }}>{line}</div>;
    const screen = await render(within("10rem"));
    await Promise.all([...document.fonts].map((face) => face.load()));
    const rect = (element: Element) => element.getBoundingClientRect();
    const said = () => screen.getByText(sentence).element();
    const note = () => said().closest(".border-line") as HTMLElement;
    const glyph = () => note().querySelector(".glyph") as Element;
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    for (const rem of [16, 32]) {
      document.documentElement.style.fontSize = `${rem}px`;
      await screen.rerender(within("10rem"));
      await expect.poll(() => rect(note()).width).toBe(10 * rem);
      await expect.poll(() => rect(said()).top >= rect(dismiss.element()).bottom).toBe(true);
      for (const one of said().parentElement?.querySelectorAll(":scope > :not(.truncate)") ?? [])
        for (const { word, at } of linesOf(one)) {
          expect(at, word).toHaveLength(1);
          expect(at[0]?.right, word).toBeLessThanOrEqual(rect(note()).right);
        }
      expect(note().scrollWidth).toBe(note().clientWidth);
      expect(rect(dismiss.element()).right).toBeCloseTo(
        rect(note()).right - rem / 2 - Number.parseFloat(getComputedStyle(note()).borderRightWidth),
        0,
      );

      await screen.rerender(within("20rem"));
      await expect.poll(() => rect(said()).left > rect(glyph()).right).toBe(true);
      expect(rect(said()).right).toBeLessThanOrEqual(rect(dismiss.element()).left);
      expect(rect(said()).top).toBeLessThan(rect(dismiss.element()).bottom);
    }
  });
}

test("a line settles where a scrollbar decides whether its longest word has room", async () => {
  await page.viewport(900, 700);
  const sentence = "Could not undo “Renamed Holidays to Celebrations”. It is open in another app.";
  const line = (
    <Band sentence={sentence} action={<Button onClick={none}>Undo</Button>} onDismiss={none} />
  );
  const bar = 10;
  // This browser's scrollbars take no room. A float below `tall` stands in for one: like a
  // scrollbar, it narrows what is taller than that, and leaves the whole width to what is not.
  const within = (width: number, tall: number) => (
    <div style={{ width }}>
      <div style={{ float: "right", height: tall }} />
      <div style={{ float: "right", clear: "right", width: bar, height: 1000 }} />
      {line}
    </div>
  );
  const never = 2000;
  const screen = await render(within(400, never));
  await Promise.all([...document.fonts].map((face) => face.load()));
  const rect = (element: Element) => element.getBoundingClientRect();
  const said = () => screen.getByText(sentence).element();
  const note = () => said().closest(".border-line") as HTMLElement;
  const dismiss = screen.getByRole("button", { name: "Dismiss" });
  const under = () => rect(said()).top >= rect(dismiss.element()).bottom;

  const longest = Math.max(
    ...linesOf(said()).map(({ at }) => Math.max(...at.map(({ width }) => width))),
  );
  const room = rect(dismiss.element()).left - 8 - rect(said()).left;
  const width = Math.ceil(400 - room + longest) + 4;
  await screen.rerender(within(width, never));
  await expect.poll(under).toBe(false);
  const beside = rect(note()).height;
  await screen.rerender(within(width - bar, never));
  await expect.poll(under).toBe(true);
  expect(rect(note()).height).toBeLessThan(beside);

  await screen.rerender(within(width, beside - 1));
  await settled();
  expect([rect(note()).width, under()]).toEqual([width - bar, true]);
  await screen.rerender(within(width, beside));
  expect([rect(note()).width, under()]).toEqual([width, false]);
});

test("a word longer than its panel breaks, inside it", async () => {
  const long = "IMG_20260614_183422_a_very_long_name_with_nowhere_to_break.jpg";
  const screen = await render(
    <div style={{ width: "10rem" }}>
      <Line glyph="done" sentence={`Moved ${long}.`} onDismiss={none} />
    </div>,
  );
  const said = screen.getByText(/^Moved/).element();
  const note = said.closest(".border-line") as HTMLElement;
  expect(linesOf(said)[1]?.at.length).toBeGreaterThan(1);
  expect(note.scrollWidth).toBe(note.clientWidth);
  for (const { at } of linesOf(said))
    for (const { right } of at)
      expect(right).toBeLessThanOrEqual(note.getBoundingClientRect().right);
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

for (const rem of [16, 32]) {
  test(`work under way breaks no word in the narrowest navigation at ${rem / 0.16}%`, async () => {
    document.documentElement.style.fontSize = `${rem}px`;
    const cancel = { label: "Cancel", onCancel: none };
    const screen = await render(
      <div style={{ width: "calc(var(--frame-nav-min) - var(--outline))" }}>
        <WorkLine what="Exporting Photographs.zip" percent={100} cancel={cancel} />
        <WorkLine what="Deleting 12,604 files permanently" percent={100} cancel={cancel} />
        <WorkLine what="Moving 12,604 files back" percent={100} cancel={cancel} />
        <WorkLine what="Indexing 412,360" percent={100} />
      </div>,
    );
    await Promise.all([...document.fonts].map((face) => face.load()));
    await settled();
    expect(broken(screen.container)).toEqual([]);
    expect(past(screen.container)).toEqual([]);
  });
}
