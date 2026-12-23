//! Files on a drive with no Recycle Bin, a USB stick, an SD card or a network share: told apart
//! before Delete sends anything, and deleted outright only once asked. Nothing here is journalled.
//! DECISIONS.md "A drive with no Recycle Bin".

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::items::{self, ItemFile, Known, Standing};
use crate::db::journal;
use crate::error::{AppError, Reason, Result};
use crate::fs::directories::{self, Drives, Homes};
use crate::fs::paste::Halt;
use crate::fs::paths::Place;
use crate::fs::recycle::{self, Bin, Shell};
use crate::fs::stayed::{self, Stayed};
use crate::fs::{paths, relocate, walk};

/// A drive with no Recycle Bin, as Explorer names it, and the files asked about on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BinlessDrive {
    pub drive: String,
    /// What tells it from another drive put in at its letter while the question is up.
    pub on: Drives,
    pub files: Vec<BinlessFile>,
}

/// A drive a permanent delete was asked about, as its question named it and as it was then.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AskedDrive {
    pub drive: String,
    pub on: Drives,
}

impl AskedDrive {
    /// Every one of them, as one.
    pub fn all(asked: &[AskedDrive]) -> Drives {
        asked
            .iter()
            .fold(Drives::default(), |all, one| all.and(&one.on))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BinlessFile {
    pub id: i64,
    pub name: String,
    pub bytes: i64,
}

/// Which of these live files are on a drive with no Recycle Bin, under each drive in the order
/// they first come; the rest are left out, to be sent as ever.
pub fn among(conn: &Connection, item_ids: &[i64]) -> Result<Vec<BinlessDrive>> {
    let mut held = Vec::new();
    for &item_id in item_ids {
        if items::is_live(conn, item_id)?
            && let Some(file) = items::file_of(conn, item_id)?
        {
            held.push((item_id, file));
        }
    }
    among_read(conn, held)
}

/// `among` for files the index has already been read for.
pub fn among_read(conn: &Connection, held: Vec<(i64, ItemFile)>) -> Result<Vec<BinlessDrive>> {
    let mut drives: Vec<BinlessDrive> = Vec::new();
    let mut folders: HashMap<i64, Option<String>> = HashMap::new();
    let mut on: HashMap<String, Drives> = HashMap::new();
    for (item_id, file) in held {
        let drive = match folders.get(&file.folder_id) {
            Some(drive) => drive.clone(),
            None => {
                let place = paths::place(conn, file.folder_id)?;
                let drive = Shell.binless(&place.dir);
                if let Some(drive) = &drive {
                    on.entry(drive.clone()).or_default().add(&place);
                }
                folders.insert(file.folder_id, drive.clone());
                drive
            }
        };
        let Some(drive) = drive else {
            continue;
        };
        let one = BinlessFile {
            id: item_id,
            name: file.disk_name,
            bytes: items::size_of(conn, item_id)?.unwrap_or_default(),
        };
        match drives.iter_mut().find(|held| held.drive == drive) {
            Some(held) => held.files.push(one),
            None => drives.push(BinlessDrive {
                drive,
                on: Drives::default(),
                files: vec![one],
            }),
        }
    }
    for held in &mut drives {
        held.on = on.remove(&held.drive).unwrap_or_default();
    }
    Ok(drives)
}

/// What permanently deleting files did: how many went, and each one that stayed, with why.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GoneReport {
    pub deleted: u32,
    pub refused: Vec<Stayed>,
}

/// Deletes each file outright from its drive with no Recycle Bin, once asked and while it is on one
/// of the drives asked about; nothing is journalled, so nothing can bring them back.
pub fn delete_items(
    conn: &Connection,
    item_ids: &[i64],
    asked: &[AskedDrive],
) -> Result<GoneReport> {
    let _turn = super::turn();
    let on = AskedDrive::all(asked).or(Drives::of(conn, item_ids)?);
    let mut report = GoneReport::default();
    for &item_id in item_ids {
        match delete_unjournalled(conn, item_id, None, &on) {
            Ok(()) => report.deleted += 1,
            Err(err) => report.refused.push(stayed::file(conn, item_id, &err)?),
        }
    }
    Ok(report)
}

/// How far deleting files outright on the queue got: what this run did, how many of the files
/// every run has gone over, and what stopped it before the end: its control, or why it could not
/// go on.
#[derive(Debug, Default)]
pub struct GoneOutcome {
    pub report: GoneReport,
    /// Files no longer in the library when their turn came, so this run deleted nothing for them.
    pub gone: u32,
    pub tried: u32,
    pub halted: Option<Halt>,
    pub stopped: Option<Reason>,
}

/// Deletes files outright one to a turn of the disk from the first `tried` has not gone over, until
/// `control` or an unreadable index stops it. Only the file `known` has under an id, `on` a drive
/// asked about, goes, and with `homes`, after a restart, only while it is as and where it was.
pub fn delete_watched(
    conn: &Connection,
    item_ids: &[i64],
    known: &HashMap<i64, Known>,
    on: &Drives,
    homes: Option<&Homes>,
    tried: u32,
    control: &impl relocate::Control,
) -> GoneOutcome {
    let whole = u32::try_from(item_ids.len()).unwrap_or(u32::MAX);
    let mut outcome = GoneOutcome {
        tried: tried.min(whole),
        ..GoneOutcome::default()
    };
    control.progress(outcome.tried, whole);
    for &item_id in &item_ids[outcome.tried as usize..] {
        if let Some(halt) = control.halt() {
            outcome.halted = Some(halt);
            break;
        }
        let _turn = super::turn();
        let asked = known.get(&item_id);
        match items::standing(conn, item_id, asked.map(|known| known.uuid.as_str())) {
            Ok(Standing::Live(_)) => match delete_unless_gone(conn, item_id, asked, on, homes) {
                Ok(Went::Deleted) => outcome.report.deleted += 1,
                Ok(Went::Gone) => outcome.gone += 1,
                Err(err) => match stayed::file(conn, item_id, &err) {
                    Ok(row) => outcome.report.refused.push(row),
                    Err(unread) => eprintln!("binless: item {item_id} stays: {err}; {unread}"),
                },
            },
            Ok(Standing::Gone) => outcome.gone += 1,
            Ok(Standing::Trashed) => {}
            Err(err) => {
                outcome.stopped = Some(Reason::of(&err));
                break;
            }
        }
        outcome.tried += 1;
        control.progress(outcome.tried, whole);
    }
    outcome
}

/// What came of a live file's turn, when it did not stay.
enum Went {
    Deleted,
    Gone,
}

/// Deletes a live file outright, but with `homes` one no longer as and where it was `asked` about.
/// One already gone from disk, as a crash between deleting a file and retiring its row leaves it,
/// only has its row retired.
fn delete_unless_gone(
    conn: &Connection,
    item_id: i64,
    asked: Option<&Known>,
    on: &Drives,
    homes: Option<&Homes>,
) -> Result<Went> {
    let went = match homes {
        Some(homes) => {
            directories::refuse_elsewhere(conn, item_id, on, |dir| homes.had(item_id, dir))
                .and_then(|()| delete_unjournalled(conn, item_id, asked, on))
        }
        None => delete_unjournalled(conn, item_id, None, on),
    };
    let Err(err) = went else {
        return Ok(Went::Deleted);
    };
    let Ok(Some(from)) = gone_from(conn, item_id, on) else {
        return Err(err);
    };
    retire_deleted(conn, item_id, &from);
    Ok(Went::Gone)
}

/// Where a live file was, when it is no longer there and its source's folder is, as a walk judges
/// it: with its drive away, or not one asked about, nothing says it has gone.
pub(super) fn gone_from(conn: &Connection, item_id: i64, on: &Drives) -> Result<Option<PathBuf>> {
    let (Some(file), Some(root)) = (
        items::file_of(conn, item_id)?,
        items::live_root(conn, item_id)?,
    ) else {
        return Ok(None);
    };
    let place = paths::place(conn, file.folder_id)?;
    let from = place.dir.join(&file.disk_name);
    let missing = std::fs::symlink_metadata(&from)
        .is_err_and(|err| err.kind() == std::io::ErrorKind::NotFound);
    let gone = missing && Path::new(&root).is_dir() && on.refuse_other(&place).is_ok();
    Ok(gone.then_some(from))
}

/// Whether a live file is on a drive with no Recycle Bin.
pub(super) fn is_binless(conn: &Connection, item_id: i64) -> Result<bool> {
    let file =
        items::file_of(conn, item_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    let from = paths::item_path(conn, file.folder_id, &file.disk_name)?;
    Ok(Shell.binless(&from).is_some())
}

/// Whether a folder is on a drive with no Recycle Bin.
pub(super) fn is_binless_folder(conn: &Connection, folder_id: i64) -> Result<bool> {
    Ok(Shell
        .binless(&paths::folder_dir(conn, folder_id)?)
        .is_some())
}

/// Deletes one file outright and retires its row, as a walk retires a file it finds gone. Only a
/// file on a drive with no Recycle Bin ever is; one open in another app or read-only stays whole, and
/// so does one no longer as it was `asked` about, or not `on` a drive asked about.
pub(super) fn delete_unjournalled(
    conn: &Connection,
    item_id: i64,
    asked: Option<&Known>,
    on: &Drives,
) -> Result<()> {
    if !items::is_live(conn, item_id)? {
        return Err(AppError::refused(Reason::NotIndexed));
    }
    let file =
        items::file_of(conn, item_id)?.ok_or_else(|| AppError::refused(Reason::NotIndexed))?;
    let place = paths::place(conn, file.folder_id)?;
    let from = place.dir.join(&file.disk_name);
    if let Err(err) = delete_at(conn, &place, &from, file.disk_name, asked, on) {
        on.refuse_other(&place)?;
        return Err(err);
    }
    retire_deleted(conn, item_id, &from);
    Ok(())
}

/// Deletes the file at `from`, called `name` in `place`, unless it is one to keep.
fn delete_at(
    conn: &Connection,
    place: &Place,
    from: &Path,
    name: String,
    asked: Option<&Known>,
    on: &Drives,
) -> Result<()> {
    let meta = match std::fs::symlink_metadata(from) {
        Ok(meta) if meta.is_file() => meta,
        _ => return Err(AppError::refused(Reason::NotOnDisk { name })),
    };
    if asked.is_some_and(|asked| !walk::reads_as(&meta, asked)) {
        return Err(AppError::refused(Reason::Changed));
    }
    if Shell.binless(from).is_none() {
        return Err(AppError::invalid(format!(
            "{name} is on a drive with a Recycle Bin, so it is never deleted outright"
        )));
    }
    if meta.permissions().readonly() {
        return Err(AppError::refused(Reason::PermissionDenied));
    }
    let mut dropped = Ok(());
    let went = recycle::delete_on(from, |serial| {
        on.have(place, from, serial) && {
            dropped = journal::drop_redo(conn);
            dropped.is_ok()
        }
    });
    dropped?;
    if went? {
        return Ok(());
    }
    Err(AppError::refused(Reason::OtherDrive))
}

/// Retires the row of a file gone from `from`. It is gone whatever the index says, so a row that
/// cannot be retired stays live for the next walk to retire.
pub(super) fn retire_deleted(conn: &Connection, item_id: i64, from: &Path) {
    if let Err(err) = items::retire(conn, item_id) {
        eprintln!(
            "binless: {} is gone, its row not yet: {err}",
            from.display()
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::sources::{self, SourceKind};
    use crate::db::{self, folders, journal};
    use crate::fs::recycle::tests::{Fake, Stand, stand_in_as};
    use crate::fs::{settles_to, trash, undo, walk};
    #[cfg(windows)]
    use crate::testing::open_alone;
    use std::rc::Rc;

    /// Trips/Cairo holding pyramid.jpg and sphinx.jpg on a drive with a Recycle Bin, and Stick/Lisbon
    /// holding tram.jpg and fado.mov on one without, walked into a real file.
    fn library(name: &str) -> (Connection, PathBuf, Rc<Fake>) {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target/test-binless")
            .join(name);
        let _ = std::fs::remove_dir_all(&dir);
        let root = dir.join("library");
        std::fs::create_dir_all(root.join("Trips/Cairo")).unwrap();
        std::fs::create_dir_all(root.join("Stick/Lisbon")).unwrap();
        std::fs::write(root.join("Trips/Cairo/pyramid.jpg"), "p").unwrap();
        std::fs::write(root.join("Trips/Cairo/sphinx.jpg"), "s").unwrap();
        std::fs::write(root.join("Stick/Lisbon/tram.jpg"), "tram").unwrap();
        std::fs::write(root.join("Stick/Lisbon/fado.mov"), "fado!").unwrap();
        let mut conn = db::open(&dir.join("library.db")).unwrap();
        db::migrate(&mut conn).unwrap();
        sources::add(&conn, &root, "Library", SourceKind::Library).unwrap();
        walk::reconcile(&conn).unwrap();
        let mut bin = Fake::new(Stand::Recycles(dir.join("bin")));
        bin.binless = vec![(root.join("Stick"), "USB Drive (E:)".into())];
        (conn, root, stand_in_as(bin))
    }

    fn id_of(conn: &Connection, path: &[&str], name: &str) -> i64 {
        let mut folder = folders::source_root_folder(conn, 1).unwrap();
        for part in path {
            folder = folders::child_id(conn, folder, part).unwrap().unwrap();
        }
        items::existing_by_disk_name(conn, folder, name)
            .unwrap()
            .unwrap()
            .id
    }

    #[test]
    fn a_file_on_a_drive_with_no_bin_is_told_apart_from_one_the_bin_merely_refuses() {
        let (conn, root, bin) = library("told-apart");
        let pyramid = id_of(&conn, &["Trips", "Cairo"], "pyramid.jpg");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");

        assert_eq!(
            among(&conn, &[pyramid, tram, fado]).unwrap(),
            [BinlessDrive {
                drive: "USB Drive (E:)".into(),
                on: Drives::of(&conn, &[tram]).unwrap(),
                files: vec![
                    BinlessFile {
                        id: tram,
                        name: "tram.jpg".into(),
                        bytes: 4,
                    },
                    BinlessFile {
                        id: fado,
                        name: "fado.mov".into(),
                        bytes: 5,
                    },
                ],
            }]
        );
        assert!(among(&conn, &[pyramid]).unwrap().is_empty());
        let top = folders::source_root_folder(&conn, 1).unwrap();
        let trips = folders::child_id(&conn, top, "Trips").unwrap().unwrap();
        let under = |folder| among_read(&conn, items::files_under(&conn, folder).unwrap()).unwrap();
        assert!(under(trips).is_empty());
        let under_top: Vec<i64> = under(top)[0].files.iter().map(|file| file.id).collect();
        assert_eq!(under_top.len(), 2);
        assert!(under_top.contains(&tram) && under_top.contains(&fado));

        // Sent anyway, it is refused for its drive and never handed to the shell.
        let report = trash::trash_items(&conn, &[pyramid, tram], &journal::new_batch()).unwrap();
        assert_eq!(report.trashed, 1);
        assert_eq!(report.refused.len(), 1);
        assert_eq!(
            (report.refused[0].id, &report.refused[0].reason),
            (
                tram,
                &Reason::NoBin {
                    drive: "USB Drive (E:)".into()
                }
            )
        );
        assert_eq!(
            bin.asked.borrow().as_slice(),
            [root.join("Trips/Cairo/pyramid.jpg")]
        );
        settles_to(&root.join("Stick/Lisbon"), &["fado.mov", "tram.jpg"]);
        assert!(items::is_live(&conn, tram).unwrap());
    }

    #[test]
    fn deleted_for_good_a_file_goes_outright_with_nothing_to_undo() {
        let (conn, root, bin) = library("for-good");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");

        let report = delete_items(&conn, &[tram, fado], &[]).unwrap();

        assert_eq!(
            report,
            GoneReport {
                deleted: 2,
                refused: vec![]
            }
        );
        settles_to(&root.join("Stick/Lisbon"), &[]);
        assert!(bin.asked.borrow().is_empty());
        assert!(!items::is_live(&conn, tram).unwrap());
        assert!(!items::is_trashed(&conn, tram).unwrap());
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
        assert!(trash::listing(&conn).unwrap().is_empty());
    }

    #[test]
    fn deleting_on_the_queue_counts_one_gone_from_the_index_and_leaves_a_new_file_at_its_name() {
        let (conn, root, _) = library("watched");
        let pyramid = id_of(&conn, &["Trips", "Cairo"], "pyramid.jpg");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");
        std::fs::remove_file(root.join("Stick/Lisbon/fado.mov")).unwrap();
        walk::reconcile(&conn).unwrap();
        std::fs::write(root.join("Stick/Lisbon/fado.mov"), "another").unwrap();
        let heard = std::cell::RefCell::new(Vec::new());

        let outcome = delete_watched(
            &conn,
            &[pyramid, fado, tram],
            &HashMap::new(),
            &Drives::default(),
            None,
            1,
            &relocate::Hearing(|done, whole| heard.borrow_mut().push((done, whole))),
        );

        assert_eq!(heard.into_inner(), [(1, 3), (2, 3), (3, 3)]);
        assert_eq!(
            (outcome.tried, outcome.gone, outcome.halted, outcome.stopped),
            (3, 1, None, None)
        );
        assert_eq!(
            outcome.report,
            GoneReport {
                deleted: 1,
                refused: vec![]
            }
        );
        assert!(
            root.join("Trips/Cairo/pyramid.jpg").is_file(),
            "gone over before"
        );
        settles_to(&root.join("Stick/Lisbon"), &["fado.mov"]);
        assert_eq!(
            std::fs::read_to_string(root.join("Stick/Lisbon/fado.mov")).unwrap(),
            "another"
        );
        assert!(!items::is_live(&conn, tram).unwrap());
    }

    #[test]
    fn deleting_on_the_queue_counts_a_file_already_gone_from_disk_and_retires_its_row() {
        let (conn, root, _) = library("watched-gone");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");
        std::fs::remove_file(root.join("Stick/Lisbon/tram.jpg")).unwrap();

        let outcome = delete_watched(
            &conn,
            &[tram, fado],
            &HashMap::new(),
            &Drives::default(),
            None,
            0,
            &relocate::Unwatched,
        );

        assert_eq!((outcome.report.deleted, outcome.gone), (1, 1));
        assert!(outcome.report.refused.is_empty());
        assert!(!items::is_live(&conn, tram).unwrap());
        assert!(!items::is_trashed(&conn, tram).unwrap());
        settles_to(&root.join("Stick/Lisbon"), &[]);
    }

    #[test]
    fn deleting_on_the_queue_from_a_source_that_is_away_keeps_each_file_and_counts_none_gone() {
        let (conn, root, _) = library("watched-away");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");
        let away = root.with_file_name("unplugged");
        std::fs::rename(&root, &away).unwrap();

        let outcome = delete_watched(
            &conn,
            &[tram, fado],
            &HashMap::new(),
            &Drives::default(),
            None,
            0,
            &relocate::Unwatched,
        );

        assert_eq!((outcome.report.deleted, outcome.gone), (0, 0));
        assert_eq!(
            outcome
                .report
                .refused
                .iter()
                .map(|one| one.id)
                .collect::<Vec<_>>(),
            [tram, fado]
        );
        assert!(items::is_live(&conn, tram).unwrap() && items::is_live(&conn, fado).unwrap());
        settles_to(&away.join("Stick/Lisbon"), &["fado.mov", "tram.jpg"]);
    }

    fn asked_about(conn: &Connection, ids: &[i64]) -> HashMap<i64, Known> {
        ids.iter()
            .map(|&id| match items::standing(conn, id, None).unwrap() {
                Standing::Live(known) => (id, known),
                other => panic!("item {id} is {other:?}"),
            })
            .collect()
    }

    #[test]
    fn deleting_on_the_queue_keeps_a_file_changed_since_only_once_a_launch_has_passed() {
        for relaunched in [true, false] {
            let (conn, root, _) = library(&format!("watched-changed-{relaunched}"));
            let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
            let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");
            let known = asked_about(&conn, &[tram, fado]);
            let (homes, on) = Homes::of(&conn, &[tram, fado]).unwrap();
            let lisbon = root.join("Stick/Lisbon");
            let longer_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
            std::fs::File::options()
                .write(true)
                .open(lisbon.join("tram.jpg"))
                .unwrap()
                .set_modified(longer_ago)
                .unwrap();

            let outcome = delete_watched(
                &conn,
                &[tram, fado],
                &known,
                &on,
                relaunched.then_some(&homes),
                0,
                &relocate::Unwatched,
            );

            assert_eq!(outcome.gone, 0);
            assert_eq!(items::is_live(&conn, tram).unwrap(), relaunched);
            if relaunched {
                assert_eq!(outcome.report.deleted, 1);
                assert_eq!(outcome.report.refused.len(), 1);
                let stayed = &outcome.report.refused[0];
                assert_eq!((stayed.id, &stayed.reason), (tram, &Reason::Changed));
                settles_to(&lisbon, &["tram.jpg"]);
            } else {
                assert_eq!(outcome.report.deleted, 2);
                settles_to(&lisbon, &[]);
            }
        }
    }

    #[test]
    fn deleting_on_the_queue_never_takes_a_file_given_the_id_of_one_asked_about() {
        let (conn, root, _) = library("watched-id-again");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let mut known = asked_about(&conn, &[tram]);
        known.get_mut(&tram).unwrap().uuid = "another".into();

        let outcome = delete_watched(
            &conn,
            &[tram],
            &known,
            &Drives::default(),
            None,
            0,
            &relocate::Unwatched,
        );

        assert_eq!((outcome.report.deleted, outcome.gone), (0, 1));
        assert!(outcome.report.refused.is_empty());
        settles_to(&root.join("Stick/Lisbon"), &["fado.mov", "tram.jpg"]);
        assert!(items::is_live(&conn, tram).unwrap());
    }

    #[test]
    fn deleting_on_the_queue_passes_over_a_file_in_the_trash_and_never_counts_it_gone() {
        let (conn, _, _) = library("watched-trashed");
        let pyramid = id_of(&conn, &["Trips", "Cairo"], "pyramid.jpg");
        trash::trash_items(&conn, &[pyramid], &journal::new_batch()).unwrap();

        let outcome = delete_watched(
            &conn,
            &[pyramid],
            &HashMap::new(),
            &Drives::default(),
            None,
            0,
            &relocate::Unwatched,
        );

        assert_eq!(
            (outcome.tried, outcome.report.deleted, outcome.gone),
            (1, 0, 0)
        );
        assert!(outcome.report.refused.is_empty());
        assert!(items::is_trashed(&conn, pyramid).unwrap());
    }

    #[test]
    fn a_file_on_a_drive_with_a_bin_is_never_deleted_outright() {
        let (conn, root, bin) = library("has-a-bin");
        let pyramid = id_of(&conn, &["Trips", "Cairo"], "pyramid.jpg");

        let report = delete_items(&conn, &[pyramid], &[]).unwrap();

        assert_eq!(report.deleted, 0);
        assert_eq!(report.refused[0].id, pyramid);
        assert_eq!(
            std::fs::read_to_string(root.join("Trips/Cairo/pyramid.jpg")).unwrap(),
            "p"
        );
        assert!(bin.asked.borrow().is_empty());
        assert!(items::is_live(&conn, pyramid).unwrap());
    }

    #[test]
    fn a_read_only_file_would_not_go_and_stays_whole_while_the_rest_go() {
        let (conn, root, _) = library("read-only");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");
        let kept = root.join("Stick/Lisbon/tram.jpg");
        let mut permissions = std::fs::metadata(&kept).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&kept, permissions).unwrap();

        let report = delete_items(&conn, &[tram, fado], &[]).unwrap();

        assert_eq!(report.deleted, 1);
        assert_eq!(report.refused.len(), 1);
        assert_eq!(
            (report.refused[0].id, &report.refused[0].reason),
            (tram, &Reason::PermissionDenied)
        );
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), "tram");
        assert!(items::is_live(&conn, tram).unwrap());
        assert!(!items::is_live(&conn, fado).unwrap());
        settles_to(&root.join("Stick/Lisbon"), &["tram.jpg"]);

        let mut permissions = std::fs::metadata(&kept).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        permissions.set_readonly(false);
        std::fs::set_permissions(&kept, permissions).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_file_open_in_another_app_would_not_go_and_stays_whole() {
        let (conn, root, _) = library("in-use");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let open = open_alone(&root.join("Stick/Lisbon/tram.jpg"));

        let report = delete_items(&conn, &[tram], &[]).unwrap();
        drop(open);

        assert_eq!(report.deleted, 0);
        assert_eq!(report.refused[0].reason, Reason::InUse);
        assert_eq!(
            std::fs::read_to_string(root.join("Stick/Lisbon/tram.jpg")).unwrap(),
            "tram"
        );
        assert!(items::is_live(&conn, tram).unwrap());
    }

    fn lisbon(conn: &Connection) -> i64 {
        let top = folders::source_root_folder(conn, 1).unwrap();
        let stick = folders::child_id(conn, top, "Stick").unwrap().unwrap();
        folders::child_id(conn, stick, "Lisbon").unwrap().unwrap()
    }

    #[test]
    fn a_folder_whose_files_go_for_good_goes_once_they_have_with_nothing_to_undo() {
        let (conn, root, bin) = library("folder");
        let lisbon = lisbon(&conn);
        let batch = journal::new_batch();

        let report = crate::fs::folders::delete(
            &conn,
            lisbon,
            Some(crate::fs::folders::Contents::Permanently),
            &batch,
        )
        .unwrap()
        .report;

        assert!(report.deleted, "{:?}", report.refused);
        assert_eq!(report.outright, 2);
        assert!(!root.join("Stick/Lisbon").exists());
        assert!(!folders::is_live(&conn, lisbon).unwrap());
        assert!(bin.asked.borrow().is_empty());
        assert!(journal::batch(&conn, &batch).unwrap().is_empty());
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
    }

    #[test]
    fn a_folder_whose_files_went_for_good_before_a_restart_goes_with_nothing_to_undo() {
        let (conn, root, _) = library("folder-resumed");
        let lisbon = lisbon(&conn);
        let batch = journal::new_batch();
        let discard = crate::fs::folders::Discard::Permanently;
        let stopped = crate::fs::relocate::HaltAfter::new(2, crate::fs::paste::Halt::Stop);

        let mut known = crate::fs::folders::KnownFolder::now(&conn, lisbon).unwrap();

        let first =
            crate::fs::folders::delete_watched(&conn, lisbon, &known, discard, &batch, 2, &stopped);
        assert_eq!(first.halted, Some(crate::fs::paste::Halt::Stop));
        assert_eq!(first.report.outright, 2);
        assert!(folders::is_live(&conn, lisbon).unwrap());

        known.item_ids = first.left;
        known.relaunched = true;
        let rest = crate::fs::folders::delete_watched(
            &conn,
            lisbon,
            &known,
            discard,
            &batch,
            2,
            &crate::fs::relocate::Unwatched,
        );
        assert!(rest.report.deleted, "{:?}", rest.report.refused);
        assert!(!root.join("Stick/Lisbon").exists());
        assert!(journal::batch(&conn, &batch).unwrap().is_empty());
        assert_eq!(journal::latest_batch(&conn).unwrap(), None);
    }

    #[test]
    fn a_folder_emptied_before_the_answer_goes_with_undo_and_comes_back() {
        let (conn, root, bin) = library("folder-emptied");
        let lisbon = lisbon(&conn);
        let stick = folders::parent(&conn, lisbon).unwrap().unwrap();
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let fado = id_of(&conn, &["Stick", "Lisbon"], "fado.mov");
        let moved =
            crate::fs::items::move_items(&conn, &[tram, fado], stick, &journal::new_batch())
                .unwrap();
        assert_eq!(moved.moved, 2, "{:?}", moved.refused);
        let batch = journal::new_batch();

        let report = crate::fs::folders::delete(
            &conn,
            lisbon,
            Some(crate::fs::folders::Contents::Permanently),
            &batch,
        )
        .unwrap()
        .report;

        assert!(report.deleted, "{:?}", report.refused);
        assert_eq!(report.outright, 0);
        assert!(!root.join("Stick/Lisbon").exists());
        let ops: Vec<String> = journal::batch(&conn, &batch)
            .unwrap()
            .into_iter()
            .map(|entry| entry.op)
            .collect();
        assert_eq!(ops, [journal::FOLDER_DELETE]);

        let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();

        assert_eq!(back.batch.batch_id, batch);
        assert!(folders::is_live(&conn, lisbon).unwrap());
        assert!(root.join("Stick/Lisbon").is_dir());
        settles_to(&root.join("Stick"), &["Lisbon", "fado.mov", "tram.jpg"]);
        assert!(bin.asked.borrow().is_empty());
    }

    #[test]
    fn a_folder_across_two_drives_sends_some_to_the_bin_and_undo_brings_back_those_alone() {
        let (conn, root, _) = library("folder-across");
        std::fs::write(root.join("Trips/boat.jpg"), "boat").unwrap();
        walk::reconcile(&conn).unwrap();
        let mut bin = Fake::new(Stand::Recycles(root.parent().unwrap().join("bin")));
        bin.binless = vec![(root.join("Trips/Cairo"), "USB Drive (E:)".into())];
        let bin = stand_in_as(bin);
        let top = folders::source_root_folder(&conn, 1).unwrap();
        let trips = folders::child_id(&conn, top, "Trips").unwrap().unwrap();
        let boat = id_of(&conn, &["Trips"], "boat.jpg");
        let pyramid = id_of(&conn, &["Trips", "Cairo"], "pyramid.jpg");
        let batch = journal::new_batch();

        let report = crate::fs::folders::delete(
            &conn,
            trips,
            Some(crate::fs::folders::Contents::Permanently),
            &batch,
        )
        .unwrap()
        .report;

        assert!(report.deleted, "{:?}", report.refused);
        assert_eq!(report.outright, 2);
        assert_eq!(bin.asked.borrow().as_slice(), [root.join("Trips/boat.jpg")]);
        let mut ops: Vec<String> = journal::batch(&conn, &batch)
            .unwrap()
            .into_iter()
            .map(|entry| entry.op)
            .collect();
        ops.sort();
        assert_eq!(ops, [journal::FOLDER_DELETE, journal::ITEM_TRASH]);
        assert!(!root.join("Trips").exists());

        let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();

        assert_eq!(back.batch.batch_id, batch);
        assert!(folders::is_live(&conn, trips).unwrap());
        assert_eq!(
            std::fs::read_to_string(root.join("Trips/boat.jpg")).unwrap(),
            "boat"
        );
        assert!(items::is_live(&conn, boat).unwrap());
        assert!(!items::is_live(&conn, pyramid).unwrap());
        assert!(!root.join("Trips/Cairo/pyramid.jpg").exists());
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_keeps_a_file_that_would_not_go_and_stays_until_it_has() {
        let (conn, root, _) = library("folder-kept");
        let lisbon = lisbon(&conn);
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        let kept = root.join("Stick/Lisbon/tram.jpg");
        let open = open_alone(&kept);

        let report = crate::fs::folders::delete(
            &conn,
            lisbon,
            Some(crate::fs::folders::Contents::Permanently),
            &journal::new_batch(),
        )
        .unwrap()
        .report;
        drop(open);

        assert!(!report.deleted);
        assert_eq!(report.outright, 1);
        assert_eq!(report.refused.len(), 1);
        assert_eq!(report.refused[0].id, tram);
        settles_to(&root.join("Stick/Lisbon"), &["tram.jpg"]);
        assert!(folders::is_live(&conn, lisbon).unwrap());

        let report = crate::fs::folders::delete(
            &conn,
            lisbon,
            Some(crate::fs::folders::Contents::Permanently),
            &journal::new_batch(),
        )
        .unwrap()
        .report;
        assert!(report.deleted, "{:?}", report.refused);
        assert!(!root.join("Stick/Lisbon").exists());
    }

    #[test]
    fn a_file_already_gone_from_disk_is_refused_and_nothing_else_is_touched() {
        let (conn, root, _) = library("gone");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        std::fs::remove_file(root.join("Stick/Lisbon/tram.jpg")).unwrap();

        let report = delete_items(&conn, &[tram], &[]).unwrap();

        assert_eq!(
            report.refused[0].reason,
            Reason::NotOnDisk {
                name: "tram.jpg".into()
            }
        );
        settles_to(&root.join("Stick/Lisbon"), &["fado.mov"]);
    }

    #[test]
    fn redo_is_let_go_only_once_a_file_is_on_the_drive_it_was_asked_about_on() {
        let (conn, root, _bin) = library("redo-kept");
        let pyramid = id_of(&conn, &["Trips", "Cairo"], "pyramid.jpg");
        let tram = id_of(&conn, &["Stick", "Lisbon"], "tram.jpg");
        trash::trash_items(&conn, &[pyramid], &journal::new_batch()).unwrap();
        undo::undo_last(&conn).unwrap().unwrap();
        let to_redo = || -> i64 {
            conn.query_row(
                "SELECT COUNT(*) FROM journal WHERE undone IS NOT NULL",
                [],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert_eq!(to_redo(), 1);

        let mut another = Drives::default();
        another.record(1, Some("another drive's".into()));
        let asked = AskedDrive {
            drive: "USB Drive (E:)".into(),
            on: another,
        };
        let report = delete_items(&conn, &[tram], &[asked]).unwrap();
        assert_eq!(report.refused[0].reason, Reason::OtherDrive);
        assert!(root.join("Stick/Lisbon/tram.jpg").is_file());
        assert_eq!(to_redo(), 1);

        assert_eq!(delete_items(&conn, &[tram], &[]).unwrap().deleted, 1);
        assert_eq!(to_redo(), 0);
    }

    #[test]
    fn undo_of_a_restore_onto_a_drive_with_no_bin_leaves_it_and_the_next_reaches_the_act_before() {
        let (conn, root, _bin) = library("restore-onto");
        let pyramid = id_of(&conn, &["Trips", "Cairo"], "pyramid.jpg");
        let trashed = journal::new_batch();
        trash::trash_items(&conn, &[pyramid], &trashed).unwrap();
        trash::restore_items(
            &conn,
            &[pyramid],
            Some(lisbon(&conn)),
            &journal::new_batch(),
        )
        .unwrap();

        let report = undo::undo_last(&conn).unwrap().unwrap();
        assert_eq!(report.files_back, 0);
        assert_eq!(
            report
                .stayed
                .iter()
                .map(|one| (one.id, &one.reason))
                .collect::<Vec<_>>(),
            [(
                pyramid,
                &Reason::NoBin {
                    drive: "USB Drive (E:)".into()
                }
            )]
        );
        assert!(root.join("Stick/Lisbon/pyramid.jpg").is_file());
        assert!(items::is_live(&conn, pyramid).unwrap());
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(trashed));
    }
}
