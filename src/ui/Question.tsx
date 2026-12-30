import { type MouseEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";

import { FilesToggle } from "./Banner";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { DismissButton } from "./DismissButton";
import { Glyph } from "./Glyph";
import type { GlyphName } from "./glyphs";
import { ContextMenu } from "./Menu";
import { comeIntoSight, NOTICE, NOTICE_PLACE, NoticeHead, NoticeList } from "./Notice";

/** One answer, which moves files. `short` names it in the folded menu, where the question already says the verb. */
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

const MEASURED = "invisible absolute flex w-max gap-2.25";

/**
 * Something only you can settle, above the grid in the banner's shape: the question, its answers
 * under it, the one that destroys at the far end, and × to answer none, or Cancel after them. The
 * answers hold one line or all fold into one button, and a fold that still does not fit stacks.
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
    if (root.current) comeIntoSight(root.current);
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

  // Stacked, an answer has a line to itself, and where that is short its words take two.
  const stacked = shape === "stacked";
  // Apart from the answers that keep the files, at the line's far end.
  const wayOut = (shown: boolean) => (
    <span className="ml-auto flex min-w-0 flex-wrap justify-end gap-2.25">
      {last && (
        <Button wraps={shown && stacked} kind="danger" glyph="trash" onClick={once(last.onChoose)}>
          {last.label}
        </Button>
      )}
      {cancelOnLine && (
        <Button ref={shown ? out : undefined} onClick={onDismiss}>
          {dismiss}
        </Button>
      )}
    </span>
  );
  // Drawn twice, once out of sight to be measured, so only the one on the line holds the ref.
  const foldedButton = (shown: boolean) => (
    <Button
      ref={shown ? foldButton : undefined}
      wraps={shown && stacked}
      kind="move"
      glyph="moveTo"
      opens="menu"
      expanded={menu !== null}
      detail={<Glyph name="chevronDown" className="text-glyph-small" />}
      onClick={() => setMenu(foldButton.current)}
    >
      {fold}
    </Button>
  );
  const everyChoice = choices.map((choice) => (
    <Button
      key={choice.id}
      kind="move"
      glyph="moveTo"
      detail={choice.detail}
      onClick={once(choice.onChoose)}
    >
      {choice.label}
    </Button>
  ));

  return (
    <div className={NOTICE_PLACE}>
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
        className={`${NOTICE} outline-none`}
      >
        <NoticeHead
          glyph="question"
          id={said}
          sentence={sentence}
          detail={detail}
          actions={files && <FilesToggle open={files.open} onToggle={files.onToggle} />}
          end={!cancelOnLine && <DismissButton ref={out} label={dismiss} onClick={onDismiss} />}
        />
        {(choices.length > 0 || last || box) && (
          <div className="flex flex-col gap-2.5 px-3 pb-3">
            {(choices.length > 0 || last) && (
              <div ref={line} className="relative min-w-0">
                {/* Both lines as they would be drawn, out of sight, so the fold is measured, not guessed. */}
                {choices.length > 0 && (
                  <>
                    <div ref={named} inert aria-hidden className={MEASURED}>
                      {everyChoice}
                      {wayOut(false)}
                    </div>
                    <div ref={folded} inert aria-hidden className={MEASURED}>
                      {foldedButton(false)}
                      {wayOut(false)}
                    </div>
                  </>
                )}
                <div
                  className={`flex gap-2.25 ${stacked ? "flex-col items-start *:ml-0" : "items-start"}`}
                >
                  {shape === "named" ? everyChoice : foldedButton(true)}
                  {wayOut(true)}
                </div>
              </div>
            )}
            {box && <Checkbox label={box.label} checked={box.checked} onChange={box.onChange} />}
          </div>
        )}
        {files?.open && <NoticeList>{files.list}</NoticeList>}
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
