use super::*;
use crate::db::sources::SourceKind;
use crate::db::{self, sources};
use crate::fs::{settles_to, walk};
use crate::testing::scratch;
use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::rc::Rc;

/// A library with Trips/Cairo/pyramid.jpg, walked into an index kept in a real file.
fn library(name: &str) -> (Connection, PathBuf, i64, i64) {
    let dir = scratch("folders", name);
    let root = dir.join("library");
    std::fs::create_dir_all(root.join("Trips/Cairo")).unwrap();
    std::fs::write(root.join("Trips/Cairo/pyramid.jpg"), "p").unwrap();
    let mut conn = db::open(&dir.join("library.db")).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &root, "Library", SourceKind::Library).unwrap();
    walk::reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folders::child_id(&conn, top, "Trips").unwrap().unwrap();
    (conn, root, top, trips)
}

#[test]
fn a_folder_is_made_on_disk_and_in_the_index_under_a_name_windows_accepts() {
    let (conn, root, _, trips) = library("make");
    let batch = journal::new_batch();
    let made = create(&conn, trips, "Lisbon day 2.", &batch).unwrap();

    assert!(root.join("Trips/Lisbon day 2").is_dir());
    assert_eq!(
        folders::title(&conn, made).unwrap().as_deref(),
        Some("Lisbon day 2")
    );
    assert_eq!(journal::latest_batch(&conn).unwrap(), Some(batch));
}

#[test]
fn a_name_holding_a_character_windows_refuses_is_refused_with_it_named() {
    let (conn, root, _, trips) = library("forbidden");
    let refused = |err: AppError| Reason::of(&err);
    let colon = Reason::ForbiddenCharacter {
        character: ":".into(),
    };

    let made = create(&conn, trips, "Lisbon: day 2", &journal::new_batch());
    assert_eq!(made.map_err(refused).unwrap_err(), colon);
    assert!(!root.join("Trips/Lisbon day 2").exists());

    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let renamed = rename(&conn, cairo, "Cairo: day 2", &journal::new_batch());
    assert_eq!(renamed.map_err(refused).unwrap_err(), colon);
    assert!(root.join("Trips/Cairo").is_dir());
    assert_eq!(journal::latest_batch(&conn).unwrap(), None);
}

#[test]
fn a_name_windows_keeps_or_cannot_hold_is_refused_and_no_other_is_taken_instead() {
    let (conn, root, _, trips) = library("reserved");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let reserved = Reason::ReservedName {
        name: "NUL.txt".into(),
    };
    for (name, why) in [
        ("NUL.txt", reserved),
        (&*"k".repeat(256), Reason::NameTooLong),
    ] {
        let made = create(&conn, trips, name, &journal::new_batch()).unwrap_err();
        let renamed = rename(&conn, cairo, name, &journal::new_batch()).unwrap_err();
        assert_eq!(
            (Reason::of(&made), Reason::of(&renamed)),
            (why.clone(), why)
        );
    }
    let left: Vec<_> = std::fs::read_dir(root.join("Trips")).unwrap().collect();
    assert_eq!(left.len(), 1, "only Cairo");
    assert_eq!(journal::latest_batch(&conn).unwrap(), None);
}

#[test]
fn a_name_taken_in_the_index_or_only_on_disk_is_refused_and_nothing_is_made() {
    let (conn, root, _, trips) = library("taken");
    assert!(create(&conn, trips, "cairo", &journal::new_batch()).is_err());

    std::fs::create_dir(root.join("Trips/Unread")).unwrap();
    assert!(create(&conn, trips, "Unread", &journal::new_batch()).is_err());
    assert_eq!(folders::child_id(&conn, trips, "Unread").unwrap(), None);
    assert_eq!(journal::latest_batch(&conn).unwrap(), None);
}

#[test]
fn a_rename_moves_the_directory_and_the_title_the_items_under_it_inherit() {
    let (conn, root, _, trips) = library("rename");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    assert!(rename(&conn, cairo, "Giza", &journal::new_batch()).unwrap());

    assert!(root.join("Trips/Giza/pyramid.jpg").is_file());
    assert!(!root.join("Trips/Cairo").exists());
    let item = db::items::in_folder(&conn, cairo).unwrap()[0].id;
    let carried: Vec<String> = tags::item_effective_tags(&conn, item)
        .unwrap()
        .into_iter()
        .map(|tag| tag.value)
        .collect();
    // A tag is kept folded; the title keeps its case.
    assert!(carried.iter().any(|value| value == "giza"), "{carried:?}");
    assert!(!carried.iter().any(|value| value == "cairo"), "{carried:?}");
}

#[test]
fn a_rename_that_only_changes_case_is_a_rename_and_the_same_name_is_nothing() {
    let (conn, root, _, trips) = library("case");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    assert!(!rename(&conn, cairo, "Cairo", &journal::new_batch()).unwrap());
    assert_eq!(journal::latest_batch(&conn).unwrap(), None);

    assert!(rename(&conn, cairo, "CAIRO", &journal::new_batch()).unwrap());
    settles_to(&root.join("Trips"), &["CAIRO"]);
}

#[test]
fn a_folder_whose_name_could_not_be_typed_keeps_it_through_every_undo_and_redo() {
    let (conn, root, top, trips) = library("untypable");
    std::fs::rename(root.join("Trips/Cairo"), root.join("Trips/aux.2019")).unwrap();
    std::fs::create_dir(root.join("Trips/nul.old")).unwrap();
    walk::reconcile(&conn).unwrap();
    let folder = |title: &str| folders::child_id(&conn, trips, title).unwrap().unwrap();
    let (aux, nul) = (folder("aux.2019"), folder("nul.old"));
    let trips_holds = |names: &[&str]| settles_to(&root.join("Trips"), names);
    let undo = || {
        let back = crate::fs::undo::undo_last(&conn).unwrap().unwrap();
        assert_eq!(back.stayed, []);
    };
    let redo = || {
        let again = crate::fs::redo::redo_last(&conn).unwrap().unwrap();
        assert_eq!(again.stayed, []);
    };

    rename(&conn, aux, "Khan", &journal::new_batch()).unwrap();
    undo();
    trips_holds(&["aux.2019", "nul.old"]);
    redo();
    trips_holds(&["Khan", "nul.old"]);
    undo();
    assert!(!rename(&conn, aux, "aux.2019", &journal::new_batch()).unwrap());

    delete(&conn, nul, None, &journal::new_batch()).unwrap();
    undo();
    trips_holds(&["aux.2019", "nul.old"]);
    redo();
    undo();

    move_into(&conn, aux, top, &journal::new_batch()).unwrap();
    undo();
    trips_holds(&["aux.2019", "nul.old"]);
}

#[test]
fn what_kept_a_folder_and_has_gone_since_is_never_named_as_nothing() {
    let (conn, root, _, trips) = library("held-no-more");
    let made = create(&conn, trips, "Lisbon", &journal::new_batch()).unwrap();
    let dir = root.join("Trips/Lisbon");
    let refused = || {
        let err = std::io::ErrorKind::PermissionDenied.into();
        Reason::of(&holding(&conn, made, &dir, err).unwrap())
    };
    assert_eq!(refused(), Reason::PermissionDenied);
    std::fs::write(dir.join("theirs.txt"), "theirs").unwrap();
    let holds = Reason::Holds {
        name: "theirs.txt".into(),
        more: 0,
    };
    assert_eq!(refused(), holds);
}

#[test]
fn a_sources_own_folder_is_not_renamed_on_disk() {
    let (conn, root, top, _) = library("root");
    assert!(rename(&conn, top, "Elsewhere", &journal::new_batch()).is_err());
    assert!(root.is_dir());
}

fn carried(conn: &Connection, folder_id: i64) -> Vec<String> {
    let item = db::items::in_folder(conn, folder_id).unwrap()[0].id;
    tags::item_effective_tags(conn, item)
        .unwrap()
        .into_iter()
        .map(|tag| tag.value)
        .collect()
}

#[test]
fn a_folder_moves_with_everything_in_it_and_its_files_inherit_from_the_new_place() {
    let (conn, root, top, trips) = library("move");
    std::fs::create_dir(root.join("People")).unwrap();
    walk::reconcile(&conn).unwrap();
    let people = folders::child_id(&conn, top, "People").unwrap().unwrap();
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();

    assert!(move_into(&conn, cairo, people, &journal::new_batch()).unwrap());
    assert!(root.join("People/Cairo/pyramid.jpg").is_file());
    assert!(!root.join("Trips/Cairo").exists());
    assert_eq!(folders::parent(&conn, cairo).unwrap(), Some(people));
    let tags = carried(&conn, cairo);
    assert!(tags.iter().any(|value| value == "people"), "{tags:?}");
    assert!(!tags.iter().any(|value| value == "trips"), "{tags:?}");
    assert!(!move_into(&conn, cairo, people, &journal::new_batch()).unwrap());
}

#[test]
fn a_folder_moved_into_another_source_takes_its_files_with_it() {
    let (conn, root, _, trips) = library("across");
    let incoming = root.parent().unwrap().join("incoming");
    std::fs::create_dir_all(&incoming).unwrap();
    let sorting = sources::add(&conn, &incoming, "Incoming", SourceKind::Sorting).unwrap();
    let inbox = folders::source_root_folder(&conn, sorting.id).unwrap();
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();

    move_into(&conn, cairo, inbox, &journal::new_batch()).unwrap();
    assert!(incoming.join("Cairo/pyramid.jpg").is_file());
    let item = db::items::in_folder(&conn, cairo).unwrap()[0].id;
    let source: i64 = conn
        .query_row("SELECT source_id FROM item WHERE id = ?1", [item], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(source, sorting.id);
}

#[test]
fn a_folder_goes_nowhere_inside_itself_nor_onto_a_name_taken() {
    let (conn, root, top, trips) = library("move-refused");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    assert!(move_into(&conn, trips, cairo, &journal::new_batch()).is_err());
    assert!(move_into(&conn, trips, trips, &journal::new_batch()).is_err());
    assert!(move_into(&conn, top, trips, &journal::new_batch()).is_err());

    std::fs::create_dir_all(root.join("Cairo")).unwrap();
    assert!(move_into(&conn, cairo, top, &journal::new_batch()).is_err());
    assert!(root.join("Trips/Cairo/pyramid.jpg").is_file());
    assert_eq!(journal::latest_batch(&conn).unwrap(), None);
}

/// The library, plus an Inbox sorting source; returns Inbox's own folder and its path.
fn with_inbox(conn: &Connection, root: &Path) -> (i64, i64, PathBuf) {
    let inbox_root = root.parent().unwrap().join("inbox");
    std::fs::create_dir_all(&inbox_root).unwrap();
    let inbox = sources::add(conn, &inbox_root, "Inbox", SourceKind::Sorting).unwrap();
    let folder = folders::source_root_folder(conn, inbox.id).unwrap();
    (inbox.id, folder, inbox_root)
}

#[test]
fn an_empty_folder_goes_without_being_asked_and_comes_back_with_one_undo() {
    let (conn, root, _, trips) = library("delete-empty");
    let made = create(&conn, trips, "Lisbon", &journal::new_batch()).unwrap();
    std::fs::write(root.join("Trips/Lisbon/desktop.ini"), "litter").unwrap();

    let left = AskedFolder {
        made: folders::made(&conn, made).unwrap(),
        on: Drives::under(&conn, made).unwrap(),
        files: Vec::new(),
    };
    let batch = journal::new_batch();
    let report = delete(&conn, made, None, &batch).unwrap().report;
    assert_eq!(
        report,
        DeleteReport {
            deleted: true,
            left,
            ..DeleteReport::default()
        }
    );
    assert!(!root.join("Trips/Lisbon").exists(), "litter goes with it");
    assert!(!folders::is_live(&conn, made).unwrap());

    crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert!(root.join("Trips/Lisbon").is_dir());
    assert!(folders::is_live(&conn, made).unwrap());
}

fn theirs_appears_just_before_the_move() {
    crate::fs::noclobber::just_before_the_next(|to| {
        std::fs::create_dir(to).unwrap();
        std::fs::write(to.join("theirs.jpg"), "theirs").unwrap();
    });
}

#[test]
fn a_rename_onto_a_folder_that_appeared_just_before_it_is_refused_and_both_stay() {
    let (conn, root, _, trips) = library("late-rename");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();

    theirs_appears_just_before_the_move();
    let err = rename(&conn, cairo, "Giza", &journal::new_batch()).unwrap_err();
    assert!(matches!(
        Reason::of(&err),
        Reason::NameTaken { folder: true, .. }
    ));
    settles_to(&root.join("Trips/Giza"), &["theirs.jpg"]);
    settles_to(&root.join("Trips/Cairo"), &["pyramid.jpg"]);
    assert_eq!(
        folders::title(&conn, cairo).unwrap().as_deref(),
        Some("Cairo")
    );
}

#[test]
fn a_move_onto_a_folder_that_appeared_just_before_it_is_refused_and_both_stay() {
    let (conn, root, top, trips) = library("late-move");
    std::fs::create_dir(root.join("People")).unwrap();
    walk::reconcile(&conn).unwrap();
    let people = folders::child_id(&conn, top, "People").unwrap().unwrap();
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();

    theirs_appears_just_before_the_move();
    let err = move_into(&conn, cairo, people, &journal::new_batch()).unwrap_err();
    assert!(matches!(
        Reason::of(&err),
        Reason::NameTaken { folder: true, .. }
    ));
    settles_to(&root.join("People/Cairo"), &["theirs.jpg"]);
    settles_to(&root.join("Trips/Cairo"), &["pyramid.jpg"]);
    assert_eq!(folders::parent(&conn, cairo).unwrap(), Some(trips));
}

#[test]
fn undoing_a_rename_onto_a_folder_that_appeared_just_before_it_stays_and_both_are_kept() {
    let (conn, root, _, trips) = library("late-undo-rename");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let batch = journal::new_batch();
    rename(&conn, cairo, "Giza", &batch).unwrap();

    theirs_appears_just_before_the_move();
    let back = crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((back.folders_back, back.stayed.len()), (0, 1));
    assert!(matches!(
        back.stayed[0].reason,
        Reason::NameTaken { folder: true, .. }
    ));
    settles_to(&root.join("Trips/Cairo"), &["theirs.jpg"]);
    settles_to(&root.join("Trips/Giza"), &["pyramid.jpg"]);
}

#[test]
fn undoing_a_delete_onto_a_folder_that_appeared_just_before_it_stays_and_theirs_is_kept() {
    let (conn, root, _, trips) = library("late-undelete");
    let made = create(&conn, trips, "Lisbon", &journal::new_batch()).unwrap();
    let batch = journal::new_batch();
    delete(&conn, made, None, &batch).unwrap();

    theirs_appears_just_before_the_move();
    let back = crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((back.folders_back, back.stayed.len()), (0, 1));
    assert!(matches!(
        back.stayed[0].reason,
        Reason::NameTaken { folder: true, .. }
    ));
    settles_to(&root.join("Trips/Lisbon"), &["theirs.jpg"]);
    assert!(!folders::is_live(&conn, made).unwrap());
}

#[test]
fn undoing_a_delete_whose_parent_is_gone_from_the_disk_stays_and_never_remakes_it() {
    let (conn, root, _, trips) = library("undelete-parent-gone");
    let spain = create(&conn, trips, "Spain", &journal::new_batch()).unwrap();
    let lisbon = create(&conn, spain, "Lisbon", &journal::new_batch()).unwrap();
    let batch = journal::new_batch();
    delete(&conn, lisbon, None, &batch).unwrap();
    std::fs::remove_dir(root.join("Trips/Spain")).unwrap();

    let back = crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((back.folders_back, back.stayed.len()), (0, 1));
    assert_eq!(
        back.stayed[0].reason,
        Reason::FolderGone {
            name: "Spain".into()
        }
    );
    assert!(!root.join("Trips/Spain").exists());
    assert!(!folders::is_live(&conn, lisbon).unwrap());
}

#[test]
fn a_folder_holding_files_is_not_deleted_until_it_is_told_where_they_go() {
    let (conn, root, _, trips) = library("delete-asks");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    assert!(delete(&conn, cairo, None, &journal::new_batch()).is_err());
    assert!(root.join("Trips/Cairo/pyramid.jpg").is_file());
    assert!(folders::is_live(&conn, cairo).unwrap());
}

#[test]
fn deleted_to_the_trash_everything_under_it_goes_and_one_undo_puts_it_all_back() {
    let (conn, root, _, trips) = library("delete-trash");
    std::fs::create_dir_all(root.join("Trips/Cairo/Night")).unwrap();
    std::fs::write(root.join("Trips/Cairo/Night/stars.jpg"), "s").unwrap();
    walk::reconcile(&conn).unwrap();
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let night = folders::child_id(&conn, cairo, "Night").unwrap().unwrap();
    let held = items::live_under(&conn, cairo).unwrap();

    let batch = journal::new_batch();
    let report = delete(&conn, cairo, Some(Contents::Trash), &batch)
        .unwrap()
        .report;
    assert!(report.deleted, "{:?}", report.refused);
    let described = crate::fs::acts::describe(&conn, &batch).unwrap();
    assert_eq!(
        described.act,
        crate::fs::acts::Act::DeleteFolder {
            name: "Cairo".into(),
            parent: "Trips".into(),
            into: None
        }
    );
    assert_eq!(described.files, 2);
    assert!(!root.join("Trips/Cairo").exists());
    assert!(held.iter().all(|id| items::is_trashed(&conn, *id).unwrap()));
    assert!(!folders::is_live(&conn, night).unwrap());

    let back = crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert!(root.join("Trips/Cairo/pyramid.jpg").is_file());
    assert!(root.join("Trips/Cairo/Night/stars.jpg").is_file());
    assert!(folders::is_live(&conn, night).unwrap());
    assert!(held.iter().all(|id| items::is_live(&conn, *id).unwrap()));
}

/// Cairo holding pyramid.jpg and Night/stars.jpg, and Trips lone.jpg; Cairo's id, Night's, and
/// the ids of stars and lone.
fn cairo_by_night(conn: &Connection, root: &Path, trips: i64) -> (i64, i64, i64, i64) {
    std::fs::create_dir_all(root.join("Trips/Cairo/Night")).unwrap();
    std::fs::write(root.join("Trips/Cairo/Night/stars.jpg"), "s").unwrap();
    std::fs::write(root.join("Trips/lone.jpg"), "l").unwrap();
    walk::reconcile(conn).unwrap();
    let cairo = folders::child_id(conn, trips, "Cairo").unwrap().unwrap();
    let night = folders::child_id(conn, cairo, "Night").unwrap().unwrap();
    let id = |folder, name| {
        items::existing_by_disk_name(conn, folder, name)
            .unwrap()
            .unwrap()
            .id
    };
    (cairo, night, id(night, "stars.jpg"), id(trips, "lone.jpg"))
}

/// Runs `then` on its own connection to the library as the delete asks for its `nth` turn.
fn at_turn(root: &Path, nth: u32, then: impl Fn(&Connection) + 'static) {
    let db = root.parent().unwrap().join("library.db");
    let asked = Cell::new(0);
    crate::fs::just_after_queueing(move || {
        asked.set(asked.get() + 1);
        if asked.get() == nth {
            then(&db::open(&db).unwrap());
        }
    });
}

#[test]
fn a_folder_deleted_on_the_queue_sends_one_file_to_a_turn_and_goes_once_they_have() {
    let (conn, root, _, trips) = library("delete-watched");
    let (cairo, night, ..) = cairo_by_night(&conn, &root, trips);
    let held = items::live_under(&conn, cairo).unwrap();
    let control = relocate::HaltAfter::new(u32::MAX, Halt::Cancel);
    let batch = journal::new_batch();

    let known = KnownFolder::now(&conn, cairo).unwrap();
    let outcome = delete_watched(&conn, cairo, &known, Discard::Trash, &batch, 2, &control);

    assert!(outcome.report.deleted, "{:?}", outcome.report);
    assert_eq!((outcome.halted, outcome.stopped), (None, None));
    assert_eq!(*control.heard.borrow(), [(0, 2), (1, 2), (2, 2)]);
    assert!(!root.join("Trips/Cairo").exists());
    assert!(held.iter().all(|id| items::is_trashed(&conn, *id).unwrap()));
    assert!(!folders::is_live(&conn, night).unwrap());

    crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert!(root.join("Trips/Cairo/Night/stars.jpg").is_file());
    assert!(held.iter().all(|id| items::is_live(&conn, *id).unwrap()));
}

#[test]
fn a_cancelled_folder_delete_keeps_the_folder_and_each_file_in_the_bin_or_where_it_was() {
    let (conn, root, _, trips) = library("delete-cancelled");
    let (cairo, ..) = cairo_by_night(&conn, &root, trips);
    let held = items::live_under(&conn, cairo).unwrap();
    let batch = journal::new_batch();

    let outcome = delete_watched(
        &conn,
        cairo,
        &KnownFolder::now(&conn, cairo).unwrap(),
        Discard::Trash,
        &batch,
        2,
        &relocate::HaltAfter::new(1, Halt::Cancel),
    );

    assert_eq!(outcome.halted, Some(Halt::Cancel));
    assert!(!outcome.report.deleted);
    assert!(folders::is_live(&conn, cairo).unwrap());
    assert!(items::is_trashed(&conn, held[0]).unwrap());
    assert!(items::is_live(&conn, held[1]).unwrap());
    let still = items::file_of(&conn, held[1]).unwrap().unwrap();
    assert!(
        paths::item_path(&conn, still.folder_id, &still.disk_name)
            .unwrap()
            .is_file()
    );
    assert_eq!(journal::batch(&conn, &batch).unwrap().len(), 1);
}

#[test]
fn a_file_moved_out_of_a_folder_as_it_is_deleted_stays_where_it_went() {
    let (conn, root, _, trips) = library("delete-moved-out");
    let (cairo, _, stars, _) = cairo_by_night(&conn, &root, trips);
    at_turn(&root, 2, move |other| {
        fs_items::move_unjournalled(other, stars, trips, None).unwrap();
    });

    let outcome = delete_watched(
        &conn,
        cairo,
        &KnownFolder::now(&conn, cairo).unwrap(),
        Discard::Trash,
        &journal::new_batch(),
        2,
        &relocate::Unwatched,
    );

    assert!(outcome.report.deleted, "{:?}", outcome.report);
    assert!(items::is_live(&conn, stars).unwrap());
    assert!(root.join("Trips/stars.jpg").is_file());
}

#[test]
fn a_file_moved_into_a_folder_as_it_is_deleted_keeps_it_and_is_named() {
    let (conn, root, _, trips) = library("delete-moved-in");
    let (cairo, _, _, lone) = cairo_by_night(&conn, &root, trips);
    at_turn(&root, 4, move |other| {
        fs_items::move_unjournalled(other, lone, cairo, None).unwrap();
    });

    let outcome = delete_watched(
        &conn,
        cairo,
        &KnownFolder::now(&conn, cairo).unwrap(),
        Discard::Trash,
        &journal::new_batch(),
        2,
        &relocate::Unwatched,
    );

    assert!(!outcome.report.deleted);
    assert_eq!(
        outcome.report.refused[0].reason,
        Reason::Holds {
            name: "lone.jpg".into(),
            more: 0
        }
    );
    assert!(folders::is_live(&conn, cairo).unwrap());
    assert!(root.join("Trips/Cairo/lone.jpg").is_file());
}

#[test]
fn moved_to_a_sorting_source_its_files_and_subfolders_arrive_as_they_were() {
    let (conn, root, _, trips) = library("delete-move");
    std::fs::create_dir_all(root.join("Trips/Cairo/Night")).unwrap();
    std::fs::write(root.join("Trips/Cairo/Night/stars.jpg"), "s").unwrap();
    walk::reconcile(&conn).unwrap();
    let (inbox, inbox_folder, inbox_root) = with_inbox(&conn, &root);
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();

    let batch = journal::new_batch();
    let contents = Some(Contents::MoveTo { source_id: inbox });
    let report = delete(&conn, cairo, contents, &batch).unwrap().report;
    assert!(report.deleted, "{:?}", report.refused);
    let described = crate::fs::acts::describe(&conn, &batch).unwrap();
    assert_eq!(
        described.act,
        crate::fs::acts::Act::DeleteFolder {
            name: "Cairo".into(),
            parent: "Trips".into(),
            into: Some("Sorting Box".into())
        }
    );
    assert_eq!(described.files, 2, "the file in Night counts too");
    assert!(inbox_root.join("pyramid.jpg").is_file());
    assert!(inbox_root.join("Night/stars.jpg").is_file());
    assert!(!root.join("Trips/Cairo").exists());
    assert!(
        folders::child_id(&conn, inbox_folder, "Night")
            .unwrap()
            .is_some()
    );

    crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert!(root.join("Trips/Cairo/pyramid.jpg").is_file());
    assert!(root.join("Trips/Cairo/Night/stars.jpg").is_file());
    assert!(!inbox_root.join("pyramid.jpg").exists());
}

#[test]
fn a_folder_name_taken_in_a_sorting_sources_own_folder_is_taken_in_the_sorting_box() {
    let (conn, root, _, _) = library("taken-sorting");
    let (_, inbox_folder, inbox_root) = with_inbox(&conn, &root);
    std::fs::create_dir_all(inbox_root.join("Day 2")).unwrap();
    walk::reconcile(&conn).unwrap();

    let err = create(&conn, inbox_folder, "Day 2", &journal::new_batch()).unwrap_err();
    assert_eq!(
        Reason::of(&err),
        Reason::NameTaken {
            place: "Sorting Box".into(),
            name: "Day 2".into(),
            folder: true
        }
    );
}

#[test]
fn a_file_that_stays_in_a_sorting_source_is_placed_in_the_sorting_box() {
    let (conn, root, _, _) = library("stayed-sorting");
    let (_, inbox_folder, inbox_root) = with_inbox(&conn, &root);
    std::fs::create_dir_all(inbox_root.join("Day 2")).unwrap();
    std::fs::write(inbox_root.join("Day 2/pyramid.jpg"), "p").unwrap();
    walk::reconcile(&conn).unwrap();
    let day = folders::child_id(&conn, inbox_folder, "Day 2")
        .unwrap()
        .unwrap();
    let [item] = items::live_under(&conn, day).unwrap()[..] else {
        panic!("Day 2 holds one file");
    };

    let stayed = crate::fs::stayed::file(&conn, item, &AppError::refused(Reason::InUse)).unwrap();
    assert_eq!(
        stayed.at,
        crate::fs::stayed::Whereabouts::Folder {
            folder_id: day,
            path: vec!["Sorting Box".into(), "Day 2".into()],
        }
    );
}

#[test]
fn a_name_the_sorting_source_already_holds_keeps_the_folder_and_says_why() {
    let (conn, root, _, trips) = library("delete-clash");
    let (inbox, _, inbox_root) = with_inbox(&conn, &root);
    std::fs::write(inbox_root.join("pyramid.jpg"), "theirs").unwrap();
    walk::reconcile(&conn).unwrap();
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();

    let contents = Some(Contents::MoveTo { source_id: inbox });
    let report = delete(&conn, cairo, contents, &journal::new_batch())
        .unwrap()
        .report;
    assert!(!report.deleted);
    assert_eq!(
        report.refused[0].reason,
        Reason::NameTaken {
            place: "Sorting Box".into(),
            name: "pyramid.jpg".into(),
            folder: false
        }
    );
    assert!(root.join("Trips/Cairo/pyramid.jpg").is_file());
    assert!(folders::is_live(&conn, cairo).unwrap());
}

#[test]
fn a_file_filmstrip_does_not_show_keeps_the_folder_in_place() {
    let (conn, root, _, trips) = library("delete-hidden");
    let made = create(&conn, trips, "Lisbon", &journal::new_batch()).unwrap();
    std::fs::write(root.join("Trips/Lisbon/.notes"), "mine").unwrap();

    let report = delete(&conn, made, None, &journal::new_batch())
        .unwrap()
        .report;
    assert!(!report.deleted);
    assert_eq!(report.refused[0].id, made);
    assert_eq!(
        report.refused[0].reason,
        Reason::Holds {
            name: ".notes".into(),
            more: 0
        }
    );
    assert!(root.join("Trips/Lisbon/.notes").is_file());
    assert!(folders::is_live(&conn, made).unwrap());
    let shown = first_unseen(&root.join("Trips/Lisbon")).unwrap();
    assert_eq!(shown, Some(root.join("Trips/Lisbon/.notes")));
}

/// Counts each try; on the first puts `name` in the folder, and on the second takes it away
/// unless `stays`.
fn theirs_passes(name: &'static str, stays: bool) -> (Rc<Cell<u32>>, impl FnMut(&Path)) {
    let tries = Rc::new(Cell::new(0));
    let counted = Rc::clone(&tries);
    let hook = move |at: &Path| {
        counted.set(counted.get() + 1);
        match counted.get() {
            1 => std::fs::write(at.join(name), "theirs").unwrap(),
            2 if !stays => crate::fs::remove_once_let_go(&at.join(name)),
            _ => {}
        }
    };
    (tries, hook)
}

fn trashed_whole(conn: &Connection, root: &Path, cairo: i64, tries: &Cell<u32>) {
    let report = delete(conn, cairo, Some(Contents::Trash), &journal::new_batch())
        .unwrap()
        .report;
    assert!(report.deleted, "{:?}", report.refused);
    assert_eq!(tries.get(), 2);
    assert!(!root.join("Trips/Cairo").exists());
    assert!(!folders::is_live(conn, cairo).unwrap());
}

#[test]
fn a_folder_deleted_goes_once_another_programs_file_it_found_has_passed() {
    let (conn, root, _, trips) = library("delete-passing-seen");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let (tries, hook) = theirs_passes("PYRAMID.JPG.tmp", false);
    just_before_looking_for_unseen(hook);
    trashed_whole(&conn, &root, cairo, &tries);
}

#[test]
fn a_folder_deleted_goes_once_another_programs_file_has_passed_through_it() {
    let (conn, root, _, trips) = library("delete-passing");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let (tries, hook) = theirs_passes("PYRAMID.JPG.tmp", false);
    crate::fs::just_before_taking_away(hook);
    trashed_whole(&conn, &root, cairo, &tries);
}

#[test]
fn a_file_that_arrives_as_its_folder_goes_keeps_it_and_is_named() {
    let (conn, root, _, trips) = library("delete-arrives");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let (_, hook) = theirs_passes("theirs.jpg", true);
    crate::fs::just_before_taking_away(hook);

    let report = delete(&conn, cairo, Some(Contents::Trash), &journal::new_batch())
        .unwrap()
        .report;
    assert!(!report.deleted);
    assert_eq!(
        report.refused[0].reason,
        Reason::Holds {
            name: "theirs.jpg".into(),
            more: 0
        }
    );
    assert_eq!(
        std::fs::read_to_string(root.join("Trips/Cairo/theirs.jpg")).unwrap(),
        "theirs"
    );
    assert!(folders::is_live(&conn, cairo).unwrap());
}

#[cfg(windows)]
#[test]
fn a_folder_that_will_not_go_and_cannot_then_be_read_stops_for_why_it_would_not_go() {
    let (conn, _, _, trips) = library("delete-unreadable");
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    crate::testing::hold_open_as_it_goes("Cairo");

    let done = delete(&conn, cairo, Some(Contents::Trash), &journal::new_batch()).unwrap();
    assert_eq!(done.stopped, Some(Reason::InUse));
    assert!(!done.report.deleted);
    assert!(folders::is_live(&conn, cairo).unwrap());
}

#[test]
fn a_folder_kept_by_a_file_that_arrives_keeps_its_subfolders_for_the_undo() {
    let (conn, root, _, trips) = library("delete-arrives-late");
    let cairo = root.join("Trips/Cairo");
    std::fs::create_dir_all(cairo.join("Night/Late")).unwrap();
    std::fs::write(cairo.join("Night/Late/stars.jpg"), "stars").unwrap();
    walk::reconcile(&conn).unwrap();
    let id = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    crate::fs::just_before_taking_away(|at| {
        if at.ends_with("Cairo") {
            std::fs::write(at.join("theirs.jpg"), "theirs").unwrap();
        }
    });

    let batch = journal::new_batch();
    let done = delete(&conn, id, Some(Contents::Trash), &batch).unwrap();
    crate::fs::just_before_taking_away(|_| {});
    assert_eq!((done.stopped, done.report.refused.len()), (None, 1));
    assert!(!cairo.join("Night/Late/stars.jpg").exists());

    let back = crate::fs::undo::undo_batch(&conn, &batch).unwrap();
    assert_eq!((back.files_back, back.stayed.len()), (2, 0), "{back:?}");
    let stars = std::fs::read_to_string(cairo.join("Night/Late/stars.jpg")).unwrap();
    assert_eq!(stars, "stars");
}

#[test]
fn each_file_and_subfolder_left_by_a_delete_whose_source_is_away_is_said_to_be_offline() {
    let (conn, root, _, trips) = library("delete-files-away");
    std::fs::write(root.join("Trips/lisbon.jpg"), "l").unwrap();
    walk::reconcile(&conn).unwrap();
    let (source_id, _, _) = with_inbox(&conn, &root);
    let away = root.with_file_name("away");
    std::fs::rename(&root, &away).unwrap();

    for contents in [
        Contents::Trash,
        Contents::Permanently,
        Contents::MoveTo { source_id },
    ] {
        let report = delete(&conn, trips, Some(contents), &journal::new_batch())
            .unwrap()
            .report;
        assert!(!report.deleted);
        assert_eq!(report.refused.len(), 2, "{contents:?}");
        for row in &report.refused {
            let source = "Library".into();
            assert_eq!(row.reason, Reason::Offline { source }, "{}", row.name);
        }
        assert_eq!(report.left.files.len(), 2);
    }
    assert!(away.join("Trips/lisbon.jpg").is_file());
    assert!(away.join("Trips/Cairo/pyramid.jpg").is_file());
}

#[test]
fn a_file_gone_from_disk_with_its_source_there_is_still_said_to_be_no_longer_there() {
    let (conn, root, _, trips) = library("delete-file-gone");
    std::fs::remove_file(root.join("Trips/Cairo/pyramid.jpg")).unwrap();

    let batch = journal::new_batch();
    let report = delete(&conn, trips, Some(Contents::Trash), &batch)
        .unwrap()
        .report;
    let name = "pyramid.jpg".into();
    assert_eq!(report.refused[0].reason, Reason::NotOnDisk { name });
}

#[test]
fn an_empty_folder_whose_source_is_away_is_refused_rather_than_said_to_be_deleted() {
    let (conn, root, _, trips) = library("delete-away");
    let night = create(&conn, trips, "Night", &journal::new_batch()).unwrap();
    let away = root.with_file_name("away");
    std::fs::rename(&root, &away).unwrap();

    let asked = delete(&conn, night, None, &journal::new_batch()).unwrap_err();
    let redone = redelete(&conn, night, 1).unwrap_err();
    std::fs::rename(&away, &root).unwrap();
    for err in [asked, redone] {
        assert!(
            matches!(err, AppError::Refused(Reason::Offline { .. })),
            "{err:?}"
        );
    }
    assert!(folders::is_live(&conn, night).unwrap());
    assert!(root.join("Trips/Night").is_dir());
}

#[test]
fn a_source_is_never_deleted_and_files_only_move_to_a_sorting_source() {
    let (conn, _, top, trips) = library("delete-refused");
    assert!(delete(&conn, top, Some(Contents::Trash), &journal::new_batch()).is_err());
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    let into_library = Some(Contents::MoveTo { source_id: 1 });
    assert!(delete(&conn, cairo, into_library, &journal::new_batch()).is_err());
    assert!(folders::is_live(&conn, cairo).unwrap());
}

#[test]
fn deleting_a_folder_the_index_never_held_says_it_is_no_longer_there() {
    let (conn, ..) = library("never-held");
    for contents in [None, Some(Contents::Trash), Some(Contents::Permanently)] {
        let refused = delete(&conn, 9999, contents, "b").unwrap_err();
        assert!(matches!(refused, AppError::Refused(Reason::NotIndexed)));
    }
}
