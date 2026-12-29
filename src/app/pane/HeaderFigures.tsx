import { useRef } from "react";

import { useShed } from "../../ui/shed";
import { Figures, type Wording } from "../../ui/Upright";

/**
 * What the pane's header sums up. With no room for them all the last figures go first, and are still
 * read aloud. DESIGN.md "Components".
 */
export function HeaderFigures({ parts }: { parts: Wording }) {
  const row = useRef<HTMLSpanElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const shed = useShed({
    row,
    copy,
    steps: parts.length - 1,
    needs: (taken, { whole, widths, gap }) =>
      parts
        .slice(parts.length - taken)
        .reduce((left, part) => left - (widths.get(part) ?? 0) - gap, whole),
  });
  const kept = parts.slice(0, parts.length - shed);
  const gone = parts.slice(parts.length - shed);
  return (
    <span ref={row} className="relative min-w-0 flex-1 truncate">
      <span>
        <Figures parts={kept} />
        {gone.length > 0 && <span className="sr-only left-0">, {gone.join(", ")}</span>}
      </span>
      <span
        inert
        aria-hidden
        className="pointer-events-none invisible absolute top-0 left-0 size-0 overflow-hidden"
      >
        <span
          ref={copy}
          className="flex w-max gap-[calc(--spacing(4)+var(--outline))] whitespace-nowrap"
        >
          {parts.map((part) => (
            <span key={part} data-piece={part}>
              {part}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}
