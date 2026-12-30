import type { ReactNode } from "react";

import type { KeyRow } from "../../../ipc/bindings/KeyRow";
import type { ValueRow as Value } from "../../../ipc/bindings/ValueRow";
import { deleteLabelValue, mergeLabelValues, renameLabelValue } from "../../../ipc/commands";
import { formatCounted } from "../../../lib/format";
import { labelTerm } from "../../../lib/queryTerm";
import { Chip } from "../../../ui/Chip";
import { Glyph } from "../../../ui/Glyph";
import { Term } from "../../../ui/RowQuestion";
import { TermField, TypedTerm } from "../../../ui/TermField";
import { byName, comesOff, EditRow, useCommit, useEdit } from "./edit";

export function ValueRow({ keyRow: key, value }: { keyRow: KeyRow; value: Value }) {
  const row = `value:${value.tagId}`;
  const { now, stop, search, askMerge } = useEdit(row);
  const commit = useCommit(row);
  const label = `${key.key}: ${value.value}`;
  const existing = (to: string) =>
    key.values.find((other) => other.value === to && other.tagId !== value.tagId);
  const chip = (
    <Chip
      value={value.value}
      tagKey={key.key}
      title={`Search ${labelTerm(key.key, value.value)}`}
      onSearch={search(labelTerm(key.key, value.value))}
    />
  );
  let name: ReactNode = chip;
  if (now?.mode === "rename" || now?.mode === "merge") {
    const merging = now.mode === "merge";
    name = (
      <>
        {merging && chip}
        {merging && <Glyph name="into" className="shrink-0 text-fg-dim text-glyph-small" />}
        <TermField
          label={merging ? `Merge ${label} into` : `Rename ${label}`}
          value={merging ? "" : value.value}
          shape={{ key: key.key }}
          nothing={(typed) => `${key.key} has no value that begins with ${typed}.`}
          offers={
            merging
              ? (typed) =>
                  key.values
                    .filter((other) => other.tagId !== value.tagId && other.value.startsWith(typed))
                    .sort((a, b) => b.folders - a.folders || byName(a.value, b.value))
                    .map((other) => ({
                      value: other.value,
                      said: other.value,
                      count: `on ${formatCounted(other.folders, "folder")}`,
                    }))
              : undefined
          }
          onCancel={stop}
          onCommit={
            merging
              ? (to) => askMerge(to)
              : commit({
                  current: value.value,
                  exists: (to) => existing(to) !== undefined,
                  run: (to) => renameLabelValue(value.tagId, to),
                  failed: (to) => `Could not rename ${label} to ${key.key}: ${to}.`,
                })
          }
        />
      </>
    );
  } else if (now?.mode === "askMerge" && now.typed !== undefined) {
    name = <TypedTerm text={now.typed} shape={{ key: key.key }} />;
  }
  const target = now?.mode === "askMerge" && now.into ? existing(now.into) : undefined;
  const into = target ? `${key.key}: ${target.value}` : "";
  return (
    <EditRow
      row={row}
      nested
      name={name}
      files={value.files}
      folders={value.folders}
      noun="Value"
      nouns="Values"
      renameLabel="Rename Value…"
      moreLabel={`More for ${label}`}
      unused={value.folders === 0}
      merge={
        target
          ? {
              run: () => mergeLabelValues(value.tagId, target.tagId),
              failed: `Could not merge ${label} into ${into}.`,
              question: (
                <>
                  <Term>{into}</Term> is already a value, on{" "}
                  {formatCounted(target.folders, "folder")}. Merge <Term>{label}</Term> into it? Its{" "}
                  {formatCounted(value.folders, "folder")} {value.folders === 1 ? "takes" : "take"}{" "}
                  <Term>{into}</Term>.
                </>
              ),
            }
          : null
      }
      remove={{
        run: () => deleteLabelValue(value.tagId),
        failed: `Could not delete ${label}.`,
        question: (
          <>
            Delete <Term>{label}</Term>? It comes off{" "}
            {comesOff(value.folders, value.files, value.folders === 1 ? "under it" : "under them")}.
          </>
        ),
      }}
    />
  );
}
