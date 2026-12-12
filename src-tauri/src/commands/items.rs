use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use super::{AppState, described, run, with_cached};
use crate::db::folders;
use crate::db::items::{self, ItemDetail};
use crate::db::journal;
use crate::error::{AppError, Reason, Result};
use crate::fs::acts::Batch;
use crate::fs::items::{self as fs_items, MoveReport};
use crate::fs::paths;
use crate::jobs;

/// What a move of files did, and the batch that undoes it when anything went; or a move between
/// drives started as a job.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum ItemsMoved {
    Done {
        batch: Option<Batch>,
        report: MoveReport,
    },
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
    },
}

/// Files moved into a folder, each under its own name; a name already taken there is reported.
/// One of them going between drives makes the whole move a job, still one batch.
#[tauri::command]
pub async fn move_items(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    folder_id: i64,
) -> Result<ItemsMoved> {
    run(&state, move |conn| {
        start_items_move(conn, &item_ids, folder_id)
    })
    .await
}

pub fn start_items_move(conn: &Connection, item_ids: &[i64], folder_id: i64) -> Result<ItemsMoved> {
    if !folders::is_live(conn, folder_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    if fs_items::cross_drives(conn, item_ids, folder_id)? {
        let job_id = jobs::enqueue_move_items(conn, item_ids, folder_id)?;
        return Ok(ItemsMoved::Started { job_id });
    }
    let batch_id = journal::new_batch();
    let report = fs_items::move_items(conn, item_ids, folder_id, &batch_id)?;
    Ok(ItemsMoved::Done {
        batch: described(conn, report.moved > 0, &batch_id)?,
        report,
    })
}

/// A file renamed where it is; the batch that undoes it, or nothing when the name did not change.
#[tauri::command]
pub async fn rename_item(
    state: State<'_, AppState>,
    item_id: i64,
    name: String,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        let batch_id = journal::new_batch();
        let changed = fs_items::rename(conn, item_id, &name, &batch_id)?;
        described(conn, changed, &batch_id)
    })
    .await
}

/// Stops a move between drives after the file in hand; what went stays, as one batch with its
/// Undo.
#[tauri::command]
pub async fn cancel_move(state: State<'_, AppState>, job_id: i64) -> Result<bool> {
    let conn = crate::db::open(&state.db)?;
    state.queue.cancel_move(&conn, job_id)
}

/// One item in full for the pane, or nothing once it is gone.
#[tauri::command]
pub async fn item_detail(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: i64,
) -> Result<Option<ItemDetail>> {
    let thumbs = state.thumbs.clone();
    let detail = run(&state, move |conn| detail_of(conn, item_id, &thumbs)).await?;
    let_load_trashed(&app, detail.iter());
    Ok(detail)
}

/// Several items in full, for a pane showing a set, in the order asked; nothing for each one gone.
#[tauri::command]
pub async fn items_detail(
    app: AppHandle,
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
) -> Result<Vec<Option<ItemDetail>>> {
    let thumbs = state.thumbs.clone();
    let details = run(&state, move |conn| details_of(conn, &item_ids, &thumbs)).await?;
    let_load_trashed(&app, details.iter().flatten());
    Ok(details)
}

/// Lets the window load each trashed file shown here from the Recycle Bin, that file and nothing
/// else of the bin's.
fn let_load_trashed<'a>(app: &AppHandle, details: impl Iterator<Item = &'a ItemDetail>) {
    let scope = app.asset_protocol_scope();
    for detail in details.filter(|detail| detail.trashed_at.is_some()) {
        if let Err(err) = scope.allow_file(&detail.path) {
            eprintln!("the window may not load {}: {err}", detail.path);
        }
    }
}

/// Where an item's file was, for a pane showing one that has gone: a retired row still knows.
#[tauri::command]
pub async fn item_path(state: State<'_, AppState>, item_id: i64) -> Result<Option<String>> {
    run(&state, move |conn| last_path(conn, item_id)).await
}

/// Favourite is binary and acts on a selection, so one call covers any number of items.
#[tauri::command]
pub async fn set_item_favorite(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    favorite: bool,
) -> Result<()> {
    run(&state, move |conn| {
        items::set_favorite(conn, &item_ids, favorite)
    })
    .await
}

/// The two escape hatches an app that indexes someone elses files owes them: show me where it is,
/// and open it in whatever I normally use. DECISIONS.md "The pane".
#[tauri::command]
pub async fn reveal_item(app: AppHandle, state: State<'_, AppState>, item_id: i64) -> Result<()> {
    let path = run(&state, move |conn| item_abs_path(conn, item_id)).await?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(AppError::invalid)
}

#[tauri::command]
pub async fn open_item(app: AppHandle, state: State<'_, AppState>, item_id: i64) -> Result<()> {
    let path = run(&state, move |conn| item_abs_path(conn, item_id)).await?;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<String>)
        .map_err(AppError::invalid)
}

/// One file or a whole selection, on the clipboard as files, so Explorer pastes the files themselves.
#[tauri::command]
pub async fn copy_items(state: State<'_, AppState>, item_ids: Vec<i64>) -> Result<()> {
    run(&state, move |conn| {
        crate::fs::clipboard::copy_files(&item_abs_paths(conn, &item_ids)?)
    })
    .await
}

/// The paths as text, one to a line, for wherever a path is typed. The index knows them, so a
/// source that is away still answers.
#[tauri::command]
pub async fn copy_item_paths(state: State<'_, AppState>, item_ids: Vec<i64>) -> Result<()> {
    run(&state, move |conn| {
        crate::fs::clipboard::copy_text(&item_paths_text(conn, &item_ids)?)
    })
    .await
}

/// Every file's path, in the order asked for; one no longer in the index refuses them all.
fn item_abs_paths(conn: &Connection, item_ids: &[i64]) -> Result<Vec<PathBuf>> {
    item_ids.iter().map(|&id| item_abs_path(conn, id)).collect()
}

/// Rebuilt from its parts, so a root stored with forward slashes still reads as Windows writes it.
fn item_paths_text(conn: &Connection, item_ids: &[i64]) -> Result<String> {
    let lines: Vec<String> = item_abs_paths(conn, item_ids)?
        .iter()
        .map(|path| {
            let path: PathBuf = path.components().collect();
            path.to_string_lossy().into_owned()
        })
        .collect();
    Ok(lines.join("\r\n"))
}

/// Where an item file actually is, or an error once the index no longer holds it.
fn item_abs_path(conn: &Connection, item_id: i64) -> Result<PathBuf> {
    let file =
        items::file_of(conn, item_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    paths::item_path(conn, file.folder_id, &file.disk_name)
}

/// The path an item's file had when it was last read, live, retired or in the trash; nothing for
/// no such item.
pub fn last_path(conn: &Connection, item_id: i64) -> Result<Option<String>> {
    let Some(file) = items::file_of(conn, item_id)? else {
        return Ok(None);
    };
    let path = file_path(conn, item_id, &file)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Where a file is: in its folder, or where the Recycle Bin keeps it under a name of its own.
fn file_path(conn: &Connection, item_id: i64, file: &items::ItemFile) -> Result<PathBuf> {
    if let Some((binned, _)) = items::binned(conn, item_id)? {
        return Ok(PathBuf::from(binned));
    }
    paths::item_path(conn, file.folder_id, &file.disk_name)
}

/// Each of these items in full, in the order given, with nothing for one that has gone.
pub fn details_of(
    conn: &Connection,
    item_ids: &[i64],
    thumbs: &Path,
) -> Result<Vec<Option<ItemDetail>>> {
    item_ids
        .iter()
        .map(|&id| detail_of(conn, id, thumbs))
        .collect()
}

/// An item in full, with the paths to its file and its thumbnail.
pub fn detail_of(conn: &Connection, item_id: i64, thumbs: &Path) -> Result<Option<ItemDetail>> {
    let Some(mut detail) = items::detail(conn, item_id)? else {
        return Ok(None);
    };
    let file = match items::binned(conn, item_id)? {
        Some((binned, _)) => PathBuf::from(binned),
        None => paths::item_path(conn, detail.row.folder_id, &detail.row.disk_name)?,
    };
    detail.path = file.to_string_lossy().into_owned();
    with_cached(&mut detail.row, thumbs);
    Ok(Some(detail))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::sources::{register_source, source_summaries};
    use crate::commands::tests::{app_dir, register};
    use crate::db::sources::SourceKind;
    use crate::fs::walk;
    use crate::testing::{conn, scratch};

    #[test]
    fn a_file_gone_from_disk_still_says_where_it_was() {
        let base = scratch("commands", "gone");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("Trips")).unwrap();
        std::fs::write(library.join("Trips/ticket.png"), "de").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let [trips] = folders::children(&conn, summary.root_folder_id)
            .unwrap()
            .try_into()
            .unwrap();
        let [ticket] = items::in_folder(&conn, trips.id)
            .unwrap()
            .try_into()
            .unwrap();

        std::fs::remove_file(library.join("Trips/ticket.png")).unwrap();
        walk::reconcile(&conn).unwrap();

        assert!(
            detail_of(&conn, ticket.id, &base).unwrap().is_none(),
            "the item is gone"
        );
        let was = last_path(&conn, ticket.id).unwrap().unwrap();
        assert!(
            was.ends_with("ticket.png") && was.contains("Trips"),
            "{was}"
        );
        assert_eq!(last_path(&conn, 9_999).unwrap(), None);
    }

    #[test]
    fn a_selection_copies_as_every_file_in_its_order_and_a_gone_one_stops_it() {
        let base = scratch("commands", "copy-items");
        let app = app_dir(&base);
        let library = base.join("Pictures");
        std::fs::create_dir_all(library.join("Cairo")).unwrap();
        std::fs::write(library.join("Cairo/a.jpg"), "a").unwrap();
        std::fs::write(library.join("Cairo/b.jpg"), "b").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let cairo = folders::child_id(&conn, summary.root_folder_id, "Cairo")
            .unwrap()
            .unwrap();
        let [a, b] = items::in_folder(&conn, cairo)
            .unwrap()
            .try_into()
            .unwrap_or_else(|_| panic!("two files in Cairo"));

        let paths = item_abs_paths(&conn, &[b.id, a.id]).unwrap();
        let names: Vec<_> = paths.iter().map(|path| path.file_name().unwrap()).collect();
        assert_eq!(names, ["b.jpg", "a.jpg"]);
        assert!(paths.iter().all(|path| path.starts_with(&library)));
        assert!(item_abs_paths(&conn, &[a.id, 999]).is_err());
    }

    #[test]
    fn copied_paths_are_one_full_path_to_a_line_and_need_no_drive() {
        let base = scratch("commands", "copy-paths");
        let app = app_dir(&base);
        let library = base.join("Pictures");
        std::fs::create_dir_all(library.join("Cairo")).unwrap();
        std::fs::write(library.join("Cairo/a.jpg"), "a").unwrap();
        std::fs::write(library.join("Cairo/b.jpg"), "b").unwrap();
        let conn = conn();
        let root = format!("{}/Pictures", base.display());
        register(&conn, Path::new(&root), &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let cairo = folders::child_id(&conn, summary.root_folder_id, "Cairo")
            .unwrap()
            .unwrap();
        let [a, b] = items::in_folder(&conn, cairo)
            .unwrap()
            .try_into()
            .unwrap_or_else(|_| panic!("two files in Cairo"));

        let expected = |name: &str| {
            let path: PathBuf = library.join("Cairo").join(name).components().collect();
            path.to_string_lossy().into_owned()
        };
        let text = item_paths_text(&conn, &[b.id, a.id]).unwrap();
        assert_eq!(
            text,
            format!("{}\r\n{}", expected("b.jpg"), expected("a.jpg"))
        );
        assert_eq!(item_paths_text(&conn, &[a.id]).unwrap(), expected("a.jpg"));
        #[cfg(windows)]
        assert!(!text.contains('/'), "{text} keeps a forward slash");

        std::fs::remove_dir_all(&library).unwrap();
        assert_eq!(item_paths_text(&conn, &[b.id, a.id]).unwrap(), text);
        assert!(item_paths_text(&conn, &[a.id, 999]).is_err());
    }

    #[test]
    fn an_items_detail_names_its_file_and_every_folder_down_to_it() {
        let base = scratch("commands", "detail");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("Trips/Cairo")).unwrap();
        std::fs::write(library.join("Trips/Cairo/pyramid.jpg"), "abc").unwrap();
        let conn = conn();
        let root = library.to_str().unwrap();
        register_source(&conn, root, SourceKind::Library, Some("Pictures"), &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let id: i64 = conn
            .query_row("SELECT id FROM item", [], |r| r.get(0))
            .unwrap();
        let thumbs = base.join("thumbs");

        let detail = detail_of(&conn, id, &thumbs).unwrap().unwrap();
        assert_eq!(
            PathBuf::from(&detail.path),
            library.join("Trips").join("Cairo").join("pyramid.jpg")
        );
        let titles: Vec<_> = detail.folders.iter().map(|c| c.title.as_str()).collect();
        assert_eq!(
            titles,
            ["Pictures", "Trips", "Cairo"],
            "the source by its title, then each folder"
        );
        assert_eq!(
            detail.folders.last().map(|c| c.id),
            Some(detail.row.folder_id)
        );
        assert_eq!(detail.source_kind, SourceKind::Library);

        items::retire(&conn, id).unwrap();
        assert_eq!(
            detail_of(&conn, id, &thumbs).unwrap(),
            None,
            "a trashed item is gone"
        );
    }

    #[test]
    fn items_details_come_in_the_order_asked_with_nothing_for_one_gone() {
        let base = scratch("commands", "details");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("Cairo")).unwrap();
        std::fs::write(library.join("Cairo/pyramid.jpg"), "abc").unwrap();
        std::fs::write(library.join("Cairo/sphinx.jpg"), "abcd").unwrap();
        let conn = conn();
        let root = library.to_str().unwrap();
        register_source(&conn, root, SourceKind::Library, Some("Pictures"), &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let id = |name: &str| -> i64 {
            conn.query_row("SELECT id FROM item WHERE disk_name = ?1", [name], |r| {
                r.get(0)
            })
            .unwrap()
        };
        let (pyramid, sphinx) = (id("pyramid.jpg"), id("sphinx.jpg"));
        let thumbs = base.join("thumbs");

        let names = |found: Vec<Option<ItemDetail>>| -> Vec<Option<String>> {
            found
                .into_iter()
                .map(|one| one.map(|detail| detail.row.disk_name))
                .collect()
        };
        assert_eq!(
            names(details_of(&conn, &[sphinx, pyramid], &thumbs).unwrap()),
            [
                Some("sphinx.jpg".to_owned()),
                Some("pyramid.jpg".to_owned())
            ]
        );
        items::retire(&conn, sphinx).unwrap();
        assert_eq!(
            names(details_of(&conn, &[sphinx, pyramid, -1], &thumbs).unwrap()),
            [None, Some("pyramid.jpg".to_owned()), None]
        );
    }
}
