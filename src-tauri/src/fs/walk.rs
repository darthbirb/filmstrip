//! Reads each source's tree into the index and retires what it did not find.
//! DECISIONS.md "A walk only judges what it read".
//! Gap: DECISIONS.md "Renames made while the app was closed".

use std::collections::{BTreeMap, HashMap, HashSet};
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use rusqlite::Connection;
use walkdir::WalkDir;

use crate::db::items::{Known, NewItem};
use crate::db::{folders, items, sources};
use crate::error::Result;
use crate::fs::paths;

/// Windows and macOS litter; never library content.
pub(crate) const IGNORED_FILES: &[&str] = &["thumbs.db", "desktop.ini", ".ds_store"];

const IMAGE_EXTS: &[&str] = &[
    "jpg", "jpeg", "png", "gif", "webp", "bmp", "tif", "tiff", "avif", "heic",
];
const VIDEO_EXTS: &[&str] = &["mp4", "mov", "mkv", "webm", "avi", "m4v", "wmv"];

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WalkReport {
    /// Files whose row already matched — the cheap path.
    pub unchanged: u64,
    /// Files recorded for the first time, or refreshed because they changed.
    pub indexed: u64,
    /// Items retired because the walk never found their file.
    pub items_retired: usize,
    /// Folders retired because their directory is gone.
    pub folders_retired: i64,
}

/// What a file's extension says it is. A real probe comes with the media pass;
/// this is what can be known without reading the file.
pub fn kind_of(ext: &str) -> &'static str {
    let ext = ext.to_lowercase();
    if IMAGE_EXTS.contains(&ext.as_str()) {
        "image"
    } else if VIDEO_EXTS.contains(&ext.as_str()) {
        "video"
    } else {
        "other"
    }
}

pub fn mtime_secs(meta: &std::fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Whether a file on disk still has the size and time the index had for it.
pub(super) fn reads_as(meta: &std::fs::Metadata, known: &Known) -> bool {
    known.size == meta.len() as i64 && known.mtime == mtime_secs(meta)
}

/// A dot-name, or an entry Windows marks hidden or system.
pub(crate) fn is_hidden(name: &OsStr, meta: Option<&std::fs::Metadata>) -> bool {
    name.to_string_lossy().starts_with('.') || meta.is_some_and(marked_hidden)
}

#[cfg(windows)]
fn marked_hidden(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM};
    meta.file_attributes() & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM) != 0
}

#[cfg(not(windows))]
fn marked_hidden(_: &std::fs::Metadata) -> bool {
    false
}

/// The Recycle Bin a drive keeps at its root, where Delete sends the library's own files: a source
/// at a drive's root would otherwise take them in again. DECISIONS.md "The Trash is the Recycle Bin".
fn is_recycle_bin(path: &Path) -> bool {
    path.file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("$Recycle.Bin"))
        && path.parent().is_some_and(|drive| drive.parent().is_none())
}

/// One step of reading a directory: an entry found, or a place that could not be read, named when
/// the walker knows which.
pub(crate) enum Read {
    Entry(walkdir::DirEntry),
    Unread(Option<PathBuf>),
}

/// How a directory is read: [`read_directory`], or in a test, one read with failures in it.
type Reader<'a> = &'a dyn Fn(&Path) -> Box<dyn Iterator<Item = Read>>;

/// What the walk never reads: a hidden entry, a drive's Recycle Bin, and the app's own directory.
fn left_out(path: &Path, meta: Option<&std::fs::Metadata>, app_data: Option<&Path>) -> bool {
    path.file_name().is_some_and(|name| is_hidden(name, meta))
        || is_recycle_bin(path)
        || app_data.is_some_and(|dir| path.starts_with(dir))
}

/// A directory's own entry, then what it holds by name, leaving out what [`left_out`] names.
fn read_directory(dir: &Path) -> Box<dyn Iterator<Item = Read>> {
    let app_data = crate::config::app_data_dir().ok();
    let walker = WalkDir::new(dir)
        .max_depth(1)
        .follow_links(false)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(move |e| {
            e.depth() == 0 || !left_out(e.path(), e.metadata().ok().as_ref(), app_data.as_deref())
        });
    Box::new(walker.map(|read| match read {
        Ok(entry) => Read::Entry(entry),
        Err(err) => {
            eprintln!("could not read: {err}");
            Read::Unread(err.path().map(Path::to_path_buf))
        }
    }))
}

/// Whether a walk reading now would go into `dir` under `root`: each directory on the way there,
/// and none left out.
fn would_enter(root: &Path, dir: &Path, app_data: Option<&Path>) -> bool {
    let Ok(inside) = dir.strip_prefix(root) else {
        return false;
    };
    let mut at = root.to_path_buf();
    inside.components().all(|step| {
        at.push(step);
        std::fs::symlink_metadata(&at)
            .is_ok_and(|meta| meta.is_dir() && !left_out(&at, Some(&meta), app_data))
    })
}

/// Whether a walk reading `file`'s directory now would find it there, a file and not left out.
fn would_find(file: &Path, app_data: Option<&Path>) -> bool {
    std::fs::symlink_metadata(file)
        .is_ok_and(|meta| meta.is_file() && !left_out(file, Some(&meta), app_data))
}

/// How many of a directory's files one turn of the disk records.
const FILES_PER_TURN: usize = 256;

/// One turn of the disk in a walk: a directory listed and its first files recorded, or more of a
/// directory's files.
enum Step {
    Directory(i64),
    Files(i64, Vec<OsString>),
}

/// A walk under way over one folder's subtree: the steps it has still to take, and the folders it
/// could not read in full.
struct Pass<'a> {
    conn: &'a Connection,
    source_id: i64,
    top: i64,
    read: Reader<'a>,
    report: &'a mut WalkReport,
    waiting: Vec<Step>,
    listed: HashSet<i64>,
    unread: Vec<i64>,
}

impl Pass<'_> {
    /// One step, its folder found where it is now. A folder gone, or moved out of the source,
    /// since the walk found it is passed over, and one listed already is not listed again.
    fn take(&mut self, step: Step) -> Result<()> {
        let folder_id = match &step {
            Step::Directory(id) | Step::Files(id, _) => *id,
        };
        if matches!(step, Step::Directory(_)) && self.listed.contains(&folder_id) {
            return Ok(());
        }
        if !folders::is_live(self.conn, folder_id)?
            || folders::location(self.conn, folder_id)?.source_id != self.source_id
        {
            return Ok(());
        }
        let dir = paths::folder_dir(self.conn, folder_id)?;
        match step {
            Step::Directory(_) => self.directory(&dir, folder_id),
            Step::Files(_, names) => self.files(&dir, folder_id, names),
        }
    }

    /// A directory's subdirectories found or made as folders and queued, its files queued a turn's
    /// worth at a time, and the first of them recorded.
    fn directory(&mut self, dir: &Path, folder_id: i64) -> Result<()> {
        self.listed.insert(folder_id);
        let mut here = HashMap::from([(dir.to_path_buf(), folder_id)]);
        let mut found = Vec::new();
        let mut names = Vec::new();
        for read in (self.read)(dir) {
            let entry = match read {
                Read::Entry(entry) => entry,
                Read::Unread(at) => {
                    self.unread
                        .push(unread_folder(&here, at.as_deref(), self.top));
                    continue;
                }
            };
            if entry.depth() == 0 {
                continue;
            }
            if entry.file_type().is_dir() {
                let title = entry.file_name().to_string_lossy().to_string();
                let child = match folders::child_id(self.conn, folder_id, &title)? {
                    Some(existing) => existing,
                    None => folders::create(self.conn, folder_id, &title)?,
                };
                here.insert(entry.into_path(), child);
                found.push(child);
            } else if entry.file_type().is_file()
                && !IGNORED_FILES
                    .contains(&entry.file_name().to_string_lossy().to_lowercase().as_str())
            {
                names.push(entry.file_name().to_os_string());
            }
        }
        self.waiting
            .extend(found.into_iter().rev().map(Step::Directory));
        let mut turns: Vec<Vec<OsString>> = names
            .chunks(FILES_PER_TURN)
            .map(<[OsString]>::to_vec)
            .collect();
        let first = if turns.is_empty() {
            Vec::new()
        } else {
            turns.remove(0)
        };
        self.waiting.extend(
            turns
                .into_iter()
                .rev()
                .map(|names| Step::Files(folder_id, names)),
        );
        self.files(dir, folder_id, first)
    }

    fn files(&mut self, dir: &Path, folder_id: i64, names: Vec<OsString>) -> Result<()> {
        for name in names {
            let file = dir.join(name);
            match record_file(self.conn, &file, folder_id, self.source_id) {
                Ok(Outcome::Unchanged) => self.report.unchanged += 1,
                Ok(Outcome::Indexed) => self.report.indexed += 1,
                Err(err) => {
                    let moved_away = std::fs::symlink_metadata(&file)
                        .is_err_and(|gone| gone.kind() == std::io::ErrorKind::NotFound);
                    if !moved_away {
                        eprintln!("could not index {}: {err}", file.display());
                    }
                    keep_unread(self.conn, &file, folder_id)?;
                }
            }
        }
        Ok(())
    }
}

/// The folder a failed read leaves unjudged: the directory it names, else the one holding what it
/// names, else the whole tree.
fn unread_folder(folder_ids: &HashMap<PathBuf, i64>, at: Option<&Path>, root_folder: i64) -> i64 {
    at.and_then(|path| {
        folder_ids
            .get(path)
            .or_else(|| path.parent().and_then(|parent| folder_ids.get(parent)))
    })
    .copied()
    .unwrap_or(root_folder)
}

enum Outcome {
    Unchanged,
    Indexed,
}

fn record_file(conn: &Connection, file: &Path, folder_id: i64, source_id: i64) -> Result<Outcome> {
    let name = file
        .file_name()
        .ok_or_else(|| crate::error::AppError::invalid("a directory entry with no name"))?
        .to_string_lossy()
        .to_string();
    let meta = std::fs::metadata(file)?;
    let size = meta.len() as i64;
    let mtime = mtime_secs(&meta);

    if let Some(existing) = items::existing_by_disk_name(conn, folder_id, &name)?
        && !existing.deleted
        && existing.size_bytes == size
        && existing.mtime == mtime
    {
        items::mark_seen(conn, &existing.uuid)?;
        return Ok(Outcome::Unchanged);
    }

    let id = record_new(conn, name, size, mtime, folder_id, source_id)?;
    let uuid: String = conn.query_row(
        "SELECT uuid FROM item WHERE id = ?1",
        rusqlite::params![id],
        |r| r.get(0),
    )?;
    items::mark_seen(conn, &uuid)?;
    Ok(Outcome::Indexed)
}

/// A file the app is putting in a folder itself under `name`, recorded as a walk would record it,
/// from `file` as it is now. A walk part-way through a source spares it: its file is there.
pub(crate) fn index_arrival(
    conn: &Connection,
    file: &Path,
    name: &str,
    folder_id: i64,
    source_id: i64,
) -> Result<i64> {
    let meta = std::fs::metadata(file)?;
    record_new(
        conn,
        name.to_string(),
        meta.len() as i64,
        mtime_secs(&meta),
        folder_id,
        source_id,
    )
}

fn record_new(
    conn: &Connection,
    name: String,
    size: i64,
    mtime: i64,
    folder_id: i64,
    source_id: i64,
) -> Result<i64> {
    let ext = paths::extension_of(&name);
    let id = items::upsert(
        conn,
        &NewItem {
            uuid: uuid::Uuid::new_v4().to_string(),
            source_id,
            folder_id,
            disk_name: name.clone(),
            ext: ext.clone(),
            orig_name: name,
            hash: None,
            size_bytes: size,
            mtime,
            kind: kind_of(&ext).to_string(),
            width: None,
            height: None,
            duration_ms: None,
            codec: None,
            bitrate: None,
            captured_at: None,
            captured_src: None,
        },
    )?;
    crate::db::tags::rebuild_item(conn, id)?;
    Ok(id)
}

/// Brings the index back in line with what is on disk.
pub fn reconcile(conn: &Connection) -> Result<WalkReport> {
    reconcile_list(
        conn,
        sources::list(conn)?,
        &|| false,
        &|_| {},
        &read_directory,
    )
    .map(Option::unwrap_or_default)
}

/// As [`reconcile`], stopping before the next source or turn of the disk once `halt` says so,
/// having retired nothing in the source it stopped in; `None` when it stopped. `reading` is told
/// each source as its walk begins.
pub fn reconcile_until(
    conn: &Connection,
    halt: &dyn Fn() -> bool,
    reading: &dyn Fn(i64),
) -> Result<Option<WalkReport>> {
    reconcile_list(conn, sources::list(conn)?, halt, reading, &read_directory)
}

/// A source the pass read, and the folders in it at or under one it could not read in full.
struct Walk {
    source_id: i64,
    root: PathBuf,
    kept: HashSet<i64>,
}

enum Walked {
    Read(HashSet<i64>),
    Halted,
    Away,
}

/// The pass itself, over the sources it listed when it started.
fn reconcile_list(
    conn: &Connection,
    listed: Vec<sources::Source>,
    halt: &dyn Fn() -> bool,
    reading: &dyn Fn(i64),
    read: Reader,
) -> Result<Option<WalkReport>> {
    let mut report = WalkReport::default();
    let mut walked: Vec<Walk> = Vec::new();

    for source in listed {
        if halt() {
            return Ok(None);
        }
        let root = PathBuf::from(&source.root);
        if !root.is_dir() {
            continue; // unreachable, so nothing here can be judged
        }
        reading(source.id);
        match walk_source(conn, &source, &mut report, halt, read) {
            Ok(Walked::Read(kept)) => walked.push(Walk {
                source_id: source.id,
                root,
                kept,
            }),
            Ok(Walked::Away) => {}
            Ok(Walked::Halted) => return Ok(None),
            // Removed while this pass ran: it took its folders with it, and the rest still walk.
            Err(err) => {
                if sources::get(conn, source.id)?.is_some() {
                    return Err(err);
                }
            }
        }
    }

    report.folders_retired = retire_vanished_folders(conn, &walked)?;
    Ok(Some(report))
}

/// One source: its directories mirrored, its files recorded, and what vanished from what it read
/// retired. Nothing is retired when `halt` stopped it first, or when its root was not there to be
/// read in full.
fn walk_source(
    conn: &Connection,
    source: &sources::Source,
    report: &mut WalkReport,
    halt: &dyn Fn() -> bool,
    read: Reader,
) -> Result<Walked> {
    let root = PathBuf::from(&source.root);
    let root_folder = folders::source_root_folder(conn, source.id)?;

    items::begin_sweep(conn)?;
    let Some(unread) = record_all(conn, root_folder, source.id, report, halt, read)? else {
        return Ok(Walked::Halted);
    };
    let _turn = super::turn();
    if !root.is_dir() || unread.contains(&root_folder) {
        return Ok(Walked::Away);
    }
    let kept = folders::at_or_under(conn, &unread)?;
    spare_still_there(conn, &root, source.id, None, &kept)?;
    report.items_retired += items::finish_sweep(conn, source.id, &kept)?;
    sources::mark_indexed(conn, source.id)?;
    Ok(Walked::Read(kept))
}

/// Every directory at or under `top` mirrored into folders, and every file recorded, a turn of the
/// disk to each step, with the folders it could not read in full; `None` when `halt` stopped it
/// before a step. DECISIONS.md "A walk only judges what it read".
fn record_all(
    conn: &Connection,
    top: i64,
    source_id: i64,
    report: &mut WalkReport,
    halt: &dyn Fn() -> bool,
    read: Reader,
) -> Result<Option<Vec<i64>>> {
    let mut pass = Pass {
        conn,
        source_id,
        top,
        read,
        report,
        waiting: vec![Step::Directory(top)],
        listed: HashSet::new(),
        unread: Vec::new(),
    };
    while let Some(step) = pass.waiting.pop() {
        if halt() {
            return Ok(None);
        }
        let _turn = super::turn();
        pass.take(step)?;
    }
    Ok(Some(pass.unread))
}

/// Marks seen each item the sweep would retire whose file a walk reading now would find where the
/// index has it: a verb moved it, between two of the walk's turns, somewhere the walk had been.
fn spare_still_there(
    conn: &Connection,
    root: &Path,
    source_id: i64,
    under: Option<i64>,
    kept: &HashSet<i64>,
) -> Result<()> {
    let mut by_folder: BTreeMap<i64, Vec<items::Unseen>> = BTreeMap::new();
    for unseen in items::unseen(conn, source_id, under)? {
        if !kept.contains(&unseen.folder_id) {
            by_folder.entry(unseen.folder_id).or_default().push(unseen);
        }
    }
    let app_data = crate::config::app_data_dir().ok();
    for (folder_id, unseen) in by_folder {
        let dir = paths::folder_dir(conn, folder_id)?;
        if !would_enter(root, &dir, app_data.as_deref()) {
            continue;
        }
        for one in unseen {
            if would_find(&dir.join(&one.disk_name), app_data.as_deref()) {
                items::mark_seen(conn, &one.uuid)?;
            }
        }
    }
    Ok(())
}

/// A file found but not read keeps the row it had.
fn keep_unread(conn: &Connection, file: &Path, folder_id: i64) -> Result<()> {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    if let Some(existing) = items::existing_by_disk_name(conn, folder_id, &name)?
        && !existing.deleted
    {
        items::mark_seen(conn, &existing.uuid)?;
    }
    Ok(())
}

/// One folder read again, as the whole walk reads a source, judging nothing outside its subtree.
/// A folder in an unreachable source is left as it is; one whose own directory is gone retires.
/// `reading` is told its source as the walk begins.
pub fn reconcile_folder(
    conn: &Connection,
    folder_id: i64,
    reading: &dyn Fn(i64),
) -> Result<WalkReport> {
    reconcile_folder_with(conn, folder_id, reading, &read_directory)
}

fn reconcile_folder_with(
    conn: &Connection,
    folder_id: i64,
    reading: &dyn Fn(i64),
    read: Reader,
) -> Result<WalkReport> {
    let mut report = WalkReport::default();
    let (source_id, root, present) = {
        let _turn = super::turn();
        if !folders::is_live(conn, folder_id)? {
            return Ok(report);
        }
        let source_id = folders::location(conn, folder_id)?.source_id;
        let Some(source) = sources::get(conn, source_id)? else {
            return Ok(report);
        };
        let root = PathBuf::from(source.root);
        if !root.is_dir() {
            return Ok(report);
        }
        let present = paths::folder_dir(conn, folder_id)?.is_dir();
        (source_id, root, present)
    };
    let root = root.as_path();
    reading(source_id);
    items::begin_sweep(conn)?;
    let unread = if present {
        let read = record_all(conn, folder_id, source_id, &mut report, &|| false, read)?;
        let Some(unread) = read else {
            return Ok(report);
        };
        unread
    } else {
        Vec::new()
    };
    let (kept, beneath) = {
        let _turn = super::turn();
        if !root.is_dir() || !folders::is_live(conn, folder_id)? {
            return Ok(report);
        }
        let kept = folders::at_or_under(conn, &unread)?;
        spare_still_there(conn, root, source_id, Some(folder_id), &kept)?;
        report.items_retired += items::finish_sweep_under(conn, folder_id, &kept)?;
        if !paths::folder_dir(conn, folder_id)?.is_dir() {
            report.folders_retired = folders::trash_subtree(conn, folder_id)?;
            return Ok(report);
        }
        (kept, folders::descendants(conn, folder_id)?)
    };
    report.folders_retired = retire_gone(conn, root, beneath, &kept)?;
    Ok(report)
}

/// Retires folders whose directory is gone, **only in sources this pass read**, and none in a
/// subtree it could not.
fn retire_vanished_folders(conn: &Connection, walked: &[Walk]) -> Result<i64> {
    let mut retired = 0;
    for walk in walked {
        for folder_id in folders::in_source(conn, walk.source_id)? {
            let _turn = super::turn();
            if folders::is_live(conn, folder_id)?
                && folders::location(conn, folder_id)?.source_id == walk.source_id
            {
                retired += retire_if_gone(conn, &walk.root, folder_id, &walk.kept)?;
            }
        }
    }
    Ok(retired)
}

/// Retires each folder, in the order given and a turn of the disk to each, whose directory is no
/// longer there while its source's root still is, but none in `kept`.
fn retire_gone(
    conn: &Connection,
    root: &Path,
    candidates: Vec<i64>,
    kept: &HashSet<i64>,
) -> Result<i64> {
    let mut retired = 0;
    for folder_id in candidates {
        let _turn = super::turn();
        // An ancestor retired earlier in this loop takes its descendants with
        // it, so anything already gone is skipped rather than counted twice.
        if folders::is_live(conn, folder_id)? {
            retired += retire_if_gone(conn, root, folder_id, kept)?;
        }
    }
    Ok(retired)
}

/// Retires a live folder outside `kept` whose directory is gone while its source's root is there.
fn retire_if_gone(
    conn: &Connection,
    root: &Path,
    folder_id: i64,
    kept: &HashSet<i64>,
) -> Result<i64> {
    if kept.contains(&folder_id) || paths::folder_dir(conn, folder_id)?.is_dir() || !root.is_dir() {
        return Ok(0);
    }
    folders::trash_subtree(conn, folder_id)
}

#[cfg(test)]
pub(crate) mod tests;
