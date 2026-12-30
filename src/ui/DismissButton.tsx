import type { Ref } from "react";

import { Glyph } from "./Glyph";
import { type AskKey, tooltip } from "./tooltip";

type Props = {
  /** Its name, and its tooltip unless `title` says it shorter. */
  label: string;
  title?: string;
  /** The key its tooltip names. */
  shortcut?: AskKey;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
};

/** A quiet × that puts something away: no ring at rest, the wash under the pointer. DESIGN.md "Components". */
export function DismissButton({ label, title = label, shortcut, onClick, ref }: Props) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      {...tooltip(title, shortcut)}
      onClick={onClick}
      className="focus-ring grid size-control shrink-0 place-items-center rounded-control text-fg-mid text-glyph transition-colors duration-(--motion-quick) hover:bg-wash hover:text-fg motion-reduce:transition-none"
    >
      <Glyph name="close" />
    </button>
  );
}
