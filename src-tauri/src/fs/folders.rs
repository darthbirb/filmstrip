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
use crate::fs::paste::Halt;
use crate::fs::recycle::{self, Bin, Shell};
use crate::fs::stayed::{self, Stayed};
use crate::fs::{
    PASSING, binless, items as fs_items, noclobber, paths, relocate, sanitize, take_away, trash,
    walk,
};

/// Makes a folder inside `parent_id` under `title`, as a directory and then a row.
pub fn create(conn: &Connection, parent_id: i64, title: &str, batch_id: &str) -> Result<i64> {
    let _turn = super::turn();
    make(conn, parent_id, title, Some(batch_id))
}

/// The making itself, which a redo also uses to make a folder again without journalling it.
pub(super) fn make(
    conn: &Connection,
    parent_id: i64,
    title: &str,
    batch_id: Option<&str>,
) -> Result<i64> {
    if !folders::is_live(conn, parent_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    sanitize::refuse_forbidden(title)?;
    let title = sanitize::folder_title(title);
    refuse_clash(conn, parent_id, &title, None)?;

    let dir = paths::folder_dir(conn, parent_id)?.join(&title);
    // Not create_dir_all: a directory already there is a folder the index has not read yet.
    std::fs::create_dir(&dir).map_err(|err| match err.kind() {
        std::io::ErrorKind::AlreadyExists => taken(conn, parent_id, &title),
        _ => err.into(),
    })?;

    let recorded = in_transaction(conn, |tx| {
        let id = folders::create(tx, parent_id, &title)?;
        if let Some(batch_id) = batch_id {
            journal::record_folder_create(tx, batch_id, id, parent_id)?;
        }
        Ok(id)
    });
    if recorded.is_err() {
        let _ = std::fs::remove_dir(&dir);
    }
    recorded
}

/// Renames a folder's directory and then its row. `false` when the name is already the one it has.
/// A source's own folder is renamed as a source, which touches no directory.
pub fn rename(conn: &Connection, folder_id: i64, title: &str, batch_id: &str) -> Result<bool> {
    let _turn = super::turn();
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
    let Some(from_parent) = folders::parent(conn, folder_id)? else {
        return Err(AppError::invalid(
            "a source's own folder sits inside nothing",
        ));
    };
    if from_parent == parent_id {
        return Ok(false);
    }
    if folders::is_within(conn, parent_id, folder_id)? {
        return Err(AppError::invalid("a folder cannot go inside itself"));
    }
    let title = folders::title(conn, folder_id)?.unwrap_or_default();
    refuse_clash(conn, parent_id, &title, None)?;

    let from = paths::folder_dir(conn, folder_id)?;
    let to = paths::folder_dir(conn, parent_id)?.join(&title);
    relocate::relocate(&from, &to)
        .map_err(relocate::taken_as(|| taken(conn, parent_id, &title)))?;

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
}

/// Deletes a folder, trashing or moving what it holds first, under the same batch, as `contents`
/// says; it goes once only Windows' litter is left in it. DECISIONS.md "Undo".
pub fn delete(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
    batch_id: &str,
) -> Result<DeleteReport> {
    let _turn = super::turn();
    delete_held(conn, folder_id, contents, batch_id)
}

/// A folder as its delete on the queue was asked about it: all that delete may take.
/// DECISIONS.md "Background work".
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownFolder {
    /// When its row was made, as [`folders::made`] says; nothing in a job an earlier build stored.
    pub made: Option<i64>,
    /// Its own directory and each below it, by its identity on disk.
    pub directories: HashSet<String>,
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
            directories: directories(&dir).filter_map(|(_, itself)| itself).collect(),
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
/// `known` of it; the folder goes in a turn of its own once nothing is left in it.
/// DECISIONS.md "Background work".
pub fn delete_watched(
    conn: &Connection,
    folder_id: i64,
    known: &KnownFolder,
    discard: Discard,
    batch_id: &str,
    whole: u32,
    control: &impl relocate::Control,
) -> Result<DeleteOutcome> {
    let contents = Contents::from(discard);
    let mut outcome = DeleteOutcome::default();
    let sent = {
        let _turn = super::turn();
        refuse_undeletable(conn, folder_id)?;
        trash::sent_under(conn, batch_id)?
    };
    let mut done = whole.saturating_sub(u32::try_from(known.item_ids.len()).unwrap_or(u32::MAX));
    control.progress(done, whole);
    for (at, &item_id) in known.item_ids.iter().enumerate() {
        if let Some(halt) = control.halt() {
            outcome.halted = Some(halt);
            outcome.left.extend(&known.item_ids[at..]);
            return Ok(outcome);
        }
        let _turn = super::turn();
        if !is_known(conn, folder_id, known)? {
            outcome.stopped = Some(Reason::NotIndexed);
            return Ok(outcome);
        }
        let asked = known.files.get(&item_id);
        match items::standing(conn, item_id, asked.map(|asked| asked.uuid.as_str()))? {
            Standing::Gone => outcome.gone += 1,
            // Sent by a run a crash killed, and since put back.
            Standing::Live(_) if sent.contains(&item_id) => {}
            Standing::Live(_) if is_under(conn, item_id, folder_id)? => {
                let asked = asked.filter(|_| known.relaunched);
                let gone = if known.relaunched {
                    binless::gone_from(conn, item_id)?
                } else {
                    None
                };
                let report = &mut outcome.report;
                if let Some(from) = gone {
                    binless::retire_deleted(conn, item_id, &from);
                    outcome.gone += 1;
                } else if !send_one(conn, item_id, contents, batch_id, asked, report)? {
                    outcome.left.push(item_id);
                }
            }
            Standing::Live(_) | Standing::Trashed => {}
        }
        done += 1;
        control.progress(done, whole);
    }
    if !outcome.report.refused.is_empty() {
        return Ok(outcome);
    }
    if let Some(halt) = control.halt() {
        outcome.halted = Some(halt);
        return Ok(outcome);
    }
    let _turn = super::turn();
    if !is_known(conn, folder_id, known)? {
        outcome.stopped = Some(Reason::NotIndexed);
        return Ok(outcome);
    }
    let arrived = items::live_under(conn, folder_id)?;
    if let Some(&first) = arrived.first() {
        let name = items::file_of(conn, first)?
            .map(|file| file.disk_name)
            .unwrap_or_default();
        let holds = AppError::refused(Reason::Holds {
            name,
            more: arrived.len() as u32 - 1,
        });
        outcome
            .report
            .refused
            .push(stayed::folder(conn, folder_id, &holds)?);
        return Ok(outcome);
    }
    if known.relaunched
        && let Err(new) = refuse_new_directories(conn, folder_id, &known.directories)
    {
        outcome
            .report
            .refused
            .push(stayed::folder(conn, folder_id, &new)?);
        return Ok(outcome);
    }
    let undoable = contents != Contents::Permanently
        || !binless::is_binless_folder(conn, folder_id)?
        || !journal::batch(conn, batch_id)?.is_empty();
    take_away_folder(conn, folder_id, batch_id, undoable, &mut outcome.report)?;
    Ok(outcome)
}

/// Whether a folder is still live, and the one asked about rather than another given its id.
fn is_known(conn: &Connection, folder_id: i64, known: &KnownFolder) -> Result<bool> {
    let made = folders::made(conn, folder_id)?;
    Ok(made.is_some() && made == known.made)
}

/// Each directory at and below `dir`, parents first, with its identity on disk, which stays with it
/// through a rename or a move on its drive; nothing for one that cannot be read.
fn directories(dir: &Path) -> impl Iterator<Item = (PathBuf, Option<String>)> {
    walkdir::WalkDir::new(dir)
        .sort_by_file_name()
        .into_iter()
        .flatten()
        .filter(|entry| entry.file_type().is_dir())
        .map(|entry| {
            let itself = recycle::dir_at(entry.path());
            (entry.into_path(), itself)
        })
}

/// Refuses a folder whose directory, or one below it, is not among those `asked` about: made or
/// moved there since, it would go with the folder though nothing in it says so.
fn refuse_new_directories(
    conn: &Connection,
    folder_id: i64,
    asked: &HashSet<String>,
) -> Result<()> {
    let dir = paths::folder_dir(conn, folder_id)?;
    let new: Vec<PathBuf> = directories(&dir)
        .filter(|(_, itself)| itself.as_ref().is_none_or(|itself| !asked.contains(itself)))
        .map(|(at, _)| at)
        .collect();
    match new.first() {
        None => Ok(()),
        Some(first) if *first == dir => Err(AppError::refused(Reason::Changed)),
        Some(first) => Err(AppError::refused(Reason::Holds {
            name: file_name(first),
            more: new.len() as u32 - 1,
        })),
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

/// Sends one file of a folder being deleted to the trash, or deletes it outright from a drive with
/// no Recycle Bin when `contents` says so. Whether it went: one that stays, as one no longer as it
/// was `asked` about does, is reported.
fn send_one(
    conn: &Connection,
    item_id: i64,
    contents: Contents,
    batch_id: &str,
    asked: Option<&Known>,
    report: &mut DeleteReport,
) -> Result<bool> {
    let went = if contents == Contents::Permanently && binless::is_binless(conn, item_id)? {
        binless::delete_unjournalled(conn, item_id, asked).map(|()| report.outright += 1)
    } else {
        trash::trash_unjournalled(conn, item_id, Some(batch_id), asked)
    };
    if let Err(err) = &went {
        report.refused.push(stayed::file(conn, item_id, err)?);
    }
    Ok(went.is_ok())
}

/// The whole of a folder's delete, under the caller's one turn of the disk.
fn delete_held(
    conn: &Connection,
    folder_id: i64,
    contents: Option<Contents>,
    batch_id: &str,
) -> Result<DeleteReport> {
    refuse_undeletable(conn, folder_id)?;
    let title = folders::title(conn, folder_id)?.unwrap_or_default();
    let held = items::live_under(conn, folder_id)?;
    let mut report = DeleteReport::default();
    match (contents, held.is_empty()) {
        (_, true) => {}
        (None, false) => {
            return Err(AppError::invalid(format!(
                "{title} holds {} files, so where they go has to be chosen",
                held.len()
            )));
        }
        (Some(Contents::MoveTo { source_id }), false) => {
            let inbox = sorting_root(conn, source_id)?;
            for child in folders::live_children(conn, folder_id)? {
                if let Err(err) = move_unjournalled(conn, child, inbox, Some(batch_id)) {
                    report.refused.push(stayed::folder(conn, child, &err)?);
                }
            }
            for item_id in items::in_folder(conn, folder_id)?
                .into_iter()
                .map(|item| item.id)
            {
                if let Err(err) = fs_items::move_unjournalled(conn, item_id, inbox, Some(batch_id))
                {
                    report.refused.push(stayed::file(conn, item_id, &err)?);
                }
            }
        }
        (Some(contents), false) => {
            for item_id in held {
                send_one(conn, item_id, contents, batch_id, None, &mut report)?;
            }
        }
    }
    if report.refused.is_empty() {
        let undoable = report.outright == 0 || !journal::batch(conn, batch_id)?.is_empty();
        take_away_folder(conn, folder_id, batch_id, undoable, &mut report)?;
    }
    Ok(report)
}

/// Takes away a folder its delete has emptied, journalled under `batch_id` when it is `undoable`;
/// one that still holds a file is reported.
fn take_away_folder(
    conn: &Connection,
    folder_id: i64,
    batch_id: &str,
    undoable: bool,
    report: &mut DeleteReport,
) -> Result<()> {
    match take_away_emptied(conn, folder_id, now(), undoable.then_some(batch_id)) {
        Ok(()) => report.deleted = true,
        Err(holds @ AppError::Refused(Reason::Holds { .. })) => {
            report
                .refused
                .push(stayed::folder(conn, folder_id, &holds)?);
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

/// Takes away a folder that holds nothing the index shows, once only Windows' litter is left in
/// it, and retires it and everything under it at `retired_at`; refused, naming what it holds.
fn take_away_emptied(
    conn: &Connection,
    folder_id: i64,
    retired_at: i64,
    batch_id: Option<&str>,
) -> Result<()> {
    let dir = paths::folder_dir(conn, folder_id)?;
    let mut unseen = unseen_once_passed(&dir)?;
    if unseen.is_empty()
        && let Err(err) = clear_litter(&dir)
    {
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

    let subtree: Vec<PathBuf> = folders::descendants(conn, folder_id)?
        .into_iter()
        .map(|id| paths::folder_dir(conn, id))
        .collect::<Result<_>>()?;
    let recorded = in_transaction(conn, |tx| {
        folders::retire_subtree_at(tx, folder_id, retired_at)?;
        if let Some(batch_id) = batch_id {
            journal::record_folder_delete(tx, batch_id, folder_id, retired_at)?;
        }
        Ok(())
    });
    if let Err(err) = recorded {
        for path in std::iter::once(&dir).chain(&subtree) {
            let _ = std::fs::create_dir_all(path);
        }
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
    let title = folders::title(conn, folder_id)?.unwrap_or_default();
    let parent = folders::parent(conn, folder_id)?
        .ok_or_else(|| AppError::invalid("a source's own folder is never deleted"))?;
    let gone = || -> Result<AppError> {
        Ok(AppError::refused(Reason::FolderGone {
            name: folders::title(conn, parent)?.unwrap_or_default(),
        }))
    };
    if !folders::is_live(conn, parent)? {
        return Err(gone()?);
    }
    refuse_clash(conn, parent, &title, Some(folder_id))?;
    let top = paths::folder_dir(conn, folder_id)?;
    match noclobber::make_dir(&top) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Err(gone()?),
        Err(err) => {
            return Err(relocate::taken_as(|| taken(conn, parent, &title))(
                err.into(),
            ));
        }
    }
    for id in &back {
        std::fs::create_dir_all(paths::folder_dir(conn, *id)?)?;
    }
    in_transaction(conn, |tx| {
        folders::restore_retired_with(tx, folder_id, retired_at)
    })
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
/// file that arrived since the check, and stays, stops the removal rather than going with it.
fn clear_litter(dir: &Path) -> Result<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    for entry in walkdir::WalkDir::new(dir).contents_first(true) {
        let entry = entry.map_err(|err| AppError::invalid(err.to_string()))?;
        if entry.file_type().is_dir() {
            take_away(entry.path())?;
        } else if is_litter(entry.path()) {
            std::fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

/// Takes back a folder the app made: its directory, while still empty, and then its row.
pub(super) fn unmake(conn: &Connection, folder_id: i64) -> Result<()> {
    if !folders::is_live(conn, folder_id)? {
        return Ok(()); // a walk found its directory gone and retired it already
    }
    let title = folders::title(conn, folder_id)?.unwrap_or_default();
    if folders::holds_anything(conn, folder_id)? {
        return Err(AppError::invalid(format!(
            "{title} holds something now, so it stays"
        )));
    }
    let dir = paths::folder_dir(conn, folder_id)?;
    match take_away(&dir) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        // Files the index has not read yet: removing the directory would take them with it.
        Err(_) => {
            return Err(AppError::invalid(format!(
                "{title} holds something now, so it stays"
            )));
        }
    }
    folders::forget(conn, folder_id)
}

/// Takes back a folder a copy made, once what came into it has gone: its directory while still
/// empty, then its row, which is retired rather than forgotten since the trash still names it as
/// where its files came from. When it was retired, for a redo to make it again.
pub(super) fn unmake_copy(
    conn: &Connection,
    folder_id: i64,
    brought: &HashSet<i64>,
) -> Result<Option<i64>> {
    if !folders::is_live(conn, folder_id)? {
        return Ok(None);
    }
    let title = folders::title(conn, folder_id)?.unwrap_or_default();
    let dir = paths::folder_dir(conn, folder_id)?;
    let holds = || AppError::invalid(format!("{title} holds something now, so it stays"));
    if folders::holds_anything(conn, folder_id)? {
        return Err(match Shell.binless(&dir) {
            Some(drive)
                if items::live_under(conn, folder_id)?
                    .iter()
                    .any(|id| brought.contains(id)) =>
            {
                AppError::refused(Reason::NoBin { drive })
            }
            _ => holds(),
        });
    }
    match take_away(&dir) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err(holds()),
    }
    let retired_at = now();
    folders::retire_subtree_at(conn, folder_id, retired_at)?;
    Ok(Some(retired_at))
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
