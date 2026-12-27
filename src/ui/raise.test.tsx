import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { contrast, type Rgb } from "../lib/contrast";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Chip, KeyOnlyChip, Stat } from "./Chip";
import { AddPill, ChipButton } from "./ChipButton";
import { CountPill } from "./Count";
import { Dropdown } from "./Dropdown";
import { FolderCard } from "./FolderCard";
import { GlyphButton } from "./GlyphButton";
import { KeyChip } from "./KeyChip";
import { KINDS, type Kind } from "./kinds";
import { Menu } from "./Menu";
import { PlaceButton } from "./PlaceButton";
import { Segmented } from "./Segmented";
import { SetChip } from "./SetChip";
import { StepButton } from "./StepButton";
import { TermChip } from "./TermChip";

// What can be pressed is raised, and nothing else is. DESIGN.md "Elevation & Depth".

const none = () => undefined;
const THEMES = ["dark", "light", "black"];
const EVERY_KIND = Object.keys(KINDS) as Kind[];
const root = document.documentElement;

type Emulating = { send: (method: string, params: object) => Promise<unknown> };
const motion = (value: "reduce" | "no-preference") =>
  (cdp() as unknown as Emulating).send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });

/** The pointer in the corner, which every control here is drawn clear of. */
const away = () => userEvent.hover(document.body, { position: { x: 1, y: 1 }, force: true });

beforeEach(away);
afterEach(async () => {
  delete root.dataset.theme;
  await motion("no-preference");
});

function computed(role: string) {
  const probe = document.createElement("span");
  probe.style.color = `var(--color-${role})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

/** A colour as the browser paints it, read back from one canvas pixel. */
function painted(colour: string): Rgb {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2d canvas");
  context.fillStyle = colour;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

const settled = () =>
  Promise.all(document.getAnimations().map((animation) => animation.finished.catch(none)));

/** Its outline and its hard shadow, as one element casts them. */
function cast(element: Element) {
  const { boxShadow } = getComputedStyle(element);
  const shadows = boxShadow === "none" ? [] : boxShadow.split(/,(?![^(]*\))/);
  return {
    outline: shadows.find((shadow) => shadow.includes("inset"))?.trim(),
    shadow: shadows.find((shadow) => !shadow.includes("inset"))?.trim(),
  };
}
const outlined = (role = "line") => `${computed(role)} 0px 0px 0px 2px inset`;
const deep = (depth: number) => `${computed("line")} ${depth}px ${depth}px 0px 0px`;
const movedBy = (element: Element) => {
  const { transform } = getComputedStyle(element);
  return transform === "none"
    ? [0, 0]
    : transform
        .match(/[-\d.]+/g)
        ?.slice(4)
        .map(Number);
};

const pressable = (
  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 40, width: 900 }}>
    {EVERY_KIND.map((kind) => (
      <Button key={kind} kind={kind} glyph="star" filled detail="3" onClick={none}>
        {`Button ${kind}`}
      </Button>
    ))}
    {EVERY_KIND.map((kind) => (
      <GlyphButton key={kind} kind={kind} glyph="trash" label={`Glyph ${kind}`} onClick={none} />
    ))}
    {EVERY_KIND.map((kind) => (
      <ChipButton key={kind} kind={kind} glyph="star" onClick={none}>
        {`Chip ${kind}`}
      </ChipButton>
    ))}
    <Button small onClick={none}>
      Small
    </Button>
    <Dropdown label="Sort" options={[{ value: "a", label: "Name" }]} value="a" onChange={none} />
    <Menu label="More" glyph="more" groups={[]} />
    <span style={{ display: "flex", width: 200 }}>
      <PlaceButton label="Cairo" onClick={none} />
    </span>
    <span style={{ position: "relative", width: 60, height: 60 }}>
      <StepButton side="start" label="Previous" disabled={false} onClick={none} />
    </span>
    <FolderCard
      title="Trips"
      own={3}
      count={9}
      above={["Pictures"]}
      matched={{ kind: "name", value: "trips" }}
      onOpen={none}
      onScope={none}
    />
  </div>
);

const RAISED = [
  ...EVERY_KIND.flatMap((kind) => [`Button ${kind}`, `Glyph ${kind}`, `Chip ${kind}`]),
  "Small",
  "Sort: Name",
  "More",
  "Cairo",
  "Previous",
  "Trips",
];
const named = (name: string) =>
  page.getByRole("button", { name: new RegExp(`^.?\\s?${name}`) }).first();

test("what can be pressed is outlined in black on a hard black shadow, in every theme", async () => {
  await render(pressable);
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    await settled();
    for (const name of RAISED) {
      expect(cast(named(name).element()), `${name} in ${theme}`).toEqual({
        outline: outlined(),
        shadow: deep(2),
      });
    }
  }
});

test("it lifts under the pointer, goes down onto its shadow when pressed, and moves nothing else", async () => {
  await render(pressable);
  const places = () =>
    RAISED.map((name) => {
      const box = named(name).element() as HTMLElement;
      return [box.offsetLeft, box.offsetTop, box.offsetWidth, box.offsetHeight];
    });
  const before = places();
  for (const name of RAISED) {
    const control = named(name);
    const element = control.element();
    await userEvent.hover(control);
    await expect.poll(() => movedBy(element), { message: name }).toEqual([-1, -1]);
    await expect.poll(() => cast(element).shadow, { message: name }).toBe(deep(3));
    expect(places(), name).toEqual(before);
  }
  const button = named("Button plain").element();
  const down: unknown[] = [];
  button.addEventListener("pointerup", () => down.push(movedBy(button), cast(button).shadow));
  await userEvent.click(named("Button plain"), { delay: 150 });
  expect(down).toEqual([[2, 2], deep(0)]);
});

test("the edge it moves away from still holds the pointer, and still takes the click", async () => {
  const clicked = vi.fn();
  const picked = vi.fn();
  await render(
    <div style={{ display: "flex", gap: 20, padding: 40 }}>
      <Button onClick={clicked}>Open</Button>
      <Chip value="trips" onSearch={clicked} onRemove={none} />
      <Chip value="cairo" tagKey="location" onSearch={clicked} onRemove={none} onEdit={picked} />
    </div>,
  );
  for (const name of [/^Open/, /^trips/, /^location/, /^Change location/]) {
    const control = page.getByRole("button", { name });
    const element = control.element() as HTMLElement;
    const x = element.offsetWidth / 2;
    clicked.mockClear();
    picked.mockClear();
    for (const y of [0.5, element.offsetHeight - 0.5]) {
      await userEvent.click(control, { position: { x, y }, delay: 150, force: true });
      await settled();
      expect(element.matches(":hover"), `${name} at ${y}`).toBe(true);
    }
    expect(clicked.mock.calls.length + picked.mock.calls.length, String(name)).toBe(2);
  }
});

test("what has a menu open stays lifted once the pointer has gone, and still goes down when pressed", async () => {
  await render(
    <div style={{ display: "flex", gap: 20, padding: 40 }}>
      <Dropdown label="Sort" options={[{ value: "a", label: "Name" }]} value="a" onChange={none} />
      <Menu label="More" glyph="more" groups={[[{ id: "a", label: "Rename", onSelect: none }]]} />
      <Button opens="dialog" expanded onClick={none}>
        Tag…
      </Button>
    </div>,
  );
  for (const name of ["Sort: Name", "More", "Tag…"]) {
    const control = named(name);
    const element = control.element();
    if (name !== "Tag…") await userEvent.click(control);
    await away();
    await settled();
    expect(movedBy(element), name).toEqual([-1, -1]);
    const down: unknown[] = [];
    element.addEventListener("pointerup", () => down.push(movedBy(element), cast(element).shadow));
    await userEvent.click(control, { delay: 150 });
    expect(down, name).toEqual([[2, 2], deep(0)]);
  }
});

test("under reduced motion it lifts and goes down at once", async () => {
  await motion("reduce");
  await render(pressable);
  for (const kind of EVERY_KIND) {
    const control = named(`Button ${kind}`);
    const element = control.element();
    const rest = getComputedStyle(element).backgroundColor;
    await userEvent.hover(control);
    await expect
      .poll(() => getComputedStyle(element).backgroundColor, { message: kind })
      .not.toBe(rest);
    expect(movedBy(element), kind).toEqual([-1, -1]);
    expect(cast(element).shadow, kind).toBe(deep(3));
    expect(getComputedStyle(element).transitionProperty).toBe("none");
  }
  const button = named("Button plain").element();
  const down: unknown[] = [];
  button.addEventListener("pointerdown", () =>
    requestAnimationFrame(() => down.push(movedBy(button), cast(button).shadow)),
  );
  await userEvent.click(button, { delay: 150 });
  expect(down).toEqual([[2, 2], deep(0)]);
  expect(document.getAnimations()).toEqual([]);
});

test.each(THEMES)(
  "in %s each kind of act fills its button, all on it in one ink that can be read",
  async (theme) => {
    root.dataset.theme = theme;
    await render(pressable);
    for (const kind of EVERY_KIND.filter((one) => one !== "plain")) {
      for (const shape of ["Button", "Glyph", "Chip"]) {
        const control = named(`${shape} ${kind}`);
        const element = control.element();
        await away();
        await settled();
        const { backgroundColor } = getComputedStyle(element);
        expect(backgroundColor, `${shape} ${kind} in ${theme}`).toBe(computed(kind));
        await userEvent.hover(control);
        await settled();
        const lit = painted(getComputedStyle(element).backgroundColor);
        expect(lit, `${shape} ${kind} lit in ${theme}`).not.toEqual(painted(backgroundColor));
        for (const part of [element, ...element.querySelectorAll("span")]) {
          const { color } = getComputedStyle(part);
          expect(color, `${shape} ${kind}`).toBe(computed("on-act"));
          expect(contrast(painted(color), lit)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  },
);

test("what cannot be pressed now lies flat, with no fill and a faint outline", async () => {
  await render(
    <div style={{ padding: 40 }}>
      {EVERY_KIND.map((kind) => (
        <Button key={kind} kind={kind} glyph="trash" disabled onClick={none}>
          {`Off ${kind}`}
        </Button>
      ))}
      <GlyphButton glyph="trash" label="Off glyph" disabled onClick={none} />
      <span style={{ position: "relative", display: "block", width: 60, height: 60 }}>
        <StepButton side="start" label="Off step" disabled onClick={none} />
      </span>
    </div>,
  );
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    for (const name of [...EVERY_KIND.map((kind) => `Off ${kind}`), "Off glyph", "Off step"]) {
      const element = named(name).element();
      await userEvent.hover(named(name), { force: true });
      await settled();
      const { backgroundColor, color } = getComputedStyle(element);
      expect(backgroundColor, name).toBe("rgba(0, 0, 0, 0)");
      expect(color, name).toBe(computed("fg-dim"));
      expect(cast(element), name).toEqual({ outline: outlined("line-off"), shadow: undefined });
      expect(movedBy(element), name).toEqual([0, 0]);
    }
  }
});

test("a count, a fact and a tag that cannot be pressed are flat", async () => {
  const screen = await render(
    <>
      <CountPill own={3} all={9} />
      <Stat>1920 × 1080</Stat>
      <Chip value="trips" />
      <Chip value="dahab" inherited />
      <Chip value="cairo" tagKey="location" />
      <SetChip value="reef" count="3 of 5" />
      <TermChip shape={{ kind: "tag", value: "dawn" }} text="tag:dawn" />
    </>,
  );
  const all = [...screen.container.querySelectorAll("*")];
  expect(all.length).toBeGreaterThan(8);
  for (const element of all) {
    expect(cast(element), element.outerHTML).toEqual({ outline: undefined, shadow: undefined });
  }
});

test("a folder card's count stands on a ground of its own, in every theme", async () => {
  await render(pressable);
  const card = named("Trips").element();
  const pill = [...card.querySelectorAll("span")].find((one) => one.matches(".tabular-nums"));
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    await settled();
    const on = getComputedStyle(card).backgroundColor;
    expect(getComputedStyle(pill as Element).backgroundColor, theme).toBe(computed("ground"));
    expect(computed("ground"), theme).not.toBe(on);
  }
});

test("a tag that searches is outlined and lifts, purple for its own and grey from above", async () => {
  await render(
    <div style={{ display: "flex", gap: 20, padding: 40 }}>
      <Chip value="reef" onSearch={none} />
      <Chip value="dahab" inherited onSearch={none} />
      <KeyOnlyChip tagKey="location" onSearch={none} />
    </div>,
  );
  for (const [name, rest, lit] of [
    ["reef", "tag-ground", "tag-ground-hi"],
    ["dahab", "panel", "wash"],
    ["location", "ground", "wash"],
  ] as const) {
    const control = page.getByRole("button", { name });
    const element = control.element();
    expect(getComputedStyle(element).backgroundColor, name).toBe(computed(rest));
    expect(cast(element), name).toEqual({ outline: outlined(), shadow: deep(0) });
    await userEvent.hover(control);
    await expect.poll(() => cast(element).shadow, { message: name }).toBe(deep(2));
    await settled();
    expect(movedBy(element), name).toEqual([-1, -1]);
    expect(getComputedStyle(element).backgroundColor, name).toBe(computed(lit));
  }
});

test("a label's outline runs round it and between its key and its value", async () => {
  const screen = await render(<Chip value="cairo" tagKey="location" onSearch={none} />);
  const chip = screen.getByRole("button").element();
  const [key, value] = [...chip.children].map((half) => half.getBoundingClientRect());
  if (!key || !value) throw new Error("no halves");
  const box = chip.getBoundingClientRect();
  expect(getComputedStyle(chip).backgroundColor).toBe(computed("line"));
  expect([key.left - box.left, value.left - key.right, box.right - value.right]).toEqual([2, 2, 2]);
  expect([key.top - box.top, box.bottom - key.bottom]).toEqual([2, 2]);
});

test("the pill that adds one is dashed and grey, and stays where it is", async () => {
  await render(
    <div style={{ padding: 40 }}>
      <AddPill round onClick={none}>
        Add Tag…
      </AddPill>
    </div>,
  );
  const control = page.getByRole("button", { name: "Add Tag…" });
  const element = control.element();
  const { borderTopStyle, borderTopWidth, backgroundColor } = getComputedStyle(element);
  expect([borderTopStyle, borderTopWidth, backgroundColor]).toEqual([
    "dashed",
    "2px",
    "rgba(0, 0, 0, 0)",
  ]);
  await userEvent.hover(control);
  await expect.poll(() => getComputedStyle(element).backgroundColor).toBe(computed("wash"));
  expect(movedBy(element)).toEqual([0, 0]);
  expect(cast(element)).toEqual({ outline: undefined, shadow: undefined });
});

test("a box shows its outline in grey until it is ticked, then in black round blue; a key is black", async () => {
  const screen = await render(
    <>
      <Checkbox label="Off" checked={false} onChange={none} />
      <Checkbox label="On" checked onChange={none} />
      <KeyChip digit="1" />
      <KeyChip digit="2" broken />
    </>,
  );
  const drawn = (name: string) =>
    screen.getByRole("checkbox", { name }).element().nextElementSibling as Element;
  expect(cast(drawn("Off")).outline).toBe(outlined("line-strong"));
  expect(cast(drawn("On")).outline).toBe(outlined());
  expect(getComputedStyle(drawn("On")).backgroundColor).toBe(computed("move"));
  expect(cast(screen.getByText("1").element()).outline).toBe(outlined());
  expect(cast(screen.getByText("2").element()).outline).toBe(outlined("danger-ink"));
});

test("the chosen answer's ground slides to it, every answer as wide as the widest", async () => {
  const options = [
    { value: "a", label: "All" },
    { value: "b", label: "Pictures and Videos" },
    { value: "c", label: "None" },
  ];
  const look = (value: string) => (
    <Segmented label="Kind" options={options} value={value} onChange={none} />
  );
  const screen = await render(look("a"));
  const answer = (name: string) =>
    (
      screen.getByRole("radio", { name }).element().closest("label") as Element
    ).getBoundingClientRect();
  const ground = screen.container.querySelector("fieldset > [aria-hidden]") as Element;
  const [all, both] = [answer("All"), answer("Pictures and Videos")];
  expect(all.width).toBeCloseTo(both.width, 0);
  expect(ground.getBoundingClientRect().left).toBeCloseTo(all.left, 0);
  await screen.rerender(look("c"));
  expect(ground.getAnimations().length).toBe(1);
  await settled();
  const now = ground.getBoundingClientRect();
  expect(now.left).toBeCloseTo(answer("None").left, 0);
  expect(now.width).toBeCloseTo(answer("None").width, 0);
  expect(getComputedStyle(ground).backgroundColor).toBe(computed("chosen"));
});
