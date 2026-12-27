import { Glyph } from "./Glyph";

/** At the end of the choice already made in a list. */
export function Tick() {
  return (
    <span className="ml-auto flex pl-4">
      <Glyph name="done" className="text-fg-dim text-glyph" />
    </span>
  );
}
