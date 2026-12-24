//! A folder's delete undone and redone, inside the command and on the queue: whatever stopped a redo
//! before, the folder goes after what it held and comes back before it. DECISIONS.md "Undo".

use super::folder_stopped::{Trip, let_go};
use super::*;
use crate::db::{items, journal};
use crate::fs::undo::UndoReport;
use crate::fs::{redo, undo, walk};
use crate::testing::open_alone;

/// Where an undo or a redo runs: inside the command, or on the queue, as one between drives does.
#[derive(Debug, Clone, Copy)]
enum On {
    Command,
    Queue,
}

/// What a redo of the delete stops at.
#[derive(Debug, Clone, Copy)]
enum Stop {
    /// The folder, open in another app.
    Folder,
    /// One of its files, open in another app, which then keeps the folder.
    File,
}

impl On {
    fn undo(self, conn: &Connection, dir: &Path) -> UndoReport {
        if let On::Command = self {
            return undo::undo_last(conn).unwrap().unwrap();
        }
        let act = undo::act_to_undo(conn, None).unwrap().unwrap();
        enqueue_undo(conn, act, 1).unwrap();
        let (said, heard) = mpsc::channel();
        let done = run_here(&hearing_undos(dir, said), dir);
        assert!(matches!(done, worker::Done::Finished));
        let undid = heard.try_recv().unwrap();
        assert_eq!(undid.stopped, None);
        undid.report
    }

    fn redo(self, conn: &Connection, dir: &Path) -> UndoReport {
        if let On::Command = self {
            return redo::redo_last(conn).unwrap().unwrap();
        }
        let act = redo::act_to_redo(conn, None).unwrap().unwrap();
        enqueue_redo(conn, act, 1).unwrap();
        let (said, heard) = mpsc::channel();
        let done = run_here(&hearing_redos(dir, said), dir);
        assert!(matches!(done, worker::Done::Finished));
        let redid = heard.try_recv().unwrap();
        assert_eq!(redid.stopped, None);
        redid.report
    }
}

fn reasons(report: &UndoReport) -> Vec<&Reason> {
    report.stayed.iter().map(|one| &one.reason).collect()
}

fn holds(name: &str) -> Reason {
    Reason::Holds {
        name: name.into(),
        more: 0,
    }
}

/// Every file and folder in Trips, as the disk has them.
fn tree(trip: &Trip) -> Vec<PathBuf> {
    let mut there: Vec<PathBuf> = walkdir::WalkDir::new(trip.at(""))
        .min_depth(1)
        .into_iter()
        .map(|entry| entry.unwrap().into_path())
        .collect();
    there.sort();
    there
}

fn files_in(trip: &Trip) -> usize {
    tree(trip).iter().filter(|path| path.is_file()).count()
}

/// Undoes the delete, and has Trips back with all it held.
fn back_whole(trip: &Trip, on: On) {
    let back = on.undo(&trip.conn, &trip.dir);
    assert_eq!(back.stayed, []);
    assert!(trip.at("").is_dir() && trip.is_live());
    let held = trip.ids.len() + 2;
    assert_eq!(files_in(trip), held);
    let live = items::live_under(&trip.conn, trip.trips).unwrap();
    assert_eq!(live.len(), held);
}

/// Redoes the delete with nothing in its way, and has all of it gone with no Retry.
fn gone_whole(trip: &Trip, on: On) {
    let redone = on.redo(&trip.conn, &trip.dir);
    assert_eq!(redone.stayed, []);
    assert_eq!(redone.files_back, redone.batch.files);
    assert!(!trip.at("").exists() && !trip.is_live());
    assert_eq!(redo::act_to_redo(&trip.conn, None).unwrap(), None);
}

/// Redoes the delete while something holds it up, and has the folder stay.
fn stopped_redo(trip: &Trip, on: On, stop: Stop) {
    let held = trip.ids.len() + 2;
    match stop {
        Stop::Folder => {
            hold_open_as_it_goes("Trips");
            let redone = on.redo(&trip.conn, &trip.dir);
            let_go();
            assert_eq!(reasons(&redone), [&Reason::InUse]);
            assert_eq!(files_in(trip), 0);
        }
        Stop::File => {
            let open = open_alone(&trip.at("IMG_1.jpg"));
            let redone = on.redo(&trip.conn, &trip.dir);
            drop(open);
            assert_eq!(redone.files_back as usize, held - 1);
            assert_eq!(reasons(&redone)[1..], [&holds("IMG_1.jpg")]);
            assert_eq!(files_in(trip), 1);
        }
    }
    assert!(trip.at("").is_dir() && trip.is_live());
}

/// Runs `test` on Trips deleted to the Recycle Bin, few files and many, and to the Sorting Box.
fn each_deleted(name: &str, on: On, test: impl Fn(&Trip)) {
    for (how, count) in [("trash", 3), ("trash", kinds::AT_ONCE + 2), ("sorting", 3)] {
        eprintln!("{how}, {count} files, {on:?}");
        let name = format!("redone-{name}-{how}-{count}-{on:?}").to_lowercase();
        let trip = Trip::holding(&name, how, count);
        assert!(trip.delete().report.deleted);
        test(&trip);
    }
}

fn over_and_over(on: On) {
    each_deleted("over", on, |trip| {
        for stops in [
            &[Stop::Folder][..],
            &[Stop::File],
            &[Stop::Folder, Stop::File, Stop::Folder],
        ] {
            for &stop in stops {
                back_whole(trip, on);
                stopped_redo(trip, on, stop);
            }
            back_whole(trip, on);
            gone_whole(trip, on);
        }
        back_whole(trip, on);
    });
}

#[test]
fn a_folder_s_delete_undone_and_redone_over_and_over_ends_with_the_folder_gone() {
    over_and_over(On::Command);
}

#[test]
fn a_folder_s_delete_undone_and_redone_on_the_queue_ends_with_the_folder_gone() {
    over_and_over(On::Queue);
}

#[test]
fn a_folder_s_delete_whose_redo_was_cancelled_part_way_is_redone_whole() {
    each_deleted("cancelled", On::Queue, |trip| {
        for turns in [1, 3] {
            back_whole(trip, On::Queue);
            let act = redo::act_to_redo(&trip.conn, None).unwrap().unwrap();
            let job_id = enqueue_redo(&trip.conn, act, 1).unwrap();
            let (said, heard) = mpsc::channel();
            let inner = Arc::new(hearing_redos(&trip.dir, said));
            let (cancelling, db_path) = (Arc::clone(&inner), trip.dir.join("library.db"));
            let mut asked = 0;
            crate::fs::just_after_queueing(move || {
                asked += 1;
                if asked == turns {
                    let conn = db::open(&db_path).unwrap();
                    assert!(cancelling.cancel_move(&conn, job_id).unwrap());
                }
            });
            let done = run_here(&inner, &trip.dir);
            crate::fs::just_after_queueing(|| {});
            assert!(matches!(done, worker::Done::Finished));
            let redid = heard.try_recv().unwrap();
            assert_eq!(
                (redid.cancelled, redid.report.files_back),
                (true, turns as u32)
            );

            back_whole(trip, On::Queue);
            gone_whole(trip, On::Queue);
        }
    });
}

/// What was put in the folder since stays, whichever way the app comes upon it, and so does the
/// folder.
fn keeps_a_file_put_in_it_since(on: On) {
    for walked in [true, false] {
        each_deleted(if walked { "kept-read" } else { "kept" }, on, |trip| {
            back_whole(trip, on);
            stopped_redo(trip, on, Stop::Folder);
            back_whole(trip, on);
            std::fs::write(trip.at("new.jpg"), "new").unwrap();
            if walked {
                walk::reconcile(&trip.conn).unwrap();
            }

            let redone = on.redo(&trip.conn, &trip.dir);
            assert_eq!(reasons(&redone), [&holds("new.jpg")]);
            assert_eq!(redone.files_back as usize, trip.ids.len() + 2);
            assert!(trip.is_live());
            let new = std::fs::read_to_string(trip.at("new.jpg"));
            assert_eq!((new.unwrap().as_str(), files_in(trip)), ("new", 1));

            assert_eq!(on.undo(&trip.conn, &trip.dir).stayed, []);
            assert_eq!(files_in(trip), trip.ids.len() + 3);
        });
    }
}

#[test]
fn a_folder_s_delete_redone_after_one_that_stopped_keeps_a_file_put_in_it_since() {
    keeps_a_file_put_in_it_since(On::Command);
}

#[test]
fn a_folder_s_delete_redone_on_the_queue_after_one_that_stopped_keeps_a_file_put_in_it_since() {
    keeps_a_file_put_in_it_since(On::Queue);
}

/// Trips as one act deleted it folder by folder: Night, then Day/Dawn, Day and Trips, each with its
/// files and at a time of its own; the act, and the tree as it was.
fn deleted_by_folder(name: &str) -> (Trip, String, Vec<PathBuf>) {
    let trip = Trip::holding(name, "trash", 3);
    std::fs::create_dir(trip.at("Day/Dawn")).unwrap();
    std::fs::write(trip.at("Day/Dawn/mist.jpg"), "bytes").unwrap();
    walk::reconcile(&trip.conn).unwrap();
    let was = tree(&trip);
    let child = |parent: i64, title: &str| {
        let found = crate::db::folders::child_id(&trip.conn, parent, title);
        found.unwrap().unwrap()
    };
    let day = child(trip.trips, "Day");
    let batch = journal::new_batch();
    for folder in [
        child(trip.trips, "Night"),
        child(day, "Dawn"),
        day,
        trip.trips,
    ] {
        let trash = Some(Contents::Trash);
        let done = crate::fs::folders::delete(&trip.conn, folder, trash, &batch).unwrap();
        assert!(done.report.deleted);
    }
    // Folders that went in the same second come back together, whichever is asked for.
    let apart = "UPDATE folder SET deleted_at = deleted_at - id WHERE deleted_at IS NOT NULL;
         UPDATE journal
            SET forward = json_set(forward, '$.retiredAt', f.deleted_at),
                inverse = json_set(inverse, '$.retiredAt', f.deleted_at)
           FROM folder f
          WHERE op = 'folder_delete' AND f.id = json_extract(forward, '$.folderId');";
    trip.conn.execute_batch(apart).unwrap();
    (trip, batch, was)
}

/// Writes the act's rows again, taking every `step`th as they were written and then going round.
fn rewrite(conn: &Connection, step: usize) {
    let rows: Vec<(i64, Option<i64>)> = conn
        .prepare("SELECT id, undone FROM journal ORDER BY id")
        .unwrap()
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .map(|row| row.unwrap())
        .collect();
    assert_eq!(rows.len(), 10);
    for at in 0..rows.len() {
        let (id, _) = rows[(at + 1) * step % 11 - 1];
        conn.execute(
            "INSERT INTO journal (batch_id, op, forward, inverse, created_at, undone)
             SELECT batch_id, op, forward, inverse, created_at, undone FROM journal WHERE id = ?1",
            [id],
        )
        .unwrap();
        conn.execute("DELETE FROM journal WHERE id = ?1", [id])
            .unwrap();
    }
}

fn folders_in_any_order(on: On) {
    let (trip, _, was) = deleted_by_folder(&format!("redone-nested-{on:?}").to_lowercase());
    for step in 1..=10 {
        rewrite(&trip.conn, step);
        let back = on.undo(&trip.conn, &trip.dir);
        assert_eq!(back.stayed, [], "{step}");
        assert_eq!((back.files_back, back.folders_back), (6, 4));
        assert_eq!(tree(&trip), was);

        rewrite(&trip.conn, step);
        let redone = on.redo(&trip.conn, &trip.dir);
        assert_eq!(redone.stayed, [], "{step}");
        assert_eq!((redone.files_back, redone.folders_back), (6, 4));
        assert!(!trip.at("").exists() && !trip.is_live());
    }
}

#[test]
fn folders_in_one_act_go_after_their_files_and_come_back_before_them_whatever_the_rows_order() {
    folders_in_any_order(On::Command);
}

#[test]
fn folders_in_one_act_on_the_queue_go_after_their_files_and_come_back_before_them() {
    folders_in_any_order(On::Queue);
}

#[test]
fn a_file_put_in_a_folder_within_one_deleted_keeps_each_folder_around_it() {
    for on in [On::Command, On::Queue] {
        let name = format!("redone-nested-kept-{on:?}").to_lowercase();
        let (trip, _, _) = deleted_by_folder(&name);
        assert_eq!(on.undo(&trip.conn, &trip.dir).stayed, []);
        std::fs::write(trip.at("Day/Dawn/new.jpg"), "new").unwrap();

        let redone = on.redo(&trip.conn, &trip.dir);
        let kept: Vec<_> = redone.stayed.iter().map(|one| one.name.as_str()).collect();
        assert_eq!(kept, ["Dawn", "Day", "Trips"], "{on:?}");
        assert_eq!(reasons(&redone), [&holds("new.jpg"); 3]);
        let left = ["Day", "Day/Dawn", "Day/Dawn/new.jpg"].map(|path| trip.at(path));
        assert_eq!(tree(&trip), left);
    }
}
