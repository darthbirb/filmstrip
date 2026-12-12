use std::collections::HashMap;
use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{AppState, run, thumb_of, with_cached};
use crate::db::items::{ItemRow, Sort};
use crate::db::search::{self, FolderMatch};
use crate::db::suggest::{self, Suggestion};
use crate::error::{AppError, Result};
use crate::fs::trash::{self, Origin};
use crate::query::{self, QueryFault, QueryTerm, Reading};

/// What the field understood of its text, with nothing run.
#[tauri::command]
pub async fn read_query(text: String) -> Result<Reading> {
    Ok(query::read(&text))
}

/// A file a search found, the folder it lives in or, in the Trash, the one it left, and when it
/// went there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Hit {
    #[serde(flatten)]
    pub row: ItemRow,
    pub at: Origin,
    pub trashed_at: Option<i64>,
}

/// A search's answer: its terms, the folders and then the files it found; or why it did not read.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum SearchOutcome {
    Found {
        terms: Vec<QueryTerm>,
        folders: Vec<FolderMatch>,
        items: Vec<Hit>,
    },
    Unparsed {
        fault: QueryFault,
    },
}

#[tauri::command]
pub async fn search(
    state: State<'_, AppState>,
    query: String,
    sort: Sort,
) -> Result<SearchOutcome> {
    let thumbs = state.thumbs.clone();
    run(&state, move |conn| {
        search_with(conn, &query, &sort, &thumbs)
    })
    .await
}

pub fn search_with(
    conn: &Connection,
    text: &str,
    sort: &Sort,
    thumbs: &Path,
) -> Result<SearchOutcome> {
    let reading = query::read(text);
    if let Some(fault) = reading.fault {
        return Ok(SearchOutcome::Unparsed { fault });
    }
    let expr = query::parse(text).map_err(AppError::invalid)?;
    // Results crowd into few folders, so each folder is named once.
    let mut named: HashMap<i64, Origin> = HashMap::new();
    let mut items = Vec::new();
    for (mut row, trashed_at) in search::items(conn, &expr, sort)? {
        let at = match named.get(&row.folder_id) {
            Some(at) => at.clone(),
            None => {
                let at = trash::origin(conn, row.folder_id)?;
                named.insert(row.folder_id, at.clone());
                at
            }
        };
        with_cached(&mut row, thumbs);
        items.push(Hit {
            row,
            at,
            trashed_at,
        });
    }
    let mut folders = search::folders(conn, &expr)?;
    for folder in &mut folders {
        folder.cover = folder
            .cover_uuid
            .as_deref()
            .and_then(|uuid| thumb_of(uuid, thumbs));
    }
    Ok(SearchOutcome::Found {
        terms: reading.terms,
        folders,
        items,
    })
}

/// The list under the field: where the word being typed starts, and the terms offered for it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct Suggestions {
    /// In UTF-16 units. A pick replaces the text from here to its end.
    pub from: usize,
    pub rows: Vec<Suggestion>,
}

#[tauri::command]
pub async fn search_suggestions(
    state: State<'_, AppState>,
    scope: Option<String>,
    text: String,
) -> Result<Suggestions> {
    run(&state, move |conn| {
        suggestions_with(conn, scope.as_deref(), &text)
    })
    .await
}

/// `scope` is the query's place term as text. Text that ends on no word offers nothing.
pub fn suggestions_with(conn: &Connection, scope: Option<&str>, text: &str) -> Result<Suggestions> {
    let Some(typing) = query::typing(text) else {
        return Ok(Suggestions {
            from: text.encode_utf16().count(),
            rows: Vec::new(),
        });
    };
    let scope = match scope.map(query::parse) {
        Some(Ok(query::Expr::Term(term))) => Some(term),
        _ => None,
    };
    Ok(Suggestions {
        from: typing.from,
        rows: suggest::suggest(conn, scope.as_ref(), &typing)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::tests::{app_dir, register};
    use crate::fs::walk;
    use crate::testing::{conn, scratch};

    #[test]
    fn a_walked_file_is_found_by_its_name_and_its_folders_and_crosses_in_camel_case() {
        let base = scratch("commands", "search");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("Trips/Cairo")).unwrap();
        std::fs::write(library.join("Trips/Cairo/pyramid.jpg"), "abc").unwrap();
        std::fs::write(library.join("Trips/ticket.png"), "de").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();

        let outcome = search_with(&conn, "cairo", &Sort::default(), &base.join("thumbs")).unwrap();
        let json = serde_json::to_value(&outcome).unwrap();
        assert_eq!(json["kind"], "found");
        assert_eq!(json["terms"][0]["shape"]["kind"], "text");
        let [folder] = json["folders"].as_array().unwrap().as_slice() else {
            panic!("one folder: {json}");
        };
        assert_eq!(folder["title"], "Cairo");
        assert_eq!(folder["path"][1]["title"], "Trips");
        assert_eq!(folder["sourceId"], 1);
        assert_eq!(
            (&folder["ownCount"], &folder["count"]),
            (&1.into(), &1.into())
        );
        assert_eq!(
            folder["matched"],
            serde_json::json!({ "kind": "name", "value": "Cairo" })
        );
        let [hit] = json["items"].as_array().unwrap().as_slice() else {
            panic!("one file: {json}");
        };
        assert_eq!(hit["diskName"], "pyramid.jpg");
        assert_eq!(hit["trashedAt"], serde_json::Value::Null);
        assert_eq!(
            hit["at"]["path"],
            serde_json::json!(["library", "Trips", "Cairo"])
        );

        let by_name = search_with(&conn, "ticket", &Sort::default(), &base.join("thumbs")).unwrap();
        let SearchOutcome::Found { items, .. } = by_name else {
            panic!("it reads")
        };
        assert_eq!(items[0].row.disk_name, "ticket.png");

        let unread =
            serde_json::to_value(search_with(&conn, "(", &Sort::default(), &base).unwrap())
                .unwrap();
        assert_eq!(
            unread,
            serde_json::json!({
                "kind": "unparsed",
                "fault": { "why": { "kind": "unclosedGroup", "after": null }, "at": 0 }
            })
        );
    }

    #[test]
    fn the_list_says_where_the_word_starts_and_offers_nothing_after_a_space() {
        let base = scratch("commands", "suggest");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("Trips/Cairo")).unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();

        let typed = suggestions_with(&conn, Some("path:library/Trips"), "é cai").unwrap();
        assert_eq!(
            serde_json::to_value(&typed).unwrap(),
            serde_json::json!({
                "from": 2,
                "rows": [
                    { "kind": "words", "text": "cai", "shape": { "kind": "text" } },
                    {
                        "kind": "folder",
                        "text": "path:library/Trips/Cairo",
                        "shape": {
                            "kind": "path",
                            "titles": ["library", "Trips", "Cairo"],
                            "exact": false
                        }
                    }
                ]
            })
        );
        let spaced = suggestions_with(&conn, None, "cai ").unwrap();
        assert_eq!((spaced.from, spaced.rows.len()), (4, 0));
        let unscoped = suggestions_with(&conn, Some("(a or b)"), "cai").unwrap();
        assert_eq!(unscoped.rows[1].text, "path:library/Trips/Cairo");
    }
}
