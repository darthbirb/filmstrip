import type { ReactNode } from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";

type Props = {
  glyph: GlyphName;
  title: string;
  /** A count or a name the title cannot hold. Most places have nothing to add, and draw no line. */
  note?: ReactNode;
  /** Where something was or is, in the face that tells a path's segments apart. */
  path?: string;
  /** The one thing worth doing here, where there is one. Most places have none. */
  children?: ReactNode;
};

const LINE =
  "wrap-anywhere m-0 max-w-(--spacing-note) text-pretty in-[.bg-stage]:text-on-veil-mid text-fg-mid text-ui";

/**
 * What a surface says when it has nothing to show: a large quiet glyph, a title, and a fact if it
 * has one. At least as tall as its place and never held to it, so one too tall scrolls from its top.
 */
export function EmptyState({ glyph, title, note, path, children }: Props) {
  return (
    <div
      data-empty
      className="flex min-h-full flex-col items-center justify-center gap-1.75 px-2 py-5 text-center short:py-2"
    >
      <Glyph
        name={glyph}
        className="mb-1 short:hidden in-[.bg-stage]:text-on-veil-faint text-fg-dim text-glyph-large"
      />
      <p className="wrap-anywhere m-0 text-pretty in-[.bg-stage]:text-on-veil text-empty text-fg">
        {title}
      </p>
      {note && <p className={`${LINE} font-semibold`}>{note}</p>}
      {path && <p className={`${LINE} font-mono font-normal`}>{path}</p>}
      {children && (
        <div className="mt-1.5 flex max-w-full flex-wrap justify-center gap-2.25 [&_button]:scroll-my-3">
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * A place of its own for an empty state with something else above or below it, where nothing round
 * them scrolls: it takes the room that is left and scrolls inside it. In a section of Settings too
 * low for that it takes what it needs, and the section scrolls.
 */
export function EmptyRoom({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`focus-ring-inset min-h-0 flex-1 shallow:flex-none shallow:overflow-visible overflow-auto [container-type:size] shallow:[container-type:inline-size] ${className}`}
    >
      {children}
    </div>
  );
}

/** What a list a filter narrowed to nothing says, the filter's words quoted as they were typed. */
export function NothingMatches({ term }: { term: string }) {
  return <EmptyState glyph="search" title={`Nothing Matches “${term}”`} />;
}
