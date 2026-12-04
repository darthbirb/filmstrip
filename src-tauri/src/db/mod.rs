//! Connections and migrations. **All SQL lives under this module** — callers
//! use functions, never queries.

pub mod backup;
pub mod details;
pub mod folders;
pub mod items;
pub mod jobs;
pub mod journal;
pub mod keys;
pub mod recycling;
pub mod search;
pub mod sources;
pub mod suggest;
pub mod tags;
mod upcase;
pub mod vocabulary;

use std::cmp::Ordering;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, Transaction, TransactionBehavior};

use crate::error::{AppError, Reason, Result};

/// Applied in order, never edited once shipped.
pub(crate) const MIGRATIONS: &[(i64, &str)] = &[
    (1, include_str!("migrations/001_initial.sql")),
    (2, include_str!("migrations/002_jobs.sql")),
    (3, include_str!("migrations/003_probed.sql")),
    (4, include_str!("migrations/004_journal.sql")),
    (5, include_str!("migrations/005_trash.sql")),
    (6, include_str!("migrations/006_keys.sql")),
    (7, include_str!("migrations/007_search.sql")),
    (8, include_str!("migrations/008_indexed.sql")),
    (9, include_str!("migrations/009_folder_tag_rev.sql")),
    (10, include_str!("migrations/010_frame.sql")),
    (11, include_str!("migrations/011_expired.sql")),
    (12, include_str!("migrations/012_recycle_bin.sql")),
    (13, include_str!("migrations/013_name_fold.sql")),
    (14, include_str!("migrations/014_journal_subject.sql")),
    (15, include_str!("migrations/015_cached.sql")),
    (16, include_str!("migrations/016_job_payload.sql")),
    (17, include_str!("migrations/017_redo.sql")),
];

type Rewrite = fn(&Connection) -> Result<()>;

/// Rewrites of stored rows that SQL cannot express, applied in order after every SQL migration,
/// so each runs against the latest schema. Never edited once shipped. SCHEMA.md "Migrations".
const DATA_MIGRATIONS: &[(i64, Rewrite)] = &[(1, tags::refold)];

/// The schema this build writes. An index from a later one is not a backup it can restore.
pub fn latest_schema() -> i64 {
    MIGRATIONS.last().map_or(0, |(version, _)| *version)
}

/// A connection with the app's pragmas. One per thread: WAL allows one writer
/// beside any number of readers.
pub fn open(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)?;
    name_collation(&conn)?;
    conn.busy_timeout(Duration::from_secs(20))?;
    // Returns the mode it ended up in, so it has to be queried rather than set.
    let _: String = conn.query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "temp_store", "MEMORY")?;
    conn.pragma_update(None, "cache_size", -32_000i64)?;
    Ok(conn)
}

/// A transaction holding the write lock from its first statement, so another connection's write
/// makes it wait out the busy timeout instead of refusing it. DECISIONS.md "Background work".
#[expect(clippy::disallowed_methods)]
pub fn begin(conn: &Connection) -> Result<Transaction<'_>> {
    Ok(Transaction::new_unchecked(
        conn,
        TransactionBehavior::Immediate,
    )?)
}

/// Runs `work` in a transaction from `begin`, committed only if it succeeds.
pub fn in_transaction<T>(
    conn: &Connection,
    work: impl FnOnce(&Connection) -> Result<T>,
) -> Result<T> {
    let tx = begin(conn)?;
    let out = work(&tx)?;
    tx.commit()?;
    Ok(out)
}

/// **Foreign keys are off for the duration, and restored on every exit path.**
/// DEVELOPMENT.md "Gotchas".
pub fn migrate(conn: &mut Connection) -> Result<()> {
    name_collation(conn)?;
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    let result = migrate_inner(conn);
    // Not pragma_update: its name check can read the file, and so mask the migration's error.
    let restored = conn.execute_batch("PRAGMA foreign_keys=ON");
    result?;
    Ok(restored?)
}

fn migrate_inner(conn: &mut Connection) -> Result<()> {
    conn.execute_batch("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);")?;
    let current: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_version",
        [],
        |r| r.get(0),
    )?;

    for (version, sql) in MIGRATIONS {
        if *version <= current {
            continue;
        }
        let tx = begin(conn)?;
        if let Err(err) = tx.execute_batch(sql) {
            drop(tx);
            return Err(clash_behind(conn, err));
        }
        tx.execute(
            "INSERT INTO schema_version (version) VALUES (?1)",
            [version],
        )?;
        tx.commit()?;
    }

    conn.execute_batch("CREATE TABLE IF NOT EXISTS data_version (version INTEGER NOT NULL);")?;
    let current: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM data_version",
        [],
        |r| r.get(0),
    )?;
    for (version, rewrite) in DATA_MIGRATIONS {
        if *version <= current {
            continue;
        }
        let tx = begin(conn)?;
        rewrite(&tx)?;
        tx.execute("INSERT INTO data_version (version) VALUES (?1)", [version])?;
        tx.commit()?;
    }
    Ok(())
}

/// A migration's unique index refused two names `NAME_FOLD` calls one: the two, and where, so the
/// refusal names them. Anything else is the error it was.
fn clash_behind(conn: &Connection, err: rusqlite::Error) -> AppError {
    if err.sqlite_error_code() != Some(rusqlite::ErrorCode::ConstraintViolation) {
        return err.into();
    }
    match name_clash(conn) {
        Ok(Some(reason)) => {
            eprintln!("{err} (said as: {reason})");
            AppError::refused(reason)
        }
        _ => err.into(),
    }
}

/// The first two names in one folder that `NAME_FOLD` calls one, among the rows that hold a name.
/// **Folders before items**, in the order migration 13 builds their indexes, so the pair named is
/// the one that refused it.
fn name_clash(conn: &Connection) -> Result<Option<Reason>> {
    for sql in [
        "SELECT parent_id, title FROM folder WHERE deleted_at IS NULL AND parent_id IS NOT NULL
          ORDER BY parent_id, title COLLATE NAME_FOLD, id",
        "SELECT folder_id, disk_name FROM item WHERE trashed_at IS NULL
          ORDER BY folder_id, disk_name COLLATE NAME_FOLD, id",
    ] {
        let mut stmt = conn.prepare(sql)?;
        let mut rows = stmt.query([])?;
        let mut last: Option<(i64, String)> = None;
        while let Some(row) = rows.next()? {
            let (folder, name): (i64, String) = (row.get(0)?, row.get(1)?);
            if let Some((was, first)) = last
                && was == folder
                && compare_names(&first, &name) == Ordering::Equal
            {
                return Ok(Some(Reason::NameClash {
                    path: sources::place_path(conn, folder)?,
                    first,
                    second: name,
                }));
            }
            last = Some((folder, name));
        }
    }
    Ok(None)
}

/// Registers `NAME_FOLD`, the comparison every folder title and file name is matched with.
/// **Every connection that reads or writes `folder` or `item` needs it**, or SQLite refuses the
/// statement: `open` and `migrate` register it. SCHEMA.md "Uniqueness".
pub(crate) fn name_collation(conn: &Connection) -> Result<()> {
    conn.create_collation(NAME_FOLD, compare_names)?;
    Ok(())
}

const NAME_FOLD: &str = "NAME_FOLD";

/// Orders names through NTFS's upcase table, unit by unit: equal only when NTFS calls them one
/// name, so no two names a directory can hold side by side are ever matched together.
/// DECISIONS.md "Names as NTFS compares them".
fn compare_names(a: &str, b: &str) -> Ordering {
    a.chars()
        .map(upcase::upcase)
        .cmp(b.chars().map(upcase::upcase))
}

/// Fold the write-ahead log back into the one file. A closed library is a
/// single file, safe to copy.
pub fn checkpoint(conn: &Connection) -> Result<()> {
    conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
    Ok(())
}

/// Folds a tag or label term: lowercase, trimmed, one space between its words. **Folder titles
/// never go through this** — a title keeps the case it was typed in. SCHEMA.md "Tags and labels".
pub fn fold(text: &str) -> String {
    text.to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Another connection holding the write lock on the index at `path`, as a claiming worker does,
/// let go only once SQLite makes `waiting` wait for it. `waiting` refused at once, without
/// waiting, finds the lock still held.
#[cfg(test)]
pub(crate) fn hold_write_lock(path: &Path, waiting: &mut Connection) {
    use std::cell::RefCell;

    thread_local! {
        static HELD: RefCell<Option<Connection>> = const { RefCell::new(None) };
    }
    fn release(_: i32) -> bool {
        HELD.with_borrow_mut(|held| held.take())
            .map(|other| other.execute_batch("COMMIT").unwrap())
            .is_some()
    }

    let other = open(path).unwrap();
    other.execute_batch("BEGIN IMMEDIATE").unwrap();
    HELD.set(Some(other));
    waiting.busy_handler(Some(release)).unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_compare_as_ntfs_compares_them() {
        for (a, b) in [
            ("Ägypten", "ägypten"),
            ("ΑΘΗΝΑ", "αθηνα"),
            ("Москва", "МОСКВА"),
            ("a", "A"),
            ("\u{1F80}", "\u{1F88}"),
        ] {
            assert_eq!(compare_names(a, b), Ordering::Equal, "{a} and {b}");
        }
        for (a, b) in [
            ("straße", "STRASSE"),
            ("\u{212A}", "k"),
            ("\u{10428}", "\u{10400}"),
            ("kız", "kiz"),
            ("5µm", "5μm"),
            ("ιος", "ΙΟΣ"),
        ] {
            assert_ne!(compare_names(a, b), Ordering::Equal, "{a} and {b}");
        }
    }

    #[test]
    fn migrating_twice_changes_nothing() {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn).unwrap();
        migrate(&mut conn).unwrap();

        let applied: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(applied, MIGRATIONS.len() as i64);
        let rewritten: i64 = conn
            .query_row("SELECT COUNT(*) FROM data_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rewritten, DATA_MIGRATIONS.len() as i64);
    }

    #[test]
    fn migration_10_leaves_a_populated_library_as_it_was_with_no_frame_read() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE schema_version (version INTEGER NOT NULL);")
            .unwrap();
        for (version, sql) in MIGRATIONS.iter().filter(|(version, _)| *version < 10) {
            conn.execute_batch(sql).unwrap();
            conn.execute("INSERT INTO schema_version VALUES (?1)", [version])
                .unwrap();
        }
        let source = sources::add(
            &conn,
            Path::new("D:/library"),
            "Library",
            sources::SourceKind::Library,
        )
        .unwrap();
        conn.execute(
            "INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime, kind,
                               width, height, duration_ms, codec, bitrate, added_at, probed_at)
             VALUES ('u', ?1, ?2, 'clip.mp4', 'mp4', 9, 1, 'video',
                     1920, 1080, 12000, 'h264', 8000000, 2, 3)",
            [
                source.id,
                folders::source_root_folder(&conn, source.id).unwrap(),
            ],
        )
        .unwrap();

        migrate(&mut conn).unwrap();

        let (read_at, codec, frame): (Option<i64>, String, Option<i64>) = conn
            .query_row(
                "SELECT probed_at, codec, frame_us FROM item WHERE uuid = 'u'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(
            read_at,
            Some(3),
            "a file read before keeps that it was read"
        );
        assert_eq!(codec, "h264");
        assert_eq!(frame, None);
    }

    #[test]
    fn migration_12_keeps_a_populated_trash_and_its_next_look_retires_what_has_no_bin_record() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE schema_version (version INTEGER NOT NULL);")
            .unwrap();
        for (version, sql) in MIGRATIONS.iter().filter(|(version, _)| *version < 12) {
            conn.execute_batch(sql).unwrap();
            conn.execute("INSERT INTO schema_version VALUES (?1)", [version])
                .unwrap();
        }
        let source = sources::add(
            &conn,
            Path::new("D:/library"),
            "Library",
            sources::SourceKind::Library,
        )
        .unwrap();
        conn.execute(
            "INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime, kind,
                               added_at, trashed_at)
             VALUES ('u', ?1, ?2, 'pyramid.jpg', 'jpg', 9, 1, 'image', 2, 3)",
            [
                source.id,
                folders::source_root_folder(&conn, source.id).unwrap(),
            ],
        )
        .unwrap();
        let id = conn.last_insert_rowid();
        tags::add_item_tag(&conn, id, "dusk").unwrap();
        conn.execute_batch(
            "INSERT INTO expired (item_id, disk_name, folder_id, days, bytes, expired_at)
             VALUES (99, 'sphinx.jpg', 1, 30, NULL, 4);
             INSERT INTO setting (key, value) VALUES ('expiry_refused', '[]');",
        )
        .unwrap();

        migrate(&mut conn).unwrap();

        let binned: (Option<i64>, Option<String>, Option<String>) = conn
            .query_row(
                "SELECT trashed_at, bin_path, bin_file FROM item WHERE id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(binned, (Some(3), None, None));
        let left: (i64, i64) = conn
            .query_row(
                "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'expired'),
                        (SELECT COUNT(*) FROM setting WHERE key = 'expiry_refused')",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(left, (0, 0));

        assert_eq!(crate::fs::trash::look_in_bin(&conn).unwrap().retired, 1);
        assert!(!items::is_trashed(&conn, id).unwrap());
        let kept = tags::item_effective_tags(&conn, id).unwrap();
        assert!(kept.iter().any(|tag| tag.value == "dusk"));
    }

    #[test]
    fn migration_14_indexes_a_journal_written_before_it_so_an_emptied_file_still_leaves_it() {
        let mut conn = Connection::open_in_memory().unwrap();
        name_collation(&conn).unwrap();
        conn.execute_batch("CREATE TABLE schema_version (version INTEGER NOT NULL);")
            .unwrap();
        for (version, sql) in MIGRATIONS.iter().filter(|(version, _)| *version < 14) {
            conn.execute_batch(sql).unwrap();
            conn.execute("INSERT INTO schema_version VALUES (?1)", [version])
                .unwrap();
        }
        // Written as the journal of then held them, before later migrations gave it columns.
        let write = |batch: &str, op: &str, row: &str| {
            conn.execute(
                "INSERT INTO journal (batch_id, op, forward, inverse, created_at)
                 VALUES (?1, ?2, ?3, ?3, 0)",
                [batch, op, row],
            )
            .unwrap();
        };
        let deleted = journal::new_batch();
        write(&deleted, journal::ITEM_TRASH, r#"{"itemId":5}"#);
        write(
            &deleted,
            journal::FOLDER_DELETE,
            r#"{"folderId":9,"retiredAt":1}"#,
        );
        let tagged = journal::new_batch();
        write(
            &tagged,
            journal::ITEMS_TAG,
            r#"{"tagId":1,"value":"dusk","itemIds":[5,6]}"#,
        );

        migrate(&mut conn).unwrap();
        let indexed: i64 = conn
            .query_row("SELECT COUNT(*) FROM journal_subject", [], |r| r.get(0))
            .unwrap();
        assert_eq!(indexed, 4);
        journal::drop_item(&conn, 5).unwrap();

        assert!(journal::batch(&conn, &deleted).unwrap().is_empty());
        let left: journal::ItemsTagged =
            serde_json::from_value(journal::batch(&conn, &tagged).unwrap()[0].inverse.clone())
                .unwrap();
        assert_eq!(left.item_ids, [6]);
    }

    #[test]
    fn migration_17_leaves_a_journal_written_before_it_undoable_with_nothing_to_redo() {
        let mut conn = Connection::open_in_memory().unwrap();
        name_collation(&conn).unwrap();
        conn.execute_batch("CREATE TABLE schema_version (version INTEGER NOT NULL);")
            .unwrap();
        for (version, sql) in MIGRATIONS.iter().filter(|(version, _)| *version < 17) {
            conn.execute_batch(sql).unwrap();
            conn.execute("INSERT INTO schema_version VALUES (?1)", [version])
                .unwrap();
        }
        let older = journal::new_batch();
        let newer = journal::new_batch();
        for (batch, row) in [(&older, r#"{"itemId":5}"#), (&newer, r#"{"itemId":6}"#)] {
            conn.execute(
                "INSERT INTO journal (batch_id, op, forward, inverse, created_at)
                 VALUES (?1, ?2, ?3, ?3, 0)",
                [batch.as_str(), journal::ITEM_TRASH, row],
            )
            .unwrap();
        }

        migrate(&mut conn).unwrap();
        let undone: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM journal WHERE undone IS NOT NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(undone, 0);
        assert_eq!(journal::latest_batch(&conn).unwrap(), Some(newer.clone()));
        assert_eq!(journal::batch(&conn, &older).unwrap().len(), 1);
        assert_eq!(journal::batch(&conn, &newer).unwrap().len(), 1);
        assert_eq!(journal::latest_undone(&conn).unwrap(), None);
    }

    /// An index at schema 12 holding the source Pictures, with its id and its root folder's.
    fn at_schema_12() -> (Connection, i64, i64) {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE schema_version (version INTEGER NOT NULL);")
            .unwrap();
        for (version, sql) in MIGRATIONS.iter().filter(|(version, _)| *version < 13) {
            conn.execute_batch(sql).unwrap();
            conn.execute("INSERT INTO schema_version VALUES (?1)", [version])
                .unwrap();
        }
        let source = sources::add(
            &conn,
            Path::new("D:/Pictures"),
            "Pictures",
            sources::SourceKind::Library,
        )
        .unwrap();
        let root = folders::source_root_folder(&conn, source.id).unwrap();
        (conn, source.id, root)
    }

    fn add_folders(conn: &Connection, source: i64, parent: i64, titles: [&str; 2]) {
        for title in titles {
            conn.execute(
                "INSERT INTO folder (source_id, parent_id, title, created_at) VALUES (?1, ?2, ?3, 0)",
                rusqlite::params![source, parent, title],
            )
            .unwrap();
        }
    }

    #[test]
    fn migration_13_refused_by_two_folders_that_fold_together_names_them_and_changes_nothing() {
        let (mut conn, source, root) = at_schema_12();
        add_folders(&conn, source, root, ["Ägypten", "ägypten"]);

        let err = migrate(&mut conn).unwrap_err();

        assert_eq!(
            Reason::of(&err),
            Reason::NameClash {
                path: vec!["Pictures".into()],
                first: "Ägypten".into(),
                second: "ägypten".into(),
            }
        );
        let version: i64 = conn
            .query_row("SELECT MAX(version) FROM schema_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, 12);
    }

    #[test]
    fn migration_13_refused_by_folders_and_files_alike_names_the_folders_it_failed_on() {
        let (mut conn, source, root) = at_schema_12();
        add_folders(&conn, source, root, ["Ägypten", "ägypten"]);
        for (uuid, name) in [("a", "Ägypten.jpg"), ("b", "ägypten.jpg")] {
            conn.execute(
                "INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime,
                                   kind, added_at)
                 VALUES (?1, ?2, ?3, ?4, 'jpg', 9, 1, 'image', 2)",
                rusqlite::params![uuid, source, root, name],
            )
            .unwrap();
        }

        let err = migrate(&mut conn).unwrap_err();

        assert_eq!(
            Reason::of(&err),
            Reason::NameClash {
                path: vec!["Pictures".into()],
                first: "Ägypten".into(),
                second: "ägypten".into(),
            }
        );
    }

    #[test]
    fn a_failed_migration_returns_its_own_error_with_foreign_keys_back_on() {
        use std::io::{Read, Write};

        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-db/garbled");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("library.db");
        let writer = Connection::open(&path).unwrap();
        writer
            .execute_batch("CREATE TABLE t (x INTEGER); BEGIN IMMEDIATE;")
            .unwrap();
        let mut conn = Connection::open(&path).unwrap();
        let mut garble = Some(path.clone());
        conn.busy_handler(Some(move |_| {
            if let Some(path) = garble.take() {
                let _ = std::fs::OpenOptions::new()
                    .write(true)
                    .open(path)
                    .and_then(|mut file| file.write_all(&[0xAB; 100]));
            }
            false
        }))
        .unwrap();

        let err = migrate(&mut conn).unwrap_err();

        let mut header = [0u8; 100];
        std::fs::File::open(&path)
            .and_then(|mut file| file.read_exact(&mut header))
            .unwrap();
        assert_eq!(header, [0xAB; 100], "the busy handler garbled the header");

        assert!(
            matches!(
                &err,
                crate::error::AppError::Db(e)
                    if e.sqlite_error_code() == Some(rusqlite::ErrorCode::DatabaseBusy)
            ),
            "the migration's own error, not the closing pragma's: {err}"
        );
        let on: i64 = conn
            .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
            .unwrap();
        assert_eq!(on, 1);
    }

    #[test]
    fn an_item_cannot_exist_outside_a_folder() {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn).unwrap();

        let sql = "INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime, kind, added_at)
                   VALUES ('u', 1, NULL, 'a.jpg', 'jpg', 1, 0, 'image', 0)";
        assert!(
            conn.execute(sql, []).is_err(),
            "folder_id is NOT NULL by design"
        );
    }
}
