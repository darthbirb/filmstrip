//! What the test modules share.

use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::time::{Duration, Instant};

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

/// The file held open as another app holds it, so it cannot be deleted while this lives, once no
/// other program has it open, as one can for a moment while it is new.
#[cfg(windows)]
pub(crate) fn open_alone(file: &Path) -> std::fs::File {
    open_alone_within(file, Duration::from_secs(5)).unwrap()
}

#[cfg(windows)]
fn open_alone_within(file: &Path, passing: Duration) -> std::io::Result<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Foundation::ERROR_SHARING_VIOLATION;

    let until = Instant::now() + passing;
    let mut alone = std::fs::OpenOptions::new();
    alone.read(true).share_mode(0);
    loop {
        match alone.open(file) {
            Err(err)
                if err.raw_os_error() == Some(ERROR_SHARING_VIOLATION as i32)
                    && Instant::now() < until =>
            {
                std::thread::sleep(Duration::from_millis(1));
            }
            opened => return opened,
        }
    }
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

/// A junction at `link` to `target`, as anyone can make one, once no other program's file passes
/// through the directory made for it.
#[cfg(windows)]
pub(crate) fn junction(link: &Path, target: &Path) {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows_sys::Win32::Foundation::ERROR_DIR_NOT_EMPTY;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    };
    use windows_sys::Win32::System::IO::DeviceIoControl;
    use windows_sys::Win32::System::Ioctl::FSCTL_SET_REPARSE_POINT;
    use windows_sys::Win32::System::SystemServices::IO_REPARSE_TAG_MOUNT_POINT;

    std::fs::create_dir(link).unwrap();
    let target = target.to_string_lossy().replace('/', "\\");
    let mut name: Vec<u16> = format!(r"\??\{target}").encode_utf16().collect();
    let named = u16::try_from(name.len() * 2).unwrap();
    name.extend([0, 0]);
    let mut buffer = Vec::new();
    buffer.extend(IO_REPARSE_TAG_MOUNT_POINT.to_le_bytes());
    buffer.extend(u16::try_from(8 + name.len() * 2).unwrap().to_le_bytes());
    for field in [0, 0, named, named + 2, 0] {
        buffer.extend(u16::to_le_bytes(field));
    }
    for unit in name {
        buffer.extend(unit.to_le_bytes());
    }
    let dir = std::fs::OpenOptions::new()
        .write(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
        .open(link)
        .unwrap();
    let until = Instant::now() + Duration::from_secs(5);
    loop {
        let mut returned = 0;
        // SAFETY: the handle is open for the whole call, and `buffer` is a whole mount point's
        // reparse data of the length given.
        let set = unsafe {
            DeviceIoControl(
                dir.as_raw_handle(),
                FSCTL_SET_REPARSE_POINT,
                buffer.as_ptr().cast(),
                u32::try_from(buffer.len()).unwrap(),
                std::ptr::null_mut(),
                0,
                &mut returned,
                std::ptr::null_mut(),
            )
        };
        if set != 0 {
            return;
        }
        let err = std::io::Error::last_os_error();
        let passing = err.raw_os_error() == Some(ERROR_DIR_NOT_EMPTY as i32);
        assert!(passing && Instant::now() < until, "{err}");
        std::thread::sleep(Duration::from_millis(1));
    }
}

#[cfg(windows)]
mod tests {
    use super::*;

    #[test]
    fn a_new_file_another_program_has_open_for_a_moment_is_opened_alone_once_it_lets_go() {
        let file = scratch("testing", "let-go").join("new.jpg");
        std::fs::write(&file, "new").unwrap();
        let held = std::fs::File::open(&file).unwrap();
        let (opening, begun) = std::sync::mpsc::channel();
        let another = std::thread::spawn(move || {
            begun.recv().unwrap();
            std::thread::sleep(Duration::from_millis(20));
            drop(held);
        });

        opening.send(()).unwrap();
        let alone = open_alone(&file);
        assert!(std::fs::File::open(&file).is_err(), "no other can open it");
        drop(alone);
        another.join().unwrap();
    }

    #[test]
    fn a_file_another_program_keeps_open_is_not_opened_alone_and_says_why() {
        let file = scratch("testing", "kept-open").join("new.jpg");
        std::fs::write(&file, "new").unwrap();
        let _held = std::fs::File::open(&file).unwrap();
        let refused = open_alone_within(&file, Duration::from_millis(10));
        assert_eq!(refused.unwrap_err().raw_os_error(), Some(32));
    }
}
