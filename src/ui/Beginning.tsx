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
  /** What a way starts is already asking, so no way can be pressed. */
  waiting: boolean;
};

/**
 * The empty state for someone who has seen nothing yet: a lead, then each way to begin over what
 * it is for. Where the whole of it is taller than its place the glyph goes, then each line becomes
 * its button's tooltip, and in the lowest place the ways stand alone. DESIGN.md "Components".
 */
export function Beginning(props: Props) {
  const { ways, waiting } = props;
  const place = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLDivElement>(null);
  const lineless = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState<Cut>("none");

  const measure = () => {
    const room = place.current?.getBoundingClientRect().height ?? 0;
    const needs = whole.current?.getBoundingClientRect().height ?? 0;
    const [glyph, title] = whole.current?.querySelectorAll<HTMLElement>(".glyph, p") ?? [];
    const without = needs - ((title?.offsetTop ?? 0) - (glyph?.offsetTop ?? 0));
    const least = lineless.current?.getBoundingClientRect().height ?? 0;
    if (room > 0)
      setCut(
        needs <= room ? "none" : without <= room ? "glyph" : least <= room ? "lines" : "words",
      );
  };
  useLayoutEffect(measure);
  const resized = useEffectEvent(measure);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => resized());
    if (place.current) observer.observe(place.current);
    if (whole.current) observer.observe(whole.current);
    if (lineless.current) observer.observe(lineless.current);
    return () => observer.disconnect();
  }, []);

  // A button disabled while it had the focus drops it, so it is given back once the wait is over.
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
          <Face {...props} cut="none" />
        </div>
        <div ref={lineless}>
          <Face {...props} cut="lines" />
        </div>
      </div>
    </div>
  );
}

/** What has gone for want of height, each with those before it: "words" is the title and the lead. */
type Cut = "none" | "glyph" | "lines" | "words";

type FaceProps = Omit<Props, "ways"> & {
  cut: Cut;
  ways: readonly (Omit<Way, "onClick"> & { onClick: (button: HTMLButtonElement) => void })[];
};

function Face({ glyph, title, lead, short, ways, waiting, cut: gone }: FaceProps) {
  const bare = gone === "words";
  const cut = bare || gone === "lines";
  return (
    <div
      className={`flex w-full flex-col items-center text-center ${cut ? "gap-1 px-1" : "gap-1.75 px-5 py-3"}`}
    >
      {gone === "none" && <Glyph name={glyph} className="mb-1 text-fg-dim text-glyph-large" />}
      <p className={bare ? "sr-only" : `m-0 text-fg ${cut ? "text-empty" : "text-welcome"}`}>
        {title}
      </p>
      <p
        className={
          bare ? "sr-only" : "m-0 max-w-first-ways text-pretty font-semibold text-fg-mid text-ui"
        }
      >
        {cut ? short : lead}
      </p>
      <div
        className={`flex max-w-full flex-wrap ${cut ? `justify-center gap-x-2.25 gap-y-1.5 ${bare ? "" : "pt-1.5"}` : "mt-3 w-first-ways gap-x-8 gap-y-4"}`}
      >
        {ways.map((way) => (
          <div
            key={way.label}
            className={`flex max-w-full flex-col items-start gap-2.5 text-left ${cut ? "" : "min-w-0 flex-1 basis-first-way"}`}
          >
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
              <p className="m-0 text-pretty font-semibold text-fg-mid text-ui">{way.line}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
