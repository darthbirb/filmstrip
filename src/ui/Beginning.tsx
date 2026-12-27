import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import { Button } from "./Button";
import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";

/** A way to begin: a button, and the line under it saying what it is for. */
export type Way = { label: string; glyph: GlyphName; line: string; onClick: () => void };

type Props = {
  glyph: GlyphName;
  title: string;
  lead: string;
  /** The half of the lead the buttons do not say, all there is room for in a short window. */
  short: string;
  ways: readonly Way[];
  /** What a way starts is already asking, so every way waits, sunk. */
  waiting: boolean;
};

/**
 * The empty state for someone who has seen nothing yet: a lead, then each way to begin over what
 * it is for. Where the whole of it is taller than its place the glyph goes, and each line becomes
 * its button's tooltip. DESIGN.md "Components".
 */
export function Beginning(props: Props) {
  const { ways, waiting } = props;
  const place = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);

  const measure = () => {
    const room = place.current?.getBoundingClientRect().height ?? 0;
    const needs = whole.current?.getBoundingClientRect().height ?? 0;
    if (room > 0) setCut(needs > room);
  };
  useLayoutEffect(measure);
  const resized = useEffectEvent(measure);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => resized());
    if (place.current) observer.observe(place.current);
    if (whole.current) observer.observe(whole.current);
    return () => observer.disconnect();
  }, []);

  // A button sunk while it had the focus drops it, so it is given back once the wait is over.
  const pressed = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (waiting) return;
    if (document.activeElement === document.body) pressed.current?.focus();
    pressed.current = null;
  }, [waiting]);

  return (
    <div ref={place} className="relative h-full">
      <div className="flex min-h-full items-center">
        <Face
          {...props}
          cut={cut}
          ways={ways.map((way) => ({
            ...way,
            onClick: (button) => {
              pressed.current = button;
              way.onClick();
            },
          }))}
        />
      </div>
      {/* The whole of it, out of sight, so what has no room is measured. */}
      <div inert aria-hidden className="invisible absolute inset-0 overflow-hidden">
        <div ref={whole}>
          <Face {...props} cut={false} />
        </div>
      </div>
    </div>
  );
}

type FaceProps = Omit<Props, "ways"> & {
  cut: boolean;
  ways: readonly (Omit<Way, "onClick"> & { onClick: (button: HTMLButtonElement) => void })[];
};

function Face({ glyph, title, lead, short, ways, waiting, cut }: FaceProps) {
  return (
    <div
      className={`flex w-full flex-col items-center gap-2 text-center ${cut ? "px-2" : "px-6 py-4"}`}
    >
      {!cut && <Glyph name={glyph} className="text-fg-faint text-glyph-large" />}
      <p className="m-0 text-empty text-fg">{title}</p>
      <p className="m-0 max-w-(--spacing-note) text-pretty text-fg-dim text-small">
        {cut ? short : lead}
      </p>
      <div
        className={`flex max-w-full flex-wrap justify-center gap-x-6 ${cut ? "gap-y-1.5 pt-1.5" : "gap-y-3 pt-4"}`}
      >
        {ways.map((way) => (
          <div key={way.label} className="flex w-first-way max-w-full flex-col items-center gap-2">
            <Button
              glyph={way.glyph}
              kind="add"
              disabled={waiting}
              title={cut ? way.line : undefined}
              onClick={(event) => way.onClick(event.currentTarget)}
            >
              {way.label}
            </Button>
            {!cut && (
              <p className="m-0 max-w-(--spacing-note) text-pretty text-fg-dim text-small">
                {way.line}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
