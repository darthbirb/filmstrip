use std::collections::BTreeMap;
use std::sync::atomic::Ordering;
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

use crate::db::jobs::{self as table, QueuedJob};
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

    /// Whether Cancel stops the job once a worker has claimed it.
    fn cancellable(&self) -> bool {
        true
    }
}

/// A job a worker has claimed: at the line it waits with until its line begins, then running it.
enum Slot<T> {
    Claimed(T),
    Running(T),
}

impl<T> Slot<T> {
    fn line(&self) -> &T {
        match self {
            Slot::Claimed(line) | Slot::Running(line) => line,
        }
    }
}

type Slots<T> = BTreeMap<i64, Slot<T>>;

/// Each claimed or running job's line, by job id, for one kind of line.
pub(super) struct LineTable<T>(Mutex<Slots<T>>);

impl<T: Line> LineTable<T> {
    pub(super) fn new() -> LineTable<T> {
        LineTable(Mutex::new(BTreeMap::new()))
    }

    /// Holds a job a worker is claiming, when it is of this table's kinds, so Cancel finds it before
    /// its line begins. Nothing when its payload does not read, so it has no line to begin.
    pub(super) fn claim<'a>(
        &'a self,
        inner: &'a QueueInner,
        conn: &Connection,
        job: &QueuedJob,
    ) -> Option<Claim<'a>> {
        if !T::KINDS.contains(&job.kind.as_str()) {
            return None;
        }
        let line = T::waiting(conn, &job.kind, job.id, &job.payload)?;
        lock(&self.0).insert(job.id, Slot::Claimed(line));
        Some(Claim {
            inner,
            table: self,
            job_id: job.id,
        })
    }

    pub(super) fn begin<'a>(
        &'a self,
        inner: &'a QueueInner,
        job_id: i64,
        line: T,
    ) -> LineGuard<'a, T> {
        let cancellable = line.cancellable();
        lock(&self.0).insert(job_id, Slot::Running(line));
        LineGuard {
            inner,
            table: self,
            job_id,
            cancellable,
        }
    }

    /// Stops a claimed job at its first halt, or a running one after the file in hand. `false` when
    /// it is neither, or is of a kind Cancel does not stop.
    pub(super) fn cancel(&self, inner: &QueueInner, job_id: i64) -> bool {
        let slots = lock(&self.0);
        if !slots
            .get(&job_id)
            .is_some_and(|slot| slot.line().cancellable())
        {
            return false;
        }
        // Marked before the lines are let go, or the job's guard can drop in between and leave
        // the mark to the next job given its id.
        lock(&inner.cancelled).insert(job_id);
        let_go(slots);
        true
    }

    /// Stops each job a worker holds here, claimed or running, as its Cancel would.
    pub(super) fn cancel_all(&self, inner: &QueueInner) {
        let slots = lock(&self.0);
        lock(&inner.cancelled).extend(
            slots
                .iter()
                .filter(|(_, slot)| slot.line().cancellable())
                .map(|(job_id, _)| *job_id),
        );
    }

    /// Each line running, and at none settled each job of its kinds whose line has not begun,
    /// oldest first: one claimed only when the kind lists it.
    pub(super) fn listed(&self, inner: &QueueInner, conn: &Connection) -> Result<Vec<T>> {
        let slots = lock(&self.0);
        // Read after the lines and before the table, or a line ending in between shows at 0%.
        let ended = lock(&inner.ended);
        let mut listed: Vec<(i64, T)> = slots
            .iter()
            .filter_map(|(job_id, slot)| match slot {
                Slot::Running(line) => Some((*job_id, line.clone())),
                Slot::Claimed(_) => None,
            })
            .collect();
        for kind in T::KINDS {
            for row in table::queued(conn, kind)? {
                let unlisted = row.running && (!T::LISTS_CLAIMED || ended.contains(&row.id));
                if unlisted || matches!(slots.get(&row.id), Some(Slot::Running(_))) {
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

/// Lets go of the lines: the first moment another thread's job could end.
fn let_go<T>(slots: MutexGuard<'_, Slots<T>>) {
    drop(slots);
    #[cfg(test)]
    if let Some(then) = LET_GO.take() {
        then();
    }
}

#[cfg(test)]
thread_local! {
    static LET_GO: std::cell::RefCell<Option<Box<dyn FnOnce()>>> =
        const { std::cell::RefCell::new(None) };
}

/// Runs `then` the next time this thread's Cancel finds a job it stops, as soon as it lets go of
/// the lines.
#[cfg(test)]
pub(super) fn just_after_letting_go(then: impl FnOnce() + 'static) {
    LET_GO.set(Some(Box::new(then)));
}

/// A job a worker has claimed, held in its line's table from before its row reads as running, so
/// Cancel finds it before its line begins. A line that never began goes as this drops, with its
/// Cancel; one that began went as its guard dropped. DECISIONS.md "Background work".
pub(super) struct Claim<'a> {
    inner: &'a QueueInner,
    table: &'a dyn Unclaim,
    job_id: i64,
}

impl Drop for Claim<'_> {
    fn drop(&mut self) {
        self.table.unclaim(self.inner, self.job_id);
    }
}

trait Unclaim {
    fn unclaim(&self, inner: &QueueInner, job_id: i64);
}

impl<T: Line> Unclaim for LineTable<T> {
    fn unclaim(&self, inner: &QueueInner, job_id: i64) {
        let mut slots = lock(&self.0);
        if !matches!(slots.get(&job_id), Some(Slot::Claimed(_))) {
            return;
        }
        slots.remove(&job_id);
        drop(slots);
        lock(&inner.cancelled).remove(&job_id);
    }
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
        if let Some(Slot::Running(line)) = lock(&self.table.0).get_mut(&self.job_id) {
            line.settled(done, whole);
        }
    }
}
