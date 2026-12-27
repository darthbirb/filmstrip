import { type MouseEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";

import { FilesToggle } from "./Banner";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { ContextMenu } from "./Menu";

/** One answer. `short` names it in the folded menu, where the question already says the verb. */
export type Answer = {
  id: string;
  label: string;
  short: string;
  /** Quiet words after the label, on the line and in the fold alike. */
  detail?: string;
  onChoose: () => void;
};

/** Answers that can fold come with what their fold says and shows, or there are none. */
type Choices =
  | {
      /** Answers that stand on the line together, or all fold into one button whose menu names them. */
      choices: readonly Answer[];
      /** The folded menu's glyph for each answer. */
      choiceGlyph: GlyphName;
      /** What the one button says once the answers have folded into it. */
      fold: string;
    }
  | { choices?: undefined; choiceGlyph?: undefined; fold?: undefined };

type Props = Choices & {
  sentence: string;
  /** Why it is asked, and what an answer costs, under the question. */
  detail?: string;
  /** The answer that destroys: last on the line, and never folded. */
  last?: { label: string; onChoose: () => void };
  box?: { label: string; checked: boolean; onChange: (checked: boolean) => void };
  /** The files it is about, in a list that opens under the answers. */
  files?: { open: boolean; onToggle: () => void; list: ReactNode };
  /** What × is called: Cancel, unless answering none keeps something. */
  dismiss?: string;
  /** An answer that cannot be undone: the keyboard starts on the way out rather than the question. */
  guarded?: boolean;
  /** Cancel stands on the line after the answers, where × would be at the end of the question. */
  cancelOnLine?: boolean;
  onDismiss: () => void;
};

/**
 * A click on an answer, but for the second of a double click: the first can have brought up another
 * question in the same place, which that one would answer unread.
 */
const once = (choose: () => void) => (event: MouseEvent) => {
  if (event.detail < 2) choose();
};

/**
 * Something only you can settle, above the grid in the banner's shape: the question, its answers
 * under it, and × to answer none, or Cancel after the answers. The answers hold one line or all
 * fold into one button, and a fold that still does not fit stacks. Measured against its own line.
 * DESIGN.md "Components".
 */
export function Question({
  sentence,
  detail,
  choices = [],
  choiceGlyph = "moveTo",
  fold = "",
  last,
  box,
  files,
  dismiss = "Cancel",
  guarded = false,
  cancelOnLine = false,
  onDismiss,
}: Props) {
  const said = useId();
  const root = useRef<HTMLElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const named = useRef<HTMLDivElement>(null);
  const folded = useRef<HTMLDivElement>(null);
  const foldButton = useRef<HTMLButtonElement>(null);
  const out = useRef<HTMLButtonElement>(null);
  const [shape, setShape] = useState<"named" | "folded" | "stacked">("named");
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const labels = choices.map((choice) => choice.label).join("\n");

  // The question has just come up in answer to a key or a click: the keyboard goes to it.
  useLayoutEffect(() => {
    const first = guarded ? out.current : root.current;
    first?.focus({ preventScroll: true });
  }, [guarded]);

  useLayoutEffect(() => {
    const element = line.current;
    if (!element || labels === "") return;
    const measure = () => {
      const room = element.clientWidth;
      const width = (row: typeof named) => row.current?.scrollWidth ?? 0;
      if (room <= 0) return;
      setShape(width(named) <= room ? "named" : width(folded) <= room ? "folded" : "stacked");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [labels]);

  const lastButton = last && (
    <Button kind="danger" onClick={once(last.onChoose)}>
      {last.label}
    </Button>
  );
  const cancelButton = (shown: boolean) =>
    cancelOnLine && (
      <Button ref={shown ? out : undefined} onClick={onDismiss}>
        {dismiss}
      </Button>
    );
  // Drawn twice, once out of sight to be measured, so only the one on the line holds the ref.
  const foldedButton = (shown: boolean) => (
    <Button
      ref={shown ? foldButton : undefined}
      kind="move"
      opens="menu"
      expanded={menu !== null}
      detail={<Glyph name="chevronDown" className="text-glyph-small" />}
      onClick={() => setMenu(foldButton.current)}
    >
      {fold}
    </Button>
  );
  const everyChoice = choices.map((choice) => (
    <Button key={choice.id} kind="move" detail={choice.detail} onClick={once(choice.onChoose)}>
      {choice.label}
    </Button>
  ));

  return (
    <div className="shrink-0 px-3 pb-2">
      <section
        ref={root}
        aria-labelledby={said}
        data-question
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          onDismiss();
        }}
        className="flex flex-col rounded-control bg-panel outline-none inset-ring inset-ring-line-danger"
      >
        <div
          className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 py-2 pr-2 pl-3 ${files?.open ? "border-rule border-b" : ""}`}
        >
          <Glyph name="warning" className="text-danger-ink text-icon" />
          <span className="flex min-w-0 items-center gap-2.5">
            <span id={said} className="min-w-0 flex-1 text-fg text-ui tabular-nums">
              {sentence}
            </span>
            {files && !cancelOnLine && <FilesToggle open={files.open} onToggle={files.onToggle} />}
          </span>
          {cancelOnLine ? (
            files ? (
              <FilesToggle open={files.open} onToggle={files.onToggle} />
            ) : (
              <span />
            )
          ) : (
            <button
              ref={out}
              type="button"
              aria-label={dismiss}
              title={dismiss}
              onClick={onDismiss}
              className="focus-ring grid size-control shrink-0 place-items-center rounded-control text-fg-dim text-glyph transition-colors duration-(--motion-quick) hover:bg-wash hover:text-fg motion-reduce:transition-none"
            >
              <Glyph name="close" />
            </button>
          )}
          {detail && (
            <span className="col-span-2 col-start-2 text-pretty text-fg-dim text-small tabular-nums">
              {detail}
            </span>
          )}
          {(choices.length > 0 || last) && (
            <div ref={line} className="relative col-span-2 col-start-2 min-w-0">
              {/* Both lines as they would be drawn, out of sight, so the fold is measured, not guessed. */}
              {choices.length > 0 && (
                <>
                  <div
                    ref={named}
                    inert
                    aria-hidden
                    className="invisible absolute flex w-max gap-1.5"
                  >
                    {everyChoice}
                    {lastButton}
                    {cancelButton(false)}
                  </div>
                  <div
                    ref={folded}
                    inert
                    aria-hidden
                    className="invisible absolute flex w-max gap-1.5"
                  >
                    {foldedButton(false)}
                    {lastButton}
                    {cancelButton(false)}
                  </div>
                </>
              )}
              <div
                className={`flex gap-1.5 ${shape === "stacked" ? "flex-col items-start" : "items-center"}`}
              >
                {shape === "named" ? everyChoice : foldedButton(true)}
                {lastButton}
                {cancelButton(true)}
              </div>
            </div>
          )}
          {box && (
            <div className="col-span-2 col-start-2">
              <Checkbox label={box.label} checked={box.checked} onChange={box.onChange} />
            </div>
          )}
        </div>
        {files?.open && <div className="max-h-45 overflow-auto">{files.list}</div>}
      </section>
      {menu && (
        <ContextMenu
          label={fold}
          groups={[
            choices.map((choice) => ({
              id: choice.id,
              label: choice.short,
              detail: choice.detail,
              glyph: choiceGlyph,
              kind: "move",
              onSelect: choice.onChoose,
            })),
          ]}
          anchor={{ element: menu }}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
