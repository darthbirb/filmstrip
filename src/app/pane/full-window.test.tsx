import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { failCommand, fillOutside, windowFilled } from "../../dev/mock";
import { holding, recording } from "../../dev/recording";
import { folderItems } from "../../ipc/commands";
import { App } from "../App";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { updatePreferences } from "../preferences";
import { closeSettings, openSettings } from "../settings/settings-store";
import { getFullScreen, setFullScreen } from "./full-screen";
import { showInPane } from "./pane-store";

// The app's full screen and the window's, which the dev mock keeps in place of Windows.
const SET = "plugin:window|set_fullscreen";

beforeEach(async () => {
  setNews(null);
  closeSettings();
  updatePreferences({ details: false, hidden: { nav: false, pane: false } });
  resetIndex();
  await loadIndex();
  await page.viewport(1280, 800);
});

afterEach(async () => {
  failCommand(SET, null);
  setNews(null);
  closeSettings();
  showInPane(null);
  setFullScreen(false);
  await expect.poll(windowFilled).toBe(false);
});

async function showPyramid() {
  const item = (await folderItems(6)).find((row) => row.diskName === "pyramid.jpg");
  showInPane(item?.id ?? null);
  await expect.element(page.getByRole("button", { name: "Full Screen" })).toBeVisible();
}

async function opened() {
  await render(<App />);
  await expect.element(page.getByRole("button", { name: "Settings" })).toBeVisible();
}

const asked = (calls: [string, unknown][]) =>
  calls.filter(([cmd]) => cmd === SET).map(([, args]) => (args as { value: boolean }).value);

test("F11 has the window fill the screen and go back, and Escape goes back too", async () => {
  await opened();
  await showPyramid();
  await recording(async (calls) => {
    for (const leave of ["{F11}", "{Escape}"]) {
      await userEvent.keyboard("{F11}");
      expect(getFullScreen()).toBe(true);
      await expect.poll(windowFilled).toBe(true);
      await expect.element(page.getByRole("banner")).not.toBeInTheDocument();
      await userEvent.keyboard(leave);
      expect(getFullScreen(), leave).toBe(false);
      await expect.poll(windowFilled).toBe(false);
      await expect.element(page.getByRole("banner")).toBeVisible();
    }
    expect(asked(calls)).toEqual([true, false, true, false]);
  });
});

test("F11 held down acts once, and its press is claimed whatever it does", async () => {
  await opened();
  await showPyramid();
  const press = (repeat: boolean) => {
    const init = { key: "F11", repeat, bubbles: true, cancelable: true };
    const event = new KeyboardEvent("keydown", init);
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(press(false)).toBe(true);
  for (let held = 0; held < 5; held++) expect(press(true)).toBe(true);
  expect(getFullScreen()).toBe(true);
});

test("F11 does nothing with an empty pane, a modifier, a field, a menu or a dialog", async () => {
  await opened();
  await userEvent.keyboard("{F11}");
  expect(getFullScreen(), "an empty pane").toBe(false);

  await showPyramid();
  await userEvent.keyboard("{Control>}{F11}{/Control}");
  expect(getFullScreen(), "a modifier").toBe(false);

  await userEvent.click(page.getByRole("combobox", { name: "Search" }));
  await userEvent.keyboard("{F11}");
  expect(getFullScreen(), "a field").toBe(false);
  await userEvent.keyboard("{Escape}");

  const pane = page.getByRole("complementary", { name: "Pane" });
  await userEvent.click(pane.getByRole("button", { name: "More" }));
  await expect.element(page.getByRole("menu", { name: "More" })).toBeVisible();
  await userEvent.keyboard("{F11}");
  expect(getFullScreen(), "a menu").toBe(false);
  await userEvent.keyboard("{Escape}");

  openSettings();
  await expect.element(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await userEvent.keyboard("{F11}");
  expect(getFullScreen(), "a dialog").toBe(false);
});

test("Escape closes Settings over full screen and nothing else, and the next one leaves", async () => {
  await opened();
  await showPyramid();
  await userEvent.keyboard("{F11}");
  openSettings({ section: "sources" });
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect.element(settings).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(settings).not.toBeInTheDocument();
  expect(getFullScreen()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(getFullScreen()).toBe(false);
});

test("quick presses are asked of the window one at a time, and end where the last left the app", async () => {
  await opened();
  await showPyramid();
  await holding(SET, async (held) => {
    const values = () => held.map(({ args }) => (args as { value: boolean }).value);
    for (const next of [true, false, true, false]) setFullScreen(next);
    await expect.poll(values).toEqual([true]);
    await held[0]?.answer(null);
    await expect.poll(values).toEqual([true, false]);
    await held[1]?.answer(null);
    expect(values()).toEqual([true, false]);
    expect(getFullScreen()).toBe(false);
  });
});

test("a window that will not fill the screen puts the app back, and it says so", async () => {
  await opened();
  await showPyramid();
  failCommand(SET, { kind: "other" });
  setFullScreen(true);
  await expect.poll(getFullScreen).toBe(false);
  expect(windowFilled()).toBe(false);
  await expect.element(page.getByText(/^Could not fill the screen\./).first()).toBeVisible();
});

test("a window that will not leave keeps the app in full screen, and it says so there", async () => {
  await opened();
  await showPyramid();
  setFullScreen(true);
  await expect.poll(windowFilled).toBe(true);
  failCommand(SET, { kind: "other" });
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByText(/^Could not leave full screen\./)).toBeVisible();
  expect(getFullScreen()).toBe(true);
  failCommand(SET, null);
  await userEvent.keyboard("{Escape}");
  await expect.poll(windowFilled).toBe(false);
  expect(getFullScreen()).toBe(false);
});

test("a window taken out of full screen by something else takes the app with it", async () => {
  await opened();
  await showPyramid();
  setFullScreen(true);
  await expect.poll(windowFilled).toBe(true);
  await fillOutside(false);
  await expect.poll(getFullScreen).toBe(false);
  await expect.element(page.getByRole("banner")).toBeVisible();
});

test("a window left full by a page since reloaded is put back as the app opens", async () => {
  await fillOutside(true);
  await opened();
  await expect.poll(windowFilled).toBe(false);
  expect(getFullScreen()).toBe(false);
});
