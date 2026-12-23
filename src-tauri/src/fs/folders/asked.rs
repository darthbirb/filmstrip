//! What a folder's delete is asked about, by its question or by Retry, which goes by the files the
//! delete before left: by it a delete knows any other file. DECISIONS.md "Right-click menus".

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::ffi::{OsStr, OsString};
use std::fs::Metadata;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::folders;
use crate::db::items::{self, ItemFile};
use crate::error::{AppError, Reason, Result};
use crate::fs::binless::{self, BinlessDrive};
use crate::fs::directories::{self, Drives};
use crate::fs::{paths, walk};

/// A folder, and each file in it that its delete is asked about.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AskedFolder {
    /// When its row was made, which tells it from another folder given its id since.
    pub made: Option<i64>,
    /// The drives it and each folder below it were on; for Retry, those the delete before went by.
    pub on: Drives,
    /// Each it held as its question counted them; or, for Retry, each that stayed, but one that was
    /// no longer the file asked about.
    pub files: Vec<AskedFile>,
}

/// A file that a delete of its folder is asked about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AskedFile {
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
    /// The identity of its directory; nothing through a link, or on a drive that gives none.
    pub dir: Option<String>,
}

impl SeenFile {
    /// By size and whole seconds, which a listing and an opened file give alike.
    fn of(meta: &Metadata, dir: Option<String>) -> SeenFile {
        SeenFile {
            size: meta.len() as i64,
            mtime: walk::mtime_secs(meta),
            dir,
        }
    }
}

/// A folder as the question its delete asks puts it: `asked` is what it counts and all an answer
/// covers, and `binless` what it warns about, both from one reading of the index.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ToDelete {
    pub asked: AskedFolder,
    /// Those of the files on a drive with no Recycle Bin, under each drive.
    pub binless: Vec<BinlessDrive>,
}

impl ToDelete {
    /// The folder as the index and the disk have it now; refused when it has gone. Its files are
    /// read from their directories' listings, which can miss an edit. Asked `again`, each is opened,
    /// as it is to check an answer, so that the next answer covers what this one finds.
    pub fn now(conn: &Connection, folder_id: i64, again: bool) -> Result<ToDelete> {
        let made = folders::made(conn, folder_id)?;
        if made.is_none() {
            return Err(AppError::refused(Reason::NotIndexed));
        }
        // Before the files: a card changed between the two is then one the delete leaves.
        let on = Drives::under(conn, folder_id)?;
        let held = items::files_under(conn, folder_id)?;
        let mut places = Places::default();
        let files = held
            .iter()
            .map(|(_, file)| {
                let seen = if again {
                    places.seen(conn, file)?
                } else {
                    places.listed(conn, file)?
                };
                Ok(AskedFile {
                    uuid: file.uuid.clone(),
                    seen,
                })
            })
            .collect::<Result<_>>()?;
        Ok(ToDelete {
            asked: AskedFolder { made, on, files },
            binless: binless::among_read(conn, held)?,
        })
    }
}

impl AskedFolder {
    /// Whether every file `held` in the folder is one of these, as it was. One not on disk now is
    /// no reason to ask. Refused when the folder has gone, or its id is another folder's.
    pub fn covers(&self, conn: &Connection, folder_id: i64, held: &[i64]) -> Result<bool> {
        super::refuse_another(conn, folder_id, self.made)?;
        let asked: HashMap<&str, &AskedFile> =
            self.files.iter().map(|one| (&*one.uuid, one)).collect();
        let mut places = Places::default();
        for &item_id in held {
            let Some(file) = items::file_of(conn, item_id)? else {
                continue;
            };
            let Some(was) = asked.get(&*file.uuid) else {
                return Ok(false);
            };
            let now = places.seen(conn, &file)?;
            if now.is_some() && now != was.seen {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// The drives its delete may take files from, but none known when every file was out of reach:
    /// whatever is there later is another.
    pub fn drives(&self) -> Drives {
        if self.files.iter().any(|file| file.seen.is_some()) {
            self.on.clone()
        } else {
            Drives::default()
        }
    }
}

/// Where one delete has looked, so that each directory is looked up once.
#[derive(Debug, Default)]
pub struct Places {
    /// Each folder's directory, for as long as one turn of the disk.
    dirs: HashMap<i64, PathBuf>,
    identities: HashMap<PathBuf, Option<String>>,
    /// The files each folder's directory lists, by name.
    listings: HashMap<i64, HashMap<OsString, SeenFile>>,
}

impl Places {
    /// Another turn of the disk has begun: a folder can have been renamed or moved before it.
    pub fn next_turn(&mut self) {
        self.dirs.clear();
    }

    /// A live file as its folder's delete leaves it.
    pub fn left(&mut self, conn: &Connection, item_id: i64) -> Result<Option<AskedFile>> {
        if !items::is_live(conn, item_id)? {
            return Ok(None);
        }
        let Some(file) = items::file_of(conn, item_id)? else {
            return Ok(None);
        };
        let seen = self.seen(conn, &file)?;
        Ok(Some(AskedFile {
            uuid: file.uuid,
            seen,
        }))
    }

    /// A file as its directory lists it, one read for all of them; opened when it is not listed.
    fn listed(&mut self, conn: &Connection, file: &ItemFile) -> Result<Option<SeenFile>> {
        let listing = match self.listings.entry(file.folder_id) {
            Entry::Occupied(found) => found.into_mut(),
            Entry::Vacant(unknown) => {
                unknown.insert(files_in(&paths::folder_dir(conn, file.folder_id)?))
            }
        };
        match listing.get(OsStr::new(&file.disk_name)) {
            Some(found) => Ok(Some(found.clone())),
            None => self.seen(conn, file),
        }
    }

    /// A file as it is once opened.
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
        Ok(Some(SeenFile::of(&meta, identity.clone())))
    }
}

/// The files a directory lists, as far as it can be read.
fn files_in(dir: &Path) -> HashMap<OsString, SeenFile> {
    let identity = directories::identity(dir);
    let Ok(entries) = std::fs::read_dir(dir) else {
        return HashMap::new();
    };
    entries
        .map_while(|entry| entry.ok())
        .filter_map(|entry| {
            let meta = entry.metadata().ok().filter(Metadata::is_file)?;
            Some((entry.file_name(), SeenFile::of(&meta, identity.clone())))
        })
        .collect()
}
