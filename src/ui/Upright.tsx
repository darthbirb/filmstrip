import { Fragment, type ReactNode } from "react";

/** Words that stand side by side, an upright line between each two. */
export type Wording = readonly string[];

/** The short faint line between two figures, read aloud as a pause. DESIGN.md "Shapes". */
export function Upright() {
  return (
    <>
      <span className="sr-only">, </span>
      <span aria-hidden="true" className="upright" />
    </>
  );
}

const present = (parts: readonly ReactNode[]) =>
  parts.filter((part) => part !== false && part != null && part !== "");

/** Figures side by side, an upright line between each two; what is empty leaves no line. */
export function Figures({ parts }: { parts: readonly ReactNode[] }) {
  return present(parts).map((part, at) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no other name, and never reorder.
    <Fragment key={at}>
      {at > 0 && <Upright />}
      {part}
    </Fragment>
  ));
}

/**
 * The same over as many lines as they need, one figure over two only where it is wider than its
 * place. Each figure brings the upright before it, and one that starts a line has its upright cut off
 * with the edge, so none hangs at either end.
 */
export function WrappedFigures({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <span className="block overflow-hidden">
      <span data-hangs className="-ml-[calc(--spacing(4)+var(--outline))] flex flex-wrap">
        {present(parts).map((part, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no other name, and never reorder.
          <span key={at} className="flex max-w-full">
            {at > 0 && <span className="sr-only">, </span>}
            <span aria-hidden="true" className="upright shrink-0 self-center" />
            <span className="min-w-0">{part}</span>
          </span>
        ))}
      </span>
    </span>
  );
}
