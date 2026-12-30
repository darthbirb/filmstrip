use super::*;
use crate::db::sources::SourceKind;
use crate::db::{self, items as rows};
use crate::fs::acts::Act;
use crate::fs::recycle::tests::{Fake, Stand, stand_in_as};
use crate::fs::stayed::Whereabouts;
use crate::fs::{settles_to, undo};
use std::cell::{Cell, RefCell};
use std::rc::Rc;

/// A library with Trips/Lisbon, holding tram.jpg, and beside it Downloads, outside the library.
fn library(name: &str) -> (Connection, PathBuf, i64) {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target/test-paste")
        .join(name);
    let _ = std::fs::remove_dir_all(&dir);
    let root = dir.join("library");
    std::fs::create_dir_all(root.join("Trips/Lisbon")).unwrap();
    std::fs::write(root.join("Trips/Lisbon/tram.jpg"), "tram").unwrap();
    std::fs::create_dir_all(dir.join("Downloads")).unwrap();
    let mut conn = db::open(&dir.join("library.db")).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &root, "Library", SourceKind::Library).unwrap();
    walk::reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folders::child_id(&conn, top, "Trips").unwrap().unwrap();
    let lisbon = folders::child_id(&conn, trips, "Lisbon").unwrap().unwrap();
    (conn, dir, lisbon)
}

fn write(path: &Path, contents: &str) -> PathBuf {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, contents).unwrap();
    path.to_path_buf()
}

type Meanwhile = Box<dyn FnOnce()>;

/// Runs to the end, or halts as told once `after` files have settled, or at its `at_look`th
/// look, which can fall inside the copy of one file's bytes. `meanwhile` runs once, as the
/// given number of files have settled.
#[derive(Default)]
struct Script {
    after: Option<(u32, Halt)>,
    at_look: Option<u32>,
    looks: Cell<u32>,
    done: Cell<u32>,
    landed: Cell<u32>,
    meanwhile: RefCell<Option<(u32, Meanwhile)>>,
}

impl relocate::Control for Script {
    fn halt(&self) -> Option<Halt> {
        self.looks.set(self.looks.get() + 1);
        if self.at_look.is_some_and(|at| self.looks.get() >= at) {
            return Some(Halt::Stop);
        }
        self.after
            .filter(|(after, _)| self.done.get() >= *after)
            .map(|(_, halt)| halt)
    }
    fn progress(&self, done: u32, _whole: u32) {
        self.done.set(done);
        let due = matches!(&*self.meanwhile.borrow(), Some((at, _)) if *at == done);
        if due && let Some((_, then)) = self.meanwhile.take() {
            then();
        }
    }
}

impl Control for Script {
    fn landed(&self, _conn: &Connection, _item_id: i64, _kind: &str) -> Result<()> {
        self.landed.set(self.landed.get() + 1);
        Ok(())
    }
}

#[test]
fn files_come_in_under_their_own_names_indexed_and_the_originals_stay() {
    let (conn, dir, lisbon) = library("files");
    let a = write(&dir.join("Downloads/IMG_5001.jpg"), "a");
    let b = write(&dir.join("Downloads/IMG_5002.jpg"), "b");
    let batch = journal::new_batch();
    let script = Script::default();

    let outcome = run(&conn, &batch, lisbon, &[a.clone(), b.clone()], &script).unwrap();
    assert_eq!((outcome.whole, outcome.done, outcome.halted), (2, 2, None));
    assert!(outcome.refused.is_empty(), "{:?}", outcome.refused);
    settles_to(
        &dir.join("library/Trips/Lisbon"),
        &["IMG_5001.jpg", "IMG_5002.jpg", "tram.jpg"],
    );
    assert!(a.is_file() && b.is_file(), "a copy leaves the originals");
    assert_eq!(rows::in_folder(&conn, lisbon).unwrap().len(), 3);
    assert_eq!(script.landed.get(), 2);
    let described = acts::describe(&conn, &batch).unwrap();
    assert_eq!(
        described.act,
        Act::Copy {
            to: "Lisbon".into(),
            one: None,
            folder: None,
            folders: 0
        }
    );
    assert_eq!(described.files, 2);
}

#[test]
fn each_copy_is_flushed_whole_under_its_part_before_it_takes_its_name() {
    let (conn, dir, lisbon) = library("flushed");
    let a = write(&dir.join("Downloads/IMG_5001.jpg"), "a");
    let named = dir.join("library/Trips/Lisbon/IMG_5001.jpg");
    let flushed = Rc::new(RefCell::new(Vec::new()));
    let seen = Rc::clone(&flushed);
    let watched = named.clone();
    crate::fs::just_after_flushing(move |path| {
        let held = std::fs::read_to_string(path).unwrap();
        seen.borrow_mut()
            .push((path.to_path_buf(), held, watched.exists()));
    });

    let outcome = run(
        &conn,
        &journal::new_batch(),
        lisbon,
        &[a],
        &Script::default(),
    )
    .unwrap();
    assert_eq!(outcome.done, 1);
    let flushed = flushed.take();
    assert_eq!(flushed.len(), 1, "{flushed:?}");
    let (part, held, named_yet) = &flushed[0];
    assert_eq!(part.parent(), named.parent());
    assert_ne!(part, &named);
    assert_eq!((held.as_str(), *named_yet), ("a", false));
    assert_eq!(std::fs::read_to_string(&named).unwrap(), "a");
}

#[test]
fn a_file_waits_out_another_connection_writing_rather_than_being_refused() {
    let (mut conn, dir, lisbon) = library("busy");
    let a = write(&dir.join("Downloads/IMG_5001.jpg"), "a");

    db::hold_write_lock(&dir.join("library.db"), &mut conn);
    let outcome = run(
        &conn,
        &journal::new_batch(),
        lisbon,
        &[a],
        &Script::default(),
    )
    .unwrap();
    assert!(outcome.refused.is_empty(), "{:?}", outcome.refused);
    assert_eq!(outcome.done, 1);
    assert!(dir.join("library/Trips/Lisbon/IMG_5001.jpg").is_file());
}

#[test]
fn a_folder_comes_in_whole_with_its_tree_and_without_windows_litter() {
    let (conn, dir, lisbon) = library("tree");
    write(&dir.join("Downloads/Alexandria/Day 1/a.jpg"), "a");
    write(&dir.join("Downloads/Alexandria/Day 2/b.jpg"), "b");
    write(&dir.join("Downloads/Alexandria/desktop.ini"), "litter");
    write(&dir.join("Downloads/Alexandria/.hidden"), "hidden");
    let batch = journal::new_batch();

    let entries = [dir.join("Downloads/Alexandria")];
    let outcome = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    assert_eq!((outcome.whole, outcome.done), (2, 2));
    let landed = dir.join("library/Trips/Lisbon/Alexandria");
    settles_to(&landed, &["Day 1", "Day 2"]);
    assert!(landed.join("Day 1/a.jpg").is_file());
    assert!(landed.join("Day 2/b.jpg").is_file());
    let alexandria = folders::child_id(&conn, lisbon, "Alexandria")
        .unwrap()
        .unwrap();
    assert_eq!(rows::live_under(&conn, alexandria).unwrap().len(), 2);
    let described = acts::describe(&conn, &batch).unwrap();
    assert_eq!(
        described.act,
        Act::Copy {
            to: "Lisbon".into(),
            one: None,
            folder: Some("Alexandria".into()),
            folders: 1
        }
    );
    assert_eq!((described.files, described.folders), (2, 3));
}

#[test]
fn a_name_taken_is_reported_and_never_changed_or_overwritten() {
    let (conn, dir, lisbon) = library("taken");
    let tram = write(&dir.join("Downloads/tram.jpg"), "a different tram");
    let fresh = write(&dir.join("Downloads/fresh.jpg"), "fresh");
    let batch = journal::new_batch();

    let outcome = run(&conn, &batch, lisbon, &[tram, fresh], &Script::default()).unwrap();
    assert_eq!(outcome.done, 2);
    let [refused] = outcome.refused.as_slice() else {
        panic!("{:?}", outcome.refused)
    };
    assert_eq!(refused.name, "tram.jpg");
    assert_eq!(
        refused.reason,
        Reason::NameTaken {
            place: "Lisbon".into(),
            name: "tram.jpg".into(),
            folder: false
        }
    );
    assert_eq!(
        refused.at,
        Whereabouts::Outside {
            dir: dir.join("Downloads").to_string_lossy().into_owned(),
            into: lisbon
        }
    );
    let kept = std::fs::read_to_string(dir.join("library/Trips/Lisbon/tram.jpg")).unwrap();
    assert_eq!(kept, "tram");
    settles_to(
        &dir.join("library/Trips/Lisbon"),
        &["fresh.jpg", "tram.jpg"],
    );
}

#[test]
fn a_folder_whose_name_is_taken_stays_out_whole_and_is_never_merged() {
    let (conn, dir, lisbon) = library("folder-taken");
    write(
        &dir.join("library/Trips/Lisbon/Alexandria/kept.jpg"),
        "kept",
    );
    walk::reconcile(&conn).unwrap();
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    write(&dir.join("Downloads/Alexandria/b.jpg"), "b");
    let batch = journal::new_batch();

    let entries = [dir.join("Downloads/Alexandria")];
    let outcome = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    assert_eq!((outcome.whole, outcome.done), (2, 2));
    assert_eq!(outcome.refused.len(), 1);
    assert_eq!(outcome.refused[0].kind, stayed::Thing::Folder);
    settles_to(&dir.join("library/Trips/Lisbon/Alexandria"), &["kept.jpg"]);
    assert!(journal::batch(&conn, &batch).unwrap().is_empty());
}

#[test]
fn what_is_already_there_is_refused_whole_and_a_mix_copies_the_rest() {
    let (conn, dir, lisbon) = library("already");
    let own = dir.join("library/Trips/Lisbon/tram.jpg");
    let refused = check(&conn, lisbon, std::slice::from_ref(&own)).unwrap();
    assert_eq!(
        refused,
        Err(CopyRefusal::AlreadyIn {
            place: "Lisbon".into(),
            carried: Carried {
                files: 1,
                folders: 0
            }
        })
    );

    let fresh = write(&dir.join("Downloads/fresh.jpg"), "fresh");
    let mix = [own, fresh];
    assert_eq!(check(&conn, lisbon, &mix).unwrap(), Ok("Lisbon".into()));
    let batch = journal::new_batch();
    let outcome = run(&conn, &batch, lisbon, &mix, &Script::default()).unwrap();
    assert_eq!(outcome.refused.len(), 1);
    assert_eq!(
        outcome.refused[0].reason,
        Reason::AlreadyIn {
            place: "Lisbon".into()
        }
    );
    assert!(dir.join("library/Trips/Lisbon/fresh.jpg").is_file());
}

#[test]
fn a_folder_cannot_be_copied_into_itself_or_below_itself() {
    let (conn, dir, lisbon) = library("itself");
    let trips = folders::parent(&conn, lisbon).unwrap().unwrap();
    let carried = [dir.join("library/Trips")];
    for into in [trips, lisbon] {
        assert_eq!(
            check(&conn, into, &carried).unwrap(),
            Err(CopyRefusal::IntoItself {
                name: "Trips".into()
            })
        );
    }
}

#[test]
fn a_source_that_is_away_takes_nothing() {
    let (conn, dir, lisbon) = library("away");
    let fresh = write(&dir.join("Downloads/fresh.jpg"), "fresh");
    std::fs::rename(dir.join("library"), dir.join("unplugged")).unwrap();
    assert_eq!(
        check(&conn, lisbon, &[fresh]).unwrap(),
        Err(CopyRefusal::Offline {
            source: "Library".into()
        })
    );
}

#[test]
fn closing_partway_leaves_no_half_file_and_the_next_run_goes_on_from_there() {
    let (conn, dir, lisbon) = library("resumed");
    let entries: Vec<PathBuf> = (1..=4)
        .map(|n| write(&dir.join(format!("Downloads/IMG_{n}.jpg")), "bytes"))
        .collect();
    let batch = journal::new_batch();

    let closing = Script {
        after: Some((2, Halt::Stop)),
        ..Script::default()
    };
    let first = run(&conn, &batch, lisbon, &entries, &closing).unwrap();
    assert_eq!((first.done, first.halted), (2, Some(Halt::Stop)));
    let lisbon_dir = dir.join("library/Trips/Lisbon");
    settles_to(&lisbon_dir, &["IMG_1.jpg", "IMG_2.jpg", "tram.jpg"]);

    let second = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    assert_eq!((second.done, second.halted), (4, None));
    assert!(second.refused.is_empty(), "{:?}", second.refused);
    settles_to(
        &lisbon_dir,
        &[
            "IMG_1.jpg",
            "IMG_2.jpg",
            "IMG_3.jpg",
            "IMG_4.jpg",
            "tram.jpg",
        ],
    );
    assert_eq!(acts::describe(&conn, &batch).unwrap().files, 4);
}

#[test]
fn a_file_cut_short_is_removed_and_nothing_claims_it() {
    let (conn, dir, lisbon) = library("cut-short");
    let big = dir.join("Downloads/clip.mov");
    std::fs::write(&big, vec![7u8; CHUNK * 3]).unwrap();
    let batch = journal::new_batch();

    // The run looks once before the file and once before its first chunk; the third look
    // comes after a chunk is written.
    let closing = Script {
        at_look: Some(3),
        ..Script::default()
    };
    let outcome = run(&conn, &batch, lisbon, &[big], &closing).unwrap();
    assert_eq!((outcome.done, outcome.halted), (0, Some(Halt::Stop)));
    assert!(closing.looks.get() >= 3);
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
    assert!(journal::batch(&conn, &batch).unwrap().is_empty());
}
#[test]
fn cancel_keeps_what_came_in_as_one_batch_and_starts_nothing_more() {
    let (conn, dir, lisbon) = library("cancel");
    let entries: Vec<PathBuf> = (1..=3)
        .map(|n| write(&dir.join(format!("Downloads/IMG_{n}.jpg")), "bytes"))
        .collect();
    let batch = journal::new_batch();
    let cancelling = Script {
        after: Some((1, Halt::Cancel)),
        ..Script::default()
    };

    let outcome = run(&conn, &batch, lisbon, &entries, &cancelling).unwrap();
    assert_eq!(
        (outcome.whole, outcome.done, outcome.halted),
        (3, 1, Some(Halt::Cancel))
    );
    assert!(
        outcome.refused.is_empty(),
        "what was not copied is no failure"
    );
    assert_eq!(acts::describe(&conn, &batch).unwrap().files, 1);
}

#[test]
fn undo_sends_what_came_in_to_the_trash_and_takes_its_folders_away() {
    let (conn, dir, lisbon) = library("undo");
    write(&dir.join("Downloads/Alexandria/Day 1/a.jpg"), "a");
    let loose = write(&dir.join("Downloads/loose.jpg"), "l");
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria"), loose.clone()];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let came: Vec<i64> = rows::live_under(&conn, lisbon)
        .unwrap()
        .into_iter()
        .filter(|id| rows::file_of(&conn, *id).unwrap().unwrap().disk_name != "tram.jpg")
        .collect();
    assert_eq!(came.len(), 2);

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!((back.files_back, back.folders_back), (2, 2));
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
    assert!(came.iter().all(|id| rows::is_trashed(&conn, *id).unwrap()));
    assert!(dir.join("Downloads/Alexandria/Day 1/a.jpg").is_file());
    assert!(loose.is_file(), "undo never touches the originals");
    assert_eq!(
        folders::child_id(&conn, lisbon, "Alexandria").unwrap(),
        None
    );

    let again = run(
        &conn,
        &journal::new_batch(),
        lisbon,
        &entries,
        &Script::default(),
    );
    assert!(
        again.unwrap().refused.is_empty(),
        "the names are free again"
    );
}

#[test]
fn undo_takes_away_a_folder_another_program_put_a_file_in_for_a_moment() {
    let (conn, dir, lisbon) = library("undo-past-theirs");
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria")];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let tries = Rc::new(Cell::new(0));
    let counted = Rc::clone(&tries);
    crate::fs::just_before_taking_away(move |at| {
        counted.set(counted.get() + 1);
        match counted.get() {
            1 => std::fs::write(at.join("A.JPG.tmp"), "theirs").unwrap(),
            2 => crate::fs::remove_once_let_go(&at.join("A.JPG.tmp")),
            _ => {}
        }
    });

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!((back.files_back, back.folders_back), (1, 1));
    assert_eq!(tries.get(), 2);
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
    assert_eq!(
        folders::child_id(&conn, lisbon, "Alexandria").unwrap(),
        None
    );
}

#[test]
fn a_file_put_in_a_folder_the_copy_made_keeps_it_through_undo() {
    let (conn, dir, lisbon) = library("undo-kept");
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria")];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let theirs = write(&dir.join("library/Trips/Lisbon/Alexandria/theirs.jpg"), "t");

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((back.files_back, back.folders_back), (1, 0));
    assert_eq!(back.stayed.len(), 1, "{:?}", back.stayed);
    assert!(theirs.is_file(), "an undo never destroys");
    assert!(
        folders::child_id(&conn, lisbon, "Alexandria")
            .unwrap()
            .is_some()
    );
    assert_eq!(journal::latest_batch(&conn).unwrap(), Some(batch));
}

#[test]
fn undo_of_a_copy_onto_a_drive_with_no_bin_leaves_it_and_the_next_reaches_the_act_before() {
    let (conn, dir, lisbon) = library("undo-no-bin");
    let mut fake = Fake::new(Stand::Recycles(dir.join("bin")));
    fake.binless = vec![(dir.join("library/Trips"), "USB Drive (E:)".into())];
    let bin = stand_in_as(fake);
    let made = journal::new_batch();
    crate::fs::folders::create(&conn, lisbon, "Porto", &made).unwrap();
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let loose = write(&dir.join("Downloads/loose.jpg"), "l");
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria"), loose];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let lisbon_dir = dir.join("library/Trips/Lisbon");

    let first = undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!(first.batch.batch_id, batch);
    assert_eq!((first.files_back, first.folders_back), (0, 0));
    let no_bin = Reason::NoBin {
        drive: "USB Drive (E:)".into(),
    };
    assert_eq!(first.stayed.len(), 3, "{:?}", first.stayed);
    assert!(first.stayed.iter().all(|one| one.reason == no_bin));
    assert!(
        bin.asked.borrow().is_empty(),
        "nothing is handed to the shell"
    );
    settles_to(
        &lisbon_dir,
        &["Alexandria", "Porto", "loose.jpg", "tram.jpg"],
    );
    assert!(lisbon_dir.join("Alexandria/a.jpg").is_file());
    assert!(!undo::can_undo(&conn, &batch).unwrap());

    let before = undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!(before.batch.batch_id, made, "the act before the copy");
    settles_to(&lisbon_dir, &["Alexandria", "loose.jpg", "tram.jpg"]);
    assert_eq!(undo::undo_last(&conn).unwrap(), None);
}

#[test]
fn undo_keeps_a_folder_it_could_not_remove_on_a_drive_with_no_bin_without_blaming_the_bin() {
    let (conn, dir, lisbon) = library("undo-no-bin-held");
    let mut fake = Fake::new(Stand::Recycles(dir.join("bin")));
    fake.binless = vec![(dir.join("library/Trips"), "USB Drive (E:)".into())];
    let _bin = stand_in_as(fake);
    std::fs::create_dir_all(dir.join("Downloads/Alexandria")).unwrap();
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria")];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let theirs = write(&dir.join("library/Trips/Lisbon/Alexandria/theirs.jpg"), "t");

    let first = undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((first.files_back, first.folders_back), (0, 0));
    assert_eq!(first.stayed.len(), 1, "{:?}", first.stayed);
    assert_eq!(
        first.stayed[0].reason,
        Reason::Holds {
            name: "theirs.jpg".into(),
            more: 0
        }
    );
    assert!(theirs.is_file(), "an undo never destroys");
    assert!(undo::can_undo(&conn, &batch).unwrap());
    assert_eq!(journal::latest_batch(&conn).unwrap(), Some(batch.clone()));

    crate::fs::remove_once_let_go(&theirs);
    let again = undo::undo_batch(&conn, &batch).unwrap();
    assert!(again.stayed.is_empty(), "{:?}", again.stayed);
    assert_eq!(again.folders_back, 1);
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
}

fn holding(name: &str) -> Reason {
    Reason::Holds {
        name: name.into(),
        more: 0,
    }
}

#[test]
fn undo_keeps_a_pasted_folder_holding_only_a_file_of_theirs_on_a_drive_with_no_bin() {
    let (conn, dir, lisbon) = library("undo-no-bin-theirs");
    let mut fake = Fake::new(Stand::Recycles(dir.join("bin")));
    fake.binless = vec![(dir.join("library/Trips"), "USB Drive (E:)".into())];
    let bin = stand_in_as(fake);
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria")];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let alexandria = folders::child_id(&conn, lisbon, "Alexandria")
        .unwrap()
        .unwrap();
    let pasted = rows::live_under(&conn, alexandria).unwrap();
    crate::fs::items::move_items(&conn, &pasted, lisbon, &journal::new_batch()).unwrap();
    let theirs = write(&dir.join("library/Trips/Lisbon/Alexandria/theirs.jpg"), "t");
    walk::reconcile(&conn).unwrap();
    assert_eq!(rows::live_under(&conn, alexandria).unwrap().len(), 1);

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((back.files_back, back.folders_back), (0, 0));
    let mut stayed: Vec<_> = back
        .stayed
        .iter()
        .map(|one| (one.name.as_str(), one.reason.clone()))
        .collect();
    stayed.sort_by_key(|(name, _)| *name);
    let no_bin = Reason::NoBin {
        drive: "USB Drive (E:)".into(),
    };
    assert_eq!(
        stayed,
        [("Alexandria", holding("theirs.jpg")), ("a.jpg", no_bin)]
    );
    assert!(
        bin.asked.borrow().is_empty(),
        "nothing is handed to the shell"
    );
    assert!(theirs.is_file(), "an undo never destroys");
    assert!(folders::is_live(&conn, alexandria).unwrap());
    assert_eq!(journal::batch(&conn, &batch).unwrap().len(), 1);
    assert!(undo::can_undo(&conn, &batch).unwrap());

    crate::fs::remove_once_let_go(&theirs);
    walk::reconcile(&conn).unwrap();
    let again = undo::undo_batch(&conn, &batch).unwrap();
    assert!(again.stayed.is_empty(), "{:?}", again.stayed);
    settles_to(&dir.join("library/Trips/Lisbon"), &["a.jpg", "tram.jpg"]);
}

#[test]
fn undo_on_a_drive_with_no_bin_does_not_take_a_file_of_theirs_for_a_forgotten_one() {
    let (conn, dir, lisbon) = library("undo-no-bin-reused-id");
    let mut fake = Fake::new(Stand::Recycles(dir.join("bin")));
    fake.binless = vec![(dir.join("library/Trips"), "USB Drive (E:)".into())];
    let _bin = stand_in_as(fake);
    let came = write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let batch = journal::new_batch();
    let entries = [came.parent().unwrap().to_path_buf()];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let alexandria = folders::child_id(&conn, lisbon, "Alexandria")
        .unwrap()
        .unwrap();
    let pasted = rows::live_under(&conn, alexandria).unwrap()[0];
    let landed = dir.join("library/Trips/Lisbon/Alexandria/a.jpg");
    crate::fs::remove_once_let_go(&landed);
    rows::forget(&conn, pasted, journal::Forgot::NotOnDisk).unwrap();
    let theirs = write(&dir.join("library/Trips/Lisbon/Alexandria/theirs.jpg"), "t");
    settles_to(theirs.parent().unwrap(), &["theirs.jpg"]);
    walk::reconcile(&conn).unwrap();
    assert_eq!(rows::live_under(&conn, alexandria).unwrap(), [pasted]);

    let back = undo::undo_batch(&conn, &batch).unwrap();
    let stayed: Vec<_> = back
        .stayed
        .iter()
        .map(|one| (one.name.as_str(), one.reason.clone()))
        .collect();
    assert_eq!(stayed, [("Alexandria", holding("theirs.jpg"))]);
    assert!(theirs.is_file(), "an undo never destroys");
    assert!(folders::is_live(&conn, alexandria).unwrap());
    assert!(undo::can_undo(&conn, &batch).unwrap());
}

#[test]
fn undo_keeps_a_pasted_tree_whose_subfolder_it_could_not_remove_on_a_drive_with_no_bin() {
    let (conn, dir, lisbon) = library("undo-no-bin-held-tree");
    let mut fake = Fake::new(Stand::Recycles(dir.join("bin")));
    fake.binless = vec![(dir.join("library/Trips"), "USB Drive (E:)".into())];
    let _bin = stand_in_as(fake);
    std::fs::create_dir_all(dir.join("Downloads/Alexandria/Sub")).unwrap();
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria")];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let theirs = write(
        &dir.join("library/Trips/Lisbon/Alexandria/Sub/theirs.jpg"),
        "t",
    );

    let first = undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((first.files_back, first.folders_back), (0, 0));
    let mut stayed: Vec<_> = first
        .stayed
        .iter()
        .map(|one| (one.name.as_str(), one.reason.clone()))
        .collect();
    stayed.sort_by_key(|(name, _)| *name);
    assert_eq!(
        stayed,
        [
            ("Alexandria", holding("Sub")),
            ("Sub", holding("theirs.jpg"))
        ]
    );
    assert!(theirs.is_file(), "an undo never destroys");
    assert_eq!(journal::batch(&conn, &batch).unwrap().len(), 2);

    crate::fs::remove_once_let_go(&theirs);
    let again = undo::undo_batch(&conn, &batch).unwrap();
    assert!(again.stayed.is_empty(), "{:?}", again.stayed);
    assert_eq!(again.folders_back, 2);
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
}

#[test]
fn undo_takes_the_act_before_a_copy_that_has_not_ended() {
    let (conn, dir, lisbon) = library("undo-while-copying");
    let entries: Vec<PathBuf> = (1..=4)
        .map(|n| write(&dir.join(format!("Downloads/IMG_{n}.jpg")), "bytes"))
        .collect();
    let batch = journal::new_batch();
    let payload = crate::jobs::kinds::CopyPayload {
        batch_id: batch.clone(),
        folder_id: lisbon,
        paths: entries
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect(),
        whole: 4,
    };
    let job = crate::db::jobs::enqueue(
        &conn,
        crate::jobs::kinds::COPY_IN,
        &serde_json::to_string(&payload).unwrap(),
        0,
    )
    .unwrap();
    let closing = |after| Script {
        after: Some((after, Halt::Stop)),
        ..Script::default()
    };
    run(&conn, &batch, lisbon, &entries, &closing(1)).unwrap();
    let made = journal::new_batch();
    crate::fs::folders::create(&conn, lisbon, "Porto", &made).unwrap();
    run(&conn, &batch, lisbon, &entries, &closing(2)).unwrap();
    let lisbon_dir = dir.join("library/Trips/Lisbon");

    let back = undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!(back.batch.batch_id, made, "the act before the copy");
    settles_to(&lisbon_dir, &["IMG_1.jpg", "IMG_2.jpg", "tram.jpg"]);
    assert!(undo::undo_batch(&conn, &batch).is_err());

    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    crate::db::jobs::complete(&conn, job).unwrap();
    let back = undo::undo_last(&conn).unwrap().unwrap();
    assert_eq!((back.batch.batch_id, back.files_back), (batch, 4));
    settles_to(&lisbon_dir, &["tram.jpg"]);
}

#[test]
fn a_destination_renamed_partway_takes_the_rest_where_it_now_is() {
    let (conn, dir, lisbon) = library("renamed-partway");
    write(&dir.join("Downloads/Alexandria/Day 1/a.jpg"), "a");
    write(&dir.join("Downloads/Alexandria/Day 2/b.jpg"), "b");
    let entries = [
        write(&dir.join("Downloads/IMG_1.jpg"), "1"),
        dir.join("Downloads/Alexandria"),
        write(&dir.join("Downloads/IMG_2.jpg"), "2"),
    ];
    let trips = folders::parent(&conn, lisbon).unwrap().unwrap();
    let db_path = dir.join("library.db");
    let script = Script::default();
    script.meanwhile.replace(Some((
        2,
        Box::new(move || {
            let other = db::open(&db_path).unwrap();
            crate::fs::folders::rename(&other, lisbon, "Porto", &journal::new_batch()).unwrap();
            crate::fs::folders::create(&other, trips, "Lisbon", &journal::new_batch()).unwrap();
        }),
    )));
    let batch = journal::new_batch();

    let outcome = run(&conn, &batch, lisbon, &entries, &script).unwrap();
    assert!(outcome.refused.is_empty(), "{:?}", outcome.refused);
    assert_eq!(outcome.done, 4);
    let porto = dir.join("library/Trips/Porto");
    settles_to(
        &porto,
        &["Alexandria", "IMG_1.jpg", "IMG_2.jpg", "tram.jpg"],
    );
    assert!(porto.join("Alexandria/Day 1/a.jpg").is_file());
    assert!(porto.join("Alexandria/Day 2/b.jpg").is_file());
    settles_to(&dir.join("library/Trips/Lisbon"), &[]);
    let fresh = folders::child_id(&conn, trips, "Lisbon").unwrap().unwrap();
    assert!(rows::live_under(&conn, fresh).unwrap().is_empty());
    assert_eq!(rows::live_under(&conn, lisbon).unwrap().len(), 5);

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!((back.files_back, back.folders_back), (4, 3));
    settles_to(&porto, &["tram.jpg"]);
}

#[test]
fn a_crash_between_the_rows_and_the_disk_is_taken_back_and_copied_again() {
    let (conn, dir, lisbon) = library("crash-window");
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let loose = write(&dir.join("Downloads/loose.jpg"), "loose");
    let entries = [dir.join("Downloads/Alexandria"), loose];
    let batch = journal::new_batch();
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let lisbon_dir = dir.join("library/Trips/Lisbon");
    let part = format!(".{batch}.filmstrip-part");
    std::fs::rename(lisbon_dir.join("loose.jpg"), lisbon_dir.join(&part)).unwrap();
    std::fs::remove_dir_all(lisbon_dir.join("Alexandria")).unwrap();

    let again = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    assert!(again.refused.is_empty(), "{:?}", again.refused);
    settles_to(&lisbon_dir, &["Alexandria", "loose.jpg", "tram.jpg"]);
    assert_eq!(
        std::fs::read_to_string(lisbon_dir.join("Alexandria/a.jpg")).unwrap(),
        "a"
    );
    assert_eq!(rows::live_under(&conn, lisbon).unwrap().len(), 3);
    let described = acts::describe(&conn, &batch).unwrap();
    assert_eq!((described.files, described.folders), (2, 1));
}

/// A crash between a file's rows and its name, as the next launch finds it: the first of two
/// files recorded and still under its part, the second never started.
fn crashed_in_the_window(name: &str) -> (Connection, PathBuf, i64, String, Vec<PathBuf>) {
    let (conn, dir, lisbon) = library(name);
    let entries: Vec<PathBuf> = (1..=2)
        .map(|n| write(&dir.join(format!("Downloads/IMG_{n}.jpg")), "bytes"))
        .collect();
    let batch = journal::new_batch();
    let closing = Script {
        after: Some((1, Halt::Stop)),
        ..Script::default()
    };
    run(&conn, &batch, lisbon, &entries, &closing).unwrap();
    let lisbon_dir = dir.join("library/Trips/Lisbon");
    std::fs::rename(
        lisbon_dir.join("IMG_1.jpg"),
        lisbon_dir.join(part_of(&batch)),
    )
    .unwrap();
    (conn, dir, lisbon, batch, entries)
}

#[test]
fn a_crash_the_launchs_walk_found_first_still_leaves_a_copy_that_undoes_whole() {
    let (conn, dir, lisbon, batch, entries) = crashed_in_the_window("crash-then-walk");
    walk::reconcile(&conn).unwrap();

    let again = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    assert!(again.refused.is_empty(), "{:?}", again.refused);
    assert_eq!((again.done, again.stopped), (2, None));
    let lisbon_dir = dir.join("library/Trips/Lisbon");
    settles_to(&lisbon_dir, &["IMG_1.jpg", "IMG_2.jpg", "tram.jpg"]);
    assert_eq!(acts::describe(&conn, &batch).unwrap().files, 2);

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!(back.files_back, 2);
    assert!(journal::batch(&conn, &batch).unwrap().is_empty());
    settles_to(&lisbon_dir, &["tram.jpg"]);
    assert_eq!(undo::undo_last(&conn).unwrap(), None);
}

#[test]
fn a_folder_crash_the_launchs_walk_found_first_is_made_again_and_undoes_whole() {
    let (conn, dir, lisbon) = library("crash-folder-then-walk");
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let entries = [dir.join("Downloads/Alexandria")];
    let batch = journal::new_batch();
    let before_its_files = Script {
        at_look: Some(2),
        ..Script::default()
    };
    run(&conn, &batch, lisbon, &entries, &before_its_files).unwrap();
    let landed = dir.join("library/Trips/Lisbon/Alexandria");
    std::fs::remove_dir(&landed).unwrap();
    walk::reconcile(&conn).unwrap();

    let again = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    assert!(again.refused.is_empty(), "{:?}", again.refused);
    assert_eq!((again.done, again.stopped), (1, None));
    settles_to(&landed, &["a.jpg"]);
    let described = acts::describe(&conn, &batch).unwrap();
    assert_eq!((described.files, described.folders), (1, 1));

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!((back.files_back, back.folders_back), (1, 1));
    assert!(journal::batch(&conn, &batch).unwrap().is_empty());
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
    assert_eq!(undo::undo_last(&conn).unwrap(), None);
}

#[test]
fn a_copy_going_on_while_its_drive_is_away_keeps_what_came_in() {
    let (conn, dir, lisbon) = library("resumed-away");
    let entries: Vec<PathBuf> = (1..=2)
        .map(|n| write(&dir.join(format!("Downloads/IMG_{n}.jpg")), "bytes"))
        .collect();
    let batch = journal::new_batch();
    let closing = Script {
        after: Some((1, Halt::Stop)),
        ..Script::default()
    };
    run(&conn, &batch, lisbon, &entries, &closing).unwrap();
    std::fs::rename(dir.join("library"), dir.join("unplugged")).unwrap();

    let _ = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    std::fs::rename(dir.join("unplugged"), dir.join("library")).unwrap();
    assert_eq!(acts::describe(&conn, &batch).unwrap().files, 1);
    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!(back.files_back, 1);
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
}

#[test]
fn a_crashed_file_whose_original_has_gone_since_is_taken_back_and_its_undo_finishes() {
    let (conn, dir, lisbon, batch, entries) = crashed_in_the_window("crash-original-gone");
    std::fs::remove_file(&entries[0]).unwrap();

    let again = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let [refused] = again.refused.as_slice() else {
        panic!("{:?}", again.refused)
    };
    assert_eq!(
        refused.reason,
        Reason::NotOnDisk {
            name: "IMG_1.jpg".into()
        }
    );
    let lisbon_dir = dir.join("library/Trips/Lisbon");
    settles_to(&lisbon_dir, &["IMG_2.jpg", "tram.jpg"]);
    assert_eq!(rows::live_under(&conn, lisbon).unwrap().len(), 2);
    assert_eq!(acts::describe(&conn, &batch).unwrap().files, 1);

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert_eq!(back.files_back, 1);
    assert!(journal::batch(&conn, &batch).unwrap().is_empty());
}

#[test]
fn an_undo_of_a_copy_into_a_removed_source_says_so_and_sends_nothing_to_the_trash() {
    let (conn, dir, lisbon) = library("into-removed");
    write(&dir.join("Downloads/Alexandria/Day 1/a.jpg"), "a");
    write(&dir.join("Downloads/Alexandria/Day 2/b.jpg"), "b");
    let batch = journal::new_batch();
    let entries = [dir.join("Downloads/Alexandria")];
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    sources::remove(&conn, 1).unwrap();

    let back = undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!(
        back.batch.act,
        Act::Copy {
            to: "Lisbon".into(),
            one: None,
            folder: Some("Alexandria".into()),
            folders: 1
        }
    );
    assert_eq!((back.files_back, back.folders_back), (0, 0));
    let removed = Reason::SourceRemoved {
        source: "Library".into(),
    };
    assert_eq!(back.stayed.len(), 5, "{:?}", back.stayed);
    assert!(back.stayed.iter().all(|one| one.reason == removed));
    let landed = dir.join("library/Trips/Lisbon/Alexandria");
    assert!(landed.join("Day 1/a.jpg").is_file());
    assert!(landed.join("Day 2/b.jpg").is_file());
    assert_eq!(undo::undo_last(&conn).unwrap(), None);
}

#[test]
fn a_copied_file_gone_from_the_disk_and_the_index_since_does_not_hold_up_its_undo() {
    let (conn, dir, lisbon) = library("gone-since");
    let a = write(&dir.join("Downloads/a.jpg"), "a");
    let b = write(&dir.join("Downloads/b.jpg"), "b");
    let first = journal::new_batch();
    run(&conn, &first, lisbon, &[a.clone(), b], &Script::default()).unwrap();
    let lisbon_dir = dir.join("library/Trips/Lisbon");
    std::fs::remove_file(lisbon_dir.join("a.jpg")).unwrap();
    std::fs::remove_file(lisbon_dir.join("b.jpg")).unwrap();
    walk::reconcile(&conn).unwrap();
    // a.jpg comes in again, taking the name its retired row held, so that row is forgotten.
    let second = journal::new_batch();
    run(&conn, &second, lisbon, &[a], &Script::default()).unwrap();
    undo::undo_batch(&conn, &second).unwrap();

    let back = undo::undo_batch(&conn, &first).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert!(journal::batch(&conn, &first).unwrap().is_empty());
    assert_eq!(undo::undo_last(&conn).unwrap(), None);
}

#[test]
fn a_folder_made_in_explorer_where_a_crash_left_the_copys_own_is_never_merged_into() {
    let (conn, dir, lisbon) = library("crash-folder-theirs");
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let entries = [dir.join("Downloads/Alexandria")];
    let batch = journal::new_batch();
    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let theirs = dir.join("library/Trips/Lisbon/Alexandria");
    std::fs::remove_dir_all(&theirs).unwrap();
    write(&theirs.join("theirs.jpg"), "theirs");

    let again = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    let [refused] = again.refused.as_slice() else {
        panic!("{:?}", again.refused)
    };
    assert_eq!(
        refused.reason,
        Reason::NameTaken {
            place: "Lisbon".into(),
            name: "Alexandria".into(),
            folder: true
        }
    );
    settles_to(&theirs, &["theirs.jpg"]);
    assert!(journal::batch(&conn, &batch).unwrap().is_empty());
}

#[test]
fn a_folder_the_copy_made_goes_on_filling_when_it_holds_what_the_copy_brought() {
    let (conn, dir, lisbon) = library("folder-ours-filled");
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    write(&dir.join("Downloads/Alexandria/b.jpg"), "b");
    let entries = [dir.join("Downloads/Alexandria")];
    let batch = journal::new_batch();
    let closing = Script {
        after: Some((1, Halt::Stop)),
        ..Script::default()
    };
    run(&conn, &batch, lisbon, &entries, &closing).unwrap();
    let landed = dir.join("library/Trips/Lisbon/Alexandria");
    write(&landed.join("added.jpg"), "added meanwhile");

    let again = run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    assert!(again.refused.is_empty(), "{:?}", again.refused);
    settles_to(&landed, &["a.jpg", "added.jpg", "b.jpg"]);
}

#[test]
fn a_copy_whose_folder_goes_partway_says_why_and_keeps_what_it_refused() {
    let (conn, dir, lisbon) = library("folder-goes");
    let tram = write(&dir.join("Downloads/tram.jpg"), "a different tram");
    let fresh = write(&dir.join("Downloads/fresh.jpg"), "fresh");
    let db_path = dir.join("library.db");
    let script = Script::default();
    script.meanwhile.replace(Some((
        1,
        Box::new(move || {
            let other = db::open(&db_path).unwrap();
            folders::retire_subtree_at(&other, lisbon, now()).unwrap();
        }),
    )));

    let outcome = run(
        &conn,
        &journal::new_batch(),
        lisbon,
        &[tram, fresh],
        &script,
    )
    .unwrap();
    assert_eq!(
        outcome.stopped,
        Some(Reason::FolderGone {
            name: "Lisbon".into()
        })
    );
    let [refused] = outcome.refused.as_slice() else {
        panic!("{:?}", outcome.refused)
    };
    assert_eq!(refused.name, "tram.jpg");
    assert!(!dir.join("library/Trips/Lisbon/fresh.jpg").exists());
}

#[test]
fn a_resumed_copy_clears_every_part_a_crash_left_in_its_folders() {
    let (conn, dir, lisbon) = library("stray-parts");
    write(&dir.join("Downloads/Alexandria/Day 1/a.jpg"), "a");
    write(&dir.join("Downloads/Alexandria/Day 2/b.jpg"), "b");
    let entries = [dir.join("Downloads/Alexandria")];
    let batch = journal::new_batch();
    let closing = Script {
        after: Some((1, Halt::Stop)),
        ..Script::default()
    };
    run(&conn, &batch, lisbon, &entries, &closing).unwrap();
    let landed = dir.join("library/Trips/Lisbon/Alexandria");
    let part = format!(".{batch}.filmstrip-part");
    for stray in [
        landed.join("Day 1"),
        landed.clone(),
        dir.join("library/Trips/Lisbon"),
    ] {
        std::fs::write(stray.join(&part), "half").unwrap();
    }

    run(&conn, &batch, lisbon, &entries, &Script::default()).unwrap();
    settles_to(&landed.join("Day 1"), &["a.jpg"]);
    settles_to(&landed.join("Day 2"), &["b.jpg"]);
    settles_to(&landed, &["Day 1", "Day 2"]);
    settles_to(
        &dir.join("library/Trips/Lisbon"),
        &["Alexandria", "tram.jpg"],
    );
}

#[cfg(windows)]
#[test]
fn what_stays_out_names_the_folder_it_was_going_into() {
    use std::os::windows::fs::OpenOptionsExt;
    let (conn, dir, lisbon) = library("stays-out-into");
    write(&dir.join("Downloads/Alexandria/Day 1/a.jpg"), "a");
    let held = write(&dir.join("Downloads/Alexandria/Day 1/held.jpg"), "held");
    let _open = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&held)
        .unwrap();
    let entries = [dir.join("Downloads/Alexandria")];
    let outcome = run(
        &conn,
        &journal::new_batch(),
        lisbon,
        &entries,
        &Script::default(),
    )
    .unwrap();
    let alexandria = folders::child_id(&conn, lisbon, "Alexandria")
        .unwrap()
        .unwrap();
    let day_1 = folders::child_id(&conn, alexandria, "Day 1")
        .unwrap()
        .unwrap();
    let [refused] = outcome.refused.as_slice() else {
        panic!("{:?}", outcome.refused)
    };
    let Whereabouts::Outside { dir: at, into } = &refused.at else {
        panic!("{:?}", refused.at)
    };
    assert!(paths::same_dir(Path::new(at), held.parent().unwrap()));
    assert_eq!(*into, day_1);
}

#[test]
fn explorer_counts_what_is_on_top() {
    let (_, dir, _) = library("carried");
    let entries = [
        write(&dir.join("Downloads/a.jpg"), "a"),
        write(&dir.join("Downloads/Thumbs.db"), "litter"),
        write(&dir.join("Downloads/Alexandria/b.jpg"), "b"),
        write(&dir.join("Downloads/Alexandria/c.jpg"), "c"),
        dir.join("Downloads/gone.jpg"),
    ];
    let tops = [
        entries[0].clone(),
        entries[1].clone(),
        dir.join("Downloads/Alexandria"),
        entries[4].clone(),
    ];
    assert_eq!(
        carried(&tops),
        Carried {
            files: 1,
            folders: 1
        }
    );
}

#[cfg(windows)]
#[test]
fn what_windows_marks_hidden_or_system_is_never_copied() {
    use windows_sys::Win32::Storage::FileSystem::{FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM};
    let (conn, dir, lisbon) = library("hidden-attribute");
    write(&dir.join("Downloads/Alexandria/a.jpg"), "a");
    let inside = write(&dir.join("Downloads/Alexandria/inside.jpg"), "h");
    let on_top = write(&dir.join("Downloads/on-top.jpg"), "t");
    walk::tests::mark(&inside, FILE_ATTRIBUTE_HIDDEN);
    walk::tests::mark(&on_top, FILE_ATTRIBUTE_SYSTEM);
    let entries = [dir.join("Downloads/Alexandria"), on_top];

    assert_eq!(
        carried(&entries),
        Carried {
            files: 0,
            folders: 1
        }
    );
    let outcome = run(
        &conn,
        &journal::new_batch(),
        lisbon,
        &entries,
        &Script::default(),
    )
    .unwrap();
    assert_eq!((outcome.whole, outcome.done), (1, 1));
    settles_to(&dir.join("library/Trips/Lisbon/Alexandria"), &["a.jpg"]);
    assert!(!dir.join("library/Trips/Lisbon/on-top.jpg").exists());
}

#[cfg(windows)]
#[test]
fn a_file_another_program_holds_stays_out_and_says_so() {
    use std::os::windows::fs::OpenOptionsExt;
    let (conn, dir, lisbon) = library("in-use");
    let held = write(&dir.join("Downloads/held.jpg"), "held");
    let _open = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&held)
        .unwrap();

    let outcome = run(
        &conn,
        &journal::new_batch(),
        lisbon,
        &[held],
        &Script::default(),
    )
    .unwrap();
    assert_eq!(outcome.refused[0].reason, Reason::InUse);
    settles_to(&dir.join("library/Trips/Lisbon"), &["tram.jpg"]);
}
