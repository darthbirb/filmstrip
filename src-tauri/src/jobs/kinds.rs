//! What the queue can be asked to do, and in which order: a walk outranks everything, since
//! nothing else is known until it runs, thumbnails follow it, and scrub frames come last, the
//! dearest per file and the least missed.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::db::items::Known;
use crate::fs::directories::{Drives, Homes};
use crate::fs::selection::{Ran, Selection};
use crate::fs::stayed::Stayed;

pub const INDEX: &str = "index";
pub const INDEX_FOLDER: &str = "index_folder";
pub const THUMB: &str = "thumb";
pub const SCRUB: &str = "scrub";
/// Files copied in from outside the library, which counts itself rather than in the walk's line.
pub const COPY_IN: &str = "copy_in";
/// A zip written outside the library, which counts itself too.
pub const EXPORT: &str = "export";
/// Files moved between drives, which count themselves too.
pub const MOVE: &str = "move";
/// Files sent to the Recycle Bin, more than a delete sends at once; they count themselves too.
pub const TRASH: &str = "trash";
/// A folder deleted with more files in it than a delete sends at once, which counts them too.
pub const DELETE_FOLDER: &str = "delete_folder";
/// The Trash emptied, which counts its files too.
pub const EMPTY: &str = "empty";
/// Files deleted outright from a drive with no Recycle Bin, more than a delete sends at once; they
/// count themselves too.
pub const FOR_GOOD: &str = "for_good";
/// An undo that moves files back between drives, which counts them on a move's line.
pub const UNDO: &str = "undo";
/// A redo that moves files between drives again, which counts them on a move's line too.
pub const REDO: &str = "redo";
/// The kinds that count themselves on a line of their own, never in the walk's.
pub const OWN_LINES: [&str; 9] = [
    COPY_IN,
    EXPORT,
    MOVE,
    TRASH,
    DELETE_FOLDER,
    EMPTY,
    FOR_GOOD,
    UNDO,
    REDO,
];
/// The kinds that write a batch as they run, or take one back, which is no act until they end.
pub const ACTS: [&str; 6] = [COPY_IN, MOVE, TRASH, DELETE_FOLDER, UNDO, REDO];
/// The kinds that delete, each with its line.
pub const DELETES: [&str; 4] = [TRASH, DELETE_FOLDER, EMPTY, FOR_GOOD];

/// The most files a delete sends to the Recycle Bin inside its command; more are a job, since
/// each send takes the shell tens of milliseconds. DECISIONS.md "Background work".
pub const AT_ONCE: usize = 10;

/// The kinds that walk the disk. Only one runs at a time: each retires what it did not see, so a
/// second walk alongside would retire what the first had just found.
pub const WALKS: [&str; 2] = [INDEX, INDEX_FOLDER];

pub const PRIORITY_INDEX: i64 = 100;
/// A copy, a move or an export was asked for and is watched while it runs, so it starts before
/// any thumbnail.
pub const PRIORITY_COPY: i64 = 50;
pub const PRIORITY_THUMB: i64 = 20;
pub const PRIORITY_SCRUB: i64 = 1;

/// A locked or half-written file rarely fails twice; one that fails twice will fail every time.
pub const MAX_ATTEMPTS: i64 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemPayload {
    pub item_id: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderPayload {
    pub folder_id: i64,
}

/// What a copy brings in, where, and the batch its journal rows go under: the same batch when it
/// goes on after a restart, which is how it knows what already came in.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyPayload {
    pub batch_id: String,
    pub folder_id: i64,
    pub paths: Vec<String>,
    /// Every file it carries, for its line while it waits.
    #[serde(default)]
    pub whole: u32,
}

/// What an export writes, how it names the files, the zip it goes to, and where it is written
/// until it is whole.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPayload {
    pub scope: crate::fs::export::Scope,
    pub naming: crate::fs::export::Naming,
    pub dest: String,
    pub part: String,
    pub whole: u32,
}

/// What a move of files between drives carries, where, and the batch its journal rows go under:
/// the same batch when it goes on after a restart, which passes over what already went.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovePayload {
    pub batch_id: String,
    pub into: i64,
    pub item_ids: Vec<i64>,
    /// Every file it carries, for its line while it waits.
    pub whole: u32,
}

/// The files of a selection a delete was asked about, and what runs before a restart did with them
/// that no journal row counts: how many of them they went over, how many were no longer in the
/// library when their turn came, and which stayed. `way` is what only one of the two kinds keeps.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionPayload<W> {
    pub item_ids: Vec<i64>,
    /// Each file as the index had it when the job was queued, or, for a job an earlier build
    /// stored, when a launch first found it.
    #[serde(default)]
    pub known: HashMap<i64, Known>,
    /// The directory each was in then; nothing until a launch, in a job an earlier build stored.
    #[serde(default)]
    pub homes: Option<Homes>,
    /// The drives they were on as they were asked about, by what tells each from another; nothing in
    /// a job an earlier build stored.
    #[serde(default)]
    pub on: Drives,
    /// Left on the queue by a launch before, so one not as it was, or not where it was, stays.
    #[serde(default)]
    pub relaunched: bool,
    pub whole: u32,
    #[serde(default)]
    pub tried: u32,
    #[serde(default)]
    pub gone: u32,
    #[serde(default)]
    pub refused: Vec<Stayed>,
    #[serde(flatten)]
    pub way: W,
}

/// Files sent to the Recycle Bin.
pub type TrashPayload = SelectionPayload<Binned>;

/// Files Delete Permanently deletes outright.
pub type ForGoodPayload = SelectionPayload<Outright>;

/// The batch a delete's journal rows go under: the same batch when it goes on after a restart, which
/// passes over what already went, and counts it by those rows.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Binned {
    pub batch_id: String,
    /// Files of the same selection left to the question about a drive with no Recycle Bin.
    #[serde(default)]
    pub asked: u32,
}

/// How many files went permanently, which no journal row counts, and the drives they are on, as the
/// question named them.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Outright {
    #[serde(default)]
    pub deleted: u32,
    #[serde(default)]
    pub drives: Vec<String>,
}

impl<W> SelectionPayload<W> {
    /// The files, for a run to go over.
    pub fn selection(&self) -> Selection<'_> {
        Selection {
            item_ids: &self.item_ids,
            known: &self.known,
            on: &self.on,
            homes: self.homes.as_ref(),
            relaunched: self.relaunched,
            tried: self.tried,
        }
    }

    /// Adds what a run did to what the runs before it did.
    pub fn add(&mut self, ran: &mut Ran) {
        self.tried = ran.tried;
        self.gone += ran.gone;
        self.refused.append(&mut ran.refused);
    }
}

/// A folder deleted, where its files go, the batch its journal rows go under, and what runs before
/// a restart did with its files that no journal row counts.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteFolderPayload {
    pub batch_id: String,
    pub folder_id: i64,
    pub contents: crate::fs::folders::Discard,
    /// Its title as it was asked, for its line once it has gone.
    pub name: String,
    /// The files it held as it was asked.
    pub whole: u32,
    /// How many of them went permanently.
    #[serde(default)]
    pub outright: u32,
    /// How many were no longer in the library when their turn came.
    #[serde(default)]
    pub gone: u32,
    /// The folder as the index and the disk had it when the job was queued, or, for a job an
    /// earlier build stored, when a launch first found it.
    #[serde(default)]
    pub known: crate::fs::folders::KnownFolder,
}

/// What the line of a delete that waits says, read without the rest of its job, which can run to
/// megabytes and is asked about at every report.
#[derive(Debug, Deserialize)]
pub struct WaitingDelete {
    /// The folder's title, for a folder's delete.
    #[serde(default)]
    pub name: String,
    pub whole: u32,
}

/// The batch a delete writes under, read as [`WaitingDelete`] is; none for one no undo takes back.
pub fn delete_batch(payload: &str) -> Option<String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Under {
        batch_id: String,
    }
    let under: Under = serde_json::from_str(payload).ok()?;
    Some(under.batch_id)
}

/// The files Empty Trash… counted, and what runs before a restart did with them, which no journal
/// row counts: how many of them they went over, what went, and what stayed.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmptyPayload {
    pub counted: Vec<crate::fs::empty::Counted>,
    #[serde(default)]
    pub tried: u32,
    #[serde(default)]
    pub deleted: u32,
    #[serde(default)]
    pub bytes: i64,
    #[serde(default)]
    pub gone: u32,
    #[serde(default)]
    pub kept: u32,
    #[serde(default)]
    pub stayed: Vec<Stayed>,
}

/// The act an undo on the queue takes back, described as it was asked, and the folder its line
/// says the files go back to; what runs before a restart did is carried for its end.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoPayload {
    pub batch_id: String,
    pub batch: crate::fs::acts::Batch,
    pub into: i64,
    /// The place its line names, or nothing when the files came from more than one.
    pub to: String,
    #[serde(default)]
    pub carried: crate::fs::undo::Carried,
}

/// What of an act a redo on the queue carries out again, described as it was asked, and the folder
/// its line says the files go to; what runs before a restart did is carried for its end.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RedoPayload {
    pub batch_id: String,
    pub batch: crate::fs::acts::Batch,
    pub into: i64,
    #[serde(default)]
    pub carried: crate::fs::redo::Carried,
}
