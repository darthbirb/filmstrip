//! Another drive at the letter of the one a delete was asked about: a second card of the same
//! camera, or a backup stick, put in before the delete's turn or part-way through it.

use super::folder_resumed::{End, Trip, copied_whole, say_no_time_made};
use super::selection_resumed::{Ended, Picked};
use super::*;
use crate::commands::folders::{FolderDeleted, start_folder_delete};
use crate::commands::trash::{ItemsGone, start_for_good};
use crate::db::{folders, items};
use crate::fs::folders::asked::{AskedFolder, ToDelete};
use crate::fs::folders::{DeleteReport, just_after_checking_an_answer};
use crate::fs::recycle::{drives_read_as, tests as bins};
use crate::fs::stayed::Stayed;
use crate::fs::{binless, walk};
use std::cell::Cell;
use std::rc::Rc;

const BOTH: [Contents; 2] = [Contents::Permanently, Contents::Trash];

/// The drive the library is on, and another with a copy of everything on it, each file's name, size
/// and time the same.
#[derive(Clone)]
struct Cards {
    library: PathBuf,
    first: PathBuf,
    second: PathBuf,
    another: Rc<Cell<bool>>,
}

impl Cards {
    /// The two cards, each reading by its own serial.
    fn of(dir: &Path) -> Cards {
        Cards::reading(dir, |another, serial| serial + u64::from(another))
    }

    /// The two cards, each reading as `says` answers: whether it is the second, and its true serial.
    fn reading(dir: &Path, says: impl Fn(bool, u64) -> u64 + 'static) -> Cards {
        let cards = Cards {
            library: dir.join("library"),
            first: dir.join("first card"),
            second: dir.join("second card"),
            another: Rc::default(),
        };
        copied_whole(&cards.library, &cards.second);
        let another = Rc::clone(&cards.another);
        drives_read_as(move |_, serial| says(another.get(), serial));
        cards
    }

    fn pull(&self) {
        std::fs::rename(&self.library, &self.first).unwrap();
    }

    fn put_back(&self) {
        std::fs::rename(&self.first, &self.library).unwrap();
    }

    fn put_in_second(&self) {
        std::fs::rename(&self.second, &self.library).unwrap();
        self.another.set(true);
    }

    fn swap(&self) {
        self.pull();
        self.put_in_second();
    }
}

/// Has each of these happen as this thread asks for that turn of the disk, counted from now on.
fn at_turns(mut then: Vec<(u32, Box<dyn FnOnce()>)>) {
    let mut asked = 0;
    crate::fs::just_after_queueing(move || {
        asked += 1;
        if then.first().is_some_and(|(turn, _)| *turn == asked) {
            then.remove(0).1();
        }
    });
}

fn swap_at_turn(turn: u32, cards: &Cards) {
    let cards = cards.clone();
    at_turns(vec![(turn, Box::new(move || cards.swap()))]);
}

/// How many pictures there are at and below a directory, one held while it is sent among them, but
/// no other program's passing file.
fn held(dir: &Path) -> usize {
    let is_picture = |entry: &walkdir::DirEntry| {
        entry.file_type().is_file() && entry.file_name().to_string_lossy().contains(".jpg")
    };
    walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(is_picture)
        .count()
}

/// Holds these to so many files, each having stayed because another drive is there.
fn all_on_another(refused: &[Stayed], count: usize) {
    assert_eq!(refused.len(), count);
    let other = |row: &Stayed| row.reason == Reason::OtherDrive;
    assert!(refused.iter().all(other), "{refused:?}");
}

/// Holds an end to every one of the 14 files having stayed on another drive, still in the library.
fn none_went(picked: &Picked, ended: &Ended) {
    all_on_another(&ended.refused, 14);
    assert_eq!((ended.deleted, ended.gone), (0, 0));
    let live = |&id: &i64| items::is_live(&picked.conn, id).unwrap();
    assert!(picked.ids.iter().all(live));
}

/// A selection's delete asked about with the first card in.
fn picked_named(name: &str, contents: Contents) -> Picked {
    drives_read_as(|_, serial| serial);
    picked_as_read(name, contents)
}

/// `picked_named` with each drive reading as the test has it.
fn picked_as_read(name: &str, contents: Contents) -> Picked {
    let own = format!("drive-picked-{name}-{contents:?}").to_lowercase();
    Picked::asked(&own, contents)
}

/// A folder's delete asked about with the first card in.
fn folder_named(name: &str, contents: Contents) -> Trip {
    drives_read_as(|_, serial| serial);
    folder_as_read(name, contents)
}

/// `folder_named` with each drive reading as the test has it.
fn folder_as_read(name: &str, contents: Contents) -> Trip {
    let own = format!("drive-folder-{name}-{contents:?}").to_lowercase();
    Trip::asked(&own, contents)
}

fn went(end: &End) -> u32 {
    end.binned + end.report.outright
}

#[test]
fn a_selection_s_delete_leaves_every_file_of_another_card_put_in_before_its_turn() {
    for contents in BOTH {
        let picked = picked_named("before", contents);
        let cards = Cards::of(&picked.dir);
        cards.swap();

        let ended = picked.finish();
        assert_eq!(held(&cards.library.join("Trips")), 15, "{contents:?}");
        none_went(&picked, &ended);
    }
}

#[test]
fn a_selection_s_delete_leaves_the_rest_once_another_card_is_put_in_part_way() {
    for contents in BOTH {
        let picked = picked_named("part-way", contents);
        let cards = Cards::of(&picked.dir);
        swap_at_turn(5, &cards);

        let ended = picked.finish();
        assert_eq!(held(&cards.library.join("Trips")), 15, "{contents:?}");
        assert_eq!(held(&cards.first.join("Trips")), 11);
        assert_eq!((ended.deleted, ended.gone), (4, 0));
        all_on_another(&ended.refused, 10);
    }
}

#[test]
fn a_folder_delete_leaves_every_file_of_another_card_put_in_before_its_turn() {
    for contents in BOTH {
        let trip = folder_named("before", contents);
        let cards = Cards::of(&trip.dir);
        cards.swap();

        let end = trip.finish();
        assert_eq!(held(&trip.at("")), 13, "{contents:?}");
        assert!(!end.report.deleted && trip.is_live());
        assert_eq!(end.counts(), (0, 0, 0, 13));
        all_on_another(&end.report.refused, 13);
    }
}

#[test]
fn a_folder_delete_leaves_the_rest_once_another_card_is_put_in_part_way_and_retry_asks() {
    for contents in BOTH {
        let trip = folder_named("part-way", contents);
        let cards = Cards::of(&trip.dir);
        swap_at_turn(6, &cards);

        let end = trip.finish();
        assert_eq!(held(&trip.at("")), 13, "{contents:?}");
        assert_eq!(held(&cards.first.join("Trips")), 9);
        assert!(!end.report.deleted && trip.is_live());
        assert_eq!((went(&end), end.gone), (4, 0));
        all_on_another(&end.report.refused, 9);

        assert_eq!(end.report.left.files, [], "Retry asks about each");
        let left = Some(&end.report.left);
        let again = start_folder_delete(&trip.conn, trip.trips, Some(contents), left).unwrap();
        assert!(matches!(again, FolderDeleted::Unasked), "{again:?}");
        assert_eq!(held(&trip.at("")), 13);
    }
}

#[test]
fn a_folder_emptied_from_one_card_leaves_the_empty_folders_of_another() {
    for contents in BOTH {
        for relaunched in [false, true] {
            let trip = folder_named(&format!("emptied-{relaunched}"), contents);
            let cards = Cards::of(&trip.dir);
            for file in walkdir::WalkDir::new(&cards.second).into_iter().flatten() {
                if file.file_type().is_file() {
                    std::fs::remove_file(file.path()).unwrap();
                }
            }
            let mut left = 13;
            if relaunched {
                trip.cut_after(4, Cut::Closed);
                relaunch(&trip.conn);
                left -= 4;
            }
            // One turn looks at the folder, one takes each file, and the last the folder.
            swap_at_turn(left + 2, &cards);

            let end = trip.finish();
            assert_eq!(went(&end), 13);
            assert!(trip.at("Day").is_dir(), "{contents:?}");
            assert!(!end.report.deleted && trip.is_live());
            all_on_another(&end.report.refused, 1);
            assert_eq!(end.report.refused[0].name, "Trips");
        }
    }
}

#[test]
fn a_delete_goes_on_once_its_own_card_is_put_back() {
    let pulled = |cards: &Cards, first: u32| {
        let (out, back) = (cards.clone(), cards.clone());
        at_turns(vec![
            (first, Box::new(move || out.pull())),
            (first + 2, Box::new(move || back.put_back())),
        ]);
    };
    for contents in BOTH {
        let picked = picked_named("back", contents);
        pulled(&Cards::of(&picked.dir), 5);
        let ended = picked.finish();
        assert_eq!((ended.deleted, ended.gone, ended.refused.len()), (12, 0, 2));
        assert_eq!(held(&picked.at("")), 3, "{contents:?}");

        let trip = folder_named("back", contents);
        pulled(&Cards::of(&trip.dir), 6);
        let end = trip.finish();
        assert_eq!((went(&end), end.report.refused.len()), (11, 2));
        let offline = |row: &Stayed| matches!(row.reason, Reason::Offline { .. });
        assert!(end.report.refused.iter().all(offline));
        assert_eq!(held(&trip.at("")), 2, "{contents:?}");
    }
}

/// What a drive that cannot be told from another by its serial reads as, at each look.
type Reads = fn() -> Box<dyn FnMut(&Path, u64) -> u64>;

#[test]
fn a_delete_takes_every_file_on_a_drive_whose_serial_tells_nothing() {
    let ways: [(&str, Reads); 4] = [
        ("none", || Box::new(|_, _| 0)),
        ("another-each-look", || {
            let mut looks = 0;
            Box::new(move |_, _| {
                looks += 1;
                looks
            })
        }),
        ("two-in-turn", || {
            let mut looks = 0;
            Box::new(move |_, serial| {
                looks += 1;
                serial + looks % 2
            })
        }),
        ("files-otherwise", || {
            Box::new(|path, serial| if path.is_dir() { serial } else { 0 })
        }),
    ];
    for (name, reads) in ways {
        for contents in BOTH {
            // The send to the Recycle Bin holds a file by its serial too.
            if contents == Contents::Trash && !["none", "files-otherwise"].contains(&name) {
                continue;
            }
            drives_read_as(reads());
            let picked = picked_as_read(name, contents);
            let ended = picked.finish();
            assert_eq!((ended.deleted, ended.refused.len()), (14, 0), "{name}");

            let trip = folder_as_read(name, contents);
            let end = trip.finish();
            assert!(end.report.deleted, "{name}: {:?}", end.report.refused);
            assert_eq!(went(&end), 13);
        }
    }
}

#[test]
fn a_card_that_gives_no_serial_is_told_from_one_that_does() {
    for first_gives in [true, false] {
        let own = if first_gives { "had-one" } else { "has-one" };
        let reads = move |another: bool, serial| {
            if another == first_gives { 0 } else { serial }
        };
        drives_read_as(move |_, serial| reads(false, serial));
        let picked = picked_as_read(own, Contents::Permanently);
        Cards::reading(&picked.dir, reads).swap();
        none_went(&picked, &picked.finish());

        drives_read_as(move |_, serial| reads(false, serial));
        let trip = folder_as_read(own, Contents::Permanently);
        Cards::reading(&trip.dir, reads).swap();
        all_on_another(&trip.finish().report.refused, 13);
    }
}

#[test]
fn another_card_is_told_apart_where_no_directory_says_when_it_was_made() {
    say_no_time_made(false);
    for contents in BOTH {
        let picked = picked_named("untimed", contents);
        Cards::of(&picked.dir).swap();
        none_went(&picked, &picked.finish());

        let trip = folder_named("untimed", contents);
        Cards::of(&trip.dir).swap();
        all_on_another(&trip.finish().report.refused, 13);
    }
}

#[test]
fn a_file_another_card_does_not_hold_is_never_counted_as_gone() {
    for cut in [None, Some(Cut::Closed), Some(Cut::Crashed)] {
        for contents in BOTH {
            let picked = picked_named("missing", contents);
            let cards = Cards::of(&picked.dir);
            std::fs::remove_file(cards.second.join("Trips/IMG_9.jpg")).unwrap();
            if let Some(cut) = cut {
                picked.cut_after_four(cut);
                relaunch(&picked.conn);
            }
            cards.swap();
            let ended = picked.finish();
            assert!(items::is_live(&picked.conn, picked.ids[9]).unwrap());
            let went = if cut.is_some() { 4 } else { 0 };
            assert_eq!((ended.deleted + ended.gone) as usize, went, "{cut:?}");
            all_on_another(&ended.refused, 14 - went);

            let trip = folder_named("missing", contents);
            let cards = Cards::of(&trip.dir);
            std::fs::remove_file(cards.second.join("Trips/IMG_9.jpg")).unwrap();
            if let Some(cut) = cut {
                trip.cut_after(4, cut);
                relaunch(&trip.conn);
            }
            cards.swap();
            let end = trip.finish();
            assert!(items::is_live(&trip.conn, trip.ids[9]).unwrap());
            all_on_another(&end.report.refused, 13 - went);
        }
    }
}

/// What the question of a permanent delete of these files names.
fn question(conn: &Connection, ids: &[i64]) -> Vec<AskedDrive> {
    let drives = binless::among(conn, ids).unwrap().into_iter();
    drives
        .map(|named| {
            // To the window and back, as the answer brings it.
            let sent = serde_json::to_value(&named).unwrap();
            serde_json::from_value(sent).unwrap()
        })
        .collect()
}

/// Takes the delete a harness queued off the queue, for the test to queue its own.
fn unqueued(conn: &Connection) {
    conn.execute("DELETE FROM job", []).unwrap();
}

#[test]
fn delete_permanently_answered_with_the_card_out_takes_only_the_files_of_that_card() {
    for same in [true, false] {
        let picked = picked_named(&format!("answered-out-{same}"), Contents::Permanently);
        unqueued(&picked.conn);
        let cards = Cards::of(&picked.dir);
        let asked = question(&picked.conn, &picked.ids);
        cards.pull();
        let started = start_for_good(&picked.conn, &picked.ids, &asked).unwrap();
        assert!(matches!(started, ItemsGone::Started { .. }));
        if same {
            cards.put_back();
            let ended = picked.finish();
            assert_eq!((ended.deleted, ended.refused.len()), (14, 0));
        } else {
            cards.put_in_second();
            none_went(&picked, &picked.finish());
        }
    }
}

#[test]
fn delete_permanently_answered_with_another_card_in_leaves_every_file() {
    let picked = picked_named("answered-other", Contents::Permanently);
    unqueued(&picked.conn);
    let cards = Cards::of(&picked.dir);
    let asked = question(&picked.conn, &picked.ids);
    cards.swap();

    let few = start_for_good(&picked.conn, &picked.ids[..3], &asked).unwrap();
    let ItemsGone::Done { report } = few else {
        panic!("three go inside the command: {few:?}");
    };
    assert_eq!(report.deleted, 0);
    all_on_another(&report.refused, 3);

    start_for_good(&picked.conn, &picked.ids, &asked).unwrap();
    none_went(&picked, &picked.finish());
    assert_eq!(held(&picked.at("")), 15);
}

#[test]
fn a_folder_delete_answered_or_retried_with_the_card_out_takes_only_the_files_of_that_card() {
    for contents in BOTH {
        for same in [true, false] {
            let trip = folder_named(&format!("answered-out-{same}"), contents);
            unqueued(&trip.conn);
            let cards = Cards::of(&trip.dir);
            let asked = ToDelete::now(&trip.conn, trip.trips, false).unwrap().asked;
            cards.pull();
            answered(&trip, &asked);
            if same {
                cards.put_back();
                assert!(trip.finish().report.deleted);
            } else {
                cards.put_in_second();
                all_on_another(&trip.finish().report.refused, 13);
                assert_eq!(held(&trip.at("")), 13);
            }
        }
    }
}

#[test]
fn a_folder_delete_asked_with_the_card_out_leaves_whatever_is_there_at_its_turn() {
    for contents in BOTH {
        let trip = folder_named("asked-out", contents);
        unqueued(&trip.conn);
        let cards = Cards::of(&trip.dir);
        cards.pull();
        let asked = ToDelete::now(&trip.conn, trip.trips, false).unwrap().asked;
        answered(&trip, &asked);
        cards.put_in_second();

        let end = trip.finish();
        assert_eq!(held(&trip.at("")), 13);
        let changed = |row: &Stayed| row.reason == Reason::Changed;
        assert!(end.report.refused.iter().all(changed));
        assert_eq!(end.report.refused.len(), 13);
        assert_eq!(end.report.left.files, [], "Retry asks about each");
    }
}

#[test]
fn retry_pressed_with_every_file_out_of_reach_leaves_whatever_is_there_at_its_turn() {
    for contents in BOTH {
        let trip = folder_named("retried-out", contents);
        let cards = Cards::of(&trip.dir);
        cards.pull();
        let left = trip.finish().report.left;
        assert_eq!(left.files.len(), 13);
        assert!(left.files.iter().all(|file| file.seen.is_none()));
        answered(&trip, &left);
        cards.put_back();

        let end = trip.finish();
        assert_eq!(held(&trip.at("")), 13);
        let changed = |row: &Stayed| row.reason == Reason::Changed;
        assert!(end.report.refused.iter().all(changed));
        assert_eq!(end.report.left.files, [], "Retry asks about each");
    }
}

fn answered(trip: &Trip, asked: &AskedFolder) {
    let started = start_folder_delete(&trip.conn, trip.trips, Some(trip.contents), Some(asked));
    let started = started.unwrap();
    assert!(matches!(started, FolderDeleted::Started { .. }));
}

/// Has the drive read as another once two files have been looked at to be deleted.
fn another_after_two_files() {
    let mut files = 0;
    drives_read_as(move |path, serial| {
        files += u32::from(path.is_file());
        serial + u64::from(files > 2)
    });
}

#[test]
fn a_delete_inside_the_command_leaves_the_rest_once_another_card_is_in() {
    let (conn, dir, trips, ids) = library_to_delete("drive-command", 6);
    trips_on_a_stick(&dir);
    another_after_two_files();
    let done = start_for_good(&conn, &ids[..3], &[]).unwrap();
    let ItemsGone::Done { report } = done else {
        panic!("three go inside the command: {done:?}");
    };
    assert_eq!(report.deleted, 2);
    all_on_another(&report.refused, 1);

    drives_read_as(|_, serial| serial);
    another_after_two_files();
    let done = start_folder_delete(&conn, trips, Some(Contents::Permanently), None).unwrap();
    let FolderDeleted::Done { report, .. } = done else {
        panic!("four go inside the command: {done:?}");
    };
    assert_eq!((report.deleted, report.outright), (false, 2));
    all_on_another(&report.refused, 2);
    assert_eq!(on_disk(&dir, 6), 2);
}

#[test]
fn a_folder_emptied_inside_the_command_stays_once_another_card_is_in() {
    for contents in BOTH {
        drives_read_as(|_, serial| serial);
        let name = format!("drive-command-emptied-{contents:?}").to_lowercase();
        let (conn, dir, trips, _) = library_to_delete(&name, 6);
        if contents == Contents::Permanently {
            trips_on_a_stick(&dir);
        }
        let at = dir.join("library/Trips");
        let emptied = at.clone();
        drives_read_as(move |_, serial| serial + u64::from(held(&emptied) == 0));

        let done = start_folder_delete(&conn, trips, Some(contents), None).unwrap();
        let FolderDeleted::Done { report, .. } = done else {
            panic!("six go inside the command: {done:?}");
        };
        assert!(at.is_dir(), "{contents:?}");
        assert_eq!(held(&at), 0);
        assert!(!report.deleted && folders::is_live(&conn, trips).unwrap());
        all_on_another(&report.refused, 1);
        assert_eq!(report.refused[0].name, "Trips");
    }
}

#[test]
fn a_folder_delete_inside_the_command_leaves_a_card_put_in_once_its_answer_was_checked() {
    for contents in BOTH {
        drives_read_as(|_, serial| serial);
        let name = format!("drive-command-checked-{contents:?}").to_lowercase();
        let (conn, dir, trips, _) = library_to_delete(&name, 4);
        if contents == Contents::Permanently {
            trips_on_a_stick(&dir);
        }
        let cards = Cards::of(&dir);
        cards.pull();
        let asked = ToDelete::now(&conn, trips, false).unwrap().asked;
        just_after_checking_an_answer(move || cards.put_in_second());

        let done = start_folder_delete(&conn, trips, Some(contents), Some(&asked)).unwrap();
        let FolderDeleted::Done { report, .. } = done else {
            panic!("four go inside the command: {done:?}");
        };
        assert_eq!(on_disk(&dir, 4), 4, "{contents:?}");
        assert!(!report.deleted && folders::is_live(&conn, trips).unwrap());
        assert_eq!((report.refused.len(), report.outright), (4, 0));
    }
}

#[cfg(windows)]
#[test]
fn a_permanent_delete_through_the_older_call_takes_every_file() {
    crate::fs::recycle::deletes_the_older_way();
    let picked = picked_named("older", Contents::Permanently);
    let ended = picked.finish();
    assert_eq!((ended.deleted, ended.refused.len()), (14, 0));
    assert_eq!(held(&picked.at("")), 1);

    let trip = folder_named("older", Contents::Permanently);
    let end = trip.finish();
    assert!(end.report.deleted, "{:?}", end.report.refused);
    assert_eq!(end.report.outright, 13);
    assert!(!trip.dir.join("library/Trips").exists());
}

#[cfg(windows)]
#[test]
fn a_permanent_delete_through_the_older_call_leaves_the_rest_once_another_card_is_in() {
    crate::fs::recycle::deletes_the_older_way();
    let picked = picked_named("older-swapped", Contents::Permanently);
    let cards = Cards::of(&picked.dir);
    swap_at_turn(5, &cards);
    let ended = picked.finish();
    assert_eq!(ended.deleted, 4);
    all_on_another(&ended.refused, 10);
    assert_eq!(held(&cards.library.join("Trips")), 15);
    assert_eq!(held(&cards.first.join("Trips")), 11);
}

/// Trips, or Trips/Day in it, kept elsewhere since the last walk with a junction left in its place,
/// through which no directory's mark is read.
#[cfg(windows)]
struct Linked {
    conn: Connection,
    dir: PathBuf,
    trips: i64,
    contents: Contents,
    /// How many files Trips holds, those in Day among them.
    whole: usize,
    link: PathBuf,
    kept: PathBuf,
}

#[cfg(windows)]
impl Linked {
    /// Runs `test` on a delete to the Recycle Bin and a permanent one, each with a few files, which go
    /// inside the command, and enough of them for the queue. They are directly in `files_in`, and `at`
    /// is the junction; there is a Day, holding sun.jpg too, only when it is that.
    fn each(name: &str, files_in: &str, at: &str, test: impl Fn(&Linked)) {
        for contents in BOTH {
            for count in [4, kinds::AT_ONCE + 2] {
                eprintln!("{name}: {contents:?}, {count} files");
                drives_read_as(|_, serial| serial);
                let own = format!("drive-linked-{name}-{contents:?}-{count}").to_lowercase();
                let (conn, dir, trips, _) = library_to_delete(&own, count);
                if contents == Contents::Permanently {
                    trips_on_a_stick(&dir);
                }
                let library = dir.join("library");
                let has_day = at == "Trips/Day";
                if has_day {
                    std::fs::create_dir(library.join(at)).unwrap();
                    std::fs::write(library.join("Trips/Day/sun.jpg"), "bytes").unwrap();
                }
                for n in 0..count {
                    let file = format!("IMG_{n}.jpg");
                    let into = library.join(files_in).join(&file);
                    std::fs::rename(library.join("Trips").join(file), into).unwrap();
                }
                walk::reconcile(&conn).unwrap();
                let (link, kept) = (library.join(at), dir.join("elsewhere"));
                std::fs::rename(&link, &kept).unwrap();
                crate::testing::junction(&link, &kept);
                test(&Linked {
                    conn,
                    dir,
                    trips,
                    contents,
                    whole: count + usize::from(has_day),
                    link,
                    kept,
                });
            }
        }
    }

    fn question(&self) -> AskedFolder {
        ToDelete::now(&self.conn, self.trips, false).unwrap().asked
    }

    /// Answers the question and runs the delete to its end.
    fn answer(&self, asked: &AskedFolder) -> DeleteReport {
        let contents = Some(self.contents);
        match start_folder_delete(&self.conn, self.trips, contents, Some(asked)).unwrap() {
            FolderDeleted::Done { report, .. } => *report,
            FolderDeleted::Started { .. } => {
                let (said, heard) = mpsc::channel();
                let inner = Arc::new(hearing_deletes(&self.dir, said));
                let done = run_here(&inner, &self.dir);
                assert!(matches!(done, worker::Done::Finished));
                let Deleted::Folder { report, .. } = heard.try_recv().unwrap() else {
                    panic!("a folder was deleted");
                };
                report
            }
            FolderDeleted::Unasked => panic!("it holds only what it was asked about"),
        }
    }

    /// Holds the junction and the directory it leads to to be where they were, with no file left.
    fn stands_emptied(&self) {
        let link = std::fs::symlink_metadata(&self.link).unwrap();
        assert!(link.file_type().is_symlink());
        crate::fs::settles_to(&self.kept, &[]);
        let still = std::fs::canonicalize(&self.kept).unwrap();
        assert_eq!(std::fs::canonicalize(&self.link).unwrap(), still);
    }
}

#[cfg(windows)]
#[test]
fn a_folder_whose_directory_is_a_junction_goes_as_asked() {
    Linked::each("whole", "Trips", "Trips", |linked| {
        let report = linked.answer(&linked.question());
        assert!(report.deleted, "{:?}", report.refused);
        assert_eq!(report.refused, []);
        assert!(!folders::is_live(&linked.conn, linked.trips).unwrap());
        linked.stands_emptied();
    });
}

#[cfg(windows)]
#[test]
fn a_linked_subfolder_on_a_drive_of_its_own_goes_with_the_rest() {
    for files_in in ["Trips", "Trips/Day"] {
        let name = format!("day-{}", files_in.len());
        Linked::each(&name, files_in, "Trips/Day", |linked| {
            let link = linked.link.clone();
            drives_read_as(move |path, serial| serial + u64::from(path.starts_with(&link)));
            let report = linked.answer(&linked.question());
            // The index shows no link, so it keeps the folder as any file not shown does.
            let [stayed] = report.refused.as_slice() else {
                panic!("the folder alone stayed: {:?}", report.refused);
            };
            let day = Reason::Holds {
                name: "Day".into(),
                more: 0,
            };
            assert_eq!((stayed.name.as_str(), &stayed.reason), ("Trips", &day));
            assert_eq!(held(&linked.dir.join("library")), 0);
            linked.stands_emptied();
        });
    }
}

#[cfg(windows)]
#[test]
fn another_card_where_a_junction_leads_keeps_its_files() {
    for at in ["Trips", "Trips/Day"] {
        // Before the answer, before the delete's first turn, and once four files have gone.
        for turn in [0, 1, 6] {
            let name = format!("another-{}-{turn}", at.len());
            Linked::each(&name, "Trips", at, |linked| {
                if turn == 6 && linked.whole <= kinds::AT_ONCE {
                    return;
                }
                let another = Rc::new(Cell::new(false));
                let (link, now) = (linked.link.clone(), Rc::clone(&another));
                drives_read_as(move |path, serial| {
                    serial + u64::from(now.get() && path.starts_with(&link))
                });
                let asked = linked.question();
                if turn == 0 {
                    another.set(true);
                }
                at_turns(vec![(turn, Box::new(move || another.set(true)))]);

                let report = linked.answer(&asked);
                let stay = match (at, turn) {
                    ("Trips/Day", _) => 1,
                    (_, 6) => linked.whole - 4,
                    _ => linked.whole,
                };
                assert_eq!(held(&linked.kept), stay);
                all_on_another(&report.refused, stay);
                assert!(!report.deleted);
            });
        }
    }
}

#[cfg(windows)]
#[test]
fn retry_on_a_folder_that_is_a_junction_takes_no_file_of_another_card() {
    Linked::each("retry", "Trips", "Trips", |linked| {
        let open: Vec<_> = (0..linked.whole)
            .map(|n| crate::testing::open_alone(&linked.kept.join(format!("IMG_{n}.jpg"))))
            .collect();
        let left = linked.answer(&linked.question()).left;
        drop(open);
        assert_eq!(left.files.len(), linked.whole);

        drives_read_as(|_, serial| serial + 1);
        let report = linked.answer(&left);
        all_on_another(&report.refused, linked.whole);
        assert_eq!(held(&linked.kept), linked.whole);

        drives_read_as(|_, serial| serial);
        assert!(linked.answer(&left).deleted);
        linked.stands_emptied();
    });
}

#[test]
fn files_the_app_moved_to_a_source_on_another_drive_go_from_there_as_asked() {
    let other_source = |conn: &Connection, dir: &Path, contents: Contents| {
        let root = dir.join("other source");
        std::fs::create_dir_all(&root).unwrap();
        sources::add(conn, &root, "Other", SourceKind::Library).unwrap();
        walk::reconcile(conn).unwrap();
        let mut bin = bins::Fake::new(bins::Stand::Recycles(dir.join("bin")));
        if contents == Contents::Permanently {
            bin.binless = ["library/Trips", "other source"]
                .map(|at| (dir.join(at), "USB Drive (E:)".into()))
                .into();
        }
        bins::stand_in_as(bin);
        drives_read_as(|path, serial| {
            serial + u64::from(path.to_string_lossy().contains("other source"))
        });
        folders::source_root_folder(conn, 2).unwrap()
    };
    let batch = crate::db::journal::new_batch();

    for contents in BOTH {
        let picked = picked_named("moved", contents);
        let into = other_source(&picked.conn, &picked.dir, contents);
        let moved = crate::fs::items::move_items(&picked.conn, &picked.ids[..12], into, &batch);
        assert_eq!(moved.unwrap().refused.len(), 0);
        let ended = picked.finish();
        assert_eq!((ended.deleted, ended.refused.len()), (14, 0));

        let trip = folder_named("moved", contents);
        let into = other_source(&trip.conn, &trip.dir, contents);
        assert!(crate::fs::folders::move_into(&trip.conn, trip.trips, into, &batch).unwrap());
        let end = trip.finish();
        assert!(end.report.deleted, "{:?}", end.report.refused);
        assert_eq!(went(&end), 13);
    }
}

#[test]
fn a_delete_going_on_at_a_launch_names_another_drive_as_the_reason() {
    for cut in [Cut::Closed, Cut::Crashed] {
        for contents in BOTH {
            let picked = picked_named("relaunched", contents);
            let cards = Cards::of(&picked.dir);
            picked.cut_after_four(cut);
            relaunch(&picked.conn);
            cards.swap();
            let ended = picked.finish();
            assert_eq!(ended.deleted + ended.gone, 4);
            all_on_another(&ended.refused, 10);

            let trip = folder_named("relaunched", contents);
            let cards = Cards::of(&trip.dir);
            trip.cut_after(4, cut);
            relaunch(&trip.conn);
            cards.swap();
            let end = trip.finish();
            all_on_another(&end.report.refused, 9);
            assert_eq!(held(&trip.at("")), 13);
        }
    }
}

#[test]
fn a_job_of_the_build_before_goes_on_by_its_directories_alone() {
    for same in [true, false] {
        let picked = picked_named(&format!("before-build-{same}"), Contents::Permanently);
        let cards = Cards::of(&picked.dir);
        let kept = "UPDATE job SET payload = json_remove(payload, '$.on', '$.known.drives')";
        picked.conn.execute(kept, []).unwrap();
        relaunch(&picked.conn);
        if !same {
            cards.swap();
        }
        let ended = picked.finish();
        let went = if same { 14 } else { 0 };
        assert_eq!(
            (ended.deleted, ended.refused.len()),
            (went, 14 - went as usize)
        );

        for contents in BOTH {
            let trip = folder_named(&format!("before-build-{same}"), contents);
            let cards = Cards::of(&trip.dir);
            trip.conn.execute(kept, []).unwrap();
            relaunch(&trip.conn);
            if !same {
                cards.swap();
            }
            let end = trip.finish();
            assert_eq!(end.report.deleted, same, "{:?}", end.report.refused);
        }
    }
}

/// Files directly in a source whose top folder is a junction: a restart cannot say which directory
/// they were in, and nothing else keeps them.
#[cfg(windows)]
#[test]
fn files_directly_in_a_source_that_is_a_junction_stay_only_after_a_restart() {
    for relaunched in [false, true] {
        let dir = crate::testing::scratch("queue", &format!("drive-junction-{relaunched}"));
        std::fs::create_dir_all(dir.join("real")).unwrap();
        for n in 0..12 {
            std::fs::write(dir.join(format!("real/IMG_{n}.jpg")), "bytes").unwrap();
        }
        crate::testing::junction(&dir.join("library"), &dir.join("real"));
        let mut conn = db::open(&dir.join("library.db")).unwrap();
        db::migrate(&mut conn).unwrap();
        sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
        walk::reconcile(&conn).unwrap();
        let top = folders::source_root_folder(&conn, 1).unwrap();
        let ids = items::live_under(&conn, top).unwrap();
        assert_eq!(ids.len(), 12);
        let mut bin = bins::Fake::new(bins::Stand::Recycles(dir.join("bin")));
        bin.binless = vec![(dir.join("library"), "USB Drive (E:)".into())];
        bins::stand_in_as(bin);

        enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
        if relaunched {
            relaunch(&conn);
        }
        let (said, heard) = mpsc::channel();
        let inner = Arc::new(hearing_deletes(&dir, said));
        assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
        let Deleted::ForGood { report, .. } = heard.try_recv().unwrap() else {
            panic!("files were deleted permanently");
        };
        let left = if relaunched { 12 } else { 0 };
        assert_eq!(held(&dir.join("real")), left, "{:?}", report.refused);
    }
}
