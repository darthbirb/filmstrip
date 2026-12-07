use super::sources::{AddOutcome, register_source};
use super::*;
use crate::db;
use crate::db::items::{self, Sort};
use crate::db::sources::{self, SourceKind};
use std::collections::BTreeSet;

pub(super) fn scratch(name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target/test-commands")
        .join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// A stand-in for the app folder, so no test goes near the real one.
pub(super) fn app_dir(base: &Path) -> PathBuf {
    let dir = base.join("app");
    std::fs::create_dir_all(dir.join("data")).unwrap();
    dir
}

pub(super) fn conn() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    db::migrate(&mut conn).unwrap();
    conn
}

pub(super) fn register(conn: &Connection, dir: &Path, app: &Path) -> Result<AddOutcome> {
    register_source(conn, dir.to_str().unwrap(), SourceKind::Library, None, app)
}

fn cached_row(uuid: &str, kind: &str, thumbed: bool, scrubbed: bool) -> ItemRow {
    ItemRow {
        id: 1,
        uuid: uuid.into(),
        folder_id: 1,
        disk_name: "a.mp4".into(),
        ext: "mp4".into(),
        kind: kind.into(),
        size_bytes: 1,
        mtime: 0,
        width: None,
        height: None,
        duration_ms: Some(12_000),
        favorite: false,
        thumb: None,
        scrub: None,
        thumbed,
        scrubbed,
    }
}

#[test]
fn a_row_carries_its_thumbnail_as_the_index_records_it_without_looking_in_the_cache() {
    let thumbs = scratch("thumbnails").join("thumbs");
    let unrecorded = thumbs.join(paths::thumb_rel("99887766"));
    std::fs::create_dir_all(unrecorded.parent().unwrap()).unwrap();
    std::fs::write(&unrecorded, "webp").unwrap();

    let rows = with_thumbnails(
        vec![
            cached_row("abcdef12", "image", true, false),
            cached_row("99887766", "image", false, false),
        ],
        &thumbs,
    );
    let recorded = thumbs.join(paths::thumb_rel("abcdef12"));
    assert_eq!(
        rows[0].thumb.as_deref(),
        Some(recorded.to_string_lossy().as_ref())
    );
    assert_eq!(rows[1].thumb, None);
}

#[test]
fn a_video_row_carries_its_scrub_frames_as_the_index_records_them() {
    let thumbs = scratch("scrub-frames").join("thumbs");
    let unrecorded = thumbs.join(paths::frames_rel("99887766"));
    std::fs::create_dir_all(unrecorded.parent().unwrap()).unwrap();
    std::fs::write(&unrecorded, "webp").unwrap();

    let rows = with_thumbnails(
        vec![
            cached_row("abcdef12", "video", true, true),
            cached_row("99887766", "video", true, false),
            cached_row("a1b2c3d4", "image", true, true),
        ],
        &thumbs,
    );
    let made = thumbs.join(paths::frames_rel("abcdef12"));
    assert_eq!(
        rows[0].scrub,
        Some(Scrub {
            path: made.to_string_lossy().into_owned(),
            frames: scrub::FRAMES,
        })
    );
    assert_eq!(rows[1].scrub, None, "not recorded yet");
    assert_eq!(rows[2].scrub, None, "only a video scrubs");
}

/// Tauri finds a command by name and an argument by its camelCase key, and
/// nothing checks either until a call fails at runtime.
#[test]
fn every_command_is_registered_and_wrapped_with_matching_arguments() {
    let declared = declared_commands(&command_files());
    let registered = registered_commands(include_str!("../lib.rs"));
    let invoked = invocations(include_str!("../../../src/ipc/commands.ts"));

    let names: BTreeSet<String> = declared.iter().map(|(name, _)| name.clone()).collect();
    let invoked_names: BTreeSet<String> = invoked.iter().map(|(name, _)| name.clone()).collect();
    assert_eq!(
        registered, names,
        "lib.rs registers every command, and nothing else"
    );
    assert_eq!(
        invoked_names, names,
        "src/ipc/commands.ts wraps every command, and nothing else"
    );

    for (name, args) in &declared {
        let (_, payload) = invoked.iter().find(|(invoked, _)| invoked == name).unwrap();
        for key in args.iter().map(|arg| camel(arg)) {
            let sent = payload
                .split(|c: char| !c.is_alphanumeric())
                .any(|word| word == key);
            assert!(sent, "{name} is invoked without `{key}`");
        }
    }
}

fn command_files() -> String {
    std::fs::read_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/commands"))
        .unwrap()
        .map(|entry| std::fs::read_to_string(entry.unwrap().path()).unwrap())
        .collect()
}

/// Each command's name and its arguments, `state` aside.
fn declared_commands(source: &str) -> Vec<(String, Vec<String>)> {
    let marker = concat!("#[tauri", "::command]");
    source
        .split(marker)
        .skip(1)
        .map(|chunk| {
            let (name, rest) = chunk.split_once("fn ").unwrap().1.split_once('(').unwrap();
            let params = rest.split_once(')').unwrap().0;
            let args = params
                .split(',')
                .filter_map(|param| param.split_once(':'))
                .map(|(arg, _)| arg.trim().to_string())
                .filter(|arg| arg != "state" && arg != "app")
                .collect();
            (name.trim().to_string(), args)
        })
        .collect()
}

fn registered_commands(lib: &str) -> BTreeSet<String> {
    let list = lib.split_once("generate_handler![").unwrap().1;
    list.split_once(']')
        .unwrap()
        .0
        .split(',')
        .map(|name| name.trim().rsplit("::").next().unwrap().to_string())
        .filter(|name| !name.is_empty())
        .collect()
}

/// Each `invoke<T>("name", …)` line, as the name and the rest of its line.
fn invocations(wrappers: &str) -> Vec<(String, String)> {
    wrappers
        .lines()
        .filter_map(|line| {
            let call = line.split_once("invoke<")?.1.split_once("(\"")?.1;
            let (name, rest) = call.split_once('"')?;
            Some((name.to_string(), rest.to_string()))
        })
        .collect()
}

fn camel(snake: &str) -> String {
    let mut out = String::new();
    let mut upper = false;
    for c in snake.chars() {
        match c {
            '_' => upper = true,
            c if upper => {
                out.extend(c.to_uppercase());
                upper = false;
            }
            c => out.push(c),
        }
    }
    out
}

mod timing {
    use super::*;

    #[test]
    #[ignore = "timing: runs alone, one test at a time"]
    fn forty_thousand_in_one_folder_are_listed_with_their_thumbnails_well_inside_a_second() {
        let base = scratch("timing-listing");
        let library = base.join("library");
        std::fs::create_dir_all(&library).unwrap();
        let thumbs = base.join("thumbs");
        let conn = conn();
        let source = sources::add(&conn, &library, "Library", SourceKind::Library).unwrap();
        let root: i64 = conn
            .query_row(
                "SELECT id FROM folder WHERE source_id = ?1 AND parent_id IS NULL",
                [source.id],
                |r| r.get(0),
            )
            .unwrap();
        conn.execute(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 40000)
             INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime,
                               kind, added_at, duration_ms, thumbed, scrubbed)
             SELECT printf('%08x', i), ?1, ?2, i || '.jpg', 'jpg', 1000, i,
                    CASE WHEN i % 10 = 0 THEN 'video' ELSE 'image' END, 1,
                    CASE WHEN i % 10 = 0 THEN 12000 END, i % 2, i % 10 = 0
               FROM n",
            rusqlite::params![source.id, root],
        )
        .unwrap();

        let started = std::time::Instant::now();
        let rows = with_thumbnails(
            items::in_folder_sorted(&conn, root, &Sort::default()).unwrap(),
            &thumbs,
        );
        let took = started.elapsed();

        assert_eq!(rows.len(), 40_000);
        assert_eq!(
            rows.iter().filter(|row| row.thumb.is_some()).count(),
            20_000
        );
        assert_eq!(rows.iter().filter(|row| row.scrub.is_some()).count(), 4_000);
        crate::within("listing", took, std::time::Duration::from_millis(500));
    }
}
