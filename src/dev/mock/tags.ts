import type { Change } from "../../ipc/bindings/Change";
import type { Coverage } from "../../ipc/bindings/Coverage";
import type { Covered } from "../../ipc/bindings/Covered";
import type { Crumb } from "../../ipc/bindings/Crumb";
import type { EffectiveTag } from "../../ipc/bindings/EffectiveTag";
import type { FolderDetail } from "../../ipc/bindings/FolderDetail";
import type { FolderStatus } from "../../ipc/bindings/FolderStatus";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { KeyBelow } from "../../ipc/bindings/KeyBelow";
import type { KeyClash } from "../../ipc/bindings/KeyClash";
import type { KeyClashFor } from "../../ipc/bindings/KeyClashFor";
import type { KeyRow } from "../../ipc/bindings/KeyRow";
import type { TagRow } from "../../ipc/bindings/TagRow";
import type { Vocabulary } from "../../ipc/bindings/Vocabulary";
import { fold } from "../../lib/queryTerm";
import { record } from "./journal";
import {
  crumbs,
  everyFolder,
  everyItem,
  FOLDERS,
  folderName,
  type Handlers,
  ITEM_TAGS,
  ITEMS,
  invalid,
  live,
  OWN,
  ownOf,
  parents,
  SOURCES,
  UNUSED,
  under,
  words,
} from "./library";

/** One id per distinct term, as the `tag` table keeps them. */
const TAG_IDS = new Map<string, number>();
const tagId = (key: string | null, value: string) => {
  const term = `${key ?? ""}:${value}`;
  if (!TAG_IDS.has(term)) TAG_IDS.set(term, TAG_IDS.size + 1);
  return TAG_IDS.get(term) ?? 0;
};

/** Every picture and video at or below a folder, nearest first, then by name. */
function coverChoices(folderId: number) {
  const depth = (item: ItemRow) => crumbs(item.folderId).folders.length;
  return under(folderId)
    .filter((item) => item.kind !== "other")
    .sort((a, b) => depth(a) - depth(b) || a.diskName.localeCompare(b.diskName));
}

/** A label's keys or one key's values that begin with what was typed, by how many folders use them. */
function labelOffers(text: (label: { key: string; value: string }) => string, typed: string) {
  const word = fold(typed);
  const used = new Map<string, number>();
  for (const own of OWN.values()) {
    for (const tag of own.tags) {
      const said = tag.key === null ? "" : text({ key: tag.key, value: tag.value });
      if (said.startsWith(word) && said !== "") used.set(said, (used.get(said) ?? 0) + 1);
    }
  }
  return [...used]
    .sort(([a, one], [b, two]) => two - one || a.localeCompare(b))
    .slice(0, 7)
    .map(([offer, folders]) => ({ text: offer, folders }));
}

/** Each folder's tags from the source's own down to this one, its name first, each saying whose. */
function heldDown(folderId: number) {
  return crumbs(folderId).folders.map((crumb) =>
    [{ key: null, value: crumb.title.toLowerCase() }, ...ownOf(crumb.id).tags].map(
      (tag, at): EffectiveTag => ({
        tagId: tagId(tag.key, tag.value),
        ...tag,
        from: crumb,
        name: at === 0,
      }),
    ),
  );
}

/** Levels nearest first, each tag kept once where it is nearest, and so is a label's key. */
function nearest(levels: EffectiveTag[][]) {
  const seen = new Set<number>();
  const keys = new Set<string>();
  return levels.map((level) =>
    level.filter((tag) => {
      if (seen.has(tag.tagId) || (tag.key !== null && keys.has(tag.key))) return false;
      seen.add(tag.tagId);
      if (tag.key !== null) keys.add(tag.key);
      return true;
    }),
  );
}

/** Each key the folders below one hold, once, the nearest first, as `tags::keys_below` answers. */
function keysBelow(folderId: number): KeyBelow[] {
  const found: KeyBelow[] = [];
  let level = FOLDERS[folderId] ?? [];
  while (level.length > 0) {
    const sorted = [...level].sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id);
    for (const child of sorted) {
      for (const tag of ownOf(child.id).tags) {
        if (tag.key !== null && !found.some((one) => one.key === tag.key)) {
          found.push({ key: tag.key, folder: { id: child.id, title: child.title } });
        }
      }
    }
    level = sorted.flatMap((child) => FOLDERS[child.id] ?? []);
  }
  return found;
}

/** Why a folder cannot take a key it does not hold, as `tags::set_folder_label` refuses it. */
function keyHeldElsewhere(folderId: number, key: string) {
  const above = crumbs(folderId)
    .folders.slice(0, -1)
    .reverse()
    .find((crumb) => ownOf(crumb.id).tags.some((tag) => tag.key === key));
  if (above) return `${key} comes from ${above.title}`;
  const below = keysBelow(folderId).find((one) => one.key === key);
  return below ? `${below.folder.title} below already holds ${key}` : null;
}

/** What a file carries, as `item_tags` answers: its own, then each folder's from the source down. */
function itemTags(itemId: number): EffectiveTag[] {
  const row = everyItem().find((item) => item.id === itemId);
  if (!row) return [];
  const inherited = nearest(heldDown(row.folderId).reverse()).reverse().flat();
  const own = (ITEM_TAGS.get(itemId) ?? [])
    .filter((value) => !inherited.some((tag) => tag.key === null && tag.value === value))
    .map((value) => ({ tagId: tagId(null, value), key: null, value, from: null, name: false }));
  return [...own, ...inherited];
}

/** What a set carries, as `selection_tag_coverage` answers: their own, then each folder's in path order. */
function coverage(itemIds: readonly number[]): Coverage {
  const rows = everyItem().filter((item) => itemIds.includes(item.id));
  const own = new Map<number, Covered>();
  const given = new Map<number, { folder: Crumb; under: number; tags: Map<number, Covered> }>();
  const count = (into: Map<number, Covered>, tag: EffectiveTag) => {
    const held = into.get(tag.tagId);
    if (held) held.files += 1;
    else into.set(tag.tagId, { ...tag, files: 1 });
  };
  for (const row of rows) {
    for (const crumb of crumbs(row.folderId).folders) {
      const at = given.get(crumb.id) ?? { folder: crumb, under: 0, tags: new Map() };
      at.under += 1;
      given.set(crumb.id, at);
    }
    for (const tag of itemTags(row.id)) {
      if (!tag.from) count(own, tag);
      else {
        const at = given.get(tag.from.id);
        if (at) count(at.tags, tag);
      }
    }
  }
  const strip = ({ tagId, key, value, name, files }: Covered): Covered => ({
    tagId,
    key,
    value,
    name,
    files,
  });
  const path = (id: number) => crumbs(id).folders.map((crumb) => crumb.title.toLowerCase());
  const before = (a: string[], b: string[]) => {
    for (let at = 0; at < Math.min(a.length, b.length); at++) {
      if (a[at] !== b[at]) return (a[at] ?? "") < (b[at] ?? "") ? -1 : 1;
    }
    return a.length - b.length;
  };
  const rank = (tag: Covered) => (tag.name ? 0 : tag.key === null ? 1 : 2);
  return {
    files: rows.length,
    own: [...own.values()]
      .sort((a, b) => b.files - a.files || a.value.localeCompare(b.value))
      .map(strip),
    folders: [...given.values()]
      .filter((one) => one.tags.size > 0)
      .sort((a, b) => before(path(a.folder.id), path(b.folder.id)))
      .map((one) => ({
        folder: one.folder,
        under: one.under,
        tags: [...one.tags.values()].sort((a, b) => rank(a) - rank(b)).map(strip),
      })),
  };
}

/** A folder's band, as `folder_detail` answers: its own tags, then each folder's above it. */
function folderDetail(folderId: number): FolderDetail | null {
  const isRoot = SOURCES.some((one) => one.rootFolderId === folderId);
  if (!isRoot && !parents().has(folderId)) return null;
  const { folders, home } = crumbs(folderId);
  if (!home) return null;
  const levels = heldDown(folderId).map((level) =>
    level.map((tag) => (tag.from?.id === folderId ? { ...tag, from: null } : tag)),
  );
  const [self = [], ...above] = nearest(levels.reverse());
  const own = ownOf(folderId);
  const pictures = coverChoices(folderId);
  const standing = pictures.find((item) => item.id === own.cover) ?? pictures[0];
  return {
    id: folderId,
    sourceId: home.id,
    path: folders,
    status: own.status,
    statusSetAt: own.statusSetAt,
    favorite: isRoot ? home.favorite : (live(folderId)?.node.favorite ?? false),
    note: own.note,
    coverItemId: standing && standing.id === own.cover ? standing.id : null,
    coverFileId: standing?.id ?? null,
    cover: standing?.thumb ?? null,
    ownCount: ITEMS[folderId]?.length ?? 0,
    allCount: under(folderId).length,
    tags: [...self, ...above.reverse().flat()],
    keysBelow: keysBelow(folderId),
  };
}

/** A term by the id `tagId` gave it. */
function termOf(id: unknown) {
  for (const [term, at] of TAG_IDS) {
    if (at !== id) continue;
    const split = term.indexOf(":");
    return { key: split > 0 ? term.slice(0, split) : null, value: term.slice(split + 1) };
  }
  return null;
}

type Held = { key: string | null; value: string };

const same = (key: string | null, value: string) => (tag: Held) =>
  tag.key === key && tag.value === value;

/** The library's tags and keys, as `list_tags` answers, counted from the mock library. */
function vocabulary(): Vocabulary {
  const files = everyItem();
  const carries = (key: string | null, value: string) =>
    files.filter((item) => itemTags(item.id).some(same(key, value))).length;
  const values = new Set<string>(UNUSED);
  const keyed = new Map<string, Set<string>>();
  for (const id of everyFolder()) {
    values.add(folderName(id).toLowerCase());
    for (const tag of ownOf(id).tags) {
      if (tag.key === null) values.add(tag.value);
      else keyed.set(tag.key, (keyed.get(tag.key) ?? new Set()).add(tag.value));
    }
  }
  for (const own of ITEM_TAGS.values()) for (const value of own) values.add(value);
  const holding = (key: string | null, value: string) =>
    everyFolder().filter((id) => ownOf(id).tags.some(same(key, value)));
  const tags: TagRow[] = [...values].sort().map((value) => {
    const named = everyFolder()
      .filter((id) => folderName(id).toLowerCase() === value)
      .map((id) => ({ id, title: folderName(id) }));
    const hand = holding(null, value).length;
    return {
      tagId: tagId(null, value),
      value,
      files: carries(null, value),
      folders: named.length + hand,
      named,
      ownFiles: [...ITEM_TAGS.values()].filter((own) => own.includes(value)).length,
      handFolders: hand,
    };
  });
  const keys: KeyRow[] = [...keyed]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, held]) => ({
      key,
      files: files.filter((item) => itemTags(item.id).some((tag) => tag.key === key)).length,
      folders: everyFolder().filter((id) => ownOf(id).tags.some((tag) => tag.key === key)).length,
      values: [...held].sort().map((value) => ({
        tagId: tagId(key, value),
        value,
        files: carries(key, value),
        folders: holding(key, value).length,
      })),
    }));
  return { tags, keys };
}

/** What stands in the way of merging one key into another, as `vocabulary::key_clash` finds it. */
function keyClash(from: string, into: string): KeyClash | null {
  for (const id of everyFolder()) {
    if (!ownOf(id).tags.some((tag) => tag.key === from)) continue;
    const folder = folderName(id);
    if (ownOf(id).tags.some((tag) => tag.key === into))
      return { kind: "both", folder, deleted: false };
    const above = crumbs(id)
      .folders.slice(0, -1)
      .reverse()
      .find((crumb) => ownOf(crumb.id).tags.some((tag) => tag.key === into));
    if (above) return { kind: "above", folder, above: above.title };
    const below = keysBelow(id).find((one) => one.key === into);
    if (below) return { kind: "below", folder, below: below.folder.title };
  }
  return null;
}

/**
 * One act on the vocabulary: each folder's and file's terms rewritten, or dropped for `null`,
 * none of them twice, and journalled with what it touched.
 */
function retag(
  change: Change,
  folderTerm: (tag: Held) => Held | null,
  itemTerm: (value: string) => string | null,
) {
  const before = words();
  const moved = (tag: Held) => {
    const term = folderTerm(tag);
    return !term || term.key !== tag.key || term.value !== tag.value;
  };
  const files = everyItem().filter((item) =>
    itemTags(item.id).some((tag) =>
      tag.from === null ? itemTerm(tag.value) !== tag.value : !tag.name && moved(tag),
    ),
  ).length;
  let folders = 0;
  for (const id of everyFolder()) {
    const own = ownOf(id);
    const next: Held[] = [];
    for (const tag of own.tags) {
      const term = folderTerm(tag);
      if (moved(tag)) folders += 1;
      const name = folderName(id).toLowerCase();
      const itsName = term?.key === null && term.value === name;
      if (term && !itsName && !next.some(same(term.key, term.value))) next.push(term);
    }
    own.tags = next;
  }
  for (const [id, values] of ITEM_TAGS) {
    const next: string[] = [];
    for (const value of values) {
      const term = itemTerm(value);
      if (term !== null && !next.includes(term)) next.push(term);
    }
    ITEM_TAGS.set(id, next);
  }
  return record([{ op: "retag", change, files, folders, before }]);
}

export const commands: Handlers = {
  folder_detail: ({ folderId }) => folderDetail(folderId as number),
  set_folder_status: ({ folderId, status }) => {
    const own = ownOf(folderId as number);
    own.status = status as FolderStatus | null;
    own.statusSetAt = status ? Math.floor(Date.now() / 1000) : null;
    return null;
  },
  tag_offers: ({ typed }) => {
    const word = fold(String(typed));
    const carried = new Map<string, number>();
    const places = [...SOURCES.map((one) => one.rootFolderId), ...parents().keys()];
    for (const id of places) {
      const name = crumbs(id).folders.at(-1)?.title.toLowerCase() ?? "";
      const own = ownOf(id).tags.filter((tag) => tag.key === null);
      for (const value of [name, ...own.map((tag) => tag.value)]) {
        carried.set(value, (carried.get(value) ?? 0) + under(id).length);
      }
    }
    for (const values of ITEM_TAGS.values()) {
      for (const value of values) carried.set(value, (carried.get(value) ?? 0) + 1);
    }
    return [...carried]
      .filter(([value]) => value !== "" && value.startsWith(word))
      .sort(([a, one], [b, two]) => two - one || a.localeCompare(b))
      .slice(0, 7)
      .map(([value, files]) => ({ value, files }));
  },
  add_folder_tag: ({ folderId, value }) => {
    const own = ownOf(folderId as number);
    const folded = fold(String(value));
    if (!own.tags.some((tag) => tag.key === null && tag.value === folded)) {
      own.tags.push({ key: null, value: folded });
    }
    return null;
  },
  remove_folder_tag: ({ folderId, tagId: id }) => {
    const own = ownOf(folderId as number);
    own.tags = own.tags.filter((tag) => tagId(tag.key, tag.value) !== id);
    return null;
  },
  label_key_offers: ({ typed }) => labelOffers((label) => label.key, String(typed)),
  label_value_offers: ({ key, typed }) =>
    labelOffers((label) => (label.key === fold(String(key)) ? label.value : ""), String(typed)),
  set_folder_label: ({ folderId, key, value }) => {
    const own = ownOf(folderId as number);
    const label = {
      key: fold(String(key)),
      value: fold(String(value)),
    };
    const held = own.tags.findIndex((tag) => tag.key === label.key);
    if (held >= 0) own.tags[held] = label;
    else {
      const refused = keyHeldElsewhere(folderId as number, label.key);
      if (refused) return invalid();
      own.tags.push(label);
    }
    return null;
  },
  folder_cover_choices: ({ folderId }) =>
    coverChoices(folderId as number).map((item) => ({ itemId: item.id, thumb: item.thumb })),
  set_folder_cover: ({ folderId, itemId }) => {
    ownOf(folderId as number).cover = itemId as number | null;
    return null;
  },
  set_folder_note: ({ folderId, note }) => {
    ownOf(folderId as number).note = (note as string | null)?.trim() || null;
    return null;
  },
  item_tags: ({ itemId }) => itemTags(itemId as number),
  add_item_tag: ({ itemId, value }) => {
    const own = ITEM_TAGS.get(itemId as number) ?? [];
    const folded = fold(String(value));
    if (!own.includes(folded)) ITEM_TAGS.set(itemId as number, [...own, folded]);
    return null;
  },
  remove_item_tag: ({ itemId, tagId: id }) => {
    const own = ITEM_TAGS.get(itemId as number) ?? [];
    ITEM_TAGS.set(
      itemId as number,
      own.filter((value) => tagId(null, value) !== id),
    );
    return null;
  },
  selection_tag_coverage: ({ itemIds }) => coverage(itemIds as number[]),
  add_items_tag: ({ itemIds, value }) => {
    const folded = fold(String(value));
    const lacking = everyItem().filter(
      (item) =>
        (itemIds as number[]).includes(item.id) &&
        !itemTags(item.id).some((tag) => tag.key === null && tag.value === folded),
    );
    for (const item of lacking) {
      ITEM_TAGS.set(item.id, [...(ITEM_TAGS.get(item.id) ?? []), folded]);
    }
    return record(lacking.length > 0 ? [{ op: "tag", value: folded, items: lacking }] : []);
  },
  remove_items_tag: ({ itemIds, tagId: id }) => {
    const holding = everyItem().filter(
      (item) =>
        (itemIds as number[]).includes(item.id) &&
        itemTags(item.id).some((tag) => tag.tagId === id && tag.from === null),
    );
    const value =
      holding.length > 0
        ? itemTags(holding[0]?.id ?? 0).find((tag) => tag.tagId === id)?.value
        : undefined;
    if (value === undefined) return null;
    const items = holding.map((item) => {
      const own = ITEM_TAGS.get(item.id) ?? [];
      ITEM_TAGS.set(
        item.id,
        own.filter((one) => one !== value),
      );
      return { item, at: own.indexOf(value) };
    });
    return record([{ op: "untag", value, items }]);
  },
  list_tags: () => vocabulary(),
  rename_tag: ({ tagId: id, value }) => {
    const term = termOf(id);
    const to = fold(String(value));
    if (!term || term.key !== null) return invalid();
    if (!to) return invalid();
    if (to === term.value) return null;
    if (vocabulary().tags.some((row) => row.value === to)) return invalid();
    const was = same(null, term.value);
    const batch = retag(
      { kind: "renameTag", from: term.value, to },
      (tag) => (was(tag) ? { key: null, value: to } : tag),
      (value) => (value === term.value ? to : value),
    );
    if (UNUSED.delete(term.value)) UNUSED.add(to);
    return batch;
  },
  merge_tags: ({ fromId, intoId }) => {
    const [from, into] = [termOf(fromId), termOf(intoId)];
    if (!from || !into) return invalid();
    const was = same(null, from.value);
    const batch = retag(
      { kind: "mergeTags", from: from.value, into: into.value },
      (tag) => (was(tag) ? { key: null, value: into.value } : tag),
      (value) => (value === from.value ? into.value : value),
    );
    UNUSED.delete(from.value);
    return batch;
  },
  delete_tag: ({ tagId: id }) => {
    const term = termOf(id);
    if (!term) return invalid();
    const was = same(null, term.value);
    const batch = retag(
      { kind: "deleteTag", tag: term.value },
      (tag) => (was(tag) ? null : tag),
      (value) => (value === term.value ? null : value),
    );
    UNUSED.delete(term.value);
    return batch;
  },
  label_key_clashes: ({ key }): KeyClashFor[] => {
    const from = fold(String(key));
    return vocabulary().keys.flatMap(({ key: into }) => {
      const clash = into === from ? null : keyClash(from, into);
      return clash ? [{ into, clash }] : [];
    });
  },
  rename_label_key: ({ key, to }) => {
    const [from, next] = [fold(String(key)), fold(String(to))];
    if (!next) return invalid();
    if (vocabulary().keys.some((row) => row.key === next)) {
      return invalid();
    }
    return retag(
      { kind: "renameKey", from, to: next },
      (tag) => (tag.key === from ? { key: next, value: tag.value } : tag),
      (value) => value,
    );
  },
  merge_label_keys: ({ key, into }) => {
    const [from, kept] = [fold(String(key)), fold(String(into))];
    if (keyClash(from, kept)) return invalid();
    return retag(
      { kind: "mergeKeys", from, into: kept },
      (tag) => (tag.key === from ? { key: kept, value: tag.value } : tag),
      (value) => value,
    );
  },
  delete_label_key: ({ key }) => {
    const gone = fold(String(key));
    return retag(
      { kind: "deleteKey", key: gone },
      (tag) => (tag.key === gone ? null : tag),
      (value) => value,
    );
  },
  rename_label_value: ({ tagId: id, value }) => {
    const term = termOf(id);
    const to = fold(String(value));
    if (!term?.key) return invalid();
    const key = term.key;
    if (!to) return invalid();
    if (to === term.value) return null;
    const was = same(key, term.value);
    return retag(
      { kind: "renameValue", key, from: term.value, to },
      (tag) => (was(tag) ? { key, value: to } : tag),
      (one) => one,
    );
  },
  merge_label_values: ({ fromId, intoId }) => {
    const [from, into] = [termOf(fromId), termOf(intoId)];
    if (!from?.key || from.key !== into?.key) return invalid();
    const key = from.key;
    const was = same(key, from.value);
    return retag(
      { kind: "mergeValues", key, from: from.value, into: into.value },
      (tag) => (was(tag) ? { key, value: into.value } : tag),
      (one) => one,
    );
  },
  delete_label_value: ({ tagId: id }) => {
    const term = termOf(id);
    if (!term?.key) return invalid();
    const was = same(term.key, term.value);
    return retag(
      { kind: "deleteValue", key: term.key, value: term.value },
      (tag) => (was(tag) ? null : tag),
      (one) => one,
    );
  },
};
