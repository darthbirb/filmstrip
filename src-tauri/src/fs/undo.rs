//! Reversing what the journal holds: one batch at a time, newest row first but for
//! `journal::in_order`. A reversal writes nothing to the journal, and each row leaves the batch for
//! the redo as it comes back, so a retry takes back only what stayed. DECISIONS.md "Undo".

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use rusqlite::Connection;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::items::ItemFile;
use crate::db::journal::{
    self, Entry, FolderCopied, FolderCreated, FolderDeleted, FolderMoved, FolderRenamed, Forgot,
    ItemCopied, ItemMoved, ItemRenamed, ItemRestored, ItemTrashed, ItemsTagged, Kept,
};
use crate::db::{tags, vocabulary};
use crate::error::{AppError, Reason, Result};
use crate::fs::acts::{self, Batch};
use crate::fs::paste::Halt;
use crate::fs::relocate::{self, Control, Unwatched};
use crate::fs::stayed::{self, Stayed};
use crate::fs::{fill, folders, items, paths, trash};

/// The act an undo or a redo carried, how much of it went, and what could not, each with where it
/// still is and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UndoReport {
    pub batch: Batch,
    pub files_back: u32,
    pub folders_back: u32,
    pub stayed: Vec<Stayed>,
    /// Whether a newer act stopped a redo before its last row; an undo is never stopped.
    pub stopped: bool,
}

/// What came of asking for an undo or a redo: done inside the command, or, for an act that moves
/// files between drives, started as a job.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Undoing {
    Done {
        report: UndoReport,
    },
    Started {
        #[serde(rename = "jobId")]
        job_id: i64,
        /// The files it moves, which nothing else sends until it ends.
        #[serde(rename = "itemIds")]
        item_ids: Vec<i64>,
    },
}

/// Reverses one batch by id.
pub fn undo_batch(conn: &Connection, batch_id: &str) -> Result<UndoReport> {
    let _turn = super::turn();
    refuse_unended(conn, batch_id)?;
    reverse_batch(conn, batch_id)
}

/// `undo_batch`, or, when a file it brings back goes between drives, the job `queue` starts for
/// the act as it is described now and a folder a file goes back to.
/// DECISIONS.md "Background work".
pub fn undo_batch_or_queue(
    conn: &Connection,
    batch_id: &str,
    queue: impl FnOnce(Batch, i64) -> Result<i64>,
) -> Result<Undoing> {
    let _turn = super::turn();
    refuse_unended(conn, batch_id)?;
    undo_or_queue(conn, batch_id, queue)
}

/// `undo_last`, or the job `queue` starts, as `undo_batch_or_queue` decides.
pub fn undo_last_or_queue(
    conn: &Connection,
    queue: impl FnOnce(Batch, i64) -> Result<i64>,
) -> Result<Option<Undoing>> {
    let _turn = super::turn();
    match journal::latest_batch(conn)? {
        Some(batch_id) => undo_or_queue(conn, &batch_id, queue).map(Some),
        None => Ok(None),
    }
}

fn refuse_unended(conn: &Connection, batch_id: &str) -> Result<()> {
    if journal::unended(conn, batch_id)? {
        return Err(AppError::invalid("that act has not ended yet"));
    }
    if journal::below_floor(conn, batch_id)? {
        return Err(AppError::invalid(
            "that act came before the index was restored",
        ));
    }
    Ok(())
}

fn undo_or_queue(
    conn: &Connection,
    batch_id: &str,
    queue: impl FnOnce(Batch, i64) -> Result<i64>,
) -> Result<Undoing> {
    let going = going(
        conn,
        item_moves(&journal::batch(conn, batch_id)?, |row| &row.inverse),
    )?;
    if let Some(into) = between_drives(conn, &going) {
        let job_id = queue(acts::describe(conn, batch_id)?, into)?;
        let item_ids = going.iter().map(|one| one.item_id).collect();
        return Ok(Undoing::Started { job_id, item_ids });
    }
    reverse_batch(conn, batch_id).map(|report| Undoing::Done { report })
}

/// A file a row moves, where it is now, and where the row takes it.
pub(super) struct Going {
    pub item_id: i64,
    file: ItemFile,
    to_folder_id: i64,
}

/// The file moves these rows make, read from the half `side` names, the forward or the inverse.
pub(super) fn item_moves(
    entries: &[Entry],
    side: impl Fn(&Entry) -> &serde_json::Value,
) -> Vec<ItemMoved> {
    moves_of(entries, journal::ITEM_MOVE, side)
}

fn moves_of<T: DeserializeOwned>(
    entries: &[Entry],
    op: &str,
    side: impl Fn(&Entry) -> &serde_json::Value,
) -> Vec<T> {
    entries
        .iter()
        .filter(|row| row.op == op && journal::gone(row).is_none())
        .filter_map(|row| serde_json::from_value(side(row).clone()).ok())
        .collect()
}

/// The files these moves take somewhere they are not already.
pub(super) fn going(conn: &Connection, moves: Vec<ItemMoved>) -> Result<Vec<Going>> {
    let mut going = Vec::new();
    for one in moves {
        let Some(file) = crate::db::items::file_of(conn, one.item_id)? else {
            continue;
        };
        if file.folder_id != one.to_folder_id {
            going.push(Going {
                item_id: one.item_id,
                file,
                to_folder_id: one.to_folder_id,
            });
        }
    }
    Ok(going)
}

/// A folder one of these files goes to from another drive or share, when any does; each folder's
/// path is looked up once.
pub(super) fn between_drives(conn: &Connection, going: &[Going]) -> Option<i64> {
    let mut dirs: HashMap<i64, Option<PathBuf>> = HashMap::new();
    let mut dir = |folder_id: i64| {
        dirs.entry(folder_id)
            .or_insert_with(|| paths::folder_dir(conn, folder_id).ok())
            .clone()
    };
    going.iter().find_map(|one| {
        let from = dir(one.file.folder_id)?;
        let to = dir(one.to_folder_id)?;
        relocate::crosses_drives(&from, &to).then_some(one.to_folder_id)
    })
}

/// Clears the part each file and folder these rows had still to move has in the folder it was
/// going to, left by a crash that cut its copy short, for a job that will not run again; `side` is
/// as `item_moves` reads it. One whose paths cannot be told is passed over.
pub(super) fn clear_parts_of(
    conn: &Connection,
    entries: &[Entry],
    side: impl Fn(&Entry) -> &serde_json::Value,
) -> Result<()> {
    for one in going(conn, item_moves(entries, &side))? {
        let (Ok(from), Ok(to)) = (
            paths::item_path(conn, one.file.folder_id, &one.file.disk_name),
            paths::folder_dir(conn, one.to_folder_id),
        ) else {
            continue;
        };
        relocate::clear_part_of(&from, &to.join(&one.file.disk_name));
    }
    for one in moves_of::<FolderMoved>(entries, journal::FOLDER_MOVE, &side) {
        if crate::db::folders::parent(conn, one.folder_id)? == Some(one.to_parent_id) {
            continue;
        }
        let (Ok(from), Ok(to), Some(title)) = (
            paths::folder_dir(conn, one.folder_id),
            paths::folder_dir(conn, one.to_parent_id),
            crate::db::folders::title(conn, one.folder_id)?,
        ) else {
            continue;
        };
        relocate::clear_part_of(&from, &to.join(title));
    }
    Ok(())
}

/// Clears the part each file and folder an undo on the queue had still to bring back has where it
/// was going, for an undo that will not run again.
pub fn clear_parts(conn: &Connection, batch_id: &str) -> Result<()> {
    let _turn = super::turn();
    let rows = journal::batch(conn, batch_id)?;
    clear_parts_of(conn, &rows, |row| &row.inverse)
}

/// Whether a batch still has anything an undo could take back: Empty Trash… and the look in the
/// Recycle Bin can take a whole act from the journal. SCHEMA.md "The undo journal".
pub fn can_undo(conn: &Connection, batch_id: &str) -> Result<bool> {
    Ok(!journal::batch(conn, batch_id)?.is_empty() && !journal::below_floor(conn, batch_id)?)
}

/// The act an undo would take back: the batch named, or the newest; none when nothing is left of
/// it, so an undo that failed can say which act it failed on.
pub fn act_to_undo(conn: &Connection, batch_id: Option<&str>) -> Result<Option<Batch>> {
    let batch_id = match batch_id {
        Some(batch_id) => batch_id.to_string(),
        None => match journal::latest_batch(conn)? {
            Some(batch_id) => batch_id,
            None => return Ok(None),
        },
    };
    if !can_undo(conn, &batch_id)? {
        return Ok(None);
    }
    acts::describe(conn, &batch_id).map(Some)
}

/// Reverses whatever was done last, in this session or an earlier one; nothing when nothing is left.
pub fn undo_last(conn: &Connection) -> Result<Option<UndoReport>> {
    let _turn = super::turn();
    match journal::latest_batch(conn)? {
        Some(batch_id) => reverse_batch(conn, &batch_id).map(Some),
        None => Ok(None),
    }
}

/// What an undo has let go of as it went, which an undo on the queue carries across a restart.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Carried {
    /// Files and folders whose way back is gone, and the rows that say so.
    pub gone: u32,
    pub folders_gone: u32,
    pub let_go: Vec<Stayed>,
    /// Whether a run before marked a row it took back as the redo's.
    pub marked: bool,
    /// The number its rows are marked with, taken as it was asked, so an undo asked after it is
    /// redone before it however the two end.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undo: Option<i64>,
}

fn reverse_batch(conn: &Connection, batch_id: &str) -> Result<UndoReport> {
    let entries = journal::batch(conn, batch_id)?;
    if entries.is_empty() {
        return Err(AppError::invalid("there is nothing left to undo here"));
    }
    // Described before anything comes back, while every name is still where the act left it.
    let batch = acts::describe(conn, batch_id)?;
    let undo = journal::next_undo(conn)?;
    let mut carried = Carried::default();
    let mut stayed = Vec::new();
    let brought = brought_in(&entries);
    for entry in &entries {
        let took = take_back(conn, entry, &brought, &Unwatched, &mut carried, &mut stayed)?;
        if let Took::Back(kept) = took {
            journal::set_undone(conn, entry.id, undo, &kept)?;
        }
    }
    report(conn, batch, &carried, stayed)
}

/// How an undo on the queue ended: what came back and what stayed, and why it ended before its
/// last row.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UndoOutcome {
    pub report: UndoReport,
    pub halted: Option<Halt>,
    /// Why it stopped before the end, when something other than a halt stopped it.
    pub stopped: Option<Reason>,
}

/// Reverses `batch`, as it was asked, a row to a turn, answering to `control` between rows and
/// within a copy: a halt leaves the rest undoable, and a run again goes on from `carried`.
/// DECISIONS.md "Background work".
pub fn undo_watched(
    conn: &Connection,
    batch: &Batch,
    carried: &mut Carried,
    control: &impl Control,
) -> Result<UndoOutcome> {
    let before = carried.let_go.clone();
    let mut stayed = Vec::new();
    let (halted, stopped) = match take_back_each(conn, batch, carried, &mut stayed, control) {
        Ok(halted) => (halted, None),
        Err(err) => (None, Some(Reason::of(&err))),
    };
    Ok(UndoOutcome {
        report: report(conn, batch.clone(), carried, [before, stayed].concat())?,
        halted,
        stopped,
    })
}

/// What an undo on the queue had brought back when it was taken off it, as `carried` says.
pub fn undo_report(conn: &Connection, batch: &Batch, carried: &Carried) -> Result<UndoReport> {
    report(conn, batch.clone(), carried, carried.let_go.clone())
}

fn take_back_each(
    conn: &Connection,
    batch: &Batch,
    carried: &mut Carried,
    stayed: &mut Vec<Stayed>,
    control: &impl Control,
) -> Result<Option<Halt>> {
    let rows = journal::batch(conn, &batch.batch_id)?;
    let whole = batch.files;
    let mut done = whole.saturating_sub(acts::count(conn, &rows)?.0);
    let mut held = journal::undone_batch(conn, &batch.batch_id)?
        .first()
        .map(|row| row.id);
    let mut dropped = carried.marked && held.is_none();
    let brought = brought_in(&rows);
    control.progress(done, whole);
    for id in rows.iter().map(|row| row.id) {
        if let Some(halt) = control.halt() {
            return Ok(Some(halt));
        }
        let _turn = super::turn();
        let Some(entry) = journal::pending_entry(conn, id)? else {
            continue;
        };
        let (files, _) = acts::count(conn, std::slice::from_ref(&entry))?;
        if let Some(row) = held
            && !journal::still_undone(conn, row)?
        {
            dropped = true;
        }
        match take_back(conn, &entry, &brought, control, carried, stayed)? {
            Took::Halted(halt) => return Ok(Some(halt)),
            Took::Back(_) if dropped => journal::drop_entry(conn, entry.id)?,
            Took::Back(kept) => {
                let undo = match carried.undo {
                    Some(undo) => undo,
                    None => *carried.undo.insert(journal::next_undo(conn)?),
                };
                journal::set_undone(conn, entry.id, undo, &kept)?;
                held.get_or_insert(entry.id);
                carried.marked = true;
            }
            Took::Stayed => {}
        }
        done = (done + files).min(whole);
        control.progress(done, whole);
    }
    Ok(None)
}

fn report(
    conn: &Connection,
    batch: Batch,
    carried: &Carried,
    stayed: Vec<Stayed>,
) -> Result<UndoReport> {
    let (files_left, folders_left) = acts::count(conn, &journal::batch(conn, &batch.batch_id)?)?;
    Ok(UndoReport {
        files_back: batch.files.saturating_sub(files_left + carried.gone),
        folders_back: batch
            .folders
            .saturating_sub(folders_left + carried.folders_gone),
        batch,
        stayed,
        stopped: false,
    })
}

/// How one row went: back, with what its redo needs; left in the journal or let go, said in what
/// stayed; or not begun, as a halt within its copy leaves it.
enum Took {
    Back(Kept),
    Stayed,
    Halted(Halt),
}

/// The files an act brought in, which its undo sends to the bin of the drive they came to.
fn brought_in(rows: &[Entry]) -> HashSet<i64> {
    let item_id = |row: &Entry| match row.op.as_str() {
        journal::ITEM_COPY => inverse::<ItemCopied>(row).ok().map(|came| came.item_id),
        journal::ITEM_RESTORE => inverse::<ItemRestored>(row).ok().map(|back| back.item_id),
        _ => None,
    };
    rows.iter()
        .filter(|row| journal::gone(row).is_none())
        .filter_map(item_id)
        .collect()
}

fn take_back(
    conn: &Connection,
    entry: &Entry,
    brought: &HashSet<i64>,
    control: &impl Control,
    carried: &mut Carried,
    stayed: &mut Vec<Stayed>,
) -> Result<Took> {
    if let Some(forgotten) = journal::gone(entry) {
        journal::drop_entry(conn, entry.id)?;
        let copy_forgotten = entry.op == journal::ITEM_COPY
            && matches!(forgotten.why, Forgot::EmptiedFromBin | Forgot::NotOnDisk);
        if !copy_forgotten {
            let one = stayed::forgotten(conn, &forgotten)?;
            let_go(conn, entry, one, carried, stayed)?;
        }
        return Ok(Took::Stayed);
    }
    // What failed stays in the journal, or it could never be tried again; a file emptied from
    // the Recycle Bin, or bound for one on a drive with none, never could be.
    match reverse(conn, entry, brought, control) {
        Ok(took) => Ok(took),
        Err(err) if tagging(entry) => Err(err),
        Err(err) => {
            let one = stayed_of(conn, entry, &err)?;
            if matches!(
                one.reason,
                Reason::GoneFromBin { .. } | Reason::NoBin { .. }
            ) {
                journal::drop_entry(conn, entry.id)?;
                let_go(conn, entry, one, carried, stayed)?;
            } else {
                stayed.push(one);
            }
            Ok(Took::Stayed)
        }
    }
}

/// Counts what a row the journal no longer holds carried, and says so.
fn let_go(
    conn: &Connection,
    entry: &Entry,
    one: Stayed,
    carried: &mut Carried,
    stayed: &mut Vec<Stayed>,
) -> Result<()> {
    let (files, folders) = acts::count(conn, std::slice::from_ref(entry))?;
    carried.gone += files;
    carried.folders_gone += folders;
    carried.let_go.push(one.clone());
    stayed.push(one);
    Ok(())
}

/// The file or folder a row that failed to come back, or to go again, is about.
pub(super) fn stayed_of(conn: &Connection, entry: &Entry, err: &AppError) -> Result<Stayed> {
    match entry.op.as_str() {
        journal::ITEM_MOVE => stayed::file(conn, inverse::<ItemMoved>(entry)?.item_id, err),
        journal::ITEM_TRASH => stayed::file(conn, inverse::<ItemTrashed>(entry)?.item_id, err),
        journal::ITEM_RENAME => stayed::file(conn, inverse::<ItemRenamed>(entry)?.item_id, err),
        journal::ITEM_RESTORE => stayed::file(conn, inverse::<ItemRestored>(entry)?.item_id, err),
        journal::FOLDER_CREATE => {
            stayed::folder(conn, inverse::<FolderCreated>(entry)?.folder_id, err)
        }
        journal::FOLDER_RENAME => {
            stayed::folder(conn, inverse::<FolderRenamed>(entry)?.folder_id, err)
        }
        journal::FOLDER_MOVE => stayed::folder(conn, inverse::<FolderMoved>(entry)?.folder_id, err),
        journal::FOLDER_DELETE => {
            stayed::folder(conn, inverse::<FolderDeleted>(entry)?.folder_id, err)
        }
        journal::ITEM_COPY => stayed::file(conn, inverse::<ItemCopied>(entry)?.item_id, err),
        journal::FOLDER_COPY => {
            stayed::folder(conn, inverse::<FolderCopied>(entry)?.folder_id, err)
        }
        other => Err(AppError::invalid(format!("{other} cannot be undone"))),
    }
}

/// A tag's row names no one file or folder that stayed: it comes back whole or not at all.
pub(super) fn tagging(entry: &Entry) -> bool {
    matches!(
        entry.op.as_str(),
        journal::ITEMS_TAG | journal::ITEMS_UNTAG | journal::RETAG
    )
}

/// Reverses one row, and keeps what its redo needs that the reversal takes away.
fn reverse(
    conn: &Connection,
    entry: &Entry,
    brought: &HashSet<i64>,
    control: &impl Control,
) -> Result<Took> {
    let kept = match entry.op.as_str() {
        journal::FOLDER_CREATE => {
            let made: FolderCreated = inverse(entry)?;
            fill::clear_parts_in(conn, &made)?;
            folders::unmake(conn, made.folder_id, brought)?;
            Kept::default()
        }
        journal::FOLDER_COPY => {
            let made: FolderCopied = inverse(entry)?;
            Kept {
                retired_at: folders::unmake(conn, made.folder_id, brought)?,
            }
        }
        journal::ITEM_MOVE => {
            let back: ItemMoved = inverse(entry)?;
            if let Some(halt) =
                items::move_unjournalled_watched(conn, back.item_id, back.to_folder_id, control)?
            {
                return Ok(Took::Halted(halt));
            }
            Kept::default()
        }
        _ => {
            reverse_only(conn, entry)?;
            Kept::default()
        }
    };
    Ok(Took::Back(kept))
}

fn reverse_only(conn: &Connection, entry: &Entry) -> Result<()> {
    match entry.op.as_str() {
        journal::FOLDER_RENAME => {
            let back: FolderRenamed = inverse(entry)?;
            folders::rename_unjournalled(conn, back.folder_id, &back.to, None).map(|_| ())
        }
        journal::FOLDER_MOVE => {
            let back: FolderMoved = inverse(entry)?;
            folders::move_unjournalled(conn, back.folder_id, back.to_parent_id, None).map(|_| ())
        }
        journal::ITEM_RENAME => {
            let back: ItemRenamed = inverse(entry)?;
            items::rename_unjournalled(conn, back.item_id, &back.to, None).map(|_| ())
        }
        journal::ITEM_TRASH => {
            let back: ItemTrashed = inverse(entry)?;
            trash::untrash(conn, back.item_id)
        }
        journal::ITEM_RESTORE => trash::unrestore(conn, &inverse(entry)?),
        journal::FOLDER_DELETE => {
            let back: FolderDeleted = inverse(entry)?;
            folders::undelete(conn, back.folder_id, back.retired_at)
        }
        journal::ITEMS_TAG => {
            let back: ItemsTagged = inverse(entry)?;
            tags::untag_items(conn, back.tag_id, &back.item_ids)
        }
        journal::ITEMS_UNTAG => tags::retag_items(conn, &inverse(entry)?),
        journal::RETAG => vocabulary::reverse(conn, &inverse(entry)?),
        // What a copy brought in goes to the trash, never straight off the disk; one already in
        // the trash, or gone from the disk and the index since, leaves nothing to take back.
        journal::ITEM_COPY => {
            let came: ItemCopied = inverse(entry)?;
            if !crate::db::items::is_live(conn, came.item_id)? {
                return Ok(());
            }
            trash::trash_unjournalled(conn, came.item_id, None, None)
        }
        other => Err(AppError::invalid(format!("{other} cannot be undone"))),
    }
}

/// The journal is JSON that outlives the code that wrote it, so a row that no longer reads is one
/// failed undo, never a crash.
fn inverse<T: DeserializeOwned>(entry: &Entry) -> Result<T> {
    serde_json::from_value(entry.inverse.clone())
        .map_err(|err| AppError::invalid(format!("journal row {} does not read: {err}", entry.id)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::sources::SourceKind;
    use crate::db::{self, folders as rows, sources};
    use crate::fs::acts::Act;
    use crate::fs::{folders, items, redo, walk};
    use std::cell::Cell;
    use std::path::{Path, PathBuf};
    use std::rc::Rc;
    use std::sync::mpsc;
    use std::time::Duration;

    fn scratch(name: &str) -> PathBuf {
        let dir = crate::testing::scratch("undo", name);
        std::fs::create_dir_all(dir.join("library/Trips/Cairo")).unwrap();
        std::fs::write(dir.join("library/Trips/Cairo/pyramid.jpg"), "p").unwrap();
        dir
    }

    fn open(dir: &Path) -> Connection {
        let mut conn = db::open(&dir.join("library.db")).unwrap();
        db::migrate(&mut conn).unwrap();
        conn
    }

    /// The library under `dir`, walked, and the id of its Trips folder.
    fn library(dir: &Path) -> (Connection, i64) {
        let conn = open(dir);
        sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
        walk::reconcile(&conn).unwrap();
        let top = rows::source_root_folder(&conn, 1).unwrap();
        let trips = rows::child_id(&conn, top, "Trips").unwrap().unwrap();
        (conn, trips)
    }

    #[test]
    fn undo_takes_back_a_folder_made_and_puts_back_a_name_changed_newest_first() {
        let dir = scratch("both");
        let (conn, trips) = library(&dir);
        let made = folders::create(&conn, trips, "Lisbon", &journal::new_batch()).unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        folders::rename(&conn, cairo, "Giza", &journal::new_batch()).unwrap();

        let first = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            first.batch.act,
            Act::RenameFolder {
                from: "Cairo".into(),
                to: "Giza".into()
            }
        );
        assert_eq!((first.folders_back, first.stayed.len()), (1, 0));
        assert!(dir.join("library/Trips/Cairo/pyramid.jpg").is_file());
        assert_eq!(rows::title(&conn, cairo).unwrap().as_deref(), Some("Cairo"));
        assert!(
            dir.join("library/Trips/Lisbon").is_dir(),
            "one undo, one batch"
        );

        let second = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            second.batch.act,
            Act::CreateFolder {
                name: "Lisbon".into(),
                parent: "Trips".into()
            }
        );
        assert!(!dir.join("library/Trips/Lisbon").exists());
        assert!(!rows::is_live(&conn, made).unwrap());
        assert_eq!(undo_last(&conn).unwrap(), None, "nothing is left to undo");
    }

    #[test]
    fn an_act_from_before_a_restore_is_never_undone_even_by_name() {
        let dir = scratch("floor");
        let (conn, trips) = library(&dir);
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let batch = journal::new_batch();
        folders::rename(&conn, cairo, "Giza", &batch).unwrap();
        journal::set_floor(&conn).unwrap();

        assert_eq!(undo_last(&conn).unwrap(), None);
        assert!(!can_undo(&conn, &batch).unwrap());
        assert!(undo_batch(&conn, &batch).is_err());
        assert!(dir.join("library/Trips/Giza").is_dir());
    }

    #[test]
    fn the_act_to_undo_is_the_one_named_or_the_newest_while_anything_is_left_of_it() {
        let dir = scratch("to-undo");
        let (conn, trips) = library(&dir);
        assert_eq!(act_to_undo(&conn, None).unwrap(), None);
        let made = journal::new_batch();
        folders::create(&conn, trips, "Lisbon", &made).unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let renamed = journal::new_batch();
        folders::rename(&conn, cairo, "Giza", &renamed).unwrap();

        let newest = act_to_undo(&conn, None).unwrap().unwrap();
        assert_eq!(newest.batch_id, renamed);
        let named = act_to_undo(&conn, Some(&made)).unwrap().unwrap();
        assert_eq!(
            named.act,
            Act::CreateFolder {
                name: "Lisbon".into(),
                parent: "Trips".into()
            }
        );
        undo_batch(&conn, &renamed).unwrap();
        assert_eq!(act_to_undo(&conn, Some(&renamed)).unwrap(), None);
    }

    #[test]
    fn what_was_done_before_the_app_closed_is_undone_after_it_opens_again() {
        let dir = scratch("restart");
        let (conn, trips) = library(&dir);
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        folders::rename(&conn, cairo, "Giza", &journal::new_batch()).unwrap();
        drop(conn);

        let reopened = open(&dir);
        undo_last(&reopened).unwrap().unwrap();
        assert!(dir.join("library/Trips/Cairo").is_dir());
        assert_eq!(
            rows::title(&reopened, cairo).unwrap().as_deref(),
            Some("Cairo")
        );
    }

    #[test]
    fn a_folder_that_has_filled_since_stays_and_its_undo_stays_in_the_journal() {
        let dir = scratch("filled");
        let (conn, trips) = library(&dir);
        let batch = journal::new_batch();
        folders::create(&conn, trips, "Lisbon", &batch).unwrap();
        std::fs::write(dir.join("library/Trips/Lisbon/tram.jpg"), "t").unwrap();

        let report = undo_batch(&conn, &batch).unwrap();
        assert_eq!((report.folders_back, report.stayed.len()), (0, 1));
        assert!(dir.join("library/Trips/Lisbon/tram.jpg").is_file());
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(batch));
    }

    #[test]
    fn a_folder_made_goes_once_another_programs_file_has_passed_through_it() {
        let dir = scratch("passing");
        let (conn, trips) = library(&dir);
        let batch = journal::new_batch();
        folders::create(&conn, trips, "Lisbon", &batch).unwrap();
        let tries = Rc::new(Cell::new(0));
        let counted = Rc::clone(&tries);
        crate::fs::just_before_taking_away(move |at| {
            counted.set(counted.get() + 1);
            match counted.get() {
                1 => std::fs::write(at.join("TRAM.JPG.tmp"), "theirs").unwrap(),
                2 => crate::fs::remove_once_let_go(&at.join("TRAM.JPG.tmp")),
                _ => {}
            }
        });

        let report = undo_batch(&conn, &batch).unwrap();
        assert_eq!((report.folders_back, report.stayed.len()), (1, 0));
        assert_eq!(tries.get(), 2);
        assert!(!dir.join("library/Trips/Lisbon").exists());
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
    }

    #[test]
    fn a_batch_already_undone_cannot_be_undone_twice() {
        let dir = scratch("twice");
        let (conn, trips) = library(&dir);
        let batch = journal::new_batch();
        folders::create(&conn, trips, "Lisbon", &batch).unwrap();
        undo_batch(&conn, &batch).unwrap();
        assert!(undo_batch(&conn, &batch).is_err());
    }

    #[test]
    fn a_change_waits_while_a_walk_has_its_turn() {
        let dir = scratch("turn");
        let (conn, trips) = library(&dir);
        drop(conn);

        let walking = crate::fs::turn();
        let (done, finished) = mpsc::channel();
        let path = dir.clone();
        let changer = std::thread::spawn(move || {
            let conn = open(&path);
            folders::create(&conn, trips, "Lisbon", &journal::new_batch()).unwrap();
            done.send(()).unwrap();
        });
        assert!(
            finished.recv_timeout(Duration::from_millis(300)).is_err(),
            "the change went ahead while the walk had its turn"
        );
        drop(walking);
        finished.recv_timeout(Duration::from_secs(10)).unwrap();
        changer.join().unwrap();
        assert!(dir.join("library/Trips/Lisbon").is_dir());
    }

    #[test]
    fn one_undo_brings_back_a_whole_selection_and_another_the_folder_moved_after_it() {
        let dir = scratch("moves");
        std::fs::write(dir.join("library/Trips/Cairo/sphinx.jpg"), "s").unwrap();
        std::fs::create_dir_all(dir.join("library/People")).unwrap();
        let (conn, trips) = library(&dir);
        let top = rows::source_root_folder(&conn, 1).unwrap();
        let people = rows::child_id(&conn, top, "People").unwrap().unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let ids: Vec<i64> = db::items::in_folder(&conn, cairo)
            .unwrap()
            .into_iter()
            .map(|item| item.id)
            .collect();

        items::move_items(&conn, &ids, people, &journal::new_batch()).unwrap();
        folders::move_into(&conn, cairo, people, &journal::new_batch()).unwrap();

        let folder = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            folder.batch.act,
            Act::MoveFolder {
                name: "Cairo".into(),
                from: "Trips".into(),
                to: "People".into()
            }
        );
        assert!(dir.join("library/Trips/Cairo").is_dir());
        let report = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            report.batch.act,
            Act::Move {
                from: Some("Cairo".into()),
                to: "People".into(),
                one: None
            }
        );
        assert_eq!((report.files_back, report.stayed.len()), (2, 0));
        assert!(dir.join("library/Trips/Cairo/pyramid.jpg").is_file());
        assert!(dir.join("library/Trips/Cairo/sphinx.jpg").is_file());
        let home = |id: &i64| db::items::folder_of(&conn, *id).unwrap() == Some(cairo);
        assert!(ids.iter().all(home));
    }

    #[test]
    fn a_file_that_cannot_go_back_because_its_name_is_taken_keeps_its_undo() {
        let dir = scratch("blocked");
        std::fs::create_dir_all(dir.join("library/People")).unwrap();
        let (conn, trips) = library(&dir);
        let top = rows::source_root_folder(&conn, 1).unwrap();
        let people = rows::child_id(&conn, top, "People").unwrap().unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let pyramid = db::items::in_folder(&conn, cairo).unwrap()[0].id;

        let batch = journal::new_batch();
        items::move_items(&conn, &[pyramid], people, &batch).unwrap();
        std::fs::write(dir.join("library/Trips/Cairo/pyramid.jpg"), "a new one").unwrap();

        let report = undo_batch(&conn, &batch).unwrap();
        assert_eq!(
            report.batch.act,
            Act::Move {
                from: Some("Cairo".into()),
                to: "People".into(),
                one: Some("pyramid.jpg".into())
            }
        );
        assert_eq!(report.files_back, 0);
        assert_eq!(report.stayed[0].id, pyramid);
        assert_eq!(
            report.stayed[0].reason,
            crate::error::Reason::NameTaken {
                place: "Cairo".into(),
                name: "pyramid.jpg".into(),
                folder: false
            }
        );
        assert!(dir.join("library/People/pyramid.jpg").is_file());
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(batch));
    }

    #[test]
    fn a_retry_takes_back_only_what_stayed_the_first_time() {
        let dir = scratch("retry");
        std::fs::write(dir.join("library/Trips/Cairo/sphinx.jpg"), "s").unwrap();
        let (conn, trips) = library(&dir);
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let ids: Vec<i64> = db::items::in_folder(&conn, cairo)
            .unwrap()
            .into_iter()
            .map(|item| item.id)
            .collect();
        let batch = journal::new_batch();
        crate::fs::trash::trash_items(&conn, &ids, &batch).unwrap();
        std::fs::write(dir.join("library/Trips/Cairo/sphinx.jpg"), "in the way").unwrap();

        let first = undo_batch(&conn, &batch).unwrap();
        assert_eq!(
            first.batch.act,
            Act::Delete {
                from: Some("Cairo".into()),
                one: None
            }
        );
        assert_eq!((first.batch.files, first.files_back), (2, 1));
        assert_eq!(first.stayed.len(), 1);

        std::fs::remove_file(dir.join("library/Trips/Cairo/sphinx.jpg")).unwrap();
        let retry = undo_batch(&conn, &batch).unwrap();
        assert_eq!((retry.batch.files, retry.files_back), (1, 1));
        assert!(retry.stayed.is_empty(), "{:?}", retry.stayed);
        assert!(dir.join("library/Trips/Cairo/pyramid.jpg").is_file());
        assert!(dir.join("library/Trips/Cairo/sphinx.jpg").is_file());
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
    }

    #[test]
    fn an_undo_of_a_file_whose_retired_row_a_move_took_over_says_so_and_leaves_nothing_to_redo() {
        let dir = scratch("retired-taken");
        std::fs::create_dir_all(dir.join("library/People")).unwrap();
        let (conn, trips) = library(&dir);
        let top = rows::source_root_folder(&conn, 1).unwrap();
        let people = rows::child_id(&conn, top, "People").unwrap().unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let pyramid = db::items::in_folder(&conn, cairo).unwrap()[0].id;
        let renamed = journal::new_batch();
        items::rename(&conn, pyramid, "giza.jpg", &renamed).unwrap();
        std::fs::remove_file(dir.join("library/Trips/Cairo/giza.jpg")).unwrap();
        walk::reconcile(&conn).unwrap();
        std::fs::write(dir.join("library/People/giza.jpg"), "another").unwrap();
        walk::reconcile(&conn).unwrap();
        let newcomer = db::items::in_folder(&conn, people).unwrap()[0].id;
        items::move_items(&conn, &[newcomer], cairo, &journal::new_batch()).unwrap();
        assert!(db::items::file_of(&conn, pyramid).unwrap().is_none());

        undo_last(&conn).unwrap().unwrap();
        let report = undo_last(&conn).unwrap().unwrap();

        assert_eq!(report.batch.batch_id, renamed);
        assert_eq!(report.files_back, 0);
        assert_eq!(
            report.stayed,
            [Stayed {
                kind: stayed::Thing::File,
                id: pyramid,
                name: "giza.jpg".into(),
                at: stayed::Whereabouts::Forgotten {
                    path: vec!["Library".into(), "Trips".into(), "Cairo".into()],
                },
                reason: Reason::NotOnDisk {
                    name: "giza.jpg".into(),
                },
            }]
        );
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
        assert!(dir.join("library/People/giza.jpg").is_file());
        assert!(!dir.join("library/Trips/Cairo/pyramid.jpg").exists());
        assert!(!dir.join("library/Trips/Cairo/giza.jpg").exists());
    }

    #[test]
    fn an_undo_after_remove_source_leaves_its_files_alone_and_leaves_nothing_to_redo() {
        let dir = scratch("source-removed");
        std::fs::create_dir_all(dir.join("phone")).unwrap();
        std::fs::write(dir.join("phone/beach.jpg"), "b").unwrap();
        let (conn, trips) = library(&dir);
        let phone = sources::add(&conn, &dir.join("phone"), "Phone", SourceKind::Library).unwrap();
        walk::reconcile(&conn).unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let pyramid = db::items::in_folder(&conn, cairo).unwrap()[0].id;
        let phone_top = rows::source_root_folder(&conn, phone.id).unwrap();
        let beach = db::items::in_folder(&conn, phone_top).unwrap()[0].id;
        let renamed = journal::new_batch();
        items::rename(&conn, pyramid, "giza.jpg", &renamed).unwrap();
        let tagged = journal::new_batch();
        db::tags::add_items_tag(&conn, &[pyramid, beach], "dusk", &tagged).unwrap();
        sources::remove(&conn, 1).unwrap();
        let set: journal::ItemsTagged =
            serde_json::from_value(journal::batch(&conn, &tagged).unwrap()[0].inverse.clone())
                .unwrap();
        assert_eq!(set.item_ids, [beach]);

        let untag = undo_last(&conn).unwrap().unwrap();
        assert_eq!(untag.batch.batch_id, tagged);
        let beach_tags: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM item_tag WHERE item_id = ?1",
                [beach],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(beach_tags, 0);

        let report = undo_last(&conn).unwrap().unwrap();
        assert_eq!(report.batch.batch_id, renamed);
        assert_eq!(report.files_back, 0);
        assert_eq!(
            report.stayed,
            [Stayed {
                kind: stayed::Thing::File,
                id: pyramid,
                name: "giza.jpg".into(),
                at: stayed::Whereabouts::Forgotten {
                    path: vec!["Library".into()],
                },
                reason: Reason::SourceRemoved {
                    source: "Library".into(),
                },
            }]
        );
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
        assert!(dir.join("library/Trips/Cairo/giza.jpg").is_file());
        assert!(!dir.join("library/Trips/Cairo/pyramid.jpg").exists());
    }

    /// Cairo's three files moved to People as one act: the act, Cairo, People and the files.
    fn three_moved(dir: &Path) -> (Connection, String, i64, i64, Vec<i64>) {
        std::fs::write(dir.join("library/Trips/Cairo/sphinx.jpg"), "s").unwrap();
        std::fs::write(dir.join("library/Trips/Cairo/tram.jpg"), "t").unwrap();
        std::fs::create_dir_all(dir.join("library/People")).unwrap();
        let (conn, trips) = library(dir);
        let top = rows::source_root_folder(&conn, 1).unwrap();
        let people = rows::child_id(&conn, top, "People").unwrap().unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let ids: Vec<i64> = db::items::in_folder(&conn, cairo)
            .unwrap()
            .into_iter()
            .map(|item| item.id)
            .collect();
        let batch = journal::new_batch();
        items::move_items(&conn, &ids, people, &batch).unwrap();
        (conn, batch, cairo, people, ids)
    }

    fn back_in(conn: &Connection, ids: &[i64], folder: i64) -> usize {
        ids.iter()
            .filter(|id| db::items::folder_of(conn, **id).unwrap() == Some(folder))
            .count()
    }

    #[test]
    fn clearing_an_undo_s_parts_passes_over_a_file_whose_way_back_cannot_be_told() {
        let dir = scratch("parts-past-unknown");
        let (conn, batch, _, _, _) = three_moved(&dir);
        let newest = journal::batch(&conn, &batch).unwrap()[0].id;
        conn.execute(
            "UPDATE journal SET inverse = json_set(inverse, '$.toFolderId', 9999) WHERE id = ?1",
            [newest],
        )
        .unwrap();
        let cairo = dir.join("library/Trips/Cairo");
        for name in ["pyramid.jpg", "sphinx.jpg", "tram.jpg"] {
            std::fs::write(cairo.join(format!(".{name}.filmstrip-part")), "half").unwrap();
        }

        clear_parts(&conn, &batch).unwrap();
        let left: Vec<_> = ["pyramid.jpg", "sphinx.jpg", "tram.jpg"]
            .into_iter()
            .filter(|name| cairo.join(format!(".{name}.filmstrip-part")).exists())
            .collect();
        assert_eq!(
            left.len(),
            1,
            "only the one with no way back stays: {left:?}"
        );
    }

    #[test]
    fn clearing_an_undo_s_parts_passes_over_a_folder_already_back_or_with_no_way_back() {
        let dir = scratch("folder-parts-past-unknown");
        std::fs::create_dir_all(dir.join("library/People")).unwrap();
        let trips_dir = dir.join("library/Trips");
        let names = ["Cairo", "Lisbon", "Porto"];
        let part = |name: &str| trips_dir.join(format!(".{name}.filmstrip-part"));
        for name in names {
            for at in [trips_dir.join(name), part(name)] {
                std::fs::create_dir_all(&at).unwrap();
                std::fs::write(at.join("pyramid.jpg"), "p").unwrap();
            }
        }
        let (conn, trips) = library(&dir);
        let top = rows::source_root_folder(&conn, 1).unwrap();
        let people = rows::child_id(&conn, top, "People").unwrap().unwrap();
        let moved = names.map(|name| rows::child_id(&conn, trips, name).unwrap().unwrap());
        let batch = journal::new_batch();
        for folder_id in moved {
            folders::move_into(&conn, folder_id, people, &batch).unwrap();
        }
        let porto = journal::batch(&conn, &batch).unwrap()[0].id;
        conn.execute(
            "UPDATE journal SET inverse = json_set(inverse, '$.toParentId', 9999) WHERE id = ?1",
            [porto],
        )
        .unwrap();
        folders::move_into(&conn, moved[1], trips, &journal::new_batch()).unwrap();

        clear_parts(&conn, &batch).unwrap();
        assert!(!part("Cairo").exists(), "still to come back");
        assert!(part("Lisbon").join("pyramid.jpg").is_file(), "back already");
        assert!(part("Porto").join("pyramid.jpg").is_file(), "no way back");
        for whole in ["People/Cairo", "Trips/Lisbon", "People/Porto"] {
            assert!(
                dir.join("library")
                    .join(whole)
                    .join("pyramid.jpg")
                    .is_file()
            );
        }
    }

    #[test]
    fn an_undo_of_a_move_on_one_drive_is_done_at_once() {
        let dir = scratch("one-drive");
        let (conn, batch, cairo, _, ids) = three_moved(&dir);
        let done = undo_batch_or_queue(&conn, &batch, |_, _| panic!("nothing is queued"));
        assert!(matches!(done, Ok(Undoing::Done { .. })), "{done:?}");
        assert_eq!(back_in(&conn, &ids, cairo), 3);
    }

    #[cfg(windows)]
    #[test]
    fn an_undo_that_moves_files_back_from_another_drive_is_queued_with_its_act_as_asked() {
        let dir = scratch("queued");
        let (conn, trips, phone_top) = library_and_phone(&dir);
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let pyramid = db::items::in_folder(&conn, cairo).unwrap()[0].id;
        let batch = journal::new_batch();
        items::move_items(&conn, &[pyramid], phone_top, &batch).unwrap();
        conn.execute("UPDATE source SET root = 'Z:\\Phone' WHERE id = 2", [])
            .unwrap();

        let asked = std::cell::RefCell::new(None);
        let started = undo_last_or_queue(&conn, |described, into| {
            *asked.borrow_mut() = Some((described, into));
            Ok(7)
        });
        assert_eq!(
            started.unwrap(),
            Some(Undoing::Started {
                job_id: 7,
                item_ids: vec![pyramid]
            })
        );
        let (described, into) = asked.take().unwrap();
        assert_eq!(
            (described.batch_id.as_str(), described.files),
            (batch.as_str(), 1)
        );
        assert_eq!(into, cairo);
        assert_eq!(
            db::items::folder_of(&conn, pyramid).unwrap(),
            Some(phone_top)
        );
        assert_eq!(
            journal::batch(&conn, &batch).unwrap().len(),
            1,
            "nothing came back yet"
        );
    }

    #[test]
    fn an_undo_on_the_queue_takes_the_turn_per_file_and_says_how_far_it_has_got() {
        let dir = scratch("watched");
        let (conn, batch, cairo, people, ids) = three_moved(&dir);
        let described = acts::describe(&conn, &batch).unwrap();
        let turns = Rc::new(Cell::new(0));
        let counted = Rc::clone(&turns);
        crate::fs::just_after_queueing(move || counted.set(counted.get() + 1));
        let heard = std::cell::RefCell::new(Vec::new());
        let control = relocate::Hearing(|done, whole| heard.borrow_mut().push((done, whole)));

        let outcome = undo_watched(&conn, &described, &mut Carried::default(), &control).unwrap();
        crate::fs::just_after_queueing(|| {});
        assert_eq!((outcome.halted, outcome.stopped), (None, None));
        assert_eq!(
            (outcome.report.files_back, outcome.report.stayed.len()),
            (3, 0)
        );
        assert_eq!(heard.take(), [(0, 3), (1, 3), (2, 3), (3, 3)]);
        assert_eq!(turns.get(), 3, "one turn of the disk a file");
        assert_eq!(back_in(&conn, &ids, cairo), 3);
        assert!(dir.join("library/Trips/Cairo/tram.jpg").is_file());

        let again = redo::redo_last(&conn).unwrap().unwrap();
        assert_eq!((again.batch.batch_id, again.files_back), (batch, 3));
        assert_eq!(back_in(&conn, &ids, people), 3);
    }

    #[test]
    fn a_cancelled_undo_leaves_each_file_back_or_where_the_move_put_it_and_the_rest_undoable() {
        let dir = scratch("cancelled");
        let (conn, batch, cairo, people, ids) = three_moved(&dir);
        let described = acts::describe(&conn, &batch).unwrap();
        let control = relocate::HaltAfter::new(1, Halt::Cancel);

        let outcome = undo_watched(&conn, &described, &mut Carried::default(), &control).unwrap();
        assert_eq!(outcome.halted, Some(Halt::Cancel));
        assert_eq!(
            (outcome.report.files_back, outcome.report.batch.files),
            (1, 3)
        );
        assert_eq!(
            (back_in(&conn, &ids, cairo), back_in(&conn, &ids, people)),
            (1, 2)
        );
        let settled = |name: &str| {
            dir.join("library/Trips/Cairo").join(name).is_file()
                != dir.join("library/People").join(name).is_file()
        };
        assert!(
            ["pyramid.jpg", "sphinx.jpg", "tram.jpg"]
                .map(settled)
                .iter()
                .all(|one| *one)
        );
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(batch.clone()));
        let redo_holds = redo::act_to_redo(&conn, None).unwrap().unwrap();
        assert_eq!(redo_holds.files, 1);

        let rest = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            (rest.batch.batch_id.as_str(), rest.files_back),
            (batch.as_str(), 2)
        );
        assert_eq!(back_in(&conn, &ids, cairo), 3);
        let again = redo::redo_last(&conn).unwrap().unwrap();
        assert_eq!(again.files_back, 3, "the redo holds the whole act");
        assert_eq!(back_in(&conn, &ids, people), 3);
    }

    #[test]
    fn an_undo_the_app_closing_stopped_goes_on_after_a_restart_and_counts_both_runs() {
        let dir = scratch("resumed");
        let (conn, batch, cairo, _, ids) = three_moved(&dir);
        let described = acts::describe(&conn, &batch).unwrap();
        let mut carried = Carried::default();
        let first = undo_watched(
            &conn,
            &described,
            &mut carried,
            &relocate::HaltAfter::new(2, Halt::Stop),
        )
        .unwrap();
        assert_eq!(first.halted, Some(Halt::Stop));
        assert_eq!(back_in(&conn, &ids, cairo), 2);
        drop(conn);

        let conn = open(&dir);
        let carried: Carried =
            serde_json::from_str(&serde_json::to_string(&carried).unwrap()).unwrap();
        let heard = std::cell::RefCell::new(Vec::new());
        let control = relocate::Hearing(|done, whole| heard.borrow_mut().push((done, whole)));
        let second = undo_watched(&conn, &described, &mut { carried }, &control).unwrap();
        assert_eq!(second.halted, None);
        assert_eq!(
            second.report.files_back, 3,
            "both runs, against the whole act"
        );
        assert_eq!(heard.take(), [(2, 3), (3, 3)]);
        assert_eq!(back_in(&conn, &ids, cairo), 3);
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
        let again = redo::redo_last(&conn).unwrap().unwrap();
        assert_eq!((again.batch.batch_id, again.files_back), (batch, 3));
    }

    #[test]
    fn what_an_undo_on_the_queue_brings_back_after_a_new_act_is_no_redo() {
        let dir = scratch("dropped");
        let (conn, batch, cairo, _, ids) = three_moved(&dir);
        let described = acts::describe(&conn, &batch).unwrap();
        let tagged = journal::new_batch();
        let control = relocate::Hearing(|done, _| {
            if done == 1 {
                db::tags::add_items_tag(&conn, &ids, "dusk", &tagged).unwrap();
            }
        });

        let outcome = undo_watched(&conn, &described, &mut Carried::default(), &control).unwrap();
        assert_eq!(outcome.report.files_back, 3);
        assert_eq!(back_in(&conn, &ids, cairo), 3);
        assert!(!redo::can_redo(&conn, &batch).unwrap());
        assert!(journal::batch(&conn, &batch).unwrap().is_empty());
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(tagged));
    }

    /// The library under `dir` with a second source, Phone, beside it: the Trips folder, and the
    /// Phone source's own folder.
    fn library_and_phone(dir: &Path) -> (Connection, i64, i64) {
        std::fs::create_dir_all(dir.join("phone")).unwrap();
        let (conn, trips) = library(dir);
        let phone = sources::add(&conn, &dir.join("phone"), "Phone", SourceKind::Library).unwrap();
        walk::reconcile(&conn).unwrap();
        let phone_top = rows::source_root_folder(&conn, phone.id).unwrap();
        (conn, trips, phone_top)
    }

    fn library_removed() -> Reason {
        Reason::SourceRemoved {
            source: "Library".into(),
        }
    }

    #[test]
    fn an_undo_of_a_file_moved_out_of_a_removed_source_says_so_and_reaches_the_act_before() {
        let dir = scratch("moved-out-of-removed");
        let (conn, trips, phone_top) = library_and_phone(&dir);
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let pyramid = db::items::in_folder(&conn, cairo).unwrap()[0].id;
        let made = journal::new_batch();
        let lisbon = folders::create(&conn, phone_top, "Lisbon", &made).unwrap();
        items::move_items(&conn, &[pyramid], phone_top, &journal::new_batch()).unwrap();
        items::move_items(&conn, &[pyramid], lisbon, &journal::new_batch()).unwrap();
        sources::remove(&conn, 1).unwrap();

        let within = undo_last(&conn).unwrap().unwrap();
        assert_eq!((within.files_back, within.stayed.len()), (1, 0));
        let report = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            report.batch.act,
            Act::Move {
                from: Some("Cairo".into()),
                to: "Phone".into(),
                one: Some("pyramid.jpg".into())
            }
        );
        assert_eq!(report.files_back, 0);
        assert_eq!(
            report.stayed,
            [Stayed {
                kind: stayed::Thing::File,
                id: pyramid,
                name: "pyramid.jpg".into(),
                at: stayed::Whereabouts::Folder {
                    folder_id: phone_top,
                    path: vec!["Phone".into()],
                },
                reason: library_removed(),
            }]
        );
        assert!(dir.join("phone/pyramid.jpg").is_file());
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(made.clone()));

        let before = undo_last(&conn).unwrap().unwrap();
        assert_eq!(before.batch.batch_id, made);
        assert!(!dir.join("phone/Lisbon").exists());
    }

    #[test]
    fn an_undo_of_a_rename_of_a_removed_source_s_folder_says_so_and_reaches_the_act_before() {
        let dir = scratch("renamed-in-removed");
        let (conn, trips, phone_top) = library_and_phone(&dir);
        let made = journal::new_batch();
        folders::create(&conn, phone_top, "Lisbon", &made).unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        folders::rename(&conn, cairo, "Giza", &journal::new_batch()).unwrap();
        sources::remove(&conn, 1).unwrap();

        let report = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            report.batch.act,
            Act::RenameFolder {
                from: "Cairo".into(),
                to: "Giza".into()
            }
        );
        assert_eq!(report.folders_back, 0);
        assert_eq!(
            report.stayed,
            [Stayed {
                kind: stayed::Thing::Folder,
                id: cairo,
                name: "Giza".into(),
                at: stayed::Whereabouts::Forgotten {
                    path: vec!["Library".into()],
                },
                reason: library_removed(),
            }]
        );
        assert!(dir.join("library/Trips/Giza/pyramid.jpg").is_file());
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(made));
    }

    #[test]
    fn an_undo_of_a_restore_out_of_a_removed_source_leaves_the_file_where_it_is_and_says_why() {
        let dir = scratch("restored-out-of-removed");
        let (conn, trips, phone_top) = library_and_phone(&dir);
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let pyramid = db::items::in_folder(&conn, cairo).unwrap()[0].id;
        trash::trash_items(&conn, &[pyramid], &journal::new_batch()).unwrap();
        trash::restore_items(&conn, &[pyramid], Some(phone_top), &journal::new_batch()).unwrap();
        sources::remove(&conn, 1).unwrap();

        let report = undo_last(&conn).unwrap().unwrap();
        assert_eq!(report.files_back, 0);
        assert_eq!(
            report.stayed,
            [Stayed {
                kind: stayed::Thing::File,
                id: pyramid,
                name: "pyramid.jpg".into(),
                at: stayed::Whereabouts::Folder {
                    folder_id: phone_top,
                    path: vec!["Phone".into()],
                },
                reason: library_removed(),
            }]
        );
        assert!(dir.join("phone/pyramid.jpg").is_file());
        assert!(db::items::is_live(&conn, pyramid).unwrap());
    }

    #[test]
    fn an_undo_of_a_folder_moved_out_of_a_removed_source_leaves_it_where_it_is_and_says_why() {
        let dir = scratch("folder-out-of-removed");
        let (conn, trips, phone_top) = library_and_phone(&dir);
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        folders::move_into(&conn, cairo, phone_top, &journal::new_batch()).unwrap();
        sources::remove(&conn, 1).unwrap();

        let report = undo_last(&conn).unwrap().unwrap();
        assert_eq!(
            report.batch.act,
            Act::MoveFolder {
                name: "Cairo".into(),
                from: "Trips".into(),
                to: "Phone".into()
            }
        );
        assert_eq!((report.files_back, report.folders_back), (0, 0));
        assert_eq!(
            report.stayed,
            [Stayed {
                kind: stayed::Thing::Folder,
                id: cairo,
                name: "Cairo".into(),
                at: stayed::Whereabouts::Folder {
                    folder_id: phone_top,
                    path: vec!["Phone".into()],
                },
                reason: library_removed(),
            }]
        );
        assert!(dir.join("phone/Cairo/pyramid.jpg").is_file());
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
    }
}
