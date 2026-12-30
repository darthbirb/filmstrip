import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { WindowBar } from "./WindowBar";

function recordIPC({ maximized = false } = {}) {
  const commands: string[] = [];
  mockIPC(
    (cmd) => {
      commands.push(cmd);
      return cmd === "plugin:window|is_maximized" ? maximized : undefined;
    },
    { shouldMockEvents: true },
  );
  return commands;
}

afterEach(() => {
  document.documentElement.style.fontSize = "";
});

test("each caption button asks Tauri for its action", async () => {
  const commands = recordIPC();
  const screen = await render(<WindowBar />);
  for (const name of ["Minimise", "Maximise", "Close"]) {
    await screen.getByRole("button", { name }).click();
  }
  expect(commands).toEqual(
    expect.arrayContaining([
      "plugin:window|minimize",
      "plugin:window|toggle_maximize",
      "plugin:window|close",
    ]),
  );
});

test("the gear opens Settings, and says so while it is open", async () => {
  recordIPC();
  const opened = vi.fn();
  const screen = await render(<WindowBar onSettings={opened} settingsOpen />);
  const gear = screen.getByRole("button", { name: "Settings" });
  await expect.element(gear).toHaveAttribute("aria-haspopup", "dialog");
  await expect.element(gear).toHaveAttribute("aria-expanded", "true");
  await gear.click();
  expect(opened).toHaveBeenCalledOnce();
});

test("a maximised window offers Restore instead", async () => {
  recordIPC({ maximized: true });
  const screen = await render(<WindowBar />);
  await expect.element(screen.getByRole("button", { name: "Restore Down" })).toBeInTheDocument();
});

test("the bar dims while another window has focus", async () => {
  recordIPC();
  const screen = await render(<WindowBar />);
  const close = screen.getByRole("button", { name: "Close" }).element();
  const colour = () => getComputedStyle(close).color;
  // A token as the browser paints it, so its spelling in the stylesheet does not matter.
  const token = (name: string) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const painted = getComputedStyle(probe).color;
    probe.remove();
    return painted;
  };
  // Rest the pointer on the bar itself, so no button is hovered.
  await userEvent.hover(screen.getByRole("banner"));

  await expect.poll(colour).toBe(token("--color-fg-mid"));
  await emit("tauri://blur");
  await expect.poll(colour).toBe(token("--color-fg-faint"));
  await emit("tauri://focus");
  await expect.poll(colour).toBe(token("--color-fg-mid"));
});

test("the name is set in the bundled Archivo", async () => {
  recordIPC();
  const faces = await document.fonts.load("800 14px Archivo", "Filmstrip");
  expect(faces.length).toBeGreaterThan(0);
  const screen = await render(<WindowBar />);
  const name = screen.getByText("Filmstrip").element();
  expect(getComputedStyle(name).fontFamily).toMatch(/^"?Archivo/);
  expect(getComputedStyle(name).fontWeight).toBe("800");
});

test("the bar is sized in rem, so it follows the text size", async () => {
  recordIPC();
  await page.viewport(1280, 800);
  const screen = await render(<WindowBar />);
  const bar = screen.getByRole("banner").element();
  const mark = screen.getByRole("presentation").element();
  expect(bar.getBoundingClientRect().height).toBe(48);
  expect(mark.getBoundingClientRect().height).toBe(24);
  document.documentElement.style.fontSize = "24px";
  expect(bar.getBoundingClientRect().height).toBe(72);
  expect(mark.getBoundingClientRect().height).toBe(36);
});

test("in a window short for its text the bar gives up height, never what the field needs", async () => {
  recordIPC();
  await page.viewport(640, 480);
  const screen = await render(<WindowBar search={<div data-testid="search" />} />);
  const height = (element: Element) => element.getBoundingClientRect().height;
  const bar = screen.getByRole("banner").element();
  expect(height(bar)).toBe(48);
  document.documentElement.style.fontSize = "32px";
  expect(height(bar)).toBe(72);
  expect(height(screen.getByTestId("search").element())).toBeLessThan(height(bar) - 2);
});

test("every caption glyph is one size, on a line that ends the bar", async () => {
  recordIPC();
  const screen = await render(<WindowBar onSettings={() => undefined} />);
  const sizes = screen
    .getByRole("button")
    .elements()
    .map((button) => getComputedStyle(button.querySelector(".glyph") as Element).fontSize);
  expect(sizes).toEqual(["16px", "16px", "16px", "16px"]);
  const { borderBottomWidth } = getComputedStyle(screen.getByRole("banner").element());
  expect(borderBottomWidth).toBe("2px");
});

test("nothing is cut off in the narrowest window", async () => {
  recordIPC();
  await page.viewport(480, 326);
  const screen = await render(<WindowBar onSettings={() => undefined} />);
  const bar = screen.getByRole("banner").element();
  expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
  for (const button of screen.getByRole("button").elements()) {
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(480);
  }
});

test("the name beside the mark is whole or gone, never under the field, which narrows first", async () => {
  recordIPC();
  const screen = await render(
    <WindowBar
      search={<div data-testid="search" className="h-full w-full" />}
      onSettings={() => undefined}
    />,
  );
  const search = screen.getByTestId("search").element();
  const name = screen.getByText("Filmstrip").element() as HTMLElement;
  const box = (element: Element) => element.getBoundingClientRect();
  let before = Number.POSITIVE_INFINITY;
  for (const [width, size] of [
    [1280, 16],
    [800, 16],
    [640, 16],
    [640, 20],
    [480, 16],
    [640, 24],
    [640, 26],
    [640, 26.4],
    [640, 32],
    [624, 32],
  ] as const) {
    await page.viewport(width, 480);
    document.documentElement.style.fontSize = `${size}px`;
    await expect.poll(() => window.innerWidth).toBe(width);
    const rem = width / size;
    const field = box(search).width / size;
    expect(field, `${rem}rem wide`).toBeGreaterThanOrEqual(5);
    const close = screen.getByRole("button", { name: "Close" }).element();
    expect(box(close).right, `${rem}rem wide`).toBeLessThanOrEqual(width);
    if (rem >= 24.5) {
      expect(name.scrollWidth, `${rem}rem wide`).toBeLessThanOrEqual(name.clientWidth);
      expect(box(name).right).toBeLessThanOrEqual(box(search).left);
      expect(field).toBeLessThanOrEqual(before);
      before = field;
    } else {
      expect(box(name).width, `${rem}rem wide`).toBe(0);
    }
  }
  await expect.element(screen.getByRole("banner").getByRole("presentation")).toBeVisible();
  // Narrower than the window can be, the field still stops at its least.
  document.documentElement.style.fontSize = "40px";
  await expect.poll(() => box(search).width / 40).toBeCloseTo(5, 1);
});

test("search sits centred on the window, and narrows before anything is cut off", async () => {
  recordIPC();
  await page.viewport(1600, 400);
  const screen = await render(
    <WindowBar
      search={<div data-testid="search" className="h-full w-full" />}
      onSettings={() => undefined}
    />,
  );
  const search = screen.getByTestId("search").element();
  const wide = search.getBoundingClientRect();
  expect(Math.abs(wide.left + wide.width / 2 - 800)).toBeLessThan(1);

  await page.viewport(640, 400);
  await expect.poll(() => search.getBoundingClientRect().width).toBeLessThan(wide.width);
  const bar = screen.getByRole("banner").element();
  expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
  for (const button of screen.getByRole("button").elements()) {
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(640);
  }
});
