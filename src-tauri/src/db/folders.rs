//! Folders. A folder's path is never stored — it is derived from ancestry, so
//! renaming a directory costs one row. DECISIONS.md "Places, not queries".

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;

use crate::db::{now, tags};
use crate::error::{AppError, Result};

/// A folder's source, and the titles from that source's root down to it.
/// **The root folder contributes no title** — it is the source's `root` path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderLocation {
    pub source_id: i64,
    pub titles: Vec<String>,
}

pub fn location(conn: &Connection, folder_id: i64) -> Result<FolderLocation> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE ancestry(id, title, parent_id, source_id, depth) AS (
             SELECT id, title, parent_id, source_id, 0 FROM folder WHERE id = ?1
           UNION ALL
             SELECT f.id, f.title, f.parent_id, f.source_id, a.depth + 1
               FROM folder f JOIN ancestry a ON f.id = a.parent_id
         )
         SELECT title, source_id, parent_id FROM ancestry ORDER BY depth DESC",
    )?;
    let rows: Vec<(String, Option<i64>, Option<i64>)> = stmt
        .query_map(params![folder_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<rusqlite::Result<_>>()?;

    let titles = rows
        .iter()
        .filter(|(_, _, parent_id)| parent_id.is_some())
        .map(|(title, ..)| title.clone())
        .collect();
    let source_id = rows
        .iter()
        .find_map(|(_, source_id, _)| *source_id)
        .ok_or_else(|| {
            AppError::invalid(format!("folder {folder_id} has no source in its ancestry"))
        })?;
    Ok(FolderLocation { source_id, titles })
}

/// A folder on the way down from a source's own folder, as the breadcrumb takes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Crumb {
    pub id: i64,
    pub title: String,
}

/// Every folder from the source's own down to this one. The source's own goes by the source's
/// title, as navigation shows it.
pub fn ancestry(conn: &Connection, folder_id: i64) -> Result<Vec<Crumb>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE ancestry(id, title, parent_id, source_id, depth) AS (
             SELECT id, title, parent_id, source_id, 0 FROM folder WHERE id = ?1
           UNION ALL
             SELECT f.id, f.title, f.parent_id, f.source_id, a.depth + 1
               FROM folder f JOIN ancestry a ON f.id = a.parent_id
         )
         SELECT a.id, COALESCE(s.title, a.title)
           FROM ancestry a LEFT JOIN source s ON a.parent_id IS NULL AND s.id = a.source_id
          ORDER BY a.depth DESC",
    )?;
    let crumbs = stmt
        .query_map(params![folder_id], |r| {
            Ok(Crumb {
                id: r.get(0)?,
                title: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(crumbs)
}

pub fn source_root_folder(conn: &Connection, source_id: i64) -> Result<i64> {
    own_folder(conn, source_id)?
        .ok_or_else(|| AppError::invalid(format!("source {source_id} has no folder of its own")))
}

pub(crate) fn own_folder(conn: &Connection, source_id: i64) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM folder WHERE source_id = ?1 AND parent_id IS NULL AND deleted_at IS NULL",
            params![source_id],
            |r| r.get(0),
        )
        .optional()?)
}

pub fn title(conn: &Connection, id: i64) -> Result<Option<String>> {
    Ok(conn
        .query_row("SELECT title FROM folder WHERE id = ?1", params![id], |r| {
            r.get(0)
        })
        .optional()?)
}

/// The live child with this title, compared exactly as `idx_folder_sibling` compares.
pub fn child_id(conn: &Connection, parent_id: i64, title: &str) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM folder
              WHERE parent_id = ?1 AND title = ?2 COLLATE NAME_FOLD AND deleted_at IS NULL",
            params![parent_id, title],
            |r| r.get(0),
        )
        .optional()?)
}

/// The folder itself while it is live; once it has gone, a live folder at the same place, found
/// title by title from its source's own folder, as one made again under the same name is.
pub fn live_at(conn: &Connection, folder_id: i64) -> Result<Option<i64>> {
    Ok(live_at_each(conn, &[folder_id])?.remove(&folder_id))
}

/// [`live_at`] for many folders in one statement, each to the live folder found; one with none is
/// left out.
pub fn live_at_each(conn: &Connection, folder_ids: &[i64]) -> Result<HashMap<i64, i64>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE
           up(start, titles, parent_id, source_id) AS (
               SELECT id, CASE WHEN parent_id IS NULL THEN json_array() ELSE json_array(title) END,
                      parent_id, source_id
                 FROM folder
                WHERE id IN (SELECT value FROM json_each(?1)) AND deleted_at IS NOT NULL
             UNION ALL
               SELECT u.start,
                      CASE WHEN f.parent_id IS NULL THEN u.titles
                           ELSE json_insert(u.titles, '$[#]', f.title) END,
                      f.parent_id, f.source_id
                 FROM folder f JOIN up u ON f.id = u.parent_id
           ),
           down(start, titles, at, here) AS (
               SELECT u.start, u.titles, json_array_length(u.titles) - 1, r.id
                 FROM up u JOIN folder r
                   ON r.source_id = u.source_id AND r.parent_id IS NULL AND r.deleted_at IS NULL
                WHERE u.parent_id IS NULL
             UNION ALL
               SELECT d.start, d.titles, d.at - 1, c.id
                 FROM down d JOIN folder c
                   ON c.parent_id = d.here
                  AND c.title = json_extract(d.titles, '$[' || d.at || ']') COLLATE NAME_FOLD
                  AND c.deleted_at IS NULL
                WHERE d.at >= 0
           )
         SELECT id, id FROM folder
          WHERE id IN (SELECT value FROM json_each(?1)) AND deleted_at IS NULL
         UNION ALL
         SELECT start, here FROM down WHERE at < 0",
    )?;
    let found = stmt
        .query_map(params![serde_json::to_string(folder_ids)?], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(found)
}

/// A folder as the navigation lists it. Counts are of live contents: its own, then everything at
/// or below it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderNode {
    pub id: i64,
    pub title: String,
    pub child_count: i64,
    pub item_count: i64,
    pub all_count: i64,
    pub favorite: bool,
}

pub fn children(conn: &Connection, parent_id: i64) -> Result<Vec<FolderNode>> {
    let all = branch_counts(conn, parent_id)?;
    let mut stmt = conn.prepare(
        "SELECT f.id, f.title,
                (SELECT COUNT(*) FROM folder c WHERE c.parent_id = f.id AND c.deleted_at IS NULL),
                (SELECT COUNT(*) FROM item i WHERE i.folder_id = f.id AND i.deleted_at IS NULL),
                f.favorite
           FROM folder f
          WHERE f.parent_id = ?1 AND f.deleted_at IS NULL
          ORDER BY f.title COLLATE NOCASE",
    )?;
    let rows = stmt
        .query_map(params![parent_id], |r| {
            let id = r.get(0)?;
            Ok(FolderNode {
                id,
                title: r.get(1)?,
                child_count: r.get(2)?,
                item_count: r.get(3)?,
                all_count: all.get(&id).copied().unwrap_or(0),
                favorite: r.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}

/// Each live child of a folder, and the live files at or below it, in one walk.
fn branch_counts(conn: &Connection, parent_id: i64) -> Result<HashMap<i64, i64>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE below(top, id) AS (
             SELECT id, id FROM folder WHERE parent_id = ?1 AND deleted_at IS NULL
           UNION ALL
             SELECT b.top, f.id FROM folder f JOIN below b ON f.parent_id = b.id
              WHERE f.deleted_at IS NULL
         )
         SELECT b.top, COUNT(i.id) FROM below b
           LEFT JOIN item i ON i.folder_id = b.id AND i.deleted_at IS NULL
          GROUP BY b.top",
    )?;
    let counts = stmt
        .query_map(params![parent_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(counts)
}

/// The live files directly in one folder.
pub fn own_count(conn: &Connection, folder_id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM item WHERE folder_id = ?1 AND deleted_at IS NULL",
        params![folder_id],
        |r| r.get(0),
    )?)
}

/// The live folders directly in one folder.
pub fn child_count(conn: &Connection, folder_id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM folder WHERE parent_id = ?1 AND deleted_at IS NULL",
        params![folder_id],
        |r| r.get(0),
    )?)
}

/// The live files at or below one folder.
pub fn subtree_count(conn: &Connection, folder_id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "WITH RECURSIVE below(id) AS (
             SELECT ?1
           UNION ALL
             SELECT f.id FROM folder f JOIN below b ON f.parent_id = b.id
              WHERE f.deleted_at IS NULL
         )
         SELECT COUNT(*) FROM item i JOIN below b ON i.folder_id = b.id
          WHERE i.deleted_at IS NULL",
        params![folder_id],
        |r| r.get(0),
    )?)
}

/// What a folder holds, all of one reading: what is straight in it, then every file at or below it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderHolds {
    pub folders: i64,
    pub files: i64,
    pub all_files: i64,
    pub all_bytes: i64,
}

const HOLDS: &str = "WITH RECURSIVE below(id) AS (
         SELECT ?1
       UNION ALL
         SELECT f.id FROM folder f JOIN below b ON f.parent_id = b.id
          WHERE f.deleted_at IS NULL
     )
     SELECT (SELECT COUNT(*) FROM folder WHERE parent_id = ?1 AND deleted_at IS NULL),
            COALESCE(SUM(i.folder_id = ?1), 0), COUNT(*), COALESCE(SUM(i.size_bytes), 0)
       FROM below b CROSS JOIN item i ON i.folder_id = b.id
      WHERE i.deleted_at IS NULL";

/// Read off the index, so a folder whose source is away answers as it was last seen.
pub fn holds(conn: &Connection, folder_id: i64) -> Result<FolderHolds> {
    Ok(conn.query_row(HOLDS, params![folder_id], |r| {
        Ok(FolderHolds {
            folders: r.get(0)?,
            files: r.get(1)?,
            all_files: r.get(2)?,
            all_bytes: r.get(3)?,
        })
    })?)
}

/// Marks a folder a favourite, or not. Nothing on disk changes, so it is not journalled, as a
/// file's favourite is not.
pub fn set_favorite(conn: &Connection, folder_id: i64, favorite: bool) -> Result<()> {
    conn.execute(
        "UPDATE folder SET favorite = ?1 WHERE id = ?2",
        params![favorite, folder_id],
    )?;
    Ok(())
}

pub fn is_favorite(conn: &Connection, folder_id: i64) -> Result<bool> {
    Ok(conn
        .query_row(
            "SELECT favorite FROM folder WHERE id = ?1",
            params![folder_id],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(false))
}

/// A live favourite folder, with the folders and the files directly in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Favourite {
    pub id: i64,
    pub child_count: i64,
    pub item_count: i64,
}

/// Every live favourite folder. A retired one keeps its flag, so undoing its delete brings it back
/// as a favourite.
pub fn favourites(conn: &Connection) -> Result<Vec<Favourite>> {
    let mut stmt = conn.prepare(
        "SELECT f.id,
                (SELECT COUNT(*) FROM folder c WHERE c.parent_id = f.id AND c.deleted_at IS NULL),
                (SELECT COUNT(*) FROM item i WHERE i.folder_id = f.id AND i.deleted_at IS NULL)
           FROM folder f
          WHERE f.favorite = 1 AND f.deleted_at IS NULL",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Favourite {
                id: r.get(0)?,
                child_count: r.get(1)?,
                item_count: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}

/// A live folder anywhere in the library, as a picker lays out the whole tree at once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderEntry {
    pub id: i64,
    /// `None` for a source's own folder.
    pub parent_id: Option<i64>,
    pub source_id: i64,
    /// A source's own folder goes by the source's title, as navigation shows it.
    pub title: String,
    /// Live files directly in it, then at or below it.
    pub item_count: i64,
    pub all_count: i64,
}

/// Every live folder in every source, parents before their children.
pub fn every_live(conn: &Connection) -> Result<Vec<FolderEntry>> {
    let mut own = conn.prepare(
        "SELECT folder_id, COUNT(*) FROM item WHERE deleted_at IS NULL GROUP BY folder_id",
    )?;
    let own: HashMap<i64, i64> = own
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let mut stmt = conn.prepare(
        "WITH RECURSIVE tree(id, parent_id, source_id, title, depth) AS (
             SELECT f.id, f.parent_id, f.source_id, s.title, 0
               FROM folder f JOIN source s ON s.id = f.source_id
              WHERE f.parent_id IS NULL AND f.deleted_at IS NULL
           UNION ALL
             SELECT f.id, f.parent_id, t.source_id, f.title, t.depth + 1
               FROM folder f JOIN tree t ON f.parent_id = t.id
              WHERE f.deleted_at IS NULL
         )
         SELECT id, parent_id, source_id, title FROM tree ORDER BY depth, title COLLATE NOCASE",
    )?;
    let mut rows: Vec<FolderEntry> = stmt
        .query_map([], |r| {
            let id = r.get(0)?;
            let item_count = own.get(&id).copied().unwrap_or(0);
            Ok(FolderEntry {
                id,
                parent_id: r.get(1)?,
                source_id: r.get(2)?,
                title: r.get(3)?,
                item_count,
                all_count: item_count,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    // Children come after their parents, so walking back up adds each branch into its parent once.
    let at: HashMap<i64, usize> = rows.iter().enumerate().map(|(i, f)| (f.id, i)).collect();
    for i in (0..rows.len()).rev() {
        if let Some(&parent) = rows[i].parent_id.as_ref().and_then(|p| at.get(p)) {
            rows[parent].all_count += rows[i].all_count;
        }
    }
    Ok(rows)
}

/// A source's own folder. Created with the source, so nothing can observe one
/// without the other.
pub fn create_root(conn: &Connection, source_id: i64, title: &str) -> Result<i64> {
    conn.execute(
        "INSERT INTO folder (source_id, title, parent_id, created_at) VALUES (?1, ?2, NULL, ?3)",
        params![source_id, title, now()],
    )?;
    let id = conn.last_insert_rowid();
    tags::sync_title_tag(conn, id, title)?;
    Ok(id)
}

pub fn create(conn: &Connection, parent_id: i64, title: &str) -> Result<i64> {
    if child_id(conn, parent_id, title)?.is_some() {
        return Err(AppError::invalid(format!(
            "a folder named '{title}' already exists here"
        )));
    }
    conn.execute(
        "INSERT INTO folder (title, parent_id, created_at) VALUES (?1, ?2, ?3)",
        params![title, parent_id, now()],
    )?;
    let id = conn.last_insert_rowid();
    tags::sync_title_tag(conn, id, title)?;
    Ok(id)
}

/// The folder a folder sits in; `None` for a source's own folder, or for no such folder.
pub fn parent(conn: &Connection, folder_id: i64) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT parent_id FROM folder WHERE id = ?1",
            params![folder_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten())
}

/// A new title, with the title tag it carries kept in step.
pub fn set_title(conn: &Connection, folder_id: i64, title: &str) -> Result<()> {
    conn.execute(
        "UPDATE folder SET title = ?1 WHERE id = ?2",
        params![title, folder_id],
    )?;
    tags::sync_title_tag(conn, folder_id, title)
}

/// Moves a folder's row under another; its items follow into the new parent's source.
pub fn set_parent(conn: &Connection, folder_id: i64, parent_id: i64) -> Result<()> {
    conn.execute(
        "UPDATE folder SET parent_id = ?1 WHERE id = ?2",
        params![parent_id, folder_id],
    )?;
    let source_id = location(conn, parent_id)?.source_id;
    conn.execute(
        "WITH RECURSIVE subtree(id) AS (
             SELECT ?1
           UNION ALL
             SELECT f.id FROM folder f JOIN subtree s ON f.parent_id = s.id
         )
         UPDATE item SET source_id = ?2 WHERE folder_id IN (SELECT id FROM subtree)",
        params![folder_id, source_id],
    )?;
    Ok(())
}

/// Whether `candidate` is `folder_id` itself or anywhere beneath it.
pub fn is_within(conn: &Connection, candidate: i64, folder_id: i64) -> Result<bool> {
    Ok(conn.query_row(
        "WITH RECURSIVE ancestry(id) AS (
             SELECT ?1
           UNION ALL
             SELECT f.parent_id FROM folder f JOIN ancestry a ON f.id = a.id
              WHERE f.parent_id IS NOT NULL
         )
         SELECT EXISTS(SELECT 1 FROM ancestry WHERE id = ?2)",
        params![candidate, folder_id],
        |r| r.get(0),
    )?)
}

/// Whether anything live, folder or item, sits directly in the folder.
pub fn holds_anything(conn: &Connection, folder_id: i64) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM folder WHERE parent_id = ?1 AND deleted_at IS NULL)
             OR EXISTS(SELECT 1 FROM item WHERE folder_id = ?1 AND deleted_at IS NULL)",
        params![folder_id],
        |r| r.get(0),
    )?)
}

/// Removes a folder's row outright, for a folder the app made and has now unmade.
pub fn forget(conn: &Connection, folder_id: i64) -> Result<()> {
    conn.execute("DELETE FROM folder WHERE id = ?1", params![folder_id])?;
    Ok(())
}

/// Whether the folder is in the index and not retired.
pub fn is_live(conn: &Connection, folder_id: i64) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM folder WHERE id = ?1 AND deleted_at IS NULL)",
        params![folder_id],
        |r| r.get(0),
    )?)
}

/// When a live folder's row was made, which tells it from another given its id since: an id is
/// given again once its row is forgotten. Nothing for a folder not live.
pub fn made(conn: &Connection, folder_id: i64) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT created_at FROM folder WHERE id = ?1 AND deleted_at IS NULL",
            params![folder_id],
            |r| r.get(0),
        )
        .optional()?)
}

/// Each folder in `ids` and every folder beneath it, retired or not.
pub fn at_or_under(conn: &Connection, ids: &[i64]) -> Result<HashSet<i64>> {
    let mut found: HashSet<i64> = ids.iter().copied().collect();
    let mut stmt = conn.prepare(
        "WITH RECURSIVE under(id) AS (
             SELECT ?1
           UNION
             SELECT f.id FROM folder f JOIN under u ON f.parent_id = u.id
         )
         SELECT id FROM under",
    )?;
    for &id in ids {
        for under in stmt.query_map(params![id], |r| r.get(0))? {
            found.insert(under?);
        }
    }
    Ok(found)
}

/// Every live folder below this one, parents before their children.
pub fn descendants(conn: &Connection, folder_id: i64) -> Result<Vec<i64>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE subtree(id, depth) AS (
             SELECT id, 1 FROM folder WHERE parent_id = ?1 AND deleted_at IS NULL
           UNION ALL
             SELECT f.id, s.depth + 1 FROM folder f JOIN subtree s ON f.parent_id = s.id
              WHERE f.deleted_at IS NULL
         )
         SELECT id FROM subtree ORDER BY depth, id",
    )?;
    let ids = stmt
        .query_map(params![folder_id], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(ids)
}

/// Every live folder in a source but its own, parents before their children; none for a source
/// without a live folder of its own, as one removed since a walk read it.
pub fn in_source(conn: &Connection, source_id: i64) -> Result<Vec<i64>> {
    own_folder(conn, source_id)?.map_or(Ok(Vec::new()), |top| descendants(conn, top))
}

/// Soft-deletes a folder and everything beneath it; returns how many folders.
pub fn trash_subtree(conn: &Connection, folder_id: i64) -> Result<i64> {
    retire_subtree_at(conn, folder_id, now())
}

/// Retires a folder and everything live beneath it with one stamp, which is what brings exactly
/// those back again.
pub fn retire_subtree_at(conn: &Connection, folder_id: i64, at: i64) -> Result<i64> {
    let count = conn.execute(
        "WITH RECURSIVE subtree(id) AS (
             SELECT ?1
           UNION ALL
             SELECT f.id FROM folder f JOIN subtree s ON f.parent_id = s.id
         )
         UPDATE folder SET deleted_at = ?2
          WHERE id IN (SELECT id FROM subtree) AND deleted_at IS NULL",
        params![folder_id, at],
    )?;
    Ok(count as i64)
}

/// The folders at or below `folder_id` retired with the stamp `at`, parents before children.
pub fn retired_with(conn: &Connection, folder_id: i64, at: i64) -> Result<Vec<i64>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE subtree(id, depth) AS (
             SELECT ?1, 0
           UNION ALL
             SELECT f.id, s.depth + 1 FROM folder f JOIN subtree s ON f.parent_id = s.id
              WHERE f.deleted_at = ?2
         )
         SELECT s.id FROM subtree s JOIN folder f ON f.id = s.id
          WHERE f.deleted_at = ?2
          ORDER BY s.depth, s.id",
    )?;
    let ids = stmt
        .query_map(params![folder_id, at], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(ids)
}

/// Brings back the folders `retired_with` names.
pub fn restore_retired_with(conn: &Connection, folder_id: i64, at: i64) -> Result<()> {
    for id in retired_with(conn, folder_id, at)? {
        conn.execute(
            "UPDATE folder SET deleted_at = NULL WHERE id = ?1",
            params![id],
        )?;
    }
    Ok(())
}

/// The child with this title retired last, for a place no live folder holds.
pub fn retired_child(conn: &Connection, parent_id: i64, title: &str) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM folder
              WHERE parent_id = ?1 AND title = ?2 COLLATE NAME_FOLD AND deleted_at IS NOT NULL
              ORDER BY deleted_at DESC, id DESC LIMIT 1",
            params![parent_id, title],
            |r| r.get(0),
        )
        .optional()?)
}

/// A folder made already retired, to name where a trashed file came from.
pub fn create_retired(conn: &Connection, parent_id: i64, title: &str, at: i64) -> Result<i64> {
    conn.execute(
        "INSERT INTO folder (title, parent_id, created_at, deleted_at) VALUES (?1, ?2, ?3, ?3)",
        params![title, parent_id, at],
    )?;
    let id = conn.last_insert_rowid();
    tags::sync_title_tag(conn, id, title)?;
    Ok(id)
}

/// The live folders directly inside one.
pub fn live_children(conn: &Connection, folder_id: i64) -> Result<Vec<i64>> {
    let mut stmt = conn
        .prepare("SELECT id FROM folder WHERE parent_id = ?1 AND deleted_at IS NULL ORDER BY id")?;
    let ids = stmt
        .query_map(params![folder_id], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::db::sources::{self, SourceKind};

    fn library() -> (Connection, i64) {
        let mut conn = Connection::open_in_memory().unwrap();
        db::migrate(&mut conn).unwrap();
        let source =
            sources::add(&conn, "D:/library".as_ref(), "Library", SourceKind::Library).unwrap();
        let root = source_root_folder(&conn, source.id).unwrap();
        (conn, root)
    }

    #[test]
    fn a_sources_own_folder_contributes_no_title() {
        let (conn, root) = library();
        assert_eq!(
            location(&conn, root).unwrap(),
            FolderLocation {
                source_id: 1,
                titles: vec![]
            }
        );
    }

    #[test]
    fn every_live_folder_comes_parents_first_and_a_retired_one_not_at_all() {
        let (conn, root) = library();
        let trips = create(&conn, root, "Trips").unwrap();
        let cairo = create(&conn, trips, "Cairo").unwrap();
        let gone = create(&conn, root, "Gone").unwrap();
        retire_subtree_at(&conn, gone, 1).unwrap();

        let every = every_live(&conn).unwrap();
        let seen: Vec<(i64, Option<i64>, &str)> = every
            .iter()
            .map(|folder| (folder.id, folder.parent_id, folder.title.as_str()))
            .collect();
        assert_eq!(
            seen,
            [
                (root, None, "Library"),
                (trips, Some(root), "Trips"),
                (cairo, Some(trips), "Cairo")
            ]
        );
    }

    #[test]
    fn many_folders_each_find_the_live_one_at_their_place() {
        let (conn, root) = library();
        let trips = create(&conn, root, "Trips").unwrap();
        let cairo = create(&conn, trips, "Cairo").unwrap();
        let giza = create(&conn, cairo, "Giza").unwrap();
        let luxor = create(&conn, trips, "Luxor").unwrap();
        retire_subtree_at(&conn, trips, 1).unwrap();
        let trips_again = create(&conn, root, "TRIPS").unwrap();
        let cairo_again = create(&conn, trips_again, "cairo").unwrap();
        let giza_again = create(&conn, cairo_again, "Giza").unwrap();
        let people = create(&conn, root, "People").unwrap();

        let each = live_at_each(&conn, &[trips, cairo, giza, luxor, people, 999]).unwrap();
        assert_eq!(
            each,
            HashMap::from([
                (trips, trips_again),
                (cairo, cairo_again),
                (giza, giza_again),
                (people, people),
            ])
        );
        assert_eq!(live_at(&conn, giza).unwrap(), Some(giza_again));
        assert_eq!(live_at(&conn, luxor).unwrap(), None);
    }

    #[test]
    fn location_reads_the_whole_ancestry_in_order() {
        let (conn, root) = library();
        let people = create(&conn, root, "People").unwrap();
        let ana = create(&conn, people, "Ana").unwrap();

        let location = location(&conn, ana).unwrap();
        assert_eq!(location.source_id, 1);
        assert_eq!(location.titles, ["People", "Ana"]);
    }

    #[test]
    fn one_name_per_spot_whatever_the_case() {
        let (conn, root) = library();
        create(&conn, root, "Beach").unwrap();

        assert!(
            create(&conn, root, "beach").is_err(),
            "the same name in another case"
        );
        assert!(
            create(&conn, root, "Beach").is_err(),
            "the same name exactly"
        );
    }

    #[test]
    fn the_same_name_under_different_parents_is_two_folders() {
        let (conn, root) = library();
        let a = create(&conn, root, "2024").unwrap();
        let b = create(&conn, root, "2025").unwrap();

        let one = create(&conn, a, "Trips").unwrap();
        let two = create(&conn, b, "Trips").unwrap();
        assert_ne!(one, two);
    }

    #[test]
    fn children_come_sorted_whatever_the_case_and_count_only_live_folders() {
        let (conn, root) = library();
        let trips = create(&conn, root, "trips").unwrap();
        create(&conn, root, "Archive").unwrap();
        create(&conn, trips, "Cairo").unwrap();
        let old = create(&conn, trips, "Old").unwrap();
        trash_subtree(&conn, old).unwrap();

        let listed = children(&conn, root).unwrap();
        let titles: Vec<_> = listed.iter().map(|f| f.title.as_str()).collect();
        assert_eq!(titles, ["Archive", "trips"]);
        assert_eq!(listed[1].child_count, 1, "the trashed child is not counted");
    }

    fn file(conn: &Connection, folder_id: i64, name: &str) -> i64 {
        crate::db::items::upsert(
            conn,
            &crate::db::items::NewItem {
                uuid: format!("uuid-{folder_id}-{name}"),
                source_id: 1,
                folder_id,
                disk_name: name.into(),
                ext: "jpg".into(),
                orig_name: name.into(),
                hash: None,
                size_bytes: 1,
                mtime: 0,
                kind: "image".into(),
                width: None,
                height: None,
                duration_ms: None,
                codec: None,
                bitrate: None,
                captured_at: None,
                captured_src: None,
            },
        )
        .unwrap()
    }

    /// Library holds a.jpg; Trips holds two and Cairo one; People holds only Ana, who holds one.
    /// One of Trips' files is in the Trash.
    fn counted() -> (Connection, [i64; 5]) {
        let (conn, root) = library();
        let trips = create(&conn, root, "Trips").unwrap();
        let cairo = create(&conn, trips, "Cairo").unwrap();
        let people = create(&conn, root, "People").unwrap();
        let ana = create(&conn, people, "Ana").unwrap();
        file(&conn, root, "a.jpg");
        file(&conn, trips, "t1.jpg");
        file(&conn, trips, "t2.jpg");
        let gone = file(&conn, trips, "gone.jpg");
        crate::db::items::send_to_trash(&conn, gone).unwrap();
        file(&conn, cairo, "c.jpg");
        file(&conn, ana, "ana.jpg");
        (conn, [root, trips, cairo, people, ana])
    }

    #[test]
    fn a_folder_counts_its_own_files_and_everything_at_or_below_it() {
        let (conn, [root, trips, cairo, people, ana]) = counted();
        let counts: Vec<_> = children(&conn, root)
            .unwrap()
            .into_iter()
            .map(|f| (f.title, f.item_count, f.all_count))
            .collect();
        assert_eq!(
            counts,
            [("People".into(), 0, 1), ("Trips".into(), 2, 3)],
            "a folder of folders counts 0 of its own; the trashed file counts nowhere"
        );
        assert_eq!(own_count(&conn, root).unwrap(), 1);
        assert_eq!(subtree_count(&conn, root).unwrap(), 5);
        assert_eq!(subtree_count(&conn, cairo).unwrap(), 1);

        let every: Vec<_> = every_live(&conn)
            .unwrap()
            .into_iter()
            .map(|f| (f.id, f.item_count, f.all_count))
            .collect();
        assert_eq!(
            every,
            [
                (root, 1, 5),
                (people, 0, 1),
                (trips, 2, 3),
                (ana, 1, 1),
                (cairo, 1, 1)
            ]
        );
    }

    #[test]
    fn a_folder_holds_what_is_straight_in_it_and_everything_below_with_its_size() {
        let (conn, [root, trips, cairo, people, _]) = counted();
        let old = create(&conn, trips, "Old").unwrap();
        file(&conn, old, "old.jpg");
        trash_subtree(&conn, old).unwrap();
        conn.execute("UPDATE item SET size_bytes = id * 10", [])
            .unwrap();
        let sizes = |folder_ids: &[i64]| -> i64 {
            folder_ids
                .iter()
                .map(|id| {
                    conn.query_row(
                        "SELECT SUM(size_bytes) FROM item WHERE folder_id = ?1 AND deleted_at IS NULL",
                        [id],
                        |r| r.get::<_, i64>(0),
                    )
                    .unwrap()
                })
                .sum()
        };

        let read = |id| {
            let held = holds(&conn, id).unwrap();
            (held.folders, held.files, held.all_files, held.all_bytes)
        };
        assert_eq!(
            read(trips),
            (1, 2, 3, sizes(&[trips, cairo])),
            "neither the trashed file nor the trashed folder counts"
        );
        assert_eq!(read(cairo), (0, 1, 1, sizes(&[cairo])));
        assert_eq!(
            read(people).1,
            0,
            "a folder of folders has no files of its own"
        );
        assert_eq!((read(root).0, read(root).2), (2, 5));
        let empty = create(&conn, root, "Empty").unwrap();
        assert_eq!(read(empty), (0, 0, 0, 0));
    }

    #[test]
    fn what_a_folder_holds_is_found_through_the_indexes_and_never_by_a_scan() {
        let (conn, [_, trips, ..]) = counted();
        let plan: Vec<String> = conn
            .prepare(&format!("EXPLAIN QUERY PLAN {HOLDS}"))
            .unwrap()
            .query_map([trips], |r| r.get(3))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert!(
            plan.iter()
                .any(|step| step.contains("idx_item_folder (folder_id=?)")),
            "{plan:?}"
        );
        for step in &plan {
            let scanned = step
                .strip_prefix("SCAN ")
                .and_then(|on| on.split(' ').next());
            assert!(
                !matches!(scanned, Some("f" | "i" | "folder" | "item")),
                "{plan:?}"
            );
        }
    }

    #[test]
    fn a_folder_of_thirty_thousand_files_adds_up_through_every_level() {
        let (conn, root) = library();
        let tx = crate::db::begin(&conn).unwrap();
        let mut at = Vec::new();
        let mut parent = root;
        for depth in 0..6 {
            parent = create(&tx, parent, &format!("level {depth}")).unwrap();
            at.push(parent);
        }
        for n in 0..30_000 {
            file(&tx, at[n % at.len()], &format!("IMG_{n:05}.jpg"));
        }
        tx.commit().unwrap();

        assert_eq!(
            holds(&conn, at[0]).unwrap(),
            FolderHolds {
                folders: 1,
                files: 5_000,
                all_files: 30_000,
                all_bytes: 30_000
            }
        );
    }

    #[test]
    fn a_second_root_for_one_source_is_refused() {
        let (conn, _) = library();
        assert!(create_root(&conn, 1, "Second").is_err());
    }
}
