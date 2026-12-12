use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::Ordering;

use rusqlite::Connection;

use crate::db::jobs as table;
use crate::error::Result;
use crate::fs::paste::Halt;
use crate::fs::relocate;
use crate::jobs::queue::{QueueInner, lock};

/// The line a kind of job shows at the foot while it waits and runs.
pub(super) trait Line: Clone {
    /// The kinds of job that show this line.
    const KINDS: &'static [&'static str];
    /// Whether a job is listed from the moment a worker claims it until its line ends, rather than
    /// only while it waits and while its line runs. DECISIONS.md "One press, one act".
    const LISTS_CLAIMED: bool;

    /// A job's line before it begins, at none settled; nothing when its payload does not read.
    fn waiting(conn: &Connection, kind: &str, job_id: i64, payload: &str) -> Option<Self>;

    fn settled(&mut self, done: u32, whole: u32);

    /// Whether Cancel stops the job once its line has begun.
    fn cancellable(&self) -> bool {
        true
    }
}

/// Each running job's line, by job id, for one kind of line.
pub(super) struct LineTable<T>(Mutex<BTreeMap<i64, T>>);

impl<T: Line> LineTable<T> {
    pub(super) fn new() -> LineTable<T> {
        LineTable(Mutex::new(BTreeMap::new()))
    }

    pub(super) fn begin<'a>(
        &'a self,
        inner: &'a QueueInner,
        job_id: i64,
        line: T,
    ) -> LineGuard<'a, T> {
        let cancellable = line.cancellable();
        lock(&self.0).insert(job_id, line);
        LineGuard {
            inner,
            table: self,
            job_id,
            cancellable,
        }
    }

    /// Stops a running job after the file in hand. `false` when it has no line, or one Cancel does
    /// not stop.
    pub(super) fn cancel(&self, inner: &QueueInner, job_id: i64) -> bool {
        let running = lock(&self.0);
        if !running.get(&job_id).is_some_and(T::cancellable) {
            return false;
        }
        // Marked before the lines are let go, or the job's guard can drop in between and leave
        // the mark to the next job given its id.
        lock(&inner.cancelled).insert(job_id);
        drop(running);
        #[cfg(test)]
        if let Some(then) = LET_GO.take() {
            then();
        }
        true
    }

    /// Each line running, and at none settled each job of its kinds whose line has not begun,
    /// oldest first: one claimed only when the kind lists it.
    pub(super) fn listed(&self, inner: &QueueInner, conn: &Connection) -> Result<Vec<T>> {
        let running = lock(&self.0);
        // Read after the lines and before the table, or a line ending in between shows at 0%.
        let ended = lock(&inner.ended);
        let mut listed: Vec<(i64, T)> = running
            .iter()
            .map(|(job_id, line)| (*job_id, line.clone()))
            .collect();
        for kind in T::KINDS {
            for row in table::queued(conn, kind)? {
                let unlisted = row.running && (!T::LISTS_CLAIMED || ended.contains(&row.id));
                if unlisted || running.contains_key(&row.id) {
                    continue;
                }
                if let Some(line) = T::waiting(conn, kind, row.id, &row.payload) {
                    listed.push((row.id, line));
                }
            }
        }
        listed.sort_by_key(|(job_id, _)| *job_id);
        Ok(listed.into_iter().map(|(_, line)| line).collect())
    }
}

#[cfg(test)]
thread_local! {
    static LET_GO: std::cell::RefCell<Option<Box<dyn FnOnce()>>> =
        const { std::cell::RefCell::new(None) };
}

/// Runs `then` the next time this thread's Cancel finds a line it stops, as soon as it lets go of
/// the lines: the first moment another thread's job could end.
#[cfg(test)]
pub(super) fn just_after_letting_go(then: impl FnOnce() + 'static) {
    LET_GO.set(Some(Box::new(then)));
}

/// A running job's line, which goes with its Cancel as this drops, however the job ends: a panic
/// included.
pub(super) struct LineGuard<'a, T: Line> {
    pub(super) inner: &'a QueueInner,
    table: &'a LineTable<T>,
    job_id: i64,
    cancellable: bool,
}

impl<T: Line> Drop for LineGuard<'_, T> {
    fn drop(&mut self) {
        if T::LISTS_CLAIMED {
            // Ended before the line goes, or a report in between lists its running row at 0%.
            lock(&self.inner.ended).insert(self.job_id);
        }
        lock(&self.table.0).remove(&self.job_id);
        lock(&self.inner.cancelled).remove(&self.job_id);
    }
}

impl<T: Line> relocate::Control for LineGuard<'_, T> {
    fn halt(&self) -> Option<Halt> {
        if self.inner.stop.load(Ordering::Relaxed) {
            Some(Halt::Stop)
        } else if self.cancellable && lock(&self.inner.cancelled).contains(&self.job_id) {
            Some(Halt::Cancel)
        } else {
            None
        }
    }

    fn progress(&self, done: u32, whole: u32) {
        if let Some(line) = lock(&self.table.0).get_mut(&self.job_id) {
            line.settled(done, whole);
        }
    }
}
