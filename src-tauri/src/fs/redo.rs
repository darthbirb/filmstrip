//! Carrying out again what an undo took back: the batch the last undo took back, oldest row first
//! but for `journal::in_order`. Each row goes back into its batch as the newest as it goes again, and
//! what stayed is still the redo, so a retry carries out only what stayed. DECISIONS.md "Undo".

use rusqlite::Connection;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::db::journal::{
    self, Entry, FolderCopied, FolderCreated, FolderDeleted, FolderMoved, FolderRenamed,
    ItemCopied, ItemMoved, ItemRenamed, ItemRestored, ItemTrashed, ItemsTagged, ItemsUntagged,
    Retagged, Untagged,
};
use crate::db::{now, tags, vocabulary};
use crate::error::{AppError, Reason, Result};
use crate::fs::acts::{self, Act, Batch};
use crate::fs::paste::Halt;
use crate::fs::relocate::{Control, Unwatched};
use crate::fs::stayed::{self, Stayed};
use crate::fs::undo::{self, UndoReport, Undoing};
use crate::fs::{fill, folders, items, trash};

/// Carries out one batch the redo holds again, by id.
pub fn redo_batch(conn: &Connection, batch_id: &str) -> Result<UndoReport> {
    let _turn = super::turn();
    refuse_unended(conn, batch_id)?;
    replay(conn, batch_id)
}

/// Carries out again what the last undo took back; nothing when the redo holds nothing.
pub fn redo_last(conn: &Connection) -> Result<Option<UndoReport>> {
    let _turn = super::turn();
    match journal::latest_undone(conn)? {
        Some(batch_id) => replay(conn, &batch_id).map(Some),
        None => Ok(None),
    }
}

/// `redo_batch`, or, when a file it moves again goes between drives, the job `queue` starts for
/// what the redo holds of the act as it is described now and a folder a file goes to.
/// DECISIONS.md "Background work".
pub fn redo_batch_or_queue(
    conn: &Connection,
    batch_id: &str,
    queue: impl FnOnce(Batch, i64) -> Result<i64>,
) -> Result<Undoing> {
    let _turn = super::turn();
    refuse_unended(conn, batch_id)?;
    redo_or_queue(conn, batch_id, queue)
}

/// `redo_last`, or the job `queue` starts, as `redo_batch_or_queue` decides.
pub fn redo_last_or_queue(
    conn: &Connection,
    queue: impl FnOnce(Batch, i64) -> Result<i64>,
) -> Result<Option<Undoing>> {
    let _turn = super::turn();
    match journal::latest_undone(conn)? {
        Some(batch_id) => redo_or_queue(conn, &batch_id, queue).map(Some),
        None => Ok(None),
    }
}

fn refuse_unended(conn: &Connection, batch_id: &str) -> Result<()> {
    if journal::unended(conn, batch_id)? {
        return Err(AppError::invalid("that undo has not ended yet"));
    }
    Ok(())
}

fn redo_or_queue(
    conn: &Connection,
    batch_id: &str,
    queue: impl FnOnce(Batch, i64) -> Result<i64>,
) -> Result<Undoing> {
    let rows = journal::undone_batch(conn, batch_id)?;
    let going = undo::going(conn, undo::item_moves(&rows, |row| &row.forward))?;
    if let Some(into) = undo::between_drives(conn, &going) {
        let job_id = queue(acts::describe_undone(conn, batch_id)?, into)?;
        let item_ids = going.iter().map(|one| one.item_id).collect();
        return Ok(Undoing::Started { job_id, item_ids });
    }
    replay(conn, batch_id).map(|report| Undoing::Done { report })
}

/// Clears the part each file and folder a redo on the queue had still to move has where it was
/// going, for a redo that will not run again.
fn clear_parts(conn: &Connection, batch_id: &str) -> Result<()> {
    let _turn = super::turn();
    let rows = journal::undone_batch(conn, batch_id)?;
    undo::clear_parts_of(conn, &rows, |row| &row.forward)
}

/// The act a redo would carry out again: the batch named, or the one the last undo took back;
/// none when the redo holds nothing of it.
pub fn act_to_redo(conn: &Connection, batch_id: Option<&str>) -> Result<Option<Batch>> {
    let batch_id = match batch_id {
        Some(batch_id) => batch_id.to_string(),
        None => match journal::latest_undone(conn)? {
            Some(batch_id) => batch_id,
            None => return Ok(None),
        },
    };
    if !can_redo(conn, &batch_id)? {
        return Ok(None);
    }
    acts::describe_undone(conn, &batch_id).map(Some)
}

/// Whether the redo still holds anything of a batch: a new act drops it, and an undo or a redo of
/// it still on the queue holds it back until it ends.
pub fn can_redo(conn: &Connection, batch_id: &str) -> Result<bool> {
    Ok(!journal::unended(conn, batch_id)? && !journal::undone_batch(conn, batch_id)?.is_empty())
}

/// What a redo on the queue carries across a restart: what its batch held as an act as it was
/// asked, so all it holds beyond that went again, whichever run it went in; and what it let go of,
/// whose rows the journal no longer holds.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Carried {
    pub files_before: u32,
    pub folders_before: u32,
    pub let_go: Vec<Stayed>,
}

impl Carried {
    /// What a redo of `batch_id` asked now carries before it begins.
    pub fn asked(conn: &Connection, batch_id: &str) -> Result<Carried> {
        let (files_before, folders_before) = acts::count(conn, &journal::batch(conn, batch_id)?)?;
        Ok(Carried {
            files_before,
            folders_before,
            let_go: Vec::new(),
        })
    }

    /// The files and folders that went again since it was asked, as the journal counts them.
    fn went(&self, conn: &Connection, batch_id: &str) -> Result<(u32, u32)> {
        let (files, folders) = acts::count(conn, &journal::batch(conn, batch_id)?)?;
        Ok((
            files.saturating_sub(self.files_before),
            folders.saturating_sub(self.folders_before),
        ))
    }
}

/// How a row reads once it has gone again.
enum Again {
    /// As it did.
    Same,
    /// Journalled afresh by the act itself.
    Journalled,
    /// Not begun, as a halt within its copy leaves it.
    Halted(Halt),
}

fn replay(conn: &Connection, batch_id: &str) -> Result<UndoReport> {
    let entries = journal::undone_batch(conn, batch_id)?;
    if entries.is_empty() {
        return Err(AppError::invalid("there is nothing left to redo here"));
    }
    let batch = acts::describe_undone(conn, batch_id)?;
    let mut let_go = Vec::new();
    let mut went = (0, 0);
    let mut stayed = Vec::new();
    let mut stopped = false;
    for entry in &entries {
        // A tag act takes no turn of the disk, and journalling one drops the redo meanwhile.
        if !journal::still_undone(conn, entry.id)? {
            stopped = true;
            break;
        }
        go_again(
            conn,
            batch_id,
            entry,
            &Unwatched,
            &mut let_go,
            &mut went,
            &mut stayed,
        )?;
        if refused_again(conn, entry)? {
            break;
        }
    }
    if fills_a_folder(&batch) && fill::unfill_again(conn, &batch)? {
        went.1 = went.1.saturating_sub(1);
    }
    Ok(report(batch, went, stayed, stopped))
}

fn fills_a_folder(batch: &Batch) -> bool {
    matches!(batch.act, Act::FillFolder { .. })
}

/// Whether a row that makes a folder is still the redo's once its turn has come: nothing of its act
/// has anywhere to go, and the folder alone says why.
fn refused_again(conn: &Connection, entry: &Entry) -> Result<bool> {
    Ok(entry.op == journal::FOLDER_CREATE && journal::still_undone(conn, entry.id)?)
}

/// How a redo on the queue ended: what went again and what stayed, and why it ended before its
/// last row.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RedoOutcome {
    pub report: UndoReport,
    pub halted: Option<Halt>,
    /// Why it stopped before the end, when something other than a halt or a newer act stopped it.
    pub stopped: Option<Reason>,
}

/// Carries out again what the redo holds of `batch`, as it was asked, a row to a turn, answering to
/// `control` between rows and within a copy: a halt leaves the rest the redo's, and a run again
/// goes on from `carried`. DECISIONS.md "Background work".
pub fn redo_watched(
    conn: &Connection,
    batch: &Batch,
    carried: &mut Carried,
    control: &impl Control,
) -> RedoOutcome {
    let before = carried.let_go.clone();
    let mut stayed = Vec::new();
    let (halted, overtaken, mut stopped) =
        match again_each(conn, batch, &mut carried.let_go, &mut stayed, control) {
            Ok((halted, overtaken)) => (halted, overtaken, None),
            Err(err) => (None, false, Some(Reason::of(&err))),
        };
    let ended = match halted {
        Some(Halt::Stop) => Ok(()),
        Some(Halt::Cancel) => give_up(conn, batch),
        None => unfill(conn, batch),
    };
    if let Err(err) = ended {
        stopped.get_or_insert(Reason::of(&err));
    }
    let went = carried.went(conn, &batch.batch_id).unwrap_or_else(|err| {
        stopped.get_or_insert(Reason::of(&err));
        (0, 0)
    });
    RedoOutcome {
        report: report(batch.clone(), went, [before, stayed].concat(), overtaken),
        halted,
        stopped,
    }
}

/// Ends a redo taken off the queue as it waited, as one cancelled while running ends: what a run
/// before a restart had carried out again.
pub fn redo_given_up(conn: &Connection, batch: &Batch, carried: &Carried) -> Result<UndoReport> {
    give_up(conn, batch)?;
    let went = carried.went(conn, &batch.batch_id)?;
    Ok(report(batch.clone(), went, carried.let_go.clone(), false))
}

/// Clears what a crash left of a cancelled redo, then takes away the folder it made for files none of
/// which went: in that order, since a part in the folder keeps it.
fn give_up(conn: &Connection, batch: &Batch) -> Result<()> {
    // The redo ends either way, so a tidy that cannot run leaves the part hidden.
    let _ = clear_parts(conn, &batch.batch_id);
    unfill(conn, batch)
}

fn unfill(conn: &Connection, batch: &Batch) -> Result<()> {
    if fills_a_folder(batch) {
        let _turn = super::turn();
        fill::unfill_again(conn, batch)?;
    }
    Ok(())
}

/// Each row the redo still holds, a turn each; whether a halt or a newer act stopped it.
fn again_each(
    conn: &Connection,
    batch: &Batch,
    let_go: &mut Vec<Stayed>,
    stayed: &mut Vec<Stayed>,
    control: &impl Control,
) -> Result<(Option<Halt>, bool)> {
    let rows = journal::undone_batch(conn, &batch.batch_id)?;
    if rows.is_empty() {
        return Ok((None, true));
    }
    let whole = batch.files;
    let mut done = whole.saturating_sub(acts::count(conn, &rows)?.0);
    control.progress(done, whole);
    for id in rows.iter().map(|row| row.id) {
        if let Some(halt) = control.halt() {
            return Ok((Some(halt), false));
        }
        let _turn = super::turn();
        let Some(entry) = journal::undone_entry(conn, id)? else {
            return Ok((None, true));
        };
        let (files, _) = acts::count(conn, std::slice::from_ref(&entry))?;
        let mut went = (0, 0);
        if let Some(halt) = go_again(
            conn,
            &batch.batch_id,
            &entry,
            control,
            let_go,
            &mut went,
            stayed,
        )? {
            return Ok((Some(halt), false));
        }
        if refused_again(conn, &entry)? {
            break;
        }
        done = (done + files).min(whole);
        control.progress(done, whole);
    }
    Ok((None, false))
}

fn report(batch: Batch, went: (u32, u32), stayed: Vec<Stayed>, stopped: bool) -> UndoReport {
    UndoReport {
        files_back: went.0,
        folders_back: went.1,
        batch,
        stayed,
        stopped,
    }
}

/// Carries out one row again, counting what went and what was let go, and saying what stayed; a
/// halt within its copy leaves it as it was.
fn go_again(
    conn: &Connection,
    batch_id: &str,
    entry: &Entry,
    control: &impl Control,
    let_go: &mut Vec<Stayed>,
    went: &mut (u32, u32),
    stayed: &mut Vec<Stayed>,
) -> Result<Option<Halt>> {
    if let Some(forgotten) = journal::gone(entry) {
        journal::drop_entry(conn, entry.id)?;
        let one = stayed::forgotten(conn, &forgotten)?;
        let_go.push(one.clone());
        stayed.push(one);
        return Ok(None);
    }
    #[cfg(test)]
    BEFORE_EACH_ROW.with(|hook| {
        if let Some(then) = hook.borrow_mut().as_mut() {
            then();
        }
    });
    let (files, folders) = acts::count(conn, std::slice::from_ref(entry))?;
    let row = match again(conn, batch_id, entry, control) {
        Ok(row) => row,
        Err(err) if undo::tagging(entry) => return Err(err),
        Err(err) => {
            let one = undo::stayed_of(conn, entry, &err)?;
            if matches!(
                one.reason,
                Reason::GoneFromBin { .. } | Reason::NoBin { .. }
            ) {
                journal::drop_entry(conn, entry.id)?;
                let_go.push(one.clone());
            }
            stayed.push(one);
            return Ok(None);
        }
    };
    match row {
        Again::Halted(halt) => return Ok(Some(halt)),
        Again::Same => journal::redone(conn, batch_id, entry)?,
        Again::Journalled => journal::drop_entry(conn, entry.id)?,
    }
    went.0 += files;
    went.1 += folders;
    Ok(None)
}

#[cfg(test)]
thread_local! {
    static BEFORE_EACH_ROW: std::cell::RefCell<Option<Box<dyn FnMut()>>> =
        const { std::cell::RefCell::new(None) };
}

/// Runs `then` before each row this thread's next redo carries out again, once it has found the row
/// still the redo's: where a test journals another act meanwhile.
#[cfg(test)]
fn just_before_each_row(then: impl FnMut() + 'static) {
    BEFORE_EACH_ROW.with(|hook| *hook.borrow_mut() = Some(Box::new(then)));
}

/// Carries out one row again, never a permanent delete: a file bound for a drive with no bin stays.
fn again(
    conn: &Connection,
    batch_id: &str,
    entry: &Entry,
    control: &impl Control,
) -> Result<Again> {
    match entry.op.as_str() {
        journal::FOLDER_CREATE => {
            let made: FolderCreated = forward(entry)?;
            folders::remake(conn, made.folder_id)?;
            Ok(Again::Same)
        }
        journal::FOLDER_RENAME => {
            let renamed: FolderRenamed = forward(entry)?;
            folders::rename_unjournalled(conn, renamed.folder_id, &renamed.to, None)?;
            Ok(Again::Same)
        }
        journal::FOLDER_MOVE => {
            let moved: FolderMoved = forward(entry)?;
            folders::move_unjournalled(conn, moved.folder_id, moved.to_parent_id, None)?;
            Ok(Again::Same)
        }
        journal::ITEM_MOVE => {
            let moved: ItemMoved = forward(entry)?;
            let halted =
                items::move_unjournalled_watched(conn, moved.item_id, moved.to_folder_id, control)?;
            Ok(halted.map_or(Again::Same, Again::Halted))
        }
        journal::ITEM_RENAME => {
            let renamed: ItemRenamed = forward(entry)?;
            items::rename_unjournalled(conn, renamed.item_id, &renamed.to, None)?;
            Ok(Again::Same)
        }
        journal::ITEM_TRASH => {
            let trashed: ItemTrashed = forward(entry)?;
            trash::trash_unjournalled(conn, trashed.item_id, None, None)?;
            Ok(Again::Same)
        }
        journal::ITEM_RESTORE => {
            let restored: ItemRestored = forward(entry)?;
            trash::restore_unjournalled(conn, restored.item_id, Some(restored.to_folder_id), None)?;
            Ok(Again::Same)
        }
        journal::FOLDER_DELETE => {
            let deleted: FolderDeleted = forward(entry)?;
            folders::redelete(conn, deleted.folder_id, deleted.retired_at)?;
            Ok(Again::Same)
        }
        journal::ITEMS_TAG => {
            let tagged: ItemsTagged = forward(entry)?;
            let at = now();
            let given = ItemsUntagged {
                tag_id: tagged.tag_id,
                value: tagged.value,
                items: tagged
                    .item_ids
                    .iter()
                    .map(|&item_id| Untagged {
                        item_id,
                        added_at: at,
                    })
                    .collect(),
            };
            tags::retag_items(conn, &given)?;
            Ok(Again::Same)
        }
        journal::ITEMS_UNTAG => {
            let untagged: ItemsUntagged = forward(entry)?;
            let ids: Vec<i64> = untagged.items.iter().map(|one| one.item_id).collect();
            tags::untag_items(conn, untagged.tag_id, &ids)?;
            Ok(Again::Same)
        }
        journal::RETAG => {
            let retagged: Retagged = forward(entry)?;
            vocabulary::redo(conn, &retagged.change, batch_id)?;
            Ok(Again::Journalled)
        }
        journal::ITEM_COPY => {
            let came: ItemCopied = forward(entry)?;
            trash::untrash(conn, came.item_id)?;
            Ok(Again::Same)
        }
        journal::FOLDER_COPY => {
            let made: FolderCopied = forward(entry)?;
            let retired_at = journal::kept(entry)
                .retired_at
                .ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
            folders::undelete(conn, made.folder_id, retired_at)?;
            Ok(Again::Same)
        }
        other => Err(AppError::invalid(format!("{other} cannot be redone"))),
    }
}

/// The journal is JSON that outlives the code that wrote it, so a row that no longer reads is one
/// failed redo, never a crash.
fn forward<T: DeserializeOwned>(entry: &Entry) -> Result<T> {
    serde_json::from_value(entry.forward.clone())
        .map_err(|err| AppError::invalid(format!("journal row {} does not read: {err}", entry.id)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::sources::{self, SourceKind};
    use crate::db::{self, folders as rows};
    use crate::fs::acts::Act;
    use crate::fs::recycle::tests::{Fake, Stand, stand_in_as};
    use crate::fs::undo::{undo_batch, undo_last};
    use crate::fs::{relocate, walk};
    use std::path::{Path, PathBuf};

    /// Trips/Cairo holding pyramid.jpg and sphinx.jpg, and People holding nothing, walked, with
    /// the bin a folder beside them.
    struct Lib {
        dir: PathBuf,
        conn: Connection,
        trips: i64,
        cairo: i64,
        people: i64,
        files: Vec<i64>,
    }

    fn library(name: &str) -> Lib {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target/test-redo")
            .join(name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("library/Trips/Cairo")).unwrap();
        std::fs::create_dir_all(dir.join("library/People")).unwrap();
        std::fs::write(dir.join("library/Trips/Cairo/pyramid.jpg"), "p").unwrap();
        std::fs::write(dir.join("library/Trips/Cairo/sphinx.jpg"), "s").unwrap();
        stand_in_as(Fake::new(Stand::Recycles(dir.join("bin"))));
        let mut conn = db::open(&dir.join("library.db")).unwrap();
        db::migrate(&mut conn).unwrap();
        sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
        walk::reconcile(&conn).unwrap();
        let top = rows::source_root_folder(&conn, 1).unwrap();
        let trips = rows::child_id(&conn, top, "Trips").unwrap().unwrap();
        let cairo = rows::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let people = rows::child_id(&conn, top, "People").unwrap().unwrap();
        let files = db::items::in_folder(&conn, cairo)
            .unwrap()
            .into_iter()
            .map(|item| item.id)
            .collect();
        Lib {
            dir,
            conn,
            trips,
            cairo,
            people,
            files,
        }
    }

    impl Lib {
        fn at(&self, path: &str) -> PathBuf {
            self.dir.join("library").join(path)
        }

        fn folder_of(&self, id: i64) -> Option<i64> {
            db::items::folder_of(&self.conn, id).unwrap()
        }

        fn tag_id(&self, value: &str) -> i64 {
            self.conn
                .query_row(
                    "SELECT id FROM tag WHERE key IS NULL AND value = ?1",
                    [value],
                    |r| r.get(0),
                )
                .unwrap()
        }

        fn tags_on(&self, value: &str) -> i64 {
            self.conn
                .query_row(
                    "SELECT COUNT(*) FROM item_tag it JOIN tag t ON t.id = it.tag_id
                      WHERE t.key IS NULL AND t.value = ?1",
                    [value],
                    |r| r.get(0),
                )
                .unwrap()
        }
    }

    #[test]
    fn a_move_undone_goes_again_on_redo_and_ctrl_z_takes_it_back_once_more() {
        let lib = library("move");
        let batch = journal::new_batch();
        items::move_items(&lib.conn, &lib.files, lib.people, &batch).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert!(lib.at("Trips/Cairo/pyramid.jpg").is_file());

        let named = act_to_redo(&lib.conn, None).unwrap().unwrap();
        assert_eq!(named.batch_id, batch);
        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(
            report.batch.act,
            Act::Move {
                from: Some("Cairo".into()),
                to: "People".into(),
                one: None
            }
        );
        assert_eq!((report.files_back, report.stayed.len()), (2, 0));
        assert!(!report.stopped);
        assert!(lib.at("People/pyramid.jpg").is_file());
        assert!(lib.at("People/sphinx.jpg").is_file());
        assert!(
            lib.files
                .iter()
                .all(|id| lib.folder_of(*id) == Some(lib.people))
        );
        assert_eq!(
            redo_last(&lib.conn).unwrap(),
            None,
            "nothing is left to redo"
        );

        assert_eq!(
            journal::latest_batch(&lib.conn).unwrap(),
            Some(batch.clone())
        );
        let again = undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(again.batch.batch_id, batch);
        assert!(
            lib.files
                .iter()
                .all(|id| lib.folder_of(*id) == Some(lib.cairo))
        );
    }

    #[test]
    fn a_delete_undone_goes_to_the_bin_again_on_redo_and_comes_back_on_undo() {
        let lib = library("delete");
        let batch = journal::new_batch();
        trash::trash_items(&lib.conn, &lib.files, &batch).unwrap();
        undo_batch(&lib.conn, &batch).unwrap();
        assert!(lib.at("Trips/Cairo/sphinx.jpg").is_file());

        let report = redo_batch(&lib.conn, &batch).unwrap();
        assert_eq!(
            report.batch.act,
            Act::Delete {
                from: Some("Cairo".into()),
                one: None
            }
        );
        assert_eq!((report.files_back, report.stayed.len()), (2, 0));
        assert!(!lib.at("Trips/Cairo/pyramid.jpg").exists());
        assert!(
            lib.files
                .iter()
                .all(|id| crate::db::items::is_trashed(&lib.conn, *id).unwrap())
        );

        undo_last(&lib.conn).unwrap().unwrap();
        assert!(lib.at("Trips/Cairo/pyramid.jpg").is_file());
        assert!(lib.at("Trips/Cairo/sphinx.jpg").is_file());
    }

    #[test]
    fn a_folder_deleted_with_its_files_is_deleted_again_on_redo_and_comes_back_whole_on_undo() {
        let lib = library("folder-delete");
        let batch = journal::new_batch();
        folders::delete(&lib.conn, lib.cairo, Some(folders::Contents::Trash), &batch).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert!(lib.at("Trips/Cairo/pyramid.jpg").is_file());

        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(
            report.batch.act,
            Act::DeleteFolder {
                name: "Cairo".into(),
                parent: "Trips".into(),
                into: None
            }
        );
        assert_eq!(
            (report.files_back, report.folders_back, report.stayed.len()),
            (2, 1, 0)
        );
        assert!(!lib.at("Trips/Cairo").exists());
        assert!(!rows::is_live(&lib.conn, lib.cairo).unwrap());

        undo_last(&lib.conn).unwrap().unwrap();
        assert!(lib.at("Trips/Cairo/pyramid.jpg").is_file());
        assert!(lib.at("Trips/Cairo/sphinx.jpg").is_file());
        assert!(rows::is_live(&lib.conn, lib.cairo).unwrap());
    }

    #[test]
    fn a_redo_bound_for_a_drive_with_no_bin_deletes_nothing_and_its_folder_says_what_it_holds() {
        let lib = library("no-bin");
        let batch = journal::new_batch();
        folders::delete(&lib.conn, lib.cairo, Some(folders::Contents::Trash), &batch).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        let mut bin = Fake::new(Stand::Recycles(lib.dir.join("bin")));
        bin.binless = vec![(lib.at("Trips"), "USB Drive (E:)".into())];
        stand_in_as(bin);

        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(report.files_back, 0);
        let no_bin = Reason::NoBin {
            drive: "USB Drive (E:)".into(),
        };
        let holds = Reason::Holds {
            name: "pyramid.jpg".into(),
            more: 1,
        };
        let reasons: Vec<&Reason> = report.stayed.iter().map(|one| &one.reason).collect();
        assert_eq!(reasons, [&no_bin, &no_bin, &holds]);
        assert!(
            lib.at("Trips/Cairo/pyramid.jpg").is_file(),
            "nothing went for good"
        );
        assert!(lib.at("Trips/Cairo/sphinx.jpg").is_file());
        assert!(rows::is_live(&lib.conn, lib.cairo).unwrap());
    }

    #[test]
    fn a_file_that_cannot_go_again_stays_says_why_and_is_still_the_redo() {
        let lib = library("blocked");
        let batch = journal::new_batch();
        items::move_items(&lib.conn, &lib.files, lib.people, &batch).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        std::fs::write(lib.at("People/sphinx.jpg"), "a new one").unwrap();

        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(report.files_back, 1);
        assert_eq!(report.stayed.len(), 1);
        assert_eq!(
            report.stayed[0].reason,
            Reason::NameTaken {
                place: "People".into(),
                name: "sphinx.jpg".into(),
                folder: false
            }
        );
        assert!(lib.at("Trips/Cairo/sphinx.jpg").is_file());

        std::fs::remove_file(lib.at("People/sphinx.jpg")).unwrap();
        let retry = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!((retry.batch.files, retry.files_back), (1, 1));
        assert!(lib.at("People/sphinx.jpg").is_file());
        assert_eq!(redo_last(&lib.conn).unwrap(), None);
    }

    #[test]
    fn a_tag_given_and_one_taken_off_come_again_on_redo() {
        let lib = library("tags");
        let given = journal::new_batch();
        tags::add_items_tag(&lib.conn, &lib.files, "dusk", &given).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(lib.tags_on("dusk"), 0);

        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(report.batch.act, Act::AddTag { tag: "dusk".into() });
        assert_eq!(report.files_back, 2);
        assert_eq!(lib.tags_on("dusk"), 2);

        let taken = journal::new_batch();
        tags::remove_items_tag(&lib.conn, &lib.files[..1], lib.tag_id("dusk"), &taken).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(lib.tags_on("dusk"), 2);
        redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(lib.tags_on("dusk"), 1);
        undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(lib.tags_on("dusk"), 2, "the redone act is undone once more");
    }

    #[test]
    fn a_rename_on_the_tags_screen_comes_again_on_redo() {
        let lib = library("retag");
        tags::add_items_tag(&lib.conn, &lib.files, "dusk", &journal::new_batch()).unwrap();
        let renamed = journal::new_batch();
        vocabulary::rename_tag(&lib.conn, lib.tag_id("dusk"), "dawn", &renamed).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(lib.tags_on("dusk"), 2);

        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(report.batch.batch_id, renamed);
        assert_eq!((lib.tags_on("dusk"), lib.tags_on("dawn")), (0, 2));
        assert_eq!(journal::latest_batch(&lib.conn).unwrap(), Some(renamed));
        undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(lib.tags_on("dusk"), 2);
    }

    #[test]
    fn a_folder_made_and_undone_is_made_again_under_its_name() {
        let lib = library("create");
        let batch = journal::new_batch();
        folders::create(&lib.conn, lib.trips, "Lisbon", &batch).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert!(!lib.at("Trips/Lisbon").exists());

        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(
            report.batch.act,
            Act::CreateFolder {
                name: "Lisbon".into(),
                parent: "Trips".into()
            }
        );
        assert!(lib.at("Trips/Lisbon").is_dir());
        assert!(
            rows::child_id(&lib.conn, lib.trips, "Lisbon")
                .unwrap()
                .is_some()
        );

        let again = undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(again.batch.act, report.batch.act);
        assert!(!lib.at("Trips/Lisbon").exists());
    }

    #[test]
    fn redo_goes_back_through_what_was_undone_the_last_undone_first() {
        let lib = library("order");
        let moved = journal::new_batch();
        items::move_items(&lib.conn, &lib.files, lib.people, &moved).unwrap();
        let renamed = journal::new_batch();
        folders::rename(&lib.conn, lib.cairo, "Giza", &renamed).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        undo_last(&lib.conn).unwrap().unwrap();

        let first = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(first.batch.batch_id, moved);
        let second = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(second.batch.batch_id, renamed);
        assert!(lib.at("Trips/Giza").is_dir());
        assert!(lib.at("People/pyramid.jpg").is_file());
        assert_eq!(journal::latest_batch(&lib.conn).unwrap(), Some(renamed));
    }

    #[test]
    fn a_file_deleted_for_good_drops_the_redo() {
        let lib = library("for-good");
        items::move_items(&lib.conn, &lib.files, lib.people, &journal::new_batch()).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        let mut bin = Fake::new(Stand::Recycles(lib.dir.join("bin")));
        bin.binless = vec![(lib.at("Trips"), "USB Drive (E:)".into())];
        stand_in_as(bin);

        let gone = crate::fs::binless::delete_items(&lib.conn, &lib.files[..1], &[]).unwrap();
        assert_eq!(gone.deleted, 1);
        assert_eq!(act_to_redo(&lib.conn, None).unwrap(), None);
        assert!(lib.at("Trips/Cairo/sphinx.jpg").is_file());
    }

    #[test]
    fn a_tag_journalled_partway_through_a_redo_stops_it_and_what_went_is_undone() {
        let lib = library("tagged-meanwhile");
        std::fs::write(lib.at("Trips/Cairo/temple.jpg"), "t").unwrap();
        walk::reconcile(&lib.conn).unwrap();
        let files: Vec<i64> = db::items::in_folder(&lib.conn, lib.cairo)
            .unwrap()
            .into_iter()
            .map(|item| item.id)
            .collect();
        let moved = journal::new_batch();
        items::move_items(&lib.conn, &files, lib.people, &moved).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        let (path, first) = (lib.dir.join("library.db"), files[0]);
        let rows = std::rc::Rc::new(std::cell::Cell::new(0));
        let seen = std::rc::Rc::clone(&rows);
        just_before_each_row(move || {
            seen.set(seen.get() + 1);
            if seen.get() == 2 {
                let other = db::open(&path).unwrap();
                tags::add_items_tag(&other, &[first], "dusk", &journal::new_batch()).unwrap();
            }
        });

        let report = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!((report.files_back, report.batch.files), (2, 3));
        assert!(report.stopped && report.stayed.is_empty());
        assert_eq!(rows.get(), 2, "the redo stops once the tag drops it");
        assert!(!can_redo(&lib.conn, &moved).unwrap());
        let homes: Vec<Option<i64>> = files.iter().map(|id| lib.folder_of(*id)).collect();
        assert_eq!(homes, [Some(lib.people), Some(lib.people), Some(lib.cairo)]);
        assert_eq!(redo_last(&lib.conn).unwrap(), None);

        let undone = undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(undone.batch.batch_id, moved);
        assert_eq!(undone.files_back, 2);
        assert!(files.iter().all(|id| lib.folder_of(*id) == Some(lib.cairo)));
        assert_eq!(lib.tags_on("dusk"), 1);
    }

    #[test]
    fn emptying_the_trash_drops_the_redo() {
        let lib = library("emptied");
        trash::trash_items(&lib.conn, &lib.files[..1], &journal::new_batch()).unwrap();
        items::rename(&lib.conn, lib.files[1], "giza.jpg", &journal::new_batch()).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert!(act_to_redo(&lib.conn, None).unwrap().is_some());

        let asked = crate::fs::empty::to_empty(&lib.conn).unwrap();
        let emptied =
            crate::fs::empty::empty(&lib.conn, &asked.files, 0, &crate::fs::relocate::Unwatched)
                .unwrap();
        assert_eq!(emptied.deleted, 1);
        assert_eq!(act_to_redo(&lib.conn, None).unwrap(), None);
        assert_eq!(redo_last(&lib.conn).unwrap(), None);
        assert!(!lib.at("Trips/Cairo/giza.jpg").exists());
    }

    #[test]
    fn a_new_act_drops_the_redo_and_so_does_a_restore_of_the_index() {
        let lib = library("dropped");
        let moved = journal::new_batch();
        items::move_items(&lib.conn, &lib.files, lib.people, &moved).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        assert!(can_redo(&lib.conn, &moved).unwrap());
        folders::create(&lib.conn, lib.trips, "Lisbon", &journal::new_batch()).unwrap();
        assert!(!can_redo(&lib.conn, &moved).unwrap());
        assert_eq!(act_to_redo(&lib.conn, None).unwrap(), None);
        assert_eq!(redo_last(&lib.conn).unwrap(), None);
        assert!(lib.at("Trips/Cairo/pyramid.jpg").is_file());

        undo_last(&lib.conn).unwrap().unwrap();
        assert!(act_to_redo(&lib.conn, None).unwrap().is_some());
        journal::set_floor(&lib.conn).unwrap();
        assert_eq!(redo_last(&lib.conn).unwrap(), None);
    }

    impl crate::fs::paste::Control for Unwatched {
        fn landed(&self, _conn: &Connection, _item_id: i64, _kind: &str) -> Result<()> {
            Ok(())
        }
    }

    /// Algarve copied into People from outside the library: beach.jpg, and Faro holding boat.jpg.
    fn algarve_copied(lib: &Lib) {
        let from = lib.dir.join("Downloads/Algarve");
        std::fs::create_dir_all(from.join("Faro")).unwrap();
        std::fs::write(from.join("beach.jpg"), "b").unwrap();
        std::fs::write(from.join("Faro/boat.jpg"), "f").unwrap();
        let batch = journal::new_batch();
        let brought = crate::fs::paste::run(&lib.conn, &batch, lib.people, &[from], &Unwatched);
        assert_eq!(brought.unwrap().refused, []);
    }

    #[cfg(windows)]
    #[test]
    fn a_copy_s_file_a_redo_left_goes_again_after_the_folders_it_goes_in() {
        let lib = library("copy-stopped");
        algarve_copied(&lib);
        undo_last(&lib.conn).unwrap().unwrap();
        assert!(!lib.at("People/Algarve").exists());

        let boat: i64 = lib
            .conn
            .query_row(
                "SELECT id FROM item WHERE disk_name = 'boat.jpg'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let (binned, _) = db::items::binned(&lib.conn, boat).unwrap().unwrap();
        let open = crate::testing::open_alone(Path::new(&binned));
        let stopped = redo_last(&lib.conn).unwrap().unwrap();
        drop(open);
        assert_eq!((stopped.files_back, stopped.folders_back), (1, 2));
        assert_eq!(stopped.stayed[0].reason, Reason::InUse);
        assert_eq!(undo_last(&lib.conn).unwrap().unwrap().stayed, []);
        assert!(!lib.at("People/Algarve").exists());

        let whole = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(whole.stayed, []);
        assert!(lib.at("People/Algarve/beach.jpg").is_file());
        assert!(lib.at("People/Algarve/Faro/boat.jpg").is_file());
        assert_eq!(undo_last(&lib.conn).unwrap().unwrap().stayed, []);
        assert!(!lib.at("People/Algarve").exists());
    }

    /// Cairo's files moved to People and the move undone: the act, as the redo holds it.
    fn moved_and_undone(lib: &Lib) -> Batch {
        let batch = journal::new_batch();
        items::move_items(&lib.conn, &lib.files, lib.people, &batch).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        acts::describe_undone(&lib.conn, &batch).unwrap()
    }

    fn homes(lib: &Lib) -> Vec<Option<i64>> {
        lib.files.iter().map(|id| lib.folder_of(*id)).collect()
    }

    #[test]
    fn a_redo_of_a_move_on_one_drive_is_done_at_once() {
        let lib = library("one-drive");
        let described = moved_and_undone(&lib);
        let done = redo_batch_or_queue(&lib.conn, &described.batch_id, |_, _| {
            panic!("nothing is queued")
        });
        assert!(matches!(done, Ok(Undoing::Done { .. })), "{done:?}");
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.people)]);
    }

    #[cfg(windows)]
    #[test]
    fn a_redo_that_moves_files_to_another_drive_again_is_queued_with_what_the_redo_holds() {
        let lib = library("queued");
        std::fs::create_dir_all(lib.dir.join("phone")).unwrap();
        let phone = sources::add(
            &lib.conn,
            &lib.dir.join("phone"),
            "Phone",
            SourceKind::Library,
        )
        .unwrap();
        walk::reconcile(&lib.conn).unwrap();
        let phone_top = rows::source_root_folder(&lib.conn, phone.id).unwrap();
        let batch = journal::new_batch();
        items::move_items(&lib.conn, &lib.files, phone_top, &batch).unwrap();
        undo_last(&lib.conn).unwrap().unwrap();
        lib.conn
            .execute(
                "UPDATE source SET root = 'Z:\\Phone' WHERE id = ?1",
                [phone.id],
            )
            .unwrap();

        let asked = std::cell::RefCell::new(None);
        let started = redo_last_or_queue(&lib.conn, |described, into| {
            *asked.borrow_mut() = Some((described, into));
            Ok(7)
        });
        assert_eq!(
            started.unwrap(),
            Some(Undoing::Started {
                job_id: 7,
                item_ids: lib.files.clone()
            })
        );
        let (described, into) = asked.take().unwrap();
        assert_eq!(
            (described.batch_id.as_str(), described.files),
            (batch.as_str(), 2)
        );
        assert_eq!(into, phone_top);
        assert_eq!(
            homes(&lib),
            [Some(lib.cairo), Some(lib.cairo)],
            "nothing went yet"
        );
        assert!(can_redo(&lib.conn, &batch).unwrap());
    }

    #[test]
    fn a_redo_on_the_queue_takes_the_turn_per_file_and_says_how_far_it_has_got() {
        let lib = library("watched");
        let described = moved_and_undone(&lib);
        let turns = std::rc::Rc::new(std::cell::Cell::new(0));
        let counted = std::rc::Rc::clone(&turns);
        crate::fs::just_after_queueing(move || counted.set(counted.get() + 1));
        let heard = std::cell::RefCell::new(Vec::new());
        let control = relocate::Hearing(|done, whole| heard.borrow_mut().push((done, whole)));

        let outcome = redo_watched(&lib.conn, &described, &mut Carried::default(), &control);
        crate::fs::just_after_queueing(|| {});
        assert_eq!((outcome.halted, outcome.stopped), (None, None));
        let report = &outcome.report;
        assert_eq!(
            (report.files_back, report.stayed.len(), report.stopped),
            (2, 0, false)
        );
        assert_eq!(heard.take(), [(0, 2), (1, 2), (2, 2)]);
        assert_eq!(turns.get(), 2, "one turn of the disk a file");
        assert!(lib.at("People/pyramid.jpg").is_file());
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.people)]);
        assert_eq!(redo_last(&lib.conn).unwrap(), None);

        let again = undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(
            (again.batch.batch_id, again.files_back),
            (described.batch_id, 2)
        );
    }

    #[test]
    fn a_cancelled_redo_leaves_each_file_gone_again_or_back_and_the_rest_still_the_redo() {
        let lib = library("cancelled");
        let described = moved_and_undone(&lib);
        let control = relocate::HaltAfter::new(1, Halt::Cancel);

        let outcome = redo_watched(&lib.conn, &described, &mut Carried::default(), &control);
        assert_eq!(outcome.halted, Some(Halt::Cancel));
        assert_eq!(
            (outcome.report.files_back, outcome.report.batch.files),
            (1, 2)
        );
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.cairo)]);
        assert_eq!(act_to_redo(&lib.conn, None).unwrap().unwrap().files, 1);

        let rest = redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(rest.files_back, 1);
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.people)]);
        let back = undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!(back.files_back, 2, "one undo takes back the whole act");
    }

    #[test]
    fn a_redo_the_app_closing_stopped_goes_on_after_a_restart_and_counts_both_runs() {
        let lib = library("resumed");
        let described = moved_and_undone(&lib);
        let mut carried = Carried::default();
        let first = redo_watched(
            &lib.conn,
            &described,
            &mut carried,
            &relocate::HaltAfter::new(1, Halt::Stop),
        );
        assert_eq!(first.halted, Some(Halt::Stop));
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.cairo)]);

        let conn = db::open(&lib.dir.join("library.db")).unwrap();
        let carried: Carried =
            serde_json::from_str(&serde_json::to_string(&carried).unwrap()).unwrap();
        let heard = std::cell::RefCell::new(Vec::new());
        let control = relocate::Hearing(|done, whole| heard.borrow_mut().push((done, whole)));
        let second = redo_watched(&conn, &described, &mut { carried }, &control);
        assert_eq!(second.halted, None);
        assert_eq!(second.report.files_back, 2, "both runs, against the act");
        assert_eq!(heard.take(), [(1, 2), (2, 2)]);
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.people)]);
    }

    #[test]
    fn a_redo_a_crash_cut_short_counts_what_the_killed_run_moved() {
        let lib = library("crashed");
        let described = moved_and_undone(&lib);
        let asked = Carried::asked(&lib.conn, &described.batch_id).unwrap();
        let first = redo_watched(
            &lib.conn,
            &described,
            &mut asked.clone(),
            &relocate::HaltAfter::new(1, Halt::Stop),
        );
        assert_eq!(first.halted, Some(Halt::Stop));

        let conn = db::open(&lib.dir.join("library.db")).unwrap();
        let second = redo_watched(&conn, &described, &mut { asked }, &Unwatched);
        assert_eq!(second.halted, None);
        assert_eq!(second.report.files_back, 2, "the killed run's file counts");
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.people)]);
    }

    #[test]
    fn a_redo_of_an_act_an_undo_took_back_part_of_counts_only_what_went_again() {
        let lib = library("part-undone");
        let batch = journal::new_batch();
        items::move_items(&lib.conn, &lib.files, lib.people, &batch).unwrap();
        std::fs::write(lib.at("Trips/Cairo/sphinx.jpg"), "a new one").unwrap();
        let undone = undo_last(&lib.conn).unwrap().unwrap();
        assert_eq!((undone.files_back, undone.stayed.len()), (1, 1));
        let described = acts::describe_undone(&lib.conn, &batch).unwrap();
        assert_eq!(described.files, 1);

        let mut carried = Carried::asked(&lib.conn, &batch).unwrap();
        let outcome = redo_watched(&lib.conn, &described, &mut carried, &Unwatched);
        assert_eq!(
            outcome.report.files_back, 1,
            "the file the undo left is not counted"
        );
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.people)]);
    }

    #[test]
    fn a_redo_on_the_queue_a_newer_act_overtook_stops_and_says_so() {
        let lib = library("overtaken");
        let described = moved_and_undone(&lib);
        let tagged = lib.files[0];
        let control = relocate::Hearing(|done, _| {
            if done == 1 {
                tags::add_items_tag(&lib.conn, &[tagged], "dusk", &journal::new_batch()).unwrap();
            }
        });

        let outcome = redo_watched(&lib.conn, &described, &mut Carried::default(), &control);
        assert_eq!((outcome.halted, outcome.stopped), (None, None));
        assert!(outcome.report.stopped);
        assert_eq!(outcome.report.files_back, 1);
        assert_eq!(homes(&lib), [Some(lib.people), Some(lib.cairo)]);
    }

    #[test]
    fn a_redo_on_the_queue_whose_redo_a_newer_act_dropped_before_it_began_moves_nothing() {
        let lib = library("dropped-waiting");
        let described = moved_and_undone(&lib);
        tags::add_items_tag(&lib.conn, &lib.files, "dusk", &journal::new_batch()).unwrap();

        let outcome = redo_watched(&lib.conn, &described, &mut Carried::default(), &Unwatched);
        assert!(outcome.report.stopped);
        assert_eq!(outcome.report.files_back, 0);
        assert_eq!(homes(&lib), [Some(lib.cairo), Some(lib.cairo)]);
    }

    #[test]
    fn clearing_a_redo_s_parts_clears_each_file_s_still_to_go_and_no_other() {
        let lib = library("parts");
        let described = moved_and_undone(&lib);
        let part = |name: &str| lib.at("People").join(format!(".{name}.filmstrip-part"));
        for name in ["pyramid.jpg", "sphinx.jpg", "tram.jpg"] {
            std::fs::write(part(name), "half").unwrap();
        }

        clear_parts(&lib.conn, &described.batch_id).unwrap();
        assert!(!part("pyramid.jpg").exists());
        assert!(!part("sphinx.jpg").exists());
        assert!(part("tram.jpg").is_file(), "not one of the act's");
    }
}
