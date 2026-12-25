import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { type AskKey, tooltip } from "./tooltip";

type Props = {
  glyph: GlyphName;
  label: string;
  /** What the label's short tail leaves out, for whoever reads it aloud. */
  description?: string;
  /** The key its tooltip names after the label. */
  shortcut?: AskKey;
  onClick: () => void;
  pressed?: boolean;
  /** Whether what it discloses is open. */
  expanded?: boolean;
  /** A chip high on the `nested` corner, beside words rather than among a bar's controls. */
  small?: boolean;
  /** Where the focus goes when a sheet hung from what holds this closes. */
  focusBack?: boolean;
  /** The filled family, for a glyph naming a state the button is in rather than an action. */
  filled?: boolean;
  disabled?: boolean;
  /** Mirrors the glyph, for the panel on the other side. */
  flip?: boolean;
  /** For the one that destroys or forgets: red at rest, filled red under the pointer. */
  danger?: boolean;
};

const REST =
  "bg-raised text-fg-mid inset-ring-line-control enabled:hover:bg-raised-hi enabled:hover:text-fg enabled:hover:inset-ring-line-control-hi enabled:active:bg-inset aria-pressed:bg-raised-hi aria-pressed:text-fg aria-pressed:inset-ring-line-control-hi aria-expanded:bg-raised-hi aria-expanded:text-fg aria-expanded:inset-ring-line-control-hi";
const DANGER =
  "bg-danger-tint text-danger inset-ring-line-danger enabled:hover:bg-danger enabled:hover:text-on-danger enabled:active:bg-danger-press";

/** A control-sized square holding one glyph, on a raised ring; its label is its name and tooltip. */
export function GlyphButton({
  glyph,
  label,
  description,
  shortcut,
  onClick,
  pressed,
  expanded,
  small = false,
  focusBack,
  filled,
  disabled = false,
  flip,
  danger = false,
}: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-description={description}
      aria-pressed={pressed}
      aria-expanded={expanded}
      data-focus-back={focusBack}
      {...tooltip(label, shortcut)}
      disabled={disabled}
      onClick={onClick}
      className={`focus-ring grid shrink-0 place-items-center inset-ring transition-colors duration-(--motion-quick) disabled:bg-inset disabled:text-fg-faint disabled:inset-ring-line motion-reduce:transition-none ${small ? "size-chip rounded-nested text-glyph-small" : "size-control rounded-control text-icon"} ${danger ? DANGER : REST}`}
    >
      <Glyph name={glyph} filled={filled} flip={flip} />
    </button>
  );
}
