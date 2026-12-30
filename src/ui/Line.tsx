import type { ReactNode } from "react";

import type { GlyphName } from "./glyphs";
import { Note } from "./Note";

type Props = {
  glyph: GlyphName;
  /** One sentence: what the act did, or what came back. */
  sentence: string;
  /** The way back, under the sentence, when there is one. */
  action?: ReactNode;
  boxed?: boolean;
  onDismiss: () => void;
};

/**
 * What just happened at your request, at the foot of the panel it was asked from: the Band's
 * slot and shape without its alarm, a check in green. DESIGN.md "Components".
 */
export function Line({ glyph, sentence, ...note }: Props) {
  return (
    <Note glyph={glyph} ink={glyph === "done" ? "text-add-ink" : "text-fg-mid"} {...note}>
      <span className="text-pretty font-semibold text-fg text-ui tabular-nums">{sentence}</span>
    </Note>
  );
}
