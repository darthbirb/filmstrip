import { useState } from "react";

import type { EffectiveTag } from "../../ipc/bindings/EffectiveTag";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { addItemTag, removeItemTag } from "../../ipc/commands";
import { formatBytes, formatDimensions, formatDuration, formatWhen } from "../../lib/format";
import { type Fact, Facts } from "../../ui/Facts";
import { Glyph } from "../../ui/Glyph";
import { NameField } from "../../ui/NameField";
import { PathStep } from "../../ui/PathStep";
import { WrappedFigures } from "../../ui/Upright";
import { libraryChanged } from "../library";
import { setPlace } from "../place";
import { Chips, TagsRow } from "../tags/TagsRow";
import { answerRename, renameFile, startRename, stopRename, useRenaming } from "./rename";

/** Where the item is, its file, its dates, its labels and tags, and the name it has on disk. */
export function Details({ item, tags }: { item: ItemDetail; tags: EffectiveTag[] }) {
  // In the Trash it is where it came from and when it went; its own name, never the Trash's.
  if (item.trashedAt !== null) {
    return (
      <Facts
        facts={[
          ["From", <From key="from" item={item} />],
          ["Deleted", formatWhen(item.trashedAt)],
          ["File", <File key="file" item={item} />],
          [
            "Name",
            <span key="name" className="break-all">
              {item.diskName}
            </span>,
          ],
        ]}
      />
    );
  }
  const facts: Fact[] = [
    ["Where", <Where key="where" item={item} />],
    ["File", <File key="file" item={item} />],
    ["Dates", <Dates key="dates" item={item} />],
  ];
  const labels = tags.filter((tag) => tag.key !== null);
  if (labels.length > 0) {
    facts.push([
      "Labels",
      <span key="labels" className="flex flex-wrap gap-1.75">
        <Chips tags={labels} />
      </span>,
    ]);
  }
  facts.push([
    "Tags",
    <TagsRow
      key={item.id}
      owner={item.diskName}
      tags={tags.filter((tag) => tag.key === null)}
      onAdd={(value) => addItemTag(item.id, value).then(libraryChanged)}
      onRemove={(tagId) => removeItemTag(item.id, tagId).then(libraryChanged)}
    />,
  ]);
  facts.push(["Name", <Name key="name" item={item} />]);
  return <Facts facts={facts} />;
}

/** The name on disk; pressed, or asked for from a menu, it becomes the field that renames it. */
function Name({ item }: { item: ItemDetail }) {
  const renaming = useRenaming() === item.id;
  const [taken, setTaken] = useState<string | null>(null);
  if (!renaming) {
    return (
      <button
        ref={answerRename}
        type="button"
        title="Rename"
        onClick={() => startRename(item.id)}
        className="group focus-ring flex items-center gap-1.5 rounded-badge text-left"
      >
        <span className="break-all">{item.diskName}</span>
        <Glyph
          name="rename"
          className="shrink-0 text-fg-dim text-glyph opacity-0 transition-opacity duration-(--motion-quick) group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
        />
      </button>
    );
  }
  return (
    <NameField
      label={`Rename ${item.diskName}`}
      name={item.diskName}
      taken={taken}
      onEdit={() => setTaken(null)}
      onCommit={(name, byKey) => void renameFile(item, name, byKey).then(setTaken)}
      onCancel={(byKey) => {
        setTaken(null);
        stopRename(byKey);
      }}
    />
  );
}

/** Each folder down to the item goes there; the Sorting Box is one place, so only it does. */
function Where({ item }: { item: ItemDetail }) {
  const sorting = item.sourceKind === "sorting";
  return (
    <span className="flex flex-wrap items-center gap-x-1.5">
      {sorting && (
        <PathStep last={item.folders.length === 0} onClick={() => setPlace({ kind: "sorting" })}>
          Sorting Box
        </PathStep>
      )}
      {item.folders.map((folder, index) => (
        <PathStep
          key={folder.id}
          last={index === item.folders.length - 1}
          onClick={
            sorting
              ? undefined
              : () =>
                  setPlace({
                    kind: "folder",
                    sourceId: item.sourceId,
                    path: item.folders.slice(0, index + 1),
                  })
          }
        >
          {folder.title}
        </PathStep>
      ))}
    </span>
  );
}

/** The folder a trashed file left, named down from its source; it may have gone, so it goes nowhere. */
function From({ item }: { item: ItemDetail }) {
  return (
    <span className="flex flex-wrap items-center gap-x-1.5">
      {item.folders.map((folder, index) => (
        <PathStep key={folder.id} last={index === item.folders.length - 1}>
          {folder.title}
        </PathStep>
      ))}
    </span>
  );
}

/** The measured facts, and the kind of file after them, quieter. */
function File({ item }: { item: ItemDetail }) {
  const quiet = (kind: string | null | undefined) =>
    kind && <span className="text-fg-dim">{kind.toUpperCase()}</span>;
  return (
    <WrappedFigures
      parts={[
        item.width !== null && item.height !== null && formatDimensions(item.width, item.height),
        item.durationMs !== null && formatDuration(item.durationMs),
        formatBytes(item.sizeBytes),
        quiet(item.ext),
        quiet(item.codec),
      ]}
    />
  );
}

/** When it was taken, if known, then changed and added; the first known stands out. */
function Dates({ item }: { item: ItemDetail }) {
  const dates: [string, string][] = [];
  if (item.capturedAt !== null) {
    dates.push(["Taken", formatWhen(item.capturedAt, { floating: item.capturedSrc === "exif" })]);
  }
  dates.push(["Modified", formatWhen(item.mtime)], ["Added", formatWhen(item.addedAt)]);
  return (
    <span className="flex flex-col">
      {dates.map(([what, when], index) => (
        <span key={what} className="text-fg-dim">
          {what} <span className={index === 0 ? "text-fg" : ""}>{when}</span>
        </span>
      ))}
    </span>
  );
}
