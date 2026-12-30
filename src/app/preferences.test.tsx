import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { getPreferences, loadPreferences, updatePreferences, useScaleHotkeys } from "./preferences";

let saved: unknown[] = [];
let sized: number[] = [];
let stored: unknown = null;

beforeEach(async () => {
  saved = [];
  sized = [];
  stored = null;
  mockIPC((cmd, payload) => {
    if (cmd === "ui_preferences") return stored;
    if (cmd === "set_ui_preferences") saved.push((payload as { preferences: unknown }).preferences);
    if (cmd === "set_interface_size") sized.push((payload as { size: number }).size);
    return null;
  });
  await loadPreferences();
});

function Hotkeys() {
  useScaleHotkeys();
  return null;
}

test("Ctrl+= and Ctrl+- step the interface size, Ctrl+0 resets it, and the choice is saved", async () => {
  await render(<Hotkeys />);
  await userEvent.keyboard("{Control>}={/Control}");
  expect(document.documentElement.style.fontSize).toBe("125%");
  await userEvent.keyboard("{Control>}={/Control}");
  expect(getPreferences().scale).toBe(1.5);
  await userEvent.keyboard("{Control>}-{/Control}");
  expect(getPreferences().scale).toBe(1.25);
  await expect.poll(() => saved.at(-1)).toMatchObject({ scale: 1.25 });

  await userEvent.keyboard("{Control>}0{/Control}");
  expect(document.documentElement.style.fontSize).toBe("");
});

test("the window hears of a new interface size at once, and of nothing else that is kept", async () => {
  updatePreferences({ scale: 1.5 });
  expect(sized).toEqual([1.5]);
  updatePreferences({ tile: 12 });
  updatePreferences({ scale: 1.5 });
  expect(sized).toEqual([1.5]);
  updatePreferences({ scale: 1 });
  expect(sized).toEqual([1.5, 1]);
});

test("the size stops at its smallest and largest steps", async () => {
  await render(<Hotkeys />);
  for (let press = 0; press < 12; press++) await userEvent.keyboard("{Control>}={/Control}");
  expect(getPreferences().scale).toBe(2);
  for (let press = 0; press < 12; press++) await userEvent.keyboard("{Control>}-{/Control}");
  expect(getPreferences().scale).toBe(0.8);
});

test("saved preferences come back, and anything malformed falls back to the defaults", async () => {
  stored = {
    scale: 1.25,
    widths: { nav: 18, pane: 22 },
    hidden: { nav: false, pane: true },
    layout: "uniform",
    details: true,
  };
  await loadPreferences();
  expect(getPreferences()).toMatchObject({
    scale: 1.25,
    widths: { nav: 18, pane: 22 },
    layout: "uniform",
    details: true,
  });
  expect(document.documentElement.style.fontSize).toBe("125%");

  stored = {
    scale: "huge",
    widths: { nav: "wide" },
    hidden: "yes",
    layout: "masonry",
    details: "open",
  };
  await loadPreferences();
  expect(getPreferences()).toEqual({ scale: 1 });
});

test("a size saved under older steps lands on the nearest step there is now", async () => {
  stored = { scale: 1.1 };
  await loadPreferences();
  expect(getPreferences().scale).toBe(1);

  stored = { scale: 1.8 };
  await loadPreferences();
  expect(getPreferences().scale).toBe(2);
});

test("each kind of place's order comes back, and one that does not read falls back to the first", async () => {
  stored = {
    sort: {
      folder: { key: "size", dir: "asc", seed: 0 },
      sorting: { key: "random", dir: "desc", seed: 4_000_000_000 },
      search: { key: "name", dir: "asc", seed: 0 },
      trash: { key: "size", dir: "asc", seed: 0 },
    },
  };
  await loadPreferences();
  expect(getPreferences().sort).toEqual({
    folder: { key: "size", dir: "asc", seed: 0 },
    sorting: { key: "random", dir: "desc", seed: 4_000_000_000 },
  });

  stored = { sort: { folder: { key: "taken", dir: "up", seed: 0 }, sorting: { key: "added" } } };
  await loadPreferences();
  expect(getPreferences().sort).toEqual({});
});

test("a video's volume and mute come back, and a level outside 0 to 1 does not", async () => {
  stored = { volume: 0.4, muted: true };
  await loadPreferences();
  expect(getPreferences()).toMatchObject({ volume: 0.4, muted: true });

  stored = { volume: 1.5, muted: "yes" };
  await loadPreferences();
  expect(getPreferences()).toEqual({ scale: 1 });
});
