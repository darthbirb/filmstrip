//! A folder's delete undone and redone, inside the command and on the queue: whatever stopped a redo
//! before, the folder goes after what it held and comes back before it. DECISIONS.md "Undo".

use super::folder_stopped::{Trip, let_go};
use super::*;
use crate::db::items;
use crate::fs::undo::UndoReport;
use crate::fs::{redo, undo};
use crate::testing::open_alone;

/// Where an undo or a redo runs: on the queue, as one between drives does, or not.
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

/// Undoes the delete, and has Trips back with all it held.
fn back_whole(trip: &Trip, on: On) {
    let back = on.undo(&trip.conn, &trip.dir);
    assert_eq!(reasons(&back), [] as [&Reason; 0]);
    assert!(trip.at("").is_dir() && trip.is_live());
    let held = trip.ids.len() + 2;
    assert_eq!(files_in(trip), held);
    let live = items::live_under(&trip.conn, trip.trips).unwrap();
    assert_eq!(live.len(), held);
}

fn files_in(trip: &Trip) -> usize {
    walkdir::WalkDir::new(trip.at(""))
        .into_iter()
        .filter(|entry| entry.as_ref().unwrap().file_type().is_file())
        .count()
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
            let holds = Reason::Holds {
                name: "IMG_1.jpg".into(),
                more: 0,
            };
            assert_eq!(redone.files_back as usize, held - 1);
            assert_eq!(reasons(&redone).last(), Some(&&holds), "{redone:?}");
            assert_eq!(files_in(trip), 1);
        }
    }
    assert!(trip.at("").is_dir() && trip.is_live());
}

#[test]
fn a_folder_s_delete_undone_and_redone_over_and_over_ends_with_the_folder_gone() {
    for (how, count) in [("trash", 3), ("trash", kinds::AT_ONCE + 2), ("sorting", 3)] {
        for on in [On::Command, On::Queue] {
            eprintln!("{how}, {count} files, {on:?}");
            let name = format!("redone-{how}-{count}-{on:?}").to_lowercase();
            let trip = Trip::holding(&name, how, count);
            assert!(trip.delete().report.deleted);

            for stops in [
                &[Stop::Folder][..],
                &[Stop::File],
                &[Stop::Folder, Stop::File, Stop::Folder],
            ] {
                for &stop in stops {
                    back_whole(&trip, on);
                    stopped_redo(&trip, on, stop);
                }
                back_whole(&trip, on);
                let redone = on.redo(&trip.conn, &trip.dir);
                assert_eq!(reasons(&redone), [] as [&Reason; 0], "{stops:?}");
                assert_eq!(redone.files_back as usize, trip.ids.len() + 2);
                assert!(!trip.at("").exists() && !trip.is_live());
            }
            back_whole(&trip, on);
        }
    }
}
