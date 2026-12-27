import { Files, formatCount } from "../lib/format";
import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";

type Props = {
  glyph: GlyphName;
  label: string;
  /** Rides the glyph's corner, since the square has no room at its end. */
  count?: number;
  /** Filled names a place, outlined names an action. DESIGN.md "Typography". */
  filled?: boolean;
  selected?: boolean;
  pressed?: boolean;
  /** A place with nothing to open yet: `fg-faint`, and the pointer lights nothing. */
  disabled?: boolean;
  onClick: () => void;
};

/** A place in a folded rail: a square of glyph, wearing the count its row would end in. */
export function RailButton({
  glyph,
  label,
  count,
  filled,
  selected,
  pressed,
  disabled = false,
  onClick,
}: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={selected || undefined}
      aria-pressed={pressed}
      title={count === undefined ? label : `${label} · ${Files(count)}`}
      disabled={disabled}
      onClick={onClick}
      // Disabled, it changes at once: at launch it is drawn a moment before the sources are read.
      className={`focus-ring relative grid size-rail-button shrink-0 place-items-center rounded-control text-glyph-rail ${
        disabled
          ? "text-fg-faint"
          : `transition-colors duration-(--motion-quick) motion-reduce:transition-none ${
              selected
                ? "ground-chosen text-fg"
                : "text-fg-mid hover:bg-wash hover:text-fg aria-pressed:bg-wash aria-pressed:text-fg"
            }`
      }`}
    >
      <Glyph name={glyph} filled={filled} />
      {count !== undefined && (
        <span className="-top-1.25 -right-1.75 absolute flex h-mark-badge min-w-mark-badge items-center justify-center rounded-mark-badge bg-fg-mid px-1 text-micro text-panel tabular-nums">
          {formatCount(count)}
        </span>
      )}
    </button>
  );
}
