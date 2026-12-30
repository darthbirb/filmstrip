import { convertFileSrc } from "@tauri-apps/api/core";
import { type CSSProperties, useRef, useState } from "react";

import type { EffectiveTag } from "../../ipc/bindings/EffectiveTag";
import type { FolderDetail } from "../../ipc/bindings/FolderDetail";
import type { FolderStatus } from "../../ipc/bindings/FolderStatus";
import type { KeyBelow } from "../../ipc/bindings/KeyBelow";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import {
  addFolderTag,
  labelKeyOffers,
  labelValueOffers,
  removeFolderTag,
  setFolderFavorite,
  setFolderLabel,
  setFolderNote,
  setFolderStatus,
} from "../../ipc/commands";
import { formatDate, midSentence } from "../../lib/format";
import { labelTerm } from "../../lib/queryTerm";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { type Fact, Facts } from "../../ui/Facts";
import { Glyph } from "../../ui/Glyph";
import { LabelField, LabelValueField } from "../../ui/LabelField";
import { NoteField } from "../../ui/NoteField";
import { PathStep } from "../../ui/PathStep";
import { Plate } from "../../ui/Plate";
import { PushDown } from "../../ui/PushDown";
import { Segmented } from "../../ui/Segmented";
import type { Refusal } from "../../ui/TagField";
import { failed, sayFailed } from "../failure";
import { libraryChanged } from "../library";
import { refreshIndex, useIndex } from "../navigation/index-store";
import { type Place, setPlace, usePlace } from "../place";
import { addToSearch, searchFor } from "../search/search";
import { type NameTitle, stopsIn, TagsRow, takeOff, titleOf } from "../tags/TagsRow";
import { favouriteFailed, whyFailed } from "../undo/lines";
import { CoverPicker } from "./CoverPicker";
import { detailChanged, diskPath, useBandOpen, useFolderDetail } from "./folder-detail";

const STATUSES = [
  { value: "none", label: "No Status" },
  { value: "wip", label: "Working" },
  { value: "complete", label: "Complete" },
] as const;

/**
 * What a folder knows about itself, under the grid's header once it is opened: its cover beside
 * its path, status, labels, tags and note, in the pane's details' rhythm. DECISIONS.md "A folder's details".
 */
export function FolderBand() {
  const place = usePlace();
  const open = useBandOpen();
  const { sources } = useIndex();
  const folder = place?.kind === "folder" ? place : null;
  const detail = useFolderDetail(folder?.path.at(-1)?.id ?? null);
  const source = sources?.find((candidate) => candidate.id === folder?.sourceId);
  return (
    <PushDown open={open && detail !== null} className="min-h-0">
      {folder && detail && source && (
        // Positioned, so the radios a segmented group hides are clipped with the rest of it. The
        // scrollbar's room is kept: rows that turn shorter as they narrow flip without end beside it.
        <div className="relative flex h-full flex-wrap content-start items-start gap-x-4.5 gap-y-3 overflow-y-auto pt-0.5 pr-1.5 pb-4 pl-3.5 [scrollbar-gutter:stable] [--term:--spacing(15.5)]">
          <Cover detail={detail} title={folderTitle(detail, source)} source={source} />
          <div className="@container min-w-0 flex-1 basis-60">
            <FolderFacts detail={detail} source={source} />
          </div>
        </div>
      )}
    </PushDown>
  );
}

type FactsProps = { detail: FolderDetail; source: SourceSummary };

/** A folder's name, or its source's for a source's top level. */
export const folderTitle = (detail: FolderDetail, source: SourceSummary) =>
  detail.path.at(-1)?.title ?? source.title;

/** The place a folder is, to go to or to ask its menu for. */
export const folderPlace = (detail: FolderDetail): Place & { kind: "folder" } => ({
  kind: "folder",
  sourceId: detail.sourceId,
  path: detail.path,
});

/**
 * A folder's rows, Path, Status with Favourite, Labels, Tags and the Note, each editing where it
 * stands: one component in the band and in the pane. DECISIONS.md "A folder in the pane".
 */
export function FolderFacts({ detail, source }: FactsProps) {
  const place = folderPlace(detail);
  const { favourites } = useIndex();
  const favourite = favourites.some((one) => one.folderId === detail.id);
  const offline = !source.reachable;
  const title = folderTitle(detail, source);
  const labels = detail.tags.filter((tag) => tag.key !== null);
  const tags = detail.tags.filter((tag) => tag.key === null);
  const where = { root: place.path.length === 1, offline };

  const status = (next: FolderStatus | "none") =>
    void setFolderStatus(detail.id, next === "none" ? null : next)
      .then(detailChanged)
      .catch(failed(`Could not change the status of ${title}.`));
  const star = () =>
    void setFolderFavorite(detail.id, !favourite)
      .then(() => refreshIndex())
      .catch(failed(favouriteFailed(title, favourite)));

  const facts: Fact[] = [
    ["Path", <BandPath key="path" place={place} source={source} />],
    [
      "Status",
      <span key="status" data-stack-room className="flex flex-wrap items-center gap-2.25">
        {/* Together, so a line that is short of room never leaves the date to Favourite. */}
        <span className="flex min-w-0 flex-wrap items-center gap-2.25">
          <Segmented
            label="Status"
            stacks
            options={STATUSES}
            value={detail.status ?? "none"}
            onChange={status}
          />
          {detail.status !== null && detail.statusSetAt !== null && (
            <span className="text-fg-dim text-key tabular-nums">
              set {midSentence(formatDate(detail.statusSetAt))}
            </span>
          )}
        </span>
        <Button
          glyph="star"
          kind={favourite ? "favourite" : "plain"}
          filled={favourite}
          pressed={favourite}
          title={favourite ? "Remove Favourite" : "Favourite"}
          onClick={star}
        >
          Favourite
        </Button>
      </span>,
      "tall",
    ],
  ];
  facts.push([
    "Labels",
    <LabelsRow
      key="labels"
      folderId={detail.id}
      title={title}
      labels={labels}
      keysBelow={detail.keysBelow}
    />,
  ]);
  facts.push([
    "Tags",
    <TagsRow
      key="tags"
      owner={title}
      tags={tags}
      nameTitle={nameTitle(where)}
      onAdd={(value) => addFolderTag(detail.id, value).then(changed)}
      onRemove={(tagId) => removeFolderTag(detail.id, tagId).then(changed)}
    />,
  ]);
  facts.push([
    "Note",
    <NoteField
      // A note read again starts the row afresh, as another folder's does.
      key={`${detail.id}-${detail.note}`}
      note={detail.note}
      of={title}
      onSave={(note) =>
        setFolderNote(detail.id, note)
          .then(detailChanged)
          .then(
            () => null,
            (error: unknown) => {
              sayFailed(`The note on ${title} was not saved.`, error);
              return `Not saved. ${whyFailed(error)}`;
            },
          )
      }
    />,
  ]);

  return <Facts facts={facts} />;
}

/** The picture that stands for it; the drive's own when it is away, and a frame when it is empty. */
function Cover({
  detail,
  title,
  source,
}: {
  detail: FolderDetail;
  title: string;
  source: SourceSummary;
}) {
  const box =
    "h-band-cover-height w-band-cover shrink-0 rounded-control border-(length:--outline) border-line bg-wash";
  const none = `grid place-items-center text-fg-dim text-glyph-none ${box}`;
  if (!source.reachable) {
    const why =
      detail.path.length === 1
        ? `${title} is offline. Its pictures are on the drive.`
        : `${title} is on ${source.title}, which is offline.`;
    return (
      <span
        role="img"
        aria-label={OFFLINE_COVER}
        aria-description={why}
        title={OFFLINE_COVER}
        className={none}
      >
        <Glyph name="unplugged" />
      </span>
    );
  }
  if (detail.allCount === 0) {
    return (
      <span title={`Nothing in ${title} to use as a cover`} className={none}>
        <Glyph name="noCover" />
      </span>
    );
  }
  // The picker opens beside the picture, which names itself for it to anchor to.
  const anchor = `--cover-${detail.id}`;
  return (
    <span
      style={{ anchorName: anchor } as CSSProperties}
      className={`relative overflow-hidden ${box}`}
    >
      {/* Its picture exists once its thumbnail is made; until then the ground stands in. */}
      {detail.cover && (
        <img
          src={convertFileSrc(detail.cover)}
          alt=""
          draggable={false}
          className="size-full object-cover"
        />
      )}
      {detail.coverItemId !== null && (
        <Plate className="absolute bottom-tile-inset left-tile-inset">Cover</Plate>
      )}
      <CoverPicker folderId={detail.id} title={title} chosen={detail.coverItemId} anchor={anchor} />
    </span>
  );
}

const PATH = "wrap-anywhere font-mono font-normal";

/** The source's folder, then each folder down, each one a way there; the drive's away, only text. */
function BandPath({ place, source }: { place: Place & { kind: "folder" }; source: SourceSummary }) {
  const { indexedAt, reachable, root } = source;
  const below = place.path.slice(1);
  if (!reachable) {
    const path = diskPath(root, place.path);
    return (
      <span className="flex flex-wrap gap-x-2">
        <span className={`min-w-0 ${PATH}`}>{path}</span>
        {indexedAt !== null && (
          <span className="text-fg-dim text-key leading-(--spacing-chip)">
            last indexed {midSentence(formatDate(indexedAt))}
          </span>
        )}
      </span>
    );
  }
  if (below.length === 0) return <span className={PATH}>{root}</span>;
  // The source's own folder goes by its directory here, as a path is written.
  const steps = place.path
    .slice(0, -1)
    .map((crumb, index) => ({ id: crumb.id, title: index === 0 ? root : crumb.title }));
  return (
    <span className={`flex flex-wrap items-center gap-x-1.5 ${PATH}`}>
      {steps.map((step, index) => (
        <PathStep
          key={step.id}
          onClick={() => setPlace({ ...place, path: place.path.slice(0, index + 1) })}
        >
          {step.title}
        </PathStep>
      ))}
      <PathStep last>{below.at(-1)?.title}</PathStep>
    </span>
  );
}

type Where = { root: boolean; offline: boolean };

/** What the folder's own terms changing means: everything below carries something new. */
const changed = () => libraryChanged().then(detailChanged);

type LabelsRowProps = {
  folderId: number;
  title: string;
  labels: EffectiveTag[];
  keysBelow: KeyBelow[];
};

/**
 * The folder's labels and Add Label…. A folder holds one value per key, so a key it has, its own
 * or from above, is refused, and so is one a folder below holds; its own value is changed with a
 * click on it instead.
 */
function LabelsRow({ folderId, title, labels, keysBelow }: LabelsRowProps) {
  const row = useRef<HTMLSpanElement>(null);
  const [echo, setEcho] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const refuseKey = (key: string): Refusal | null => {
    const article = /^[aeiou]/.test(key) ? "an" : "a";
    const had = labels.find((label) => label.key === key);
    if (had) {
      const line = had.from
        ? `${key} comes from ${had.from.title}.`
        : `${title} already has ${article} ${key}. Click its value to change it.`;
      return { line, tagId: had.tagId };
    }
    const below = keysBelow.find((one) => one.key === key);
    if (!below) return null;
    return {
      line: `${below.folder.title}, inside ${title}, already has ${article} ${key}.`,
      tagId: null,
    };
  };

  return (
    <span ref={row} className="flex flex-wrap items-center gap-1.75">
      {labels.map((label) => {
        const own = label.from === null;
        const key = label.key ?? "";
        if (own && editing === label.tagId) {
          return (
            <LabelValueField
              key={label.tagId}
              tagKey={key}
              value={label.value}
              onCancel={() => setEditing(null)}
              onCommit={(value) => {
                setEditing(null);
                void setFolderLabel(folderId, key, value)
                  .then(changed)
                  .catch(failed(`Could not change ${key} on ${title} to ${value}.`));
              }}
            />
          );
        }
        const term = labelTerm(key, label.value);
        return (
          <Chip
            key={`${label.tagId}-${label.from?.id ?? "own"}`}
            value={label.value}
            tagKey={key}
            inherited={!own}
            echoed={label.tagId === echo}
            title={titleOf(label)}
            onSearch={(adding) => void (adding ? addToSearch(term) : searchFor(term))}
            onRemove={
              own
                ? () =>
                    takeOff(
                      () => removeFolderTag(folderId, label.tagId).then(changed),
                      () => stopsIn(row.current),
                      `Could not remove ${key}: ${label.value} from ${title}.`,
                    )
                : undefined
            }
            onEdit={own ? () => setEditing(label.tagId) : undefined}
          />
        );
      })}
      <LabelField
        of={title}
        keyOffers={labelKeyOffers}
        valueOffers={labelValueOffers}
        refuseKey={refuseKey}
        onAdd={(key, value) =>
          setFolderLabel(folderId, key, value)
            .then(changed)
            .catch(failed(`Could not add ${key}: ${value} to ${title}.`))
        }
        onEcho={setEcho}
      />
    </span>
  );
}

const OFFLINE_COVER = "No Cover · Drive Offline";

/** What a folder's own name says under the pointer: only a rename changes it. */
function nameTitle(where: Where): NameTitle {
  if (where.root) {
    return {
      title: "Source Name · Rename to Change",
      description: "Only renaming the source, in Settings or on its row, changes it.",
    };
  }
  return where.offline
    ? {
        title: "Folder Name · Rename Needs the Drive",
        description: "Only renaming the folder changes it, and that needs its drive.",
      }
    : {
        title: "Folder Name · Rename to Change",
        description: "Only renaming the folder changes it.",
      };
}
