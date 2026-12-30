use std::collections::HashMap;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::db::items::{self, Known, Standing};
use crate::db::jobs as table;
use crate::error::Result;
use crate::fs::acts::{Act, Batch};
use crate::fs::binless::AskedDrive;
use crate::fs::directories::{Drives, Homes};
use crate::fs::empty::Counted;
use crate::fs::export::{self, Naming, Scope};
use crate::fs::folders::asked::AskedFolder;
use crate::fs::folders::{Discard, KnownFolder};
use crate::jobs::kinds::{self, SelectionPayload};

/// Queues a walk of every source, unless one is already waiting or running.
pub fn enqueue_index(conn: &Connection) -> Result<()> {
    if !table::is_queued(conn, kinds::INDEX, "{}")? {
        table::enqueue(conn, kinds::INDEX, "{}", kinds::PRIORITY_INDEX)?;
    }
    Ok(())
}

/// Queues a walk that starts after now, for a source just added: a walk already running listed
/// the sources before it existed.
pub fn enqueue_index_again(conn: &Connection) -> Result<()> {
    if !table::is_pending(conn, kinds::INDEX, "{}")? {
        table::enqueue(conn, kinds::INDEX, "{}", kinds::PRIORITY_INDEX)?;
    }
    Ok(())
}

/// Queues a walk of one folder's subtree, unless one for it is already waiting.
pub fn enqueue_folder_walk(conn: &Connection, folder_id: i64) -> Result<()> {
    let payload = serde_json::to_string(&kinds::FolderPayload { folder_id })?;
    if !table::is_pending(conn, kinds::INDEX_FOLDER, &payload)? {
        table::enqueue(conn, kinds::INDEX_FOLDER, &payload, kinds::PRIORITY_INDEX)?;
    }
    Ok(())
}

/// Queues an item's thumbnail, unless it is already waiting.
pub fn enqueue_thumb(conn: &Connection, item_id: i64) -> Result<()> {
    let payload = serde_json::to_string(&kinds::ItemPayload { item_id })?;
    if !table::is_pending(conn, kinds::THUMB, &payload)? {
        table::enqueue(conn, kinds::THUMB, &payload, kinds::PRIORITY_THUMB)?;
    }
    Ok(())
}

/// Queues a copy into a folder under a batch of its own, and returns the job that runs it.
pub fn enqueue_copy(conn: &Connection, folder_id: i64, paths: &[PathBuf]) -> Result<i64> {
    let payload = kinds::CopyPayload {
        batch_id: crate::db::journal::new_batch(),
        folder_id,
        paths: paths
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect(),
        whole: crate::fs::paste::whole(paths),
    };
    table::enqueue(
        conn,
        kinds::COPY_IN,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues a move of files into a folder under a batch of its own, and returns the job that runs it.
pub fn enqueue_move_items(conn: &Connection, item_ids: &[i64], into: i64) -> Result<i64> {
    enqueue_move_under(conn, item_ids, into, &crate::db::journal::new_batch())
}

/// `enqueue_move_items` under the batch that made the folder, so one undo takes back both.
pub fn enqueue_move_under(
    conn: &Connection,
    item_ids: &[i64],
    into: i64,
    batch_id: &str,
) -> Result<i64> {
    enqueue_move(
        conn,
        kinds::MovePayload {
            batch_id: batch_id.to_string(),
            into,
            item_ids: item_ids.to_vec(),
            whole: u32::try_from(item_ids.len()).unwrap_or(u32::MAX),
        },
    )
}

/// Queues files sent to the Recycle Bin under a batch of its own, `asked` more of the same
/// selection left to the question, and returns the job that sends them.
pub fn enqueue_trash(conn: &Connection, item_ids: &[i64], asked: u32) -> Result<i64> {
    let way = kinds::Binned {
        batch_id: crate::db::journal::new_batch(),
        asked,
    };
    enqueue_selection(conn, kinds::TRASH, item_ids, Drives::default(), way)
}

/// Takes from each delete a launch before queued the files it left to a question, which went with
/// that launch's window, so its line no longer counts them as waiting in the banner.
pub fn forget_asked(conn: &Connection) -> Result<usize> {
    Ok(conn.execute(
        "UPDATE job SET payload = json_set(payload, '$.asked', 0)
         WHERE kind = ?1
           AND CASE WHEN json_valid(payload) THEN json_extract(payload, '$.asked') > 0 ELSE 0 END",
        [kinds::TRASH],
    )?)
}

/// Queues files on `drives`, which have no Recycle Bin, deleted outright, and returns the job that
/// deletes them.
pub fn enqueue_for_good(conn: &Connection, item_ids: &[i64], drives: &[AskedDrive]) -> Result<i64> {
    let way = kinds::Outright {
        deleted: 0,
        drives: drives.iter().map(|asked| asked.drive.clone()).collect(),
    };
    enqueue_selection(
        conn,
        kinds::FOR_GOOD,
        item_ids,
        AskedDrive::all(drives),
        way,
    )
}

/// Queues a selection's delete with each file as it is now, `on` the drives its question read, and
/// for a source it read none in, those there now.
fn enqueue_selection<W: Serialize>(
    conn: &Connection,
    kind: &str,
    item_ids: &[i64],
    on: Drives,
    way: W,
) -> Result<i64> {
    let mut payload = SelectionPayload {
        item_ids: item_ids.to_vec(),
        known: HashMap::new(),
        homes: None,
        on,
        relaunched: false,
        whole: u32::try_from(item_ids.len()).unwrap_or(u32::MAX),
        tried: 0,
        gone: 0,
        refused: Vec::new(),
        way,
    };
    go_over(conn, &mut payload)?;
    table::enqueue(
        conn,
        kind,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Goes over each delete of a selection and each folder's delete a launch before left, and has it
/// keep what has changed since it was asked about. Runs before anything walks: a job of an earlier
/// build goes by the rows and the directories as they are now. DECISIONS.md "Background work".
pub fn settle_deletes(conn: &Connection) -> Result<()> {
    settle_selections::<kinds::Binned>(conn, kinds::TRASH)?;
    settle_selections::<kinds::Outright>(conn, kinds::FOR_GOOD)?;
    for job in table::queued(conn, kinds::DELETE_FOLDER)? {
        let Ok(mut payload) = serde_json::from_str::<kinds::DeleteFolderPayload>(&job.payload)
        else {
            continue;
        };
        let known = &mut payload.known;
        if known.made.is_none() && !known.relaunched {
            *known = KnownFolder::now(conn, payload.folder_id)?;
        }
        known.relaunched = true;
        let over = still_to_go(conn, &known.item_ids, &mut known.files)?;
        known.item_ids = over.left;
        payload.gone += over.gone;
        table::carry(conn, job.id, &serde_json::to_string(&payload)?)?;
    }
    Ok(())
}

fn settle_selections<W: Serialize + DeserializeOwned>(conn: &Connection, kind: &str) -> Result<()> {
    for job in table::queued(conn, kind)? {
        let Ok(mut payload) = serde_json::from_str::<SelectionPayload<W>>(&job.payload) else {
            continue;
        };
        payload.relaunched = true;
        go_over(conn, &mut payload)?;
        table::carry(conn, job.id, &serde_json::to_string(&payload)?)?;
    }
    Ok(())
}

/// Moves each file a selection's delete has not reached and has nothing to do for behind the ones it
/// went over, counting those gone, and keeps where each one left is and on which drive, unless that
/// was kept before.
fn go_over<W>(conn: &Connection, payload: &mut SelectionPayload<W>) -> Result<()> {
    let over = payload.item_ids.len().min(payload.tried as usize);
    let unreached = payload.item_ids.split_off(over);
    let over = still_to_go(conn, &unreached, &mut payload.known)?;
    if payload.homes.is_none() {
        let (homes, now) = Homes::of(conn, &over.left)?;
        payload.homes = Some(homes);
        payload.on = std::mem::take(&mut payload.on).or(now);
    }
    payload.gone += over.gone;
    payload.item_ids.extend(over.done);
    payload.tried = u32::try_from(payload.item_ids.len()).unwrap_or(u32::MAX);
    payload.item_ids.extend(over.left);
    Ok(())
}

/// Files a delete was asked about, gone over against the index: those still to go, those it has
/// nothing to do for, and how many of these the index no longer holds.
struct Over {
    left: Vec<i64>,
    done: Vec<i64>,
    gone: u32,
}

/// Tells the files still to go from those gone or in the Trash, never to be looked for again, and
/// keeps how the index has each one left, unless that was kept before: a row read since may
/// describe another file, at the name or under the id of the one asked about.
fn still_to_go(
    conn: &Connection,
    item_ids: &[i64],
    known: &mut HashMap<i64, Known>,
) -> Result<Over> {
    let mut over = Over {
        left: Vec::new(),
        done: Vec::new(),
        gone: 0,
    };
    for &id in item_ids {
        let uuid = known.get(&id).map(|known| known.uuid.as_str());
        match items::standing(conn, id, uuid)? {
            Standing::Live(now) => {
                known.entry(id).or_insert(now);
                over.left.push(id);
            }
            Standing::Gone => {
                over.gone += 1;
                over.done.push(id);
            }
            Standing::Trashed => over.done.push(id),
        }
    }
    Ok(over)
}

/// Queues a folder's delete under a batch of its own, the files it holds now going as `discard`
/// says, and returns the job that deletes it.
pub fn enqueue_delete_folder(conn: &Connection, folder_id: i64, discard: Discard) -> Result<i64> {
    enqueue_known(conn, folder_id, discard, KnownFolder::now(conn, folder_id)?)
}

/// `enqueue_delete_folder` for no more than what was `asked` about: nothing is queued, and nothing
/// returned, when the folder holds any other file. DECISIONS.md "Right-click menus".
pub fn enqueue_delete_folder_asked(
    conn: &Connection,
    folder_id: i64,
    discard: Discard,
    asked: &AskedFolder,
) -> Result<Option<i64>> {
    let mut known = KnownFolder::now(conn, folder_id)?;
    if !asked.covers(conn, folder_id, &known.item_ids)? {
        return Ok(None);
    }
    known.drives = asked.drives().or(known.drives);
    enqueue_known(conn, folder_id, discard, known).map(Some)
}

fn enqueue_known(
    conn: &Connection,
    folder_id: i64,
    discard: Discard,
    known: KnownFolder,
) -> Result<i64> {
    let payload = kinds::DeleteFolderPayload {
        batch_id: crate::db::journal::new_batch(),
        folder_id,
        contents: discard,
        name: crate::db::folders::title(conn, folder_id)?.unwrap_or_default(),
        whole: u32::try_from(known.item_ids.len()).unwrap_or(u32::MAX),
        outright: 0,
        gone: 0,
        known,
    };
    table::enqueue(
        conn,
        kinds::DELETE_FOLDER,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues Empty Trash over the files it counted, and returns the job that empties them.
pub fn enqueue_empty(conn: &Connection, counted: Vec<Counted>) -> Result<i64> {
    table::enqueue(
        conn,
        kinds::EMPTY,
        &serde_json::to_string(&kinds::EmptyPayload {
            counted,
            tried: 0,
            deleted: 0,
            bytes: 0,
            gone: 0,
            kept: 0,
            stayed: Vec::new(),
        })?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues an undo of an act that moves files back between drives, described as it was asked, with
/// the number its rows are marked with taken now, and returns the job that takes it back.
pub fn enqueue_undo(conn: &Connection, batch: Batch, into: i64) -> Result<i64> {
    let to = goes_back_to(&batch.act);
    let payload = kinds::UndoPayload {
        batch_id: batch.batch_id.clone(),
        batch,
        into,
        to,
        carried: crate::fs::undo::Carried {
            undo: Some(crate::db::journal::next_undo(conn)?),
            ..crate::fs::undo::Carried::default()
        },
    };
    table::enqueue(
        conn,
        kinds::UNDO,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// The one place an undone act's files go back to, or nothing when there are several.
fn goes_back_to(act: &Act) -> String {
    match act {
        Act::Move {
            from: Some(from), ..
        } => from.clone(),
        Act::DeleteFolder { name, .. } => name.clone(),
        Act::FillFolder { filled, .. } => goes_back_to(filled),
        _ => String::new(),
    }
}

/// Queues a redo of what an undo took back of an act that moves files between drives, described
/// as it was asked, and returns the job that carries it out again.
pub fn enqueue_redo(conn: &Connection, batch: Batch, into: i64) -> Result<i64> {
    let payload = kinds::RedoPayload {
        carried: crate::fs::redo::Carried::asked(conn, &batch.batch_id)?,
        batch_id: batch.batch_id.clone(),
        batch,
        into,
    };
    table::enqueue(
        conn,
        kinds::REDO,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

fn enqueue_move(conn: &Connection, payload: kinds::MovePayload) -> Result<i64> {
    table::enqueue(
        conn,
        kinds::MOVE,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// Queues an export of a scope into a zip at `dest`, and returns the job that writes it.
pub fn enqueue_export(
    conn: &Connection,
    scope: &Scope,
    naming: Naming,
    dest: &Path,
) -> Result<i64> {
    let gathered = export::gather(conn, scope)?;
    let payload = kinds::ExportPayload {
        scope: scope.clone(),
        naming,
        dest: dest.to_string_lossy().into_owned(),
        part: export::part_beside(dest).to_string_lossy().into_owned(),
        whole: u32::try_from(gathered.entries.len() + gathered.away.len()).unwrap_or(u32::MAX),
    };
    table::enqueue(
        conn,
        kinds::EXPORT,
        &serde_json::to_string(&payload)?,
        kinds::PRIORITY_COPY,
    )
}

/// An export a crash or a closing left is never taken up again: its job goes, and what it had
/// written with it.
pub fn abandon_exports(conn: &Connection) -> Result<()> {
    for payload in table::take_all(conn, kinds::EXPORT)? {
        if let Ok(payload) = serde_json::from_str::<kinds::ExportPayload>(&payload) {
            let _ = std::fs::remove_file(payload.part);
        }
    }
    Ok(())
}

/// Queues a video's scrub frames, unless they are already waiting.
pub fn enqueue_scrub(conn: &Connection, item_id: i64) -> Result<()> {
    let payload = serde_json::to_string(&kinds::ItemPayload { item_id })?;
    if !table::is_pending(conn, kinds::SCRUB, &payload)? {
        table::enqueue(conn, kinds::SCRUB, &payload, kinds::PRIORITY_SCRUB)?;
    }
    Ok(())
}
