import { Fragment, type ReactNode } from "react";

export type Fact = readonly [term: string, value: ReactNode];

/** Terms in a column beside their values, each row a chip high. DESIGN.md "Components". */
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className="m-0 grid grid-cols-[minmax(--spacing(13),max-content)_minmax(0,1fr)] gap-x-3 gap-y-2.25">
      {facts.map(([term, value]) => (
        <Fragment key={term}>
          <dt className="font-semibold text-fg-dim text-ui leading-(--spacing-chip)">{term}</dt>
          <dd className="m-0 min-w-0 break-words font-semibold text-fg text-ui tabular-nums leading-(--spacing-chip)">
            {value}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
