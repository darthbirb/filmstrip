//! The background queue: worker threads, each with its own connection, working through the job
//! table so the window never waits on a walk or a thumbnail. DECISIONS.md "Background work".

pub mod kinds;
pub mod worker;

use std::collections::{BTreeMap, HashSet};
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock, RwLockWriteGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::Serialize;
use ts_rs::TS;

use crate::db::{self, jobs as table};
use crate::error::{Reason, Result};
use crate::fs::acts::Batch;
use crate::fs::binless::GoneReport;
use crate::fs::empty::{Counted, Emptied};
use crate::fs::export::{self, End, Naming, Scope};
use crate::fs::folders::{Contents, DeleteReport, Discard};
use crate::fs::stayed::Stayed;
use crate::fs::trash::TrashReport;
use crate::fs::undo::UndoReport;
use crate::media::ffmpeg::Ffmpeg;

pub const PROGRESS_EVENT: &str = "job-progress";
pub const COPIED_EVENT: &str = "copy-done";
pub const EXPORTED_EVENT: &str = "export-done";
pub const MOVED_EVENT: &str = "move-done";
pub const DELETED_EVENT: &str = "delete-done";
pub const UNDONE_EVENT: &str = "undo-done";
pub const REDONE_EVENT: &str = "redo-done";

const TICK: Duration = Duration::from_millis(500);
const IDLE: Duration = Duration::from_millis(150);
/// How long shutdown waits for a job in flight. One still running after that is left behind,
/// and the next launch puts it back in the queue, as after a crash.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);
const MIN_WORKERS: usize = 2;
const MAX_WORKERS: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Phase {
    Idle,
    Walking,
    Working,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Progress {
    pub phase: Phase,
    /// The walk's work and what it queued; a copy is not counted here.
    pub pending: i64,
    pub running: i64,
    pub failed: i64,
    /// Jobs finished since launch.
    pub completed: u64,
    /// Each copy running or waiting to, oldest first.
    pub copies: Vec<Copying>,
    /// Each export running or waiting to, oldest first.
    pub exports: Vec<Exporting>,
    /// Each move between drives running or waiting to, an undo or a redo moving files included,
    /// oldest first.
    pub moves: Vec<Moving>,
    /// Each delete and Empty Trash running or waiting to, oldest first.
    pub deletes: Vec<Deleting>,
    /// Walks finished since launch.
    pub walks: u64,
    /// The source a walk is reading, while one is.
    pub walked_source: Option<i64>,
    /// Items whose thumbnail or scrub frames were made since the last report.
    pub thumbed: Vec<i64>,
}

/// A copy in progress: where it is going, and how many of the files it carries are settled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Copying {
    pub job_id: i64,
    pub folder_id: i64,
    pub to: String,
    pub done: u32,
    pub whole: u32,
}

/// How a copy ended, as the line at the foot and the banner say it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Copied {
    pub job_id: i64,
    pub folder_id: i64,
    pub to: String,
    /// What came in, as one batch; nothing when nothing did.
    pub batch: Option<Batch>,
    /// Every file the copy carried, those that stayed out included.
    pub whole: u32,
    pub refused: Vec<Stayed>,
    pub cancelled: bool,
    /// Why it stopped before the end, when something other than Cancel stopped it.
    pub stopped: Option<Reason>,
}

/// A move between drives in progress: where it is going, and how many of the files it carries are
/// settled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Moving {
    pub job_id: i64,
    pub folder_id: i64,
    /// Where it is going; nothing for an undo whose files go back to more than one place.
    pub to: String,
    pub done: u32,
    pub whole: u32,
    /// Whether it is an undo, moving files back where they came from.
    pub back: bool,
    /// Whether it is a redo, moving files again where an act took them.
    pub redo: bool,
}

/// How a move between drives ended, as the line at the foot and the banner say it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Moved {
    pub job_id: i64,
    pub folder_id: i64,
    pub to: String,
    /// What went, as one batch; nothing when nothing did.
    pub batch: Option<Batch>,
    /// Every file the move carried, those that stayed included.
    pub whole: u32,
    pub refused: Vec<Stayed>,
    pub cancelled: bool,
    /// Why it stopped before the end, when something other than Cancel stopped it.
    pub stopped: Option<Reason>,
}

/// How an undo on the queue ended, as the line at the foot and the banner say it. One the app's
/// closing stopped says nothing until it ends at a later launch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Undid {
    pub job_id: i64,
    pub report: UndoReport,
    pub cancelled: bool,
    /// Why it stopped before the end, when something other than Cancel stopped it.
    pub stopped: Option<Reason>,
    /// Whether Redo would carry out again what came back: a newer act while it ran drops it.
    pub redo: bool,
}

/// How a redo on the queue ended, as the line at the foot and the banner say it. One the app's
/// closing stopped says nothing until it ends at a later launch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Redid {
    pub job_id: i64,
    /// What went again; its `stopped` says a newer act dropped the rest.
    pub report: UndoReport,
    pub cancelled: bool,
    /// Why it stopped before the end, when something other than Cancel or a newer act stopped it.
    pub stopped: Option<Reason>,
    /// Whether Redo would still carry out some of the act: what stayed, or what a halt left.
    pub redo: bool,
}

/// What a delete on the queue is deleting.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum DeleteKind {
    Files,
    Folder,
    Empty,
    ForGood,
}

/// A delete in progress: what it deletes, the folder's name for a folder, and how many of its files
/// are settled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Deleting {
    pub job_id: i64,
    pub kind: DeleteKind,
    pub name: String,
    pub done: u32,
    pub whole: u32,
}

/// How a delete on the queue ended, as the line at the foot and the banner say it. One the app's
/// closing stopped says nothing until it ends at a later launch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Deleted {
    Files {
        #[serde(rename = "jobId")]
        job_id: i64,
        /// What went, as one batch; nothing when nothing did.
        batch: Option<Batch>,
        report: TrashReport,
        /// Every file it was asked to send.
        whole: u32,
        /// Files of the same selection left to the question about a drive with no Recycle Bin.
        asked: u32,
        cancelled: bool,
        stopped: Option<Reason>,
    },
    Folder {
        #[serde(rename = "jobId")]
        job_id: i64,
        #[serde(rename = "folderId")]
        folder_id: i64,
        name: String,
        contents: Contents,
        batch: Option<Batch>,
        report: DeleteReport,
        /// Every file it held as it was asked.
        whole: u32,
        cancelled: bool,
        stopped: Option<Reason>,
    },
    Empty {
        #[serde(rename = "jobId")]
        job_id: i64,
        emptied: Emptied,
        /// Taken off the queue before it started, as a restore of the index does.
        cancelled: bool,
        stopped: Option<Reason>,
    },
    ForGood {
        #[serde(rename = "jobId")]
        job_id: i64,
        /// What every run deleted outright, and each file that stayed.
        report: GoneReport,
        /// Every file it was asked to delete.
        whole: u32,
        /// The drives its files are on, as the question named them.
        drives: Vec<String>,
        cancelled: bool,
        stopped: Option<Reason>,
    },
}

/// An export in progress: the zip it is writing, and how many of its files are settled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Exporting {
    pub job_id: i64,
    pub zip: String,
    pub path: String,
    pub done: u32,
    pub whole: u32,
}

/// How an export ended, as the foot and the banner say it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Exported {
    pub job_id: i64,
    /// The zip, its name, and the folder it went into, by name and in full.
    pub path: String,
    pub zip: String,
    pub place: String,
    pub dir: String,
    /// Every file it was asked for, and how many went in.
    pub whole: u32,
    pub written: u32,
    pub skipped: Vec<Stayed>,
    pub end: End,
}

pub type Report = Box<dyn Fn(&Progress) + Send + Sync>;
pub type Announce = Box<dyn Fn(&Copied) + Send + Sync>;
pub type AnnounceExport = Box<dyn Fn(&Exported) + Send + Sync>;
pub type AnnounceMove = Box<dyn Fn(&Moved) + Send + Sync>;
pub type AnnounceDelete = Box<dyn Fn(&Deleted) + Send + Sync>;
pub type AnnounceUndo = Box<dyn Fn(&Undid) + Send + Sync>;
pub type AnnounceRedo = Box<dyn Fn(&Redid) + Send + Sync>;

pub struct QueueInner {
    db_path: PathBuf,
    thumbs: PathBuf,
    /// Videos are only read while this is here. DECISIONS.md "Video and ffmpeg".
    ffmpeg: Option<Ffmpeg>,
    stop: AtomicBool,
    /// Set while the index is being restored: no job starts, and a walk stops before its next
    /// directory.
    held: AtomicBool,
    /// Each job runs holding it to read; a hold takes it to write, so it waits out the jobs in flight.
    gate: RwLock<()>,
    walking: AtomicBool,
    walked_source: Mutex<Option<i64>>,
    walks: AtomicU64,
    completed: AtomicU64,
    thumbed: Mutex<Vec<i64>>,
    report: Report,
    announce: Announce,
    exported: AnnounceExport,
    moved: AnnounceMove,
    deleted: AnnounceDelete,
    undone: AnnounceUndo,
    redone: AnnounceRedo,
    copies: Mutex<BTreeMap<i64, Copying>>,
    exports: Mutex<BTreeMap<i64, Exporting>>,
    moves: Mutex<BTreeMap<i64, Moving>>,
    deletes: Mutex<BTreeMap<i64, Deleting>>,
    /// Moves and deletes whose line has ended, so no report lists them while their row still runs.
    /// DECISIONS.md "One press, one act".
    ended: Mutex<HashSet<i64>>,
    cancelled: Mutex<HashSet<i64>>,
}

impl QueueInner {
    #[expect(clippy::too_many_arguments)]
    fn new(
        db_path: PathBuf,
        thumbs: PathBuf,
        ffmpeg: Option<Ffmpeg>,
        report: Report,
        announce: Announce,
        exported: AnnounceExport,
        moved: AnnounceMove,
        deleted: AnnounceDelete,
        undone: AnnounceUndo,
        redone: AnnounceRedo,
    ) -> QueueInner {
        QueueInner {
            db_path,
            thumbs,
            ffmpeg,
            stop: AtomicBool::new(false),
            held: AtomicBool::new(false),
            gate: RwLock::new(()),
            walking: AtomicBool::new(false),
            walked_source: Mutex::new(None),
            walks: AtomicU64::new(0),
            completed: AtomicU64::new(0),
            thumbed: Mutex::new(Vec::new()),
            report,
            announce,
            exported,
            moved,
            deleted,
            undone,
            redone,
            copies: Mutex::new(BTreeMap::new()),
            exports: Mutex::new(BTreeMap::new()),
            moves: Mutex::new(BTreeMap::new()),
            deletes: Mutex::new(BTreeMap::new()),
            ended: Mutex::new(HashSet::new()),
            cancelled: Mutex::new(HashSet::new()),
        }
    }

    pub fn progress(&self, conn: &Connection) -> Result<Progress> {
        let counts = table::counts(conn)?;
        let phase = if self.walking.load(Ordering::Relaxed) {
            Phase::Walking
        } else if counts.pending + counts.running > 0 {
            Phase::Working
        } else {
            Phase::Idle
        };
        let (moves, deletes) = {
            let moving = lock(&self.moves);
            let deleting = lock(&self.deletes);
            // Read after the lines and before the table, or a line ending in between shows at 0%.
            let ended = lock(&self.ended);
            (
                moves(conn, &moving, &ended)?,
                deletes(conn, &deleting, &ended)?,
            )
        };
        Ok(Progress {
            phase,
            pending: counts.pending,
            running: counts.running,
            failed: counts.failed,
            completed: self.completed.load(Ordering::Relaxed),
            copies: copies(conn, &lock(&self.copies))?,
            exports: exports(conn, &lock(&self.exports))?,
            moves,
            deletes,
            walks: self.walks.load(Ordering::Relaxed),
            walked_source: *lock(&self.walked_source),
            thumbed: Vec::new(),
        })
    }
}

impl QueueInner {
    fn cancel_copy(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        if let Some(payload) = table::cancel_pending(conn, job_id, kinds::COPY_IN)? {
            let payload: kinds::CopyPayload = serde_json::from_str(&payload)?;
            worker::cancel_waiting(self, conn, job_id, &payload)?;
            return Ok(true);
        }
        if !lock(&self.copies).contains_key(&job_id) {
            return Ok(false);
        }
        lock(&self.cancelled).insert(job_id);
        Ok(true)
    }

    fn cancel_move(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        if let Some(payload) = table::cancel_pending(conn, job_id, kinds::MOVE)? {
            let payload: kinds::MovePayload = serde_json::from_str(&payload)?;
            worker::moved_waiting(self, conn, job_id, &payload)?;
            return Ok(true);
        }
        if let Some(payload) = table::cancel_pending(conn, job_id, kinds::UNDO)? {
            let payload: kinds::UndoPayload = serde_json::from_str(&payload)?;
            worker::undone_waiting(self, conn, job_id, &payload)?;
            return Ok(true);
        }
        if let Some(payload) = table::cancel_pending(conn, job_id, kinds::REDO)? {
            let payload: kinds::RedoPayload = serde_json::from_str(&payload)?;
            worker::redone_waiting(self, conn, job_id, &payload)?;
            return Ok(true);
        }
        if !lock(&self.moves).contains_key(&job_id) {
            return Ok(false);
        }
        lock(&self.cancelled).insert(job_id);
        Ok(true)
    }

    /// Takes a delete off the queue while it waits, or stops one running after the file in hand;
    /// an Empty Trash running is never stopped, since what has gone has gone.
    fn cancel_delete(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        for kind in kinds::DELETES {
            if let Some(payload) = table::cancel_pending(conn, job_id, kind)? {
                worker::deleted_waiting(self, conn, job_id, kind, &payload)?;
                return Ok(true);
            }
        }
        match lock(&self.deletes).get(&job_id) {
            Some(line) if line.kind != DeleteKind::Empty => {}
            _ => return Ok(false),
        }
        lock(&self.cancelled).insert(job_id);
        Ok(true)
    }

    fn cancel_export(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        if let Some(payload) = table::cancel_pending(conn, job_id, kinds::EXPORT)? {
            let payload: kinds::ExportPayload = serde_json::from_str(&payload)?;
            (self.exported)(&exported(
                job_id,
                &payload,
                export::Outcome {
                    whole: payload.whole,
                    written: 0,
                    skipped: Vec::new(),
                    end: End::Cancelled,
                    closed: false,
                },
            ));
            return Ok(true);
        }
        if !lock(&self.exports).contains_key(&job_id) {
            return Ok(false);
        }
        lock(&self.cancelled).insert(job_id);
        Ok(true)
    }
}

/// How an export ended, said of the zip it was writing.
fn exported(job_id: i64, payload: &kinds::ExportPayload, outcome: export::Outcome) -> Exported {
    let dest = Path::new(&payload.dest);
    let (zip, place, dir) = named(dest);
    Exported {
        job_id,
        path: payload.dest.clone(),
        zip,
        place,
        dir,
        whole: outcome.whole,
        written: outcome.written,
        skipped: outcome.skipped,
        end: outcome.end,
    }
}

/// A zip's own name, the name of the folder it is in, and that folder in full.
pub fn named(dest: &Path) -> (String, String, String) {
    let name = |path: &Path| {
        path.file_name()
            .map(|name| name.to_string_lossy().into_owned())
    };
    let dir = dest.parent().unwrap_or(dest);
    let full = dir.to_string_lossy().into_owned();
    (
        name(dest).unwrap_or_default(),
        name(dir).unwrap_or_else(|| full.clone()),
        full,
    )
}

/// Each export running, and each waiting its turn at none of its files settled, oldest first.
fn exports(conn: &Connection, running: &BTreeMap<i64, Exporting>) -> Result<Vec<Exporting>> {
    let mut exports: Vec<Exporting> = running.values().cloned().collect();
    for (job_id, payload) in table::waiting(conn, kinds::EXPORT)? {
        if running.contains_key(&job_id) {
            continue;
        }
        let Ok(payload) = serde_json::from_str::<kinds::ExportPayload>(&payload) else {
            continue;
        };
        exports.push(Exporting {
            job_id,
            zip: named(Path::new(&payload.dest)).0,
            path: payload.dest,
            done: 0,
            whole: payload.whole,
        });
    }
    exports.sort_by_key(|export| export.job_id);
    Ok(exports)
}

/// Each copy running, and each waiting its turn at none of its files settled, oldest first.
fn copies(conn: &Connection, running: &BTreeMap<i64, Copying>) -> Result<Vec<Copying>> {
    let mut copies: Vec<Copying> = running.values().cloned().collect();
    for (job_id, payload) in table::waiting_copies(conn)? {
        if running.contains_key(&job_id) {
            continue;
        }
        let Ok(payload) = serde_json::from_str::<kinds::CopyPayload>(&payload) else {
            continue;
        };
        copies.push(Copying {
            job_id,
            folder_id: payload.folder_id,
            to: crate::fs::acts::name(conn, payload.folder_id).unwrap_or_default(),
            done: 0,
            whole: payload.whole,
        });
    }
    copies.sort_by_key(|copy| copy.job_id);
    Ok(copies)
}

/// Each move running, and each waiting its turn or claimed and not yet begun at none of its files
/// settled, oldest first.
fn moves(
    conn: &Connection,
    running: &BTreeMap<i64, Moving>,
    ended: &HashSet<i64>,
) -> Result<Vec<Moving>> {
    let mut moves: Vec<Moving> = running.values().cloned().collect();
    for row in table::queued(conn, kinds::MOVE)? {
        if passed_over(&row, running, ended) {
            continue;
        }
        let Ok(payload) = serde_json::from_str::<kinds::MovePayload>(&row.payload) else {
            continue;
        };
        moves.push(Moving {
            job_id: row.id,
            folder_id: payload.into,
            to: crate::fs::acts::name(conn, payload.into).unwrap_or_default(),
            done: 0,
            whole: payload.whole,
            back: false,
            redo: false,
        });
    }
    for row in table::queued(conn, kinds::UNDO)? {
        if passed_over(&row, running, ended) {
            continue;
        }
        let Ok(payload) = serde_json::from_str::<kinds::UndoPayload>(&row.payload) else {
            continue;
        };
        moves.push(Moving {
            job_id: row.id,
            folder_id: payload.into,
            to: payload.to,
            done: 0,
            whole: payload.batch.files,
            back: true,
            redo: false,
        });
    }
    for row in table::queued(conn, kinds::REDO)? {
        if passed_over(&row, running, ended) {
            continue;
        }
        let Ok(payload) = serde_json::from_str::<kinds::RedoPayload>(&row.payload) else {
            continue;
        };
        moves.push(Moving {
            job_id: row.id,
            folder_id: payload.into,
            to: crate::fs::acts::name(conn, payload.into).unwrap_or_default(),
            done: 0,
            whole: payload.batch.files,
            back: false,
            redo: true,
        });
    }
    moves.sort_by_key(|one| one.job_id);
    Ok(moves)
}

/// Each delete running, and each waiting its turn or claimed and not yet begun at none of its
/// files settled, oldest first.
fn deletes(
    conn: &Connection,
    running: &BTreeMap<i64, Deleting>,
    ended: &HashSet<i64>,
) -> Result<Vec<Deleting>> {
    let mut deletes: Vec<Deleting> = running.values().cloned().collect();
    for kind in kinds::DELETES {
        for row in table::queued(conn, kind)? {
            if passed_over(&row, running, ended) {
                continue;
            }
            if let Some(line) = worker::waiting_line(row.id, kind, &row.payload) {
                deletes.push(line);
            }
        }
    }
    deletes.sort_by_key(|one| one.job_id);
    Ok(deletes)
}

/// A row whose line is already listed, or whose line has ended while the row still runs.
/// DECISIONS.md "One press, one act".
fn passed_over<T>(row: &table::Queued, lines: &BTreeMap<i64, T>, ended: &HashSet<i64>) -> bool {
    lines.contains_key(&row.id) || (row.running && ended.contains(&row.id))
}

/// A poisoned lock still holds what it held: one panicking copy must not stop the others' lines.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub struct JobQueue {
    inner: Arc<QueueInner>,
    threads: Mutex<Vec<JoinHandle<()>>>,
}

impl JobQueue {
    /// One worker per core but one, within bounds, and a reporter that sends progress as it changes.
    #[expect(clippy::too_many_arguments)]
    pub fn start(
        db_path: PathBuf,
        thumbs: PathBuf,
        ffmpeg: Option<Ffmpeg>,
        report: Report,
        announce: Announce,
        exported: AnnounceExport,
        moved: AnnounceMove,
        deleted: AnnounceDelete,
        undone: AnnounceUndo,
        redone: AnnounceRedo,
    ) -> JobQueue {
        let inner = Arc::new(QueueInner::new(
            db_path, thumbs, ffmpeg, report, announce, exported, moved, deleted, undone, redone,
        ));
        let workers = std::thread::available_parallelism()
            .map_or(MIN_WORKERS, |cores| cores.get().saturating_sub(1))
            .clamp(MIN_WORKERS, MAX_WORKERS);
        let mut threads = Vec::with_capacity(workers + 1);
        for _ in 0..workers {
            let inner = Arc::clone(&inner);
            threads.push(std::thread::spawn(move || work(&inner)));
        }
        let reporter = Arc::clone(&inner);
        threads.push(std::thread::spawn(move || tick(&reporter)));
        JobQueue {
            inner,
            threads: Mutex::new(threads),
        }
    }

    pub fn progress(&self) -> Result<Progress> {
        self.inner.progress(&db::open(&self.inner.db_path)?)
    }

    /// Stops a copy: one still waiting is taken off the queue, one running stops after the file
    /// in hand. `false` when there was nothing to stop.
    pub fn cancel_copy(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        self.inner.cancel_copy(conn, job_id)
    }

    /// Stops a move between drives, or an undo or a redo moving files: one still waiting is taken
    /// off the queue, one running stops after the file in hand. `false` when there was nothing to
    /// stop.
    pub fn cancel_move(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        self.inner.cancel_move(conn, job_id)
    }

    /// Stops a delete: one still waiting is taken off the queue, one running stops after the file
    /// in hand. `false` when there was nothing to stop, or it is emptying the Trash.
    pub fn cancel_delete(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        self.inner.cancel_delete(conn, job_id)
    }

    /// Stops an export, waiting or running, and leaves nothing of it behind. `false` when there
    /// was nothing to stop.
    pub fn cancel_export(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        self.inner.cancel_export(conn, job_id)
    }

    /// Stops the queue while the hold is kept: each copy, move, delete, export and waiting Empty Trash
    /// is cancelled, a walk stops before its next directory, and the hold waits for every job in
    /// flight to end. Nothing starts again until it is dropped.
    pub fn hold(&self) -> Result<Hold<'_>> {
        let inner = &*self.inner;
        inner.held.store(true, Ordering::Relaxed);
        let mut hold = Hold { inner, _gate: None };
        let conn = db::open(&inner.db_path)?;
        let progress = inner.progress(&conn)?;
        for copy in &progress.copies {
            inner.cancel_copy(&conn, copy.job_id)?;
        }
        for export in &progress.exports {
            inner.cancel_export(&conn, export.job_id)?;
        }
        for moving in &progress.moves {
            inner.cancel_move(&conn, moving.job_id)?;
        }
        for deleting in &progress.deletes {
            inner.cancel_delete(&conn, deleting.job_id)?;
        }
        hold._gate = Some(inner.gate.write().unwrap_or_else(PoisonError::into_inner));
        Ok(hold)
    }

    /// Asks every thread to finish, and waits for them no longer than the grace period.
    pub fn stop(&self) {
        self.inner.stop.store(true, Ordering::Relaxed);
        let Ok(mut threads) = self.threads.lock() else {
            return;
        };
        let deadline = Instant::now() + SHUTDOWN_GRACE;
        while Instant::now() < deadline && threads.iter().any(|thread| !thread.is_finished()) {
            std::thread::sleep(IDLE);
        }
        for thread in threads.drain(..) {
            if thread.is_finished() {
                let _ = thread.join();
            }
        }
    }
}

/// The queue stopped while the index is restored; it starts again when this is dropped.
pub struct Hold<'a> {
    inner: &'a QueueInner,
    _gate: Option<RwLockWriteGuard<'a, ()>>,
}

impl Drop for Hold<'_> {
    fn drop(&mut self) {
        self.inner.held.store(false, Ordering::Relaxed);
    }
}

fn work(inner: &QueueInner) {
    let Ok(mut conn) = db::open(&inner.db_path) else {
        eprintln!("a job worker could not open the database");
        return;
    };
    while !inner.stop.load(Ordering::Relaxed) {
        if inner.held.load(Ordering::Relaxed) {
            std::thread::sleep(IDLE);
            continue;
        }
        let open = inner.gate.read().unwrap_or_else(PoisonError::into_inner);
        if inner.held.load(Ordering::Relaxed) {
            continue;
        }
        let job = match table::claim(&mut conn) {
            Ok(Some(job)) => job,
            Ok(None) => {
                drop(open);
                std::thread::sleep(IDLE);
                continue;
            }
            Err(err) => {
                drop(open);
                eprintln!("a job worker could not claim a job: {err}");
                std::thread::sleep(TICK);
                continue;
            }
        };
        // A decoder that panics on one malformed file costs that job, never the app.
        let outcome =
            std::panic::catch_unwind(AssertUnwindSafe(|| worker::execute(inner, &mut conn, &job)));
        if let Err(err) = settle(inner, &conn, &job, &outcome) {
            eprintln!(
                "job {}: its row could not be taken out of running: {err}",
                job.id
            );
        }
        drop(open);
    }
}

/// Takes a job's row out of running as it went, and only then forgets that its line ended. A row
/// left running keeps its mark, so no report lists it at none settled until the next launch.
fn settle(
    inner: &QueueInner,
    conn: &Connection,
    job: &table::QueuedJob,
    outcome: &std::thread::Result<Result<worker::Done>>,
) -> Result<()> {
    let settled = match outcome {
        Ok(Ok(worker::Done::Finished)) => {
            inner.completed.fetch_add(1, Ordering::Relaxed);
            table::complete(conn, job.id)
        }
        Ok(Ok(worker::Done::Paused)) => table::release(conn, job.id),
        Ok(Err(err)) => {
            let retry = job.attempt < kinds::MAX_ATTEMPTS && worker::is_transient(err);
            table::fail(conn, job.id, &Reason::of(err), retry)
        }
        Err(_) => {
            eprintln!("job {}: the worker stopped on its file", job.id);
            table::fail(conn, job.id, &Reason::Unreadable, false)
        }
    };
    settled?;
    lock(&inner.ended).remove(&job.id);
    Ok(())
}

/// Sends progress once per tick, and only when it changed — which is also what makes a queue that
/// emptied within a single tick still say so.
fn tick(inner: &QueueInner) {
    let Ok(conn) = db::open(&inner.db_path) else {
        eprintln!("the progress reporter could not open the database");
        return;
    };
    let mut previous: Option<Progress> = None;
    while !inner.stop.load(Ordering::Relaxed) {
        std::thread::sleep(TICK);
        if let Some(progress) = next_report(inner, &conn, &mut previous) {
            (inner.report)(&progress);
        }
    }
}

/// What to report now, if anything: the thumbnails made since the last report, and the rest when
/// it changed. Each item made is reported once.
fn next_report(
    inner: &QueueInner,
    conn: &Connection,
    previous: &mut Option<Progress>,
) -> Option<Progress> {
    let mut progress = inner.progress(conn).ok()?;
    let thumbed = std::mem::take(&mut *lock(&inner.thumbed));
    if thumbed.is_empty() && previous.as_ref() == Some(&progress) {
        return None;
    }
    *previous = Some(progress.clone());
    progress.thumbed = thumbed;
    Some(progress)
}

/// Says the item's thumbnail or scrub frames have been made, in the next report.
fn thumbed(inner: &QueueInner, item_id: i64) {
    let mut made = lock(&inner.thumbed);
    if !made.contains(&item_id) {
        made.push(item_id);
    }
}

/// Queues a walk of every source, unless one is already waiting or running.
pub fn enqueue_index(conn: &Connection) -> Result<()> {
    if !table::is_queued(conn, kinds::INDEX, "{}")? {
        table::enqueue(conn, kinds::INDEX, "{}", kinds::PRIORITY_INDEX)?;
    }
    Ok(())
}

/// Queues a walk that starts after now, for a source just added: a walk already running listed
/// the sources before it existed.
pub fn enqueue_index_again(conn: &Connection) -> Result<()> {
    if !table::is_pending(conn, kinds::INDEX, "{}")? {
        table::enqueue(conn, kinds::INDEX, "{}", kinds::PRIORITY_INDEX)?;
    }
    Ok(())
}

/// Queues a walk of one folder's subtree, unless one for it is already waiting.
pub fn enqueue_folder_walk(conn: &Connection, folder_id: i64) -> Result<()> {
    let payload = serde_json::to_string(&kinds::FolderPayload { folder_id })?;
    if !table::is_pending(conn, kinds::INDEX_FOLDER, &payload)? {
        table::enqueue(conn, kinds::INDEX_FOLDER, &payload, kinds::PRIORITY_INDEX)?;
    }
    Ok(())
}

/// Queues an item's thumbnail, unless it is already waiting.
pub fn enqueue_thumb(conn: &Connection, item_id: i64) -> Result<()> {
    let payload = serde_json::to_string(&kinds::ItemPayload { item_id })?;
    if !table::is_pending(conn, kinds::THUMB, &payload)? {
        table::enqueue(conn, kinds::THUMB, &payload, kinds::PRIORITY_THUMB)?;
    }
    Ok(())
}

/// Queues a copy into a folder under a batch of its own, and returns the job that runs it.
pub fn enqueue_copy(conn: &Connection, folder_id: i64, paths: &[PathBuf]) -> Result<i64> {
    let payload = kinds::CopyPayload {
        batch_id: crate::db::journal::new_batch(),
        folder_id,
        paths: paths
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect(),
        whole: crate::fs::paste::whole(paths),
    };
    table::enqueue(
        conn,
        kinds::COPY_IN,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues a move of files into a folder under a batch of its own, and returns the job that runs it.
pub fn enqueue_move_items(conn: &Connection, item_ids: &[i64], into: i64) -> Result<i64> {
    enqueue_move(
        conn,
        kinds::MovePayload {
            batch_id: crate::db::journal::new_batch(),
            into,
            item_ids: item_ids.to_vec(),
            whole: u32::try_from(item_ids.len()).unwrap_or(u32::MAX),
        },
    )
}

/// Queues files sent to the Recycle Bin under a batch of its own, `asked` more of the same
/// selection left to the question, and returns the job that sends them.
pub fn enqueue_trash(conn: &Connection, item_ids: &[i64], asked: u32) -> Result<i64> {
    let payload = kinds::TrashPayload {
        batch_id: crate::db::journal::new_batch(),
        item_ids: item_ids.to_vec(),
        whole: u32::try_from(item_ids.len()).unwrap_or(u32::MAX),
        asked,
    };
    table::enqueue(
        conn,
        kinds::TRASH,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Takes from each delete a launch before queued the files it left to a question, which went with
/// that launch's window, so its line no longer counts them as waiting in the banner.
pub fn forget_asked(conn: &Connection) -> Result<usize> {
    Ok(conn.execute(
        "UPDATE job SET payload = json_set(payload, '$.asked', 0)
         WHERE kind = ?1
           AND CASE WHEN json_valid(payload) THEN json_extract(payload, '$.asked') > 0 ELSE 0 END",
        [kinds::TRASH],
    )?)
}

/// Queues files on `drives`, which have no Recycle Bin, deleted outright, and returns the job that
/// deletes them.
pub fn enqueue_for_good(conn: &Connection, item_ids: &[i64], drives: &[String]) -> Result<i64> {
    let payload = kinds::ForGoodPayload {
        item_ids: item_ids.to_vec(),
        whole: u32::try_from(item_ids.len()).unwrap_or(u32::MAX),
        tried: 0,
        deleted: 0,
        refused: Vec::new(),
        drives: drives.to_vec(),
    };
    table::enqueue(
        conn,
        kinds::FOR_GOOD,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues a folder's delete under a batch of its own, its `held` files going as `discard` says,
/// and returns the job that deletes it.
pub fn enqueue_delete_folder(
    conn: &Connection,
    folder_id: i64,
    discard: Discard,
    held: usize,
) -> Result<i64> {
    let payload = kinds::DeleteFolderPayload {
        batch_id: crate::db::journal::new_batch(),
        folder_id,
        contents: discard,
        name: crate::db::folders::title(conn, folder_id)?.unwrap_or_default(),
        whole: u32::try_from(held).unwrap_or(u32::MAX),
        outright: 0,
    };
    table::enqueue(
        conn,
        kinds::DELETE_FOLDER,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues Empty Trash over the files it counted, and returns the job that empties them.
pub fn enqueue_empty(conn: &Connection, counted: Vec<Counted>) -> Result<i64> {
    table::enqueue(
        conn,
        kinds::EMPTY,
        &serde_json::to_string(&kinds::EmptyPayload {
            counted,
            tried: 0,
            deleted: 0,
            bytes: 0,
            gone: 0,
            kept: 0,
            stayed: Vec::new(),
        })?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues an undo of an act that moves files back between drives, described as it was asked, with
/// the number its rows are marked with taken now, and returns the job that takes it back.
pub fn enqueue_undo(conn: &Connection, batch: Batch, into: i64) -> Result<i64> {
    use crate::fs::acts::Act;
    let to = match &batch.act {
        Act::Move {
            from: Some(from), ..
        } => from.clone(),
        Act::DeleteFolder { name, .. } => name.clone(),
        _ => String::new(),
    };
    let payload = kinds::UndoPayload {
        batch_id: batch.batch_id.clone(),
        batch,
        into,
        to,
        carried: crate::fs::undo::Carried {
            undo: Some(crate::db::journal::next_undo(conn)?),
            ..crate::fs::undo::Carried::default()
        },
    };
    table::enqueue(
        conn,
        kinds::UNDO,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues a redo of what an undo took back of an act that moves files between drives, described
/// as it was asked, and returns the job that carries it out again.
pub fn enqueue_redo(conn: &Connection, batch: Batch, into: i64) -> Result<i64> {
    let payload = kinds::RedoPayload {
        carried: crate::fs::redo::Carried::asked(conn, &batch.batch_id)?,
        batch_id: batch.batch_id.clone(),
        batch,
        into,
    };
    table::enqueue(
        conn,
        kinds::REDO,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

fn enqueue_move(conn: &Connection, payload: kinds::MovePayload) -> Result<i64> {
    table::enqueue(
        conn,
        kinds::MOVE,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues an export of a scope into a zip at `dest`, and returns the job that writes it.
pub fn enqueue_export(
    conn: &Connection,
    scope: &Scope,
    naming: Naming,
    dest: &Path,
) -> Result<i64> {
    let gathered = export::gather(conn, scope)?;
    let payload = kinds::ExportPayload {
        scope: scope.clone(),
        naming,
        dest: dest.to_string_lossy().into_owned(),
        part: export::part_beside(dest).to_string_lossy().into_owned(),
        whole: u32::try_from(gathered.entries.len() + gathered.away.len()).unwrap_or(u32::MAX),
    };
    table::enqueue(
        conn,
        kinds::EXPORT,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// An export a crash or a closing left is never taken up again: its job goes, and what it had
/// written with it.
pub fn abandon_exports(conn: &Connection) -> Result<()> {
    for payload in table::take_all(conn, kinds::EXPORT)? {
        if let Ok(payload) = serde_json::from_str::<kinds::ExportPayload>(&payload) {
            let _ = std::fs::remove_file(payload.part);
        }
    }
    Ok(())
}

/// Queues a video's scrub frames, unless they are already waiting.
pub fn enqueue_scrub(conn: &Connection, item_id: i64) -> Result<()> {
    let payload = serde_json::to_string(&kinds::ItemPayload { item_id })?;
    if !table::is_pending(conn, kinds::SCRUB, &payload)? {
        table::enqueue(conn, kinds::SCRUB, &payload, kinds::PRIORITY_SCRUB)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
