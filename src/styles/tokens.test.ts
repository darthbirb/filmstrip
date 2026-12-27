import { afterEach, expect, test } from "vitest";

import { contrast, type Rgb } from "../lib/contrast";

// Every theme is held to WCAG AA by measurement, as the browser paints it. DESIGN.md "Colors".

const root = document.documentElement;
const THEMES = ["dark", "light", "black"] as const;

afterEach(() => {
  delete root.dataset.theme;
});

const token = (role: string) => {
  const value = getComputedStyle(root).getPropertyValue(`--color-${role}`).trim();
  expect(value, `--color-${role} is defined`).not.toBe("");
  return value;
};

/** Colours laid one over another from the bottom up, read back from one canvas pixel. */
function painted(layers: readonly string[]): Rgb {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2d canvas");
  for (const layer of layers) {
    context.fillStyle = layer;
    context.fillRect(0, 0, 1, 1);
  }
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

/** Grounds as roles, or as roles over one another: "panel + danger-wash". */
const layersOf = (ground: string) =>
  ground.split(" + ").map((role) => (role.startsWith("#") ? role : token(role)));

const SURFACES = ["ground", "panel", "card", "raised", "raised-hi", "wash", "chosen"];
const FILLS = ["add", "favourite", "tag", "move", "danger", "danger-press", "in-pane"];
const GLASS = ["#ffffff + veil", "#000000 + veil"];

/** Words, at 4.5:1. On `raised-hi` and `chosen` quiet words are `fg-mid`, as ink.test.tsx holds. */
const WORDS: Record<string, readonly string[]> = {
  fg: [...SURFACES, "panel + danger-wash", "card + danger-wash"],
  "fg-mid": SURFACES,
  "fg-dim": [
    "ground",
    "panel",
    "card",
    "raised",
    "wash",
    "hatch",
    "hatch-alt",
    "panel + danger-wash",
    "card + danger-tint",
  ],
  "danger-ink": [
    "ground",
    "panel",
    "card",
    "raised",
    "wash",
    "panel + danger-tint",
    "card + danger-tint",
  ],
  panel: ["fg-mid"],
  "on-act": FILLS,
  "on-tag-ground": ["tag-ground", "tag-ground-hi"],
  "on-close": ["close", "close-press"],
  "on-veil": [...GLASS, "stage"],
  "on-veil-mid": [...GLASS, "stage"],
};

/** Marks that carry meaning, at 3:1. */
const MARKS: Record<string, readonly string[]> = {
  focus: [...SURFACES, "stage"],
  "focus-on-veil": GLASS,
  played: GLASS,
  "on-veil-faint": ["stage"],
  "fg-faint": ["ground", "panel", "card"],
  "line-strong": ["ground", "panel", "card", "raised", "wash"],
  "line-danger": ["ground", "panel", "card", "raised"],
  "add-ink": SURFACES,
  "favourite-ink": SURFACES,
  "tag-ink": SURFACES,
  "move-ink": SURFACES,
};

/** Light's orange is under this on its own surfaces, and rests on more than the ring. DESIGN.md "Colors". */
const MARKS_ON_DARK: Record<string, readonly string[]> = { "in-pane": SURFACES };

for (const theme of THEMES) {
  for (const [kind, table, least] of [
    ["words", WORDS, 4.5],
    ["marks", theme === "light" ? MARKS : { ...MARKS, ...MARKS_ON_DARK }, 3],
  ] as const) {
    test(`${theme}: ${kind} reach ${least}:1 on every ground they stand on`, () => {
      root.dataset.theme = theme;
      const short: string[] = [];
      for (const [ink, grounds] of Object.entries(table)) {
        for (const ground of grounds) {
          const layers = layersOf(ground);
          const ratio = contrast(painted([...layers, token(ink)]), painted(layers));
          if (ratio < least) short.push(`${ink} on ${ground}: ${ratio.toFixed(2)}`);
        }
      }
      expect(short).toEqual([]);
    });
  }
}

const colours = () =>
  Object.fromEntries(
    [...document.styleSheets]
      .flatMap((sheet) => rulesOf(sheet.cssRules))
      .flatMap((rule) => [...rule.style])
      .filter((name) => name.startsWith("--color-"))
      .map((name) => [name, getComputedStyle(root).getPropertyValue(name).trim()]),
  );

function rulesOf(rules: CSSRuleList): CSSStyleRule[] {
  return [...rules].flatMap((rule) =>
    rule instanceof CSSStyleRule
      ? [rule]
      : "cssRules" in rule
        ? rulesOf(rule.cssRules as CSSRuleList)
        : [],
  );
}

test("Dark is in force with or without the attribute, and Light and Black are not it", () => {
  const bare = colours();
  expect(Object.keys(bare).length).toBeGreaterThan(50);
  root.dataset.theme = "dark";
  expect(colours()).toEqual(bare);
  for (const theme of ["light", "black"]) {
    root.dataset.theme = theme;
    expect(colours()).not.toEqual(bare);
  }
});

test("what lies over a picture is the same in every theme", () => {
  const over = () =>
    Object.fromEntries(
      Object.entries(colours()).filter(([name]) => /veil|played|track|box|stage/.test(name)),
    );
  const dark = over();
  expect(Object.keys(dark).length).toBeGreaterThan(8);
  for (const theme of ["light", "black"]) {
    root.dataset.theme = theme;
    expect(over(), theme).toEqual(dark);
  }
});

test("the greys are neutral, and the lines black, in every theme", () => {
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    for (const role of [...SURFACES, "line", "rule", "line-strong", "fg", "fg-mid", "fg-dim"]) {
      const [red, green, blue] = painted([token(role)]);
      expect([green, blue], `${role} in ${theme}`).toEqual([red, red]);
    }
    expect(painted([token("line")])[0], theme).toBeLessThanOrEqual(26);
  }
});

test("figures line up in every weight the app uses", async () => {
  for (const weight of [500, 600, 700, 800]) {
    const faces = await document.fonts.load(`${weight} 14px Archivo`, "0123456789");
    expect(faces.map((face) => face.weight)).toEqual([String(weight)]);
    const widths = [..."0123456789"].map((digit) => {
      const figures = document.createElement("span");
      figures.className = "tabular-nums absolute text-row";
      figures.style.fontWeight = String(weight);
      figures.textContent = digit.repeat(40);
      document.body.append(figures);
      const { width } = figures.getBoundingClientRect();
      figures.remove();
      return width;
    });
    expect(Math.max(...widths) - Math.min(...widths), `at ${weight}`).toBeLessThan(0.1);
  }
});
