use rusqlite::Connection;
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{AppState, described, run, with_cached};
use crate::db::journal;
use crate::error::Result;
use crate::fs::acts::Batch;
use crate::fs::binless::{self, BinlessDrive, GoneReport};
use crate::fs::empty::{self, Counted, ToEmpty};
use crate::fs::trash::{self, Looked, RestoreReport, TrashReport, Trashed};
use crate::jobs;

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

/// Stops a delete after the file in hand; each file is in the Recycle Bin or where it was, and
/// what went is one batch with its Undo. Empty Trash is never stopped.
#[tauri::command]
pub async fn cancel_delete(state: State<'_, AppState>, job_id: i64) -> Result<bool> {
    let conn = crate::db::open(&state.db)?;
    state.queue.cancel_delete(&conn, job_id)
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
