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

/** Figures side by side, an upright line between each two; what is empty leaves no line. */
export function Figures({ parts }: { parts: readonly ReactNode[] }) {
  const shown = parts.filter((part) => part !== false && part != null && part !== "");
  return shown.map((part, at) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no other name, and never reorder.
    <Fragment key={at}>
      {at > 0 && <Upright />}
      {part}
    </Fragment>
  ));
}
