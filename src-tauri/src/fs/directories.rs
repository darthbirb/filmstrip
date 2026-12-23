//! Directories told apart by the drive's serial, the index there and when each was made. NTFS keeps
//! all three through a rename or a move on the drive; on FAT32, and exFAT is taken to be the same, a
//! move changes the index, and a copy can get the old one. DECISIONS.md "Background work".

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::{folders, items};
use crate::error::{AppError, Reason, Result};
use crate::fs::paths::{self, Place};
use crate::fs::recycle;

/// The directory now at `dir`, by all its drive says of it: without when it was made on a drive
/// that does not say, and nothing when it cannot be read.
pub fn identity(dir: &Path) -> Option<String> {
    let (at, made) = recycle::dir_at(dir)?;
    Some(match made {
        Some(made) => dated(&at, made),
        None => at,
    })
}

/// The directory now at `dir` as a delete goes by it after a launch: nothing on a drive that does not
/// say when it was made, since an index alone can be given again.
fn lasting(dir: &Path) -> Option<String> {
    let (at, made) = recycle::dir_at(dir)?;
    Some(dated(&at, made?))
}

fn dated(at: &str, made: u64) -> String {
    format!("{at}-{made:x}")
}

/// The directories a delete was asked about, for it to know another put in one's place.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Directories(HashSet<String>);

impl Directories {
    /// `dir` and each directory below it as they are now, but for any that has no [`lasting`] name.
    pub fn under(dir: &Path) -> Directories {
        Directories(at_or_below(dir).filter_map(|at| lasting(&at)).collect())
    }

    /// Whether the directory now at `dir` is one of these; never one that cannot be read. On FAT32
    /// and exFAT one put in its place, given its index by the drive and its time by a copy tool, is
    /// taken for it. One a job of an earlier build recorded has no time, and goes by its index.
    pub fn have(&self, dir: &Path) -> bool {
        recycle::dir_at(dir).is_some_and(|(at, made)| {
            self.0.contains(&at) || made.is_some_and(|made| self.0.contains(&dated(&at, made)))
        })
    }

    /// Each directory at or below `dir` that is not one of these, parents first.
    pub fn others_under(&self, dir: &Path) -> Vec<PathBuf> {
        at_or_below(dir).filter(|at| !self.have(at)).collect()
    }
}

fn at_or_below(dir: &Path) -> impl Iterator<Item = PathBuf> {
    walkdir::WalkDir::new(dir)
        .sort_by_file_name()
        .into_iter()
        .flatten()
        .filter(|entry| entry.file_type().is_dir())
        .map(walkdir::DirEntry::into_path)
}

/// The drives a delete's files were on as it was asked about, by serial, under each source holding
/// any: none under one out of reach then. A file in a source not named here is not compared, since
/// only the app moves one there. DECISIONS.md "Background work".
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Drives(BTreeMap<i64, BTreeSet<String>>);

impl Drives {
    /// The drives a folder and each live folder below it are on now.
    pub fn under(conn: &Connection, folder_id: i64) -> Result<Drives> {
        let mut drives = Drives::default();
        drives.add(&paths::place(conn, folder_id)?);
        for below in folders::descendants(conn, folder_id)? {
            drives.add(&paths::place(conn, below)?);
        }
        Ok(drives)
    }

    /// The drives files are on now.
    pub fn of(conn: &Connection, item_ids: &[i64]) -> Result<Drives> {
        let mut drives = Drives::default();
        for folder_id in by_folder(conn, item_ids)?.into_keys() {
            drives.add(&paths::place(conn, folder_id)?);
        }
        Ok(drives)
    }

    /// Adds the drive a place is on now.
    pub fn add(&mut self, place: &Place) {
        self.record(place.source_id, serial_at(place));
    }

    /// Adds a drive by its serial, or a source out of reach.
    pub fn record(&mut self, source_id: i64, serial: Option<String>) {
        self.0.entry(source_id).or_default().extend(serial);
    }

    /// These, with every drive of `more`.
    pub fn and(mut self, more: &Drives) -> Drives {
        for (&source_id, serials) in &more.0 {
            self.0
                .entry(source_id)
                .or_default()
                .extend(serials.iter().cloned());
        }
        self
    }

    /// These, and `now` for each source they do not name.
    pub fn or(mut self, now: Drives) -> Drives {
        for (source_id, serials) in now.0 {
            self.0.entry(source_id).or_insert(serials);
        }
        self
    }

    /// Whether `file` in `place`, opened on a drive that reads as `serial`, is on one of these.
    pub fn have(&self, place: &Place, file: &Path, serial: &str) -> bool {
        let Some(asked) = self.0.get(&place.source_id) else {
            return true;
        };
        if asked.contains(serial) {
            return true;
        }
        let files_read_otherwise = || {
            serial_at(place).is_some_and(|dir| asked.contains(&dir))
                && recycle::drive_serial(file).as_deref() == Some(serial)
        };
        !asked.is_empty() && (is_unsteady(place) || files_read_otherwise())
    }

    /// Refuses a place on another drive than these, or on any when its own was out of reach as it
    /// was asked about. One out of reach now is not refused here, being on no other drive.
    pub fn refuse_other(&self, place: &Place) -> Result<()> {
        let (Some(asked), Some(serial)) = (self.0.get(&place.source_id), serial_at(place)) else {
            return Ok(());
        };
        if asked.is_empty() {
            return Err(AppError::refused(Reason::Changed));
        }
        if asked.contains(&serial) || is_unsteady(place) {
            return Ok(());
        }
        Err(AppError::refused(Reason::OtherDrive))
    }
}

/// The serial of the drive a place is on now, by its directory or, where that has gone, the nearest
/// above it in its source; nothing when the source is out of reach.
fn serial_at(place: &Place) -> Option<String> {
    place
        .dir
        .ancestors()
        .take_while(|dir| dir.starts_with(&place.root))
        .find_map(recycle::drive_serial)
}

/// Whether a drive's serial reads differently at each look, so that it tells no drive from another.
fn is_unsteady(place: &Place) -> bool {
    matches!((serial_at(place), serial_at(place)), (Some(one), Some(next)) if one != next)
}

/// Files under the folder each is in, but for any that is in none.
fn by_folder(conn: &Connection, item_ids: &[i64]) -> Result<HashMap<i64, BTreeSet<i64>>> {
    let mut folders: HashMap<i64, BTreeSet<i64>> = HashMap::new();
    for &item_id in item_ids {
        if let Some(folder_id) = items::folder_of(conn, item_id)? {
            folders.entry(folder_id).or_default().insert(item_id);
        }
    }
    Ok(folders)
}

/// Which directory each file of a selection was in as its delete was asked about, each directory
/// with its files.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Homes(HashMap<String, BTreeSet<i64>>);

impl Homes {
    /// Where each file is now, each directory looked up once, and the drives they are on. A directory
    /// with no [`lasting`] name is left out, and its files with it.
    pub fn of(conn: &Connection, item_ids: &[i64]) -> Result<(Homes, Drives)> {
        let (mut homes, mut drives) = (Homes::default(), Drives::default());
        for (folder_id, files) in by_folder(conn, item_ids)? {
            let place = paths::place(conn, folder_id)?;
            drives.add(&place);
            if let Some(dir) = lasting(&place.dir) {
                homes.0.entry(dir).or_default().extend(files);
            }
        }
        Ok((homes, drives))
    }

    /// Whether the directory now at `dir` is the one a file was in.
    pub fn had(&self, item_id: i64, dir: &Path) -> bool {
        lasting(dir)
            .and_then(|dir| self.0.get(&dir))
            .is_some_and(|files| files.contains(&item_id))
    }
}

/// Refuses a file unless the directory it is in now is `the_one`, on one of the `drives` asked
/// about: a copy put in a directory's place has files of the same names, sizes and times.
pub fn refuse_elsewhere(
    conn: &Connection,
    item_id: i64,
    drives: &Drives,
    the_one: impl FnOnce(&Path) -> bool,
) -> Result<()> {
    let file =
        items::file_of(conn, item_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    let place = paths::place(conn, file.folder_id)?;
    if the_one(&place.dir) {
        return Ok(());
    }
    drives.refuse_other(&place)?;
    Err(AppError::refused(if place.dir.is_dir() {
        Reason::Changed
    } else {
        Reason::NotOnDisk {
            name: file.disk_name,
        }
    }))
}
