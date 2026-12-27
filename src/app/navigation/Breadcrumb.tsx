import { useEffect } from "react";

import { files, formatBytes, formatCount } from "../../lib/format";
import { Glyph } from "../../ui/Glyph";
import { GlyphButton } from "../../ui/GlyphButton";
import { Menu, type MenuAction, type MenuGroups } from "../../ui/Menu";
import { wholeWhenCut } from "../../ui/tooltip";
import { Figures, Upright } from "../../ui/Upright";
import { setBandOpen, useBandOpen } from "../grid/folder-detail";
import { type HeaderFit, WHOLE } from "../grid/header-fit";
import { type Place, setPlace, usePlace } from "../place";
import { SearchHeader } from "../search/SearchHeader";
import { ensureChildren, useIndex } from "./index-store";

/** Where the user is: a folder's header opens its details; the app's own places only name themselves. */
export function Breadcrumb({ fit = WHOLE }: { fit?: HeaderFit }) {
  const place = usePlace();
  if (!place) return null;
  if (place.kind === "search") return <SearchHeader place={place} fit={fit} />;
  if (place.kind === "folder") return <FolderHeader place={place} fit={fit} />;
  return <PlainHeader place={place} fit={fit} />;
}

/**
 * The Sorting Box says what waits in it, and names a sorting source that is away; the Trash says
 * what it holds and its size.
 */
function PlainHeader({
  place,
  fit,
}: {
  place: Place & { kind: "sorting" | "trash" };
  fit: HeaderFit;
}) {
  const { sources, totals } = useIndex();
  const sorting = (sources ?? []).filter((source) => source.kind === "sorting");
  const waiting = sorting.reduce((sum, source) => sum + source.itemCount, 0);
  const trash = totals?.trash;
  const away = sorting.filter((source) => !source.reachable).map((source) => source.title);
  const offline = place.kind === "sorting" && away.length > 0 && `${away.join(", ")} offline`;
  const count =
    place.kind === "trash"
      ? trash && trash.count > 0 && [files(trash.count), formatBytes(trash.bytes)]
      : waiting > 0 && [`${formatCount(waiting)} waiting`];
  const name = place.kind === "trash" ? "Trash" : "Sorting Box";
  return (
    <nav aria-label="Location" className="flex min-w-0 flex-1 items-center pl-3.5">
      <span
        data-piece="name"
        aria-current="location"
        className="truncate text-fg text-title"
        {...wholeWhenCut(name)}
      >
        {name}
      </span>
      {fit.count && (count || offline) && (
        <span
          data-piece="count"
          className="shrink-0 whitespace-nowrap pl-3 text-fg-dim text-small tabular-nums"
        >
          <Figures
            parts={[
              ...(count || []),
              offline && (
                <span key="offline" className="text-key">
                  {offline}
                </span>
              ),
            ]}
          />
        </span>
      )}
    </nav>
  );
}

/**
 * Every folder above as a quiet step back, the folder as the grid's title, the button that opens
 * its details, and its files counted in words. DECISIONS.md "A folder's details".
 */
function FolderHeader({ place, fit }: { place: Place & { kind: "folder" }; fit: HeaderFit }) {
  const { sources, children } = useIndex();
  const open = useBandOpen();
  const source = sources?.find((candidate) => candidate.id === place.sourceId);
  const offline = source !== undefined && !source.reachable;
  const here = place.path.at(-1);
  const parent = place.path.at(-2);
  const parentId = parent?.id;
  const node = parent && children.get(parent.id)?.find((child) => child.id === here?.id);
  const figures = parent
    ? node && { folders: node.childCount, own: node.itemCount, all: node.allCount }
    : source && { folders: source.childCount, own: source.rootCount, all: source.itemCount };
  // A folder reached by a search may sit under one the tree has never opened.
  useEffect(() => {
    if (parentId !== undefined) ensureChildren([parentId]);
  }, [parentId]);

  const goTo = (step: number) => setPlace({ ...place, path: place.path.slice(0, step + 1) });
  const above = place.path.slice(0, -1);
  const folded = above.slice(0, fit.folded).map(
    (crumb, step): MenuAction => ({
      id: String(crumb.id),
      label: crumb.title,
      glyph: step === 0 ? "source" : "folder",
      filled: true,
      onSelect: () => goTo(step),
    }),
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Details is the control; a click anywhere on the header only presses it.
    // biome-ignore lint/a11y/useKeyWithClickEvents: Details is the keyboard's way to the same thing.
    <div
      data-place-header
      onClick={(event) => {
        if (!(event.target as Element).closest("button, [popover]")) setBandOpen(!open);
      }}
      className="relative ml-1 flex h-control min-w-0 flex-1 items-center rounded-control pr-1 pl-1.5 transition-colors duration-(--motion-quick) hover:not-has-[nav_:is(button,[popover]):hover]:bg-wash motion-reduce:transition-none"
    >
      <nav aria-label="Location" className="flex min-w-0">
        <ol className="flex min-w-0 items-center">
          {folded.length > 0 && (
            <li className="flex shrink-0">
              <Folded groups={[folded]} separator={fit.carets} />
            </li>
          )}
          {above.slice(fit.folded).map((crumb, index) => (
            <li
              key={crumb.id}
              data-piece={`above-${index}`}
              className="flex shrink-0 items-center pr-0.5"
            >
              <button
                type="button"
                className={`focus-ring flex h-6 items-center whitespace-nowrap rounded-badge px-1.5 font-semibold text-ui transition-colors duration-(--motion-quick) hover:bg-wash hover:text-fg motion-reduce:transition-none ${offline ? "text-fg-dim" : "text-fg-mid"}`}
                onClick={() => goTo(fit.folded + index)}
              >
                {crumb.title}
              </button>
              <Separator />
            </li>
          ))}
          <li
            className={`flex min-w-0 items-center ${folded.length > 0 && !fit.carets ? "" : "pl-1"}`}
          >
            <span
              key={here?.id}
              data-piece="name"
              aria-current="location"
              className={`truncate text-title ${offline ? "text-fg-mid" : "text-fg"}`}
              {...wholeWhenCut(here?.title ?? "")}
            >
              {here?.title}
            </span>
          </li>
        </ol>
      </nav>
      <span className="flex shrink-0 pl-1">
        {/* A cut name ends in room of its own. */}
        {fit.name && <span data-piece="detailsGap" className="w-1.75" />}
        <GlyphButton
          focusBack
          glyph={open ? "chevronUp" : "chevronDown"}
          label="Details"
          expanded={open}
          small
          onClick={() => setBandOpen(!open)}
        />
      </span>
      {/* The drive cannot vouch for a count while it is away, so the header says why instead. */}
      {fit.count && offline && (
        <span data-piece="count" className="shrink-0 pl-3 text-fg-dim text-key">
          offline
        </span>
      )}
      {fit.count && !offline && figures && (
        <span
          data-piece="count"
          className="shrink-0 whitespace-nowrap pl-3 text-fg-dim text-small tabular-nums"
        >
          {figures.folders === 0 ? files(figures.all) : `${formatCount(figures.own)} here`}
          {figures.folders > 0 && fit.all && (
            <span data-piece="all">
              <Upright />
              {formatCount(figures.all)} in all
            </span>
          )}
        </span>
      )}
    </div>
  );
}

/** The folders above that had no room, behind one step in their place. */
export function Folded({ groups, separator = true }: { groups: MenuGroups; separator?: boolean }) {
  return (
    <span className="flex items-center pr-0.5">
      <Menu label="Folders Above" glyph="more" tone="quiet" align="start" groups={groups} />
      {separator && (
        <span data-piece="separator" className="flex">
          <Separator />
        </span>
      )}
    </span>
  );
}

function Separator() {
  return (
    <span className="flex pl-0.5">
      <Glyph name="chevronRight" className="text-fg-dim text-glyph-path" />
    </span>
  );
}
