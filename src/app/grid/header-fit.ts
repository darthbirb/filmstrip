import type { Drawn } from "../../ui/shed";

/** What the grid's header still shows of each thing that can give way. DESIGN.md "Components". */
export type HeaderFit = {
  tileWord: boolean;
  /** How many of the folders above are folded into the … step, from the source down. */
  folded: number;
  /** "9 in all", the second of a folder's two figures. */
  all: boolean;
  sortWord: boolean;
  count: boolean;
  /** Whether the name is whole; past this it is cut, down to `header-name-min`. */
  name: boolean;
  /** The dropdowns' carets, and the separator after … with the space after it. */
  carets: boolean;
  /** Reverse as a button of its own, and the gaps between and after the controls whole. */
  reverse: boolean;
  /** Search Everywhere's words. */
  wider: boolean;
};

// After the tile size's word and the folders above, in the order they go.
const REST = ["all", "sortWord", "count", "name", "carets", "reverse", "wider"] as const;

/** How many steps the header can take under a folder with this many above it. */
export function headerSteps(above: number) {
  return 1 + above + REST.length;
}

/** What is left once the header has taken this many steps. */
export function headerFit(above: number, taken: number): HeaderFit {
  const kept = (step: (typeof REST)[number]) => taken <= 1 + above + REST.indexOf(step);
  return {
    tileWord: taken < 1,
    folded: Math.min(Math.max(taken - 1, 0), above),
    all: kept("all"),
    sortWord: kept("sortWord"),
    count: kept("count"),
    name: kept("name"),
    carets: kept("carets"),
    reverse: kept("reverse"),
    wider: kept("wider"),
  };
}

export const WHOLE = headerFit(0, 0);

/** How wide the header is once it has taken this many steps, from its copy drawn whole. */
export function headerNeeds(above: number, taken: number, { whole, widths, gap }: Drawn) {
  const fit = headerFit(above, taken);
  const width = (piece: string) => widths.get(piece) ?? 0;
  let needs = whole;
  for (let step = 0; step < fit.folded; step += 1) needs -= width(`above-${step}`);
  if (fit.folded > 0) needs += width("folded");
  if (!fit.tileWord) needs -= width("tileWord");
  if (!fit.all) needs -= width("all");
  if (!fit.sortWord) needs -= width("sortWord");
  if (!fit.count) needs -= width("count") - width("all");
  if (!fit.name) needs -= Math.max(0, width("name") - width("nameMin")) + width("detailsGap");
  const dropdowns = ["sort", "tile"].filter((piece) => widths.has(piece));
  if (!fit.carets) {
    if (fit.folded > 0) needs -= width("separator") + width("nameGap");
    for (const piece of dropdowns) needs -= width(piece) - width(`${piece}Word`) - width("control");
  }
  if (!fit.reverse) {
    if (widths.has("reverse")) needs -= width("reverse") + gap;
    needs -= (dropdowns.length * gap) / 2 + width("tail");
  }
  if (!fit.wider && widths.has("wider")) needs -= width("wider") - width("control");
  return needs;
}
