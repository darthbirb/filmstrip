import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp } from "vitest/browser";
import { render } from "vitest-browser-react";

import grounds from "../../tests/fixtures/theme-grounds.json?raw";
import { clip } from "../dev/media";
import type { Theme } from "../ipc/bindings/Theme";
import firstPaint from "../ipc/first-theme.js?raw";
import { getPreferences, loadPreferences, updatePreferences } from "./preferences";
import { THEMES } from "./theme";

const root = document.documentElement;
let stored: unknown = null;
let saved: unknown[] = [];
let dressed: Theme[] = [];

/** Stands for Windows' own settings, as the page hears of them. */
const windows = (scheme: "light" | "dark", motion: "no-preference" | "reduce" = "no-preference") =>
  cdp().send("Emulation.setEmulatedMedia", {
    features: [
      { name: "prefers-color-scheme", value: scheme },
      { name: "prefers-reduced-motion", value: motion },
    ],
  });

const fades = vi.spyOn(document, "startViewTransition");
const faded = () => fades.mock.results.at(-1)?.value as ViewTransition;

beforeEach(async () => {
  stored = null;
  saved = [];
  dressed = [];
  mockIPC((cmd, payload) => {
    if (cmd === "ui_preferences") return stored;
    if (cmd === "set_ui_preferences") saved.push((payload as { preferences: unknown }).preferences);
    if (cmd === "dress_window") dressed.push((payload as { theme: Theme }).theme);
    return null;
  });
  await windows("light");
  delete root.dataset.theme;
  await loadPreferences();
  fades.mockClear();
});

afterEach(async () => {
  await windows("light");
  updatePreferences({ theme: undefined });
  await faded()?.finished;
  delete root.dataset.theme;
});

test("Dark is in force until another is chosen, whatever Windows says", async () => {
  expect(root.dataset.theme).toBe("dark");
  expect(getPreferences().theme).toBeUndefined();
  await windows("dark");
  await windows("light");
  expect(root.dataset.theme).toBe("dark");
  expect(dressed).toEqual(["dark"]);
});

test("each choice is worn by the page and the window, and kept", async () => {
  for (const [theme, scheme] of [
    ["light", "light"],
    ["black", "dark"],
    ["dark", "dark"],
  ] as const) {
    updatePreferences({ theme });
    await expect.poll(() => root.dataset.theme).toBe(theme);
    expect(getComputedStyle(root).colorScheme).toBe(scheme);
    expect(dressed.at(-1)).toBe(theme);
    await expect.poll(() => saved.at(-1)).toMatchObject({ theme });
  }
});

test("a saved choice comes back without a fade, and a malformed one is Dark", async () => {
  for (const [theme, worn] of [
    ["black", "black"],
    ["system", "light"],
    ["sepia", "dark"],
  ]) {
    delete root.dataset.theme;
    stored = { theme };
    await loadPreferences();
    expect(root.dataset.theme).toBe(worn);
  }
  expect(fades).not.toHaveBeenCalled();
});

test("System follows Windows as it changes, dark meaning Dark, and no other choice does", async () => {
  updatePreferences({ theme: "system" });
  await expect.poll(() => root.dataset.theme).toBe("light");
  dressed = [];
  await windows("dark");
  await expect.poll(() => root.dataset.theme).toBe("dark");
  await windows("light");
  await expect.poll(() => root.dataset.theme).toBe("light");
  expect(dressed).toEqual(["system", "system"]);

  updatePreferences({ theme: "black" });
  await expect.poll(() => root.dataset.theme).toBe("black");
  await windows("dark");
  await windows("light");
  expect(root.dataset.theme).toBe("black");
});

test("one theme fades into another over the swap's duration, and is instant under reduced motion", async () => {
  updatePreferences({ theme: "light" });
  expect(fades).toHaveBeenCalledOnce();
  await faded().ready;
  const parts = document
    .getAnimations()
    .filter((animation) =>
      (animation.effect as KeyframeEffect).pseudoElement?.startsWith("::view-transition"),
    );
  expect(parts.length).toBeGreaterThan(0);
  for (const part of parts) expect(part.effect?.getComputedTiming().duration).toBe(220);
  await faded().finished;

  fades.mockClear();
  await windows("light", "reduce");
  updatePreferences({ theme: "black" });
  expect(root.dataset.theme).toBe("black");
  expect(fades).not.toHaveBeenCalled();
});

test("the last of several quick choices is the one worn", async () => {
  for (const theme of ["light", "black", "dark", "light"] as const) updatePreferences({ theme });
  await faded().finished;
  expect(root.dataset.theme).toBe("light");
});

test("a fade leaves an open menu open and a video playing", async () => {
  const src = await clip(64, 48, 1000);
  const screen = await render(
    <>
      <div popover="auto" data-testid="menu">
        A menu
      </div>
      <video data-testid="clip" src={src} muted loop />
    </>,
  );
  const menu = screen.getByTestId("menu").element() as HTMLElement;
  const video = screen.getByTestId("clip").element() as HTMLVideoElement;
  const stopped = vi.fn();
  video.addEventListener("pause", stopped);
  await video.play();
  menu.showPopover();

  updatePreferences({ theme: "light" });
  await faded().finished;
  expect(root.dataset.theme).toBe("light");
  expect(menu.matches(":popover-open")).toBe(true);
  expect(video.paused).toBe(false);
  expect(stopped).not.toHaveBeenCalled();
  URL.revokeObjectURL(src);
});

test("before the app draws, the page is the ground the window opens in", () => {
  for (const [theme, ground] of Object.entries(JSON.parse(grounds) as Record<string, string>)) {
    root.dataset.theme = theme;
    expect(getComputedStyle(root).getPropertyValue("--color-ground"), theme).toBe(ground);
    const probe = document.createElement("span");
    probe.className = "bg-ground";
    document.body.append(probe);
    expect(getComputedStyle(root).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
    probe.remove();
  }
});

/** The window's script run in a document of its own, with its root there already or still to come. */
async function firstPainted(theme: Theme, parsed: boolean) {
  const page = document.implementation.createDocument(null, null);
  const html = document.createElement("html");
  if (parsed) page.append(html);
  new Function("document", firstPaint.replace("CHOSEN", theme))(page);
  if (!parsed) page.append(html);
  await Promise.resolve();
  return html.dataset.theme;
}

test("the window's script puts the choice on the root before the page is drawn", async () => {
  expect(firstPaint).toContain('"CHOSEN"');
  for (const scheme of ["light", "dark"] as const) {
    await windows(scheme);
    for (const theme of THEMES) {
      const worn = theme === "system" ? scheme : theme;
      expect(await firstPainted(theme, true), `${theme}, ${scheme}`).toBe(worn);
      expect(await firstPainted(theme, false), `${theme}, ${scheme}, unparsed`).toBe(worn);
    }
  }
});
