use tauri::State;

use super::{AppState, run};
use crate::error::Result;
use crate::fs::acts::Batch;
use crate::fs::redo;
use crate::fs::undo::{self, Undoing};
use crate::jobs;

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
