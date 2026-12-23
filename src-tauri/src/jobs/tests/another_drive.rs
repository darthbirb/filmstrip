//! Another drive at the letter of the one a delete was asked about: a second card of the same
//! camera, or a backup stick, put in before the delete's turn or part-way through it.

use super::folder_resumed::{Cut, End, Trip, copied_whole, say_no_time_made};
use super::for_good_resumed::{Ended, Picked};
use super::*;
use crate::commands::folders::{FolderDeleted, start_folder_delete};
use crate::commands::trash::{ItemsGone, start_for_good};
use crate::db::{folders, items};
use crate::fs::folders::asked::{AskedFolder, ToDelete};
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

/// How many files there are at and below a directory.
fn held(dir: &Path) -> usize {
    let is_file = |entry: &walkdir::DirEntry| entry.file_type().is_file();
    walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(is_file)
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
fn picked_named(name: &str) -> Picked {
    drives_read_as(|_, serial| serial);
    Picked::asked(&format!("drive-picked-{name}"))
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
fn delete_permanently_leaves_every_file_of_another_card_put_in_before_its_turn() {
    let picked = picked_named("before");
    let cards = Cards::of(&picked.dir);
    cards.swap();

    let ended = picked.finish();
    assert_eq!(held(&cards.library.join("Trips")), 15);
    none_went(&picked, &ended);
}

#[test]
fn delete_permanently_leaves_the_rest_once_another_card_is_put_in_part_way() {
    let picked = picked_named("part-way");
    let cards = Cards::of(&picked.dir);
    swap_at_turn(5, &cards);

    let ended = picked.finish();
    assert_eq!(held(&cards.library.join("Trips")), 15);
    assert_eq!(held(&cards.first.join("Trips")), 11);
    assert_eq!((ended.deleted, ended.gone), (4, 0));
    all_on_another(&ended.refused, 10);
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
    let picked = picked_named("back");
    pulled(&Cards::of(&picked.dir), 5);
    let ended = picked.finish();
    assert_eq!((ended.deleted, ended.gone, ended.refused.len()), (12, 0, 2));
    assert_eq!(held(&picked.at("")), 3);

    for contents in BOTH {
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
        drives_read_as(reads());
        let picked = Picked::asked(&format!("drive-picked-{name}"));
        let ended = picked.finish();
        assert_eq!((ended.deleted, ended.refused.len()), (14, 0), "{name}");

        for contents in BOTH {
            // The send to the Recycle Bin holds a file by its serial too.
            if contents == Contents::Trash && !["none", "files-otherwise"].contains(&name) {
                continue;
            }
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
        let picked = Picked::asked(&format!("drive-picked-{own}"));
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
    let picked = picked_named("untimed");
    Cards::of(&picked.dir).swap();
    none_went(&picked, &picked.finish());

    for contents in BOTH {
        let trip = folder_named("untimed", contents);
        Cards::of(&trip.dir).swap();
        all_on_another(&trip.finish().report.refused, 13);
    }
}

#[test]
fn a_file_another_card_does_not_hold_is_never_counted_as_gone() {
    for cut in [None, Some(Cut::Closed), Some(Cut::Crashed)] {
        let picked = picked_named("missing");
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

        for contents in BOTH {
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
        let picked = picked_named(&format!("answered-out-{same}"));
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
    let picked = picked_named("answered-other");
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

    let picked = picked_named("moved");
    let into = other_source(&picked.conn, &picked.dir, Contents::Permanently);
    let moved = crate::fs::items::move_items(&picked.conn, &picked.ids[..12], into, &batch);
    assert_eq!(moved.unwrap().refused.len(), 0);
    let ended = picked.finish();
    assert_eq!((ended.deleted, ended.refused.len()), (14, 0));

    for contents in BOTH {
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
        let picked = picked_named("relaunched");
        let cards = Cards::of(&picked.dir);
        picked.cut_after_four(cut);
        relaunch(&picked.conn);
        cards.swap();
        let ended = picked.finish();
        assert_eq!(ended.deleted + ended.gone, 4);
        all_on_another(&ended.refused, 10);

        for contents in BOTH {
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
        let picked = picked_named(&format!("before-build-{same}"));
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
