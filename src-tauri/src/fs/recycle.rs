//! The Windows Recycle Bin, where Delete sends a file, Restore takes it back from and Empty Trash…
//! permanently deletes it. A send never destroys one: a file the bin cannot take is put back where
//! it was and reported refused. DECISIONS.md "Sending to the Recycle Bin".

use std::io;
use std::path::{Path, PathBuf};

use crate::fs::noclobber;

/// What a file is handed to. The shell's [`RecycleBin`] in the app; a stand-in under test, so no
/// test ever reaches the real one.
pub trait Bin {
    /// Asks for `file` to go into the bin and never anywhere else, answering with the name the
    /// shell says it gave it there, when it says. [`send`] believes the disk over this wherever it
    /// can read the file's names.
    fn take(&self, file: &Path) -> io::Result<Option<PathBuf>>;

    /// Whether `name`, one of a file's full names, is inside this bin.
    fn holds(&self, name: &Path) -> bool;

    /// Forgets what the bin kept beside a file once the file has been taken back out of `binned`,
    /// so the bin no longer lists it.
    fn let_go(&self, binned: &Path) -> io::Result<()>;

    /// The drive `path` is on, as Explorer names it, when that drive has no Recycle Bin at all, so
    /// the shell would delete outright whatever is sent from it. Nothing when it has one, or when
    /// that cannot be told: a send from there still never deletes outright.
    fn binless(&self, path: &Path) -> Option<String>;
}

/// Where the bin keeps a file it took: the name it gave it, and the file itself on its volume, by
/// which it is found again in the bin or back where it was.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Binned {
    pub path: PathBuf,
    pub file: String,
}

/// What came of sending one file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Sent {
    /// It is in the Recycle Bin.
    Recycled(Binned),
    /// Nothing was there to send.
    Gone,
    /// The bin could not take it, so it is where it was, or under its second name beside it.
    Refused,
    /// Its path is too long for the shell to take, so it was never handed over.
    TooLong,
    /// It could not be given a second name, or that name's names could not be read, or it can have
    /// none and its volume could not be read, so it was never handed over: the code the disk
    /// refused it with, when it gave one.
    Unheld(Option<i32>),
    /// Sent without a second name, it left its folder, but the shell gave no name in the bin that
    /// is still the file, so where it went cannot be told.
    Untraced,
}

/// Sends a file to the Recycle Bin, held under a second name, kept until [`release`] once it is
/// recycled; `holding` is told the file and its names before the shell is asked.
/// DECISIONS.md "Sending to the Recycle Bin".
pub fn send(
    bin: &dyn Bin,
    file: &Path,
    holding: impl FnOnce(&str, &[PathBuf]) -> io::Result<()>,
) -> io::Result<Sent> {
    let hold = hold_of(file);
    settle(file, &hold)?;
    let was = match std::fs::symlink_metadata(file) {
        Ok(meta) if meta.is_file() => meta,
        Ok(_) => return Ok(Sent::Refused),
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(Sent::Gone),
        Err(err) => return Err(err),
    };
    if too_long_for_shell(file) {
        return Ok(Sent::TooLong);
    }
    if let Err(err) = link(file, &hold) {
        return match err.raw_os_error() {
            _ if err.kind() == io::ErrorKind::NotFound => Ok(Sent::Gone),
            Some(code) if no_second_name(code) => send_unlinked(bin, file, &was),
            code => Ok(Sent::Unheld(code)),
        };
    }
    let (before, itself) = match (names_of(&hold), identity(&hold)) {
        (Ok(before), Ok(itself)) => (before, itself),
        (Err(err), _) | (_, Err(err)) => {
            drop_hold(file, &hold)?;
            return Ok(Sent::Unheld(err.raw_os_error()));
        }
    };
    if let Err(err) = holding(&itself.key(), &before) {
        drop_hold(file, &hold)?;
        return Err(err);
    }
    let _ = bin.take(file);
    if std::fs::symlink_metadata(file).is_ok() {
        drop_hold(file, &hold)?;
        return Ok(Sent::Refused);
    }
    if let Some(binned) = gained(bin, &hold, &before) {
        return Ok(Sent::Recycled(Binned {
            path: binned,
            file: itself.key(),
        }));
    }
    noclobber::rename(&hold, file)?;
    Ok(Sent::Refused)
}

/// The name the second name's file gained in the bin since it had only `before`.
fn gained(bin: &dyn Bin, hold: &Path, before: &[PathBuf]) -> Option<PathBuf> {
    names_of(hold)
        .ok()?
        .into_iter()
        .find(|name| !before.contains(name) && bin.holds(name))
        .map(|name| plain(&name))
}

/// Whether the disk's `code` for a second name that could not be made says the file can never
/// have one there: a drive without hard links, or a file with all the names NTFS allows.
#[cfg(windows)]
fn no_second_name(code: i32) -> bool {
    use windows_sys::Win32::Foundation::{
        ERROR_INVALID_FUNCTION, ERROR_NOT_SUPPORTED, ERROR_TOO_MANY_LINKS,
    };

    [
        ERROR_INVALID_FUNCTION,
        ERROR_NOT_SUPPORTED,
        ERROR_TOO_MANY_LINKS,
    ]
    .contains(&(code as u32))
}

#[cfg(not(windows))]
fn no_second_name(_code: i32) -> bool {
    false
}

/// Sends a file that cannot have a second name, on what the shell says alone, once its volume is
/// read: refused unless the disk says it left its path, and recycled only under a name the shell
/// gave in the bin of that volume, with the file's size and last write.
fn send_unlinked(bin: &dyn Bin, file: &Path, was: &std::fs::Metadata) -> io::Result<Sent> {
    let Some(volume) = file.parent().and_then(volume_serial) else {
        return Ok(Sent::Unheld(None));
    };
    let said = bin.take(file);
    match metadata_after(file) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => {}
        _ => return Ok(Sent::Refused),
    }
    let found = said
        .ok()
        .flatten()
        .filter(|at| bin.holds(at) && same_contents(was, at))
        .and_then(|at| Some((file_at(&at)?, at)))
        .filter(|(itself, _)| volume == serial_of(itself));
    Ok(match found {
        Some((itself, at)) => Sent::Recycled(Binned {
            path: plain(&at),
            file: itself,
        }),
        None => Sent::Untraced,
    })
}

fn same_contents(was: &std::fs::Metadata, at: &Path) -> bool {
    std::fs::symlink_metadata(at).is_ok_and(|now| {
        now.is_file()
            && now.len() == was.len()
            && now
                .modified()
                .ok()
                .is_some_and(|when| was.modified().ok() == Some(when))
    })
}

/// `TSF_DELETE_RECYCLE_IF_POSSIBLE`, which the shell sets on a file it is about to recycle.
const RECYCLES: u32 = 0x80;

/// What the shell said of the one file an operation deletes, and what the app answered it.
/// DECISIONS.md "Sending to the Recycle Bin".
#[derive(Debug, Default)]
struct Watch {
    asked: bool,
    stopped: bool,
    placed: Option<PathBuf>,
}

impl Watch {
    /// Before the shell deletes the file: whether it may, which is only into the bin.
    fn before_delete(&mut self, flags: u32) -> bool {
        let recycles = flags & RECYCLES != 0;
        self.asked = true;
        self.stopped |= !recycles;
        recycles
    }

    /// Once it has, the name it gave the file in the bin, if it gave one.
    fn after_delete(&mut self, deleted: bool, newly: Option<PathBuf>) {
        if deleted && self.asked && !self.stopped {
            self.placed = newly;
        }
    }

    /// What the operation came to: refused when it failed, was stopped, or deleted without
    /// asking first; otherwise the name the file was given in the bin, when the shell said.
    fn outcome(self, performed: io::Result<()>, aborted: bool) -> io::Result<Option<PathBuf>> {
        performed?;
        if aborted || self.stopped || !self.asked {
            return Err(io::Error::other("the Recycle Bin did not take it"));
        }
        Ok(self.placed)
    }
}

/// Where the bin put `file` when a send was cut short after the shell took it: a name its second
/// name gained there since it had only `before`, while it is still the file `itself` and not
/// still at its own path.
pub fn found_in_bin(
    bin: &dyn Bin,
    file: &Path,
    itself: &str,
    before: &[PathBuf],
) -> Option<Binned> {
    let hold = hold_of(file);
    if file_at(file).as_deref() == Some(itself) || identity(&hold).ok()?.key() != itself {
        return None;
    }
    gained(bin, &hold, before).map(|path| Binned {
        path,
        file: itself.to_owned(),
    })
}

/// Removes the second name a recycled file kept, once its send is recorded: only while it is
/// still the file `itself` with a name besides. Any other is settled as a cut-short send's is.
pub fn release(file: &Path, itself: &str) -> io::Result<()> {
    let hold = hold_of(file);
    match identity(&hold) {
        Err(_) => Ok(()),
        Ok(found) if found.key() == itself && found.links >= 2 => std::fs::remove_file(&hold),
        Ok(_) => settle(file, &hold),
    }
}

/// Permanently deletes the file the bin keeps as `binned`, then the bin's record of it: only a name
/// inside the bin, and only while it is still the file `itself` names.
/// DECISIONS.md "Emptying the Trash".
pub fn purge(bin: &dyn Bin, binned: &Path, itself: &str) -> io::Result<()> {
    if !bin.holds(binned) {
        return Err(io::Error::other(format!(
            "{} is not in the Recycle Bin",
            binned.display()
        )));
    }
    destroy(binned, itself)?;
    if let Err(err) = bin.let_go(binned) {
        eprintln!(
            "recycle: the bin's record of {} stays: {err}",
            binned.display()
        );
    }
    Ok(())
}

fn not_itself(path: &Path) -> io::Error {
    io::Error::other(format!(
        "{} is not the file the Trash sent there",
        path.display()
    ))
}

/// Removes the one name `path` while it is the file `itself` names: read and deleted through one
/// handle, so nothing can take the name between the two. Its other names, if any, stay.
#[cfg(windows)]
fn destroy(path: &Path, itself: &str) -> io::Result<()> {
    use windows_sys::Win32::Foundation::{
        ERROR_INVALID_FUNCTION, ERROR_INVALID_PARAMETER, ERROR_NOT_SUPPORTED,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT,
        FILE_DISPOSITION_FLAG_IGNORE_READONLY_ATTRIBUTE,
    };

    let file = open_to_delete(path)?;
    let (found, attributes) = held(&file)?;
    if attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT) != 0
        || found.key() != itself
    {
        return Err(not_itself(path));
    }
    let Err(err) = dispose_at_once(&file, FILE_DISPOSITION_FLAG_IGNORE_READONLY_ATTRIBUTE) else {
        return Ok(());
    };
    let older = [
        ERROR_INVALID_PARAMETER,
        ERROR_NOT_SUPPORTED,
        ERROR_INVALID_FUNCTION,
    ];
    if !err
        .raw_os_error()
        .is_some_and(|code| older.contains(&(code as u32)))
    {
        return Err(err);
    }
    dispose(&file)
}

/// Deletes the file at `path` once `its_drive` takes the serial of the drive it is on, zero from one
/// that gives none; whether it did. Read and deleted through one handle, which stays with its drive:
/// another put in at the letter between the two is never touched.
#[cfg(windows)]
pub fn delete_on(path: &Path, its_drive: impl FnOnce(&str) -> bool) -> io::Result<bool> {
    let file = open_to_delete(path)?;
    let volume = held(&file).map_or(0, |(found, _)| found.volume);
    if !its_drive(&format!("{:x}", volume_read(path, volume))) {
        return Ok(false);
    }
    dispose_at_once(&file, 0).or_else(|_| dispose(&file))?;
    Ok(true)
}

#[cfg(unix)]
pub fn delete_on(path: &Path, its_drive: impl FnOnce(&str) -> bool) -> io::Result<bool> {
    let volume = drive_serial(path).ok_or(io::ErrorKind::NotFound)?;
    if !its_drive(&volume) {
        return Ok(false);
    }
    std::fs::remove_file(path)?;
    Ok(true)
}

/// Opens a file, or the link itself where one is, to be deleted through the handle.
#[cfg(windows)]
fn open_to_delete(path: &Path) -> io::Result<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{
        DELETE, FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE,
        FILE_SHARE_READ, FILE_SHARE_WRITE,
    };

    std::fs::OpenOptions::new()
        .access_mode(DELETE | FILE_READ_ATTRIBUTES)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .open(path)
}

/// Deletes an open file so that its name goes at once, whoever else has it open: only where the
/// drive can, as NTFS does.
#[cfg(windows)]
fn dispose_at_once(file: &std::fs::File, flags: u32) -> io::Result<()> {
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_DISPOSITION_FLAG_DELETE, FILE_DISPOSITION_FLAG_POSIX_SEMANTICS,
        FILE_DISPOSITION_INFO_EX, FileDispositionInfoEx,
    };

    #[cfg(test)]
    if OLDER.get() {
        return Err(io::ErrorKind::Unsupported.into());
    }
    let info = FILE_DISPOSITION_INFO_EX {
        Flags: FILE_DISPOSITION_FLAG_DELETE | FILE_DISPOSITION_FLAG_POSIX_SEMANTICS | flags,
    };
    set_on(file, FileDispositionInfoEx, &info)
}

/// Deletes an open file as every drive can, once the last handle to it closes.
#[cfg(windows)]
fn dispose(file: &std::fs::File) -> io::Result<()> {
    use windows_sys::Win32::Storage::FileSystem::{FILE_DISPOSITION_INFO, FileDispositionInfo};

    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    set_on(file, FileDispositionInfo, &info)
}

/// Sets one kind of information on an open file, `T` being the structure `class` names.
#[cfg(windows)]
fn set_on<T>(file: &std::fs::File, class: i32, info: &T) -> io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::SetFileInformationByHandle;

    let (info, size) = ((&raw const *info).cast(), size_of::<T>() as u32);
    // SAFETY: the handle is open for as long as `file` lives, and `info` points at `size` bytes of
    // the structure `class` names, which outlives the call.
    if unsafe { SetFileInformationByHandle(file.as_raw_handle(), class, info, size) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(unix)]
fn destroy(path: &Path, itself: &str) -> io::Result<()> {
    let is_file = std::fs::symlink_metadata(path)?.is_file();
    if !is_file || identity(path)?.key() != itself {
        return Err(not_itself(path));
    }
    std::fs::remove_file(path)
}

/// The file at `path`, as [`Binned::file`] names it; nothing when no file is there.
pub fn file_at(path: &Path) -> Option<String> {
    let is_file = std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_file());
    is_file
        .then(|| identity(path).ok().map(|found| found.key()))
        .flatten()
}

/// The directory at `path`, named as [`file_at`] names a file, and when it was made, on a drive
/// that says; nothing when none is there.
pub fn dir_at(path: &Path) -> Option<(String, Option<u64>)> {
    let is_dir = std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir());
    let found = is_dir.then(|| identity(path).ok()).flatten()?;
    #[cfg(not(test))]
    let made = found.made;
    #[cfg(test)]
    let made = MADE.with(|hook| match hook.borrow_mut().as_mut() {
        Some(says) => says(found.made),
        None => found.made,
    });
    Some((found.key(), (made != 0).then_some(made)))
}

/// The serial of the volume `path` is on, at a drive letter or mounted at a folder, as
/// [`Binned::file`] begins; nothing when it cannot be reached.
pub fn volume_serial(path: &Path) -> Option<String> {
    #[cfg(test)]
    if let Some(serial) = VOLUME.get() {
        return serial.map(str::to_owned);
    }
    #[cfg(windows)]
    let root = volume_of(path).ok()?;
    #[cfg(unix)]
    let root = path.ancestors().find(|dir| dir.is_dir())?.to_path_buf();
    serial_at(&root)
}

fn serial_at(dir: &Path) -> Option<String> {
    let is_dir = std::fs::metadata(dir).is_ok_and(|meta| meta.is_dir());
    is_dir
        .then(|| {
            identity(dir)
                .ok()
                .map(|found| format!("{:x}", found.volume))
        })
        .flatten()
}

/// The serial of the drive the file or directory at `path` is on, as [`Binned::file`] begins: zero
/// from a drive that gives none, and nothing when `path` is not there.
pub fn drive_serial(path: &Path) -> Option<String> {
    let volume = match identity(path) {
        Ok(found) => found.volume,
        Err(_) => std::fs::metadata(path).ok().map(|_| 0)?,
    };
    Some(format!("{volume:x}"))
}

/// The serial of the volume a file named as [`Binned::file`] names it is on.
pub fn serial_of(file: &str) -> &str {
    file.split_once('-').map_or(file, |(volume, _)| volume)
}

/// A verbatim name as the rest of the app writes one: `D:\…`, or `\\server\share\…`.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(unc) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{unc}"));
    }
    match text.strip_prefix(r"\\?\") {
        Some(rest) => PathBuf::from(rest),
        None => path.to_path_buf(),
    }
}

/// The second name a file is held under while it is sent: beside it, hidden by its dot.
fn hold_of(file: &Path) -> PathBuf {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    file.with_file_name(format!(".{name}.recycling"))
}

/// Settles a hold a send cut short left behind. It is never taken for sent: a hold left alone is
/// the file again, and goes on to be sent.
fn settle(file: &Path, hold: &Path) -> io::Result<()> {
    if identity(hold).is_err() {
        return Ok(());
    }
    if std::fs::symlink_metadata(file).is_ok() {
        return drop_hold(file, hold);
    }
    noclobber::rename(hold, file)
}

/// Settles what a send of `file` cut short left beside it, as the next send of it would.
pub fn settle_beside(file: &Path) -> io::Result<()> {
    settle(file, &hold_of(file))
}

/// Removes the hold only while it is a second name of the file itself, never the last of one.
fn drop_hold(file: &Path, hold: &Path) -> io::Result<()> {
    let (file_is, hold_is) = (identity(file)?, identity(hold)?);
    if file_is.same_as(&hold_is) && hold_is.links >= 2 {
        std::fs::remove_file(hold)?;
        return Ok(());
    }
    Err(io::Error::other(format!(
        "{} is not a second name of {}",
        hold.display(),
        file.display()
    )))
}

struct Identity {
    links: u32,
    volume: u64,
    index: u64,
    /// When it was made, only ever compared; zero on a drive that does not say.
    made: u64,
}

impl Identity {
    fn same_as(&self, other: &Identity) -> bool {
        self.volume == other.volume && self.index == other.index
    }

    fn key(&self) -> String {
        format!("{:x}-{:x}", self.volume, self.index)
    }
}

#[cfg(windows)]
fn identity(path: &Path) -> io::Result<Identity> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ,
        FILE_SHARE_WRITE,
    };

    let file = std::fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .open(path)?;
    let (found, _) = held(&file)?;
    Ok(Identity {
        volume: volume_read(path, found.volume),
        ..found
    })
}

/// What an open file is, and its attributes.
#[cfg(windows)]
fn held(file: &std::fs::File) -> io::Result<(Identity, u32)> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
    };

    // SAFETY: all-zero is a valid BY_HANDLE_FILE_INFORMATION, which the call fills in.
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    // SAFETY: the handle is open for as long as `file` lives, and `info` outlives the call.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let found = Identity {
        links: info.nNumberOfLinks,
        volume: u64::from(info.dwVolumeSerialNumber),
        index: (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
        made: (u64::from(info.ftCreationTime.dwHighDateTime) << 32)
            | u64::from(info.ftCreationTime.dwLowDateTime),
    };
    Ok((found, info.dwFileAttributes))
}

#[cfg(unix)]
fn identity(path: &Path) -> io::Result<Identity> {
    use std::os::unix::fs::MetadataExt;

    let meta = std::fs::metadata(path)?;
    Ok(Identity {
        links: u32::try_from(meta.nlink()).unwrap_or(u32::MAX),
        volume: volume_read(path, meta.dev()),
        index: meta.ino(),
        made: meta
            .created()
            .ok()
            .and_then(|made| made.duration_since(std::time::UNIX_EPOCH).ok())
            .and_then(|made| u64::try_from(made.as_nanos()).ok())
            .unwrap_or_default(),
    })
}

/// The serial `path`'s drive was read as.
fn volume_read(_path: &Path, volume: u64) -> u64 {
    #[cfg(test)]
    return DRIVES.with(|hook| match hook.borrow_mut().as_mut() {
        Some(says) => says(_path, volume),
        None => volume,
    });
    #[cfg(not(test))]
    volume
}

#[cfg(windows)]
const LONGEST: u32 = 32_768;

#[cfg(windows)]
fn wide(path: &Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().chain([0]).collect()
}

#[cfg(windows)]
fn unwide(text: &[u16]) -> PathBuf {
    use std::os::windows::ffi::OsStringExt;
    let end = text
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(text.len());
    std::ffi::OsString::from_wide(&text[..end]).into()
}

/// `path` in full and verbatim, the form every name here is read and compared in.
#[cfg(windows)]
fn verbatim(path: &Path) -> io::Result<PathBuf> {
    Ok(unwide(&noclobber::verbatim(path)?))
}

/// The root of the volume `path` is on, as its names under it are given.
#[cfg(windows)]
fn volume_of(path: &Path) -> io::Result<PathBuf> {
    use windows_sys::Win32::Storage::FileSystem::GetVolumePathNameW;

    let mut root = vec![0u16; LONGEST as usize];
    let path = noclobber::verbatim(path)?;
    // SAFETY: the path is NUL-terminated, and `root` is as long as the length the call is given.
    if unsafe { GetVolumePathNameW(path.as_ptr(), root.as_mut_ptr(), LONGEST) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(unwide(&root))
}

#[cfg(test)]
thread_local! {
    static UNREADABLE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static UNLINKABLE: std::cell::Cell<Option<i32>> = const { std::cell::Cell::new(None) };
    static UNSEEN: std::cell::Cell<Option<i32>> = const { std::cell::Cell::new(None) };
    static VOLUME: std::cell::Cell<Option<Option<&'static str>>> =
        const { std::cell::Cell::new(None) };
    #[cfg(windows)]
    static OLDER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static MADE: std::cell::RefCell<Option<Says>> = const { std::cell::RefCell::new(None) };
    static DRIVES: std::cell::RefCell<Option<SaysOf>> = const { std::cell::RefCell::new(None) };
}

/// Has this thread's drive refuse to delete a file's name at once, as one other than NTFS can, so
/// that a permanent delete goes through the older call.
#[cfg(all(test, windows))]
pub(crate) fn deletes_the_older_way() {
    OLDER.set(true);
}

#[cfg(test)]
type Says = Box<dyn FnMut(u64) -> u64>;

/// Has the disk say on this thread that each directory was made when `says` answers, given the
/// truth: zero, as on a drive that keeps no such time, or another at each look.
#[cfg(test)]
pub(crate) fn directories_made(says: impl FnMut(u64) -> u64 + 'static) {
    MADE.with(|hook| *hook.borrow_mut() = Some(Box::new(says)));
}

#[cfg(test)]
type SaysOf = Box<dyn FnMut(&Path, u64) -> u64>;

/// Has the drive each path is on read on this thread as the serial `says` answers, given the truth:
/// another once another drive is in its place, zero on one that gives none, or another at each look.
#[cfg(test)]
pub(crate) fn drives_read_as(says: impl FnMut(&Path, u64) -> u64 + 'static) {
    DRIVES.with(|hook| *hook.borrow_mut() = Some(Box::new(says)));
}

/// Makes every volume's serial read as `serial` on this thread, or not at all, as on a drive that
/// stops answering.
#[cfg(test)]
fn volumes_read_as(serial: Option<&'static str>) {
    VOLUME.set(Some(serial));
}

/// Makes a file sent without a second name unreadable on this thread once the shell has had it,
/// with the disk's `code`, as on a drive that stops answering.
#[cfg(test)]
fn unseen_after(code: i32) {
    UNSEEN.set(Some(code));
}

/// What the disk says of `file` once the shell has had it.
fn metadata_after(file: &Path) -> io::Result<std::fs::Metadata> {
    #[cfg(test)]
    if let Some(code) = UNSEEN.get() {
        return Err(io::Error::from_raw_os_error(code));
    }
    std::fs::symlink_metadata(file)
}

/// Makes every file's names unreadable on this thread, as on a drive that cannot list them.
#[cfg(test)]
fn names_unreadable() {
    UNREADABLE.set(true);
}

/// Makes every second name fail on this thread with the disk's `code`, as on a drive without hard
/// links, or for a file another app holds.
#[cfg(test)]
pub(crate) fn links_fail(code: i32) {
    UNLINKABLE.set(Some(code));
}

/// Gives `file` the second name `hold`.
fn link(file: &Path, hold: &Path) -> io::Result<()> {
    #[cfg(test)]
    if let Some(code) = UNLINKABLE.get() {
        return Err(io::Error::from_raw_os_error(code));
    }
    std::fs::hard_link(file, hold)
}

/// Every full name the file at `path` has, on its volume, verbatim.
#[cfg(windows)]
fn names_of(path: &Path) -> io::Result<Vec<PathBuf>> {
    use windows_sys::Win32::Foundation::{ERROR_HANDLE_EOF, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        FindClose, FindFirstFileNameW, FindNextFileNameW,
    };

    #[cfg(test)]
    if UNREADABLE.get() {
        return Err(io::ErrorKind::Unsupported.into());
    }
    let path = verbatim(path)?;
    let volume = volume_of(&path)?;
    let mut name = vec![0u16; LONGEST as usize];
    let mut length = LONGEST;
    // SAFETY: the path is NUL-terminated, and `name` is as long as `length` says.
    let find =
        unsafe { FindFirstFileNameW(wide(&path).as_ptr(), 0, &mut length, name.as_mut_ptr()) };
    if find == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    let mut names = Vec::new();
    let ended = loop {
        let relative = unwide(&name);
        names.push(volume.join(relative.strip_prefix(r"\").unwrap_or(&relative)));
        name.fill(0);
        length = LONGEST;
        // SAFETY: `find` is open until closed below, and `name` is as long as `length` says.
        if unsafe { FindNextFileNameW(find, &mut length, name.as_mut_ptr()) } == 0 {
            break io::Error::last_os_error();
        }
    };
    // SAFETY: `find` came from FindFirstFileNameW and is closed once.
    unsafe { FindClose(find) };
    if ended.raw_os_error() != Some(ERROR_HANDLE_EOF as i32) {
        return Err(ended);
    }
    Ok(names)
}

#[cfg(unix)]
fn names_of(_path: &Path) -> io::Result<Vec<PathBuf>> {
    Err(io::ErrorKind::Unsupported.into())
}

/// `file` as the shell is handed it: in full, and verbatim only on a share, since the shell takes
/// no other verbatim path.
#[cfg(windows)]
fn shell_form(file: &Path) -> io::Result<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;

    let full = std::path::absolute(file)?;
    let mut form: Vec<u16> = full.as_os_str().encode_wide().collect();
    let wide = |text: &str| text.encode_utf16().collect::<Vec<u16>>();
    if form.starts_with(&wide(r"\\?\")) && !form.starts_with(&wide(r"\\?\UNC\")) {
        form.drain(..4);
    }
    Ok(form)
}

/// Whether `file`'s path is longer than the shell takes, MAX_PATH with its NUL.
#[cfg(windows)]
fn too_long_for_shell(file: &Path) -> bool {
    use windows_sys::Win32::Foundation::MAX_PATH;

    shell_form(file).is_ok_and(|form| form.len() >= MAX_PATH as usize)
}

#[cfg(not(windows))]
fn too_long_for_shell(_file: &Path) -> bool {
    false
}

/// The drive `path` is on, as Explorer names it, whatever its kind; its root when that cannot be
/// read.
pub fn drive_of(path: &Path) -> String {
    #[cfg(windows)]
    if let Some((root, kind)) = drive_at(path) {
        return drive_name(&root, kind, volume_label(&root));
    }
    path.ancestors()
        .last()
        .unwrap_or(path)
        .to_string_lossy()
        .into_owned()
}

/// The root of the drive `path` is on, plain, and its kind, as `GetDriveTypeW` gives it.
#[cfg(windows)]
fn drive_at(path: &Path) -> Option<(PathBuf, u32)> {
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;

    let root = plain(&volume_of(path).ok()?);
    // SAFETY: the root is NUL-terminated and outlives the call.
    let kind = unsafe { GetDriveTypeW(wide(&root).as_ptr()) };
    Some((root, kind))
}

/// The bin the app's verbs send to and take back from: the shell's [`RecycleBin`], and under test
/// each test thread's own stand-in, so no test can reach the real one.
pub struct Shell;

#[cfg(not(test))]
impl Bin for Shell {
    fn take(&self, file: &Path) -> io::Result<Option<PathBuf>> {
        RecycleBin.take(file)
    }

    fn holds(&self, name: &Path) -> bool {
        RecycleBin.holds(name)
    }

    fn let_go(&self, binned: &Path) -> io::Result<()> {
        RecycleBin.let_go(binned)
    }

    fn binless(&self, path: &Path) -> Option<String> {
        RecycleBin.binless(path)
    }
}

#[cfg(test)]
impl Bin for Shell {
    fn take(&self, file: &Path) -> io::Result<Option<PathBuf>> {
        tests::stand_in().take(file)
    }

    fn holds(&self, name: &Path) -> bool {
        tests::stand_in().holds(name)
    }

    fn let_go(&self, binned: &Path) -> io::Result<()> {
        tests::stand_in().let_go(binned)
    }

    fn binless(&self, path: &Path) -> Option<String> {
        tests::stand_in().binless(path)
    }
}

/// The shell's own Recycle Bin.
pub struct RecycleBin;

#[cfg(windows)]
impl Bin for RecycleBin {
    fn take(&self, file: &Path) -> io::Result<Option<PathBuf>> {
        if cfg!(test) {
            panic!("{} was handed to the real Recycle Bin", file.display());
        }

        let mut from = shell_form(file)?;
        from.push(0);
        std::thread::Builder::new()
            .spawn(move || operation::recycle(&from))?
            .join()
            .map_err(|_| io::Error::other("the shell's thread stopped"))?
    }

    fn holds(&self, name: &Path) -> bool {
        let (Ok(name), Ok(volume)) = (verbatim(name), volume_of(name)) else {
            return false;
        };
        name.strip_prefix(&volume)
            .ok()
            .and_then(|rest| rest.components().next())
            .is_some_and(|first| first.as_os_str().eq_ignore_ascii_case("$Recycle.Bin"))
    }

    /// The shell keeps a file as `$R…` beside a record of where it came from, `$I…`, which it
    /// lists the file by; the record goes once the file has, as the shell's own restore does.
    fn let_go(&self, binned: &Path) -> io::Result<()> {
        let Some(rest) = binned
            .file_name()
            .and_then(|name| name.to_str())
            .and_then(|name| name.strip_prefix("$R").or_else(|| name.strip_prefix("$r")))
        else {
            return Ok(());
        };
        let record = binned.with_file_name(format!("$I{rest}"));
        if !self.holds(&record) || std::fs::symlink_metadata(binned).is_ok() {
            return Ok(());
        }
        match std::fs::remove_file(&record) {
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            done => done,
        }
    }

    /// Windows keeps a Recycle Bin on a fixed drive only: a removable one, a network share, a disc
    /// or a RAM disk has none. A drive whose kind cannot be read counts as having one.
    fn binless(&self, path: &Path) -> Option<String> {
        use windows_sys::Win32::System::WindowsProgramming::{
            DRIVE_CDROM, DRIVE_RAMDISK, DRIVE_REMOTE, DRIVE_REMOVABLE,
        };

        let (root, kind) = drive_at(path)?;
        matches!(
            kind,
            DRIVE_REMOVABLE | DRIVE_REMOTE | DRIVE_CDROM | DRIVE_RAMDISK
        )
        .then(|| drive_name(&root, kind, volume_label(&root)))
    }
}

/// The shell's `IFileOperation`, with a sink that answers [`Watch`]'s word on each callback.
#[cfg(windows)]
mod operation {
    use std::cell::RefCell;
    use std::io;
    use std::os::windows::ffi::OsStringExt;
    use std::path::PathBuf;

    use windows::Win32::Foundation::E_ABORT;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
        CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        FOF_ALLOWUNDO, FOF_NO_UI, FOFX_RECYCLEONDELETE, FileOperation, IFileOperation,
        IFileOperationProgressSink, IFileOperationProgressSink_Impl, IShellItem,
        SHCreateItemFromParsingName, SIGDN_FILESYSPATH,
    };
    use windows_core::{ComObject, HRESULT, PCWSTR, Ref, implement};

    use super::Watch;

    #[implement(IFileOperationProgressSink)]
    struct Sink(RefCell<Watch>);

    /// Sends the one file `path` names, NUL-terminated, on a thread of its own: the operation needs
    /// a single-threaded apartment, which no other thread of the app is asked to be.
    pub(super) fn recycle(path: &[u16]) -> io::Result<Option<PathBuf>> {
        // SAFETY: this thread is the operation's own, so its apartment is set up here first and
        // torn down after every COM object made on it is gone.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE).ok()?;
            let done = perform(path);
            CoUninitialize();
            done
        }
    }

    fn perform(path: &[u16]) -> io::Result<Option<PathBuf>> {
        // SAFETY: `path` is NUL-terminated and outlives every call given it.
        unsafe {
            let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
            op.SetOperationFlags(FOF_ALLOWUNDO | FOF_NO_UI | FOFX_RECYCLEONDELETE)?;
            let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None)?;
            let sink = ComObject::new(Sink(RefCell::default()));
            op.DeleteItem(&item, &sink.to_interface::<IFileOperationProgressSink>())?;
            let performed = op.PerformOperations().map_err(io::Error::from);
            let aborted = op
                .GetAnyOperationsAborted()
                .map_or(true, |any| any.as_bool());
            sink.0.take().outcome(performed, aborted)
        }
    }

    /// Where `item` is on disk.
    fn path_of(item: &IShellItem) -> Option<PathBuf> {
        // SAFETY: the name the shell allocates is read once, then freed as it asks.
        unsafe {
            let name = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
            let path = std::ffi::OsString::from_wide(name.as_wide()).into();
            CoTaskMemFree(Some(name.0.cast_const().cast()));
            Some(path)
        }
    }

    impl IFileOperationProgressSink_Impl for Sink_Impl {
        fn PreDeleteItem(&self, flags: u32, _item: Ref<IShellItem>) -> windows_core::Result<()> {
            if self.0.borrow_mut().before_delete(flags) {
                Ok(())
            } else {
                Err(E_ABORT.into())
            }
        }

        fn PostDeleteItem(
            &self,
            _flags: u32,
            _item: Ref<IShellItem>,
            deleted: HRESULT,
            newly: Ref<IShellItem>,
        ) -> windows_core::Result<()> {
            let placed = newly.as_ref().and_then(path_of);
            self.0.borrow_mut().after_delete(deleted.is_ok(), placed);
            Ok(())
        }

        fn StartOperations(&self) -> windows_core::Result<()> {
            Ok(())
        }

        fn FinishOperations(&self, _result: HRESULT) -> windows_core::Result<()> {
            Ok(())
        }

        fn PreRenameItem(
            &self,
            _flags: u32,
            _item: Ref<IShellItem>,
            _name: &PCWSTR,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn PostRenameItem(
            &self,
            _flags: u32,
            _item: Ref<IShellItem>,
            _name: &PCWSTR,
            _result: HRESULT,
            _newly: Ref<IShellItem>,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn PreMoveItem(
            &self,
            _flags: u32,
            _item: Ref<IShellItem>,
            _folder: Ref<IShellItem>,
            _name: &PCWSTR,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn PostMoveItem(
            &self,
            _flags: u32,
            _item: Ref<IShellItem>,
            _folder: Ref<IShellItem>,
            _name: &PCWSTR,
            _result: HRESULT,
            _newly: Ref<IShellItem>,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn PreCopyItem(
            &self,
            _flags: u32,
            _item: Ref<IShellItem>,
            _folder: Ref<IShellItem>,
            _name: &PCWSTR,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn PostCopyItem(
            &self,
            _flags: u32,
            _item: Ref<IShellItem>,
            _folder: Ref<IShellItem>,
            _name: &PCWSTR,
            _result: HRESULT,
            _newly: Ref<IShellItem>,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn PreNewItem(
            &self,
            _flags: u32,
            _folder: Ref<IShellItem>,
            _name: &PCWSTR,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn PostNewItem(
            &self,
            _flags: u32,
            _folder: Ref<IShellItem>,
            _name: &PCWSTR,
            _template: &PCWSTR,
            _attributes: u32,
            _result: HRESULT,
            _newly: Ref<IShellItem>,
        ) -> windows_core::Result<()> {
            Ok(())
        }

        fn UpdateProgress(&self, _total: u32, _done: u32) -> windows_core::Result<()> {
            Ok(())
        }

        fn ResetTimer(&self) -> windows_core::Result<()> {
            Ok(())
        }

        fn PauseTimer(&self) -> windows_core::Result<()> {
            Ok(())
        }

        fn ResumeTimer(&self) -> windows_core::Result<()> {
            Ok(())
        }
    }
}

/// A drive as Explorer names it: its label and its letter, `USB Drive (E:)`, a share and its
/// server, `Photos (\\nas)`, or, unlabelled, by what kind of drive it is.
#[cfg(windows)]
fn drive_name(root: &Path, kind: u32, label: Option<String>) -> String {
    use windows_sys::Win32::System::WindowsProgramming::{
        DRIVE_CDROM, DRIVE_RAMDISK, DRIVE_REMOTE, DRIVE_REMOVABLE,
    };

    let text = root.to_string_lossy();
    let text = text.trim_end_matches('\\');
    if let Some(unc) = text.strip_prefix(r"\\") {
        let (server, share) = unc.split_once('\\').unwrap_or((unc, unc));
        return format!(r"{share} (\\{server})");
    }
    let label = label.filter(|label| !label.is_empty()).unwrap_or_else(|| {
        match kind {
            DRIVE_REMOVABLE => "USB Drive",
            DRIVE_REMOTE => "Network Drive",
            DRIVE_CDROM => "CD Drive",
            DRIVE_RAMDISK => "RAM Disk",
            _ => "Local Disk",
        }
        .to_owned()
    });
    format!("{label} ({text})")
}

/// The label a volume was given, when it can be read.
#[cfg(windows)]
fn volume_label(root: &Path) -> Option<String> {
    use windows_sys::Win32::Storage::FileSystem::GetVolumeInformationW;

    let mut label = vec![0u16; 261];
    // SAFETY: the root is NUL-terminated, `label` is as long as the length the call is given, and
    // every other buffer is null with no length.
    let read = unsafe {
        GetVolumeInformationW(
            wide(root).as_ptr(),
            label.as_mut_ptr(),
            label.len() as u32,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0,
        )
    };
    (read != 0).then(|| unwide(&label).to_string_lossy().into_owned())
}

#[cfg(not(windows))]
impl Bin for RecycleBin {
    fn take(&self, _file: &Path) -> io::Result<Option<PathBuf>> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn holds(&self, _name: &Path) -> bool {
        false
    }

    fn let_go(&self, _binned: &Path) -> io::Result<()> {
        Ok(())
    }

    fn binless(&self, _path: &Path) -> Option<String> {
        None
    }
}

#[cfg(test)]
pub(crate) mod tests;
