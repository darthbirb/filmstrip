use serde::Serialize;
use ts_rs::TS;

use crate::error::Reason;
use crate::fs::acts::Batch;
use crate::fs::binless::GoneReport;
use crate::fs::empty::Emptied;
use crate::fs::export::End;
use crate::fs::fill::Unmade;
use crate::fs::folders::{Contents, DeleteReport};
use crate::fs::stayed::Stayed;
use crate::fs::trash::TrashReport;
use crate::fs::undo::UndoReport;

pub const PROGRESS_EVENT: &str = "job-progress";
pub const COPIED_EVENT: &str = "copy-done";
pub const EXPORTED_EVENT: &str = "export-done";
pub const MOVED_EVENT: &str = "move-done";
pub const DELETED_EVENT: &str = "delete-done";
pub const UNDONE_EVENT: &str = "undo-done";
pub const REDONE_EVENT: &str = "redo-done";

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
    /// The folder the move had made, taken away again when nothing went, for a retry to make.
    pub unmade: Option<Unmade>,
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
        /// What every run sent, but for those put back since, and each file that stayed.
        report: TrashReport,
        /// Files no longer in the library when their turn came.
        gone: u32,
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
        /// Files no longer in the library when their turn came, deleted by a run a crash killed or
        /// gone some other way.
        gone: u32,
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
        /// Files no longer in the library when their turn came, deleted by a run a crash killed or
        /// gone some other way.
        gone: u32,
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
