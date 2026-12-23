//! What a folder's delete was asked about, by its question or, for Retry, by the files the delete
//! before left: those go without another question, and any other file has it asked again.

use super::folder_resumed::{copied_whole, known_now, say_no_time_made, with_the_index_now_at};
use super::*;
use crate::commands::folders::{FolderDeleted, start_folder_delete};
use crate::db::{folders, items};
use crate::fs::folders::DeleteReport;
use crate::fs::folders::asked::{AskedFolder, ToDelete};
use crate::fs::walk;
use crate::testing::open_alone;

/// Trips holding IMG_1.jpg on, and what its delete was asked about.
struct Kept {
    conn: Connection,
    dir: PathBuf,
    trips: i64,
    contents: Contents,
    asked: AskedFolder,
}

/// Which list a delete goes by.
#[derive(Debug, Clone, Copy)]
enum By {
    /// What its question counted.
    Question,
    /// What the delete before left: IMG_0.jpg went, every other file open in another app.
    Retry,
}

impl Kept {
    fn of(by: By, name: &str, contents: Contents, count: usize) -> Kept {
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
            asked: AskedFolder::default(),
        };
        if let By::Question = by {
            std::fs::remove_file(kept.at("IMG_0.jpg")).unwrap();
            kept.walk();
            kept.asked = kept.question(false);
            assert_eq!(kept.asked.files.len(), count - 1);
            return kept;
        }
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
        kept.asked = report.left;
        assert_eq!(kept.asked.files.len(), count - 1);
        kept
    }

    /// What the folder's question asks about now, every file on the stick in its warning.
    fn question(&self, again: bool) -> AskedFolder {
        let ToDelete { asked, binless } = ToDelete::now(&self.conn, self.trips, again).unwrap();
        let warned: usize = binless.iter().map(|drive| drive.files.len()).sum();
        let permanently = self.contents == Contents::Permanently;
        assert_eq!(warned, if permanently { asked.files.len() } else { 0 });
        asked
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
    fn run(&self, asked: Option<&AskedFolder>) -> Option<DeleteReport> {
        let held = items::live_under(&self.conn, self.trips).unwrap().len();
        match start_folder_delete(&self.conn, self.trips, Some(self.contents), asked).unwrap() {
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

    /// Answers the question, or retries.
    fn go_on(&self) -> Option<DeleteReport> {
        self.run(Some(&self.asked))
    }

    /// Goes on, and has nothing deleted or queued.
    fn asks(&self) {
        let before = self.on_disk();
        let live = items::live_under(&self.conn, self.trips).unwrap();
        let latest = crate::db::journal::latest_batch(&self.conn).unwrap();

        assert!(self.go_on().is_none(), "the question comes first");

        assert_eq!(self.on_disk(), before);
        assert_eq!(items::live_under(&self.conn, self.trips).unwrap(), live);
        assert_eq!(
            crate::db::journal::latest_batch(&self.conn).unwrap(),
            latest
        );
        let queued = table::queued(&self.conn, kinds::DELETE_FOLDER).unwrap();
        assert!(queued.is_empty());
    }

    /// Goes on, and has the folder said to be no longer in the index.
    fn is_refused(&self) {
        let again = start_folder_delete(
            &self.conn,
            self.trips,
            Some(self.contents),
            Some(&self.asked),
        );
        match again {
            Err(err) => assert_eq!(Reason::of(&err), Reason::NotIndexed),
            Ok(done) => panic!("it is not the folder asked about: {done:?}"),
        }
    }

    /// Goes on, and has the folder go with everything in it.
    fn goes(&self) {
        let report = self.go_on().expect("nothing to ask about");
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

/// Runs `test` on a delete to the Recycle Bin and a permanent one, by its question and by Retry,
/// each with a few files, which go inside the command, and enough of them for the queue.
fn each_kept(name: &str, test: impl Fn(&mut Kept)) {
    for by in [By::Question, By::Retry] {
        for contents in [Contents::Trash, Contents::Permanently] {
            for count in [4, kinds::AT_ONCE + 3] {
                eprintln!("{by:?}, {contents:?}, {count} files");
                let own = format!("again-{name}-{by:?}-{contents:?}-{count}").to_lowercase();
                test(&mut Kept::of(by, &own, contents, count));
            }
        }
    }
}

#[test]
fn a_folder_holding_only_files_asked_about_goes_on_without_another_question() {
    each_kept("own", |kept| kept.goes());
}

#[test]
fn a_question_asked_again_covers_the_file_that_had_arrived_and_none_since() {
    each_kept("twice", |kept| {
        for (n, new) in ["new.jpg", "newer.jpg"].into_iter().enumerate() {
            kept.write(new, "a new picture");
            kept.walk();
            kept.asks();
            let before = kept.asked.files.len();
            kept.asked = kept.question(true);
            assert_eq!(kept.asked.files.len(), before + 1, "question {n}");
        }
        kept.goes();
    });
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

        let report = kept.go_on().expect("the index shows nothing new");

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
        let name = format!("again-back-{count}");
        let kept = Kept::of(By::Retry, &name, Contents::Trash, count);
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
fn a_file_edited_since_or_moved_in_by_the_app_asks() {
    each_kept("edited", |kept| {
        kept.write("IMG_1.jpg", "the same picture, edited");
        kept.asks();
        kept.walk();
        kept.asks();
    });
    each_kept("moved-in", |kept| {
        let outside = kept.dir.join("library/new.jpg");
        std::fs::write(&outside, "a new picture").unwrap();
        kept.walk();
        let root = folders::parent(&kept.conn, kept.trips).unwrap().unwrap();
        let new = items::existing_by_disk_name(&kept.conn, root, "new.jpg").unwrap();
        let batch = crate::db::journal::new_batch();
        crate::fs::items::move_items(&kept.conn, &[new.unwrap().id], kept.trips, &batch).unwrap();
        assert!(kept.at("new.jpg").is_file());
        kept.asks();
    });
}

#[test]
fn an_edit_the_listing_does_not_show_asks_once_more_and_then_goes() {
    for (contents, count, twice) in [
        (Contents::Trash, 4, false),
        (Contents::Trash, 4, true),
        (Contents::Permanently, 4, true),
        (Contents::Trash, kinds::AT_ONCE + 3, true),
        (Contents::Permanently, kinds::AT_ONCE + 3, true),
    ] {
        let name = format!("again-linked-{contents:?}-{count}-{twice}").to_lowercase();
        let mut kept = Kept::of(By::Question, &name, contents, count);
        let elsewhere = kept.dir.join("linked.jpg");
        std::fs::hard_link(kept.at("IMG_1.jpg"), &elsewhere).unwrap();
        std::fs::write(&elsewhere, "edited by its other name").unwrap();
        assert_eq!(kept.question(false), kept.asked, "it is listed as it was");
        kept.asks();

        // Opening the file for that answer brought its listing up to date.
        if twice {
            std::fs::write(&elsewhere, "edited by its other name once more").unwrap();
            let listed = kept.question(false);
            assert_ne!(listed, kept.question(true), "it is listed as it was again");
            std::fs::write(&elsewhere, "edited by its other name, a third time").unwrap();
        }
        kept.asked = kept.question(true);
        kept.goes();
    }
}

#[test]
fn a_folder_s_listing_and_each_file_opened_are_read_alike() {
    let (conn, dir, trips, _) = library_to_delete("again-alike", 3);
    let trip = dir.join("library/Trips");
    std::fs::create_dir(trip.join("Día")).unwrap();
    let names = [
        "Día/空.jpg",
        "Día/Ünïcode 🌅.jpg",
        "two  spaces.jpg",
        "none.jpg",
    ];
    for (n, name) in names.into_iter().enumerate() {
        std::fs::write(trip.join(name), "x".repeat(n * 5_000)).unwrap();
    }
    let at = std::time::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    for (n, nanos) in [0, 1, 499_999_900, 500_000_000, 999_999_900]
        .into_iter()
        .enumerate()
    {
        let path = trip.join(format!("time-{n}.jpg"));
        std::fs::write(&path, "timed").unwrap();
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(at + Duration::new(n as u64, nanos))
            .unwrap();
    }
    walk::reconcile(&conn).unwrap();
    std::fs::rename(trip.join("IMG_1.jpg"), trip.join("img_1.JPG")).unwrap();
    std::fs::remove_file(trip.join("IMG_2.jpg")).unwrap();

    let listed = ToDelete::now(&conn, trips, false).unwrap().asked;
    let opened = ToDelete::now(&conn, trips, true).unwrap().asked;

    assert_eq!(listed, opened);
    assert_eq!(listed.files.len(), 12);
    let unseen = listed.files.iter().filter(|file| file.seen.is_none());
    assert_eq!(unseen.count(), 1, "only the one gone");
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
        for file in &mut kept.asked.files {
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

        let report = kept.go_on().expect("nothing to ask about");
        assert!(report.deleted, "{:?}", report.refused);
        assert!(!kept.dir.join("library/2026/Lisbon").exists());
    });
}

#[test]
fn a_folder_whose_drive_went_and_came_back_goes_on_without_a_question() {
    each_kept("there-again", |kept| {
        let (library, away) = (kept.dir.join("library"), kept.dir.join("away"));
        std::fs::rename(&library, &away).unwrap();
        std::fs::rename(&away, &library).unwrap();
        kept.goes();
    });
}

#[test]
fn a_question_asked_with_the_drive_away_is_asked_again_once_it_is_back() {
    for contents in [Contents::Trash, Contents::Permanently] {
        let name = format!("again-asked-away-{contents:?}").to_lowercase();
        let mut kept = Kept::of(By::Question, &name, contents, 4);
        let (library, away) = (kept.dir.join("library"), kept.dir.join("away"));
        std::fs::rename(&library, &away).unwrap();
        kept.asked = kept.question(false);
        assert_eq!(kept.asked.files.len(), 3);
        std::fs::rename(&away, &library).unwrap();
        kept.asks();
        kept.asked = kept.question(true);
        kept.goes();
    }
}

#[test]
fn a_folder_whose_drive_was_away_asks_once_it_or_a_copy_of_it_is_there() {
    each_kept("away", |kept| {
        let library = kept.dir.join("library");
        let away = kept.dir.join("away");
        let backup = kept.dir.join("backup");
        copied_whole(&library, &backup);
        std::fs::rename(&library, &away).unwrap();
        let report = kept.go_on().expect("nothing there to ask about");
        assert!(!report.deleted);
        kept.asked = report.left;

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
fn a_folder_gone_since_is_refused_and_has_no_question() {
    each_kept("gone", |kept| {
        std::fs::remove_dir_all(kept.at("")).unwrap();
        kept.walk();
        kept.is_refused();
        let asked = ToDelete::now(&kept.conn, kept.trips, false);
        assert_eq!(Reason::of(&asked.unwrap_err()), Reason::NotIndexed);
    });
}

#[test]
fn a_file_that_arrives_as_a_delete_waits_for_its_turn_is_asked_about() {
    for (by, contents) in [
        (By::Question, Contents::Trash),
        (By::Question, Contents::Permanently),
        (By::Retry, Contents::Trash),
        (By::Retry, Contents::Permanently),
    ] {
        let name = format!("again-turn-{by:?}-{contents:?}").to_lowercase();
        let kept = Kept::of(by, &name, contents, 4);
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

        let again = kept.go_on();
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
        asked: AskedFolder::default(),
    };
    let report = kept.run(None).unwrap();
    assert_eq!(report.refused.len(), 2, "{:?}", report.refused);
    assert_eq!(
        report.left.files.len(),
        2,
        "the folder that stayed brings its file"
    );
    kept.asked = report.left;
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

#[test]
fn an_empty_folder_that_has_gained_a_file_since_asks_where_it_goes() {
    let (conn, dir, trips, _) = library_to_delete("again-gained", 0);
    let found = ToDelete::now(&conn, trips, false).unwrap();
    assert!(found.asked.files.is_empty() && found.binless.is_empty());
    std::fs::write(dir.join("library/Trips/new.jpg"), "a new picture").unwrap();
    walk::reconcile(&conn).unwrap();

    let deleted = start_folder_delete(&conn, trips, None, Some(&found.asked)).unwrap();
    assert!(matches!(deleted, FolderDeleted::Unasked), "{deleted:?}");
    assert!(start_folder_delete(&conn, trips, None, None).is_err());
    assert!(dir.join("library/Trips/new.jpg").is_file());

    std::fs::remove_file(dir.join("library/Trips/new.jpg")).unwrap();
    walk::reconcile(&conn).unwrap();
    let deleted = start_folder_delete(&conn, trips, None, Some(&found.asked)).unwrap();
    let FolderDeleted::Done { report, .. } = deleted else {
        panic!("an empty folder goes at once: {deleted:?}");
    };
    assert!(report.deleted && !dir.join("library/Trips").exists());
}

#[test]
fn the_question_counts_and_warns_about_the_same_files() {
    use crate::fs::recycle::tests::{Fake, Stand, stand_in_as};
    let (conn, dir, trips, ids) = library_to_delete("again-question", 4);
    for day in ["Day", "Night"] {
        std::fs::create_dir(dir.join("library/Trips").join(day)).unwrap();
        std::fs::write(dir.join("library/Trips").join(day).join("sun.jpg"), "sun").unwrap();
    }
    std::fs::write(dir.join("library/beside.jpg"), "beside").unwrap();
    walk::reconcile(&conn).unwrap();
    let mut bin = Fake::new(Stand::Recycles(dir.join("bin")));
    bin.binless = vec![(dir.join("library/Trips/Day"), "USB Drive (E:)".into())];
    stand_in_as(bin);
    let batch = crate::db::journal::new_batch();
    crate::fs::trash::trash_items(&conn, &ids[..1], &batch).unwrap();

    let ToDelete { asked, binless } = ToDelete::now(&conn, trips, false).unwrap();

    let live = items::live_under(&conn, trips).unwrap();
    assert_eq!(live.len(), 5);
    let uuid = |id: i64| items::file_of(&conn, id).unwrap().unwrap().uuid;
    let mut counted: Vec<String> = asked.files.iter().map(|file| file.uuid.clone()).collect();
    let mut expected: Vec<String> = live.into_iter().map(uuid).collect();
    counted.sort();
    expected.sort();
    assert_eq!(counted, expected);
    assert!(asked.files.iter().all(|file| file.seen.is_some()));
    let [stick] = binless.as_slice() else {
        panic!("one drive has no bin: {binless:?}");
    };
    let [sun] = stick.files.as_slice() else {
        panic!("one file is on it: {stick:?}");
    };
    assert_eq!((sun.name.as_str(), sun.bytes), ("sun.jpg", 3));
    assert!(counted.contains(&uuid(sun.id)));
}

#[test]
fn a_file_added_before_the_answer_goes_to_the_sorting_box_only_with_a_standing_one() {
    for count in [3, kinds::AT_ONCE + 2] {
        let name = format!("again-standing-{count}");
        let (conn, dir, trips, _) = library_to_delete(&name, count);
        let incoming = dir.join("incoming");
        std::fs::create_dir(&incoming).unwrap();
        let source = sources::add(&conn, &incoming, "Incoming", SourceKind::Sorting).unwrap();
        let source_id = source.id;
        let mut kept = Kept {
            conn,
            dir,
            trips,
            contents: Contents::MoveTo { source_id },
            asked: AskedFolder::default(),
        };
        kept.asked = kept.question(false);
        kept.write("new.jpg", "a new picture");
        kept.walk();
        kept.asks();

        let moved = start_folder_delete(&kept.conn, trips, Some(kept.contents), None).unwrap();
        let FolderDeleted::Done { report, .. } = moved else {
            panic!("a move to a sorting source never waits on the queue: {moved:?}");
        };
        assert!(report.deleted, "{report:?}");
        assert!(incoming.join("new.jpg").is_file());
    }
}
