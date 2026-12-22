//! A folder's delete that goes on at a launch, after the app closed or crashed part-way.

use super::*;
use crate::db::{folders, items};
use crate::fs::walk;

/// How the run before the launch ended.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Cut {
    /// The app closed: the run stopped between two files and carried what it did.
    Closed,
    /// The app was killed: its job was left running, as it was stored when it was queued.
    Crashed,
}

/// Trips holding twelve files and Day/sun.jpg, and its delete on the queue.
struct Trip {
    conn: Connection,
    dir: PathBuf,
    trips: i64,
    day: i64,
    /// IMG_0.jpg to IMG_11.jpg, then sun.jpg. IMG_1.jpg is among the first four deleted.
    ids: Vec<i64>,
    contents: Contents,
    job_id: i64,
    stored: String,
    inner: Arc<QueueInner>,
    heard: mpsc::Receiver<Deleted>,
}

/// How the delete ended.
#[derive(Debug)]
struct End {
    binned: u32,
    report: crate::fs::folders::DeleteReport,
    gone: u32,
    whole: u32,
    cancelled: bool,
    stopped: Option<Reason>,
}

impl End {
    fn counts(&self) -> (u32, u32, u32, u32) {
        (self.binned, self.report.outright, self.gone, self.whole)
    }
}

impl Trip {
    fn asked(name: &str, contents: Contents) -> Trip {
        let (conn, dir, trips, mut ids) = library_to_delete(name, kinds::AT_ONCE + 2);
        if contents == Contents::Permanently {
            trips_on_a_stick(&dir);
        }
        std::fs::create_dir_all(dir.join("library/Trips/Day")).unwrap();
        std::fs::write(dir.join("library/Trips/Day/sun.jpg"), "bytes").unwrap();
        walk::reconcile(&conn).unwrap();
        conn.execute("UPDATE folder SET created_at = created_at - 60", [])
            .unwrap();
        let day = folders::child_id(&conn, trips, "Day").unwrap().unwrap();
        let sun = items::existing_by_disk_name(&conn, day, "sun.jpg").unwrap();
        ids.push(sun.unwrap().id);
        let started =
            crate::commands::folders::start_folder_delete(&conn, trips, Some(contents)).unwrap();
        let crate::commands::folders::FolderDeleted::Started { job_id } = started else {
            panic!("a job: {started:?}");
        };
        let stored = table::queued(&conn, kinds::DELETE_FOLDER)
            .unwrap()
            .remove(0)
            .payload;
        let (said, heard) = mpsc::channel();
        let inner = Arc::new(hearing_deletes(&dir, said));
        Trip {
            conn,
            dir,
            trips,
            day,
            ids,
            contents,
            job_id,
            stored,
            inner,
            heard,
        }
    }

    fn at(&self, path: &str) -> PathBuf {
        self.dir.join("library/Trips").join(path)
    }

    /// Runs the delete until `count` more files have gone, and has it cut short there.
    fn cut_after(&self, count: u32, cut: Cut) {
        let held = items::live_under(&self.conn, self.trips).unwrap().len();
        stop_at_turn(&self.inner, count + 1);
        assert!(matches!(
            run_here(&self.inner, &self.dir),
            worker::Done::Paused
        ));
        self.inner.stop.store(false, Ordering::Relaxed);
        assert!(self.heard.try_recv().is_err());
        let left = items::live_under(&self.conn, self.trips).unwrap().len();
        assert_eq!(left, held - count as usize);
        if cut == Cut::Crashed {
            let killed = "UPDATE job SET payload = ?1, status = 'running', attempts = 1
                           WHERE id = ?2";
            self.conn
                .execute(killed, rusqlite::params![self.stored, self.job_id])
                .unwrap();
        }
    }

    /// Opens the app again: what is left on the queue settled, then the walk of every launch.
    fn launch(&self) {
        relaunch(&self.conn);
        self.walk();
    }

    fn walk(&self) {
        walk::reconcile(&self.conn).unwrap();
    }

    fn write(&self, path: &str, bytes: &str) {
        std::fs::write(self.at(path), bytes).unwrap();
    }

    fn read(&self, path: &str) -> String {
        std::fs::read_to_string(self.at(path)).unwrap()
    }

    fn is_live(&self) -> bool {
        folders::is_live(&self.conn, self.trips).unwrap()
    }

    fn finish(&self) -> End {
        assert!(matches!(
            run_here(&self.inner, &self.dir),
            worker::Done::Finished
        ));
        self.end()
    }

    fn end(&self) -> End {
        let Deleted::Folder {
            batch,
            report,
            gone,
            whole,
            cancelled,
            stopped,
            ..
        } = self.heard.try_recv().unwrap()
        else {
            panic!("a folder was deleted");
        };
        End {
            binned: batch.map_or(0, |went| went.files),
            report,
            gone,
            whole,
            cancelled,
            stopped,
        }
    }
}

/// Runs `test` on a delete to the Recycle Bin and a permanent one, each after a close and a crash.
fn each_way(name: &str, test: impl Fn(&Trip, Cut)) {
    for contents in [Contents::Trash, Contents::Permanently] {
        for cut in [Cut::Closed, Cut::Crashed] {
            eprintln!("{contents:?}, {cut:?}");
            let own = format!("folder-{name}-{contents:?}-{cut:?}").to_lowercase();
            test(&Trip::asked(&own, contents), cut);
        }
    }
}

fn kept_by(end: &End, name: &str, more: u32) {
    let name = name.into();
    kept_as(end, &Reason::Holds { name, more });
}

fn kept_as(end: &End, reason: &Reason) {
    assert!(!end.report.deleted);
    let [stayed] = end.report.refused.as_slice() else {
        panic!("the folder alone stayed, not {:?}", end.report.refused);
    };
    assert_eq!((stayed.name.as_str(), &stayed.reason), ("Trips", reason));
}

#[test]
fn a_folder_delete_going_on_leaves_files_added_while_the_app_was_closed() {
    each_way("added", |trip, cut| {
        trip.cut_after(4, cut);
        for path in ["another.jpg", "Day/another.jpg"] {
            trip.write(path, "a new picture");
        }
        trip.launch();

        let end = trip.finish();
        for path in ["another.jpg", "Day/another.jpg"] {
            assert_eq!(trip.read(path), "a new picture");
        }
        kept_by(&end, "another.jpg", 1);
        assert!(trip.is_live());
        assert_eq!(items::live_under(&trip.conn, trip.trips).unwrap().len(), 2);
    });
}

#[test]
fn a_folder_delete_going_on_before_the_walk_leaves_a_file_the_index_never_saw() {
    each_way("unseen", |trip, cut| {
        trip.cut_after(4, cut);
        trip.write("Day/another.jpg", "a new picture");
        relaunch(&trip.conn);

        let end = trip.finish();
        assert_eq!(trip.read("Day/another.jpg"), "a new picture");
        kept_by(&end, "another.jpg", 0);
        assert!(trip.is_live());
    });
}

#[test]
fn a_folder_delete_going_on_leaves_files_refresh_read_before_the_app_stopped() {
    each_way("refreshed", |trip, cut| {
        trip.cut_after(4, cut);
        for path in ["IMG_1.jpg", "another.jpg", "Day/another.jpg"] {
            trip.write(path, "a new picture");
        }
        walk::reconcile_folder(&trip.conn, trip.trips, &|_| {}).unwrap();
        trip.launch();

        let end = trip.finish();
        for path in ["IMG_1.jpg", "another.jpg", "Day/another.jpg"] {
            assert_eq!(trip.read(path), "a new picture");
        }
        assert!(!end.report.deleted);
        assert!(!end.report.refused.is_empty());
        assert!(trip.is_live());
        assert_eq!(items::live_under(&trip.conn, trip.trips).unwrap().len(), 3);
    });
}

#[test]
fn a_folder_delete_going_on_leaves_a_new_file_at_the_name_of_one_it_deleted_or_had_not_reached() {
    each_way("same-name", |trip, cut| {
        trip.cut_after(4, cut);
        trip.write("IMG_1.jpg", "a new picture");
        trip.write("IMG_8.jpg", "from another card");
        trip.launch();

        let end = trip.finish();
        assert_eq!(trip.read("IMG_1.jpg"), "a new picture");
        assert_eq!(trip.read("IMG_8.jpg"), "from another card");
        assert!(!end.report.deleted);
        let changed = |id| {
            let mut stayed = end.report.refused.iter();
            stayed.any(|row| row.id == id && row.reason == Reason::Changed)
        };
        assert!(changed(trip.ids[8]), "{:?}", end.report.refused);
        assert!(trip.is_live());
        assert_eq!(items::live_under(&trip.conn, trip.trips).unwrap().len(), 2);
    });
}

/// Has the app stop, or not, once the folder's newest file is deleted from under its delete and the
/// same picture pasted back, given the same id.
fn going_on_after_a_folder_s_paste(name: &str, crashed: bool) {
    let trip = Trip::asked(name, Contents::Permanently);
    let sun = trip.at("Day/sun.jpg");
    let changed = std::fs::metadata(&sun).unwrap().modified().unwrap();
    let mut claiming = db::open(&trip.dir.join("library.db")).unwrap();
    assert!(table::claim(&mut claiming, |_, _| ()).unwrap().is_some());
    crate::fs::binless::delete_items(&trip.conn, &trip.ids[12..]).unwrap();
    assert!(!sun.exists());
    let outside = trip.dir.join("Downloads/sun.jpg");
    std::fs::create_dir_all(outside.parent().unwrap()).unwrap();
    std::fs::write(&outside, "bytes").unwrap();
    let source = std::fs::File::options().write(true).open(&outside).unwrap();
    source.set_modified(changed).unwrap();
    drop(source);
    enqueue_copy(&trip.conn, trip.day, &[outside]).unwrap();
    assert!(matches!(
        run_here(&trip.inner, &trip.dir),
        worker::Done::Finished
    ));
    let pasted = items::existing_by_disk_name(&trip.conn, trip.day, "sun.jpg").unwrap();
    assert_eq!(pasted.unwrap().id, trip.ids[12], "it is given the id again");
    if crashed {
        relaunch(&trip.conn);
    } else {
        table::release(&trip.conn, trip.job_id).unwrap();
    }

    let end = trip.finish();
    assert_eq!(trip.read("Day/sun.jpg"), "bytes");
    kept_by(&end, "sun.jpg", 0);
    assert_eq!(end.counts(), (0, 12, 1, 13));
    assert!(trip.is_live());
}

#[test]
fn a_folder_delete_going_on_leaves_a_file_pasted_before_the_crash_that_took_a_deleted_one_s_id() {
    going_on_after_a_folder_s_paste("folder-pasted", true);
}

#[test]
fn a_folder_delete_leaves_a_file_given_the_id_of_one_deleted_while_it_waited() {
    going_on_after_a_folder_s_paste("folder-pasted-waiting", false);
}

#[test]
fn a_folder_delete_going_on_leaves_a_new_subfolder_with_its_files() {
    each_way("subfolder", |trip, cut| {
        trip.cut_after(4, cut);
        std::fs::create_dir_all(trip.at("Night")).unwrap();
        trip.write("Night/stars.jpg", "a new picture");
        trip.launch();

        let end = trip.finish();
        assert_eq!(trip.read("Night/stars.jpg"), "a new picture");
        kept_by(&end, "stars.jpg", 0);
        assert!(trip.is_live());
    });
}

#[test]
fn a_folder_delete_going_on_leaves_an_empty_subfolder_made_while_the_app_was_closed() {
    each_way("empty-subfolder", |trip, cut| {
        trip.cut_after(4, cut);
        std::fs::create_dir_all(trip.at("Night/Late")).unwrap();
        trip.launch();

        let end = trip.finish();
        assert!(trip.at("Night/Late").is_dir());
        kept_by(&end, "Night", 1);
        assert!(trip.is_live());
    });
}

#[test]
fn a_folder_delete_going_on_leaves_another_directory_put_in_its_folder_s_place() {
    each_way("replaced", |trip, cut| {
        trip.cut_after(4, cut);
        let old = trip.dir.join("library/Old");
        std::fs::rename(trip.at(""), &old).unwrap();
        std::fs::create_dir(trip.at("")).unwrap();
        trip.launch();

        let end = trip.finish();
        assert!(trip.at("").is_dir());
        assert!(old.join("IMG_8.jpg").is_file());
        kept_as(&end, &Reason::Changed);
        assert!(trip.is_live());
    });
}

#[test]
fn a_folder_delete_going_on_leaves_a_file_the_app_moved_in_between_the_runs() {
    each_way("moved-in", |trip, cut| {
        std::fs::create_dir_all(trip.dir.join("library/Home")).unwrap();
        std::fs::write(trip.dir.join("library/Home/lone.jpg"), "bytes").unwrap();
        trip.walk();
        let root = folders::source_root_folder(&trip.conn, 1).unwrap();
        let home = folders::child_id(&trip.conn, root, "Home")
            .unwrap()
            .unwrap();
        let lone = items::live_under(&trip.conn, home).unwrap();
        trip.cut_after(4, cut);
        trip.launch();
        let batch = crate::db::journal::new_batch();
        let moved = crate::fs::items::move_items(&trip.conn, &lone, trip.day, &batch).unwrap();
        assert_eq!(moved.moved, 1);

        let end = trip.finish();
        assert_eq!(trip.read("Day/lone.jpg"), "bytes");
        kept_by(&end, "lone.jpg", 0);
        assert!(items::is_live(&trip.conn, lone[0]).unwrap());
    });
}

#[test]
fn a_folder_delete_going_on_leaves_a_new_folder_of_the_same_name() {
    each_way("renamed-away", |trip, cut| {
        trip.cut_after(4, cut);
        std::fs::rename(trip.at(""), trip.dir.join("library/Old")).unwrap();
        trip.launch();
        assert!(!trip.is_live());
        std::fs::create_dir(trip.at("")).unwrap();
        trip.write("IMG_8.jpg", "bytes");
        trip.walk();

        let end = trip.finish();
        assert_eq!(trip.read("IMG_8.jpg"), "bytes");
        assert!(trip.dir.join("library/Old/IMG_8.jpg").is_file());
        assert_eq!(end.stopped, Some(Reason::NotIndexed));
        assert!(!end.report.deleted);
    });
}

#[test]
fn a_folder_delete_going_on_leaves_another_folder_given_its_folder_s_id() {
    each_way("id-given-again", |trip, cut| {
        trip.cut_after(4, cut);
        sources::remove(&trip.conn, 1).unwrap();
        let library = trip.dir.join("library");
        sources::add(&trip.conn, &library, "Library", SourceKind::Library).unwrap();
        trip.walk();
        let root = folders::source_root_folder(&trip.conn, 1).unwrap();
        let again = folders::child_id(&trip.conn, root, "Trips").unwrap();
        assert_eq!(again, Some(trip.trips), "it is given the id again");
        trip.launch();

        let end = trip.finish();
        assert!(trip.at("IMG_8.jpg").is_file());
        assert_eq!(items::live_under(&trip.conn, trip.trips).unwrap().len(), 9);
        assert_eq!(end.stopped, Some(Reason::NotIndexed));
        assert!(!end.report.deleted);
    });
}

#[test]
fn a_folder_delete_going_on_leaves_a_file_restored_from_the_trash_before_the_launch_or_after() {
    for (cut, before) in [
        (Cut::Closed, true),
        (Cut::Closed, false),
        (Cut::Crashed, true),
        (Cut::Crashed, false),
    ] {
        let name = format!("folder-restored-{cut:?}-{before}").to_lowercase();
        let trip = Trip::asked(&name, Contents::Trash);
        let restore = || {
            let batch = crate::db::journal::new_batch();
            let sent = &trip.ids[1..2];
            let back = crate::fs::trash::restore_items(&trip.conn, sent, None, &batch).unwrap();
            assert_eq!(back.restored, 1, "{back:?}");
        };
        trip.cut_after(4, cut);
        if before {
            restore();
        }
        trip.launch();
        if !before {
            restore();
        }

        let end = trip.finish();
        assert_eq!(trip.read("IMG_1.jpg"), "bytes");
        kept_by(&end, "IMG_1.jpg", 0);
        assert!(items::is_live(&trip.conn, trip.ids[1]).unwrap());
    }
}

#[test]
fn a_folder_delete_going_on_deletes_what_is_left_and_counts_every_run() {
    each_way("counts", |trip, cut| {
        trip.cut_after(4, cut);
        trip.launch();

        let end = trip.finish();
        assert!(end.report.deleted, "{end:?}");
        assert!(!trip.at("").exists());
        assert!(!trip.is_live());
        let counted = match (trip.contents, cut) {
            (Contents::Trash, _) => (13, 0, 0, 13),
            (_, Cut::Closed) => (0, 13, 0, 13),
            (_, Cut::Crashed) => (0, 9, 4, 13),
        };
        assert_eq!(end.counts(), counted);
    });
}

#[test]
fn a_folder_delete_going_on_counts_a_file_whose_row_a_crash_left_live_as_gone() {
    let trip = Trip::asked("folder-row-left", Contents::Permanently);
    trip.cut_after(4, Cut::Crashed);
    std::fs::remove_file(trip.at("IMG_4.jpg")).unwrap();
    relaunch(&trip.conn);
    assert!(items::is_live(&trip.conn, trip.ids[4]).unwrap());

    let end = trip.finish();
    assert!(end.report.deleted, "{end:?}");
    assert_eq!(end.counts(), (0, 8, 5, 13));
}

#[test]
fn a_folder_delete_carries_what_had_gone_through_restarts_and_a_cancel_as_it_waits() {
    let trip = Trip::asked("folder-carried", Contents::Permanently);
    trip.cut_after(4, Cut::Crashed);
    trip.launch();
    trip.cut_after(3, Cut::Closed);
    trip.launch();

    assert!(trip.inner.cancel_delete(&trip.conn, trip.job_id).unwrap());
    let end = trip.end();
    assert!(end.cancelled);
    assert_eq!(end.counts(), (0, 3, 4, 13));
    assert_eq!(items::live_under(&trip.conn, trip.trips).unwrap().len(), 6);
}

#[test]
fn a_folder_delete_going_on_tries_a_file_that_stayed_once_more() {
    let trip = Trip::asked("folder-stayed", Contents::Permanently);
    set_readonly(&trip.at("IMG_1.jpg"), true);
    stop_at_turn(&trip.inner, 5);
    assert!(matches!(
        run_here(&trip.inner, &trip.dir),
        worker::Done::Paused
    ));
    trip.inner.stop.store(false, Ordering::Relaxed);
    assert!(trip.at("IMG_1.jpg").is_file());
    set_readonly(&trip.at("IMG_1.jpg"), false);
    trip.launch();

    let end = trip.finish();
    assert!(end.report.deleted, "{end:?}");
    assert_eq!(end.counts(), (0, 13, 0, 13));
}

#[test]
fn a_folder_delete_with_no_restart_takes_every_file_it_held_whatever_became_of_it() {
    for contents in [Contents::Trash, Contents::Permanently] {
        let name = format!("folder-ordinary-{contents:?}").to_lowercase();
        let trip = Trip::asked(&name, contents);
        let batch = crate::db::journal::new_batch();
        trip.write("IMG_2.jpg", "cropped since");
        walk::reconcile_folder(&trip.conn, trip.trips, &|_| {}).unwrap();
        trip.write("IMG_3.jpg", "cropped, and not read yet");
        crate::fs::items::rename(&trip.conn, trip.ids[4], "renamed.jpg", &batch).unwrap();
        crate::fs::items::move_items(&trip.conn, &trip.ids[5..6], trip.day, &batch).unwrap();
        std::fs::create_dir(trip.at("Night")).unwrap();

        let end = trip.finish();
        assert!(end.report.deleted, "{end:?}");
        assert!(!trip.at("").exists());
        let counted = match contents {
            Contents::Trash => (13, 0, 0, 13),
            _ => (0, 13, 0, 13),
        };
        assert_eq!(end.counts(), counted);
    }
}

/// Stores the delete as an earlier build did, which kept nothing of what the folder was.
fn stored_by_an_earlier_build(trip: &Trip, outright: u32) {
    let stored = serde_json::json!({
        "batchId": serde_json::from_str::<serde_json::Value>(&trip.stored).unwrap()["batchId"],
        "folderId": trip.trips,
        "contents": Discard::of(trip.contents),
        "name": "Trips",
        "whole": 13,
        "outright": outright,
    });
    table::carry(&trip.conn, trip.job_id, &stored.to_string()).unwrap();
}

#[test]
fn a_folder_delete_queued_by_an_earlier_build_goes_by_the_folder_as_the_launch_finds_it() {
    for contents in [Contents::Trash, Contents::Permanently] {
        let name = format!("folder-earlier-{contents:?}").to_lowercase();
        let trip = Trip::asked(&name, contents);
        trip.cut_after(4, Cut::Closed);
        let outright = if contents == Contents::Trash { 0 } else { 4 };
        stored_by_an_earlier_build(&trip, outright);
        trip.write("another.jpg", "a new picture");
        trip.launch();
        trip.launch();

        let end = trip.finish();
        assert_eq!(trip.read("another.jpg"), "a new picture");
        kept_by(&end, "another.jpg", 0);
        let counted = match contents {
            Contents::Trash => (13, 0, 0, 13),
            _ => (0, 13, 0, 13),
        };
        assert_eq!(end.counts(), counted);
    }
}

#[test]
fn a_folder_delete_queued_by_an_earlier_build_goes_with_its_folder() {
    let trip = Trip::asked("folder-earlier-whole", Contents::Trash);
    stored_by_an_earlier_build(&trip, 0);
    trip.launch();

    let end = trip.finish();
    assert!(end.report.deleted, "{end:?}");
    assert_eq!(end.counts(), (13, 0, 0, 13));
}

#[test]
fn a_folder_delete_of_an_earlier_build_whose_folder_has_gone_says_so_and_deletes_nothing() {
    let trip = Trip::asked("folder-earlier-gone", Contents::Trash);
    std::fs::rename(trip.at(""), trip.dir.join("library/Old")).unwrap();
    trip.walk();
    stored_by_an_earlier_build(&trip, 0);
    trip.launch();

    let end = trip.finish();
    assert_eq!(end.stopped, Some(Reason::NotIndexed));
    assert!(trip.dir.join("library/Old/IMG_8.jpg").is_file());
}
