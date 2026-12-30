import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

import { colour, faint } from "../../dev/ink";
import { settled } from "../../dev/places";
import {
  button,
  calm,
  dialog,
  putBack,
  STATES,
  type State,
  section,
  standing,
} from "../../dev/settings-states";

// How Settings is drawn: its colours in each theme and state of a control, and what moves in it.
// DECISIONS.md "The look".

const root = document.documentElement;
const THEMES = ["dark", "light", "black"];
const state = (what: string) => STATES.find((one) => one.what === what) as State;

type Emulating = { send: (method: string, params: object) => Promise<unknown> };
const send = (method: string, params: object) =>
  (cdp() as unknown as Emulating).send(method, params);
const motion = (value: "reduce" | "no-preference") =>
  send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });

beforeEach(async () => {
  calm();
  await page.viewport(1280, 800);
});
afterEach(async () => {
  root.style.removeProperty("--motion-size");
  putBack();
  await motion("no-preference");
});

const named = (one: Element) =>
  `${one.getAttribute("aria-label") ?? one.textContent?.slice(0, 40)} (${one.className.slice(0, 60)})`;

/** What is outlined in a colour that is not its own, or raised with nothing to press. */
function drawnWrong() {
  const [black, between] = [colour("line"), colour("rule")];
  return [...section().querySelectorAll("*")]
    .filter((one) => one.checkVisibility({ visibilityProperty: true }))
    .flatMap((one) => {
      const style = getComputedStyle(one);
      const sides = (["Top", "Right", "Bottom", "Left"] as const).filter(
        (side) => Number.parseFloat(style[`border${side}Width`]) > 0,
      );
      // What goes all the way round is black, as a panel's edge is; between rows it is grey.
      const right = sides.length === 4 ? [black] : [black, between];
      const inks = [...new Set(sides.map((side) => style[`border${side}Color`]))];
      const wrong: string[] = [];
      if (inks.length > 1 || inks.some((ink) => !right.includes(ink))) {
        wrong.push(`outlined in ${inks}: ${named(one)}`);
      }
      if (one.matches(".raise") && !one.closest("button")) wrong.push(`raised: ${named(one)}`);
      return wrong;
    });
}

for (const one of STATES) {
  test(`${one.what}: outlined in black, raised only where it can be pressed, and read in every theme`, async () => {
    await standing(one, async () => {
      const wrong: string[] = [];
      for (const theme of THEMES) {
        root.dataset.theme = theme;
        await settled();
        wrong.push(...[...drawnWrong(), ...faint(dialog())].map((what) => `${theme}: ${what}`));
      }
      expect(wrong).toEqual([]);
    });
  });
}

/** One of each look of control, by its classes. */
const controls = () => {
  const seen = new Map<string, HTMLElement>();
  for (const one of section().querySelectorAll<HTMLElement>("button:enabled")) {
    if (one.checkVisibility({ visibilityProperty: true }) && !seen.has(one.className)) {
      seen.set(one.className, one);
    }
  }
  return [...seen.values()];
};

for (const what of [
  "Appearance",
  "Sources asking to remove one",
  "Destination Keys",
  "Tags with a key open",
  "Backups asking to restore one",
  "Trash asking to empty it",
]) {
  for (const theme of THEMES) {
    test(`${what} in ${theme}: each control answers the pointer and the keyboard, and can be read`, async () => {
      root.dataset.theme = theme;
      const wrong: string[] = [];
      await standing(state(what), async () => {
        for (const one of controls()) {
          one.scrollIntoView({ block: "center" });
          const look = () => {
            const { backgroundColor, transform, boxShadow } = getComputedStyle(one);
            return [backgroundColor, transform, boxShadow].join();
          };
          const rest = look();
          await userEvent.hover(one);
          await expect.poll(() => one.matches(":hover")).toBe(true);
          await settled();
          if (look() === rest) wrong.push(`${named(one)}: the same under the pointer`);
          wrong.push(...faint(one).map((words) => `${named(one)} under the pointer: ${words}`));
          await userEvent.keyboard("{Shift}");
          one.focus();
          await settled();
          const { outlineStyle, outlineColor } = getComputedStyle(one);
          if (outlineStyle !== "solid" || outlineColor !== colour("focus")) {
            wrong.push(`${named(one)}: no ring, ${outlineStyle} ${outlineColor}`);
          }
          await page.getByRole("heading", { level: 3 }).hover({ force: true });
          await settled();
        }
      });
      expect(wrong).toEqual([]);
    });
  }
}

const ASKING = [
  { what: "Sources", asks: "Remove Pictures", row: "Pictures" },
  { what: "Backups", asks: "Restore…", row: /, \d\d:\d\d$/ },
  { what: "Trash", asks: "Empty Trash…", row: "1,234,567 files" },
];
const asked = () => section().querySelector("[data-asked]")?.closest(".push-down") as HTMLElement;

for (const { what, asks, row } of ASKING) {
  test(`${what}: a question grows under its row, which stays where it is`, async () => {
    await standing(state(what), async () => {
      const top = () =>
        page.getByRole("dialog").getByText(row).first().element().getBoundingClientRect().top;
      const before = top();
      root.style.setProperty("--motion-size", "60s");
      (button(asks).first().element() as HTMLElement).click();
      await expect.element(button("Cancel")).toHaveFocus();
      const growing = asked()
        .getAnimations()
        .map((one) => (one as CSSTransition).transitionProperty);
      expect(growing).toContain("grid-template-rows");
      expect(asked().getBoundingClientRect().height).toBeLessThan(10);
      expect(top()).toBe(before);
      for (const one of asked().getAnimations()) one.finish();
      await expect.poll(() => asked().getBoundingClientRect().height).toBeGreaterThan(40);
      expect(top()).toBe(before);
    });
  });

  test(`${what}: under reduced motion its question is there at once`, async () => {
    await motion("reduce");
    await standing(state(what), async () => {
      root.style.setProperty("--motion-size", "60s");
      (button(asks).first().element() as HTMLElement).click();
      await expect.element(button("Cancel")).toHaveFocus();
      expect(asked().getAnimations()).toHaveLength(0);
      expect(asked().getBoundingClientRect().height).toBeGreaterThan(40);
    });
  });
}
