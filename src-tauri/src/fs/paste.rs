//! Files brought into a folder from outside the library, by a paste or a drop from Explorer: always
//! a copy, under their own names, a folder with its tree. A name already taken is refused and
//! reported, never changed, and a copy cut short leaves no half file. DECISIONS.md "Bringing files in".

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::Serialize;
use ts_rs::TS;

use crate::db::journal::{self, FolderCopied, ItemCopied};
use crate::db::{folders, in_transaction, items, now, sources};
use crate::error::{AppError, Reason, Result};
use crate::fs::stayed::{self, Stayed};
use crate::fs::{acts, noclobber, paths, walk};

const CHUNK: usize = 1 << 20;

/// What a paste or a drop carries, counted as Explorer counts it: what is on top, not inside.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Carried {
    pub files: u32,
    pub folders: u32,
}

/// Why a copy will not start at all, in terms the interface words itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum CopyRefusal {
    /// Everything carried is already in the folder's own directory.
    AlreadyIn { place: String, carried: Carried },
    /// A folder carried is the folder it would go into, or holds it.
    IntoItself { name: String },
    /// The folder's drive is away.
    Offline { source: String },
}

/// Counts what is at each path, leaving out what a walk never reads.
pub fn carried(entries: &[PathBuf]) -> Carried {
    let mut out = Carried::default();
    for path in entries.iter().filter(|path| !skipped(path)) {
        match std::fs::symlink_metadata(path) {
            Ok(meta) if meta.is_dir() => out.folders += 1,
            Ok(meta) if meta.is_file() => out.files += 1,
            _ => {}
        }
    }
    out
}

/// Whether a copy of `entries` into `folder_id` can start: the place it goes, or why not.
pub fn check(
    conn: &Connection,
    folder_id: i64,
    entries: &[PathBuf],
) -> Result<std::result::Result<String, CopyRefusal>> {
    if !folders::is_live(conn, folder_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    let source_id = folders::location(conn, folder_id)?.source_id;
    let source =
        sources::get(conn, source_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    if !Path::new(&source.root).is_dir() {
        return Ok(Err(CopyRefusal::Offline {
            source: source.title,
        }));
    }
    let dir = paths::folder_dir(conn, folder_id)?;
    if let Some(itself) = entries
        .iter()
        .find(|path| path.is_dir() && (paths::same_dir(path, &dir) || paths::contains(path, &dir)))
    {
        return Ok(Err(CopyRefusal::IntoItself {
            name: file_name(itself),
        }));
    }
    let present: Vec<&PathBuf> = entries.iter().filter(|path| path.exists()).collect();
    let place = acts::name(conn, folder_id)?;
    if !present.is_empty() && present.iter().all(|path| already_in(path, &dir)) {
        return Ok(Err(CopyRefusal::AlreadyIn {
            place,
            carried: carried(entries),
        }));
    }
    Ok(Ok(place))
}

/// Why a copy stopped before the end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Halt {
    /// Cancel: the file in hand is finished, and nothing after it is started.
    Cancel,
    /// The app is closing: the file in hand is abandoned and removed, and the copy goes on at the
    /// next launch from what the journal says came in.
    Stop,
}

/// What the copy answers to while it runs: being stopped, saying how far it has got, and each
/// file that has come in.
pub trait Control {
    fn halt(&self) -> Option<Halt>;
    fn progress(&self, done: u32, whole: u32);
    fn landed(&self, conn: &Connection, item_id: i64, kind: &str) -> Result<()>;
}

/// How a copy ended: how many files it carried and settled, and what stayed out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outcome {
    pub whole: u32,
    pub done: u32,
    pub refused: Vec<Stayed>,
    pub halted: Option<Halt>,
    /// Why it stopped before the end, when something other than a halt stopped it.
    pub stopped: Option<Reason>,
}

/// Copies each entry into `folder_id` under `batch_id`, so one undo takes the whole copy back.
/// Run again under the same batch it goes on where it stopped: what the batch already brought in
/// is passed over rather than refused as a name taken.
pub fn run(
    conn: &Connection,
    batch_id: &str,
    folder_id: i64,
    entries: &[PathBuf],
    control: &impl Control,
) -> Result<Outcome> {
    let mut ours = Ours::read(conn, batch_id)?;
    ours.reclaim(conn, folder_id)?;
    let mut copy = Run {
        conn,
        batch_id,
        into: folder_id,
        part: part_of(batch_id),
        place: acts::name(conn, folder_id)?,
        source_id: folders::location(conn, folder_id)?.source_id,
        ours,
        control,
        whole: whole(entries),
        done: 0,
        refused: Vec::new(),
        halted: None,
    };
    control.progress(0, copy.whole);
    let brought = copy.bring_all(entries);
    tidy(conn, folder_id, &copy.ours, &copy.part);
    Ok(Outcome {
        whole: copy.whole,
        done: copy.done,
        refused: copy.refused,
        halted: copy.halted,
        stopped: brought.err().map(|err| Reason::of(&err)),
    })
}

/// A copy that will not run again, taken off the queue while it waited: what a crash left of it
/// is taken back and its parts cleared, as a run that ended would leave them.
pub fn abandon(conn: &Connection, batch_id: &str, folder_id: i64) -> Result<()> {
    let mut ours = Ours::read(conn, batch_id)?;
    ours.reclaim(conn, folder_id)?;
    tidy(conn, folder_id, &ours, &part_of(batch_id));
    Ok(())
}

/// Hidden, so a walk that reads a directory meanwhile passes it over.
fn part_of(batch_id: &str) -> String {
    format!(".{batch_id}.filmstrip-part")
}

/// A copy cut short by a crash leaves its part under a hidden name, in the folder it went into
/// or one the batch made; this clears any still there.
fn tidy(conn: &Connection, into: i64, ours: &Ours, part: &str) {
    for folder in std::iter::once(into).chain(ours.folders.keys().copied()) {
        if let Ok(dir) = paths::folder_dir(conn, folder) {
            let _ = std::fs::remove_file(dir.join(part));
        }
    }
}

/// What this batch has already brought in, read from its journal rows: each file and folder with
/// its row.
#[derive(Default)]
struct Ours {
    folders: HashMap<i64, i64>,
    items: HashMap<i64, i64>,
}

impl Ours {
    fn read(conn: &Connection, batch_id: &str) -> Result<Ours> {
        let mut ours = Ours::default();
        for entry in journal::batch(conn, batch_id)? {
            match entry.op.as_str() {
                journal::ITEM_COPY => {
                    let came: ItemCopied = serde_json::from_value(entry.forward)?;
                    ours.items.insert(came.item_id, entry.id);
                }
                journal::FOLDER_COPY => {
                    let made: FolderCopied = serde_json::from_value(entry.forward)?;
                    ours.folders.insert(made.folder_id, entry.id);
                }
                _ => {}
            }
        }
        Ok(ours)
    }

    /// Takes back each row whose file or folder is not there: a crash between a file's rows and
    /// its name leaves one, and a launch's walk may have retired it since. Kept, it would name
    /// something that never came in, and its undo could never finish.
    fn reclaim(&mut self, conn: &Connection, into: i64) -> Result<()> {
        let _turn = super::turn();
        // A drive that is away holds none of its files, and that is no crash to take back.
        let source = sources::get(conn, folders::location(conn, into)?.source_id)?;
        if !source.is_some_and(|source| Path::new(&source.root).is_dir()) {
            return Ok(());
        }
        let mut lost = Vec::new();
        for (&item, &row) in &self.items {
            if !at_its_name(conn, item)? {
                lost.push((item, row));
            }
        }
        for (item, row) in lost {
            take_back(conn, item, row)?;
            self.items.remove(&item);
        }
        let mut gone = Vec::new();
        for (&folder, &row) in &self.folders {
            if !folders::is_live(conn, folder)? {
                gone.push((folder, row));
            }
        }
        for (folder, row) in gone {
            journal::drop_entry(conn, row)?;
            self.folders.remove(&folder);
        }
        Ok(())
    }
}

/// Whether a file the batch brought in is live and on disk under its name.
fn at_its_name(conn: &Connection, item: i64) -> Result<bool> {
    if !items::is_live(conn, item)? {
        return Ok(false);
    }
    let Some(file) = items::file_of(conn, item)? else {
        return Ok(false);
    };
    Ok(paths::item_path(conn, file.folder_id, &file.disk_name).is_ok_and(|path| path.is_file()))
}

/// Takes back the rows of a file that never got its name, retired as a walk would find it.
fn take_back(conn: &Connection, item: i64, row: i64) -> Result<()> {
    in_transaction(conn, |tx| {
        journal::drop_entry(tx, row)?;
        if items::is_live(tx, item)? {
            items::retire(tx, item)?;
        }
        Ok(())
    })
}

struct Run<'a, C: Control> {
    conn: &'a Connection,
    batch_id: &'a str,
    into: i64,
    part: String,
    place: String,
    source_id: i64,
    ours: Ours,
    control: &'a C,
    whole: u32,
    done: u32,
    refused: Vec<Stayed>,
    halted: Option<Halt>,
}

impl<C: Control> Run<'_, C> {
    fn bring_all(&mut self, entries: &[PathBuf]) -> Result<()> {
        self.dir_of(self.into)?;
        for path in entries {
            if self.stopped() {
                break;
            }
            if skipped(path) {
                continue;
            }
            if already_in(path, &self.dir_of(self.into)?) {
                let place = self.place.clone();
                self.refuse(
                    path,
                    self.into,
                    AppError::refused(Reason::AlreadyIn { place }),
                );
                continue;
            }
            self.bring(path, self.into)?;
        }
        Ok(())
    }

    fn stopped(&mut self) -> bool {
        if self.halted.is_none() {
            self.halted = self.control.halt();
        }
        self.halted.is_some()
    }

    fn settle(&mut self, files: u32) {
        self.done = (self.done + files).min(self.whole);
        self.control.progress(self.done, self.whole);
    }

    /// One entry left where it was, with every file under it counted as settled.
    fn refuse(&mut self, path: &Path, into: i64, err: AppError) {
        let folder = std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir());
        self.refused.push(stayed::outside(path, into, folder, &err));
        self.settle(files_in(path));
    }

    /// Where a folder is on disk now, read again each time: the app can rename or move it while a
    /// long copy runs.
    fn dir_of(&self, folder: i64) -> Result<PathBuf> {
        if !folders::is_live(self.conn, folder)? {
            let name = acts::name(self.conn, folder)?;
            return Err(AppError::refused(Reason::FolderGone { name }));
        }
        paths::folder_dir(self.conn, folder)
    }

    fn bring(&mut self, from: &Path, folder: i64) -> Result<()> {
        match std::fs::symlink_metadata(from) {
            Ok(meta) if meta.is_dir() => self.bring_folder(from, folder),
            Ok(meta) if meta.is_file() => self.bring_file(from, folder),
            Ok(_) => Ok(()),
            Err(_) => {
                let name = file_name(from);
                self.refuse(from, folder, AppError::refused(Reason::NotOnDisk { name }));
                Ok(())
            }
        }
    }

    /// A folder comes in whole or not at all: one whose name is taken is never merged into the
    /// folder already there.
    fn bring_folder(&mut self, from: &Path, parent: i64) -> Result<()> {
        let name = file_name(from);
        let made = match folders::child_id(self.conn, parent, &name)? {
            Some(id) if self.ours.folders.contains_key(&id) => {
                self.remake_folder(id, parent, &name).map(|()| id)
            }
            Some(_) => Err(taken(self.conn, parent, &name, true)),
            None => self.make_folder(parent, &name),
        };
        let made = match made {
            Ok(id) => id,
            Err(err) => {
                self.refuse(from, parent, err);
                return Ok(());
            }
        };
        let inside = match listing(from) {
            Ok(inside) => inside,
            Err(err) => {
                self.refuse(from, parent, err);
                return Ok(());
            }
        };
        for entry in inside {
            if self.stopped() {
                break;
            }
            self.bring(&entry, made)?;
        }
        Ok(())
    }

    /// The folder's rows first, then its directory, so a crash between the two leaves a folder the
    /// next run knows is its own.
    fn make_folder(&mut self, parent: i64, name: &str) -> Result<i64> {
        let _turn = super::turn();
        let to = self.dir_of(parent)?.join(name);
        if to.exists() {
            return Err(taken(self.conn, parent, name, true));
        }
        let (id, row) = in_transaction(self.conn, |tx| {
            let id = folders::create(tx, parent, name)?;
            let copied = FolderCopied {
                folder_id: id,
                parent_id: parent,
                into: self.into,
            };
            Ok((id, journal::record_folder_copy(tx, self.batch_id, &copied)?))
        })?;
        if let Err(err) = std::fs::create_dir(&to) {
            in_transaction(self.conn, |tx| {
                journal::drop_entry(tx, row)?;
                folders::retire_subtree_at(tx, id, now()).map(|_| ())
            })?;
            return Err(match err.kind() {
                std::io::ErrorKind::AlreadyExists => taken(self.conn, parent, name, true),
                _ => err.into(),
            });
        }
        self.ours.folders.insert(id, row);
        Ok(id)
    }

    /// A folder this batch made whose directory is not there: a crash came between its rows and it.
    /// One there already is the batch's own only while it holds nothing, or something the batch
    /// brought in; one holding only what someone else put there is theirs, and stays out whole.
    fn remake_folder(&mut self, id: i64, parent: i64, name: &str) -> Result<()> {
        let _turn = super::turn();
        let to = self.dir_of(id)?;
        match std::fs::create_dir(&to) {
            Ok(()) => return Ok(()),
            Err(err) if !(err.kind() == std::io::ErrorKind::AlreadyExists && to.is_dir()) => {
                return Err(err.into());
            }
            Err(_) => {}
        }
        if self.ours_to_go_on_in(id, &to)? {
            return Ok(());
        }
        if let Some(row) = self.ours.folders.remove(&id) {
            journal::drop_entry(self.conn, row)?;
        }
        Err(taken(self.conn, parent, name, true))
    }

    fn ours_to_go_on_in(&self, id: i64, dir: &Path) -> Result<bool> {
        let (mut ours, mut theirs) = (false, false);
        for entry in std::fs::read_dir(dir)? {
            let name = entry?.file_name().to_string_lossy().into_owned();
            if name == self.part {
                continue;
            }
            let mine = match folders::child_id(self.conn, id, &name)? {
                Some(folder) => self.ours.folders.contains_key(&folder),
                None => items::existing_by_disk_name(self.conn, id, &name)?
                    .is_some_and(|held| !held.deleted && self.ours.items.contains_key(&held.id)),
            };
            if mine {
                ours = true;
            } else {
                theirs = true;
            }
        }
        Ok(ours || !theirs)
    }

    fn bring_file(&mut self, from: &Path, folder: i64) -> Result<()> {
        let name = file_name(from);
        if let Some(held) = items::existing_by_disk_name(self.conn, folder, &name)?
            && !held.deleted
        {
            if self.ours.items.contains_key(&held.id) {
                self.settle(1);
            } else {
                self.refuse(from, folder, taken(self.conn, folder, &name, false));
            }
            return Ok(());
        }
        if self.dir_of(folder)?.join(&name).exists() {
            self.refuse(from, folder, taken(self.conn, folder, &name, false));
            return Ok(());
        }
        let copied = std::fs::File::open(from)
            .map_err(AppError::from)
            .and_then(|source| Ok((source, self.open_part(folder)?)))
            .and_then(|(source, (part, target))| {
                let whole = copy_bytes(from, source, &part, target, self.control);
                if !matches!(whole, Ok(true)) {
                    let _ = std::fs::remove_file(&part);
                }
                whole
            });
        match copied {
            Ok(true) => {}
            Ok(false) => {
                self.halted = Some(Halt::Stop);
                return Ok(());
            }
            Err(err) => {
                self.refuse(from, folder, err);
                return Ok(());
            }
        }
        match self.land(folder, &name) {
            Ok(id) => {
                self.settle(1);
                let kind = walk::kind_of(&paths::extension_of(&name));
                self.control.landed(self.conn, id, kind)?;
            }
            Err(err) => {
                if let Ok(dir) = self.dir_of(folder) {
                    let _ = std::fs::remove_file(dir.join(&self.part));
                }
                self.refuse(from, folder, err);
            }
        }
        Ok(())
    }

    /// Made in the turn, so the part is in the folder's directory as it is now.
    fn open_part(&self, folder: i64) -> Result<(PathBuf, std::fs::File)> {
        let _turn = super::turn();
        let part = self.dir_of(folder)?.join(&self.part);
        let target = std::fs::File::create(&part)?;
        Ok((part, target))
    }

    /// The copy recorded as a walk would, with its journal row, and only then given its own name,
    /// so a crash between the two leaves a row the next run knows to take back.
    fn land(&mut self, folder: i64, name: &str) -> Result<i64> {
        let _turn = super::turn();
        let dir = self.dir_of(folder)?;
        let (part, to) = (dir.join(&self.part), dir.join(name));
        let held = items::existing_by_disk_name(self.conn, folder, name)?;
        if held.as_ref().is_some_and(|row| !row.deleted) || to.exists() {
            return Err(taken(self.conn, folder, name, false));
        }
        let (id, row) = in_transaction(self.conn, |tx| {
            // A retired row holding the name describes a file that is gone; the arriving one takes it.
            if let Some(stale) = &held {
                items::forget_retired(tx, stale.id)?;
            }
            let id = walk::index_arrival(tx, &part, name, folder, self.source_id)?;
            let copied = ItemCopied {
                item_id: id,
                folder_id: folder,
                into: self.into,
            };
            Ok((id, journal::record_item_copy(tx, self.batch_id, &copied)?))
        })?;
        if let Err(err) = noclobber::rename(&part, &to) {
            take_back(self.conn, id, row)?;
            return Err(match err.kind() {
                std::io::ErrorKind::AlreadyExists => taken(self.conn, folder, name, false),
                _ => err.into(),
            });
        }
        self.ours.items.insert(id, row);
        Ok(id)
    }
}

/// Copies a file's bytes into its part at `part` and flushes it to its drive. `false` when the app
/// began closing partway; the caller removes what was written.
fn copy_bytes(
    from: &Path,
    mut source: std::fs::File,
    part: &Path,
    mut target: std::fs::File,
    control: &impl Control,
) -> Result<bool> {
    let meta = source.metadata()?;
    let mut buffer = vec![0; CHUNK];
    let mut written = 0u64;
    loop {
        if control.halt() == Some(Halt::Stop) {
            return Ok(false);
        }
        let read = source.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        target.write_all(&buffer[..read])?;
        written += read as u64;
    }
    if written != meta.len() {
        return Err(AppError::invalid(format!(
            "{} did not copy whole",
            from.display()
        )));
    }
    if let Ok(modified) = meta.modified() {
        target.set_modified(modified)?;
    }
    super::flush(&target, part)?;
    Ok(true)
}

/// What a folder holds that a copy brings in, in name order.
fn listing(dir: &Path) -> Result<Vec<PathBuf>> {
    let mut inside = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if !skipped(&path) {
            inside.push(path);
        }
    }
    inside.sort_by_key(|path| file_name(path).to_lowercase());
    Ok(inside)
}

/// How many files a copy of `entries` carries, every file in each tree counted.
pub fn whole(entries: &[PathBuf]) -> u32 {
    entries.iter().map(|path| files_in(path)).sum()
}

/// How many files a copy of `path` carries: itself, or every file in its tree.
fn files_in(path: &Path) -> u32 {
    if skipped(path) {
        return 0;
    }
    walkdir::WalkDir::new(path)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| entry.depth() == 0 || !skipped(entry.path()))
        .flatten()
        .filter(|entry| entry.file_type().is_file())
        .count() as u32
}

/// Windows' own litter and hidden entries, which a walk never reads, so a copy never brings them.
fn skipped(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default();
    walk::is_hidden(name, std::fs::symlink_metadata(path).ok().as_ref())
        || walk::IGNORED_FILES.contains(&name.to_string_lossy().to_lowercase().as_str())
}

fn already_in(path: &Path, dir: &Path) -> bool {
    path.parent()
        .is_some_and(|parent| paths::same_dir(parent, dir))
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn taken(conn: &Connection, folder_id: i64, name: &str, folder: bool) -> AppError {
    AppError::refused(Reason::NameTaken {
        place: acts::name(conn, folder_id).unwrap_or_default(),
        name: name.to_string(),
        folder,
    })
}

#[cfg(test)]
mod tests;
