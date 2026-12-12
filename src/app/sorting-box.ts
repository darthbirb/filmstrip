import type { SourceSummary } from "../ipc/bindings/SourceSummary";

/** What every sorting source is called where the person meets it: they are one place. */
export const SORTING_BOX = "Sorting Box";

/** The quiet words after the Sorting Box's name: which of its sources, when it has several. */
export function sortingDetail(
  source: Pick<SourceSummary, "title">,
  sources: readonly Pick<SourceSummary, "kind">[],
) {
  return sources.filter((one) => one.kind === "sorting").length > 1 ? source.title : undefined;
}

/**
 * The folders from a source's own down to a place, as they are said: a sorting source's own is
 * the Sorting Box. DESIGN.md "Words".
 */
export function saidPath(
  path: readonly { title: string }[],
  sourceId: number,
  sources: readonly Pick<SourceSummary, "id" | "kind">[],
) {
  const sorting = sources.some((one) => one.id === sourceId && one.kind === "sorting");
  return path.map((crumb, at) => (at === 0 && sorting ? SORTING_BOX : crumb.title));
}

/**
 * The quiet words after a folder's name, from its path as `saidPath` gives it: the folder it is
 * in, and after the Sorting Box which of its sources when it has several; for a source's own
 * folder, only which.
 */
export function saidWhere(
  said: readonly string[],
  sourceId: number,
  sources: readonly Pick<SourceSummary, "id" | "kind" | "title">[],
) {
  const source = sources.find((one) => one.id === sourceId);
  const which = source?.kind === "sorting" ? sortingDetail(source, sources) : undefined;
  if (said.length < 2) return which;
  const parent = said.at(-2);
  return said.length === 2 && which ? `${parent} · ${which}` : parent;
}
