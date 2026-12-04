//! The command boundary: each command opens a connection on a blocking thread,
//! calls a plain function, and returns. DEVELOPMENT.md "The command boundary".

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, PoisonError};

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use crate::db::details::{self, FolderDetail};
use crate::db::folders::{self, FolderEntry, FolderNode};
use crate::db::in_transaction;
use crate::db::items::{self, ItemDetail, ItemRow, Scrub, Sort};
use crate::db::jobs::{self as job_table, Failure};
use crate::db::journal;
use crate::db::keys;
use crate::db::search::{self, FolderMatch};
use crate::db::sources::{self, Refusal, Source, SourceKind};
use crate::db::suggest::{self, Suggestion};
use crate::db::tags::{self, EffectiveTag};
use crate::db::vocabulary::{self, KeyClashFor, Vocabulary};
use crate::error::{AppError, Reason, Result};
use crate::fs::acts::{self, Batch};
use crate::fs::backups::{self, Backup, Forgets, Restored, Shelf, Shelved, Taken};
use crate::fs::binless::{self, BinlessDrive, GoneReport};
use crate::fs::clipboard;
use crate::fs::empty::{self, Counted, ToEmpty};
use crate::fs::export::{self, Naming, Plan, Scope};
use crate::fs::folders::{self as fs_folders, Contents, DeleteReport, Discard};
use crate::fs::items::{self as fs_items, MoveReport};
use crate::fs::paste::{self, Carried, CopyRefusal};
use crate::fs::redo;
use crate::fs::trash::{self, Looked, Origin, RestoreReport, TrashReport, Trashed};
use crate::fs::undo::{self, Undoing};
use crate::fs::{paths, sanitize};
use crate::jobs::{self, JobQueue, Progress};
use crate::media::scrub;
use crate::query::{self, QueryFault, QueryTerm, Reading};

pub struct AppState {
    pub db: PathBuf,
    pub thumbs: PathBuf,
    pub queue: Arc<JobQueue>,
    pub backups: Shelf,
}

/// How far a restore has got, from 0 to 100, as its row's bar shows it.
pub const RESTORE_PROGRESS_EVENT: &str = "restore-progress";

/// The launch's backup has ended, taken, refused or not due, so a list showing it writing is stale.
pub const BACKUPS_CHANGED_EVENT: &str = "backups-changed";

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

/// What the system's pickers are titled, and the zip filter's name, in Windows' own words.
const ADD_SOURCE: &str = "Add Source";
const EXPORT_TO_ZIP: &str = "Export to Zip";
const ZIP_FILES: &str = "Zip files (*.zip)";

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

/// The batch an act wrote, described, or nothing when the act changed nothing.
fn described(conn: &Connection, changed: bool, batch_id: &str) -> Result<Option<Batch>> {
    changed.then(|| acts::describe(conn, batch_id)).transpose()
}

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

/// What sending files to the trash did, and the batch that undoes it when anything went; or, for
/// more than a delete sends at once, the job that sends them.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum ItemsTrashed {
    Done {
        batch: Option<Batch>,
        report: TrashReport,
    },
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
    },
}

/// Files sent to the Recycle Bin, out of their folders, until taken back; one the bin will not take
/// stays where it was. More than a delete sends at once go as a job, still one batch, whose end
/// counts the `asked` files of the same selection left to the question about a drive with no bin.
#[tauri::command]
pub async fn trash_items(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    asked: u32,
) -> Result<ItemsTrashed> {
    run(&state, move |conn| start_trash(conn, &item_ids, asked)).await
}

pub fn start_trash(conn: &Connection, item_ids: &[i64], asked: u32) -> Result<ItemsTrashed> {
    if item_ids.len() > crate::jobs::kinds::AT_ONCE {
        let job_id = jobs::enqueue_trash(conn, item_ids, asked)?;
        return Ok(ItemsTrashed::Started { job_id });
    }
    let batch_id = journal::new_batch();
    let report = trash::trash_items(conn, item_ids, &batch_id)?;
    Ok(ItemsTrashed::Done {
        batch: described(conn, report.trashed > 0, &batch_id)?,
        report,
    })
}

/// Which of these files are on a drive with no Recycle Bin, under each drive, for Delete to ask
/// about before it sends the rest.
#[tauri::command]
pub async fn binless_items(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
) -> Result<Vec<BinlessDrive>> {
    run(&state, move |conn| binless::among(conn, &item_ids)).await
}

/// The files at or below a folder on a drive with no Recycle Bin, for its delete to ask about.
#[tauri::command]
pub async fn binless_under(
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<Vec<BinlessDrive>> {
    run(&state, move |conn| binless::under(conn, folder_id)).await
}

/// What deleting files outright did; or, for more than a delete sends at once, the job that
/// deletes them.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum ItemsGone {
    Done {
        report: GoneReport,
    },
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
    },
}

/// Files on a drive with no Recycle Bin deleted outright, once asked; nothing can undo it. More
/// than a delete sends at once go as a job, whose end names the `drives` as the question did.
#[tauri::command]
pub async fn delete_for_good(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    drives: Vec<String>,
) -> Result<ItemsGone> {
    run(&state, move |conn| start_for_good(conn, &item_ids, &drives)).await
}

pub fn start_for_good(conn: &Connection, item_ids: &[i64], drives: &[String]) -> Result<ItemsGone> {
    if item_ids.len() > crate::jobs::kinds::AT_ONCE {
        let job_id = jobs::enqueue_for_good(conn, item_ids, drives)?;
        return Ok(ItemsGone::Started { job_id });
    }
    Ok(ItemsGone::Done {
        report: binless::delete_items(conn, item_ids)?,
    })
}

/// The files in the Trash as Empty Trash… asks about them, and what they weigh.
#[tauri::command]
pub async fn trash_to_empty(state: State<'_, AppState>) -> Result<ToEmpty> {
    run(&state, empty::to_empty).await
}

/// Permanently deletes, from the Recycle Bin, the files counted that are still in the Trash, as a
/// job whose line counts them as it goes; nothing can undo it, nor cancel it.
#[tauri::command]
pub async fn empty_trash(state: State<'_, AppState>, counted: Vec<Counted>) -> Result<i64> {
    run(&state, move |conn| jobs::enqueue_empty(conn, counted)).await
}

/// What restoring files did, and the batch that undoes it when anything came back.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ItemsRestored {
    pub batch: Option<Batch>,
    pub report: RestoreReport,
}

/// Files out of the trash: each into the folder it left, or all into `folder_id` when one is given.
#[tauri::command]
pub async fn restore_items(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    folder_id: Option<i64>,
) -> Result<ItemsRestored> {
    run(&state, move |conn| {
        let batch_id = journal::new_batch();
        let report = trash::restore_items(conn, &item_ids, folder_id, &batch_id)?;
        Ok(ItemsRestored {
            batch: described(conn, report.restored > 0, &batch_id)?,
            report,
        })
    })
    .await
}

/// How many files are at or below a folder: none, and deleting it asks nothing.
#[tauri::command]
pub async fn folder_file_count(state: State<'_, AppState>, folder_id: i64) -> Result<u32> {
    run(&state, move |conn| {
        Ok(items::live_under(conn, folder_id)?.len() as u32)
    })
    .await
}

/// What deleting a folder did, and the batch that undoes whatever of it happened; or, for one
/// holding more files than a delete sends at once, the job that deletes it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum FolderDeleted {
    Done {
        batch: Option<Batch>,
        report: DeleteReport,
    },
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
    },
}

/// A folder deleted; one that holds files needs `contents` to say where they go. One whose files go
/// to the Recycle Bin, more of them than a delete sends at once, is deleted as a job.
#[tauri::command]
pub async fn delete_folder(
    state: State<'_, AppState>,
    folder_id: i64,
    contents: Option<Contents>,
) -> Result<FolderDeleted> {
    run(&state, move |conn| {
        start_folder_delete(conn, folder_id, contents)
    })
    .await
}

pub fn start_folder_delete(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
) -> Result<FolderDeleted> {
    if let Some(discard) = contents.and_then(Discard::of)
        && folders::is_live(conn, folder_id)?
    {
        let held = items::live_under(conn, folder_id)?.len();
        if held > crate::jobs::kinds::AT_ONCE {
            let job_id = jobs::enqueue_delete_folder(conn, folder_id, discard, held)?;
            return Ok(FolderDeleted::Started { job_id });
        }
    }
    let batch_id = journal::new_batch();
    let report = fs_folders::delete(conn, folder_id, contents, &batch_id)?;
    let journalled = !journal::batch(conn, &batch_id)?.is_empty();
    Ok(FolderDeleted::Done {
        batch: described(conn, journalled, &batch_id)?,
        report,
    })
}

/// Reverses whatever the app did last, in this session or an earlier one; one that moves files
/// back between drives is a job.
#[tauri::command]
pub async fn undo_last(state: State<'_, AppState>) -> Result<Option<Undoing>> {
    run(&state, |conn| {
        undo::undo_last_or_queue(conn, |batch, into| jobs::enqueue_undo(conn, batch, into))
    })
    .await
}

/// Reverses one batch by id, as a notice offering Undo names it; one that moves files back between
/// drives is a job.
#[tauri::command]
pub async fn undo_batch(state: State<'_, AppState>, batch_id: String) -> Result<Undoing> {
    run(&state, move |conn| {
        undo::undo_batch_or_queue(conn, &batch_id, |batch, into| {
            jobs::enqueue_undo(conn, batch, into)
        })
    })
    .await
}

/// The act an undo would take back, the one named or the newest, while anything is left of it.
#[tauri::command]
pub async fn act_to_undo(
    state: State<'_, AppState>,
    batch_id: Option<String>,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        undo::act_to_undo(conn, batch_id.as_deref())
    })
    .await
}

/// Carries out again what the last undo took back, until a new act is journalled; one that moves
/// files between drives is a job.
#[tauri::command]
pub async fn redo_last(state: State<'_, AppState>) -> Result<Option<Undoing>> {
    run(&state, |conn| {
        redo::redo_last_or_queue(conn, |batch, into| jobs::enqueue_redo(conn, batch, into))
    })
    .await
}

/// Carries out again one batch an undo took back, as the line after that undo names it; one that
/// moves files between drives is a job.
#[tauri::command]
pub async fn redo_batch(state: State<'_, AppState>, batch_id: String) -> Result<Undoing> {
    run(&state, move |conn| {
        redo::redo_batch_or_queue(conn, &batch_id, |batch, into| {
            jobs::enqueue_redo(conn, batch, into)
        })
    })
    .await
}

/// The act a redo would carry out again, the one named or the last undone, while any is left.
#[tauri::command]
pub async fn act_to_redo(
    state: State<'_, AppState>,
    batch_id: Option<String>,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        redo::act_to_redo(conn, batch_id.as_deref())
    })
    .await
}

/// Whether the redo still holds the act a line after an undo offers Redo for.
#[tauri::command]
pub async fn can_redo(state: State<'_, AppState>, batch_id: String) -> Result<bool> {
    run(&state, move |conn| redo::can_redo(conn, &batch_id)).await
}

/// Whether the act a line offers Undo for is still in the journal.
#[tauri::command]
pub async fn can_undo(state: State<'_, AppState>, batch_id: String) -> Result<bool> {
    run(&state, move |conn| undo::can_undo(conn, &batch_id)).await
}

/// What came of asking for a copy: a job started, a refusal of the whole, or nothing to bring.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum CopyStart {
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
        to: String,
        carried: Carried,
    },
    Refused {
        why: CopyRefusal,
    },
    Empty,
}

/// What the clipboard holds that Paste would bring in, read each time a menu opens; nothing when
/// it holds no files. DECISIONS.md "Bringing files in".
#[tauri::command]
pub async fn clipboard_files() -> Result<Option<Carried>> {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(list) = clipboard::file_list()? else {
            return Ok(None);
        };
        let carried = paste::carried(&list);
        Ok((carried.files + carried.folders > 0).then_some(carried))
    })
    .await?
}

/// What a drag from Explorer carries, counted as the ghost says it.
#[tauri::command]
pub async fn count_carried(paths: Vec<String>) -> Result<Carried> {
    tauri::async_runtime::spawn_blocking(move || {
        let entries: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        Ok(paste::carried(&entries))
    })
    .await?
}

/// The clipboard's files copied into a folder, as a job.
#[tauri::command]
pub async fn paste_files(state: State<'_, AppState>, folder_id: i64) -> Result<CopyStart> {
    run(&state, move |conn| {
        let entries = clipboard::file_list()?.unwrap_or_default();
        start_copy(conn, folder_id, &entries)
    })
    .await
}

/// Files dropped from Explorer copied into a folder, as a job. A drop is always a copy.
#[tauri::command]
pub async fn drop_files(
    state: State<'_, AppState>,
    folder_id: i64,
    paths: Vec<String>,
) -> Result<CopyStart> {
    run(&state, move |conn| {
        let entries: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        start_copy(conn, folder_id, &entries)
    })
    .await
}

/// A copy refused whole is refused before anything is queued; anything else is queued.
pub fn start_copy(conn: &Connection, folder_id: i64, entries: &[PathBuf]) -> Result<CopyStart> {
    let carried = paste::carried(entries);
    if carried.files + carried.folders == 0 {
        return Ok(CopyStart::Empty);
    }
    Ok(match paste::check(conn, folder_id, entries)? {
        Err(why) => CopyStart::Refused { why },
        Ok(to) => CopyStart::Started {
            job_id: jobs::enqueue_copy(conn, folder_id, entries)?,
            to,
            carried,
        },
    })
}

/// Stops a copy after the file in hand; what came in stays, as one batch with its Undo.
#[tauri::command]
pub async fn cancel_copy(state: State<'_, AppState>, job_id: i64) -> Result<bool> {
    let conn = crate::db::open(&state.db)?;
    state.queue.cancel_copy(&conn, job_id)
}

/// Stops a move between drives after the file in hand; what went stays, as one batch with its
/// Undo.
#[tauri::command]
pub async fn cancel_move(state: State<'_, AppState>, job_id: i64) -> Result<bool> {
    let conn = crate::db::open(&state.db)?;
    state.queue.cancel_move(&conn, job_id)
}

/// Stops a delete after the file in hand; each file is in the Recycle Bin or where it was, and
/// what went is one batch with its Undo. Empty Trash is never stopped.
#[tauri::command]
pub async fn cancel_delete(state: State<'_, AppState>, job_id: i64) -> Result<bool> {
    let conn = crate::db::open(&state.db)?;
    state.queue.cancel_delete(&conn, job_id)
}

/// What an export of a branch or a set would hold, read before the save dialog opens.
/// DECISIONS.md "Exporting a zip".
#[tauri::command]
pub async fn export_plan(state: State<'_, AppState>, scope: Scope) -> Result<Plan> {
    run(&state, move |conn| export::plan(conn, &scope)).await
}

/// Where Windows' save dialog said the zip goes, or that a name chosen there is taken: the dialog
/// asks before replacing a name and cannot be told not to, so a Yes is refused here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum ZipPick {
    Cancelled,
    Taken {
        zip: String,
        place: String,
    },
    Picked {
        path: String,
        zip: String,
        place: String,
        dir: String,
    },
}

/// The system's own save dialog, named after what is exported, in the last export's folder or
/// Documents.
#[tauri::command]
pub async fn pick_export_zip(app: AppHandle, name: String, dir: Option<String>) -> Result<ZipPick> {
    let start = dir
        .map(PathBuf::from)
        .filter(|dir| dir.is_dir())
        .or_else(|| app.path().document_dir().ok());
    let mut dialog = app
        .dialog()
        .file()
        .set_title(EXPORT_TO_ZIP)
        .set_file_name(sanitize::file_name(&format!("{name}.zip")))
        .add_filter(ZIP_FILES, &["zip"]);
    if let Some(start) = start {
        dialog = dialog.set_directory(start);
    }
    let (tx, rx) = std::sync::mpsc::channel();
    dialog.save_file(move |picked| {
        let _ = tx.send(picked);
    });
    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await?
        .map_err(AppError::invalid)?;
    let Some(picked) = picked else {
        return Ok(ZipPick::Cancelled);
    };
    Ok(zip_pick(picked.into_path().map_err(AppError::invalid)?))
}

/// A path the dialog gave, ending in `.zip`, and whether something already has that name.
pub fn zip_pick(path: PathBuf) -> ZipPick {
    let zipped = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"));
    let path = if zipped {
        path
    } else {
        let mut named = path.into_os_string();
        named.push(".zip");
        PathBuf::from(named)
    };
    let (zip, place, dir) = jobs::named(&path);
    if std::fs::symlink_metadata(&path).is_ok() {
        return ZipPick::Taken { zip, place };
    }
    ZipPick::Picked {
        path: path.to_string_lossy().into_owned(),
        zip,
        place,
        dir,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum ExportStart {
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
    },
    Taken {
        zip: String,
        place: String,
    },
}

/// Queues the export, unless its zip's name was taken since the dialog closed.
#[tauri::command]
pub async fn start_export(
    state: State<'_, AppState>,
    scope: Scope,
    naming: Naming,
    path: String,
) -> Result<ExportStart> {
    run(&state, move |conn| {
        let dest = PathBuf::from(path);
        if std::fs::symlink_metadata(&dest).is_ok() {
            let (zip, place, _) = jobs::named(&dest);
            return Ok(ExportStart::Taken { zip, place });
        }
        Ok(ExportStart::Started {
            job_id: jobs::enqueue_export(conn, &scope, naming, &dest)?,
        })
    })
    .await
}

/// Stops an export, waiting or running; nothing of its zip is left.
#[tauri::command]
pub async fn cancel_export(state: State<'_, AppState>, job_id: i64) -> Result<bool> {
    let conn = crate::db::open(&state.db)?;
    state.queue.cancel_export(&conn, job_id)
}

/// A file outside the library selected in Explorer, as a copy that left it there reports it.
#[tauri::command]
pub async fn reveal_path(app: AppHandle, path: String) -> Result<()> {
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(AppError::invalid)
}

/// The walk the app runs at launch, aimed at one folder and everything under it.
#[tauri::command]
pub async fn read_folder_again(state: State<'_, AppState>, folder_id: i64) -> Result<()> {
    run(&state, move |conn| {
        jobs::enqueue_folder_walk(conn, folder_id)
    })
    .await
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

#[tauri::command]
pub async fn folder_children(
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<Vec<FolderNode>> {
    run(&state, move |conn| folders::children(conn, folder_id)).await
}

/// Every live folder in the library, for a picker that shows the whole tree and filters it.
#[tauri::command]
pub async fn list_folders(state: State<'_, AppState>) -> Result<Vec<FolderEntry>> {
    run(&state, folders::every_live).await
}

#[tauri::command]
pub async fn folder_items(
    state: State<'_, AppState>,
    folder_id: i64,
    sort: Sort,
) -> Result<Vec<ItemRow>> {
    let thumbs = state.thumbs.clone();
    run(&state, move |conn| {
        Ok(with_thumbnails(
            items::in_folder_sorted(conn, folder_id, &sort)?,
            &thumbs,
        ))
    })
    .await
}

/// Every file at or below a folder with only what the selection bar reads, since none is drawn.
#[tauri::command]
pub async fn folder_branch_files(
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<Vec<items::BranchFile>> {
    run(&state, move |conn| items::branch_files(conn, folder_id)).await
}

#[tauri::command]
pub async fn sorting_items(state: State<'_, AppState>, sort: Sort) -> Result<Vec<ItemRow>> {
    let thumbs = state.thumbs.clone();
    run(&state, move |conn| {
        Ok(with_thumbnails(items::in_sorting(conn, &sort)?, &thumbs))
    })
    .await
}

/// A folder or a source marked a favourite place, or not.
#[tauri::command]
pub async fn set_folder_favorite(
    state: State<'_, AppState>,
    folder_id: i64,
    favorite: bool,
) -> Result<()> {
    run(&state, move |conn| {
        folders::set_favorite(conn, folder_id, favorite)
    })
    .await
}

/// Everything a folder's band shows, or nothing once the folder has gone.
#[tauri::command]
pub async fn folder_detail(
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<Option<FolderDetail>> {
    let thumbs = state.thumbs.clone();
    run(&state, move |conn| {
        folder_detail_with(conn, folder_id, &thumbs)
    })
    .await
}

pub fn folder_detail_with(
    conn: &Connection,
    folder_id: i64,
    thumbs: &Path,
) -> Result<Option<FolderDetail>> {
    let mut detail = details::detail(conn, folder_id)?;
    if let Some(detail) = &mut detail {
        detail.cover = detail
            .cover_uuid
            .as_deref()
            .and_then(|uuid| thumb_of(uuid, thumbs));
    }
    Ok(detail)
}

#[tauri::command]
pub async fn set_folder_status(
    state: State<'_, AppState>,
    folder_id: i64,
    status: Option<details::FolderStatus>,
) -> Result<()> {
    run(&state, move |conn| {
        details::set_status(conn, folder_id, status)
    })
    .await
}

#[tauri::command]
pub async fn set_folder_note(
    state: State<'_, AppState>,
    folder_id: i64,
    note: Option<String>,
) -> Result<()> {
    run(&state, move |conn| {
        details::set_note(conn, folder_id, note.as_deref())
    })
    .await
}

/// What the cover can be: every picture at or below the folder, the one standing in first.
#[tauri::command]
pub async fn folder_cover_choices(
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<Vec<details::CoverChoice>> {
    let thumbs = state.thumbs.clone();
    run(&state, move |conn| {
        let mut choices = details::cover_choices(conn, folder_id)?;
        for choice in &mut choices {
            choice.thumb = thumb_of(&choice.uuid, &thumbs);
        }
        Ok(choices)
    })
    .await
}

#[tauri::command]
pub async fn set_folder_cover(
    state: State<'_, AppState>,
    folder_id: i64,
    item_id: Option<i64>,
) -> Result<()> {
    run(&state, move |conn| {
        details::set_cover(conn, folder_id, item_id)
    })
    .await
}

/// The tags the library has that begin with what is being typed in a tag field.
#[tauri::command]
pub async fn tag_offers(state: State<'_, AppState>, typed: String) -> Result<Vec<tags::TagOffer>> {
    run(&state, move |conn| tags::tag_offers(conn, &typed)).await
}

/// Every file below the folder takes the tag too, in the same transaction.
#[tauri::command]
pub async fn add_folder_tag(
    state: State<'_, AppState>,
    folder_id: i64,
    value: String,
) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::add_folder_tag(tx, folder_id, &value))
    })
    .await
}

#[tauri::command]
pub async fn remove_folder_tag(
    state: State<'_, AppState>,
    folder_id: i64,
    tag_id: i64,
) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::remove_folder_tag(tx, folder_id, tag_id))
    })
    .await
}

/// The keys labels already use, for the key half of a label being added.
#[tauri::command]
pub async fn label_key_offers(
    state: State<'_, AppState>,
    typed: String,
) -> Result<Vec<tags::LabelOffer>> {
    run(&state, move |conn| tags::label_key_offers(conn, &typed)).await
}

/// The values a key already has, for the value half.
#[tauri::command]
pub async fn label_value_offers(
    state: State<'_, AppState>,
    key: String,
    typed: String,
) -> Result<Vec<tags::LabelOffer>> {
    run(&state, move |conn| {
        tags::label_value_offers(conn, &key, &typed)
    })
    .await
}

/// A label, or a new value for the key the folder has; everything below takes it too.
#[tauri::command]
pub async fn set_folder_label(
    state: State<'_, AppState>,
    folder_id: i64,
    key: String,
    value: String,
) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| {
            tags::set_folder_label(tx, folder_id, &key, &value)
        })
    })
    .await
}

/// A favourite place as navigation's group shows it: the way down to it, the files directly in
/// it, and whether its source can be read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FavouritePlace {
    pub folder_id: i64,
    pub source_id: i64,
    /// From the source's own folder, by the source's title, down to the place.
    pub path: Vec<folders::Crumb>,
    pub item_count: i64,
    /// Every live file at or below it.
    pub all_count: i64,
    pub reachable: bool,
}

#[tauri::command]
pub async fn favourite_places(state: State<'_, AppState>) -> Result<Vec<FavouritePlace>> {
    run(&state, favourites).await
}

/// Every live favourite place, in name order.
pub fn favourites(conn: &Connection) -> Result<Vec<FavouritePlace>> {
    let mut places = folders::favourites(conn)?
        .into_iter()
        .map(|(folder_id, item_count)| {
            let source_id = folders::location(conn, folder_id)?.source_id;
            let reachable = sources::get(conn, source_id)?
                .is_some_and(|source| Path::new(&source.root).is_dir());
            Ok(FavouritePlace {
                folder_id,
                source_id,
                path: folders::ancestry(conn, folder_id)?,
                item_count,
                all_count: folders::subtree_count(conn, folder_id)?,
                reachable,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    places.sort_by_cached_key(|place| {
        place
            .path
            .last()
            .map(|crumb| crumb.title.to_lowercase())
            .unwrap_or_default()
    });
    Ok(places)
}

/// A digit bound to a folder, as navigation, Settings and a press read it: the way down to the
/// folder, the files directly in it, and whether it is gone or its source is away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DestinationKey {
    /// One digit, `0` to `9`.
    pub key: String,
    pub folder_id: i64,
    pub source_id: i64,
    /// From the source's own folder, by the source's title, down to the folder, gone or not.
    pub path: Vec<folders::Crumb>,
    pub item_count: i64,
    /// Every live file at or below it.
    pub all_count: i64,
    /// Retired by a delete or a walk; the key stays, since an undo can bring the folder back.
    pub gone: bool,
    pub reachable: bool,
}

#[tauri::command]
pub async fn destination_keys(state: State<'_, AppState>) -> Result<Vec<DestinationKey>> {
    run(&state, destination_key_list).await
}

/// Binds a key, taking it from any folder that held it; not journalled, as a favourite is not.
#[tauri::command]
pub async fn set_destination_key(
    state: State<'_, AppState>,
    key: String,
    folder_id: i64,
) -> Result<()> {
    run(&state, move |conn| keys::set(conn, &key, folder_id)).await
}

#[tauri::command]
pub async fn remove_destination_key(state: State<'_, AppState>, key: String) -> Result<()> {
    run(&state, move |conn| keys::remove(conn, &key)).await
}

/// Every bound key, 1 to 9 and then 0.
pub fn destination_key_list(conn: &Connection) -> Result<Vec<DestinationKey>> {
    keys::list(conn)?
        .into_iter()
        .map(|binding| {
            let source_id = folders::location(conn, binding.folder_id)?.source_id;
            let reachable = sources::get(conn, source_id)?
                .is_some_and(|source| Path::new(&source.root).is_dir());
            Ok(DestinationKey {
                key: binding.key,
                folder_id: binding.folder_id,
                source_id,
                path: folders::ancestry(conn, binding.folder_id)?,
                item_count: binding.item_count,
                all_count: folders::subtree_count(conn, binding.folder_id)?,
                gone: binding.gone,
                reachable,
            })
        })
        .collect()
}

/// Looks for each trashed file in the Recycle Bin, as the Trash opens: what was emptied from it
/// outside the app leaves the Trash, and what was put back from Explorer is restored.
#[tauri::command]
pub async fn look_in_bin(state: State<'_, AppState>) -> Result<Looked> {
    run(&state, trash::look_in_bin).await
}

/// What the trash holds, the most recent first, each with the folder it left.
#[tauri::command]
pub async fn trash_listing(state: State<'_, AppState>) -> Result<Vec<Trashed>> {
    let thumbs = state.thumbs.clone();
    run(&state, move |conn| {
        let mut held = trash::listing(conn)?;
        for one in &mut held {
            with_cached(&mut one.row, &thumbs);
        }
        Ok(held)
    })
    .await
}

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

/// What the library holds by kind, what waits in the Sorting Box and what the trash holds.
#[tauri::command]
pub async fn library_totals(state: State<'_, AppState>) -> Result<items::LibraryTotals> {
    run(&state, items::totals).await
}

#[tauri::command]
pub async fn item_tags(state: State<'_, AppState>, item_id: i64) -> Result<Vec<EffectiveTag>> {
    run(&state, move |conn| tags::item_effective_tags(conn, item_id)).await
}

/// A file takes a tag of its own, never a label; only the index changes, so its drive may be away.
#[tauri::command]
pub async fn add_item_tag(state: State<'_, AppState>, item_id: i64, value: String) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::add_item_tag(tx, item_id, &value))
    })
    .await
}

/// Takes one of a file's own tags off; what it inherits stays with the folder that holds it.
#[tauri::command]
pub async fn remove_item_tag(state: State<'_, AppState>, item_id: i64, tag_id: i64) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::remove_item_tag(tx, item_id, tag_id))
    })
    .await
}

/// What a set of files carries, and whose each tag is, in one read however many are checked.
#[tauri::command]
pub async fn selection_tag_coverage(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
) -> Result<tags::Coverage> {
    run(&state, move |conn| {
        tags::selection_tag_coverage(conn, &item_ids)
    })
    .await
}

/// A tag for every file in a set that lacks it, as one batch; nothing when they all carry it.
#[tauri::command]
pub async fn add_items_tag(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    value: String,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| {
            let batch_id = journal::new_batch();
            let added = tags::add_items_tag(tx, &item_ids, &value, &batch_id)?;
            described(tx, added > 0, &batch_id)
        })
    })
    .await
}

/// A tag off every file in a set that holds it as its own, as one batch; what a folder gives stays.
#[tauri::command]
pub async fn remove_items_tag(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    tag_id: i64,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| {
            let batch_id = journal::new_batch();
            let taken = tags::remove_items_tag(tx, &item_ids, tag_id, &batch_id)?;
            described(tx, taken > 0, &batch_id)
        })
    })
    .await
}

/// Every tag and label key in the library, with what carries each, for the tags screen.
#[tauri::command]
pub async fn list_tags(state: State<'_, AppState>) -> Result<Vocabulary> {
    run(&state, vocabulary::list_tags).await
}

/// One act on the vocabulary as one batch; nothing when it changed nothing.
async fn retag(
    state: &AppState,
    act: impl FnOnce(&Connection, &str) -> Result<bool> + Send + 'static,
) -> Result<Option<Batch>> {
    run(state, move |conn| {
        in_transaction(conn, |tx| {
            let batch_id = journal::new_batch();
            let changed = act(tx, &batch_id)?;
            described(tx, changed, &batch_id)
        })
    })
    .await
}

/// A tag renamed everywhere at once; refused onto one that exists, which `merge_tags` does.
#[tauri::command]
pub async fn rename_tag(
    state: State<'_, AppState>,
    tag_id: i64,
    value: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::rename_tag(conn, tag_id, &value, batch)
    })
    .await
}

#[tauri::command]
pub async fn merge_tags(
    state: State<'_, AppState>,
    from_id: i64,
    into_id: i64,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::merge_tags(conn, from_id, into_id, batch)
    })
    .await
}

#[tauri::command]
pub async fn delete_tag(state: State<'_, AppState>, tag_id: i64) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::delete_tag(conn, tag_id, batch)
    })
    .await
}

/// Every other key one cannot merge into, and why, for the field to refuse it.
#[tauri::command]
pub async fn label_key_clashes(
    state: State<'_, AppState>,
    key: String,
) -> Result<Vec<KeyClashFor>> {
    run(&state, move |conn| vocabulary::key_clashes(conn, &key)).await
}

#[tauri::command]
pub async fn rename_label_key(
    state: State<'_, AppState>,
    key: String,
    to: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::rename_key(conn, &key, &to, batch)
    })
    .await
}

#[tauri::command]
pub async fn merge_label_keys(
    state: State<'_, AppState>,
    key: String,
    into: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::merge_keys(conn, &key, &into, batch)
    })
    .await
}

#[tauri::command]
pub async fn delete_label_key(state: State<'_, AppState>, key: String) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::delete_key(conn, &key, batch)
    })
    .await
}

#[tauri::command]
pub async fn rename_label_value(
    state: State<'_, AppState>,
    tag_id: i64,
    value: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::rename_value(conn, tag_id, &value, batch)
    })
    .await
}

#[tauri::command]
pub async fn merge_label_values(
    state: State<'_, AppState>,
    from_id: i64,
    into_id: i64,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::merge_values(conn, from_id, into_id, batch)
    })
    .await
}

#[tauri::command]
pub async fn delete_label_value(state: State<'_, AppState>, tag_id: i64) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::delete_value(conn, tag_id, batch)
    })
    .await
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

/// Queues a walk of every source; asking again while one waits or runs does nothing.
#[tauri::command]
pub async fn start_index(state: State<'_, AppState>) -> Result<()> {
    run(&state, jobs::enqueue_index).await
}

#[tauri::command]
pub async fn index_progress(state: State<'_, AppState>) -> Result<Progress> {
    state.queue.progress()
}

#[tauri::command]
pub async fn index_failures(state: State<'_, AppState>) -> Result<Vec<Failure>> {
    run(&state, job_table::failures).await
}

#[tauri::command]
pub async fn retry_failed_jobs(state: State<'_, AppState>) -> Result<usize> {
    run(&state, job_table::retry_failed).await
}

#[tauri::command]
pub async fn ui_preferences() -> Result<Option<serde_json::Value>> {
    Ok(crate::config::Config::load().ui)
}

#[tauri::command]
pub async fn set_ui_preferences(preferences: serde_json::Value) -> Result<()> {
    crate::config::Config::set_ui(preferences)
}

/// The index's backups, newest first, with the number kept. DECISIONS.md "Backing up the index".
#[tauri::command]
pub async fn list_backups(state: State<'_, AppState>) -> Result<Shelved> {
    state
        .backups
        .shelved(crate::config::Config::load().backups_kept())
}

/// Backs the index up now, then removes the oldest past the number kept; `None` when one is
/// already being written, since the new row is already on its way.
#[tauri::command]
pub async fn back_up_now(state: State<'_, AppState>) -> Result<Option<Backup>> {
    let writing = state.backups.writing();
    let taking = state.backups.taking();
    let dir = state.backups.dir.clone();
    run(&state, move |conn| {
        let Ok(_writing) = writing.try_lock() else {
            return Ok(None);
        };
        let _taking = backups::Taking::new(taking);
        let keep = crate::config::Config::load().backups_kept();
        backups::back_up(conn, &dir, Taken::Hand, keep).map(Some)
    })
    .await
}

/// Restores a backup over the index, keeping the index as it was as the newest backup; the queue
/// is held meanwhile, then a walk queued and every source the restored index has let load.
/// DECISIONS.md "Backing up the index".
#[tauri::command]
pub async fn restore_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Result<Restored> {
    let writing = state.backups.writing();
    let dir = state.backups.dir.clone();
    let queue = Arc::clone(&state.queue);
    let path = state.db.clone();
    let restored = tauri::async_runtime::spawn_blocking(move || {
        let _writing = writing.lock().unwrap_or_else(PoisonError::into_inner);
        let mut live = crate::db::open(&path)?;
        let keep = crate::config::Config::load().backups_kept();
        let kept = |one: &crate::db::backup::InTrash| {
            one.binned.as_ref().is_some_and(|(path, file)| {
                crate::fs::recycle::file_at(Path::new(path)).as_deref() == Some(file.as_str())
            })
        };
        let progress = |done: f64| {
            let _ = app.emit(RESTORE_PROGRESS_EVENT, (done * 100.0).round() as u32);
        };
        let hold = || Ok((queue.hold()?, crate::fs::turn()));
        let restored = backups::restore(&mut live, &dir, &name, keep, &kept, &progress, hold)?;
        if matches!(restored, Restored::Restored { .. }) {
            let scope = app.asset_protocol_scope();
            backups::after_swap(&live, &mut |root| Ok(scope.allow_directory(root, true)?));
        }
        Ok::<_, AppError>(restored)
    })
    .await??;
    if let Restored::Unreadable { from } = &restored {
        state.backups.refuse(&from.name);
    }
    Ok(restored)
}

/// What restoring a backup would forget of the Trash, which its question says first.
#[tauri::command]
pub async fn restore_forgets(state: State<'_, AppState>, name: String) -> Result<Forgets> {
    let dir = state.backups.dir.clone();
    run(&state, move |conn| backups::forgets(conn, &dir, &name)).await
}

/// How many backups are kept. Lowering it removes nothing until the next backup.
#[tauri::command]
pub async fn set_backups_kept(kept: u32) -> Result<()> {
    crate::config::Config::set_backups_kept(kept)
}

/// Why the launch's backup was refused, once it has ended; nothing when it was taken or not due.
#[tauri::command]
pub async fn launch_backup_refusal(state: State<'_, AppState>) -> Result<Option<Reason>> {
    let launch = state.backups.launch_refusal_waiter();
    Ok(tauri::async_runtime::spawn_blocking(launch).await?)
}

/// Off the main thread, which a synchronous command would block.
async fn run<T: Send + 'static>(
    state: &AppState,
    work: impl FnOnce(&Connection) -> Result<T> + Send + 'static,
) -> Result<T> {
    let path = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || work(&crate::db::open(&path)?)).await?
}

/// Fills in each row's thumbnail, and a video's scrub frames, wherever they have been made.
pub fn with_thumbnails(mut rows: Vec<ItemRow>, thumbs: &Path) -> Vec<ItemRow> {
    for row in &mut rows {
        with_cached(row, thumbs);
    }
    rows
}

/// A row's thumbnail, and a video's scrub frames, each once the index records it made.
fn with_cached(row: &mut ItemRow, thumbs: &Path) {
    let cached = |rel: String| thumbs.join(rel).to_string_lossy().into_owned();
    row.thumb = row.thumbed.then(|| cached(paths::thumb_rel(&row.uuid)));
    row.scrub = (row.kind == "video" && row.scrubbed).then(|| Scrub {
        path: cached(paths::frames_rel(&row.uuid)),
        frames: scrub::FRAMES,
    });
}

fn thumb_of(uuid: &str, thumbs: &Path) -> Option<String> {
    let path = thumbs.join(paths::thumb_rel(uuid));
    path.is_file().then(|| path.to_string_lossy().into_owned())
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
    use crate::db;
    use crate::fs::walk;
    use std::collections::BTreeSet;

    fn scratch(name: &str) -> PathBuf {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target/test-commands")
            .join(name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_zip_picked_in_the_save_dialog_ends_in_zip_and_a_name_there_already_is_refused() {
        let dir = scratch("zip-pick");
        let exports = dir.join("Exports");
        std::fs::create_dir_all(&exports).unwrap();
        assert_eq!(
            zip_pick(exports.join("Trips")),
            ZipPick::Picked {
                path: exports.join("Trips.zip").to_string_lossy().into_owned(),
                zip: "Trips.zip".into(),
                place: "Exports".into(),
                dir: exports.to_string_lossy().into_owned(),
            }
        );
        std::fs::write(exports.join("Cairo.ZIP"), "theirs").unwrap();
        assert_eq!(
            zip_pick(exports.join("Cairo.ZIP")),
            ZipPick::Taken {
                zip: "Cairo.ZIP".into(),
                place: "Exports".into(),
            }
        );
        assert_eq!(
            std::fs::read_to_string(exports.join("Cairo.ZIP")).unwrap(),
            "theirs"
        );
    }

    /// A stand-in for the app folder, so no test goes near the real one.
    fn app_dir(base: &Path) -> PathBuf {
        let dir = base.join("app");
        std::fs::create_dir_all(dir.join("data")).unwrap();
        dir
    }

    fn conn() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        db::migrate(&mut conn).unwrap();
        conn
    }

    fn register(conn: &Connection, dir: &Path, app: &Path) -> Result<AddOutcome> {
        register_source(conn, dir.to_str().unwrap(), SourceKind::Library, None, app)
    }

    /// The source a taken folder produced; a refusal here is the test failing.
    fn added(outcome: AddOutcome) -> Source {
        match outcome {
            AddOutcome::Added { source } => source,
            AddOutcome::Refused { why, clash } => panic!("refused as {why:?} against {clash:?}"),
        }
    }

    #[test]
    fn a_source_is_titled_after_its_folder_unless_named() {
        let base = scratch("titled");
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
        let base = scratch("refused");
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
        let base = scratch("overlap");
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
        let base = scratch("queued");
        let app = app_dir(&base);
        let (first, second) = (base.join("first"), base.join("second"));
        std::fs::create_dir_all(&first).unwrap();
        std::fs::create_dir_all(&second).unwrap();
        let mut conn = conn();
        added(register(&conn, &first, &app).unwrap());
        assert!(job_table::is_pending(&conn, "index", "{}").unwrap());

        // The first walk starts, having listed only the first source.
        job_table::claim(&mut conn).unwrap().unwrap();
        added(register(&conn, &second, &app).unwrap());
        assert!(job_table::is_pending(&conn, "index", "{}").unwrap());
    }

    #[test]
    fn a_walked_source_can_be_browsed_from_its_summary_down_to_its_items() {
        let base = scratch("browse");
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
    fn a_walked_file_is_found_by_its_name_and_its_folders_and_crosses_in_camel_case() {
        let base = scratch("search");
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
        let base = scratch("suggest");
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

    #[test]
    fn a_source_counts_its_files_in_the_trash() {
        let base = scratch("trash-count");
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
    fn a_folder_shows_where_it_is_until_the_index_retires_it() {
        let base = scratch("reveal-folder");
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

    #[test]
    fn a_file_gone_from_disk_still_says_where_it_was() {
        let base = scratch("gone");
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
    fn favourite_places_list_by_name_and_a_deleted_one_leaves_until_its_undo() {
        let base = scratch("favourites");
        let app = app_dir(&base);
        let library = base.join("Pictures");
        std::fs::create_dir_all(library.join("Trips/Lisbon")).unwrap();
        std::fs::create_dir_all(library.join("Trips/Cairo")).unwrap();
        std::fs::write(library.join("Trips/Cairo/pyramid.jpg"), "p").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let trips = folders::child_id(&conn, summary.root_folder_id, "Trips")
            .unwrap()
            .unwrap();
        let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let lisbon = folders::child_id(&conn, trips, "Lisbon").unwrap().unwrap();
        folders::set_favorite(&conn, lisbon, true).unwrap();
        folders::set_favorite(&conn, cairo, true).unwrap();
        folders::set_favorite(&conn, summary.root_folder_id, true).unwrap();

        let titles = |places: &[FavouritePlace]| -> Vec<String> {
            places
                .iter()
                .map(|place| place.path.last().unwrap().title.clone())
                .collect()
        };
        let listed = favourites(&conn).unwrap();
        assert_eq!(titles(&listed), ["Cairo", "Lisbon", "Pictures"]);
        assert_eq!(listed[0].item_count, 1);
        assert_eq!(
            (listed[2].item_count, listed[2].all_count),
            (0, summary.item_count),
            "a source's own folder holds nothing itself and its whole tree below"
        );
        assert!(listed[0].reachable);
        let [source] = source_summaries(&conn).unwrap().try_into().unwrap();
        assert!(source.favorite);
        assert!(folders::children(&conn, trips).unwrap()[0].favorite);

        let batch = journal::new_batch();
        fs_folders::delete(&conn, lisbon, None, &batch).unwrap();
        assert_eq!(titles(&favourites(&conn).unwrap()), ["Cairo", "Pictures"]);
        undo::undo_batch(&conn, &batch).unwrap();
        assert_eq!(
            titles(&favourites(&conn).unwrap()),
            ["Cairo", "Lisbon", "Pictures"]
        );
    }

    #[test]
    fn a_key_follows_its_folder_through_a_move_goes_with_a_delete_and_comes_back_with_its_undo() {
        let base = scratch("destination-keys");
        let app = app_dir(&base);
        let library = base.join("Pictures");
        std::fs::create_dir_all(library.join("Trips/Lisbon")).unwrap();
        std::fs::create_dir_all(library.join("People")).unwrap();
        std::fs::write(library.join("Trips/Lisbon/tram.jpg"), "t").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let root = summary.root_folder_id;
        let trips = folders::child_id(&conn, root, "Trips").unwrap().unwrap();
        let people = folders::child_id(&conn, root, "People").unwrap().unwrap();
        let lisbon = folders::child_id(&conn, trips, "Lisbon").unwrap().unwrap();
        keys::set(&conn, "1", lisbon).unwrap();

        let titles = |conn: &Connection| -> Vec<String> {
            let [key] = destination_key_list(conn).unwrap().try_into().unwrap();
            key.path.iter().map(|crumb| crumb.title.clone()).collect()
        };
        assert_eq!(titles(&conn), ["Pictures", "Trips", "Lisbon"]);
        let [key] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert_eq!((key.item_count, key.gone, key.reachable), (1, false, true));
        keys::set(&conn, "2", trips).unwrap();
        let [_, trips_key] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert_eq!((trips_key.item_count, trips_key.all_count), (0, 1));
        keys::remove(&conn, "2").unwrap();

        fs_folders::move_into(&conn, lisbon, people, &journal::new_batch()).unwrap();
        assert_eq!(
            titles(&conn),
            ["Pictures", "People", "Lisbon"],
            "the key names the folder"
        );

        let batch = journal::new_batch();
        fs_folders::delete(&conn, lisbon, Some(Contents::Trash), &batch).unwrap();
        let [gone] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert!(gone.gone, "kept, and marked gone");
        undo::undo_batch(&conn, &batch).unwrap();
        let [back] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert!(
            !back.gone,
            "the undo brought the folder back, and its key works again"
        );

        sources::remove(&conn, summary.source.id).unwrap();
        assert!(destination_key_list(&conn).unwrap().is_empty());
    }

    #[test]
    fn a_selection_copies_as_every_file_in_its_order_and_a_gone_one_stops_it() {
        let base = scratch("copy-items");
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
        let base = scratch("copy-paths");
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
    fn an_unplugged_source_is_listed_as_unreachable_not_empty() {
        let base = scratch("unplugged");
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

    #[test]
    fn a_file_on_an_unplugged_source_still_takes_and_loses_a_tag() {
        let base = scratch("unplugged-tags");
        let app = app_dir(&base);
        let drive = base.join("drive");
        std::fs::create_dir_all(&drive).unwrap();
        std::fs::write(drive.join("a.jpg"), "a").unwrap();
        let conn = conn();
        register(&conn, &drive, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let [file] = items::in_folder(&conn, summary.root_folder_id)
            .unwrap()
            .try_into()
            .unwrap();
        std::fs::remove_dir_all(&drive).unwrap();
        walk::reconcile(&conn).unwrap();

        let own = |conn: &Connection| -> Vec<String> {
            tags::item_effective_tags(conn, file.id)
                .unwrap()
                .into_iter()
                .filter(|tag| tag.from.is_none())
                .map(|tag| tag.value)
                .collect()
        };
        in_transaction(&conn, |tx| tags::add_item_tag(tx, file.id, "Dawn")).unwrap();
        assert_eq!(own(&conn), ["dawn"]);
        let dawn = tags::get_or_create_tag(&conn, None, "dawn").unwrap();
        in_transaction(&conn, |tx| tags::remove_item_tag(tx, file.id, dawn)).unwrap();
        assert_eq!(own(&conn), [] as [String; 0]);
    }

    #[test]
    fn a_set_on_an_unplugged_source_still_takes_a_tag_and_gives_it_back_on_undo() {
        let base = scratch("unplugged-set-tags");
        let app = app_dir(&base);
        let drive = base.join("drive");
        std::fs::create_dir_all(&drive).unwrap();
        std::fs::write(drive.join("a.jpg"), "a").unwrap();
        std::fs::write(drive.join("b.jpg"), "b").unwrap();
        let conn = conn();
        register(&conn, &drive, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let ids: Vec<i64> = items::in_folder(&conn, summary.root_folder_id)
            .unwrap()
            .into_iter()
            .map(|row| row.id)
            .collect();
        std::fs::remove_dir_all(&drive).unwrap();
        walk::reconcile(&conn).unwrap();

        let batch = journal::new_batch();
        let added = in_transaction(&conn, |tx| tags::add_items_tag(tx, &ids, "Dawn", &batch));
        assert_eq!(added.unwrap(), 2);
        let coverage = tags::selection_tag_coverage(&conn, &ids).unwrap();
        assert_eq!(coverage.own.first().map(|tag| tag.files), Some(2));
        undo::undo_batch(&conn, &batch).unwrap();
        let coverage = tags::selection_tag_coverage(&conn, &ids).unwrap();
        assert!(coverage.own.is_empty(), "{:?}", coverage.own);
    }

    fn cached_row(uuid: &str, kind: &str, thumbed: bool, scrubbed: bool) -> ItemRow {
        ItemRow {
            id: 1,
            uuid: uuid.into(),
            folder_id: 1,
            disk_name: "a.mp4".into(),
            ext: "mp4".into(),
            kind: kind.into(),
            size_bytes: 1,
            mtime: 0,
            width: None,
            height: None,
            duration_ms: Some(12_000),
            favorite: false,
            thumb: None,
            scrub: None,
            thumbed,
            scrubbed,
        }
    }

    #[test]
    fn a_row_carries_its_thumbnail_as_the_index_records_it_without_looking_in_the_cache() {
        let thumbs = scratch("thumbnails").join("thumbs");
        let unrecorded = thumbs.join(paths::thumb_rel("99887766"));
        std::fs::create_dir_all(unrecorded.parent().unwrap()).unwrap();
        std::fs::write(&unrecorded, "webp").unwrap();

        let rows = with_thumbnails(
            vec![
                cached_row("abcdef12", "image", true, false),
                cached_row("99887766", "image", false, false),
            ],
            &thumbs,
        );
        let recorded = thumbs.join(paths::thumb_rel("abcdef12"));
        assert_eq!(
            rows[0].thumb.as_deref(),
            Some(recorded.to_string_lossy().as_ref())
        );
        assert_eq!(rows[1].thumb, None);
    }

    #[test]
    fn a_video_row_carries_its_scrub_frames_as_the_index_records_them() {
        let thumbs = scratch("scrub-frames").join("thumbs");
        let unrecorded = thumbs.join(paths::frames_rel("99887766"));
        std::fs::create_dir_all(unrecorded.parent().unwrap()).unwrap();
        std::fs::write(&unrecorded, "webp").unwrap();

        let rows = with_thumbnails(
            vec![
                cached_row("abcdef12", "video", true, true),
                cached_row("99887766", "video", true, false),
                cached_row("a1b2c3d4", "image", true, true),
            ],
            &thumbs,
        );
        let made = thumbs.join(paths::frames_rel("abcdef12"));
        assert_eq!(
            rows[0].scrub,
            Some(Scrub {
                path: made.to_string_lossy().into_owned(),
                frames: scrub::FRAMES,
            })
        );
        assert_eq!(rows[1].scrub, None, "not recorded yet");
        assert_eq!(rows[2].scrub, None, "only a video scrubs");
    }

    #[test]
    fn an_items_detail_names_its_file_and_every_folder_down_to_it() {
        let base = scratch("detail");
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
        let base = scratch("details");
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

    /// Tauri finds a command by name and an argument by its camelCase key, and
    /// nothing checks either until a call fails at runtime.
    #[test]
    fn every_command_is_registered_and_wrapped_with_matching_arguments() {
        let declared = declared_commands(include_str!("commands.rs"));
        let registered = registered_commands(include_str!("lib.rs"));
        let invoked = invocations(include_str!("../../src/ipc/commands.ts"));

        let names: BTreeSet<String> = declared.iter().map(|(name, _)| name.clone()).collect();
        let invoked_names: BTreeSet<String> =
            invoked.iter().map(|(name, _)| name.clone()).collect();
        assert_eq!(
            registered, names,
            "lib.rs registers every command, and nothing else"
        );
        assert_eq!(
            invoked_names, names,
            "src/ipc/commands.ts wraps every command, and nothing else"
        );

        for (name, args) in &declared {
            let (_, payload) = invoked.iter().find(|(invoked, _)| invoked == name).unwrap();
            for key in args.iter().map(|arg| camel(arg)) {
                let sent = payload
                    .split(|c: char| !c.is_alphanumeric())
                    .any(|word| word == key);
                assert!(sent, "{name} is invoked without `{key}`");
            }
        }
    }

    /// Each command's name and its arguments, `state` aside.
    fn declared_commands(source: &str) -> Vec<(String, Vec<String>)> {
        let marker = concat!("#[tauri", "::command]");
        source
            .split(marker)
            .skip(1)
            .map(|chunk| {
                let (name, rest) = chunk.split_once("fn ").unwrap().1.split_once('(').unwrap();
                let params = rest.split_once(')').unwrap().0;
                let args = params
                    .split(',')
                    .filter_map(|param| param.split_once(':'))
                    .map(|(arg, _)| arg.trim().to_string())
                    .filter(|arg| arg != "state" && arg != "app")
                    .collect();
                (name.trim().to_string(), args)
            })
            .collect()
    }

    fn registered_commands(lib: &str) -> BTreeSet<String> {
        let list = lib.split_once("generate_handler![").unwrap().1;
        list.split_once(']')
            .unwrap()
            .0
            .split(',')
            .map(|name| name.trim().trim_start_matches("commands::").to_string())
            .filter(|name| !name.is_empty())
            .collect()
    }

    /// Each `invoke<T>("name", …)` line, as the name and the rest of its line.
    fn invocations(wrappers: &str) -> Vec<(String, String)> {
        wrappers
            .lines()
            .filter_map(|line| {
                let call = line.split_once("invoke<")?.1.split_once("(\"")?.1;
                let (name, rest) = call.split_once('"')?;
                Some((name.to_string(), rest.to_string()))
            })
            .collect()
    }

    fn camel(snake: &str) -> String {
        let mut out = String::new();
        let mut upper = false;
        for c in snake.chars() {
            match c {
                '_' => upper = true,
                c if upper => {
                    out.extend(c.to_uppercase());
                    upper = false;
                }
                c => out.push(c),
            }
        }
        out
    }

    mod timing {
        use super::*;

        #[test]
        #[ignore = "timing: runs alone, one test at a time"]
        fn forty_thousand_in_one_folder_are_listed_with_their_thumbnails_well_inside_a_second() {
            let base = scratch("timing-listing");
            let library = base.join("library");
            std::fs::create_dir_all(&library).unwrap();
            let thumbs = base.join("thumbs");
            let conn = conn();
            let source = sources::add(&conn, &library, "Library", SourceKind::Library).unwrap();
            let root: i64 = conn
                .query_row(
                    "SELECT id FROM folder WHERE source_id = ?1 AND parent_id IS NULL",
                    [source.id],
                    |r| r.get(0),
                )
                .unwrap();
            conn.execute(
                "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 40000)
                 INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime,
                                   kind, added_at, duration_ms, thumbed, scrubbed)
                 SELECT printf('%08x', i), ?1, ?2, i || '.jpg', 'jpg', 1000, i,
                        CASE WHEN i % 10 = 0 THEN 'video' ELSE 'image' END, 1,
                        CASE WHEN i % 10 = 0 THEN 12000 END, i % 2, i % 10 = 0
                   FROM n",
                rusqlite::params![source.id, root],
            )
            .unwrap();

            let started = std::time::Instant::now();
            let rows = with_thumbnails(
                items::in_folder_sorted(&conn, root, &Sort::default()).unwrap(),
                &thumbs,
            );
            let took = started.elapsed();

            assert_eq!(rows.len(), 40_000);
            assert_eq!(
                rows.iter().filter(|row| row.thumb.is_some()).count(),
                20_000
            );
            assert_eq!(rows.iter().filter(|row| row.scrub.is_some()).count(), 4_000);
            assert!(
                took < std::time::Duration::from_millis(500),
                "took {took:?}"
            );
        }
    }
}
