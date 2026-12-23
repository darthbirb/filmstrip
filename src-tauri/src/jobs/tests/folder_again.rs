//! Retry on a folder its delete kept: files the delete left go without a question, and any other
//! has it asked again.

use super::folder_resumed::{copied_whole, known_now, say_no_time_made, with_the_index_now_at};
use super::*;
use crate::commands::folders::{FolderDeleted, start_folder_delete};
use crate::db::{folders, items};
use crate::fs::folders::DeleteReport;
use crate::fs::folders::left::LeftFolder;
use crate::fs::walk;
use crate::testing::open_alone;

/// Trips, kept by its delete: IMG_0.jpg went, and every other file was open in another app.
struct Kept {
    conn: Connection,
    dir: PathBuf,
    trips: i64,
    contents: Contents,
    left: LeftFolder,
}

impl Kept {
    fn of(name: &str, contents: Contents, count: usize) -> Kept {
        let (conn, dir, trips, ids) = library_to_delete(name, count);
        if contents == Contents::Permanently {
            trips_on_a_stick(&dir);
        }
        conn.execute("UPDATE folder SET created_at = created_at - 60", [])
            .unwrap();
        let mut kept = Kept {
            conn,
            dir,
            trips,
            contents,
            left: LeftFolder::default(),
        };
        let open: Vec<_> = (1..count)
            .map(|n| open_alone(&kept.at(&format!("IMG_{n}.jpg"))))
            .collect();
        let report = kept.run(None).expect("the first delete asks nothing here");
        drop(open);
        assert!(!report.deleted);
        assert_eq!(report.refused.len(), count - 1, "{:?}", report.refused);
        assert!(!kept.at("IMG_0.jpg").exists());
        assert!(
            ids[1..]
                .iter()
                .all(|&id| items::is_live(&kept.conn, id).unwrap())
        );
        kept.left = report.left;
        assert_eq!(kept.left.files.len(), count - 1);
        kept
    }

    fn at(&self, path: &str) -> PathBuf {
        self.dir.join("library/Trips").join(path)
    }

    fn write(&self, path: &str, bytes: &str) {
        std::fs::write(self.at(path), bytes).unwrap();
    }

    fn walk(&self) {
        walk::reconcile(&self.conn).unwrap();
    }

    fn id_of(&self, name: &str) -> i64 {
        items::existing_by_disk_name(&self.conn, self.trips, name)
            .unwrap()
            .unwrap()
            .id
    }

    /// Deletes the folder to the end, on the queue when it holds enough; nothing when it asks.
    fn run(&self, left: Option<&LeftFolder>) -> Option<DeleteReport> {
        let held = items::live_under(&self.conn, self.trips).unwrap().len();
        match start_folder_delete(&self.conn, self.trips, Some(self.contents), left).unwrap() {
            FolderDeleted::Unasked => None,
            FolderDeleted::Done { report, .. } => {
                assert!(held <= kinds::AT_ONCE);
                Some(*report)
            }
            FolderDeleted::Started { .. } => {
                assert!(held > kinds::AT_ONCE);
                let (said, heard) = mpsc::channel();
                let inner = Arc::new(hearing_deletes(&self.dir, said));
                let done = run_here(&inner, &self.dir);
                assert!(matches!(done, worker::Done::Finished));
                let Deleted::Folder { report, .. } = heard.try_recv().unwrap() else {
                    panic!("a folder was deleted");
                };
                Some(report)
            }
        }
    }

    fn retry(&self) -> Option<DeleteReport> {
        self.run(Some(&self.left))
    }

    /// Retries, and has nothing deleted or queued.
    fn asks(&self) {
        let before = self.on_disk();
        let live = items::live_under(&self.conn, self.trips).unwrap();
        let latest = crate::db::journal::latest_batch(&self.conn).unwrap();

        assert!(self.retry().is_none(), "the question comes first");

        assert_eq!(self.on_disk(), before);
        assert_eq!(items::live_under(&self.conn, self.trips).unwrap(), live);
        assert_eq!(
            crate::db::journal::latest_batch(&self.conn).unwrap(),
            latest
        );
        let queued = table::queued(&self.conn, kinds::DELETE_FOLDER).unwrap();
        assert!(queued.is_empty());
    }

    /// Retries, and has the folder said to be no longer in the index.
    fn is_refused(&self) {
        let again = start_folder_delete(
            &self.conn,
            self.trips,
            Some(self.contents),
            Some(&self.left),
        );
        match again {
            Err(err) => assert_eq!(Reason::of(&err), Reason::NotIndexed),
            Ok(done) => panic!("it is not the folder that was kept: {done:?}"),
        }
    }

    /// Retries, and has the folder go with everything in it.
    fn goes(&self) {
        let report = self.retry().expect("nothing to ask about");
        assert!(report.deleted, "{:?}", report.refused);
        assert!(!self.at("").exists());
        assert!(!folders::is_live(&self.conn, self.trips).unwrap());
    }

    fn on_disk(&self) -> Vec<(PathBuf, String)> {
        let mut found: Vec<_> = walkdir::WalkDir::new(self.at(""))
            .into_iter()
            .flatten()
            .filter(|entry| entry.file_type().is_file())
            .map(|entry| {
                let bytes = std::fs::read_to_string(entry.path()).unwrap();
                (entry.into_path(), bytes)
            })
            .collect();
        found.sort();
        found
    }
}

/// Runs `test` on a delete to the Recycle Bin and a permanent one, each keeping a few files, which
/// go inside the command, and enough of them for the queue.
fn each_kept(name: &str, test: impl Fn(&mut Kept)) {
    for contents in [Contents::Trash, Contents::Permanently] {
        for count in [4, kinds::AT_ONCE + 3] {
            eprintln!("{contents:?}, {count} files");
            let own = format!("again-{name}-{contents:?}-{count}").to_lowercase();
            test(&mut Kept::of(&own, contents, count));
        }
    }
}

#[test]
fn a_folder_kept_by_its_own_files_goes_on_without_a_question() {
    each_kept("own", |kept| kept.goes());
}

#[test]
fn a_folder_holding_a_new_file_asks_and_one_it_has_left_again_does_not() {
    each_kept("new", |kept| {
        kept.write("new.jpg", "a new picture");
        kept.walk();
        kept.asks();

        std::fs::rename(kept.at("new.jpg"), kept.dir.join("new.jpg")).unwrap();
        kept.walk();
        kept.goes();
    });
}

#[test]
fn a_new_file_in_a_subfolder_asks_and_an_empty_subfolder_does_not() {
    each_kept("subfolder", |kept| {
        std::fs::create_dir(kept.at("Day")).unwrap();
        kept.write("Day/new.jpg", "a new picture");
        kept.walk();
        kept.asks();

        std::fs::remove_file(kept.at("Day/new.jpg")).unwrap();
        kept.walk();
        kept.goes();
    });
}

#[test]
fn a_new_file_the_index_has_not_read_stays_and_keeps_the_folder_and_once_read_asks() {
    each_kept("unread", |kept| {
        kept.write("new.jpg", "a new picture");

        let report = kept.retry().expect("the index shows nothing new");

        assert!(!report.deleted);
        assert!(report.left.files.is_empty(), "{:?}", report.left);
        let [stayed] = report.refused.as_slice() else {
            panic!("the folder alone stayed: {:?}", report.refused);
        };
        let name = "new.jpg".to_owned();
        assert_eq!(stayed.reason, Reason::Holds { name, more: 0 });
        assert_eq!(kept.on_disk().len(), 1);

        kept.walk();
        assert!(kept.run(Some(&report.left)).is_none());
        assert_eq!(kept.on_disk().len(), 1);
    });
}

#[test]
fn files_gone_or_moved_out_since_are_no_reason_to_ask() {
    each_kept("fewer", |kept| {
        std::fs::remove_file(kept.at("IMG_1.jpg")).unwrap();
        kept.walk();
        let root = folders::parent(&kept.conn, kept.trips).unwrap().unwrap();
        let batch = crate::db::journal::new_batch();
        let moved = [kept.id_of("IMG_2.jpg")];
        crate::fs::items::move_items(&kept.conn, &moved, root, &batch).unwrap();

        kept.goes();
        assert!(kept.dir.join("library/IMG_2.jpg").is_file());
    });
}

#[test]
fn a_file_the_delete_sent_to_the_bin_and_someone_put_back_asks() {
    for count in [4, kinds::AT_ONCE + 3] {
        let kept = Kept::of(&format!("again-back-{count}"), Contents::Trash, count);
        crate::fs::undo::undo_last(&kept.conn).unwrap().unwrap();
        assert!(kept.at("IMG_0.jpg").is_file());
        kept.asks();
    }
}

#[test]
fn a_file_replaced_since_asks_whether_or_not_the_index_has_read_it() {
    each_kept("replaced", |kept| {
        std::fs::remove_file(kept.at("IMG_1.jpg")).unwrap();
        kept.write("IMG_1.jpg", "another picture");
        kept.asks();
        kept.walk();
        kept.asks();
    });
}

#[test]
fn a_whole_copy_put_in_the_folder_s_place_asks() {
    each_kept("copy", |kept| {
        copied_whole(&kept.at(""), &kept.dir.join("copy"));
        std::fs::rename(kept.at(""), kept.dir.join("taken out")).unwrap();
        std::fs::rename(kept.dir.join("copy"), kept.at("")).unwrap();
        kept.asks();
        kept.walk();
        kept.asks();
    });
}

#[test]
fn a_whole_copy_given_the_index_of_the_folder_it_replaced_asks() {
    each_kept("copy-index", |kept| {
        let was = known_now(&[kept.at("")]);
        copied_whole(&kept.at(""), &kept.dir.join("copy"));
        std::fs::rename(kept.at(""), kept.dir.join("taken out")).unwrap();
        std::fs::rename(kept.dir.join("copy"), kept.at("")).unwrap();
        let again = with_the_index_now_at(&kept.at(""), &was[0].1);
        for file in &mut kept.left.files {
            let seen = file.seen.as_mut().unwrap();
            assert_eq!(seen.dir.as_ref(), Some(&was[0].1));
            seen.dir = Some(again.clone());
        }
        kept.asks();
        kept.walk();
        kept.asks();
    });
}

#[test]
fn a_drive_that_does_not_say_when_a_directory_was_made_still_has_a_copy_asked_about() {
    say_no_time_made(false);
    each_kept("no-time", |kept| kept.goes());
    each_kept("no-time-copy", |kept| {
        copied_whole(&kept.at(""), &kept.dir.join("copy"));
        std::fs::rename(kept.at(""), kept.dir.join("taken out")).unwrap();
        std::fs::rename(kept.dir.join("copy"), kept.at("")).unwrap();
        kept.asks();
    });
}

#[test]
fn a_folder_renamed_or_moved_since_goes_on_without_a_question() {
    each_kept("renamed", |kept| {
        let batch = crate::db::journal::new_batch();
        let root = folders::parent(&kept.conn, kept.trips).unwrap().unwrap();
        let year = crate::fs::folders::create(&kept.conn, root, "2026", &batch).unwrap();
        assert!(crate::fs::folders::rename(&kept.conn, kept.trips, "Lisbon", &batch).unwrap());
        assert!(crate::fs::folders::move_into(&kept.conn, kept.trips, year, &batch).unwrap());
        assert!(kept.dir.join("library/2026/Lisbon/IMG_1.jpg").is_file());
        if kept.contents == Contents::Permanently {
            use crate::fs::recycle::tests::{Fake, Stand, stand_in_as};
            let mut bin = Fake::new(Stand::Recycles(kept.dir.join("bin")));
            bin.binless = vec![(kept.dir.join("library/2026"), "USB Drive (E:)".into())];
            stand_in_as(bin);
        }

        let report = kept.retry().expect("nothing to ask about");
        assert!(report.deleted, "{:?}", report.refused);
        assert!(!kept.dir.join("library/2026/Lisbon").exists());
    });
}

#[test]
fn a_folder_whose_drive_was_away_asks_once_it_or_a_copy_of_it_is_there() {
    each_kept("away", |kept| {
        let library = kept.dir.join("library");
        let away = kept.dir.join("away");
        let backup = kept.dir.join("backup");
        copied_whole(&library, &backup);
        std::fs::rename(&library, &away).unwrap();
        let report = kept.retry().expect("nothing there to ask about");
        assert!(!report.deleted);
        kept.left = report.left;

        std::fs::rename(&backup, &library).unwrap();
        kept.asks();
        std::fs::rename(&library, &backup).unwrap();
        std::fs::rename(&away, &library).unwrap();
        kept.asks();
    });
}

#[test]
fn another_folder_given_the_kept_one_s_id_is_refused_and_left_as_it_is() {
    for emptied in [true, false] {
        each_kept(&format!("id-{emptied}"), |kept| {
            sources::remove(&kept.conn, 1).unwrap();
            if emptied {
                std::fs::remove_dir_all(kept.at("")).unwrap();
                std::fs::create_dir(kept.at("")).unwrap();
            }
            let library = kept.dir.join("library");
            sources::add(&kept.conn, &library, "Library", SourceKind::Library).unwrap();
            kept.walk();
            let root = folders::source_root_folder(&kept.conn, 1).unwrap();
            let again = folders::child_id(&kept.conn, root, "Trips").unwrap();
            assert_eq!(again, Some(kept.trips), "it is given the id again");
            let before = kept.on_disk();

            kept.is_refused();

            assert_eq!(kept.on_disk(), before);
            assert!(kept.at("").is_dir());
            assert!(folders::is_live(&kept.conn, kept.trips).unwrap());
        });
    }
}

#[test]
fn a_kept_folder_gone_since_is_refused() {
    each_kept("gone", |kept| {
        std::fs::remove_dir_all(kept.at("")).unwrap();
        kept.walk();
        kept.is_refused();
    });
}

#[test]
fn a_file_that_arrives_as_retry_waits_for_its_turn_is_asked_about() {
    for contents in [Contents::Trash, Contents::Permanently] {
        let name = format!("again-turn-{contents:?}").to_lowercase();
        let kept = Kept::of(&name, contents, 4);
        let outside = kept.dir.join("library/new.jpg");
        std::fs::write(&outside, "a new picture").unwrap();
        kept.walk();
        let root = folders::parent(&kept.conn, kept.trips).unwrap().unwrap();
        let new = items::existing_by_disk_name(&kept.conn, root, "new.jpg").unwrap();
        let (new, trips) = (new.unwrap().id, kept.trips);
        let (db_path, inside) = (kept.dir.join("library.db"), kept.at("new.jpg"));
        crate::fs::just_after_queueing(move || {
            if outside.exists() {
                std::fs::rename(&outside, &inside).unwrap();
                let other = db::open(&db_path).unwrap();
                items::set_folder(&other, new, trips, "new.jpg").unwrap();
            }
        });

        let again = kept.retry();
        crate::fs::just_after_queueing(|| {});

        assert!(again.is_none(), "{again:?}");
        assert_eq!(kept.on_disk().len(), 4);
        assert_eq!(items::live_under(&kept.conn, trips).unwrap().len(), 4);
    }
}

/// Trips with IMG_1.jpg and Day/sun.jpg kept by names taken in the Sorting Box.
fn kept_from_sorting(name: &str) -> (Kept, i64) {
    let (conn, dir, trips, _) = library_to_delete(name, 3);
    std::fs::create_dir(dir.join("library/Trips/Day")).unwrap();
    std::fs::write(dir.join("library/Trips/Day/sun.jpg"), "sun").unwrap();
    let incoming = dir.join("incoming");
    std::fs::create_dir_all(incoming.join("Day")).unwrap();
    std::fs::write(incoming.join("IMG_1.jpg"), "theirs").unwrap();
    let source = sources::add(&conn, &incoming, "Incoming", SourceKind::Sorting).unwrap();
    walk::reconcile(&conn).unwrap();
    let mut kept = Kept {
        conn,
        dir,
        trips,
        contents: Contents::MoveTo {
            source_id: source.id,
        },
        left: LeftFolder::default(),
    };
    let report = kept.run(None).unwrap();
    assert_eq!(report.refused.len(), 2, "{:?}", report.refused);
    assert_eq!(
        report.left.files.len(),
        2,
        "the folder that stayed brings its file"
    );
    kept.left = report.left;
    std::fs::rename(incoming.join("IMG_1.jpg"), incoming.join("theirs.jpg")).unwrap();
    std::fs::rename(incoming.join("Day"), incoming.join("Theirs")).unwrap();
    let day = folders::child_id(&kept.conn, trips, "Day")
        .unwrap()
        .unwrap();
    (kept, day)
}

#[test]
fn a_folder_moving_to_the_sorting_box_goes_on_with_what_it_left_and_asks_about_a_new_file() {
    let (kept, _) = kept_from_sorting("again-sorting");
    kept.walk();
    kept.goes();
    let went = |path: &str| std::fs::read_to_string(kept.dir.join("incoming").join(path)).unwrap();
    assert_eq!(
        (went("IMG_1.jpg"), went("Day/sun.jpg")),
        ("bytes".into(), "sun".into())
    );

    for new in ["new.jpg", "Day/new.jpg"] {
        let (kept, day) = kept_from_sorting("again-sorting-new");
        kept.write(new, "a new picture");
        kept.walk();
        assert!(folders::is_live(&kept.conn, day).unwrap());
        kept.asks();
    }
}

#[test]
fn an_empty_folder_kept_by_a_file_the_index_then_read_asks_where_it_goes() {
    let (conn, dir, trips, _) = library_to_delete("again-empty", 0);
    std::fs::write(dir.join("library/Trips/new.jpg"), "a new picture").unwrap();
    let kept = start_folder_delete(&conn, trips, None, None).unwrap();
    let FolderDeleted::Done { report, .. } = kept else {
        panic!("an empty folder goes at once: {kept:?}");
    };
    assert!(!report.deleted);
    walk::reconcile(&conn).unwrap();

    let again = start_folder_delete(&conn, trips, None, Some(&report.left)).unwrap();
    assert!(matches!(again, FolderDeleted::Unasked), "{again:?}");
    assert!(dir.join("library/Trips/new.jpg").is_file());
}
