//! One library, every kind of term run against its real rows.

use std::collections::HashSet;
use std::path::Path;

use rusqlite::OptionalExtension;

use super::*;
use crate::db::items::{NewItem, SortDir, SortKey};
use crate::db::sources::{self, SourceKind};
use crate::db::{self, folders, tags};
use crate::query::{bare_term, label_term, parse, path_term};

struct Library {
    conn: Connection,
    people: i64,
    ana: i64,
    bob: i64,
    lisbon: i64,
    pinned: i64,
    sunset: i64,
    clip: i64,
    view: i64,
    keepsake: i64,
}

const MB: i64 = 1 << 20;

fn seconds(y: i64, m: i64, d: i64) -> i64 {
    days_from_civil(y, m, d) * 86_400
}

fn open() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    db::migrate(&mut conn).unwrap();
    conn
}

fn source(conn: &Connection, root: &str, title: &str, kind: SourceKind) -> (i64, i64) {
    let source = sources::add(conn, Path::new(root), title, kind).unwrap();
    (
        source.id,
        folders::source_root_folder(conn, source.id).unwrap(),
    )
}

/// A file as a walk records it: its row, then everything it carries.
fn file(conn: &Connection, source_id: i64, folder_id: i64, name: &str, shape: Shape) -> i64 {
    let kind = if name.ends_with(".mp4") {
        "video"
    } else {
        "image"
    };
    let id = items::upsert(
        conn,
        &NewItem {
            uuid: format!("uuid-{folder_id}-{name}"),
            source_id,
            folder_id,
            disk_name: name.into(),
            ext: crate::fs::paths::extension_of(name),
            orig_name: name.into(),
            hash: None,
            size_bytes: shape.size,
            mtime: shape.mtime,
            kind: kind.into(),
            width: shape.width,
            height: shape.height,
            duration_ms: shape.duration_ms,
            codec: None,
            bitrate: None,
            captured_at: shape.captured_at,
            captured_src: shape.captured_at.map(|_| "exif".into()),
        },
    )
    .unwrap();
    tags::rebuild_item(conn, id).unwrap();
    id
}

#[derive(Clone, Copy)]
struct Shape {
    size: i64,
    mtime: i64,
    width: Option<i64>,
    height: Option<i64>,
    duration_ms: Option<i64>,
    captured_at: Option<i64>,
}

fn plain(size: i64, year: i64) -> Shape {
    Shape {
        size,
        mtime: seconds(year, 1, 1),
        width: None,
        height: None,
        duration_ms: None,
        captured_at: None,
    }
}

/// Library: People/Ana (wip, tag beach, label instagram:@ana), People/Bob (complete, one file
/// in the Trash), Places/Lisbon, Pinned Folder. Archive: People. Incoming, a sorting source.
fn library() -> Library {
    let conn = open();
    let (lib, root) = source(&conn, "D:/library", "Library", SourceKind::Library);
    let people = folders::create(&conn, root, "People").unwrap();
    let ana = folders::create(&conn, people, "Ana").unwrap();
    let bob = folders::create(&conn, people, "Bob").unwrap();
    let places = folders::create(&conn, root, "Places").unwrap();
    let lisbon = folders::create(&conn, places, "Lisbon").unwrap();
    let pinned = folders::create(&conn, root, "Pinned Folder").unwrap();
    conn.execute("UPDATE folder SET status = 'wip' WHERE id = ?1", [ana])
        .unwrap();
    conn.execute("UPDATE folder SET status = 'complete' WHERE id = ?1", [bob])
        .unwrap();
    tags::add_folder_tag(&conn, ana, "beach").unwrap();
    tags::set_folder_label(&conn, ana, "instagram", "@ana").unwrap();

    let sunset = file(
        &conn,
        lib,
        ana,
        "sunset_at_beach.jpg",
        Shape {
            width: Some(1920),
            height: Some(1080),
            captured_at: Some(seconds(2024, 6, 15)),
            ..plain(50 * MB, 2024)
        },
    );
    let clip = file(
        &conn,
        lib,
        ana,
        "ana_clip.mp4",
        Shape {
            width: Some(1280),
            height: Some(720),
            duration_ms: Some(45_000),
            captured_at: Some(seconds(2023, 1, 10)),
            ..plain(5 * MB, 2023)
        },
    );
    file(
        &conn,
        lib,
        bob,
        "bob_at_beach.jpg",
        Shape {
            width: Some(800),
            height: Some(600),
            ..plain(10 * MB, 2022)
        },
    );
    let gone = file(&conn, lib, bob, "old_trashed.jpg", plain(MB, 2019));
    items::send_to_trash(&conn, gone).unwrap();
    let view = file(
        &conn,
        lib,
        lisbon,
        "lisbon_view.png",
        Shape {
            width: Some(1024),
            height: Some(768),
            ..plain(2 * MB, 2021)
        },
    );
    tags::add_item_tag(&conn, view, "cityscape").unwrap();
    let keepsake = file(&conn, lib, pinned, "keepsake.jpg", plain(MB, 2020));
    items::set_favorite(&conn, &[sunset], true).unwrap();

    let (archive, archive_root) = source(&conn, "E:/archive", "Archive", SourceKind::Library);
    let old_people = folders::create(&conn, archive_root, "People").unwrap();
    file(
        &conn,
        archive,
        old_people,
        "old_portrait.jpg",
        plain(MB, 2018),
    );

    let (incoming, incoming_root) = source(&conn, "D:/incoming", "Incoming", SourceKind::Sorting);
    file(
        &conn,
        incoming,
        incoming_root,
        "loose_snapshot.jpg",
        plain(MB, 2020),
    );

    Library {
        conn,
        people,
        ana,
        bob,
        lisbon,
        pinned,
        sunset,
        clip,
        view,
        keepsake,
    }
}

/// Every file the query finds, by name, in the default order: newest taken first.
fn found(conn: &Connection, query: &str) -> Vec<String> {
    items(conn, &parse(query).unwrap(), &Sort::default())
        .unwrap()
        .into_iter()
        .map(|(row, _)| row.disk_name)
        .collect()
}

fn found_folders(conn: &Connection, query: &str) -> Vec<String> {
    folders(conn, &parse(query).unwrap())
        .unwrap()
        .into_iter()
        .map(|folder| folder.title)
        .collect()
}

fn folder_ids(conn: &Connection, query: &str) -> Vec<i64> {
    folders(conn, &parse(query).unwrap())
        .unwrap()
        .into_iter()
        .map(|folder| folder.id)
        .collect()
}

#[test]
fn a_word_is_a_tag_and_a_name_at_once() {
    let l = library();
    assert_eq!(
        found(&l.conn, "beach"),
        ["sunset_at_beach.jpg", "ana_clip.mp4", "bob_at_beach.jpg"],
        "Ana's tag, and Bob's file's own name"
    );
    assert_eq!(
        found(&l.conn, "tag:beach"),
        ["sunset_at_beach.jpg", "ana_clip.mp4"]
    );
}

#[test]
fn a_word_is_a_folder_title_every_file_below_it_carries() {
    let l = library();
    assert_eq!(
        found(&l.conn, "ana"),
        ["sunset_at_beach.jpg", "ana_clip.mp4"]
    );
    assert_eq!(
        found(&l.conn, "people"),
        [
            "sunset_at_beach.jpg",
            "ana_clip.mp4",
            "bob_at_beach.jpg",
            "old_portrait.jpg"
        ]
    );
}

#[test]
fn a_word_is_a_label_value_or_part_of_a_name() {
    let l = library();
    assert_eq!(
        found(&l.conn, "@ana"),
        ["sunset_at_beach.jpg", "ana_clip.mp4"]
    );
    assert_eq!(found(&l.conn, "view"), ["lisbon_view.png"]);
    assert!(found(&l.conn, "nonexistentword").is_empty());
    assert!(
        found(&l.conn, "\"\"").is_empty(),
        "an empty word finds nothing"
    );
}

#[test]
fn a_word_finds_what_begins_with_it_and_not_what_only_holds_it() {
    let l = library();
    assert_eq!(found(&l.conn, "sun"), ["sunset_at_beach.jpg"]);
    assert_eq!(found_folders(&l.conn, "lis"), ["Lisbon"]);
    assert_eq!(found_folders(&l.conn, "pin"), ["Pinned Folder"]);
    assert_eq!(
        found_folders(&l.conn, "\"pinned fol\""),
        ["Pinned Folder"],
        "only the last word of a phrase is a beginning"
    );
    assert!(found(&l.conn, "each").is_empty(), "not the middle of beach");
    assert!(found_folders(&l.conn, "isbon").is_empty());
    assert!(found_folders(&l.conn, "\"pin folder\"").is_empty());
}

#[test]
fn tags_and_labels_exactly_by_prefix_and_present() {
    let l = library();
    assert_eq!(
        found(&l.conn, "tag:bea*"),
        ["sunset_at_beach.jpg", "ana_clip.mp4"]
    );
    assert!(found(&l.conn, "tag:nope").is_empty());
    for query in ["instagram:@ana", "instagram:*", "instagram:@a*", ":@ana"] {
        assert_eq!(
            found(&l.conn, query),
            ["sunset_at_beach.jpg", "ana_clip.mp4"],
            "{query}"
        );
    }
    assert!(found(&l.conn, "instagram:@bob").is_empty());
    assert!(
        found(&l.conn, "tag:50%_off").is_empty(),
        "LIKE's own characters are text"
    );
}

#[test]
fn a_path_starts_at_a_source() {
    let l = library();
    assert_eq!(
        found(&l.conn, "path:Library/People"),
        ["sunset_at_beach.jpg", "ana_clip.mp4", "bob_at_beach.jpg"]
    );
    assert_eq!(found(&l.conn, "path:archive/people"), ["old_portrait.jpg"]);
    assert!(found(&l.conn, "path:=Library/People").is_empty());
    assert_eq!(
        found(&l.conn, "path:=Library/People/Ana"),
        ["sunset_at_beach.jpg", "ana_clip.mp4"]
    );
    assert!(
        found(&l.conn, "path:People").is_empty(),
        "People is no source"
    );
    assert!(found(&l.conn, "path:Library/nowhere/at/all").is_empty());
}

#[test]
fn two_sources_of_one_title_are_both_a_paths_start() {
    let conn = open();
    for root in ["D:/one", "E:/two"] {
        let (id, top) = source(&conn, root, "Photos", SourceKind::Library);
        let trips = folders::create(&conn, top, "Trips").unwrap();
        file(
            &conn,
            id,
            trips,
            &format!("{}.jpg", &root[3..]),
            plain(MB, 2020),
        );
    }
    assert_eq!(found(&conn, "path:Photos/Trips"), ["two.jpg", "one.jpg"]);
}

#[test]
fn kinds_dates_lengths_sizes_and_shapes() {
    let l = library();
    assert_eq!(found(&l.conn, "type:video"), ["ana_clip.mp4"]);
    assert_eq!(found(&l.conn, "year:2024"), ["sunset_at_beach.jpg"]);
    assert_eq!(found(&l.conn, "year:2023"), ["ana_clip.mp4"]);
    assert_eq!(
        found(&l.conn, "year:2022"),
        ["bob_at_beach.jpg"],
        "no capture date: modified"
    );
    assert_eq!(
        found(&l.conn, "date:2024-06..2024-08"),
        ["sunset_at_beach.jpg"]
    );
    assert!(found(&l.conn, "date:2024-07").is_empty());
    assert_eq!(found(&l.conn, "dur:>30s"), ["ana_clip.mp4"]);
    assert!(found(&l.conn, "dur:>1h").is_empty());
    assert_eq!(found(&l.conn, "size:>20mb"), ["sunset_at_beach.jpg"]);
    assert_eq!(
        found(&l.conn, "size:>=10mb"),
        ["sunset_at_beach.jpg", "bob_at_beach.jpg"]
    );
    assert_eq!(found(&l.conn, "w:>=1920 h:>=1080"), ["sunset_at_beach.jpg"]);
}

#[test]
fn favourites_untagged_and_the_sorting_box() {
    let l = library();
    assert_eq!(found(&l.conn, "is:favorite"), ["sunset_at_beach.jpg"]);
    let untagged = found(&l.conn, "is:untagged");
    assert!(
        !untagged.contains(&"lisbon_view.png".into()),
        "it carries a tag of its own"
    );
    assert!(
        untagged.contains(&"sunset_at_beach.jpg".into()),
        "inherited tags do not count"
    );
    assert_eq!(found(&l.conn, "is:sorting"), ["loose_snapshot.jpg"]);
}

#[test]
fn the_trash_is_left_out_unless_asked_for() {
    let l = library();
    assert_eq!(found(&l.conn, "bob"), ["bob_at_beach.jpg"]);
    assert_eq!(found(&l.conn, "is:trashed"), ["old_trashed.jpg"]);
    assert_eq!(found(&l.conn, "old is:trashed"), ["old_trashed.jpg"]);
    assert_eq!(
        found(&l.conn, "bob or is:trashed"),
        ["old_trashed.jpg", "bob_at_beach.jpg"],
        "trashed first, then the rest"
    );
}

#[test]
fn results_take_the_order_chosen_with_the_trashed_still_first() {
    let l = library();
    let (lib, small): (i64, i64) = l
        .conn
        .query_row(
            "SELECT source_id, id FROM item WHERE disk_name = 'old_trashed.jpg'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    let big = file(&l.conn, lib, l.bob, "big_trashed.jpg", plain(20 * MB, 2019));
    items::send_to_trash(&l.conn, big).unwrap();
    items::set_trashed_at(&l.conn, big, seconds(2025, 3, 1)).unwrap();
    items::set_trashed_at(&l.conn, small, seconds(2025, 3, 2)).unwrap();
    let by = |key, dir| -> Vec<String> {
        items(
            &l.conn,
            &parse("people or is:trashed").unwrap(),
            &Sort { key, dir, seed: 0 },
        )
        .unwrap()
        .into_iter()
        .map(|(row, _)| row.disk_name)
        .collect()
    };
    assert_eq!(
        by(SortKey::Size, SortDir::Asc),
        [
            "old_trashed.jpg",
            "big_trashed.jpg",
            "old_portrait.jpg",
            "ana_clip.mp4",
            "bob_at_beach.jpg",
            "sunset_at_beach.jpg"
        ]
    );
    assert_eq!(
        by(SortKey::Size, SortDir::Desc),
        [
            "big_trashed.jpg",
            "old_trashed.jpg",
            "sunset_at_beach.jpg",
            "bob_at_beach.jpg",
            "ana_clip.mp4",
            "old_portrait.jpg"
        ]
    );
}

#[test]
fn status_matches_the_folder_and_everything_below() {
    let l = library();
    assert_eq!(
        found(&l.conn, "status:wip"),
        ["sunset_at_beach.jpg", "ana_clip.mp4"]
    );
    assert_eq!(found(&l.conn, "status:complete"), ["bob_at_beach.jpg"]);
    let none = found(&l.conn, "status:none");
    assert!(none.contains(&"lisbon_view.png".into()));
    assert!(!none.contains(&"sunset_at_beach.jpg".into()));
}

#[test]
fn not_or_and_grouping_compose() {
    let l = library();
    let not_beach = found(&l.conn, "-tag:beach");
    assert!(not_beach.contains(&"lisbon_view.png".into()));
    assert!(!not_beach.contains(&"sunset_at_beach.jpg".into()));
    assert_eq!(
        found(
            &l.conn,
            "(path:Library/People/Bob or path:Library/Places/Lisbon) type:image"
        ),
        ["bob_at_beach.jpg", "lisbon_view.png"]
    );
    assert_eq!(found(&l.conn, "tag:beach type:video"), ["ana_clip.mp4"]);
}

#[test]
fn a_renamed_file_is_found_by_its_new_name_only() {
    let l = library();
    items::set_name(&l.conn, l.view, "harbour.png").unwrap();
    assert_eq!(found(&l.conn, "harbour"), ["harbour.png"]);
    assert!(found(&l.conn, "view").is_empty());
}

#[test]
fn a_moved_file_carries_its_new_folders_title() {
    let l = library();
    items::set_folder(&l.conn, l.keepsake, l.lisbon, "keepsake.jpg").unwrap();
    tags::rebuild_item(&l.conn, l.keepsake).unwrap();
    assert_eq!(
        found(&l.conn, "lisbon"),
        ["lisbon_view.png", "keepsake.jpg"]
    );
    assert!(found(&l.conn, "pinned").is_empty());
}

#[test]
fn a_renamed_folder_is_found_by_its_new_title_only() {
    let l = library();
    folders::set_title(&l.conn, l.lisbon, "Porto").unwrap();
    tags::rebuild_subtree(&l.conn, l.lisbon).unwrap();
    assert_eq!(found(&l.conn, "porto"), ["lisbon_view.png"]);
    assert_eq!(found_folders(&l.conn, "porto"), ["Porto"]);
    assert!(found_folders(&l.conn, "lisbon").is_empty());
}

#[test]
fn a_renamed_source_is_found_by_its_new_title_only() {
    let l = library();
    let archive = sources::list(&l.conn)
        .unwrap()
        .into_iter()
        .find(|s| s.title == "Archive")
        .unwrap();
    sources::rename(&l.conn, archive.id, "Vault").unwrap();
    assert_eq!(found(&l.conn, "vault"), ["old_portrait.jpg"]);
    assert!(found(&l.conn, "archive").is_empty());
    assert_eq!(found_folders(&l.conn, "vault"), ["Vault"]);
    assert!(found_folders(&l.conn, "archive").is_empty());
}

#[test]
fn a_folder_matches_what_it_carries_itself() {
    let l = library();
    assert_eq!(found_folders(&l.conn, "instagram:@ana"), ["Ana"]);
    assert_eq!(found_folders(&l.conn, "tag:beach"), ["Ana"]);
    assert_eq!(found_folders(&l.conn, "lisbon"), ["Lisbon"]);
    assert_eq!(found_folders(&l.conn, "status:wip"), ["Ana"]);
    assert_eq!(found_folders(&l.conn, "is:favorite"), Vec::<String>::new());
    assert!(found_folders(&l.conn, "type:video").is_empty());
    assert!(found_folders(&l.conn, "is:trashed").is_empty());
    assert_eq!(found_folders(&l.conn, "is:sorting"), ["Incoming"]);
}

#[test]
fn a_title_of_two_words_is_found_by_either() {
    let l = library();
    for query in ["pinned", "folder", "\"pinned folder\"", "pinned folder"] {
        assert_eq!(found_folders(&l.conn, query), ["Pinned Folder"], "{query}");
    }
}

#[test]
fn an_ancestors_title_finds_that_ancestor_only() {
    let l = library();
    assert_eq!(
        folder_ids(&l.conn, "people").len(),
        2,
        "Library's and Archive's"
    );
    assert!(folder_ids(&l.conn, "people").contains(&l.people));
    assert!(!folder_ids(&l.conn, "people").contains(&l.ana));
}

/// A word finds a folder exactly when it finds a file directly in it through that folder's
/// own tags. A word from a file's name, or from an ancestor's title, is left out on purpose.
#[test]
fn a_word_finds_a_folder_when_it_finds_that_folders_own_files() {
    let l = library();
    let own = [
        (l.ana, "Ana"),
        (l.bob, "Bob"),
        (l.lisbon, "Lisbon"),
        (l.pinned, "Pinned Folder"),
    ];
    for word in [
        "pinned",
        "folder",
        "ana",
        "lisbon",
        "bob",
        "nonexistentword",
    ] {
        let matched: HashSet<i64> = folder_ids(&l.conn, word).into_iter().collect();
        let files = found(&l.conn, word);
        for (id, title) in own {
            let inside: Vec<ItemRow> = items::in_folder(&l.conn, id).unwrap();
            let a_file_matched = inside.iter().any(|row| files.contains(&row.disk_name));
            assert_eq!(matched.contains(&id), a_file_matched, "{word:?} on {title}");
        }
    }
}

#[test]
fn a_path_limits_folders_but_never_finds_the_one_it_names() {
    let l = library();
    assert_eq!(
        found_folders(&l.conn, "path:Library/People"),
        ["Ana", "Bob"]
    );
    assert_eq!(
        found_folders(&l.conn, "path:=Library/People"),
        ["Ana", "Bob"]
    );
    assert_eq!(found_folders(&l.conn, "path:Library/People ana"), ["Ana"]);
    assert!(found_folders(&l.conn, "path:Library/People lisbon").is_empty());
}

#[test]
fn a_folder_says_what_it_matched_key_first() {
    let l = library();
    let matched = |query: &str| {
        folders(&l.conn, &parse(query).unwrap())
            .unwrap()
            .into_iter()
            .find(|folder| folder.id == l.ana)
            .unwrap()
            .matched
    };
    assert_eq!(
        matched("instagram:@ana"),
        Matched::Label {
            key: "instagram".into(),
            value: "@ana".into()
        }
    );
    assert_eq!(
        matched("tag:beach"),
        Matched::Tag {
            value: "beach".into()
        }
    );
    assert_eq!(
        matched("ana"),
        Matched::Name {
            value: "Ana".into()
        }
    );
    assert_eq!(
        matched("status:wip"),
        Matched::Name {
            value: "Ana".into()
        }
    );
}

#[test]
fn a_folder_counts_everything_below_it_and_names_whats_above() {
    let l = library();
    let people = folders(&l.conn, &parse("people").unwrap())
        .unwrap()
        .into_iter()
        .find(|folder| folder.id == l.people)
        .unwrap();
    assert_eq!(
        (people.own_count, people.count),
        (0, 3),
        "none of its own; Ana's two and Bob's one; the Trash's is not counted"
    );
    let titles =
        |path: &[Crumb]| -> Vec<String> { path.iter().map(|crumb| crumb.title.clone()).collect() };
    assert_eq!(titles(&people.path), ["Library", "People"]);
    let ana = folders(&l.conn, &parse("ana").unwrap()).unwrap().remove(0);
    assert_eq!(titles(&ana.path), ["Library", "People", "Ana"]);
    assert_eq!(ana.path.last().map(|crumb| crumb.id), Some(l.ana));
    assert_eq!(ana.cover_uuid, Some(format!("uuid-{}-ana_clip.mp4", l.ana)));
    conn_cover(&l.conn, l.ana, l.sunset);
    let ana = folders(&l.conn, &parse("ana").unwrap()).unwrap().remove(0);
    assert_eq!(
        ana.cover_uuid,
        Some(format!("uuid-{}-sunset_at_beach.jpg", l.ana)),
        "its own cover first"
    );
    let _ = l.clip;
}

fn conn_cover(conn: &Connection, folder_id: i64, item_id: i64) {
    conn.execute(
        "UPDATE folder SET cover_item_id = ?1 WHERE id = ?2",
        [item_id, folder_id],
    )
    .unwrap();
}

/// A term written from a title, the way a control writes one, finds exactly that folder.
#[test]
fn a_written_term_finds_the_folder_it_was_written_from() {
    let conn = open();
    let (_, root) = source(&conn, "D:/library", "Library", SourceKind::Library);
    let big = folders::create(&conn, root, "Ana's \"Big\" Trip").unwrap();
    let nick = folders::create(&conn, root, "Nick").unwrap();
    tags::set_folder_label(&conn, nick, "nickname", "the \"real\" ana").unwrap();

    let path = path_term(&["Library".into(), "Ana's \"Big\" Trip".into()], true);
    assert_eq!(
        folder_ids(&conn, &path),
        Vec::<i64>::new(),
        "path:= finds what is in it"
    );
    let path = path_term(&["Library".into()], true);
    assert!(folder_ids(&conn, &path).contains(&big));
    assert_eq!(folder_ids(&conn, &bare_term("Ana's \"Big\" Trip")), [big]);
    assert_eq!(
        folder_ids(&conn, &label_term("nickname", "the \"real\" ana")),
        [nick]
    );
}

/// What explained one folder's match, asked of that folder alone.
fn matched_alone(conn: &Connection, conjuncts: &[&Expr], id: i64, title: &str) -> Matched {
    let mut sql = Sql::new();
    sql.bind(id);
    let clauses: Vec<String> = conjuncts
        .iter()
        .filter_map(|part| match part {
            Expr::Term(term) => tag_row(term, &mut sql),
            _ => None,
        })
        .collect();
    let found: Option<(Option<String>, String, String)> = if clauses.is_empty() {
        None
    } else {
        conn.query_row(
            &format!(
                "SELECT t.key, t.value, ft.source FROM folder_tag ft JOIN tag t ON t.id = ft.tag_id
                  WHERE ft.folder_id = ? AND ({})
                  ORDER BY t.key IS NULL, ft.source = 'title', t.id LIMIT 1",
                clauses.join(" OR ")
            ),
            sql.bound().as_slice(),
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .unwrap()
    };
    match found {
        Some((Some(key), value, _)) => Matched::Label { key, value },
        Some((None, value, source)) if source != "title" => Matched::Tag { value },
        _ => Matched::Name {
            value: title.to_owned(),
        },
    }
}

/// The folders a query finds, each described one folder at a time.
fn one_by_one(conn: &Connection, expr: &Expr) -> Vec<FolderMatch> {
    let conjuncts: Vec<&Expr> = match expr {
        Expr::And(parts) => parts.iter().collect(),
        other => vec![other],
    };
    folders(conn, expr)
        .unwrap()
        .into_iter()
        .map(|found| FolderMatch {
            id: found.id,
            source_id: folders::location(conn, found.id).unwrap().source_id,
            matched: matched_alone(conn, &conjuncts, found.id, &found.title),
            path: folders::ancestry(conn, found.id).unwrap(),
            count: folders::subtree_count(conn, found.id).unwrap(),
            own_count: folders::own_count(conn, found.id).unwrap(),
            cover: None,
            cover_uuid: crate::db::details::cover(conn, found.id)
                .unwrap()
                .map(|(_, uuid)| uuid),
            title: found.title,
        })
        .collect()
}

#[test]
fn folders_described_at_once_match_each_described_alone() {
    let l = library();
    let lib = 1;
    let day = folders::create(&l.conn, l.ana, "Day One").unwrap();
    file(&l.conn, lib, day, "dunes.jpg", plain(MB, 2024));
    file(&l.conn, lib, day, "camel.png", plain(MB, 2024));
    let gone = folders::create(&l.conn, l.people, "Gone").unwrap();
    file(&l.conn, lib, gone, "lost.jpg", plain(MB, 2024));
    l.conn
        .execute("UPDATE folder SET deleted_at = 1 WHERE id = ?1", [gone])
        .unwrap();
    tags::add_folder_tag(&l.conn, l.lisbon, "beach").unwrap();
    tags::set_folder_label(&l.conn, l.lisbon, "instagram", "@lisboa").unwrap();
    conn_cover(&l.conn, l.people, l.view);
    conn_cover(&l.conn, l.bob, l.sunset);

    for query in [
        "beach",
        "people",
        "ana",
        "tag:beach",
        "instagram:*",
        ":@ana",
        "path:Library",
        "path:Library beach",
        "status:wip or status:complete",
        "lisbon or ana or bob",
        "is:sorting",
        "-tag:beach",
    ] {
        let expr = parse(query).unwrap();
        let at_once = folders(&l.conn, &expr).unwrap();
        assert!(!at_once.is_empty(), "{query}");
        assert_eq!(at_once, one_by_one(&l.conn, &expr), "{query}");
    }
}

#[test]
fn a_search_through_more_folders_than_sqlite_takes_variables_still_answers() {
    let conn = open();
    let (lib, root) = source(&conn, "D:/library", "Library", SourceKind::Library);
    let big = folders::create(&conn, root, "Big").unwrap();
    conn.execute(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 33000)
         INSERT INTO folder (title, parent_id, created_at) SELECT 'day ' || i, ?1, 0 FROM n",
        [big],
    )
    .unwrap();
    conn.execute("UPDATE folder SET status = 'wip' WHERE id = ?1", [big])
        .unwrap();
    let last: i64 = conn
        .query_row("SELECT MAX(id) FROM folder", [], |r| r.get(0))
        .unwrap();
    file(&conn, lib, big, "first.jpg", plain(MB, 2020));
    file(&conn, lib, last, "last.jpg", plain(MB, 2021));

    assert_eq!(found(&conn, "path:Library/Big"), ["last.jpg", "first.jpg"]);
    assert_eq!(found(&conn, "status:wip"), ["last.jpg", "first.jpg"]);
    assert!(found(&conn, "status:none").is_empty());
    let below = folders(&conn, &parse("path:Library/Big").unwrap()).unwrap();
    assert_eq!(below.len(), 33_000);
    let big = folders(&conn, &parse("path:=Library").unwrap()).unwrap();
    assert_eq!((big[0].count, big[0].own_count), (2, 1));
}

mod timing {
    use super::*;

    #[test]
    #[ignore = "timing: runs alone, one test at a time"]
    fn a_word_twenty_thousand_folders_carry_is_answered_inside_two_seconds() {
        let conn = open();
        let (lib, root) = source(&conn, "D:/library", "Library", SourceKind::Library);
        let trips = folders::create(&conn, root, "Trips").unwrap();
        tags::add_folder_tag(&conn, trips, "trip").unwrap();
        conn.execute_batch(&format!(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
             INSERT INTO folder (title, parent_id, created_at)
             SELECT 'day ' || i, {trips}, 0 FROM n;
             INSERT INTO folder_tag (folder_id, tag_id, source)
             SELECT f.id, t.id, 'manual' FROM folder f, tag t
              WHERE f.parent_id = {trips} AND t.key IS NULL AND t.value = 'trip';
             INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime,
                               kind, added_at)
             SELECT f.id || '-' || n.i, {lib}, f.id, 'IMG_' || n.i || '.jpg', 'jpg', 1, n.i,
                    'image', 1
               FROM folder f, (SELECT 1 AS i UNION ALL SELECT 2) n
              WHERE f.parent_id = {trips};"
        ))
        .unwrap();

        let started = std::time::Instant::now();
        let found = folders(&conn, &parse("trip").unwrap()).unwrap();
        let took = started.elapsed();

        assert_eq!(found.len(), 20_001);
        assert!(found.iter().all(|folder| folder.cover_uuid.is_some()));
        crate::within("search", took, std::time::Duration::from_secs(2));
    }
}
