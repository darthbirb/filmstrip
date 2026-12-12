use std::collections::{BTreeMap, HashSet};
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock, RwLockWriteGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use rusqlite::Connection;

use crate::db::{self, jobs as table};
use crate::error::{Reason, Result};
use crate::fs::export::{self, End};
use crate::jobs::lines::{
    Copied, Copying, DeleteKind, Deleted, Deleting, Exported, Exporting, Moved, Moving, Phase,
    Progress, Redid, Undid,
};
use crate::jobs::{kinds, worker};
use crate::media::ffmpeg::Ffmpeg;

const TICK: Duration = Duration::from_millis(500);
pub(super) const IDLE: Duration = Duration::from_millis(150);
/// How long shutdown waits for a job in flight. One still running after that is left behind,
/// and the next launch puts it back in the queue, as after a crash.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);
const MIN_WORKERS: usize = 2;
const MAX_WORKERS: usize = 8;

pub type Report = Box<dyn Fn(&Progress) + Send + Sync>;
pub type Announce = Box<dyn Fn(&Copied) + Send + Sync>;
pub type AnnounceExport = Box<dyn Fn(&Exported) + Send + Sync>;
pub type AnnounceMove = Box<dyn Fn(&Moved) + Send + Sync>;
pub type AnnounceDelete = Box<dyn Fn(&Deleted) + Send + Sync>;
pub type AnnounceUndo = Box<dyn Fn(&Undid) + Send + Sync>;
pub type AnnounceRedo = Box<dyn Fn(&Redid) + Send + Sync>;

pub struct QueueInner {
    db_path: PathBuf,
    pub(super) thumbs: PathBuf,
    /// Videos are only read while this is here. DECISIONS.md "Video and ffmpeg".
    pub(super) ffmpeg: Option<Ffmpeg>,
    pub(super) stop: AtomicBool,
    /// Set while the index is being restored: no job starts, and a walk stops before its next
    /// directory.
    pub(super) held: AtomicBool,
    /// Each job runs holding it to read; a hold takes it to write, so it waits out the jobs in flight.
    gate: RwLock<()>,
    pub(super) walking: AtomicBool,
    pub(super) walked_source: Mutex<Option<i64>>,
    pub(super) walks: AtomicU64,
    completed: AtomicU64,
    thumbed: Mutex<Vec<i64>>,
    report: Report,
    pub(super) announce: Announce,
    pub(super) exported: AnnounceExport,
    pub(super) moved: AnnounceMove,
    pub(super) deleted: AnnounceDelete,
    pub(super) undone: AnnounceUndo,
    pub(super) redone: AnnounceRedo,
    pub(super) copies: Mutex<BTreeMap<i64, Copying>>,
    pub(super) exports: Mutex<BTreeMap<i64, Exporting>>,
    pub(super) moves: Mutex<BTreeMap<i64, Moving>>,
    pub(super) deletes: Mutex<BTreeMap<i64, Deleting>>,
    /// Moves and deletes whose line has ended, so no report lists them while their row still runs.
    /// DECISIONS.md "One press, one act".
    pub(super) ended: Mutex<HashSet<i64>>,
    pub(super) cancelled: Mutex<HashSet<i64>>,
}

impl QueueInner {
    #[expect(clippy::too_many_arguments)]
    pub(super) fn new(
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
    pub(super) fn cancel_copy(&self, conn: &Connection, job_id: i64) -> Result<bool> {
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

    pub(super) fn cancel_move(&self, conn: &Connection, job_id: i64) -> Result<bool> {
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
    pub(super) fn cancel_delete(&self, conn: &Connection, job_id: i64) -> Result<bool> {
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

    pub(super) fn cancel_export(&self, conn: &Connection, job_id: i64) -> Result<bool> {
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
pub(super) fn exported(
    job_id: i64,
    payload: &kinds::ExportPayload,
    outcome: export::Outcome,
) -> Exported {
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
pub(super) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub struct JobQueue {
    pub(super) inner: Arc<QueueInner>,
    pub(super) threads: Mutex<Vec<JoinHandle<()>>>,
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
pub(super) fn settle(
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
pub(super) fn next_report(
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
pub(super) fn thumbed(inner: &QueueInner, item_id: i64) {
    let mut made = lock(&inner.thumbed);
    if !made.contains(&item_id) {
        made.push(item_id);
    }
}
