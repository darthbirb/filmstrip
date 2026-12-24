//! A folder's delete that goes on at a launch, after the app closed or crashed part-way.

use super::*;
use crate::commands::folders::{FolderDeleted, start_folder_delete};
use crate::db::{folders, items};
use crate::fs::{directories, redo, undo, walk};

/// How the run before the launch ended.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Cut {
    /// The app closed: the run stopped between two files and carried what it did.
    Closed,
    /// The app was killed: its job was left running, as it was stored when it was queued.
    Crashed,
}

/// How a delete is unfinished when someone acts: cut short, or still running.
pub(super) const UNFINISHED: [Option<Cut>; 3] = [Some(Cut::Closed), Some(Cut::Crashed), None];

pub(super) fn cut_name(cut: Option<Cut>) -> &'static str {
    match cut {
        Some(Cut::Closed) => "closed",
        Some(Cut::Crashed) => "crashed",
        None => "running",
    }
}

/// Trips holding twelve files and Day/sun.jpg, and its delete on the queue.
pub(super) struct Trip {
    pub(super) conn: Connection,
    pub(super) dir: PathBuf,
    pub(super) trips: i64,
    pub(super) day: i64,
    /// IMG_0.jpg to IMG_11.jpg, then sun.jpg. IMG_1.jpg is among the first four deleted.
    pub(super) ids: Vec<i64>,
    pub(super) contents: Contents,
    pub(super) job_id: i64,
    pub(super) stored: String,
    pub(super) inner: Arc<QueueInner>,
    pub(super) heard: mpsc::Receiver<Deleted>,
}

/// How the delete ended.
#[derive(Debug)]
pub(super) struct End {
    /// Whether the end carries a batch, for Undo.
    pub(super) undo: bool,
    pub(super) binned: u32,
    pub(super) report: crate::fs::folders::DeleteReport,
    pub(super) gone: u32,
    pub(super) whole: u32,
    pub(super) cancelled: bool,
    pub(super) stopped: Option<Reason>,
}

impl End {
    pub(super) fn counts(&self) -> (u32, u32, u32, u32) {
        (self.binned, self.report.outright, self.gone, self.whole)
    }
}

impl Trip {
    pub(super) fn asked(name: &str, contents: Contents) -> Trip {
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
        let started = start_folder_delete(&conn, trips, Some(contents), None).unwrap();
        let FolderDeleted::Started { job_id } = started else {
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

    pub(super) fn at(&self, path: &str) -> PathBuf {
        self.dir.join("library/Trips").join(path)
    }

    /// Runs the delete until `count` more files have gone, and has it cut short there.
    pub(super) fn cut_after(&self, count: u32, cut: Cut) {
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
    pub(super) fn launch(&self) {
        relaunch(&self.conn);
        self.walk();
    }

    pub(super) fn walk(&self) {
        walk::reconcile(&self.conn).unwrap();
    }

    pub(super) fn write(&self, path: &str, bytes: &str) {
        std::fs::write(self.at(path), bytes).unwrap();
    }

    pub(super) fn read(&self, path: &str) -> String {
        std::fs::read_to_string(self.at(path)).unwrap()
    }

    pub(super) fn is_live(&self) -> bool {
        folders::is_live(&self.conn, self.trips).unwrap()
    }

    pub(super) fn finish(&self) -> End {
        assert!(matches!(
            run_here(&self.inner, &self.dir),
            worker::Done::Finished
        ));
        self.end()
    }

    /// Runs the delete to its end with `acts` done by someone else once IMG_1.jpg has gone: after a
    /// cut and before the next launch, or while it runs.
    fn finish_with(
        &self,
        cut: Option<Cut>,
        acts: impl FnOnce(&Connection) + Send + 'static,
    ) -> End {
        let Some(cut) = cut else {
            let acted = meanwhile(&self.dir, 5, acts);
            let end = self.finish();
            acted();
            return end;
        };
        self.cut_after(4, cut);
        acts(&self.conn);
        self.launch();
        self.finish()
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
            undo: batch.is_some(),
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

/// Runs `test` as `each_way` does, and on each delete that ends in the run it began in.
fn each_run(name: &str, test: impl Fn(&Trip, Option<Cut>)) {
    for contents in [Contents::Trash, Contents::Permanently] {
        for cut in [None, Some(Cut::Closed), Some(Cut::Crashed)] {
            eprintln!("{contents:?}, {cut:?}");
            let own = format!("folder-{name}-{contents:?}-{cut:?}").to_lowercase();
            test(&Trip::asked(&own.replace(['(', ')'], "-"), contents), cut);
        }
    }
}

/// Copies a directory whole, each file's time kept, as Explorer does.
pub(super) fn copied_whole(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap().flatten() {
        let into = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copied_whole(&entry.path(), &into);
            continue;
        }
        std::fs::copy(entry.path(), &into).unwrap();
        let changed = entry.metadata().unwrap().modified().unwrap();
        let copy = std::fs::File::options().write(true).open(&into).unwrap();
        copy.set_modified(changed).unwrap();
    }
}

/// Each of these directories, and how a delete asked about it now knows it.
pub(super) fn known_now(dirs: &[PathBuf]) -> Vec<(PathBuf, String)> {
    let known = |dir: &PathBuf| directories::identity(dir).unwrap();
    dirs.iter().map(|dir| (dir.clone(), known(dir))).collect()
}

/// `was`, how a directory was known, had it the index of the one now at `dir`: on FAT the index is
/// a place in the parent, which the next directory put there can be given.
pub(super) fn with_the_index_now_at(dir: &Path, was: &str) -> String {
    let (at, _) = crate::fs::recycle::dir_at(dir).unwrap();
    let (before, made) = was.rsplit_once('-').unwrap();
    assert_ne!(before, at, "another directory is there now");
    format!("{at}-{made}")
}

/// Has the delete on the queue know each directory that `was` there by the index of the one there
/// now.
pub(super) fn given_the_index_again(conn: &Connection, was: &[(PathBuf, String)]) {
    for (dir, was) in was {
        let again = with_the_index_now_at(dir, was);
        let rewritten = conn
            .execute(
                "UPDATE job SET payload = replace(payload, ?1, ?2) WHERE instr(payload, ?1)",
                [format!("\"{was}\""), format!("\"{again}\"")],
            )
            .unwrap();
        assert_eq!(rewritten, 1, "the job recorded it");
    }
}

/// Has every directory on this thread's drive say no time it was made, or `another` at each look.
pub(super) fn say_no_time_made(another: bool) {
    let mut looks = 0;
    crate::fs::recycle::directories_made(move |_| {
        looks += 1;
        if another { looks } else { 0 }
    });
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
        assert_eq!(end.report.left.files, [], "Retry asks about each");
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
    crate::fs::binless::delete_items(&trip.conn, &trip.ids[12..], &[]).unwrap();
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
fn a_folder_delete_going_on_leaves_every_file_of_a_whole_copy_put_in_its_folder_s_place() {
    for read_before in [false, true] {
        each_way(&format!("copied-{read_before}"), |trip, cut| {
            let backup = trip.dir.join("backup");
            copied_whole(&trip.at(""), &backup);
            trip.cut_after(4, cut);
            std::fs::rename(trip.at(""), trip.dir.join("half")).unwrap();
            std::fs::rename(&backup, trip.at("")).unwrap();
            if read_before {
                trip.walk();
            }
            trip.launch();

            let end = trip.finish();
            assert_eq!(on_disk(&trip.dir, 12), 12);
            assert_eq!(trip.read("Day/sun.jpg"), "bytes");
            assert!(!end.report.deleted);
            let reasons: Vec<_> = end.report.refused.iter().map(|row| &row.reason).collect();
            assert!(reasons.len() >= 9, "{reasons:?}");
            assert!(reasons.iter().all(|reason| **reason == Reason::Changed));
            assert_eq!(end.report.left.files, [], "Retry asks about each");
            // The four the killed run deleted have their rows again, so none of them is gone.
            let four_back =
                read_before && cut == Cut::Crashed && trip.contents == Contents::Permanently;
            let went = if four_back { 0 } else { 4 };
            assert_eq!(end.binned + end.report.outright + end.gone, went);
            assert!(trip.is_live());
        });
    }
}

#[test]
fn a_folder_delete_going_on_leaves_every_file_of_a_copy_given_the_index_of_the_directory_it_replaced()
 {
    each_way("copied-index", |trip, cut| {
        let backup = trip.dir.join("backup");
        copied_whole(&trip.at(""), &backup);
        let was = known_now(&[trip.at(""), trip.at("Day")]);
        trip.cut_after(4, cut);
        std::fs::rename(trip.at(""), trip.dir.join("half")).unwrap();
        std::fs::rename(&backup, trip.at("")).unwrap();
        given_the_index_again(&trip.conn, &was);
        trip.launch();

        let end = trip.finish();
        assert_eq!(on_disk(&trip.dir, 12), 12);
        assert_eq!(trip.read("Day/sun.jpg"), "bytes");
        assert!(!end.report.deleted);
        assert_eq!(end.report.refused.len(), 9);
        let mut reasons = end.report.refused.iter().map(|row| &row.reason);
        assert!(reasons.all(|reason| *reason == Reason::Changed));
        assert_eq!(end.report.left.files, [], "Retry asks about each");
        assert!(trip.is_live());
    });
}

#[test]
fn a_folder_delete_going_on_leaves_an_empty_directory_given_the_index_of_the_one_it_replaced() {
    each_way("replaced-index", |trip, cut| {
        let was = known_now(&[trip.at("")]);
        trip.cut_after(4, cut);
        let old = trip.dir.join("library/Old");
        std::fs::rename(trip.at(""), &old).unwrap();
        std::fs::create_dir(trip.at("")).unwrap();
        given_the_index_again(&trip.conn, &was);
        trip.launch();

        let end = trip.finish();
        assert!(trip.at("").is_dir());
        assert!(old.join("IMG_8.jpg").is_file());
        kept_as(&end, &Reason::Changed);
        assert!(trip.is_live());
    });
}

#[test]
fn a_folder_delete_goes_on_by_the_index_alone_when_an_earlier_build_stored_no_time() {
    for copied in [false, true] {
        each_way(&format!("index-alone-{copied}"), |trip, cut| {
            let backup = trip.dir.join("backup");
            copied_whole(&trip.at(""), &backup);
            trip.cut_after(4, cut);
            for (_, known) in known_now(&[trip.at(""), trip.at("Day")]) {
                let (alone, _) = known.rsplit_once('-').unwrap();
                let stored = trip.conn.execute(
                    "UPDATE job SET payload = replace(payload, ?1, ?2) WHERE instr(payload, ?1)",
                    [&known, alone],
                );
                assert_eq!(stored.unwrap(), 1);
            }
            if copied {
                std::fs::rename(trip.at(""), trip.dir.join("half")).unwrap();
                std::fs::rename(&backup, trip.at("")).unwrap();
            }
            trip.launch();

            let end = trip.finish();
            assert_eq!(end.report.deleted, !copied, "{end:?}");
            assert_eq!(trip.at("").is_dir(), copied);
            if copied {
                assert_eq!(on_disk(&trip.dir, 12), 12);
            }
        });
    }
}

#[test]
fn a_folder_delete_going_on_leaves_all_on_a_drive_that_does_not_say_when_a_directory_was_made() {
    for another in [false, true] {
        say_no_time_made(another);
        each_run(&format!("no-time-{another}"), |trip, cut| {
            let Some(cut) = cut else {
                let end = trip.finish();
                assert!(end.report.deleted, "{end:?}");
                assert!(!trip.at("").exists());
                return;
            };
            trip.cut_after(4, cut);
            trip.launch();

            let end = trip.finish();
            assert_eq!(on_disk(&trip.dir, 12), 8);
            assert_eq!(trip.read("Day/sun.jpg"), "bytes");
            assert_eq!(end.report.refused.len(), 9);
            let mut reasons = end.report.refused.iter().map(|row| &row.reason);
            assert!(reasons.all(|reason| *reason == Reason::Changed));
            assert!(trip.is_live());
        });
    }
}

#[test]
fn a_folder_delete_with_its_source_away_says_so_of_each_file() {
    each_run("offline", |trip, cut| {
        let library = trip.dir.join("library");
        let away = trip.dir.join("away");
        if let Some(cut) = cut {
            trip.cut_after(4, cut);
        }
        std::fs::rename(&library, &away).unwrap();
        if cut.is_some() {
            trip.launch();
        }

        let end = trip.finish();
        std::fs::rename(&away, &library).unwrap();
        let left = if cut.is_some() { 9 } else { 13 };
        let live = items::live_under(&trip.conn, trip.trips).unwrap();
        assert_eq!((live.len(), end.report.refused.len()), (left, left));
        for row in &end.report.refused {
            let source = "Library".into();
            assert_eq!(row.reason, Reason::Offline { source });
        }
        assert!(trip.is_live());
    });
}

#[test]
fn retry_once_the_drive_is_back_asks() {
    each_way("offline-back", |trip, cut| {
        let library = trip.dir.join("library");
        let away = trip.dir.join("away");
        trip.cut_after(4, cut);
        std::fs::rename(&library, &away).unwrap();
        trip.launch();
        let end = trip.finish();
        std::fs::rename(&away, &library).unwrap();

        let left = Some(&end.report.left);
        let again = start_folder_delete(&trip.conn, trip.trips, Some(trip.contents), left);
        assert!(matches!(again.unwrap(), FolderDeleted::Unasked));
        assert_eq!(on_disk(&trip.dir, 12), 8);
    });
}

#[test]
fn a_folder_delete_going_on_leaves_a_whole_copy_put_in_a_subfolder_s_place() {
    each_way("copied-subfolder", |trip, cut| {
        let backup = trip.dir.join("backup");
        copied_whole(&trip.at("Day"), &backup);
        trip.cut_after(4, cut);
        std::fs::rename(trip.at("Day"), trip.dir.join("old-day")).unwrap();
        std::fs::rename(&backup, trip.at("Day")).unwrap();
        trip.launch();

        let end = trip.finish();
        assert_eq!(trip.read("Day/sun.jpg"), "bytes");
        assert_eq!(on_disk(&trip.dir, 12), 0, "the rest go as asked");
        let [stayed] = end.report.refused.as_slice() else {
            panic!("one file stayed, not {:?}", end.report.refused);
        };
        assert_eq!(
            (stayed.id, &stayed.reason),
            (trip.ids[12], &Reason::Changed)
        );
        assert_eq!(end.binned + end.report.outright + end.gone, 12);
        assert!(trip.is_live());
    });
}

#[test]
fn a_folder_delete_going_on_still_takes_a_folder_the_app_renamed_and_moved_between_the_runs() {
    use crate::fs::folders as fs_folders;
    use crate::fs::recycle::tests::{Fake, Stand, stand_in_as};

    for before in [true, false] {
        each_way(&format!("moved-{before}"), |trip, cut| {
            if trip.contents == Contents::Permanently {
                let mut bin = Fake::new(Stand::Recycles(trip.dir.join("bin")));
                bin.binless = vec![(trip.dir.join("library"), "USB Drive (E:)".into())];
                stand_in_as(bin);
            }
            std::fs::create_dir_all(trip.dir.join("library/Home")).unwrap();
            trip.walk();
            let root = folders::source_root_folder(&trip.conn, 1).unwrap();
            let home = folders::child_id(&trip.conn, root, "Home");
            let home = home.unwrap().unwrap();
            let moved = || {
                let batch = crate::db::journal::new_batch();
                fs_folders::rename(&trip.conn, trip.day, "Night", &batch).unwrap();
                fs_folders::rename(&trip.conn, trip.trips, "Egypt", &batch).unwrap();
                fs_folders::move_into(&trip.conn, trip.trips, home, &batch).unwrap();
            };
            trip.cut_after(4, cut);
            if before {
                moved();
            }
            trip.launch();
            if !before {
                moved();
            }
            assert!(trip.dir.join("library/Home/Egypt/Night/sun.jpg").is_file());

            let end = trip.finish();
            assert!(end.report.deleted, "{end:?}");
            assert!(!trip.dir.join("library/Home/Egypt").exists());
            assert_eq!(end.binned + end.report.outright + end.gone, 13);
        });
    }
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
        assert_eq!(
            end.counts(),
            (12, 0, 0, 13),
            "the one put back is in no Trash"
        );
        assert!(items::is_live(&trip.conn, trip.ids[1]).unwrap());
    }
}

#[test]
fn undoing_and_redoing_a_folder_delete_leaves_a_file_put_back_in_it_before_it_ended() {
    for cut in UNFINISHED {
        let trip = Trip::asked(&format!("folder-back-{}", cut_name(cut)), Contents::Trash);
        let first = trip.ids[1];
        let end = trip.finish_with(cut, move |conn| put_back(conn, &[first], None));
        kept_by(&end, "IMG_1.jpg", 0);
        assert_eq!(end.counts(), (12, 0, 0, 13), "{cut:?}");

        let back = undo::undo_last(&trip.conn).unwrap().unwrap();
        assert_eq!((back.files_back, back.stayed.len()), (12, 0), "{cut:?}");
        assert_eq!(items::live_under(&trip.conn, trip.trips).unwrap().len(), 13);
        let again = redo::redo_last(&trip.conn).unwrap().unwrap();
        assert_eq!((again.files_back, again.stayed.len()), (12, 0), "{cut:?}");
        assert_eq!(
            items::live_under(&trip.conn, trip.trips).unwrap(),
            [first],
            "{cut:?}: the redo leaves it too"
        );
        assert!(trip.at("IMG_1.jpg").is_file());
    }
}

#[test]
fn undoing_and_redoing_a_folder_delete_leaves_a_file_put_back_elsewhere_before_it_ended() {
    for cut in UNFINISHED {
        let name = format!("folder-back-elsewhere-{}", cut_name(cut));
        let trip = Trip::asked(&name, Contents::Trash);
        let first = trip.ids[1];
        let library = folders::parent(&trip.conn, trip.trips).unwrap().unwrap();
        let end = trip.finish_with(cut, move |conn| put_back(conn, &[first], Some(library)));
        let elsewhere = trip.dir.join("library/IMG_1.jpg");
        assert!(end.report.deleted, "{cut:?}: {end:?}");
        assert_eq!(end.counts(), (12, 0, 0, 13), "{cut:?}");

        let back = undo::undo_last(&trip.conn).unwrap().unwrap();
        assert_eq!((back.files_back, back.stayed.len()), (12, 0), "{cut:?}");
        assert!(trip.is_live() && elsewhere.is_file());
        assert!(!trip.at("IMG_1.jpg").exists());
        let again = redo::redo_last(&trip.conn).unwrap().unwrap();
        assert_eq!((again.files_back, again.stayed.len()), (12, 0), "{cut:?}");
        assert!(!trip.is_live());
        assert!(elsewhere.is_file(), "{cut:?}: the redo leaves it too");
    }
}

#[test]
fn a_folder_delete_cancelled_once_all_it_sent_is_put_back_has_nothing_to_undo() {
    let trip = Trip::asked("folder-all-back", Contents::Trash);
    trip.cut_after(4, Cut::Closed);
    trip.launch();
    let mut sent = trip.ids.clone();
    sent.retain(|id| items::is_trashed(&trip.conn, *id).unwrap());
    let batch = crate::db::journal::new_batch();
    let back = crate::fs::trash::restore_items(&trip.conn, &sent, None, &batch).unwrap();
    assert_eq!(back.restored, 4, "{back:?}");

    assert!(trip.inner.cancel_delete(&trip.conn, trip.job_id).unwrap());
    let end = trip.end();
    assert_eq!((end.undo, end.counts()), (false, (0, 0, 0, 13)));
    assert_eq!(
        undo::undo_last(&trip.conn).unwrap().unwrap().files_back,
        4,
        "the restore"
    );
    assert_eq!(undo::undo_last(&trip.conn).unwrap(), None);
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

/// What a run stopped on its own says went: `binned` when to the Recycle Bin, otherwise the
/// first `outright`, but for those a crash cost the count of.
fn went(trip: &Trip, cut: Option<Cut>, all: u32) -> (u32, u32, u32, u32) {
    match (trip.contents, cut) {
        (Contents::Trash, _) => (all, 0, 0, 13),
        (_, Some(Cut::Crashed)) => (0, all - 4, 4, 13),
        _ => (0, all, 0, 13),
    }
}

#[test]
fn a_folder_delete_stopped_by_an_unreadable_index_still_counts_what_went() {
    each_run("unreadable", |trip, cut| {
        if let Some(cut) = cut {
            trip.cut_after(4, cut);
            trip.launch();
        }
        let db_path = trip.dir.join("library.db");
        let mut asked = 0;
        crate::fs::just_after_queueing(move || {
            asked += 1;
            if asked == 4 {
                db::open(&db_path)
                    .unwrap()
                    .execute_batch("ALTER TABLE item RENAME TO item_unreadable")
                    .unwrap();
            }
        });

        let end = trip.finish();
        let before = if cut.is_some() { 4 } else { 0 };
        assert_eq!(end.counts(), went(trip, cut, before + 2));
        assert!(end.stopped.is_some(), "it says why it stopped");
        assert!(!end.report.deleted && !end.cancelled);
    });
}

#[cfg(windows)]
#[test]
fn a_folder_delete_whose_folder_is_open_in_another_app_still_counts_what_went() {
    each_run("held-open", |trip, cut| {
        if let Some(cut) = cut {
            trip.cut_after(4, cut);
            trip.launch();
        }
        hold_open_as_it_goes("Trips");

        let end = trip.finish();
        crate::fs::just_before_taking_away(|_| {});
        assert_eq!(end.counts(), went(trip, cut, 13));
        assert_eq!(end.stopped, Some(Reason::InUse));
        assert!(!end.report.deleted);
        assert!(trip.at("").is_dir());
        assert!(trip.is_live());
        if trip.contents == Contents::Trash {
            let back = crate::fs::undo::undo_last(&trip.conn).unwrap().unwrap();
            assert_eq!((back.files_back, back.stayed.len()), (13, 0), "{back:?}");
            assert_eq!(trip.read("Day/sun.jpg"), "bytes");
        }
    });
}

#[test]
fn a_folder_delete_whose_source_is_away_as_its_folder_s_turn_comes_leaves_the_folder() {
    each_run("source-away", |trip, cut| {
        let library = trip.dir.join("library");
        let away = trip.dir.join("away");
        if let Some(cut) = cut {
            trip.cut_after(13, cut);
            trip.write("another.jpg", "a new picture");
            std::fs::rename(&library, &away).unwrap();
            trip.launch();
        } else {
            let (from, to) = (library.clone(), away.clone());
            let mut asked = 0;
            crate::fs::just_after_queueing(move || {
                asked += 1;
                if asked == 15 {
                    std::fs::write(from.join("Trips/another.jpg"), "a new picture").unwrap();
                    std::fs::rename(&from, &to).unwrap();
                }
            });
        }

        let end = trip.finish();
        std::fs::rename(&away, &library).unwrap();
        assert_eq!(trip.read("another.jpg"), "a new picture");
        assert!(!end.report.deleted, "{end:?}");
        let source = "Library".into();
        assert_eq!(end.stopped, Some(Reason::Offline { source }));
        assert_eq!(end.binned + end.report.outright + end.gone, 13);
        assert!(trip.is_live());
    });
}
