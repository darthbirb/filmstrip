//! A folder's delete that stops once some of what it held has gone: a small one, inside the command,
//! and, where the two share how the folder itself goes, one on the queue.

use super::*;
use crate::commands::folders::{FolderDeleted, start_folder_delete};
use crate::db::{folders, items};
use crate::fs::acts::{Act, Batch};
use crate::fs::folders::DeleteReport;
use crate::fs::folders::asked::AskedFolder;
use crate::fs::{undo, walk};
use crate::testing::open_alone;

/// Trips holding IMG_0.jpg on, Day/sun.jpg and Night/stars.jpg, beside a Sorting Box.
pub(super) struct Trip {
    pub(super) conn: Connection,
    pub(super) dir: PathBuf,
    pub(super) trips: i64,
    /// The files in Trips itself, in the order a delete to the Trash takes them, first of all.
    pub(super) ids: Vec<i64>,
    contents: Contents,
}

/// What Trips holds when small.
const FILES: [&str; 5] = [
    "Day/sun.jpg",
    "IMG_0.jpg",
    "IMG_1.jpg",
    "IMG_2.jpg",
    "Night/stars.jpg",
];

/// What the command answered, or the queue once it was done.
#[derive(Debug)]
pub(super) struct End {
    batch: Option<Batch>,
    pub(super) report: DeleteReport,
    stopped: Option<Reason>,
}

impl Trip {
    fn asked(name: &str, how: &str) -> Trip {
        Trip::holding(name, how, 3)
    }

    /// Trips with `count` files of its own.
    pub(super) fn holding(name: &str, how: &str, count: usize) -> Trip {
        let (conn, dir, trips, mut ids) = library_to_delete(name, count);
        ids.sort_unstable();
        for (folder, file) in [("Day", "sun.jpg"), ("Night", "stars.jpg")] {
            let inside = dir.join("library/Trips").join(folder);
            std::fs::create_dir(&inside).unwrap();
            std::fs::write(inside.join(file), "bytes").unwrap();
        }
        let incoming = dir.join("incoming");
        std::fs::create_dir(&incoming).unwrap();
        let sorting = sources::add(&conn, &incoming, "Incoming", SourceKind::Sorting).unwrap();
        walk::reconcile(&conn).unwrap();
        let contents = match how {
            "trash" => Contents::Trash,
            "permanently" => {
                trips_on_a_stick(&dir);
                Contents::Permanently
            }
            _ => Contents::MoveTo {
                source_id: sorting.id,
            },
        };
        Trip {
            conn,
            dir,
            trips,
            ids,
            contents,
        }
    }

    pub(super) fn at(&self, path: &str) -> PathBuf {
        self.dir.join("library/Trips").join(path)
    }

    fn on_disk(&self) -> Vec<&'static str> {
        let there = |path: &&str| self.at(path).is_file();
        FILES.into_iter().filter(there).collect()
    }

    pub(super) fn is_live(&self) -> bool {
        folders::is_live(&self.conn, self.trips).unwrap()
    }

    fn try_to_delete(&self, left: Option<&AskedFolder>) -> Result<End> {
        let small = self.ids.len() < kinds::AT_ONCE;
        match start_folder_delete(&self.conn, self.trips, Some(self.contents), left)? {
            FolderDeleted::Done {
                batch,
                report,
                stopped,
            } if small => Ok(End {
                batch,
                report: *report,
                stopped,
            }),
            FolderDeleted::Started { .. } if !small => Ok(self.end_on_the_queue()),
            other => panic!("neither inside the command nor on the queue as it should: {other:?}"),
        }
    }

    fn end_on_the_queue(&self) -> End {
        let (said, heard) = mpsc::channel();
        let inner = Arc::new(hearing_deletes(&self.dir, said));
        let done = run_here(&inner, &self.dir);
        assert!(matches!(done, worker::Done::Finished));
        let Deleted::Folder {
            batch,
            report,
            stopped,
            ..
        } = heard.try_recv().unwrap()
        else {
            panic!("a folder was deleted");
        };
        End {
            batch,
            report,
            stopped,
        }
    }

    pub(super) fn delete(&self) -> End {
        self.try_to_delete(None).expect("it says what went")
    }

    fn name_of(&self, id: i64) -> String {
        items::file_of(&self.conn, id).unwrap().unwrap().disk_name
    }

    /// Has the index lose the name of a file, so no read of its row succeeds; gives it back.
    fn name_unreadable(&self, id: i64) -> impl Fn() + '_ {
        let name = move |to: &str| {
            let named = format!("UPDATE item SET disk_name = {to} WHERE id = {id}");
            assert_eq!(self.conn.execute(&named, []).unwrap(), 1);
        };
        let was = self.name_of(id);
        name("x'00'");
        move || name(&format!("'{was}'"))
    }

    /// Has the table be gone from the index just before the folder itself is taken away.
    fn unreadable_as_it_goes(&self, table: &'static str) {
        let db_path = self.dir.join("library.db");
        let mut done = false;
        crate::fs::just_before_taking_away(move |at| {
            if at.ends_with("Trips") && !std::mem::replace(&mut done, true) {
                let gone = format!("ALTER TABLE {table} RENAME TO {table}_unreadable");
                db::open(&db_path).unwrap().execute_batch(&gone).unwrap();
            }
        });
    }

    fn readable_again(&self, table: &str) {
        let back = format!("ALTER TABLE {table}_unreadable RENAME TO {table}");
        self.conn.execute_batch(&back).unwrap();
    }

    /// Checks that `count` files went as asked, and that the folder stayed.
    fn went(&self, end: &End, count: u32) {
        let binned = end.batch.as_ref().map_or(0, |batch| batch.files);
        let counted = match self.contents {
            Contents::Permanently => (0, count),
            _ => (count, 0),
        };
        assert_eq!((binned, end.report.outright), counted, "{end:?}");
        assert_eq!(self.on_disk().len(), 5 - count as usize);
        assert!(!end.report.deleted);
        assert!(self.at("").is_dir() && self.is_live());
    }

    /// Undoes the delete, and has all it can bring back where it was.
    fn undone(&self, end: &End) {
        let Some(batch) = &end.batch else {
            assert_eq!(self.contents, Contents::Permanently);
            assert_eq!(undo::undo_last(&self.conn).unwrap(), None);
            return;
        };
        let back = undo::undo_batch(&self.conn, &batch.batch_id).unwrap();
        assert_eq!(back.files_back, batch.files, "{back:?}");
        assert_eq!(back.stayed, []);
        assert_eq!(self.on_disk(), FILES);
        let live = items::live_under(&self.conn, self.trips).unwrap();
        assert_eq!(live.len(), 5);
    }

    /// Checks that every file went, and that Trips has the subfolders it had as the delete began.
    fn kept_its_subfolders(&self, end: &End) {
        let binned = end.batch.as_ref().map_or(0, |batch| batch.files);
        assert_eq!((binned + end.report.outright) as usize, self.ids.len() + 2);
        assert!(!end.report.deleted && self.is_live());
        let mut there: Vec<_> = walkdir::WalkDir::new(self.at(""))
            .min_depth(1)
            .into_iter()
            .map(|entry| entry.unwrap().path().to_owned())
            .collect();
        there.sort();
        let had = ["Day", "New", "New/Empty", "Night"].map(|path| self.at(path));
        assert_eq!(there, had);
    }

    /// Undoes the delete, and has each file back but no subfolder that was gone before it.
    fn undone_without_drafts(&self, end: &End) {
        let Some(batch) = &end.batch else {
            assert_eq!(self.contents, Contents::Permanently);
            return;
        };
        let back = undo::undo_batch(&self.conn, &batch.batch_id).unwrap();
        assert_eq!((back.files_back, back.stayed.len()), (batch.files, 0));
        assert!(self.at("Day/sun.jpg").is_file() && self.at("Night/stars.jpg").is_file());
        assert!(!self.at("Drafts").exists());
    }
}

/// Runs `test` on a delete to the Recycle Bin, a permanent one and one to the Sorting Box.
fn each_way(name: &str, test: impl Fn(&Trip)) {
    for how in ["trash", "permanently", "sorting"] {
        eprintln!("{how}");
        test(&Trip::asked(&format!("stopped-{name}-{how}"), how));
        let_go();
    }
}

/// Has the other app let go of the folder.
pub(super) fn let_go() {
    crate::fs::just_before_taking_away(|_| {});
}

#[test]
fn a_small_folder_open_in_another_app_says_what_went_and_why_it_stayed() {
    each_way("held-open", |trip| {
        hold_open_as_it_goes("Trips");
        let end = trip.delete();
        let_go();

        trip.went(&end, 5);
        assert_eq!(end.stopped, Some(Reason::InUse));
        assert_eq!(end.report.refused, []);
        trip.undone(&end);
    });
}

#[test]
fn a_small_folder_whose_index_cannot_be_read_part_way_says_what_went() {
    each_way("unreadable", |trip| {
        let readable = trip.name_unreadable(trip.ids[2]);
        let end = trip.delete();

        // Its subfolders move first, and the files beside them are read together.
        trip.went(&end, 2);
        assert_eq!(end.stopped, Some(Reason::Other));
        readable();
        trip.undone(&end);
    });
}

#[test]
fn a_small_folder_s_delete_stopped_after_a_file_was_refused_still_says_what_went() {
    each_way("refused", |trip| {
        let sorting = matches!(trip.contents, Contents::MoveTo { .. });
        let first = trip.name_of(trip.ids[0]);
        let open = open_alone(&trip.at(if sorting { "Day/sun.jpg" } else { &first }));
        let readable = trip.name_unreadable(trip.ids[2]);
        let end = trip.delete();
        drop(open);

        trip.went(&end, 1);
        assert_eq!(end.report.refused.len(), 1, "{end:?}");
        assert_eq!(end.stopped, Some(Reason::Other));
        readable();
        trip.undone(&end);
    });
}

#[test]
fn a_retry_that_stops_says_what_it_sent_and_leaves_the_rest_to_the_first_undo() {
    each_way("retry", |trip| {
        let open = open_alone(&trip.at("IMG_1.jpg"));
        let first = trip.delete();
        drop(open);
        assert_eq!((first.stopped, first.report.refused.len()), (None, 1));

        hold_open_as_it_goes("Trips");
        let again = trip.try_to_delete(Some(&first.report.left)).unwrap();
        let_go();

        let binned = again.batch.as_ref().map_or(0, |batch| batch.files);
        assert_eq!(binned + again.report.outright, 1);
        assert_eq!(again.stopped, Some(Reason::InUse));
        assert!(trip.on_disk().is_empty() && trip.is_live());
        if let Some(batch) = again.batch {
            undo::undo_batch(&trip.conn, &batch.batch_id).unwrap();
            assert_eq!(trip.on_disk(), ["IMG_1.jpg"]);
        }
    });
}

#[test]
fn a_small_folder_s_delete_that_nothing_went_in_fails_as_it_did() {
    each_way("nothing", |trip| {
        let sorting = matches!(trip.contents, Contents::MoveTo { .. });
        let days =
            sorting.then(|| ["Day/sun.jpg", "Night/stars.jpg"].map(|at| open_alone(&trip.at(at))));
        let readable = trip.name_unreadable(trip.ids[0]);
        let err = trip.try_to_delete(None).unwrap_err();
        assert!(matches!(err, crate::error::AppError::Db(_)), "{err:?}");
        drop(days);
        assert_eq!(trip.on_disk(), FILES);
        assert_eq!(undo::undo_last(&trip.conn).unwrap(), None);
        readable();
    });

    let (conn, dir, trips, _) = library_to_delete("stopped-empty", 0);
    hold_open_as_it_goes("Trips");
    let err = start_folder_delete(&conn, trips, None, None).unwrap_err();
    let_go();
    assert_eq!(Reason::of(&err), Reason::InUse);
    assert!(dir.join("library/Trips").is_dir());
    assert!(folders::is_live(&conn, trips).unwrap());
}

#[test]
fn a_small_folder_s_delete_keeps_its_undo_when_the_index_cannot_name_it() {
    each_way("unnamed", |trip| {
        trip.unreadable_as_it_goes("folder");
        let end = trip.delete();
        trip.readable_again("folder");

        trip.went(&end, 5);
        assert_eq!(end.stopped, Some(Reason::Other));
        let act = end.batch.as_ref().map(|batch| batch.act.clone());
        let unnamed = match trip.contents {
            Contents::Trash => Some(Act::Delete {
                from: None,
                one: None,
            }),
            Contents::Permanently => None,
            Contents::MoveTo { .. } => Some(Act::Move {
                from: None,
                to: "Sorting Box".into(),
                one: None,
            }),
        };
        assert_eq!(act, unnamed);
        trip.undone(&end);
    });
}

/// Runs `test` on a delete to the Recycle Bin and a permanent one, inside the command and on the
/// queue. Trips holds Drafts/Old, which the index has and the disk no longer does, and New/Empty,
/// which only the disk has.
fn each_changed_on_disk(name: &str, test: impl Fn(&Trip)) {
    for how in ["trash", "permanently"] {
        for count in [3, kinds::AT_ONCE + 2] {
            eprintln!("{how}, {count} files");
            let trip = Trip::holding(&format!("stopped-{name}-{how}-{count}"), how, count);
            std::fs::create_dir_all(trip.at("Drafts/Old")).unwrap();
            walk::reconcile(&trip.conn).unwrap();
            std::fs::remove_dir_all(trip.at("Drafts")).unwrap();
            std::fs::create_dir_all(trip.at("New/Empty")).unwrap();
            test(&trip);
            let_go();
        }
    }
}

#[test]
fn a_folder_that_stays_is_given_back_only_the_subfolders_its_delete_removed() {
    each_changed_on_disk("subfolders", |trip| {
        hold_open_as_it_goes("Trips");
        let end = trip.delete();
        let_go();

        assert_eq!(end.stopped, Some(Reason::InUse));
        trip.kept_its_subfolders(&end);
        trip.undone_without_drafts(&end);
    });
}

#[test]
fn a_folder_the_index_cannot_let_go_of_is_given_back_only_what_its_delete_removed() {
    each_changed_on_disk("unwritten", |trip| {
        trip.unreadable_as_it_goes("folder");
        let end = trip.delete();
        trip.readable_again("folder");

        assert_eq!(end.stopped, Some(Reason::Other));
        trip.kept_its_subfolders(&end);
        trip.undone_without_drafts(&end);
    });
}

#[test]
fn a_small_folder_gone_is_said_to_be_when_the_index_cannot_then_describe_it() {
    let trip = Trip::asked("stopped-undescribed", "sorting");
    trip.unreadable_as_it_goes("item");
    let end = trip.delete();
    let_go();
    trip.readable_again("item");

    assert!(end.report.deleted && end.stopped.is_none(), "{end:?}");
    let batch = end.batch.unwrap();
    let gone = Act::DeleteFolder {
        name: "Trips".into(),
        parent: String::new(),
        into: Some("Sorting Box".into()),
    };
    assert_eq!((batch.act, batch.files, batch.folders), (gone, 5, 3));
    let described = crate::fs::acts::describe(&trip.conn, &batch.batch_id).unwrap();
    assert_eq!((described.files, described.folders), (5, 3));
    undo::undo_batch(&trip.conn, &batch.batch_id).unwrap();
    assert_eq!(trip.on_disk(), FILES);
}
