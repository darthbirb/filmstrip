use std::path::Path;

use rusqlite::Connection;
use tauri::State;

use super::{AppState, run, thumb_of, with_thumbnails};
use crate::db::details::{self, FolderDetail};
use crate::db::folders::{self, FolderEntry, FolderNode};
use crate::db::items::{self, ItemRow, Sort};
use crate::error::Result;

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

/// What the library holds by kind, what waits in the Sorting Box and what the trash holds.
#[tauri::command]
pub async fn library_totals(state: State<'_, AppState>) -> Result<items::LibraryTotals> {
    run(&state, items::totals).await
}
