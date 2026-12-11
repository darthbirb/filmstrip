use std::path::Path;
use std::sync::{Arc, PoisonError};

use tauri::{AppHandle, Emitter, Manager, State};

use super::{AppState, RESTORE_PROGRESS_EVENT, run};
use crate::error::{AppError, Reason, Result};
use crate::fs::backups::{self, Backup, Forgets, Restored, Shelved, Taken};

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
