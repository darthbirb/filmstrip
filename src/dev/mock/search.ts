import type { Fault } from "../../ipc/bindings/Fault";
import type { FolderMatch } from "../../ipc/bindings/FolderMatch";
import type { Hit } from "../../ipc/bindings/Hit";
import type { QueryTerm } from "../../ipc/bindings/QueryTerm";
import type { Reading } from "../../ipc/bindings/Reading";
import type { SearchOutcome } from "../../ipc/bindings/SearchOutcome";
import type { Shape } from "../../ipc/bindings/Shape";
import type { Suggestion } from "../../ipc/bindings/Suggestion";
import type { Suggestions } from "../../ipc/bindings/Suggestions";
import { fold } from "../../lib/queryTerm";
import {
  crumbs,
  everyItem,
  FOLDERS,
  type Handlers,
  ITEM_TAGS,
  ITEMS,
  ownOf,
  parents,
  placeName,
  sorted,
  TRASH,
  under,
} from "./library";
import { trashed } from "./state";

/** Where the first `(` outside quotes is, else the `"` left open, else -1. */
function openedAt(text: string) {
  let quote = -1;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === "\\") at++;
    else if (text[at] === '"') quote = quote < 0 ? at : -1;
    else if (text[at] === "(" && quote < 0) return at;
  }
  return quote;
}

const unquote = (word: string) =>
  word.replace(/\\(.)|"/g, (_, kept: string | undefined) => kept ?? "");

/**
 * The query language, as far as the mock library needs it: space-separated words, each a path,
 * a place, a tag, a label or a word, and a quoted run one word; an unclosed `(` or `"` is the
 * fault. `query::read` is the real reader.
 */
function readQuery(text: string): Reading {
  const terms: QueryTerm[] = [];
  const opened = openedAt(text);
  const readable = opened < 0 ? text : text.slice(0, opened);
  for (const match of readable.matchAll(/(?:[^\s"\\]|\\.|"(?:[^"\\]|\\.)*")+/g)) {
    const word = match[0];
    terms.push({
      text: word,
      shape: shapeOf(word),
      start: match.index,
      end: match.index + word.length,
    });
  }
  if (opened < 0) {
    return { terms, fault: terms.length > 0 ? null : { why: { kind: "empty" }, at: 0 } };
  }
  const why: Fault =
    text[opened] === "("
      ? { kind: "unclosedGroup", after: terms.at(-1)?.text ?? null }
      : { kind: "unclosedQuote", before: text.slice(opened + 1).split(/\s+/)[0] || null };
  return { terms, fault: { why, at: opened } };
}

function shapeOf(word: string): Shape {
  const [key, value] = word.includes(":") ? unquote(word).split(/:(.*)/, 2) : ["", word];
  if (key === "path") return { kind: "path", titles: (value ?? "").split("/"), exact: false };
  if (word === "is:sorting") return { kind: "place", place: "sorting" };
  if (word === "is:trashed") return { kind: "place", place: "trash" };
  if (key === "tag") return { kind: "tag", value: value ?? "" };
  if (key && key !== "is") return { kind: "label", key, value: value ?? "" };
  return { kind: "text" };
}

/** Every file and folder each term finds: a word by name or by a folder's title. */
function searchFor(query: string, sort?: unknown): SearchOutcome {
  const { terms, fault } = readQuery(query);
  if (fault) return { kind: "unparsed", fault };
  const lower = (words: string[]) => words.map((word) => word.toLowerCase());
  const within = (path: string[], shape: Shape & { kind: "path" }) =>
    lower(shape.titles).every((title, at) => path[at] === title);
  const trash = terms.some((term) => term.text === "is:trashed");
  const files = (trash ? (ITEMS[TRASH] ?? []) : everyItem().filter((item) => item.folderId > 0))
    .map((item): Hit => {
      const gone = trashed.get(item.id);
      const path = (gone?.folders ?? crumbs(item.folderId).folders).map((crumb, at) =>
        at === 0 ? placeName(crumb.id) : crumb.title,
      );
      return {
        ...item,
        at: { folderId: item.folderId, path, gone: false },
        trashedAt: gone?.at ?? null,
      };
    })
    .filter((hit) => {
      const above = trashed.get(hit.id)?.folders ?? crumbs(hit.folderId).folders;
      const path = lower(above.map((crumb) => crumb.title));
      return terms.every(({ shape, text }) => {
        if (shape.kind === "path") return within(path, shape);
        if (shape.kind === "place") {
          return shape.place === "trash" || crumbs(hit.folderId).home?.kind === "sorting";
        }
        if (shape.kind === "tag") {
          const value = fold(shape.value);
          // A file carries every tag its folders do, a band's as well as their names.
          const added = above.some((crumb) =>
            ownOf(crumb.id).tags.some((tag) => tag.key === null && tag.value === value),
          );
          return path.includes(value) || added || !!ITEM_TAGS.get(hit.id)?.includes(value);
        }
        if (shape.kind === "label") return false;
        const word = unquote(text).toLowerCase();
        return hit.diskName.toLowerCase().includes(word) || path.includes(word);
      });
    });
  const words = terms.filter((term) => term.shape.kind === "text");
  const found: FolderMatch[] = [...parents()]
    .filter(([id, { title }]) => {
      const path = lower(crumbs(id).folders.map((crumb) => crumb.title));
      return (
        words.length > 0 &&
        words.every((word) => title.toLowerCase().includes(unquote(word.text).toLowerCase())) &&
        terms.every(
          ({ shape }) =>
            shape.kind !== "path" || (within(path, shape) && path.length > shape.titles.length),
        )
      );
    })
    .map(([id, { title }]) => ({
      id,
      sourceId: crumbs(id).home?.id ?? 0,
      title,
      path: crumbs(id).folders,
      count: under(id).length,
      ownCount: ITEMS[id]?.length ?? 0,
      childCount: FOLDERS[id]?.length ?? 0,
      cover: under(id)[0]?.thumb ?? null,
      matched: { kind: "name", value: title },
    }));
  return { kind: "found", terms, folders: found, items: sorted(files, sort) };
}

// The mock library carries no tags of its own, so the list has these to offer.
const TAGS = ["camel", "dawn", "dusk"];
const LABELS = [
  { key: "time", value: "dawn" },
  { key: "location", value: "cairo" },
];

/**
 * The list under the field, as far as the mock library needs it: the last word, by prefix, against
 * folder titles below a `path:` scope and the tags and labels above. `db::suggest` is the real one.
 */
function suggestionsFor(scope: string | null, text: string): Suggestions {
  const raw = /\S+$/.exec(text)?.[0] ?? "";
  const from = text.length - raw.length;
  const sign = raw.startsWith("-") ? "-" : "";
  const typed = raw.slice(sign.length);
  const [key, word = ""] = typed.includes(":") ? typed.split(/:(.*)/, 2) : [null, typed];
  if (typed === "" || key === "is") return { from, rows: [] };
  const begins = (value: string) => value.toLowerCase().startsWith(word.toLowerCase());
  const below = scope?.startsWith("path:") ? scope.slice(5).toLowerCase().split("/") : null;
  const rows: Suggestion[] = [];
  if (key === null) rows.push({ kind: "words", text: raw, shape: { kind: "text" } });
  if ((key === null || key === "path") && scope !== "is:trashed") {
    for (const [id, { title }] of parents()) {
      const titles = crumbs(id).folders.map((crumb) => crumb.title);
      const inside =
        !below ||
        (titles.length > below.length && below.every((t, at) => titles[at]?.toLowerCase() === t));
      if (!begins(title) || !inside) continue;
      rows.push({
        kind: "folder",
        text: `${sign}path:${titles.join("/")}`,
        shape: { kind: "path", titles, exact: false },
      });
    }
  }
  if (key === null || key === "tag") {
    for (const value of TAGS.filter(begins)) {
      rows.push({ kind: "tag", text: `${sign}tag:${value}`, shape: { kind: "tag", value } });
    }
  }
  if (key !== "path" && key !== "tag") {
    for (const label of LABELS.filter((one) => (!key || one.key === key) && begins(one.value))) {
      const term = `${sign}${label.key}:${label.value}`;
      rows.push({ kind: "label", text: term, shape: { kind: "label", ...label } });
    }
  }
  return { from, rows: rows.slice(0, 8) };
}

export const commands: Handlers = {
  read_query: ({ text }) => readQuery(text as string),
  search: ({ query, sort }) => searchFor(query as string, sort),
  search_suggestions: ({ scope, text }) => suggestionsFor(scope as string | null, text as string),
};
