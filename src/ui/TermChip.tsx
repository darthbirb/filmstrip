import type { Shape } from "../ipc/bindings/Shape";
import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";

type Props = {
  /** A folder, a place, a tag or a label; text is never a chip. */
  shape: Exclude<Shape, { kind: "text" }>;
  /** The term as the query reads it, for the tooltip. */
  text: string;
  /** Takes the term out of the query; a chip without it is read-only. */
  onRemove?: () => void;
  /** Backspace's first press: the next removes it. */
  plated?: boolean;
  /** As tall as a tag is elsewhere, in the results' header. */
  tall?: boolean;
  /** Its place in a line that keeps its last term in sight, which lays them out from the end. */
  place?: number;
};

const PLACES: Record<"sorting" | "trash", { glyph: GlyphName; title: string }> = {
  sorting: { glyph: "sortingBox", title: "Sorting Box" },
  trash: { glyph: "trash", title: "Trash" },
};

/**
 * A term the field understood, in the shape its kind has in the pane's details: a folder or a place
 * square with its filled glyph, a tag a pill, a label its key sunk beside its value. Flat, since
 * only its × can be pressed, and never wider than its place. DESIGN.md "Components".
 */
export function TermChip({
  shape,
  text,
  onRemove,
  plated = false,
  tall = false,
  place: order,
}: Props) {
  const pill = shape.kind === "tag";
  // The field is on `ground`, where the header and the list are not, so its greys are a step apart.
  const grey = onRemove ? "bg-raised text-fg" : "bg-wash text-fg";
  const tone = plated ? "bg-fg-mid text-panel" : pill ? "bg-tag-ground text-on-tag-ground" : grey;
  const over = plated
    ? ""
    : pill
      ? "hover:bg-raised hover:text-fg"
      : "text-fg-dim hover:ground-chosen hover:text-fg";
  const box = `inline-flex min-w-0 max-w-full shrink-0 whitespace-nowrap font-bold text-small ${tall ? "h-chip" : "h-term"}`;
  const remove = onRemove && (
    <button
      type="button"
      aria-label={`Remove ${text}`}
      title="Remove"
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onRemove}
      className={`grid size-chip-remove shrink-0 place-items-center rounded-full ${over}`}
    >
      <Glyph name="close" className="text-glyph-small" />
    </button>
  );
  if (shape.kind === "label") {
    return (
      <span title={text} style={{ order }} className={`${box} overflow-clip rounded-nested`}>
        <span
          className={`flex min-w-0 items-center px-2 text-fg-mid ${onRemove ? "bg-panel" : "bg-ground"}`}
        >
          <span className="truncate">{shape.key}</span>
        </span>
        <span
          className={`flex min-w-0 items-center gap-0.5 pl-2 ${onRemove ? "pr-0.5" : "pr-2"} ${tone}`}
        >
          <span className="truncate">{shape.value}</span>
          {remove}
        </span>
      </span>
    );
  }
  const place = shape.kind === "place" ? PLACES[shape.place] : undefined;
  const glyph = shape.kind === "path" ? "folder" : place?.glyph;
  const label =
    shape.kind === "tag"
      ? shape.value
      : shape.kind === "path"
        ? (shape.titles.at(-1) ?? "")
        : (place?.title ?? "");
  const ends = pill ? "rounded-full pl-2.5" : "rounded-nested pl-2";
  return (
    <span
      title={shape.kind === "path" ? shape.titles.join(" › ") : text}
      style={{ order }}
      className={`${box} items-center gap-1.25 ${tone} ${ends} ${onRemove ? "pr-0.5" : pill ? "pr-2.5" : "pr-2"}`}
    >
      {glyph && (
        <Glyph
          name={glyph}
          filled
          className={`text-glyph-small ${plated ? "text-panel" : "text-fg-dim"}`}
        />
      )}
      <span className="truncate">{label}</span>
      {remove}
    </span>
  );
}
