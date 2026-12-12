//! The command boundary: each command opens a connection on a blocking thread,
//! calls a plain function, and returns. DEVELOPMENT.md "The command boundary".

pub mod backups;
pub mod browse;
pub mod copy;
pub mod export;
pub mod folders;
pub mod items;
pub mod jobs;
pub mod places;
pub mod search;
pub mod sources;
pub mod tags;
pub mod trash;
pub mod undo;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use rusqlite::Connection;

use crate::db::items::{ItemRow, Scrub};
use crate::error::Result;
use crate::fs::acts::{self, Batch};
use crate::fs::backups::Shelf;
use crate::fs::paths;
use crate::jobs::JobQueue;
use crate::media::scrub;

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

/// What the system's pickers are titled, and the zip filter's name, in Windows' own words.
const ADD_SOURCE: &str = "Add Source";
const EXPORT_TO_ZIP: &str = "Export to Zip";
const ZIP_FILES: &str = "Zip files (*.zip)";

/// The batch an act wrote, described, or nothing when the act changed nothing.
fn described(conn: &Connection, changed: bool, batch_id: &str) -> Result<Option<Batch>> {
    changed.then(|| acts::describe(conn, batch_id)).transpose()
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

#[cfg(test)]
mod tests;
