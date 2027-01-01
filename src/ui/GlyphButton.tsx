import { type ComponentProps, type MouseEvent, type Ref, useState } from "react";

import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { KINDS, type Kind } from "./kinds";
import { type AskKey, tooltip } from "./tooltip";

type Props = {
  glyph: GlyphName;
  label: string;
  /** What the label's short tail leaves out, for whoever reads it aloud. */
  description?: string;
  /** The key its tooltip names after the label. */
  shortcut?: AskKey;
  /** The click, whose button a picker opened from it anchors to. */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** The popover it opens and shuts, by its id. */
  popoverTarget?: string;
  /** What it opens, which it stays lifted for while `expanded`. */
  opens?: ComponentProps<"button">["aria-haspopup"];
  kind?: Kind;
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
  /** The glyph swells and settles as the button is turned on, never where it was on already. */
  swells?: boolean;
  /** Mirrors the glyph, for the panel on the other side. */
  flip?: boolean;
  /** No tab stop, where the keyboard has a way of its own. */
  pointerOnly?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

/** A raised square holding one glyph; its label is its name and its tooltip. DESIGN.md "Components". */
export function GlyphButton({
  glyph,
  label,
  description,
  shortcut,
  onClick,
  popoverTarget,
  opens,
  kind = "plain",
  pressed,
  expanded,
  small = false,
  focusBack,
  filled,
  disabled = false,
  swells = false,
  flip,
  pointerOnly = false,
  ref,
}: Props) {
  const [was, setWas] = useState({ pressed, turned: false });
  if (was.pressed !== pressed) setWas({ pressed, turned: true });
  return (
    <button
      ref={ref}
      type="button"
      popoverTarget={popoverTarget}
      aria-haspopup={opens}
      aria-label={label}
      aria-description={description}
      aria-pressed={pressed}
      aria-expanded={expanded}
      data-focus-back={focusBack}
      {...tooltip(label, shortcut)}
      disabled={disabled}
      tabIndex={pointerOnly ? -1 : undefined}
      onClick={onClick}
      className={`focus-ring raise grid shrink-0 place-items-center ${small ? "size-chip rounded-nested text-glyph-small" : "size-control rounded-control text-icon"} ${KINDS[kind]}`}
    >
      <Glyph
        name={glyph}
        filled={filled}
        flip={flip}
        className={swells && pressed && was.turned ? "star-swell" : ""}
      />
    </button>
  );
}
