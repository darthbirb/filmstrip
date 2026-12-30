import { Fragment, type ReactNode } from "react";

/** `tall` is for a row that begins with a control, which its term lines up with. */
export type Fact = readonly [term: string, value: ReactNode, tall?: "tall"];

/**
 * Terms in a column beside their values, each row a chip high, or over them where the container they
 * are in is too narrow. `--term` widens the column.
 * DESIGN.md "Components".
 */
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className="m-0 grid grid-cols-[minmax(var(--term,--spacing(13)),max-content)_minmax(0,1fr)] @max-facts:grid-cols-[minmax(0,1fr)] gap-x-3 gap-y-2.25">
      {facts.map(([term, value, tall]) => (
        <Fragment key={term}>
          <dt
            className={`font-semibold text-fg-dim text-ui ${tall ? "@max-facts:leading-(--spacing-chip) leading-(--spacing-control)" : "leading-(--spacing-chip)"}`}
          >
            {term}
          </dt>
          <dd className="m-0 @max-facts:-mt-2 min-w-0 break-words font-semibold text-fg text-ui tabular-nums leading-(--spacing-chip)">
            {value}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
