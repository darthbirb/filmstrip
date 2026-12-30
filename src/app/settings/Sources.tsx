import { type KeyboardEvent, type Ref, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { SourceKind } from "../../ipc/bindings/SourceKind";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { removeSource, renameSource, revealSource, setSourceKind } from "../../ipc/commands";
import { files, formatCount } from "../../lib/format";
import { Band } from "../../ui/Band";
import { Button } from "../../ui/Button";
import { Dropdown } from "../../ui/Dropdown";
import { EmptyState } from "../../ui/EmptyState";
import { Glyph } from "../../ui/Glyph";
import { GlyphButton } from "../../ui/GlyphButton";
import { RowQuestion, Term } from "../../ui/RowQuestion";
import { BOX } from "../../ui/surface";
import { wholeWhenCut } from "../../ui/tooltip";
import { Upright } from "../../ui/Upright";
import { failed } from "../failure";
import { libraryChanged } from "../library";
import { addFolder, refusalSentence } from "../navigation/add-source";
import { useIndex } from "../navigation/index-store";
import { setRefused, useRefused } from "../navigation/refusal-store";
import { useWork } from "../navigation/work-store";
import { neighbour } from "../pane/move-on";
import { updatePreferences, usePreferences } from "../preferences";
import { shownFailed, whyFailed } from "../undo/lines";
import { settleLine } from "../undo/undo";
import { focusFell } from "./focus-fell";
import { Caption, Rows } from "./Rows";
import { binStays } from "./recycle-words";
import {
  finishRemove,
  type RemoveEnd,
  settingsHeld,
  startRemove,
  useRemove,
} from "./settings-store";

const KINDS: readonly { value: SourceKind; label: string }[] = [
  { value: "library", label: "Library" },
  { value: "sorting", label: "Sorting" },
];

/** Every folder the app reads, and the two things only a source has. DECISIONS.md "Places, not queries". */
export function Sources({ asking }: { asking?: number }) {
  const { sources } = useIndex();
  const refused = useRefused();
  const { ended } = useRemove();
  const held = sources ?? [];
  const removes = useRef(new Map<number, HTMLButtonElement>());
  const add = useRef<HTMLButtonElement>(null);
  const [order, setOrder] = useState<number[]>([]);
  useEffect(() => {
    if (refused) finishRemove(null);
  }, [refused]);

  // A source that goes takes the keyboard with it: on to the next one's Remove.
  useEffect(() => {
    const now = (sources ?? []).map((source) => source.id);
    const gone = order.filter((id) => !now.includes(id));
    if (gone.length === 0 && now.length === order.length) return;
    setOrder(now);
    if (gone.length === 0 || !focusFell()) return;
    const free = new Set([...removes.current].filter(([, one]) => !one.disabled).map(([id]) => id));
    const next = neighbour(order, gone, free);
    ((next !== null && removes.current.get(next)) || add.current)?.focus();
  }, [sources, order]);

  return (
    <div className="flex flex-col gap-2.5">
      {held.length === 0 ? (
        <EmptyState glyph="folders" title="No Sources Yet" />
      ) : (
        held.map((source) => (
          <Row
            key={source.id}
            source={source}
            asking={source.id === asking}
            remove={(button) => {
              if (button) removes.current.set(source.id, button);
              else removes.current.delete(source.id);
            }}
          />
        ))
      )}
      {refused && (
        <Band
          sentence={refusalSentence(refused.why, refused.clash)}
          path={refused.path}
          boxed
          onDismiss={() => setRefused(null)}
        />
      )}
      {!refused && ended && (
        <Band boxed sentence={ended.sentence} onDismiss={() => finishRemove(null)} />
      )}
      <div className="flex flex-wrap gap-2.25">
        <Button wraps ref={add} glyph="plus" kind="add" onClick={() => void addFolder("library")}>
          Add Source…
        </Button>
        <Button wraps glyph="plus" kind="add" onClick={() => void addFolder("sorting")}>
          Add Sorting Source…
        </Button>
      </div>
      <DeleteDefault sources={held} />
    </div>
  );
}

const kindFailed = (title: string, kind: SourceKind) =>
  `Could not make ${title} a ${kind === "library" ? "library" : "sorting"} source.`;

const ASK = "ask";

/**
 * Where a deleted folder's files go without asking. It lives with the sorting sources it names,
 * so a sorting source removed takes its default with it. DECISIONS.md "Right-click menus".
 */
function DeleteDefault({ sources }: { sources: readonly SourceSummary[] }) {
  const { deleteInto } = usePreferences();
  const sorting = sources.filter((source) => source.kind === "sorting");
  if (sorting.length === 0) return null;
  const value = sorting.some((source) => source.id === deleteInto) ? String(deleteInto) : ASK;
  const options = [
    { value: ASK, label: "Ask Each Time" },
    ...sorting.map((source) => ({
      value: String(source.id),
      label: source.title,
      glyph: "sortingBox" as const,
    })),
  ];
  const control = (
    <Dropdown
      label="Move Its Files To"
      align="end"
      options={options}
      value={value}
      onChange={(next) =>
        updatePreferences({ deleteInto: next === ASK ? undefined : Number(next) })
      }
    />
  );
  return (
    <div className="mt-2 flex flex-col">
      <Caption>Deleting a Folder</Caption>
      <Rows rows={[{ label: "Move Its Files To", control }]} />
    </div>
  );
}

type RowProps = {
  source: SourceSummary;
  asking: boolean;
  remove: (button: HTMLButtonElement | null) => void;
};

/**
 * A source in a box of its own. Asked to go, it stays as it is over the question, with nothing in it
 * to press; Escape puts the question away and leaves Settings open.
 */
function Row({ source, asking: opened, remove }: RowProps) {
  const [asking, setAsking] = useState(opened);
  const { removing } = useRemove();
  const row = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const putBack = () => {
    const here = focusFell() || row.current?.contains(document.activeElement);
    // The button is disabled until the question goes, and a disabled button cannot take the focus.
    flushSync(() => setAsking(false));
    if (here) button.current?.focus();
  };
  const cancel = () => {
    if (removing !== source.id) putBack();
  };
  const questionKeys = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    cancel();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape from either answer puts the question away.
    <div
      ref={row}
      data-question={asking ? "" : undefined}
      onKeyDown={asking ? questionKeys : undefined}
      className={BOX}
    >
      <div className="flex flex-col gap-1 narrow:px-2 px-3 py-2.5">
        <div className="flex min-h-control flex-wrap items-center gap-x-2.5 gap-y-2">
          <span className="flex min-w-0 flex-1 basis-40 items-center gap-2">
            <Glyph
              name={source.kind === "sorting" ? "sortingBox" : "source"}
              filled
              className="text-fg-dim text-icon"
            />
            <Name source={source} asking={asking} />
          </span>
          <Controls
            source={source}
            asking={asking}
            remove={(element) => {
              button.current = element;
              remove(element);
            }}
            onRemove={() => setAsking(true)}
          />
        </div>
        <Folder source={source} />
      </div>
      {asking && (
        <RowQuestion
          onCancel={cancel}
          answer={
            <Button wraps kind="danger" onClick={() => void removeNow(source, putBack)}>
              Remove Source
            </Button>
          }
        >
          <span className="sr-only">Remove {source.title}? </span>
          <Costs trashed={source.trashCount} />
        </RowQuestion>
      )}
    </div>
  );
}

/** Its name, the app's own label for it, and a field in its place once clicked. DESIGN.md "Shapes". */
function Name({ source, asking }: { source: SourceSummary; asking: boolean }) {
  const [naming, setNaming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Clicking the name turns it into a field, so the keyboard has to follow it there.
  useEffect(() => {
    if (naming) field.current?.select();
  }, [naming]);
  /** Out of the field by a key, which leaves the keyboard on the name. */
  const leave = () => {
    flushSync(() => setNaming(false));
    button.current?.focus();
  };
  const rename = async (title: string) => {
    setNaming(false);
    if (title.trim() && title.trim() !== source.title) {
      await renameSource(source.id, title.trim()).catch(
        failed(`Could not rename ${source.title}.`),
      );
      await libraryChanged();
    }
  };
  if (!naming) {
    return (
      <button
        ref={button}
        type="button"
        disabled={asking}
        onClick={() => setNaming(true)}
        title={asking ? undefined : "Rename"}
        className="focus-ring flex min-w-0 flex-1 rounded-nested px-1 text-left font-bold text-fg text-row transition-colors duration-(--motion-quick) enabled:hover:bg-wash motion-reduce:transition-none"
      >
        <span className="min-w-0 truncate" {...wholeWhenCut(source.title)}>
          {source.title}
        </span>
      </button>
    );
  }
  return (
    <input
      ref={field}
      aria-label={`Rename ${source.title}`}
      defaultValue={source.title}
      onBlur={(event) => void rename(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        // Else Escape closes Settings, and Enter presses the name it lands on.
        event.preventDefault();
        const typed = event.currentTarget.value;
        leave();
        if (event.key === "Enter") void rename(typed);
      }}
      className="field focus-ring-field h-control w-full min-w-0 flex-1 rounded-control px-1.5 text-fg text-ui"
    />
  );
}

const useWalking = (source: SourceSummary) => {
  const { progress } = useWork();
  return progress?.walkedSource === source.id ? progress : null;
};

type ControlsProps = {
  source: SourceSummary;
  asking: boolean;
  remove: Ref<HTMLButtonElement>;
  onRemove: () => void;
};

function Controls({ source, asking, remove, onRemove }: ControlsProps) {
  const walking = useWalking(source);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2">
      {/* A kind has nothing to move while the walk is still finding out what is in the folder. */}
      {!walking && (
        <Dropdown
          label={`Kind of ${source.title}`}
          align="end"
          steady
          disabled={asking}
          options={KINDS}
          value={source.kind}
          onChange={(kind) => {
            void setSourceKind(source.id, kind)
              .then(libraryChanged)
              .catch(failed(kindFailed(source.title, kind)));
          }}
        />
      )}
      <span className="flex gap-2.25">
        {source.reachable ? (
          <GlyphButton
            glyph="folderOpen"
            label={`Show ${source.title} in Explorer`}
            disabled={asking}
            onClick={() => void revealSource(source.id).catch(failed(shownFailed(source.title)))}
          />
        ) : (
          <span aria-hidden className="size-control shrink-0" />
        )}
        <GlyphButton
          ref={remove}
          glyph="minusCircle"
          label={`Remove ${source.title}`}
          disabled={asking}
          onClick={onRemove}
        />
      </span>
    </span>
  );
}

/** Where it is, whether its drive is away, and how many files it has or how far the walk has got. */
function Folder({ source }: { source: SourceSummary }) {
  const walking = useWalking(source);
  const left = walking ? walking.pending + walking.running : 0;
  const done = walking?.completed ?? 0;
  const percent = done + left > 0 ? Math.round((done / (done + left)) * 100) : 0;
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 narrow:pl-0 pl-7.5 text-fg-dim text-small">
      <span className="flex min-w-0 flex-1 basis-32 items-baseline">
        <span className="min-w-0 truncate font-mono font-normal" title={source.root}>
          {source.root}
        </span>
        {!source.reachable && (
          <>
            <span className="shrink-0">
              <Upright />
            </span>
            <span className="shrink-0">offline</span>
          </>
        )}
      </span>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 tabular-nums">
        {walking ? (
          <>
            Indexing {formatCount(left)}…<span className="text-fg">{percent}%</span>
          </>
        ) : (
          files(source.itemCount)
        )}
      </span>
    </div>
  );
}

/** What removing it costs. */
function Costs({ trashed }: { trashed: number }) {
  const stays = binStays(trashed);
  return (
    <>
      The folder and its files stay on disk. What you added to them in Filmstrip is lost: tags,
      labels, notes, statuses, favourites, covers and destination keys.
      {stays && (
        <>
          {" "}
          Its <Term>{stays.files}</Term> {stays.verb} there, out of the app.
        </>
      )}
    </>
  );
}

/**
 * Forgets a source, its files in the Recycle Bin left there, run outside the row so Settings holds
 * still meanwhile; one that fails puts its row back. DECISIONS.md "The Trash is the Recycle Bin".
 */
async function removeNow(source: SourceSummary, onKept: () => void) {
  if (settingsHeld()) return;
  setRefused(null);
  startRemove(source.id);
  let ended: RemoveEnd | null = null;
  try {
    await removeSource(source.id);
  } catch (error) {
    ended = { sentence: `${source.title} was not removed. ${whyFailed(error)}` };
  }
  await libraryChanged();
  if (ended) onKept();
  else await settleLine();
  finishRemove(ended);
}
