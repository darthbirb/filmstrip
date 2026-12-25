import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
} from "react";

import type { Batch } from "../../../ipc/bindings/Batch";
import { files, formatCounted } from "../../../lib/format";
import { Button } from "../../../ui/Button";
import type { MenuGroups } from "../../../ui/Menu";
import { RowQuestion, TermRow, type TermSort } from "../../../ui/TermTable";

export type Mode = "rename" | "merge" | "askMerge" | "askDelete";
/** The row being acted on, for a merge the term it goes into, and what a rename onto it typed. */
export type Editing = { row: string; mode: Mode; into?: string; typed?: string };

export type Edit = {
  editing: Editing | null;
  set: (editing: Editing) => void;
  /** Puts the row back, and the focus with it unless it has `left` for somewhere else. */
  stop: (left?: boolean) => void;
  act: (run: () => Promise<Batch | null>, what: string, leaving?: string) => Promise<void>;
  search: (query: string) => (adding: boolean) => void;
  moreFor: (row: string, label: string, groups: MenuGroups) => ReactNode;
  moreOf: (row: string) => HTMLButtonElement | undefined;
};

export const EditContext = createContext<Edit | null>(null);

/** The screen's acts, with the row's own edit as `now`. */
export function useEdit(row: string) {
  const edit = useContext(EditContext);
  if (!edit) throw new Error("A tags row needs its screen.");
  const now = edit.editing?.row === row ? edit.editing : null;
  /** Asks on the row before a merge; a rename onto a term hands on what was typed. */
  const askMerge = (into: string, typed?: string) =>
    edit.set({ row, mode: "askMerge", into, typed });
  return { ...edit, now, askMerge };
}

export const byName = (a: string, b: string) => a.localeCompare(b);

export const Term = ({ children }: { children: ReactNode }) => (
  <span className="text-fg">{children}</span>
);

/** What is said after a chip: whose name it is, how many values, or that nothing carries it. */
export function Said({ children }: { children: ReactNode }) {
  return <span className="min-w-0 truncate text-fg-dim text-small">{children}</span>;
}

/** "2 folders and the 38 files that carry it", or either alone. */
export function comesOff(folders: number, fileCount: number, carry: string) {
  const parts = [
    ...(folders > 0 ? [formatCounted(folders, "folder")] : []),
    ...(fileCount > 0 ? [`the ${files(fileCount)} ${carry}`] : []),
  ];
  return parts.join(" and ");
}

/** What the name field does on Enter, the same for a tag, a key and a value. */
export function useCommit(row: string) {
  const { stop, act, askMerge } = useEdit(row);
  return (options: {
    current: string;
    exists: (to: string) => boolean;
    run: (to: string) => Promise<Batch | null>;
    failed: (to: string) => string;
  }) =>
    (to: string, typed?: string) => {
      if (to === options.current) return stop();
      if (options.exists(to)) return askMerge(to, typed);
      void act(() => options.run(to), options.failed(to));
    };
}

type Ask = {
  /** The row's question, and the act its button runs. */
  question: ReactNode;
  run: () => Promise<Batch | null>;
  failed: string;
};

type Props = {
  row: string;
  nested?: boolean;
  name: ReactNode;
  files: number;
  folders: number;
  /** "Tag", "Label Key" or "Value": the menu's and the buttons' words. */
  noun: string;
  nouns: string;
  moreLabel: string;
  renameLabel: string;
  onMerge?: () => void;
  onRename?: () => void;
  /** Nothing to ask: the row goes at once. */
  unused: boolean;
  merge: Ask | null;
  remove: Ask;
  /** A row whose only reason is a folder's name has no menu and no keys. */
  fixed?: boolean;
};

/** The rename → merge → ask-merge → ask-delete flow, and its menu and keys, for every row. */
export function EditRow(props: Props) {
  const { row, noun } = props;
  const { now, stop, set, act, moreFor, moreOf } = useEdit(row);
  const rename = props.onRename ?? (() => set({ row, mode: "rename" }));
  const merge = props.onMerge ?? (() => set({ row, mode: "merge" }));
  const remove = () =>
    props.unused
      ? void act(props.remove.run, props.remove.failed, row)
      : set({ row, mode: "askDelete" });

  const nothingToAsk = now?.mode === "askMerge" && props.merge === null;
  const putBack = useEffectEvent(() => stop());
  useEffect(() => {
    if (nothingToAsk) putBack();
  }, [nothingToAsk]);

  const cancel = (
    <Button tone="quiet" onClick={() => stop()}>
      Cancel
    </Button>
  );
  let asking: ReactNode = null;
  if (now?.mode === "askMerge" && props.merge) {
    const { run, failed, question } = props.merge;
    asking = (
      <RowQuestion
        answers={
          <>
            <Button glyph="merge" onClick={() => void act(run, failed, row)}>
              Merge {props.nouns}
            </Button>
            {cancel}
          </>
        }
      >
        {question}
      </RowQuestion>
    );
  } else if (now?.mode === "askDelete") {
    asking = (
      <RowQuestion
        answers={
          <>
            <Button
              tone="danger"
              glyph="trash"
              onClick={() => void act(props.remove.run, props.remove.failed, row)}
            >
              Delete {noun}
            </Button>
            {cancel}
          </>
        }
      >
        {props.remove.question}
      </RowQuestion>
    );
  }

  /** F2 renames, Delete asks, and the menu key opens ⋯, from anywhere on the row but a field. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === "Escape" && now) {
      event.preventDefault();
      event.stopPropagation();
      stop();
    } else if (now) return;
    else if (event.key === "F2") {
      event.preventDefault();
      rename();
    } else if (event.key === "Delete") {
      event.preventDefault();
      if (!event.repeat) remove();
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      const more = moreOf(row);
      if (!more) return;
      event.preventDefault();
      more.click();
    }
  };

  return (
    <TermRow
      nested={props.nested}
      name={props.name}
      files={props.files}
      folders={props.folders}
      asking={asking}
      onKeyDown={props.fixed ? undefined : onKeyDown}
      more={
        props.fixed
          ? undefined
          : moreFor(row, props.moreLabel, [
              [
                {
                  id: "rename",
                  label: props.renameLabel,
                  glyph: "rename",
                  shortcut: now ? null : "F2",
                  onSelect: rename,
                },
                {
                  id: "merge",
                  label: "Merge Into…",
                  glyph: "merge",
                  onSelect: merge,
                },
              ],
              [
                {
                  id: "delete",
                  label: `Delete ${noun}`,
                  glyph: "trash",
                  tone: "danger",
                  shortcut: now ? null : "Delete",
                  onSelect: remove,
                },
              ],
            ])
      }
    />
  );
}

/** Rows in the heading's order, a tie between two counts by name. */
export function order<T extends { files: number; folders: number }>(
  rows: readonly T[],
  name: (row: T) => string,
  sort: TermSort,
): T[] {
  const way = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) =>
    sort.by === "name"
      ? way * byName(name(a), name(b))
      : way * (a[sort.by] - b[sort.by]) || byName(name(a), name(b)),
  );
}
