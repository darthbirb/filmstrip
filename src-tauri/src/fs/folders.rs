//! Folders changed on disk: made, renamed, moved and deleted. The directory changes first and the
//! row second, so a disk that refuses never leaves a row claiming what is not there; and each
//! change is journalled, so it can be undone. DECISIONS.md "Undo".

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::items::{Known, Standing};
use crate::db::sources::{self, SourceKind};
use crate::db::{folders, in_transaction, items, journal, now, tags};
use crate::error::{AppError, Reason, Result};
use crate::fs::acts::{Act, Batch};
use crate::fs::directories::{self, Directories, Drives};
use crate::fs::folders::asked::{AskedFolder, Places};
use crate::fs::paste::Halt;
use crate::fs::recycle::{Bin, Shell};
use crate::fs::stayed::{self, Stayed};
use crate::fs::{
    PASSING, binless, items as fs_items, noclobber, paths, relocate, sanitize, take_away, trash,
    walk,
};

pub mod asked;

/// Makes a folder inside `parent_id` under `title`, as a directory and then a row.
pub fn create(conn: &Connection, parent_id: i64, title: &str, batch_id: &str) -> Result<i64> {
    let _turn = super::turn();
    make(conn, parent_id, title, |tx, id| {
        journal::record_folder_create(tx, batch_id, id, parent_id)
    })
}

/// The making itself, for a caller that has the disk's turn: `record` journals the folder in the
/// transaction that writes its row.
pub(super) fn make(
    conn: &Connection,
    parent_id: i64,
    title: &str,
    record: impl FnOnce(&Connection, i64) -> Result<()>,
) -> Result<i64> {
    if !folders::is_live(conn, parent_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    sanitize::refuse_folder_title(title)?;
    let title = sanitize::folder_title(title);
    let dir = make_dir(conn, parent_id, &title)?;
    let recorded = in_transaction(conn, |tx| {
        let id = folders::create(tx, parent_id, &title)?;
        record(tx, id)?;
        Ok(id)
    });
    if recorded.is_err() {
        let _ = std::fs::remove_dir(&dir);
    }
    recorded
}

/// Makes a folder's directory, never its parent's, and never one already there: that is a folder
/// the index has not read yet.
fn make_dir(conn: &Connection, parent_id: i64, title: &str) -> Result<PathBuf> {
    /// ERROR_FILENAME_EXCED_RANGE: a drive whose names are shorter than NTFS's.
    const NAME_TOO_LONG: i32 = 206;

    refuse_clash(conn, parent_id, title, None)?;
    let dir = paths::folder_dir(conn, parent_id)?.join(title);
    match noclobber::make_dir(&dir) {
        Ok(()) => Ok(dir),
        Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
            Err(AppError::refused(Reason::NameTaken {
                place: crate::fs::acts::name(conn, parent_id)?,
                name: title.to_string(),
                folder: dir.is_dir(),
            }))
        }
        Err(err) => {
            refuse_away(conn, parent_id)?;
            Err(match err.kind() {
                std::io::ErrorKind::NotFound => AppError::refused(Reason::FolderGone {
                    name: crate::fs::acts::name(conn, parent_id)?,
                }),
                _ if err.raw_os_error() == Some(NAME_TOO_LONG) => {
                    AppError::refused(Reason::NameTooLong)
                }
                _ => err.into(),
            })
        }
    }
}

/// Renames a folder's directory and then its row. `false` when the name is already the one it has.
/// A source's own folder is renamed as a source, which touches no directory.
pub fn rename(conn: &Connection, folder_id: i64, title: &str, batch_id: &str) -> Result<bool> {
    let _turn = super::turn();
    // Here alone: an undo puts back a name the disk had, which a person could not have typed.
    if folders::title(conn, folder_id)?.as_deref() != Some(title) {
        sanitize::refuse_folder_title(title)?;
    }
    rename_unjournalled(conn, folder_id, title, Some(batch_id))
}

/// The rename itself, which undo also uses to put a name back without journalling it again.
pub(super) fn rename_unjournalled(
    conn: &Connection,
    folder_id: i64,
    title: &str,
    batch_id: Option<&str>,
) -> Result<bool> {
    if !folders::is_live(conn, folder_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    let Some(parent_id) = folders::parent(conn, folder_id)? else {
        return Err(AppError::invalid(
            "a source's own folder is renamed as a source",
        ));
    };
    sanitize::refuse_forbidden(title)?;
    let old = folders::title(conn, folder_id)?.unwrap_or_default();
    let title = sanitize::folder_title(title);
    if title == old {
        return Ok(false);
    }
    // A change of case alone is still this folder's own name, not a clash with itself.
    refuse_clash(conn, parent_id, &title, Some(folder_id))?;

    let from = paths::folder_dir(conn, folder_id)?;
    let to = from.with_file_name(&title);
    relocate::relocate(&from, &to)
        .map_err(relocate::taken_as(|| taken(conn, parent_id, &title)))?;

    let recorded = in_transaction(conn, |tx| {
        folders::set_title(tx, folder_id, &title)?;
        tags::rebuild_subtree(tx, folder_id)?;
        if let Some(batch_id) = batch_id {
            journal::record_folder_rename(tx, batch_id, folder_id, &old, &title)?;
        }
        Ok(true)
    });
    if recorded.is_err() {
        let _ = relocate::relocate(&to, &from);
    }
    recorded
}

/// Moves a folder, with everything in it, into another. `false` when it is already there.
pub fn move_into(
    conn: &Connection,
    folder_id: i64,
    parent_id: i64,
    batch_id: &str,
) -> Result<bool> {
    let _turn = super::turn();
    move_unjournalled(conn, folder_id, parent_id, Some(batch_id))
}

/// The move itself, which undo also uses to put a folder back without journalling it again.
pub(super) fn move_unjournalled(
    conn: &Connection,
    folder_id: i64,
    parent_id: i64,
    batch_id: Option<&str>,
) -> Result<bool> {
    if !folders::is_live(conn, folder_id)? || !folders::is_live(conn, parent_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    let from_parent = parent_to_leave(conn, folder_id)?;
    if from_parent == parent_id {
        return Ok(false);
    }
    refuse_inside_itself(conn, folder_id, parent_id)?;
    let title = folders::title(conn, folder_id)?.unwrap_or_default();
    refuse_clash(conn, parent_id, &title, None)?;

    let from = paths::folder_dir(conn, folder_id)?;
    let to = paths::folder_dir(conn, parent_id)?.join(&title);
    relocate::relocate(&from, &to)
        .map_err(relocate::taken_as(|| taken(conn, parent_id, &title)))
        .map_err(|err| missing_as(conn, &from, from_parent, parent_id, err))?;

    let recorded = in_transaction(conn, |tx| {
        folders::set_parent(tx, folder_id, parent_id)?;
        tags::rebuild_subtree(tx, folder_id)?;
        if let Some(batch_id) = batch_id {
            journal::record_folder_move(tx, batch_id, folder_id, from_parent, parent_id)?;
        }
        Ok(true)
    });
    if recorded.is_err() {
        let _ = relocate::relocate(&to, &from);
    }
    recorded
}

fn parent_to_leave(conn: &Connection, folder_id: i64) -> Result<i64> {
    folders::parent(conn, folder_id)?
        .ok_or_else(|| AppError::invalid("a source's own folder sits inside nothing"))
}

fn refuse_inside_itself(conn: &Connection, folder_id: i64, parent_id: i64) -> Result<()> {
    if folders::is_within(conn, parent_id, folder_id)? {
        return Err(AppError::invalid("a folder cannot go inside itself"));
    }
    Ok(())
}

/// Refuses a folder that could go nowhere under `parent_id`, before one is made there to take it.
pub(super) fn refuse_under(conn: &Connection, folder_id: i64, parent_id: i64) -> Result<()> {
    if !folders::is_live(conn, folder_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    parent_to_leave(conn, folder_id)?;
    refuse_inside_itself(conn, folder_id, parent_id)
}

/// Where the files in a folder being deleted go. PRODUCT.md "Folders and sources".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Contents {
    /// Into the trash, with the folder.
    Trash,
    /// Permanently deleted where their drive has no Recycle Bin, once asked, and the rest into the
    /// trash, with the folder. DECISIONS.md "A drive with no Recycle Bin".
    Permanently,
    /// Into a sorting source's top level, subfolders and all.
    MoveTo {
        #[serde(rename = "sourceId")]
        source_id: i64,
    },
}

/// Where the files of a folder deleted one to a turn go: never to a sorting source, whose move
/// goes in one turn inside the command. DECISIONS.md "Background work".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Discard {
    Trash,
    Permanently,
}

impl Discard {
    /// Where a folder's files go, unless they move to a sorting source.
    pub fn of(contents: Contents) -> Option<Discard> {
        match contents {
            Contents::Trash => Some(Discard::Trash),
            Contents::Permanently => Some(Discard::Permanently),
            Contents::MoveTo { .. } => None,
        }
    }
}

impl From<Discard> for Contents {
    fn from(discard: Discard) -> Contents {
        match discard {
            Discard::Trash => Contents::Trash,
            Discard::Permanently => Contents::Permanently,
        }
    }
}

/// Whether a folder went, and what kept it when it did not.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeleteReport {
    pub deleted: bool,
    pub refused: Vec<Stayed>,
    /// How many of its files were permanently deleted, from a drive with no Recycle Bin.
    pub outright: u32,
    /// The folder and the files that stayed in it, for Retry to send back.
    pub left: AskedFolder,
}

impl DeleteReport {
    /// Reports a file that stayed, on an offline source when that is where it is.
    fn refuse_file(
        &mut self,
        conn: &Connection,
        item_id: i64,
        err: &AppError,
        places: &mut Places,
    ) -> Result<()> {
        let away = match items::folder_of(conn, item_id)? {
            Some(folder_id) => refuse_away(conn, folder_id).err(),
            None => None,
        };
        let row = stayed::file(conn, item_id, away.as_ref().unwrap_or(err))?;
        if !matches!(row.reason, Reason::Changed | Reason::OtherDrive) {
            self.left.files.extend(places.left(conn, item_id)?);
        }
        self.refused.push(row);
        Ok(())
    }

    /// Reports a folder inside the one being deleted that stayed, and with it each file in it.
    fn refuse_child(
        &mut self,
        conn: &Connection,
        folder_id: i64,
        err: &AppError,
        places: &mut Places,
    ) -> Result<()> {
        let away = refuse_away(conn, folder_id).err();
        let why = away.as_ref().unwrap_or(err);
        self.refused.push(stayed::folder(conn, folder_id, why)?);
        for item_id in items::live_under(conn, folder_id)? {
            self.left.files.extend(places.left(conn, item_id)?);
        }
        Ok(())
    }
}

/// What a folder's delete inside the command did, and why it stopped part-way, if it did. One that
/// stops before anything went is its error instead. DECISIONS.md "Right-click menus".
#[derive(Debug, Default)]
pub struct DeletedAtOnce {
    pub report: DeleteReport,
    pub stopped: Option<Reason>,
    name: String,
    to_sorting: bool,
    /// The files and folders its undo brings back, counted as each went.
    files: u32,
    folders: u32,
}

impl DeletedAtOnce {
    fn nothing_went(&self) -> bool {
        self.files + self.folders + self.report.outright == 0
    }

    /// The batch that undoes it by that count alone, for when the index cannot be read to describe
    /// it; nothing when there is nothing to undo.
    pub fn unnamed(&self, batch_id: &str) -> Option<Batch> {
        if self.files + self.folders == 0 {
            return None;
        }
        let into = self.to_sorting.then(|| sources::SORTING_BOX.to_string());
        let act = match into {
            into if self.report.deleted => Act::DeleteFolder {
                name: self.name.clone(),
                parent: String::new(),
                into,
            },
            Some(to) => Act::Move {
                from: None,
                to,
                one: None,
            },
            None => Act::Delete {
                from: None,
                one: None,
            },
        };
        Some(Batch {
            batch_id: batch_id.to_string(),
            act,
            files: self.files,
            folders: self.folders,
        })
    }
}

/// Deletes a folder, trashing or moving what it holds first, under the same batch, as `contents`
/// says; it goes once only Windows' litter is left in it. DECISIONS.md "Undo".
pub fn delete(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
    batch_id: &str,
) -> Result<DeletedAtOnce> {
    let _turn = super::turn();
    refuse_undeletable(conn, folder_id)?;
    let on = Drives::under(conn, folder_id)?;
    delete_held(conn, folder_id, contents, batch_id, &on)
}

/// `delete` for no more than what was `asked` about: nothing is deleted, and nothing returned, when
/// the folder holds any other file. DECISIONS.md "Right-click menus".
pub fn delete_asked(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
    batch_id: &str,
    asked: &AskedFolder,
) -> Result<Option<DeletedAtOnce>> {
    let _turn = super::turn();
    refuse_undeletable(conn, folder_id)?;
    // Before the check: a drive put in after it is then one the delete leaves.
    let on = asked.drives().or(Drives::under(conn, folder_id)?);
    if !asked.covers(conn, folder_id, &items::live_under(conn, folder_id)?)? {
        return Ok(None);
    }
    #[cfg(test)]
    if let Some(then) = CHECKED.with(|hook| hook.borrow_mut().take()) {
        then();
    }
    delete_held(conn, folder_id, contents, batch_id, &on).map(Some)
}

#[cfg(test)]
thread_local! {
    static CHECKED: std::cell::RefCell<Option<Box<dyn FnOnce()>>> =
        const { std::cell::RefCell::new(None) };
}

/// Runs `then` once, as this thread's next answered delete inside the command has checked its answer
/// and taken nothing yet: where a test changes the drive.
#[cfg(test)]
pub fn just_after_checking_an_answer(then: impl FnOnce() + 'static) {
    CHECKED.with(|hook| *hook.borrow_mut() = Some(Box::new(then)));
}

/// A folder as its delete on the queue was asked about it: all that delete may take.
/// DECISIONS.md "Background work".
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownFolder {
    /// When its row was made, as [`folders::made`] says; nothing in a job an earlier build stored.
    pub made: Option<i64>,
    /// Its own directory and each below it.
    pub directories: Directories,
    /// The drives they are on; nothing in a job an earlier build stored.
    #[serde(default)]
    pub drives: Drives,
    /// The files in it, but those a run before a restart is done with.
    pub item_ids: Vec<i64>,
    /// How the index had each of them.
    pub files: HashMap<i64, Known>,
    /// Left on the queue by a launch before, so what has changed on disk since stays.
    pub relaunched: bool,
}

impl KnownFolder {
    /// A folder as the index and the disk have it now; nothing of one not live.
    pub fn now(conn: &Connection, folder_id: i64) -> Result<KnownFolder> {
        let Some(made) = folders::made(conn, folder_id)? else {
            return Ok(KnownFolder::default());
        };
        let dir = paths::folder_dir(conn, folder_id)?;
        let mut known = KnownFolder {
            made: Some(made),
            directories: Directories::under(&dir),
            drives: Drives::under(conn, folder_id)?,
            ..KnownFolder::default()
        };
        for item_id in items::live_under(conn, folder_id)? {
            if let Standing::Live(file) = items::standing(conn, item_id, None)? {
                known.item_ids.push(item_id);
                known.files.insert(item_id, file);
            }
        }
        Ok(known)
    }

    /// Refuses a folder whose directory, or one below it, is not one asked about: made or moved
    /// there since, it would go with the folder though nothing in it says so. Only after a restart.
    fn refuse_new_directories(&self, conn: &Connection, folder_id: i64) -> Result<()> {
        if !self.relaunched {
            return Ok(());
        }
        let dir = paths::folder_dir(conn, folder_id)?;
        let new = self.directories.others_under(&dir);
        match new.first() {
            None => Ok(()),
            Some(first) if *first == dir => Err(AppError::refused(Reason::Changed)),
            Some(first) => Err(AppError::refused(Reason::Holds {
                name: file_name(first),
                more: new.len() as u32 - 1,
            })),
        }
    }
}

/// What a folder's delete on the queue did, and why it stopped before the end, if it did.
#[derive(Debug, Default)]
pub struct DeleteOutcome {
    pub report: DeleteReport,
    /// Files no longer in the library when their turn came, so this run deleted nothing for them.
    pub gone: u32,
    /// The files a next run goes on with: each that stayed, then each not reached.
    pub left: Vec<i64>,
    pub halted: Option<Halt>,
    pub stopped: Option<Reason>,
}

/// `delete` one file to a turn of the disk, answering to `control` between them, and only what is
/// `known` of it; the folder goes in a turn of its own once nothing is left in it. What stops it
/// keeps what it did. DECISIONS.md "Background work".
pub fn delete_watched(
    conn: &Connection,
    folder_id: i64,
    known: &KnownFolder,
    discard: Discard,
    batch_id: &str,
    whole: u32,
    control: &impl relocate::Control,
) -> DeleteOutcome {
    let asked = Asked {
        folder_id,
        known,
        contents: Contents::from(discard),
        batch_id,
    };
    let mut outcome = DeleteOutcome::default();
    outcome.report.left.made = known.made;
    outcome.report.left.on = known.drives.clone();
    if let Err(err) = asked.go_over(conn, whole, control, &mut outcome) {
        outcome.stopped = Some(Reason::of(&err));
    }
    outcome
}

/// A folder's delete on the queue, as it was asked for.
struct Asked<'a> {
    folder_id: i64,
    known: &'a KnownFolder,
    contents: Contents,
    batch_id: &'a str,
}

impl Asked<'_> {
    fn go_over(
        &self,
        conn: &Connection,
        whole: u32,
        control: &impl relocate::Control,
        outcome: &mut DeleteOutcome,
    ) -> Result<()> {
        let sent = {
            let _turn = super::turn();
            refuse_undeletable(conn, self.folder_id)?;
            trash::sent_under(conn, self.batch_id)?
        };
        let mut places = Places::default();
        let held = &self.known.item_ids;
        let mut done = whole.saturating_sub(u32::try_from(held.len()).unwrap_or(u32::MAX));
        control.progress(done, whole);
        for (at, &item_id) in held.iter().enumerate() {
            if let Some(halt) = control.halt() {
                outcome.halted = Some(halt);
                outcome.left.extend(&held[at..]);
                return Ok(());
            }
            let _turn = super::turn();
            places.next_turn();
            refuse_another(conn, self.folder_id, self.known.made)?;
            // One sent already is live again only because someone put it back.
            if !sent.contains(&item_id) {
                self.take_file(conn, item_id, outcome, &mut places)?;
            }
            done += 1;
            control.progress(done, whole);
        }
        if !outcome.report.refused.is_empty() {
            return Ok(());
        }
        if let Some(halt) = control.halt() {
            outcome.halted = Some(halt);
            return Ok(());
        }
        let _turn = super::turn();
        refuse_another(conn, self.folder_id, self.known.made)?;
        self.take_folder(conn, &mut outcome.report)
    }

    fn take_file(
        &self,
        conn: &Connection,
        item_id: i64,
        outcome: &mut DeleteOutcome,
        places: &mut Places,
    ) -> Result<()> {
        let uuid = self.known.files.get(&item_id).map(|file| &*file.uuid);
        match items::standing(conn, item_id, uuid)? {
            Standing::Gone => outcome.gone += 1,
            Standing::Live(_) if is_under(conn, item_id, self.folder_id)? => {
                let on = &self.known.drives;
                let way = Way {
                    contents: self.contents,
                    batch_id: self.batch_id,
                    since: self.known.relaunched.then_some(self.known),
                    on,
                };
                if self.known.relaunched && binless::retire_gone(conn, item_id, on)? {
                    outcome.gone += 1;
                } else if !way.send_one(conn, item_id, &mut outcome.report, places)? {
                    outcome.left.push(item_id);
                }
            }
            Standing::Live(_) | Standing::Trashed => {}
        }
        Ok(())
    }

    /// Takes the folder away once nothing has arrived in it.
    fn take_folder(&self, conn: &Connection, report: &mut DeleteReport) -> Result<()> {
        let arrived = items::live_under(conn, self.folder_id)?;
        let on = &self.known.drives;
        let kept = if let Some(&first) = arrived.first() {
            let name = items::file_of(conn, first)?
                .map(|file| file.disk_name)
                .unwrap_or_default();
            let more = arrived.len() as u32 - 1;
            Err(AppError::refused(Reason::Holds { name, more }))
        } else {
            on.refuse_other(&paths::place(conn, self.folder_id)?)
                .and_then(|()| self.known.refuse_new_directories(conn, self.folder_id))
        };
        if let Err(kept) = kept {
            let row = stayed::folder(conn, self.folder_id, &kept)?;
            report.refused.push(row);
            return Ok(());
        }
        let undoable = self.contents != Contents::Permanently
            || !binless::is_binless_folder(conn, self.folder_id)?
            || !journal::batch(conn, self.batch_id)?.is_empty();
        let undone_by = undoable.then_some(self.batch_id);
        take_away_folder(conn, self.folder_id, undone_by, on, report)
    }
}

/// Whether a file is still live at or below a folder, not moved out of it since it was listed.
fn is_under(conn: &Connection, item_id: i64, folder_id: i64) -> Result<bool> {
    if !items::is_live(conn, item_id)? {
        return Ok(false);
    }
    let Some(file) = items::file_of(conn, item_id)? else {
        return Ok(false);
    };
    let mut at = Some(file.folder_id);
    while let Some(id) = at {
        if id == folder_id {
            return Ok(true);
        }
        at = folders::parent(conn, id)?;
    }
    Ok(false)
}

/// Refuses a folder no longer live, and another given the id of the one asked about, whose row was
/// `made` at another time.
fn refuse_another(conn: &Connection, folder_id: i64, made: Option<i64>) -> Result<()> {
    let now = folders::made(conn, folder_id)?;
    if now.is_none() || now != made {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    Ok(())
}

/// Refuses a folder that is gone, or is a source's own.
fn refuse_undeletable(conn: &Connection, folder_id: i64) -> Result<()> {
    if !folders::is_live(conn, folder_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    if folders::parent(conn, folder_id)?.is_none() {
        return Err(AppError::invalid(
            "a source's own folder is removed as a source, never deleted",
        ));
    }
    Ok(())
}

/// How each file of a folder being deleted goes.
struct Way<'a> {
    contents: Contents,
    batch_id: &'a str,
    /// What the folder was as its delete was asked about, in a job left by a launch before.
    since: Option<&'a KnownFolder>,
    /// The drives it was on then.
    on: &'a Drives,
}

impl Way<'_> {
    /// Sends one file to the trash, or deletes it outright from a drive with no Recycle Bin when
    /// `contents` says so. Whether it went: one that stays is reported.
    fn send_one(
        &self,
        conn: &Connection,
        item_id: i64,
        report: &mut DeleteReport,
        places: &mut Places,
    ) -> Result<bool> {
        let went = self.send(conn, item_id, &mut report.outright);
        if let Err(err) = &went {
            report.refuse_file(conn, item_id, err, places)?;
        }
        Ok(went.is_ok())
    }

    fn send(&self, conn: &Connection, item_id: i64, outright: &mut u32) -> Result<()> {
        let mut file = None;
        if let Some(known) = self.since {
            directories::refuse_elsewhere(conn, item_id, self.on, |dir| {
                known.directories.have(dir)
            })?;
            file = known.files.get(&item_id);
        }
        if self.contents == Contents::Permanently && binless::is_binless(conn, item_id)? {
            binless::delete_unjournalled(conn, item_id, file, self.on)?;
            *outright += 1;
            return Ok(());
        }
        trash::trash_on(conn, item_id, self.batch_id, file, self.on)
    }
}

/// The whole of a folder's delete, under the caller's one turn of the disk, while it is `on` a drive
/// it was asked about on.
fn delete_held(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
    batch_id: &str,
    on: &Drives,
) -> Result<DeletedAtOnce> {
    let mut done = DeletedAtOnce::default();
    match take_all(conn, folder_id, contents, batch_id, on, &mut done) {
        Err(err) if done.nothing_went() => return Err(err),
        Err(err) => done.stopped = Some(Reason::of(&err)),
        Ok(()) => {}
    }
    Ok(done)
}

/// Takes what a folder holds and then the folder, counting in `done` each as it goes.
fn take_all(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
    batch_id: &str,
    on: &Drives,
    done: &mut DeletedAtOnce,
) -> Result<()> {
    done.name = folders::title(conn, folder_id)?.unwrap_or_default();
    let held = items::live_under(conn, folder_id)?;
    let report = &mut done.report;
    report.left.made = folders::made(conn, folder_id)?;
    report.left.on = on.clone();
    let mut places = Places::default();
    match (contents, held.is_empty()) {
        (_, true) => {}
        (None, false) => {
            return Err(AppError::invalid(format!(
                "{} holds {} files, so where they go has to be chosen",
                done.name,
                held.len()
            )));
        }
        (Some(Contents::MoveTo { source_id }), false) => {
            done.to_sorting = true;
            let inbox = sorting_root(conn, source_id)?;
            for child in folders::live_children(conn, folder_id)? {
                let inside = items::live_under(conn, child)?.len() as u32;
                match move_unjournalled(conn, child, inbox, Some(batch_id)) {
                    Ok(_) => {
                        done.files += inside;
                        done.folders += 1;
                    }
                    Err(err) => report.refuse_child(conn, child, &err, &mut places)?,
                }
            }
            for item_id in items::in_folder(conn, folder_id)?
                .into_iter()
                .map(|item| item.id)
            {
                match fs_items::move_unjournalled(conn, item_id, inbox, Some(batch_id)) {
                    Ok(_) => done.files += 1,
                    Err(err) => report.refuse_file(conn, item_id, &err, &mut places)?,
                }
            }
        }
        (Some(contents), false) => {
            let way = Way {
                contents,
                batch_id,
                since: None,
                on,
            };
            for item_id in held {
                let outright = report.outright;
                let went = way.send_one(conn, item_id, report, &mut places)?;
                if went && report.outright == outright {
                    done.files += 1;
                }
            }
        }
    }
    if report.refused.is_empty() {
        let undoable = report.outright == 0 || done.files > 0;
        take_away_folder(conn, folder_id, undoable.then_some(batch_id), on, report)?;
        if report.deleted && undoable {
            done.folders += 1;
        }
    }
    Ok(())
}

/// Takes away a folder its delete has emptied, journalled under the batch it is `undone_by`, if any;
/// one that still holds a file, or is no longer `on` a drive asked about, is reported.
fn take_away_folder(
    conn: &Connection,
    folder_id: i64,
    undone_by: Option<&str>,
    on: &Drives,
    report: &mut DeleteReport,
) -> Result<()> {
    let went = on
        .refuse_other(&paths::place(conn, folder_id)?)
        .and_then(|()| take_away_emptied(conn, folder_id, now(), undone_by));
    match went {
        Ok(()) => report.deleted = true,
        Err(
            kept @ AppError::Refused(Reason::Holds { .. } | Reason::OtherDrive | Reason::Changed),
        ) => {
            report.refused.push(stayed::folder(conn, folder_id, &kept)?);
        }
        Err(err) => return Err(err),
    }
    Ok(())
}

/// Deletes a folder again, as a redo does once what it held has gone again: under the stamp its
/// delete first retired it with, so an undo finds it once more.
pub(super) fn redelete(conn: &Connection, folder_id: i64, retired_at: i64) -> Result<()> {
    if !folders::is_live(conn, folder_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    let held = items::live_under(conn, folder_id)?;
    if let Some(&first) = held.first() {
        let name = items::file_of(conn, first)?
            .map(|file| file.disk_name)
            .unwrap_or_default();
        return Err(AppError::refused(Reason::Holds {
            name,
            more: held.len() as u32 - 1,
        }));
    }
    take_away_emptied(conn, folder_id, retired_at, None)
}

/// Refuses a folder whose source is away: it and its files are not gone, only out of reach.
fn refuse_away(conn: &Connection, folder_id: i64) -> Result<()> {
    let source = folders::location(conn, folder_id)?.source_id;
    match sources::get(conn, source)? {
        Some(source) if !Path::new(&source.root).is_dir() => {
            Err(AppError::refused(Reason::Offline {
                source: source.title,
            }))
        }
        _ => Ok(()),
    }
}

/// What a move the disk refused came to, said by what is missing: a source away with its drive, what
/// was to move, or the folder it was going into. Anything else is as it was.
pub(super) fn missing_as(
    conn: &Connection,
    from: &Path,
    left: i64,
    into: i64,
    err: AppError,
) -> AppError {
    let AppError::Io(io) = &err else {
        return err;
    };
    if let Err(away) = refuse_away(conn, left).and_then(|()| refuse_away(conn, into)) {
        return away;
    }
    if io.kind() != std::io::ErrorKind::NotFound {
        return err;
    }
    if std::fs::symlink_metadata(from).is_err() {
        let name = from.file_name().unwrap_or_default();
        return AppError::refused(Reason::NotOnDisk {
            name: name.to_string_lossy().into_owned(),
        });
    }
    match crate::fs::acts::name(conn, into) {
        Ok(name) => AppError::refused(Reason::FolderGone { name }),
        Err(_) => err,
    }
}

/// Takes away a folder that holds nothing the index shows, once only Windows' litter is left in
/// it, and retires it and everything under it at `retired_at`; refused, naming what it holds.
fn take_away_emptied(
    conn: &Connection,
    folder_id: i64,
    retired_at: i64,
    batch_id: Option<&str>,
) -> Result<()> {
    refuse_away(conn, folder_id)?;
    let dir = paths::folder_dir(conn, folder_id)?;
    let mut removed = Vec::new();
    let mut unseen = unseen_once_passed(&dir)?;
    if unseen.is_empty()
        && let Err(err) = clear_litter(&dir, &mut removed)
    {
        make_again(&removed);
        unseen = match unseen_files(&dir) {
            Ok(found) if !found.is_empty() => found,
            _ => return Err(err),
        };
    }
    if let Some(first) = unseen.first() {
        return Err(AppError::refused(Reason::Holds {
            name: file_name(first),
            more: unseen.len() as u32 - 1,
        }));
    }

    let recorded = in_transaction(conn, |tx| {
        folders::retire_subtree_at(tx, folder_id, retired_at)?;
        if let Some(batch_id) = batch_id {
            journal::record_folder_delete(tx, batch_id, folder_id, retired_at)?;
        }
        Ok(())
    });
    if let Err(err) = recorded {
        make_again(&removed);
        return Err(err);
    }
    Ok(())
}

/// Brings a deleted folder back: its directories made again, then its rows.
pub(super) fn undelete(conn: &Connection, folder_id: i64, retired_at: i64) -> Result<()> {
    let back = folders::retired_with(conn, folder_id, retired_at)?;
    if back.is_empty() {
        return Ok(());
    }
    make_dir_again(conn, folder_id)?;
    for id in &back {
        std::fs::create_dir_all(paths::folder_dir(conn, *id)?)?;
    }
    in_transaction(conn, |tx| {
        folders::restore_retired_with(tx, folder_id, retired_at)
    })
}

/// Makes a retired folder's directory again, where it was and under its own title.
fn make_dir_again(conn: &Connection, folder_id: i64) -> Result<PathBuf> {
    let title =
        folders::title(conn, folder_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    let parent = folders::parent(conn, folder_id)?
        .ok_or_else(|| AppError::invalid("a source's own folder is never deleted"))?;
    if !folders::is_live(conn, parent)? {
        return Err(AppError::refused(Reason::FolderGone {
            name: folders::title(conn, parent)?.unwrap_or_default(),
        }));
    }
    make_dir(conn, parent, &title)
}

/// Makes again a folder whose making an undo took back, under its own id, by which what the same act
/// put in it goes back, and its key and tags work again. Refused while one has its name.
pub(super) fn remake(conn: &Connection, folder_id: i64) -> Result<()> {
    let dir = make_dir_again(conn, folder_id)?;
    let revived = folders::revive(conn, folder_id);
    if revived.is_err() {
        let _ = std::fs::remove_dir(&dir);
    }
    revived
}

/// A sorting source's own folder, which is where "move them to" puts what a deleted folder held.
fn sorting_root(conn: &Connection, source_id: i64) -> Result<i64> {
    let source =
        sources::get(conn, source_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    if source.kind != SourceKind::Sorting {
        return Err(AppError::invalid(format!(
            "{} is not a sorting source",
            source.title
        )));
    }
    folders::source_root_folder(conn, source_id)
}

/// The first file that keeps a folder from going, for Explorer to show selected.
pub fn first_unseen(dir: &Path) -> Result<Option<PathBuf>> {
    Ok(unseen_files(dir)?.into_iter().next())
}

/// The files `unseen_files` finds once another program's passing file has gone, or as they are
/// after a quarter of a second. DECISIONS.md "Undo".
fn unseen_once_passed(dir: &Path) -> Result<Vec<PathBuf>> {
    let until = Instant::now() + PASSING;
    #[cfg(test)]
    let mut meanwhile = LOOKING.with(|hook| hook.borrow_mut().take());
    loop {
        #[cfg(test)]
        if let Some(then) = meanwhile.as_mut() {
            then(dir);
        }
        let unseen = unseen_files(dir)?;
        if unseen.is_empty() || Instant::now() >= until {
            return Ok(unseen);
        }
        std::thread::sleep(Duration::from_millis(1));
    }
}

#[cfg(test)]
thread_local! {
    static LOOKING: std::cell::RefCell<Option<crate::fs::Meanwhile>> =
        const { std::cell::RefCell::new(None) };
}

/// Runs `then` with the directory this thread's next delete looks in, just before each look: where
/// a test puts what another program leaves there.
#[cfg(test)]
fn just_before_looking_for_unseen(then: impl FnMut(&Path) + 'static) {
    LOOKING.with(|hook| *hook.borrow_mut() = Some(Box::new(then)));
}

/// Every file under `dir` the index does not show, but for Windows' own litter.
fn unseen_files(dir: &Path) -> Result<Vec<PathBuf>> {
    let mut found = Vec::new();
    if !dir.is_dir() {
        return Ok(found);
    }
    for entry in walkdir::WalkDir::new(dir).min_depth(1).sort_by_file_name() {
        let entry = entry.map_err(|err| AppError::invalid(err.to_string()))?;
        if entry.file_type().is_dir() {
            continue;
        }
        if !is_litter(entry.path()) {
            found.push(entry.into_path());
        }
    }
    Ok(found)
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn is_litter(path: &Path) -> bool {
    walk::IGNORED_FILES.contains(&file_name(path).to_lowercase().as_str())
}

/// Removes the litter and then each directory, deepest first and each only once it is empty, so a
/// file that arrived since the check, and stays, stops the removal rather than going with it. Each
/// directory is added to `removed` as it goes.
fn clear_litter(dir: &Path, removed: &mut Vec<PathBuf>) -> Result<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    for entry in walkdir::WalkDir::new(dir).contents_first(true) {
        let entry = entry.map_err(|err| AppError::invalid(err.to_string()))?;
        if entry.file_type().is_dir() {
            take_away(entry.path())?;
            removed.push(entry.into_path());
        } else if is_litter(entry.path()) {
            std::fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

/// Makes the directories a delete `removed` again, for a folder that stays: an undo puts files back
/// in them. DECISIONS.md "Right-click menus".
fn make_again(removed: &[PathBuf]) {
    for dir in removed.iter().rev() {
        let _ = std::fs::create_dir(dir);
    }
}

/// Takes back a folder the app made: its directory, only ever while empty, then its row, retired and
/// not forgotten, since the trash and a redo name it by its id. Returns when it was retired. What the
/// act `brought` in and a drive with no bin keeps there keeps the folder for good.
pub(super) fn unmake(
    conn: &Connection,
    folder_id: i64,
    brought: &HashSet<i64>,
) -> Result<Option<i64>> {
    if !folders::is_live(conn, folder_id)? {
        return Ok(None); // a walk found its directory gone and retired it already
    }
    refuse_away(conn, folder_id)?;
    let dir = paths::folder_dir(conn, folder_id)?;
    let holds = folders::holds_anything(conn, folder_id)?;
    if holds
        && let Some(drive) = Shell.binless(&dir)
        && items::live_under(conn, folder_id)?
            .iter()
            .any(|id| brought.contains(id))
    {
        return Err(AppError::refused(Reason::NoBin { drive }));
    }
    let taken_away = if holds {
        Err(std::io::ErrorKind::DirectoryNotEmpty.into())
    } else {
        take_away(&dir)
    };
    match taken_away {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        // Files the index has not read yet: removing the directory would take them with it.
        Err(err) if err.kind() == std::io::ErrorKind::DirectoryNotEmpty => {
            return Err(holding(conn, folder_id, &dir, err)?);
        }
        Err(err) => return Err(err.into()),
    }
    let retired_at = now();
    folders::retire_subtree_at(conn, folder_id, retired_at)?;
    Ok(Some(retired_at))
}

/// What keeps a folder from going, by the names of what is directly in it: what the index has there,
/// or else what only the disk does, or else, with that gone since, `err` as it was.
fn holding(conn: &Connection, folder_id: i64, dir: &Path, err: std::io::Error) -> Result<AppError> {
    let mut names = Vec::new();
    for item in items::in_folder(conn, folder_id)? {
        names.push(item.disk_name);
    }
    for child in folders::live_children(conn, folder_id)? {
        names.extend(folders::title(conn, child)?);
    }
    if names.is_empty() {
        let entries = std::fs::read_dir(dir)?.flatten();
        names.extend(entries.map(|entry| entry.file_name().to_string_lossy().into_owned()));
    }
    names.sort();
    let more = names.len().saturating_sub(1) as u32;
    Ok(match names.into_iter().next() {
        Some(name) => AppError::refused(Reason::Holds { name, more }),
        None => err.into(),
    })
}

fn refuse_clash(conn: &Connection, parent_id: i64, title: &str, own: Option<i64>) -> Result<()> {
    match folders::child_id(conn, parent_id, title)? {
        Some(id) if Some(id) != own => Err(taken(conn, parent_id, title)),
        _ => Ok(()),
    }
}

fn taken(conn: &Connection, parent_id: i64, title: &str) -> AppError {
    AppError::refused(Reason::NameTaken {
        place: crate::fs::acts::name(conn, parent_id).unwrap_or_default(),
        name: title.to_string(),
        folder: true,
    })
}

#[cfg(test)]
mod tests;
