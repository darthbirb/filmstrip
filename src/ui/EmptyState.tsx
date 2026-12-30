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

/** What a surface says when it has nothing to show: a large quiet glyph, a title, and a fact if it has one. */
export function EmptyState({ glyph, title, note, path, children }: Props) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
      <Glyph
        name={glyph}
        className="in-[.bg-stage]:text-on-veil-faint text-fg-faint text-glyph-large"
      />
      <p className="m-0 in-[.bg-stage]:text-on-veil text-empty text-fg">{title}</p>
      {note && (
        <p className="m-0 max-w-(--spacing-note) in-[.bg-stage]:text-on-veil-mid text-fg-dim text-small">
          {note}
        </p>
      )}
      {path && (
        <p className="m-0 break-all font-mono font-normal in-[.bg-stage]:text-on-veil-mid text-fg-dim text-small">
          {path}
        </p>
      )}
      {children && (
        <div className="flex max-w-full flex-wrap justify-center gap-1.5 pt-1.5">{children}</div>
      )}
    </div>
  );
}

/** What a list a filter narrowed to nothing says, the filter's words quoted as they were typed. */
export function NothingMatches({ term }: { term: string }) {
  return <EmptyState glyph="search" title={`Nothing Matches “${term}”`} />;
}
