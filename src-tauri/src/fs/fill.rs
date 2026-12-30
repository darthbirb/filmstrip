//! A folder made and filled as one act: files moved or restored into it, or a folder moved into it,
//! under the batch that made it, so one undo takes back the whole. One nothing could follow is taken
//! away again. DECISIONS.md "A new folder while moving".

use std::collections::HashSet;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::journal::{self, Entry, FolderCreated, Kept};
use crate::error::{AppError, Reason, Result};
use crate::fs::acts::{self, Batch};
use crate::fs::relocate::Unwatched;
use crate::fs::stayed::{self, Stayed};
use crate::fs::{folders, items, paths, relocate, trash};

/// What goes into a folder made for it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Filling {
    Files {
        #[serde(rename = "itemIds")]
        item_ids: Vec<i64>,
    },
    Folder {
        #[serde(rename = "folderId")]
        folder_id: i64,
    },
    /// Files taken out of the trash.
    Trashed {
        #[serde(rename = "itemIds")]
        item_ids: Vec<i64>,
    },
}

/// What making a folder and filling it did; or, for files from another drive, the folder made and
/// the job that moves them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Filled {
    Done {
        /// The folder, unless nothing could follow it and it was taken away again.
        #[serde(rename = "folderId")]
        folder_id: Option<i64>,
        batch: Option<Box<Batch>>,
        refused: Vec<Stayed>,
        /// Why it stopped before the last of them, when something did.
        stopped: Option<Reason>,
    },
    Started {
        #[serde(rename = "folderId")]
        folder_id: i64,
        #[serde(rename = "jobId")]
        job_id: i64,
    },
}

/// A folder an act made and took away again: where it was, for a retry to make it there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Unmade {
    pub parent_id: i64,
    pub parent: String,
    pub title: String,
}

/// Makes a folder inside `parent_id` and puts `filling` in it, in one turn of the disk. Its row and
/// the job `queue` starts for files from another drive are written together, so a crash leaves both
/// or neither.
pub fn fill(
    conn: &Connection,
    parent_id: i64,
    title: &str,
    filling: &Filling,
    batch_id: &str,
    queue: impl FnOnce(&Connection, &[i64], i64, &str) -> Result<i64>,
) -> Result<Filled> {
    let _turn = super::turn();
    if let Filling::Folder { folder_id } = filling {
        folders::refuse_under(conn, *folder_id, parent_id)?;
    }
    let mut queued = None;
    let folder_id = folders::make(conn, parent_id, title, |tx, id| {
        let made = FolderCreated {
            folder_id: id,
            parent_id,
            for_folder: match filling {
                Filling::Folder { folder_id } => Some(*folder_id),
                _ => None,
            },
            for_trashed: match filling {
                Filling::Trashed { item_ids } => item_ids.clone(),
                _ => Vec::new(),
            },
        };
        journal::record_folder_to_fill(tx, batch_id, &made)?;
        if let Filling::Files { item_ids } = filling
            && items::cross_drives(tx, item_ids, id)?
        {
            queued = Some(queue(tx, item_ids, id, batch_id)?);
        }
        Ok(())
    })?;
    if let Some(job_id) = queued {
        return Ok(Filled::Started { folder_id, job_id });
    }
    let (refused, stopped) = put_in(conn, filling, folder_id, batch_id)
        .unwrap_or_else(|err| (Vec::new(), Some(Reason::of(&err))));
    let stands = take_away(conn, batch_id)?.is_none();
    if !stands
        && refused.is_empty()
        && let Some(reason) = stopped
    {
        return Err(AppError::refused(reason));
    }
    let batch = stands.then(|| acts::describe(conn, batch_id)).transpose()?;
    Ok(Filled::Done {
        folder_id: stands.then_some(folder_id),
        batch: batch.map(Box::new),
        refused,
        stopped,
    })
}

fn put_in(
    conn: &Connection,
    filling: &Filling,
    into: i64,
    batch_id: &str,
) -> Result<(Vec<Stayed>, Option<Reason>)> {
    Ok(match filling {
        Filling::Files { item_ids } => {
            let outcome = items::move_each(conn, item_ids, into, batch_id, &Unwatched, false)?;
            (outcome.report.refused, outcome.stopped)
        }
        Filling::Folder { folder_id } => {
            match folders::move_unjournalled(conn, *folder_id, into, Some(batch_id)) {
                Ok(_) => (Vec::new(), None),
                Err(err) => (vec![stayed::folder(conn, *folder_id, &err)?], None),
            }
        }
        Filling::Trashed { item_ids } => {
            let report = trash::restore_each(conn, item_ids, Some(into), batch_id)?;
            (report.refused, None)
        }
    })
}

/// Clears the part a crash left, in a folder an undo is about to take back, of what was being copied
/// into it from another drive. Only what mirrors the original goes.
pub(super) fn clear_parts_in(conn: &Connection, made: &FolderCreated) -> Result<()> {
    let Ok(dir) = paths::folder_dir(conn, made.folder_id) else {
        return Ok(());
    };
    if !std::fs::read_dir(&dir).is_ok_and(|mut held| held.next().is_some()) {
        return Ok(());
    }
    if let Some(folder_id) = made.for_folder
        && let Some(title) = crate::db::folders::title(conn, folder_id)?
        && let Ok(from) = paths::folder_dir(conn, folder_id)
    {
        relocate::clear_part_of(&from, &dir.join(title));
    }
    for &item_id in &made.for_trashed {
        if let Some((from, name)) = trash::file_now(conn, item_id)? {
            relocate::clear_part_of(&from, &dir.join(name));
        }
    }
    Ok(())
}

/// Takes away the folder a move on the queue had made, once it has ended with nothing in it.
pub fn take_away_unfilled(conn: &Connection, batch_id: &str) -> Result<Option<Unmade>> {
    let _turn = super::turn();
    take_away(conn, batch_id)
}

/// Takes away the folder a batch made when nothing followed it, and its row from the journal, since
/// the act did nothing. Only while it is empty: one that cannot go stays, as an act of its own.
fn take_away(conn: &Connection, batch_id: &str) -> Result<Option<Unmade>> {
    let Some((row, made)) = only_made(conn, batch_id)? else {
        return Ok(None);
    };
    let title = crate::db::folders::title(conn, made.folder_id)?.unwrap_or_default();
    if let Err(err) = folders::unmake(conn, made.folder_id, &HashSet::new()) {
        eprintln!("the folder made for {batch_id} stays: {err}");
        journal::drop_redo(conn)?;
        return Ok(None);
    }
    journal::drop_entry(conn, row.id)?;
    Ok(Some(Unmade {
        parent_id: made.parent_id,
        parent: acts::name(conn, made.parent_id)?,
        title,
    }))
}

/// Takes away again the folder a redo of an act that filled one made and could put nothing in, and
/// leaves it the redo's with whatever else still is. Whether it went.
pub(super) fn unfill_again(conn: &Connection, batch: &Batch) -> Result<bool> {
    let Some((row, made)) = only_made(conn, &batch.batch_id)? else {
        return Ok(false);
    };
    if let Err(err) = folders::unmake(conn, made.folder_id, &HashSet::new()) {
        eprintln!("the folder made for {} stays: {err}", batch.batch_id);
        return Ok(false);
    }
    match journal::undone_as(conn, &batch.batch_id)? {
        Some(undo) => journal::set_undone(conn, row.id, undo, &Kept::default())?,
        None => journal::drop_entry(conn, row.id)?,
    }
    Ok(true)
}

/// The row that made a folder, when it is all a batch holds.
fn only_made(conn: &Connection, batch_id: &str) -> Result<Option<(Entry, FolderCreated)>> {
    let mut rows = journal::batch(conn, batch_id)?;
    match (rows.pop(), rows.is_empty()) {
        (Some(row), true) if row.op == journal::FOLDER_CREATE => {
            let made = serde_json::from_value(row.forward.clone())?;
            Ok(Some((row, made)))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests;
