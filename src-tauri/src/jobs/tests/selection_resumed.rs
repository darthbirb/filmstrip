//! A selection's delete, to the Recycle Bin or permanent, that goes on at a launch after the app
//! closed or crashed part-way: it takes a file only from the directory it was in.

use super::folder_resumed::{copied_whole, given_the_index_again, known_now, say_no_time_made};
use super::*;
use crate::db::{folders, items};
use crate::fs::stayed::Stayed;
use crate::fs::{directories, recycle, walk};

/// Trips holding twelve files, Trips/Day holding sun.jpg, and Trips/Eve holding dusk.jpg and a
/// sun.jpg like Day's, on a drive with no Recycle Bin for a permanent delete; and a delete on the
/// queue for all but Eve's sun.jpg.
pub(super) struct Picked {
    pub(super) conn: Connection,
    pub(super) dir: PathBuf,
    pub(super) trips: i64,
    pub(super) day: i64,
    /// IMG_0.jpg to IMG_11.jpg, Day's sun.jpg, then dusk.jpg.
    pub(super) ids: Vec<i64>,
    pub(super) contents: Contents,
    pub(super) job_id: i64,
    pub(super) stored: String,
    pub(super) inner: Arc<QueueInner>,
    pub(super) heard: mpsc::Receiver<Deleted>,
}

/// How the delete ended.
#[derive(Debug)]
pub(super) struct Ended {
    /// The files that went, to the Recycle Bin or permanently.
    pub(super) deleted: u32,
    pub(super) gone: u32,
    pub(super) refused: Vec<Stayed>,
}

impl Ended {
    /// Holds the end to these files alone having stayed, each as changed since it was asked about.
    fn left(&self, ids: &[i64]) {
        let stayed: Vec<_> = self.refused.iter().map(|row| row.id).collect();
        assert_eq!(stayed, ids);
        let changed = |row: &Stayed| row.reason == Reason::Changed;
        assert!(self.refused.iter().all(changed), "{:?}", self.refused);
    }
}

impl Picked {
    pub(super) fn asked(name: &str, contents: Contents) -> Picked {
        let (conn, dir, trips, mut ids) = library_to_delete(name, kinds::AT_ONCE + 2);
        if contents == Contents::Permanently {
            trips_on_a_stick(&dir);
        } else {
            stand_in_as(Fake::new(Stand::Recycles(dir.join("bin"))));
        }
        let taken = std::time::SystemTime::now() - Duration::from_secs(3600);
        for path in ["Day/sun.jpg", "Eve/sun.jpg", "Eve/dusk.jpg"] {
            let file = dir.join("library/Trips").join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(&file, "bytes").unwrap();
            let file = std::fs::File::options().write(true).open(&file).unwrap();
            file.set_modified(taken).unwrap();
        }
        walk::reconcile(&conn).unwrap();
        let within = |name| folders::child_id(&conn, trips, name).unwrap().unwrap();
        let (day, eve) = (within("Day"), within("Eve"));
        for (folder, name) in [(day, "sun.jpg"), (eve, "dusk.jpg")] {
            let file = items::existing_by_disk_name(&conn, folder, name).unwrap();
            ids.push(file.unwrap().id);
        }
        let (job_id, kind) = if contents == Contents::Permanently {
            let job_id = enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
            (job_id, kinds::FOR_GOOD)
        } else {
            (enqueue_trash(&conn, &ids, 0).unwrap(), kinds::TRASH)
        };
        let stored = table::queued(&conn, kind).unwrap().remove(0).payload;
        let (said, heard) = mpsc::channel();
        let inner = Arc::new(hearing_deletes(&dir, said));
        Picked {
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

    /// Runs the delete until its first four files have gone, and has it cut short there.
    pub(super) fn cut_after_four(&self, cut: Cut) {
        stop_at_turn(&self.inner, 4);
        assert!(matches!(
            run_here(&self.inner, &self.dir),
            worker::Done::Paused
        ));
        self.inner.stop.store(false, Ordering::Relaxed);
        assert!(self.heard.try_recv().is_err());
        assert_eq!(on_disk(&self.dir, 12), 8);
        if cut == Cut::Crashed {
            let killed = "UPDATE job SET payload = ?1, status = 'running', attempts = 1
                           WHERE id = ?2";
            self.conn
                .execute(killed, rusqlite::params![self.stored, self.job_id])
                .unwrap();
        }
    }

    /// Puts `other` in the place of the directory at `path`, which goes out of the library.
    fn put_in_place(&self, other: &Path, path: &str) {
        std::fs::rename(self.at(path), self.dir.join("taken out")).unwrap();
        std::fs::rename(other, self.at(path)).unwrap();
    }

    fn walk(&self) {
        walk::reconcile(&self.conn).unwrap();
    }

    /// Opens the app again: what is left on the queue settled, then the walk of every launch.
    pub(super) fn launch(&self) {
        relaunch(&self.conn);
        self.walk();
    }

    pub(super) fn finish(&self) -> Ended {
        assert!(matches!(
            run_here(&self.inner, &self.dir),
            worker::Done::Finished
        ));
        match self.heard.try_recv().unwrap() {
            Deleted::Files { report, gone, .. } if self.contents == Contents::Trash => Ended {
                deleted: report.trashed,
                gone,
                refused: report.refused,
            },
            Deleted::ForGood { report, gone, .. } if self.contents == Contents::Permanently => {
                Ended {
                    deleted: report.deleted,
                    gone,
                    refused: report.refused,
                }
            }
            other => panic!("another delete ended: {other:?}"),
        }
    }
}

/// Runs `test` on a delete to the Recycle Bin and a permanent one, each cut short by the app's
/// closing and by a crash.
fn each_cut(name: &str, test: impl Fn(&Picked, Cut)) {
    for contents in [Contents::Trash, Contents::Permanently] {
        for cut in [Cut::Closed, Cut::Crashed] {
            eprintln!("{contents:?}, {cut:?}");
            let own = format!("picked-{name}-{contents:?}-{cut:?}").to_lowercase();
            test(&Picked::asked(&own, contents), cut);
        }
    }
}

#[test]
fn a_selection_s_delete_going_on_leaves_every_file_of_a_whole_copy_put_in_its_folder_s_place() {
    for (read_before, same_index) in [(false, false), (true, false), (false, true), (true, true)] {
        each_cut(
            &format!("copied-{read_before}-{same_index}"),
            |picked, cut| {
                let backup = picked.dir.join("backup");
                copied_whole(&picked.at(""), &backup);
                let was = known_now(&["", "Day", "Eve"].map(|path| picked.at(path)));
                picked.cut_after_four(cut);
                picked.put_in_place(&backup, "");
                if same_index {
                    given_the_index_again(&picked.conn, &was);
                }
                if read_before {
                    picked.walk();
                }
                picked.launch();
                picked.launch();

                let ended = picked.finish();
                assert_eq!(on_disk(&picked.dir, 12), 12);
                for path in ["Day/sun.jpg", "Eve/sun.jpg", "Eve/dusk.jpg"] {
                    assert!(picked.at(path).is_file());
                }
                // The four the killed run deleted outright have their rows again, so none is gone.
                let outright = picked.contents == Contents::Permanently;
                let four_back = outright && read_before && cut == Cut::Crashed;
                let first = if four_back { 0 } else { 4 };
                ended.left(&picked.ids[first..]);
                assert_eq!(ended.deleted + ended.gone, first as u32);
                assert!(items::is_live(&picked.conn, picked.ids[8]).unwrap());
            },
        );
    }
}

#[test]
fn a_selection_s_delete_going_on_leaves_only_what_is_in_a_copy_and_takes_the_rest() {
    each_cut("copied-one", |picked, cut| {
        let backup = picked.dir.join("backup");
        copied_whole(&picked.at("Day"), &backup);
        picked.cut_after_four(cut);
        picked.put_in_place(&backup, "Day");
        picked.launch();

        let ended = picked.finish();
        assert!(picked.at("Day/sun.jpg").is_file());
        assert_eq!(on_disk(&picked.dir, 12), 0);
        assert!(!picked.at("Eve/dusk.jpg").exists());
        ended.left(&picked.ids[12..13]);
        assert_eq!(ended.deleted + ended.gone, 13);
    });
}

#[test]
fn a_selection_s_delete_going_on_leaves_a_file_in_another_of_its_directories_put_in_ones_place() {
    each_cut("swapped", |picked, cut| {
        picked.cut_after_four(cut);
        picked.put_in_place(&picked.at("Eve"), "Day");
        relaunch(&picked.conn);

        let ended = picked.finish();
        assert!(
            picked.at("Day/sun.jpg").is_file(),
            "Eve's, never asked about"
        );
        ended.left(&picked.ids[12..13]);
        assert_eq!(on_disk(&picked.dir, 12), 0);
    });
}

#[test]
fn a_selection_s_delete_going_on_leaves_the_rest_once_a_copy_takes_its_folder_s_place_part_way() {
    each_cut("copied-part-way", |picked, cut| {
        let backup = picked.dir.join("backup");
        copied_whole(&picked.at(""), &backup);
        picked.cut_after_four(cut);
        picked.launch();
        let (trips, out) = (picked.at(""), picked.dir.join("taken out"));
        let mut asked = 0;
        crate::fs::just_after_queueing(move || {
            asked += 1;
            if asked == 3 {
                std::fs::rename(&trips, &out).unwrap();
                std::fs::rename(&backup, &trips).unwrap();
            }
        });

        let ended = picked.finish();
        assert_eq!(on_disk(&picked.dir, 12), 12);
        ended.left(&picked.ids[6..]);
        assert_eq!(ended.deleted + ended.gone, 6);
    });
}

#[test]
fn a_selection_s_delete_going_on_counts_a_file_a_copy_does_not_hold_as_gone() {
    each_cut("copied-without", |picked, cut| {
        let backup = picked.dir.join("backup");
        copied_whole(&picked.at(""), &backup);
        std::fs::remove_file(backup.join("IMG_9.jpg")).unwrap();
        picked.cut_after_four(cut);
        picked.put_in_place(&backup, "");
        relaunch(&picked.conn);

        let ended = picked.finish();
        assert_eq!(on_disk(&picked.dir, 12), 11);
        let mut left = picked.ids[4..].to_vec();
        left.remove(5);
        ended.left(&left);
        assert_eq!(ended.deleted + ended.gone, 5);
        assert!(!items::is_live(&picked.conn, picked.ids[9]).unwrap());
    });
}

#[test]
fn a_selection_s_delete_going_on_still_takes_files_from_folders_the_app_renamed_and_moved() {
    use crate::fs::folders as fs_folders;

    for before in [true, false] {
        each_cut(&format!("moved-{before}"), |picked, cut| {
            let library = picked.dir.join("library");
            if picked.contents == Contents::Permanently {
                let mut bin = Fake::new(Stand::Recycles(picked.dir.join("bin")));
                bin.binless = vec![(library.clone(), "USB Drive (E:)".into())];
                stand_in_as(bin);
            }
            std::fs::create_dir_all(library.join("Home")).unwrap();
            picked.walk();
            let root = folders::source_root_folder(&picked.conn, 1).unwrap();
            let home = folders::child_id(&picked.conn, root, "Home");
            let home = home.unwrap().unwrap();
            let moved = || {
                let batch = crate::db::journal::new_batch();
                fs_folders::rename(&picked.conn, picked.day, "Night", &batch).unwrap();
                fs_folders::rename(&picked.conn, picked.trips, "Egypt", &batch).unwrap();
                fs_folders::move_into(&picked.conn, picked.trips, home, &batch).unwrap();
            };
            picked.cut_after_four(cut);
            if before {
                moved();
            }
            picked.launch();
            if !before {
                moved();
            }
            assert!(library.join("Home/Egypt/Night/sun.jpg").is_file());

            let ended = picked.finish();
            ended.left(&[]);
            assert_eq!(ended.deleted + ended.gone, 14);
            assert!(!library.join("Home/Egypt/IMG_8.jpg").exists());
            assert!(!library.join("Home/Egypt/Night/sun.jpg").exists());
            assert!(library.join("Home/Egypt/Eve/sun.jpg").is_file());
        });
    }
}

#[test]
fn a_selection_s_delete_going_on_leaves_a_file_the_app_moved_to_another_of_its_folders() {
    each_cut("file-moved", |picked, cut| {
        picked.cut_after_four(cut);
        let batch = crate::db::journal::new_batch();
        let moved = &picked.ids[8..9];
        crate::fs::items::move_items(&picked.conn, moved, picked.day, &batch).unwrap();
        picked.launch();

        let ended = picked.finish();
        assert!(picked.at("Day/IMG_8.jpg").is_file());
        ended.left(moved);
        assert_eq!(ended.deleted + ended.gone, 13);
    });
}

#[test]
fn a_selection_s_delete_going_on_with_its_source_away_leaves_each_file_and_counts_none_gone() {
    each_cut("away", |picked, cut| {
        let library = picked.dir.join("library");
        let away = picked.dir.join("away");
        picked.cut_after_four(cut);
        std::fs::rename(&library, &away).unwrap();
        picked.launch();

        let ended = picked.finish();
        std::fs::rename(&away, &library).unwrap();
        assert_eq!(ended.refused.len(), 10);
        assert_eq!(ended.deleted + ended.gone, 4);
        assert_eq!(on_disk(&picked.dir, 12), 8);
        assert!(items::is_live(&picked.conn, picked.ids[8]).unwrap());
    });
}

#[test]
fn a_selection_s_delete_going_on_leaves_all_on_a_drive_that_does_not_say_when_a_directory_was_made()
{
    for another in [false, true] {
        say_no_time_made(another);
        each_cut(&format!("no-time-{another}"), |picked, cut| {
            picked.cut_after_four(cut);
            picked.launch();

            let ended = picked.finish();
            assert_eq!(on_disk(&picked.dir, 12), 8);
            ended.left(&picked.ids[4..]);
        });

        for contents in [Contents::Trash, Contents::Permanently] {
            let own = format!("picked-no-time-whole-{another}-{contents:?}").to_lowercase();
            let picked = Picked::asked(&own, contents);
            let ended = picked.finish();
            assert_eq!((ended.deleted, ended.gone), (14, 0), "with no restart");
            assert!(picked.at("Eve/sun.jpg").is_file());
        }
    }
}

#[test]
fn a_selection_s_delete_with_no_restart_takes_the_files_at_their_paths_as_ever() {
    for contents in [Contents::Trash, Contents::Permanently] {
        let own = format!("picked-ordinary-{contents:?}").to_lowercase();
        let picked = Picked::asked(&own, contents);
        let backup = picked.dir.join("backup");
        copied_whole(&picked.at(""), &backup);
        picked.put_in_place(&backup, "");
        let batch = crate::db::journal::new_batch();
        let moved = &picked.ids[8..9];
        crate::fs::items::move_items(&picked.conn, moved, picked.day, &batch).unwrap();
        crate::fs::items::rename(&picked.conn, picked.ids[9], "renamed.jpg", &batch).unwrap();

        let ended = picked.finish();
        ended.left(&[]);
        assert_eq!((ended.deleted, ended.gone), (14, 0));
        assert!(!picked.at("Day/IMG_8.jpg").exists());
        assert!(!picked.at("renamed.jpg").exists());
    }
}

#[test]
fn a_selection_s_delete_looks_each_directory_up_once_as_it_is_queued_and_not_again_at_a_launch() {
    for contents in [Contents::Trash, Contents::Permanently] {
        let looks = std::rc::Rc::new(std::cell::Cell::new(0));
        let looked = std::rc::Rc::clone(&looks);
        recycle::directories_made(move |made| {
            looked.set(looked.get() + 1);
            made
        });

        let own = format!("picked-looks-{contents:?}").to_lowercase();
        let picked = Picked::asked(&own, contents);
        assert_eq!(looks.get(), 3);
        picked.launch();
        assert_eq!(looks.get(), 3);
        assert!(directories::identity(&picked.at("Day")).is_some());
        assert_eq!(looks.get(), 4);
    }
}

#[test]
fn a_selection_s_delete_queued_by_an_earlier_build_goes_by_the_directories_its_first_launch_finds()
{
    each_cut("earlier", |picked, cut| {
        let backup = picked.dir.join("backup");
        copied_whole(&picked.at(""), &backup);
        picked.cut_after_four(cut);
        let unknown = if picked.contents == Contents::Trash {
            "'$.homes', '$.known', '$.on', '$.relaunched', '$.tried', '$.gone', '$.refused'"
        } else {
            "'$.homes'"
        };
        let stored = format!("UPDATE job SET payload = json_remove(payload, {unknown})");
        picked.conn.execute(&stored, []).unwrap();
        assert!(carried_by(&picked.conn, picked.contents).homes.is_none());
        picked.launch();
        picked.put_in_place(&backup, "");
        picked.launch();

        let ended = picked.finish();
        assert_eq!(on_disk(&picked.dir, 12), 12);
        ended.left(&picked.ids[4..]);
    });
}
