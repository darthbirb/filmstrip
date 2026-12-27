import { useEffect } from "react";

import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { files, formatCounted } from "../../lib/format";
import { Button } from "../../ui/Button";
import { countText } from "../../ui/Count";
import { EmptyState } from "../../ui/EmptyState";
import { addFolder } from "../navigation/add-source";
import { unread } from "../navigation/first-walk";
import { ensureChildren, useIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { NothingMatched } from "../search/NothingMatched";

/** What an empty place says, in its own words, and the one move worth offering. DECISIONS.md "The grid". */
export function EmptyPlace({ place }: { place: Place }) {
  const { sources, children } = useIndex();
  const folder = place.kind === "folder" ? place.path.at(-1) : undefined;
  const folderId = folder?.id;

  useEffect(() => {
    if (folderId !== undefined) ensureChildren([folderId]);
  }, [folderId]);

  if (place.kind === "sorting") {
    if (sources?.some((source) => source.kind === "sorting" && unread(source))) return null;
    return (
      <EmptyState glyph="checkCircle" title="Nothing to Sort">
        <Button glyph="plus" kind="add" onClick={() => void addFolder("sorting")}>
          Add Sorting Source…
        </Button>
      </EmptyState>
    );
  }
  if (place.kind === "trash") {
    return <EmptyState glyph="trash" title="Trash Is Empty" />;
  }
  if (place.kind === "search") return <NothingMatched place={place} />;
  if (!folder) return null;

  // A source that cannot be read still knows what it held, so it says that rather than "empty".
  const source = sources?.find((candidate) => candidate.id === place.sourceId);
  if (source && !source.reachable) {
    // A folder below the source's own counts everything it held, as the source counts all of it.
    const parent = place.path.at(-2);
    const node = parent && children.get(parent.id)?.find((child) => child.id === folder.id);
    return node ? (
      <OfflinePlace source={source} held={{ count: node.allCount, in: folder.title }} />
    ) : (
      <OfflinePlace source={source} held={{ count: source.itemCount }} />
    );
  }

  // Until the folders below are known, no sentence about them would be true yet.
  if (!children.has(folder.id)) return null;
  const inside = children.get(folder.id) ?? [];
  if (inside.length === 0) {
    if (source && unread(source)) return null;
    return <EmptyState glyph="folderDashed" title="This Folder Is Empty" />;
  }
  return (
    <EmptyState
      glyph="folders"
      title="No Pictures Here"
      note={`${folder.title} holds ${formatCounted(inside.length, "folder")}.`}
    >
      {inside.map((child) => (
        <Button
          key={child.id}
          glyph="folder"
          filled
          detail={countText({ own: child.itemCount, all: child.allCount })}
          onClick={() =>
            setPlace({
              kind: "folder",
              sourceId: place.sourceId,
              path: [...place.path, { id: child.id, title: child.title }],
            })
          }
        >
          {child.title}
        </Button>
      ))}
    </EmptyState>
  );
}

/** A place whose drive is away: whose drive, and what was there, `in` a folder below its source's own. */
export function OfflinePlace({
  source,
  held,
}: {
  source: SourceSummary;
  held: { count: number; in?: string };
}) {
  const where = held.in === undefined ? "" : ` in ${held.in}`;
  return (
    <EmptyState
      glyph="unplugged"
      title={`${source.title} is offline`}
      note={`${files(held.count)}${where} when last indexed.`}
    />
  );
}
