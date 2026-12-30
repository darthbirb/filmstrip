import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { Copying } from "../../ipc/bindings/Copying";
import type { DeleteKind } from "../../ipc/bindings/DeleteKind";
import type { Deleting } from "../../ipc/bindings/Deleting";
import type { Exporting } from "../../ipc/bindings/Exporting";
import type { LibraryTotals } from "../../ipc/bindings/LibraryTotals";
import type { Moving } from "../../ipc/bindings/Moving";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import type { Tally } from "../../ipc/bindings/Tally";
import { cancelCopy, cancelDelete, cancelExport, cancelMove, revealPath } from "../../ipc/commands";
import { files, formatBytes, formatCount, formatDate, midSentence } from "../../lib/format";
import { Band } from "../../ui/Band";
import { Button } from "../../ui/Button";
import { DismissButton } from "../../ui/DismissButton";
import { FirstFit } from "../../ui/FirstFit";
import { Glyph } from "../../ui/Glyph";
import { GlyphButton } from "../../ui/GlyphButton";
import { Line } from "../../ui/Line";
import { keepEscape } from "../../ui/Menu";
import { keyboardIntoSight } from "../../ui/Notice";
import { PushDown } from "../../ui/PushDown";
import { OVER, SURFACE } from "../../ui/surface";
import { Tallies, type TallyNote, type TallyRow } from "../../ui/Tallies";
import type { Wording } from "../../ui/Upright";
import { WorkLine } from "../../ui/WorkLine";
import { whenFaded } from "../../ui/when-faded";
import { failed } from "../failure";
import { useFullScreen } from "../pane/full-screen";
import { showInPane } from "../pane/pane-store";
import { setPlace } from "../place";
import { dirName, shownFailed } from "../undo/lines";
import { redo, undo } from "../undo/undo";
import { isUndoNews, undoNews } from "../undo/undo-news";
import { refusalSentence } from "./add-source";
import { type FootNews, setNews, useNews } from "./foot-slot";
import { useIndex } from "./index-store";
import { useWork } from "./work-store";

/** The panel's baseline and, above it, the walk in progress. DECISIONS.md "Background work". */
export function Foot({ rail = false }: { rail?: boolean }) {
  const { progress } = useWork();
  const news = useNews();
  const full = useFullScreen();
  const anchor = `--foot-${useId().replace(/[^\w-]/g, "")}`;
  // Folded, a line that has been answered leaves: the grid is what shows the files are back. In
  // full screen all of it is said over the picture.
  const answered = rail && (news?.kind === "undone" || news?.kind === "said");
  const shown = news !== null && !answered && !full;

  // Newest highest, above the walk, as the foot is ordered by permanence from the bottom.
  const jobs: Job[] = [
    ...(progress?.copies ?? []).map((copy) => ({ kind: "copy" as const, ...copy })),
    ...(progress?.moves ?? []).map((one) => ({ kind: "move" as const, ...one })),
    ...(progress?.exports ?? []).map((one) => ({ kind: "export" as const, ...one })),
    ...(progress?.deletes ?? []).map((one) => ({
      ...one,
      deleting: one.kind,
      kind: "delete" as const,
    })),
  ].sort((a, b) => b.jobId - a.jobId);
  const left = progress ? progress.pending + progress.running : 0;
  const busy = progress !== null && progress.phase !== "idle";
  const done = progress?.completed ?? 0;
  const percent = done + left > 0 ? Math.round((done / (done + left)) * 100) : 0;

  const scroller = useRef<HTMLDivElement>(null);
  const told = useRef<FootNews | null>(null);
  // News stands at the top, so what arrives scrolls there. A line that only lost its Undo is not new.
  useLayoutEffect(() => {
    const was = told.current;
    told.current = news;
    const same = news?.kind === "said" && was && "line" in was && was.line === news.line;
    const box = scroller.current;
    const opening = box?.firstElementChild;
    if (!shown || same || !box || !opening) return;
    const place = () => {
      box.scrollTop = 0;
      keyboardIntoSight(box);
    };
    place();
    // Easing open, it pushes the lines under it down after they were placed.
    const growing = new ResizeObserver(place);
    growing.observe(opening);
    const eased = opening.getAnimations().map((animation) => animation.finished);
    void Promise.allSettled(eased).then(() => {
      growing.disconnect();
      place();
    });
  }, [news, shown]);

  return (
    // Ordered by permanence from the bottom: the count, the walk, then what waits to be read.
    <div
      className="flex max-h-2/3 w-full shrink-0 flex-col"
      style={{ anchorName: anchor } as CSSProperties}
    >
      <div
        ref={scroller}
        className="min-h-0 overflow-y-auto overflow-x-hidden [&_button]:scroll-my-2"
      >
        <PushDown open={shown}>{shown && <News news={news} rail={rail} />}</PushDown>
        {jobs.map((job) => (
          <JobLine key={job.jobId} job={job} rail={rail} />
        ))}
        <PushDown open={busy}>
          <WorkLine what={`Indexing ${formatCount(left)}`} percent={percent} rail={rail} />
        </PushDown>
      </div>
      <Baseline rail={rail} anchor={anchor} />
    </div>
  );
}

/** A copy's, a move's, an export's or a delete's line, by the job that runs it. */
type Job =
  | (Copying & { kind: "copy" })
  | (Moving & { kind: "move" })
  | (Exporting & { kind: "export" })
  | (Omit<Deleting, "kind"> & { kind: "delete"; deleting: DeleteKind });

const NONE: Tally = { count: 0, bytes: 0 };
const NOTHING: LibraryTotals = {
  pictures: NONE,
  videos: NONE,
  other: NONE,
  all: NONE,
  sorting: NONE,
  trash: NONE,
};

/** The library's line, each wording giving up a whole part: "files", then the size. */
function wordings({ count, bytes }: Tally): Wording[] {
  const figure = formatCount(count);
  const counted = files(count);
  if (count === 0) return [[counted], [figure]];
  const size = formatBytes(bytes);
  return [[counted, size], [figure, size], [figure]];
}

/**
 * What the library holds and weighs, opening its totals above the foot, or beside the rail when
 * folded. DECISIONS.md "Navigation".
 */
function Baseline({ rail, anchor }: { rail: boolean; anchor: string }) {
  const { sources, totals, unopened } = useIndex();
  const id = useId();
  const own = `--baseline-${id.replace(/[^\w-]/g, "")}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [fit, setFit] = useState(0);
  const texts = unopened === null ? wordings((totals ?? NOTHING).all) : [];
  const whole = texts[0]?.join(" · ") ?? "";

  return (
    <>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={whole || "Library"}
        disabled={unopened !== null}
        title={(rail || fit > 0) && whole ? whole : "Library · Show Totals"}
        style={rail ? ({ anchorName: own } as CSSProperties) : undefined}
        className={`focus-ring-inset flex h-foot w-full shrink-0 items-center border-line border-t-(length:--outline) text-small transition-colors duration-(--motion-quick) motion-reduce:transition-none ${rail ? "justify-center" : "gap-2.25 pr-2 pl-4 text-left"} ${open ? "bg-wash text-fg-mid" : "text-fg-dim enabled:hover:bg-wash enabled:hover:text-fg-mid disabled:text-fg-faint"}`}
      >
        <Glyph name="source" className="text-glyph" />
        {!rail && <FirstFit texts={texts} onFit={setFit} className="flex-1 tabular-nums" />}
      </button>
      <div
        ref={surface}
        id={id}
        popover="auto"
        role="dialog"
        aria-label="Library"
        tabIndex={-1}
        onToggle={(event) => {
          const opened = event.newState === "open";
          setOpen(opened);
          if (opened) setDrawn(true);
          else whenFaded(surface.current, () => setDrawn(false));
          if (opened) surface.current?.focus();
          else if (
            surface.current?.contains(document.activeElement) ||
            document.activeElement === document.body
          )
            trigger.current?.focus();
        }}
        onKeyDown={keepEscape}
        style={
          (rail
            ? { positionAnchor: own, left: "anchor(right)", bottom: "anchor(bottom)" }
            : {
                positionAnchor: anchor,
                left: "anchor(left)",
                bottom: "anchor(top)",
                positionTryFallbacks: "flip-block",
              }) as CSSProperties
        }
        className={`ml-tile-gap w-menu outline-none ${OVER.start} ${SURFACE}`}
      >
        {drawn && <Totals totals={totals ?? NOTHING} sources={sources ?? []} />}
      </div>
    </>
  );
}

/** By kind, then what waits and what is thrown away, then the sources, any that is away named. */
function Totals({ totals, sources }: { totals: LibraryTotals; sources: readonly SourceSummary[] }) {
  const size = (tally: Tally) => (tally.count > 0 ? formatBytes(tally.bytes) : undefined);
  const row = (label: string, tally: Tally, sum = false): TallyRow => ({
    label,
    count: tally.count,
    trail: size(tally),
    sum,
  });
  const away = sources.filter((source) => !source.reachable);
  const groups: TallyRow[][] = [
    [
      row("Pictures", totals.pictures),
      row("Videos", totals.videos),
      ...(totals.other.count > 0 ? [row("Other", totals.other)] : []),
      row("In All", totals.all, true),
    ],
    [row("Sorting Box", totals.sorting), row("Trash", totals.trash)],
    [
      {
        label: "Sources",
        count: sources.length,
        trail: away.length > 0 ? `${formatCount(away.length)} offline` : undefined,
      },
    ],
  ];
  return <Tallies heading="Library" groups={groups} notes={away.map(offlineNote)} />;
}

/** A source that is away is still counted, from what the index last read of it. */
function offlineNote(source: SourceSummary): TallyNote {
  const held = source.itemCount;
  if (held === 0) return { key: source.id, text: `${source.title} is offline.` };
  const one = held === 1;
  let counted = `${formatCount(held)} of its files ${one ? "is" : "are"} indexed.`;
  if (source.indexedAt !== null) {
    const day = midSentence(formatDate(source.indexedAt));
    const when = day === "today" || day === "yesterday" ? day : `on ${day}`;
    counted = `Its ${files(held)} ${one ? "was" : "were"} last indexed ${when}.`;
  }
  return { key: source.id, text: `${source.title} is offline. ${counted}` };
}

const RAIL_SLOT = "grid place-items-center border-line border-t-(length:--outline) py-2";

/** What the Band says, for news of something refused or not done that has no Undo or Redo. */
function troubleIn(news: FootNews): { sentence: string; detail?: string; path?: string } | null {
  switch (news.kind) {
    case "refused": {
      const { why, clash, path } = news.refused;
      return { sentence: refusalSentence(why, clash), path };
    }
    case "keyRefused":
      return { sentence: news.line, detail: news.detail, path: news.path };
    case "binRefused":
    case "kept":
      return { sentence: news.line, detail: news.detail };
    case "failed":
    case "skipped":
      return { sentence: news.line };
    default:
      return null;
  }
}

/** The slot's one piece of news: a refusal, or what an act or an undo did. DECISIONS.md "Undo". */
export function News({ news, rail }: { news: FootNews; rail: boolean }) {
  const { sources } = useIndex();
  const dismiss = () => setNews(null);
  const trouble = troubleIn(news);
  if (trouble) {
    const { sentence, detail, path } = trouble;
    const first = news.kind === "skipped" && sources?.length !== 0 ? news.first : null;
    if (!rail) {
      return (
        <Band
          sentence={sentence}
          detail={detail}
          path={path}
          action={
            first !== null && (
              <Button glyph="trash" onClick={() => showInTrash(first)}>
                Show in Trash
              </Button>
            )
          }
          onDismiss={dismiss}
        />
      );
    }
    const whole = [sentence, detail, path].filter(Boolean).join(" ");
    return (
      <div className={RAIL_SLOT}>
        <OutOfRail
          news={news}
          sentence={[sentence, detail].filter(Boolean).join(" ")}
          path={path}
          alarm
        >
          {first !== null ? (
            <GlyphButton
              glyph="trash"
              label="Show in Trash"
              description={whole}
              onClick={() => showInTrash(first)}
            />
          ) : (
            <DismissButton label="Dismiss" title={whole} onClick={dismiss} />
          )}
        </OutOfRail>
      </div>
    );
  }
  if (rail) {
    return (
      <div className={RAIL_SLOT}>
        {news.kind === "done" || news.kind === "undoFailed" ? (
          // One button for both, so a failed press keeps the focus on it.
          <OutOfRail news={news} sentence={news.kind === "undoFailed" ? news.line : null} alarm>
            <GlyphButton
              glyph="undo"
              label="Undo"
              shortcut={() => "Ctrl+Z"}
              description={news.line}
              onClick={() => void undo(news.batchId)}
            />
          </OutOfRail>
        ) : news.kind === "redoFailed" ? (
          <OutOfRail news={news} sentence={news.line} alarm>
            <GlyphButton
              glyph="redo"
              label="Redo"
              shortcut={() => "Ctrl+Y"}
              description={news.line}
              onClick={() => void redo(news.batchId)}
            />
          </OutOfRail>
        ) : news.kind === "exported" ? (
          <GlyphButton
            glyph="folderOpen"
            label="Show in Explorer"
            description={news.line}
            onClick={() =>
              void revealPath(news.path).catch(failed(shownFailed(dirName(news.path))))
            }
          />
        ) : (
          <OutOfRail news={news} sentence={news.kind === "noFiles" ? NO_FILES : nothing(news)}>
            <span className="grid size-control place-items-center text-fg-dim text-icon">
              <Glyph name={news.kind === "noFiles" ? "paste" : redoing(news) ? "redo" : "undo"} />
            </span>
          </OutOfRail>
        )}
      </div>
    );
  }
  if (isUndoNews(news)) {
    return undoNews(news, dismiss);
  }
  if (news.kind === "exported") {
    return (
      <Line
        glyph="done"
        sentence={news.line}
        action={
          <Button
            glyph="folderOpen"
            onClick={() =>
              void revealPath(news.path).catch(failed(shownFailed(dirName(news.path))))
            }
          >
            Show in Explorer
          </Button>
        }
        onDismiss={dismiss}
      />
    );
  }
  if (news.kind === "noFiles") {
    return <Line glyph="paste" sentence={NO_FILES} onDismiss={dismiss} />;
  }
  if (news.kind === "said") {
    return <Line glyph="done" sentence={news.line} onDismiss={dismiss} />;
  }
  return (
    <Line glyph={redoing(news) ? "redo" : "undo"} sentence={nothing(news)} onDismiss={dismiss} />
  );
}

const NO_FILES = "The clipboard holds no files.";

const redoing = (news: FootNews) => news.kind === "nothing" && news.redo === true;

const nothing = (news: FootNews) => (redoing(news) ? "Nothing to redo." : "Nothing to undo.");

/** Goes to the Trash with a file there in the pane. */
function showInTrash(itemId: number) {
  const trash = { kind: "trash" } as const;
  setPlace(trash);
  showInPane(itemId, trash);
}

/**
 * Folded, the rail has no room for the sentence, so it comes out beside the slot, wrapping short of
 * the window's edge, and goes at the next key or click, which reaches what is under it. A failure
 * has the Band's glyph.
 */
function OutOfRail({
  news,
  sentence,
  path,
  alarm = false,
  children,
}: {
  news: FootNews;
  sentence: string | null;
  path?: string;
  alarm?: boolean;
  children: ReactNode;
}) {
  const line = useRef<HTMLDivElement>(null);
  const anchor = `--out-${useId().replace(/[^\w-]/g, "")}`;
  // The top layer escapes the folded face's hiding, so it shows only while the rail is the face shown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new piece of news comes out afresh.
  useLayoutEffect(() => {
    if (!line.current?.closest("[inert]")) line.current?.showPopover();
  }, [news]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new piece of news comes out afresh.
  useEffect(() => {
    const said = performance.now();
    const go = (event: Event) => {
      // The key or click that said it may still be on its way through the page.
      if (event.timeStamp < said || !line.current?.matches(":popover-open")) return;
      line.current.hidePopover();
    };
    window.addEventListener("keydown", go, true);
    window.addEventListener("pointerdown", go, true);
    return () => {
      window.removeEventListener("keydown", go, true);
      window.removeEventListener("pointerdown", go, true);
    };
  }, [news]);
  return (
    <span style={{ anchorName: anchor } as CSSProperties} className="grid">
      {children}
      {sentence !== null && (
        <div
          ref={line}
          popover="manual"
          style={
            {
              positionAnchor: anchor,
              left: "anchor(right)",
              top: "auto",
              bottom: "anchor(bottom)",
              right: "var(--spacing-tile-gap)",
            } as CSSProperties
          }
          className="pointer-events-none m-0 ml-tile-gap min-h-control open:flex items-center gap-2 rounded-control border-(length:--outline) border-line bg-card px-2.5 py-1.25 font-semibold text-fg text-ui"
        >
          {alarm && <Glyph name="warning" className="shrink-0 text-danger-ink text-icon" />}
          <span className="min-w-0 text-pretty wrap-anywhere">
            {sentence}
            {path && <span className="font-mono font-normal text-fg-dim"> {path}</span>}
          </span>
        </div>
      )}
    </span>
  );
}

/** What a copy's or a move's line says it is doing: an undo's moves files back, a redo's on. */
function carrying(job: Extract<Job, { kind: "copy" | "move" }>) {
  if (job.kind === "copy") return `Copying to ${job.to}`;
  if (!job.back) return `Moving to ${job.to}`;
  return job.to ? `Moving back to ${job.to}` : `Moving ${files(job.whole)} back`;
}

/** What a delete's line says it is deleting. */
function deleting(job: Extract<Job, { kind: "delete" }>) {
  if (job.deleting === "empty") return "Emptying the Trash";
  if (job.deleting === "folder") return `Deleting ${job.name}`;
  if (job.deleting === "forGood") return `Deleting ${files(job.whole)} permanently`;
  return `Deleting ${files(job.whole)}`;
}

/** What a job's line says, and what its × is called and does. */
function working(job: Job): { what: string; stop: string; cancel: typeof cancelCopy } {
  if (job.kind === "export")
    return { what: `Exporting ${job.zip}`, stop: "Cancel Export", cancel: cancelExport };
  if (job.kind === "delete")
    return { what: deleting(job), stop: "Cancel Delete", cancel: cancelDelete };
  const what = carrying(job);
  if (job.kind === "copy") return { what, stop: "Cancel Copy", cancel: cancelCopy };
  const act = job.back ? "Undo" : job.redo ? "Redo" : "Move";
  return { what, stop: `Cancel ${act}`, cancel: cancelMove };
}

/**
 * A job's own line, the walk's shape: what it does, how far, and its ×, which cancels it after the
 * file in hand. Emptying the Trash has none, since what has gone has gone, and its description says
 * so. DECISIONS.md "Background work".
 */
function JobLine({ job, rail }: { job: Job; rail: boolean }) {
  const { what, stop, cancel } = working(job);
  const emptying = job.kind === "delete" && job.deleting === "empty";
  const whole = job.kind === "export" ? `Exporting to ${job.path}` : what;
  return (
    <WorkLine
      what={what}
      percent={job.whole > 0 ? Math.round((job.done / job.whole) * 100) : 0}
      title={`${whole} · ${formatCount(job.whole - job.done)} of ${formatCount(job.whole)} left`}
      description={emptying ? "It cannot be cancelled: what has gone has gone." : undefined}
      cancel={
        emptying
          ? undefined
          : { label: stop, onCancel: () => void cancel(job.jobId).catch(() => false) }
      }
      rail={rail}
    />
  );
}
