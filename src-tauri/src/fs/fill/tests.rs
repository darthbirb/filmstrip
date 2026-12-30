use std::path::PathBuf;

use super::*;
use crate::db::sources::{self, SourceKind};
use crate::db::{self, folders as rows, items as files, keys};
use crate::fs::acts::Act;
use crate::fs::noclobber::just_before_the_next;
use crate::fs::recycle::tests::{Fake, Stand, stand_in_as};
use crate::fs::stayed::Whereabouts;
use crate::fs::{redo, settles_to, undo, walk};

const NAMES: [&str; 3] = ["nile.jpg", "pyramid.jpg", "sphinx.jpg"];

/// Trips, with three files in its Cairo and one in its Lisbon, walked, with the bin a folder
/// beside the library.
struct Lib {
    dir: PathBuf,
    conn: Connection,
    trips: i64,
    cairo: i64,
    lisbon: i64,
    ids: Vec<i64>,
}

fn library(name: &str) -> Lib {
    let dir = crate::testing::scratch("fill", name);
    std::fs::create_dir_all(dir.join("library/Trips/Cairo")).unwrap();
    std::fs::create_dir_all(dir.join("library/Trips/Lisbon")).unwrap();
    for name in NAMES {
        std::fs::write(dir.join("library/Trips/Cairo").join(name), name).unwrap();
    }
    std::fs::write(dir.join("library/Trips/Lisbon/tram.jpg"), "tram").unwrap();
    stand_in_as(Fake::new(Stand::Recycles(dir.join("bin"))));
    let mut conn = db::open(&dir.join("library.db")).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &dir.join("library"), "Library", SourceKind::Library).unwrap();
    walk::reconcile(&conn).unwrap();
    let top = rows::source_root_folder(&conn, 1).unwrap();
    let child = |parent: i64, title: &str| rows::child_id(&conn, parent, title).unwrap().unwrap();
    let trips = child(top, "Trips");
    let (cairo, lisbon) = (child(trips, "Cairo"), child(trips, "Lisbon"));
    let ids = NAMES
        .iter()
        .map(|name| {
            let found = files::existing_by_disk_name(&conn, cairo, name).unwrap();
            found.unwrap().id
        })
        .collect();
    Lib {
        dir,
        conn,
        trips,
        cairo,
        lisbon,
        ids,
    }
}

/// What an act that went inside the command did.
struct Went {
    batch_id: String,
    folder_id: Option<i64>,
    batch: Option<Batch>,
    refused: Vec<Stayed>,
    stopped: Option<Reason>,
}

impl Lib {
    fn at(&self, path: &str) -> PathBuf {
        self.dir.join("library/Trips").join(path)
    }

    fn cairo_files(&self) -> Filling {
        Filling::Files {
            item_ids: self.ids.clone(),
        }
    }

    fn try_fill(&self, parent: i64, title: &str, filling: &Filling) -> Result<Went> {
        let batch_id = journal::new_batch();
        let filled = fill(
            &self.conn,
            parent,
            title,
            filling,
            &batch_id,
            |_, _, _, _| panic!("nothing is queued"),
        )?;
        let Filled::Done {
            folder_id,
            batch,
            refused,
            stopped,
        } = filled
        else {
            panic!("it goes inside the command");
        };
        Ok(Went {
            batch_id,
            folder_id,
            batch: batch.map(|batch| *batch),
            refused,
            stopped,
        })
    }

    fn fill(&self, filling: &Filling) -> Went {
        self.try_fill(self.trips, "Khan", filling).unwrap()
    }

    /// Why making a folder called `title` in Trips for Cairo's files was refused, with every file
    /// still in Cairo and nothing journalled.
    fn refusal(&self, parent: i64, title: &str) -> Reason {
        let Err(AppError::Refused(reason)) = self.try_fill(parent, title, &self.cairo_files())
        else {
            panic!("{title} is refused with why");
        };
        assert_eq!(self.in_folder(self.cairo), 3, "no file moved");
        assert_eq!(journal::latest_batch(&self.conn).unwrap(), None);
        reason
    }

    fn in_folder(&self, folder_id: i64) -> usize {
        files::in_folder(&self.conn, folder_id).unwrap().len()
    }

    fn undo(&self) -> undo::UndoReport {
        undo::undo_last(&self.conn).unwrap().unwrap()
    }

    fn redo(&self) -> undo::UndoReport {
        redo::redo_last(&self.conn).unwrap().unwrap()
    }

    /// A tag's act undone, so the redo holds it.
    fn something_to_redo(&self) -> String {
        let batch_id = journal::new_batch();
        db::tags::add_items_tag(&self.conn, &self.ids, "dusk", &batch_id).unwrap();
        self.undo();
        batch_id
    }
}

fn khan(filled: Act) -> Act {
    Act::FillFolder {
        name: "Khan".into(),
        parent: "Trips".into(),
        filled: Box::new(filled),
    }
}

fn from_cairo() -> Act {
    khan(moved_to_khan())
}

fn moved_to_khan() -> Act {
    Act::Move {
        from: Some("Cairo".into()),
        to: "Khan".into(),
        one: None,
    }
}

#[test]
fn a_folder_and_the_files_moved_to_it_are_one_act_with_one_undo_and_one_redo() {
    let lib = library("files");
    let went = lib.fill(&lib.cairo_files());
    let made = went.folder_id.unwrap();
    let batch = went.batch.unwrap();
    assert_eq!((went.refused.len(), went.stopped), (0, None));
    assert_eq!(
        (batch.act.clone(), batch.files, batch.folders),
        (from_cairo(), 3, 1)
    );
    settles_to(&lib.at("Khan"), &NAMES);
    assert_eq!(lib.in_folder(made), 3);

    let back = lib.undo();
    assert_eq!(back.batch, batch, "the undo names the whole act");
    assert_eq!((back.files_back, back.folders_back), (3, 1));
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    settles_to(&lib.at("Cairo"), &NAMES);
    assert!(!lib.at("Khan").exists());
    assert!(!rows::is_live(&lib.conn, made).unwrap());
    assert_eq!(undo::undo_last(&lib.conn).unwrap(), None, "one undo");

    let asked = redo::act_to_redo(&lib.conn, None).unwrap().unwrap();
    assert_eq!(asked.act, from_cairo());
    let again = lib.redo();
    assert_eq!((again.files_back, again.folders_back), (3, 1));
    assert!(again.stayed.is_empty(), "{:?}", again.stayed);
    settles_to(&lib.at("Khan"), &NAMES);
    assert_eq!(lib.in_folder(made), 3, "the same folder, made again");
    assert_eq!(redo::redo_last(&lib.conn).unwrap(), None, "one redo");

    let back = lib.undo();
    assert_eq!((back.batch.batch_id, back.files_back), (batch.batch_id, 3));
    assert!(!lib.at("Khan").exists());
}

#[test]
fn a_folder_moved_into_a_new_one_goes_back_out_of_it_on_undo() {
    let lib = library("folder");
    let went = lib.fill(&Filling::Folder {
        folder_id: lib.lisbon,
    });
    let act = khan(Act::MoveFolder {
        name: "Lisbon".into(),
        from: "Trips".into(),
        to: "Khan".into(),
    });
    assert_eq!(went.batch.unwrap().act, act);
    assert!(lib.at("Khan/Lisbon/tram.jpg").is_file());
    assert!(!lib.at("Lisbon").exists());

    let back = lib.undo();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    assert!(lib.at("Lisbon/tram.jpg").is_file());
    assert!(!lib.at("Khan").exists());
    let again = lib.redo();
    assert_eq!(again.batch.act, act);
    assert!(lib.at("Khan/Lisbon/tram.jpg").is_file());
}

#[test]
fn files_restored_to_a_new_folder_go_back_to_the_trash_on_undo() {
    let lib = library("restore");
    trash::trash_items(&lib.conn, &lib.ids, &journal::new_batch()).unwrap();
    let went = lib.fill(&Filling::Trashed {
        item_ids: lib.ids.clone(),
    });
    let batch = went.batch.unwrap();
    assert!(
        matches!(&batch.act, Act::FillFolder { filled, .. }
            if matches!(&**filled, Act::Restore { .. })),
        "{:?}",
        batch.act
    );
    settles_to(&lib.at("Khan"), &NAMES);

    let back = lib.undo();
    assert_eq!((back.files_back, back.stayed.len()), (3, 0));
    let trashed = |id: &i64| files::is_trashed(&lib.conn, *id).unwrap();
    assert!(lib.ids.iter().all(trashed));
    assert!(!lib.at("Khan").exists());
    settles_to(&lib.at("Cairo"), &[]);

    assert_eq!(lib.redo().files_back, 3);
    settles_to(&lib.at("Khan"), &NAMES);
}

#[test]
fn a_file_already_put_back_in_explorer_goes_on_into_the_folder_it_was_restored_to() {
    for count in [1, 2] {
        let lib = library(&format!("restore-put-back-{count}"));
        let item_ids = lib.ids[..count].to_vec();
        trash::trash_items(&lib.conn, &item_ids, &journal::new_batch()).unwrap();
        let (binned, _) = files::binned(&lib.conn, lib.ids[0]).unwrap().unwrap();
        std::fs::rename(binned, lib.at("Cairo/nile.jpg")).unwrap();

        let went = lib.fill(&Filling::Trashed { item_ids });
        let batch = went.batch.unwrap();
        assert_eq!((batch.files, batch.folders), (count as u32, 1));
        assert!(went.refused.is_empty(), "{:?}", went.refused);
        settles_to(&lib.at("Khan"), &NAMES[..count]);
        settles_to(&lib.at("Cairo"), &NAMES[count..]);
        assert_eq!(lib.in_folder(went.folder_id.unwrap()), count);

        assert_eq!(lib.undo().files_back, count as u32);
        assert!(!lib.at("Khan").exists());
        settles_to(&lib.at("Cairo"), &NAMES[count..]);
        assert_eq!(lib.redo().files_back, count as u32);
        settles_to(&lib.at("Khan"), &NAMES[..count]);
    }
}

#[test]
fn what_can_follow_goes_and_what_cannot_stays_with_why() {
    let lib = library("in-part");
    crate::fs::remove_once_let_go(&lib.at("Cairo/nile.jpg"));
    let went = lib.fill(&lib.cairo_files());
    let batch = went.batch.unwrap();
    assert_eq!((batch.files, batch.folders), (2, 1));
    assert_eq!(went.refused.len(), 1);
    assert_eq!(
        (went.refused[0].id, &went.refused[0].reason),
        (
            lib.ids[0],
            &Reason::NotOnDisk {
                name: "nile.jpg".into()
            }
        )
    );
    settles_to(&lib.at("Khan"), &NAMES[1..]);

    assert_eq!(lib.undo().files_back, 2);
    assert!(!lib.at("Khan").exists());
}

#[test]
fn a_folder_nothing_can_follow_is_taken_away_and_leaves_the_redo_as_it_was() {
    let lib = library("none");
    let tagged = lib.something_to_redo();
    for name in NAMES {
        crate::fs::remove_once_let_go(&lib.at("Cairo").join(name));
    }
    let went = lib.fill(&lib.cairo_files());
    assert_eq!((went.folder_id, went.batch), (None, None));
    assert_eq!(went.refused.len(), 3);
    assert!(!lib.at("Khan").exists());
    assert_eq!(rows::child_id(&lib.conn, lib.trips, "Khan").unwrap(), None);
    assert!(
        journal::batch(&lib.conn, &went.batch_id)
            .unwrap()
            .is_empty()
    );
    assert!(redo::can_redo(&lib.conn, &tagged).unwrap());
}

#[test]
fn a_folder_nothing_followed_stays_once_something_else_is_in_it() {
    let lib = library("none-but-theirs");
    let tagged = lib.something_to_redo();
    for name in NAMES {
        crate::fs::remove_once_let_go(&lib.at("Cairo").join(name));
    }
    crate::fs::just_before_taking_away(|dir| {
        std::fs::write(dir.join("theirs.txt"), "theirs").unwrap();
    });
    let went = lib.fill(&lib.cairo_files());
    crate::fs::just_before_taking_away(|_| {});

    assert!(lib.at("Khan/theirs.txt").is_file(), "never deleted");
    assert!(rows::is_live(&lib.conn, went.folder_id.unwrap()).unwrap());
    let alone = Act::CreateFolder {
        name: "Khan".into(),
        parent: "Trips".into(),
    };
    assert_eq!(went.batch.unwrap().act, alone);
    assert!(!redo::can_redo(&lib.conn, &tagged).unwrap(), "a new act");
}

#[test]
fn a_folder_that_appears_as_the_act_runs_is_neither_taken_over_nor_replaced() {
    let lib = library("appears");
    just_before_the_next(|at| {
        std::fs::create_dir(at).unwrap();
        std::fs::write(at.join("theirs.jpg"), "theirs").unwrap();
    });
    let taken = Reason::NameTaken {
        place: "Trips".into(),
        name: "Khan".into(),
        folder: true,
    };
    assert_eq!(lib.refusal(lib.trips, "Khan"), taken);
    settles_to(&lib.at("Khan"), &["theirs.jpg"]);
    assert_eq!(rows::child_id(&lib.conn, lib.trips, "Khan").unwrap(), None);
    assert_eq!(lib.refusal(lib.trips, "KHAN"), {
        let mut again = taken;
        if let Reason::NameTaken { name, .. } = &mut again {
            *name = "KHAN".into();
        }
        again
    });
}

#[test]
fn a_name_a_file_or_a_folder_in_another_case_has_is_refused() {
    let lib = library("taken");
    std::fs::write(lib.at("Khan"), "a file with no extension").unwrap();
    let taken = |name: &str, folder: bool| Reason::NameTaken {
        place: "Trips".into(),
        name: name.into(),
        folder,
    };
    assert_eq!(lib.refusal(lib.trips, "cairo"), taken("cairo", true));
    assert_eq!(lib.refusal(lib.trips, "Khan"), taken("Khan", false));
    assert!(lib.at("Khan").is_file());
}

#[test]
fn a_name_windows_would_not_take_is_refused_and_nothing_is_made() {
    let lib = library("names");
    for name in ["CON", "nul.txt", "Com1", "LPT9.old.jpg"] {
        let reserved = Reason::ReservedName { name: name.into() };
        assert_eq!(lib.refusal(lib.trips, name), reserved);
    }
    let colon = Reason::ForbiddenCharacter {
        character: ":".into(),
    };
    assert_eq!(lib.refusal(lib.trips, "Khan: 2019"), colon);
    let long = "k".repeat(256);
    assert_eq!(lib.refusal(lib.trips, &long), Reason::NameTooLong);
    settles_to(&lib.at(""), &["Cairo", "Lisbon"]);
}

#[test]
fn a_full_stop_or_a_space_at_the_end_of_a_name_is_dropped() {
    let lib = library("trailing");
    let went = lib
        .try_fill(lib.trips, " Khan. . ", &lib.cairo_files())
        .unwrap();
    assert_eq!(went.batch.unwrap().act, from_cairo());
    settles_to(&lib.at("Khan"), &NAMES);
}

#[test]
fn a_folder_whose_path_is_past_the_old_limit_is_made_filled_and_taken_back() {
    let lib = library("deep");
    let mut parent = lib.trips;
    let mut at = lib.at("");
    for _ in 0..3 {
        let title = "k".repeat(120);
        parent = folders::create(&lib.conn, parent, &title, &journal::new_batch()).unwrap();
        at = at.join(title);
    }
    let went = lib.try_fill(parent, "Khan", &lib.cairo_files()).unwrap();
    assert!(went.refused.is_empty(), "{:?}", went.refused);
    settles_to(&at.join("Khan"), &NAMES);
    let back = lib.undo();
    assert!(back.stayed.is_empty(), "{:?}", back.stayed);
    settles_to(&at, &[]);
}

#[test]
fn a_folder_is_never_moved_into_a_new_one_inside_itself() {
    let lib = library("inside");
    let trips = Filling::Folder {
        folder_id: lib.trips,
    };
    for parent in [lib.trips, lib.cairo] {
        assert!(lib.try_fill(parent, "Khan", &trips).is_err());
    }
    let top = rows::source_root_folder(&lib.conn, 1).unwrap();
    let source = Filling::Folder { folder_id: top };
    assert!(lib.try_fill(lib.trips, "Khan", &source).is_err());
    settles_to(&lib.at(""), &["Cairo", "Lisbon"]);
    assert_eq!(journal::latest_batch(&lib.conn).unwrap(), None);
}

#[test]
fn a_parent_gone_from_the_disk_or_away_with_its_drive_refuses_the_folder() {
    let lib = library("no-parent");
    std::fs::remove_dir_all(lib.at("Lisbon")).unwrap();
    let gone = Reason::FolderGone {
        name: "Lisbon".into(),
    };
    assert_eq!(lib.refusal(lib.lisbon, "Khan"), gone);
    std::fs::rename(lib.dir.join("library"), lib.dir.join("unplugged")).unwrap();
    let away = Reason::Offline {
        source: "Library".into(),
    };
    assert_eq!(lib.refusal(lib.trips, "Khan"), away);
    assert!(!lib.dir.join("library").exists());
}

#[test]
fn undo_leaves_a_folder_something_else_was_put_in_and_says_what() {
    let lib = library("theirs");
    let made = lib.fill(&lib.cairo_files()).folder_id.unwrap();
    std::fs::write(lib.at("Khan/theirs.jpg"), "theirs").unwrap();

    let back = lib.undo();
    assert_eq!((back.files_back, back.folders_back), (3, 0));
    settles_to(&lib.at("Cairo"), &NAMES);
    assert_eq!(back.stayed.len(), 1);
    assert_eq!(
        (back.stayed[0].id, &back.stayed[0].reason),
        (
            made,
            &Reason::Holds {
                name: "theirs.jpg".into(),
                more: 0
            }
        )
    );
    settles_to(&lib.at("Khan"), &["theirs.jpg"]);

    walk::reconcile(&lib.conn).unwrap();
    assert_eq!(lib.undo().stayed.len(), 1, "nor once the index has it");
    let again = lib.redo();
    assert_eq!((again.files_back, again.stayed.len()), (3, 0));
    assert_eq!(again.batch.act, moved_to_khan(), "it is not made again");
    let beside_theirs = [NAMES[0], NAMES[1], NAMES[2], "theirs.jpg"];
    settles_to(&lib.at("Khan"), &beside_theirs);
}

#[test]
fn undo_leaves_the_folder_with_a_file_that_cannot_go_back_and_a_retry_takes_both() {
    let lib = library("undo-in-part");
    lib.fill(&lib.cairo_files());
    std::fs::write(lib.at("Cairo/nile.jpg"), "another").unwrap();

    let back = lib.undo();
    assert_eq!((back.files_back, back.folders_back), (2, 0));
    assert_eq!(back.stayed.len(), 2, "{:?}", back.stayed);
    settles_to(&lib.at("Khan"), &["nile.jpg"]);

    crate::fs::remove_once_let_go(&lib.at("Cairo/nile.jpg"));
    let again = lib.undo();
    assert_eq!((again.files_back, again.folders_back), (1, 1));
    settles_to(&lib.at("Cairo"), &NAMES);
    assert!(!lib.at("Khan").exists());
}

#[test]
fn a_redo_whose_name_is_taken_says_so_and_moves_nothing() {
    let lib = library("redo-taken");
    let batch = lib.fill(&lib.cairo_files()).batch.unwrap();
    lib.undo();
    std::fs::create_dir(lib.at("Khan")).unwrap();

    let refused = lib.redo();
    assert_eq!((refused.files_back, refused.folders_back), (0, 0));
    assert_eq!(refused.stayed.len(), 1, "said once: {:?}", refused.stayed);
    let taken = Reason::NameTaken {
        place: "Trips".into(),
        name: "Khan".into(),
        folder: true,
    };
    assert_eq!(refused.stayed[0].reason, taken);
    settles_to(&lib.at("Cairo"), &NAMES);
    settles_to(&lib.at("Khan"), &[]);

    crate::fs::take_away(&lib.at("Khan")).unwrap();
    assert!(redo::can_redo(&lib.conn, &batch.batch_id).unwrap());
    assert_eq!(lib.redo().files_back, 3);
    settles_to(&lib.at("Khan"), &NAMES);
}

#[test]
fn a_redo_nothing_can_follow_takes_the_folder_away_again_and_can_be_tried_again() {
    let lib = library("redo-none");
    lib.fill(&lib.cairo_files());
    lib.undo();
    std::fs::rename(lib.at("Cairo"), lib.at("Elsewhere")).unwrap();

    for _ in 0..2 {
        let refused = lib.redo();
        assert_eq!((refused.files_back, refused.folders_back), (0, 0));
        assert_eq!(refused.stayed.len(), 3, "{:?}", refused.stayed);
        assert!(!lib.at("Khan").exists());
        assert_eq!(journal::latest_batch(&lib.conn).unwrap(), None);
    }

    std::fs::rename(lib.at("Elsewhere"), lib.at("Cairo")).unwrap();
    let again = lib.redo();
    assert_eq!((again.files_back, again.folders_back), (3, 1));
    settles_to(&lib.at("Khan"), &NAMES);
}

#[test]
fn a_redo_done_in_part_is_finished_by_a_retry_and_undone_as_one_act() {
    let lib = library("redo-in-part");
    lib.fill(&lib.cairo_files());
    lib.undo();
    std::fs::rename(lib.at("Cairo/nile.jpg"), lib.dir.join("nile.jpg")).unwrap();
    let first = lib.redo();
    assert_eq!((first.files_back, first.stayed.len()), (2, 1));
    std::fs::rename(lib.dir.join("nile.jpg"), lib.at("Cairo/nile.jpg")).unwrap();
    let rest = lib.redo();
    assert_eq!((rest.files_back, rest.folders_back), (1, 0));
    settles_to(&lib.at("Khan"), &NAMES);

    let back = lib.undo();
    assert_eq!((back.batch.act, back.files_back), (from_cairo(), 3));
    assert!(!lib.at("Khan").exists());
}

/// Ends the act as it is about to write its `nth` name on the disk, as a crash would, and opens
/// the library again as the next launch does.
fn killed_at(name: &str, nth: usize) -> Lib {
    let lib = library(name);
    let filling = lib.cairo_files();
    killed_filling(lib, &filling, nth)
}

fn killed_filling(mut lib: Lib, filling: &Filling, nth: usize) -> Lib {
    fn arm(left: usize) {
        just_before_the_next(move |_| match left {
            1 => panic!("the app is gone"),
            _ => arm(left - 1),
        });
    }
    arm(nth);
    let act = std::panic::AssertUnwindSafe(|| lib.fill(filling));
    assert!(std::panic::catch_unwind(act).is_err());
    lib.conn = db::open(&lib.dir.join("library.db")).unwrap();
    walk::reconcile(&lib.conn).unwrap();
    lib
}

#[test]
fn a_crash_after_the_folder_is_made_leaves_it_empty_with_an_undo_of_its_own() {
    let lib = killed_at("killed-before", 2);
    settles_to(&lib.at("Khan"), &[]);
    settles_to(&lib.at("Cairo"), &NAMES);
    assert_eq!(lib.in_folder(lib.cairo), 3);
    let back = lib.undo();
    let alone = Act::CreateFolder {
        name: "Khan".into(),
        parent: "Trips".into(),
    };
    assert_eq!((back.batch.act, back.folders_back), (alone, 1));
    assert!(!lib.at("Khan").exists());
}

#[test]
fn a_crash_partway_through_the_files_leaves_an_undo_of_what_went() {
    let lib = killed_at("killed-partway", 3);
    settles_to(&lib.at("Khan"), &NAMES[..1]);
    settles_to(&lib.at("Cairo"), &NAMES[1..]);
    let back = lib.undo();
    assert!(matches!(back.batch.act, Act::FillFolder { .. }));
    assert_eq!((back.files_back, back.folders_back), (1, 1));
    settles_to(&lib.at("Cairo"), &NAMES);
    assert!(!lib.at("Khan").exists());
}

#[test]
fn a_crash_between_a_files_move_and_its_row_leaves_it_in_the_folder_which_an_undo_keeps() {
    let lib = killed_at("killed-unrecorded", 3);
    std::fs::rename(lib.at("Cairo/pyramid.jpg"), lib.at("Khan/pyramid.jpg")).unwrap();
    walk::reconcile(&lib.conn).unwrap();

    let back = lib.undo();
    assert_eq!((back.files_back, back.folders_back), (1, 0));
    let holds = Reason::Holds {
        name: "pyramid.jpg".into(),
        more: 0,
    };
    assert_eq!(back.stayed[0].reason, holds);
    settles_to(&lib.at("Khan"), &["pyramid.jpg"]);
    settles_to(&lib.at("Cairo"), &["nile.jpg", "sphinx.jpg"]);
}

#[test]
fn an_undo_clears_what_a_crash_left_of_a_copy_from_another_drive_and_takes_the_folder() {
    let lib = library("killed-folder-copy");
    let filling = Filling::Folder {
        folder_id: lib.lisbon,
    };
    let lib = killed_filling(lib, &filling, 2);
    let part = lib.at("Khan/.Lisbon.filmstrip-part");
    std::fs::create_dir(&part).unwrap();
    std::fs::write(part.join("tram.jpg"), "tr").unwrap();
    assert_eq!(lib.undo().folders_back, 1);
    assert!(!lib.at("Khan").exists());
    settles_to(&lib.at("Lisbon"), &["tram.jpg"]);

    let lib = library("killed-restore-copy");
    trash::trash_items(&lib.conn, &lib.ids, &journal::new_batch()).unwrap();
    let filling = Filling::Trashed {
        item_ids: lib.ids.clone(),
    };
    let lib = killed_filling(lib, &filling, 3);
    std::fs::write(lib.at("Khan/.pyramid.jpg.filmstrip-part"), "py").unwrap();
    let back = lib.undo();
    assert_eq!((back.files_back, back.folders_back), (1, 1));
    assert!(!lib.at("Khan").exists());
    let trashed = |id: &i64| files::is_trashed(&lib.conn, *id).unwrap();
    assert!(lib.ids.iter().all(trashed));
}

#[test]
fn an_undo_leaves_a_part_that_is_not_its_own_and_says_so() {
    let lib = library("killed-part-theirs");
    let filling = Filling::Folder {
        folder_id: lib.lisbon,
    };
    let lib = killed_filling(lib, &filling, 2);
    let theirs = lib.at("Khan/.Cairo.filmstrip-part");
    std::fs::create_dir(&theirs).unwrap();
    std::fs::write(theirs.join("nile.jpg"), "theirs").unwrap();
    let back = lib.undo();
    assert_eq!(back.folders_back, 0);
    let holds = Reason::Holds {
        name: ".Cairo.filmstrip-part".into(),
        more: 0,
    };
    assert_eq!(back.stayed[0].reason, holds);
    assert!(theirs.join("nile.jpg").is_file());
}

#[test]
fn a_crash_before_the_folder_is_made_leaves_everything_as_it_was() {
    let lib = killed_at("killed-first", 1);
    settles_to(&lib.at(""), &["Cairo", "Lisbon"]);
    assert_eq!(undo::undo_last(&lib.conn).unwrap(), None);
}

#[test]
fn files_whose_source_goes_away_partway_stay_and_what_went_is_one_undo() {
    let lib = library("away-partway");
    std::fs::create_dir_all(lib.dir.join("phone")).unwrap();
    for name in NAMES {
        std::fs::write(lib.dir.join("phone").join(name), name).unwrap();
    }
    sources::add(
        &lib.conn,
        &lib.dir.join("phone"),
        "Phone",
        SourceKind::Library,
    )
    .unwrap();
    walk::reconcile(&lib.conn).unwrap();
    let phone = rows::source_root_folder(&lib.conn, 2).unwrap();
    let item_ids: Vec<i64> = files::in_folder(&lib.conn, phone)
        .unwrap()
        .iter()
        .map(|item| item.id)
        .collect();
    let (from, to) = (lib.dir.join("phone"), lib.dir.join("unplugged"));
    just_before_the_next(move |_| {
        just_before_the_next(move |_| {
            just_before_the_next(move |_| std::fs::rename(from, to).unwrap());
        });
    });

    let went = lib.fill(&Filling::Files { item_ids });
    assert_eq!(went.batch.unwrap().files, 1);
    let away = Reason::Offline {
        source: "Phone".into(),
    };
    assert_eq!(went.refused.len(), 2);
    assert!(
        went.refused.iter().all(|one| one.reason == away
            && matches!(one.at, Whereabouts::Folder { folder_id, .. } if folder_id == phone)),
        "{:?}",
        went.refused
    );

    std::fs::rename(lib.dir.join("unplugged"), lib.dir.join("phone")).unwrap();
    assert_eq!(lib.undo().files_back, 1);
    settles_to(&lib.dir.join("phone"), &NAMES);
    assert!(!lib.at("Khan").exists());
}

#[test]
fn restored_files_a_drive_with_no_bin_keeps_keep_the_folder_and_say_why() {
    let lib = library("no-bin");
    trash::trash_items(&lib.conn, &lib.ids, &journal::new_batch()).unwrap();
    lib.fill(&Filling::Trashed {
        item_ids: lib.ids.clone(),
    });
    let mut fake = Fake::new(Stand::Recycles(lib.dir.join("bin")));
    fake.binless = vec![(lib.at(""), "USB Drive (E:)".into())];
    stand_in_as(fake);

    let back = lib.undo();
    assert_eq!((back.files_back, back.folders_back), (0, 0));
    let no_bin = Reason::NoBin {
        drive: "USB Drive (E:)".into(),
    };
    assert_eq!(back.stayed.len(), 4);
    assert!(back.stayed.iter().all(|one| one.reason == no_bin));
    settles_to(&lib.at("Khan"), &NAMES);
}

#[test]
fn a_destination_key_waits_out_an_undo_of_the_folder_it_was_given() {
    let lib = library("key");
    let made = folders::create(&lib.conn, lib.trips, "Khan", &journal::new_batch()).unwrap();
    keys::set(&lib.conn, "3", made).unwrap();
    let gone = || keys::list(&lib.conn).unwrap()[0].gone;
    assert!(!gone());

    let back = lib.undo();
    assert_eq!(back.folders_back, 1);
    assert!(gone(), "kept, as a deleted folder's is");
    lib.redo();
    assert!(!gone(), "the same folder is back");
    assert!(lib.at("Khan").is_dir());
}
