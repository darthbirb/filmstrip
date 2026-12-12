//! Tags, labels, and what an item carries once inheritance is resolved.
//! PRODUCT.md "Tags and labels"; the rules the data keeps are in SCHEMA.md.

use std::collections::{BTreeSet, HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;

use crate::db::folders::{self, Crumb};
use crate::db::journal::{self, ItemsTagged, ItemsUntagged, Untagged};
use crate::db::{fold, in_transaction, now, search};
use crate::error::{AppError, Result};

pub fn get_or_create_tag(conn: &Connection, key: Option<&str>, value: &str) -> Result<i64> {
    let key = key.map(fold);
    let value = fold(value);
    if let Some(id) = conn
        .query_row(
            "SELECT id FROM tag WHERE key IS ?1 AND value = ?2",
            params![key, value],
            |r| r.get(0),
        )
        .optional()?
    {
        return Ok(id);
    }
    conn.execute(
        "INSERT INTO tag (key, value) VALUES (?1, ?2)",
        params![key, value],
    )?;
    Ok(conn.last_insert_rowid())
}

/// Keeps the tag a folder derives from its own title in step with that title.
/// The caller rebuilds the subtree afterwards when items already exist.
pub fn sync_title_tag(conn: &Connection, folder_id: i64, title: &str) -> Result<()> {
    let tag_id = get_or_create_tag(conn, None, title)?;
    let current: Option<i64> = conn
        .query_row(
            "SELECT tag_id FROM folder_tag WHERE folder_id = ?1 AND source = 'title'",
            params![folder_id],
            |r| r.get(0),
        )
        .optional()?;
    if current == Some(tag_id) {
        return Ok(());
    }
    conn.execute(
        "DELETE FROM folder_tag WHERE folder_id = ?1 AND source = 'title'",
        params![folder_id],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO folder_tag (folder_id, tag_id, source) VALUES (?1, ?2, 'title')",
        params![folder_id, tag_id],
    )?;
    search::index_folder(conn, folder_id)
}

/// Gives a folder a label, or a new value for the key it has: a folder holds one value per key,
/// and a changed one keeps its place among the folder's labels. A key it does not have yet is
/// refused while a folder above or below holds it. SCHEMA.md "Tags and labels".
pub fn set_folder_label(conn: &Connection, folder_id: i64, key: &str, value: &str) -> Result<()> {
    let key = fold(key);
    let held: Option<i64> = conn
        .query_row(
            "SELECT ft.rowid FROM folder_tag ft JOIN tag t ON t.id = ft.tag_id
              WHERE ft.folder_id = ?1 AND t.key = ?2",
            params![folder_id, key],
            |r| r.get(0),
        )
        .optional()?;
    if held.is_none() {
        refuse_key_held_elsewhere(conn, folder_id, &key)?;
    }
    let tag_id = get_or_create_tag(conn, Some(&key), value)?;
    match held {
        Some(rowid) => conn.execute(
            "UPDATE folder_tag SET tag_id = ?1 WHERE rowid = ?2",
            params![tag_id, rowid],
        )?,
        None => conn.execute(
            "INSERT INTO folder_tag (folder_id, tag_id, source) VALUES (?1, ?2, 'manual')",
            params![folder_id, tag_id],
        )?,
    };
    search::index_folder(conn, folder_id)?;
    rebuild_subtree(conn, folder_id)
}

/// A folder may not take a key one above it gives it, nor one a folder below it already holds.
/// DECISIONS.md "A folder's details".
fn refuse_key_held_elsewhere(conn: &Connection, folder_id: i64, key: &str) -> Result<()> {
    if let Some(above) = holding_above(conn, folder_id, key)? {
        let from = folders::ancestry(conn, folder_id)?
            .into_iter()
            .find(|crumb| crumb.id == above)
            .map(|crumb| crumb.title)
            .unwrap_or_default();
        return Err(AppError::invalid(format!("{key} comes from {from}")));
    }
    if let Some(below) = holding_below(conn, folder_id, Some(key))?
        .into_iter()
        .next()
    {
        return Err(AppError::invalid(format!(
            "{} below already holds {key}",
            below.folder.title
        )));
    }
    Ok(())
}

/// The nearest folder above one that holds a label of the key.
pub(crate) fn holding_above(conn: &Connection, folder_id: i64, key: &str) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "WITH RECURSIVE above(id, depth) AS (
                 SELECT parent_id, 1 FROM folder WHERE id = ?1 AND parent_id IS NOT NULL
               UNION ALL
                 SELECT f.parent_id, a.depth + 1 FROM folder f JOIN above a ON f.id = a.id
                  WHERE f.parent_id IS NOT NULL
             )
             SELECT a.id FROM above a
               JOIN folder_tag ft ON ft.folder_id = a.id
               JOIN tag t ON t.id = ft.tag_id
              WHERE t.key = ?2
              ORDER BY a.depth LIMIT 1",
            params![folder_id, key],
            |r| r.get(0),
        )
        .optional()?)
}

/// A label's key a folder below holds, and the nearest folder that holds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct KeyBelow {
    pub key: String,
    pub folder: Crumb,
}

/// Each key the live folders below one hold, once, with the nearest holding it; of two as near,
/// the first by name.
pub fn keys_below(conn: &Connection, folder_id: i64) -> Result<Vec<KeyBelow>> {
    let mut keys = HashSet::new();
    Ok(holding_below(conn, folder_id, None)?
        .into_iter()
        .filter(|one| keys.insert(one.key.clone()))
        .collect())
}

/// Every label the live folders below one hold, of one key or of all, the nearest first.
pub(crate) fn holding_below(
    conn: &Connection,
    folder_id: i64,
    key: Option<&str>,
) -> Result<Vec<KeyBelow>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE below(id, title, depth) AS (
             SELECT id, title, 1 FROM folder WHERE parent_id = ?1 AND deleted_at IS NULL
           UNION ALL
             SELECT f.id, f.title, b.depth + 1 FROM folder f JOIN below b ON f.parent_id = b.id
              WHERE f.deleted_at IS NULL
         )
         SELECT t.key, b.id, b.title FROM below b
           JOIN folder_tag ft ON ft.folder_id = b.id
           JOIN tag t ON t.id = ft.tag_id
          WHERE t.key IS NOT NULL AND (?2 IS NULL OR t.key = ?2)
          ORDER BY b.depth, b.title COLLATE NOCASE, b.id",
    )?;
    let rows = stmt
        .query_map(params![folder_id, key], |r| {
            Ok(KeyBelow {
                key: r.get(0)?,
                folder: Crumb {
                    id: r.get(1)?,
                    title: r.get(2)?,
                },
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// A label's key or a value of one the library already has, with how many folders carry it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LabelOffer {
    pub text: String,
    pub folders: i64,
}

/// The keys labels already use that begin with what was typed, the most used first.
pub fn label_key_offers(conn: &Connection, typed: &str) -> Result<Vec<LabelOffer>> {
    let like = format!("{}%", search::escape_like(&fold(typed.trim())));
    label_offers(
        conn,
        "SELECT t.key, COUNT(DISTINCT ft.folder_id) AS folders
           FROM tag t JOIN folder_tag ft ON ft.tag_id = t.id
          WHERE t.key LIKE ?1 ESCAPE '\\'
          GROUP BY t.key ORDER BY folders DESC, t.key LIMIT ?2",
        params![like, OFFERS],
    )
}

/// The values one key already has elsewhere that begin with what was typed.
pub fn label_value_offers(conn: &Connection, key: &str, typed: &str) -> Result<Vec<LabelOffer>> {
    let like = format!("{}%", search::escape_like(&fold(typed.trim())));
    label_offers(
        conn,
        "SELECT t.value, COUNT(DISTINCT ft.folder_id) AS folders
           FROM tag t JOIN folder_tag ft ON ft.tag_id = t.id
          WHERE t.key = ?1 AND t.value LIKE ?2 ESCAPE '\\'
          GROUP BY t.id ORDER BY folders DESC, t.value LIMIT ?3",
        params![fold(key.trim()), like, OFFERS],
    )
}

fn label_offers(
    conn: &Connection,
    sql: &str,
    params: impl rusqlite::Params,
) -> Result<Vec<LabelOffer>> {
    let mut stmt = conn.prepare(sql)?;
    Ok(stmt
        .query_map(params, |r| {
            Ok(LabelOffer {
                text: r.get(0)?,
                folders: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?)
}

pub fn add_folder_tag(conn: &Connection, folder_id: i64, value: &str) -> Result<()> {
    let tag_id = get_or_create_tag(conn, None, value)?;
    conn.execute(
        "INSERT OR IGNORE INTO folder_tag (folder_id, tag_id, source) VALUES (?1, ?2, 'manual')",
        params![folder_id, tag_id],
    )?;
    search::index_folder(conn, folder_id)?;
    rebuild_subtree(conn, folder_id)
}

/// Takes a tag or a label off a folder. Its name is not one it can lose: only a rename changes it.
pub fn remove_folder_tag(conn: &Connection, folder_id: i64, tag_id: i64) -> Result<()> {
    conn.execute(
        "DELETE FROM folder_tag WHERE folder_id = ?1 AND tag_id = ?2 AND source <> 'title'",
        params![folder_id, tag_id],
    )?;
    search::index_folder(conn, folder_id)?;
    rebuild_subtree(conn, folder_id)
}

/// The most offers a field lists under itself, before the row that adds what was typed.
pub const OFFERS: i64 = 7;

/// A tag the library already has, offered while one is typed, with how many files carry it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TagOffer {
    pub value: String,
    pub files: i64,
}

/// The tags whose value begins with what was typed, the most carried first. A term nothing
/// carries any more, on no folder and no file, is not offered.
pub fn tag_offers(conn: &Connection, typed: &str) -> Result<Vec<TagOffer>> {
    let like = format!("{}%", search::escape_like(&fold(typed.trim())));
    let mut stmt = conn.prepare(
        "SELECT t.value,
                (SELECT COUNT(*) FROM item_effective_tag e JOIN item i ON i.id = e.item_id
                  WHERE e.tag_id = t.id AND i.deleted_at IS NULL) AS files
           FROM tag t
          WHERE t.key IS NULL AND t.value LIKE ?1 ESCAPE '\\'
            AND (EXISTS (SELECT 1 FROM folder_tag ft WHERE ft.tag_id = t.id)
                 OR EXISTS (SELECT 1 FROM item_tag it WHERE it.tag_id = t.id))
          ORDER BY files DESC, t.value
          LIMIT ?2",
    )?;
    Ok(stmt
        .query_map(params![like, OFFERS], |r| {
            Ok(TagOffer {
                value: r.get(0)?,
                files: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?)
}

/// An item takes tags, never labels — a label describes a folder, and an item
/// inherits it from one. The signature is where that rule is kept.
pub fn add_item_tag(conn: &Connection, item_id: i64, value: &str) -> Result<()> {
    let tag_id = get_or_create_tag(conn, None, value)?;
    conn.execute(
        "INSERT OR IGNORE INTO item_tag (item_id, tag_id, added_at) VALUES (?1, ?2, ?3)",
        params![item_id, tag_id, now()],
    )?;
    rebuild_item(conn, item_id)
}

pub fn remove_item_tag(conn: &Connection, item_id: i64, tag_id: i64) -> Result<()> {
    conn.execute(
        "DELETE FROM item_tag WHERE item_id = ?1 AND tag_id = ?2",
        params![item_id, tag_id],
    )?;
    rebuild_item(conn, item_id)
}

/// Every tag on the folder and its ancestors, as `(tag_id, the folder it came
/// from)`, nearest first. A label whose key a nearer folder holds is left out:
/// the nearest value of a key is the one that reaches below. DECISIONS.md "A folder's details".
pub fn ancestor_tags(conn: &Connection, folder_id: i64) -> Result<Vec<(i64, i64)>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE ancestry(id, depth) AS (
             SELECT ?1, 0
           UNION ALL
             SELECT f.parent_id, a.depth + 1
               FROM folder f JOIN ancestry a ON f.id = a.id
              WHERE f.parent_id IS NOT NULL
         )
         SELECT ft.tag_id, ft.folder_id, t.key
           FROM folder_tag ft
           JOIN ancestry a ON a.id = ft.folder_id
           JOIN tag t ON t.id = ft.tag_id
          ORDER BY a.depth",
    )?;
    let rows = stmt
        .query_map(params![folder_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get::<_, Option<String>>(2)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut keys = HashSet::new();
    Ok(rows
        .into_iter()
        .filter(|(_, _, key)| key.as_ref().is_none_or(|key| keys.insert(key.clone())))
        .map(|(tag_id, origin, _)| (tag_id, origin))
        .collect())
}

/// Recomputes what one item carries: its ancestry's tags, then its own.
pub fn rebuild_item(conn: &Connection, item_id: i64) -> Result<()> {
    let folder_id: i64 = conn.query_row(
        "SELECT folder_id FROM item WHERE id = ?1",
        params![item_id],
        |r| r.get(0),
    )?;

    conn.execute(
        "DELETE FROM item_effective_tag WHERE item_id = ?1",
        params![item_id],
    )?;
    for (tag_id, origin_id) in ancestor_tags(conn, folder_id)? {
        conn.execute(
            "INSERT OR IGNORE INTO item_effective_tag (item_id, tag_id, origin_id)
             VALUES (?1, ?2, ?3)",
            params![item_id, tag_id, origin_id],
        )?;
    }
    conn.execute(
        "INSERT OR IGNORE INTO item_effective_tag (item_id, tag_id, origin_id)
           SELECT ?1, tag_id, NULL FROM item_tag WHERE item_id = ?1",
        params![item_id],
    )?;
    search::index_item(conn, item_id)
}

/// Recomputes every live item at or below a folder — what a folder's tags changing means for the
/// items under it — as `rebuild_item` resolves one, in one pass for the whole subtree: each
/// folder's ancestry once, then only the rows that differ from it are taken away or added.
pub fn rebuild_subtree(conn: &Connection, folder_id: i64) -> Result<()> {
    atomically(conn, || {
        let ids: Vec<i64> = {
            let mut stmt = conn.prepare(
                "WITH RECURSIVE subtree(id) AS (
                     SELECT ?1
                   UNION ALL
                     SELECT f.id FROM folder f JOIN subtree s ON f.parent_id = s.id
                 )
                 SELECT i.id FROM item i JOIN subtree s ON i.folder_id = s.id
                  WHERE i.deleted_at IS NULL",
            )?;
            stmt.query_map(params![folder_id], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?
        };
        if ids.is_empty() {
            return Ok(());
        }
        let items = serde_json::to_string(&ids)?;
        conn.execute_batch(
            "CREATE TEMP TABLE IF NOT EXISTS subtree_reach (
               folder_id INTEGER NOT NULL,
               tag_id    INTEGER NOT NULL,
               origin_id INTEGER NOT NULL,
               PRIMARY KEY (folder_id, tag_id)
             ) WITHOUT ROWID;
             DELETE FROM temp.subtree_reach;",
        )?;
        conn.execute(
            "WITH RECURSIVE
               subtree(id) AS (
                   SELECT ?1
                 UNION ALL
                   SELECT f.id FROM folder f JOIN subtree s ON f.parent_id = s.id
               ),
               up(folder_id, id, depth) AS (
                   SELECT id, id, 0 FROM subtree
                 UNION ALL
                   SELECT up.folder_id, f.parent_id, up.depth + 1
                     FROM up JOIN folder f ON f.id = up.id
                    WHERE f.parent_id IS NOT NULL
               ),
               held AS (
                   SELECT up.folder_id, ft.tag_id, ft.folder_id AS origin_id,
                          ROW_NUMBER() OVER (
                              PARTITION BY up.folder_id,
                                           CASE WHEN t.key IS NULL THEN 't' || t.id
                                                ELSE 'k' || t.key END
                              ORDER BY up.depth, ft.rowid) AS n
                     FROM up JOIN folder_tag ft ON ft.folder_id = up.id
                     JOIN tag t ON t.id = ft.tag_id
               )
             INSERT INTO temp.subtree_reach (folder_id, tag_id, origin_id)
             SELECT folder_id, tag_id, origin_id FROM held WHERE n = 1",
            params![folder_id],
        )?;
        conn.execute(
            "DELETE FROM item_effective_tag WHERE rowid IN (
               SELECT e.rowid FROM json_each(?1) j
                 CROSS JOIN item i ON i.id = j.value
                 CROSS JOIN item_effective_tag e ON e.item_id = i.id
                 LEFT JOIN temp.subtree_reach r ON r.folder_id = i.folder_id AND r.tag_id = e.tag_id
                WHERE CASE WHEN r.tag_id IS NULL
                           THEN e.origin_id IS NOT NULL
                                OR NOT EXISTS (SELECT 1 FROM item_tag it
                                                WHERE it.item_id = e.item_id
                                                  AND it.tag_id = e.tag_id)
                           ELSE e.origin_id IS NOT r.origin_id END)",
            params![items],
        )?;
        conn.execute(
            "INSERT INTO item_effective_tag (item_id, tag_id, origin_id)
             SELECT i.id, r.tag_id, r.origin_id
               FROM temp.subtree_reach r CROSS JOIN item i ON i.folder_id = r.folder_id
              WHERE i.deleted_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM item_effective_tag e
                                 WHERE e.item_id = i.id AND e.tag_id = r.tag_id)",
            [],
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO item_effective_tag (item_id, tag_id, origin_id)
             SELECT item_id, tag_id, NULL FROM item_tag
              WHERE item_id IN (SELECT value FROM json_each(?1))",
            params![items],
        )?;
        conn.execute("DELETE FROM temp.subtree_reach", [])?;
        search::index_items(conn, &ids)
    })
}

/// A tag or a label something carries: its own, or one a folder above it holds, which says whose.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EffectiveTag {
    pub tag_id: i64,
    pub key: Option<String>,
    pub value: String,
    /// The folder above that carries it, or `None` when it is its own.
    pub from: Option<Crumb>,
    /// A folder's name, which only renaming that folder changes.
    pub name: bool,
}

/// What an item carries and where each part came from: its own in the order they were added, then
/// each folder's from the source down, that folder's name first. DECISIONS.md "A folder's details".
pub fn item_effective_tags(conn: &Connection, item_id: i64) -> Result<Vec<EffectiveTag>> {
    let mut own = conn.prepare(
        "SELECT t.id, t.key, t.value FROM item_effective_tag e
           JOIN tag t ON t.id = e.tag_id
           JOIN item_tag it ON it.item_id = e.item_id AND it.tag_id = e.tag_id
          WHERE e.item_id = ?1 AND e.origin_id IS NULL
          ORDER BY it.added_at, it.rowid",
    )?;
    let mut carried = own
        .query_map(params![item_id], |r| {
            Ok(EffectiveTag {
                tag_id: r.get(0)?,
                key: r.get(1)?,
                value: r.get(2)?,
                from: None,
                name: false,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let folder_id: Option<i64> = conn
        .query_row(
            "SELECT folder_id FROM item WHERE id = ?1",
            params![item_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(folder_id) = folder_id else {
        return Ok(carried);
    };
    let mut held = conn.prepare(
        "SELECT t.id, t.key, t.value, ft.source = 'title' FROM item_effective_tag e
           JOIN tag t ON t.id = e.tag_id
           JOIN folder_tag ft ON ft.folder_id = e.origin_id AND ft.tag_id = e.tag_id
          WHERE e.item_id = ?1 AND e.origin_id = ?2
          ORDER BY ft.source = 'title' DESC, ft.rowid",
    )?;
    for crumb in folders::ancestry(conn, folder_id)? {
        let level = held
            .query_map(params![item_id, crumb.id], |r| {
                Ok(EffectiveTag {
                    tag_id: r.get(0)?,
                    key: r.get(1)?,
                    value: r.get(2)?,
                    from: Some(crumb.clone()),
                    name: r.get(3)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        carried.extend(level);
    }
    Ok(carried)
}

/// One tag or label across a set of files: on how many of them, and whether it is a folder's name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Covered {
    pub tag_id: i64,
    pub key: Option<String>,
    pub value: String,
    pub name: bool,
    pub files: i64,
}

/// What one folder gives some of a set, and how many of the set are below it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderCovers {
    pub folder: Crumb,
    pub under: i64,
    /// Its name first, then its tags, then its labels, each in the order the folder took them.
    pub tags: Vec<Covered>,
}

/// What a set of files carries: the files found, the tags they hold themselves, the most carried
/// first, then each folder's, in path order from the source down. Artboards › Tagging a set.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Coverage {
    pub files: i64,
    pub own: Vec<Covered>,
    pub folders: Vec<FolderCovers>,
}

/// One grouped read of `item_effective_tag` for the whole set, however many files are in it.
pub fn selection_tag_coverage(conn: &Connection, item_ids: &[i64]) -> Result<Coverage> {
    let ids = serde_json::to_string(item_ids)?;
    let files: i64 = conn.query_row(
        "SELECT COUNT(*) FROM item WHERE id IN (SELECT value FROM json_each(?1))",
        params![ids],
        |r| r.get(0),
    )?;
    let mut stmt = conn.prepare(
        "SELECT e.tag_id, t.key, t.value, e.origin_id, COALESCE(MAX(ft.source = 'title'), 0),
                MIN(ft.rowid), COUNT(*)
           FROM item_effective_tag e
           JOIN tag t ON t.id = e.tag_id
           LEFT JOIN folder_tag ft ON ft.folder_id = e.origin_id AND ft.tag_id = e.tag_id
          WHERE e.item_id IN (SELECT value FROM json_each(?1))
          GROUP BY e.tag_id, e.origin_id",
    )?;
    let rows = stmt
        .query_map(params![ids], |r| {
            Ok((
                Covered {
                    tag_id: r.get(0)?,
                    key: r.get(1)?,
                    value: r.get(2)?,
                    name: r.get(4)?,
                    files: r.get(6)?,
                },
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, Option<i64>>(5)?.unwrap_or(0),
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut own = Vec::new();
    let mut given: HashMap<i64, Vec<(Covered, i64)>> = HashMap::new();
    for (covered, origin, held_at) in rows {
        match origin {
            None => own.push(covered),
            Some(folder) => given.entry(folder).or_default().push((covered, held_at)),
        }
    }
    own.sort_by(|a, b| b.files.cmp(&a.files).then_with(|| a.value.cmp(&b.value)));

    let under = under_counts(conn, &ids)?;
    let mut folders = Vec::new();
    for (folder_id, mut tags) in given {
        tags.sort_by_key(|(tag, held_at)| (!tag.name, tag.key.is_some(), *held_at));
        let path = folders::ancestry(conn, folder_id)?;
        let Some(folder) = path.last().cloned() else {
            continue;
        };
        let titles: Vec<String> = path
            .iter()
            .map(|crumb| crumb.title.to_lowercase())
            .collect();
        folders.push((
            titles,
            FolderCovers {
                folder,
                under: under.get(&folder_id).copied().unwrap_or(0),
                tags: tags.into_iter().map(|(tag, _)| tag).collect(),
            },
        ));
    }
    folders.sort_by(|(a, one), (b, two)| a.cmp(b).then(one.folder.id.cmp(&two.folder.id)));
    Ok(Coverage {
        files,
        own,
        folders: folders.into_iter().map(|(_, covers)| covers).collect(),
    })
}

/// How many of the set lie at or below each folder above any of them.
fn under_counts(conn: &Connection, ids: &str) -> Result<HashMap<i64, i64>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE
           start(folder_id, n) AS (
             SELECT folder_id, COUNT(*) FROM item
              WHERE id IN (SELECT value FROM json_each(?1)) GROUP BY folder_id
           ),
           up(folder_id, n) AS (
             SELECT folder_id, n FROM start
           UNION ALL
             SELECT f.parent_id, up.n FROM up JOIN folder f ON f.id = up.folder_id
              WHERE f.parent_id IS NOT NULL
           )
         SELECT folder_id, SUM(n) FROM up GROUP BY folder_id",
    )?;
    Ok(stmt
        .query_map(params![ids], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?)
}

/// Gives a tag to every file in the set that does not carry it yet, its own or from a folder, and
/// journals exactly those as one batch. Returns how many took it. DECISIONS.md "Undo".
pub fn add_items_tag(
    conn: &Connection,
    item_ids: &[i64],
    value: &str,
    batch_id: &str,
) -> Result<usize> {
    if fold(value).is_empty() {
        return Err(AppError::invalid("a tag needs a word"));
    }
    let tag_id = get_or_create_tag(conn, None, value)?;
    let ids = serde_json::to_string(item_ids)?;
    let lacking: Vec<i64> = {
        let mut stmt = conn.prepare(
            "SELECT i.id FROM item i
              WHERE i.id IN (SELECT value FROM json_each(?1))
                AND NOT EXISTS (SELECT 1 FROM item_effective_tag e
                                 WHERE e.item_id = i.id AND e.tag_id = ?2)
              ORDER BY i.id",
        )?;
        stmt.query_map(params![ids, tag_id], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?
    };
    if lacking.is_empty() {
        return Ok(0);
    }
    let at = now();
    let given: Vec<(i64, i64)> = lacking.iter().map(|&item_id| (item_id, at)).collect();
    give(conn, tag_id, &given)?;
    journal::record_items_tag(
        conn,
        batch_id,
        &ItemsTagged {
            tag_id,
            value: value_of(conn, tag_id)?,
            item_ids: lacking.clone(),
        },
    )?;
    Ok(lacking.len())
}

/// Takes a tag off every file in the set that holds it as its own, never one it inherits, and
/// journals exactly those, with when each had it, as one batch. Returns how many lost it.
pub fn remove_items_tag(
    conn: &Connection,
    item_ids: &[i64],
    tag_id: i64,
    batch_id: &str,
) -> Result<usize> {
    let ids = serde_json::to_string(item_ids)?;
    let items: Vec<Untagged> = {
        let mut stmt = conn.prepare(
            "SELECT it.item_id, it.added_at FROM item_tag it
               JOIN item_effective_tag e ON e.item_id = it.item_id AND e.tag_id = it.tag_id
              WHERE it.tag_id = ?2 AND e.origin_id IS NULL
                AND it.item_id IN (SELECT value FROM json_each(?1))
              ORDER BY it.item_id",
        )?;
        stmt.query_map(params![ids, tag_id], |r| {
            Ok(Untagged {
                item_id: r.get(0)?,
                added_at: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?
    };
    if items.is_empty() {
        return Ok(0);
    }
    let taken: Vec<i64> = items.iter().map(|one| one.item_id).collect();
    untag_items(conn, tag_id, &taken)?;
    journal::record_items_untag(
        conn,
        batch_id,
        &ItemsUntagged {
            tag_id,
            value: value_of(conn, tag_id)?,
            items,
        },
    )?;
    Ok(taken.len())
}

fn value_of(conn: &Connection, tag_id: i64) -> Result<String> {
    Ok(conn.query_row(
        "SELECT value FROM tag WHERE id = ?1",
        params![tag_id],
        |r| r.get(0),
    )?)
}

/// Takes a tag the files hold themselves off them, leaving whatever a folder gives them. Writes
/// no journal row: it is what undoing a bulk add applies.
pub fn untag_items(conn: &Connection, tag_id: i64, item_ids: &[i64]) -> Result<()> {
    let ids = serde_json::to_string(item_ids)?;
    atomically(conn, || {
        conn.execute(
            "DELETE FROM item_tag
              WHERE tag_id = ?2 AND item_id IN (SELECT value FROM json_each(?1))",
            params![ids, tag_id],
        )?;
        conn.execute(
            "DELETE FROM item_effective_tag
              WHERE tag_id = ?2 AND origin_id IS NULL
                AND item_id IN (SELECT value FROM json_each(?1))",
            params![ids, tag_id],
        )?;
        search::index_items(conn, item_ids)
    })
}

/// Gives a tag back to exactly the files a bulk remove took it off, each with when it first had
/// it. Writes no journal row: it is what undoing that remove applies.
pub fn retag_items(conn: &Connection, untagged: &ItemsUntagged) -> Result<()> {
    let still: Option<i64> = conn
        .query_row(
            "SELECT id FROM tag WHERE id = ?1 AND key IS NULL",
            params![untagged.tag_id],
            |r| r.get(0),
        )
        .optional()?;
    let tag_id = match still {
        Some(id) => id,
        None => get_or_create_tag(conn, None, &untagged.value)?,
    };
    let items: Vec<(i64, i64)> = untagged
        .items
        .iter()
        .map(|one| (one.item_id, one.added_at))
        .collect();
    atomically(conn, || give(conn, tag_id, &items))
}

/// Gives each file the tag as its own; where a folder already gives it, the folder's stays the
/// one it carries, as `rebuild_item` resolves it.
fn give(conn: &Connection, tag_id: i64, items: &[(i64, i64)]) -> Result<()> {
    let pairs = serde_json::to_string(items)?;
    conn.execute(
        "INSERT OR IGNORE INTO item_tag (item_id, tag_id, added_at)
         SELECT i.id, ?2, j.value ->> 1 FROM json_each(?1) j JOIN item i ON i.id = j.value ->> 0",
        params![pairs, tag_id],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO item_effective_tag (item_id, tag_id, origin_id)
         SELECT i.id, ?2, NULL FROM json_each(?1) j JOIN item i ON i.id = j.value ->> 0",
        params![pairs, tag_id],
    )?;
    let ids: Vec<i64> = items.iter().map(|(item_id, _)| *item_id).collect();
    search::index_items(conn, &ids)
}

/// Runs `work` whole or not at all, inside a transaction already open or on its own.
pub(crate) fn atomically(conn: &Connection, work: impl FnOnce() -> Result<()>) -> Result<()> {
    if conn.is_autocommit() {
        return in_transaction(conn, |_| work());
    }
    conn.execute_batch("SAVEPOINT tags")?;
    match work() {
        Ok(()) => Ok(conn.execute_batch("RELEASE tags")?),
        Err(err) => {
            conn.execute_batch("ROLLBACK TO tags; RELEASE tags")?;
            Err(err)
        }
    }
}

/// Folds every stored term again with `db::fold`, merges terms that then read the same into the
/// oldest, and rebuilds whatever carried one. A data migration. SCHEMA.md "Migrations".
pub fn refold(conn: &Connection) -> Result<()> {
    let terms: Vec<(i64, Option<String>, String)> = {
        let mut stmt = conn.prepare("SELECT id, key, value FROM tag ORDER BY id")?;
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?
    };
    let mut kept: HashMap<(Option<String>, String), i64> = HashMap::new();
    let mut refolded = Vec::new();
    let mut touched = BTreeSet::new();
    for (id, key, value) in terms {
        let folded = (key.as_deref().map(fold), fold(&value));
        if let Some(&into) = kept.get(&folded) {
            merge_term(conn, id, into)?;
            touched.insert(into);
        } else {
            if folded != (key, value) {
                refolded.push((id, folded.clone()));
                touched.insert(id);
            }
            kept.insert(folded, id);
        }
    }
    for (id, (key, value)) in refolded {
        conn.execute(
            "UPDATE tag SET key = ?1, value = ?2 WHERE id = ?3",
            params![key, value, id],
        )?;
    }

    let mut folders = BTreeSet::new();
    let mut items = BTreeSet::new();
    for tag_id in touched {
        folders.extend(ids(
            conn,
            "SELECT folder_id FROM folder_tag WHERE tag_id = ?1",
            tag_id,
        )?);
        items.extend(ids(
            conn,
            "SELECT item_id FROM item_effective_tag WHERE tag_id = ?1
             UNION SELECT item_id FROM item_tag WHERE tag_id = ?1",
            tag_id,
        )?);
    }
    conn.execute(
        "DELETE FROM folder_tag WHERE rowid IN (
           SELECT ft.rowid FROM folder_tag ft JOIN tag t ON t.id = ft.tag_id
            WHERE t.key IS NOT NULL AND EXISTS (
              SELECT 1 FROM folder_tag held JOIN tag h ON h.id = held.tag_id
               WHERE held.folder_id = ft.folder_id AND h.key = t.key AND held.rowid < ft.rowid))",
        [],
    )?;
    for folder_id in folders {
        search::index_folder(conn, folder_id)?;
    }
    for item_id in items {
        rebuild_item(conn, item_id)?;
    }
    Ok(())
}

/// Moves everything that carries one term onto another, then drops the first. A folder's name
/// stays its name whichever of the two it was.
pub(crate) fn merge_term(conn: &Connection, from: i64, into: i64) -> Result<()> {
    conn.execute(
        "UPDATE folder_tag SET source = 'title'
          WHERE tag_id = ?2 AND folder_id IN
                (SELECT folder_id FROM folder_tag WHERE tag_id = ?1 AND source = 'title')",
        params![from, into],
    )?;
    for table in ["folder_tag", "item_tag", "item_effective_tag"] {
        conn.execute(
            &format!("UPDATE OR IGNORE {table} SET tag_id = ?2 WHERE tag_id = ?1"),
            params![from, into],
        )?;
        conn.execute(
            &format!("DELETE FROM {table} WHERE tag_id = ?1"),
            params![from],
        )?;
    }
    conn.execute("DELETE FROM tag WHERE id = ?1", params![from])?;
    Ok(())
}

fn ids(conn: &Connection, sql: &str, tag_id: i64) -> Result<Vec<i64>> {
    let mut stmt = conn.prepare(sql)?;
    Ok(stmt
        .query_map(params![tag_id], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?)
}

#[cfg(test)]
mod tests;
