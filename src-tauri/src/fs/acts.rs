//! What a batch did, read back from its journal rows in the terms the line at the foot of
//! navigation is written in, both after the act and after undoing it. DECISIONS.md "Undo".

use std::collections::{BTreeSet, HashMap};

use rusqlite::Connection;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::journal::{
    self, Change, Entry, FolderCopied, FolderCreated, FolderDeleted, FolderMoved, FolderRenamed,
    Gone, ItemCopied, ItemMoved, ItemRenamed, ItemRestored, ItemTrashed, ItemsTagged,
    ItemsUntagged, Retagged,
};
use crate::db::sources;
use crate::db::{folders, items};
use crate::error::{AppError, Result};

/// One act, and how many files and folders it holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Batch {
    pub batch_id: String,
    pub act: Act,
    /// Every file the act carried, those inside a moved folder included.
    pub files: u32,
    pub folders: u32,
}

/// What the act was. Places are named as navigation names them; `from` is `None` when the files
/// came from more than one folder, and `one` names the file when there was only one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Act {
    /// Files moved into one folder, with any folders that went with them.
    Move {
        from: Option<String>,
        to: String,
        one: Option<String>,
    },
    MoveFolder {
        name: String,
        from: String,
        to: String,
    },
    /// Files sent to the trash.
    Delete {
        from: Option<String>,
        one: Option<String>,
    },
    RenameFile {
        from: String,
        to: String,
    },
    RenameFolder {
        from: String,
        to: String,
    },
    CreateFolder {
        name: String,
        parent: String,
    },
    /// A folder made, and what the same act then put in it.
    FillFolder {
        name: String,
        parent: String,
        filled: Box<Act>,
    },
    /// Files taken out of the trash; `to` is `None` when they went to more than one folder.
    Restore {
        to: Option<String>,
        one: Option<String>,
    },
    /// A folder deleted; `into` names the sorting source its contents went to, and is `None`
    /// when they went to the trash with it or it held nothing.
    DeleteFolder {
        name: String,
        parent: String,
        into: Option<String>,
    },
    /// A tag given to every file in a set that lacked it.
    AddTag {
        tag: String,
    },
    /// A file's own tag taken off every file in a set that had it.
    RemoveTag {
        tag: String,
    },
    /// A tag, a label's key or one of its values renamed, merged or deleted on the tags screen.
    Retag {
        change: Change,
    },
    /// Files and folders copied in from outside the library. `folders` counts the folders that
    /// came in at its top; `folder` names the one when it came alone, and `one` the lone file.
    Copy {
        to: String,
        one: Option<String>,
        folder: Option<String>,
        folders: u32,
    },
}

/// Describes a batch still in the journal.
pub fn describe(conn: &Connection, batch_id: &str) -> Result<Batch> {
    describe_rows(conn, batch_id, &journal::batch(conn, batch_id)?)
}

/// Describes what a delete's batch holds as it ends, without the files put back since; nothing when
/// it holds nothing.
pub fn describe_in_bin(conn: &Connection, batch_id: &str) -> Result<Option<Batch>> {
    let entries = journal::batch_in_bin(conn, batch_id)?;
    if entries.is_empty() {
        return Ok(None);
    }
    describe_rows(conn, batch_id, &entries).map(Some)
}

/// A delete's batch by its count alone, for when the index cannot be read for the names.
pub fn describe_unnamed_delete(conn: &Connection, batch_id: &str) -> Result<Batch> {
    let (files, folders) = count(conn, &journal::batch(conn, batch_id)?)?;
    Ok(Batch {
        batch_id: batch_id.to_string(),
        act: Act::Delete {
            from: None,
            one: None,
        },
        files,
        folders,
    })
}

/// Describes what of a batch an undo took back, which a redo would carry out again.
pub fn describe_undone(conn: &Connection, batch_id: &str) -> Result<Batch> {
    describe_rows(conn, batch_id, &journal::undone_batch(conn, batch_id)?)
}

fn describe_rows(conn: &Connection, batch_id: &str, entries: &[Entry]) -> Result<Batch> {
    let (files, folders) = count(conn, entries)?;
    Ok(Batch {
        batch_id: batch_id.to_string(),
        act: act(conn, entries)?,
        files,
        folders,
    })
}

/// How many files and folders the rows still hold: a moved folder carries the files under it.
pub fn count(conn: &Connection, entries: &[Entry]) -> Result<(u32, u32)> {
    let (mut files, mut folders_held) = (0, 0);
    for entry in entries {
        match entry.op.as_str() {
            journal::ITEM_MOVE
            | journal::ITEM_TRASH
            | journal::ITEM_RENAME
            | journal::ITEM_RESTORE
            | journal::ITEM_COPY => files += 1,
            journal::FOLDER_MOVE if journal::gone(entry).is_some() => folders_held += 1,
            journal::FOLDER_MOVE => {
                let moved: FolderMoved = forward(entry)?;
                files += items::live_under(conn, moved.folder_id)?.len() as u32;
                folders_held += 1;
            }
            journal::ITEMS_TAG => files += forward::<ItemsTagged>(entry)?.item_ids.len() as u32,
            journal::ITEMS_UNTAG => files += forward::<ItemsUntagged>(entry)?.items.len() as u32,
            journal::RETAG => {
                let retagged: Retagged = forward(entry)?;
                files += retagged.files;
                folders_held += retagged.folders;
            }
            _ => folders_held += 1,
        }
    }
    Ok((files, folders_held))
}

fn act(conn: &Connection, entries: &[Entry]) -> Result<Act> {
    let of = |op: &'static str| entries.iter().filter(move |entry| entry.op == op);
    let marks: Vec<Gone> = entries.iter().filter_map(journal::gone).collect();
    let places = Places {
        conn,
        kept: marks.iter().flat_map(|one| one.places.clone()).collect(),
        parents: marks
            .iter()
            .filter(|one| one.folder)
            .map(|one| (one.id, one.folder_id))
            .collect(),
    };
    let gone: HashMap<i64, Gone> = marks
        .into_iter()
        .filter(|one| !one.folder)
        .map(|one| (one.id, one))
        .collect();
    if let Some(entry) = of(journal::ITEMS_TAG).next() {
        let tag = forward::<ItemsTagged>(entry)?.value;
        return Ok(Act::AddTag { tag });
    }
    if let Some(entry) = of(journal::RETAG).next() {
        let change = forward::<Retagged>(entry)?.change;
        return Ok(Act::Retag { change });
    }
    if let Some(entry) = of(journal::ITEMS_UNTAG).next() {
        let tag = forward::<ItemsUntagged>(entry)?.value;
        return Ok(Act::RemoveTag { tag });
    }
    let copied: Vec<ItemCopied> = of(journal::ITEM_COPY).map(forward).collect::<Result<_>>()?;
    let made: Vec<FolderCopied> = of(journal::FOLDER_COPY)
        .map(forward)
        .collect::<Result<_>>()?;
    if !copied.is_empty() || !made.is_empty() {
        return copy_act(&places, &copied, &made, &gone);
    }
    if let Some(entry) = of(journal::FOLDER_DELETE).next() {
        let deleted: FolderDeleted = forward(entry)?;
        // What a deleted folder held went to one sorting source's own folder, if anywhere.
        let into = match (
            of(journal::ITEM_MOVE).next(),
            of(journal::FOLDER_MOVE).next(),
        ) {
            (Some(entry), _) => Some(places.name(forward::<ItemMoved>(entry)?.to_folder_id)?),
            (None, Some(entry)) => Some(places.name(forward::<FolderMoved>(entry)?.to_parent_id)?),
            (None, None) => None,
        };
        return Ok(Act::DeleteFolder {
            name: places.name(deleted.folder_id)?,
            parent: places.parent_name(deleted.folder_id)?,
            into,
        });
    }
    if let Some(entry) = of(journal::FOLDER_CREATE).next() {
        let made: FolderCreated = forward(entry)?;
        let name = places.name(made.folder_id)?;
        let parent = places.name(made.parent_id)?;
        let put_in: Vec<Entry> = entries
            .iter()
            .filter(|entry| entry.op != journal::FOLDER_CREATE)
            .cloned()
            .collect();
        return Ok(if put_in.is_empty() {
            Act::CreateFolder { name, parent }
        } else {
            Act::FillFolder {
                name,
                parent,
                filled: Box::new(act(conn, &put_in)?),
            }
        });
    }
    if let Some(entry) = of(journal::ITEM_RENAME).next() {
        let renamed: ItemRenamed = forward(entry)?;
        return Ok(Act::RenameFile {
            from: renamed.from,
            to: renamed.to,
        });
    }
    if let Some(entry) = of(journal::FOLDER_RENAME).next() {
        let renamed: FolderRenamed = forward(entry)?;
        return Ok(Act::RenameFolder {
            from: renamed.from,
            to: renamed.to,
        });
    }
    let restored: Vec<ItemRestored> = of(journal::ITEM_RESTORE)
        .map(forward)
        .collect::<Result<_>>()?;
    if !restored.is_empty() {
        let homes = restored.iter().map(|one| one.to_folder_id).collect();
        let ids: Vec<i64> = restored.iter().map(|one| one.item_id).collect();
        return Ok(Act::Restore {
            to: only(&places, homes)?,
            one: one_name(conn, &ids, &gone)?,
        });
    }
    let trashed: Vec<ItemTrashed> = of(journal::ITEM_TRASH)
        .map(forward)
        .collect::<Result<_>>()?;
    let moved: Vec<ItemMoved> = of(journal::ITEM_MOVE).map(forward).collect::<Result<_>>()?;
    let carried: Vec<FolderMoved> = of(journal::FOLDER_MOVE)
        .map(forward)
        .collect::<Result<_>>()?;
    if !trashed.is_empty() {
        let ids: Vec<i64> = trashed.iter().map(|one| one.item_id).collect();
        let origins = ids
            .iter()
            .map(|id| file_of(conn, *id, &gone).map(|file| file.map_or(0, |file| file.0)))
            .collect::<Result<BTreeSet<i64>>>()?;
        return Ok(Act::Delete {
            from: only(&places, origins)?,
            one: one_name(conn, &ids, &gone)?,
        });
    }
    if let ([folder], []) = (carried.as_slice(), moved.as_slice()) {
        return Ok(Act::MoveFolder {
            name: places.name(folder.folder_id)?,
            from: places.name(folder.from_parent_id)?,
            to: places.name(folder.to_parent_id)?,
        });
    }
    let to = moved
        .first()
        .map(|one| one.to_folder_id)
        .or_else(|| carried.first().map(|folder| folder.to_parent_id))
        .ok_or_else(|| AppError::invalid("there is nothing left of that act"))?;
    let origins = moved
        .iter()
        .map(|one| one.from_folder_id)
        .chain(carried.iter().map(|folder| folder.from_parent_id))
        .collect();
    let ids: Vec<i64> = moved.iter().map(|one| one.item_id).collect();
    Ok(Act::Move {
        from: only(&places, origins)?,
        to: places.name(to)?,
        one: if carried.is_empty() {
            one_name(conn, &ids, &gone)?
        } else {
            None
        },
    })
}

/// A copy, named by where it went and by what came in at its top: one file, one folder, or counts.
fn copy_act(
    places: &Places,
    copied: &[ItemCopied],
    made: &[FolderCopied],
    gone: &HashMap<i64, Gone>,
) -> Result<Act> {
    let into = copied
        .first()
        .map(|one| one.into)
        .or_else(|| made.first().map(|folder| folder.into))
        .unwrap_or_default();
    let tops: Vec<&FolderCopied> = made.iter().filter(|one| one.parent_id == into).collect();
    let loose: Vec<i64> = copied
        .iter()
        .filter(|one| one.folder_id == into)
        .map(|one| one.item_id)
        .collect();
    let folder = match (tops.as_slice(), loose.is_empty()) {
        ([only], true) => Some(places.name(only.folder_id)?),
        _ => None,
    };
    Ok(Act::Copy {
        to: places.name(into)?,
        one: if tops.is_empty() {
            one_name(places.conn, &loose, gone)?
        } else {
            None
        },
        folder,
        folders: tops.len() as u32,
    })
}

/// A folder as navigation names it. `sources::place_name`.
pub(crate) fn name(conn: &Connection, folder_id: i64) -> Result<String> {
    sources::place_name(conn, folder_id)
}

fn parent_name(conn: &Connection, folder_id: i64) -> Result<String> {
    match folders::parent(conn, folder_id)? {
        Some(parent) => name(conn, parent),
        None => Ok(String::new()),
    }
}

/// Folders as an act names them: one a removed source took, by the title its row's mark kept,
/// since its id may name another folder now.
struct Places<'a> {
    conn: &'a Connection,
    kept: HashMap<i64, String>,
    parents: HashMap<i64, i64>,
}

impl Places<'_> {
    fn name(&self, folder_id: i64) -> Result<String> {
        match self.kept.get(&folder_id) {
            Some(title) => Ok(title.clone()),
            None => name(self.conn, folder_id),
        }
    }

    fn parent_name(&self, folder_id: i64) -> Result<String> {
        match self.parents.get(&folder_id) {
            Some(parent) => self.name(*parent),
            None => parent_name(self.conn, folder_id),
        }
    }
}

/// The one folder a set of files came from, or nothing when there were several.
fn only(places: &Places, origins: BTreeSet<i64>) -> Result<Option<String>> {
    match origins.into_iter().collect::<Vec<_>>().as_slice() {
        [folder] => places.name(*folder).map(Some),
        _ => Ok(None),
    }
}

fn one_name(conn: &Connection, ids: &[i64], gone: &HashMap<i64, Gone>) -> Result<Option<String>> {
    match ids {
        [id] => Ok(file_of(conn, *id, gone)?.map(|file| file.1)),
        _ => Ok(None),
    }
}

/// A file's folder and name: as the journal kept them when the index has forgotten it, since its
/// id may name another file now.
fn file_of(conn: &Connection, id: i64, gone: &HashMap<i64, Gone>) -> Result<Option<(i64, String)>> {
    if let Some(one) = gone.get(&id) {
        return Ok(Some((one.folder_id, one.name.clone())));
    }
    Ok(items::file_of(conn, id)?.map(|file| (file.folder_id, file.disk_name)))
}

/// The journal is JSON that outlives the code that wrote it, so a row that no longer reads is an
/// error for this act, never a crash.
fn forward<T: DeserializeOwned>(entry: &Entry) -> Result<T> {
    serde_json::from_value(entry.forward.clone())
        .map_err(|err| AppError::invalid(format!("journal row {} does not read: {err}", entry.id)))
}
