import type { ReactNode } from "react";

import type { TagRow as Tag } from "../../../ipc/bindings/TagRow";
import { deleteTag, mergeTags, renameTag } from "../../../ipc/commands";
import { files, formatCounted } from "../../../lib/format";
import { tagTerm } from "../../../lib/queryTerm";
import { Chip } from "../../../ui/Chip";
import { Glyph } from "../../../ui/Glyph";
import type { OfferRow } from "../../../ui/OfferList";
import { TermField, TypedTerm } from "../../../ui/TermField";
import { filesAndFolders } from "../../undo/lines";
import { byName, comesOff, EditRow, Said, Term, useCommit, useEdit } from "./edit";

export function TagRow({ tag, tags }: { tag: Tag; tags: readonly Tag[] }) {
  const { editing, stop, set, search } = useEdit();
  const row = `tag:${tag.tagId}`;
  const commit = useCommit(row);
  const now = editing?.row === row ? editing : null;
  const named = tag.named.length > 0;
  const nameOnly = named && tag.ownFiles === 0 && tag.handFolders === 0;
  const unused = tag.files === 0 && tag.folders === 0;
  const whose =
    tag.named.length === 1
      ? (tag.named[0]?.title ?? "")
      : formatCounted(tag.named.length, "folder");
  const keeps = named
    ? tag.named.length === 1
      ? ` ${whose} keeps it as its name.`
      : ` ${whose} keep it as their name.`
    : "";
  const [fileCount, folderCount] = named
    ? [tag.ownFiles, tag.handFolders]
    : [tag.files, tag.folders];
  const into = (value: string) => tags.find((other) => other.value === value);
  const offers = (typed: string): OfferRow[] =>
    tags
      .filter((other) => other.tagId !== tag.tagId && other.value.startsWith(typed))
      .sort((a, b) => b.files - a.files || byName(a.value, b.value))
      .map((other) => ({
        value: other.value,
        said: other.value,
        count: `on ${files(other.files)}`,
      }));
  const chip = (
    <Chip
      value={tag.value}
      name={named}
      inherited={named}
      title={`Search ${tagTerm(tag.value)}`}
      onSearch={search(tagTerm(tag.value))}
    />
  );
  let name: ReactNode;
  if (now?.mode === "rename") {
    name = (
      <TermField
        label={`Rename ${tag.value}`}
        value={tag.value}
        shape="tag"
        onCancel={stop}
        onCommit={commit({
          current: tag.value,
          exists: into,
          run: (to) => renameTag(tag.tagId, to),
          failed: (to) => `Could not rename ${tag.value} to ${to}.`,
        })}
      />
    );
  } else if (now?.mode === "merge") {
    name = (
      <>
        {chip}
        <Glyph name="into" className="shrink-0 text-fg-dim text-glyph-small" />
        <TermField
          label={`Merge ${tag.value} into`}
          shape="tag"
          offers={offers}
          nothing={(typed) => `No tag begins with ${typed}.`}
          onCancel={stop}
          onCommit={(to) => set({ row, mode: "askMerge", into: to })}
        />
      </>
    );
  } else if (now?.mode === "askMerge" && now.typed !== undefined) {
    name = <TypedTerm text={now.typed} shape="tag" />;
  } else {
    name = (
      <>
        {chip}
        {named && <Said>name of {whose}</Said>}
        {unused && <Said>unused</Said>}
      </>
    );
  }
  const target = now?.mode === "askMerge" && now.into ? into(now.into) : undefined;
  const what = filesAndFolders(fileCount, folderCount);
  return (
    <EditRow
      row={row}
      name={name}
      files={tag.files}
      folders={tag.folders}
      noun="Tag"
      nouns="Tags"
      renameLabel="Rename…"
      moreLabel={`More for ${tag.value}`}
      fixed={nameOnly}
      unused={unused}
      onMerge={() => set({ row, mode: "merge" })}
      merge={
        target
          ? {
              run: () => mergeTags(tag.tagId, target.tagId),
              failed: `Could not merge ${tag.value} into ${target.value}.`,
              question: (
                <>
                  <Term>{target.value}</Term> is already a tag, on {files(target.files)}. Merge{" "}
                  <Term>{tag.value}</Term> into it?
                  {what && (
                    <>
                      {" "}
                      Its {what} take <Term>{target.value}</Term>, none of them twice.
                    </>
                  )}
                  {keeps}
                </>
              ),
            }
          : null
      }
      remove={{
        run: () => deleteTag(tag.tagId),
        failed: `Could not delete ${tag.value}.`,
        question: (
          <>
            Delete <Term>{tag.value}</Term>? It comes off{" "}
            {comesOff(folderCount, fileCount, named ? "that carry it themselves" : "that carry it")}
            .{keeps}
          </>
        ),
      }}
    />
  );
}
