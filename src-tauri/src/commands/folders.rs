use std::path::PathBuf;

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use super::{AppState, described, run};
use crate::db::folders;
use crate::db::items;
use crate::db::journal;
use crate::error::{AppError, Reason, Result};
use crate::fs::acts::{self, Batch};
use crate::fs::fill::{self, Filled, Filling};
use crate::fs::folders::asked::{AskedFolder, ToDelete};
use crate::fs::folders::{self as fs_folders, Contents, DeleteReport, Discard};
use crate::fs::paths;
use crate::jobs;

/// A folder's own directory in Explorer.
#[tauri::command]
pub async fn reveal_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<()> {
    let dir = run(&state, move |conn| folder_to_reveal(conn, folder_id)).await?;
    app.opener()
        .reveal_item_in_dir(dir)
        .map_err(AppError::invalid)
}

/// The file that kept a folder from being deleted, selected in Explorer; the folder itself when
/// nothing keeps it any more.
#[tauri::command]
pub async fn reveal_held(app: AppHandle, state: State<'_, AppState>, folder_id: i64) -> Result<()> {
    let path = run(&state, move |conn| {
        let dir = folder_to_reveal(conn, folder_id)?;
        Ok(fs_folders::first_unseen(&dir)?.unwrap_or(dir))
    })
    .await?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(AppError::invalid)
}

/// Where a folder is on disk; a folder the index has retired has nowhere to show.
pub fn folder_to_reveal(conn: &Connection, folder_id: i64) -> Result<PathBuf> {
    if !folders::is_live(conn, folder_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    paths::folder_dir(conn, folder_id)
}

/// A folder the app made, and the batch that undoes it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderMade {
    pub folder_id: i64,
    pub batch: Batch,
}

/// A new folder inside another, on disk and in the index. DECISIONS.md "Undo".
#[tauri::command]
pub async fn create_folder(
    state: State<'_, AppState>,
    parent_id: i64,
    title: String,
) -> Result<FolderMade> {
    run(&state, move |conn| {
        let batch_id = journal::new_batch();
        let folder_id = fs_folders::create(conn, parent_id, &title, &batch_id)?;
        Ok(FolderMade {
            folder_id,
            batch: acts::describe(conn, &batch_id)?,
        })
    })
    .await
}

/// A new folder with what the picker was asked about put in it, as one act; files going to it from
/// another drive are a job. DECISIONS.md "A new folder while moving".
#[tauri::command]
pub async fn fill_new_folder(
    state: State<'_, AppState>,
    parent_id: i64,
    title: String,
    filling: Filling,
) -> Result<Filled> {
    run(&state, move |conn| {
        start_fill(conn, parent_id, &title, &filling)
    })
    .await
}

pub fn start_fill(
    conn: &Connection,
    parent_id: i64,
    title: &str,
    filling: &Filling,
) -> Result<Filled> {
    let batch_id = journal::new_batch();
    fill::fill(
        conn,
        parent_id,
        title,
        filling,
        &batch_id,
        jobs::enqueue_move_under,
    )
}

/// A folder renamed on disk; the batch that undoes it, or nothing when the name did not change.
#[tauri::command]
pub async fn rename_folder(
    state: State<'_, AppState>,
    folder_id: i64,
    title: String,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        let batch_id = journal::new_batch();
        let changed = fs_folders::rename(conn, folder_id, &title, &batch_id)?;
        described(conn, changed, &batch_id)
    })
    .await
}

/// A folder moved into another with everything in it; the batch that undoes it, or nothing when it
/// was already there.
#[tauri::command]
pub async fn move_folder(
    state: State<'_, AppState>,
    folder_id: i64,
    parent_id: i64,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        let batch_id = journal::new_batch();
        let moved = fs_folders::move_into(conn, folder_id, parent_id, &batch_id)?;
        described(conn, moved, &batch_id)
    })
    .await
}

/// How many files are at or below a folder.
#[tauri::command]
pub async fn folder_file_count(state: State<'_, AppState>, folder_id: i64) -> Result<u32> {
    run(&state, move |conn| {
        Ok(items::live_under(conn, folder_id)?.len() as u32)
    })
    .await
}

/// What the question about deleting a folder says and covers; an empty folder is asked nothing.
/// Asked `again`, each file is opened to be read.
#[tauri::command]
pub async fn folder_to_delete(
    state: State<'_, AppState>,
    folder_id: i64,
    again: bool,
) -> Result<ToDelete> {
    run(&state, move |conn| ToDelete::now(conn, folder_id, again)).await
}

/// What deleting a folder did, the batch that undoes it, and why it `stopped` early, if it did; for
/// one holding more files than a delete sends at once, the job that deletes it; or that nothing was
/// deleted, since the folder holds a file it was not asked about.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum FolderDeleted {
    Done {
        batch: Option<Batch>,
        report: Box<DeleteReport>,
        stopped: Option<Reason>,
    },
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
    },
    Unasked,
}

/// A folder deleted; one that holds files needs `contents` to say where they go. One whose files go
/// to the Recycle Bin, more of them than a delete sends at once, is deleted as a job. With what was
/// `asked` about, by its question or for a Retry, nothing is deleted once it holds any other file.
#[tauri::command]
pub async fn delete_folder(
    state: State<'_, AppState>,
    folder_id: i64,
    contents: Option<Contents>,
    asked: Option<AskedFolder>,
) -> Result<FolderDeleted> {
    run(&state, move |conn| {
        start_folder_delete(conn, folder_id, contents, asked.as_ref())
    })
    .await
}

pub fn start_folder_delete(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
    asked: Option<&AskedFolder>,
) -> Result<FolderDeleted> {
    if let Some(discard) = contents.and_then(Discard::of)
        && folders::is_live(conn, folder_id)?
    {
        let held = items::live_under(conn, folder_id)?.len();
        if held > crate::jobs::kinds::AT_ONCE {
            let started = match asked {
                None => Some(jobs::enqueue_delete_folder(conn, folder_id, discard)?),
                Some(asked) => jobs::enqueue_delete_folder_asked(conn, folder_id, discard, asked)?,
            };
            return Ok(
                started.map_or(FolderDeleted::Unasked, |job_id| FolderDeleted::Started {
                    job_id,
                }),
            );
        }
    }
    let batch_id = journal::new_batch();
    let done = match asked {
        None => fs_folders::delete(conn, folder_id, contents, &batch_id)?,
        Some(asked) => {
            match fs_folders::delete_asked(conn, folder_id, contents, &batch_id, asked)? {
                Some(done) => done,
                None => return Ok(FolderDeleted::Unasked),
            }
        }
    };
    let batch = journal::batch(conn, &batch_id)
        .and_then(|rows| described(conn, !rows.is_empty(), &batch_id))
        .unwrap_or_else(|_| done.unnamed(&batch_id));
    Ok(FolderDeleted::Done {
        batch,
        report: Box::new(done.report),
        stopped: done.stopped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::sources::source_summaries;
    use crate::commands::tests::{app_dir, register};
    use crate::fs::walk;
    use crate::testing::{conn, scratch};

    #[test]
    fn a_folder_shows_where_it_is_until_the_index_retires_it() {
        let base = scratch("commands", "reveal-folder");
        let app = app_dir(&base);
        let library = base.join("library");
        std::fs::create_dir_all(library.join("Trips")).unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let [trips] = folders::children(&conn, summary.root_folder_id)
            .unwrap()
            .try_into()
            .unwrap();
        assert_eq!(
            folder_to_reveal(&conn, trips.id).unwrap(),
            library.join("Trips")
        );

        std::fs::remove_dir_all(library.join("Trips")).unwrap();
        walk::reconcile(&conn).unwrap();
        assert!(folder_to_reveal(&conn, trips.id).is_err());
    }
}
