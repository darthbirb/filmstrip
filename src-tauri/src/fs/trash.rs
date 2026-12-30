//! The Trash: what the library sent to the Windows Recycle Bin, on its own drive, until it is taken
//! back. Sending one there is journalled, so it can be undone.
//! DECISIONS.md "The Trash is the Recycle Bin".

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::Serialize;
use ts_rs::TS;

use crate::db::items::{ItemFile, ItemRow, Known};
use crate::db::journal::{Forgot, ItemRestored, ItemTrashed};
use crate::db::recycling::{self, Sending};
use crate::db::{folders, in_transaction, items, journal, now, sources, tags};
use crate::error::{AppError, Reason, Result};
use crate::fs::directories::Drives;
use crate::fs::recycle::{self, Bin, Binned, Sent, Shell};
use crate::fs::selection::{Ran, Selection, Took};
use crate::fs::stayed::{self, Stayed};
use crate::fs::{binless, paths, relocate, walk};

/// What sending several items to the trash did: how many went, and each one that did not, with why.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TrashReport {
    pub trashed: u32,
    pub refused: Vec<Stayed>,
}

/// A file in the trash, when it went, and the folder it left.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Trashed {
    #[serde(flatten)]
    pub row: ItemRow,
    pub trashed_at: i64,
    pub from: Origin,
}

/// The folder a trashed file left, named from its source's own folder down. `gone` when neither
/// it nor a folder at its place is live, so Restore would be refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Origin {
    pub folder_id: i64,
    pub path: Vec<String>,
    pub gone: bool,
}

/// Everything in the trash, the most recent first, each folder it left read with all the others.
pub fn listing(conn: &Connection) -> Result<Vec<Trashed>> {
    let held = items::in_trash(conn)?;
    let left: Vec<i64> = held
        .iter()
        .map(|(row, _)| row.folder_id)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let paths = sources::place_paths(conn, &left)?;
    let live = folders::live_at_each(conn, &left)?;
    Ok(held
        .into_iter()
        .map(|(row, trashed_at)| Trashed {
            from: Origin {
                folder_id: row.folder_id,
                path: paths.get(&row.folder_id).cloned().unwrap_or_default(),
                gone: !live.contains_key(&row.folder_id),
            },
            row,
            trashed_at,
        })
        .collect())
}

/// A folder named from its source's own folder down, and whether it or one at its place is live.
pub fn origin(conn: &Connection, folder_id: i64) -> Result<Origin> {
    Ok(Origin {
        folder_id,
        path: sources::place_path(conn, folder_id)?,
        gone: folders::live_at(conn, folder_id)?.is_none(),
    })
}

/// Sends each item to the trash under one batch, so one undo brings the whole selection back. One
/// already in the trash, sent by an earlier act, is passed over: neither sent nor refused.
pub fn trash_items(conn: &Connection, item_ids: &[i64], batch_id: &str) -> Result<TrashReport> {
    let _turn = super::turn();
    let mut report = TrashReport::default();
    for &item_id in item_ids {
        if items::is_trashed(conn, item_id)? {
            continue;
        }
        match trash_unjournalled(conn, item_id, Some(batch_id), None) {
            Ok(()) => report.trashed += 1,
            Err(err) => report.refused.push(stayed::file(conn, item_id, &err)?),
        }
    }
    Ok(report)
}

/// Sends a selection's files to the Recycle Bin on the queue under one batch, so each is in the bin or
/// where it was. One that batch sent before a restart is passed over: its journal row counts it.
pub fn trash_watched(
    conn: &Connection,
    asked: &Selection,
    batch_id: &str,
    control: &impl relocate::Control,
) -> Ran {
    let sent = match sent_under(conn, batch_id) {
        Ok(sent) => sent,
        Err(err) => {
            return Ran {
                tried: asked.tried,
                stopped: Some(Reason::of(&err)),
                ..Ran::default()
            };
        }
    };
    asked.go_over(conn, control, |item_id| {
        if sent.contains(&item_id) {
            return Ok(Took::PutBack);
        }
        // Before the send: one the bin took and cannot say where is no file that had gone.
        if binless::retire_gone(conn, item_id, asked.on)? {
            return Ok(Took::Gone);
        }
        let since = asked.since(conn, item_id)?;
        trash_on(conn, item_id, batch_id, since, asked.on)?;
        Ok(Took::Went)
    })
}

/// `trash_unjournalled` for a file `on` one of the drives asked about, looked at last of all before
/// the send, which takes a path and no handle. DECISIONS.md "Background work".
pub(super) fn trash_on(
    conn: &Connection,
    item_id: i64,
    batch_id: &str,
    asked: Option<&Known>,
    on: &Drives,
) -> Result<()> {
    if let Some(folder_id) = items::folder_of(conn, item_id)? {
        on.refuse_other(&paths::place(conn, folder_id)?)?;
    }
    trash_unjournalled(conn, item_id, Some(batch_id), asked)
}

/// The files a batch has already sent to the Recycle Bin.
pub(super) fn sent_under(conn: &Connection, batch_id: &str) -> Result<HashSet<i64>> {
    Ok(journal::batch(conn, batch_id)?
        .into_iter()
        .filter(|entry| entry.op == journal::ITEM_TRASH)
        .filter_map(|entry| serde_json::from_value::<ItemTrashed>(entry.forward).ok())
        .map(|trashed| trashed.item_id)
        .collect())
}

/// Sends one item's file to the Recycle Bin and records where the bin keeps it. Refused before the
/// shell is asked: a row or file gone, one no longer as it was `asked` about, a drive with no bin, a
/// path too long for it, a file that cannot be held. DECISIONS.md "Sending to the Recycle Bin".
pub(super) fn trash_unjournalled(
    conn: &Connection,
    item_id: i64,
    batch_id: Option<&str>,
    asked: Option<&Known>,
) -> Result<()> {
    if !items::is_live(conn, item_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    let file =
        items::file_of(conn, item_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    let from = paths::item_path(conn, file.folder_id, &file.disk_name)?;
    let meta = match std::fs::metadata(&from) {
        Ok(meta) if meta.is_file() => meta,
        _ => {
            return Err(AppError::refused(Reason::NotOnDisk {
                name: file.disk_name,
            }));
        }
    };
    if asked.is_some_and(|asked| !walk::reads_as(&meta, asked)) {
        return Err(AppError::refused(Reason::Changed));
    }
    if let Some(drive) = Shell.binless(&from) {
        return Err(AppError::refused(Reason::NoBin { drive }));
    }
    recycling::add(conn, &Sending::new(&from, item_id, &file.uuid, batch_id))?;
    let sent = recycle::send(&Shell, &from, |itself, before| {
        recycling::holding(conn, &from, itself, before)
            .map_err(|err| std::io::Error::other(err.to_string()))
    })?;
    let binned = match sent {
        Sent::Recycled(binned) => binned,
        Sent::Gone => {
            recycling::settled(conn, &from)?;
            return Err(AppError::refused(Reason::NotOnDisk {
                name: file.disk_name,
            }));
        }
        Sent::Refused => {
            recycling::settled(conn, &from)?;
            return Err(AppError::refused(Reason::BinRefused));
        }
        Sent::TooLong => {
            recycling::settled(conn, &from)?;
            return Err(AppError::refused(Reason::PathTooLong));
        }
        Sent::Unheld(code) => {
            recycling::settled(conn, &from)?;
            return Err(AppError::refused(unheld(&from, code)));
        }
        Sent::Untraced => {
            recycling::settled(conn, &from)?;
            eprintln!(
                "recycle: {} left its folder, and the shell did not say where",
                from.display()
            );
            return Err(AppError::refused(Reason::NotOnDisk {
                name: file.disk_name,
            }));
        }
    };

    let recorded = in_transaction(conn, |tx| record_send(tx, item_id, &binned, batch_id));
    if recorded.is_err() {
        if relocate::relocate(&binned.path, &from).is_ok() {
            let_go(&binned.path);
            if recycle::settle_beside(&from).is_ok() {
                recycling::settled(conn, &from)?;
            }
        }
        return recorded;
    }
    match recycle::release(&from, &binned.file) {
        Ok(()) => recycling::settled(conn, &from)?,
        Err(err) => eprintln!("recycle: {} was not settled: {err}", from.display()),
    }
    Ok(())
}

/// Why a file could not be held for its send: the file's own reason when the disk gave one, as
/// another app holding it, and otherwise its drive, which cannot give it a second name.
fn unheld(file: &Path, code: Option<i32>) -> Reason {
    let err = code.map_or_else(
        || std::io::ErrorKind::Unsupported.into(),
        std::io::Error::from_raw_os_error,
    );
    match Reason::of_io(&err) {
        Reason::Other => Reason::NoHardLinks {
            drive: recycle::drive_of(file),
        },
        own => own,
    }
}

/// Records an item as in the Trash, where the bin keeps its file.
fn record_send(
    conn: &Connection,
    item_id: i64,
    binned: &Binned,
    batch_id: Option<&str>,
) -> Result<()> {
    items::send_to_trash(conn, item_id)?;
    items::set_binned(conn, item_id, &binned.path.to_string_lossy(), &binned.file)?;
    if let Some(batch_id) = batch_id {
        journal::record_item_trash(conn, batch_id, item_id)?;
    }
    Ok(())
}

/// Settles each send from a library folder the app stopped during, once that folder can be
/// reached: one the bin had taken is recorded as in the Trash, tags and all, as the send would
/// have recorded it. DECISIONS.md "Sending to the Recycle Bin".
pub fn settle_unfinished_send(conn: &Connection) -> Result<()> {
    for sending in recycling::unsettled(conn)? {
        if !sending.file.parent().is_some_and(Path::is_dir) {
            continue;
        }
        match settle_send(conn, &sending) {
            Ok(()) => recycling::settled(conn, &sending.file)?,
            Err(err) => eprintln!("recycle: {} was not settled: {err}", sending.file.display()),
        }
    }
    Ok(())
}

fn settle_send(conn: &Connection, sending: &Sending) -> Result<()> {
    let Some(itself) = sending.itself.as_deref() else {
        return Ok(recycle::settle_beside(&sending.file)?);
    };
    let recorded = items::binned(conn, sending.item_id)?.is_some_and(|(_, file)| file == itself);
    if !recorded {
        match recycle::found_in_bin(&Shell, &sending.file, itself, &sending.before) {
            Some(binned) if still_at(conn, sending)? => {
                let batch_id = sending.batch_id.as_deref();
                in_transaction(conn, |tx| {
                    record_send(tx, sending.item_id, &binned, batch_id)
                })?;
            }
            _ => return Ok(recycle::settle_beside(&sending.file)?),
        }
    }
    Ok(recycle::release(&sending.file, itself)?)
}

/// Whether the mark's item is still the live row at the path it sent from, and not another file
/// given its id since, even at the same name.
fn still_at(conn: &Connection, sending: &Sending) -> Result<bool> {
    if !items::is_live(conn, sending.item_id)? {
        return Ok(false);
    }
    let Some(file) = items::file_of(conn, sending.item_id)? else {
        return Ok(false);
    };
    Ok(file.uuid == sending.item_uuid
        && paths::item_path(conn, file.folder_id, &file.disk_name)? == sending.file)
}

/// Where a trashed item's file is now.
pub(super) enum Found {
    /// Still in the Recycle Bin, under this name.
    Bin(PathBuf),
    /// Back at its own path, put back from Explorer.
    Back,
    /// Emptied from the bin outside the app.
    Gone,
    /// On a drive that is away, or another volume stands at its letter, so neither can be told.
    Away,
}

/// Looks for a trashed item's file by the file itself: in the bin where it went, or back where it
/// came from. One the bin has no record of is gone, as a file the app's own trash folder held is.
pub(super) fn find(conn: &Connection, item_id: i64, file: &ItemFile) -> Result<Found> {
    find_in(conn, items::binned(conn, item_id)?, file)
}

/// As [`find`], for a file whose place in the bin was already read.
pub(super) fn find_in(
    conn: &Connection,
    binned: Option<(String, String)>,
    file: &ItemFile,
) -> Result<Found> {
    Looking::default().find(conn, binned, file)
}

/// Where a trashed item's file is now, with its name: in the bin, or back at its own path.
pub(super) fn file_now(conn: &Connection, item_id: i64) -> Result<Option<(PathBuf, String)>> {
    let Some(file) = items::file_of(conn, item_id)? else {
        return Ok(None);
    };
    let at = match find(conn, item_id, &file)? {
        Found::Bin(binned) => binned,
        Found::Back => paths::item_path(conn, file.folder_id, &file.disk_name)?,
        Found::Gone | Found::Away => return Ok(None),
    };
    Ok(Some((at, file.disk_name)))
}

/// What a look at many trashed files reads once rather than per file: each folder's directory and
/// each bin directory's volume.
#[derive(Default)]
struct Looking {
    dirs: HashMap<i64, PathBuf>,
    volumes: HashMap<PathBuf, Option<String>>,
}

impl Looking {
    fn find(
        &mut self,
        conn: &Connection,
        binned: Option<(String, String)>,
        file: &ItemFile,
    ) -> Result<Found> {
        let Some((binned, itself)) = binned else {
            return Ok(Found::Gone);
        };
        let binned = PathBuf::from(binned);
        if recycle::file_at(&binned).as_deref() == Some(itself.as_str()) {
            return Ok(Found::Bin(binned));
        }
        let dir = match self.dirs.get(&file.folder_id) {
            Some(dir) => dir,
            None => {
                let dir = paths::folder_dir(conn, file.folder_id)?;
                self.dirs.entry(file.folder_id).or_insert(dir)
            }
        };
        if recycle::file_at(&dir.join(&file.disk_name)).as_deref() == Some(itself.as_str()) {
            return Ok(Found::Back);
        }
        let volume = self
            .volumes
            .entry(binned.parent().map(Path::to_path_buf).unwrap_or_default())
            .or_insert_with(|| recycle::volume_serial(&binned));
        match volume {
            Some(volume) if volume == recycle::serial_of(&itself) => Ok(Found::Gone),
            _ => Ok(Found::Away),
        }
    }
}

/// Brings a file back from Explorer into the index, tags and all: live in its folder, or retired
/// there, for the walk to find, while the folder is gone. Whether it went live.
pub(super) fn put_back(conn: &Connection, item_id: i64, file: &ItemFile) -> Result<bool> {
    forget_at_its_path(conn, file)?;
    if !folders::is_live(conn, file.folder_id)? {
        items::retire_trashed(conn, item_id, now())?;
        return Ok(false);
    }
    items::take_from_trash(conn, item_id)?;
    tags::rebuild_item(conn, item_id)?;
    Ok(true)
}

/// Forgets a row the walk made meanwhile for a file put back from Explorer, or one retired at its
/// name: it describes the same file.
fn forget_at_its_path(conn: &Connection, file: &ItemFile) -> Result<()> {
    match items::existing_by_disk_name(conn, file.folder_id, &file.disk_name)? {
        Some(held) => items::forget(conn, held.id, Forgot::NotOnDisk),
        None => Ok(()),
    }
}

/// Takes a file gone from the Recycle Bin out of the Trash and out of the journal, so an undo
/// passes over it. SCHEMA.md "The undo journal".
pub(super) fn leave(conn: &Connection, id: i64) -> Result<()> {
    leave_all(conn, &[id])
}

/// Takes many files gone from the Recycle Bin out of the Trash and the journal at once.
pub(super) fn leave_all(conn: &Connection, ids: &[i64]) -> Result<()> {
    journal::drop_items(conn, ids)?;
    items::retire_all_trashed(conn, ids, now())
}

/// What looking in the Recycle Bin found: rows retired for files emptied from it outside the app,
/// and rows restored for files put back from Explorer.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Looked {
    pub retired: u32,
    pub restored: u32,
}

/// Looks for each trashed file in the Recycle Bin: gone, its row leaves the Trash and the journal;
/// back at its path, it is restored. Only what changed is looked at again, under the disk's turn.
/// DECISIONS.md "The Trash is the Recycle Bin".
pub fn look_in_bin(conn: &Connection) -> Result<Looked> {
    let mut looking = Looking::default();
    let mut changed = Vec::new();
    for one in items::in_bin(conn, None)? {
        if matches!(
            looking.find(conn, one.binned, &one.file)?,
            Found::Gone | Found::Back
        ) {
            changed.push(one.id);
        }
    }
    if changed.is_empty() {
        return Ok(Looked::default());
    }
    #[cfg(test)]
    if let Some(then) = BETWEEN_LOOKS.with(|hook| hook.borrow_mut().take()) {
        then();
    }
    let _turn = super::turn();
    let mut looking = Looking::default();
    let (mut gone, mut back) = (Vec::new(), Vec::new());
    for one in items::in_bin(conn, Some(&changed))? {
        match looking.find(conn, one.binned, &one.file)? {
            Found::Bin(_) | Found::Away => {}
            Found::Gone => gone.push(one.id),
            Found::Back => back.push((one.id, one.file)),
        }
    }
    if !gone.is_empty() {
        in_transaction(conn, |tx| leave_all(tx, &gone))?;
    }
    let mut looked = Looked {
        retired: u32::try_from(gone.len()).unwrap_or(u32::MAX),
        restored: 0,
    };
    for (id, file) in &back {
        if in_transaction(conn, |tx| put_back(tx, *id, file))? {
            looked.restored += 1;
        } else {
            looked.retired += 1;
        }
    }
    Ok(looked)
}

#[cfg(test)]
thread_local! {
    static BETWEEN_LOOKS: std::cell::RefCell<Option<Box<dyn FnOnce()>>> =
        const { std::cell::RefCell::new(None) };
}

/// Runs `then` once on this thread's next look in the bin that found something to change, after
/// its first look and before it takes the disk's turn: where a test changes the bin meanwhile.
#[cfg(test)]
fn just_before_looking_again(then: impl FnOnce() + 'static) {
    BETWEEN_LOOKS.with(|hook| *hook.borrow_mut() = Some(Box::new(then)));
}

/// What restoring several items did: how many came back, and each one that did not, with why.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RestoreReport {
    pub restored: u32,
    pub refused: Vec<Stayed>,
}

/// Takes each item out of the trash under one batch: into the folder it left, or into `to`.
pub fn restore_items(
    conn: &Connection,
    item_ids: &[i64],
    to: Option<i64>,
    batch_id: &str,
) -> Result<RestoreReport> {
    let _turn = super::turn();
    restore_each(conn, item_ids, to, batch_id)
}

/// `restore_items` for a caller that has the disk's turn.
pub(super) fn restore_each(
    conn: &Connection,
    item_ids: &[i64],
    to: Option<i64>,
    batch_id: &str,
) -> Result<RestoreReport> {
    let mut report = RestoreReport::default();
    for &item_id in item_ids {
        match restore_unjournalled(conn, item_id, to, Some(batch_id)) {
            Ok(()) => report.restored += 1,
            Err(err) => report.refused.push(stayed::file(conn, item_id, &err)?),
        }
    }
    Ok(report)
}

/// Takes an item back out of the Recycle Bin under its own name, into `to` or the folder it left or
/// a live one at its place; a name taken there is never changed. One already back at its path goes on
/// into `to` from there, or stays; one emptied from the bin has its row retired, and says so.
pub(super) fn restore_unjournalled(
    conn: &Connection,
    item_id: i64,
    to: Option<i64>,
    batch_id: Option<&str>,
) -> Result<()> {
    if !items::is_trashed(conn, item_id)? {
        return Err(AppError::invalid("that file is not in the trash"));
    }
    let file =
        items::file_of(conn, item_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    let trashed_at = items::trashed_at(conn, item_id)?.unwrap_or_default();
    let (from, in_bin) = match find(conn, item_id, &file)? {
        Found::Bin(binned) => (binned, true),
        Found::Back if to.is_some_and(|to| to != file.folder_id) => {
            let back = paths::item_path(conn, file.folder_id, &file.disk_name)?;
            (back, false)
        }
        Found::Back => {
            return in_transaction(conn, |tx| {
                if put_back(tx, item_id, &file)?
                    && let Some(batch_id) = batch_id
                {
                    let restored = ItemRestored {
                        item_id,
                        left_folder_id: file.folder_id,
                        to_folder_id: file.folder_id,
                        trashed_at,
                    };
                    journal::record_item_restore(tx, batch_id, &restored)?;
                }
                Ok(())
            });
        }
        Found::Gone => {
            let place = sources::place_name(conn, to.unwrap_or(file.folder_id))?;
            in_transaction(conn, |tx| items::retire_trashed(tx, item_id, now()))?;
            return Err(AppError::refused(Reason::GoneFromBin {
                name: file.disk_name,
                place,
            }));
        }
        Found::Away => {
            return Err(AppError::refused(Reason::Offline {
                source: source_title(conn, file.folder_id),
            }));
        }
    };
    let home = match to {
        Some(folder) if folders::is_live(conn, folder)? => folder,
        Some(_) => return Err(AppError::refused(Reason::NotIndexed)),
        None => folders::live_at(conn, file.folder_id)?.ok_or_else(|| {
            AppError::refused(Reason::FolderGone {
                name: folders::title(conn, file.folder_id)
                    .ok()
                    .flatten()
                    .unwrap_or_default(),
            })
        })?,
    };
    let taken = || {
        AppError::refused(Reason::NameTaken {
            place: sources::place_name(conn, home).unwrap_or_default(),
            name: file.disk_name.clone(),
            folder: false,
        })
    };
    let held = items::existing_by_disk_name(conn, home, &file.disk_name)?;
    if held.as_ref().is_some_and(|row| !row.deleted) {
        return Err(taken());
    }
    let dest = paths::item_path(conn, home, &file.disk_name)?;
    relocate::relocate(&from, &dest).map_err(relocate::taken_as(taken))?;

    let recorded = in_transaction(conn, |tx| {
        if !in_bin {
            forget_at_its_path(tx, &file)?;
        }
        // A retired row holding the name describes a file that is gone; the returning one takes it.
        if let Some(stale) = &held {
            items::forget_retired(tx, stale.id)?;
        }
        if home != file.folder_id {
            items::set_folder(tx, item_id, home, &file.disk_name)?;
        }
        items::take_from_trash(tx, item_id)?;
        tags::rebuild_item(tx, item_id)?;
        if let Some(batch_id) = batch_id {
            let restored = ItemRestored {
                item_id,
                left_folder_id: file.folder_id,
                to_folder_id: home,
                trashed_at,
            };
            journal::record_item_restore(tx, batch_id, &restored)?;
        }
        Ok(())
    });
    match recorded {
        Ok(()) if in_bin => let_go(&from),
        Ok(()) => {}
        Err(_) => {
            let _ = relocate::relocate(&dest, &from);
        }
    }
    recorded
}

/// Undoes a send to the Recycle Bin: takes the file back out, unless looking in the bin already
/// found it put back from Explorer, which leaves nothing to do, or emptied from it outside the app.
pub(super) fn untrash(conn: &Connection, item_id: i64) -> Result<()> {
    if !items::is_trashed(conn, item_id)?
        && let Some(file) = items::file_of(conn, item_id)?
    {
        if items::is_live(conn, item_id)? {
            return Ok(());
        }
        return Err(AppError::refused(Reason::GoneFromBin {
            name: file.disk_name,
            place: sources::place_name(conn, file.folder_id)?,
        }));
    }
    restore_unjournalled(conn, item_id, None, None)
}

/// Has the bin forget what it kept beside a file taken back out of it. The file is already where
/// it belongs, so a record left behind is only said in the log.
fn let_go(binned: &Path) {
    if let Err(err) = Shell.let_go(binned) {
        eprintln!(
            "recycle: the bin's record of {} stays: {err}",
            binned.display()
        );
    }
}

/// Undoes a restore: the file goes back to the Recycle Bin, from the folder it had left and at the
/// moment it first went, so the Trash shows it as it was.
pub(super) fn unrestore(conn: &Connection, restored: &ItemRestored) -> Result<()> {
    trash_unjournalled(conn, restored.item_id, None, None)?;
    in_transaction(conn, |tx| {
        if restored.left_folder_id != restored.to_folder_id {
            let file = items::file_of(tx, restored.item_id)?
                .ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
            items::set_folder(
                tx,
                restored.item_id,
                restored.left_folder_id,
                &file.disk_name,
            )?;
        }
        items::set_trashed_at(tx, restored.item_id, restored.trashed_at)
    })
}

/// The title of the source a folder is in.
pub(super) fn source_title(conn: &Connection, folder_id: i64) -> String {
    folders::location(conn, folder_id)
        .ok()
        .and_then(|location| sources::get(conn, location.source_id).ok().flatten())
        .map(|source| source.title)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests;
