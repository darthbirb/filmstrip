use super::line_table::{self, Line, LineTable};
use super::queue::{IDLE, lock, settle};
use super::*;
use crate::db::sources::{self, SourceKind};
use crate::db::{self, jobs as table};
use crate::error::{Reason, Result};
use crate::fs::binless::{AskedDrive, GoneReport};
use crate::fs::directories::Drives;
use crate::fs::export::{End, Naming, Scope};
use crate::fs::folders::{Contents, Discard};
use crate::fs::recycle::tests::{Fake, Stand, stand_in, stand_in_as};
use crate::fs::relocate::Control as _;
#[cfg(windows)]
use crate::testing::hold_open_as_it_goes;
use rusqlite::Connection;
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

mod another_drive;
mod filled;
#[cfg(windows)]
mod folder_again;
#[cfg(windows)]
mod folder_redone;
mod folder_resumed;
#[cfg(windows)]
mod folder_stopped;
mod selection_counted;
mod selection_resumed;

use folder_resumed::{Cut, UNFINISHED, cut_name};

fn scratch(name: &str) -> PathBuf {
    let dir = crate::testing::scratch("queue", name);
    std::fs::create_dir_all(dir.join("library/Trips")).unwrap();
    dir
}

#[test]
fn a_copy_runs_off_this_thread_and_ends_by_saying_what_came_in_as_one_batch() {
    let dir = scratch("copy");
    std::fs::create_dir_all(dir.join("Downloads")).unwrap();
    image::DynamicImage::new_rgb8(32, 24)
        .save(dir.join("Downloads/IMG_5001.png"))
        .unwrap();
    std::fs::write(dir.join("Downloads/IMG_5002.jpg"), "b").unwrap();
    let db_path = dir.join("library.db");
    let mut conn = db::open(&db_path).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
    crate::fs::walk::reconcile(&conn).unwrap();
    let root = crate::db::folders::source_root_folder(&conn, 1).unwrap();
    let trips = crate::db::folders::child_id(&conn, root, "Trips")
        .unwrap()
        .unwrap();
    let entries = [
        dir.join("Downloads/IMG_5001.png"),
        dir.join("Downloads/IMG_5002.jpg"),
    ];
    let job = enqueue_copy(&conn, trips, &entries).unwrap();
    assert_eq!(
        table::counts(&conn).unwrap().pending,
        0,
        "the walk's line counts no copy"
    );

    let (said, heard) = mpsc::channel();
    let queue = JobQueue::start(
        db_path,
        dir.join("thumbs"),
        None,
        Listeners {
            copied: Box::new(move |copied| {
                let _ = said.send(copied.clone());
            }),
            ..Listeners::default()
        },
    );
    let copied = heard.recv_timeout(Duration::from_secs(60)).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while !queue.progress().unwrap().copies.is_empty() && Instant::now() < deadline {
        std::thread::sleep(IDLE);
    }
    assert!(queue.progress().unwrap().copies.is_empty(), "its line goes");
    queue.stop();

    assert_eq!((copied.job_id, copied.to.as_str()), (job, "Trips"));
    assert_eq!((copied.whole, copied.cancelled), (2, false));
    assert!(copied.refused.is_empty(), "{:?}", copied.refused);
    let batch = copied.batch.unwrap();
    assert_eq!(batch.files, 2);
    assert!(dir.join("library/Trips/IMG_5001.png").is_file());
    assert!(
        !queue.cancel_copy(&conn, job).unwrap(),
        "nothing is left to stop"
    );
}

fn library_with_downloads(name: &str) -> (Connection, PathBuf, i64, [PathBuf; 2]) {
    let dir = scratch(name);
    std::fs::create_dir_all(dir.join("Downloads")).unwrap();
    let entries = [
        dir.join("Downloads/IMG_5001.jpg"),
        dir.join("Downloads/IMG_5002.jpg"),
    ];
    for entry in &entries {
        std::fs::write(entry, "bytes").unwrap();
    }
    let mut conn = db::open(&dir.join("library.db")).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
    crate::fs::walk::reconcile(&conn).unwrap();
    let root = crate::db::folders::source_root_folder(&conn, 1).unwrap();
    let trips = crate::db::folders::child_id(&conn, root, "Trips")
        .unwrap()
        .unwrap();
    (conn, dir, trips, entries)
}

#[test]
fn a_copy_waiting_its_turn_has_its_line_at_none_settled() {
    let (conn, dir, trips, entries) = library_with_downloads("copy-waiting");
    let job = enqueue_copy(&conn, trips, &entries).unwrap();
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners::default(),
    );
    assert_eq!(
        inner.progress(&conn).unwrap().copies,
        [Copying {
            job_id: job,
            folder_id: trips,
            to: "Trips".into(),
            done: 0,
            whole: 2,
        }]
    );
    assert_eq!(table::counts(&conn).unwrap().pending, 0);
}

#[test]
fn a_copy_claimed_and_not_yet_begun_is_left_out_until_its_line_begins() {
    let (conn, dir, trips, entries) = library_with_downloads("copy-claimed");
    let job_id = enqueue_copy(&conn, trips, &entries).unwrap();
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners::default(),
    );
    let mut worker = db::open(&dir.join("library.db")).unwrap();
    let (job, _claim) = inner.claim(&mut worker).unwrap().unwrap();
    assert_eq!(job.id, job_id);
    assert!(inner.progress(&conn).unwrap().copies.is_empty());

    let line = Copying {
        job_id,
        folder_id: trips,
        to: "Trips".into(),
        done: 0,
        whole: 2,
    };
    let _running = inner.copies.begin(&inner, job_id, line.clone());
    assert_eq!(inner.progress(&conn).unwrap().copies, [line]);
}

#[test]
fn a_copy_whose_folder_went_before_it_ran_says_why_it_stopped() {
    let (conn, dir, trips, entries) = library_with_downloads("copy-stopped");
    let job = enqueue_copy(&conn, trips, &entries).unwrap();
    crate::db::folders::retire_subtree_at(&conn, trips, crate::db::now()).unwrap();

    let (said, heard) = mpsc::channel();
    let queue = JobQueue::start(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            copied: Box::new(move |copied| {
                let _ = said.send(copied.clone());
            }),
            ..Listeners::default()
        },
    );
    let copied = heard.recv_timeout(Duration::from_secs(60)).unwrap();
    queue.stop();

    assert_eq!((copied.job_id, copied.whole, copied.batch), (job, 2, None));
    assert_eq!(
        copied.stopped,
        Some(Reason::FolderGone {
            name: "Trips".into()
        })
    );
}

fn library_to_export(name: &str) -> (Connection, PathBuf, i64) {
    let dir = scratch(name);
    std::fs::write(dir.join("library/Trips/IMG_1.jpg"), "one").unwrap();
    std::fs::write(dir.join("library/Trips/IMG_2.jpg"), "two").unwrap();
    std::fs::create_dir_all(dir.join("Exports")).unwrap();
    let mut conn = db::open(&dir.join("library.db")).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
    crate::fs::walk::reconcile(&conn).unwrap();
    let root = crate::db::folders::source_root_folder(&conn, 1).unwrap();
    let trips = crate::db::folders::child_id(&conn, root, "Trips")
        .unwrap()
        .unwrap();
    (conn, dir, trips)
}

fn hearing(dir: &Path, said: mpsc::Sender<Exported>) -> QueueInner {
    QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            exported: Box::new(move |exported| {
                let _ = said.send(exported.clone());
            }),
            ..Listeners::default()
        },
    )
}

#[test]
fn an_export_runs_off_this_thread_with_its_line_and_says_how_it_ended() {
    let (conn, dir, trips) = library_to_export("export");
    let dest = dir.join("Exports/Trips.zip");
    let scope = Scope::Branch { folder_id: trips };
    let job = enqueue_export(&conn, &scope, Naming::Keep, &dest).unwrap();
    let (said, heard) = mpsc::channel();
    assert_eq!(
        hearing(&dir, said.clone()).progress(&conn).unwrap().exports,
        [Exporting {
            job_id: job,
            zip: "Trips.zip".into(),
            path: dest.to_string_lossy().into_owned(),
            done: 0,
            whole: 2,
        }],
        "waiting its turn, at none settled"
    );
    assert_eq!(
        table::counts(&conn).unwrap().pending,
        0,
        "the walk's line counts no export"
    );

    let queue = JobQueue::start(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            exported: Box::new(move |exported| {
                let _ = said.send(exported.clone());
            }),
            ..Listeners::default()
        },
    );
    let exported = heard.recv_timeout(Duration::from_secs(60)).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while !queue.progress().unwrap().exports.is_empty() && Instant::now() < deadline {
        std::thread::sleep(IDLE);
    }
    assert!(
        queue.progress().unwrap().exports.is_empty(),
        "its line goes"
    );
    queue.stop();

    assert_eq!((exported.job_id, exported.end), (job, End::Written));
    assert_eq!((exported.whole, exported.written), (2, 2));
    assert_eq!(
        (exported.zip.as_str(), exported.place.as_str()),
        ("Trips.zip", "Exports")
    );
    assert_eq!(
        exported.dir,
        dir.join("Exports").to_string_lossy().into_owned()
    );
    assert!(dest.is_file());
    assert!(
        !queue.cancel_export(&conn, job).unwrap(),
        "nothing is left to stop"
    );
}

#[test]
fn an_export_claimed_and_not_yet_begun_is_left_out_until_its_line_begins() {
    let (conn, dir, trips) = library_to_export("export-claimed");
    let dest = dir.join("Exports/Trips.zip");
    let scope = Scope::Branch { folder_id: trips };
    let job_id = enqueue_export(&conn, &scope, Naming::Keep, &dest).unwrap();
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners::default(),
    );
    let mut worker = db::open(&dir.join("library.db")).unwrap();
    let (job, _claim) = inner.claim(&mut worker).unwrap().unwrap();
    assert_eq!(job.id, job_id);
    assert!(inner.progress(&conn).unwrap().exports.is_empty());

    let line = Exporting {
        job_id,
        zip: "Trips.zip".into(),
        path: dest.to_string_lossy().into_owned(),
        done: 0,
        whole: 2,
    };
    let _running = inner.exports.begin(&inner, job_id, line.clone());
    assert_eq!(inner.progress(&conn).unwrap().exports, [line]);
}

#[test]
fn cancelling_an_export_waiting_its_turn_ends_its_line_with_nothing_written() {
    let (conn, dir, trips) = library_to_export("export-cancel-waiting");
    let dest = dir.join("Exports/Trips.zip");
    let job = enqueue_export(
        &conn,
        &Scope::Branch { folder_id: trips },
        Naming::Folders,
        &dest,
    )
    .unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing(&dir, said);
    assert!(inner.cancel_export(&conn, job).unwrap());
    let exported = heard.try_recv().expect("its line ends");
    assert_eq!(
        (exported.job_id, exported.end, exported.whole),
        (job, End::Cancelled, 2)
    );
    assert!(inner.progress(&conn).unwrap().exports.is_empty());
    assert!(!dest.exists());
    assert!(!inner.cancel_export(&conn, job).unwrap());
}

#[test]
fn an_export_a_crash_left_is_never_taken_up_again_and_what_it_wrote_goes() {
    let (mut conn, dir, trips) = library_to_export("export-crash");
    let dest = dir.join("Exports/Trips.zip");
    enqueue_export(
        &conn,
        &Scope::Branch { folder_id: trips },
        Naming::Keep,
        &dest,
    )
    .unwrap();
    let payload: kinds::ExportPayload =
        serde_json::from_str(&table::queued(&conn, kinds::EXPORT).unwrap()[0].payload).unwrap();
    std::fs::write(&payload.part, "half a zip").unwrap();
    assert!(table::claim(&mut conn, |_, _| ()).unwrap().is_some());

    abandon_exports(&conn).unwrap();
    assert!(!Path::new(&payload.part).exists());
    assert!(!dest.exists());
    let left: i64 = conn
        .query_row("SELECT COUNT(*) FROM job", [], |r| r.get(0))
        .unwrap();
    assert_eq!(left, 0);
}

struct Through;

impl crate::fs::relocate::Control for Through {
    fn halt(&self) -> Option<crate::fs::paste::Halt> {
        None
    }
    fn progress(&self, _done: u32, _whole: u32) {}
}

impl crate::fs::paste::Control for Through {
    fn landed(&self, _conn: &Connection, _item_id: i64, _kind: &str) -> Result<()> {
        Ok(())
    }
}

#[test]
fn cancelling_a_copy_waiting_after_a_crash_clears_what_the_crash_left_and_ends_its_line() {
    let (conn, dir, trips, entries) = library_with_downloads("copy-cancel-waiting");
    let job = enqueue_copy(&conn, trips, &entries).unwrap();
    let payload: kinds::CopyPayload =
        serde_json::from_str(&table::queued(&conn, kinds::COPY_IN).unwrap()[0].payload).unwrap();
    let batch = payload.batch_id.clone();
    crate::fs::paste::run(&conn, &batch, trips, &entries, &Through).unwrap();
    let landed = dir.join("library/Trips");
    let part = landed.join(format!(".{batch}.filmstrip-part"));
    std::fs::rename(landed.join("IMG_5002.jpg"), &part).unwrap();

    let (said, heard) = mpsc::channel();
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            copied: Box::new(move |copied| {
                let _ = said.send(copied.clone());
            }),
            ..Listeners::default()
        },
    );
    assert!(inner.cancel_copy(&conn, job).unwrap());
    let copied = heard.try_recv().expect("its line ends with what came in");
    assert!(copied.cancelled);
    assert_eq!((copied.job_id, copied.whole), (job, 2));
    assert_eq!(copied.batch.map(|batch| batch.files), Some(1));
    assert!(!part.exists(), "the part a crash left is cleared");
    assert!(inner.progress(&conn).unwrap().copies.is_empty());

    let back = crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!(back.files_back, 1);
    assert!(!dir.join("library/Trips/IMG_5001.jpg").exists());
}

#[test]
fn cancelling_a_waiting_copy_ends_its_line_even_when_its_library_has_been_removed() {
    let (conn, dir, trips, entries) = library_with_downloads("copy-cancel-removed");
    let job = enqueue_copy(&conn, trips, &entries).unwrap();
    sources::remove(&conn, 1).unwrap();

    let (said, heard) = mpsc::channel();
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            copied: Box::new(move |copied| {
                let _ = said.send(copied.clone());
            }),
            ..Listeners::default()
        },
    );
    let _ = inner.cancel_copy(&conn, job);
    let copied = heard.try_recv().expect("its line ends");
    assert_eq!((copied.job_id, copied.cancelled), (job, true));
    assert!(inner.progress(&conn).unwrap().copies.is_empty());
}

/// Trips holding IMG_1.jpg and IMG_2.jpg, and People empty.
fn library_to_move(name: &str) -> (Connection, PathBuf, i64, i64, [i64; 2]) {
    let (conn, dir, trips) = library_to_export(name);
    std::fs::create_dir_all(dir.join("library/People")).unwrap();
    crate::fs::walk::reconcile(&conn).unwrap();
    let root = crate::db::folders::source_root_folder(&conn, 1).unwrap();
    let people = crate::db::folders::child_id(&conn, root, "People")
        .unwrap()
        .unwrap();
    let id = |name: &str| {
        crate::db::items::existing_by_disk_name(&conn, trips, name)
            .unwrap()
            .unwrap()
            .id
    };
    let ids = [id("IMG_1.jpg"), id("IMG_2.jpg")];
    (conn, dir, trips, people, ids)
}

fn hearing_moves(dir: &Path, said: mpsc::Sender<Moved>) -> QueueInner {
    QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            moved: Box::new(move |moved| {
                let _ = said.send(moved.clone());
            }),
            ..Listeners::default()
        },
    )
}

#[test]
fn a_move_runs_off_this_thread_and_ends_by_saying_what_went_as_one_batch() {
    let (conn, dir, _, people, ids) = library_to_move("move");
    let job = enqueue_move_items(&conn, &ids, people).unwrap();
    let (said, heard) = mpsc::channel();
    assert_eq!(
        hearing_moves(&dir, said.clone())
            .progress(&conn)
            .unwrap()
            .moves,
        [Moving {
            job_id: job,
            folder_id: people,
            to: "People".into(),
            done: 0,
            whole: 2,
            back: false,
            redo: false,
        }],
        "waiting its turn, at none settled"
    );
    assert_eq!(
        table::counts(&conn).unwrap().pending,
        0,
        "the walk's line counts no move"
    );

    let queue = JobQueue::start(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            moved: Box::new(move |moved| {
                let _ = said.send(moved.clone());
            }),
            ..Listeners::default()
        },
    );
    let moved = heard.recv_timeout(Duration::from_secs(60)).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while !queue.progress().unwrap().moves.is_empty() && Instant::now() < deadline {
        std::thread::sleep(IDLE);
    }
    assert!(queue.progress().unwrap().moves.is_empty(), "its line goes");
    queue.stop();

    assert_eq!((moved.job_id, moved.to.as_str()), (job, "People"));
    assert_eq!((moved.whole, moved.cancelled), (2, false));
    assert!(moved.refused.is_empty(), "{:?}", moved.refused);
    let batch = moved.batch.unwrap();
    assert_eq!(batch.files, 2);
    assert!(dir.join("library/People/IMG_1.jpg").is_file());
    assert!(!dir.join("library/Trips/IMG_1.jpg").exists());
    assert!(
        !queue.cancel_move(&conn, job).unwrap(),
        "nothing is left to stop"
    );

    let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!((back.batch.batch_id, back.files_back), (batch.batch_id, 2));
    assert!(dir.join("library/Trips/IMG_2.jpg").is_file());
}

#[test]
fn a_move_claimed_and_not_yet_begun_is_listed_and_one_ended_is_never_listed_again() {
    let (conn, dir, _, people, ids) = library_to_move("move-claimed");
    let job_id = enqueue_move_items(&conn, &ids, people).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&dir, said);
    let mut worker = db::open(&dir.join("library.db")).unwrap();
    let (job, claim) = inner.claim(&mut worker).unwrap().unwrap();
    assert_eq!(job.id, job_id);
    assert_eq!(
        inner.progress(&conn).unwrap().moves,
        [Moving {
            job_id,
            folder_id: people,
            to: "People".into(),
            done: 0,
            whole: 2,
            back: false,
            redo: false,
        }],
        "claimed, its line not yet begun"
    );

    let outcome = Ok(worker::execute(&inner, &mut worker, &job));
    assert!(!heard.try_recv().unwrap().cancelled);
    drop(claim);
    assert!(
        inner.progress(&conn).unwrap().moves.is_empty(),
        "ended, its row still running"
    );
    settle(&inner, &worker, &job, &outcome).unwrap();
    assert!(inner.progress(&conn).unwrap().moves.is_empty());
    assert!(lock(&inner.ended).is_empty());
}

struct Ended {
    conn: Connection,
    worker: Connection,
    inner: QueueInner,
    job: table::QueuedJob,
    trips: i64,
    ids: [i64; 2],
}

/// Trips' two files moved to People on this thread, the job's row still running.
fn move_ended(name: &str) -> Ended {
    let (conn, dir, trips, people, ids) = library_to_move(name);
    enqueue_move_items(&conn, &ids, people).unwrap();
    let (said, _heard) = mpsc::channel();
    let inner = hearing_moves(&dir, said);
    let mut worker = db::open(&dir.join("library.db")).unwrap();
    let (job, claim) = inner.claim(&mut worker).unwrap().unwrap();
    worker::execute(&inner, &mut worker, &job).unwrap();
    drop(claim);
    assert!(inner.progress(&conn).unwrap().moves.is_empty());
    Ended {
        conn,
        worker,
        inner,
        job,
        trips,
        ids,
    }
}

#[test]
fn a_new_move_given_an_ended_moves_id_is_listed_before_that_one_settles() {
    let Ended {
        conn,
        worker,
        inner,
        job,
        trips,
        ids,
    } = move_ended("move-id-reused");
    table::complete(&worker, job.id).unwrap();
    let again = enqueue_move_items(&conn, &ids, trips).unwrap();
    assert_eq!(again, job.id, "SQLite gives the freed id to the next row");
    let listed: Vec<(i64, u32)> = inner
        .progress(&conn)
        .unwrap()
        .moves
        .iter()
        .map(|one| (one.job_id, one.done))
        .collect();
    assert_eq!(listed, [(job.id, 0)]);
}

#[test]
fn a_move_tried_again_is_listed_as_waiting_before_it_settles() {
    let Ended {
        conn,
        worker,
        inner,
        job,
        ..
    } = move_ended("move-retried");
    table::fail(&worker, job.id, &Reason::Unreadable, true).unwrap();
    let listed: Vec<i64> = inner
        .progress(&conn)
        .unwrap()
        .moves
        .iter()
        .map(|one| one.job_id)
        .collect();
    assert_eq!(listed, [job.id]);
}

#[test]
fn a_move_whose_row_cannot_leave_running_is_an_error_and_stays_unlisted() {
    let Ended {
        conn,
        worker,
        inner,
        job,
        ..
    } = move_ended("move-unsettled");
    worker.pragma_update(None, "query_only", true).unwrap();
    let outcome = Ok(Ok(worker::Done::Finished));
    assert!(settle(&inner, &worker, &job, &outcome).is_err());
    assert!(lock(&inner.ended).contains(&job.id));
    assert!(inner.progress(&conn).unwrap().moves.is_empty());
}

/// A line that breaks when told nine of its files are settled.
#[derive(Debug, Clone, PartialEq)]
struct Brittle(u32);

impl Line for Brittle {
    const KINDS: &'static [&'static str] = &[];
    const LISTS_CLAIMED: bool = false;

    fn waiting(_: &Connection, _: &str, _: i64, _: &str) -> Option<Brittle> {
        None
    }

    fn settled(&mut self, done: u32, _whole: u32) {
        assert_ne!(done, 9, "nine breaks it");
        self.0 = done;
    }
}

#[test]
fn a_line_that_panics_as_it_counts_leaves_the_other_lines_counted_listed_and_ended() {
    let dir = scratch("line-panics");
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners::default(),
    );
    let conn = crate::testing::conn();
    let lines = LineTable::new();
    let broken = lines.begin(&inner, 1, Brittle(0));
    let other = lines.begin(&inner, 2, Brittle(0));
    let counted = std::panic::catch_unwind(AssertUnwindSafe(|| broken.progress(9, 9)));
    assert!(counted.is_err(), "it panicked holding the lines' lock");

    other.progress(1, 2);
    let listed = |lines: &LineTable<Brittle>| lines.listed(&inner, &conn).unwrap();
    assert_eq!(listed(&lines), [Brittle(0), Brittle(1)]);
    drop(broken);
    assert_eq!(listed(&lines), [Brittle(1)]);
    drop(other);
    assert!(listed(&lines).is_empty());
}

#[test]
fn a_cancel_landing_as_a_copy_ends_does_not_stop_the_next_copy_given_its_id() {
    let dir = scratch("cancel-as-it-ends");
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners::default(),
    );
    let copying = |job_id| Copying {
        job_id,
        folder_id: 1,
        to: "Trips".into(),
        done: 0,
        whole: 2,
    };
    let (let_go, letting_go) = mpsc::channel();
    let (gone, going) = mpsc::channel();
    std::thread::scope(|scope| {
        let running = inner.copies.begin(&inner, 7, copying(7));
        let cancelling = scope.spawn(|| {
            line_table::just_after_letting_go(move || {
                let_go.send(()).unwrap();
                going.recv().unwrap();
            });
            inner.cancel_copy(&crate::testing::conn(), 7).unwrap()
        });
        letting_go.recv().expect("the cancel lets go of the lines");
        drop(running);
        gone.send(()).unwrap();
        assert!(cancelling.join().unwrap(), "it found the copy running");
    });

    assert!(!lock(&inner.cancelled).contains(&7));
    let next = inner.copies.begin(&inner, 7, copying(7));
    assert_eq!(next.halt(), None, "the next copy given its id runs");
}

#[test]
fn a_cancel_on_a_claim_whose_line_never_began_goes_with_the_claim() {
    let (conn, dir, _, people, ids) = library_to_move("cancel-claim-dropped");
    let job_id = enqueue_move_items(&conn, &ids, people).unwrap();
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners::default(),
    );
    let mut worker = db::open(&dir.join("library.db")).unwrap();
    let (_, claim) = inner.claim(&mut worker).unwrap().unwrap();
    assert!(inner.cancel_move(&conn, job_id).unwrap());
    drop(claim);

    assert!(!lock(&inner.cancelled).contains(&job_id));
    assert!(
        !inner.cancel_move(&conn, job_id).unwrap(),
        "nothing is left to stop"
    );
    let line = Moving {
        job_id,
        folder_id: people,
        to: "People".into(),
        done: 0,
        whole: 2,
        back: false,
        redo: false,
    };
    let next = inner.moves.begin(&inner, job_id, line);
    assert_eq!(next.halt(), None, "the next move given its id runs");
}

#[test]
fn a_move_waiting_after_a_crash_is_no_act_until_it_ends_and_cancel_ends_it_with_what_went() {
    let (conn, dir, trips, people, ids) = library_to_move("move-cancel-waiting");
    let job = enqueue_move_items(&conn, &ids, people).unwrap();
    let payload: kinds::MovePayload =
        serde_json::from_str(&table::queued(&conn, kinds::MOVE).unwrap()[0].payload).unwrap();
    let batch = payload.batch_id.clone();
    crate::fs::items::move_items(&conn, &ids[..1], people, &batch).unwrap();
    assert_eq!(crate::db::journal::latest_batch(&conn).unwrap(), None);
    assert!(crate::fs::undo::undo_batch(&conn, &batch).is_err());

    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&dir, said);
    assert!(inner.cancel_move(&conn, job).unwrap());
    let moved = heard.try_recv().expect("its line ends with what went");
    assert!(moved.cancelled);
    assert_eq!((moved.job_id, moved.whole), (job, 2));
    assert_eq!(moved.batch.map(|batch| batch.files), Some(1));
    assert!(inner.progress(&conn).unwrap().moves.is_empty());

    let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!((back.batch.batch_id, back.files_back), (batch, 1));
    assert_eq!(
        crate::db::items::folder_of(&conn, ids[0]).unwrap(),
        Some(trips)
    );
}

#[test]
fn cancel_on_a_move_waiting_after_a_crash_clears_the_part_its_killed_run_left() {
    let (conn, dir, _, people, ids) = library_to_move("move-cancel-part");
    let job = enqueue_move_items(&conn, &ids, people).unwrap();
    let into = dir.join("library/People");
    std::fs::write(into.join(".IMG_2.jpg.filmstrip-part"), "half").unwrap();
    std::fs::write(into.join(".IMG_9.jpg.filmstrip-part"), "theirs").unwrap();

    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&dir, said);
    assert!(inner.cancel_move(&conn, job).unwrap());
    assert!(heard.try_recv().unwrap().cancelled);
    assert!(!into.join(".IMG_2.jpg.filmstrip-part").exists());
    assert!(into.join(".IMG_9.jpg.filmstrip-part").is_file());
    assert!(dir.join("library/Trips/IMG_2.jpg").is_file());
    assert!(!into.join("IMG_2.jpg").exists());
}

#[test]
fn cancel_on_a_waiting_move_whose_part_cannot_be_cleared_still_ends_it() {
    let (conn, dir, _, people, ids) = library_to_move("move-cancel-removed");
    let job = enqueue_move_items(&conn, &ids, people).unwrap();
    sources::remove(&conn, 1).unwrap();

    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&dir, said);
    assert!(inner.cancel_move(&conn, job).unwrap());
    assert!(heard.try_recv().unwrap().cancelled);
}

#[test]
fn a_move_cancelled_between_its_claim_and_its_line_stops_at_its_first_halt() {
    let (conn, dir, trips, people, ids) = library_to_move("move-cancel-claimed");
    let job_id = enqueue_move_items(&conn, &ids, people).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&dir, said);
    let mut stopped = false;
    let done = run_claimed(&inner, &dir, |claimed| {
        stopped = inner.cancel_move(&conn, claimed).unwrap();
    });

    assert!(matches!(done, worker::Done::Finished));
    let moved = heard.try_recv().unwrap();
    assert_eq!(
        (stopped, moved.job_id, moved.cancelled),
        (true, job_id, true),
        "Cancel found it claimed"
    );
    assert_eq!(moved.batch, None, "nothing went");
    assert_eq!(in_folder(&conn, &ids, trips), 2);
    assert!(lock(&inner.cancelled).is_empty());
}

#[test]
fn cancel_on_a_move_running_after_a_crash_clears_the_part_its_killed_run_left() {
    let (conn, dir, trips, people, ids) = library_to_move("move-cancel-running-part");
    let job_id = enqueue_move_items(&conn, &ids, people).unwrap();
    let payload: kinds::MovePayload =
        serde_json::from_str(&table::queued(&conn, kinds::MOVE).unwrap()[0].payload).unwrap();
    crate::fs::items::move_items(&conn, &ids[..1], people, &payload.batch_id).unwrap();
    let into = dir.join("library/People");
    std::fs::write(into.join(".IMG_2.jpg.filmstrip-part"), "half").unwrap();
    std::fs::write(into.join(".IMG_9.jpg.filmstrip-part"), "theirs").unwrap();

    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&dir, said);
    let done = run_claimed(&inner, &dir, |claimed| {
        assert!(inner.cancel_move(&conn, claimed).unwrap());
    });

    assert!(matches!(done, worker::Done::Finished));
    let moved = heard.try_recv().unwrap();
    assert_eq!((moved.job_id, moved.cancelled), (job_id, true));
    assert_eq!(moved.batch.map(|batch| batch.files), Some(1));
    assert!(!into.join(".IMG_2.jpg.filmstrip-part").exists());
    assert!(into.join(".IMG_9.jpg.filmstrip-part").is_file());
    assert!(dir.join("library/Trips/IMG_2.jpg").is_file());
    assert_eq!(in_folder(&conn, &ids, trips), 1);
}

fn hearing_undos(dir: &Path, said: mpsc::Sender<Undid>) -> QueueInner {
    QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            undone: Box::new(move |undid| {
                let _ = said.send(undid.clone());
            }),
            ..Listeners::default()
        },
    )
}

/// Trips' two files moved to People as one act, and an undo of it queued as one between
/// drives is: the act, the job and the files.
fn undo_queued(name: &str) -> (Connection, PathBuf, i64, i64, String, i64, [i64; 2]) {
    let (conn, dir, trips, people, ids) = library_to_move(name);
    let batch = crate::db::journal::new_batch();
    crate::fs::items::move_items(&conn, &ids, people, &batch).unwrap();
    let described = crate::fs::acts::describe(&conn, &batch).unwrap();
    let job = enqueue_undo(&conn, described, trips).unwrap();
    (conn, dir, trips, people, batch, job, ids)
}

fn in_folder(conn: &Connection, ids: &[i64], folder: i64) -> usize {
    ids.iter()
        .filter(|id| crate::db::items::folder_of(conn, **id).unwrap() == Some(folder))
        .count()
}

#[test]
fn an_undo_on_the_queue_has_a_moves_line_back_and_ends_by_saying_what_came_back() {
    let (conn, dir, trips, people, batch, job_id, ids) = undo_queued("undo-job");
    let (said, heard) = mpsc::channel();
    let inner = hearing_undos(&dir, said);
    assert_eq!(
        inner.progress(&conn).unwrap().moves,
        [Moving {
            job_id,
            folder_id: trips,
            to: "Trips".into(),
            done: 0,
            whole: 2,
            back: true,
            redo: false,
        }],
        "waiting its turn, at none settled"
    );
    assert_eq!(table::counts(&conn).unwrap().pending, 0);
    assert_eq!(
        crate::db::journal::latest_batch(&conn).unwrap(),
        None,
        "Ctrl+Z passes over the act it is taking back"
    );
    assert!(crate::fs::undo::undo_batch(&conn, &batch).is_err());

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let undid = heard.try_recv().unwrap();
    assert_eq!(
        (undid.job_id, undid.cancelled, undid.stopped),
        (job_id, false, None)
    );
    assert_eq!((undid.report.files_back, undid.report.batch.files), (2, 2));
    assert!(undid.report.stayed.is_empty(), "{:?}", undid.report.stayed);
    assert!(undid.redo, "what came back is the redo's");
    assert!(inner.progress(&conn).unwrap().moves.is_empty());
    assert_eq!(in_folder(&conn, &ids, trips), 2);
    assert!(dir.join("library/Trips/IMG_1.jpg").is_file());

    let again = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
    assert_eq!((again.batch.batch_id, again.files_back), (batch, 2));
    assert_eq!(in_folder(&conn, &ids, people), 2);
}

#[test]
fn an_undo_the_app_closing_stopped_goes_on_at_the_next_launch_and_counts_both_runs() {
    let (conn, dir, trips, _, batch, job_id, ids) = undo_queued("undo-resumed");
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_undos(&dir, said));
    stop_at_turn(&inner, 1);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    assert!(heard.try_recv().is_err(), "it says nothing until it ends");
    assert_eq!(in_folder(&conn, &ids, trips), 1);
    assert_eq!(
        inner.progress(&conn).unwrap().moves[0].job_id,
        job_id,
        "it waits again, on its line"
    );
    assert!(crate::fs::redo::redo_last(&conn).unwrap().is_none());

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let undid = heard.try_recv().unwrap();
    assert_eq!((undid.report.files_back, undid.cancelled), (2, false));
    assert_eq!(in_folder(&conn, &ids, trips), 2);
    let again = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
    assert_eq!((again.batch.batch_id, again.files_back), (batch, 2));
}

#[test]
fn an_undo_whose_carry_cannot_be_written_still_pauses_and_goes_on_at_the_next_launch() {
    let (conn, dir, trips, _, batch, job_id, ids) = undo_queued("undo-uncarried");
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_undos(&dir, said));
    stop_at_turn(&inner, 1);

    let paused = refusing_carry(&conn, || run_here(&inner, &dir));
    assert!(matches!(paused, worker::Done::Paused));
    assert!(heard.try_recv().is_err());
    assert_eq!(in_folder(&conn, &ids, trips), 1);
    waits_unspent(&conn, job_id);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let undid = heard.try_recv().unwrap();
    assert_eq!(
        (undid.job_id, undid.report.files_back, undid.cancelled),
        (job_id, 2, false)
    );
    assert!(undid.report.stayed.is_empty(), "{:?}", undid.report.stayed);
    assert!(undid.redo);
    assert_eq!(in_folder(&conn, &ids, trips), 2);
    let again = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
    assert_eq!((again.batch.batch_id, again.files_back), (batch, 2));
}

#[test]
fn an_undo_cancelled_as_it_waits_ends_with_nothing_back_and_the_act_still_undoable() {
    let (conn, dir, _, people, batch, job_id, ids) = undo_queued("undo-cancel-waiting");
    let (said, heard) = mpsc::channel();
    let inner = hearing_undos(&dir, said);

    assert!(inner.cancel_move(&conn, job_id).unwrap());
    let undid = heard.try_recv().expect("its line ends");
    assert_eq!((undid.job_id, undid.cancelled), (job_id, true));
    assert_eq!(undid.report.files_back, 0);
    assert!(!undid.redo, "nothing came back to redo");
    assert!(inner.progress(&conn).unwrap().moves.is_empty());
    assert_eq!(in_folder(&conn, &ids, people), 2);
    assert_eq!(
        crate::db::journal::latest_batch(&conn).unwrap(),
        Some(batch)
    );
}

#[test]
fn an_undo_on_the_queue_a_new_act_overtook_ends_saying_its_redo_is_gone() {
    let (conn, dir, trips, _, _, _, ids) = undo_queued("undo-overtaken");
    let (said, heard) = mpsc::channel();
    let inner = hearing_undos(&dir, said);
    let library = dir.join("library.db");
    let tagged = ids[0];
    let mut asked = 0;
    crate::fs::just_after_queueing(move || {
        asked += 1;
        if asked == 2 {
            let conn = db::open(&library).unwrap();
            let batch = crate::db::journal::new_batch();
            crate::db::tags::add_items_tag(&conn, &[tagged], "dusk", &batch).unwrap();
        }
    });

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    crate::fs::just_after_queueing(|| {});
    let undid = heard.try_recv().unwrap();
    assert_eq!((undid.report.files_back, undid.cancelled), (2, false));
    assert!(!undid.redo, "the tag dropped the redo");
    assert_eq!(in_folder(&conn, &ids, trips), 2);
}

#[test]
fn cancel_on_an_undo_waiting_after_a_crash_clears_the_part_its_killed_run_left() {
    let (conn, dir, _, _, _, job_id, _) = undo_queued("undo-cancel-part");
    let trips = dir.join("library/Trips");
    std::fs::write(trips.join(".IMG_2.jpg.filmstrip-part"), "half").unwrap();
    std::fs::write(trips.join(".IMG_9.jpg.filmstrip-part"), "theirs").unwrap();

    let (said, heard) = mpsc::channel();
    let inner = hearing_undos(&dir, said);
    assert!(inner.cancel_move(&conn, job_id).unwrap());
    assert!(heard.try_recv().unwrap().cancelled);
    assert!(!trips.join(".IMG_2.jpg.filmstrip-part").exists());
    assert!(trips.join(".IMG_9.jpg.filmstrip-part").is_file());
    assert!(dir.join("library/People/IMG_2.jpg").is_file());
    assert!(!trips.join("IMG_2.jpg").exists());
}

#[test]
fn cancel_on_an_undo_running_after_a_crash_clears_the_part_its_killed_run_left() {
    let (conn, dir, _, people, _, job_id, ids) = undo_queued("undo-cancel-running-part");
    let trips = dir.join("library/Trips");
    std::fs::write(trips.join(".IMG_2.jpg.filmstrip-part"), "half").unwrap();
    std::fs::write(trips.join(".IMG_9.jpg.filmstrip-part"), "theirs").unwrap();

    let (said, heard) = mpsc::channel();
    let inner = hearing_undos(&dir, said);
    let done = run_claimed(&inner, &dir, |claimed| {
        assert!(inner.cancel_move(&conn, claimed).unwrap());
    });

    assert!(matches!(done, worker::Done::Finished));
    let undid = heard.try_recv().unwrap();
    assert_eq!(
        (undid.job_id, undid.cancelled, undid.report.files_back),
        (job_id, true, 0)
    );
    assert!(!trips.join(".IMG_2.jpg.filmstrip-part").exists());
    assert!(trips.join(".IMG_9.jpg.filmstrip-part").is_file());
    assert_eq!(in_folder(&conn, &ids, people), 2);
    assert!(dir.join("library/People/IMG_2.jpg").is_file());
}

/// Trips, holding two files, Day/sun.jpg and Night/stars.jpg, deleted with what it held moved to
/// the Sorting Box of a sorting source beside the library, Day first: the act, Trips and the
/// Sorting Box.
fn trips_moved_to_sorting(name: &str) -> (Connection, PathBuf, String, i64, i64) {
    let (conn, dir, trips, _, _) = library_to_move(name);
    for (folder, file) in [("Day", "sun.jpg"), ("Night", "stars.jpg")] {
        let at = dir.join("library/Trips").join(folder);
        std::fs::create_dir_all(&at).unwrap();
        std::fs::write(at.join(file), "whole").unwrap();
        crate::fs::walk::reconcile(&conn).unwrap();
    }
    std::fs::create_dir_all(dir.join("inbox")).unwrap();
    let inbox = sources::add(&conn, &dir.join("inbox"), "Inbox", SourceKind::Sorting).unwrap();
    let batch = crate::db::journal::new_batch();
    let contents = Some(Contents::MoveTo {
        source_id: inbox.id,
    });
    let report = crate::fs::folders::delete(&conn, trips, contents, &batch)
        .unwrap()
        .report;
    assert!(report.deleted, "{:?}", report.refused);
    let sorting = crate::db::folders::source_root_folder(&conn, inbox.id).unwrap();
    (conn, dir, batch, trips, sorting)
}

/// The parts of Day, Night and Dusk, a folder no act here moves, in `place`, each as a crash
/// cutting short that folder's copy leaves it.
fn folder_parts_in(place: &Path) {
    for (folder, file) in [
        ("Day", "sun.jpg"),
        ("Night", "stars.jpg"),
        ("Dusk", "sun.jpg"),
    ] {
        let part = place.join(format!(".{folder}.filmstrip-part"));
        std::fs::create_dir_all(&part).unwrap();
        std::fs::write(part.join(file), "half").unwrap();
    }
}

#[test]
fn cancel_on_an_undo_waiting_after_a_crash_clears_the_part_of_the_folder_still_to_go() {
    let (conn, dir, batch, trips, _) = trips_moved_to_sorting("undo-cancel-folder-part");
    let described = crate::fs::acts::describe(&conn, &batch).unwrap();
    let job_id = enqueue_undo(&conn, described, trips).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_undos(&dir, said));
    stop_at_turn(&inner, 4);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    crate::fs::just_after_queueing(|| {});
    let (inbox, back) = (dir.join("inbox"), dir.join("library/Trips"));
    assert!(back.join("Night/stars.jpg").is_file(), "Night is back");
    assert!(inbox.join("Day/sun.jpg").is_file(), "Day is next");
    folder_parts_in(&back);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(inner.cancel_move(&conn, job_id).unwrap());
    assert!(heard.try_recv().unwrap().cancelled);
    assert!(!back.join(".Day.filmstrip-part").exists());
    assert!(back.join(".Night.filmstrip-part/stars.jpg").is_file());
    assert!(back.join(".Dusk.filmstrip-part/sun.jpg").is_file());
    assert!(inbox.join("Day/sun.jpg").is_file());
    assert!(back.join("Night/stars.jpg").is_file());
    assert!(!back.join("Day").exists());
}

/// A folder made in Trips, then Trips' two files moved to People and an undo of the move
/// queued: the folder's act, the move's, and the job.
fn undo_queued_after_another(name: &str) -> (Connection, PathBuf, String, String) {
    let (conn, dir, trips, people, ids) = library_to_move(name);
    let made = crate::db::journal::new_batch();
    crate::fs::folders::create(&conn, trips, "Lisbon", &made).unwrap();
    let moved = crate::db::journal::new_batch();
    crate::fs::items::move_items(&conn, &ids, people, &moved).unwrap();
    let described = crate::fs::acts::describe(&conn, &moved).unwrap();
    enqueue_undo(&conn, described, trips).unwrap();
    (conn, dir, made, moved)
}

#[test]
fn an_older_act_undone_while_an_undo_waits_on_the_queue_is_redone_first() {
    let (conn, dir, made, moved) = undo_queued_after_another("undo-order");
    let (said, _heard) = mpsc::channel();
    let inner = hearing_undos(&dir, said);
    let older = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!(
        older.batch.batch_id, made,
        "Ctrl+Z passes over the act on the queue"
    );
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));

    let first = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
    assert_eq!(first.batch.batch_id, made, "the last asked is redone first");
    let second = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
    assert_eq!((second.batch.batch_id, second.files_back), (moved, 2));
}

#[test]
fn an_older_act_undone_between_two_runs_of_an_undo_is_redone_first_and_the_undo_whole() {
    let (conn, dir, made, moved) = undo_queued_after_another("undo-order-resumed");
    let (said, _heard) = mpsc::channel();
    let inner = Arc::new(hearing_undos(&dir, said));
    stop_at_turn(&inner, 1);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    crate::fs::just_after_queueing(|| {});

    let older = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!(older.batch.batch_id, made);
    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));

    let first = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
    assert_eq!(first.batch.batch_id, made, "the last asked is redone first");
    let second = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
    assert_eq!(
        (second.batch.batch_id, second.files_back),
        (moved, 2),
        "one redo carries out both runs"
    );
}

fn hearing_redos(dir: &Path, said: mpsc::Sender<Redid>) -> QueueInner {
    QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            redone: Box::new(move |redid| {
                let _ = said.send(redid.clone());
            }),
            ..Listeners::default()
        },
    )
}

/// Trips' two files moved to People and the move undone, and a redo of it queued as one
/// between drives is: the act, the job and the files.
fn redo_queued(name: &str) -> (Connection, PathBuf, i64, i64, String, i64, [i64; 2]) {
    let (conn, dir, trips, people, ids) = library_to_move(name);
    let batch = crate::db::journal::new_batch();
    crate::fs::items::move_items(&conn, &ids, people, &batch).unwrap();
    crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    let described = crate::fs::acts::describe_undone(&conn, &batch).unwrap();
    let job = enqueue_redo(&conn, described, people).unwrap();
    (conn, dir, trips, people, batch, job, ids)
}

#[test]
fn a_redo_on_the_queue_has_a_moves_line_and_ends_by_saying_what_went_again() {
    let (conn, dir, _, people, batch, job_id, ids) = redo_queued("redo-job");
    let (said, heard) = mpsc::channel();
    let inner = hearing_redos(&dir, said);
    assert_eq!(
        inner.progress(&conn).unwrap().moves,
        [Moving {
            job_id,
            folder_id: people,
            to: "People".into(),
            done: 0,
            whole: 2,
            back: false,
            redo: true,
        }],
        "waiting its turn, at none settled"
    );
    assert_eq!(crate::db::journal::latest_undone(&conn).unwrap(), None);
    assert!(crate::fs::redo::redo_batch(&conn, &batch).is_err());

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let redid = heard.try_recv().unwrap();
    assert_eq!(
        (redid.job_id, redid.cancelled, redid.stopped),
        (job_id, false, None)
    );
    let report = &redid.report;
    assert_eq!((report.files_back, report.batch.files), (2, 2));
    assert!(report.stayed.is_empty() && !report.stopped, "{report:?}");
    assert!(!redid.redo, "nothing is left to redo");
    assert!(inner.progress(&conn).unwrap().moves.is_empty());
    assert_eq!(in_folder(&conn, &ids, people), 2);
    assert!(dir.join("library/People/IMG_1.jpg").is_file());

    let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!((back.batch.batch_id, back.files_back), (batch, 2));
}

#[test]
fn a_redo_the_app_closing_stopped_goes_on_at_the_next_launch_and_counts_both_runs() {
    let (conn, dir, _, people, batch, job_id, ids) = redo_queued("redo-resumed");
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_redos(&dir, said));
    stop_at_turn(&inner, 1);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    assert!(heard.try_recv().is_err(), "it says nothing until it ends");
    assert_eq!(in_folder(&conn, &ids, people), 1);
    assert_eq!(inner.progress(&conn).unwrap().moves[0].job_id, job_id);
    assert_eq!(crate::db::journal::latest_batch(&conn).unwrap(), None);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let redid = heard.try_recv().unwrap();
    assert_eq!((redid.report.files_back, redid.cancelled), (2, false));
    assert_eq!(in_folder(&conn, &ids, people), 2);
    let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!((back.batch.batch_id, back.files_back), (batch, 2));
}

#[test]
fn a_redo_cancelled_as_it_waits_clears_the_part_its_killed_run_left_and_keeps_the_redo() {
    let (conn, dir, trips, _, batch, job_id, ids) = redo_queued("redo-cancel-waiting");
    let people = dir.join("library/People");
    std::fs::write(people.join(".IMG_2.jpg.filmstrip-part"), "half").unwrap();
    std::fs::write(people.join(".IMG_9.jpg.filmstrip-part"), "theirs").unwrap();

    let (said, heard) = mpsc::channel();
    let inner = hearing_redos(&dir, said);
    assert!(inner.cancel_move(&conn, job_id).unwrap());
    let redid = heard.try_recv().expect("its line ends");
    assert_eq!((redid.job_id, redid.cancelled), (job_id, true));
    assert_eq!(redid.report.files_back, 0);
    assert!(redid.redo, "the redo still holds the act");
    assert!(inner.progress(&conn).unwrap().moves.is_empty());
    assert!(!people.join(".IMG_2.jpg.filmstrip-part").exists());
    assert!(people.join(".IMG_9.jpg.filmstrip-part").is_file());
    assert_eq!(in_folder(&conn, &ids, trips), 2);
    assert_eq!(
        crate::db::journal::latest_undone(&conn).unwrap(),
        Some(batch),
        "Ctrl+Y still has it"
    );
}

#[test]
fn cancel_on_a_redo_running_after_a_crash_clears_the_part_its_killed_run_left() {
    let (conn, dir, trips, _, batch, job_id, ids) = redo_queued("redo-cancel-running-part");
    let people = dir.join("library/People");
    std::fs::write(people.join(".IMG_2.jpg.filmstrip-part"), "half").unwrap();
    std::fs::write(people.join(".IMG_9.jpg.filmstrip-part"), "theirs").unwrap();

    let (said, heard) = mpsc::channel();
    let inner = hearing_redos(&dir, said);
    let done = run_claimed(&inner, &dir, |claimed| {
        assert!(inner.cancel_move(&conn, claimed).unwrap());
    });

    assert!(matches!(done, worker::Done::Finished));
    let redid = heard.try_recv().unwrap();
    assert_eq!(
        (redid.job_id, redid.cancelled, redid.report.files_back),
        (job_id, true, 0)
    );
    assert!(!people.join(".IMG_2.jpg.filmstrip-part").exists());
    assert!(people.join(".IMG_9.jpg.filmstrip-part").is_file());
    assert_eq!(in_folder(&conn, &ids, trips), 2);
    assert_eq!(
        crate::db::journal::latest_undone(&conn).unwrap(),
        Some(batch)
    );
}

#[test]
fn cancel_on_a_redo_running_after_a_crash_clears_the_part_of_the_folder_still_to_go() {
    let (conn, dir, batch, _, sorting) = trips_moved_to_sorting("redo-cancel-folder-part");
    crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    let described = crate::fs::acts::describe_undone(&conn, &batch).unwrap();
    let job_id = enqueue_redo(&conn, described, sorting).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_redos(&dir, said));
    stop_at_turn(&inner, 1);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    crate::fs::just_after_queueing(|| {});
    let (inbox, trips) = (dir.join("inbox"), dir.join("library/Trips"));
    assert!(inbox.join("Day/sun.jpg").is_file(), "Day has gone again");
    assert!(trips.join("Night/stars.jpg").is_file(), "Night is next");
    folder_parts_in(&inbox);

    inner.stop.store(false, Ordering::Relaxed);
    let done = run_claimed(&inner, &dir, |claimed| {
        assert!(inner.cancel_move(&conn, claimed).unwrap());
    });
    assert!(matches!(done, worker::Done::Finished));
    let redid = heard.try_recv().unwrap();
    assert_eq!(
        (redid.job_id, redid.cancelled, redid.redo),
        (job_id, true, true)
    );
    assert!(!inbox.join(".Night.filmstrip-part").exists());
    assert!(inbox.join(".Day.filmstrip-part/sun.jpg").is_file());
    assert!(inbox.join(".Dusk.filmstrip-part/sun.jpg").is_file());
    assert!(trips.join("Night/stars.jpg").is_file());
    assert!(inbox.join("Day/sun.jpg").is_file());
    assert!(!inbox.join("Night").exists());
}

fn hearing_deletes(dir: &Path, said: mpsc::Sender<Deleted>) -> QueueInner {
    QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            deleted: Box::new(move |deleted| {
                let _ = said.send(deleted.clone());
            }),
            ..Listeners::default()
        },
    )
}

/// Trips holding `count` files, IMG_0.jpg on; their ids.
fn library_to_delete(name: &str, count: usize) -> (Connection, PathBuf, i64, Vec<i64>) {
    let (conn, dir, trips) = library_to_export(name);
    for one in ["IMG_1.jpg", "IMG_2.jpg"] {
        std::fs::remove_file(dir.join("library/Trips").join(one)).unwrap();
    }
    for n in 0..count {
        std::fs::write(dir.join(format!("library/Trips/IMG_{n}.jpg")), "bytes").unwrap();
    }
    crate::fs::walk::reconcile(&conn).unwrap();
    let ids = (0..count)
        .map(|n| {
            crate::db::items::existing_by_disk_name(&conn, trips, &format!("IMG_{n}.jpg"))
                .unwrap()
                .unwrap()
                .id
        })
        .collect();
    (conn, dir, trips, ids)
}

/// Claims the job waiting and runs it on this thread, whose stand-in is the Recycle Bin.
fn run_here(inner: &QueueInner, dir: &Path) -> worker::Done {
    run_claimed(inner, dir, |_| {})
}

/// As `run_here`, telling `meanwhile` the job's id once it is claimed, before its line begins.
fn run_claimed(inner: &QueueInner, dir: &Path, meanwhile: impl FnOnce(i64)) -> worker::Done {
    let mut conn = db::open(&dir.join("library.db")).unwrap();
    let (job, claim) = inner.claim(&mut conn).unwrap().unwrap();
    meanwhile(job.id);
    let outcome = Ok(worker::execute(inner, &mut conn, &job));
    drop(claim);
    settle(inner, &conn, &job, &outcome).unwrap();
    let Ok(Ok(done)) = outcome else {
        panic!("job {} failed", job.id);
    };
    done
}

/// Closes the app, as far as the queue knows, as this thread asks for its `nth` turn of the
/// disk from now on.
fn stop_at_turn(inner: &Arc<QueueInner>, nth: u32) {
    let inner = Arc::clone(inner);
    let mut asked = 0;
    crate::fs::just_after_queueing(move || {
        asked += 1;
        if asked == nth {
            inner.stop.store(true, Ordering::Relaxed);
        }
    });
}

/// Has `acts` done on another thread while this one runs a delete: the first of them after this
/// thread's `nth` turn of the disk from now on, each later one after its next. What it returns
/// waits for them to end.
fn meanwhile(
    dir: &Path,
    nth: u32,
    acts: impl FnOnce(&Connection) + Send + 'static,
) -> impl FnOnce() {
    let db_path = dir.join("library.db");
    let bin = stand_in().dir().unwrap().to_path_buf();
    let mut acts = Some(acts);
    let mut in_line: Option<mpsc::Receiver<()>> = None;
    let mut asked = 0;
    let acting = Arc::new(Mutex::new(None));
    let started = Arc::clone(&acting);
    crate::fs::just_after_queueing(move || {
        asked += 1;
        if asked == nth {
            let (queued, heard) = mpsc::channel();
            let (acts, db_path, bin) = (acts.take().unwrap(), db_path.clone(), bin.clone());
            in_line = Some(heard);
            *lock(&started) = Some(std::thread::spawn(move || {
                stand_in_as(Fake::new(Stand::Recycles(bin)));
                let conn = db::open(&db_path).unwrap();
                crate::fs::just_after_queueing(move || {
                    let _ = queued.send(());
                });
                acts(&conn);
            }));
        }
        if let Some(in_line) = &in_line {
            let _ = in_line.recv();
        }
    });
    move || {
        let acting = lock(&acting).take();
        acting.expect("the turn came").join().unwrap();
    }
}

/// Puts files the Recycle Bin holds back in their folder, or in `into`, as the Trash does.
fn put_back(conn: &Connection, ids: &[i64], into: Option<i64>) {
    let batch = crate::db::journal::new_batch();
    let back = crate::fs::trash::restore_items(conn, ids, into, &batch).unwrap();
    assert_eq!(back.restored as usize, ids.len(), "{back:?}");
}

#[test]
fn a_delete_of_a_few_files_goes_at_once_and_of_more_runs_as_a_job_with_its_line() {
    let (conn, dir, _, ids) = library_to_delete("delete-job", kinds::AT_ONCE + 1);
    let few = crate::commands::trash::start_trash(&conn, &ids[..kinds::AT_ONCE], 0).unwrap();
    let crate::commands::trash::ItemsTrashed::Done {
        report,
        batch: Some(went),
    } = few
    else {
        panic!("a few go at once");
    };
    assert_eq!(report.trashed as usize, kinds::AT_ONCE);

    let rest = [ids[kinds::AT_ONCE], ids[0]];
    let crate::commands::trash::ItemsTrashed::Started { job_id } =
        crate::commands::trash::start_trash(&conn, &[&ids[..], &rest[..]].concat(), 2).unwrap()
    else {
        panic!("more are a job");
    };
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);
    let waiting = Deleting {
        job_id,
        kind: DeleteKind::Files,
        name: String::new(),
        done: 0,
        whole: 13,
    };
    assert_eq!(inner.progress(&conn).unwrap().deletes, [waiting]);
    assert_eq!(table::counts(&conn).unwrap().pending, 0);
    assert_eq!(
        crate::db::journal::latest_batch(&conn).unwrap(),
        Some(went.batch_id),
        "the job's batch is no act until it ends"
    );

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Files {
        job_id: ended,
        batch,
        report,
        gone,
        whole,
        asked,
        cancelled,
        stopped,
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted");
    };
    assert_eq!(
        (ended, gone, whole, asked, cancelled, stopped),
        (job_id, 0, 13, 2, false, None)
    );
    assert_eq!(report.trashed, 1);
    assert!(
        report.refused.is_empty(),
        "the rest were in the Trash already, so passed over: {:?}",
        report.refused
    );
    assert_eq!(batch.map(|went| went.files), Some(1));
    assert!(inner.progress(&conn).unwrap().deletes.is_empty());
    assert!(
        !dir.join(format!("library/Trips/IMG_{}.jpg", kinds::AT_ONCE))
            .exists()
    );
}

#[test]
fn a_delete_going_on_after_a_restart_ends_with_nothing_asked() {
    let (conn, dir, _, ids) = library_to_delete("delete-resumed-asked", kinds::AT_ONCE + 1);
    let job_id = enqueue_trash(&conn, &ids, 2).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 3);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    inner.stop.store(false, Ordering::Relaxed);

    assert_eq!(forget_asked(&conn).unwrap(), 1);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Files {
        job_id: ended,
        asked,
        cancelled,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted");
    };
    assert_eq!((ended, asked, cancelled), (job_id, 0, false));
}

#[test]
fn a_delete_claimed_and_not_yet_begun_is_listed_and_one_ended_is_never_listed_again() {
    let (conn, dir, _, ids) = library_to_delete("delete-claimed", kinds::AT_ONCE + 1);
    let job_id = enqueue_trash(&conn, &ids, 0).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);
    let mut worker = db::open(&dir.join("library.db")).unwrap();
    let (job, claim) = inner.claim(&mut worker).unwrap().unwrap();
    assert_eq!(job.id, job_id);
    let listed = |inner: &QueueInner| {
        let deletes = inner.progress(&conn).unwrap().deletes;
        deletes
            .iter()
            .map(|one| (one.job_id, one.done))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        listed(&inner),
        [(job_id, 0)],
        "claimed, its line not yet begun"
    );

    let outcome = Ok(worker::execute(&inner, &mut worker, &job));
    assert!(matches!(heard.try_recv().unwrap(), Deleted::Files { .. }));
    drop(claim);
    assert!(listed(&inner).is_empty(), "ended, its row still running");
    settle(&inner, &worker, &job, &outcome).unwrap();
    assert!(listed(&inner).is_empty());
    assert!(lock(&inner.ended).is_empty());
}

#[test]
fn a_delete_cancelled_between_its_claim_and_its_line_stops_at_its_first_halt() {
    let count = kinds::AT_ONCE + 1;
    let (conn, dir, _, ids) = library_to_delete("delete-cancel-claimed", count);
    let job_id = enqueue_trash(&conn, &ids, 0).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);
    let mut stopped = false;
    let done = run_claimed(&inner, &dir, |claimed| {
        stopped = inner.cancel_delete(&conn, claimed).unwrap();
    });

    assert!(matches!(done, worker::Done::Finished));
    let Deleted::Files {
        job_id: ended,
        batch,
        report,
        cancelled,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted");
    };
    assert_eq!(
        (stopped, ended, cancelled),
        (true, job_id, true),
        "Cancel found it claimed"
    );
    assert_eq!((batch, report.trashed), (None, 0), "nothing went");
    assert_eq!(on_disk(&dir, count), count);
    assert!(lock(&inner.cancelled).is_empty());
}

#[test]
fn a_folder_holding_more_files_than_go_at_once_is_deleted_as_a_job_with_its_line() {
    let (conn, dir, trips, _) = library_to_delete("delete-folder-job", kinds::AT_ONCE + 1);
    let few =
        crate::commands::folders::start_folder_delete(&conn, trips, Some(Contents::Trash), None);
    let Ok(crate::commands::folders::FolderDeleted::Started { job_id }) = few else {
        panic!("a job: {few:?}");
    };
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);
    assert_eq!(
        inner.progress(&conn).unwrap().deletes,
        [Deleting {
            job_id,
            kind: DeleteKind::Folder,
            name: "Trips".into(),
            done: 0,
            whole: 11,
        }]
    );

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Folder {
        name,
        batch,
        report,
        cancelled,
        stopped,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("a folder was deleted");
    };
    assert_eq!((name.as_str(), cancelled, stopped), ("Trips", false, None));
    assert!(report.deleted, "{report:?}");
    assert_eq!(batch.map(|went| went.files), Some(11));
    assert!(!dir.join("library/Trips").exists());

    let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!(back.files_back, 11);
    assert!(dir.join("library/Trips/IMG_0.jpg").is_file());
}

#[test]
fn empty_trash_runs_as_a_job_with_its_line_and_no_cancel_once_it_runs() {
    let (conn, dir, _, ids) = library_to_delete("empty-job", 2);
    crate::fs::trash::trash_items(&conn, &ids, &crate::db::journal::new_batch()).unwrap();
    let asked = crate::fs::empty::to_empty(&conn).unwrap();
    let job_id = enqueue_empty(&conn, asked.files).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);
    assert_eq!(
        inner.progress(&conn).unwrap().deletes[0].kind,
        DeleteKind::Empty
    );
    let running = inner.deletes.begin(
        &inner,
        job_id + 1,
        Deleting {
            job_id: job_id + 1,
            kind: DeleteKind::Empty,
            name: String::new(),
            done: 1,
            whole: 2,
        },
    );
    assert!(
        !inner.cancel_delete(&conn, job_id + 1).unwrap(),
        "what has gone has gone"
    );
    drop(running);

    let mut stops = true;
    let done = run_claimed(&inner, &dir, |claimed| {
        stops = inner.cancel_delete(&conn, claimed).unwrap();
    });
    assert!(matches!(done, worker::Done::Finished));
    assert!(!stops, "claimed, it has no Cancel either");
    let Deleted::Empty {
        emptied,
        cancelled,
        stopped,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("the Trash was emptied");
    };
    assert_eq!((emptied.deleted, cancelled, stopped), (2, false, None));
    assert!(crate::fs::empty::to_empty(&conn).unwrap().files.is_empty());
}

#[test]
fn a_waiting_delete_says_its_line_without_the_record_of_its_files_being_read() {
    let (conn, dir, _, _) = library_to_delete("delete-head", 0);
    for kind in [kinds::TRASH, kinds::FOR_GOOD, kinds::DELETE_FOLDER] {
        let unread = r#"{"name": "Trips", "whole": 13, "known": "read when the job runs"}"#;
        table::enqueue(&conn, kind, unread, kinds::PRIORITY_COPY).unwrap();
    }
    let (said, _heard) = mpsc::channel();
    let deletes = hearing_deletes(&dir, said).progress(&conn).unwrap().deletes;

    let says = |line: &Deleting| (line.kind, line.name.clone(), line.whole);
    assert_eq!(
        deletes.iter().map(says).collect::<Vec<_>>(),
        [
            (DeleteKind::Files, String::new(), 13),
            (DeleteKind::ForGood, String::new(), 13),
            (DeleteKind::Folder, "Trips".to_owned(), 13)
        ]
    );
}

#[test]
fn a_hold_takes_each_waiting_delete_off_the_queue_and_ends_its_line() {
    let (conn, dir, trips, ids) = library_to_delete("delete-held", kinds::AT_ONCE + 1);
    let trash = enqueue_trash(&conn, &ids, 2).unwrap();
    enqueue_delete_folder(&conn, trips, Discard::Trash).unwrap();
    enqueue_empty(&conn, Vec::new()).unwrap();
    enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    let (said, heard) = mpsc::channel();
    let queue = JobQueue {
        inner: Arc::new(hearing_deletes(&dir, said)),
        threads: Mutex::new(Vec::new()),
    };
    let inner = &*queue.inner;

    let hold = queue.hold().unwrap();
    let ended: Vec<Deleted> = heard.try_iter().collect();
    assert!(ended.iter().all(|deleted| match deleted {
        Deleted::Files { cancelled, .. }
        | Deleted::Folder { cancelled, .. }
        | Deleted::Empty { cancelled, .. }
        | Deleted::ForGood { cancelled, .. } => *cancelled,
    }));
    assert_eq!(ended.len(), 4);
    assert!(
        ended
            .iter()
            .any(|deleted| matches!(deleted, Deleted::Files { asked: 2, .. })),
        "what its start carried comes back with its end"
    );
    assert!(
        ended.iter().any(
            |deleted| matches!(deleted, Deleted::ForGood { drives, .. } if *drives == stick())
        )
    );
    assert!(inner.progress(&conn).unwrap().deletes.is_empty());
    assert!(
        ids.iter()
            .all(|id| crate::db::items::is_live(&conn, *id).unwrap())
    );
    assert!(
        !inner.cancel_delete(&conn, trash).unwrap(),
        "nothing is left"
    );
    assert_eq!(table::counts(&conn).unwrap().pending, 0);
    drop(hold);
}

/// As `run_here`, the queue held once the job is claimed and before its line begins, as a
/// restore of the index can hold it.
fn run_held(inner: QueueInner, dir: &Path) -> worker::Done {
    run_held_then(inner, dir, |_, _| {})
}

/// As `run_held`, telling `then` the queue and the job's id once the hold is taken.
fn run_held_then(
    inner: QueueInner,
    dir: &Path,
    then: impl FnOnce(&QueueInner, i64),
) -> worker::Done {
    let queue = JobQueue {
        inner: Arc::new(inner),
        threads: Mutex::new(Vec::new()),
    };
    let mut hold = None;
    let done = run_claimed(&queue.inner, dir, |claimed| {
        hold = Some(queue.hold().unwrap());
        then(&queue.inner, claimed);
    });
    drop(hold);
    done
}

#[test]
fn a_hold_stops_a_copy_claimed_and_not_yet_begun() {
    let (conn, dir, trips, entries) = library_with_downloads("copy-held-claimed");
    let job_id = enqueue_copy(&conn, trips, &entries).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = QueueInner::new(
        dir.join("library.db"),
        dir.join("thumbs"),
        None,
        Listeners {
            copied: Box::new(move |copied| {
                let _ = said.send(copied.clone());
            }),
            ..Listeners::default()
        },
    );

    assert!(matches!(run_held(inner, &dir), worker::Done::Finished));
    let copied = heard.try_recv().unwrap();
    assert_eq!(
        (copied.job_id, copied.cancelled, copied.batch),
        (job_id, true, None)
    );
    assert!(
        !dir.join("library/Trips/IMG_5001.jpg").exists(),
        "nothing came in"
    );
}

#[test]
fn a_hold_stops_an_export_claimed_and_not_yet_begun() {
    let (conn, dir, trips) = library_to_export("export-held-claimed");
    let dest = dir.join("Exports/Trips.zip");
    let scope = Scope::Branch { folder_id: trips };
    let job_id = enqueue_export(&conn, &scope, Naming::Keep, &dest).unwrap();
    let (said, heard) = mpsc::channel();

    assert!(matches!(
        run_held(hearing(&dir, said), &dir),
        worker::Done::Finished
    ));
    let exported = heard.try_recv().unwrap();
    assert_eq!(
        (exported.job_id, exported.end, exported.written),
        (job_id, End::Cancelled, 0)
    );
    assert_eq!(
        std::fs::read_dir(dir.join("Exports")).unwrap().count(),
        0,
        "nothing of it is left behind"
    );
}

#[test]
fn a_hold_stops_a_move_claimed_and_not_yet_begun() {
    let (conn, dir, trips, people, ids) = library_to_move("move-held-claimed");
    let job_id = enqueue_move_items(&conn, &ids, people).unwrap();
    let (said, heard) = mpsc::channel();

    assert!(matches!(
        run_held(hearing_moves(&dir, said), &dir),
        worker::Done::Finished
    ));
    let moved = heard.try_recv().unwrap();
    assert_eq!(
        (moved.job_id, moved.cancelled, moved.batch),
        (job_id, true, None)
    );
    assert_eq!(in_folder(&conn, &ids, trips), 2, "nothing went");
    assert!(dir.join("library/Trips/IMG_1.jpg").is_file());
}

#[test]
fn a_hold_leaves_an_empty_trash_claimed_and_not_yet_begun_to_run() {
    let (conn, dir, _, ids) = library_to_delete("empty-held-claimed", 2);
    crate::fs::trash::trash_items(&conn, &ids, &crate::db::journal::new_batch()).unwrap();
    let job_id = enqueue_empty(&conn, crate::fs::empty::to_empty(&conn).unwrap().files).unwrap();
    let (said, heard) = mpsc::channel();

    let done = run_held_then(hearing_deletes(&dir, said), &dir, |inner, claimed| {
        assert!(
            !lock(&inner.cancelled).contains(&claimed),
            "a hold marks no Empty Trash cancelled"
        );
    });
    assert!(matches!(done, worker::Done::Finished));
    let Deleted::Empty {
        job_id: ended,
        emptied,
        cancelled,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("the Trash was emptied");
    };
    assert_eq!((ended, emptied.deleted, cancelled), (job_id, 2, false));
    assert!(crate::fs::empty::to_empty(&conn).unwrap().files.is_empty());
}

#[test]
fn an_empty_trash_going_on_after_a_restart_counts_what_its_first_run_deleted() {
    let (conn, dir, _, ids) = library_to_delete("empty-resumed", 4);
    crate::fs::trash::trash_items(&conn, &ids, &crate::db::journal::new_batch()).unwrap();
    enqueue_empty(&conn, crate::fs::empty::to_empty(&conn).unwrap().files).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 2);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    assert!(heard.try_recv().is_err());
    assert_eq!(crate::fs::empty::to_empty(&conn).unwrap().files.len(), 2);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Empty { emptied, .. } = heard.try_recv().unwrap() else {
        panic!("the Trash was emptied");
    };
    assert_eq!((emptied.deleted, emptied.bytes), (4, 20));
    assert!(crate::fs::empty::to_empty(&conn).unwrap().files.is_empty());
}

#[test]
fn a_folder_delete_going_on_after_a_restart_counts_what_its_first_run_deleted_for_good() {
    let (conn, dir, trips, _) = library_to_delete("delete-folder-resumed", 4);
    let mut bin = Fake::new(Stand::Recycles(dir.join("bin")));
    bin.binless = vec![(dir.join("library/Trips"), "USB Drive (E:)".into())];
    stand_in_as(bin);
    enqueue_delete_folder(&conn, trips, Discard::Permanently).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 3);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    assert!(heard.try_recv().is_err());
    assert_eq!(crate::db::items::live_under(&conn, trips).unwrap().len(), 2);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Folder { report, batch, .. } = heard.try_recv().unwrap() else {
        panic!("a folder was deleted");
    };
    assert!(report.deleted, "{report:?}");
    assert_eq!((report.outright, batch), (4, None));
    assert!(!dir.join("library/Trips").exists());
}

/// Refuses every rewrite of a job's payload, on every connection to the library, while
/// `run` runs.
fn refusing_carry<T>(conn: &Connection, run: impl FnOnce() -> T) -> T {
    conn.execute_batch(
        "CREATE TRIGGER refuse_carry BEFORE UPDATE OF payload ON job
         BEGIN SELECT RAISE(ABORT, 'refused'); END;",
    )
    .unwrap();
    let ran = run();
    conn.execute_batch("DROP TRIGGER refuse_carry").unwrap();
    ran
}

fn waits_unspent(conn: &Connection, job_id: i64) {
    let (status, attempts): (String, i64) = conn
        .query_row(
            "SELECT status, attempts FROM job WHERE id = ?1",
            [job_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!((status.as_str(), attempts), ("pending", 0));
}

#[test]
fn a_folder_delete_whose_carry_cannot_be_written_still_pauses_and_goes_on_at_the_next_launch() {
    let (conn, dir, trips, _) = library_to_delete("delete-folder-uncarried", 4);
    trips_on_a_stick(&dir);
    let job_id = enqueue_delete_folder(&conn, trips, Discard::Permanently).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 3);

    let paused = refusing_carry(&conn, || run_here(&inner, &dir));
    assert!(matches!(paused, worker::Done::Paused));
    assert!(heard.try_recv().is_err());
    waits_unspent(&conn, job_id);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Folder { report, gone, .. } = heard.try_recv().unwrap() else {
        panic!("a folder was deleted");
    };
    assert!(report.deleted, "{report:?}");
    assert_eq!(report.outright, 2, "what the first run did was not carried");
    assert_eq!(gone, 2, "so it counts as gone");
    assert!(!dir.join("library/Trips").exists());
}

/// Sends the files to the Trash and queues Empty Trash… over them, the first it counts in the
/// bin of a drive that is away, so it stays; its id.
fn empty_with_one_away(conn: &Connection, ids: &[i64]) -> i64 {
    crate::fs::trash::trash_items(conn, ids, &crate::db::journal::new_batch()).unwrap();
    let away = crate::fs::empty::to_empty(conn).unwrap().files[0].item_id;
    let (_, itself) = crate::db::items::binned(conn, away).unwrap().unwrap();
    let letter = ('D'..='Z')
        .rev()
        .find(|letter| !Path::new(&format!(r"{letter}:\")).is_dir())
        .unwrap();
    let binned = format!(r"{letter}:\$Recycle.Bin\$RAWAY.jpg");
    crate::db::items::set_binned(conn, away, &binned, &itself).unwrap();
    let asked = crate::fs::empty::to_empty(conn).unwrap();
    assert_eq!(asked.files[0].item_id, away);
    enqueue_empty(conn, asked.files).unwrap();
    away
}

#[test]
fn an_empty_trash_going_on_after_a_restart_still_names_what_its_first_run_kept() {
    let (conn, dir, _, ids) = library_to_delete("empty-kept-resumed", 4);
    let away = empty_with_one_away(&conn, &ids);
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 2);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Empty { emptied, .. } = heard.try_recv().unwrap() else {
        panic!("the Trash was emptied");
    };
    assert_eq!((emptied.deleted, emptied.gone, emptied.kept), (3, 0, 1));
    assert_eq!(
        emptied.stayed.iter().map(|row| row.id).collect::<Vec<_>>(),
        [away]
    );
}

#[test]
fn an_empty_trash_taken_off_the_queue_after_a_restart_still_names_what_its_first_run_kept() {
    let (conn, dir, _, ids) = library_to_delete("empty-kept-held", 4);
    let away = empty_with_one_away(&conn, &ids);
    let (said, heard) = mpsc::channel();
    let queue = JobQueue {
        inner: Arc::new(hearing_deletes(&dir, said)),
        threads: Mutex::new(Vec::new()),
    };
    stop_at_turn(&queue.inner, 2);
    assert!(matches!(run_here(&queue.inner, &dir), worker::Done::Paused));
    queue.inner.stop.store(false, Ordering::Relaxed);

    let hold = queue.hold().unwrap();
    let Deleted::Empty {
        emptied, cancelled, ..
    } = heard.try_recv().unwrap()
    else {
        panic!("the Trash was emptied");
    };
    assert!(cancelled);
    assert_eq!((emptied.deleted, emptied.gone, emptied.kept), (1, 0, 1));
    assert_eq!(
        emptied.stayed.iter().map(|row| row.id).collect::<Vec<_>>(),
        [away]
    );
    assert_eq!(table::counts(&conn).unwrap().pending, 0);
    drop(hold);
}

/// Puts Trips on a drive with no Recycle Bin, for this thread.
fn trips_on_a_stick(dir: &Path) -> std::rc::Rc<Fake> {
    let mut bin = Fake::new(Stand::Recycles(dir.join("bin")));
    bin.binless = vec![(dir.join("library/Trips"), "USB Drive (E:)".into())];
    stand_in_as(bin)
}

fn stick() -> Vec<String> {
    vec!["USB Drive (E:)".to_owned()]
}

/// The stick as a question names it, but for what tells it from another drive.
fn asked_stick() -> Vec<AskedDrive> {
    let of = |drive| AskedDrive {
        drive,
        on: Drives::default(),
    };
    stick().into_iter().map(of).collect()
}

fn set_readonly(file: &Path, readonly: bool) {
    let mut permissions = std::fs::metadata(file).unwrap().permissions();
    permissions.set_readonly(readonly);
    std::fs::set_permissions(file, permissions).unwrap();
}

fn on_disk(dir: &Path, count: usize) -> usize {
    (0..count)
        .filter(|n| dir.join(format!("library/Trips/IMG_{n}.jpg")).exists())
        .count()
}

#[test]
fn delete_permanently_of_more_files_than_go_at_once_runs_as_a_job_and_drops_the_redo() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-job", count);
    let bin = trips_on_a_stick(&dir);
    let few = crate::commands::trash::start_for_good(&conn, &ids[..1], &asked_stick()).unwrap();
    let crate::commands::trash::ItemsGone::Done { report } = few else {
        panic!("a few go at once");
    };
    assert_eq!(report.deleted, 1);
    let renamed = crate::db::journal::new_batch();
    crate::fs::items::rename(&conn, ids[1], "renamed.jpg", &renamed).unwrap();
    crate::fs::undo::undo_last(&conn).unwrap().unwrap();
    assert!(crate::fs::redo::can_redo(&conn, &renamed).unwrap());

    let rest = &ids[1..];
    let crate::commands::trash::ItemsGone::Started { job_id } =
        crate::commands::trash::start_for_good(&conn, rest, &asked_stick()).unwrap()
    else {
        panic!("more are a job");
    };
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);
    let waiting = Deleting {
        job_id,
        kind: DeleteKind::ForGood,
        name: String::new(),
        done: 0,
        whole: 11,
    };
    assert_eq!(inner.progress(&conn).unwrap().deletes, [waiting]);
    assert_eq!(table::counts(&conn).unwrap().pending, 0);
    assert_eq!(on_disk(&dir, count), 11, "nothing goes until it runs");

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let ended = heard.try_recv().unwrap();
    assert_eq!(
        ended,
        Deleted::ForGood {
            job_id,
            report: GoneReport {
                deleted: 11,
                refused: Vec::new(),
            },
            gone: 0,
            whole: 11,
            drives: stick(),
            cancelled: false,
            stopped: None,
        }
    );
    assert_eq!(on_disk(&dir, count), 0);
    assert!(
        rest.iter()
            .all(|id| !crate::db::items::is_live(&conn, *id).unwrap())
    );
    assert!(bin.asked.borrow().is_empty());
    assert!(!crate::fs::redo::can_redo(&conn, &renamed).unwrap());
    assert!(inner.progress(&conn).unwrap().deletes.is_empty());
}

#[test]
fn delete_permanently_cancelled_stops_after_the_file_in_hand_and_counts_what_went() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-cancelled", count);
    trips_on_a_stick(&dir);
    let job_id = enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    let cancelling = Arc::clone(&inner);
    let db_path = dir.join("library.db");
    let mut asked = 0;
    let seen = Arc::new(Mutex::new(Vec::new()));
    let seeing = Arc::clone(&seen);
    crate::fs::just_after_queueing(move || {
        asked += 1;
        let line = cancelling.progress(&db::open(&db_path).unwrap()).unwrap();
        lock(&seeing).push(line.deletes[0].done);
        if asked == 3 {
            let conn = db::open(&db_path).unwrap();
            assert!(cancelling.cancel_delete(&conn, job_id).unwrap());
        }
    });

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    assert_eq!(*lock(&seen), [0, 1, 2], "each file counted as it goes");
    let Deleted::ForGood {
        report,
        whole,
        cancelled,
        stopped,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted permanently");
    };
    assert_eq!(
        (report.deleted, whole, cancelled, stopped),
        (3, 12, true, None)
    );
    assert!(report.refused.is_empty());
    assert_eq!(on_disk(&dir, count), 9);
    let live = ids
        .iter()
        .filter(|id| crate::db::items::is_live(&conn, **id).unwrap())
        .count();
    assert_eq!(live, 9);
    assert!(inner.progress(&conn).unwrap().deletes.is_empty());
}

#[test]
fn delete_permanently_going_on_after_a_restart_counts_both_runs_and_what_stayed() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-resumed", count);
    trips_on_a_stick(&dir);
    let kept = dir.join("library/Trips/IMG_1.jpg");
    set_readonly(&kept, true);
    let job_id = enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 3);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    assert!(heard.try_recv().is_err());
    assert_eq!(on_disk(&dir, count), 10);
    let carried = carried_for_good(&conn);
    assert_eq!(
        (carried.tried, carried.way.deleted, carried.gone),
        (3, 2, 0)
    );
    assert_eq!(carried.refused.len(), 1);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    set_readonly(&kept, false);
    let Deleted::ForGood {
        job_id: ended,
        report,
        gone,
        whole,
        drives,
        cancelled,
        stopped,
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted permanently");
    };
    assert_eq!(
        (
            ended,
            report.deleted,
            gone,
            whole,
            drives,
            cancelled,
            stopped
        ),
        (job_id, 11, 0, 12, stick(), false, None)
    );
    assert_eq!(
        report
            .refused
            .iter()
            .map(|one| (one.id, &one.reason))
            .collect::<Vec<_>>(),
        [(ids[1], &Reason::PermissionDenied)]
    );
    assert!(kept.is_file());
    assert_eq!(on_disk(&dir, count), 1);
}

#[test]
fn delete_permanently_whose_carry_cannot_be_written_still_pauses_and_goes_on_from_the_first() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-uncarried", count);
    trips_on_a_stick(&dir);
    let kept = dir.join("library/Trips/IMG_1.jpg");
    set_readonly(&kept, true);
    let job_id = enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 3);

    let paused = refusing_carry(&conn, || run_here(&inner, &dir));
    assert!(matches!(paused, worker::Done::Paused));
    assert!(heard.try_recv().is_err());
    assert_eq!(on_disk(&dir, count), 10);
    waits_unspent(&conn, job_id);

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    set_readonly(&kept, false);
    let Deleted::ForGood {
        job_id: ended,
        report,
        gone,
        whole,
        drives,
        cancelled,
        stopped,
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted permanently");
    };
    assert_eq!(
        (
            ended,
            report.deleted,
            gone,
            whole,
            drives,
            cancelled,
            stopped
        ),
        (job_id, 9, 2, 12, stick(), false, None),
        "what the first run deleted was not carried, so it had gone by the second"
    );
    assert_eq!(
        report
            .refused
            .iter()
            .map(|one| (one.id, &one.reason))
            .collect::<Vec<_>>(),
        [(ids[1], &Reason::PermissionDenied)],
        "tried again from the first, the file that stayed is named once"
    );
    assert!(kept.is_file());
    assert_eq!(on_disk(&dir, count), 1);
}

#[test]
fn delete_permanently_cancelled_as_it_waits_after_a_restart_says_what_its_first_run_did() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-waiting", count);
    trips_on_a_stick(&dir);
    let kept = dir.join("library/Trips/IMG_1.jpg");
    set_readonly(&kept, true);
    let job_id = enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 3);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    inner.stop.store(false, Ordering::Relaxed);

    assert!(inner.cancel_delete(&conn, job_id).unwrap());
    set_readonly(&kept, false);
    let Deleted::ForGood {
        job_id: ended,
        report,
        gone,
        whole,
        drives,
        cancelled,
        stopped,
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted permanently");
    };
    assert_eq!(
        (
            ended,
            report.deleted,
            gone,
            whole,
            drives,
            cancelled,
            stopped
        ),
        (job_id, 2, 0, 12, stick(), true, None)
    );
    assert_eq!(
        report
            .refused
            .iter()
            .map(|one| (one.id, &one.reason))
            .collect::<Vec<_>>(),
        [(ids[1], &Reason::PermissionDenied)]
    );
    assert_eq!(on_disk(&dir, count), 10);
    assert!(table::queued(&conn, kinds::FOR_GOOD).unwrap().is_empty());
    assert!(inner.progress(&conn).unwrap().deletes.is_empty());
}

#[test]
fn delete_permanently_stopped_by_an_unreadable_index_still_counts_what_went() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-unreadable", count);
    trips_on_a_stick(&dir);
    let job_id = enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);
    let db_path = dir.join("library.db");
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

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::ForGood {
        job_id: ended,
        report,
        gone,
        whole,
        drives,
        cancelled,
        stopped,
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted permanently");
    };
    assert_eq!(
        (ended, report.deleted, gone, whole, drives, cancelled),
        (job_id, 3, 0, 12, stick(), false)
    );
    assert!(report.refused.is_empty());
    assert!(stopped.is_some(), "it says why it stopped");
    assert_eq!(on_disk(&dir, count), 9);
}

/// What a launch does to the deletes the one before left, before anything walks.
fn relaunch(conn: &Connection) {
    table::requeue_running(conn).unwrap();
    settle_deletes(conn).unwrap();
}

/// Leaves a permanent delete of `ids` as a crash does: claimed, the first three of its files deleted,
/// the fourth deleted with its row still live, and nothing carried.
fn killed_after_four(conn: &Connection, dir: &Path, ids: &[i64]) -> i64 {
    let job_id = enqueue_for_good(conn, ids, &asked_stick()).unwrap();
    let mut claiming = db::open(&dir.join("library.db")).unwrap();
    assert!(table::claim(&mut claiming, |_, _| ()).unwrap().is_some());
    let went = crate::fs::binless::delete_items(conn, &ids[..3], &[]).unwrap();
    assert_eq!(went.deleted, 3);
    std::fs::remove_file(dir.join("library/Trips/IMG_3.jpg")).unwrap();
    assert!(crate::db::items::is_live(conn, ids[3]).unwrap());
    job_id
}

/// What a selection's delete on the queue carries, whichever way it deletes.
fn carried_by(conn: &Connection, contents: Contents) -> kinds::SelectionPayload<serde_json::Value> {
    let kind = match contents {
        Contents::Trash => kinds::TRASH,
        _ => kinds::FOR_GOOD,
    };
    let queued = table::queued(conn, kind).unwrap().remove(0);
    serde_json::from_str(&queued.payload).unwrap()
}

fn carried_for_good(conn: &Connection) -> kinds::ForGoodPayload {
    let queued = table::queued(conn, kinds::FOR_GOOD).unwrap().remove(0);
    serde_json::from_str(&queued.payload).unwrap()
}

#[test]
fn delete_permanently_going_on_after_a_crash_counts_what_the_killed_run_deleted_as_gone() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-crashed", count);
    trips_on_a_stick(&dir);
    let job_id = killed_after_four(&conn, &dir, &ids);
    relaunch(&conn);
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    assert_eq!(
        heard.try_recv().unwrap(),
        Deleted::ForGood {
            job_id,
            report: GoneReport {
                deleted: 8,
                refused: Vec::new(),
            },
            gone: 4,
            whole: 12,
            drives: stick(),
            cancelled: false,
            stopped: None,
        }
    );
    assert_eq!(on_disk(&dir, count), 0);
    assert!(
        ids.iter()
            .all(|id| !crate::db::items::is_live(&conn, *id).unwrap())
    );
}

#[test]
fn delete_permanently_going_on_leaves_a_new_file_at_a_name_its_killed_run_deleted() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-new-file", count);
    trips_on_a_stick(&dir);
    killed_after_four(&conn, &dir, &ids);
    let trips = dir.join("library/Trips");
    for name in ["IMG_1.jpg", "IMG_3.jpg"] {
        std::fs::write(trips.join(name), "a new picture").unwrap();
    }
    relaunch(&conn);
    crate::fs::walk::reconcile(&conn).unwrap();
    assert!(
        crate::db::items::is_live(&conn, ids[1]).unwrap(),
        "the walk gives the new file the row of the old"
    );
    relaunch(&conn);
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::ForGood { report, gone, .. } = heard.try_recv().unwrap() else {
        panic!("files were deleted permanently");
    };
    assert_eq!((report.deleted, gone), (8, 3));
    assert_eq!(
        report.refused.iter().map(|row| row.id).collect::<Vec<_>>(),
        [ids[3]],
        "its row was still live, so all it can say is that a file of its name stays"
    );
    for name in ["IMG_1.jpg", "IMG_3.jpg"] {
        assert_eq!(
            std::fs::read_to_string(trips.join(name)).unwrap(),
            "a new picture"
        );
    }
    assert_eq!(on_disk(&dir, count), 2);
}

#[test]
fn delete_permanently_going_on_leaves_a_file_that_took_the_place_of_one_it_had_not_reached() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-another-card", count);
    trips_on_a_stick(&dir);
    enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 2);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    inner.stop.store(false, Ordering::Relaxed);
    let another = dir.join("library/Trips/IMG_9.jpg");
    std::fs::write(&another, "from another card").unwrap();
    relaunch(&conn);
    crate::fs::walk::reconcile(&conn).unwrap();

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::ForGood { report, gone, .. } = heard.try_recv().unwrap() else {
        panic!("files were deleted permanently");
    };
    assert_eq!((report.deleted, gone), (11, 0));
    assert_eq!(
        report.refused.iter().map(|row| row.id).collect::<Vec<_>>(),
        [ids[9]]
    );
    assert_eq!(
        std::fs::read_to_string(&another).unwrap(),
        "from another card"
    );
    assert_eq!(on_disk(&dir, count), 1);
}

#[test]
fn delete_permanently_going_on_leaves_a_new_file_the_index_read_before_the_crash() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, trips, ids) = library_to_delete("for-good-refreshed", count);
    trips_on_a_stick(&dir);
    killed_after_four(&conn, &dir, &ids);
    let taken = dir.join("library/Trips/IMG_1.jpg");
    std::fs::write(&taken, "a new picture").unwrap();
    crate::fs::walk::reconcile_folder(&conn, trips, &|_| {}).unwrap();
    assert!(
        crate::db::items::is_live(&conn, ids[1]).unwrap(),
        "Refresh gives the new file the row of the old"
    );
    relaunch(&conn);
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    assert_eq!(std::fs::read_to_string(&taken).unwrap(), "a new picture");
    let Deleted::ForGood { report, gone, .. } = heard.try_recv().unwrap() else {
        panic!("files were deleted permanently");
    };
    assert_eq!((report.deleted, gone), (8, 3));
    let [stayed] = report.refused.as_slice() else {
        panic!("one file stayed, not {:?}", report.refused);
    };
    assert_eq!((stayed.id, &stayed.reason), (ids[1], &Reason::Changed));
}

/// Holds a delete in hand while the file with the newest row, which it names, is deleted from under
/// it and `bytes` are pasted back under its name, last changed as it was when `same_time`; then has
/// it go on, in the same session or after it was `cut` short.
fn going_on_after_a_paste(name: &str, bytes: &str, same_time: bool, cut: Option<Cut>) {
    for contents in [Contents::Trash, Contents::Permanently] {
        let permanent = contents == Contents::Permanently;
        let count = kinds::AT_ONCE + 2;
        let own = format!("{name}-{contents:?}").to_lowercase();
        let (conn, dir, trips, mut ids) = library_to_delete(&own, count);
        let job_id = if permanent {
            trips_on_a_stick(&dir);
            ids.sort_unstable();
            enqueue_for_good(&conn, &ids, &asked_stick()).unwrap()
        } else {
            stand_in_as(Fake::new(Stand::Recycles(dir.join("bin"))));
            ids.sort_unstable();
            enqueue_trash(&conn, &ids, 0).unwrap()
        };
        let newest = ids[count - 1];
        let file = crate::db::items::file_of(&conn, newest).unwrap().unwrap();
        let there = dir.join("library/Trips").join(&file.disk_name);
        let changed = std::fs::metadata(&there).unwrap().modified().unwrap();
        let (said, heard) = mpsc::channel();
        let inner = Arc::new(hearing_deletes(&dir, said));
        if cut == Some(Cut::Closed) {
            stop_at_turn(&inner, 3);
            assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
            inner.stop.store(false, Ordering::Relaxed);
        }
        let mut claiming = db::open(&dir.join("library.db")).unwrap();
        assert!(table::claim(&mut claiming, |_, _| ()).unwrap().is_some());
        if permanent {
            crate::fs::binless::delete_items(&conn, &[newest], &[]).unwrap();
        } else {
            std::fs::remove_file(&there).unwrap();
            crate::fs::walk::reconcile_folder(&conn, trips, &|_| {}).unwrap();
        }
        assert!(!there.exists());

        let outside = dir.join("Downloads").join(&file.disk_name);
        std::fs::create_dir_all(outside.parent().unwrap()).unwrap();
        std::fs::write(&outside, bytes).unwrap();
        if same_time {
            let source = std::fs::File::options().write(true).open(&outside).unwrap();
            source.set_modified(changed).unwrap();
        }
        enqueue_copy(&conn, trips, &[outside]).unwrap();
        assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
        let pasted = crate::db::items::existing_by_disk_name(&conn, trips, &file.disk_name)
            .unwrap()
            .unwrap();
        assert_eq!(pasted.id, newest, "the pasted file is given the id again");
        match cut {
            Some(cut) => {
                relaunch(&conn);
                let carried = carried_by(&conn, contents);
                let ran = if cut == Cut::Closed { 3 } else { 0 };
                assert_eq!((carried.tried, carried.gone), (ran + 1, 1), "{contents:?}");
            }
            None => table::release(&conn, job_id).unwrap(),
        }

        assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
        assert_eq!(
            std::fs::read_to_string(&there).unwrap_or_default(),
            bytes,
            "{contents:?}"
        );
        let (went, gone, refused) = match heard.try_recv().unwrap() {
            Deleted::Files { report, gone, .. } => (report.trashed, gone, report.refused),
            Deleted::ForGood { report, gone, .. } => (report.deleted, gone, report.refused),
            other => panic!("files were deleted: {other:?}"),
        };
        assert_eq!((went, gone), (11, 1), "{contents:?}");
        assert!(refused.is_empty());
        assert!(crate::db::items::is_live(&conn, newest).unwrap());
        assert_eq!(on_disk(&dir, count), 1);
    }
}

#[test]
fn a_selection_s_delete_going_on_leaves_a_file_pasted_before_it_that_took_a_removed_one_s_id() {
    going_on_after_a_paste("pasted-closed", "a new picture", false, Some(Cut::Closed));
    going_on_after_a_paste("pasted-crashed", "a new picture", false, Some(Cut::Crashed));
}

#[test]
fn a_selection_s_delete_going_on_leaves_the_same_picture_pasted_back_before_it() {
    going_on_after_a_paste("pasted-back-closed", "bytes", true, Some(Cut::Closed));
    going_on_after_a_paste("pasted-back-crashed", "bytes", true, Some(Cut::Crashed));
}

#[test]
fn a_selection_s_delete_leaves_a_file_given_the_id_of_one_removed_while_it_waited() {
    going_on_after_a_paste("pasted-waiting", "a new picture", false, None);
    going_on_after_a_paste("pasted-back-waiting", "bytes", true, None);
}

#[test]
fn delete_permanently_still_deletes_a_file_edited_while_it_waited() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, trips, ids) = library_to_delete("for-good-edited", count);
    trips_on_a_stick(&dir);
    enqueue_for_good(&conn, &ids, &asked_stick()).unwrap();
    for name in ["IMG_1.jpg", "IMG_2.jpg"] {
        std::fs::write(dir.join("library/Trips").join(name), "cropped since").unwrap();
    }
    crate::fs::walk::reconcile_folder(&conn, trips, &|_| {}).unwrap();
    std::fs::write(dir.join("library/Trips/IMG_2.jpg"), "and again").unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::ForGood { report, gone, .. } = heard.try_recv().unwrap() else {
        panic!("files were deleted permanently");
    };
    assert_eq!((report.deleted, gone), (12, 0));
    assert!(report.refused.is_empty());
    assert_eq!(on_disk(&dir, count), 0);
}

#[test]
fn delete_permanently_carries_what_had_gone_through_a_restart_and_a_cancel_as_it_waits() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-gone-carried", count);
    trips_on_a_stick(&dir);
    let job_id = killed_after_four(&conn, &dir, &ids);
    relaunch(&conn);
    let carried = carried_for_good(&conn);
    assert_eq!(
        (carried.tried, carried.way.deleted, carried.gone),
        (3, 0, 3)
    );
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_deletes(&dir, said));
    stop_at_turn(&inner, 3);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Paused));
    let carried = carried_for_good(&conn);
    assert_eq!(
        (carried.tried, carried.way.deleted, carried.gone),
        (6, 2, 4)
    );
    inner.stop.store(false, Ordering::Relaxed);
    relaunch(&conn);

    assert!(inner.cancel_delete(&conn, job_id).unwrap());
    let Deleted::ForGood {
        report,
        gone,
        cancelled,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted permanently");
    };
    assert_eq!((report.deleted, gone, cancelled), (2, 4, true));
    assert!(report.refused.is_empty());
    assert_eq!(on_disk(&dir, count), 6);
}

/// The job an earlier build left, three files over, which kept nothing of what its files were.
fn earlier_build_left(conn: &Connection, ids: &[i64]) {
    let stored = serde_json::json!({
        "itemIds": ids, "whole": 12, "tried": 3, "deleted": 3, "refused": [], "drives": stick(),
    })
    .to_string();
    table::enqueue(conn, kinds::FOR_GOOD, &stored, kinds::PRIORITY_COPY).unwrap();
}

#[test]
fn delete_permanently_queued_by_an_earlier_build_goes_on_and_counts_what_had_gone() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-earlier-build", count);
    trips_on_a_stick(&dir);
    let went = crate::fs::binless::delete_items(&conn, &ids[..4], &[]).unwrap();
    assert_eq!(went.deleted, 4);
    earlier_build_left(&conn, &ids);
    relaunch(&conn);
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::ForGood { report, gone, .. } = heard.try_recv().unwrap() else {
        panic!("files were deleted permanently");
    };
    assert_eq!((report.deleted, gone), (11, 1));
    assert!(report.refused.is_empty());
    assert_eq!(on_disk(&dir, count), 0);
}

#[test]
fn delete_permanently_queued_by_an_earlier_build_goes_by_the_index_as_the_launch_finds_it() {
    let count = kinds::AT_ONCE + 2;
    let (conn, dir, _, ids) = library_to_delete("for-good-earlier-changed", count);
    trips_on_a_stick(&dir);
    crate::fs::binless::delete_items(&conn, &ids[..3], &[]).unwrap();
    earlier_build_left(&conn, &ids);
    relaunch(&conn);
    let another = dir.join("library/Trips/IMG_9.jpg");
    std::fs::write(&another, "from another card").unwrap();
    crate::fs::walk::reconcile(&conn).unwrap();
    relaunch(&conn);
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::ForGood { report, gone, .. } = heard.try_recv().unwrap() else {
        panic!("files were deleted permanently");
    };
    assert_eq!((report.deleted, gone), (11, 0));
    assert_eq!(
        report.refused.iter().map(|row| row.id).collect::<Vec<_>>(),
        [ids[9]]
    );
    assert_eq!(on_disk(&dir, count), 1);
}

/// Starting the queue on a fresh library walks it and thumbnails its pictures, off this thread.
#[test]
fn a_walk_indexes_a_library_and_its_pictures_get_thumbnails() {
    let dir = scratch("walk-and-thumbs");
    let picture = image::DynamicImage::new_rgb8(64, 48);
    picture.save(dir.join("library/Trips/cairo.png")).unwrap();
    std::fs::write(dir.join("library/notes.txt"), "not a picture").unwrap();

    let db_path = dir.join("library.db");
    let mut conn = db::open(&db_path).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
    enqueue_index(&conn).unwrap();

    let (sent, received) = mpsc::channel();
    let queue = JobQueue::start(
        db_path,
        dir.join("thumbs"),
        None,
        Listeners {
            report: Box::new(move |progress| {
                let _ = sent.send(progress.clone());
            }),
            ..Listeners::default()
        },
    );
    let deadline = Instant::now() + Duration::from_secs(60);
    let mut settled = false;
    while !settled && Instant::now() < deadline {
        settled = received
            .recv_timeout(Duration::from_secs(1))
            .is_ok_and(|progress| progress.phase == Phase::Idle && progress.completed >= 2);
    }
    queue.stop();

    assert!(settled, "the queue reported itself idle after the work");
    let (width, height): (i64, i64) = conn
        .query_row(
            "SELECT width, height FROM item WHERE disk_name = 'cairo.png'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!((width, height), (64, 48));
    let thumbnails = walkdir::WalkDir::new(dir.join("thumbs"))
        .into_iter()
        .flatten()
        .filter(|entry| entry.file_type().is_file())
        .count();
    assert_eq!(
        thumbnails, 1,
        "one picture, one thumbnail; the text file gets none"
    );
}

#[test]
fn a_held_queue_starts_nothing_until_the_hold_is_dropped() {
    let dir = scratch("held");
    std::fs::write(dir.join("library/Trips/IMG_1.jpg"), "one").unwrap();
    let db_path = dir.join("library.db");
    let mut conn = db::open(&db_path).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
    let queue = JobQueue::start(db_path, dir.join("thumbs"), None, Listeners::default());

    let hold = queue.hold().unwrap();
    enqueue_index(&conn).unwrap();
    std::thread::sleep(Duration::from_secs(1));
    assert_eq!(table::counts(&conn).unwrap().pending, 1, "nothing starts");
    drop(hold);

    let deadline = Instant::now() + Duration::from_secs(60);
    while table::counts(&conn).unwrap().pending + table::counts(&conn).unwrap().running > 0
        && Instant::now() < deadline
    {
        std::thread::sleep(IDLE);
    }
    queue.stop();
    let walked: i64 = conn
        .query_row("SELECT COUNT(*) FROM item", [], |r| r.get(0))
        .unwrap();
    assert_eq!(walked, 1, "and it starts again once the hold goes");
}

#[test]
fn a_folder_asked_for_twice_is_walked_once() {
    let conn = crate::testing::conn();
    enqueue_folder_walk(&conn, 7).unwrap();
    enqueue_folder_walk(&conn, 7).unwrap();
    enqueue_folder_walk(&conn, 8).unwrap();
    assert_eq!(table::counts(&conn).unwrap().pending, 2);
}

#[test]
fn a_folder_read_again_through_the_queue_picks_up_a_new_picture_and_thumbnails_it() {
    let dir = scratch("folder-walk");
    let db_path = dir.join("library.db");
    let mut conn = db::open(&db_path).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
    crate::fs::walk::reconcile(&conn).unwrap();
    let root = crate::db::folders::source_root_folder(&conn, 1).unwrap();
    let trips = crate::db::folders::child_id(&conn, root, "Trips")
        .unwrap()
        .unwrap();

    image::DynamicImage::new_rgb8(32, 24)
        .save(dir.join("library/Trips/later.png"))
        .unwrap();
    enqueue_folder_walk(&conn, trips).unwrap();

    let (sent, received) = mpsc::channel();
    let queue = JobQueue::start(
        db_path,
        dir.join("thumbs"),
        None,
        Listeners {
            report: Box::new(move |progress| {
                let _ = sent.send(progress.clone());
            }),
            ..Listeners::default()
        },
    );
    let deadline = Instant::now() + Duration::from_secs(60);
    let mut settled = false;
    while !settled && Instant::now() < deadline {
        settled = received
            .recv_timeout(Duration::from_secs(1))
            .is_ok_and(|progress| progress.phase == Phase::Idle && progress.completed >= 2);
    }
    queue.stop();

    assert!(settled, "the queue reported itself idle after the work");
    let width: i64 = conn
        .query_row(
            "SELECT width FROM item WHERE disk_name = 'later.png' AND deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(width, 32);
}
