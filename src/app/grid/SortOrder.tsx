import type { SortKey } from "../../ipc/bindings/SortKey";
import { SORT_KEYS } from "../../ipc/sort";
import { Dropdown } from "../../ui/Dropdown";
import { GlyphButton } from "../../ui/GlyphButton";
import { usePlace } from "../place";
import { type HeaderFit, WHOLE } from "./header-fit";
import { chooseKey, reverse, shuffle, sortPlace, useSort } from "./sort";

// The five keys and what each reads at first and reversed. DECISIONS.md "Sorting a place".
const WORDS: Record<SortKey, { label: string; first?: string; reversed?: string }> = {
  taken: { label: "Date Taken", first: "Newest First", reversed: "Oldest First" },
  added: { label: "Date Added", first: "Newest First", reversed: "Oldest First" },
  size: { label: "Size", first: "Largest First", reversed: "Smallest First" },
  length: { label: "Length", first: "Longest First", reversed: "Shortest First" },
  random: { label: "Random" },
};
const KEYS = SORT_KEYS.map((value) => ({ value, ...WORDS[value] }));

/**
 * The order a place's grid runs in, and the button that turns it over, in the grid's header; in the
 * narrowest one that button is a row of the order's menu.
 */
export function SortOrder({ fit = WHOLE }: { fit?: HeaderFit }) {
  const place = usePlace();
  const kind = sortPlace(place);
  const sort = useSort(place);
  if (!kind) return null;
  const key = KEYS.find((candidate) => candidate.value === sort.key) ?? KEYS[0];
  const random = sort.key === "random";
  const desc = sort.dir === "desc";
  const now = desc ? key?.first : key?.reversed;
  const next = desc ? key?.reversed : key?.first;
  return (
    <>
      <Dropdown
        label="Sort"
        title={random ? "Sort · Random" : `Sort · ${key?.label}, ${now}`}
        glyph={random ? "shuffle" : desc ? "sortDescending" : "sortAscending"}
        options={KEYS}
        value={sort.key}
        onChange={(chosen) => chooseKey(kind, chosen)}
        act={
          random
            ? {
                label: "Shuffle",
                hint: "a new order",
                glyph: "reshuffle",
                onSelect: () => shuffle(kind),
              }
            : fit.reverse
              ? undefined
              : {
                  label: "Reverse",
                  hint: next ?? "",
                  glyph: "reverse",
                  onSelect: () => reverse(kind),
                }
        }
        shows={{ word: fit.sortWord, caret: fit.carets, piece: "sort" }}
      />
      {fit.reverse && (
        <span data-piece="reverse" className="flex shrink-0">
          <GlyphButton
            glyph="reverse"
            label={random ? "Reverse · Not for Random" : `Reverse · ${next}`}
            description={random ? "A random order has no direction." : undefined}
            disabled={random}
            onClick={() => reverse(kind)}
          />
        </span>
      )}
    </>
  );
}
