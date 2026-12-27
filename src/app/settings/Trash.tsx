import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { Counted } from "../../ipc/bindings/Counted";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { ToEmpty } from "../../ipc/bindings/ToEmpty";
import { emptyTrash, trashToEmpty } from "../../ipc/commands";
import { Bar } from "../../ui/Bar";
import { Button } from "../../ui/Button";
import { Glyph } from "../../ui/Glyph";
import type { GlyphName } from "../../ui/glyphs";
import { RowQuestion } from "../../ui/TermTable";
import { Figures, type Wording } from "../../ui/Upright";
import { failed } from "../failure";
import { libraryChanged } from "../library";
import { setNews } from "../navigation/foot-slot";
import { useIndex } from "../navigation/index-store";
import { useWork } from "../navigation/work-store";
import { reasonSentence, whyFailed } from "../undo/lines";
import { showReport } from "../undo/report-store";
import {
  emptiedBannerLine,
  emptiedLine,
  emptyingLine,
  emptyQuestion,
  heldLine,
  type Said,
  skippedLine,
} from "./empty-words";
import { finishEmptying, getEmptying, startEmptying, useEmptying } from "./settings-store";

// What the library has in the Recycle Bin, where a deleted file goes, and emptying it. Artboards ›
// The Trash in the Recycle Bin; DECISIONS.md "The Trash is the Recycle Bin" and "Emptying the
// Trash".

export function Trash() {
  const held = useIndex().totals?.trash;
  const [asking, setAsking] = useState<ToEmpty | null>(null);
  const started = useEmptying();
  const running = useWork().progress?.deletes.find((one) => one.kind === "empty");
  const emptying = running ?? started;
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const ask = () => {
    void trashToEmpty()
      .then((asked) => setAsking(asked.files.length > 0 ? asked : null))
      .catch(failed("The Trash could not be emptied."));
  };
  const cancel = () => {
    // The button is disabled until the question goes, and a disabled button cannot take the focus.
    flushSync(() => setAsking(null));
    button.current?.focus();
  };
  const answer = (asked: ToEmpty) => {
    setAsking(null);
    root.current?.focus({ preventScroll: true });
    void emptyAll(asked.files);
  };
  const questionKeys = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };

  let said: Wording = held ? heldLine(held) : [];
  let action: ReactNode = null;
  if (emptying) {
    said = emptyingLine(emptying.done, emptying.whole);
    action = (
      <span className="w-head-progress shrink-0">
        <Bar percent={emptying.whole > 0 ? (emptying.done / emptying.whole) * 100 : 0} />
      </span>
    );
  } else if (held && held.count > 0) {
    action = (
      <Button ref={button} kind="danger" disabled={asking !== null} onClick={ask}>
        Empty Trash…
      </Button>
    );
  }
  return (
    <div ref={root} tabIndex={-1} className="flex flex-col gap-2.5 outline-none">
      <header className="flex min-h-control shrink-0 items-center gap-2">
        <h3 className="m-0 text-fg text-heading">Trash</h3>
        <span
          title={said.join(" · ")}
          className="min-w-0 flex-1 truncate text-fg-dim text-small tabular-nums"
        >
          <Figures parts={said} />
        </span>
        {action}
      </header>
      {asking && !emptying && (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape from either answer puts the question away.
        <div
          data-question
          onKeyDown={questionKeys}
          className="overflow-hidden rounded-control border border-line-danger"
        >
          <RowQuestion
            answers={
              <>
                <Button kind="danger" onClick={() => answer(asking)}>
                  Empty Trash
                </Button>
                <Button onClick={cancel}>Cancel</Button>
              </>
            }
          >
            <Pieces said={emptyQuestion(asking.held)} />
          </RowQuestion>
        </div>
      )}
      <Note glyph="recycle">
        Deleted files go to the Windows Recycle Bin, on their own drive. Restore brings them back
        from the Trash.
      </Note>
      <Note glyph="usb">
        On a drive with no Recycle Bin, such as a USB stick or a network share, Delete asks first,
        and deletes permanently.
      </Note>
    </div>
  );
}

/**
 * Permanently deletes the files counted as a job, outside the section, so leaving it loses nothing;
 * the head counts from the job's line once it has one.
 */
async function emptyAll(counted: Counted[]) {
  if (getEmptying()) return;
  startEmptying(counted.length);
  await emptyTrash(counted).catch(async (error: unknown) => {
    finishEmptying();
    await libraryChanged();
    setNews({
      kind: "skipped",
      line: `The Trash could not be emptied. ${whyFailed(error)} What is still in it stays.`,
      first: null,
    });
  });
}

/** How emptying the Trash ended: the foot for what went, the banner for what stayed. */
export async function afterEmptied({ emptied, stopped }: Extract<Deleted, { kind: "empty" }>) {
  finishEmptying();
  await libraryChanged();
  if (stopped) {
    const why = reasonSentence(stopped);
    setNews({
      kind: "skipped",
      line: `The Trash could not be emptied. ${why} What is still in it stays.`,
      first: null,
    });
    return;
  }
  const whole = emptied.deleted + emptied.gone + emptied.kept;
  if (whole === 0) return;
  const [first] = emptied.stayed;
  if (whole === emptied.deleted) setNews({ kind: "said", line: emptiedLine(emptied) });
  else setNews({ kind: "skipped", line: skippedLine(emptied), first: first?.id ?? null });
  showReport(first ? { sentence: emptiedBannerLine(emptied), rows: emptied.stayed } : null);
}

/** A sentence in pieces, the terms it names in `fg`. */
function Pieces({ said }: { said: Said }) {
  return (
    <>
      {said.map((part, index) =>
        typeof part === "string" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence, in order.
          <span key={index}>{part}</span>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence, in order.
          <span key={index} className="whitespace-nowrap text-fg">
            {part.term}
          </span>
        ),
      )}
    </>
  );
}

/** One line under the head on where a deleted file goes. */
function Note({ glyph, children }: { glyph: GlyphName; children: ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-2 px-1 text-fg-dim text-small">
      <Glyph name={glyph} className="shrink-0 text-glyph" />
      <span className="min-w-0 flex-1 text-pretty">{children}</span>
    </p>
  );
}
