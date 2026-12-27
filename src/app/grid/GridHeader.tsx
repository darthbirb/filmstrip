import { useRef } from "react";

import { useShed } from "../../ui/shed";
import { Breadcrumb, Folded } from "../navigation/Breadcrumb";
import { useIndex } from "../navigation/index-store";
import { usePlace } from "../place";
import { usePreferences } from "../preferences";
import { useSearchOutcome } from "../search/results";
import { headerFit, headerNeeds, headerSteps, WHOLE } from "./header-fit";
import { SortOrder } from "./SortOrder";
import { TileSize } from "./TileSize";

/** The rest of the room at the row's end, which goes with the gaps' halves. */
const Tail = () => <span data-piece="tail" className="-ml-2.25 w-1.5 shrink-0" />;

/**
 * The grid's header: where the user is, then the order and the tile size. What has no room gives
 * way in a fixed order, the place's own name last. With no place it is a bare strip. Artboards ›
 * The header, narrowing.
 */
export function GridHeader() {
  const row = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const place = usePlace();
  // Everything the header says comes from these, so it is drawn and measured with them.
  useIndex();
  usePreferences();
  useSearchOutcome(place?.kind === "search" ? place.query : undefined);
  const above = place?.kind === "folder" ? place.path.length - 1 : 0;
  const taken = useShed({
    row,
    copy,
    steps: headerSteps(above),
    needs: (steps, drawn) => headerNeeds(above, steps, drawn),
  });
  const fit = headerFit(above, taken);
  return (
    <div
      ref={row}
      className={`relative flex h-full min-w-0 flex-1 items-center pr-2 ${fit.reverse ? "gap-2.25" : "gap-[--spacing(1.125)]"}`}
    >
      <Breadcrumb fit={fit} />
      <SortOrder fit={fit} />
      {place && <TileSize fit={fit} />}
      {fit.reverse && <Tail />}
      {/* The whole header as it would be drawn, out of sight, so what gives way is measured. */}
      <div inert aria-hidden className="invisible absolute inset-0 overflow-hidden">
        <div ref={copy} className="flex w-max items-center gap-2.25">
          <Breadcrumb fit={WHOLE} />
          <SortOrder fit={WHOLE} />
          {place && <TileSize fit={WHOLE} />}
          <Tail />
          {/* What a step puts in the place of what it takes, and the name's floor. */}
          <span data-piece="folded" className="absolute flex">
            <Folded groups={[]} />
          </span>
          <span data-piece="control" className="absolute w-control" />
          <span data-piece="nameGap" className="absolute w-1" />
          <span data-piece="nameMin" className="absolute w-header-name-min" />
        </div>
      </div>
    </div>
  );
}
