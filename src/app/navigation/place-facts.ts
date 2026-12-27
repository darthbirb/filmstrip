import type { FolderHolds } from "../../ipc/bindings/FolderHolds";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { folderHolds } from "../../ipc/commands";
import { files, formatBytes, formatCount, formatCounted } from "../../lib/format";
import type { MenuFacts } from "../../ui/Menu";
import type { Wording } from "../../ui/Upright";
import { unasked } from "../failure";
import { SORTING_BOX } from "../sorting-box";

/** What a folder holds as the window already knows it: its size is only known of a source. */
export type Held = Omit<FolderHolds, "allBytes"> & { allBytes?: number };

/** What is straight in a folder, then all of it; one line for a folder with no folders in it. */
export function heldLines({ folders, files: own, allFiles, allBytes }: Held): Wording[] {
  const size = allBytes ? [formatBytes(allBytes)] : [];
  if (folders === 0) return [[files(allFiles), ...size]];
  return [
    [formatCounted(folders, "folder"), ...(own > 0 ? [files(own)] : [])],
    [`${files(allFiles)} in all`, ...size],
  ];
}

type About = { name: string; folder: number; source: SourceSummary; held?: Held };

/**
 * What a folder's menu opens with: the figures already on screen, and its size read off the index
 * once the menu is open. DECISIONS.md "Right-click menus".
 */
export function folderFacts({ name, folder, source, held }: About): MenuFacts {
  const away: Wording[] = source.reachable ? [] : [["Offline, last seen with:"]];
  const own = folder === source.rootFolderId;
  const known: Held | undefined = own
    ? {
        folders: source.childCount,
        files: source.rootCount,
        allFiles: source.itemCount,
        allBytes: source.totalBytes,
      }
    : held;
  return {
    name,
    glyph: own ? "source" : "folder",
    mark: own ? "Source" : undefined,
    lines: known ? [...away, ...heldLines(known)] : [],
    read:
      known && !own
        ? () =>
            folderHolds(folder)
              .then((read) => [...away, ...heldLines(read)])
              .catch(unasked)
        : undefined,
  };
}

/** The Sorting Box's menu opens with what waits in it, whichever source it came from. */
export function sortingFacts(sources: readonly SourceSummary[]): MenuFacts {
  const boxes = sources.filter((source) => source.kind === "sorting");
  const waiting = boxes.reduce((sum, source) => sum + source.itemCount, 0);
  const bytes = boxes.reduce((sum, source) => sum + source.totalBytes, 0);
  return {
    name: SORTING_BOX,
    glyph: "sortingBox",
    lines: [
      waiting > 0 ? [`${formatCount(waiting)} waiting`, formatBytes(bytes)] : ["Nothing to sort"],
    ],
  };
}
