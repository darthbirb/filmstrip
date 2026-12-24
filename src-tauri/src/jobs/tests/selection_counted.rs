//! A selection sent to the Recycle Bin on the queue: what its end counts, whatever ends it, and that
//! Undo and Redo move only what went.

use super::*;
use crate::db::{items, journal};
use crate::fs::acts::{Act, Batch};
use crate::fs::stayed::Stayed;
use crate::fs::{recycle, redo, trash, undo, walk};
use std::rc::Rc;

/// Twelve files on the queue for a Recycle Bin that would not take IMG_1.jpg, where IMG_2.jpg has
/// been deleted outside the app since.
struct Sending {
    conn: Connection,
    dir: PathBuf,
    ids: Vec<i64>,
    job_id: i64,
    bin: Rc<Fake>,
    inner: Arc<QueueInner>,
    heard: mpsc::Receiver<Deleted>,
}

/// What the end said.
struct End {
    batch: Option<Batch>,
    trashed: u32,
    gone: u32,
    refused: Vec<Stayed>,
    cancelled: bool,
    stopped: Option<Reason>,
}

impl Sending {
    fn queued(name: &str) -> Sending {
        let (conn, dir, _, ids) = library_to_delete(name, kinds::AT_ONCE + 2);
        let mut bin = Fake::new(Stand::Recycles(dir.join("bin")));
        bin.unrecyclable = vec!["IMG_1.jpg".into()];
        let bin = stand_in_as(bin);
        let job_id = enqueue_trash(&conn, &ids, 0).unwrap();
        std::fs::remove_file(dir.join("library/Trips/IMG_2.jpg")).unwrap();
        let (said, heard) = mpsc::channel();
        let inner = Arc::new(hearing_deletes(&dir, said));
        Sending {
            conn,
            dir,
            ids,
            job_id,
            bin,
            inner,
            heard,
        }
    }

    /// Runs it over its first four files: two go, one stays and one had gone. Closes the app there,
    /// or has it crash.
    fn cut_after_four(&self, cut: Cut) {
        stop_at_turn(&self.inner, 4);
        let run = || run_here(&self.inner, &self.dir);
        let done = match cut {
            Cut::Closed => run(),
            Cut::Crashed => refusing_carry(&self.conn, run),
        };
        assert!(matches!(done, worker::Done::Paused));
        assert!(self.heard.try_recv().is_err());
        assert_eq!(on_disk(&self.dir, 12), 9);
        self.inner.stop.store(false, Ordering::Relaxed);
    }

    fn finish(&self) -> End {
        let done = run_here(&self.inner, &self.dir);
        assert!(matches!(done, worker::Done::Finished));
        self.end()
    }

    /// Runs it to its end with `acts` done by someone else once IMG_0.jpg has gone: after a cut and
    /// before the next launch, or while it runs.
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
        self.cut_after_four(cut);
        acts(&self.conn);
        relaunch(&self.conn);
        self.finish()
    }

    /// Whether the picture of that number is in its folder.
    fn has(&self, n: usize) -> bool {
        self.dir
            .join(format!("library/Trips/IMG_{n}.jpg"))
            .is_file()
    }

    /// Undoes the newest act, and says how many files came back; every one of its files does.
    fn undo(&self) -> u32 {
        let back = undo::undo_last(&self.conn).unwrap().unwrap();
        assert!(back.stayed.is_empty(), "{:?}", back.stayed);
        back.files_back
    }

    fn end(&self) -> End {
        let Deleted::Files {
            job_id,
            batch,
            report,
            gone,
            whole,
            asked,
            cancelled,
            stopped,
        } = self.heard.try_recv().unwrap()
        else {
            panic!("files were deleted");
        };
        assert_eq!((job_id, whole, asked), (self.job_id, 12, 0));
        End {
            batch,
            trashed: report.trashed,
            gone,
            refused: report.refused,
            cancelled,
            stopped,
        }
    }

    /// How many times the bin was asked for a file.
    fn asked_for(&self, name: &str) -> usize {
        let asked = self.bin.asked.borrow();
        asked.iter().filter(|path| path.ends_with(name)).count()
    }
}

impl End {
    /// Holds the end to so many files having gone, one of the rest having been gone and one stayed.
    fn counts(&self, sending: &Sending, trashed: u32) {
        assert_eq!((self.trashed, self.gone), (trashed, 1));
        let files = self.batch.as_ref().map(|batch| batch.files);
        assert_eq!(files, Some(trashed), "the batch Undo takes back");
        let stayed: Vec<_> = self
            .refused
            .iter()
            .map(|row| (row.id, &row.reason))
            .collect();
        assert_eq!(stayed, [(sending.ids[1], &Reason::BinRefused)]);
    }
}

#[test]
fn a_delete_counts_what_went_was_gone_and_stayed_and_undo_and_redo_move_only_what_went() {
    let sending = Sending::queued("counted");
    let end = sending.finish();
    end.counts(&sending, 10);
    assert_eq!((end.cancelled, end.stopped), (false, None));
    assert!(!items::is_live(&sending.conn, sending.ids[2]).unwrap());
    assert_eq!(on_disk(&sending.dir, 12), 1);

    let back = undo::undo_last(&sending.conn).unwrap().unwrap();
    assert_eq!((back.files_back, back.stayed.len()), (10, 0));
    assert_eq!(on_disk(&sending.dir, 12), 11);

    let bin = stand_in_as(Fake::new(Stand::Recycles(sending.dir.join("bin"))));
    let another = sending.dir.join("library/Trips/IMG_2.jpg");
    std::fs::write(&another, "a new picture").unwrap();
    walk::reconcile(&sending.conn).unwrap();
    let again = redo::redo_last(&sending.conn).unwrap().unwrap();
    assert_eq!((again.files_back, again.stayed.len()), (10, 0));
    assert_eq!(bin.asked.borrow().len(), 10);
    assert_eq!(on_disk(&sending.dir, 12), 2);
    assert_eq!(std::fs::read_to_string(&another).unwrap(), "a new picture");
    assert!(sending.dir.join("library/Trips/IMG_1.jpg").is_file());
}

#[test]
fn a_delete_going_on_after_a_restart_counts_both_runs() {
    for cut in [Cut::Closed, Cut::Crashed] {
        let sending = Sending::queued(&format!("counted-{cut:?}").to_lowercase());
        sending.cut_after_four(cut);
        relaunch(&sending.conn);

        let end = sending.finish();
        end.counts(&sending, 10);
        assert_eq!((end.cancelled, end.stopped), (false, None), "{cut:?}");
        assert_eq!(on_disk(&sending.dir, 12), 1);
        let tries = if cut == Cut::Closed { 1 } else { 2 };
        assert_eq!(sending.asked_for("IMG_1.jpg"), tries, "{cut:?}");
        assert_eq!(sending.asked_for("IMG_0.jpg"), 1);
        assert_eq!(
            undo::undo_last(&sending.conn).unwrap().unwrap().files_back,
            10
        );
    }
}

#[test]
fn a_delete_cancelled_part_way_counts_what_went_was_gone_and_stayed() {
    let sending = Sending::queued("counted-cancelled");
    let (inner, job_id) = (Arc::clone(&sending.inner), sending.job_id);
    let db_path = sending.dir.join("library.db");
    let mut asked = 0;
    crate::fs::just_after_queueing(move || {
        asked += 1;
        if asked == 5 {
            let conn = db::open(&db_path).unwrap();
            assert!(inner.cancel_delete(&conn, job_id).unwrap());
        }
    });

    let end = sending.finish();
    end.counts(&sending, 3);
    assert_eq!((end.cancelled, end.stopped), (true, None));
    assert_eq!(on_disk(&sending.dir, 12), 8);
}

#[test]
fn a_delete_cancelled_as_it_waits_after_a_restart_counts_what_its_first_run_did() {
    let sending = Sending::queued("counted-waiting");
    sending.cut_after_four(Cut::Closed);
    relaunch(&sending.conn);

    let cancelled = sending.inner.cancel_delete(&sending.conn, sending.job_id);
    assert!(cancelled.unwrap());
    let end = sending.end();
    end.counts(&sending, 2);
    assert!(end.cancelled);
    assert_eq!(on_disk(&sending.dir, 12), 9);
    assert_eq!(
        undo::undo_last(&sending.conn).unwrap().unwrap().files_back,
        2
    );
}

#[test]
fn a_delete_stopped_by_an_unreadable_index_still_counts_what_it_did() {
    let sending = Sending::queued("counted-unreadable");
    let db_path = sending.dir.join("library.db");
    let mut asked = 0;
    crate::fs::just_after_queueing(move || {
        asked += 1;
        if asked == 5 {
            let conn = db::open(&db_path).unwrap();
            let unread = "ALTER TABLE item RENAME TO item_unreadable";
            conn.execute_batch(unread).unwrap();
        }
    });

    let end = sending.finish();
    end.counts(&sending, 2);
    assert!(!end.cancelled && end.stopped.is_some(), "it says why");
    assert_eq!(on_disk(&sending.dir, 12), 9);
}

#[test]
fn a_delete_going_on_leaves_a_file_put_back_from_the_trash_since() {
    for cut in UNFINISHED {
        let sending = Sending::queued(&format!("counted-back-{}", cut_name(cut)));
        let first = sending.ids[0];
        let end = sending.finish_with(cut, move |conn| put_back(conn, &[first], None));
        end.counts(&sending, 9);
        assert_eq!(sending.asked_for("IMG_0.jpg"), 1, "{cut:?}");
        assert!(sending.has(0));
        assert_eq!(on_disk(&sending.dir, 12), 2);

        assert_eq!(sending.undo(), 9, "{cut:?}: as many as the line said");
        assert_eq!(on_disk(&sending.dir, 12), 11);
        let bin = stand_in_as(Fake::new(Stand::Recycles(sending.dir.join("bin"))));
        let again = redo::redo_last(&sending.conn).unwrap().unwrap();
        assert_eq!((again.files_back, again.stayed.len()), (9, 0), "{cut:?}");
        assert_eq!(bin.asked.borrow().len(), 9);
        assert!(sending.has(0), "{cut:?}: the redo leaves it too");
        assert_eq!(on_disk(&sending.dir, 12), 2);
    }
}

#[test]
fn a_file_put_back_and_deleted_again_before_a_delete_ends_is_the_later_act_s_alone() {
    for cut in UNFINISHED {
        let sending = Sending::queued(&format!("counted-again-{}", cut_name(cut)));
        let first = sending.ids[0];
        let end = sending.finish_with(cut, move |conn| {
            put_back(conn, &[first], None);
            let again = trash::trash_items(conn, &[first], &journal::new_batch()).unwrap();
            assert_eq!(again.trashed, 1);
        });
        end.counts(&sending, 9);
        assert_eq!(on_disk(&sending.dir, 12), 1, "{cut:?}");

        assert_eq!(sending.undo(), 9, "{cut:?}");
        assert!(!sending.has(0), "{cut:?}: it is the later delete's");
        assert_eq!(sending.undo(), 1);
        assert!(sending.has(0));
    }
}

#[test]
fn a_restore_undone_before_a_delete_ends_leaves_the_file_to_the_delete() {
    for cut in UNFINISHED {
        let sending = Sending::queued(&format!("counted-unrestored-{}", cut_name(cut)));
        let first = sending.ids[0];
        let end = sending.finish_with(cut, move |conn| {
            put_back(conn, &[first], None);
            assert_eq!(undo::undo_last(conn).unwrap().unwrap().files_back, 1);
        });
        end.counts(&sending, 10);
        assert_eq!(sending.undo(), 10, "{cut:?}");
        assert!(sending.has(0));
    }
}

#[test]
fn a_file_put_back_and_deleted_again_is_the_first_delete_s_once_both_are_undone() {
    let sending = Sending::queued("counted-both-undone");
    sending.cut_after_four(Cut::Closed);
    let first = &sending.ids[..1];
    put_back(&sending.conn, first, None);
    let again = trash::trash_items(&sending.conn, first, &journal::new_batch()).unwrap();
    assert_eq!((again.trashed, sending.undo()), (1, 1));
    assert!(sending.has(0), "the later delete is undone");
    assert_eq!(sending.undo(), 1);
    assert!(!sending.has(0), "and then the restore");

    relaunch(&sending.conn);
    let cancelled = sending.inner.cancel_delete(&sending.conn, sending.job_id);
    assert!(cancelled.unwrap());
    let end = sending.end();
    end.counts(&sending, 2);
    assert!(end.cancelled);
    assert_eq!(sending.undo(), 2);
    assert!(sending.has(0));
    assert_eq!(on_disk(&sending.dir, 12), 11);
}

#[test]
fn a_delete_cancelled_once_all_it_sent_is_put_back_leaves_nothing_to_undo() {
    for cut in [Cut::Closed, Cut::Crashed] {
        let sending = Sending::queued(&format!("counted-all-back-{cut:?}").to_lowercase());
        let library = crate::db::folders::source_root_folder(&sending.conn, 1).unwrap();
        crate::fs::folders::create(&sending.conn, library, "Lisbon", &journal::new_batch())
            .unwrap();
        sending.cut_after_four(cut);
        put_back(&sending.conn, &[sending.ids[0], sending.ids[3]], None);
        relaunch(&sending.conn);
        let cancelled = sending.inner.cancel_delete(&sending.conn, sending.job_id);
        assert!(cancelled.unwrap());
        let end = sending.end();
        assert_eq!((end.batch, end.trashed, end.cancelled), (None, 0, true));

        assert_eq!(sending.undo(), 2, "the restore");
        let next = undo::act_to_undo(&sending.conn, None).unwrap().unwrap();
        assert!(
            matches!(next.act, Act::CreateFolder { .. }),
            "{cut:?}: {next:?}"
        );
    }
}

#[test]
fn a_delete_the_app_dies_in_as_it_ends_leaves_a_file_put_back_since_at_the_next_launch() {
    let sending = Sending::queued("counted-dies-ending");
    sending.cut_after_four(Cut::Crashed);
    put_back(&sending.conn, &sending.ids[..1], None);
    relaunch(&sending.conn);
    let mut conn = db::open(&sending.dir.join("library.db")).unwrap();
    let (job, claim) = sending.inner.claim(&mut conn).unwrap().unwrap();
    let ended = Ok(worker::execute(&sending.inner, &mut conn, &job));
    drop(claim);
    sending.end().counts(&sending, 9);
    conn.execute_batch(
        "CREATE TEMP TRIGGER keep_job BEFORE DELETE ON main.job
         BEGIN SELECT RAISE(ABORT, 'refused'); END;",
    )
    .unwrap();
    assert!(settle(&sending.inner, &conn, &job, &ended).is_err());

    relaunch(&sending.conn);
    sending.finish().counts(&sending, 9);
    assert_eq!(sending.asked_for("IMG_0.jpg"), 1);
    assert!(sending.has(0));
    assert_eq!(sending.undo(), 9);
}

#[cfg(windows)]
#[test]
fn a_file_the_bin_loses_track_of_is_listed_and_never_counted_as_gone() {
    let (conn, dir, _, ids) = library_to_delete("counted-lost", kinds::AT_ONCE + 2);
    let nowhere = dir.join("nowhere.jpg");
    recycle::links_fail(1);
    stand_in_as(Fake::new(Stand::Misplaces(dir.join("bin"), nowhere)));
    enqueue_trash(&conn, &ids, 0).unwrap();
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Files {
        batch,
        report,
        gone,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted");
    };
    assert_eq!((batch, report.trashed, gone), (None, 0, 0));
    let lost = |row: &Stayed| matches!(row.reason, Reason::NotOnDisk { .. });
    assert_eq!(report.refused.len(), 12);
    assert!(report.refused.iter().all(lost), "{:?}", report.refused);
    assert_eq!(on_disk(&dir, 12), 0);
}

#[test]
fn a_send_a_crash_cut_short_is_counted_once_and_the_rest_go() {
    let (conn, dir, _, ids) = library_to_delete("counted-cut-send", kinds::AT_ONCE + 2);
    let bin = dir.join("bin");
    stand_in_as(Fake::new(Stand::Stops(bin.clone())));
    let job_id = enqueue_trash(&conn, &ids, 0).unwrap();
    let (said, heard) = mpsc::channel();
    let killed = hearing_deletes(&dir, said.clone());
    let run = std::panic::AssertUnwindSafe(|| run_here(&killed, &dir));
    assert!(std::panic::catch_unwind(run).is_err());
    assert_eq!(on_disk(&dir, 12), 11);

    let bin = stand_in_as(Fake::new(Stand::Recycles(bin)));
    relaunch(&conn);
    trash::settle_unfinished_send(&conn).unwrap();
    walk::reconcile(&conn).unwrap();
    let inner = hearing_deletes(&dir, said);
    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Files {
        job_id: ended,
        report,
        gone,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted");
    };
    assert_eq!((ended, report.trashed, gone), (job_id, 12, 0));
    assert!(report.refused.is_empty(), "{:?}", report.refused);
    assert_eq!(bin.asked.borrow().len(), 11);
    assert_eq!(undo::undo_last(&conn).unwrap().unwrap().files_back, 12);
    assert_eq!(on_disk(&dir, 12), 12);
}

#[test]
fn a_delete_queued_by_an_earlier_build_goes_on_under_its_batch_and_counts_every_run() {
    let (conn, dir, _, ids) = library_to_delete("counted-earlier-build", kinds::AT_ONCE + 2);
    stand_in_as(Fake::new(Stand::Recycles(dir.join("bin"))));
    let batch_id = journal::new_batch();
    trash::trash_items(&conn, &ids[..3], &batch_id).unwrap();
    let stored = serde_json::json!({ "batchId": batch_id, "itemIds": ids, "whole": 12 });
    table::enqueue(
        &conn,
        kinds::TRASH,
        &stored.to_string(),
        kinds::PRIORITY_COPY,
    )
    .unwrap();
    std::fs::remove_file(dir.join("library/Trips/IMG_5.jpg")).unwrap();
    relaunch(&conn);
    let (said, heard) = mpsc::channel();
    let inner = hearing_deletes(&dir, said);

    assert!(matches!(run_here(&inner, &dir), worker::Done::Finished));
    let Deleted::Files {
        batch,
        report,
        gone,
        whole,
        asked,
        ..
    } = heard.try_recv().unwrap()
    else {
        panic!("files were deleted");
    };
    assert_eq!((report.trashed, gone, whole, asked), (11, 1, 12, 0));
    assert!(report.refused.is_empty(), "{:?}", report.refused);
    assert_eq!(batch.unwrap().batch_id, batch_id);
    assert_eq!(undo::undo_last(&conn).unwrap().unwrap().files_back, 11);
}
