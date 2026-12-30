import type { ReactNode } from "react";

import type { KeyClash } from "../../../ipc/bindings/KeyClash";
import type { KeyRow as Key } from "../../../ipc/bindings/KeyRow";
import type { ValueRow as Value } from "../../../ipc/bindings/ValueRow";
import { deleteLabelKey, mergeLabelKeys, renameLabelKey } from "../../../ipc/commands";
import { formatCount, formatCounted } from "../../../lib/format";
import { KeyOnlyChip } from "../../../ui/Chip";
import { Glyph } from "../../../ui/Glyph";
import { Term } from "../../../ui/RowQuestion";
import { TermField, TypedTerm } from "../../../ui/TermField";
import type { TermSort } from "../../../ui/TermTable";
import { byName, comesOff, EditRow, order, Said, useCommit, useEdit } from "./edit";
import { ValueRow } from "./ValueRow";

/** What one key cannot merge into, each with the band's words for why. */
export type Clashes = { from: string; lines: Record<string, string> };

const article = (word: string) => (/^[aeiou]/.test(word) ? "an" : "a");

/** The band's words for a key merge that would give a branch a key twice. */
export function clashLine(clash: KeyClash, from: string, into: string) {
  switch (clash.kind) {
    case "both":
      return `${clash.folder}${clash.deleted ? ", which was deleted," : ""} already has ${article(into)} ${into}.`;
    case "above":
      return `${clash.folder} has ${article(from)} ${from}, and ${into} comes from ${clash.above}.`;
    case "below":
      return `${clash.folder} has ${article(from)} ${from}, and ${clash.below}, inside ${clash.folder}, already has ${article(into)} ${into}.`;
  }
}

type Props = {
  keyRow: Key & { keyHit: boolean; matching: Value[] };
  keys: readonly Key[];
  term: string;
  sort: TermSort;
  opened: boolean;
  onToggle: () => void;
  clashes: Clashes | null;
  loadClashes: (from: string) => void;
};

export function KeyRow({
  keyRow: key,
  keys,
  term,
  sort,
  opened,
  onToggle,
  clashes,
  loadClashes,
}: Props) {
  const row = `key:${key.key}`;
  const { now, stop, set, search, askMerge } = useEdit(row);
  const commit = useCommit(row);
  const filtered = term !== "" && key.matching.length > 0;
  const open = filtered || opened;
  const listed = filtered ? key.matching : key.values;
  const counted =
    listed.length < key.values.length
      ? `${formatCount(listed.length)} of ${formatCounted(key.values.length, "value")}`
      : formatCounted(key.values.length, "value");
  const keyTerm = `${key.key}:*`;
  const existing = (to: string) => keys.find((other) => other.key === to && other.key !== key.key);
  const ready = clashes?.from === key.key;
  const refuse = (to: string) => (ready && existing(to) ? (clashes.lines[to] ?? null) : null);
  const chevron = (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${open ? "Hide" : "Show"} the values of ${key.key}`}
      onClick={onToggle}
      className="focus-ring grid h-chip w-chevron shrink-0 place-items-center rounded-badge text-fg-dim text-glyph-small transition-colors duration-(--motion-quick) hover:ground-chosen hover:text-fg motion-reduce:transition-none"
    >
      <Glyph name={open ? "chevronDown" : "chevronRight"} />
    </button>
  );
  const chip = (
    <KeyOnlyChip tagKey={key.key} title={`Search ${keyTerm}`} onSearch={search(keyTerm)} />
  );
  let name: ReactNode;
  if (now?.mode === "rename" || now?.mode === "merge") {
    const merging = now.mode === "merge";
    name = (
      <>
        {chevron}
        {merging && chip}
        {merging && <Glyph name="into" className="shrink-0 text-fg-dim text-glyph-small" />}
        <TermField
          label={merging ? `Merge ${key.key} into` : `Rename ${key.key}`}
          value={merging ? "" : key.key}
          shape="key"
          refuse={refuse}
          ready={ready}
          nothing={(typed) => `No label key begins with ${typed}.`}
          offers={
            merging
              ? (typed) =>
                  keys
                    .filter((other) => other.key !== key.key && other.key.startsWith(typed))
                    .sort((a, b) => b.folders - a.folders || byName(a.key, b.key))
                    .map((other) => ({
                      value: other.key,
                      said: other.key,
                      count: `on ${formatCounted(other.folders, "folder")}`,
                    }))
              : undefined
          }
          trail={merging ? undefined : <Said>{counted}</Said>}
          onCancel={stop}
          onCommit={
            merging
              ? (to) => askMerge(to)
              : commit({
                  current: key.key,
                  exists: (to) => existing(to) !== undefined,
                  run: (to) => renameLabelKey(key.key, to),
                  failed: (to) => `Could not rename ${key.key} to ${to}.`,
                })
          }
        />
      </>
    );
  } else if (now?.mode === "askMerge" && now.typed !== undefined) {
    name = (
      <>
        {chevron}
        <TypedTerm text={now.typed} shape="key" />
        <Said>{counted}</Said>
      </>
    );
  } else {
    name = (
      <>
        {chevron}
        {chip}
        <Said>{counted}</Said>
      </>
    );
  }
  const target = now?.mode === "askMerge" && now.into ? existing(now.into) : undefined;
  const kept = target ? key.values.map((value) => `${target.key}: ${value.value}`) : [];
  const as =
    kept.length > 0 && kept.length <= 3
      ? kept.flatMap((one, at) => [
          ...(at === 0 ? [] : [at === kept.length - 1 ? " and " : ", "]),
          <Term key={one}>{one}</Term>,
        ])
      : null;
  return (
    <>
      <EditRow
        row={row}
        name={name}
        files={key.files}
        folders={key.folders}
        noun="Label Key"
        nouns="Keys"
        renameLabel="Rename Label Key…"
        moreLabel={`More for ${key.key}`}
        unused={key.folders === 0}
        onRename={() => {
          loadClashes(key.key);
          set({ row, mode: "rename" });
        }}
        onMerge={() => {
          loadClashes(key.key);
          set({ row, mode: "merge" });
        }}
        merge={
          target
            ? {
                run: () => mergeLabelKeys(key.key, target.key),
                failed: `Could not merge ${key.key} into ${target.key}.`,
                question: (
                  <>
                    <Term>{target.key}</Term> is already a label key, on{" "}
                    {formatCounted(target.folders, "folder")}. Merge <Term>{key.key}</Term> into it?
                    Its {formatCounted(key.folders, "folder")}{" "}
                    {key.folders === 1 ? "keeps its value" : "keep their values"}
                    {as ? <>, as {as}</> : <>, under {target.key}</>}.
                  </>
                ),
              }
            : null
        }
        remove={{
          run: () => deleteLabelKey(key.key),
          failed: `Could not delete ${key.key}.`,
          question: (
            <>
              Delete <Term>{key.key}</Term>? It comes off{" "}
              {comesOff(key.folders, key.files, key.folders === 1 ? "under it" : "under them")}.
            </>
          ),
        }}
      />
      {open &&
        order(listed, (value) => value.value, sort).map((value) => (
          <ValueRow key={value.tagId} keyRow={key} value={value} />
        ))}
    </>
  );
}
