//! The files a folder's delete left behind, by which Retry knows a file it was not asked about.
//! DECISIONS.md "Right-click menus".

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::path::Path;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::items::{self, Known, Standing};
use crate::error::Result;
use crate::fs::{paths, recycle, walk};

/// A file that a delete of its folder left, as it was when it stayed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LeftFile {
    pub uuid: String,
    pub size: i64,
    pub mtime: i64,
    /// The identity on disk of the directory holding it; nothing when that could not be read.
    pub dir: Option<String>,
}

impl LeftFile {
    /// A live file as the disk has it, or, out of reach, as its delete was `asked` about it.
    pub fn now(conn: &Connection, item_id: i64, asked: Option<&Known>) -> Result<Option<LeftFile>> {
        let Standing::Live(row) = items::standing(conn, item_id, None)? else {
            return Ok(None);
        };
        let Some(file) = items::file_of(conn, item_id)? else {
            return Ok(None);
        };
        let dir = paths::folder_dir(conn, file.folder_id)?;
        let known = asked.unwrap_or(&row);
        let (size, mtime) =
            on_disk(&dir.join(&file.disk_name)).unwrap_or((known.size, known.mtime));
        Ok(Some(LeftFile {
            uuid: file.uuid,
            size,
            mtime,
            dir: recycle::dir_at(&dir),
        }))
    }
}

/// Whether every file `held` is one a delete `left`, as it was and in the directory it was in. One
/// no longer on disk is no reason to ask.
pub fn only(conn: &Connection, held: &[i64], left: &[LeftFile]) -> Result<bool> {
    let left: HashMap<&str, &LeftFile> = left.iter().map(|one| (&*one.uuid, one)).collect();
    let mut dirs = HashMap::new();
    for &item_id in held {
        let Some(file) = items::file_of(conn, item_id)? else {
            continue;
        };
        let Some(was) = left.get(&*file.uuid) else {
            return Ok(false);
        };
        let (dir, identity) = match dirs.entry(file.folder_id) {
            Entry::Occupied(known) => known.into_mut(),
            Entry::Vacant(unknown) => {
                let dir = paths::folder_dir(conn, file.folder_id)?;
                let identity = recycle::dir_at(&dir);
                unknown.insert((dir, identity))
            }
        };
        let Some(now) = on_disk(&dir.join(&file.disk_name)) else {
            continue;
        };
        let moved = was.dir.is_some() && was.dir != *identity;
        if moved || now != (was.size, was.mtime) {
            return Ok(false);
        }
    }
    Ok(true)
}

/// The size and time of the file at `path`; nothing when none is there to read.
fn on_disk(path: &Path) -> Option<(i64, i64)> {
    let meta = std::fs::metadata(path).ok().filter(|meta| meta.is_file())?;
    Some((meta.len() as i64, walk::mtime_secs(&meta)))
}
