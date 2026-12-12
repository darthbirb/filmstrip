use super::*;
use crate::db;
use crate::db::journal;
use crate::db::sources::SourceKind;

fn scratch(name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target/test-walk")
        .join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn write(path: &Path, contents: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, contents).unwrap();
}

fn library(name: &str) -> (Connection, PathBuf) {
    let root = scratch(name);
    let mut conn = Connection::open_in_memory().unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &root, "Library", SourceKind::Library).unwrap();
    (conn, root)
}

fn live_items(conn: &Connection) -> Vec<(String, i64)> {
    let mut stmt = conn
        .prepare(
            "SELECT disk_name, folder_id FROM item WHERE deleted_at IS NULL
              ORDER BY disk_name",
        )
        .unwrap();
    stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
}

#[test]
fn a_tree_becomes_folders_and_items() {
    let (conn, root) = library("tree");
    write(&root.join("at-the-root.jpg"), "a");
    write(&root.join("Trips/Cairo/pyramid.jpg"), "b");

    let report = reconcile(&conn).unwrap();
    assert_eq!(report.indexed, 2);

    let root_folder = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folders::child_id(&conn, root_folder, "Trips")
        .unwrap()
        .unwrap();
    let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
    assert_eq!(
        live_items(&conn),
        [
            ("at-the-root.jpg".to_string(), root_folder),
            ("pyramid.jpg".to_string(), cairo)
        ]
    );
}

#[test]
fn a_source_removed_while_the_pass_runs_does_not_stop_the_others() {
    let (conn, root) = library("removed-mid-pass");
    write(&root.join("kept.jpg"), "a");
    let going = scratch("removed-mid-pass-going");
    write(&going.join("gone.jpg"), "b");
    let doomed = sources::add(&conn, &going, "Going", SourceKind::Library).unwrap();
    // The pass listed both, and one was removed before it reached the other.
    let listed = sources::list(&conn).unwrap();
    sources::remove(&conn, doomed.id).unwrap();

    let report = reconcile_list(&conn, listed, &|| false, &|_| {}, &read_directory)
        .unwrap()
        .unwrap();
    assert_eq!(report.indexed, 1);
    assert_eq!(
        live_items(&conn).len(),
        1,
        "the source still there was walked"
    );
}

#[test]
fn a_source_removed_after_its_walk_does_not_stop_the_others_retiring() {
    let (conn, root) = library("removed-after-walk");
    write(&root.join("kept.jpg"), "a");
    let second = scratch("removed-after-walk-second");
    write(&second.join("Gone/gone.jpg"), "b");
    let second = sources::add(&conn, &second, "Second", SourceKind::Library).unwrap();
    reconcile(&conn).unwrap();
    let second_top = folders::source_root_folder(&conn, second.id).unwrap();
    let gone = folder_under(&conn, second_top, "Gone");
    std::fs::remove_dir_all(Path::new(&second.root).join("Gone")).unwrap();

    let reading = |source_id: i64| {
        if source_id == second.id {
            sources::remove(&conn, 1).unwrap();
        }
    };
    let report = reconcile_list(
        &conn,
        sources::list(&conn).unwrap(),
        &|| false,
        &reading,
        &read_directory,
    )
    .unwrap()
    .unwrap();

    assert!(sources::get(&conn, 1).unwrap().is_none());
    assert_eq!(report.folders_retired, 1);
    assert!(!folders::is_live(&conn, gone).unwrap());
}

#[test]
fn a_walk_asked_to_halt_stops_before_the_next_source_and_retires_nothing() {
    let (conn, root) = library("halted");
    write(&root.join("first.jpg"), "a");
    let second = scratch("halted-second");
    write(&second.join("second.jpg"), "b");
    sources::add(&conn, &second, "Second", SourceKind::Library).unwrap();
    let asked = std::cell::Cell::new(0);
    let halt = || {
        asked.set(asked.get() + 1);
        asked.get() > 2
    };

    assert_eq!(reconcile_until(&conn, &halt, &|_| {}).unwrap(), None);
    assert_eq!(
        live_items(&conn),
        [(
            "first.jpg".to_string(),
            folders::source_root_folder(&conn, 1).unwrap()
        )]
    );
    assert!(
        reconcile_until(&conn, &|| false, &|_| {})
            .unwrap()
            .is_some()
    );
    assert_eq!(live_items(&conn).len(), 2);
}

#[test]
fn each_source_is_told_as_its_walk_begins_and_one_away_is_not() {
    let (conn, root) = library("told");
    write(&root.join("first.jpg"), "a");
    let away = scratch("told-away");
    let away = sources::add(&conn, &away, "Away", SourceKind::Library).unwrap();
    std::fs::remove_dir_all(&away.root).unwrap();
    let third = scratch("told-third");
    write(&third.join("third.jpg"), "c");
    let third = sources::add(&conn, &third, "Third", SourceKind::Library).unwrap();
    let told = std::cell::RefCell::new(Vec::new());

    reconcile_until(&conn, &|| false, &|id| told.borrow_mut().push(id)).unwrap();
    assert_eq!(*told.borrow(), [1, third.id]);
}

#[test]
fn reading_a_folder_again_tells_its_source() {
    let (conn, root) = library("told-folder");
    write(&root.join("Trips/a.jpg"), "a");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");
    let told = std::cell::Cell::new(None);

    reconcile_folder(&conn, trips, &|id| told.set(Some(id))).unwrap();
    assert_eq!(told.get(), Some(1));
}

#[test]
fn a_walk_asked_to_halt_stops_before_the_next_directory_and_retires_nothing_unread() {
    let (conn, root) = library("halted-directory");
    write(&root.join("A/a.jpg"), "a");
    write(&root.join("B/b.jpg"), "b");
    reconcile(&conn).unwrap();
    write(&root.join("A/a2.jpg"), "a2");
    write(&root.join("B/b2.jpg"), "b2");
    std::fs::remove_file(root.join("B/b.jpg")).unwrap();
    // Asked before the source, its own directory, A, then B.
    let asked = std::cell::Cell::new(0);
    let halt = || {
        asked.set(asked.get() + 1);
        asked.get() > 3
    };

    assert_eq!(reconcile_until(&conn, &halt, &|_| {}).unwrap(), None);
    let names: Vec<String> = live_items(&conn).into_iter().map(|(n, _)| n).collect();
    assert_eq!(
        names,
        ["a.jpg", "a2.jpg", "b.jpg"],
        "A was read and B was not, so nothing in B is judged"
    );
}

#[test]
fn walking_again_changes_nothing() {
    let (conn, root) = library("idempotent");
    write(&root.join("Trips/a.jpg"), "a");
    reconcile(&conn).unwrap();

    let report = reconcile(&conn).unwrap();
    assert_eq!(
        report,
        WalkReport {
            unchanged: 1,
            ..WalkReport::default()
        }
    );
    assert_eq!(live_items(&conn).len(), 1);
}

#[test]
fn a_changed_file_is_refreshed_and_keeps_its_identity() {
    let (conn, root) = library("changed");
    let file = root.join("a.jpg");
    write(&file, "a");
    reconcile(&conn).unwrap();
    let before: (i64, String) = conn
        .query_row("SELECT id, uuid FROM item", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .unwrap();

    write(&file, "much longer contents");
    filetime_bump(&file);
    let report = reconcile(&conn).unwrap();

    assert_eq!(report.indexed, 1);
    let after: (i64, String, i64) = conn
        .query_row("SELECT id, uuid, size_bytes FROM item", [], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .unwrap();
    assert_eq!(
        (after.0, after.1),
        before,
        "the same row and the same identity"
    );
    assert_eq!(after.2, 20);
}

#[test]
fn what_is_gone_from_disk_is_retired() {
    let (conn, root) = library("retired");
    write(&root.join("stays.jpg"), "a");
    write(&root.join("Old/goes.jpg"), "b");
    reconcile(&conn).unwrap();

    std::fs::remove_dir_all(root.join("Old")).unwrap();
    let report = reconcile(&conn).unwrap();

    assert_eq!(report.items_retired, 1);
    assert_eq!(report.folders_retired, 1);
    assert_eq!(live_items(&conn).len(), 1, "only the file still on disk");
}

#[test]
fn a_case_only_rename_of_a_non_ascii_folder_keeps_its_row_and_its_files_tags() {
    let (conn, root) = library("case-only");
    write(&root.join("Ägypten/nile.jpg"), "a");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let egypt = folders::child_id(&conn, top, "Ägypten").unwrap().unwrap();
    let nile: i64 = conn
        .query_row("SELECT id FROM item", [], |r| r.get(0))
        .unwrap();
    db::tags::add_item_tag(&conn, nile, "river").unwrap();

    std::fs::rename(root.join("Ägypten"), root.join("ägypten")).unwrap();
    let report = reconcile(&conn).unwrap();

    assert_eq!((report.folders_retired, report.items_retired), (0, 0));
    assert_eq!(
        folders::child_id(&conn, top, "ägypten").unwrap(),
        Some(egypt)
    );
    assert_eq!(live_items(&conn), [("nile.jpg".to_string(), egypt)]);
    let tags: Vec<String> = db::tags::item_effective_tags(&conn, nile)
        .unwrap()
        .into_iter()
        .map(|tag| tag.value)
        .collect();
    assert!(tags.contains(&"river".to_string()), "{tags:?}");
}

#[test]
fn litter_and_hidden_directories_are_not_library_content() {
    let (conn, root) = library("litter");
    write(&root.join("Thumbs.db"), "x");
    write(&root.join("desktop.ini"), "x");
    write(&root.join(".git/config"), "x");
    write(&root.join("real.jpg"), "a");

    reconcile(&conn).unwrap();
    assert_eq!(live_items(&conn), [("real.jpg".to_string(), 1)]);
}

/// Adds `attribute` to what `path` already carries, as Explorer's Properties would.
#[cfg(windows)]
pub(crate) fn mark(path: &Path, attribute: u32) {
    use std::os::windows::fs::MetadataExt;
    use windows_sys::Win32::Storage::FileSystem::SetFileAttributesW;
    let wide = crate::fs::noclobber::verbatim(path).unwrap();
    let carried = std::fs::metadata(path).unwrap().file_attributes();
    // SAFETY: `wide` is a NUL-terminated wide string that outlives the call.
    let done = unsafe { SetFileAttributesW(wide.as_ptr(), carried | attribute) };
    assert_ne!(done, 0, "{}", std::io::Error::last_os_error());
}

#[cfg(windows)]
#[test]
fn what_windows_marks_hidden_or_system_is_not_library_content() {
    use windows_sys::Win32::Storage::FileSystem::{FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM};
    let (conn, root) = library("hidden-attribute");
    write(&root.join("real.jpg"), "a");
    write(&root.join("hidden.jpg"), "h");
    write(&root.join("system.jpg"), "s");
    write(&root.join("Private/inside.jpg"), "p");
    mark(&root.join("hidden.jpg"), FILE_ATTRIBUTE_HIDDEN);
    mark(&root.join("system.jpg"), FILE_ATTRIBUTE_SYSTEM);
    mark(&root.join("Private"), FILE_ATTRIBUTE_HIDDEN);
    // A drive's root carries both, and is still read.
    mark(&root, FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM);

    reconcile(&conn).unwrap();
    assert_eq!(names(&conn), ["real.jpg"]);
    assert_eq!(folders::child_id(&conn, 1, "Private").unwrap(), None);
}

/// Reads each directory as [`read_directory`] does, but `unreadable` fails to open, and the
/// walker says so.
fn failing_at(unreadable: PathBuf) -> impl Fn(&Path) -> Box<dyn Iterator<Item = Read>> {
    move |dir: &Path| -> Box<dyn Iterator<Item = Read>> {
        if dir == unreadable {
            Box::new(std::iter::once(Read::Unread(Some(dir.to_path_buf()))))
        } else {
            read_directory(dir)
        }
    }
}

#[test]
fn a_directory_that_cannot_be_read_keeps_everything_beneath_it() {
    let (conn, root) = library("unreadable");
    write(&root.join("Trips/a.jpg"), "a");
    write(&root.join("Trips/Cairo/b.jpg"), "b");
    write(&root.join("People/c.jpg"), "c");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");
    let cairo = folder_under(&conn, trips, "Cairo");

    // Under a directory that cannot be opened, what lies beneath reads as not there.
    std::fs::remove_dir_all(root.join("Trips/Cairo")).unwrap();
    std::fs::remove_file(root.join("People/c.jpg")).unwrap();
    let read = failing_at(root.join("Trips"));
    let report = reconcile_list(
        &conn,
        sources::list(&conn).unwrap(),
        &|| false,
        &|_| {},
        &read,
    )
    .unwrap()
    .unwrap();

    assert_eq!(names(&conn), ["a.jpg", "b.jpg"], "People was read in full");
    assert!(live(&conn, trips) && live(&conn, cairo));
    assert_eq!((report.items_retired, report.folders_retired), (1, 0));
}

#[test]
fn a_failure_the_walker_cannot_place_keeps_the_whole_source() {
    let (conn, root) = library("unplaced");
    write(&root.join("Trips/a.jpg"), "a");
    reconcile(&conn).unwrap();
    let stamped = indexed_at(&conn);

    std::fs::remove_dir_all(root.join("Trips")).unwrap();
    let read = |dir: &Path| -> Box<dyn Iterator<Item = Read>> {
        Box::new(read_directory(dir).chain([Read::Unread(None)]))
    };
    let report = reconcile_list(
        &conn,
        sources::list(&conn).unwrap(),
        &|| false,
        &|_| {},
        &read,
    )
    .unwrap()
    .unwrap();

    assert_eq!(names(&conn), ["a.jpg"]);
    assert_eq!((report.items_retired, report.folders_retired), (0, 0));
    assert_eq!(indexed_at(&conn), stamped, "it was not read in full");
}

/// The pass asks `halt` before each source and before each turn of the disk.
#[test]
fn a_drive_lost_mid_walk_changes_nothing() {
    let (conn, root) = library("lost-mid-walk");
    write(&root.join("Trips/a.jpg"), "a");
    write(&root.join("Trips/Cairo/b.jpg"), "b");
    reconcile(&conn).unwrap();
    let before = live_items(&conn);
    let stamped = indexed_at(&conn);
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");
    let cairo = folder_under(&conn, trips, "Cairo");

    let asked = std::cell::Cell::new(0);
    let halt = || {
        asked.set(asked.get() + 1);
        if asked.get() == 2 {
            std::fs::remove_dir_all(&root).unwrap();
        }
        false
    };
    let report = reconcile_until(&conn, &halt, &|_| {}).unwrap().unwrap();

    assert_eq!(live_items(&conn), before);
    assert!(live(&conn, trips) && live(&conn, cairo));
    assert_eq!((report.items_retired, report.folders_retired), (0, 0));
    assert_eq!(indexed_at(&conn), stamped);
}

#[test]
fn a_file_found_but_not_read_keeps_its_row_until_a_walk_reads_its_absence() {
    let (conn, root) = library("found-not-read");
    write(&root.join("Trips/a.jpg"), "a");
    write(&root.join("Trips/b.jpg"), "b");
    reconcile(&conn).unwrap();

    let trips = root.join("Trips");
    let read = |dir: &Path| -> Box<dyn Iterator<Item = Read>> {
        let listed: Vec<Read> = read_directory(dir).collect();
        if dir == trips {
            std::fs::remove_file(trips.join("a.jpg")).unwrap();
        }
        Box::new(listed.into_iter())
    };
    let listed = sources::list(&conn).unwrap();
    reconcile_list(&conn, listed, &|| false, &|_| {}, &read)
        .unwrap()
        .unwrap();
    assert_eq!(names(&conn), ["a.jpg", "b.jpg"]);

    reconcile(&conn).unwrap();
    assert_eq!(names(&conn), ["b.jpg"]);
}

#[test]
fn a_drive_lost_after_its_walk_keeps_its_folders() {
    let (conn, root) = library("lost-after-walk");
    write(&root.join("Trips/a.jpg"), "a");
    let second = scratch("lost-after-walk-second");
    write(&second.join("b.jpg"), "b");
    sources::add(&conn, &second, "Second", SourceKind::Library).unwrap();
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");

    // Asked before the first source, its own directory, Trips, then the second source.
    let asked = std::cell::Cell::new(0);
    let halt = || {
        asked.set(asked.get() + 1);
        if asked.get() == 4 {
            std::fs::remove_dir_all(&root).unwrap();
        }
        false
    };
    let report = reconcile_until(&conn, &halt, &|_| {}).unwrap().unwrap();

    assert!(live(&conn, trips));
    assert_eq!(names(&conn), ["a.jpg", "b.jpg"]);
    assert_eq!((report.items_retired, report.folders_retired), (0, 0));
}

#[test]
fn a_drives_recycle_bin_is_not_library_content_and_a_folder_named_so_elsewhere_is() {
    assert!(is_recycle_bin(Path::new(r"D:\$Recycle.Bin")));
    assert!(is_recycle_bin(Path::new(r"\\?\D:\$RECYCLE.BIN")));
    assert!(!is_recycle_bin(Path::new(r"D:\Photos\$Recycle.Bin")));
    assert!(!is_recycle_bin(Path::new(r"D:\Photos")));
}

/// An unplugged drive is not a mass deletion.
#[test]
fn an_unreachable_source_keeps_everything_it_had() {
    let (conn, root) = library("unreachable");
    write(&root.join("Trips/a.jpg"), "a");
    reconcile(&conn).unwrap();
    let before = live_items(&conn).len();
    let stamped = indexed_at(&conn);

    std::fs::remove_dir_all(&root).unwrap();
    let report = reconcile(&conn).unwrap();

    assert_eq!(
        report,
        WalkReport::default(),
        "nothing was walked, so nothing is judged"
    );
    assert_eq!(live_items(&conn).len(), before, "its items are still there");
    assert_eq!(
        indexed_at(&conn),
        stamped,
        "it was last indexed when it was read"
    );
}

#[test]
fn the_folders_of_a_source_not_walked_are_not_looked_at() {
    let (conn, root) = library("not-walked");
    write(&root.join("a.jpg"), "a");
    let away = scratch("not-walked-away");
    write(&away.join("Trips/Cairo/b.jpg"), "b");
    let away = sources::add(&conn, &away, "Away", SourceKind::Library).unwrap();
    reconcile(&conn).unwrap();
    let away_top = folders::source_root_folder(&conn, away.id).unwrap();
    let held = folders::descendants(&conn, away_top).unwrap();
    assert_eq!(held.len(), 2);
    std::fs::remove_dir_all(&away.root).unwrap();

    let turns = std::rc::Rc::new(std::cell::Cell::new(0));
    let counted = std::rc::Rc::clone(&turns);
    crate::fs::just_after_queueing(move || counted.set(counted.get() + 1));
    let report = reconcile(&conn).unwrap();

    assert_eq!(report.folders_retired, 0);
    assert_eq!(
        turns.get(),
        2,
        "the library's directory and its sweep, and no turn for Away's folders"
    );
    assert!(held.iter().all(|id| folders::is_live(&conn, *id).unwrap()));
}

#[test]
fn a_walk_stamps_the_source_it_read() {
    let (conn, root) = library("stamped");
    write(&root.join("a.jpg"), "a");
    assert_eq!(indexed_at(&conn), None, "never read yet");

    reconcile(&conn).unwrap();
    assert!(indexed_at(&conn).is_some());
}

fn indexed_at(conn: &Connection) -> Option<i64> {
    sources::list(conn).unwrap()[0].indexed_at
}

#[test]
fn a_sorting_source_is_walked_like_any_other() {
    let (conn, library_root) = library("two-sources");
    let incoming = scratch("two-sources-incoming");
    sources::add(&conn, &incoming, "Incoming", SourceKind::Sorting).unwrap();
    write(&library_root.join("kept.jpg"), "a");
    write(&incoming.join("waiting.jpg"), "b");

    reconcile(&conn).unwrap();

    let by_source: Vec<(String, i64)> = {
        let mut stmt = conn
            .prepare("SELECT disk_name, source_id FROM item ORDER BY disk_name")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    };
    assert_eq!(
        by_source,
        [("kept.jpg".to_string(), 1), ("waiting.jpg".to_string(), 2)]
    );
}

fn names(conn: &Connection) -> Vec<String> {
    live_items(conn).into_iter().map(|(name, _)| name).collect()
}

fn folder_under(conn: &Connection, parent: i64, title: &str) -> i64 {
    folders::child_id(conn, parent, title).unwrap().unwrap()
}

fn live(conn: &Connection, folder_id: i64) -> bool {
    folders::is_live(conn, folder_id).unwrap()
}

#[test]
fn reading_a_folder_again_judges_only_its_own_subtree() {
    let (conn, root) = library("again-subtree");
    write(&root.join("Trips/a.jpg"), "a");
    write(&root.join("Trips/Cairo/b.jpg"), "b");
    write(&root.join("People/c.jpg"), "c");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");

    write(&root.join("Trips/new.jpg"), "n");
    write(&root.join("Trips/Cairo/deeper.jpg"), "d");
    write(&root.join("People/elsewhere.jpg"), "e");
    std::fs::remove_file(root.join("Trips/a.jpg")).unwrap();
    std::fs::remove_file(root.join("People/c.jpg")).unwrap();
    let report = reconcile_folder(&conn, trips, &|_| {}).unwrap();

    // Outside Trips nothing is judged: c.jpg stays, elsewhere.jpg waits for a whole walk.
    assert_eq!(names(&conn), ["b.jpg", "c.jpg", "deeper.jpg", "new.jpg"]);
    assert_eq!((report.indexed, report.items_retired), (2, 1));
}

#[test]
fn a_folder_gone_from_under_the_one_read_again_retires_and_nothing_outside_it_does() {
    let (conn, root) = library("again-folders");
    write(&root.join("Trips/Cairo/b.jpg"), "b");
    write(&root.join("People/c.jpg"), "c");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");
    let cairo = folder_under(&conn, trips, "Cairo");
    let people = folder_under(&conn, top, "People");

    std::fs::remove_dir_all(root.join("Trips/Cairo")).unwrap();
    std::fs::remove_dir_all(root.join("People")).unwrap();
    reconcile_folder(&conn, trips, &|_| {}).unwrap();

    assert!(!live(&conn, cairo));
    assert!(live(&conn, trips) && live(&conn, people));
    assert_eq!(names(&conn), ["c.jpg"]);
}

#[test]
fn a_folder_read_again_after_its_own_directory_went_retires_with_what_was_in_it() {
    let (conn, root) = library("again-gone");
    write(&root.join("Trips/a.jpg"), "a");
    write(&root.join("People/c.jpg"), "c");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");

    std::fs::remove_dir_all(root.join("Trips")).unwrap();
    reconcile_folder(&conn, trips, &|_| {}).unwrap();

    assert!(!live(&conn, trips));
    assert_eq!(names(&conn), ["c.jpg"]);
}

#[test]
fn a_folder_in_a_source_that_cannot_be_read_is_left_as_it_was() {
    let (conn, root) = library("again-offline");
    write(&root.join("Trips/a.jpg"), "a");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");

    std::fs::remove_dir_all(&root).unwrap();
    reconcile_folder(&conn, trips, &|_| {}).unwrap();

    assert!(live(&conn, trips));
    assert_eq!(names(&conn), ["a.jpg"]);
}

#[test]
fn reading_a_folder_again_keeps_a_subdirectory_it_cannot_read_and_judges_its_sibling() {
    let (conn, root) = library("again-unreadable");
    write(&root.join("Trips/a.jpg"), "a");
    write(&root.join("Trips/Cairo/Day 1/b.jpg"), "b");
    write(&root.join("Trips/Luxor/c.jpg"), "c");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");
    let cairo = folder_under(&conn, trips, "Cairo");
    let day_1 = folder_under(&conn, cairo, "Day 1");
    let luxor = folder_under(&conn, trips, "Luxor");

    // Under a directory that cannot be opened, what lies beneath reads as not there.
    std::fs::remove_dir_all(root.join("Trips/Cairo/Day 1")).unwrap();
    std::fs::remove_dir_all(root.join("Trips/Luxor")).unwrap();
    let read = failing_at(root.join("Trips/Cairo"));
    let report = reconcile_folder_with(&conn, trips, &|_| {}, &read).unwrap();

    assert_eq!(names(&conn), ["a.jpg", "b.jpg"], "Luxor was read in full");
    assert!(live(&conn, cairo) && live(&conn, day_1));
    assert!(!live(&conn, luxor));
    assert_eq!((report.items_retired, report.folders_retired), (1, 1));
}

#[test]
fn reading_a_folder_again_as_its_drive_goes_retires_nothing() {
    let (conn, root) = library("again-lost");
    write(&root.join("Trips/a.jpg"), "a");
    write(&root.join("Trips/Cairo/b.jpg"), "b");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let trips = folder_under(&conn, top, "Trips");
    let cairo = folder_under(&conn, trips, "Cairo");

    // The drive goes as the listing ends, before it reached Cairo.
    let gone = root.clone();
    let read = move |dir: &Path| -> Box<dyn Iterator<Item = Read>> {
        let cut = dir.join("Cairo");
        let listed: Vec<Read> = read_directory(dir)
            .filter(|read| !matches!(read, Read::Entry(e) if e.path().starts_with(&cut)))
            .collect();
        std::fs::remove_dir_all(&gone).unwrap();
        Box::new(listed.into_iter())
    };
    let report = reconcile_folder_with(&conn, trips, &|_| {}, &read).unwrap();

    assert_eq!(names(&conn), ["a.jpg", "b.jpg"]);
    assert!(live(&conn, trips) && live(&conn, cairo));
    assert_eq!((report.items_retired, report.folders_retired), (0, 0));
}

/// A library whose index is a file, so a verb on another thread reaches what the walk does.
fn on_disk(name: &str) -> (Connection, PathBuf, PathBuf) {
    let dir = scratch(name);
    let index = dir.join("library.db");
    let root = dir.join("library");
    std::fs::create_dir_all(&root).unwrap();
    let mut conn = db::open(&index).unwrap();
    db::migrate(&mut conn).unwrap();
    sources::add(&conn, &root, "Library", SourceKind::Library).unwrap();
    (conn, root, index)
}

/// Runs `change` on a thread of its own, as a command does, and says whether it was done
/// within five seconds.
fn meanwhile(index: &Path, change: impl FnOnce(&Connection) + Send + 'static) -> bool {
    let (done, finished) = std::sync::mpsc::channel();
    let index = index.to_path_buf();
    std::thread::spawn(move || {
        change(&db::open(&index).unwrap());
        let _ = done.send(());
    });
    finished
        .recv_timeout(std::time::Duration::from_secs(5))
        .is_ok()
}

fn item_named(conn: &Connection, name: &str) -> i64 {
    conn.query_row(
        "SELECT id FROM item WHERE disk_name = ?1 AND deleted_at IS NULL",
        [name],
        |r| r.get(0),
    )
    .unwrap()
}

#[test]
fn a_file_moved_between_two_directories_of_a_walk_keeps_its_row() {
    let (conn, root, index) = on_disk("moved-mid-walk");
    write(&root.join("A/a.jpg"), "a");
    write(&root.join("B/b.jpg"), "b");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let a = folder_under(&conn, top, "A");
    let b_jpg = item_named(&conn, "b.jpg");

    // Asked before the source, its own directory, A, then B: b.jpg goes into A, read already.
    let asked = std::cell::Cell::new(0);
    let halt = || {
        asked.set(asked.get() + 1);
        if asked.get() == 4 {
            assert!(
                meanwhile(&index, move |conn| {
                    crate::fs::items::move_items(conn, &[b_jpg], a, &journal::new_batch()).unwrap();
                }),
                "the move waited for the walk"
            );
        }
        false
    };
    let report = reconcile_until(&conn, &halt, &|_| {}).unwrap().unwrap();

    assert!(root.join("A/b.jpg").is_file());
    assert_eq!(
        live_items(&conn),
        [("a.jpg".to_string(), a), ("b.jpg".to_string(), a)]
    );
    assert_eq!(item_named(&conn, "b.jpg"), b_jpg);
    assert_eq!(report.items_retired, 0);
}

#[test]
fn a_folder_renamed_before_the_walk_reaches_it_is_read_under_its_new_name() {
    let (conn, root, index) = on_disk("renamed-mid-walk");
    write(&root.join("A/a.jpg"), "a");
    write(&root.join("B/b.jpg"), "b");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let a = folder_under(&conn, top, "A");
    let b = folder_under(&conn, top, "B");
    write(&root.join("B/new.jpg"), "n");

    // Asked before the source, its own directory, A, then B: B becomes Bee first.
    let asked = std::cell::Cell::new(0);
    let halt = || {
        asked.set(asked.get() + 1);
        if asked.get() == 4 {
            assert!(
                meanwhile(&index, move |conn| {
                    crate::fs::folders::rename(conn, b, "Bee", &journal::new_batch()).unwrap();
                }),
                "the rename waited for the walk"
            );
        }
        false
    };
    let report = reconcile_until(&conn, &halt, &|_| {}).unwrap().unwrap();

    assert!(root.join("Bee/new.jpg").is_file());
    assert_eq!(folders::child_id(&conn, top, "Bee").unwrap(), Some(b));
    assert_eq!(
        live_items(&conn),
        [
            ("a.jpg".to_string(), a),
            ("b.jpg".to_string(), b),
            ("new.jpg".to_string(), b)
        ]
    );
    assert_eq!((report.items_retired, report.folders_retired), (0, 0));
}

#[test]
fn a_verb_waiting_while_the_walk_runs_freely_goes_before_its_next_directory() {
    let (conn, root, index) = on_disk("fair-turn");
    for d in 0..20 {
        write(&root.join(format!("{d:02}/a.jpg")), "a");
    }
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let listed = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let ran_after = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(usize::MAX));
    let verb = std::cell::RefCell::new(None);

    // The verb asks for the turn while the walk holds it to list the source's own directory.
    let read = |dir: &Path| -> Box<dyn Iterator<Item = Read>> {
        let listing: Vec<Read> = read_directory(dir).collect();
        if verb.borrow().is_none() {
            let (queued, in_line) = std::sync::mpsc::channel();
            let (index, listed, ran_after) = (
                index.clone(),
                std::sync::Arc::clone(&listed),
                std::sync::Arc::clone(&ran_after),
            );
            *verb.borrow_mut() = Some(std::thread::spawn(move || {
                let conn = db::open(&index).unwrap();
                crate::fs::just_after_queueing(move || {
                    let _ = queued.send(());
                });
                let _turn = crate::fs::turn();
                crate::fs::folders::make(&conn, top, "Lisbon", None).unwrap();
                ran_after.store(
                    listed.load(std::sync::atomic::Ordering::SeqCst),
                    std::sync::atomic::Ordering::SeqCst,
                );
            }));
            in_line
                .recv_timeout(std::time::Duration::from_secs(5))
                .unwrap();
        }
        listed.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Box::new(listing.into_iter())
    };
    let report = reconcile_list(
        &conn,
        sources::list(&conn).unwrap(),
        &|| false,
        &|_| {},
        &read,
    )
    .unwrap()
    .unwrap();
    verb.into_inner().unwrap().join().unwrap();

    assert_eq!(
        ran_after.load(std::sync::atomic::Ordering::SeqCst),
        1,
        "the verb went once the walk had listed one directory"
    );
    assert_eq!(report.indexed, 20);
    assert!(root.join("Lisbon").is_dir());
}

/// A.jpg in A, then 300 files in B, which the walk records in two turns; every live row by
/// name, with its id.
fn two_batches(name: &str) -> (Connection, PathBuf, PathBuf, Vec<(String, i64)>) {
    let (conn, root, index) = on_disk(name);
    write(&root.join("A/a.jpg"), "a");
    for f in 0..300 {
        write(&root.join(format!("B/f{f:03}.jpg")), "f");
    }
    reconcile(&conn).unwrap();
    let rows = rows_by_name(&conn);
    (conn, root, index, rows)
}

fn rows_by_name(conn: &Connection) -> Vec<(String, i64)> {
    let mut stmt = conn
        .prepare("SELECT disk_name, id FROM item WHERE deleted_at IS NULL ORDER BY disk_name")
        .unwrap();
    stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
}

/// A walk over [`two_batches`] that runs `change` between B's two turns: asked before the
/// source, its own directory, A, B's first 256 files, then the rest.
fn between_batches(
    conn: &Connection,
    index: &Path,
    change: impl FnOnce(&Connection) + Send + 'static,
) -> WalkReport {
    let asked = std::cell::Cell::new(0);
    let change = std::cell::RefCell::new(Some(change));
    let halt = || {
        asked.set(asked.get() + 1);
        if asked.get() == 5 {
            let change = change.borrow_mut().take().unwrap();
            assert!(meanwhile(index, change), "the change waited for the walk");
        }
        false
    };
    reconcile_until(conn, &halt, &|_| {}).unwrap().unwrap()
}

#[test]
fn a_folder_renamed_between_two_turns_of_its_files_has_the_rest_read_under_its_new_name() {
    let (conn, root, index, before) = two_batches("renamed-mid-directory");
    write(&root.join("B/new.jpg"), "n");
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let b = folder_under(&conn, top, "B");

    let report = between_batches(&conn, &index, move |conn| {
        crate::fs::folders::rename(conn, b, "Bee", &journal::new_batch()).unwrap();
    });

    assert!(root.join("Bee/new.jpg").is_file());
    let after = rows_by_name(&conn);
    assert_eq!(after.len(), before.len() + 1);
    assert!(
        before.iter().all(|row| after.contains(row)),
        "every row kept its id"
    );
    assert_eq!(item_folder(&conn, "new.jpg"), b);
    assert_eq!(
        (report.unchanged, report.indexed, report.items_retired),
        (301, 1, 0)
    );
}

#[test]
fn a_file_moved_out_of_a_turn_not_yet_taken_keeps_its_row() {
    let (conn, root, index, before) = two_batches("moved-mid-directory");
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let a = folder_under(&conn, top, "A");
    let last = item_named(&conn, "f299.jpg");

    let report = between_batches(&conn, &index, move |conn| {
        crate::fs::items::move_items(conn, &[last], a, &journal::new_batch()).unwrap();
    });

    assert!(root.join("A/f299.jpg").is_file());
    assert_eq!(rows_by_name(&conn), before, "every row kept its id");
    assert_eq!(item_folder(&conn, "f299.jpg"), a);
    assert_eq!((report.unchanged, report.items_retired), (300, 0));
}

#[test]
fn a_folder_read_and_then_moved_ahead_of_the_walk_is_not_read_twice() {
    let (conn, root, index) = on_disk("read-then-moved");
    write(&root.join("A/a.jpg"), "a");
    write(&root.join("B/b.jpg"), "b");
    reconcile(&conn).unwrap();
    let top = folders::source_root_folder(&conn, 1).unwrap();
    let a = folder_under(&conn, top, "A");
    let b = folder_under(&conn, top, "B");

    // Asked before the source, its own directory, A, then B: A goes into B first.
    let asked = std::cell::Cell::new(0);
    let halt = || {
        asked.set(asked.get() + 1);
        if asked.get() == 4 {
            assert!(
                meanwhile(&index, move |conn| {
                    crate::fs::folders::move_into(conn, a, b, &journal::new_batch()).unwrap();
                }),
                "the move waited for the walk"
            );
        }
        false
    };
    let report = reconcile_until(&conn, &halt, &|_| {}).unwrap().unwrap();

    assert!(root.join("B/A/a.jpg").is_file());
    assert_eq!(
        live_items(&conn),
        [("a.jpg".to_string(), a), ("b.jpg".to_string(), b)]
    );
    assert_eq!((report.unchanged, report.items_retired), (2, 0));
}

fn item_folder(conn: &Connection, name: &str) -> i64 {
    conn.query_row(
        "SELECT folder_id FROM item WHERE disk_name = ?1 AND deleted_at IS NULL",
        [name],
        |r| r.get(0),
    )
    .unwrap()
}

#[cfg(windows)]
#[test]
fn a_file_the_walk_did_not_find_is_retired_only_where_it_would_not_be_read() {
    use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_HIDDEN;
    let (conn, root) = library("spared");
    write(&root.join("Trips/stays.jpg"), "s");
    write(&root.join("Trips/goes.jpg"), "g");
    write(&root.join("Trips/hides.jpg"), "h");
    reconcile(&conn).unwrap();
    std::fs::remove_file(root.join("Trips/goes.jpg")).unwrap();
    mark(&root.join("Trips/hides.jpg"), FILE_ATTRIBUTE_HIDDEN);

    // Trips reads as empty, as if a verb had put all three there just after it was read.
    let trips = root.join("Trips");
    let read = |dir: &Path| -> Box<dyn Iterator<Item = Read>> {
        let listed: Vec<Read> = read_directory(dir)
            .filter(|read| !(dir == trips && matches!(read, Read::Entry(e) if e.depth() == 1)))
            .collect();
        Box::new(listed.into_iter())
    };
    let report = reconcile_list(
        &conn,
        sources::list(&conn).unwrap(),
        &|| false,
        &|_| {},
        &read,
    )
    .unwrap()
    .unwrap();

    assert_eq!(names(&conn), ["stays.jpg"]);
    assert_eq!(report.items_retired, 2);
}

mod timing {
    use super::*;

    #[test]
    #[ignore = "timing: runs alone, one test at a time"]
    fn a_change_made_while_a_hundred_thousand_files_are_first_read_waits_under_a_second() {
        let (conn, root, index) = on_disk("timing-walk");
        for d in 0..100 {
            let dir = root.join(format!("{d:03}"));
            std::fs::create_dir_all(&dir).unwrap();
            for f in 0..1000 {
                std::fs::write(dir.join(format!("{f:04}.jpg")), "x").unwrap();
            }
        }
        let top = folders::source_root_folder(&conn, 1).unwrap();
        let walking = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(true));
        let still = std::sync::Arc::clone(&walking);
        let walk_index = index.clone();
        let walk = std::thread::spawn(move || {
            let report = reconcile(&db::open(&walk_index).unwrap()).unwrap();
            still.store(false, std::sync::atomic::Ordering::SeqCst);
            report
        });
        let count = || -> i64 {
            conn.query_row("SELECT COUNT(*) FROM item", [], |r| r.get(0))
                .unwrap()
        };
        while count() < 10_000 && walking.load(std::sync::atomic::Ordering::SeqCst) {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }

        let started = std::time::Instant::now();
        crate::fs::folders::create(&conn, top, "Lisbon", &journal::new_batch()).unwrap();
        let waited = started.elapsed();

        assert!(
            walking.load(std::sync::atomic::Ordering::SeqCst),
            "the walk had ended"
        );
        crate::within("waiting", waited, std::time::Duration::from_secs(1));
        assert_eq!(walk.join().unwrap().indexed, 100_000);
        assert!(folders::child_id(&conn, top, "Lisbon").unwrap().is_some());
        assert_eq!(count(), 100_000);
    }
}

/// Writing the same number of bytes within the same second would leave
/// size and mtime unchanged, and the walk would rightly call it unchanged.
fn filetime_bump(path: &Path) {
    let meta = std::fs::metadata(path).unwrap();
    let later = meta.modified().unwrap() + std::time::Duration::from_secs(2);
    let file = std::fs::OpenOptions::new().write(true).open(path).unwrap();
    file.set_modified(later).unwrap();
}
