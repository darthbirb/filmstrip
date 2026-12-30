import type { QueryTerm } from "../../ipc/bindings/QueryTerm";
import { files as filesOf, formatCounted } from "../../lib/format";
import { Button } from "../../ui/Button";
import { GlyphButton } from "../../ui/GlyphButton";
import { TermChip } from "../../ui/TermChip";
import { TermLine } from "../../ui/TermLine";
import { Figures } from "../../ui/Upright";
import { escapeKey } from "../escape";
import type { HeaderFit } from "../grid/header-fit";
import { whileFree } from "../key-free";
import { type Place, setPlace } from "../place";
import { useSearchOutcome } from "./results";
import { goBack, placeName, withoutScope } from "./search";

/**
 * The results' header: the way back, the query that made them in the field's shapes, read-only,
 * how much it found, and Search Everywhere while the query holds a scope. Artboards › A search is a place.
 */
export function SearchHeader({
  place,
  fit,
}: {
  place: Place & { kind: "search" };
  fit: HeaderFit;
}) {
  const outcome = useSearchOutcome(place.query);
  const found = outcome?.kind === "found" ? outcome : undefined;
  const wider = found && withoutScope(found.terms);
  const count = found && counted(found.folders.length, found.items.length);
  const everywhere = () =>
    setPlace(wider ? { kind: "search", query: wider, back: place.back } : place.back);
  const back = place.back ? `Back to ${placeName(place.back)}` : "Back";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.25 pl-3.5">
      <GlyphButton
        glyph="back"
        label={back}
        shortcut={whileFree(() => escapeKey("search"))}
        onClick={goBack}
      />
      {/* The place's name, as a folder's title is the grid's. */}
      <h2
        title={count && !fit.count ? [place.query, ...count].join(" · ") : undefined}
        className="m-0 flex min-w-0 flex-1 items-center font-medium"
      >
        <TermLine keep="first" tall piece="name" whole={place.query}>
          {found ? <Terms terms={found.terms} /> : <span className={WORDS}>{place.query}</span>}
        </TermLine>
        {count && fit.count && (
          <span
            data-piece="count"
            className="shrink-0 whitespace-nowrap pl-3 text-fg-dim text-small tabular-nums"
          >
            <Figures parts={count} />
          </span>
        )}
      </h2>
      {wider !== undefined && (
        <span data-piece="wider" className="flex shrink-0">
          {fit.wider ? (
            <Button onClick={everywhere}>Search Everywhere</Button>
          ) : (
            <GlyphButton glyph="search" label="Search Everywhere" onClick={everywhere} />
          )}
        </span>
      )}
    </div>
  );
}

const WORDS = "max-w-full shrink-0 truncate text-fg text-title leading-(--spacing-chip)";

/** Words as the words typed, every other term as its chip. */
export function Terms({ terms }: { terms: readonly QueryTerm[] }) {
  return terms.map(({ text, shape, start }) =>
    shape.kind === "text" ? (
      <span key={start} className={WORDS}>
        {text}
      </span>
    ) : (
      <TermChip key={start} shape={shape} text={text} tall />
    ),
  );
}

/** "2 folders" beside "38 files", and "no files" in words, so the line keeps its shape. */
export function counted(folders: number, files: number) {
  const filesPart = files === 0 && folders > 0 ? "no files" : filesOf(files);
  return folders > 0 ? [formatCounted(folders, "folder"), filesPart] : [filesPart];
}
