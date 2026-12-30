//! A folder made for files that come from another drive: the folder at once, the files as a job, and
//! the two one act.

use super::*;
use crate::commands::folders::start_fill;
use crate::db::{folders as rows, journal};
use crate::fs::acts::Act;
use crate::fs::fill::{Filled, Filling, Unmade};
use crate::fs::{fill, redo, undo};

struct Lib {
    conn: Connection,
    dir: PathBuf,
    trips: i64,
    phone: i64,
    ids: Vec<i64>,
}

/// `library_to_move` with a source of its own, Phone, holding nile.jpg and pyramid.jpg, on a drive
/// that is not there.
fn library(name: &str) -> Lib {
    let (conn, dir, trips, _, _) = library_to_move(name);
    std::fs::create_dir_all(dir.join("phone")).unwrap();
    for name in ["nile.jpg", "pyramid.jpg"] {
        std::fs::write(dir.join("phone").join(name), name).unwrap();
    }
    sources::add(&conn, &dir.join("phone"), "Phone", SourceKind::Library).unwrap();
    crate::fs::walk::reconcile(&conn).unwrap();
    let phone = rows::source_root_folder(&conn, 2).unwrap();
    let ids = crate::db::items::in_folder(&conn, phone)
        .unwrap()
        .iter()
        .map(|item| item.id)
        .collect();
    let lib = Lib {
        conn,
        dir,
        trips,
        phone,
        ids,
    };
    lib.phone_at(Path::new(r"Z:\Phone"));
    lib
}

impl Lib {
    fn phone_at(&self, root: &Path) {
        let set = "UPDATE source SET root = ?1 WHERE id = 2";
        self.conn
            .execute(set, [root.to_string_lossy().into_owned()])
            .unwrap();
    }

    fn plug_in(&self) {
        self.phone_at(&self.dir.join("phone"));
    }

    fn khan(&self) -> PathBuf {
        self.dir.join("library/Trips/Khan")
    }

    /// Khan made in Trips for the phone's files, and the job that moves them.
    fn start(&self) -> (i64, i64) {
        let filling = Filling::Files {
            item_ids: self.ids.clone(),
        };
        let filled = start_fill(&self.conn, self.trips, "Khan", &filling).unwrap();
        let Filled::Started { folder_id, job_id } = filled else {
            panic!("they go to another drive: {filled:?}");
        };
        (folder_id, job_id)
    }

    /// The same act gone inside the command, on one drive.
    fn filled(&self) -> (i64, crate::fs::acts::Batch) {
        self.plug_in();
        let filling = Filling::Files {
            item_ids: self.ids.clone(),
        };
        match start_fill(&self.conn, self.trips, "Khan", &filling).unwrap() {
            Filled::Done {
                folder_id: Some(made),
                batch: Some(batch),
                ..
            } => (made, *batch),
            filled => panic!("{filled:?}"),
        }
    }

    fn unmade(&self) -> Unmade {
        Unmade {
            parent_id: self.trips,
            parent: "Trips".into(),
            title: "Khan".into(),
        }
    }
}

fn from_phone(act: &Act) -> bool {
    matches!(act, Act::FillFolder { name, parent, filled }
        if name == "Khan" && parent == "Trips" && matches!(&**filled, Act::Move { .. }))
}

#[test]
fn a_folder_made_for_files_from_another_drive_is_one_act_with_their_move() {
    let lib = library("fill");
    let (made, job_id) = lib.start();
    assert!(lib.khan().is_dir());
    assert!(rows::is_live(&lib.conn, made).unwrap());
    assert_eq!(
        journal::latest_batch(&lib.conn).unwrap(),
        None,
        "Ctrl+Z passes over it while its files are on their way"
    );
    lib.plug_in();

    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&lib.dir, said);
    assert_eq!(inner.progress(&lib.conn).unwrap().moves[0].to, "Khan");
    assert!(matches!(run_here(&inner, &lib.dir), worker::Done::Finished));
    let moved = heard.try_recv().unwrap();
    assert_eq!(
        (moved.job_id, moved.folder_id, moved.unmade),
        (job_id, made, None)
    );
    let batch = moved.batch.unwrap();
    assert!(from_phone(&batch.act), "{:?}", batch.act);
    assert_eq!((batch.files, batch.folders), (2, 1));

    let back = undo::undo_last(&lib.conn).unwrap().unwrap();
    assert_eq!((back.files_back, back.folders_back), (2, 1));
    assert_eq!(in_folder(&lib.conn, &lib.ids, lib.phone), 2);
    assert!(!lib.khan().exists());
    assert_eq!(undo::undo_last(&lib.conn).unwrap(), None, "one undo");
}

#[test]
fn a_folder_whose_move_the_queue_would_not_take_is_not_made() {
    let lib = library("fill-unqueued");
    let filling = Filling::Files {
        item_ids: lib.ids.clone(),
    };
    let batch = journal::new_batch();
    let refused = fill::fill(
        &lib.conn,
        lib.trips,
        "Khan",
        &filling,
        &batch,
        |_, _, _, _| Err(crate::error::AppError::refused(Reason::Busy)),
    );
    assert!(refused.is_err());
    assert!(!lib.khan().exists());
    assert_eq!(
        rows::child_id(&lib.conn, lib.trips, "Khan").unwrap(),
        None,
        "neither the folder nor its row"
    );
    assert!(journal::batch(&lib.conn, &batch).unwrap().is_empty());
}

#[test]
fn a_crash_before_the_folder_has_its_row_leaves_an_empty_folder_the_next_walk_reads() {
    let mut lib = library("fill-killed");
    let filling = Filling::Files {
        item_ids: lib.ids.clone(),
    };
    let batch = journal::new_batch();
    let act = std::panic::AssertUnwindSafe(|| {
        fill::fill(
            &lib.conn,
            lib.trips,
            "Khan",
            &filling,
            &batch,
            |_, _, _, _| panic!("the app is gone"),
        )
    });
    assert!(std::panic::catch_unwind(act).is_err());
    assert!(lib.khan().is_dir());

    lib.conn = crate::db::open(&lib.dir.join("library.db")).unwrap();
    let khan = || rows::child_id(&lib.conn, lib.trips, "Khan").unwrap();
    assert_eq!(khan(), None);
    assert!(journal::batch(&lib.conn, &batch).unwrap().is_empty());
    crate::fs::walk::reconcile(&lib.conn).unwrap();
    assert!(khan().is_some());
    assert_eq!(undo::undo_last(&lib.conn).unwrap(), None);
}

#[test]
fn a_folder_whose_move_is_cancelled_before_anything_went_is_taken_away() {
    for claimed in [false, true] {
        let lib = library(&format!("fill-cancelled-{claimed}"));
        let (_, job_id) = lib.start();
        lib.plug_in();
        let (said, heard) = mpsc::channel();
        let inner = hearing_moves(&lib.dir, said);
        if claimed {
            run_claimed(&inner, &lib.dir, |job_id| {
                assert!(inner.cancel_move(&lib.conn, job_id).unwrap());
            });
        } else {
            assert!(inner.cancel_move(&lib.conn, job_id).unwrap());
        }
        let moved = heard.try_recv().unwrap();
        assert!(moved.cancelled);
        assert_eq!((moved.batch, moved.unmade), (None, Some(lib.unmade())));
        assert_eq!(moved.to, "Khan", "still said by its name");
        assert!(!lib.khan().exists());
        assert_eq!(in_folder(&lib.conn, &lib.ids, lib.phone), 2);
        assert_eq!(undo::undo_last(&lib.conn).unwrap(), None);
    }
}

#[test]
fn a_folder_none_of_its_files_could_reach_is_taken_away_and_the_files_say_why() {
    let lib = library("fill-away");
    lib.start();
    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&lib.dir, said);
    run_here(&inner, &lib.dir);
    let moved = heard.try_recv().unwrap();
    assert_eq!((moved.batch, moved.unmade), (None, Some(lib.unmade())));
    let away = Reason::Offline {
        source: "Phone".into(),
    };
    assert_eq!(moved.refused.len(), 2);
    assert!(
        moved.refused.iter().all(|one| one.reason == away),
        "{:?}",
        moved.refused
    );
    assert!(!lib.khan().exists());
}

#[test]
fn a_folder_something_else_came_into_meanwhile_stays_when_its_move_is_cancelled() {
    let lib = library("fill-theirs");
    let (made, job_id) = lib.start();
    std::fs::write(lib.khan().join("theirs.txt"), "theirs").unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_moves(&lib.dir, said);
    assert!(inner.cancel_move(&lib.conn, job_id).unwrap());
    let moved = heard.try_recv().unwrap();
    assert_eq!(moved.unmade, None);
    assert!(matches!(moved.batch.unwrap().act, Act::CreateFolder { .. }));
    assert!(lib.khan().join("theirs.txt").is_file());
    assert!(rows::is_live(&lib.conn, made).unwrap());
}

#[test]
fn a_move_into_a_new_folder_the_app_closing_stopped_goes_on_and_is_still_one_act() {
    let lib = library("fill-resumed");
    let (made, _) = lib.start();
    lib.plug_in();
    let (said, heard) = mpsc::channel();
    let inner = Arc::new(hearing_moves(&lib.dir, said));
    stop_at_turn(&inner, 1);
    assert!(matches!(run_here(&inner, &lib.dir), worker::Done::Paused));
    assert!(heard.try_recv().is_err());
    assert_eq!(in_folder(&lib.conn, &lib.ids, made), 1);
    assert!(lib.khan().is_dir());

    inner.stop.store(false, Ordering::Relaxed);
    assert!(matches!(run_here(&inner, &lib.dir), worker::Done::Finished));
    let batch = heard.try_recv().unwrap().batch.unwrap();
    assert!(from_phone(&batch.act), "{:?}", batch.act);
    assert_eq!((batch.files, batch.folders), (2, 1));
    let back = undo::undo_last(&lib.conn).unwrap().unwrap();
    assert_eq!((back.files_back, back.folders_back), (2, 1));
    assert!(!lib.khan().exists());
}

#[test]
fn an_undo_and_a_redo_on_the_queue_take_the_folder_with_its_files() {
    let lib = library("fill-undo-queued");
    let (made, batch) = lib.filled();
    enqueue_undo(&lib.conn, batch.clone(), lib.phone).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_undos(&lib.dir, said);
    assert_eq!(inner.progress(&lib.conn).unwrap().moves[0].to, "Phone");
    run_here(&inner, &lib.dir);
    let undid = heard.try_recv().unwrap().report;
    assert_eq!((undid.files_back, undid.folders_back), (2, 1));
    assert!(!lib.khan().exists());

    enqueue_redo(&lib.conn, batch, made).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_redos(&lib.dir, said);
    run_here(&inner, &lib.dir);
    let redid = heard.try_recv().unwrap().report;
    assert_eq!((redid.files_back, redid.folders_back), (2, 1));
    assert_eq!(in_folder(&lib.conn, &lib.ids, made), 2);
    assert!(lib.khan().is_dir());
}

#[test]
fn a_redo_cancelled_before_anything_went_takes_the_folder_away_and_what_a_crash_left_in_it() {
    for (waiting, part) in [(true, false), (true, true), (false, false), (false, true)] {
        let lib = library(&format!("fill-redo-cancelled-{waiting}-{part}"));
        let (made, batch) = lib.filled();
        undo::undo_last(&lib.conn).unwrap().unwrap();
        let job_id = enqueue_redo(&lib.conn, batch, made).unwrap();
        let (said, heard) = mpsc::channel();
        let inner = Arc::new(hearing_redos(&lib.dir, said));
        stop_at_turn(&inner, 1);
        assert!(matches!(run_here(&inner, &lib.dir), worker::Done::Paused));
        crate::fs::just_after_queueing(|| {});
        inner.stop.store(false, Ordering::Relaxed);
        assert!(lib.khan().is_dir(), "made again, with nothing in it yet");
        if part {
            std::fs::write(lib.khan().join(".nile.jpg.filmstrip-part"), "ni").unwrap();
        }

        if waiting {
            assert!(inner.cancel_move(&lib.conn, job_id).unwrap());
        } else {
            run_claimed(&inner, &lib.dir, |job_id| {
                assert!(inner.cancel_move(&lib.conn, job_id).unwrap());
            });
        }
        let redid = heard.try_recv().unwrap();
        assert!(redid.cancelled && redid.redo, "{redid:?}");
        assert_eq!((redid.report.files_back, redid.report.folders_back), (0, 0));
        assert!(!lib.khan().exists(), "waiting {waiting}, part {part}");
        assert_eq!(journal::latest_batch(&lib.conn).unwrap(), None);
        assert_eq!(in_folder(&lib.conn, &lib.ids, lib.phone), 2);

        let again = redo::redo_last(&lib.conn).unwrap().unwrap();
        assert_eq!((again.files_back, again.folders_back), (2, 1));
    }
}

#[test]
fn a_redo_on_the_queue_that_nothing_could_follow_takes_the_folder_away_again() {
    let lib = library("fill-redo-none");
    let (made, batch) = lib.filled();
    undo::undo_last(&lib.conn).unwrap().unwrap();
    std::fs::rename(lib.dir.join("phone"), lib.dir.join("unplugged")).unwrap();
    enqueue_redo(&lib.conn, batch.clone(), made).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_redos(&lib.dir, said);
    run_here(&inner, &lib.dir);
    let redid = heard.try_recv().unwrap();
    assert_eq!((redid.report.files_back, redid.report.folders_back), (0, 0));
    assert_eq!(redid.report.stayed.len(), 2);
    assert!(redid.redo, "it can be tried again");
    assert!(!lib.khan().exists());

    std::fs::rename(lib.dir.join("unplugged"), lib.dir.join("phone")).unwrap();
    let again = redo::redo_last(&lib.conn).unwrap().unwrap();
    assert_eq!((again.files_back, again.folders_back), (2, 1));
}
