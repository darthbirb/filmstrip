import type { ReactNode } from "react";

import { Note } from "./Note";

type Props = {
  /** One line, said where the act began. */
  sentence: string;
  /** The folder it is about, in the mono a source's row uses. */
  path?: string;
  /** Why, in words, under the sentence. */
  detail?: string;
  /** The way to what it is about, under the sentence, when there is one. */
  action?: ReactNode;
  boxed?: boolean;
  onDismiss: () => void;
};

/** What could not be done, at the foot of the panel it was asked from. DESIGN.md "Components". */
export function Band({ sentence, path, detail, ...note }: Props) {
  return (
    <Note glyph="warning" ink="text-danger-ink" {...note}>
      <span className="text-pretty font-semibold text-fg text-ui tabular-nums">{sentence}</span>
      {detail && <span className="text-pretty text-fg-dim text-small">{detail}</span>}
      {path && (
        // Cut, so it asks for no room of its own.
        <span
          className="w-0 min-w-full truncate font-mono font-normal text-fg-dim text-small"
          title={path}
        >
          {path}
        </span>
      )}
    </Note>
  );
}
