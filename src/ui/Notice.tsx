import type { ReactNode } from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";

/** A message over the grid: flat, since only what is in it can be pressed. DESIGN.md "Components". */
export const NOTICE =
  "flex flex-col overflow-hidden rounded-overlay border-(length:--outline) border-line bg-card";

/** Where a message stands: the grid's own inset from its edges and from the one over it. */
export const NOTICE_PLACE = "shrink-0 px-grid-inset pt-grid-inset";

type HeadProps = {
  glyph: GlyphName;
  /** Something failed or was refused. */
  bad?: boolean;
  sentence: string;
  /** For what the sentence names. */
  id?: string;
  /** Quieter words under the sentence. */
  detail?: string;
  /** Its buttons, on the sentence's line, or under it where they would leave it no room. */
  actions?: ReactNode;
  /** What puts it away, always at the far end of the first line. */
  end?: ReactNode;
};

/** A message's first line. The glyph and the end keep to the sentence's first line as it wraps. */
export function NoticeHead({ glyph, bad = false, sentence, id, detail, actions, end }: HeadProps) {
  return (
    <div className="flex items-start gap-2.5 px-3 py-2.5">
      <span className="grid h-control shrink-0 place-items-center">
        <Glyph
          name={glyph}
          className={`text-glyph-rail ${bad ? "text-danger-ink" : "text-fg-mid"}`}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2.5 gap-y-1.5">
        <span className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5 py-1.5">
          <span
            id={id}
            className="wrap-anywhere scroll-mt-8 text-pretty font-bold text-fg text-ui tabular-nums"
          >
            {sentence}
          </span>
          {detail && (
            <span className="wrap-anywhere text-pretty text-fg-dim text-small tabular-nums">
              {detail}
            </span>
          )}
        </span>
        {actions && <span className="flex max-w-full flex-wrap gap-2.25">{actions}</span>}
      </span>
      {end}
    </div>
  );
}

/** What a message is about, in a list that opens under it. */
export function NoticeList({ children }: { children: ReactNode }) {
  return (
    <div className="max-h-notice-list overflow-y-auto overflow-x-hidden border-rule border-t-(length:--outline)">
      {children}
    </div>
  );
}
