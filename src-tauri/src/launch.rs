//! Opening the index before the window, and what a launch that fails says before the app exits.
//! DECISIONS.md "A launch that fails says why".

use std::path::Path;

use rusqlite::Connection;
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::error::{AppError, Reason};
use crate::{db, fs, jobs};

/// What failed before the window opened, and the step it failed in.
#[derive(Debug)]
pub struct Failure {
    step: Step,
    err: AppError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    Index,
    Start,
}

impl From<AppError> for Failure {
    fn from(err: AppError) -> Self {
        Failure {
            step: Step::Start,
            err,
        }
    }
}

impl From<tauri::Error> for Failure {
    fn from(err: tauri::Error) -> Self {
        AppError::from(err).into()
    }
}

/// The index at `path`, brought up to date and its interrupted work settled. A failed migration
/// leaves it as it was, so the next launch tries again.
pub fn open_index(path: &Path) -> Result<Connection, Failure> {
    let open = || -> crate::error::Result<Connection> {
        let mut conn = db::open(path)?;
        db::migrate(&mut conn)?;
        jobs::abandon_exports(&conn)?;
        db::jobs::requeue_running(&conn)?;
        jobs::forget_asked(&conn)?;
        jobs::settle_deletes(&conn)?;
        jobs::enqueue_index(&conn)?;
        fs::trash::settle_unfinished_send(&conn)?;
        if let Err(err) = db::journal::prune(&conn) {
            eprintln!("journal: not pruned: {err}");
        }
        Ok(conn)
    };
    open().map_err(|err| Failure {
        step: Step::Index,
        err,
    })
}

const TITLE: &str = "Filmstrip Could Not Start";

/// What the message box says: what failed, then its reason's sentence, never the error's own
/// words, which go to the log.
pub fn said(failure: &Failure) -> String {
    let what = match failure.step {
        Step::Index => "Filmstrip could not open its index.",
        Step::Start => "Filmstrip could not start.",
    };
    format!("{what} {}", sentence(&Reason::of(&failure.err)))
}

/// The reasons a launch can meet, worded as `reasonSentence` words them in the interface: each is
/// in `tests/fixtures/reason-sentences.json`, which both sides are tested against.
fn sentence(reason: &Reason) -> String {
    match reason {
        Reason::Busy => "The index is busy. Try again in a moment.".into(),
        Reason::PermissionDenied => "Windows refused access.".into(),
        Reason::InUse => "It is open in another app.".into(),
        Reason::DiskFull => "The disk is full.".into(),
        Reason::NameClash {
            path,
            first,
            second,
        } => format!("{first} and {second} are one name in {}.", path.join(" › ")),
        _ => "Something went wrong.".into(),
    }
}

/// Says why in a native message box, and exits once it is closed.
pub fn refuse(app: &AppHandle, failure: &Failure) {
    let handle = app.clone();
    app.dialog()
        .message(said(failure))
        .title(TITLE)
        .kind(MessageDialogKind::Error)
        .show(move |_| handle.exit(1));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    use crate::db::{folders, sources};

    fn scratch(name: &str) -> std::path::PathBuf {
        crate::testing::scratch("db/launch", name).join("library.db")
    }

    /// An index at schema 12, which matched names by folding ASCII only, holding a retired
    /// `Ägypten.jpg` beside a live `ägypten.jpg` in Pictures › Trips.
    fn written_before_name_fold(path: &Path) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch("CREATE TABLE schema_version (version INTEGER NOT NULL);")
            .unwrap();
        for (version, sql) in db::MIGRATIONS.iter().filter(|(version, _)| *version < 13) {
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
        conn.execute(
            "INSERT INTO folder (source_id, parent_id, title, created_at) VALUES (?1, ?2, 'Trips', 0)",
            [source.id, root],
        )
        .unwrap();
        let trips = conn.last_insert_rowid();
        for (uuid, name, deleted_at) in [("a", "Ägypten.jpg", Some(5)), ("b", "ägypten.jpg", None)]
        {
            conn.execute(
                "INSERT INTO item (uuid, source_id, folder_id, disk_name, ext, size_bytes, mtime,
                                   kind, added_at, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, 'jpg', 9, 1, 'image', 2, ?5)",
                rusqlite::params![uuid, source.id, trips, name, deleted_at],
            )
            .unwrap();
        }
    }

    fn schema(path: &Path) -> (i64, i64) {
        let conn = Connection::open(path).unwrap();
        conn.query_row(
            "SELECT (SELECT MAX(version) FROM schema_version), (SELECT COUNT(*) FROM item)",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap()
    }

    #[test]
    fn an_index_holding_two_names_that_fold_together_is_said_and_left_as_it_was() {
        let path = scratch("name-clash");
        written_before_name_fold(&path);

        for _ in 0..2 {
            let failure = open_index(&path).unwrap_err();
            assert_eq!(
                Reason::of(&failure.err),
                Reason::NameClash {
                    path: vec!["Pictures".into(), "Trips".into()],
                    first: "Ägypten.jpg".into(),
                    second: "ägypten.jpg".into(),
                }
            );
            assert_eq!(
                said(&failure),
                "Filmstrip could not open its index. \
                 Ägypten.jpg and ägypten.jpg are one name in Pictures › Trips."
            );
            assert_eq!(schema(&path), (12, 2), "nothing in the index changed");
        }
    }

    fn one_act_too_many(conn: &Connection) -> Vec<String> {
        let tx = db::begin(conn).unwrap();
        let acts = (0..=db::journal::KEPT_ACTS)
            .map(|item_id| {
                let act = db::journal::new_batch();
                db::journal::record_item_move(&tx, &act, item_id, 1, 2).unwrap();
                act
            })
            .collect();
        tx.commit().unwrap();
        acts
    }

    #[test]
    fn a_launch_prunes_the_journal_to_the_acts_it_keeps() {
        let path = scratch("prune");
        let conn = open_index(&path).unwrap();
        let acts = one_act_too_many(&conn);
        drop(conn);

        let conn = open_index(&path).unwrap();
        let left: i64 = conn
            .query_row("SELECT COUNT(DISTINCT batch_id) FROM journal", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(left, db::journal::KEPT_ACTS);
        assert!(db::journal::batch(&conn, &acts[0]).unwrap().is_empty());
        assert_eq!(db::journal::batch(&conn, &acts[1]).unwrap().len(), 1);
    }

    #[test]
    fn a_launch_forgets_what_a_delete_left_to_a_question_in_the_window_before() {
        let path = scratch("forget-asked");
        let conn = open_index(&path).unwrap();
        let job_id = jobs::enqueue_trash(&conn, &[1, 2], 2).unwrap();
        drop(conn);

        let conn = open_index(&path).unwrap();
        let asked = |conn: &Connection| -> i64 {
            conn.query_row(
                "SELECT json_extract(payload, '$.asked') FROM job WHERE id = ?1",
                [job_id],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert_eq!(asked(&conn), 0);
        db::jobs::enqueue(&conn, jobs::kinds::TRASH, "not json", 0).unwrap();
        assert_eq!(jobs::forget_asked(&conn).unwrap(), 0);
    }

    #[test]
    fn a_launch_settles_a_selection_s_delete_left_on_the_queue_before_anything_walks() {
        for kind in [jobs::kinds::TRASH, jobs::kinds::FOR_GOOD] {
            let path = scratch(&format!("settle-{kind}"));
            let conn = open_index(&path).unwrap();
            let stored = serde_json::json!({ "batchId": "b", "itemIds": [1, 2], "whole": 2 });
            let job_id = db::jobs::enqueue(&conn, kind, &stored.to_string(), 0).unwrap();
            db::jobs::enqueue(&conn, kind, "not json", 0).unwrap();
            drop(conn);

            let conn = open_index(&path).unwrap();
            let settled: (bool, i64, i64) = conn
                .query_row(
                    "SELECT json_extract(payload, '$.relaunched'),
                            json_extract(payload, '$.tried'),
                            json_extract(payload, '$.gone')
                       FROM job WHERE id = ?1",
                    [job_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .unwrap();
            assert_eq!(
                settled,
                (true, 2, 2),
                "neither file is in the index: {kind}"
            );
        }
    }

    #[test]
    fn a_launch_settles_a_folder_delete_left_on_the_queue_before_anything_walks() {
        let path = scratch("settle-folder");
        let conn = open_index(&path).unwrap();
        let folder = serde_json::json!({
            "batchId": "b", "folderId": 7, "contents": { "kind": "trash" }, "name": "Trips",
            "whole": 2, "known": { "made": 1, "directories": [], "itemIds": [1, 2], "files": {},
            "relaunched": false },
        });
        let kind = jobs::kinds::DELETE_FOLDER;
        let job_id = db::jobs::enqueue(&conn, kind, &folder.to_string(), 0).unwrap();
        db::jobs::enqueue(&conn, kind, "not json", 0).unwrap();
        drop(conn);

        let conn = open_index(&path).unwrap();
        let settled: (bool, i64, String) = conn
            .query_row(
                "SELECT json_extract(payload, '$.known.relaunched'),
                        json_extract(payload, '$.gone'),
                        json_extract(payload, '$.known.itemIds')
                   FROM job WHERE id = ?1",
                [job_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(settled, (true, 2, "[]".into()), "no file is in the index");
    }

    #[test]
    fn a_launch_whose_journal_cannot_be_pruned_still_opens() {
        let path = scratch("prune-fails");
        let conn = open_index(&path).unwrap();
        let acts = one_act_too_many(&conn);
        db::jobs::enqueue(&conn, jobs::kinds::MOVE, "not json", 0).unwrap();
        assert!(db::journal::prune(&conn).is_err());
        drop(conn);

        let conn = open_index(&path).unwrap();
        assert_eq!(db::journal::batch(&conn, &acts[0]).unwrap().len(), 1);
    }

    #[derive(serde::Deserialize)]
    struct Shared {
        reason: Reason,
        sentence: String,
    }

    #[test]
    fn a_launch_words_each_reason_as_the_interface_does() {
        let text = include_str!("../../tests/fixtures/reason-sentences.json");
        let shared: Vec<Shared> = serde_json::from_str(text).unwrap();
        let kinds: BTreeSet<String> = shared
            .iter()
            .map(|one| {
                let reason = serde_json::to_value(&one.reason).unwrap();
                reason["kind"].as_str().unwrap().to_owned()
            })
            .collect();
        let worded = [
            "busy",
            "permissionDenied",
            "inUse",
            "diskFull",
            "nameClash",
            "other",
        ];
        assert_eq!(kinds, worded.map(String::from).into());
        for one in shared {
            assert_eq!(sentence(&one.reason), one.sentence, "{:?}", one.reason);
        }
    }

    #[test]
    fn a_launch_failure_is_said_in_fixed_words_never_the_error_s_own() {
        let index = |err| Failure {
            step: Step::Index,
            err,
        };
        let busy = AppError::Db(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY),
            Some("database is locked".into()),
        ));
        assert_eq!(
            said(&index(busy)),
            "Filmstrip could not open its index. The index is busy. Try again in a moment."
        );
        let held = AppError::Io(std::io::Error::from_raw_os_error(32));
        assert_eq!(
            said(&index(held)),
            "Filmstrip could not open its index. It is open in another app."
        );
        let denied = AppError::Io(std::io::Error::from_raw_os_error(5));
        assert_eq!(
            said(&denied.into()),
            "Filmstrip could not start. Windows refused access."
        );
        let odd = AppError::invalid("journal row 12 does not read: expected value");
        assert_eq!(
            said(&odd.into()),
            "Filmstrip could not start. Something went wrong."
        );
    }
}
