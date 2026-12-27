//! A query's tree as SQL, run for the files and the folders it finds; and the text index a bare
//! word is matched against, kept as rows change. SCHEMA.md "Query language".

use std::collections::HashMap;

use rusqlite::types::Value;
use rusqlite::{Connection, ToSql, params};
use serde::Serialize;
use ts_rs::TS;

use crate::db::fold;
use crate::db::folders::Crumb;
use crate::db::items::{self, ItemRow, Sort};
use crate::error::{AppError, Result};
use crate::media::probe::days_from_civil;
use crate::query::{Expr, IsFlag, LabelMatch, StatusValue, Term, split_path_segments};

/// The values a condition's `?`s take, in the order its text was written. Every value is bound,
/// never written into the text.
struct Sql {
    values: Vec<Value>,
}

impl Sql {
    fn new() -> Self {
        Sql { values: Vec::new() }
    }

    fn bind(&mut self, value: impl Into<Value>) {
        self.values.push(value.into());
    }

    fn bound(&self) -> Vec<&dyn ToSql> {
        self.values.iter().map(|v| v as &dyn ToSql).collect()
    }
}

const NOTHING: &str = "(1 = 0)";

/// `%`, `_` and `\` are LIKE's own, so a value that holds one is matched as itself.
pub(crate) fn escape_like(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if matches!(c, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// One bound JSON array however many ids there are, never a `?` each. DECISIONS.md "Search".
fn in_list(column: &str, ids: &[i64], sql: &mut Sql) -> Result<String> {
    if ids.is_empty() {
        return Ok(NOTHING.into());
    }
    sql.bind(serde_json::to_string(ids)?);
    Ok(format!("({column} IN (SELECT value FROM json_each(?)))"))
}

/// Whether the query asks for the Trash anywhere, negated or not: only then may a trashed file
/// be found at all.
fn mentions_trash(expr: &Expr) -> bool {
    match expr {
        Expr::And(parts) | Expr::Or(parts) => parts.iter().any(mentions_trash),
        Expr::Not(inner) => mentions_trash(inner),
        Expr::Term(term) => *term == Term::Is(IsFlag::Trashed),
    }
}

// Files.

/// Every file the query finds, and when it went to the Trash for one that is there. Trashed
/// files come first, then each part in the order chosen. DECISIONS.md "Search".
pub fn items(conn: &Connection, expr: &Expr, sort: &Sort) -> Result<Vec<(ItemRow, Option<i64>)>> {
    let mut sql = Sql::new();
    let found = item_condition(conn, expr, &mut sql)?;
    let alive = if mentions_trash(expr) {
        "(i.deleted_at IS NULL OR i.trashed_at IS NOT NULL)"
    } else {
        "i.deleted_at IS NULL"
    };
    let mut stmt = conn.prepare(&format!(
        "SELECT {}, i.trashed_at FROM item i
          WHERE {alive} AND {found}
          ORDER BY i.trashed_at IS NULL, {}",
        items::ROW,
        sort.order()
    ))?;
    let rows = stmt
        .query_map(sql.bound().as_slice(), |r| {
            Ok((items::row(r)?, r.get(items::ROW_WIDTH)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}

fn item_condition(conn: &Connection, expr: &Expr, sql: &mut Sql) -> Result<String> {
    Ok(match expr {
        Expr::And(parts) | Expr::Or(parts) => {
            let joiner = if matches!(expr, Expr::And(_)) {
                " AND "
            } else {
                " OR "
            };
            let parts = parts
                .iter()
                .map(|part| item_condition(conn, part, sql))
                .collect::<Result<Vec<_>>>()?;
            format!("({})", parts.join(joiner))
        }
        Expr::Not(inner) => format!("(NOT {})", item_condition(conn, inner, sql)?),
        Expr::Term(term) => item_term(conn, term, sql)?,
    })
}

/// Through the tags an item carries, its folders' included.
fn carries(predicate: &str) -> String {
    format!(
        "(EXISTS (SELECT 1 FROM item_effective_tag e JOIN tag t ON t.id = e.tag_id
                   WHERE e.item_id = i.id AND {predicate}))"
    )
}

fn item_term(conn: &Connection, term: &Term, sql: &mut Sql) -> Result<String> {
    let compare = |column: &str, cmp: crate::query::Cmp, value: i64, sql: &mut Sql| {
        sql.bind(value);
        format!("({column} {} ?)", cmp.sql())
    };
    Ok(match term {
        Term::Path { path, exact } => {
            let folders = resolve_path(conn, path)?;
            let ids = if *exact {
                folders
            } else {
                subtrees(conn, &folders, true)?
            };
            in_list("i.folder_id", &ids, sql)?
        }
        Term::Tag { .. } | Term::Label { .. } | Term::AnyLabel { .. } => {
            let predicate = tag_row(term, sql).unwrap_or_else(|| NOTHING.into());
            carries(&predicate)
        }
        Term::Bare { text } => {
            sql.bind(fold(text));
            let tagged = carries("t.value = ?");
            match phrase(text) {
                Some(words) => {
                    sql.bind(words);
                    format!(
                        "({tagged} OR i.id IN (SELECT rowid FROM item_fts WHERE item_fts MATCH ?))"
                    )
                }
                None => tagged,
            }
        }
        Term::Type(kind) => {
            sql.bind(kind.clone());
            "(i.kind = ?)".into()
        }
        Term::Year(year) => {
            let year = i64::from(*year);
            dated(
                days_from_civil(year, 1, 1) * 86_400,
                days_from_civil(year + 1, 1, 1) * 86_400,
                sql,
            )
        }
        Term::DateRange { from, to } => dated(*from, *to, sql),
        Term::Duration { cmp, ms } => compare("i.duration_ms", *cmp, *ms, sql),
        Term::Size { cmp, bytes } => compare("i.size_bytes", *cmp, *bytes, sql),
        Term::Width { cmp, px } => compare("i.width", *cmp, *px, sql),
        Term::Height { cmp, px } => compare("i.height", *cmp, *px, sql),
        Term::Is(IsFlag::Favorite) => "(i.favorite = 1)".into(),
        Term::Is(IsFlag::Untagged) => {
            "(NOT EXISTS (SELECT 1 FROM item_tag it WHERE it.item_id = i.id))".into()
        }
        Term::Is(IsFlag::Sorting) => {
            "(EXISTS (SELECT 1 FROM source s WHERE s.id = i.source_id AND s.kind = 'sorting'))"
                .into()
        }
        Term::Is(IsFlag::Trashed) => "(i.trashed_at IS NOT NULL)".into(),
        Term::Status(status) => {
            let wip = || status_subtrees(conn, "wip");
            let complete = || status_subtrees(conn, "complete");
            match status {
                StatusValue::Wip => in_list("i.folder_id", &wip()?, sql)?,
                StatusValue::Complete => in_list("i.folder_id", &complete()?, sql)?,
                StatusValue::None => {
                    let mut held = wip()?;
                    held.extend(complete()?);
                    if held.is_empty() {
                        "(1 = 1)".into()
                    } else {
                        format!("(NOT {})", in_list("i.folder_id", &held, sql)?)
                    }
                }
            }
        }
    })
}

/// Of the date it was taken, or else the date it was last changed.
fn dated(from: i64, to: i64, sql: &mut Sql) -> String {
    sql.bind(from);
    sql.bind(to);
    "(COALESCE(i.captured_at, i.mtime) >= ? AND COALESCE(i.captured_at, i.mtime) < ?)".into()
}

/// A word as one FTS5 phrase, so what the person typed is never read as FTS5's own syntax. The
/// `*` lets its last word be the beginning of one. DECISIONS.md "Search".
fn phrase(text: &str) -> Option<String> {
    (!text.trim().is_empty()).then(|| format!("\"{}\"*", text.replace('"', "\"\"")))
}

/// A term as a condition over one `tag t` row, for the four kinds a tag row can answer.
fn tag_row(term: &Term, sql: &mut Sql) -> Option<String> {
    let value = |value: &LabelMatch, sql: &mut Sql| match value {
        LabelMatch::Present => String::new(),
        LabelMatch::Exact(v) => {
            sql.bind(fold(v));
            " AND t.value = ?".into()
        }
        LabelMatch::Prefix(v) => {
            sql.bind(format!("{}%", escape_like(&fold(v))));
            " AND t.value LIKE ? ESCAPE '\\'".into()
        }
    };
    match term {
        Term::Tag {
            value: v,
            prefix: false,
        } => Some(format!(
            "(t.key IS NULL{})",
            value(&LabelMatch::Exact(v.clone()), sql)
        )),
        Term::Tag {
            value: v,
            prefix: true,
        } => Some(format!(
            "(t.key IS NULL{})",
            value(&LabelMatch::Prefix(v.clone()), sql)
        )),
        Term::Label { key, value: v } => {
            sql.bind(fold(key));
            Some(format!("(t.key = ?{})", value(v, sql)))
        }
        Term::AnyLabel { value: v } => Some(format!("(t.key IS NOT NULL{})", value(v, sql))),
        Term::Bare { text } => {
            sql.bind(fold(text));
            Some("(t.value = ?)".into())
        }
        _ => None,
    }
}

/// Every live folder a path names. The first title is a source's, and two sources may share one.
pub(crate) fn resolve_path(conn: &Connection, path: &str) -> Result<Vec<i64>> {
    let mut titles = split_path_segments(path).into_iter();
    let Some(source) = titles.next() else {
        return Ok(Vec::new());
    };
    let mut stmt = conn.prepare(
        "SELECT id FROM folder
          WHERE parent_id IS NULL AND deleted_at IS NULL AND title = ?1 COLLATE NAME_FOLD",
    )?;
    let mut here: Vec<i64> = stmt
        .query_map(params![source], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    for title in titles {
        let mut next = Vec::new();
        for parent in here {
            next.extend(crate::db::folders::child_id(conn, parent, &title)?);
        }
        here = next;
    }
    Ok(here)
}

/// Every live folder at or below these, or only below them.
fn subtrees(conn: &Connection, roots: &[i64], with_roots: bool) -> Result<Vec<i64>> {
    if roots.is_empty() {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "WITH RECURSIVE subtree(root, id) AS (
             SELECT value, value FROM json_each(?1)
           UNION ALL
             SELECT s.root, f.id FROM folder f JOIN subtree s ON f.parent_id = s.id
              WHERE f.deleted_at IS NULL
         )
         SELECT DISTINCT id FROM subtree WHERE ?2 OR id <> root",
    )?;
    Ok(stmt
        .query_map(params![serde_json::to_string(roots)?, with_roots], |r| {
            r.get(0)
        })?
        .collect::<rusqlite::Result<_>>()?)
}

/// The folders carrying a status themselves, with everything below them.
fn status_subtrees(conn: &Connection, status: &str) -> Result<Vec<i64>> {
    let mut stmt =
        conn.prepare("SELECT id FROM folder WHERE status = ?1 AND deleted_at IS NULL")?;
    let roots: Vec<i64> = stmt
        .query_map(params![status], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    subtrees(conn, &roots, true)
}

// Folders.

/// A folder the query found, and the term that found it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderMatch {
    pub id: i64,
    pub source_id: i64,
    pub title: String,
    /// From its source's own folder, by the source's title, down to it, as a place is named.
    pub path: Vec<Crumb>,
    /// Every live file at or below it, and those directly in it.
    pub count: i64,
    pub own_count: i64,
    /// The folders directly in it.
    pub child_count: i64,
    /// The picture that stands for it, once its thumbnail is made. Filled by the command.
    pub cover: Option<String>,
    #[serde(skip)]
    pub cover_uuid: Option<String>,
    pub matched: Matched,
}

/// What a folder matched on, said key first. PRODUCT.md "Tags and labels".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Matched {
    /// Its name, or anything that is not a tag, such as its place or its status.
    Name {
        value: String,
    },
    Tag {
        value: String,
    },
    Label {
        key: String,
        value: String,
    },
}

/// Every live folder the query finds by what the folder itself carries, never by what its files
/// or its ancestors do. A path only limits: the folder it names is not one of its results.
pub fn folders(conn: &Connection, expr: &Expr) -> Result<Vec<FolderMatch>> {
    let mut sql = Sql::new();
    let found = folder_condition(conn, expr, &mut sql)?;
    let mut stmt = conn.prepare(&format!(
        "SELECT f.id, f.title FROM folder f
          WHERE f.deleted_at IS NULL AND {found}
          ORDER BY f.title COLLATE NOCASE, f.id"
    ))?;
    let rows: Vec<(i64, String)> = stmt
        .query_map(sql.bound().as_slice(), |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    drop(stmt);

    if rows.is_empty() {
        return Ok(Vec::new());
    }

    let conjuncts: Vec<&Expr> = match expr {
        Expr::And(parts) => parts.iter().collect(),
        other => vec![other],
    };
    let ids: Vec<i64> = rows.iter().map(|(id, _)| *id).collect();
    let ids = serde_json::to_string(&ids)?;
    let mut places = places(conn, &ids)?;
    let counts = counts(conn, &ids)?;
    let mut covers = covers(conn, &ids)?;
    let mut said = matched(conn, &conjuncts, &ids)?;
    rows.into_iter()
        .map(|(id, title)| {
            let (source_id, path) = places.remove(&id).unwrap_or_default();
            let source_id = source_id.ok_or_else(|| {
                AppError::invalid(format!("folder {id} has no source in its ancestry"))
            })?;
            let (count, own_count, child_count) = counts.get(&id).copied().unwrap_or_default();
            Ok(FolderMatch {
                id,
                source_id,
                matched: match said.remove(&id) {
                    Some((Some(key), value, _)) => Matched::Label { key, value },
                    Some((None, value, source)) if source != "title" => Matched::Tag { value },
                    _ => Matched::Name {
                        value: title.clone(),
                    },
                },
                title,
                path,
                count,
                own_count,
                child_count,
                cover: None,
                cover_uuid: covers.remove(&id),
            })
        })
        .collect()
}

/// A folder's source, unless none is in its ancestry, and its crumbs.
type Place = (Option<i64>, Vec<Crumb>);

/// Each folder's source, and the crumbs from that source's own folder down to it, as
/// `folders::location` and `folders::ancestry` give them for one.
fn places(conn: &Connection, ids: &str) -> Result<HashMap<i64, Place>> {
    let mut stmt = conn.prepare(
        "WITH RECURSIVE up(folder_id, id, title, parent_id, source_id, depth) AS (
             SELECT id, id, title, parent_id, source_id, 0 FROM folder
              WHERE id IN (SELECT value FROM json_each(?1))
           UNION ALL
             SELECT up.folder_id, f.id, f.title, f.parent_id, f.source_id, up.depth + 1
               FROM up JOIN folder f ON f.id = up.parent_id
         )
         SELECT up.folder_id, up.id, COALESCE(s.title, up.title), up.source_id
           FROM up LEFT JOIN source s ON up.parent_id IS NULL AND s.id = up.source_id
          ORDER BY up.folder_id, up.depth DESC",
    )?;
    let mut places: HashMap<i64, Place> = HashMap::new();
    let rows = stmt.query_map(params![ids], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
    })?;
    for row in rows {
        let (folder_id, id, title, source_id): (i64, i64, String, Option<i64>) = row?;
        let (source, path) = places.entry(folder_id).or_default();
        if source.is_none() {
            *source = source_id;
        }
        path.push(Crumb { id, title });
    }
    Ok(places)
}

/// Every live folder at or below each of these, and how far below.
const BELOW: &str = "WITH RECURSIVE below(root, id, depth) AS (
         SELECT value, value, 0 FROM json_each(?1)
       UNION ALL
         SELECT b.root, f.id, b.depth + 1 FROM below b JOIN folder f ON f.parent_id = b.id
          WHERE f.deleted_at IS NULL
     )";

/// The live files at or below each folder, those directly in it, and the folders directly in it.
fn counts(conn: &Connection, ids: &str) -> Result<HashMap<i64, (i64, i64, i64)>> {
    let mut stmt = conn.prepare(&format!(
        "{BELOW}
         SELECT b.root, COUNT(i.id), COUNT(CASE WHEN b.depth = 0 THEN i.id END),
                (SELECT COUNT(*) FROM folder c WHERE c.parent_id = b.root AND c.deleted_at IS NULL)
           FROM below b LEFT JOIN item i ON i.folder_id = b.id AND i.deleted_at IS NULL
          GROUP BY b.root"
    ))?;
    Ok(stmt
        .query_map(params![ids], |r| {
            Ok((r.get(0)?, (r.get(1)?, r.get(2)?, r.get(3)?)))
        })?
        .collect::<rusqlite::Result<_>>()?)
}

/// The file that stands for each folder, as `details::cover` chooses it for one.
fn covers(conn: &Connection, ids: &str) -> Result<HashMap<i64, String>> {
    let mut stmt = conn.prepare(&format!(
        "{BELOW}
         SELECT root, uuid FROM (
           SELECT b.root, i.uuid,
                  ROW_NUMBER() OVER (
                      PARTITION BY b.root
                      ORDER BY i.id = r.cover_item_id DESC, b.depth, i.disk_name COLLATE NOCASE
                  ) AS n
             FROM below b
             JOIN item i ON i.folder_id = b.id
             JOIN folder r ON r.id = b.root
            WHERE i.deleted_at IS NULL AND i.kind IN ('image', 'video')
         ) WHERE n = 1"
    ))?;
    Ok(stmt
        .query_map(params![ids], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?)
}

fn folder_condition(conn: &Connection, expr: &Expr, sql: &mut Sql) -> Result<String> {
    Ok(match expr {
        Expr::And(parts) | Expr::Or(parts) => {
            let joiner = if matches!(expr, Expr::And(_)) {
                " AND "
            } else {
                " OR "
            };
            let parts = parts
                .iter()
                .map(|part| folder_condition(conn, part, sql))
                .collect::<Result<Vec<_>>>()?;
            format!("({})", parts.join(joiner))
        }
        Expr::Not(inner) => format!("(NOT {})", folder_condition(conn, inner, sql)?),
        Expr::Term(term) => folder_term(conn, term, sql)?,
    })
}

/// A folder has no kind, size, length or date, and is never in the Trash, so a term about any
/// of those finds no folder at all.
fn folder_term(conn: &Connection, term: &Term, sql: &mut Sql) -> Result<String> {
    Ok(match term {
        Term::Path { path, exact } => {
            let named = resolve_path(conn, path)?;
            if *exact {
                in_list("f.parent_id", &named, sql)?
            } else {
                in_list("f.id", &subtrees(conn, &named, false)?, sql)?
            }
        }
        Term::Tag { .. } | Term::Label { .. } | Term::AnyLabel { .. } => {
            let predicate = tag_row(term, sql).unwrap_or_else(|| NOTHING.into());
            owns(&predicate)
        }
        Term::Bare { text } => {
            sql.bind(fold(text));
            let tagged = owns("t.value = ?");
            match phrase(text) {
                Some(words) => {
                    sql.bind(words);
                    format!(
                        "({tagged} OR f.id IN (SELECT rowid FROM folder_fts WHERE folder_fts MATCH ?))"
                    )
                }
                None => tagged,
            }
        }
        Term::Status(StatusValue::None) => "(f.status IS NULL)".into(),
        Term::Status(status) => {
            let word = if *status == StatusValue::Wip {
                "wip"
            } else {
                "complete"
            };
            sql.bind(word.to_owned());
            "(f.status = ?)".into()
        }
        Term::Is(IsFlag::Favorite) => "(f.favorite = 1)".into(),
        Term::Is(IsFlag::Sorting) => {
            let mut stmt = conn.prepare(
                "SELECT f.id FROM folder f JOIN source s ON s.id = f.source_id
                  WHERE f.parent_id IS NULL AND s.kind = 'sorting'",
            )?;
            let roots: Vec<i64> = stmt
                .query_map([], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            in_list("f.id", &subtrees(conn, &roots, true)?, sql)?
        }
        _ => NOTHING.into(),
    })
}

/// Through the tags a folder carries itself.
fn owns(predicate: &str) -> String {
    format!(
        "(EXISTS (SELECT 1 FROM folder_tag ft JOIN tag t ON t.id = ft.tag_id
                   WHERE ft.folder_id = f.id AND {predicate}))"
    )
}

/// A tag's key, value and source.
type Said = (Option<String>, String, String);

/// The key, value and source of the tag that explains each folder's match: a label before a tag
/// before its name. A folder with none is said by its name.
fn matched(conn: &Connection, conjuncts: &[&Expr], ids: &str) -> Result<HashMap<i64, Said>> {
    let mut sql = Sql::new();
    sql.bind(ids.to_owned());
    let clauses: Vec<String> = conjuncts
        .iter()
        .filter_map(|part| match part {
            Expr::Term(term) => tag_row(term, &mut sql),
            _ => None,
        })
        .collect();
    if clauses.is_empty() {
        return Ok(HashMap::new());
    }
    let mut stmt = conn.prepare(&format!(
        "SELECT folder_id, key, value, source FROM (
           SELECT ft.folder_id, t.key, t.value, ft.source,
                  ROW_NUMBER() OVER (
                      PARTITION BY ft.folder_id
                      ORDER BY t.key IS NULL, ft.source = 'title', t.id
                  ) AS n
             FROM folder_tag ft JOIN tag t ON t.id = ft.tag_id
            WHERE ft.folder_id IN (SELECT value FROM json_each(?)) AND ({})
         ) WHERE n = 1",
        clauses.join(" OR ")
    ))?;
    Ok(stmt
        .query_map(sql.bound().as_slice(), |r| {
            Ok((r.get(0)?, (r.get(1)?, r.get(2)?, r.get(3)?)))
        })?
        .collect::<rusqlite::Result<_>>()?)
}

// The text index.

/// Writes an item's row again from its name and every tag it carries. `tags::rebuild_item` calls
/// it, so anything that changes what an item carries keeps its row current.
pub fn index_item(conn: &Connection, item_id: i64) -> Result<()> {
    index_items(conn, &[item_id])
}

/// As [`index_item`], for many items in one statement each.
pub fn index_items(conn: &Connection, item_ids: &[i64]) -> Result<()> {
    let ids = serde_json::to_string(item_ids)?;
    conn.execute(
        "DELETE FROM item_fts WHERE rowid IN (SELECT value FROM json_each(?1))",
        params![ids],
    )?;
    conn.execute(
        "INSERT INTO item_fts (rowid, name, tags)
         SELECT i.id, i.disk_name,
                COALESCE((SELECT group_concat(t.value, ' ')
                            FROM item_effective_tag e JOIN tag t ON t.id = e.tag_id
                           WHERE e.item_id = i.id), '')
           FROM item i WHERE i.id IN (SELECT value FROM json_each(?1))",
        params![ids],
    )?;
    Ok(())
}

/// Writes a folder's row again from the tags it carries itself.
pub fn index_folder(conn: &Connection, folder_id: i64) -> Result<()> {
    conn.execute(
        "DELETE FROM folder_fts WHERE rowid = ?1",
        params![folder_id],
    )?;
    conn.execute(
        "INSERT INTO folder_fts (rowid, tags)
         SELECT f.id,
                COALESCE((SELECT group_concat(t.value, ' ')
                            FROM folder_tag ft JOIN tag t ON t.id = ft.tag_id
                           WHERE ft.folder_id = f.id), '')
           FROM folder f WHERE f.id = ?1",
        params![folder_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests;
