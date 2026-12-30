import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type { Batch } from "../../../ipc/bindings/Batch";
import type { Vocabulary } from "../../../ipc/bindings/Vocabulary";
import { labelKeyClashes, listTags } from "../../../ipc/commands";
import { formatCount, formatCounted } from "../../../lib/format";
import { fold } from "../../../lib/queryTerm";
import { EmptyRoom, EmptyState, NothingMatches } from "../../../ui/EmptyState";
import { FilterField } from "../../../ui/FilterField";
import { ContextMenu, type MenuAnchor, type MenuGroups } from "../../../ui/Menu";
import { MoreButton, TermGroup, type TermSort } from "../../../ui/TermTable";
import { type Wording, WrappedFigures } from "../../../ui/Upright";
import { failed, sayFailed, unasked } from "../../failure";
import { libraryChanged, whenLibraryChanges } from "../../library";
import { setNews, useNews } from "../../navigation/foot-slot";
import { overlapping } from "../../overlapping";
import { neighbour } from "../../pane/move-on";
import { addToSearch, searchFor } from "../../search/search";
import { afterAct, redo, undo, undoKeyOf } from "../../undo/undo";
import { isUndoNews, undoNews } from "../../undo/undo-news";
import { ROOM, Said } from "../Rows";
import { closeSettings } from "../settings-store";
import { type Edit, EditContext, type Editing, order } from "./edit";
import { type Clashes, clashLine, KeyRow } from "./KeyRow";
import { TagRow } from "./TagRow";

// The library's vocabulary, renamed, merged and deleted where each row stands. Artboards › Tags;
// DECISIONS.md "The tags screen".

/** Where a lost focus goes: the row, or once it has gone its neighbour in the first order with one. */
type Back = { row: string; orders: string[][] };

type Menu = { row: string; label: string; anchor: MenuAnchor; groups: MenuGroups };

const UNREAD = "Could not read the tags.";

/** Every tag, then every label key with its values, each with what carries it. */
export function Tags() {
  const [vocabulary, setVocabulary] = useState<Vocabulary | null>(null);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<TermSort>({ by: "name", dir: "asc" });
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [clashes, setClashes] = useState<Clashes | null>(null);
  const [back, setBack] = useState<Back | null>(null);
  const asked = useRef<string | null>(null);
  const mine = useRef(new Set<string>());
  const mores = useRef(new Map<string, HTMLButtonElement>());
  const root = useRef<HTMLDivElement>(null);
  const news = useNews();
  const [begin] = useState(overlapping);

  /** Reads the list again, and hands a lost focus back in the one render, whether or not it is read. */
  const read = useCallback(
    async (unread: (error: unknown) => void, after?: Back) => {
      const { shows, overtaken } = begin();
      try {
        const list = await listTags();
        if (shows()) setVocabulary(list);
      } catch (error) {
        if (!overtaken()) unread(error);
      }
      if (after) setBack(after);
    },
    [begin],
  );
  const load = useCallback(() => void read(failed(UNREAD)), [read]);
  useEffect(() => {
    load();
    return whenLibraryChanges(load);
  }, [load]);

  // Back to the row's ⋯ once a field or a question has gone. DECISIONS.md "The tags screen".
  useEffect(() => {
    const now = document.activeElement;
    const fell = now === null || now === document.body;
    if (!back || !fell) return;
    const { row, orders } = back;
    const listed = new Set(mores.current.keys());
    const to = listed.has(row)
      ? row
      : orders.map((order) => neighbour(order, [row], listed)).find((found) => found !== null);
    ((to && mores.current.get(to)) || root.current)?.focus({ preventScroll: true });
  }, [back]);

  const ordersAround = (row: string) => {
    const all = [...mores.current].sort(([, a], [, b]) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    const group = mores.current.get(row)?.closest("section");
    const own = all.filter(([, element]) => element.closest("section") === group);
    return [own, all].map((list) => list.map(([key]) => key));
  };

  const line = isUndoNews(news) && news.batchId && mine.current.has(news.batchId) ? news : null;
  const undoing = line?.kind === "done" || line?.kind === "undoFailed";

  const stop = (left = false) => {
    if (editing && !left) setBack({ row: editing.row, orders: [] });
    setEditing(null);
  };
  /** Runs a rename, a merge or a delete; `what` is what the foot says when it could not be. */
  const act = async (run: () => Promise<Batch | null>, what: string, leaving?: string) => {
    const after = {
      row: leaving ?? editing?.row ?? "",
      orders: leaving ? ordersAround(leaving) : [],
    };
    setEditing(null);
    let batch: Batch | null;
    try {
      batch = await run();
    } catch (error) {
      sayFailed(what, error);
      await read(unasked, after);
      return;
    }
    if (batch) {
      mine.current.add(batch.batchId);
      afterAct(batch);
      await libraryChanged();
    }
    await read(failed(UNREAD), after);
  };
  if (!vocabulary) return <Held count={[]} />;
  const { tags, keys } = vocabulary;
  const values = keys.reduce((sum, key) => sum + key.values.length, 0);
  const headCount = [
    formatCounted(tags.length, "tag"),
    ...(keys.length > 0 ? [formatCounted(keys.length, "label key")] : []),
  ];

  const term = fold(filter);
  const hits = (text: string) => term === "" || text.includes(term);
  const shownTags = order(
    tags.filter((tag) => hits(tag.value)),
    (tag) => tag.value,
    sort,
  );
  const shownKeys = order(
    keys.flatMap((key) => {
      const matching = key.values.filter((value) => hits(value.value));
      const keyHit = hits(key.key);
      if (!keyHit && matching.length === 0) return [];
      return [{ ...key, keyHit, matching }];
    }),
    (key) => key.key,
    sort,
  );
  const found =
    shownTags.length +
    shownKeys.reduce((sum, key) => sum + (term && key.keyHit ? 1 : 0) + key.matching.length, 0);
  const total = tags.length + keys.length + values;

  const search = (query: string) => (adding: boolean) => {
    closeSettings();
    void (adding ? addToSearch(query) : searchFor(query));
  };
  const moreFor = (row: string, label: string, groups: MenuGroups) => (
    <MoreButton
      ref={(element) => {
        if (element) mores.current.set(row, element);
        else mores.current.delete(row);
      }}
      label={label}
      open={menu?.row === row}
      onOpen={(event: MouseEvent) =>
        setMenu({
          row,
          label,
          anchor: { element: event.currentTarget as HTMLElement, align: "end" },
          groups,
        })
      }
    />
  );
  const edit: Edit = {
    editing,
    set: setEditing,
    stop,
    act,
    search,
    moreFor,
    moreOf: (row) => mores.current.get(row),
  };

  const loadClashes = (from: string) => {
    asked.current = from;
    setClashes(null);
    const answer = (lines: Record<string, string>) => {
      if (asked.current === from) setClashes({ from, lines });
    };
    labelKeyClashes(from)
      .then((found) =>
        answer(
          Object.fromEntries(found.map((one) => [one.into, clashLine(one.clash, from, one.into)])),
        ),
      )
      .catch(() => answer({}));
  };
  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** Redo, or Undo, which can take the focused row away as the act itself did. */
  const again = async (run: () => Promise<void>, from: EventTarget) => {
    const held = [...mores.current].find(([, more]) =>
      more.closest("section > div")?.contains(from as Node),
    );
    const row = held?.[0] ?? "";
    const after = { row, orders: ordersAround(row) };
    await run();
    await read(failed(UNREAD), after);
  };

  // While the line stands, Ctrl+Z here takes its act back, and Ctrl+Y or Ctrl+Shift+Z after its
  // undo carries it out again: the list it changed is in view.
  const onKeyDown = (event: KeyboardEvent) => {
    // A held Enter presses the button it began on, not the next the focus is handed to.
    if (event.key === "Enter" && event.repeat && event.target instanceof HTMLButtonElement) {
      event.preventDefault();
      return;
    }
    const key = undoKeyOf(event);
    if (!line || !key || (key === "undo") !== undoing) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.matches("input, textarea, select")) return;
    event.preventDefault();
    const { batchId } = line;
    void again(() => (key === "undo" ? undo(batchId) : redo(batchId)), event.target);
  };

  return (
    <EditContext value={edit}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Ctrl+Z reaches the section from whatever in it has the focus. */}
      <div
        ref={root}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="flex min-h-0 flex-1 flex-col outline-none"
      >
        <div className={`${ROOM} gap-2.5`}>
          <Held count={headCount} />
          {tags.length === 0 && keys.length === 0 ? (
            <EmptyRoom className="-mb-4">
              <EmptyState glyph="tag" title="No Tags Yet" />
            </EmptyRoom>
          ) : (
            <>
              <FilterField
                label="Filter tags and label keys"
                value={filter}
                onChange={setFilter}
                empties
                count={term ? `${formatCount(found)} of ${formatCount(total)}` : undefined}
              />
              {shownTags.length === 0 && shownKeys.length === 0 ? (
                <EmptyRoom className="-mb-4">
                  <NothingMatches term={filter.trim()} />
                </EmptyRoom>
              ) : (
                <div className="-mr-[calc(var(--scrollbar)+var(--spacing))] flex min-h-0 flex-1 shallow:flex-none flex-col gap-2.5 shallow:overflow-visible overflow-auto pr-1 [scrollbar-gutter:stable]">
                  {shownTags.length > 0 && (
                    <TermGroup
                      label="Tags in the library"
                      heading="Tag"
                      sort={sort}
                      onSort={setSort}
                    >
                      {shownTags.map((tag) => (
                        <TagRow key={`tag:${tag.tagId}`} tag={tag} tags={tags} />
                      ))}
                    </TermGroup>
                  )}
                  {shownKeys.length > 0 && (
                    <TermGroup
                      label="Labels in the library"
                      heading="Label"
                      sort={sort}
                      onSort={setSort}
                    >
                      {shownKeys.map((key) => (
                        <KeyRow
                          key={`key:${key.key}`}
                          keyRow={key}
                          keys={keys}
                          term={term}
                          sort={sort}
                          opened={opened.has(key.key)}
                          onToggle={() => toggle(key.key)}
                          clashes={clashes}
                          loadClashes={loadClashes}
                        />
                      ))}
                    </TermGroup>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {line && (
          <Said>
            {undoNews(
              line,
              () => setNews(null),
              () => root.current?.contains(document.activeElement) ?? false,
            )}
          </Said>
        )}
        {menu && (
          <ContextMenu
            label={menu.label}
            groups={menu.groups}
            anchor={menu.anchor}
            onClose={() => setMenu(null)}
          />
        )}
      </div>
    </EditContext>
  );
}

/** What the section holds. */
function Held({ count }: { count: Wording }) {
  return (
    <p className="m-0 shrink-0 text-fg-dim text-small tabular-nums">
      <WrappedFigures parts={count} />
    </p>
  );
}
