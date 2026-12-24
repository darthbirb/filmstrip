use std::collections::HashSet;
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock, RwLockWriteGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use rusqlite::Connection;

use crate::db::{self, jobs as table, journal};
use crate::error::{Reason, Result};
use crate::fs::export::{self, End};
use crate::jobs::line_table::{Claim, LineTable};
use crate::jobs::lines::{
    Copied, Copying, Deleted, Deleting, Exported, Exporting, Moved, Moving, Phase, Progress, Redid,
    Undid,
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

pub type Listener<T> = Box<dyn Fn(&T) + Send + Sync>;

/// Who hears from the queue: its progress as it changes, and how each job with a line ended.
pub struct Listeners {
    pub report: Listener<Progress>,
    pub copied: Listener<Copied>,
    pub exported: Listener<Exported>,
    pub moved: Listener<Moved>,
    pub deleted: Listener<Deleted>,
    pub undone: Listener<Undid>,
    pub redone: Listener<Redid>,
}

#[cfg(test)]
impl Default for Listeners {
    fn default() -> Listeners {
        Listeners {
            report: Box::new(|_| {}),
            copied: Box::new(|_| {}),
            exported: Box::new(|_| {}),
            moved: Box::new(|_| {}),
            deleted: Box::new(|_| {}),
            undone: Box::new(|_| {}),
            redone: Box::new(|_| {}),
        }
    }
}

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
    pub(super) listeners: Listeners,
    pub(super) copies: LineTable<Copying>,
    pub(super) exports: LineTable<Exporting>,
    pub(super) moves: LineTable<Moving>,
    pub(super) deletes: LineTable<Deleting>,
    /// Moves and deletes whose line has ended, so no report lists them while their row still runs.
    /// DECISIONS.md "One press, one act".
    pub(super) ended: Mutex<HashSet<i64>>,
    pub(super) cancelled: Mutex<HashSet<i64>>,
}

impl QueueInner {
    pub(super) fn new(
        db_path: PathBuf,
        thumbs: PathBuf,
        ffmpeg: Option<Ffmpeg>,
        listeners: Listeners,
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
            listeners,
            copies: LineTable::new(),
            exports: LineTable::new(),
            moves: LineTable::new(),
            deletes: LineTable::new(),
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
        Ok(Progress {
            phase,
            pending: counts.pending,
            running: counts.running,
            failed: counts.failed,
            completed: self.completed.load(Ordering::Relaxed),
            copies: self.copies.listed(self, conn)?,
            exports: self.exports.listed(self, conn)?,
            moves: self.moves.listed(self, conn)?,
            deletes: self.deletes.listed(self, conn)?,
            walks: self.walks.load(Ordering::Relaxed),
            walked_source: *lock(&self.walked_source),
            thumbed: Vec::new(),
        })
    }
}

impl QueueInner {
    /// Takes the most urgent waiting job, as `table::claim` does, held in its line's table when it
    /// has a line, so Cancel finds it from the moment its row reads as running.
    pub(super) fn claim(
        &self,
        conn: &mut Connection,
    ) -> Result<Option<(table::QueuedJob, Option<Claim<'_>>)>> {
        table::claim(conn, |conn, job| {
            self.copies
                .claim(self, conn, job)
                .or_else(|| self.exports.claim(self, conn, job))
                .or_else(|| self.moves.claim(self, conn, job))
                .or_else(|| self.deletes.claim(self, conn, job))
        })
    }

    pub(super) fn cancel_copy(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        if let Some(payload) = table::cancel_pending(conn, job_id, kinds::COPY_IN)? {
            let payload: kinds::CopyPayload = serde_json::from_str(&payload)?;
            worker::cancel_waiting(self, conn, job_id, &payload)?;
            return Ok(true);
        }
        Ok(self.copies.cancel(self, job_id))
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
        Ok(self.moves.cancel(self, job_id))
    }

    /// Takes a delete off the queue while it waits, or stops one running after the file in hand;
    /// an Empty Trash running is never stopped, since what has gone has gone.
    pub(super) fn cancel_delete(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        for kind in kinds::DELETES {
            let taken = db::in_transaction(conn, |tx| {
                let payload = table::cancel_pending(tx, job_id, kind)?;
                if let Some(payload) = &payload {
                    let_go_of_put_back(tx, payload);
                }
                Ok(payload)
            })?;
            if let Some(payload) = taken {
                worker::deleted_waiting(self, conn, job_id, kind, &payload)?;
                return Ok(true);
            }
        }
        Ok(self.deletes.cancel(self, job_id))
    }

    pub(super) fn cancel_export(&self, conn: &Connection, job_id: i64) -> Result<bool> {
        if let Some(payload) = table::cancel_pending(conn, job_id, kinds::EXPORT)? {
            let payload: kinds::ExportPayload = serde_json::from_str(&payload)?;
            (self.listeners.exported)(&exported(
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
        Ok(self.exports.cancel(self, job_id))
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
    pub fn start(
        db_path: PathBuf,
        thumbs: PathBuf,
        ffmpeg: Option<Ffmpeg>,
        listeners: Listeners,
    ) -> JobQueue {
        let inner = Arc::new(QueueInner::new(db_path, thumbs, ffmpeg, listeners));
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

    /// Stops the queue until the hold is dropped: each copy, move, delete and export is cancelled,
    /// waiting, claimed or running, as is a waiting Empty Trash; a walk stops before its next
    /// directory, and the hold waits for every job in flight to end.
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
        // After the report, or a copy or an export claimed between the two is in neither.
        inner.copies.cancel_all(inner);
        inner.exports.cancel_all(inner);
        inner.moves.cancel_all(inner);
        inner.deletes.cancel_all(inner);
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
        let (job, claim) = match inner.claim(&mut conn) {
            Ok(Some(claimed)) => claimed,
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
        // Before its row leaves running: from then its id can be claimed again, and this would
        // take that claim out of the table.
        drop(claim);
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
            complete(conn, job)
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

/// Takes a job that ended off the queue. A delete lets go of the files put back since in the same
/// step: until its row goes it can run again, and it leaves those files by the rows about them.
fn complete(conn: &Connection, job: &table::QueuedJob) -> Result<()> {
    if !kinds::DELETES.contains(&job.kind.as_str()) {
        return table::complete(conn, job.id);
    }
    db::in_transaction(conn, |tx| {
        let_go_of_put_back(tx, &job.payload);
        table::complete(tx, job.id)
    })
}

/// Has the batch of a delete that ended let go of the files put back since. One that cannot, as
/// where the index does not read, keeps them, and its undo counts them as its line did.
fn let_go_of_put_back(conn: &Connection, payload: &str) {
    let Some(batch_id) = kinds::delete_batch(payload) else {
        return;
    };
    if let Err(err) = journal::let_go_of_put_back(conn, &batch_id) {
        eprintln!("a delete keeps the files put back since: {err}");
    }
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
            (inner.listeners.report)(&progress);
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
