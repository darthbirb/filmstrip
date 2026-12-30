import { useEffect, useRef, useState } from "react";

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
import { Segmented } from "../../ui/Segmented";
import { BOX } from "../../ui/surface";
import { Upright } from "../../ui/Upright";
import { failed } from "../failure";
import { libraryChanged } from "../library";
import { addFolder, refusalSentence } from "../navigation/add-source";
import { useIndex } from "../navigation/index-store";
import { setRefused, useRefused } from "../navigation/refusal-store";
import { useWork } from "../navigation/work-store";
import { updatePreferences, usePreferences } from "../preferences";
import { shownFailed, whyFailed } from "../undo/lines";
import { settleLine } from "../undo/undo";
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
  useEffect(() => {
    if (refused) finishRemove(null);
  }, [refused]);

  return (
    <div className="flex flex-col gap-2.5">
      {held.length === 0 ? (
        <EmptyState glyph="folders" title="No Sources Yet" />
      ) : (
        held.map((source) => <Row key={source.id} source={source} asking={source.id === asking} />)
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
        <Button wraps glyph="plus" kind="add" onClick={() => void addFolder("library")}>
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

/**
 * A source in a box of its own. Asked to go, it keeps its name, its folder and its count, so the
 * question under them says which it means; Escape puts the row back and leaves Settings open.
 */
function Row({ source, asking: opened }: { source: SourceSummary; asking: boolean }) {
  const [asking, setAsking] = useState(opened);
  const { removing } = useRemove();
  const cancel = () => setAsking(false);
  const name = asking ? (
    <span className="min-w-0 truncate px-1 font-bold text-fg text-row">{source.title}</span>
  ) : (
    <Name source={source} />
  );
  const what = (
    <>
      <div className="flex flex-col gap-1 narrow:px-2 px-3 py-2.5">
        <div className="flex min-h-control flex-wrap items-center gap-x-2.5 gap-y-2">
          <span className="flex min-w-0 flex-1 basis-40 items-center gap-2">
            <Glyph
              name={source.kind === "sorting" ? "sortingBox" : "source"}
              filled
              className="text-fg-dim text-icon"
            />
            {name}
          </span>
          {!asking && <Controls source={source} onRemove={() => setAsking(true)} />}
        </div>
        <Folder source={source} />
      </div>
      {asking && (
        <RowQuestion
          onCancel={cancel}
          answer={
            <Button wraps kind="danger" onClick={() => void removeNow(source, cancel)}>
              Remove Source
            </Button>
          }
        >
          <Costs trashed={source.trashCount} />
        </RowQuestion>
      )}
    </>
  );
  if (!asking) return <div className={BOX}>{what}</div>;
  return (
    <fieldset
      data-question
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        if (removing !== source.id) cancel();
      }}
      className={`m-0 min-w-0 p-0 ${BOX}`}
    >
      <legend className="sr-only">Remove {source.title}?</legend>
      {what}
    </fieldset>
  );
}

/** Its name, the app's own label for it, and a field in its place once clicked. DESIGN.md "Shapes". */
function Name({ source }: { source: SourceSummary }) {
  const [naming, setNaming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // Clicking the name turns it into a field, so the keyboard has to follow it there.
  useEffect(() => {
    if (naming) field.current?.select();
  }, [naming]);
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
        type="button"
        onClick={() => setNaming(true)}
        title="Rename"
        className="focus-ring min-w-0 flex-1 truncate rounded-nested px-1 text-left font-bold text-fg text-row transition-colors duration-(--motion-quick) hover:bg-wash motion-reduce:transition-none"
      >
        {source.title}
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
        if (event.key === "Enter") void rename(event.currentTarget.value);
        if (event.key === "Escape") setNaming(false);
      }}
      className="field focus-ring-field h-control w-full min-w-0 flex-1 rounded-control px-1.5 text-fg text-ui"
    />
  );
}

const useWalking = (source: SourceSummary) => {
  const { progress } = useWork();
  return progress?.walkedSource === source.id ? progress : null;
};

function Controls({ source, onRemove }: { source: SourceSummary; onRemove: () => void }) {
  const walking = useWalking(source);
  return (
    <>
      {/* A kind has nothing to move while the walk is still finding out what is in the folder. */}
      {!walking && (
        <Segmented
          label={`Kind of ${source.title}`}
          stacks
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
            onClick={() => void revealSource(source.id).catch(failed(shownFailed(source.title)))}
          />
        ) : (
          <span aria-hidden className="size-control shrink-0" />
        )}
        <GlyphButton glyph="minusCircle" label={`Remove ${source.title}`} onClick={onRemove} />
      </span>
    </>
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
      The folder stays on disk. Its tags and notes are lost.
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
 * still meanwhile; one that fails puts its row back. Artboards › Sources.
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
