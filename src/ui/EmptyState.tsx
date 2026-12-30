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
    <div className="flex min-h-full flex-col items-center justify-center gap-1.75 p-5 text-center">
      <Glyph
        name={glyph}
        className="mb-1 in-[.bg-stage]:text-on-veil-faint text-fg-dim text-glyph-large"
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

/** What a list a filter narrowed to nothing says, the filter's words quoted as they were typed. */
export function NothingMatches({ term }: { term: string }) {
  return <EmptyState glyph="search" title={`Nothing Matches “${term}”`} />;
}
