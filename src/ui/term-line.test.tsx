import { afterEach, beforeAll, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { shortened } from "../dev/room";
import type { Shape } from "../ipc/bindings/Shape";
import { TermChip } from "./TermChip";
import { TermLine, TermWords } from "./TermLine";

// Terms in a line of any width: whole ones, and a … for the rest. DESIGN.md "Components".

type Term = Exclude<Shape, { kind: "text" }>;
const TERMS: Term[] = [
  { kind: "tag", value: "first light" },
  { kind: "path", titles: ["Pictures", "Trips"], exact: false },
  { kind: "label", key: "location", value: "cairo" },
];
const ENDS = [
  ["first", true],
  ["last", false],
] as const;

// A weight that arrives between two measurements changes the widths they compare.
beforeAll(async () => {
  await Promise.all([...document.fonts].map((face) => face.load()));
});
afterEach(() => {
  document.documentElement.style.fontSize = "";
});

const Line = ({
  keep,
  tall,
  terms = TERMS,
  held = false,
  width,
}: {
  keep: "first" | "last";
  tall: boolean;
  terms?: Term[];
  held?: boolean;
  width: number;
}) => (
  <div data-room style={{ display: "flex", width }}>
    <TermLine keep={keep} tall={tall} held={held} whole="the whole query">
      {terms.map((shape, index) => (
        <TermChip
          key={shape.kind}
          shape={shape}
          text={shape.kind}
          tall={tall}
          place={keep === "last" ? -index : undefined}
          onRemove={tall ? undefined : () => undefined}
        />
      ))}
    </TermLine>
  </div>
);

const box = (element: Element) => element.getBoundingClientRect();

/** The terms in sight and whether a … stands for the rest. */
function drawn(container: Element) {
  const line = container.querySelector("[data-terms]") as HTMLElement;
  const dots = container.querySelector("[data-terms-cut]") as HTMLElement;
  const seen = [...line.children].filter(
    (one) =>
      box(line).width > 0 && box(one).top < box(line).bottom && box(one).bottom > box(line).top,
  );
  return {
    dots: dots.checkVisibility() && box(dots).width > 0,
    seen: seen.map((one) => one.textContent),
    widths: seen.map((one) => Math.round(box(one).width)),
    shortened: seen.filter(shortened).map((one) => box(one).width),
  };
}
const room = (container: Element) => container.querySelector("[data-room]") as HTMLElement;

for (const [keep, tall] of ENDS) {
  test(`keeping the ${keep}, a width settles one way whether it was narrowed or widened to`, async () => {
    const widths = Array.from({ length: 45 }, (_, step) => 20 + step * 8);
    const truth = new Map<number, ReturnType<typeof drawn>>();
    for (const width of widths) {
      const fresh = await render(<Line keep={keep} tall={tall} width={width} />);
      truth.set(width, drawn(fresh.container));
      await fresh.unmount();
    }
    expect(truth.get(20)).toEqual({ dots: true, seen: [], widths: [], shortened: [] });
    expect(truth.get(372)).toMatchObject({ dots: false, seen: { length: 3 } });

    const screen = await render(<Line keep={keep} tall={tall} width={20} />);
    for (const width of [...widths, ...[...widths].reverse()]) {
      room(screen.container).style.width = `${width}px`;
      await expect
        .poll(() => drawn(screen.container), { message: `${width}px` })
        .toEqual(truth.get(width));
    }
  });

  test(`keeping the ${keep}, a … with the whole query stands wherever a term is out of sight`, async () => {
    for (const size of [16, 32]) {
      document.documentElement.style.fontSize = `${size}px`;
      for (let width = size * 2; width < size * 25; width += size / 2) {
        const screen = await render(<Line keep={keep} tall={tall} width={width} />);
        const { dots, seen, shortened } = drawn(screen.container);
        const at = `${width}px at ${size}px text`;
        expect(dots, at).toBe(seen.length < TERMS.length);
        const mark = screen.container.querySelector("[data-terms-cut]") as Element;
        expect(mark.getAttribute("title"), at).toBe(dots ? "the whole query" : "");
        for (const part of [mark, screen.container.querySelector("[data-terms]") as Element]) {
          expect(box(part).right, at).toBeLessThanOrEqual(box(room(screen.container)).right + 0.5);
        }
        // One term too narrow to be told from another gives way as well.
        for (const wide of shortened) expect(wide, at).toBeGreaterThanOrEqual(size * 4.4);
        // Out of sight, each is still there to be read aloud.
        await expect.element(screen.getByText("first light")).toBeInTheDocument();
        expect(
          screen.container.querySelectorAll("[inert], [aria-hidden=true] [title]"),
        ).toHaveLength(0);
        await screen.unmount();
      }
    }
  });
}

test("a term alone is cut while enough of it is left to read, and stays however little while lit", async () => {
  const long: Term[] = [{ kind: "tag", value: "a-name-that-goes-on-and-on-and-on" }];
  const at = async (width: number, held: boolean) => {
    const screen = await render(
      <Line keep="last" tall={false} terms={long} held={held} width={width} />,
    );
    const { dots, seen } = drawn(screen.container);
    await screen.unmount();
    return [dots, seen.length];
  };
  expect(await at(120, false)).toEqual([false, 1]);
  expect(await at(60, false)).toEqual([true, 0]);
  expect(await at(60, true)).toEqual([false, 1]);
});

/** What the results' header has for words that were typed, beside terms that are chips. */
const Words = ({ words, chips = [], width }: { words: string; chips?: Term[]; width: number }) => (
  <div data-room style={{ display: "flex", width }}>
    <TermLine keep="first" tall whole="the whole query">
      <TermWords>{words}</TermWords>
      {chips.map((shape) => (
        <TermChip key={shape.kind} shape={shape} text={shape.kind} tall />
      ))}
    </TermLine>
  </div>
);

for (const [what, chips] of [
  ["alone", []],
  ["before other terms", TERMS],
] as const) {
  test(`a plain word ${what} ends in an ellipsis where a chip gives way, one way for each width`, async () => {
    const words = "sphinx-at-first-light";
    const widths = Array.from({ length: 24 }, (_, step) => 48 + step * 4);
    const look = (container: Element) => {
      const word = container.querySelector("[data-terms] > .truncate") as HTMLElement;
      return { ...drawn(container), cut: shortened(word) };
    };
    const truth = new Map<number, ReturnType<typeof look>>();
    for (const width of widths) {
      const fresh = await render(<Words words={words} chips={[...chips]} width={width} />);
      const now = look(fresh.container);
      expect(now, `${width}px`).toMatchObject({
        seen: [words],
        cut: true,
        dots: chips.length > 0,
      });
      truth.set(width, now);
      await fresh.unmount();
    }
    const screen = await render(<Words words={words} chips={[...chips]} width={20} />);
    for (const width of [...widths, ...[...widths].reverse()]) {
      room(screen.container).style.width = `${width}px`;
      await expect
        .poll(() => look(screen.container), { message: `${width}px` })
        .toEqual(truth.get(width));
    }
  });
}

test("a plain word cut short has the whole of it as its tooltip", async () => {
  const screen = await render(<Words words="sphinx-at-first-light" width={60} />);
  const word = screen.getByText("sphinx-at-first-light");
  await userEvent.hover(word);
  await expect.element(word).toHaveAttribute("title", "sphinx-at-first-light");
});
