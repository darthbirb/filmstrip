import type { MouseEvent, ReactNode } from "react";

import { Glyph } from "./Glyph";
import { takeKeys } from "./taken-keys";

/** A measured value as a chip: a shape, a length, a size. Quiet for what only names a kind. */
export function Stat({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) {
  return (
    <span
      className={`inline-flex h-chip items-center rounded-nested bg-raised px-2 text-small tabular-nums ${quiet ? "text-fg-mid" : "text-fg"}`}
    >
      {children}
    </span>
  );
}

type Props = {
  value: string;
  /** A label's key. A label is never shown without it. PRODUCT.md "Tags and labels". */
  tagKey?: string | null;
  /** Carried down from a folder rather than set on the item itself. */
  inherited?: boolean;
  /** A folder's name, marked with the folder glyph; only renaming the folder changes it. */
  name?: boolean;
  title?: string;
  /** What the title's short tail leaves out, for whoever reads it aloud. */
  description?: string;
  /** Makes the chip a control that searches for it; `adding` when Ctrl was held. */
  onSearch?: (adding: boolean) => void;
  /** A tag its owner can take off: an × under the pointer or the keyboard, and Delete. */
  onRemove?: () => void;
  /** The one a value being typed repeats, outlined in the field's red while it refuses it. */
  echoed?: boolean;
  /** A label's value its owner can change: a click on that half opens it. */
  onEdit?: () => void;
};

// What can be pressed is outlined and lifts; a chip that only says something is flat.
const LIFTS = "cursor-default raise raise-chip";
const ECHOED = "[--edge:var(--color-danger-ink)]";

const HALF = "flex items-center px-1.5";
const KEY = `${HALF} rounded-l-badge bg-ground text-fg-mid`;
const VALUE = `${HALF} min-w-0 rounded-r-badge`;

/** A tag from above that cannot be pressed: with no outline, the wash is what shows it. */
const FLAT_ABOVE = "bg-wash text-fg-mid";

/** A tag's ground: purple for its own, grey for one that comes from above. */
export const pillGround = (inherited: boolean, pressable: boolean) => {
  if (inherited) return pressable ? "bg-panel text-fg-mid hover:bg-wash hover:text-fg" : FLAT_ABOVE;
  return `bg-tag-ground text-on-tag-ground ${pressable ? "hover:bg-tag-ground-hi" : ""}`;
};

/** A tag is a pill; a label is a split chip, its key sunk. Inherited ones sit quieter than an item's own. */
export function Chip({
  value,
  tagKey,
  inherited = false,
  name = false,
  title,
  description,
  onSearch,
  onRemove,
  echoed = false,
  onEdit,
}: Props) {
  const control = onSearch && {
    type: "button" as const,
    onClick: (event: MouseEvent) => onSearch(event.ctrlKey || event.metaKey),
  };
  const removeKeys = onRemove && takeKeys(["Delete", "Backspace"], onRemove);
  const cross = onRemove && (
    <button
      type="button"
      tabIndex={-1}
      title="Remove"
      aria-label={`Remove ${tagKey ? `${tagKey}: ` : ""}${value}`}
      onClick={onRemove}
      className="hidden size-chip-remove shrink-0 place-items-center rounded-full text-glyph-small hover:bg-raised hover:text-fg group-hover:grid group-has-focus-visible:grid"
    >
      <Glyph name="close" />
    </button>
  );
  if (tagKey && onSearch && onRemove && onEdit) {
    // The key searches and the value is changed; Delete on either takes the label off.
    return (
      <span
        data-chip
        className={`group split h-chip max-w-full font-bold text-small focus-ring-within ${LIFTS} ${echoed ? ECHOED : ""}`}
      >
        <button
          {...control}
          data-removable
          title={title}
          aria-description={description}
          {...removeKeys}
          className={`raise-part cursor-default outline-none hover:text-fg ${KEY}`}
        >
          {tagKey}
        </button>
        <span
          className={`gap-0.5 bg-raised text-fg group-hover:bg-raised-hi group-hover:pr-0.5 group-has-focus-visible:pr-0.5 ${VALUE}`}
        >
          <button
            type="button"
            title="Change Value"
            aria-label={`Change ${tagKey}: ${value}`}
            onClick={onEdit}
            {...removeKeys}
            className="raise-part flex h-full min-w-0 cursor-default items-center outline-none"
          >
            <span className="truncate">{value}</span>
          </button>
          {cross}
        </span>
      </span>
    );
  }
  const Tag = onSearch ? "button" : "span";
  if (tagKey) {
    return (
      <Tag
        {...control}
        {...(onSearch && { "data-chip": true })}
        title={title}
        aria-description={description}
        className={`group h-chip max-w-full font-bold text-small ${onSearch ? `split focus-ring ${LIFTS} ${echoed ? ECHOED : ""}` : "inline-flex overflow-hidden rounded-nested"}`}
      >
        <span className={KEY}>{tagKey}</span>
        <span
          className={`${VALUE} ${inherited ? `text-fg-mid ${onSearch ? "bg-panel group-hover:bg-wash group-hover:text-fg" : "bg-wash"}` : `bg-raised text-fg ${onSearch ? "group-hover:bg-raised-hi" : ""}`}`}
        >
          <span className="truncate">{value}</span>
        </span>
      </Tag>
    );
  }
  const ground = pillGround(inherited, onSearch !== undefined);
  if (onSearch && onRemove) {
    // The × is the pointer's; the keyboard removes with Delete, so the chip stays one tab stop.
    return (
      <span
        data-chip
        className={`group inline-flex h-chip max-w-full items-center rounded-full font-bold text-small focus-ring-within ${LIFTS} ${ground} ${echoed ? ECHOED : ""}`}
      >
        <button
          {...control}
          data-removable
          title={title}
          aria-description={description}
          {...removeKeys}
          className="raise-part flex h-full min-w-0 cursor-default items-center rounded-full pr-2.5 pl-2.5 outline-none group-hover:pr-0.5 group-has-focus-visible:pr-0.5"
        >
          <span className="truncate">{value}</span>
        </button>
        <span className="flex group-hover:mr-1 group-has-focus-visible:mr-1">{cross}</span>
      </span>
    );
  }
  return (
    <Tag
      {...control}
      {...(onSearch && { "data-chip": true })}
      title={title}
      aria-description={description}
      className={`inline-flex h-chip max-w-full items-center gap-1.25 rounded-full pr-2.5 font-bold text-small ${name ? "pl-2" : "pl-2.5"} ${ground} ${onSearch ? `focus-ring ${LIFTS} ${echoed ? ECHOED : ""}` : ""}`}
    >
      {name && <Glyph name="folderName" className="text-glyph-small" />}
      <span className="truncate">{value}</span>
    </Tag>
  );
}

type KeyProps = { tagKey: string; title?: string; onSearch: (adding: boolean) => void };

/** A label's key alone, sunk as a key is: a click searches for every value of it. */
export function KeyOnlyChip({ tagKey, title, onSearch }: KeyProps) {
  return (
    <button
      type="button"
      data-chip
      title={title}
      onClick={(event) => onSearch(event.ctrlKey || event.metaKey)}
      className={`inline-flex h-chip min-w-0 max-w-full items-center rounded-nested bg-ground px-2 font-bold text-fg-mid text-small focus-ring hover:bg-wash hover:text-fg ${LIFTS}`}
    >
      <span className="truncate">{tagKey}</span>
    </button>
  );
}
