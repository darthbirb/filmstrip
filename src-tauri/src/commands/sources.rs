use std::path::{Component, Path, PathBuf};

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use super::{ADD_SOURCE, AppState, run};
use crate::db::folders;
use crate::db::in_transaction;
use crate::db::sources::{self, Refusal, Source, SourceKind};
use crate::error::{AppError, Reason, Result};
use crate::fs::paths;
use crate::jobs;

/// What came of offering the app a folder. A refusal is an answer, not an error:
/// nothing is added, nothing is selected, and the band says which of the four it
/// was. DECISIONS.md "Places, not queries".
#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum AddOutcome {
    Added { source: Source },
    Refused { why: Refusal, clash: Option<String> },
}

/// A source as the navigation and Settings show it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SourceSummary {
    #[serde(flatten)]
    pub source: Source,
    pub root_folder_id: i64,
    /// False when its directory cannot be read — an unplugged drive, say.
    pub reachable: bool,
    /// Every live file in it, and those directly in its own folder.
    pub item_count: i64,
    pub root_count: i64,
    /// The folders directly in its own folder.
    pub child_count: i64,
    pub total_bytes: i64,
    /// Its files in the Trash, which stay in the Recycle Bin when it is removed.
    pub trash_count: i64,
    /// Whether its own folder is a favourite place.
    pub favorite: bool,
}

#[tauri::command]
pub async fn list_sources(state: State<'_, AppState>) -> Result<Vec<SourceSummary>> {
    run(&state, source_summaries).await
}

/// The system's own picker, which the app adds no step of its own to. `None` is a
/// cancelled picker, which is not an error and is not reported.
#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog()
        .file()
        .set_title(ADD_SOURCE)
        .pick_folder(move |picked| {
            let _ = tx.send(picked);
        });
    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await?
        .map_err(AppError::invalid)?;
    Ok(picked.map(|path| path.to_string()))
}

#[tauri::command]
pub async fn add_source(
    app: AppHandle,
    state: State<'_, AppState>,
    root: String,
    kind: SourceKind,
    title: Option<String>,
) -> Result<AddOutcome> {
    let app_dir = crate::config::app_dir()?;
    let outcome = run(&state, move |conn| {
        in_transaction(conn, |tx| {
            register_source(tx, &root, kind, title.as_deref(), &app_dir)
        })
    })
    .await?;
    if let AddOutcome::Added { source } = &outcome {
        app.asset_protocol_scope()
            .allow_directory(&source.root, true)?;
    }
    Ok(outcome)
}

#[tauri::command]
pub async fn rename_source(state: State<'_, AppState>, id: i64, title: String) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| sources::rename(tx, id, &title))
    })
    .await
}

#[tauri::command]
pub async fn set_source_kind(state: State<'_, AppState>, id: i64, kind: SourceKind) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| sources::set_kind(tx, id, kind))
    })
    .await
}

/// A source's own folder in Explorer. An offline source has none to open.
#[tauri::command]
pub async fn reveal_source(app: AppHandle, state: State<'_, AppState>, id: i64) -> Result<()> {
    let root = run(&state, move |conn| {
        sources::get(conn, id)?
            .map(|source| source.root)
            .ok_or_else(|| AppError::refused(Reason::NotIndexed))
    })
    .await?;
    app.opener()
        .reveal_item_in_dir(root)
        .map_err(AppError::invalid)
}

/// Forgets a source and its rows; its folder on disk is never touched, and its files in the Trash
/// stay in the Recycle Bin. DECISIONS.md "The Trash is the Recycle Bin".
#[tauri::command]
pub async fn remove_source(state: State<'_, AppState>, id: i64) -> Result<()> {
    run(&state, move |conn| {
        let _turn = crate::fs::turn();
        in_transaction(conn, |tx| sources::remove(tx, id))
    })
    .await
}

pub fn source_summaries(conn: &Connection) -> Result<Vec<SourceSummary>> {
    sources::list(conn)?
        .into_iter()
        .map(|source| {
            let (item_count, total_bytes) = sources::item_stats(conn, source.id)?;
            let root_folder_id = folders::source_root_folder(conn, source.id)?;
            Ok(SourceSummary {
                favorite: folders::is_favorite(conn, root_folder_id)?,
                root_folder_id,
                reachable: Path::new(&source.root).is_dir(),
                item_count,
                root_count: folders::own_count(conn, root_folder_id)?,
                child_count: folders::child_count(conn, root_folder_id)?,
                total_bytes,
                trash_count: sources::trashed_count(conn, source.id)?,
                source,
            })
        })
        .collect()
}

/// Registers a directory as a source, titled after it unless a title is given, and queues its walk.
pub fn register_source(
    conn: &Connection,
    raw_root: &str,
    kind: SourceKind,
    title: Option<&str>,
    app_dir: &Path,
) -> Result<AddOutcome> {
    let root = match checked_root(conn, raw_root, app_dir)? {
        Ok(root) => root,
        Err(refused) => return Ok(refused),
    };
    let title = match title.map(str::trim) {
        Some(title) if !title.is_empty() => title.to_string(),
        _ => root.file_name().map_or_else(
            || root.display().to_string(),
            |name| name.to_string_lossy().into_owned(),
        ),
    };
    let source = sources::add(conn, &root, &title, kind)?;
    jobs::enqueue_index_again(conn)?;
    Ok(AddOutcome::Added { source })
}

/// An existing absolute directory, clear of every registered source and of the app's
/// own folder. The four a picker can hand over come back as a refusal to show; the
/// three it cannot produce — a relative path, a `..`, a file — stay errors.
fn checked_root(
    conn: &Connection,
    raw: &str,
    app_dir: &Path,
) -> Result<std::result::Result<PathBuf, AddOutcome>> {
    let root = PathBuf::from(raw.trim());
    if !root.is_absolute() {
        return Err(AppError::invalid(
            "a source needs a full path, drive included",
        ));
    }
    if root.components().any(|part| part == Component::ParentDir) {
        return Err(AppError::invalid("a source path may not contain `..`"));
    }
    if !root.is_dir() {
        return Err(AppError::invalid(format!(
            "{} is not a folder",
            root.display()
        )));
    }
    let root: PathBuf = root.components().collect();
    if paths::same_dir(&root, app_dir) || paths::contains(app_dir, &root) {
        return Ok(Err(AddOutcome::Refused {
            why: Refusal::AppFolder,
            clash: None,
        }));
    }
    if let Some((why, clash)) = sources::nesting_conflict(&sources::list(conn)?, &root) {
        return Ok(Err(AddOutcome::Refused {
            why,
            clash: Some(clash.title.clone()),
        }));
    }
    Ok(Ok(root))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::tests::{app_dir, register};
    use crate::db::items;
    use crate::db::jobs as job_table;
    use crate::fs::walk;
    use crate::testing::{conn, scratch};

    /// The source a taken folder produced; a refusal here is the test failing.
    fn added(outcome: AddOutcome) -> Source {
        match outcome {
            AddOutcome::Added { source } => source,
            AddOutcome::Refused { why, clash } => panic!("refused as {why:?} against {clash:?}"),
        }
    }

    #[test]
    fn a_source_is_titled_after_its_folder_unless_named() {
        let base = scratch("commands", "titled");
        let app = app_dir(&base);
        std::fs::create_dir_all(base.join("Holiday Pics")).unwrap();
        std::fs::create_dir_all(base.join("dump")).unwrap();
        let conn = conn();

        let plain = added(register(&conn, &base.join("Holiday Pics"), &app).unwrap());
        let dump = format!("{}/", base.join("dump").display());
        let named = added(
            register_source(&conn, &dump, SourceKind::Sorting, Some("  Incoming "), &app).unwrap(),
        );

        assert_eq!(plain.title, "Holiday Pics");
        assert_eq!(named.title, "Incoming");
        assert_eq!(named.kind, SourceKind::Sorting);
        assert!(
            !named.root.ends_with(['/', '\\']),
            "stored without a trailing separator"
        );
    }

    #[test]
    fn a_root_that_is_not_an_existing_absolute_folder_is_refused() {
        let base = scratch("commands", "refused");
        let app = app_dir(&base);
        let conn = conn();
        let missing = base.join("not-there");
        let climbing = format!("{}/../refused", base.display());

        for raw in ["", "photos", missing.to_str().unwrap(), climbing.as_str()] {
            let outcome = register_source(&conn, raw, SourceKind::Library, None, &app);
            assert!(outcome.is_err(), "{raw:?} should be refused");
        }
        assert!(sources::list(&conn).unwrap().is_empty());
    }

    #[test]
    fn a_root_overlapping_a_source_or_the_app_folder_is_refused() {
        let base = scratch("commands", "overlap");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("inner")).unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();

        // Each says which of the four it was, since each has its own sentence in the band.
        let outside = base.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        for (dir, why, clash) in [
            (library.join("inner"), Refusal::Inside, Some("library")),
            (library.clone(), Refusal::Same, Some("library")),
            (base.clone(), Refusal::Contains, Some("library")),
            (app.join("data"), Refusal::AppFolder, None),
            (app.clone(), Refusal::AppFolder, None),
        ] {
            let outcome = register(&conn, &dir, &app).unwrap();
            let AddOutcome::Refused {
                why: got,
                clash: against,
            } = outcome
            else {
                panic!("{} should be refused", dir.display());
            };
            assert_eq!(got, why, "{} refused for the wrong reason", dir.display());
            assert_eq!(against.as_deref(), clash, "{}", dir.display());
        }
        // A folder that overlaps nothing is still taken, so the refusals are not a blanket no.
        added(register(&conn, &outside, &app).unwrap());
        assert_eq!(sources::list(&conn).unwrap().len(), 2);
    }

    #[test]
    fn an_added_source_is_walked_even_when_a_walk_is_already_running() {
        let base = scratch("commands", "queued");
        let app = app_dir(&base);
        let (first, second) = (base.join("first"), base.join("second"));
        std::fs::create_dir_all(&first).unwrap();
        std::fs::create_dir_all(&second).unwrap();
        let mut conn = conn();
        added(register(&conn, &first, &app).unwrap());
        assert!(job_table::is_pending(&conn, "index", "{}").unwrap());

        // The first walk starts, having listed only the first source.
        job_table::claim(&mut conn, |_, _| ()).unwrap().unwrap();
        added(register(&conn, &second, &app).unwrap());
        assert!(job_table::is_pending(&conn, "index", "{}").unwrap());
    }

    #[test]
    fn a_walked_source_can_be_browsed_from_its_summary_down_to_its_items() {
        let base = scratch("commands", "browse");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("Trips/Cairo")).unwrap();
        std::fs::write(library.join("Trips/Cairo/pyramid.jpg"), "abc").unwrap();
        std::fs::write(library.join("Trips/ticket.png"), "de").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();

        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        assert!(summary.reachable);
        assert_eq!((summary.item_count, summary.total_bytes), (2, 5));
        assert_eq!(summary.root_count, 0, "both files lie below its own folder");
        assert_eq!(summary.child_count, 1);

        let [trips] = folders::children(&conn, summary.root_folder_id)
            .unwrap()
            .try_into()
            .unwrap();
        assert_eq!(
            (trips.title.as_str(), trips.child_count, trips.item_count),
            ("Trips", 1, 1)
        );
        let [ticket] = items::in_folder(&conn, trips.id)
            .unwrap()
            .try_into()
            .unwrap();
        assert_eq!(
            (ticket.disk_name.as_str(), ticket.kind.as_str()),
            ("ticket.png", "image")
        );
    }

    #[test]
    fn a_source_counts_its_files_in_the_trash() {
        let base = scratch("commands", "trash-count");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(&library).unwrap();
        for name in ["one.jpg", "two.jpg", "three.jpg"] {
            std::fs::write(library.join(name), name).unwrap();
        }
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        conn.execute(
            "UPDATE item SET trashed_at = 1 WHERE disk_name IN ('one.jpg', 'two.jpg')",
            [],
        )
        .unwrap();

        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        assert_eq!(summary.trash_count, 2);
    }

    #[test]
    fn an_unplugged_source_is_listed_as_unreachable_not_empty() {
        let base = scratch("commands", "unplugged");
        let app = app_dir(&base);
        let drive = base.join("drive");
        std::fs::create_dir_all(&drive).unwrap();
        std::fs::write(drive.join("a.jpg"), "a").unwrap();
        let conn = conn();
        register(&conn, &drive, &app).unwrap();
        walk::reconcile(&conn).unwrap();

        std::fs::remove_dir_all(&drive).unwrap();
        walk::reconcile(&conn).unwrap();

        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        assert!(!summary.reachable);
        assert_eq!(summary.item_count, 1, "what it held is still indexed");
    }
}
