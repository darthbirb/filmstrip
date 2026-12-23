//! What a folder's delete left behind, by which Retry knows a file it was not asked about.
//! DECISIONS.md "Right-click menus".

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::path::PathBuf;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::items::{self, ItemFile};
use crate::error::Result;
use crate::fs::{directories, paths, walk};

/// A folder its delete kept, and each file left in it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LeftFolder {
    /// When its row was made, which tells it from another folder given its id since.
    pub made: Option<i64>,
    /// Each that stayed, but one that was no longer the file asked about.
    pub files: Vec<LeftFile>,
}

/// A file that a delete of its folder left.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LeftFile {
    pub uuid: String,
    /// As it was on disk; nothing when it was out of reach, so whatever is there later is another.
    pub seen: Option<SeenFile>,
}

/// What tells a file on disk from another put in its place.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SeenFile {
    pub size: i64,
    pub mtime: i64,
    /// The identity of the directory it is in; nothing on a drive that gives none.
    pub dir: Option<String>,
}

impl LeftFolder {
    /// Whether every file `held` in the folder is one of these, as it was. One not on disk now is
    /// no reason to ask. Refused when the folder has gone, or its id is another folder's.
    pub fn covers(&self, conn: &Connection, folder_id: i64, held: &[i64]) -> Result<bool> {
        super::refuse_another(conn, folder_id, self.made)?;
        let left: HashMap<&str, &LeftFile> =
            self.files.iter().map(|one| (&*one.uuid, one)).collect();
        let mut places = Places::default();
        for &item_id in held {
            let Some(file) = items::file_of(conn, item_id)? else {
                continue;
            };
            let Some(was) = left.get(&*file.uuid) else {
                return Ok(false);
            };
            let now = places.seen(conn, &file)?;
            if now.is_some() && now != was.seen {
                return Ok(false);
            }
        }
        Ok(true)
    }
}

/// Where one delete has looked, so that each directory is looked up once.
#[derive(Debug, Default)]
pub struct Places {
    /// Each folder's directory, for as long as one turn of the disk.
    dirs: HashMap<i64, PathBuf>,
    identities: HashMap<PathBuf, Option<String>>,
}

impl Places {
    /// Another turn of the disk has begun: a folder can have been renamed or moved before it.
    pub fn next_turn(&mut self) {
        self.dirs.clear();
    }

    /// A live file as its folder's delete leaves it.
    pub fn left(&mut self, conn: &Connection, item_id: i64) -> Result<Option<LeftFile>> {
        if !items::is_live(conn, item_id)? {
            return Ok(None);
        }
        let Some(file) = items::file_of(conn, item_id)? else {
            return Ok(None);
        };
        let seen = self.seen(conn, &file)?;
        Ok(Some(LeftFile {
            uuid: file.uuid,
            seen,
        }))
    }

    fn seen(&mut self, conn: &Connection, file: &ItemFile) -> Result<Option<SeenFile>> {
        let dir = match self.dirs.entry(file.folder_id) {
            Entry::Occupied(found) => found.into_mut(),
            Entry::Vacant(unknown) => unknown.insert(paths::folder_dir(conn, file.folder_id)?),
        };
        let on_disk = std::fs::metadata(dir.join(&file.disk_name));
        let Some(meta) = on_disk.ok().filter(|meta| meta.is_file()) else {
            return Ok(None);
        };
        let identities = &mut self.identities;
        let identity = identities
            .entry(dir.clone())
            .or_insert_with_key(|dir| directories::identity(dir));
        Ok(Some(SeenFile {
            size: meta.len() as i64,
            mtime: walk::mtime_secs(&meta),
            dir: identity.clone(),
        }))
    }
}
