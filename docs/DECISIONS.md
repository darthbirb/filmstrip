# Decisions

For contributors and agents about to change how something works. [All docs](README.md).

Why the code is the shape it is. Comments in the source cite these headings by exact title —
see DEVELOPMENT.md "Keeping the docs true".

## The stack

Tauri 2 and a Rust backend, because the app's real work is filesystem work and it must ship as
one small executable. React 19 for the interface: the accessible primitives and the
virtualisation libraries are all React-first, and it is the ecosystem with the most prior art
for the components this app needs.

**Base UI** for primitives — stable 1.x, written by the authors of Radix, and shadcn's default
since July 2026. Its components are copied in and styled onto our own tokens, never themed
from a vendor's defaults. **Tailwind v4** carries the token layer, with `@theme` and container
queries in the core. It looks for class names in `src/` alone: by default it reads every text file
Git does not ignore, so a word in the docs that reads as a class would ship a rule nothing uses, or
fail the build. **Biome** lints and formats, one binary instead of a toolchain, and its
GritQL plugins can express project-specific rules later. **Vitest** for component tests,
**Playwright** for end-to-end.

**ts-rs** carries Rust types into TypeScript. **tauri-specta** would have generated the
command wrappers too, but it has been a release candidate since 2023; the wrappers are written
by hand instead, and a test holds them to the Rust side.

## Pinned versions and the supply chain

npm dependencies are pinned to exact versions; Rust's are held by the committed `Cargo.lock`,
which CI builds with `--locked`. pnpm 12 runs through `npx` at a version pinned with its
registry checksum. pnpm holds any release younger than 24 hours, refuses to run
a dependency's install scripts unless it has been allowed, and `trustPolicy: no-downgrade`
rejects a package whose publishing provenance has weakened — the shape of a hijacked release.

MCP servers in `.mcp.json` are pinned for the same reason: `@latest` in an agent's
configuration fetches whatever was published minutes ago, every time it starts.

## Nothing outside the app folder

Everything the app writes lives beside its own executable: the index, thumbnails, backups and
WebView2's profile. A deleted file goes to the Windows Recycle Bin on its own drive, which is
Windows', not the app's: DECISIONS.md "The Trash is the Recycle Bin". `lib.rs` passes
`data_directory` to the window builder. Measured on 12 September 2026,
`%LOCALAPPDATA%\com.darthbirb.filmstrip` is never created — the builder call is sufficient on its
own.

The library is a folder the user chooses. Nothing in it is touched except when they ask.

## Places, not queries

Everything the navigation shows is somewhere on disk, and every item has a parent directory.

Modelling one of them as a query instead — the Sorting Box as `folder_id = None`, the Trash as
`is:trashed` — costs structure, not looks: a row that can never highlight because it has no scope
to be in, no empty state to design, and nowhere for a restore to put anything back.

The Sorting Box is the one that is plural. It is several real folders the user nominates, shown
as one surface — not one directory, and not a view over the index.

**Which doorway was taken is the kind.** A folder becomes a source through Add Source… or Add
Sorting Source…, and nothing is asked once the picker closes, because the answer was the doorway.
Asking afterwards would mean a dialog after the picker's dialog, and asking someone to choose
between two words before they have seen either behave; Settings › Sources is where a kind is
corrected instead. Add Source… is navigation's Library caption. The two stand side by side in
Settings › Sources and in the grid of a library with no sources, where each says what its kind is
for. Add Sorting Source… is also the empty Sorting Box's one move, and the Sorting Box's row menu
and its grid's ground repeat it as a shortcut, as a right-click repeats what the interface already
does. It is never a button on the row: a control inside a tree row is a second tab stop in a tree
that is one, and a screen reader names it in the row's name or not at all.

**With no sources there is nowhere to be.** The Sorting Box and the Trash stand quiet, and the last
source removed leaves whatever place was open, a search included. The first one added opens, wherever
the window was: a library source its own folder, a sorting source the Sorting Box, where its files
are. Until the sources have been read nothing says there are none, and an offline source is a source.

**A refused folder is an answer, not an error.** Four folders are turned away — the same one twice,
one inside a source, one holding a source, and the app's own — and each says so in a band at the
foot of the panel the add began from. Nothing is added and no row is selected in its place, because
selecting the row it overlaps would answer a question nobody asked.

**A place follows its folder.** Each time the index is read again, after an act of the app's own or
a walk, where you stand is found again by the folder's id among every live folder: moved, it takes
you with it, with the tree opened down to its new place; renamed, the breadcrumb says the new name;
gone, you are in the nearest folder above it still there. The pane's file went with a folder that
went, so the pane empties rather than showing a file as gone that the person has just deleted.

**A kind changed takes the place to where that kind is shown.** A source made sorting in
Settings › Sources leaves the tree for the Sorting Box, so a folder open in it goes to the Sorting
Box, which now holds its files; one made a library again goes to the source's own folder, the
row it comes back as, rather than to a folder the person last saw as part of the Sorting Box. The
Sorting Box itself stays open either way, gaining or losing the source's files. The kind is set
as a rename is, through `libraryChanged`, so the pane's file and the grid read it again as well.

## Reads that overlap

Navigation reads the library again after every act and every job, so two reads can be under way at
once, and a slow drive can hold the earlier one until the later has been shown.

- **A read is dropped only once one that began later has been shown.** Otherwise the older answer
  puts a deleted folder back in the tree until the next change. Dropping it as soon as a later one
  begins would leave a run of quick changes showing nothing until the last, and nothing at all when
  the last fails.
- **An overtaken read that fails says nothing**, since what it would have shown is already there.
- **An overtaken read still settles the place** before it ends, so a delete that awaits it moves on
  from a tree and a place at least as new as its own.
- **The listing a place is followed by keeps the same rule**, numbered as it is asked for, so an
  older one never takes the place back to where a folder was.
- **Every read takes in each folder whose contents have been asked for**, one still being asked for
  included, so a read that drops another holds all that one would have shown, but for a folder it
  could not itself read: that one keeps what it held, and a newer list of it that the dropped read
  had is lost until the next. A read that took in the sources' own folders alone would empty every
  folder open inside them each time background work ended. It costs one query for each folder opened
  since the window did.
- **A folder keeps what it holds** when a read could not read it, or began before it was opened. One
  that is gone reads as empty, and its parent no longer lists it.

The pane's file, folder and set, Settings › Tags, the tag sheet and Backups each read again as what
they show changes, and keep the same rule through one helper, `overlapping`. The grid, its checked
branch and the folder band keep guards of their own.

- **In the pane a failed read stands in for an answer**, as a file or a folder gone, or a set given
  up, so it shows only when no other read has been shown since it began and none that began earlier
  is still under way. Otherwise the older one's answer is the better account of what is there.
- **The pane counts afresh for each file, folder and set**, so a read of the one before never shows
  under the next, however late it ends. The tag sheet does the same for the files checked.
- **In Tags and Backups a failure is a line**, which hides nothing that is listed, so it is said
  unless the read was overtaken. The tag sheet says nothing, and keeps what it has read of the same
  files. When the files have changed and the new ones cannot be read, it goes back to its stand-ins,
  so the old ones' tags never stand under the new ones' heading.

## Renames made while the app was closed

A directory renamed or moved while the app is closed reads, on the next walk, as one folder
gone and another arrived. Without evidence that the files are the same, the walk cannot pair
them, so today the old folder's items are retired and the new folder's are indexed afresh —
their tags and thumbnails do not follow.

The evidence is content. Once files are hashed, a folder whose files reappear byte-identical
under a new directory can be recognised and reunited, keeping identity. Until hashing lands
this is a known gap, not a choice. A rename made through the app has no such problem: the app
moves the directory and records the move in one step.

## Names as NTFS compares them

A directory cannot hold two names NTFS calls one, and a walk pairs what it finds on disk with the
rows it has by name, so folder titles and file names are matched as NTFS matches them. SQLite's
`NOCASE` folds ASCII only: under it, `Ägypten` renamed to `ägypten` in Explorer would read as one
folder gone and another arrived, and its files would come back as new items without their tags.

The comparison is `NAME_FOLD`, a collation the app registers on every connection
(`db::compare_names`). It maps each UTF-16 unit through a fixed table in source (`db::upcase`),
taken once from Windows' own `RtlUpcaseUnicodeChar`. Only pairs that NTFS refused to hold side by
side in one directory were kept, and a test proves it again for every pair. Unicode's own case
mappings fold far more than NTFS does: `kız` and `kiz`, `5µm` and `5μm`, `ιος` and `ΙΟΣ` sit side by
side on disk. A fold that called them one name would have a walk take one file for the other, and
that loses identity. So the table errs toward folding less: a pair it misses only leaves `NOCASE`'s
gap open for that character.

The table is the Windows 7-era upcase. It holds the pairs Unicode 5.1 added and none from later
versions, which says Windows has kept it unchanged since, so every volume formatted from Windows
7 on shares it. Each NTFS volume keeps the table it was formatted with, though: one formatted by
an earlier Windows may fold fewer pairs, and could hold side by side two names the table calls
one. That takes a Glagolitic, Coptic or similar letter differing only in case within one folder,
rare enough to leave.

The table is data, never derived at runtime from the toolchain's or the system's Unicode
tables. A unique index must never see its collation's order change under it. If the table
ever changes, that change is a numbered migration that rebuilds the two indexes built with it.

Those two indexes keep names unique, so a lookup reads the index rather than every row in the
folder. A stored folded key would do the same, at the cost of every write keeping it.

Lengths are counted as NTFS counts them: 255 UTF-16 units a component, not 255 bytes. A cut
falls between characters, never inside one or between a surrogate pair's halves. A file name
loses the end of its stem, never its extension, and a suffix that makes a name unique cuts the
stem to fit (`fs::sanitize`).

## A walk only judges what it read

A walk retires whatever it did not find, so it may only judge what it actually read.
**An unreachable source is skipped entirely:** an unplugged drive reads as "the directory is not
there", and treating that as "everything in it was deleted" would empty the index for a source
that is merely away. **A sweep is scoped to one source:** a walk reads one root, so it can only
speak for that root's files and folders.

**The same holds mid-walk.** A drive can be unplugged halfway through its walk, and one directory
can refuse to open — access denied, a sharing violation — while the rest read. Both look like
"nothing here", so the walk collects its read errors per source: under a directory it could not
read in full, no item or folder is retired, and a file it found but could not read keeps its row.
A failure the walker cannot place keeps the whole source. A source whose root is not there once
its walk ends retires nothing at all and is not stamped as read, and a folder retires only while
its source's root is still there to show its directory gone. Nothing is recreated on the drive's
return, so tags, notes, covers and thumbnails stay on the rows they belong to.

**Hidden is a dot-name or a Windows attribute:** a name starting with a dot, or an entry carrying
the hidden or system attribute, as `System Volume Information` at a drive's root does. The walk
never reads them and a paste never copies them. A source's own root is always read, since a
drive's root carries both attributes.

**Verbs go on while it walks.** The walk takes the disk's turn a directory at a time
(DECISIONS.md "Undo"), so between two of its turns a verb can move a file into a directory it has
already read, or rename one it has yet to reach. Each directory is found again by its folder as its
turn comes, so a folder renamed or moved meanwhile is read where it now is, and one deleted
meanwhile is passed over. An item the walk did not find is retired only if, under the walk's last
turn, its file is not where the index has it, or is somewhere the walk would not read: hidden, or
under a hidden directory. A file a verb moved behind the walk keeps its row, and one Explorer
deleted still goes. That costs a look at each directory holding an item not found, and at each such
item only where the directory would still be read; on an unchanged library it is none. A folder
already read that a verb moves ahead of the walk is not read twice.

A file whose size and modification time match its row is not opened again. That is the common
case, and what keeps walking an unchanged library cheap.

## Background work

**Anything slower than a moment runs on the job queue**, never inside a command: a walk, a
thumbnail. A command returns at once; worker threads, one per core but one and between two and
eight, each with its own connection, claim jobs from the `job` table in priority order. A walk
is queued at every launch.

**The table outlives the app.** A job that succeeds is deleted. One that fails is retried once
if the failure might pass — a locked file, a busy database — and otherwise kept with its reason
for the failure list. One left running at shutdown goes back to waiting at the next launch. A
decoder that panics on one file fails that job and nothing else.

**A walk queues thumbnails without holding up the app.** It looks in the cache for every
picture and video before it takes the write lock, then records what it found and queues what is
missing in one short transaction, so a library of 100,000 files never keeps an act waiting on
100,000 lookups. A thumbnail or scrub frames already waiting are not queued again; one being made
may have read the file before it changed, so it does not count. A source that cannot be reached
has nothing queued, and a job whose file, or whose source, went away while it waited ends without
a failure: the next walk retires a file deleted meanwhile, and queues one on a drive that comes
back. An unplugged drive, or files deleted in Explorer, never fill the failure list.

**Every transaction that may write takes the write lock as it begins**, through `db::begin` or
`db::in_transaction`, and `tags::atomically` does the same when no transaction is open. Idle
workers claim in `BEGIN IMMEDIATE` several times a second. A deferred transaction that has read
and then meets that lock as it writes is refused at once, without waiting out the busy timeout,
so an act would fail with "database is locked". Clippy refuses every rusqlite call that can open
a transaction outside `db::begin`: `Connection::transaction`, `unchecked_transaction`,
`transaction_with_behavior`, `savepoint` and `savepoint_with_name`, `Transaction::new` and
`new_unchecked`, and `Savepoint::new` and `with_name`. It cannot see SQL, so a raw `BEGIN` or an
outermost `SAVEPOINT` passed to `execute_batch` still gets past it; `tags::atomically` issues its
`SAVEPOINT` only inside a transaction already open.

**Progress is pushed**, one `job-progress` event per half second and only when something
changed, so a queue that empties within a tick still says so. Each event also counts the walks
finished and names the items whose thumbnails were made since the last, so what shows them can
tell a new thumbnail from a changed place. The grid's half is in "The grid".

**Work in progress shows at the foot of the panel doing it**: the walk's line grows above a baseline
of what the library holds, and the baseline never moves, so nothing in the tree shifts as the line
comes and goes. Its bar is grey rather than red, because progress states a fact rather than
raising an alarm. **What could not be read goes above the grid instead**, where it stays in the way
until it is dealt with: a flat banner with a red warning, never a red fill, that counts the failures,
offers to try them again, and opens its list in place rather than in a dialog. Neither is a dialog,
and both leave when they are done. Each row is the file's path from inside its source, as Explorer
writes it, so two files of one name in different folders read apart, with a way to go and look at
it; a failed walk of a source's own folder goes by the source's name. Copies, moves, deletes and
exports count themselves on their own lines, so they are left out of the list as they are out of its
count.

**Cancel reaches a job from the moment a worker claims it.** A worker claims a job a moment before
it reads it and begins its line, and the foot can still show its line with Cancel then; a Cancel
that found neither a row waiting nor a line running would do nothing while the job ran to its end.
So the claim holds the job in its line's table before it commits, and a Cancel that finds its row
running finds the job there too and stops it at its first halt, with nothing done; Empty Trash still
has no Cancel. A restore's hold stops every job held there the same way, whether the foot lists it
or not: a copy or an export claimed is not listed until its line begins. The mark a Cancel leaves
goes with whatever ends the claim, the line or the claim itself, and the claim lets go before the
row leaves running: the queue gives a finished job's id to the next job, and a mark or a claim left
behind would be that job's.

**A delete of more than ten files is a job**, as a move between drives is: Delete on a selection,
Delete Permanently on files on a drive with no bin, Delete Folder whose files go to the Recycle Bin
or outright, and every Empty Trash. The shell takes tens of milliseconds a file, so a card's worth
sent inside the command would hold the window and every other verb with no progress and no Cancel.
Ten or fewer go at once, inside the command and in one turn of the disk. A folder whose files go to
a sorting source still moves them inside the command, as a folder's move does, so a folder's delete
on the queue has no way to name a sorting source. Each has a line at the foot, "Deleting 1,204
files…", "Deleting 1,204 files permanently…", "Deleting Lisbon…" or "Emptying the Trash…", and ends
as the command's delete does: the Line and Undo for what went, the banner for what stayed, and for a
permanent delete the line with no Undo, naming what would not go.

- **Files go one to a turn of the disk**, each in the Recycle Bin, gone from a drive with no bin,
  or where it was, so a walk or another verb waits for one file, never the selection, and Cancel
  Delete finishes the file in hand and starts no other. Cancelled, the Line counts what went
  against what was asked, and a folder stays, with what went undone by its Undo. A folder goes in
  a turn of its own once its last file has: a file moved out of it meanwhile stays where it went,
  and one moved in keeps the folder and is named, as any file that keeps a folder is.
- **Its batch is no act until it ends**, as a move's is: Ctrl+Z passes over it while it runs. One
  the app's closing stops goes on at the next launch under the same batch, passing over what already
  went, and its job carries what no journal row counts, the files gone for good among it, so its Line
  counts both runs. A selection's delete carries how far it got, what had gone, what stayed and, when
  permanent, what went, and goes on from the next file; one a crash killed carried nothing, so it
  goes on as the next bullet says, and a folder's as the one after it does. A folder whose files go
  for good on a drive with no bin is no act however many runs it takes. A restore of the index
  cancels it as Cancel would.
  A run whose carry cannot be written still pauses and goes on from what it carried before,
  rather than failing and, after a second time, leaving the rest undone: a delete's carry only
  feeds its Line, which then counts less than went, and an undo's or a redo's costs what its
  bullet says.
- **A selection's delete counts what had gone, and takes only the files it was asked about**,
  whether they go to the Recycle Bin or for good. A file no longer in the library when its turn
  comes, deleted by the run a crash killed or gone some other way, is counted, and the line says so:
  "Permanently deleted 8 of 12 files. 4 were no longer in the library." So is one whose row is live
  but whose file is not there while its source's folder is, as a crash between deleting a file and
  retiring its row leaves it; its row retires, as the next walk would have it. With the source away
  nothing says a file has gone, so it is refused as ever, and one in the Trash is passed over,
  counted neither way, since it can still come back.
  - **What went to the bin is counted from the journal**, whichever run sent it, by the rows Undo
    then takes back, so the two agree. A file is looked for before its send, never after a refusal,
    since one the shell took without saying where is no longer there either: that one stays in the
    banner.
  - **A file put back from the Trash before the delete ends leaves its act**, a selection's or a
    folder's. No later run sends it again, the line does not count it, and its row leaves the batch
    as the job ends, so Undo and Redo leave it too. One put back and deleted again is the later
    act's alone, and a batch left with no row is no act.
    - **The rows go with the job, in one step**, never before: a run after a crash knows by them
      which files it sent, and would send one put back since again.
    - **Not an undo that passes over a file already back**: the line, what Undo and Redo offer and
      what each does would all have to tell such rows from the rest, and an act of nothing else
      would still be offered. Without the rows they all read the same ones.
    - **Put back once the delete has ended**, it is a newer act, and Undo takes that back first.
    - **What is left**: once the delete has ended, undoing a restore made before it did sends the
      file to the bin again, and the delete's own Undo does not bring it out; Redo or the Trash
      does. A file put back in Explorer is known to be back only once the app has looked in the bin.
  - **What it was asked about is each file's uuid, size and time as the job was queued**, as the
    index had them, kept in the job. A row read later may describe another file: a walk, a
    launch's or a folder's Refresh, gives a new file at a retired row's name that row, id and uuid
    both, and a paste, a move or a restore onto that name forgets the row, so SQLite can give its
    id to a new one. A crash carries nothing, nor does a close that outlasts the grace period, so
    either can have happened before the launch that takes the job up again.
  - **A row of another uuid is never touched**, at any turn, restart or not: the file asked about
    is gone, and is counted so. The check costs nothing, and an id can be given again in one
    session.
  - **The drive counts at every turn too**, since a computer can wake with another card of the same
    camera in the slot. The job records the serial of the drive each directory is on, as the
    question read it or, with none asked, as the job was queued, and a file on a drive that reads as
    none of them stays. The foot says why under its line, "Another drive is there now.", and the
    banner, for a folder or for files sent to the bin, in its Reason column. Such a file is never
    counted as gone, even where the other drive has none of its name. With the first drive put back
    part-way, the delete goes on with the files not yet reached, and those already left stay until
    Delete is chosen again.
    - **The serial is read from the handle the file is deleted through**, which stays with its
      drive, so another put in between the look and the delete is never touched. The Recycle Bin is
      handed a path, so there the drive is looked at just before, as for a folder's files below.
    - **A folder whose directory is a junction or a symbolic link** goes by the drive it leads to,
      which can be another than its parent's. A walk drops such a folder, but one moved away with a
      link left in its place is there until the next. Its files go; the link and the directory it
      leads to stay, and a link inside the folder being deleted keeps that folder.
    - **Nothing else is compared in one session**, or an ordinary delete would keep files it was
      asked about: size and time change as an app edits a file, and a directory's index as the app
      moves or renames it on FAT32. A file the app moved to another source goes from there, whatever
      its drive.
    - **What the serial does not tell apart**: two drives that give none, two with the same one, as a
      drive cloned bit for bit has, and one that reads differently at each look. There a selection
      goes as asked, and so does a folder, except on the last kind: its files' marks hold the serial,
      so every answer to its question has it asked again. A share goes by the serial its server
      gives, and one that gives another once reconnected keeps what is left, under the same reason,
      for Delete to ask about again. Nor are two drives in one source, one of them mounted in a
      folder or behind a link, told apart when they are swapped with each other: the job keeps the
      serials of a source together, so in one session a file goes from either. Once a launch has
      passed its directory tells them apart.
    - **A drive out of reach as the delete was asked about** has no serial to go by, so whatever is
      there at the file's turn stays, as changed since. Files that go to the bin are asked about
      nothing, so theirs is the drive as Delete was chosen.
  - **Size and time count only once a launch has passed**, when hours can lie between two runs and
    a card can come back with new pictures under the old names. One that differs stays. The banner
    says it changed; after a permanent delete the foot names it without the reason, as it does any
    file such a delete leaves but one on another drive. That keeps a file merely edited meanwhile
    too, until Delete is chosen again. In one session a file edited while the job waits goes as
    asked, and so does one put in its place on the same drive: an app saving over a file changes its
    size and time as well.
  - **So does the directory each file was in.** A copy put in a folder's place, a backup moved there
    or a backup stick at the same letter, has files of the same names, sizes and times, which the
    index takes for the old ones. So the job also records the directory of each file, known as a
    folder's delete knows one, below, and once a launch has passed a file goes only from that
    directory. A folder the app renamed or moved on its drive is still the same one; a file moved to
    another folder stays, as changed since it was asked about, even when the selection had files
    there too. So do the files directly in a folder whose directory is a junction, as a source's top
    folder can be, which is no directory of its own to record. Each directory is looked up once as
    the job is queued. In a job going on after a launch a file's own is looked up again at its turn,
    never remembered from the turn before, since a stick can be changed for another part-way
    through.
  - **A launch goes over what is left before anything walks**: a file the index no longer holds is
    counted there and never looked for again.
  - **A job an earlier build stored keeps the narrower guard**: what it did not record, the rows or
    the directories, it goes by as the first launch finds them. One that sends files to the bin
    recorded their ids alone. A file that took a row or an id before that launch, or a copy already
    in a directory's place, is taken for the one asked about.
  - **One case nothing tells apart**, in a permanent delete: the same picture copied back from outside
    the app with its own size and time, and read by Refresh before the crash, has the row, uuid,
    size and time of the one deleted, and goes again. One the bin took keeps its row in the Trash,
    so a copy of it has a row of its own.
  - **Retry leaves out a file that changed or is on another drive**: it would send one that Delete
    was never chosen for. Such a file is listed, and goes when Delete is chosen for it.
  - **Ten or fewer record nothing**: they go as Delete is chosen, with only the wait for the disk's
    turn between the two. So do an undo and a redo that send files to the bin. They go by the
    journal, which marks a file the index forgot, so an id given again is never sent for it.
- **A folder's delete takes only the folder it was asked about**, whether its files go to the
  Recycle Bin or for good. Listing the folder's files as each run starts would have one going on at
  a launch take whatever had been added while the app was closed.
  - **The job keeps the folder as it was queued**: when its row was made, each file's uuid, size and
    time, as a selection's delete keeps them, and the identity on disk of its directory and each
    below it. The list of files never grows. One added after Delete was chosen, by whatever way,
    keeps the folder and is named, as one that arrives while the job runs is.
  - **Each file goes by the rules above**, as a selection's does: another uuid is never touched, the
    drive counts at every turn, and size and time once a launch has passed. One restored from the
    Trash after an earlier run sent it stays too, and keeps the folder.
  - **The drive is looked at by path where no handle deletes**: just before a file is sent to the
    Recycle Bin, whose Undo brings back one another card slipped in under, and at the start of the
    folder's own turn, which takes only empty directories and Windows' litter.
  - **Its drives are read before its answer is checked**, inside the command as on the queue, so a
    card put in between the two is one the delete leaves.
  - **The folder's row must be the one asked about**, at every turn: live, and made when it was. A
    walk never revives a folder's row, so a new folder of the same name has another id, but
    SQLite can give a forgotten row's id again. The job then stops and says so.
  - **Its directories count only once a launch has passed.** The row stands for whatever directory
    has that name, so the index cannot tell another put in its place while the app was closed: a
    backup copied back whole, its files' names, sizes and times all kept, or another stick at the
    same letter. So a file goes only from a directory the job recorded, and otherwise stays, as
    changed since it was asked about or, on another stick, because another drive is there now; and
    the folder goes only while each directory in it is one recorded, which keeps a new subfolder with
    nothing in it. In one session an empty subfolder made meanwhile goes with the folder, as ever.
  - **A directory is known by its drive's serial, its index there and when it was made.** On NTFS
    the index is a directory's own until it is deleted, through any rename or move on the drive, so
    a folder the app moved or renamed between the runs is still deleted. On FAT32, and exFAT is
    taken to be the same, the index is the place of its entry in its parent: a move to another
    folder changes it, as a longer name can, and what is left of such a folder stays. One moved to
    another drive is a copy there, so what is left of it stays too, as does a file moved into a
    subfolder made since.
  - **The time is what tells a copy that got the old one's index**, as one put where the old
    directory was can on FAT: a directory has the time it was itself made, whatever its files keep.
    Windows gives a file put at a name just given up the time of the one before, but no directory.
  - **On a drive that does not say when a directory was made, what is left stays**, files and all,
    in a job going on after a launch, and Delete asks about it again. So it does where the time or
    the index reads otherwise at the next launch, as on some shares, and on FAT32 once the clocks
    change, since it keeps local time. A delete no launch has cut in two looks at none of this.
  - **What is left on FAT32 and exFAT** is a copy with the old one's index and its time both, made
    by a tool that keeps a directory's creation time, as robocopy does with `/DCOPY:T`. A directory
    FAT holds no date for, as a camera's can be, is another: Microsoft's published driver says 1
    January 1980 for each. There uuid, size and time alone decide, as on any drive cloned bit for
    bit, its serial with it. What FAT does here is as Microsoft documents it, never tried on such a
    drive: the tests give a copy the recorded index instead.
  - **What stops a run keeps what it did**: a folder open in another app, or an index that cannot
    be read, ends the job with every file counted. With its source away at the folder's own turn the
    directory is only out of reach, so the folder is refused as offline, never called deleted; so is
    an empty one deleted inside the command, and so is each file or subfolder that stays while its
    source is away, on the queue or not.
  - **The line counts what was gone** as a selection's does: "Deleted Lisbon and 30 of its
    40 files. 10 were no longer in the library." What went to the bin is counted from the journal,
    a crash or not, and one put back since leaves the act as a selection's does; what went for good
    before a crash is among the gone.
  - **A job an earlier build stored keeps the narrower guard**: it names the folder alone, so its
    first launch records the folder as it finds it, before anything walks. A file added while the
    app was closed stays, but one the index had already read by then goes with the folder, and
    another directory already in the folder's place is taken for it. One stored before a directory's
    time was kept goes by the index alone, as the build that stored it did.
- **The queue reads only the head of a delete that waits.** Its record of 40,000 files is some 4 MB
  of JSON, and the queue's report asks for its line twice a second.
- **Empty Trash has no Cancel**: what has gone has gone, as "Emptying the Trash" says. Its line
  has no dismiss and its description says why; only the app's closing stops it, between two files,
  and it goes on at the next launch from the next file, carrying what went and what stayed: a file
  whose row could not leave the Trash as it stopped is left for the next look in the bin, never
  counted twice. One still waiting when the index is restored is taken off the queue, since what
  it counted describes the index before.
- **An undo that moves files back between drives is a job too**, as the move was, since copying a
  card's worth back inside the command would hold every other verb for the whole batch with no line
  and no Cancel. It is decided as a move is, by the drive or share each path names: an act with any
  file going back to another drive goes on the queue whole, and anything else is undone inside the
  command. Its line is the move's, "Moving back to Trips…" with Cancel Undo on its dismiss, or
  "Moving 1,204 files back…" when they came from more than one place.
  - **Rows go one to a turn of the disk**, in any undo's order, each file back or where the move put
    it, so Cancel finishes the file in hand and the rest stays in the journal for the next Ctrl+Z.
    Cancelled, the Line counts what came back against the act, with Redo for it; nothing back,
    nothing is said.
  - **Its act is no act while it runs**: Ctrl+Z passes over it and its Undo is refused, and the
    redo passes over what it has brought back until it ends. One the app's closing stops goes on
    at the next launch, its job carrying what no journal row counts, the files whose way back
    was gone, so its end counts both runs against the act as it was asked. A carry that cannot
    be written loses those files and whether a run marked rows as the redo's: its Line can count
    them as back, the banner leaves them out, and Redo can be offered for part of the act.
  - **A new act drops the redo as ever**, so once one is journalled while the undo runs, what
    comes back after it is no redo either, and its end says so with no Redo. A folder in the act
    still moves back in one turn for its whole tree, as a folder's move does.
  - **Its files are going until it ends**, as a move's are, so a key that would send one of them
    elsewhere sends nothing; and cancelled, waiting or running, it clears the parts a crash left
    of its files, and of a folder in the act, in the folders they were going back to.
  - **It takes its undo number as it is asked**, never as its first file comes back, and keeps it
    across a restart, so an older act undone while it waits, or between its runs, is redone
    first, and its own rows are one redo however many runs it took.
- **A redo that moves files between drives again is a job too**, the same way and for the same
  reason, decided by the same drives: a redo copies the act's files again, and the line after an
  undo on the queue offers Redo for exactly such an act. Its line is the move's, "Moving to Lisbon…"
  with Cancel Redo on its dismiss. Rows go in any redo's order, one to a turn; cancelled, the Line
  counts what went against what the redo held, with Undo for it, and the rest is still Ctrl+Y's. Its
  act is no act while it runs: Ctrl+Y passes over it and Ctrl+Z over what it has carried out. A
  newer act stops it as it stops a redo inside the command, and its end says so. Its files are going
  until it ends, and cancelled, waiting or running, it clears the parts a crash left of them, and of
  a folder in the act, in the folders they were going to.
  - **It counts what went from the journal**, against what the act held as it was asked, so a run
    a crash killed is counted with the next. Its job carries only the files it let go, gone from
    the bin or bound for a drive with none, whose rows the journal no longer holds: a carry that
    cannot be written, or a crash, leaves them out of its banner, never out of its Line.

## Reasons, never raw errors

**Every failure reaches the interface as a `Reason`, and the interface words it.** An error's
own text is written for whoever reads the code: SQLite's "database is locked", Windows' "Access is
denied. (os error 5)", a decoder's complaint, the app's own "journal row 12 does not read". None
of it is a sentence for the person using the app, and capitalising it does not make one. So
`AppError` crosses to the interface as its kind and a `Reason` only, `Reason::of` mapping the
disk's, the index's and the decoder's failures to the reasons they mean, and what the error said
goes to the log, which is the backend's standard error as everywhere else in it. What has no
reason of its own is `Other`, worded "Something went wrong": one fixed sentence the person can
trust is not a fragment of something else.

**Each reason has two forms**: a phrase for a banner's Reason column, and a sentence for after
the one that says what failed, which ends in one full stop and says what to do where there is
something to do: "The index is busy. Try again in a moment." The failure list keeps a job's
reason in the job table rather than its text, so the list words it as the undo banner does, under
the same heading.

## Acts say why they failed

**An act the person asked for never fails in silence.** Show in Explorer, a copy, a favourite, a
note, a key, a move or a delete that the backend refuses says so at the foot, in the Band: what
could not be done, naming what it was done to, then the reason's sentence, as "Could not show
_DSC4411.ARW in Explorer. Windows refused access." A catch that turns a failure into nothing is
the one way this breaks, so a lint rule in `lint/` refuses `.catch(() => undefined)` and
`.catch(() => null)` under `src/app` and `src/ui`: an act catches with `failed(what)`, and work
nobody asked for, a read again after a job, a listener, a clip's play, with `unasked`, which says
by its name that there is nobody to tell. Settings sits over the foot, so it shows the same Band
at its own foot while it is open.

**A field keeps what was typed when its save fails.** A note that was not saved comes back open
with the text in it and says "Not saved." and why under it, where its keys were; a tag that was
not added is typed in its field again. Losing what someone wrote to a failure they were not told
about is the worst of these, because the text looked kept.

**A name Windows would refuse is refused, not cleaned.** Explorer refuses `\ / : * ? " < > |` in a
name with a tip; dropping the character instead leaves a name the person did not type. A rename
or a new folder holding one is refused with `ForbiddenCharacter`, the name field saying which.
So is a folder's name that Windows keeps for itself, as CON or NUL.txt, with `ReservedName`, and
one over 255 characters, with `NameTooLong`. **Only a name being given is checked for those two**:
a disk can hold `aux.2019` all the same, so an undo and a redo put back whatever name a folder had.
Names the app makes itself, an export's zip and the folders inside it, are still made safe
quietly, since nobody typed them.

**The index that cannot be opened says so where the sources would be**, with Retry: with nothing
read there is nothing else for navigation to show, and an empty panel reads as an empty library.

## A launch that fails says why

**A launch that fails says so in a native message box before the app exits.** The release build has
no console, so without the box a failure before the window opens would be a double-click that does
nothing, every time. Everything before the window is `start` in `lib.rs`; a failure there is shown
by `launch::refuse` through the dialog plugin, titled Filmstrip Could Not Start, and the app exits
once it is closed. The box says what failed, "Filmstrip could not open its index." or "Filmstrip
could not start.", then the reason's sentence. The window never opened, so the backend words it
(`launch::said`), in the sentences `reasonSentence` gives the reasons a launch can meet, and what
the error said goes to the log as everywhere else. Both sides are tested against one list of those
sentences, `tests/fixtures/reason-sentences.json`, so a wording changed on one side alone fails.

**A migration that a unique index refuses names the two names.** An index written before names
were compared as NTFS compares them can hold two in one folder that `NAME_FOLD` calls one, such as
a retired `Ägypten.jpg` beside a live `ägypten.jpg`. Rebuilding the index then fails, its
transaction rolls back, and `db::migrate` looks for the first such pair, among folders before
files as migration 13 rebuilds their indexes, and returns it as `NameClash`: "Ägypten.jpg and
ägypten.jpg are one name in Pictures › Trips." Nothing in the index changes, and the next launch
tries again. No migration repairs the pair: no library was written by those builds.

## Thumbnails

**320px on the longest edge, lossy WebP at quality 78**, as measured: AVIF encoded 41 times
slower for a 12% saving. A picture is decoded by what the file holds, never by its
extension; turned upright by its EXIF orientation; and keeps its transparency. A video's is a
frame a tenth of the way in, and never later than ten minutes: past the fades and black leaders
most clips open with, and early enough to still be the shot the file is about. A thumbnail is
named by the item's uuid, so a rename or a move never orphans one.

**Making a thumbnail is when a file is read.** A picture's width, height and capture date come
from the decode that makes it, a video's from ffprobe, so nothing opens a file twice.
`item.probed_at` records that it happened. A walk that finds a file changed clears it, and the
index job queues every live picture and video still uncleared or missing its thumbnail.

## Capture dates

**Only the file's own metadata dates it.** For a picture, EXIF's DateTimeOriginal, else
DateTimeDigitized; for a video, its container's creation time. Nothing is guessed. The file's
creation time is no fallback: copying a file on Windows stamps a new creation time and keeps the
modification time, so a library copied in would be dated by the day it was copied. The pane
shows the modification time as a row of its own, named for what it is.

EXIF's plain DateTime is not a capture date: editors rewrite it on every save. **A zeroed date is
no date** — a camera whose clock was never set writes zeros, and a container never stamped says
1904 or 1970.

**EXIF has no time zone in the common case**, so its time is kept as the camera's clock read as
UTC, and shown in UTC: as written, wherever the viewer is. A container's creation time is real
UTC, and is shown in local time. Sorting across the two can be out by a zone's offset, which is
the price of never inventing one.

## Video and ffmpeg

**ffmpeg is found, never installed.** At launch the app looks for `ffmpeg.exe` and `ffprobe.exe`
together in `tools\` beside the executable, then in any one directory on PATH. Reading PATH
writes nothing, so "Nothing outside the app folder" holds. Found nowhere, videos are not queued
at all, so no failures pile up, and the first launch that finds the pair picks them up.

**The release carries its own**, so video needs nothing installed: `Filmstrip.zip` holds
`Filmstrip.exe` and `tools\` beside it, rather than a Tauri sidecar, which would make every
`cargo` build need the binaries present. The build is FFmpeg 9.0.2, the "essentials" build from
gyan.dev, fetched from its GitHub mirror by `scripts/fetch-ffmpeg.ps1`, which pins the URL and
SHA-256 and refuses anything else; CI's video tests run against the same download. It is GPLv3,
which the app's own GPL-3.0-or-later already accepts, so an LGPL build would buy nothing; gyan.dev
keeps every versioned release, where BtbN's builds are pruned, so the pin stays fetchable. Both
programs are static, two files and no DLLs. Its licence, its build notes and a notice naming the
source ship in `tools\` with it. A new version is a new pin: version, URL and checksum together.

**`media::ffmpeg` is the only place the app starts another program.** Every run has a limit — 30
seconds to probe, 60 to take a frame — and is killed past it, so one damaged file cannot hold a
worker. Each file goes in as a `file:` input, so no file name is read as one of ffmpeg's other
protocols, and no console window flashes.

**A recording's rotation turns its shape.** A phone records a landscape sensor and a note to turn
it, and ffmpeg draws the frames upright, so the width and height the index keeps are swapped to
match. Kept unturned, a portrait video would lay out as landscape.

**The window plays what WebView2 plays**: H.264 MP4 and WebM, but not HEVC without its extension,
MKV or AVI. A video it cannot play keeps its poster and says so.

**A video's scrub frames are ten cells in one WebP**, each fitted to the thumbnail's 320px and
taken at the middle of its tenth of the clip, so a pointer anywhere in a slice shows the frame
that stands for it. They sit beside the thumbnail as `<uuid>.frames.webp`, under the cache the
window may already read. A `scrub` job makes them after a video's thumbnail, last in priority:
the dearest work per file and the least missed. Each cell is its own seek, never one pass
decoding the whole clip; a seek costs the same in a two-hour film as in a short, so no video can
run past the frame limit, and a length that overstates the file only repeats the last cell taken.
Any other failure part-way fails the job like any other and writes nothing, rather than leave a
strip of repeats that is never remade. A strip always has ten cells and the row says how many,
from the constant, not the file: changing the count means remaking every strip already made,
since one that exists is never queued again.

## The window

Native decorations are off, so the app draws its own chrome, but in full screen, where there is none. WebView2's own zoom stays off:
the app scales itself, as "The interface size" describes.

**The bar is the window's caption and a row of the app at once**: 48px tall, so the search field is
as tall as every other control, the mark and the name at the left, and minimise, maximise and close
at Windows' own 46px wide, close turning red under the pointer. The title and the glyphs dim while
another window has focus. A strip that receded over the content until the pointer reached the top was
turned down: the search has to be in sight to be used.

**Search lives in the bar**, as VS Code's command centre does. It is centred on the window, not on
the gap between the title and the buttons, and it narrows before anything else has to give. At its
least the name beside the mark goes, whole, since half a name reads as a fault and the mark alone
still says whose window it is. Everything else the app shows sits in the frame below.

**The gear for Settings sits in the bar**, before the caption buttons and at their width: Settings
belongs to the window rather than to any one column, the same reason search is there.

Drawing our own buttons costs two things a native title bar has: the snap-layout panel on
hovering maximise, and the system menu on right-clicking the bar.

**Nothing selects and nothing offers the browser's menu, except a field.** A drag across the window
that highlights words in blue and a right-click that offers to print or copy a link to a highlight
would both say, plainly, that this is a web page. So `body` does not select, and the page's own menu
is turned off everywhere but in a field, where cut, copy, paste and the spell-checker live and the
app does not reimplement them. A field keeps its own text whatever it sits in. The pane's details do
not select either: fields are the only exception, and copying a file is the bar's.

**The rows round the grid give up height before the grid does.** At 200% in a 480px window the bar,
the header and the bar for ticked files would take 336px as drawn and leave the pictures 144. So each
is a share of the window's height, no taller than it is drawn and never shorter than a control, its
shadow and its line need: 36px for the bar and 44 for the other two, at 100%. At that size they
are as drawn in any window 480px tall or more. The share is of the window and not of
what is left, so the headers of the three columns always agree and their lines meet.

**In the pane the picture's margin and the strip's frames give way the same way**, and after them the
open details, which scroll in what they have left. The rows of controls keep their height. The picture
always keeps room for a video's plate. **A folder's cover and a message's list** are a share of the
height too. At 100% all of it fits the smallest window, details open or shut. At 200% with them open it
needs a window about 610px tall, and in a shorter one the pane scrolls.

**What is short is shared between a folder's details and the messages.** The header and the bar for
ticked files are always whole, and the grid keeps a least height that shrinks with the window and
grows no taller for larger text. The two grow alike on what is left, each up to what it holds and to
half the column: a rule in grid tracks, since a flex column would shrink them by what they hold and
let forty rows crowd out four facts. The messages keep a button and its focus ring over the details,
because a question waits to be answered and the details do not.

**Where even the least of each is taller than the column, the column scrolls**, header and all, so that
nothing is pushed out of reach. That takes large text in a low window, about 440px tall at 200%, with the
details, a question and ticked files up together. Only there do open details keep a least height as well: in a
column that scrolls it costs the others nothing, and without it they would have none at all.

## The smallest window

**The window's least follows the interface size and never passes half the screen.** The page is at least
480×480 at 100%, times the interface size and Windows' text size, and the whole window at most half the
work area each way. A fixed 640×480 was both too small and too large: at 200% it held half of what it
held at 100%, and at 150% display scaling it was taller than half a 1080p screen, so two windows could
not be stacked.

**480 is measured.** Across, the grid's least of 20rem between two folded rails is 436px, and under
that something is cut. Down, 480px is where the rows round the grid are drawn at full height; they give
way from there to about 330px, which still shows a full row of pictures over the bar for ticked files.
Microsoft asks that a window go down to 500 effective pixels wide so that every snap layout takes it,
and lets a Store app ask for no more than 500×500. With its frame ours is 496×489.

**Half wins where the two disagree.** Being able to put the app beside or over another matters more
than comfort, so on a small or scaled screen the least is under what is comfortable and the layout has
to hold there: both panels fold, rows give way, and what has no room scrolls. On a 1920×1080 screen that
is a page of 480×326 at 100%, and of 624×326 at 200%, both at 150% display scaling. A snapped window is
measured with its unseen border, so the border is counted in the half.

**Windows' text size counts.** WebView2 scales the whole page by it, so text at 200% there leaves as
little room as an interface at 200%.

**The app grows a window that is too small.** Tauri checks a size against the least only as the pointer
drags an edge, so a new least leaves a window that is already smaller as it was. It grows to the least
and moves only as far as keeps it on its screen, as the interface size is chosen, as it reaches a screen
of another size or scale, and before it first shows. A window with room enough is told nothing, and
under a drag the size is left to the pointer.

**A maximised or full-screen window is left alone until it is restored**, since setting a least takes a
maximised one out of that.

**What Windows says nothing about is caught as the window is next activated.** A new scale resizes the
window, but a new resolution alone, or a taskbar that moves or hides, sends it nothing Tauri passes on.
So the least is worked out again each time the app is come back to, as it is on a move or a resize. Until
then, in a window that stays the active one, the old least holds.

## The frame

**Three docked columns — navigation, the grid, the pane — each with a header row of its own.** The
grid's header holds the location; the side panels' hold the buttons that hide them. The candidates
it beat were one toolbar across the window with header-less panels beneath, and a pane floating over
the grid's edge.

**Widths are the user's, in rem.** A splitter between two columns drags, answers to the arrow
keys and resets on double-click, and rem keeps a chosen width in proportion when the text size
or the zoom changes. Widths, and which panels are hidden, are kept between sessions.

**A panel folds because it did not fit**, never at a breakpoint. The frame measures its own
width against the columns' actual widths and the grid's minimum: the pane folds first, then
navigation, and the grid never does. A folded panel leaves a rail at the window's edge, and its
button opens the panel over the grid until Escape or a click elsewhere. A panel hidden by hand
behaves the same way. Its splitter stays, laid over the rail's edge and taking no room: a panel
widened until it folded can be narrowed again from the same place, and a drag that folds it goes on.

**A panel never gets narrower than a button's label.** A label wrapping inside a button is the
window saying it ran out of room, which the frame is supposed to have decided already. So a
button's label never wraps: it ends in an ellipsis instead, and the panel around it stops before
that. How much of a label is cut right now is how much narrower than its content the panel has
been made, which is what the panel measures. A floor that fell again the moment it was met would
fight the pointer, so within the same content the floor only ever rises, and it starts over when
the content or the text size changes. Nothing else in a panel sets a floor: a row's name, a path
and a count are all free to be cut, and say so by truncating. So is a tag, and so is a button's label
that holds a name, as Open and a folder's name does (`named` on the button). A name can be a sentence
long: a floor under it would push the pane past the grid's room, fold it, find nothing to hold it open
and unfold it, over and over.

**Clicking a picture opens the pane** when it is folded or hidden, since showing something in a
pane nobody can see does nothing: it docks where it fits, and opens over the grid where it does
not.

**A side panel is one box, not three.** Docked, folded to a rail, laid over the grid and filling the
window are four widths of the same element, with its rows and its rail two layers cross-fading
inside it. With a separate tree for each, every change between them would be a swap rather than a
move: React would rebuild the pane on the way into full screen, reloading the picture behind its
thumbnail and starting a playing video again from zero. The box keeps its place in the row while it
grows, so the grid never reflows under its own fade.

## The interface size

**Everything is sized in rem, so one number scales the whole interface.** The interface size is
that number: the root font size, from 80% to 200%, stepped with Ctrl+= and Ctrl+-, put back with
Ctrl+0, and kept in `filmstrip.config.json` along with the panel widths. It stacks with Windows'
text size and display scaling, which reach the WebView on their own.

**WebView2's zoom is off**, because two zooms would stack and make every measured size
ambiguous. The app's own is the one that is remembered.

**Five named steps: 80, 100, 125, 150 and 200%**, chosen in Settings as well as stepped with the
keys. People pick a size and leave it, and a finer range would offer a precision nothing uses. A
size saved under the older eight steps lands on the nearest of the five.

## Navigation

**One tree, as Explorer's navigation pane is**: the Sorting Box, with the number of files waiting in
it, and each library source, its folders opening in place beneath it. The candidates it beat were a
list of places with the chosen source's folders in a second tree beneath, and a list that showed one
level at a time.

**The Sorting Box and the Trash sit together at the top, above the sources.** They are the app's own
two places: they never move and never nest, and nobody looking for one should have to read past a tree
to find it. **Nesting is indentation alone**, one step a level; a guide line per level would compete
with the panel's edge for the little structure the chrome has, and the chevrons already say which
rows have children.

**A source is a heading across the whole panel**, a line above it and one below, and it stays at the
top while its folders scroll, until the next pushes it out. A source is a drive or a folder of its own
on disk, so a long tree has to keep saying which one it is in. Folders straight in a source have no
indent, since the heading already says what they are in. It is still a row of the tree: the arrows stop
on it, it opens and shuts, is renamed, has its menu and takes a drop.

**Nothing the keyboard reaches is left under a heading.** The rows under one keep its height clear as
they are scrolled to, which covers the arrows, a name being edited and a folder being made. A source
shut while its heading is held at the top has no rows left to hold it there, so the tree scrolls it back
into sight. A drag scrolls the tree from the row under the heading and not from the heading, which takes
a drop itself and would otherwise move away from under the file.

**A row is its name alone.** Each used to end in two figures, its own files and everything below it, and
they were the widest thing in a narrow panel: three folders deep there was no room for the name, and a
folder is chosen by its name. What a folder holds is said over its menu, over its grid and on its card.
Two words stay, because each asks for something: how many files wait in the Sorting Box, and that a
source is offline. Neither has a slash, and no other count in the app does: `2/5` had to be
learnt, where "2 here | 5 in all" is read.

**A row gives up its indent before its name.** Past what the panel has room for the indent shrinks, down
to nothing, and the name keeps at least 3rem at any depth, so a folder can be told from its neighbours
however deep it is. The Sorting Box's alone goes below that: it has its glyph and its tooltip to be
told by, and a count short of a digit reads as another count. The list never scrolls sideways: nothing
in a row lies outside it. In a panel too narrow for the word, an offline source changes its glyph to
an unplugged one.

**The panel is never under 12rem**, the narrowest at which three levels under a source stand a full step
apart and the fourth can still be told from them, beside a scrollbar too. At 10rem every level past the
second stood at one indent, and "Photographs" or "Exporting" in the lines at the foot broke in two. The
smallest window has no room for it beside the grid, so there it is laid over the grid.

**Choosing a row goes there; only its chevron, Right or a double-click opens it.** The tree is
one tab stop and follows the ARIA tree pattern: the arrow keys move and open, Enter goes. A
source that cannot be read is muted and marked offline but keeps its folders, since a walk never
empties it — see "A walk only judges what it read". Which folders are open is not yet kept
between sessions.

**Favourite places are a group of their own**, between the app's two places and the sources, a rule
above it, so a favourite is one press away however deep it sits. Each row is a filled star, the
place's name and the folder it is in, since the tree around it is not there to say which Cairo; a
source has no parent, and one that is away is muted and says so. They are in name order. **Choosing
one marks both of its rows**: both are where you are standing, and the second says where the
favourite lives, but the tree does not open to show it. A favourite moved keeps its star; one
deleted leaves the group, and undoing the delete brings it back, since a retired folder keeps its
flag. With none, there is no group and no rule.

**Folded, navigation keeps the app's own two places.** A rail holding nothing but its unfold button
makes folding a trap for anyone who folded to see more pictures, so the Sorting Box and the Trash
stay as squares of glyph, the Sorting Box wearing how many files wait in it on its corner. In a window
too short for them all the squares scroll, the count drawing in to clear the scrollbar, and the foot
keeps its place. **Folders do not come with them**: an arbitrary slice of a tree in a rail one glyph
wide would be a worse tree, not a shorter one. A third square lays the whole tree over the grid
instead, closing on a pick or on Escape; the header's button is still the one that docks the panel
for good. Favourite places stay in the tree's panel too: the rail holds only the two.

**Where you are shows as a breadcrumb** in the grid's header, and every step above the last goes
back to that folder.

**The header gives way in one order, and the place's own name last.** The words that repeat what a
glyph or a menu already says go first, then the ways back, then the figures, since the name is what
says where you are. The folders above fold from the source down, because the one just above is the
step most often taken, and they fold into a menu rather than going, so every one stays a click away.
The order is one for every place, and a header with nothing for a step to take passes it by. It is
measured against a hidden copy of the whole header, as the selection bar's is, so a short name keeps
what a long one has to give up.

**The foot says what the library holds and what it weighs**: 41,236 files | 312 GB. A count says
how many, not how much, and a library of videos and one of phone pictures read the same; the size is
what tells someone their drive is filling. The source count is in the totals a click on it opens, by
kind, since pictures and videos differ in size by orders of magnitude: a question asked while
looking, not a setting, so it is a click from the figure it breaks down rather than a page of
Settings. **In All is the library's sources only**: what waits in the Sorting Box is not in the
library yet, and the Trash is on its way out, so each has its own row. Files the walk keeps that are
neither picture nor video get a row of their own only when there are any, so the kinds always add
up. All of it is one grouped query over the index, read again with the tree, so every figure moves
when a move, a delete, a restore or a walk lands. **A source that is away is counted from the
index**, as its folders are listed from it, and the totals name it and say when it was last read;
the Sorting Box's header names a sorting source that is away, while its row keeps its figure,
since only one of several sources is gone. At the panel's least the line gives up whole parts,
"files" and then the size, and never a figure cut part-way.

## The grid

**Two layouts, and the user chooses**: justified rows, where every picture keeps its shape and each
row runs edge to edge, and uniform squares, cropped to fill. Rows are the default. **The choice
lives in Settings**: it is made once and left alone, and the grid's header has the place's name to
hold first.

**The tile size stays in the header**, the one view preference people change while looking, as one
button naming the step it is on: Small, Medium, Large or Extra large, 8, 11, 15 and 20rem. A named
step says where the size is without a click, which two nudge buttons and a slider would not. A size
saved before the steps existed lands on the nearest. **Ctrl+wheel over the grid steps it too**, as
Explorer, Photos and XnView do, a notch a step and a touchpad's small turns gathered into one;
Ctrl+= and Ctrl+- stay with the interface size, as a browser's do.

**A video's tile writes its length** in the corner opposite the eye, so a clip and a photograph do
not draw the same cell, after a filled play glyph. **The pointer across it scrubs it**: the tile's
width is the clip's length, a line over its foot says where, and the length plate drops its glyph to
read the time under the pointer, then the whole. Its frames are asked for only while the pointer is
on it. A video without them draws the line dashed and says *No Preview* opposite the length, where
the eye and the length leave it room. Nothing else is written on a tile that has a picture.

**No Preview is said once making one has failed**, and not while it waits: a tile whose picture is
still to be made is only faded, so a folder read for the first time does not say No Preview a
thousand times over. The grid takes which have failed from the index's own list of failures.

**A mark costs a tile nothing until it is on.** A tile draws no star, eye or check it has never had,
its ring is a shadow with no blur, and nothing on it is measured. **What a tile has room for is worked
out, not asked of the page**: the layout has already given its width and its height, so `tileFit` adds up
what the marks take. A container query on every tile would have the browser size each as it is scrolled
in, and could not say whether a length of any number of figures fits. The room a figure and the words No
Preview take are tokens, which `tile-fit.test.tsx` holds to what is drawn. A mark eases only where it
changes, so tiles drawn as the grid scrolls start nothing.

**Only the rows near the view are drawn**, a screen's height above and below, so a folder of
thousands scrolls like one of ten. The layout is computed off the main thread, and every grid on
a page numbers its requests from one counter, so two grids never take each other's layout. The
layout and the tile size are kept with the other preferences.

**A picture without a thumbnail yet lays out square**, and takes its real shape once the
thumbnail job has read its size.

**While a place is read, stand-ins hold its shape**: rows of blocks in the panel's grey, in
photograph shapes at the tile size, never a spinner over the grid. A place read again because
background work moved on keeps its tiles meanwhile.

**Background work patches tiles rather than reading the place again**: a place of 40,000 files read
on every half-second report would spend the window reading rows it already has. Each report names
the items whose thumbnails or scrub frames were made since the last, and the grid reads only those
and lays what changed over their tiles. A report reads the whole place again only when files may
have come, gone or moved: while a walk runs or after one ends, as a copy or a move goes on, and when
the queue starts or settles. Those reads wait out a window of a second, so however often the reports
come, the place is read at most once in it, and navigation counts a copy's or a move's files again
on a window of its own; an act of the app's own, a copy or a move ending among them, still reads at
once. A patched tile keeps its place, even when the capture date its thumbnail read would sort it
elsewhere, until the queue settles and the place is read again, so the grid does not reshuffle under
the pointer while thumbnails arrive.

**A first walk is read as it goes.** The queue reports a walk as it comes to a source and as it
ends, and nothing between, since nothing it reports changes, so waiting on reports would show a new
source as it stood a second in until the walk was over. While a source has its first walk navigation
and the grid each read again a window after their own last read settled, never two at once, and once
more as it ends. A walk of a source already read is not followed: little in it is new.

**Every read is numbered, and only the newest answers.** A listing that answers after one asked
later is dropped, so a slow reply never brings back a file just moved away. A patch asked before
the last listing that landed is dropped too; one asked after a listing still on its way is laid
over that listing when it lands.

**Whether a thumbnail is made is read from the index**, never from the disk: `item.thumbed` and
`item.scrubbed`, set by the job that makes each and checked against the cache by every walk, for
videos too while ffmpeg is missing, so listing a place does not look for 40,000 files twice over.

**Empty is several different facts, and each says its own.** A cleared Sorting Box, an emptied
Trash, a folder holding only folders, a folder holding nothing, a source that cannot be reached and
a library with no sources are six situations, and only the fourth is really "no pictures here". They
keep one shape so they do not read as six designs, and each names the folder or source it is talking
about. **Only a folder of folders, the Sorting Box and a library with no sources offer an action**:
a folder of folders lists them as buttons, because going into one is the obvious next move; an empty
Sorting Box offers Add Sorting Source…, the one way it fills, as "Places, not queries" says; and a
library with no sources offers its two ways in. A button that only restates the situation is worse
than no button. A place whose folders are not known yet says nothing at all rather than guessing at
"empty", and so does one with none found yet in a source no walk has read; once there are folders
they are listed, since they are there to go into. An unreachable source says what it last held — see
"A walk only judges what it read".

**Checking files is a gesture of its own.** A click shows a picture and never checks it; the box on
the tile checks it, and so do Ctrl and Shift with a click, as in Explorer, but a modified click
never changes what the pane shows, so Ctrl+clicking through twenty pictures does not flash twenty
through the pane. Shift takes the range from the last box checked in the grid's order and replaces
the set, Ctrl+Shift adds it, and with nothing checked the range starts at the file in the pane. **A
selection belongs to the place it was made in**: going elsewhere clears it, a folder renamed or
moved under you keeps it, and a file that leaves the grid leaves the set, while one that arrives, by
a walk or an undo, is never checked.

**What a set can do is a bar along the grid's foot**, a row of the grid's own column rather than
a tray over the pictures, since nothing in this app stands on a photograph but a tile's own marks.
It holds the count and its size, Select All, and the set's verbs in its menu's order, Favourite,
Move to…, Copy, Export… and Delete with the count again, so the bar and the menu never hold
different sets; in the Trash, Restore and Restore to…, as its pane's bar has them. Favourite reads
Remove Favourite only when every checked file is one already, so a mixed set is never
half-toggled. As the grid narrows the size goes first, then Select All, Export…, Copy, Tag…,
Favourite and Delete behind More; the count, Move to… and the clear stay. The Trash's bar loses its
size, Select All, then Restore to…, and keeps Restore. **Narrower than those need, the bar still
holds**: its space closes up, Move to… or Restore shows its glyph alone, and the word after the count
goes last, since a bare number beside a tick is still read as how many. The pane's bar acts on the pane's file alone, checked or not. **What
a move or a delete could not carry stays checked**, so the bar counts what the banner lists and
the next act takes exactly them, and after a delete the pane shows the tile after the last one
gone.

**The grid is one tab stop, and the keyboard reaches all of it.** Tab lands on the tile in the
pane, or the first; the arrows move the ring, up and down keeping the column as near as the rows
allow, and Home, End and the page keys go further. Space is the box, Shift with a move checks from
the last one checked, and Enter shows the ringed tile in the pane; full screen is the tile's menu or
a double-click. Ctrl+A checks the whole place, the tiles scrolled away too, and Escape clears it,
after whatever else is open has closed. The ringed tile is drawn wherever the scroll is, so the
focus is never dropped with it.

**While the pane is open, moving the ring shows the file it lands on**, as Photos and Lightroom do:
browsing by keyboard would otherwise cost two keys a picture. Every key that moves the ring does it,
the four arrows, Home, End, Page Up and Page Down, in every place and both layouts, and one with
nowhere further to go shows the tile it is on. The focus stays on the tile, so the keys go on from
there and a screen reader hears that file's name and nothing of the pane.

- **A move with Shift never shows**, as a modified click never does, and a plain move leaves the
  checked set as it was.
- **A key held shows nothing on the way.** The first press shows its file at once, since nothing
  tells it from a single press. As the key repeats only the ring moves: the picture, the orange ring
  and the eye, and the strip all stay on that first file, so they never disagree, and nothing is read
  for a file passed over. Letting go shows the file the ring is on. That follows the key and not a
  timer, which would either delay a single press or fire on a slow machine in the middle of a hold.
  The strip's own keys go file by file, as its one ring is the pane's and could not run ahead of it.
- **Any other key settles a held one first**, so Delete, a digit or Ctrl+C acts on the file the ring
  is on. So does the window losing the focus, as the release is then never heard. A press of the
  pointer anywhere, or another place, lets the held key go: the pane goes only where that press takes
  it, so a right-click leaves it as it was, and nothing comes late.
- **Several files, or a folder, stay in the pane while the ring moves.** They were put there on
  purpose and a set is work to rebuild, so the grid's arrows leave them, as Left and Right in the pane
  do; Enter or a click shows one file in their place.
- **A pane folded or hidden stays so, and nothing is read for it.** Only Enter or a click opens it.
  Opened from its rail it shows the file it held, whose tile wore the orange ring all along, and the
  next move takes it on.

**A screen reader hears where a tile stands and whether it is checked.** The files are an ARIA
grid, multi-selectable, of one-cell rows, one per file: each row says its place among all the
place's files, since only the rows near the view are drawn, and is selected while its file is
checked. The cell holds the tile and its box, a real checkbox named Select and the file's name,
as the acts say Select. A multi-select listbox would tell a tile the same way, but its option
cannot hold a checkbox, and the box is the pointer's way to check a file.

**A tile dragged onto a row in navigation is Move to… that row**, since the tree is always on
screen: the same act, the same line after it and the same banner when part of it stays. A checked
tile carries the whole set and any other carries itself alone, leaving the set as it was; a press
that moves less than a tile-gap is a click. **The ghost says what letting go will do before you let
go**: the top picture with the rest stacked behind it and the count, then the act over a row that
takes it, tinted blue inside a blue ring, or the reason after the red prohibit over one that will
not, which fades under Windows' no-drop pointer. Every folder, source and favourite row takes a
drop, except the files' own folder, the Trash, a drive that is away and the Sorting Box when it is
more than one folder. It is a drag the app draws itself, not the browser's, because only its own
ghost can change its words on the way. Held on a closed row for `--hold` the row opens, the tree
scrolls near its edges, and Escape puts the ghost away and moves nothing, keeping the set. The
Trash's files are not dragged: Restore is their one way out.

**The Trash is a place like any folder, with two differences.** It runs newest first under a heading
for each day something went, Today and Yesterday and then the date, and a day starts a row of its
own; the minute is in the pane's Deleted row. **Each tile says where it came from**, in one line
under the tile rather than on it, because in the Trash that is what a person needs before putting it
back: the folder's name only, its whole path in the tooltip and the pane, and "gone" when that
folder no longer stands, so a refused Restore is not the first they hear of it. The line ellipsises
and the tile never grows to fit it. The Trash counts itself in its header alone, with its size.

## Sorting a place

**A folder, the Sorting Box and a search each run in an order chosen in the grid's header**: Date
Taken, Date Added, Size, Length or Random, newest, largest or longest first until reversed. Date
Taken is the default everywhere and reads when a file was taken or else when it was modified, as
`year:` does, so a screenshot sits among the photographs of its day. **The order is made in SQL**,
never on the frontend, so the grid, the filmstrip and the pane moving on after a delete all read one
list in one order; a folder of 40,000 reorders well inside a second.

**A tie falls to the id, run the same way as the key**, so a reversed order is the first read
backwards. **Length puts whatever has no length last either way**: reversing turns the videos
over, not the pictures to the front. **A random order is a seeded hash, not `RANDOM()`**, so a
walk finishing, a scroll or coming back to the folder never reshuffles it; only Shuffle draws a
new seed. The id is spread over a prime and squared twice, each half of the seed entering a round
of its own, so a new seed draws a new order, not the old one rotated, which is all a seed added
to one multiplication draws. Reverse is disabled in place while Random is the key, since a shuffle
has no direction.

**Each kind of place keeps its own order**, in the interface's preferences: going from Cairo to
Trips keeps the folder's, and the Sorting Box can run oldest added first while folders run
newest taken. A key picked starts the way it reads first. **The Trash has no sort**: it runs by
the day each file left, and any other order would scatter its days. Reordering keeps the tiles
until the new order arrives, as a place read again does. As the header narrows the sort keeps its
glyph, which says the direction, and in the narrowest Reverse is a row of its menu.

## A folder's details

**A folder's band is the pane's details one level up**, opened from the grid's header. Same caption
column, same row, same chips: a folder and a file both have a path, labels and tags, and should not
need two vocabularies. The Sorting Box and the Trash keep a plain header, having none of these.

**Details is a button after the name**, because a caret before a path of carets reads as one more
separator. The whole header still opens the band for a pointer, a larger target than the button; the
keyboard has the one tab stop, and a sheet hung from the header gives the focus back there.

- **Its tags start with its own, its name first, then what it inherits**, each folder above in
  path order from the source down, that folder's name before its tags. A tag carried at two levels
  shows once, where it is nearest, as a file inherits it.
- **The band stays open from folder to folder** for the session, closed when the app starts: a
  person who opened it once wants it on the next folder too, and a band that flashed open on
  every click would push the pictures down unasked.
- **What a folder knows about itself lives in the index**, so setting it is not journalled, as a
  favourite is not, and works while its drive is away. Only the counts and the cover's picker
  need the drive.
- **Escape abandons a note, and a click away keeps it.** Half a note is still what was meant, so
  leaving the box saves it, where a half-typed tag or name is dropped; Enter is a new line, since
  a note is prose, and Ctrl+Enter saves. Saved empty, the note is gone: none is no note. Closed
  from inside, by its keys or its buttons, the box gives the focus to the note or Add Note… in its
  place, whichever the saved note turns out to be.
- **A tag the folder already carries is refused where it is typed**, its own or one from above:
  adding it again would change nothing a search can see. The line names the folder it comes from,
  which is where it can be taken off. A folder's name is a tag only a rename changes, so it has no
  ×. Tags come several at a time, so the field stays open after each until Escape or a click away,
  which drop what was half typed.
- **A file's tags are the band's control in the pane's details**: adding a tag to a folder and to a
  file is one act on a different thing, so one row serves both and only whose name its refusals use
  differs. A file takes tags, never a label, since a label is a fact about a place. What a file
  inherits is its folder's, and comes off there, so it shows grey with no ×. Its own come first in
  the order they were added, then each folder's from the source down, that folder's name first.
- **A tag may be several words**, such as `new york`. A place is often named in two, and splitting
  it would leave `new` and `york`, each true of far more than New York. It is kept folded, lowercase
  with one space between its words however it was typed, so `New  York` is the tag `new york`; a
  search folds what it reads the same way, and the chip's `tag:"new york"` finds what carries it.
- **A label is one fact with two parts**, so Add Label… closes once it is added, where Add Tag…
  stays open. A folder holds one value per key: a label answers a question, where or which trip,
  and a folder with two answers answers twice. A key it has is refused where it is typed and its
  value is changed with a click on it instead; one from above names the folder it comes from.
- **A key is given once down a branch**: a folder may not override a key it inherits. So that the
  order they were added in does not matter, a folder is also refused a key while a folder below it
  holds one, and the line names that folder, the nearest first, where it can be taken off.
  `tags::set_folder_label` refuses both as the band does; a folder changing the value of a key it
  already holds is not refused. `add_folder_tag` takes no key, so has none to refuse. A deleted
  folder below refuses nothing: holding the live tree to a label in the Trash would leave a key
  nobody can see blocking the one being given.
- **Where two values of a key do meet, the nearest wins.** Moving a labelled folder under
  another can still bring the two together, as can undoing the delete of a folder below that held
  the key while one above took it, and neither is refused for it: Cairo moved under Trips keeps
  `location: cairo` for its files while the rest of Trips' carry Egypt, and Cairo's band shows
  only its own. Resolving it where an item's tags are built holds however the folders arrived
  there. Taking Cairo's off lets Trips' reach its files.
- **Libraries indexed before the nearest value won are not rebuilt**: none of them was a real
  library, so no migration rewrites `item_effective_tag`. A file that still carried both values
  would lose one the next time its folder, or one above it, had a tag or label changed.
- **The header says what the folder holds, in words**: "384 files", or "41 here | 36,410 in all" when
  it has folders in it, since only then do the two differ. An offline source says `offline` instead.
- **A folder that holds anything always has a picture.** Its chosen cover while that file is live
  at or below it, else its first picture or video, nearest first. A search's folder card shows the
  same one, so the band and the card never disagree.

## The pane

**The picture, a row that opens onto what is known, and a filmstrip**, in one column.

- **The header row carries the item's shape and size**, beside the fold button. It is a
  disclosure: opened, the details push down from under it, and whether it is open is a saved
  preference, so it holds from one item to the next.
- **The file's name is the last of the details, not a headline.** An item is a real file under
  its own name, so there is one name to show; a heading only assistive technology reads keeps
  the pane findable.
- **The picture takes the rest**, at its own shape, standing on the panel. A recessed well would be
  a fixed box, which a picture of another shape would show as black bars above and below, and a well
  sized to the picture would be a mount board around someone's photograph. The picture carries the
  outline and the corner every tile has, and nothing is drawn behind it. The outline is a shadow
  outside it, since a border would shrink the box that the zoom and a video's plate are measured from.
- **The filmstrip runs through the place the item was clicked in**, not whatever the grid shows
  now: the pane keeps what it shows while the user looks elsewhere, and its strip keeps with it.
  Like the grid, it draws only the frames near the scroll, so a folder of thousands costs what a
  folder of ten does.
- **Its steps stand beside its ends, not over them.** Over the frames they covered two pictures, and a
  press meant for one landed on the other. They cost 64px of the pane, which is 18px wider for it, and
  the fade at either end still says the strip runs on. **A step that reaches the end hands the focus to
  the frame shown**, as the step is then off and would drop it, and Left and Right with it. One taken from
  a folder or from several files hands it to the picture, since that strip goes with what was shown.
- **The strip glides after a click and jumps for a key.** A click moves the frame out from under the
  pointer, and the glide shows where it went. A key is pressed again and again, and a held one would
  outrun a glide, so the frame is there at once. So is one in another place, where the frames are other
  files, and any under reduced motion. **A glide never runs through a folder**: from further than the
  strip is wide it starts one width short, so it draws the same few frames in a folder of forty
  thousand. A scroll draws the strip again only once another frame is the first in sight.
- **Nothing is drawn with nothing behind it.** A back arrow waits for history to exist, and
  PRODUCT.md "The three panels" keeps one mode.

**The action bar holds what the app can do to the file**: favourite at the left, and reveal, copy
and open filling in from the right. **What fits is measured, never written down** — each button that
does not fit moves into a menu under a ⋯ glyph, so the list of what the app can do to a file never
depends on the width of the window. That menu is on screen always, because Rename lives in it.
**Favourite is yellow while it is on**, the one colour a favourite has anywhere, and its star is filled
too, as every other toggle is, so the state does not rest on the colour.

**Move to… is the one worded button**, and stays beside Favourite at every width: the two change the
library. **Delete keeps its place beside the ⋯ at every width**. The ⋯ never lists it too, which
would be the one verb in two places at once: it holds only what has left the bar. Delete asks
nothing, because Undo is the answer to a delete. **When the pane was showing the file, it moves on**
to the file that takes its tile's place, or the one before when it was the last, and to its empty
state when none is left; "This File Has Gone" is for a file that went outside the app, never for the
person's own act. A pane already taken to another file while the delete was being sent stays on that
one, unless it went too.

**Rename is the Name row, where the name already is.** From the ⋯ or a file's menu it opens the
details if they are shut and turns that row into a field, the stem selected and the extension in
the field but outside the selection, so it can be changed on purpose and not by typing. A name
already taken is said under the field, which keeps it and holds Enter until it is edited; nothing
is renamed behind the person's back and no suffix is invented. **Enter or Escape gives the focus
back to what opened the field**, the ⋯, the tile F2 was pressed on, or the Name row itself, so the
keyboard is where it was; a click away leaves it where the click put it.

**Copy as Path is a row, never a button**: the bar has three glyph buttons, and a second copy glyph
beside the first would be two squares no one could tell apart. It lives in the ⋯ with Rename,
directly after Copy once Copy has folded in, and in a file's menu and a set's directly after Copy,
with Copy's glyph, since a path has no glyph of its own. The clipboard gets text, the full Windows
path, one to a line for a set. The index knows the path, so a source that is away keeps the verb.

**A file in the Trash has the way back and nothing else.** Its bar holds Restore and Restore to…,
worded and from the left, and no ⋯, since nothing is left to fold; its menu holds the same two under
Full Screen. Favourite, Move to… and Rename would change a file that is not in the library, and Show
in Explorer, Copy and Open with Default App would hand Windows the name the Recycle Bin keeps it
under, never the one it was given; all of them are absent rather than greyed. Nothing here deletes
it permanently: Empty Trash… is in Settings › Trash, for the whole Trash at once
(DECISIONS.md "Emptying the Trash"). Its details say where it came from and when it went, in place
of where it is, and the Name row is only its name. Restored from the Trash, the pane moves on as it
does after a delete.

**A move takes the pane on as a delete does**: Move to…, a drop on a row of navigation and a
destination key are one act, and each moves the pane's file out of its place. A pane that stayed on
it would have its strip run through files with none of them ringed. Triage tools advance after a
move as after a delete. **It moves on only once the file has left its place**, and the place itself
is asked again after the move: a search that still finds the file, the Sorting Box still holding it,
or a file that was already in the folder the rest went to keeps the pane on it, since no tile took
its place. **A move between drives moves the pane on as it starts**, not when its job ends: the file
is already on its way, a press per picture would otherwise wait out each copy, and the pane jumping
seconds later would take the picture from under whatever is being looked at by then. So whether it
leaves is judged from where it is going: out of a folder it does, and out of the Sorting Box unless
into a sorting source. A search can only be asked once the job lands, since it may find the file by
its name or by the folder it lived in, so there the pane stays on the file until then and moves on
if the search has lost it. It has landed once it has left the queue, as "One press, one act" tells
it: a job already gone when its start is answered has landed then, and the search is asked at once.
One the job leaves where it was is named by its banner.

**The focus stays where the act was taken.** Delete and Restore take their file's bar with them,
which would drop the focus to the page and send a keyboard or screen reader back to the top. The
next file's bar gives the same button the focus, so Delete pressed again deletes the next, and Move
to… and Restore to… are back on their button once the picker has done its work; when that bar has no
such button, as a file restored inside a search shows the library's bar, the strip's frame for the
file takes it, or its picture once the strip no longer runs through it, as a restored file leaves a
search of the Trash. Only a focus that fell to the page is taken back: one the act moved on purpose,
as the question about a drive with no Recycle Bin does, stays where it went. **A pane the act leaves
with no file hands the focus to the grid**, since the pane has nothing left to hold it: the grid's
tile in the tab order, or the grid itself once it has no tile, as after the last file of a place or
of the Trash. A tile that takes it and then leaves with its file, the grid's list arriving after the
pane emptied, hands it on to the grid the same way. The Trash's and a search's grid take the focus
that way only, and are still no tab stop of their own.

**A video plays on a plate of the app's own**, in place of the controls the window brings with it:
play, the time gone, the track, the length and the mute on the one dark glass, over the picture's foot
and as wide as the picture. **Its glyphs are one size, the scale's `glyph-bar`**, and one white: play is
told apart by being the one filled. **What fits is measured, as in the action bar**, across the picture
and not across the plate, which is never narrower than what cannot leave it. The length leaves
first, because the header row above already reads the same; then the mute.
The time gone is on screen nowhere else, so it never leaves, nor do play and the track, which holds a
least width of its own. **Over a clip narrower or shorter than the plate, the plate runs past it**, as a
file's that cannot be shown does: a plate held inside it would cut its own buttons. **The volume is in
the top layer**, since a wide clip leaves less over its plate than the column is tall. Nothing on the
plate blurs what is under it, which would be drawn again with every frame of the video. Paused, the plate stays up; playing, it goes a moment after the pointer
leaves the picture, and comes back for the keyboard.

**A frame step is a frame of the file's own rate, never a guess.** The probe records one frame's
length from the stream's average rate, else its base rate, and a step lands in the middle of the
next frame, so float error never shows the one before; it pauses first, so a step always leaves the
plate still. A nominal 1/30s would step a 24p clip to the wrong frame. **On a variable-rate file a
step is the average frame**, so it skips some real frames and repeats others: the file has one rate
to read, and the base rate can be a time base rather than anything its frames keep to. A file probed
before the rate was read keeps a plate without steps rather than being read again. **The speeds are
a named four, 0.5× to 2×, in a list rather than a button that cycles**, since cycling makes going
back one a press three times; the list ends rather than wraps. The speed holds from video to video
but is 1× at each launch, because a clip found days later racing at 2× looks broken; volume and mute
are saved preferences, as the details' fold is. As the plate narrows the speed leaves before the
steps, being the one control about a preference rather than the clip, and the two steps leave
together.

**Full screen is a state of the pane, not a place you go.** The pane keeps every part it has and gives
the picture the whole screen: "Full screen" says how. Its button sits at the other end of the header
from the fold button, since the two do opposite things, as an arrow along the edge that moves. Folded
or hidden there is no header row to hold it, so F11, or a double-click on a tile, is the way in; a
single click still only shows the file.

**A picture zooms about the pointer, and holds its zoom as a multiple of fit.** The wheel zooms
about the point under the pointer from the scale the picture already fits at, a drag pans,
double-click fits, and the next item starts at fit. The zoom is a multiple of the fitted scale and
the image point at the centre of the view, never a scale and a pan in pixels, which drift off what
was being looked at when the pane is resized under them; so a resize, a fold, the details opening
or full screen re-fits and keeps the same view. The floor is a tenth, lowered to the fitted scale
for a picture too large to fit above it, which would otherwise jump on its first notch. At fit
there is no zoom furniture; off fit, one plate states the scale and is the way back. A video does
not zoom: its controls and its track already own the picture.

**Left and Right step through the strip's place wherever the focus is in the pane, and anywhere in
full screen; Home and End go to its first and last.** Every viewer steps this way, and keys only the
strip answers, eight Tab presses from the picture, would read as keys that do nothing. A field, an
open menu or list, a dialog and the video's track keep the keys first, and so does a zoomed picture
holding the focus: its arrows pan, and back at fit they step again. A step taken from anywhere but
the strip puts the focus on the new picture, since the bar and the picture it was on go with the
file; from the strip it stays on the frame. However full screen is entered, the focus goes to the
picture, so the first press steps. Several files in the pane do not step, as the strip only stands
on the first of them and a step would put the set down.

**Nothing stands in while the original loads.** A thumbnail under it would show for a split second
as a low copy of the picture, first small and then at the picture's size, and only when the original
is not already cached. An original the window cannot draw is stood in for by its thumbnail, at the
size the original would fit at, from the shape the index read when it made it.

**A file the window cannot show says so where a video's controls would be.** A still alone reads as
a clip that has not started, and a message in its middle would cover the one thing the pane can show
of it. The plate gives no reason: the window decodes what Windows gives it, so naming a codec would
be a guess. **What failed is the file as its load began**, its path, size and date and whether its
drive was there, so one written over, renamed or back on its drive is tried again, even when the
old load fails only afterwards, and one only read again is not. **A failure reads the index again**,
since nothing watches the drives: one unplugged would otherwise read as a file that cannot be
shown, and one plugged in again as still offline. Each failure asks once, and several during a read
share the next, so it settles: only a changed file or a drive that came back is tried again. A file
in the Trash is not offered to another app, as its menu offers nothing but the way back.

**What the pane knows comes from the file.** Capture dates, a video's length and codec, and a
rotated recording's true shape are read when the thumbnail is made; "Capture dates" and "Video
and ffmpeg" above say how.

## Full screen

**At rest there is only the picture, on black, at the size the whole screen gives it.** A viewer's full
screen is for looking. The version before it kept the title bar, the header, the actions and the strip
as rows round the picture, which made it a larger pane. The title bar goes too: the window has no
edges to hold there, and Windows' own full screen covers the taskbar, which a maximised window does
not. **The columns are hidden rather than dropped**, so the pane's element survives the trip, its
picture is never read again, and the grid comes back where it was. Leaving puts the pane back as it
was, docked or folded, and gives the focus back to what had it if it would otherwise fall to the page.

**The bars lie over the picture, and it never knows.** The header with the details under it, and the
actions with the strip, are laid over the picture at the window's top and foot, so nothing it is
measured against changes as they come and go: not its size, place, zoom or pan, and a video plays on.
They move by `translate` alone, and what stands clear of an edge fades by `opacity`. Each has a layer of
its own from the start, so the picture's is neither laid out, decoded nor drawn again: a large one takes
long enough to draw that it would be seen.

**The pointer near an edge brings them, or the keyboard.** Near is within the bar's own height, so a
pointer on its way to a button finds it there, and either edge brings both, since the next thing wanted
may be in the other. Tab brings them before the browser looks for the next stop, because a bar out of
sight is inert, so that no click lands on it and no reader finds it, and inert buttons are passed over.
A click or a move in the middle of the picture brings nothing: that is looking.

**They go `--linger` after nothing holds them.** The pointer near an edge or on one of them, the
keyboard's focus in one and a rename hold them, and bring them. A menu, a list or the picker opened from
them, a dialog, a drag and a press still down on the video's track only hold them, so the picture's own
menu, opened with no bars, brings none. A drag that pans the picture past an edge brings nothing either.
A focus a click left in a bar does not hold it, or it would stay for good after every press; it goes to
the picture as the bar goes, never to the page. **Entered by a key with the pointer resting near an edge,
they wait for it to move**, as nobody moved it there to ask. Entered by the button, they stay until the
pointer has left them.

**What an act came to is said over the picture, and a failure never goes with the bars.** The foot of
navigation and the messages over the grid are behind the picture, so an act's news and its report of what
stayed behind are said over it instead, at the right, under the header and the open details. A failure, a
refusal and that report stand until they are put away. What was done goes after `--linger-message`, longer
than the bars take, since it is read and its Undo reached, and is back with the bars. The words of a file
that cannot be shown stay too, and rise clear of the bar at the foot.

**What the library is doing waits behind the picture.** The lines of a copy, a move, an export or a delete
still running, the lines of indexing, and the banner that files could not be indexed are not said in full
screen. They are about the library and not about what was just done to this picture, they are still there on
leaving, and nothing is lost by the wait: what a job comes to is news, which is said over the picture as it
ends.

**The open details leave a plate its room.** They end `over-foot` above the bar at the foot, whatever is
shown, so that a video's controls, a zoom's figure and the words of a file that cannot be shown are never
under them, and a message stands above all three while the window is tall enough for it. Those words move
down as well as up to stay between them.

**A question docks the pane first**, as "A drive with no Recycle Bin" says, and so does whatever puts the
caret in navigation or in search: the answer would be typed where nobody can see it.

**Only one picture or one video has the whole window.** A folder's cover has a pencil at its corner and
each file of a set its × at its own, and a bar would come in over them; these, and the words of an empty
place, keep to the room between the bars. That room is there whether the bars are or not, so nothing in
it moves.

**The picture's ring shows only as the keyboard comes back to it from a bar.** The focus is on the picture
from the first moment, so that the arrows step, and a ring at rest would be the one thing there that is not
the picture. Entering, a step and the pointer bringing the bars draw none: nobody moved the focus, and a
ring round the window would be cut by both bars into two lines down its sides. Tab back from a bar did move
it, so the ring shows until the bars go, whole, in the room between them. A file that cannot be shown keeps
its ring, since it has no picture to spoil.

**A video has the focus itself, and nothing behind the picture can take it.** The place a picture stands in
has it otherwise, but Space plays and pauses only from the video or its controls. The panels' splitters are
out of reach with the columns, or Tab would stop at one unseen and an arrow there would resize the pane.

**F11 goes in and out, and Escape only out.** F11 is every Windows viewer's key for it. It is every other
key's equal: a field, an open menu or list, a question and a dialog keep it, and held down it acts once.
It does nothing when the pane is empty. Its press is always claimed, or the browser underneath would
fill the screen by itself. Escape takes one level at a time: what is open over the picture, Settings,
then full screen.

**The window and the app never disagree.** One call to the window runs at a time, and when it lands the
latest wish is asked for next, so quick presses end where the last one left the app. When a call fails
the app follows what the window says of itself, and says so. A window put out of full screen by anything
else takes the app with it, and one left full by a page that has been loaded again is put back. Windows
remembers where the window was, so one that was maximised comes back maximised. The page may set the
window's full screen, `core:window:allow-set-fullscreen`, and nothing wider.

## Several files in the pane

**Files dragged onto the pane are drawn at one scale**: one picture
made of several, in the same pane and the same mode. **"One scale" is one pixel scale**, the figure
the zoom plate reads, so a 640-wide clip stands a tenth as wide as a 6000-wide photograph beside it.
Equal cells are the tiled compare PRD.md drops, and one height in justified rows is equal cells by
another measure.

- **The pane tries every split of the files, in the order added, into rows** and keeps the one
  that draws them largest. Scales within a millionth of the largest count as equal, which only
  absorbs rounding; of equal splits it keeps the fewest rows, then the earlier rows fuller, as
  text wraps. Ties are routine, since rows of one height reorder freely, and the rule leaves every
  set exactly one layout. The search is a table of the least height each run of files can take in
  so many rows, bisected on the scale, so it costs the same for every split there is.
- **The scale stops at 100%**, as a lone picture's does, and never draws any file past the media
  area. **One floor outranks the stop**, `pane-set-least`: no file is drawn under a badge and two
  insets on its shorter side, or two badges and three on its longer, so its × and a video's mute
  always fit. **The room outranks the floor**: a file the floor would push past the area is drawn
  at the most the area holds, in a band the floor's size across its row. The cap cuts back only
  the floor's lift; the set's scale already keeps every file inside the area.
- **Each file draws its original, never its thumbnail.** A 320px thumbnail swapped for the original
  as the room grows is the stand-in "The pane" turns down.
- **A drop adds, a click replaces.** Files dragged onto the open pane join the end of what it
  shows, in the order carried, or take its place while it shows nothing; a click anywhere shows
  one alone again, and so does Enter in the grid, whose arrows leave a set as it is ("The grid").
  Each file keeps the place it was carried from, which it takes with it when it is shown alone; the
  strip stays on the first's. A file already shown is neither added nor
  counted, so a drop of only those is refused, as one into a full pane is; past the limit what
  fits goes in and the foot's Line says how many of how many, with no Undo since the library did
  not change. A folded pane's rail takes no drop, and Explorer's files are never taken: they are
  not in the index until they land in a folder.
- **The limit is twelve, a third of what held.** A set that holds still costs nothing to show, so
  the measure is one that draws every frame: on 26 October 2026, in the headless Edge the tests
  use on the owner's machine, a 1500 × 900 pane of 6000 × 4000 JPEG originals was resized every
  frame, down to half its width and back each second, so the set was laid out and drawn again at
  a new scale each time. Twelve, 24 and 36 held the display's 60 a second, no more than four
  frames in 300 late; 48 fell to 52 in one run of two, and 72 to 30. Twelve leaves the margin a
  slower machine and CI's runner need: there, the same day, twelve held 60 with at most one frame
  in 300 late, while 48 fell to 45 in one run and held 57 in another.
  `src/app/pane/set-frame-rate.timing.test.tsx` holds `pane-set` to it, run alone.
- **Every clip in the set plays while this machine keeps time with them, and the clips added last
  pause while it does not.** There is no fixed count, since one fixed count either holds back a
  machine with room or slows the picture on one without. Four 4K clips that CI decodes in software
  ran at about three-quarters of their pace, while the owner's machine held eight at 1080p60.
  Comparable players set no count either. The pane measures the clips it plays,
  `src/app/pane/keep-time.ts`, by what the bench counts below. That is the frames each dropped of
  those due, from `getVideoPlaybackQuality`, and its pace, how far its clock moved against the
  window's.
  - **It measures in two-second spans and judges by the last three.** A span is behind when the
    clips' pace is under 0.95 or they dropped 1% of their frames, the bounds the edge counts below
    set. Two behind of the last three is a fall, so one hitch never is. The timing test's own bound
    on dropped frames is looser, below. The first span after any change is not measured, since a
    clip starting up is slow on any machine. A clip that looped in a span, or that runs under two
    spans, is left out of it, because its clock cannot tell a loop from a stall.
  - **A clip whose length is not known yet is measured.** A WebM written as it records, by a
    browser's `MediaRecorder` or a recorder cut off, gives no length: `duration` reads Infinity
    until the clip's end has loaded, and no clip loops before then. A measure that left those clips
    out would never pause a set of them in its first play through, however far behind. The timing
    test's recorded clip is one. On a fast enough runner its end loads in time to be measured
    anyway; on a slower one, with such clips left out, twelve ran at 0.43 to 0.51 of their pace for
    the whole count, in runs 47265050765, 47266710587, 51048713808 and 51453341157. The recording
    was not at fault: it showed about 26.5 frames for each second of clip in those runs, as in those
    that passed.
  - **A fall pauses as many as the measure says cannot hold.** The clips showed a share of the
    frames due at their pace: their pace times the share not dropped. That budget keeps the playing
    count times that share, over 0.95, rounded down, and the pane plays that many: at least one
    fewer than before, never under one. Twelve at 0.3 go to three in one step, not one a span. Clips
    pause from the end of the play order. The clip with the sound comes first, then the rest in the
    order added. A paused clip holds on the frame it reached, and nothing is drawn on it.
  - **After a calm spell, ten seconds with no fall, one more resumes**, and so on while there is
    room. **The count that fell waits a minute from the fall** before it is tried again, and twice
    as long each time it falls there again, up to eight minutes. A count that holds through a calm
    spell is forgotten. Without that wait, a machine one clip short would fall every sixteen
    seconds, over a third of the time with every clip slowed. A clip new to the set forgets the
    count that fell and its wait, since it may weigh less, but the lowered count stays and climbs
    from there. A clip taken out forgets nothing, since what is left weighs no more. **Once no clip
    that was playing at a fall is left in the set, the pane forgets every fall**, and every clip
    plays again as at first: no limit outlives the clips that set it. The pane never replaces a
    set whole: a drop adds clips, × takes one out, and files deleted or moved away leave it, so
    this is what lifts a limit as heavy clips are swapped for light ones. A hidden window is not
    measured, and the measure starts over once it shows.
  - **What each settled on**, twelve clips of each kind in the 1500 × 900 pane, on 14 November
    2026. The timing test waits until the count playing has not changed for fourteen seconds,
    which happens only once every clip plays or the pane waits on a count that fell. It then
    counts three five-second spans, and a change inside them starts the wait over. Each machine's
    column is how many clips it settled on playing, then what they dropped and their pace:

    | Clips         | Here | Dropped     | Pace        | CI   | Dropped    | Pace        |
    | ------------- | ---- | ----------- | ----------- | ---- | ---------- | ----------- |
    | Recorded WebM | 7–8  | 0 of 2726   | 0.986–1.000 | 8–10 | 0 of 7105  | 0.981–1.000 |
    | H.264 1080p30 | 12   | 8 of 5388   | 0.998–1.000 | 6–8  | 7 of 6272  | 0.977–1.000 |
    | H.264 1080p60 | 12   | 15 of 10786 | 0.997–1.000 | 4–5  | 11 of 8038 | 0.987–1.000 |
    | H.264 4K30    | 8–9  | 6 of 3598   | 0.999–1.000 | 2–3  | 7 of 2197  | 0.947–1.000 |

    Here the clips decode in hardware and the WebM in software, as above. The dropped frames and
    pace are from the second of four runs, and the counts span every run. Here, 4K settled on eight
    in three runs and nine in the fourth, and 1080p60 held all twelve in every run, where the probe
    below once saw three of twelve stand still. CI's runner decodes them all in software, and its
    column spans two Gates runs, 43587317817 and 43589646232, dropped frames summed over both. The
    count a shared runner settles on varies: the first run gave the higher of each range, the second
    the lower, and every count kept time. 4K settled on three, then on two, its middle span at 0.959
    though one span fell to 0.947. HEVC is not counted, as below. The measure's numbers are not
    tokens: they draw nothing, and a test that needs them reads `KEEP`. The timing test holds all
    twelve 1080p30 clips playing where `mediaCapabilities` reports them decoded in hardware, so a
    pane that pauses more than it must fails there too.
  - **The timing test leaves out each loop's restart, as the pane's measure leaves out loops.**
    It reads every playing clip's clock at every frame, and from the frame a clock goes back to
    the frame it moves again, for up to one of the pane's spans, counts neither the clip's time
    nor the window's. A hold past that, and a stall anywhere else, count against the pace, as the
    pane counts a clock still held in the span after the loop. The table above counted a loop as the clip's length instead,
    so its lowest paces are partly loops. On CI on 15 November 2026, run 43669834508, every
    MP4 clip decoded in software held its clock at the start for 150 to 383 ms after each loop,
    and stood still nowhere else; the recorded WebM loops without a pause. Charged to the span,
    that put two 4K clips that looped in different spans at 0.931 and 0.925 in run 43667718288,
    a fail, while the pane, which never judges a span a clip looped in, kept both playing.
  - **It leaves out the frames within one of the pane's spans of a loop, before it or after**,
    dropped and due alike, and prints them apart; the bounds hold on the rest. A loop's restart
    drops frames as well as holding the clock: across ten Gates runs on 25 and 26 November 2026, the
    MP4 spans that showed every frame due, so held through no loop, dropped 6 of 36478, and those a
    loop's hold fell in dropped 236 of 46687. Two clips that loop in different spans put a loop in
    two of three, so the middle span held one: 4K at two clips is due about 300 frames a span, and
    its three drops at a restart made 1.02 to 1.06% in runs 45734049941 and 45877907463, with no
    clip behind, so a test holding each span to 1% would fail on them. Frames are read at every
    frame the window draws, so only those near a loop are left out, and a loop just outside the
    count is placed by the clip's clock. Each clip loops at most once in a count, so at least a
    second of it stays in every span, and a pane playing too many, which drops throughout, still
    fails. The test checks that: every clip is longer than the count, the recorded WebM by a second,
    and a clip whose clock went back twice fails it, since a pane that restarts clips would
    otherwise hide its own drops as loops. Not every drop is a loop's: a runner's hitch drops in one
    span now and then, as 18 of 1092 did at 1080p60 in run 45884619678, and pooled over three spans
    it stays under the bound.
  - **The test bounds the drops on its own terms, not the measure's.** The counts the bench times
    are those the pane rests on, and those drop up to about 1%, sometimes over. Holding their middle
    five-second span under 1%, the pane's own line, would make the test a coin flip at the edge:
    held so from 14 to 28 November 2026, the step went red in about 10 of 211 attempts on pull
    requests that never touched the pane, every time on drops and never on pace. 4K30 at two clips
    dropped 3/192 0/285 3/206; 1080p60 at six, 9/1473 17/1655 15/1062, steady at the edge; 1080p60
    at four, 20/1186 0/1200 40/1159, the worst at 1.7% pooled. A count past the edge drops far more:
    1080p60 at five 7.3% on CI, 4K30 at four 13%. So `judge` in `src/dev/set-bench.tsx` sums the
    frames dropped across the three spans, of those kept, and holds them under 3%: 1.8 times the
    worst noise seen, 2.4 times under the least overload, and three times the sample of one span, so
    4K's few drops at two clips read 6 of 683. Pace stays the middle span's, over 0.95, where it
    never failed on noise. A steady drop of 1 to 3% passes the test; the pane's measure still pauses
    clips at 1%. Hysteresis in the measure, resuming only under 0.5%, would let the test keep 1%,
    but it changes when clips pause, which is the owner's call.
  - **Only the cases that test the pane gate.** The resize case, the recorded WebM and H.264
    1080p30 gate pull requests that touch the pane's paths, and every run of `main`. H.264
    1080p60 and 4K30 settle on one to six clips at CI's software-decode edge, so they measure the
    runner's decoder more than the code, and with the HEVC cases they run daily in `perf.yml`,
    outside the gates, where a failing case runs once more before it fails: a regression
    persists, the runner's noise does not. Wide-margin bounds gate and capacity measures are
    scheduled, as Chromium, Firefox and the Rust compiler keep theirs after landing.
  - **The pane's settling is held without a browser.** `keep-time.test.ts` runs the measure on a
    seeded machine that keeps time with N clips, for N from 1 to 12, starting from twelve: it
    settles on N within a minute, never plays fewer, and over its second ten minutes falls once at
    most, a try of N + 1 on its longest wait. The machine drops under 1% at N, with a hitch up to
    1.5% now and then but never two in three spans, and 1 to 1.5% at N + 1. Spans at N that cross 1%
    two times in three are a fall by the rule above, so with every span at N drawn from 0 to 1.5%
    the pane falls from N within seconds and rests on N − 1: holding N there would be a change to
    the measure, again the owner's call.

- **The bounds were set from the test clip's edge.** Counted on 2 November 2026, with every clip
  left playing and the 37ms clip among twelve originals in a 1500 × 900 pane. These were runs of
  three five-second spans, three to nine runs a count over two or three probes. Each run counted the
  frames dropped of those due and the pace, how far the clips' own clocks moved against the
  window's. Pace was counted for four to six. Elsewhere it is the frames due a second over the 26.1
  a second, or 26.4 on CI, that clips keeping time showed.

  | Clips | Owner's machine, dropped        | Pace        | CI's runner, dropped | Pace        |
  | ----- | ------------------------------- | ----------- | -------------------- | ----------- |
  | 2     | 0 of 2352                       | 1.00        | 0 of 2384            | 1.00        |
  | 3     | 8 of 3530, in 1 of 9 spans      | 1.00        | 0 of 3574            | 1.00        |
  | 4     | 28 of 14113, in 3 of 27 spans   | 0.998–1.000 | 0 of 9534            | 1.000       |
  | 5     | 0 of 11778                      | 1.000       | 0 of 5960            | 1.000       |
  | 6     | 205 of 19096, in all 27 spans   | 0.895–0.902 | 0 of 14299           | 1.000       |
  | 8     | 260 of 6343                     | about 0.67  | 230 of 7353          | about 0.77  |
  | 10    | 597 of 6339                     | about 0.54  | 342 of 7399          | about 0.62  |
  | 12    | 841 of 6358                     | about 0.45  | 742 of 7587          | about 0.53  |

  Past the edge the clips share a fixed budget. Six to twelve were due about 141 frames a second
  between them here, however many there were, and eight to twelve about 165 on CI. So each clip
  falls behind and shows the picture slowed, which is why a fall's step is the share shown. The
  window held its 30 a second through six, and ran off it past. That clip is a MediaRecorder WebM,
  VP8 of flat colour at about 26 a second, which the browser decodes in software. Its budget does
  not carry to phone footage either way, so that is counted on its own, below.

  **One noisy span does not set the edge.** Three dropped 8 of 392 in one span of one run, and
  none in the rest. Four dropped in 3 of its 27 spans, 15 of 520 at most, while five above them
  dropped none in six runs, and six dropped in every span of every run. So a count is judged
  across spans, never by one: the test pools the drops of three spans and takes the middle one's
  pace, and one hitch on a shared runner fails neither. **The dropped share alone does not see
  six:** its middle span dropped 0.84%, under the bound of one in a hundred, with the clips at 0.90.
  So pace is bounded too, at 0.95, halfway between 0.998, the slowest that held, and 0.902, the
  fastest that fell. No span is near the line: six's 30 spans here were due 694 to 719 frames,
  0.885 to 0.917 of what clips keeping time show, and four's lowest was 0.98.
- **Phone clips keep time where they decode in hardware, and 4K falls behind in software.**
  Counted on 14 November 2026 with clips the bundled ffmpeg makes as the test runs,
  `tests/footage.ts`, never committed or downloaded. Each is a moving test card under fresh grain,
  so every frame costs bits, 22 seconds long, at about what a phone records. That is H.264 High at
  1080p30 and 17 Mbit/s, 1080p60 and 25, and 4K30 and 45; and HEVC at 1080p60 and 15, and 4K30
  and 30. Four played among twelve originals in the 1500 × 900 pane, as above. These were runs of
  three five-second spans after a warm-up, two runs on each machine. The headless Edge here
  decodes them in hardware, as `mediaCapabilities` reports; CI's runner has no GPU and decodes
  them in software.

  | Clip          | Owner's machine, dropped | Pace  | CI's runner, dropped          | Pace        |
  | ------------- | ------------------------ | ----- | ----------------------------- | ----------- |
  | H.264 1080p30 | 0 of 3617                | 1.000 | 0 of 3616                     | 1.000       |
  | H.264 1080p60 | 0 of 7214                | 1.000 | 68 of 7216, in 5 of 6 spans   | 1.000       |
  | H.264 4K30    | 0 of 3611                | 1.000 | 372 of 2798, in all 6 spans   | 0.736–0.803 |

  **HEVC is not counted**: the tests' Edge reports it unsupported on both machines, so its tests
  skip and say so. Whether the app's WebView2 plays it depends on the machine's HEVC decoder.

  **Probed once each past and below four.** Here, 1080p60 held six and eight. At twelve none
  dropped, but the pace was 0.750 in every span, three of the twelve standing still. 4K30 held
  six; eight dropped 144 of 1209 in its first span, at 0.901, then held. Twelve were never all
  drawn within the bench's minute. In hardware the edge is a decoder's limit, well past four. On
  CI, 4K30 held one, two, and three, which dropped 6 of 1363 in one span, all at 1.000. 1080p60
  held three with none dropped, and five dropped 330 of 4509 in every span while keeping time.
  These counts are why no one count fits both machines.
- **The test clip waits 37ms between frames, 74 after its first, in two timers.**
  `src/dev/media.test.ts` holds every gap to the 33.3ms a window at 30 a second takes, and 34ms
  left no room to. A recording keeps whole milliseconds and its stamps sit off the pushes, by up
  to 3ms in CI's runs and quiet ones here, so 34ms showed 33 and 32 with no timer at fault, a late
  timer only ever lengthening a gap. The first frame a page records came up to 6ms late. One timer
  past 36ms lands on Windows' 15.6ms tick on the owner's machine and paces at 47ms, so the steady
  wait is two; the first gap, which only lengthens, can spare it. The average cannot be the
  measure: `setTimeout(33)` averaged 33.7ms there and 34 on CI, above the window, with up to two
  gaps in five at 33 or less. So the test also holds the usual gap 3ms clear of the window, which
  fails every run at 34ms. The counts of 26 October used 34ms, those of 2 November 37ms.
- **The test clip is counted in frames, and a stall records it again.** The usual stall is the
  encoder starting: a page's first recording usually keeps about eleven frames and drops the rest
  until it has. The hole's size varies and can be nothing: over fifteen pages the longest gap ran
  from 79 to 662ms, and two had no hole. So `clip()` first records, once a page, until a frame is
  written, and throws that away, which takes about a second. A warm-up that fails is forgotten and
  the next clip starts another: kept, it would fail every later clip on the page, a retried test's
  too. One size starts it for every size tried: unwarmed, 320×180 and 1920×1080 had holes of 461
  and 506ms; warmed at 320×180, no gap from 320×180 to 1920×1080 passed 89ms.
  `clip()` pushes one frame for each 37ms of the length asked, so a late
  timer makes the clip longer and never shorter of frames. Stopped by the clock instead, a
  one-second pause leaves 17 gaps of the 42, under the test's floor of more than 20. An encoder can
  also leave pushed frames out, so the stall is looked for in the file: 300ms between two of its
  frames' times, or that much of the pushing missing from it, records the clip again with a warning
  on the console, three tries in all, and then fails naming the stall. A few frames can still be
  missing. `src/dev/media.test.ts` reads the times from the file too, since playback on a busy
  computer skips frames the file holds.
- **No pace bounds the stamps under heavy load, so the test can still fail there.** With 16
  above-normal CPU hogs on 8 logical cores, 1 of 216 fresh pages failed the minimum: its gaps ran
  74, 48, 32, 38 with every pushed gap 37.7ms or more, one frame stamped about 6ms off its
  neighbours, which neither rounding nor the first frame explains. 34ms under that load would have
  failed 23 of 72, shortest 29, and 18 of its 28 short gaps were not the first. Under 8
  normal-priority hogs 96 of 96 passed, and idle 24 of 24. The pace is not widened again for it, and
  a short gap is no stall, so nothing records the clip again. Forgiving a short gap that repays a
  long one would change what the test's title promises, so that stays the owner's call.
- **Videos loop from the start, muted**, each with its own mute; giving one the sound takes it
  from the one that had it, so one plays aloud at a time.
- **A file with no shape stands in at the floor**, landscape, its extension on the hatch as the
  lone pane shows it: a file of another kind, or a picture whose original fails with no
  thumbnail when the index lacks its shape. Refusing it at the drop would turn away a file the
  pane already shows alone; drawn, it counts, takes the arrows' focus and its ×, as any file does.
- **The set is one tab stop.** The arrows move in reading order, Enter shows one alone, and Tab
  reaches the focused file's ×. × takes a file out and does nothing to it, the focus passing to
  the next, or the one before; the last but one leaves the ordinary pane, its picture focused.
  **Escape shows the first alone only with the focus in the pane**, and only once a field, menu,
  popover, question or dialog, a drag, full screen, the folded pane open over the grid and a
  checked set have each taken their own Escape, whichever order their listeners were added in, so
  after a drop Escape in the grid still clears the grid's set and leaves the pane alone.
- **A file deleted, moved to another folder or gone leaves the set**, and the rest stay; only when
  every file goes does the pane move on, as after deleting the one it shows. A set has no one file
  for the bar or a destination key to act on, so the bar goes and a key with nothing checked
  moves nothing, its Line saying to check the ones to move.

## A folder in the pane

**A folder can stand where a file stands.** It is its own thing, not a second mode: the pane keeps
its four parts, and only what fills them changes, as a video fills them differently from a
photograph. There is no switch and no way in but Show in Pane; a click on any file leaves it, or
Enter, and the grid's arrows do not.

- **Show in Pane heads every folder's and source's menu**, on its row, its favourite's row, the
  grid's ground and a search's folder card, as Full Screen heads a tile's, since both only look;
  the pane's own ⋯ leaves it out. An offline one keeps it, since the pane reads only the index. A sorting
  source's folder has none: its band has no rows to show. Shown again, the same folder stays.
- **The details are the band's rows**, one component in both places, behind the pane's own
  disclosure and its saved preference, so a change in one shows in the other at once.
- **The cover is the band's, at its own shape**, the original of the file that stands for it,
  with its pencil and Cover plate; `folder_detail` names that file. It does not zoom: it stands
  for the folder. An original the window cannot draw gives way to its thumbnail, and with neither
  its extension stands in, as for a file, so the pencil is always there to choose another.
- **The bar is the folder's menu laid out**, as a file's bar is its tile's: Open, the one worded
  button, never leaves and goes there, its row selected, the pane keeping the folder; Show in
  Explorer folds into the ⋯ when Open's whole name and two squares do not fit; the ⋯ holds every
  other row in the menu's order, read from navigation's menu each time it is drawn.
- **The strip runs through the folder's own files, none of them ringed**; a frame or the forward
  step shows that file, the folder becoming the place it was clicked in.
- **The pane follows the folder, not its path**, so a move or a rename inside the app keeps it.
  Deleted in the app, or its source removed, the pane shows nothing, as after deleting a file;
  "This Folder Has Gone" over its path is for a folder that went any other way.

## Right-click menus

**A right-click is a shortcut to what the interface already does.** A file's menu is the pane's bar
in the bar's order; a folder's and a source's hold the verbs the bar cannot reach because it is
about a file. The browser's own menu is off everywhere but in a field, so without these a
right-click, the menu key and Shift+F10 would do nothing at all.

- **A verb that does not exist yet is absent, never greyed.** A greyed row describes a feature at
  the moment it refuses it. A rule only stands
  between two groups that both hold rows, so an absent verb leaves no stray line, and a menu with
  nothing in it opens nothing.
- **What a drive that is away cannot do is absent too.** An offline source keeps Rename, Manage
  Sources and Remove Source, which touch only the index, never the drive; it and its folders keep Show
  in Pane and Favourite, and lose every verb that needs the folder on disk.
- **A folder's menu opens with what it holds**, since the tree does not say it: what is straight in it,
  "3 folders | 41 files", then "36,410 files in all | 277 GB" with everything below. A folder with no
  folders in it has one line, the two being the same. A source is marked Source, and one that is away
  says its figures are from when it was last seen.
- **The menu never waits for a figure.** The counts are the ones the window already has, and the size,
  which adds up every file below, is read from the index once the menu is open and joins the end of its
  line. It adds no line, or the options would move under the pointer: an answer with another number of
  lines, after a change in between, is dropped, as is one for a menu that has closed.
- **The rows go from looking to changing**: what only looks, then what adds, then what renames, moves
  or deletes. A source's last group is Remove Source alone, since it is the one that cannot be undone.
- **Favourite is on a folder's and a source's menu**, reading Remove Favourite when on, from
  either of the place's rows. It changes nothing on disk, so it is not journalled and a source
  that is away keeps it.
- **Search in Folder and Search in Source follow Show in Pane.** Each is Ctrl+F with the offer
  taken, for a place you are not standing in: it writes the place as the field's scope, replacing
  any scope it held and keeping its other terms, and leaves the caret in the field without running
  anything. A source that is away has none, as it has no Show in Explorer.
- **Remove Source goes through the question Settings already asks.** It opens Sources with that
  source's row asking, Cancel focused. Forgetting a source drops all that was added to its files;
  a menu row must not do that in one press when the section that owns it asks first.
- **A checked tile opens the set's menu, and right-clicking never changes the set.** It is counted
  at its head, since it is the one menu that acts on more than one file, and holds the verbs that
  mean something for a set: Favourite, Move to…, Copy, Copy as Path, Export…, and Delete with the
  count again; in the Trash, Restore and Restore to…. A tile with no check opens its own menu and the set stays
  checked, as a drag from it would, and that menu acts on that tile alone, so its Delete never
  reaches a tile out of sight.
- **Opening a menu changes nothing.** The pane keeps what it shows until a verb in the menu says
  otherwise, and Full Screen on a tile is that verb. While the pane is in full screen every file's
  menu, a filmstrip frame's included, leads with the way out.
- **A row's key comes from the code that answers the key.** `fileKey`, `escapeKey` and `pasteKey`
  ask the functions the key handlers act by, as the menu opens or the tooltip shows, so a key drawn
  is a key that would act there. A second list of when each key applies would drift, and a wrong
  Delete costs files. Tooltips ask the same way. The key is no part of the row's name, which stays
  its label; `aria-keyshortcuts` tells it to a screen reader.
- **The keyboard's menu hangs off the ring.** The menu key and Shift+F10 reach the page as a
  context menu event with no button, placed at the element's centre, so the element is the anchor
  instead: left edges met, the ring's 3px and its 3px gap, then a tile-gap. A source's heading runs
  to the window's edge, which every menu keeps clear of, so its menu stands at that inset instead,
  as far under it as under any row though the heading's own ring is inside it. It flips above when
  the room below is shorter than the menu and slides along the window's edge rather than shrinking.
  Escape closes it and puts the focus back; a verb that takes the focus, as Rename does, keeps it.
- **The grid's ground opens its place's menu, under the place's name**, since it is not on the
  place's row: a folder's or a source's grid has the rows its row has, the Sorting Box's has Paste
  while the clipboard holds files, then Add Sorting Source… and Refresh, and a search and the Trash
  open nothing. A sorting source's folder, on its ground and on its favourite row, has Paste alone,
  plus its favourite verb, as its band does. A tile keeps its own. What a verb there opens, the
  picker or the Sorting Box's pick, opens where the menu did; Export…'s sheet hangs under the
  place's header, and Rename opens the place's own row in the tree, the folders above it opening
  first. A click on the ground keeps the focus there for the menu key, and a grid with no tile is a
  tab stop of its own, so the keyboard reaches the menu too.
- **A source is renamed on its own row**, with the same keys as its name field in Settings:
  sending someone to Settings to rename the row they are on would be the menu pointing at a place
  instead of doing the act. It edits the app's label for the source, never the folder.
- **A folder is renamed on its row too, and that one is on disk.** A name already there is said
  under the row, and Enter waits until it is edited; leaving the field then keeps the name it
  had, since what was typed cannot be used. The rename is an act like any other, with its line.
- **New Subfolder is a row before it is a folder.** It lands inside the folder, opened if it was
  shut, in its place in the order and already in the rename field, under the first of Windows' own
  names free there. Nothing is on disk until the name is given, by Enter or by leaving the field as
  a rename is; Escape or an empty name leaves nothing. A source's row has it too, since that row is
  the only one that stands for a source's top level.
- **Move to… for a folder is the files' picker**, with the same tree and the same Recent. A folder
  cannot go inside itself, so its own branch cannot be picked rather than being refused after the
  pick. A name already where it was going is the move's banner, the folder its one row. Where the
  folder it should go in is not there yet, the picker makes it
  (DECISIONS.md "A new folder while moving").
- **Delete asks only when there is something to decide.** An empty folder goes at once. One with
  files asks where they go, in the banner's shape above the grid rather than in a dialog, with no
  answer pressed for you: each sorting source is its own answer, so the pick and the act are one
  press, then Delete Files Too, and × answers none. With no sorting source the Trash is the only
  answer, and nothing stands in for the missing ones.
- **The answers hold one line or all fold into one.** Two of six on the line and four behind a
  button would say the set is smaller than it is, so every sorting source is named, or none is and
  Move Files to… names them in its menu; a fold that still does not fit stacks. The test is the
  band's own line, never the window's width, so interface size and grid width fold it alike.
- **A box keeps the answer as the default**, "Move Without Asking Next Time", written into
  Settings › Sources, where it is changed or given up; with a default, the question is not asked.
  It is the only setting written by answering a question elsewhere, which is why the box says so.
- **A folder that stayed is the move's banner.** What went before the refusal stays gone and is
  one batch, undone from the foot's line; the banner holds what kept the folder, grouped by where
  each is, and Retry tries the rest again.
- **A folder's delete that stops part-way has the foot's line and no banner**, on the queue or
  inside the command: the folder open in another app once its files have gone, or an index that
  cannot be read before they all have. The line counts what went, with its Undo, and says why the
  folder stays: "Moved Trips’ 5 files to the Recycle Bin. Trips stays. It is open in another app." A
  banner lists what stayed, and here that can be the folder alone, still in the tree, where Delete
  tries again and asks only while it holds a file. A file refused before the stop is counted among
  those that did not go, never listed. A Retry that stops so puts its banner away, its counts no
  longer true. A delete that stops before anything went is an error, "Could not delete Trips.", and
  inside the command a Retry's banner stays to try again; on the queue it went as the job started.
  - **Inside the command each file is counted as it goes**, so an index that cannot be read
    afterwards to name what went still gives the line its count and its Undo.
  - **The subfolders the delete removed are made again, empty**, when the folder will not go after
    them: Undo puts files back in them. Only those are, whether or not the index had read them, so
    one already removed in Explorer stays removed.
- **Delete on a folder puts away the banner that is up**, whatever it is about and whether or not the
  delete asks a question: it can be about that folder, a file in it or a folder inside it, and would
  still say so once they had gone. One shown later, while the folder is read, the question is up or
  the delete runs, such as that of a move between drives that ends, stays with its list and its
  Retry. **A Retry puts away
  only its own banner**, and only once its question is answered or its delete has gone through,
  stopped part-way or been queued.
- **A folder's delete takes only the files it was asked about.** An answer covers the files its
  question counted, and Retry those the delete before left, since a question or a banner can stand
  for hours. A folder holding any other file by then has nothing deleted, and its question is asked
  again with its count and the warning of a drive with no Recycle Bin as they stand then: one added
  or moved in, one put back from the Trash, one edited or replaced, or one the delete itself refused
  as changed or on another drive. Every answer is checked so, and nothing goes on without one. A
  folder holding only the files asked about, or fewer, goes without another question.
  - **Each file is known by the marks that tell it from another after a restart**, its uuid, size and
    time in whole seconds and the directory it is in (DECISIONS.md "Background work"), read from the
    disk. By the index's size and time, a file edited and not read again since would be asked about
    without end. Where the drive does not say when a directory was made, it goes by its index alone
    here, which still tells a copy with an index of its own.
  - **The list carries the drives too**, the folder's own and that of each folder below it. The
    marks cannot stand for them: a directory that is a link has none, which says nothing of its
    drive, and a folder can hold every file in a subfolder on another. Retry goes by the drives the
    delete before went by.
  - **A file out of reach when it was asked about has no marks**, so whatever is there later is asked
    about: a copy of the folder put at the drive's letter meanwhile looks the same as the drive come
    back, and one more question once a drive has been away costs less than deleting the copy.
  - **Inside the command they are compared in the delete's own turn of the disk**, so nothing arrives
    between the look and the delete. On the queue they are compared as the job is queued, with the
    list it goes by: a file added later stays, but one put in a listed file's place on the same drive
    before the job's turn goes as asked, as with any queued delete in one session (DECISIONS.md
    "Background work"). A drive away then is known by the serial the list came with, so that drive's
    files go once it is back and another's stay. With no file marked, the drive having been away as
    the question was asked too, whatever is there at the job's turn stays, as changed since.
  - **A file the index has not read yet** is neither counted nor deleted, and keeps the folder.
  - **The question's count, warning and list are one reading of the folder**, `folder_to_delete`, so
    they always agree. The list goes to the window and back with the answer, as Retry's does, rather
    than staying in Rust under a token: one way for both, and nothing to expire or to lose. For
    40,000 files it is some 5 MB of JSON.
  - **The first question reads each folder's listing, and every later look opens each file.** For
    40,000 files the first takes some 0.4 s in a debug build, 0.8 s with no Recycle Bin, and opening
    them some 2 s. A listing can miss an edit: NTFS leaves it as it was when a file is edited through
    another hard link, until the file is opened by this name. So the answer opens each file, and an
    edit the listing missed brings one more question, never a delete. That question opens them too:
    by a listing it could miss the next such edit, and its answer would ask yet again.
  - **An empty folder goes with its empty list**, so one that has gained a file by its delete is asked
    about. One empty again by then is tried once more with no list, which Rust refuses for a folder
    holding files, and never a third time.
  - **With a default sorting source there is no question and no list**: whatever the folder holds by
    its delete moves there.
  - **The folder is called by its name as it is answered or tried again**, since another can have been
    given the old one. A folder gone by then, or whose id is another's, told by when its row was
    made, is asked nothing about, and is said to be no longer in the index.
  - **× deletes nothing** and leaves a Retry's banner as it was, under the question until then.
  - **One thing at a time is done to a folder.** Delete on a folder whose question is up, or is being
    read, does nothing, nor does Delete or Retry while an answer or a Retry is being carried out, until
    its delete has ended or been queued. Two reads would ask twice, the second changing the count of
    the question under a click, or saying the folder just deleted is no longer in the index.
- **A question never takes another's place**, whose answer a click could be on its way to. One that
  comes up late, its folder a large one or its answer short of a file, waits until the one that is up
  is answered or put away. Delete on another folder, or Retry, puts that one away as it is pressed;
  whether Retry will need to ask is known only later, when taking the place would be under a click.
  The second click of a double click answers nothing either: it would land on the question asked
  again.
- **Refresh walks one folder's subtree**, as the launch walk walks a source, judging nothing
  outside it. The Sorting Box's walks each of its sources that can be read, one after another, and is
  not there when none can. **Only one walk runs at a time:** each retires what it did not see, so a
  folder walk beside the whole walk would have the whole walk retire what the folder walk had just
  found.

## A new folder while moving

**The folder and what goes in it are one act**, made by one command in one batch, since that is how it
was asked for. Two acts would leave a first Ctrl+Z that empties a folder nobody asked to keep. The batch
is a folder's row and then the moves' or the restores' own (SCHEMA.md "The undo journal"), so undo and
redo need nothing of their own to carry it out: an undo sends the files back and then takes the folder,
and a redo makes the folder first.

- **The name is checked again on the disk**, by making the directory, which Windows refuses where
  anything has the name. The checks as it is typed only save the wait. A folder already there is never
  taken over, since what is in it is not this act's to undo. A name Windows would keep or cut is refused
  with why rather than changed, but for a full stop or a space at its end, which Explorer drops without a
  word too. The old limit of 260 characters on a whole path does not hold here; a name's own of 255 does.
- **A folder is there before the files are**, its row and the job for files from another drive written
  together. A crash before that leaves at most an empty directory, which the next walk indexes; one after
  it leaves a batch that says what is true, a folder alone or with the files that went, and the job goes
  on with the rest. A folder, or files from the Trash, coming from another drive are copied inside the
  command, with no job to clear the hidden part a crash leaves, which would keep the folder from ever
  going: the folder's row names what it was made to take, so its undo clears that part first.
- **A folder nothing followed is taken away again**, and its row in the journal with it, so the act did
  nothing and drops no redo. Retry in the banner makes it again. It is only ever removed while it is
  empty, by the call that refuses any other: something put in it meanwhile keeps it, as an act of its
  own. So a move or a redo that is cancelled, as it waits or as it runs, clears the part a crash left
  before it takes the folder.
- **An undo keeps a folder something else is in**, and says so on the line rather than in a banner, since
  everything the act moved is back and there is nothing to try again. A redo then puts the files in the
  same folder. A redo that finds the name taken moves nothing, and says only that.
- **A folder never goes into a new one inside itself.** The picker makes none there, and the command
  refuses it before anything is made.
- **A destination key is not part of the act.** Giving one is a setting, as "Destination keys" says, so
  the line and the Undo are the folder's alone. That undo retires the folder rather than forgetting it,
  so the key stays and says it is gone, as a deleted folder's does, and a redo gives it back its folder.

**The keyboard names the parent, and the pointer points at it.** A click on a row moves there, so the
pointer has a button on the row. The keyboard has the row over the list, for whichever folder is lit, and
so the arrows stop on rows that cannot be picked, the folder the files are in among them: it is the
likeliest one to want a new folder inside. A source that is away is listed for the same reason, named and
quiet, where the picker once left it out. A filter that finds nothing lights none, so the parent is the
folder lit before the typing, or one the arrows chose since. A match lit on the way was the filter's
choice: a name that starts as another folder's does would be made inside that one.

**Nothing is made until Enter.** Leaving navigation's new folder makes it, since a row there is only a
folder; here it would move files, so a click on the filter drops the name, and one on another folder
moves the files there as ever. An Enter still held from starting the name does not count as one, nor
does one held from what opened the picker, which would pick its first row unread.

**One name waits for one answer.** While the folder is made the picker keeps still but for closing, as
anything else asked of it would send the same files twice, or drop the row the answer is said on. Closed,
or its row gone with a source that went offline, a refusal is said at the foot instead.

**The folders are read again while a name is typed**, as navigation is, since the line under it says
things of the folders around it: which it would clash with, and where it goes. While none is, they stay
as they were when it opened, so a row does not move from under a click.

**The heading stays only where there is room for it.** In the smallest window with its text at 200% a
source's heading would cover the row under it, so there it scrolls with its folders, decided by the
window's height in `app.css` and by nothing measured.

## Destination keys

**The ten digits move files to the folders used most**, as PRODUCT.md keeps them, with no bar of
keys over the grid: the keys need no furniture of their own. Ten is more folders than anyone keeps
in their head. **A key names a folder, not a path**, so a rename or a move keeps it, and a folder
that goes keeps its key, marked gone, because the delete that took it can be undone. Binding is a
setting, not an act on disk: it is not journalled and Ctrl+Z does not unbind. A key bound again
moves without a question, and a folder holds one key at most. Keys are set, seen and removed in
Settings alone: a folder's row is its name, and a setting most folders never have was a row in every
folder's menu.

**A press is Move to… that folder**, for what is checked, or for the file in the pane when nothing
is: the same act, the same line after it and the same banner, since the key is how it was asked
for and not a different act. When the pane's file goes, the pane moves on to the tile that took
its place, as after any move (DECISIONS.md "The pane"), so sorting a place is a press per
picture. Files already in the folder are passed over without a word and only what moved is
counted; when nothing would move, the foot says "Already in Lisbon." in the refusal band. A free key is silent, like any key the app
does not use, but a key whose folder has gone did mean something, so its press says which key and
where the folder was. A key does nothing in a field, over a menu, a question or Settings, or in
the Trash, whose only way out is Restore. The top row and the number pad are the same keys.

## One press, one act

**A press that deletes or moves files acts once.** The pane moves on only once a send lands, so
until then a second Delete, a second click on the bar's Delete or a second digit finds the same
file. Sent again with nothing to pass it over, it would be refused as no longer live, and the banner
would say it was not deleted, with Retry, though it was. So while a delete or a move is still
sending a file, another asked for it sends nothing, whichever key, bar or menu asked. That holds for
an outright delete on a drive with no Recycle Bin once its question is answered, and for a delete on
the queue or a move between drives until it has left the queue; otherwise a second job would send
the same files, with its own line and Cancel. It has left once its end is heard, cancelled or
stopped too, or once the queue's report no longer lists it after listing it, which also covers a job
that failed or panicked and said nothing. A job already gone when its start is answered lets its
files go at once, and one whose check then fails lets them go on the next report that does not list
it, rather than holding them until the window reloads. A report heard while that check is still in
flight does not count, and an idle queue sends no report until something next changes, so such a
hold can last until then. A job id, which the queue reuses, is remembered only while its job holds
files. A worker claims a job a moment before its line starts, so the queue lists a move or a delete
it has claimed at none settled until its line does. Once its line has ended, the queue leaves its id
out while the row still runs, which it does a moment longer, and lists the id again only on a row
waiting its turn: a new job given that id, or the same job tried again. So no report leaves out a
job still running, or brings back one that has ended at none settled, but for that retry: its line
ends before its row goes back to waiting, so a report in that moment lets its files go, and the next
lists it as waiting; the cost is a second job, which the pass-over below keeps quiet. A row the
worker could not take out of running is logged with its id and stays left out until the next launch
puts it back to waiting. A held Delete or digit acts on its first press alone, or Windows' repeat
would go on to the file that took the pane's place. Behind that, a file already in the Trash when a
delete reaches it is passed over, neither sent nor refused, since the act that sent it already said
so, with its Undo.

**Retry in the banner is sent once**, whichever act it tries again and however often it is pressed: a
second send would find the first one's work done and say it could not be. The banner is what holds it,
so no act has to. Once sent, or on the queue, its banner goes, since whatever still stays gets a banner
of its own; one that could not be sent keeps its banner, to be pressed again. A copy's Retry can be sent
in part, and its banner then keeps the part that was not ("Bringing files in").

## Search

**The query's text is the whole state of a search.** Every control that offers a term writes it into
the text rather than setting a filter the text does not show, so a search reads the same wherever it
runs and can always be typed by hand. The language is set out in SCHEMA.md "Query language", and
keeps to these:

- **A path starts at a source.** Its first title is a source's, never any top-level folder's, so
  `path:Pictures/Trips` names one place even with several sources, and two sources sharing a
  title both answer.
- **The Sorting Box is `is:sorting`**, its own word, and means a file in a sorting source rather
  than a file with no folder, which cannot exist here.
- **The index holds the name on disk.** A file keeps its own name, so the name you see is one you
  can find.
- **Terms whose tables do not exist yet are not read**: `source:`, `uploader:`, `is:duplicate`,
  `is:compressed` and `is:pending` arrive with downloads, duplicates and compression. Until then
  `source:x` reads as a label, as any unreserved key does.
- **A fault says where it is.** An unclosed `(` or `"` is reported with the character it starts at,
  so the field can name it and keep what read before it.

**A bare word is a union, not a fallback.** It matches a tag's or a label's value, a folder's title
and a word of the name all at once. Trying them in order would make tagging one file `beach` stop
`beach` from finding `bob_at_beach.jpg` anywhere, silently; a union is never quietly wrong, and a
result says how it matched. **A word finds what begins with it**: matched whole, `root` would
find neither the folder `root1` nor a file `root_canal.jpg`, and a search that finds nothing for
the first half of a name reads as broken. The middle of a word still finds nothing, which keeps
short words from matching everything. **A folder matches what it carries itself**, never what its
ancestors or its files do, so a word finds a folder exactly when it finds that folder's own files
through the folder's tags. **A path only limits folders**: the folder a search is scoped to is
where you are, not a result.

**The field shows what it understood.** Folders, places, tags and labels become chips once a space
closes them, and words stay the words typed, so the field is the parse and not a guess at it.
**Ctrl+F** puts the caret there, as in Explorer and every browser; digits are destination keys. **A
search starts everywhere, and where you stand is offered, never written**: a search is for finding
something whose place is not known, and writing the folder as the first term would hide what the
wide search finds. The place sits dashed at the field's end, one click away, and one Tab once
something is typed: **an empty field passes Tab on**, so tabbing through the bar moves the focus and
writes nothing, and the offer shows its Tab key only while Tab would take it. Taken, a folder writes
`path:`, the Sorting Box `is:sorting` and the Trash `is:trashed`, a chip like any other, so the same
text still means the same thing wherever it runs and Search Everywhere is only that term removed.
Tab takes the offer only with no row of the list chosen; with one, it picks the row. **Typing moves
nothing; Enter runs the query**, because a grid that reflows under every letter is a grid nobody can
look at. A query that does not read runs nothing: the field names the character and the results stay
as they were. **Escape takes back one thing at a time**: the list, then what did not read, then what
was typed, which leaves the field holding the query the grid shows, or nothing in a place, and gives
the focus back to wherever it was before the field took it.

**The list under the field offers terms for the word the text ends on**, by prefix: the words as
typed, then folders, tags and labels, eight rows at most:

- **Each kind takes a row in turn** until the eight are gone, so forty folders called `Day 1` to
  `Day 40` never push every tag and label off the list.
- **Folders come nearest the scope first**, and only from below it; tags and labels ignore the
  scope, since they cut across folders. Under `is:trashed` no folder is offered: nothing in the
  Trash is in one.
- **A folder's title is not offered as a tag.** Every folder carries its title as a tag, so each
  would show twice; its row as a folder already stands for it. A tag someone added is offered once
  something still carries it, most carried first.
- **A typed key narrows the list**: `path:` to folders, `tag:` to tags, a label's key to that key's
  values. `is:` and the keys that compare offer nothing.
- **A folder picked replaces the scope**, since a query holds one place; any other pick replaces
  the word. A `-` typed before the word stays on the term.
- **Folder titles match without case in ASCII only**, which is SQLite's `LIKE`; tags and labels are
  stored folded, so they match in any script.

**A tag or a label in the pane's details is a search**, so the visible control PRODUCT.md asks for
sits where the term already is, and the syntax stays the fallback. **A click replaces the whole
query**: it is a new question about the whole library, and a new search starts everywhere, so a
taken scope goes with the rest and the field offers it again. **Ctrl+Click adds the term** and
keeps everything the query holds, scope included, as Ctrl+Click adds a tile to a set; it never
writes a scope, and a term the query already holds is not added twice.

**A search is a place**, so the grid, the pane and the selection work in it as anywhere. Its header
names it by its terms and its back arrow, or Escape once nothing else is open, returns to where the
search began; no row in navigation is lit, because none is this place. Folders come first, each
saying what it matched. **A matched folder has two targets**: the card is the folder, so
a click goes into it and leaves the search, as a row in navigation does; its glass is the search, so
a click asks the same question inside that folder, which takes the scope's place while the other
terms stay. Each file says where it lives, and a trashed one where it came from, keeping the Trash's
verbs.

**A search describes all its folders at once.** Each folder's path, counts, cover and what it
matched come from one statement per kind for the whole result, and every list of ids is bound as
one JSON array read through `json_each`, never one `?` per id, since SQLite refuses more than
32,766 `?`s in one statement.

**Results come trashed first, then in the order chosen for searches**, as "Sorting a place" says. A
trashed file is found only when the query names the Trash, and the offer in the Trash writes
`is:trashed`, so the two meet only when someone types both.

## Undo

**Every change the app makes on disk is journalled and can be undone, across a restart.** Two acts
delete for good, and both ask first: Empty Trash…, and Delete on a drive with no bin
(DECISIONS.md "The Trash is the Recycle Bin").

- **The line has no timer.** An act ends with one line at the foot of navigation, in the slot the
  refusal band uses, and it stays until dismissed or replaced by the next news: a line gone
  before it is read is no way back at all. Ctrl+Z keeps working after it has gone, and after a
  restart, because the journal does.
- **Ctrl+Z belongs to a field while one has the focus**, and does nothing while Settings is open:
  the dialog holds the keyboard, and an undo behind it would change what the person cannot see.
  The one exception is the Tags section while its own line stands, since what that undo changes
  is the list in view (DECISIONS.md "The tags screen").
- **An undo that came back in part answers with the banner, not the line.** What stayed is
  something only the person can settle, so it sits over the grid, open, with Retry.
- **A row still in the Trash is never shown in Explorer**, which would show the name the Trash
  keeps it under. After an undo its button is Show in Trash, which goes there with the file in
  the pane; after a refused Restore it is Restore to…, since the answer is a place to choose.

- **What an undo took back can be redone, until the next act.** Ctrl+Y and Ctrl+Shift+Z, and Redo on
  the line after an undo, carry it out again, as Explorer and Lightroom do. The rows an undo took back
  stay in the journal, marked undone, rather than going, so whatever forgets or drops a file from the
  journal reaches them too and a redo answers per file as an undo does: what cannot go again stays in
  the banner with Retry, saying why. Each undo marks its rows one higher than the last, so redo walks
  back through the undos the last first, and each row redone is journalled again as the newest, so
  Ctrl+Z takes it back once more. A new act drops the redo as it writes its first row, since what it
  would put back no longer follows from what is there; so does a file deleted for good, by Empty Trash…
  or on a drive with no bin, and a restore of the index. The line after an undo loses its Redo once the
  redo is dropped, checked as a copy, move or delete going on reports, since those journal as they go.
  A tags screen act does not wait for the disk, so a redo checks each row is still undone before
  carrying it out, and stops at the first that is not. The row already past its check when the new act
  came is carried out and journalled, as is everything before it; nothing after it is. The line then
  counts what went against what the redo held and says a newer act stopped it; when rows also stayed,
  the banner says so after its count, without Retry, since the newer act dropped what was left of the
  redo. **A redo never deletes for good:** a file whose drive has lost its bin since stays, as an
  undo's does, and nothing that cannot be undone is ever offered as a redo, since it was never
  journalled. A folder an undo took away is only retired, so the redo makes it again under its own id,
  with its key and its tags; a tags screen act is carried out again by the words its line names, since
  its undo can give terms back under other ids.
- **The disk changes first, then the index and the journal together.** A disk that refuses leaves
  nothing claiming it succeeded, and a transaction that fails puts the disk back.
- **One act, one batch, one undo.** A batch comes back newest row first. Each row leaves the
  batch as it comes back and what failed stays, so trying again takes back only what stayed.
- **The order is settled as a batch is read, never by the rows' ids alone.** A redo writes each row
  it carries out anew, so one that stopped, at a file or folder open in another app or at Cancel,
  leaves the rest under older ids. Undone and redone again by those ids, a folder's delete would
  come before its files, be refused since it still held them, and take a Retry to finish; so would a
  file a copy brought in, tried before the folder made for it. So a redo carries out a folder's
  delete after every other row of its act, the deepest folder first, and what an act put in a folder it
  made after that folder (`journal::in_order`), and an undo goes the other way round. No
  other row waits for another of its act, so the rest go by age, as they were written.
  - **Not kept in the rows**: the newest act is found by its newest id, so a row redone needs a new
    one, and a place written beside it would leave an act already in a journal as it was.
  - **The order never deletes more.** The folder still goes only once no file is left in it, in the
    index or on the disk, but Windows' litter, so one the act did not take keeps the folder, and each
    folder around it.
- **An undo never destroys.** A folder the app made is taken back only while it is still empty,
  on disk as well as in the index: files the index has not read yet would go with it otherwise.
- **A folder that will not go is tried again for a quarter of a second.** Some programs put a
  file of their own beside one just written as it moves away and take it back a millisecond or
  two later: on the owner's machine, `A.JPG.tmp` beside `a.jpg`. An undo straight after a copy
  moves exactly such files out, and the folder they leave would otherwise stay, said to hold
  something it no longer does. Only the removal is tried again, which the disk refuses while
  anything is in the directory, so a file that stays still keeps its folder. A folder deleted
  and the originals a move between drives leaves behind go the same way, through
  `fs::take_away`; a delete also looks again, for as long, while it finds a file it does not
  show, and names the file that kept the folder when one stays. A directory around one where
  something stayed cannot empty, so it is tried once and not waited on.
- **One change to the disk at a time, and a walk's turn is one directory.** A walk that read a
  directory while a verb renamed it would find the old name gone and retire everything under it, so
  they take turns: a verb holds the turn for its whole change, a job on the queue one file at a time
  (DECISIONS.md "Background work"), an undo or a redo for its whole replay, an undo or a redo on the
  queue one row at a time, and the walk for one directory, or 256 of a directory's files, at a time.
  A rename, move or delete made while a 100,000-file source is first read waits for one directory,
  never the walk. **The turn goes in the order it was asked for**, a ticket each: a plain lock lets
  the thread that just let go take it straight back, so a walk letting go between directories would
  still keep a verb waiting for the whole source. Between two of its turns the walk follows what a
  verb changed, as "A walk only judges what it read" says. It writes nothing to the journal, so it
  never drops the redo, and never lands between the rows of one replay inside a command, whose turn
  it waits for like any verb; between two rows of an undo on the queue it finds each file back or
  where the act put it, as between two files of a move.
- **The journal is found by what it is about, never read whole.** Each row's files and folders are
  kept in `journal_subject` beside it, indexed, so letting go of a file emptied from the bin reads
  the few rows about it, not every row's JSON, which for 10,000 files emptied against a journal of
  200,000 rows would be 10,000 scans of all of it inside the disk's turn. Triggers add a row's
  subjects as it is written and take them as it goes, so no path that writes or drops a row can
  leave them behind. An update has no trigger: rewriting every subject of thousands of tag rows to
  take one file out of each cost more than the rest of letting go together, so the one rewrite that
  takes files out of rows deletes just their subjects. The look and Empty Trash… read each folder's
  directory and each bin's volume once, not per file, and Empty Trash… lets go of what it deleted
  200 files to a transaction, under the turn of the last of them. The bounds, each with its timing
  test against a journal of 200,000 rows: 10,000 files let go of the journal at once well inside a
  second; a look in the bin that finds 10,000 emptied inside five seconds; Empty Trash… of 10,000
  inside ten, one turn of the disk per file. The Trash's listing names the folder each file left,
  and whether a live one stands at its place, for all of them in three statements, never two queries
  a file: 10,000 trashed files from 1,000 folders inside a second.
- **Undo reaches back 1,000 acts.** Each launch deletes every act older than the newest 1,000,
  counted by each act's newest row, so the journal and `journal_subject` stop growing with every act
  ever made; Ctrl+Z walks the acts in that same order, so it simply finds nothing further back, as
  it finds nothing past a restore's floor. A count rather than an age, since an age bounds nothing
  for someone who makes thousands of acts a week; and a thousand is deeper than anyone walks back
  with Ctrl+Z. An act goes whole or not at all, never a part of one; and the newest act always
  stays, so a row written after a restore is never numbered under its floor. Three kinds of act stay
  whatever their age: one the redo holds any of, one a job on the queue still names, since a copy,
  move or delete going on writes under its batch, and one a send to the Recycle Bin the app was
  stopped during will settle into. Pruning deletes rows of the journal and nothing else: a file in
  the Trash is restored from its own row and the bin, never from the act that sent it there, so
  every trashed file stays restorable however old its act.
- **A move between drives is a copy, checked, and only then the original's removal.** A rename
  cannot cross from one drive to another. A copy cut short is removed and the original stays
  whole; an original that will not go once its copy is whole is left for the next walk, so the
  index follows the copy and no file loses its identity. Both removals take only what the copy
  read and wrote, each directory only once empty: a file someone put in either meanwhile stays.
- **A move of files between drives is a job**, as a copy in is, since a card's worth of files copied
  inside the command would hold the window and every other verb with no progress and no Cancel. The
  command decides by the drive or share each path names: files moving on one drive are renamed at
  once, and a selection with any file going to another drive goes on the queue whole, one batch and
  one undo. A drive mounted in a folder is judged the drive around it, so its move copies inside the
  command. The move has a line at the foot as a copy has, "Moving to Lisbon…", whose dismiss is
  Cancel Move, and ends with the Line and Undo for what went and the banner for what stayed.
  - **Files go one to a turn**, each moved whole or left where it was, so Cancel finishes the file
    in hand and starts no other, and a walk or another verb waits for one file, never the selection.
    A folder the move is going into that goes meanwhile stops it, and the foot says why. A move on
    one drive, inside the command, keeps one turn for the whole selection: it is quick, and a walk
    between its files would read it half done.
  - **A folder still moves inside the command**, between drives too, in one turn for its whole tree,
    each copy flushed before any original goes. On the queue, a folder whose originals were still
    being taken away when the app closed would come back as two folders, or as a hidden one the
    index would lose when the resumed move could not run: its drive away, the move cancelled or held
    by a restore, the folder renamed first. A folder moved between drives is rarer than a card's
    files, and the window waiting for it costs less than either.
  - **Copies arrive under a hidden part name and are named only once whole**, as a paste's do:
    `.Lisbon.filmstrip-part` beside the place, copied, checked and flushed, then renamed onto
    the name, refused if anything took it meanwhile. The app's closing stops the file in hand,
    `CopyFileExW` cancelled from its progress routine, rather than waiting out a film the
    shutdown's grace cannot cover; that file's part is taken away, so nothing is ever left at the
    real name half written for the resumed move to be refused by. A folder's copy inside the
    command arrives the same way, its whole tree under one part. A part a crash left is cleared
    before the move copies that file again, or as the move is cancelled before it gets there,
    waiting or running: what the copy would have written there, and only that, read from the part
    itself and never through a link in it, so nothing outside the part can go.
  - **A move the app's closing stops goes on at the next launch** under the same batch, passing
    over what already went. Until it ends its batch is no act: Ctrl+Z passes over it and its Undo
    is refused, as a copy's is ("Bringing files in"). Restoring the index cancels it first, as
    it does a copy.
- **Each copy is flushed to its drive before any original goes.** `CopyFileW` returns once
  Windows holds the bytes, not once the drive does, so a USB drive pulled or power lost seconds
  after a move would otherwise leave copies short or empty and the originals gone. So each file is
  written through with `fs::flush`, `sync_all`, as it is checked, and the removals start only once
  every copy is. A read-only copy cannot be opened to flush, so it gives up the attribute for the
  flush and takes it back after: a crash between the two costs the attribute, never the bytes.
- **No move, rename or restore ever replaces what is there.** Checking a name and then moving
  onto it leaves a moment in which another program can take it, and `std::fs::rename` and
  `std::fs::copy` replace a file on Windows. So every move, rename, trash, restore and undo of
  one goes through `fs::relocate`, which renames with `fs::noclobber::rename` and copies between
  drives with `fs::noclobber::copy`, `CopyFileW` told to fail on an existing target; an undone
  folder delete makes its directory with `fs::noclobber::make_dir`, and never its parent's: a
  parent removed in Explorer stays removed, and the undo stays, saying it is gone. Each refuses
  a name taken in the same call that would write, and the refusal is reported as the name taken,
  as a check ahead of it would have been. No check is made ahead of it: it would only repeat the
  refusal.
- **A file keeps its own name wherever it moves.** A clashing name is never suffixed ("IMG_0031
  (2).jpg"); Filmstrip refuses that one file and says where the name is taken, and the rest of the
  selection still moves. The picker reports a clash and never resolves it for you.
- **An act is described from its own journal rows**: what kind of act, the names and places it
  touched, and how many files and folders it carried. A verb returns that description with its
  batch, and an undo reads it before anything comes back, so the line after yesterday's act,
  undone today, names it as well as the line after an act just made.
- **What stayed says where it is and why.** A verb or an undo that could not move something
  reports it as a row: the file or folder, the place it is still in, and a typed reason (the
  name is taken there, its folder is gone, another app has it open). The interface words each
  reason itself; the sentence Rust gives it is for logs.
- **A name held only by a file a walk found gone is freed** for the file arriving at it.
- **Restore is an act of its own, not an undo.** It takes a file out of the trash into the folder
  it left, or into one the person picks, under its own name; a name taken there is refused, never
  changed. A folder that has gone is found again by its place, title by title from its source, so
  making it again under the same name is how a refused restore resolves in place. Undoing a
  restore sends the file back as it was: from the folder it had left, at the moment it first went.
- **A trashed item gives up its name; a retired one keeps it.** `trashed_at` tells them apart. A
  file vanishing and coming back is the same file, so it keeps its tags. A file sent to the trash
  and then replaced under the same name is a different file: the newcomer is a new item, and the
  trashed one waits in the Recycle Bin, untouched, until it is taken back.
- **The Trash is the Windows Recycle Bin**, on each file's own drive, as PRODUCT.md "Trash" has
  it and DECISIONS.md "The Trash is the Recycle Bin" says why. A file already gone from where the
  index has it is refused rather than trashed; the next walk retires it.
- **Deleting a folder moves or trashes what it holds first**, under the batch the folder's own
  deletion joins, so one undo takes back all of it. Moved to a sorting source, its files and its
  subfolders arrive at that source's top level as they were. The folder itself goes only once
  nothing is left in its directory but Windows' own litter (`desktop.ini`, `Thumbs.db`), which
  goes with it; any other file the app does not show keeps it in place and is named.
- **A source's own folder is not renamed on disk.** Its name in the app is the source's label, and
  its directory is the source's root; renaming that is removing one source and adding another.
- **Tagging a set is journalled too**, though it never touches the disk. A tag added to the
  checked files, or one of their own taken off them, is one transaction that writes one row for
  the whole set, so five thousand checked cost what five do, and the act ends with the Line and
  Undo as a move does. The row names exactly the files it changed, and for a removal when each had
  the tag, because a × on "3,120 of 5,000" forgets which files those were: typing the tag again
  would give it to all 5,000, and only the journal can put it back on the 3,120, in its place
  among each file's own. Undo works while a drive is away, since tags live in the index. One
  file's tag in the pane is not journalled: Add Tag… and its × are each other's way back.
- **The tags screen's renames, merges and deletes are journalled too**, one row per act
  (`retag`), for the same reason: a merge of `dawn` into `golden hour` forgets which files held
  which, and only the journal can split them again. DECISIONS.md "The tags screen".
- **A file emptied from the Recycle Bin outside the app ends its way back.** A Ctrl+Z or Restore
  that reaches it lists it under Gone from the Recycle Bin, retires its row and drops the journal
  row that sent it there, so no later undo acts on it. DECISIONS.md "The Trash is the Recycle Bin".

## Bringing files in

**Files from Explorer come in by a copy, never a move.** A paste or a drop takes nothing from where
it was: the files are not the library's until they arrive, and the originals stay as Explorer left
them.

- **Under their own names, as a move is.** A file keeps its name, never given a fresh one, and a
  name already taken is refused and reported in the banner, never suffixed and never overwritten
  (DECISIONS.md "Undo").
- **A folder comes in whole, its tree kept**, never flattened into the one it lands in: every
  folder becomes a folder, at any depth. One whose name is taken stays out whole: merging it into
  the folder already there would scatter its files among another's.
- **What a walk never reads is never copied**: Windows' own litter and hidden entries. They would
  otherwise sit in the copied folders unseen, and keep an undo from taking those folders away.
- **The copy is a job**, so a camera card's thousand files never hold the window. Its line at the
  foot counts files, and its dismiss is Cancel, which finishes the file in hand and starts nothing
  more; what came in is one batch with its Undo, and what was never started is no failure.
- **No half file is ever left.** Each file is written under a hidden name beside where it goes,
  which a walk passes over, and given its own name only once it is whole, in the disk's turn. Its
  row and its journal row go in first, so a crash between the two leaves a row the next run knows
  is its own, never a file it would refuse as someone else's; a folder is made the same way. A
  copy the app's closing cuts short removes the file in hand and waits; at the next launch it goes
  on under the same batch, which is how it tells what it already brought in from a name someone
  else has taken, and it clears every hidden part left in the folders it went into. The part is
  flushed to its drive with `fs::flush` before it takes its name, so the index never trusts a file
  a drive pulled or a power cut left holding zeros ("Undo").
- **A run starts by taking back what its journal claims but the disk does not hold.** Each row of
  the batch whose file is not live or not under its name is dropped and the file retired, whatever
  a walk made of it meanwhile: the launch's walk runs before the copy goes on, and retires the row
  a crash left. Kept, that row would name a file that never came in and its Undo could never
  finish. The file is then copied again, or refused if its original has gone. A folder the batch
  made whose directory is there already is taken as its own only while it holds nothing or
  something the batch brought in; one holding only what someone else put there stays theirs, and
  the copy's folder stays out whole. Holding something the batch brought in is enough, since a
  copy the closing paused goes on in folders that already hold what it brought and may have been
  added to meanwhile; a folder made after a crash never holds the batch's own files.
- **Cancel on a copy still waiting after a restart ends it as a running one ends**: what the crash
  left is taken back, its parts cleared, and its Line says what came in, with its Undo.
- **The rename into place refuses a name taken.** `std::fs::rename` replaces a file on Windows, and
  the turn keeps out only the app's own writers, so the name is given by `MoveFileExW` without
  `MOVEFILE_REPLACE_EXISTING`, which fails in the same call that would move. Not a hard link and a
  removal, which FAT32 and exFAT cards cannot do. Its paths are given in their verbatim form, as
  `std::fs` gives its own, so a name past the old 260-character limit moves as any other. The form
  is built from the absolute path, not from `canonicalize`, which opens the folder and fails on
  drives that cannot say where a handle points, as some RAM disks and encrypted volumes. The
  rename lives in `fs/noclobber.rs`, and every other move in the app goes through it ("Undo").
- **Where the copy goes is read again for each file.** A long copy outlives the folder's name: the
  app can rename or move it meanwhile, so each file and folder finds its folder's directory from
  its id in the turn, and its part is opened there in the turn too.
- **A copy is not an act until it has ended.** Its journal rows go in as it runs, but Ctrl+Z passes
  over the batch of a copy still waiting or running and takes the act before it, and its Undo is
  refused until it ends: taking back half a copy while it goes on would leave neither.
- **Retry carries each file back to the folder it was going into**, so a file left out from deep
  in a copied tree goes back into that tree, not the folder the copy started at. A copy goes into
  one folder, so a Retry over several starts one copy for each, each its own batch with its own
  Line, and Ctrl+Z takes back the newest of them first. That is meant: each is a copy of its own,
  and folding them into one batch would make the retry an act unlike any the person started.
- **What one Retry leaves out is one banner**, though it can start several copies. A folder whose copy
  did not start keeps its rows there, with a Retry for them alone, since the foot's word of it goes under
  the next copy's Line. What the copies that did start leave out is added to it, and its sentence then
  names the rows alone, "The 2 files could not come into Trips", as no one copy's count is theirs. A copy
  that ends while the Retry still waits for an answer is told after it, so the order they come in changes
  nothing. A banner put away meanwhile comes back with what was not sent, which it had not said, but never
  over a newer act's, and one put away since stays away.
- **Undo sends what came in to the Trash**, never straight off the disk, and takes away the folders
  the copy made once they are empty. Those folders are retired rather than forgotten, since the
  Trash still names them as where their files came from. A file the copy brought in that is
  gone from the index and the disk since is passed over: there is nothing left to send, and
  failing on it would hold the copy's Undo, and every Undo before it, for good. One on a drive
  with no Recycle Bin stays where it is and lets the act go ("A drive with no Recycle Bin"), and
  so does a folder the copy made only while a file it brought in is still under it: one holding
  only the person's own files stays and keeps its row, as it would on a drive with a bin.
- **Refused whole, before anything is queued**: a folder carried into itself or below itself, a
  drive that is away, and files that are all already where they would go. A mix copies the rest,
  and the banner names the ones already there.
- **A drag from Explorer scrolls the tree near its edges**, at a move's speed and in a move's band.
  Explorer reports the pointer only as it moves, so the scrolling runs on a timer of its own and
  goes on while the pointer rests there.
- **The clipboard is read when it may have changed**: as the window takes the focus, as a right
  button goes down, and after the app's own Copy. A menu reads that reading, since a menu opens
  at once and cannot wait on the clipboard.

## Exporting a zip

**A branch or a set leaves the library as one zip, and the library is only read.** An export moves,
renames and tags nothing, so it is not in the journal, has no Undo, never waits for a walk and never
makes a move wait for it.

- **Windows' own save dialog comes first**, then one short sheet for the naming: a choice about
  names is only worth making once there is somewhere to write. The dialog opens in the last
  export's folder, or Documents, named after what is exported: the folder, or for a set the place
  it was checked in (Search Results for a search).
- **Keep Names or Folder and Date, and the tree either way.** A selection is never flattened: a
  branch is under its folder and a set under each file's path from its source, so two files of
  one name never meet. Folder and Date gives `Cairo - 2024-06-12-10-25-21` with the file's own
  extension: when it was taken, as the pane shows it (a camera's clock as written, a container's
  time in the local zone, DECISIONS.md "Capture dates"), or when it was modified with no date
  taken. A file at a source's top level is named for the source, and one at a sorting source's
  top level for the Sorting Box. A name given twice in one folder of the zip, whatever the case,
  takes (2), (3) in the order the library read the files, so the same files always get the same
  names; Keep Names goes through the same step, which only two sources of one title can reach.
- **Entries go in path order**, a folder's own files before its folders, names A to Z whatever the
  case, and each is dated as its file is.
- **Stored, never compressed.** Pictures and videos are compressed already, so deflating them
  spends minutes to save nothing; a zip past 4 GB is still one file (zip64).
- **A drive that is away is never waited for.** Its files are counted on the sheet before anything
  is written and listed after in the banner, with no Retry, since the zip is finished; a set
  wholly away is refused before the dialog. A file that cannot be read when its turn comes, gone,
  open in another app or denied, is listed the same way and the rest go in. A file moved in the
  app while the export runs is read from where it went: a move changes the disk and then the index
  in one turn, so an export that finds a file gone takes the turn once and asks again.
- **No half zip is ever left.** The zip is written under a hidden name beside its own and given
  that name only once whole, by `fs::noclobber::rename` (DECISIONS.md "Bringing files in"), so a
  name taken meanwhile is refused and what was written removed. Cancel stops at once, mid-file,
  and removes it too, as does a failure. The app closing gives the export up: it is not taken up
  again at the next launch, and the launch removes what a crash left of one.
- **The app never replaces a file**, and Windows' dialog asks before a name that exists is
  replaced and cannot be told not to (tauri-plugin-dialog 2.8.2). No keeps the dialog open for
  another name; a Yes comes back and is refused in the band, and the sheet never opens.

## Backing up the index

**The index is backed up beside it, in `data\backups`, and any backup can be restored from
Settings.** The index holds everything the disk does not: tags, labels, notes, statuses, covers,
favourites, keys and the undo journal.

- **SQLite's own online backup, never a copy of the file.** A backup is taken while the app runs
  and writes, so it is read in one step of the backup API, as of one moment, and whole even while
  a walk writes. Each is written under a hidden name beside its own and given it by
  `fs::noclobber::rename` only once whole, so a failed one leaves nothing half written. It keeps
  its own rollback journal, so it stands as one file.
- **One a day at launch, and by hand.** At launch, once the library has opened and off the
  window's thread, when the newest backup, however it was taken, is over a day old; Back Up Now
  takes one at once. The name records when and how: `index-<ms>-launch.db`, `-hand`, `-restore`.
  One refused at launch says so at the foot of navigation, and the app opens as ever.
- **The newest are kept, to a number Settings sets**: 3, 7, 14 or 30, seven until another is
  chosen. The number lives in `filmstrip.config.json`, not the index, which a restore replaces.
  Lowering it removes nothing until the next backup, which removes the oldest past it, so a slip
  of the dropdown is put back before it costs anything.
- **A restore checks the chosen backup whole first**, every page read, and refuses one that cannot
  be read, or that a later build wrote, before anything is written. Then the queue is held: each
  copy and export is stopped as its Cancel would, a walk stops before its next directory, and
  the restore waits for every job in flight. Then the index as it is is backed up, "before
  restore"; then the chosen one is copied aside, brought to this build's schema, settled, and
  copied over the live index by the backup API in one write, so one that fails part way leaves the
  index as it was. Only once that has
  succeeded do the oldest go, and never the one restored: had it been the
  oldest, it stays past the number until the next backup. Rotating, queueing the walk and letting
  the window load from every source the restored index has follow it, and none of them can fail a
  restore that has swapped.
- **What a restore leaves as it is now.** The index goes back; the disk does not. The Trash is kept
  as it is now: a file in it since the backup is in it again from the folder it left, found by its
  source's root and the titles below it, with the folders on the way made retired where the backup
  has none, with where the Recycle Bin keeps its file. One from a source added since, or from a
  place the backup cannot find, is forgotten as that source's other rows are, and its file stays in
  the Recycle Bin, as a removed source's do; the question names the sources and counts the files
  beforehand. Nothing is sent, so nothing can be refused. A row the backup has in the Trash whose
  file is no longer where the bin kept it is retired where it was, keeping its tags and uuid for
  the walk to find again, or dropped where a file there now has its name. The job queue starts
  empty but for the walk, which runs at once, so a copy or an export waiting in the backup never
  runs again and files moved or added since are found where they are. A source added since is
  forgotten, and its files on disk are left as they are.
- **Undo goes no further back than a restore.** The journal comes back as it was then, so restoring
  the "before restore" backup puts the index back whole, but what it holds describes a disk the
  walk has read again since. A restore records the newest journal row it kept in `setting`, and
  Ctrl+Z and Undo stop there.

## The Trash is the Recycle Bin

**Delete sends a file to the Windows Recycle Bin on its own drive, and the Trash lists what the
library sent there.** A trash folder of the app's own beside the executable would copy a file across
drives to keep it, refuse one too large for it, and keep limits beside the ones Windows already
keeps for each drive's bin; and expiry from it would still end in the Recycle Bin. This way there is
one place a deleted file waits, where Explorer can see it too.

- **Each trashed row records where the bin keeps its file.** The send already reads the file's
  names before and after the shell takes it (DECISIONS.md "Sending to the Recycle Bin"), and the
  name it gained under `$Recycle.Bin` is the shell's own name for it there, `$R…`; a file that can
  never have a second name has it from the shell instead. That name goes
  in `item.bin_path`, and the file's identity, its volume's serial and its index on it, in
  `item.bin_file`, so a file is known by what it is rather than by a name another file could
  take. No crate reads the bin: listing it through the shell's namespace means COM and every file
  in every drive's bin, where the send has already seen the one name it needs.
- **Restore, Restore to… and Ctrl+Z move the file back out**, from its name in the bin to its folder
  or the one picked, by the same no-clobber move the app's other moves use, under its own name; a
  taken name or a gone folder keeps it in the Trash. One already put back from Explorer goes on into
  the folder picked from its own, since that is where it was asked for and where the line says it is;
  it is a restore all the same, so its Undo sends it to the Trash. Once a file is out of the bin, the
  shell's record of it, `$I…` beside it, is removed too, so Explorer's bin stops listing a file it no
  longer holds, as the shell's own restore does. Only a record inside the bin whose file has gone is
  ever removed.
- **The Trash looks in the bin at launch and whenever it opens.** At launch the window asks once it
  has opened, never before it is built, since a look reads every trashed file on disk and a Trash of
  thousands would keep the window from appearing for seconds. The look reads without the disk's
  turn, and takes it only once it found something to change, looking at each of those files again
  under it before writing, so a Trash whose files are all still in the bin never holds up a verb.
  Each trashed file is looked for by its identity, at its name in the bin and then at its own path.
  Still in the bin, it stays. Back at its path, put back from Explorer, it is restored in the index,
  tags and all, as if Restore had done it; a row a walk made for it meanwhile, under the name it
  took back, is forgotten. In neither, it was emptied outside the app: its row retires where it was,
  keeping its name and tags, as a walk retires a file it finds gone, and the journal lets it go in
  the same transaction, as it lets go of a file Empty Trash… deleted
  (DECISIONS.md "Emptying the Trash"). The look has already said the file left the Trash, so Ctrl+Z
  passes over it to the act before; a folder deleted with its files goes from the journal with the
  last of them, and is never made again empty. A look that changed anything, either way, can take a
  whole act from the journal: a forgotten row leaves every tagging it was the last file of. So an
  act's line still at the foot then asks `can_undo` of its batch, and one the journal no longer
  holds loses its Undo, its sentence kept, since an Undo there could only say "Nothing to undo.";
  removing a source asks the same, and Empty Trash… already puts its own line in its place. A drive
  that is away is left until it is back, and so is one where another volume answers at its letter or
  folder, since its serial is not the one `bin_file` names: that volume's bin is not where the file
  went. A row with no record of where the bin keeps it is retired too: only a build older than that
  record made such rows, and no library predates it. On FAT, whose index changes as a file moves,
  one put back from Explorer is not known at its path and is taken for emptied:
  DECISIONS.md "Sending to the Recycle Bin".
- **A Restore or Ctrl+Z that reaches a file emptied from the bin says so**, before any look has
  found it: listed under Gone from the Recycle Bin, with no row button, its row retired. Retry
  stays only while a row still in the Trash could succeed.
- **A row forgotten rather than retired leaves the journal with it.** Retiring keeps a name
  another file holds by then, so that row is forgotten instead, and the journal forgets it in the
  same transaction (SCHEMA.md "The undo journal"): an undo of the act that sent it reports it by
  the name and folder kept on its rows, and never stops on it or reaches a file given its id
  since. The look in the bin lets go of its file's journal rows before forgetting it, so it leaves
  no mark. The mark keeps why the row went, since that is what the undo says: a file a Restore or
  Ctrl+Z found emptied from the bin is listed under Gone from the Recycle Bin; one whose name a
  file the app put there, or one put back from the bin in Explorer, took is No longer on disk, under Gone from its folder; a
  removed source's is "Phone was removed", under Gone from that source. A removed source's
  folder is reported the same way, and a file or folder still in the library whose row names a
  folder of the removed source says "Phone was removed" under Still in where it is now. None of
  them is tried again; only that last kind has a way to look, being still there.
- **Any folder a row names ties it to that folder's source.** A row naming a removed source's
  folder is let go even when the undo would not go through that folder, as a move whose origin
  was in it: only a marked row keeps the removed folder's title for its line, since the id may
  name another folder by then, and the file stays where the later act put it.
- **The bin refusing a file leaves it where it was.** The send never deletes outright, so a file
  too large for the bin, or on a drive whose bin is off, stays in its folder and the foot says so;
  the rest of a set are one batch with Undo. A drive with no Recycle Bin at all, which Windows
  would delete from outright, asks first (DECISIONS.md "A drive with no Recycle Bin").
- **A removed source's trashed files stay in the bin**, and so do those a restore of the index
  forgets. Their rows are forgotten; their files are already in the Recycle Bin, on the drive each
  came from, for Explorer to put back or empty. Nothing is sent, so nothing can be refused, and
  removing a source is the index forgetting rows again.
- **A drive's own Recycle Bin is never walked.** A source at a drive's root holds `$Recycle.Bin`,
  where Delete sends the library's files; walked, they would come back in as new files in a folder
  of that name.
- **`data\trash` is never touched.** A folder of that name from an earlier build is neither read,
  emptied nor deleted; the app makes none.
- **Two acts delete for good, and both ask first**, as PRD.md "What must always hold" has it.
  Empty Trash… deletes for good only what the library sent to the bin
  (DECISIONS.md "Emptying the Trash"), and Delete on a drive with no bin only the files it asked
  about (DECISIONS.md "A drive with no Recycle Bin").
- **Tests never reach the real bin.** Every send goes through `fs::recycle::Shell`, which in a
  test build hands the file to a stand-in of the test's own thread, recycling into a folder under
  `target`; the real `RecycleBin` refuses to run in one.

## Emptying the Trash

**Empty Trash… deletes for good the files the library sent to the Recycle Bin, and nothing else in
it.** It lives in Settings › Trash, one question away, since the Trash place keeps only the way
back; a single file is never purged from the app, as Explorer's bin can do that.

- **Only what the question counted.** Asking reads each trashed row and the name the bin keeps its
  file under, `bin_path`; the answer hands those pairs back. A row taken out of the Trash since, or
  sent there again under a new name, is passed over, so a file deleted while the question waits
  joins the Trash after it and stays.
- **Each file found again, by what it is.** Under the disk's turn, one file at a time, the row is
  looked for as the Trash looks (DECISIONS.md "The Trash is the Recycle Bin"): at `bin_path` with
  the identity `bin_file` names, then at its own path. A restore or an undo between two files takes
  its file out of reach.
- **Deleted through the handle that read it.** `fs::recycle::purge` refuses a name the bin does not
  hold, opens the `$R…` name without following a link and never a directory, reads the file's
  volume and index from that handle, and only while they are `bin_file`'s marks that same handle
  for deletion, read-only or not. Nothing can take the name between the reading and the deleting.
  Only that one name goes: a file with other names outside the bin, from a dedup tool or a
  link-based backup, keeps them. The `$I…` record beside it is then removed as a restore removes
  it, only inside the bin and only once `$R…` is gone.
- **One no longer there, or that would not go, is skipped and said.** Emptied outside the app, its
  row retires; put back from Explorer, it is restored in the index; either way it was no longer in
  the Recycle Bin. One open in another app, on a drive that is away, or whose name in the bin is
  no longer its own stays in the Trash under its row, whole, and Empty Trash… asks again for it.
- **One file that cannot be finished never stops the rest.** Anything that fails for one file, the
  disk or the index, keeps that file in the Trash with why, and the empty goes on to the next, so a
  failure at file 3,000 of 10,000 still empties the other 9,999 and counts them. The foot counts
  what went and what stayed, and the banner over the grid lists each that stayed, under Still in the
  Trash, with its reason and Show in Trash; there is no Retry, since Empty Trash… asks again for
  what is left.
- **The row retires and the journal lets it go.** A deleted file's row retires where it was, as
  the Trash retires one emptied outside the app, and every journal row about it alone goes in the
  same transaction, its id leaving every row about several (SCHEMA.md "The undo journal"). The
  rows of up to 200 deleted files go in one transaction, under the disk's turn, once the last of
  them is deleted, each only while it is still in the Trash under the name it was deleted from. Nothing
  of the act is journalled, so Ctrl+Z skips the emptied files and undoes the act before them; an
  earlier move or rename of a file now gone never sticks an undo. A folder deleted with its files
  goes from the journal with the last of them, so Ctrl+Z never makes it again empty; one deleted
  with no file in it keeps its undo. A row that fails to retire after its file went is retired by
  the next look in the bin, which lets its journal go the same way.
- **Nothing to cancel.** What has gone has gone, so the head counts as it goes with the walk's bar
  where the button was, and the foot says when it is done; leaving Settings loses nothing. It runs
  as a job, so the window and every other verb go on meanwhile, and its line at the foot counts it
  too, with no dismiss: DECISIONS.md "Background work".
- **Tests never reach the real bin.** In a test build `Shell::holds` is the stand-in's, so only a
  folder of the test's own can be emptied, and each test writes the files it deletes.

## Sending to the Recycle Bin

**`fs::recycle::send` hands a file to the shell's Recycle Bin and never lets it be destroyed**, and
is the only way a Delete puts a file there. A file on a drive with no Recycle Bin never goes through
it: Delete asks, then deletes it outright (DECISIONS.md "A drive with no Recycle Bin"). The Recycle
Bin cannot take every file: a drive with none, such as a removable one or a network share, the bin
turned off, or a file over its quota. There the shell deletes it outright, and asking it not to
means a dialog, which the app never shows on its behalf. Two guards keep the promise: the shell's
own word on each file before it deletes it, on every drive, and the file's names read from the disk,
wherever the drive has hard links.

- **`IFileOperation`, with a sink that stops any delete outright**, as Electron's send to the bin
  does. Before the shell deletes the file it calls the sink's `PreDeleteItem`, and sets
  `TSF_DELETE_RECYCLE_IF_POSSIBLE` only when the file is going to the bin; without it the sink
  answers `E_ABORT`, which Microsoft documents as cancelling that delete and the rest of the
  operation, and the file is refused where it was. The operation runs with `FOF_NO_UI` and
  `FOFX_RECYCLEONDELETE`, so the shell asks nothing, on a thread of its own in a single-threaded
  apartment, which the interface needs and the app's other threads are never asked to be.
  `PostDeleteItem` hands back the file's new name in the bin. What the sink answers is decided by
  `fs::recycle::Watch`, plain code the tests run; the COM around it only passes the shell's flags in
  and the answer out. `SHFileOperationW` has no way to refuse: with it the second name alone would
  keep the promise, and a drive without hard links could not delete at all. Why the bin refused a
  file is not told apart: too large, the bin off, or a delete outright are all the Recycle Bin
  refusing, and a send that fails on the disk is said in the log.
- **A second name first, then its names, then the shell, then its names again.** Before the
  shell is asked, the file is given a second name beside it by a hard link, and that file's names
  are read through `FindFirstFileNameW`. The bin moves a file within its own volume, so a file it
  took gains a name under that volume's `$Recycle.Bin`. Only with a name there that was not there
  before is the file counted as sent; its second name goes once the Trash has recorded it, so a
  stop between the two still finds it. Otherwise, and when its names cannot be read afterwards,
  the second name is given the file's own name back and the file is refused. Whatever the shell
  answers, the disk says which happened, so a refusal is never mistaken for a send, and a shell
  that deleted a file outright after the sink let it go leaves the second name as the file. The
  count of names, compared before and after, is not enough: something on the disk giving the file
  a name elsewhere while the shell deletes it outright leaves the count unchanged, with the file
  in neither the Trash nor the bin. A user's file can already have other names, from a dedup tool or
  a link-based backup, and keeps them into the Trash, since trashing within a volume is a rename;
  one can even be in the bin already, when the user recycled another of its names. Those never
  count as the send, being there before it.
- **A file whose names cannot be read is never sent.** A drive or filter that gives a second name
  but cannot list a file's names would leave the app unable to tell a send from a delete; read only
  after the shell, they would turn a file the bin took into a refusal, and every retry would leave
  one more copy in the bin. So the names are read before the shell is asked, and where they cannot
  be, the second name is removed and the file refused without asking. Names are read in verbatim
  form, as `std::fs` and `noclobber` pass theirs, since the second name is longer than the file's
  and can pass MAX_PATH where the file does not.
- **What a cut-short send left is settled at the next.** A crash between the steps leaves the
  second name. Beside the file it is removed. Alone, it is the file again, put back and sent once
  more, unless the launch finds the bin took it, as the next bullet says; at worst the bin then
  holds the same file twice. A second name that is not the same file is never removed.
- **A send the bin took before the app stopped is in the Trash at the next launch.** Before the
  shell is asked, the send's mark keeps the item's id and uuid, its act, the file's identity and
  every name it has; the second name stays until the row is recorded. At launch a mark whose row
  already names that file in the bin only lets the second name go. Otherwise a name the second name
  gained in the bin since is where the bin put it, and the row is recorded as the send would have:
  in the Trash with its tags, under its act, so one undo still brings it back. The look in the bin
  that follows finds it there, or retires it if the bin was emptied while the app was closed. The
  row must still be the file the mark names, live at that path and with its uuid: a source removed
  while its drive was away can free its items' ids for other files, even one at the same name once
  the source is added back, and such a mark only settles the second name as above, as does one with
  no such name in the bin. A name the file had in the bin before is never taken for the send's, and
  another file that took the file's name meanwhile does not stop it being recorded. Removing a
  source leaves its marks, since each still has a second name beside its file to settle once that
  folder is reached. A list of marks written before they kept the uuid does not parse and is dropped
  whole, its second names left where they are: no real library had been made by then, the ground on
  which older indexes are not migrated either (DECISIONS.md "A folder's details").
- **The send says where the bin put it**: the name the file gained under `$Recycle.Bin`, and its
  identity, read from the second name before the shell is asked, since the file keeps it in the
  bin, or for a file with no second name from its name in the bin afterwards.
  DECISIONS.md "The Trash is the Recycle Bin".
- **A file that can never have a second name is sent on the shell's word.** A fixed exFAT or FAT32
  drive has a bin but no hard links, which the disk is taken to say as `ERROR_INVALID_FUNCTION` or
  `ERROR_NOT_SUPPORTED`, and a file with all the names NTFS allows one is refused another with
  `ERROR_TOO_MANY_LINKS`. Such a file is handed to the shell with the sink alone, and only once the
  serial of its volume has been read: without it no name the shell gives can be told to be on that
  volume, so the file is refused without asking. Still at its path afterwards, or when the disk
  cannot say, it was refused. Gone, it counts as sent only under the name `PostDeleteItem` gave,
  inside the bin of its own volume and still a file with the size and last write it had; its
  identity is read there rather than before, since FAT gives a file a new index when it moves to
  another folder. Gone with no such name, it is said to be no longer on disk, and the log says the
  shell did not say where: the sink let it go only into the bin, so Explorer has it, but the Trash
  cannot list what it cannot find, and the next walk retires its row.
- **What a send without a second name cannot do**, written down rather than built:
  - A stop between the shell taking the file and its row being recorded leaves the file in the
    Recycle Bin and its row where it was. Its mark has no second name and no names to settle, so
    the launch only lets it go; finding the file would mean reading every `$I…` record in that
    drive's bin for its old path, which one an earlier file of the same name left matches too.
    Explorer still lists it, to put back or empty, and the next walk retires its row as a file it
    finds gone.
  - One put back from Explorer is not found at its own path by its identity on FAT, whose index
    changed with the move, so the look in the bin takes it for emptied and the journal lets it go.
    Its tags depend on which comes first, the look or a walk. When the look does, its row retires
    with its name and tags, and the walk that then finds the file brings that row back, tags and
    all. When a walk does, it gives the file a new row without them, and the look then forgets the
    old one, whose name is taken. A Restore from the app, while the file is in the bin, moves it
    back as on any drive.
  - A Restore whose record then fails moves the file back into the bin, which on FAT gives it a
    new index, so its row's `bin_file` no longer names it and the next look in the bin retires
    the row as emptied while Explorer still lists the file.
  - The one guard is the shell's word. A shell that deleted such a file outright without asking
    the sink first would leave nothing to put back, where the second name would have.
- **What the shell is never asked is refused with its own reason.** The shell is handed no path of
  MAX_PATH or longer, the limit `SHFileOperationW` has and the send keeps, so such a file is refused
  before its second name is made, as a path too long for the Recycle Bin, rather than handed over to
  fail as the bin's refusal. A file gone before its second name is made is no longer on disk. When
  the disk says the file itself is the cause, another app holding it or access denied, that reason
  is given. Only where the disk refuses the second name for a reason that says neither, or the names
  of one it made cannot be read, or the volume of a file that can have none, is the file refused
  naming its drive as Explorer names it, since then neither guard can be trusted to run: the send
  never falls back to the sink alone on an answer it cannot read.
- **The second name is made in the file's own folder.** Delete hands `send` a file where it is,
  so its second name is made there, hidden by its dot from the walk, and nothing else would ever
  find it. Its mark joins the list in `setting.recycling` before the send and leaves only once
  the send has been recorded and its second name let go. A send that fails partway keeps it; a
  later send of the same file settles what that one left before marking its own. At launch each
  one whose folder can be reached is settled as the cut-short bullets above say. One on a drive
  that is away waits for a launch that finds it. The rest of the library is never swept for
  second names.
- **Tests never reach the real bin.** The shell is behind the `Bin` trait, which also says
  whether a name is inside it and lets go of the record it keeps; the tests' stand-in recycles
  into a folder of its own, deletes outright, refuses, or names the wrong place, while the second
  name and the file's names are real. Before it acts it asks the app's own `Watch`, with the flags
  the shell gives a file it can recycle or one it cannot, so a file it says cannot be recycled is
  refused by the code the real sink runs. Its files start with one name and with several, one of
  them already in the bin, and gain one from outside while the shell acts. Names that cannot be
  read, second names the disk refuses, and a volume that cannot be read or is another, are made so
  by switches only tests have. No test covers the COM between the shell and `Watch`, or what the
  real shell passes it.
- **The send without a second name was never tried on a real exFAT or FAT32 drive.** It rests on
  what Electron does and Microsoft documents, and two facts under it are assumptions:
  - That a hard link there fails with `ERROR_INVALID_FUNCTION` or `ERROR_NOT_SUPPORTED`. Microsoft
    says only that hard links are for NTFS, not how another drive refuses one. On any other code
    the file is refused where it was, naming its drive, so a wrong guess costs Delete on that
    drive and never a file.
  - That a file's index stays the same while it lies in the bin. Microsoft says FAT makes it from
    the file's folder and its entry's place there, which some defragmenters move, and says nothing
    of exFAT, taken here to do the same. Should it change, the look, Restore, Ctrl+Z and Empty
    Trash… take the file for emptied: its row retires and nothing is deleted, but only Explorer
    still lists the file.

## A drive with no Recycle Bin

**Delete asks before it deletes outright a file on a drive with no Recycle Bin**, a USB stick, an SD
card or a network share. Windows deletes outright whatever is sent from such a drive, so the send
could only ever refuse it; asking is the one way such a file can go.

- **Told apart before anything is sent, by the drive's kind.** Windows keeps a Recycle Bin on a
  fixed drive only, so `fs::recycle::Bin::binless` reads the kind of the volume a file is on
  (`GetDriveTypeW` on the root `GetVolumePathNameW` gives): removable, remote, a disc or a RAM
  disk has no bin. A file the bin merely refuses, too large for it or with the bin turned off, is
  on a fixed drive and keeps the send's own refusal. A kind that cannot be read counts as a bin,
  where the send still never deletes outright; an external disk Windows reports as fixed has a
  bin of its own.
- **The drive is named as Explorer names it**: its label and letter, `USB Drive (E:)` when it has
  no label, and a share as `Photos (\\nas)`. The shell's own display name needs COM on the thread,
  which the app's blocking threads do not set up.
- **The send refuses such a file without asking the shell**, with a reason of its own, so nothing
  that reaches `trash_items` without the question, an undo of a restore onto such a drive among
  them, is ever deleted outright.
- **One question for the whole selection.** `binless_items` names the files on such drives under
  each drive, with their sizes; the rest go to the Recycle Bin at once as one batch with Undo,
  and only the others are asked about. Cancel has the focus, so Enter and Escape both keep them.
  When the rest go as a job, the job carries how many were asked about, and a permanent delete
  on the queue carries the drives the question named, and each comes back with the job's end,
  so its line counts and names them rather than the app keeping them by job id: the end can be
  heard before the start is answered, and the queue can drop the job before its end is heard.
  The question goes with the window, so a launch takes that count from a delete queued before it,
  whose line then says nothing of a banner; the drives stay, since they still name the files.
- **Asking leaves full screen.** The question is drawn above the grid, which full screen hides and
  makes inert, and Delete is reachable there from the pane's bar and the file's menu; no question
  lies over the pane, so the pane docks again to ask. Deleting a folder asks the same way.
- **Delete Permanently removes each file and retires its row**, as a walk retires a file it finds
  gone, keeping its name and tags. Nothing is journalled: there is nothing to bring back, so the
  foot has no Undo and Ctrl+Z reaches the act before it. `delete_for_good` checks each file again
  and never deletes outright one whose drive has a bin. A read-only file is refused before it is
  touched, and one open in another app is refused by the disk, so a file that would not go is
  whole where it was, and the foot names it.
- **The question carries each drive's serial, and its answer brings it back.** A question can stand
  for hours, and a card put in for another meanwhile holds files of the same names, so each file
  goes only from a drive the question named, inside the command or on the queue (DECISIONS.md
  "Background work").
- **A folder's delete asks the same in its own question**: Delete Files Too becomes Delete Files
  Permanently, `Contents::Permanently`, whose files on such a drive go outright and any others to
  the bin, and the folder goes once they have. The folder's delete is journalled unless files
  went for good and none to the bin, since then nothing would come back with it; one emptied
  while the question waited goes with Undo, as any empty folder does. The foot counts the two
  apart, and is left as it was when no file went: the banner over the grid says it all, and
  Ctrl+Z still reaches the act before.
- **An undo that would send a file to such a drive's bin lets the act go**, as one that finds a
  file emptied from the bin does. Undoing a copy onto the drive, or a Restore to… into it, sends
  the file to the Recycle Bin, which the drive has not got, so the row would fail every time and
  hold every Ctrl+Z on it, and every act before it, for good. Its row leaves the journal and the
  banner names it, still where it is, under the drive's reason, with no Retry; a folder the copy
  made that still holds a file the copy brought in goes the same way. The copy is journalled all
  the same, rather than left out with no Undo: its rows are what a copy the app's closing stops
  goes on from, and are how it tidies a crash ("Bringing files in"), and a journal written before
  this keeps such rows. Nothing is ever deleted outright to undo a copy; Delete asks for that, as
  above.
- **Tests never delete outside their own folder.** The stand-in for the shell names folders of
  the test's own as drives with no bin, so what is deleted outright is a file the test wrote.

## Settings

**A dialog over the window.** The frame is three columns and stays three; a preference set once a
month should not cost the grid a surface, and Escape or a click outside leaves nothing behind. It is
the only thing over the window, and the only use of the scrim.

**A preference belongs there only when there is nowhere on screen to set it.** Today that is the
theme, the interface size, the grid's layout, and where a deleted folder's files go without asking.
That last one sits in Sources under the sorting sources it names, not under Appearance, so removing
a sorting source takes its default with it and the row falls back to asking; with no sorting source
there is nothing for it to name and the row is not there. The panel widths, which panels are folded,
the tile size and whether the pane's details are open all keep their controls where they are: a
second control for the same thing is a second thing to keep in sync.

**Destination Keys sits in the Library group, beside Sources**, not with the app's own shortcuts:
a key is about a folder in the library. It lists all ten keys, bound or free, so which are left
is read at a glance. A bound row is its key, its folder as a button that opens the Move to…
picker to choose another, and a ×; a free row offers Choose Folder…; one whose folder
has gone is in the red and says where it was, and keeps its key until it is freed or given to
another folder. The picker opens inside the dialog, since the window behind it is inert.

**Trash sits in the Library group, after Backups**: how many files the library has in the Recycle
Bin and their size under the section's name, with Empty Trash… at the line's end, and two lines under
it on where a deleted file goes. It keeps no limits, since the Recycle Bin keeps Windows' own for each
drive. DECISIONS.md "The Trash is the Recycle Bin" and "Emptying the Trash".

**A rail of sections, grouped and filtered**, because it will grow: tabs hold six or seven names
and then scroll, and a rail takes twenty. A section with nothing in it yet is not in the rail.

**No Save and no Cancel.** Every control writes as it is touched, 400ms after the last change, as
a splitter does. A dialog that can be cancelled implies a draft, and there is none.

## The tags screen

**The vocabulary is a section of Settings, Library › Tags, after Destination Keys.** It is tended
now and then, not while looking, so it does not take a place in navigation: everything navigation
shows is somewhere on disk, and a list of words is not.

- **The counts are what a search finds.** Files is every live file carrying the term, its own or
  from a folder; Folders is every live folder holding it itself. Both come from the index, so a
  source that is away is counted, and every act works while it is away.
- **A folder's name is in the list but is not the list's to change.** It is a tag every file
  below carries, and the counts would not add up without it. Rename, merge and delete take only
  the uses given by hand, and the question says so; a row that is only a name has no ⋯.
- **A deleted folder's name is not in the list.** Its row stays for undo and keeps its name's
  tag, which nothing in the list can change and no search finds, so a tag that is only such names
  is left out, and its delete and rename change nothing. A rename onto one takes that tag, as a
  merge would. A tag given by hand that is also one leaves the list once its last use goes.
- **A rename keeps the tag's id**, so nothing holding it moves. A name cannot be renamed, so a
  rename of a tag that is also a name moves its hand-given uses onto a new tag instead.
- **Renaming onto a tag that exists is a merge, and asks first.** The backend refuses a rename
  onto one; the row asks, and Merge Tags calls `merge_tags`. A merge moves every use given by hand
  onto the other, leaving no file or folder holding it twice, and forgets the first once nothing
  holds it. Keys and values are the same: `rename_label_key` refuses a key that exists, and
  `merge_label_keys` is what asking leads to.
- **A key merge keeps a key once down a branch**, as the band does: `vocabulary::key_clash`
  names the first folder holding the key that would land on one holding the other, itself, above
  or below, and a deleted folder holding both; the field refuses it where it is typed, and leaves it
  out of Merge Into…'s offers. A deleted folder's line says it was deleted, since nothing on
  screen shows it, but not that it is in the Trash: one whose files went to a sorting source, or
  whose directory a walk found gone, is not there. `label_key_clashes` answers for every other key at once as the field
  opens, and an Enter before the answer waits for it. A value never leaves its key, so a value's
  rename or merge is never refused.
- **Every act is one batch.** The row records each term it reworded, made or forgot and every
  `folder_tag` and `item_tag` row it moved or took away, so an undo puts each back under its own
  id and in its old place among a file's own. An id taken since gives the term another; a term's
  old words taken since fold that one back in.
- **What files carry is settled in one statement for the whole set**, nearest folder first, as
  `tags::rebuild_item` resolves one item, so a merge across five thousand files costs what a
  merge across five does.
- **A row that goes hands the focus on**, whether a delete or a merge took it or Ctrl+Y carrying
  one out again: to the next row's ⋯, or the one before when it was last, in its own table first.
  A name-only row has no ⋯ and is passed over. With no row left to take it the section does, so
  Ctrl+Z still reaches. A delete that fails keeps the focus on its row, as does one whose list
  could not be read again. Only a focus that fell to the page is taken: a field moved to while the
  act ran keeps it, and so does whatever a click away from a rename or a merge field went to. A
  held Delete or Enter presses once, as "One press, one act" has it, so it never runs on into the
  row the focus was handed to.
- **A merge question closes when what it would merge into leaves the library**, before it shows or
  while it stands, and hands the focus back to its row in the same way.
- **Ctrl+Z works in the section while its line stands**, because the list it changes is in view;
  elsewhere in Settings it still does nothing, as DECISIONS.md "Undo" has it. In the filter or a
  field it is the field's own. An undo or a redo of its act that failed stands there too, as the
  Band with Undo or Redo to try again, since the foot it would say it at is behind Settings.

## Testing in a real browser, never jsdom

jsdom reports every element as zero-sized, so anything about size, overflow, position or
visibility passes there and fails in life. Vitest's browser mode runs on the Edge already
installed on a Windows machine, the engine WebView2 shares, so the numbers are real. Elsewhere
the same tests drive Chromium, the same engine; where the platforms differ (a right-click opens
its menu on press off Windows) the app works on both.

## Testing main on a schedule

A commit the Dependabot workflow's auto-merge lands has no push run, because the workflow's own
token made the push. Starting one from that workflow does not work: it ends as soon as it arms
the merge, long before GitHub makes it, so a `workflow_run` on it or a dispatch from it would
run before the merge lands, and the merge itself, made with the same token, starts no workflow.
A run dispatched with that token would also belong to the bot, and nobody would be mailed when
it failed. A personal access token would fix both, but no long-lived secret is kept on GitHub. A
daily scheduled run has none of these problems: it covers a merge made any way, its failure
mails the owner, and run two hours before the Nightly it settles whether that commit is fit to
build. The cost is up to a day between a merge and its test, which Dependabot's weekly updates
can bear. `perf.yml`, which runs every frame-rate case, keeps its own schedule between CI's and
the Nightly's, and the Nightly reads only CI's runs, so a slow day on the runner never holds a
build back.

## Review tiers

One treatment for every pull request, built and reviewed at the session's top model and effort and
tested by one serial Windows job of 13 to 18 minutes, would spend on a one-word tooltip what it
spends on a move across drives. Over 28 merged pull requests handled that way, 71% failed their
first review, and each failure re-ran a full review and a full CI; a docs change of eight lines took
two of each. The two timing suites took 8.4 of CI's 13.3 minutes on changes that could not move
them. And the queue fed itself: nearly every ready issue was a follow-up filed from an earlier
review.

**The blast radius sets the tier, not the size.** What breaks if the change is wrong is a
question of where it lands: the user's files, the index, the machinery that reviews and merges.
Size only counts below a floor, where a small edit in a risky place is still `standard`, as five
one-line string edits in `src-tauri/src/fs/` were. A script decides the tier, not a model, so the
same diff always lands in the same tier, and labels only raise it. The script and its path lists
are a deep path themselves, so loosening them gets the strictest review.

**The model steps down only where nothing touches Rust.** `docs` and `light` run on Sonnet, which
Anthropic measured matching Opus on defect search for about a third less; every Rust change keeps
the session's model, and the user's files, migrations and the machinery keep it at higher effort.
Haiku reviews nothing: it is for mechanical work, and the measured drop in pass rate is the kind a
review exists to catch.

**Escalation is the fail-safe.** A cheaper reviewer that finds it is looking at file safety or
the machinery stops and hands the pull request up, rather than judging it. Re-running only what
fails at a higher setting is cheap when the failure signal is reliable, and a reviewer saying
"this is not mine to judge" is that signal. The shadow reviews measure the rest: until ten
`light` pull requests have had a `deep` review beside their own, the cheaper tier is on trial.

**A fix round is reviewed as a delta.** It reviews what changed since the failed review against that
review's findings, and in full only when the fix wandered beyond them. Most fix rounds are a few
lines; re-reading the whole change each time would cost as much as the first review.

**Follow-ups are capped at their worth.** Nits fold into a fix round when there is one and are
otherwise grouped or dropped; one review files at most one issue of small edits, and an issue of its
own only for a finding bigger than that. A review of a follow-up files only what blocks. A reviewer
asked for findings always finds some, and filing each one would make the queue its own largest
source of work.

**CI runs what the paths need, behind one required check.** A workflow skipped by a path filter
leaves its required check pending, and a skipped job reads as passed. So the jobs are gated by an
always-running `changes` job, and `Gates`, still the one check the ruleset requires, runs always
and judges every job itself. A path no rule names runs everything, and `main` always runs every
job, so a break that crosses areas without crossing paths is caught on its push run, before the
Nightly is built from it.

**Every pull request builds the production frontend.** If only the release did, a bundler update in
one of Dependabot's grouped pull requests, which the gates alone review, could break that build or
let the dev mock into it and still reach `main`. `check:bundle` runs the release's own build
command, then looks in what it built for text only the mock carries. It runs in `docs`, which no
path rule skips, because a cargo update runs no other job that builds the frontend. It runs again in
`frontend`, since the bundler's native code differs by platform and the release is built on Windows.
Each takes seconds in a job that has already installed, so it has no job of its own.

**The Rust release profile is not built on a pull request.** In December 2026 the Nightly took
5m49s to build it with only the app's own code to compile, and 9m32s after a change to
`Cargo.lock`, on top of the debug build the `rust` job tests. What breaks in that profile alone
fails the next Nightly instead: the last one stays up, and GitHub mails the owner.

## Hold and Dependabot on pull_request

The Hold workflow and the Dependabot workflow run on `pull_request`, not on `pull_request_target`,
which would give them the default branch's copy of the workflow and a token that can write. GitHub
blocks that event on public repositories unless an Actions event policy allows it: from 4 December
2026 every run of the two on it failed before it started. Allowing it would be a repository setting,
kept outside the code, for an event GitHub is steering everyone off, where `pull_request` asks
nothing of the repository's settings. Four things differ, and none matters to how pull requests
reach this repository:

- **The pull request's own copy of the workflow runs**, from its merge commit, so a branch that
  edits `hold.yml` runs its edit, at the pull request's next event and before any review. That
  opens nothing new: a branch in this repository could already add a workflow that sets a status,
  which is why Review is only as trustworthy as the accounts and workflows that can set it
  (WORKFLOW.md "Review"). The `deep` review an edit gets guards only what reaches `main`. Neither
  workflow checks out or runs anything else from the pull request.
- **A fork's pull request gets a read-only token**, so Hold cannot mark one and its run fails
  where the owner sees it. Pull requests here come from branches in the repository and from
  Dependabot.
- **Dependabot's runs are treated as a fork's**, with a read-only token by default, but unlike a
  fork's, GitHub lets a workflow's `permissions:` raise that token, and its own auto-merge example
  for Dependabot runs on `pull_request` with write access. So the Dependabot workflow still sets
  Review and arms the merge.
- **A pull request with a merge conflict starts no `pull_request` run.** Labelled `needs-human`
  while it conflicts, it cannot merge until the conflict clears. A push that resolves it runs
  Hold, through `synchronize`. A conflict that clears because `main` moved starts no run, so the
  head keeps the Review it had: what holds it then is the queue, which takes off an armed merge
  when it labels.

## Dependency updates wait

By default Dependabot proposes any release more than three days old at its next weekly run. Left so,
it would bring majors that do not compile here, as it brought `windows-sys` 0.101 and `walkdir` 3.0,
the second a rewrite eleven days old, and each costs a reading and an answer, for a version nothing
here needs.

- **A cooldown: 7 days for any release, 30 for a major.** A bad release is usually found, and
  yanked or patched, in its first days, by projects that take it first. Dependabot's own default is
  3 days. GitHub Actions take only the one figure, so theirs is 7 for a major too. The 30 days go
  by the first number alone, so a 0.x crate's new minor, which Cargo and the groups treat as a
  major, waits 7. A longer wait for every cargo minor would cover it, but would hold the Tauri
  crates back from the npm packages they must match.
- **Security updates never wait.** Dependabot opens them from advisories, outside the schedule, the
  cooldown and these groups.
- **Weekly, with minors and patches in one pull request**: it merges itself on green, and a small
  group that goes red is quicker to read than a month of releases in one. GitHub Actions' minors and
  patches are grouped as well, but every bump of one is still reviewed, since an action runs with
  the workflow's token.
- **A major that does not fit is skipped, not held.** Where it breaks the build and lining the code
  up fixes it, that is done. Where the break asks for more, the pull request is closed. So is one
  that adds another copy of a crate Tauri still brings in, as `windows-sys` did, even if it builds.
  Neither is closed when it fixes an advisory. Dependabot skips a closed release, and a later one
  is judged afresh. In a group, closing skips nothing, so majors stay out of the groups. Majors
  are not ignored outright in `dependabot.yml`, since most have landed with little or no change.

## The Title check

A pull request's title becomes its squash commit's subject on `main` and a line in the release
notes, so it is the project's most public text. Unchecked, titles drift into the voice of these
docs: house words, several outcomes joined by "and", and references to other pull requests. Before
the check, their median was 64 characters against a cap of 72 that GitHub's ` (#123)` pushed past.

**One script holds the form.** `.githooks/commit-msg` is both the local hook and what the Title
check runs, so the two cannot drift, as two copies of the pattern would. It checks only what a
pattern can: types, a fixed list of scopes, case, the full stop, spacing, issue numbers, a few verbs
that report rather than instruct, and length. Whether a title is one change in plain words is the
reviewer's to judge; a pattern for that would refuse good titles.

**64 characters, counted as characters.** With GitHub's ` (#1234)` the subject stays within 72,
where GitHub's lists cut it. The script counts UTF-8 characters with `tr` and `wc`, since
`${#subject}` counts bytes in dash, Ubuntu's `sh`, and in the C locale.

**Its own workflow, run on edits.** Without that, a title edited without a push would keep its old
result. Running `ci.yml` on `edited` would cancel the Gates in progress on every edit to a
description, so Title runs alone, keyed per pull request, and an edit reruns nothing else.

**The base branch's copy of the script.** A pull request that changes the rule is held to the
rule it replaces until it lands. The workflow itself is the pull request's own copy, as for any
`pull_request` workflow, so an edit to it runs before its `deep` review.

**Dependabot is skipped by author, not actor.** Its titles run past 64 characters and use scopes
outside the list, and when the owner edits one of its pull requests the actor is the owner.

## The mark

The mark is a filmstrip: an opaque dark body, and five colour frames parted by dark gaps, each with
one sprocket hole centred above it and one below. Picked over four frames, and over frames run
together.

**Its colours are literal and stay literal** — no token, no `currentColor`. An identity that
changes with a theme is not an identity. `src/assets/mark.svg` is the only source, and every
icon is generated from it with `tauri icon`, rendered from the geometry rather than
screenshotted so no subpixel fringing is baked in. One composition at every size, 16px
included, and a test holds the SVG to it.

## The scale is the arbiter

Every radius, height, type size, duration and colour comes from the token layer in
`src/styles/app.css`. A component may look however it looks, but it may not invent a number.

Sizes are in `rem`, so one root font-size moves everything at once. **"Does it fit" is
measured, never enumerated:** no hand-written pixel breakpoints. A control that does not fit
collapses because it did not fit, not because the window crossed a number somebody wrote down
once and never re-measured.

**Tailwind's own palette, radii, text sizes and shadows are cleared**, so a class from them does
nothing and a stray number cannot slip in through a familiar name. Contrast is measured by a test
rather than trusted.

## The design file

**`docs/DESIGN.md` describes the look, in Google's open DESIGN.md format** (Apache-2.0, opened
on 21 April 2026): tokens as front matter, then fixed sections from the overview to do's and
don'ts. It is the convention coding agents now read for a design system, and it keeps the look
in the same repository as the code, in plain text.

**`app.css` stays the one place a value lives.** DESIGN.md repeats the base look's tokens so an
agent can read them without parsing CSS, and `check:docs` fails the moment the two differ.
Google's CLI for the format could lint and export it, but it is alpha and would be a dependency;
the few checks that matter here are a page of our own script.

**It grows with the app.** Each feature that adds a shape adds it there: the primitive, its
states, its tokens. Nothing is described ahead of the feature that uses it.

## The look

**Drawn in the repository, and built from it.** `docs/design/LOOK.md` says what the look is, and the
drawings beside it are its source of truth: a design pass draws the backlog in them directly and
commits them, with no hand-off in between. They settle how things look. What the app does is in
PRODUCT.md, and its states and words in DESIGN.md, so no fact has two homes. What is drawn and not
yet built is told in `docs/design/BACKLOG.md`.

**Three themes, and Dark is the one in force.** Light and Black hang on `data-theme` at the root
element and list only the colours they change, so a surface never knows which theme it is in and
nothing has to be kept in step twice. Dark needs no attribute, so a page nothing has told is already
right. The greys are neutral in all three: a tint would lie over every picture, and warm and cold
photographs stand side by side in one grid.

**No launch shows another theme first.** The choice stays with the other preferences in
`filmstrip.config.json`, as `theme`, the one of them Rust reads. Before the page is loaded the
window is told its frame and its colour, and is given a script, `src/ipc/first-theme.js`, that puts
the attribute on the root before anything is drawn; the interface then reads its preferences and
finds the theme already on. The three colours in `theme.rs` that repeat `--color-ground` and those
in `app.css` are both held to `tests/fixtures/theme-grounds.json`, so one changed alone fails. The
window is hidden until it has its colour, because what Windows is set to, which System needs, is
only known once there is a window to ask.

**System follows Windows through the window.** Its frame is told Dark, Light or nothing, and the page
sees the same in `prefers-color-scheme`. Told nothing, both follow Windows as it changes, dark
meaning Dark. Black is told Dark, and is only ever chosen by hand.

**A change of theme is one fade of the whole window**, a view transition: a picture of the page as it
was goes over the page as it is. A transition on every colour would restyle every element in every
frame, and each would arrive at its own pace. Menus stay open and videos play on under it. While it
runs, the page takes no pointer input. Under reduced motion there is no fade.

**Only what can be pressed is raised**, so that being raised says it. A shadow on a count or a message
would promise a press, and one on a tile would put a black edge beside every photograph. The outline
and the shadow are both box shadows and the lift is a `transform`, so neither changes a control's size
or moves its neighbours, and the headers and bars that measure what fits need not know about them. A
control that moves under the pointer can move out from under it, and then flicker between the two: an
unseen box behind it keeps the resting edge pressable while it is up or down.

**What opens from a raised button stands against a box that keeps still.** The browser follows an
anchor through its `transform`, so a menu tied to the button itself would slide with every lift and
press, and under a pointer on its way into it. `Still` is a box round the button that carries the
anchor's name in its place, and a menu placed by measuring takes the button's place at rest.

**What lies over the window has a deeper shadow of the same kind**, 4px where a button's is 2, since it
is the one thing besides a control that stands off the page. Its outline is a border and not an inner
shadow, as a control's is: Settings' rail and a menu's facts fill it to the edge, and an inner shadow is
painted under what is inside.

**The picker is held by the edge next to its button.** It grows and shrinks as sources open and words are
typed, so a place worked out once from its size would run it off the window or over the button. One that
opened upward is held by its foot, and either way it is no taller than the room on its side. A file's
menu hangs it from the tile or the picture, which can leave a strip too short to choose in: under the
least it is of use at, on both sides, it covers what it hangs from instead.

**The picker's sources are headings, and have no counts.** Where a file goes is chosen by name, and two
figures a row were the widest thing in a narrow list. The source stays in sight over its folders, so a
long tree always says which drive it is on, and since a source is a place to send something it is still
an option the arrows reach. They come in navigation's order with the Sorting Box after them. By title the
Sorting Box would stand where its folder's name puts it, a name shown nowhere, and could be the first row,
which Enter alone picks.

**Navigation's headings are the picker's, a line above and below in place of a wash.** They are opaque,
since the rows pass under them, and each is held by its own source's rows and no more, so the next
pushes it out with nothing measured or listened to while it scrolls.

**A long list's scrollbar has a column of its own**, behind a black line that runs down to the foot. Over
the rows it would lie on the lit row's end and on the headings, which run to the panel's edge. It is
there only while there is more to scroll to, the line with it.

**What a menu is about is its description, not an option.** The facts over a folder's menu are figures
to read before acting. As a disabled option they would cost a press of the arrow each time and be
announced as something that cannot be done.

**The ring stands clear of the shadow.** The shadow reaches 2px beyond a control, so a ring 2px away
would touch it; 3px leaves the ground showing between the two on every fill. A field has no shadow and
keeps its ring 1px away. Where a parent clips, it is the parent that is given room.

**The scrollbar is drawn with `::-webkit-scrollbar`**, because the standard `scrollbar-width` and
`scrollbar-color` can neither outline a thumb nor drop its track, and setting either turns the other
rules off. A scrollbar drawn this way always takes its width. The grid lays its rows out from the width
it has, so it keeps the bar's room even when nothing scrolls: otherwise a file more or less would lay
every row out again.

**The upright line is one component, `Upright`, and not a character**, so a screen reader hears a pause
instead of the name of a symbol. What is a string and nothing else, a tooltip, a spoken name or a menu's
label, cannot hold it and keeps the middle dot.

**The lines are black in every theme.** Surfaces are told apart by a drawn edge, so they can sit
close together in lightness and stay quiet behind the pictures. A grey or a white outline round every
control is a lit wire frame on a dark window, and it competes with the pictures; a black one reads as
drawn. That is why Dark's surfaces are dark grey rather than near-black: a black line has to show on
them. Two lines are not black, because nobody would see them: the outline of an unticked box, and in
Light and Black the rule between rows.

**A colour says what kind of act it is, and nothing else has one.** Green adds, yellow is a
favourite, purple a tag, blue moves files, ticks them and shows where the keyboard is, orange is the
picture the pane shows, and red deletes or says what failed. Once a colour means something, using it
for decoration makes it mean less, so there is no accent, and the place, the option and the setting
that is on are a lighter grey in bolder type. A colour is never alone in saying a thing: the
favourite's star is also filled, a ticked picture has a tick, and the one the pane shows has an eye on
its tile and, in the strip, stands at full strength while the others sit back.

**Red is not where the keyboard is.** The focus ring was the red of what deletes, so a field that had
the focus looked like one holding an error. It is blue, on its own token, and `focus-ring.test.tsx`
holds a focused field to it. The window's close button alone is still red without being an act,
because every window's is; its red is its own token and not `danger`.

**An act's colour is two values, a fill and an ink.** One red cannot be both: bright enough to carry
near-black words it is under 4.5:1 as words on white, and dark enough to be read on white it cannot
carry them. In Dark and Black the two are equal, since the bright one reads on dark grey; in Light the ink
is a darker shade. `tokens.test.ts` measures each ink on each surface it stands on, in all three.

**What lies over a picture is the same in every theme.** The picture does not change with the theme,
so the glass, its inks, a video's track and the box before it is ticked do not either. Full screen's
ground is black for the same reason, and the bars over it stay the theme's.

**The figures in the details are plain words.** On white plates they could not be told from Light's white
panel, and a plate round a figure reads as something to press.

**A mark on a picture is a ring outside it and a plate in a corner of its own.** The ring is where the
picture is not, so nothing is covered and nothing moves, and the four corners never compete: the box,
the star, the eye and a video's length. The eye has no word, since the ring round it is the thing seen
first. One that is ticked and in the pane keeps the orange ring, which only one or a few can have, and
its blue box says the rest.

**The count of ticked files is flat words**, with a line after it. Beside a row of raised buttons a
figure in a box reads as one more of them, and pressing it would do nothing.

**A message is flat, and only its buttons are raised.** A box with a shadow is what a button looks like, and
one with a red ground or ring made every message an alarm. What says how it went is the glyph: red for what
failed or was refused, a green check for what is done, and grey for a question, since nothing has gone wrong
when the app asks. The red in a question is on the answer that deletes, at the far end from those that
keep the files.

**The messages scroll in half the grid's column at most.** Each was as tall as its words and its list,
and several at once, or one at 200%, could leave the pictures nothing. The foot of navigation is held
the same way, to two thirds of its panel, and the baseline never scrolls.

**What arrives out of sight is scrolled to, once, and no further than that takes.** Neither place
scrolled before, so whatever came was seen. Where not all of it fits, the control with the keyboard
wins over the words, and a question being answered over a banner that comes in beside it. The focus
never moves for a banner or for news. More progress, another count or a line that only lost its Undo
is nothing new, and moves nobody who is reading.

**A folder's status stacks where its words would touch.** Three answers each as wide as the widest are wider
than the values' column of the narrowest pane, and cutting them or shrinking the type would cost the
words. Whether they fit is measured, since it turns on the text's size as much as the pane's.

**Tags and Backups are built from the pieces drawn for the other sections**, since the drawings have no page
for either. Each list stands in the box a source has, with a row to a tag or a backup, the line between two
settings between them, and the question a source asks under the row it is about. A box to each tag would
have made a library's hundreds a wall of outlines. Restore Index is blue and not red: it puts back.

**A question in Settings has no ring and no warning.** The line above it, and the row still standing over
it, say what it is about. A red outline round a row is how the app shows what failed, and here nothing has.

**Folded, the rail says a refusal beside itself.** Its 58px gave each word a line per letter. The
words come out over the grid as the other lines do, take no click, and leave a × in the rail. A
refusal already said with navigation open does not come out again when it is folded: it has been read,
and the × still has its words in its tooltip.

**Where the build departs from the drawings:**

- **Every control is 2rem tall**, the dropdowns in Settings and every menu option included.
- **The weights are 500, 600, 700 and 800**, where the drawings had some between: the package ships
  whole weights, and its variable face would be another dependency for a difference of 50.
- **What cannot be pressed keeps readable words**, `fg-dim` where the drawings go fainter, since a
  button's name is how you learn what it would do.
- **The search field and the tag sheet's field draw no ring for a click**, where the drawings ring every
  field that has the caret: the drawings settle the look, and when a ring shows was settled before them.
- **A menu's option keeps the ring for the keyboard**, inside its edge, where the drawings light its
  ground alone: the pointer lights the same ground, and could be resting on another.
- **Settings keeps the captions over its sections**, App and Library, and over a group of settings.
- **A source keeps its count and its way to Explorer**, which the drawings leave out, since a redraw takes
  nothing away.
- **A destination key's folder keeps its caret and names only the folder it is in**, as Move to… does,
  where the drawings give the whole path: the longest of them would leave the name no room.
- **What a question in Settings says stays the app's own**, since it counts what is lost or stays in the
  Recycle Bin. A long one has its answers under it, where the drawings' one sentence has them beside it.
- **A section of Settings under 20rem wide lays its rows over two lines, and a low one scrolls whole**, as at
  200% in a small window. The drawings have one size of dialog.
- **A favourite's row still names the folder it is in**, quieter than its own name. The drawings have no
  favourites, and its place in the tree is not beside it to say which Cairo it is.
- **An offline source's word gives way to an unplugged glyph** in a panel under 12.5rem, where the
  drawings are wide enough for both.
- **The window bar, the headers and the bar for ticked files are shorter in a window short for its
  text**, as "The window" says. The drawings have one height, which leaves the grid no room at 200%.
- **A tile's box comes and goes with the pointer at once**, where the drawings fade it: tiles pass
  under a still pointer as the grid scrolls, and each would start a fade. Ticking eases as drawn.
- **A tile keeps the keyboard's ring**, outside its own. The drawings have none on a tile, and without
  it the arrow keys would move something nobody can see.
- **A scrubbed tile's time and its length are parted by an upright line**, where the drawings have a
  slash: LOOK.md rules every pair of figures is parted by the line.
- **A narrow tile leaves out its length, then its star**, and the words of No Preview, and **on a low one,
  as a panorama's is, the marks stand in one line**. The drawings' tiles all have room for four corners;
  on these the marks would lie over one another. The box and the eye go last: one is what is pressed, the
  other what says which is in the pane.
- **The line under a tile stands lower**, on the foot of its room, and the room is 25px where the drawings
  have 24: the keyboard's ring round a ticked tile ends 9px below it, over the middle of that line.
- **A video with no scrub frames has a dashed line and says so**, a state the drawings do not have.
- **The bar for ticked files has Select All, Copy, Export…, the size and Delete's count**, which it had
  before, since a redraw takes nothing away. What does not fit goes behind More, where the drawings
  drop every button's words at once.
- **The header gives way in its own measured order**, DESIGN.md "Components", where the drawings drop
  its buttons' words at one width.
- **The pane's open header says Details, and its figures are the details' File row**, where the drawings
  keep them in the header and have no such row. The same figures would otherwise stand twice, or be
  gone from the details, where the codec and the dates are looked up.
- **The details give all three dates**, and a name is shown whole on as many lines as it takes, where
  the drawings have one date and cut the name: this is the one place either can be read.
- **The pane's header drops its last figures when it is too narrow for them.** The drawings are of files
  whose three figures fit.
- **A frame of the strip keeps the keyboard's ring**, inside its outline. The drawings draw no ring
  there, and the frame with the focus need not be the one in the pane.
- **A picture arriving fades in, and the one before it is gone at once**, where the drawings fade one
  into the other: the new original is still loading, and "The pane" lets nothing stand in for it.
- **A video's plate has frame steps and a handle on its track**, which it had before and the drawings do
  not show, and its volume rises from the mute. What cannot fit leaves in a measured order.
- **The plate of a file that cannot be shown** is the video's plate, a state the drawings do not have.
- **A message's buttons go under its sentence**, and a list's reasons wrap, where there is no room beside; the
  drawings are of a wide column. For the same cause a folder's cover goes over its facts, and is smaller in a
  short window.
- **A folder's band says when its status was set**, and the cover wears its *Cover* plate, which the app had
  before and the drawings leave out.
- **Hide Files has a caret**, as every button that shuts what it opened has.
- **A search's terms that cannot be pressed have no outline**, in its header and its list, nor do the
  field's, where only the × is pressed. The drawings outline some; LOOK.md rules that what cannot be
  pressed is flat.
- **Terms with no room give way to a …**, whole ones at a time, and in the narrowest field and header all
  of them: a chip cut to a letter says less, though a plain word still ends in an ellipsis. The drawings' queries all fit.
- **The glass on a folder's card lights `chosen`**, where the drawings have the `wash`: the card is
  already lighter than the wash while the pointer is on it. In a card too narrow for both, the picture
  goes over the words.
- **What a drag says is one sentence, "Move 3 files to Lisbon"**, and its label wraps and changes sides
  at the window's edges. The drawings part the count from the place, and have neither a long name nor
  an edge. The words of every empty place stay the app's own too.
- **The first launch gives up its glyph, then its lines**, in a window too short for them, so that both
  ways to begin are always in sight.
- **In full screen a folder's cover and several files keep to the room between the bars**, a message
  stands over the picture, and a zoom's figure stands over the bar at the foot. The drawings show one
  picture there and nothing else to say.
- **Full screen's details open over the picture, under its top bar**, which the drawings show shut, and
  scroll in half the window at most.
- **A video's plate in full screen is narrower than it is drawn** where the window has no room for 640px.
- **The strip's frames and the margin round the picture are smaller in a short window**, as "The window"
  says, and the pane is at least 16rem wide, the least its buttons fit.

**Its fonts ship inside the app**, since the content security policy forbids fetching one: Archivo in
four weights (SIL OFL 1.1, `@fontsource/archivo`, Latin), IBM Plex Mono for paths alone (SIL OFL
1.1, `@fontsource/ibm-plex-mono`, Latin), and Phosphor's bold and fill icons (MIT,
`@phosphor-icons/web`). All allow bundling in an open-source app. Only Phosphor's two woff2 files are
bundled, about 280 KB, where its own stylesheets would bring every fallback format; glyphs are drawn
by codepoint, and a test holds each to the package's stylesheet.

## Built in slices

**The interface is built a slice at a time and judged running, at more than one width**, never
by matching a static drawing surface by surface. That converges per surface and never as a
system: a typeface substitution goes unnoticed at every call site it reaches, and a toolbar cuts
buttons that would have fitted because someone measured pixel thresholds by hand and wrote them
down. A drawing shows one width, one state, one text size — it cannot express what a window does
at another width, at 200% zoom, or on the third click.

The drawings still settle the look; see "The look".
