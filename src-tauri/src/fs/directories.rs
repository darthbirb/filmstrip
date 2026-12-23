//! Directories told apart by the drive's serial, the index there and when each was made. NTFS keeps
//! all three through a rename or a move on the drive; on FAT32, and exFAT is taken to be the same, a
//! move changes the index, and a copy can get the old one. DECISIONS.md "Background work".

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::db::items;
use crate::error::{AppError, Reason, Result};
use crate::fs::{paths, recycle};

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

/// Which directory each file of a selection was in as its delete was asked about, each directory
/// with its files.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Homes(HashMap<String, BTreeSet<i64>>);

impl Homes {
    /// Where each file is now, each directory looked up once. One with no [`lasting`] name is left
    /// out, and its files with it.
    pub fn of(conn: &Connection, item_ids: &[i64]) -> Result<Homes> {
        let mut folders: HashMap<i64, BTreeSet<i64>> = HashMap::new();
        for &item_id in item_ids {
            if let Some(folder_id) = items::folder_of(conn, item_id)? {
                folders.entry(folder_id).or_default().insert(item_id);
            }
        }
        let mut homes = Homes::default();
        for (folder_id, files) in folders {
            if let Some(dir) = lasting(&paths::folder_dir(conn, folder_id)?) {
                homes.0.entry(dir).or_default().extend(files);
            }
        }
        Ok(homes)
    }

    /// Whether the directory now at `dir` is the one a file was in.
    pub fn had(&self, item_id: i64, dir: &Path) -> bool {
        lasting(dir)
            .and_then(|dir| self.0.get(&dir))
            .is_some_and(|files| files.contains(&item_id))
    }
}

/// Refuses a file unless the directory it is in now is `the_one`: a copy put in a directory's place
/// has files of the same names, sizes and times.
pub fn refuse_elsewhere(
    conn: &Connection,
    item_id: i64,
    the_one: impl FnOnce(&Path) -> bool,
) -> Result<()> {
    let file =
        items::file_of(conn, item_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    let dir = paths::folder_dir(conn, file.folder_id)?;
    if the_one(&dir) {
        return Ok(());
    }
    Err(AppError::refused(if dir.is_dir() {
        Reason::Changed
    } else {
        Reason::NotOnDisk {
            name: file.disk_name,
        }
    }))
}
