import { StrictMode } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { App } from "./App";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { updatePreferences } from "./preferences";

const moves: string[] = [];
const record = (event: TransitionEvent) => {
  const target = event.target as HTMLElement;
  const copy = target.closest("[inert]") ? " in the copy" : "";
  moves.push(`${event.propertyName} on ${target.title || target.className}${copy}`);
};

beforeEach(() => {
  document.documentElement.style.fontSize = "";
  updatePreferences({ widths: undefined, hidden: undefined, sort: undefined, tile: undefined });
  resetIndex();
  moves.length = 0;
  document.addEventListener("transitionstart", record);
});
afterEach(() => document.removeEventListener("transitionstart", record));

test("nothing animates as the app first draws, in a window that folds the pane", async () => {
  await page.viewport(700, 700);
  // A pointer left by another test would light up whatever is drawn under it.
  await userEvent.hover(document.documentElement, { position: { x: 1, y: 1 } });
  moves.length = 0;
  // The place is known by the first commit, as it is when the app starts in the dev mock.
  await loadIndex();
  const screen = await render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  await expect.element(screen.getByRole("button", { name: "Show Pane" })).toBeVisible();
  await expect
    .element(screen.getByRole("navigation", { name: "Location" }))
    .toHaveTextContent("Pictures");
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(moves).toEqual([]);
});
