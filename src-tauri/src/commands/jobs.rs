use tauri::{AppHandle, Manager, State};

use super::{AppState, run};
use crate::db::jobs::{self as job_table, Failure};
use crate::error::Result;
use crate::jobs::{self, Progress};
use crate::theme::{self, Theme};
use crate::window;

/// The walk the app runs at launch, aimed at one folder and everything under it.
#[tauri::command]
pub async fn read_folder_again(state: State<'_, AppState>, folder_id: i64) -> Result<()> {
    run(&state, move |conn| {
        jobs::enqueue_folder_walk(conn, folder_id)
    })
    .await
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

#[tauri::command]
pub async fn dress_window(app: AppHandle, theme: Theme) -> Result<()> {
    match app.get_webview_window("main") {
        Some(window) => Ok(theme::dress(&window, theme)?),
        None => Ok(()),
    }
}

/// The least the window goes to follows the interface size.
#[tauri::command]
pub async fn set_interface_size(app: AppHandle, size: f64) -> Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window::set_interface_size(&window, size);
    }
    Ok(())
}
