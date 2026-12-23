use super::*;
use crate::fs::{settled_names, settles_to};
use std::cell::RefCell;
use std::rc::Rc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

thread_local! {
    static STAND_IN: RefCell<Option<Rc<Fake>>> = const { RefCell::new(None) };
}

/// This thread's stand-in for the shell, which [`Shell`] hands every file to: one that
/// recycles into a folder of the test's own, unless the test has set another.
pub(crate) fn stand_in() -> Rc<Fake> {
    STAND_IN.with(|cell| {
        Rc::clone(cell.borrow_mut().get_or_insert_with(|| {
            let test = std::thread::current()
                .name()
                .unwrap_or("unnamed")
                .replace("::", "-");
            let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("target/test-bin")
                .join(test);
            let _ = std::fs::remove_dir_all(&dir);
            Rc::new(Fake::new(Stand::Recycles(dir)))
        }))
    })
}

/// Sets this thread's stand-in, for a test that has the shell do something else, or that
/// reads what it was asked.
pub(crate) fn stand_in_as(fake: Fake) -> Rc<Fake> {
    let fake = Rc::new(fake);
    STAND_IN.with(|cell| *cell.borrow_mut() = Some(Rc::clone(&fake)));
    fake
}

/// A stand-in for the shell, doing to each file what the real one might.
pub(crate) enum Stand {
    /// Moves it into a folder of its own, on the same volume, as the Recycle Bin does.
    Recycles(PathBuf),
    /// Deletes it outright, as the shell does where the bin cannot take it.
    Deletes,
    /// Leaves it where it is and says so.
    Fails,
    /// Moves it as [`Stand::Recycles`] does, while something else gives it one more name there.
    Relinks(PathBuf),
    /// Deletes it outright, while something else gives its second name one more name here.
    DeletesWhileLinked(PathBuf),
    /// Moves it as [`Stand::Recycles`] does, and the app stops before the shell returns.
    Stops(PathBuf),
    /// Moves it as [`Stand::Recycles`] does, and another file takes its name before the send
    /// returns.
    Occupied(PathBuf, RefCell<Option<PathBuf>>),
    /// Moves it as [`Stand::Recycles`] does, and says it gave it the second name instead.
    Misplaces(PathBuf, PathBuf),
}

pub(crate) struct Fake {
    pub(crate) stand: Stand,
    /// Names the shell deletes outright, saying it recycles them, whatever it does with the
    /// rest.
    pub(crate) deletes: Vec<String>,
    /// Names the shell says it cannot recycle, as for a file too large for the bin.
    pub(crate) unrecyclable: Vec<String>,
    pub(crate) asked: RefCell<Vec<PathBuf>>,
    /// Each name a file was taken back out of.
    pub(crate) let_go: RefCell<Vec<PathBuf>>,
    /// Folders standing for drives with no Recycle Bin, each with the drive's name.
    pub(crate) binless: Vec<(PathBuf, String)>,
}

impl Fake {
    pub(crate) fn new(stand: Stand) -> Fake {
        Fake {
            stand,
            deletes: Vec::new(),
            unrecyclable: Vec::new(),
            asked: RefCell::default(),
            let_go: RefCell::default(),
            binless: Vec::new(),
        }
    }

    /// The folder it recycles into, as a bin of its own.
    pub(crate) fn dir(&self) -> Option<&Path> {
        match &self.stand {
            Stand::Recycles(bin)
            | Stand::Relinks(bin)
            | Stand::Stops(bin)
            | Stand::Occupied(bin, _)
            | Stand::Misplaces(bin, _) => Some(bin),
            _ => None,
        }
    }
}

/// A name in `bin` for `file`: its own, or, once that is taken, one the bin makes up, as the
/// shell's own does for every file.
fn binned_name(bin: &Path, file: &Path) -> PathBuf {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    let mut at = bin.join(&*name);
    let mut made = 0;
    while std::fs::symlink_metadata(&at).is_ok() {
        made += 1;
        at = bin.join(format!("$R{made}-{name}"));
    }
    at
}

impl Fake {
    /// What the stand does with a file the shell goes on to delete, and the name it says it
    /// gave it in the bin.
    fn act(&self, file: &Path) -> io::Result<Option<PathBuf>> {
        let name = file.file_name().unwrap_or_default().to_string_lossy();
        if self.deletes.iter().any(|one| name.contains(one.as_str())) {
            return std::fs::remove_file(file).map(|()| None);
        }
        let recycle = |bin: &Path| -> io::Result<PathBuf> {
            std::fs::create_dir_all(bin)?;
            let at = binned_name(bin, file);
            std::fs::rename(file, &at)?;
            Ok(at)
        };
        match &self.stand {
            Stand::Recycles(bin) => recycle(bin).map(Some),
            Stand::Deletes => std::fs::remove_file(file).map(|()| None),
            Stand::Fails => Err(io::Error::other("refused")),
            Stand::Relinks(bin) => {
                std::fs::create_dir_all(bin)?;
                let name = file.file_name().unwrap_or_default();
                std::fs::rename(file, bin.join(name))?;
                std::fs::hard_link(bin.join(name), bin.join("another"))?;
                Ok(Some(bin.join(name)))
            }
            Stand::DeletesWhileLinked(outside) => {
                std::fs::remove_file(file)?;
                std::fs::hard_link(hold_of(file), outside).map(|()| None)
            }
            Stand::Stops(bin) => {
                recycle(bin)?;
                panic!("the app stopped");
            }
            Stand::Occupied(bin, taken) => {
                let at = recycle(bin)?;
                *taken.borrow_mut() = Some(file.to_path_buf());
                Ok(Some(at))
            }
            Stand::Misplaces(bin, said) => {
                recycle(bin)?;
                Ok(Some(said.clone()))
            }
        }
    }
}

impl Bin for Fake {
    /// Asks the app's own [`Watch`] before the stand acts, as the shell asks the sink, with
    /// the flags the shell would give a file it can recycle or one it cannot.
    fn take(&self, file: &Path) -> io::Result<Option<PathBuf>> {
        self.asked.borrow_mut().push(file.to_path_buf());
        let name = file.file_name().unwrap_or_default().to_string_lossy();
        let recyclable = !self
            .unrecyclable
            .iter()
            .any(|one| name.contains(one.as_str()));
        let mut watch = Watch::default();
        if !watch.before_delete(if recyclable { RECYCLES } else { 0 }) {
            return watch.outcome(Ok(()), true);
        }
        let done = self.act(file);
        let newly = done.as_ref().ok().cloned().flatten();
        watch.after_delete(done.is_ok(), newly);
        watch.outcome(done.map(|_| ()), false)
    }

    fn holds(&self, name: &Path) -> bool {
        if let Stand::Occupied(_, taken) = &self.stand
            && let Some(file) = taken.borrow_mut().take()
        {
            std::fs::write(file, "theirs").unwrap();
        }
        let Some(bin) = self.dir() else {
            return false;
        };
        plain_lower(name).starts_with(plain_lower(bin))
    }

    fn let_go(&self, binned: &Path) -> io::Result<()> {
        self.let_go.borrow_mut().push(binned.to_path_buf());
        Ok(())
    }

    fn binless(&self, path: &Path) -> Option<String> {
        self.binless
            .iter()
            .find(|(drive, _)| plain_lower(path).starts_with(plain_lower(drive)))
            .map(|(_, name)| name.clone())
    }
}

/// A path as the stand-in compares it: plain, and in lower case.
fn plain_lower(path: &Path) -> PathBuf {
    let text = path.to_string_lossy().to_lowercase();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

/// A send with nothing to mark, its second name let go as soon as the bin has the file.
fn send(bin: &dyn Bin, file: &Path) -> io::Result<Sent> {
    let sent = super::send(bin, file, |_, _| Ok(()))?;
    if let Sent::Recycled(binned) = &sent {
        release(file, &binned.file)?;
    }
    Ok(sent)
}

fn recycled(sent: Sent) -> bool {
    matches!(sent, Sent::Recycled(_))
}

fn scratch(name: &str) -> PathBuf {
    let dir = crate::testing::scratch("recycle", name);
    std::fs::create_dir_all(dir.join("trash")).unwrap();
    dir
}

/// `trash/one.jpg`, with `others` more names for it in `elsewhere/`, as a dedup tool or a
/// link-based backup leaves a file.
fn one_with_names(dir: &Path, others: u32) -> PathBuf {
    let file = dir.join("trash/one.jpg");
    std::fs::write(&file, "one").unwrap();
    std::fs::create_dir_all(dir.join("elsewhere")).unwrap();
    for other in 0..others {
        std::fs::hard_link(&file, dir.join(format!("elsewhere/{other}.jpg"))).unwrap();
    }
    file
}

#[test]
fn a_file_the_bin_takes_is_in_it_and_nothing_is_left_beside_where_it_was() {
    for others in [0, 1, 2] {
        let dir = scratch(&format!("recycled-{others}"));
        let file = one_with_names(&dir, others);
        let bin = Fake::new(Stand::Recycles(dir.join("bin")));

        let recycled = dir.join("bin/one.jpg");
        let sent = send(&bin, &file).unwrap();
        assert_eq!(
            sent,
            Sent::Recycled(Binned {
                path: recycled.clone(),
                file: file_at(&recycled).unwrap(),
            }),
            "{others}"
        );
        assert_eq!(std::fs::read_to_string(&recycled).unwrap(), "one");
        assert_eq!(identity(&recycled).unwrap().links, others + 1);
        settles_to(&dir.join("trash"), &[]);
    }
}

#[test]
fn a_file_the_shell_deletes_outright_is_put_back_and_refused() {
    let dir = scratch("deleted");
    let file = dir.join("trash/one.jpg");
    std::fs::write(&file, "one").unwrap();
    let bin = Fake::new(Stand::Deletes);

    assert_eq!(send(&bin, &file).unwrap(), Sent::Refused);
    assert_eq!(bin.asked.borrow().as_slice(), std::slice::from_ref(&file));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    settles_to(&dir.join("trash"), &["one.jpg"]);
    assert_eq!(identity(&file).unwrap().links, 1);
}

#[test]
fn a_file_with_another_name_elsewhere_the_shell_deletes_outright_is_put_back_and_refused() {
    for others in [1, 2] {
        let dir = scratch(&format!("deleted-linked-{others}"));
        let file = one_with_names(&dir, others);

        assert_eq!(
            send(&Fake::new(Stand::Deletes), &file).unwrap(),
            Sent::Refused
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
        settles_to(&dir.join("trash"), &["one.jpg"]);
        assert_eq!(identity(&file).unwrap().links, others + 1);
    }
}

#[test]
fn a_file_the_shell_leaves_is_refused_and_untouched() {
    for others in [0, 1] {
        let dir = scratch(&format!("left-{others}"));
        let file = one_with_names(&dir, others);

        assert_eq!(
            send(&Fake::new(Stand::Fails), &file).unwrap(),
            Sent::Refused
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
        settles_to(&dir.join("trash"), &["one.jpg"]);
        assert_eq!(identity(&file).unwrap().links, others + 1);
    }
}

#[test]
fn a_file_the_bin_takes_while_it_gains_a_name_there_is_still_recycled() {
    let dir = scratch("relinked");
    let file = one_with_names(&dir, 1);

    let bin = Fake::new(Stand::Relinks(dir.join("bin")));
    assert!(recycled(send(&bin, &file).unwrap()));
    settles_to(&dir.join("trash"), &[]);
    assert_eq!(
        std::fs::read_to_string(dir.join("bin/one.jpg")).unwrap(),
        "one"
    );
    assert_eq!(identity(&dir.join("bin/one.jpg")).unwrap().links, 3);
}

#[test]
fn a_file_deleted_outright_while_it_gains_a_name_elsewhere_is_put_back_and_refused() {
    for others in [0, 1] {
        let dir = scratch(&format!("deleted-relinked-{others}"));
        let file = one_with_names(&dir, others);
        let outside = dir.join("elsewhere/outside.jpg");

        let bin = Fake::new(Stand::DeletesWhileLinked(outside.clone()));
        assert_eq!(send(&bin, &file).unwrap(), Sent::Refused, "{others}");
        settles_to(&dir.join("trash"), &["one.jpg"]);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
        assert_eq!(identity(&file).unwrap().links, others + 2);
        assert!(
            identity(&file)
                .unwrap()
                .same_as(&identity(&outside).unwrap())
        );
    }
}

#[cfg(windows)]
#[test]
fn a_file_has_every_one_of_its_names_and_the_shells_bin_is_at_its_volumes_root() {
    let dir = scratch("names");
    let file = one_with_names(&dir, 2);

    let lower = |paths: Vec<PathBuf>| -> Vec<PathBuf> {
        let mut lowered: Vec<PathBuf> = paths
            .iter()
            .map(|path| PathBuf::from(path.to_string_lossy().to_lowercase()))
            .collect();
        lowered.sort();
        lowered
    };
    assert_eq!(
        lower(names_of(&file).unwrap()),
        lower(
            [
                dir.join("elsewhere/0.jpg"),
                dir.join("elsewhere/1.jpg"),
                file.clone(),
            ]
            .iter()
            .map(|path| verbatim(path).unwrap())
            .collect()
        )
    );

    let volume = volume_of(&dir).unwrap();
    let shell = RecycleBin;
    assert!(shell.holds(&volume.join(r"$Recycle.Bin\S-1-5-21\$RAB12CD.jpg")));
    assert!(shell.holds(&volume.join(r"$RECYCLE.BIN\S-1-5-21\$RAB12CD.jpg")));
    assert!(!shell.holds(&dir.join(r"$Recycle.Bin\S-1-5-21\$RAB12CD.jpg")));
    assert!(!shell.holds(&file));
    let plain = volume.to_string_lossy().replace(r"\\?\", "");
    assert!(shell.holds(&Path::new(&plain).join(r"$Recycle.Bin\S-1-5-21\$RAB12CD.jpg")));
}

/// How long `path` is as the shell counts it, in UTF-16 units.
#[cfg(windows)]
fn units(path: &Path) -> usize {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().count()
}

#[cfg(windows)]
#[test]
fn a_file_whose_second_name_is_past_max_path_is_still_recycled() {
    let dir = scratch("long");
    let trash = dir.join("trash");
    let room = 255 - units(&trash);
    let file = trash.join(format!("{}.jpg", "a".repeat(room - 5)));
    assert!(units(&file) < 260 && units(&hold_of(&file)) >= 260);
    std::fs::write(&file, "one").unwrap();
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));

    assert!(recycled(send(&bin, &file).unwrap()));
    settles_to(&trash, &[]);
    assert_eq!(
        settled_names(&dir.join("bin"), |seen| seen.len() == 1).len(),
        1
    );
}

#[test]
fn a_file_whose_names_cannot_be_read_is_refused_and_never_handed_to_the_shell() {
    let dir = scratch("unreadable");
    let file = one_with_names(&dir, 1);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    names_unreadable();

    assert_eq!(send(&bin, &file).unwrap(), Sent::Unheld(None));
    assert!(bin.asked.borrow().is_empty());
    settles_to(&dir.join("trash"), &["one.jpg"]);
    assert_eq!(identity(&file).unwrap().links, 2);
    assert!(!dir.join("bin").exists());
}

#[test]
fn a_file_that_cannot_be_given_a_second_name_is_never_handed_to_the_shell_and_says_why() {
    let dir = scratch("unlinkable");
    let file = one_with_names(&dir, 0);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    links_fail(87);

    assert_eq!(send(&bin, &file).unwrap(), Sent::Unheld(Some(87)));
    assert!(bin.asked.borrow().is_empty());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    settles_to(&dir.join("trash"), &["one.jpg"]);
    assert_eq!(identity(&file).unwrap().links, 1);
}

#[test]
fn a_file_gone_before_its_second_name_is_made_counts_as_gone() {
    let dir = scratch("unlinkable-gone");
    let file = one_with_names(&dir, 0);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    links_fail(2);

    assert_eq!(send(&bin, &file).unwrap(), Sent::Gone);
    assert!(bin.asked.borrow().is_empty());
}

/// What the disk says of a second name on a drive without hard links, and of one past the
/// names NTFS allows a file.
#[cfg(windows)]
const NO_SECOND_NAME: [i32; 3] = [1, 50, 1142];

#[cfg(windows)]
#[test]
fn a_file_that_can_never_have_a_second_name_is_recycled_where_the_shell_says() {
    for code in NO_SECOND_NAME {
        let dir = scratch(&format!("linkless-{code}"));
        let file = one_with_names(&dir, 0);
        let bin = Fake::new(Stand::Recycles(dir.join("bin")));
        links_fail(code);

        let recycled = dir.join("bin/one.jpg");
        assert_eq!(
            send(&bin, &file).unwrap(),
            Sent::Recycled(Binned {
                path: recycled.clone(),
                file: file_at(&recycled).unwrap(),
            }),
            "{code}"
        );
        assert_eq!(bin.asked.borrow().as_slice(), std::slice::from_ref(&file));
        assert_eq!(std::fs::read_to_string(&recycled).unwrap(), "one");
        settles_to(&dir.join("trash"), &[]);
    }
}

#[cfg(windows)]
#[test]
fn a_file_the_shell_says_it_cannot_recycle_is_never_deleted_on_any_drive() {
    for code in [None, Some(1), Some(1142)] {
        let at = code.map_or("linked".to_owned(), |code| code.to_string());
        let dir = scratch(&format!("unrecyclable-{at}"));
        let file = one_with_names(&dir, 1);
        let mut bin = Fake::new(Stand::Deletes);
        bin.unrecyclable.push("one".into());
        if let Some(code) = code {
            links_fail(code);
        }

        assert_eq!(send(&bin, &file).unwrap(), Sent::Refused, "{at}");
        assert_eq!(bin.asked.borrow().as_slice(), std::slice::from_ref(&file));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
        settles_to(&dir.join("trash"), &["one.jpg"]);
        assert_eq!(identity(&file).unwrap().links, 2);

        assert_eq!(
            send(&Fake::new(Stand::Fails), &file).unwrap(),
            Sent::Refused
        );
        settles_to(&dir.join("trash"), &["one.jpg"]);
    }
}

/// Writes `text` at `path`, last written at `when`.
#[cfg(windows)]
fn written(path: &Path, text: &str, when: SystemTime) {
    std::fs::write(path, text).unwrap();
    let file = std::fs::OpenOptions::new().write(true).open(path).unwrap();
    file.set_modified(when).unwrap();
}

#[cfg(windows)]
#[test]
fn a_file_without_a_second_name_is_never_recorded_under_a_name_that_is_not_it() {
    let dir = scratch("linkless-untraced");
    let file = dir.join("trash/one.jpg");
    links_fail(1);

    std::fs::write(&file, "one").unwrap();
    assert_eq!(
        send(&Fake::new(Stand::Deletes), &file).unwrap(),
        Sent::Untraced
    );

    let when = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    let longer = dir.join("bin/$Rlonger.jpg");
    written(&longer, "another", when);
    let later = dir.join("bin/$Rlater.jpg");
    written(&later, "two", when + Duration::from_secs(60));
    let outside = dir.join("outside.jpg");
    written(&outside, "one", when);
    for said in [&longer, &later, &outside] {
        written(&file, "one", when);
        let bin = Fake::new(Stand::Misplaces(dir.join("bin"), said.clone()));
        let sent = send(&bin, &file).unwrap();
        assert_eq!(sent, Sent::Untraced, "{}", said.display());
    }
    assert_eq!(std::fs::read_to_string(&longer).unwrap(), "another");
    assert_eq!(std::fs::read_to_string(&later).unwrap(), "two");
    settles_to(
        &dir.join("bin"),
        &[
            "$R1-one.jpg",
            "$R2-one.jpg",
            "$Rlater.jpg",
            "$Rlonger.jpg",
            "one.jpg",
        ],
    );
}

#[cfg(windows)]
#[test]
fn a_file_without_a_second_name_is_never_recorded_in_the_bin_of_another_volume() {
    let dir = scratch("linkless-elsewhere");
    let file = one_with_names(&dir, 0);
    links_fail(1);
    volumes_read_as(Some("another"));

    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    assert_eq!(send(&bin, &file).unwrap(), Sent::Untraced);
    settles_to(&dir.join("bin"), &["one.jpg"]);
}

#[cfg(windows)]
#[test]
fn a_file_without_a_second_name_whose_volume_cannot_be_read_is_never_handed_to_the_shell() {
    let dir = scratch("linkless-volume-unread");
    let file = one_with_names(&dir, 0);
    links_fail(1);
    volumes_read_as(None);

    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    assert_eq!(send(&bin, &file).unwrap(), Sent::Unheld(None));
    assert!(bin.asked.borrow().is_empty());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    settles_to(&dir.join("trash"), &["one.jpg"]);
}

#[cfg(windows)]
#[test]
fn a_file_without_a_second_name_the_disk_cannot_answer_for_is_refused_not_gone() {
    const NOT_READY: i32 = 21;
    for code in [NOT_READY, 32] {
        let dir = scratch(&format!("linkless-unseen-{code}"));
        let file = one_with_names(&dir, 0);
        links_fail(1);
        unseen_after(code);

        assert_eq!(
            send(&Fake::new(Stand::Fails), &file).unwrap(),
            Sent::Refused,
            "{code}"
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    }
}

#[test]
fn with_a_second_name_the_name_the_shell_says_it_gave_is_never_the_one_recorded() {
    let dir = scratch("linked-misplaced");
    let file = one_with_names(&dir, 0);
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    let other = dir.join("bin/$Rother.jpg");
    std::fs::write(&other, "one").unwrap();
    let bin = Fake::new(Stand::Misplaces(dir.join("bin"), other.clone()));

    let recycled = dir.join("bin/one.jpg");
    assert_eq!(
        send(&bin, &file).unwrap(),
        Sent::Recycled(Binned {
            path: recycled.clone(),
            file: file_at(&recycled).unwrap(),
        })
    );
    assert_ne!(file_at(&other), file_at(&recycled));
    settles_to(&dir.join("trash"), &[]);
}

#[test]
fn the_sink_lets_the_shell_delete_only_into_the_bin() {
    let others = 0x1 | 0x400 | 0x2000;
    for (flags, recycles) in [
        (RECYCLES, true),
        (RECYCLES | others, true),
        (0, false),
        (others, false),
    ] {
        let mut watch = Watch::default();
        assert_eq!(watch.before_delete(flags), recycles, "{flags:#x}");
        watch.after_delete(true, Some(PathBuf::from("bin/$R1.jpg")));
        let outcome = watch.outcome(Ok(()), !recycles);
        assert_eq!(
            outcome.ok(),
            recycles.then(|| Some(PathBuf::from("bin/$R1.jpg"))),
            "{flags:#x}"
        );
    }
}

#[test]
fn the_sink_says_where_the_file_went_only_when_the_shell_asked_first_and_it_went() {
    let bin = || Some(PathBuf::from("bin/$R1.jpg"));
    let asked = |deleted, newly: Option<PathBuf>| {
        let mut watch = Watch::default();
        assert!(watch.before_delete(RECYCLES));
        watch.after_delete(deleted, newly);
        watch
    };
    let went = |watch: Watch| watch.outcome(Ok(()), false).unwrap();
    assert_eq!(went(asked(true, bin())), bin());
    assert_eq!(went(asked(true, None)), None);
    assert_eq!(went(asked(false, bin())), None);
    assert!(asked(true, bin()).outcome(Ok(()), true).is_err());
    let failed = Err(io::Error::other("failed"));
    assert!(asked(true, bin()).outcome(failed, false).is_err());

    let mut unasked = Watch::default();
    unasked.after_delete(true, bin());
    assert!(unasked.outcome(Ok(()), false).is_err());

    let mut stopped = Watch::default();
    assert!(!stopped.before_delete(0));
    stopped.after_delete(true, bin());
    assert!(stopped.outcome(Ok(()), false).is_err());
}

#[cfg(windows)]
#[test]
fn the_sink_reads_the_flag_the_shell_sets() {
    use windows::Win32::UI::Shell::TSF_DELETE_RECYCLE_IF_POSSIBLE;
    assert_eq!(RECYCLES, TSF_DELETE_RECYCLE_IF_POSSIBLE.0 as u32);
}

#[cfg(windows)]
#[test]
fn a_file_whose_path_is_past_max_path_is_never_handed_to_the_shell_and_is_too_long() {
    let dir = scratch("too-long");
    let trash = dir.join("trash");
    for (room, sent) in [(259, None), (260, Some(Sent::TooLong))] {
        let name = format!("{}.jpg", "a".repeat(room - units(&trash) - 5));
        let file = trash.join(&name);
        assert_eq!(units(&file), room);
        std::fs::write(&file, "one").unwrap();
        let bin = Fake::new(Stand::Recycles(dir.join("bin")));

        let got = send(&bin, &file).unwrap();

        if let Some(sent) = sent {
            assert_eq!(got, sent);
            assert!(bin.asked.borrow().is_empty());
            assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
            settles_to(&trash, &[name.as_str()]);
            assert_eq!(identity(&file).unwrap().links, 1);
        } else {
            assert!(recycled(got), "{room}");
            settles_to(&trash, &[]);
        }
    }
}

#[cfg(windows)]
#[test]
fn any_drive_is_named_as_explorer_names_it() {
    let dir = scratch("drive-of");
    let root = volume_of(&dir).unwrap();
    let letter = plain(&root)
        .to_string_lossy()
        .trim_end_matches('\\')
        .to_owned();

    let named = drive_of(&dir.join("trash/one.jpg"));

    assert!(named.ends_with(&format!(" ({letter})")), "{named}");
    assert_eq!(drive_of(&dir), named);
}

#[test]
fn a_name_already_in_the_bin_never_counts_as_the_send() {
    for deleted in [true, false] {
        let dir = scratch(&format!("in-bin-already-{deleted}"));
        let file = dir.join("trash/one.jpg");
        std::fs::write(&file, "one").unwrap();
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        std::fs::hard_link(&file, dir.join("bin/$Rold.jpg")).unwrap();
        let mut bin = Fake::new(Stand::Recycles(dir.join("bin")));
        if deleted {
            bin.deletes.push("one".into());
        }

        let sent = send(&bin, &file).unwrap();
        if deleted {
            assert_eq!(sent, Sent::Refused);
            settles_to(&dir.join("trash"), &["one.jpg"]);
            assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
            settles_to(&dir.join("bin"), &["$Rold.jpg"]);
        } else {
            assert!(recycled(sent));
            settles_to(&dir.join("trash"), &[]);
            settles_to(&dir.join("bin"), &["$Rold.jpg", "one.jpg"]);
        }
    }
}

#[test]
fn a_file_already_gone_is_not_sent_and_counts_as_gone() {
    let dir = scratch("gone");
    let bin = Fake::new(Stand::Deletes);
    assert_eq!(send(&bin, &dir.join("trash/one.jpg")).unwrap(), Sent::Gone);
    assert!(bin.asked.borrow().is_empty());
}

#[test]
fn a_hold_a_send_cut_short_left_is_settled_and_nothing_is_lost() {
    let dir = scratch("cut-short");
    let file = dir.join("trash/one.jpg");
    let hold = hold_of(&file);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));

    // Cut short before the shell was asked: both names, one file.
    std::fs::write(&file, "one").unwrap();
    std::fs::hard_link(&file, &hold).unwrap();
    assert!(recycled(send(&bin, &file).unwrap()));
    settles_to(&dir.join("trash"), &[]);

    // Cut short after the shell deleted it outright: the hold is the file.
    std::fs::write(&hold, "two").unwrap();
    assert_eq!(
        send(&Fake::new(Stand::Fails), &file).unwrap(),
        Sent::Refused
    );
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "two");
    settles_to(&dir.join("trash"), &["one.jpg"]);

    // Cut short after the bin took it: the hold is the file again, and is sent once more.
    std::fs::hard_link(&file, &hold).unwrap();
    std::fs::rename(&file, dir.join("bin/two.jpg")).unwrap();
    let again = Fake::new(Stand::Recycles(dir.join("bin")));
    let Sent::Recycled(binned) = send(&again, &file).unwrap() else {
        panic!("not recycled");
    };
    assert_eq!(again.asked.borrow().as_slice(), std::slice::from_ref(&file));
    settles_to(&dir.join("trash"), &[]);
    for twin in [dir.join("bin/two.jpg"), binned.path] {
        assert_eq!(std::fs::read_to_string(twin).unwrap(), "two");
    }
    assert_eq!(
        std::fs::read_to_string(dir.join("bin/one.jpg")).unwrap(),
        "one"
    );
}

#[test]
fn a_recycled_file_keeps_its_second_name_until_its_send_is_released() {
    let dir = scratch("kept");
    let file = one_with_names(&dir, 0);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    let told = RefCell::new(None);

    let Sent::Recycled(binned) = super::send(&bin, &file, |itself, before| {
        *told.borrow_mut() = Some((itself.to_owned(), before.to_vec()));
        Ok(())
    })
    .unwrap() else {
        panic!("not recycled");
    };
    let (itself, before) = told.into_inner().unwrap();
    assert_eq!(itself, binned.file);
    assert_eq!(before.len(), 2);
    settles_to(&dir.join("trash"), &[".one.jpg.recycling"]);

    release(&file, &binned.file).unwrap();
    settles_to(&dir.join("trash"), &[]);
    assert_eq!(identity(&binned.path).unwrap().links, 1);
}

#[test]
fn a_send_whose_names_cannot_be_kept_never_asks_the_shell() {
    let dir = scratch("unkept");
    let file = one_with_names(&dir, 0);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));

    let sent = super::send(&bin, &file, |_, _| Err(io::Error::other("no room")));
    assert!(sent.is_err());
    assert!(bin.asked.borrow().is_empty());
    settles_to(&dir.join("trash"), &["one.jpg"]);
    assert_eq!(identity(&file).unwrap().links, 1);
}

/// `trash/one.jpg` held under its second name, with every name it has then.
fn one_held(dir: &Path) -> (PathBuf, String, Vec<PathBuf>) {
    let file = dir.join("trash/one.jpg");
    std::fs::hard_link(&file, hold_of(&file)).unwrap();
    let before = names_of(&hold_of(&file)).unwrap();
    (file.clone(), identity(&file).unwrap().key(), before)
}

#[test]
fn a_send_cut_short_once_the_bin_took_the_file_finds_it_by_the_name_it_gained_there() {
    let dir = scratch("cut-after-take");
    std::fs::write(dir.join("trash/one.jpg"), "one").unwrap();
    let (file, itself, before) = one_held(&dir);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    assert!(found_in_bin(&bin, &file, &itself, &before).is_none());

    bin.take(&file).unwrap();

    let found = found_in_bin(&bin, &file, &itself, &before).unwrap();
    assert_eq!(found.path, dir.join("bin/one.jpg"));
    assert_eq!(found.file, itself);
    assert!(found_in_bin(&bin, &file, "another", &before).is_none());
    std::fs::write(&file, "theirs").unwrap();
    assert_eq!(found_in_bin(&bin, &file, &itself, &before), Some(found));
    std::fs::remove_file(&file).unwrap();
    release(&file, &itself).unwrap();
    settles_to(&dir.join("trash"), &[]);
}

#[test]
fn a_send_cut_short_finds_nothing_by_a_name_the_file_had_in_the_bin_before() {
    let dir = scratch("cut-in-bin-already");
    std::fs::write(dir.join("trash/one.jpg"), "one").unwrap();
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    std::fs::hard_link(dir.join("trash/one.jpg"), dir.join("bin/$Rold.jpg")).unwrap();
    let (file, itself, before) = one_held(&dir);
    let bin = Fake::new(Stand::Deletes);
    bin.take(&file).unwrap();

    let looked = Fake::new(Stand::Recycles(dir.join("bin")));
    assert!(found_in_bin(&looked, &file, &itself, &before).is_none());
    settle_beside(&file).unwrap();
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    settles_to(&dir.join("trash"), &["one.jpg"]);
}

#[test]
fn releasing_a_second_name_that_is_the_last_of_its_file_puts_it_back() {
    let dir = scratch("release-lone");
    std::fs::write(dir.join("trash/one.jpg"), "one").unwrap();
    let (file, itself, _) = one_held(&dir);
    std::fs::remove_file(&file).unwrap();

    release(&file, &itself).unwrap();
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    settles_to(&dir.join("trash"), &["one.jpg"]);
}

#[test]
fn a_lone_hold_with_another_name_elsewhere_is_put_back_never_taken_for_the_bins() {
    let dir = scratch("lone-linked");
    let file = dir.join("trash/one.jpg");
    let hold = hold_of(&file);
    std::fs::write(&hold, "one").unwrap();
    std::fs::create_dir_all(dir.join("elsewhere")).unwrap();
    std::fs::hard_link(&hold, dir.join("elsewhere/one.jpg")).unwrap();

    assert_eq!(
        send(&Fake::new(Stand::Fails), &file).unwrap(),
        Sent::Refused
    );
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    settles_to(&dir.join("trash"), &["one.jpg"]);
    assert_eq!(identity(&file).unwrap().links, 2);
}

#[test]
fn a_hold_that_is_another_file_is_never_removed() {
    let dir = scratch("stranger");
    let file = dir.join("trash/one.jpg");
    std::fs::write(&file, "one").unwrap();
    std::fs::write(hold_of(&file), "another").unwrap();

    assert!(send(&Fake::new(Stand::Deletes), &file).is_err());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "one");
    assert_eq!(std::fs::read_to_string(hold_of(&file)).unwrap(), "another");
}

#[cfg(windows)]
#[test]
fn a_fixed_drive_has_a_recycle_bin_and_one_without_is_named_as_explorer_names_it() {
    use windows_sys::Win32::System::WindowsProgramming::{DRIVE_REMOTE, DRIVE_REMOVABLE};

    let dir = scratch("drive");
    assert_eq!(RecycleBin.binless(&dir.join("trash/one.jpg")), None);

    let stick = Path::new(r"E:\");
    assert_eq!(
        drive_name(stick, DRIVE_REMOVABLE, Some("HOLIDAY".into())),
        "HOLIDAY (E:)"
    );
    assert_eq!(
        drive_name(stick, DRIVE_REMOVABLE, Some(String::new())),
        "USB Drive (E:)"
    );
    assert_eq!(drive_name(stick, DRIVE_REMOVABLE, None), "USB Drive (E:)");
    assert_eq!(
        drive_name(Path::new(r"Z:\"), DRIVE_REMOTE, None),
        "Network Drive (Z:)"
    );
    assert_eq!(
        drive_name(Path::new(r"\\nas\Photos\"), DRIVE_REMOTE, Some("x".into())),
        r"Photos (\\nas)"
    );
}

/// `trash/one.jpg`, with `others` more names elsewhere, sent into `bin/` beside it.
fn binned_one(dir: &Path, others: u32) -> (Fake, Binned) {
    let file = one_with_names(dir, others);
    let bin = Fake::new(Stand::Recycles(dir.join("bin")));
    let Sent::Recycled(binned) = send(&bin, &file).unwrap() else {
        panic!("not recycled");
    };
    (bin, binned)
}

#[test]
fn a_purge_deletes_the_bins_name_for_the_file_and_its_record_and_its_other_names_stay() {
    let dir = scratch("purge");
    let (bin, binned) = binned_one(&dir, 1);

    purge(&bin, &binned.path, &binned.file).unwrap();

    assert!(std::fs::symlink_metadata(&binned.path).is_err());
    settles_to(&dir.join("bin"), &[]);
    assert_eq!(bin.let_go.borrow().as_slice(), [binned.path]);
    let elsewhere = dir.join("elsewhere/0.jpg");
    assert_eq!(std::fs::read_to_string(&elsewhere).unwrap(), "one");
    assert_eq!(identity(&elsewhere).unwrap().links, 1);
}

#[test]
fn a_purge_never_deletes_a_name_outside_the_bin_even_of_the_file_itself() {
    let dir = scratch("purge-outside");
    let (bin, binned) = binned_one(&dir, 1);
    let elsewhere = dir.join("elsewhere/0.jpg");

    assert!(purge(&bin, &elsewhere, &binned.file).is_err());

    assert_eq!(std::fs::read_to_string(&elsewhere).unwrap(), "one");
    assert_eq!(std::fs::read_to_string(&binned.path).unwrap(), "one");
    assert!(bin.let_go.borrow().is_empty());
}

#[test]
fn a_purge_never_deletes_another_file_that_took_the_bins_name() {
    let dir = scratch("purge-another");
    let (bin, binned) = binned_one(&dir, 0);
    std::fs::remove_file(&binned.path).unwrap();
    std::fs::write(&binned.path, "another").unwrap();

    assert!(purge(&bin, &binned.path, &binned.file).is_err());

    assert_eq!(std::fs::read_to_string(&binned.path).unwrap(), "another");
    assert!(bin.let_go.borrow().is_empty());
}

#[test]
fn a_purge_never_removes_a_directory_at_the_bins_name() {
    let dir = scratch("purge-directory");
    let (bin, binned) = binned_one(&dir, 0);
    std::fs::remove_file(&binned.path).unwrap();
    std::fs::create_dir(&binned.path).unwrap();
    std::fs::write(binned.path.join("inside.txt"), "inside").unwrap();

    assert!(purge(&bin, &binned.path, &binned.file).is_err());

    assert!(binned.path.join("inside.txt").is_file());
}

#[test]
fn a_read_only_file_in_the_bin_is_purged_all_the_same() {
    let dir = scratch("purge-read-only");
    let (bin, binned) = binned_one(&dir, 0);
    let mut permissions = std::fs::metadata(&binned.path).unwrap().permissions();
    permissions.set_readonly(true);
    std::fs::set_permissions(&binned.path, permissions).unwrap();

    purge(&bin, &binned.path, &binned.file).unwrap();

    settles_to(&dir.join("bin"), &[]);
}

#[cfg(windows)]
#[test]
fn a_file_in_the_bin_another_app_has_open_is_not_purged_and_stays_whole() {
    use std::os::windows::fs::OpenOptionsExt;

    let dir = scratch("purge-in-use");
    let (bin, binned) = binned_one(&dir, 0);
    let open = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&binned.path)
        .unwrap();

    let refused = purge(&bin, &binned.path, &binned.file);
    drop(open);

    assert!(refused.is_err());
    assert_eq!(std::fs::read_to_string(&binned.path).unwrap(), "one");
    assert!(bin.let_go.borrow().is_empty());
}

#[test]
fn letting_go_of_a_file_outside_the_bin_never_removes_its_neighbour() {
    let dir = scratch("let-go");
    let record = dir.join("trash/$IABC123.jpg");
    std::fs::write(&record, "a record").unwrap();

    RecycleBin.let_go(&dir.join("trash/$RABC123.jpg")).unwrap();
    assert_eq!(std::fs::read_to_string(&record).unwrap(), "a record");
}

#[test]
fn a_file_goes_only_once_the_serial_of_its_drive_is_taken() {
    let dir = scratch("delete-on").join("here");
    std::fs::create_dir(&dir).unwrap();
    let file = dir.join("a.jpg");
    std::fs::write(&file, "a").unwrap();
    let ours = drive_serial(&dir).unwrap();

    assert!(!delete_on(&file, |_| false).unwrap());
    assert!(file.is_file());
    assert!(delete_on(&file, |serial| serial == ours).unwrap());
    settles_to(&dir, &[]);
    let gone = delete_on(&file, |_| true).unwrap_err();
    assert_eq!(gone.kind(), io::ErrorKind::NotFound);
}

#[cfg(windows)]
#[test]
fn a_file_put_at_the_name_between_the_look_and_the_delete_stays() {
    let dir = scratch("delete-on-replaced").join("here");
    std::fs::create_dir(&dir).unwrap();
    let (file, asked) = (dir.join("a.jpg"), dir.join("asked about.jpg"));
    std::fs::write(&file, "asked about").unwrap();

    let went = delete_on(&file, |_| {
        std::fs::rename(&file, &asked).unwrap();
        std::fs::write(&file, "another").unwrap();
        true
    });
    assert!(went.unwrap());
    settles_to(&dir, &["a.jpg"]);
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "another");
}

#[cfg(windows)]
#[test]
fn a_file_that_is_read_only_or_open_in_another_app_is_never_deleted_outright() {
    let dir = scratch("delete-on-refused");
    let file = dir.join("a.jpg");
    std::fs::write(&file, "a").unwrap();
    let mut permissions = std::fs::metadata(&file).unwrap().permissions();
    permissions.set_readonly(true);
    std::fs::set_permissions(&file, permissions.clone()).unwrap();
    let refused = delete_on(&file, |_| true).unwrap_err();
    assert_eq!(refused.kind(), io::ErrorKind::PermissionDenied);
    assert!(file.is_file());

    #[expect(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(&file, permissions).unwrap();
    let open = crate::testing::open_alone(&file);
    assert!(delete_on(&file, |_| true).is_err());
    drop(open);
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "a");
}
