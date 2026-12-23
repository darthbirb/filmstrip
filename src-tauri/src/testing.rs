//! What the test modules share.

use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::db;

/// A test's own empty folder, `target/test-<area>/<name>`, cleared of what an earlier run left.
pub(crate) fn scratch(area: &str, name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join(format!("test-{area}"))
        .join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// An index in memory, migrated to the current schema.
pub(crate) fn conn() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    db::migrate(&mut conn).unwrap();
    conn
}

/// The file held open as another app holds it, so it cannot be deleted while this lives.
#[cfg(windows)]
pub(crate) fn open_alone(file: &Path) -> std::fs::File {
    use std::os::windows::fs::OpenOptionsExt;
    std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(file)
        .unwrap()
}

/// Has another app open each directory called `name` just before this thread first tries to remove
/// it, and keep it open until `just_before_taking_away` is given something else to do.
#[cfg(windows)]
pub(crate) fn hold_open_as_it_goes(name: &'static str) {
    use std::os::windows::fs::OpenOptionsExt;
    const BACKUP_SEMANTICS: u32 = 0x0200_0000;

    let mut held = None;
    crate::fs::just_before_taking_away(move |at| {
        if at.ends_with(name) {
            held.get_or_insert_with(|| {
                std::fs::OpenOptions::new()
                    .read(true)
                    .share_mode(0)
                    .custom_flags(BACKUP_SEMANTICS)
                    .open(at)
                    .unwrap()
            });
        }
    });
}
