# Schema

For contributors and agents working with stored data or search. [All docs](README.md).

The tables, and the rules the data keeps. Facts only: why a rule exists is in the
migration's own comments and in [DECISIONS.md](DECISIONS.md).

## Migrations

- SQL migrations are numbered in `src-tauri/src/db/migrations/`, applied in order and recorded
  in `schema_version`. Rewrites of stored rows that SQL cannot express are Rust functions in
  `db::DATA_MIGRATIONS`, numbered on their own and recorded in `data_version`. They run once
  each, in order, after every SQL migration, so each sees the latest schema. Each rewrites the
  index only, never a file on disk. Every migration of either kind arrives with the feature
  that needs it and is never edited once shipped.
- A migration fails whole: its transaction rolls back and the next launch tries it again. One a
  unique index refuses because two names in one folder fold together under `NAME_FOLD` fails
  with `NameClash`, naming the folder and both names.
- Data migration 1 (`tags::refold`) folds every stored `tag.key` and `tag.value` again with
  `db::fold`, for libraries indexed when it only lowercased. Terms that then read the same
  become the oldest of them: `folder_tag`, `item_tag` and `item_effective_tag` point at it
  without repeating a row, and a folder whose name was either keeps it as its name. A folder
  left holding two values of one key keeps the label it had first. Every folder and item that
  carried a changed term is indexed again.

## Tables

| Table | Holds |
| --- | --- |
| `source` | A registered root: its absolute path, a title, and a kind — `library` or `sorting`. |
| `folder` | A real directory: title, parent, status, favourite, notes, cover. |
| `item` | A real file: its folder, its name on disk, its measurements, a uuid, and when it was last read; trashed, where the Recycle Bin keeps it. |
| `tag` | One distinct term: a tag (no key) or a label (a key and a value). |
| `folder_tag` | Terms on a folder, added by its title or by hand. |
| `item_tag` | Tags an item carries itself. |
| `item_effective_tag` | Everything an item carries once inheritance is resolved. |
| `setting` | Key-value pairs: `undo_floor`, the newest journal row a restore kept; `recycling`, each send to the Recycle Bin that has not settled: the library file, its item's id and uuid, its act, and once its second name is made the file's identity and names, until the send is recorded or a launch settles it. |
| `journal` | Every change the app made on disk, and every set tagged at once, with what reverses it, grouped into batches. |
| `journal_subject` | Each file and folder a `journal` row is about, one row each, written and removed with it by triggers on `journal`. |
| `job` | Background work: waiting, running, or failed with its reason, kept as JSON in `error`. |
| `destination_key` | A digit, `0` to `9`, bound to a folder that a press moves files into. |
| `item_fts` | Each item's name and every tag it carries, tokenised for a bare word. |
| `folder_fts` | Each folder's own tags, its title's among them, tokenised the same way. |

## Where things live on disk

- **`source.root` is the only absolute path that places a folder or a file.** The index also
  stores a trashed file's `item.bin_path`; a file's names in `setting.recycling` while its send to
  the Recycle Bin is unsettled; and in a job's payload what a copy brings in (`paths`), where an
  export writes (`dest`, `part`) and the `bin_path` of each file Empty Trash… counted.
- A folder's path is its source's root, then the title of every folder between that root and
  the folder itself. The source's own root folder contributes no title. Derived on every read,
  in `fs::paths::folder_dir`.
- An item's path is its folder's path joined with `disk_name`. A trashed item's file is in the
  Windows Recycle Bin on its own drive instead, at `item.bin_path`, the bin's own name for it
  there, and `item.bin_file` is the file's identity, its volume's serial and its index on it, in
  hex as `<volume>-<index>`; its row keeps the folder and name it left. Both are NULL on any row
  not in the Trash. Migration 12 added them.
- Thumbnails and a video's scrub frames are cached under `data\cache\thumbs`, named by `item.uuid`
  (`fs::paths::thumb_rel` and `frames_rel`). `item.thumbed` and `item.scrubbed` say whether the
  cache holds each, so a listing never looks for the files: the job that makes one sets it, and
  every walk sets both to what the cache holds. Migration 15 added them.
- The index's backups are whole copies of it in `data\backups`, each named
  `index-<ms>-<how>.db` for when and how it was taken (`fs::backups`).
- **Every item has a folder.** A file waiting in a sorting source sits in that source's root
  folder or somewhere beneath it.
- `item.source_id` repeats what the folder's ancestry implies. `items::set_folder` derives it
  on a move; everything else that writes it passes the value its folder implies.

## Uniqueness

- One live folder per parent and title, compared as NTFS compares names, by `NAME_FOLD`. The
  app registers this collation on every connection. It upcases each UTF-16 unit through the
  fixed table in `db::upcase`, which holds only the pairs NTFS folds. `Ä` and `ä` are one title;
  `ı` and `I`, and `ß` and `SS`, are two. Migration 13 moved this index and the item one below
  from `NOCASE`, which folds ASCII only. A change to the table is a new migration that rebuilds
  both.
- One root folder per source.
- One item per folder and `disk_name`, compared by `NAME_FOLD`, among items not in the trash.
  A retired item keeps its name; a trashed one gives it up.
- `item.uuid` is unique. It is identity and the thumbnail cache key — never a location.
- `source.root` is unique, and the application also refuses a root that sits inside another
  or contains one.

## Indexes

- `folder_tag` and `item_tag` are each indexed both ways: by their primary key, which leads
  with the folder or the item, and by `idx_folder_tag_rev` and `idx_item_tag_rev`, which lead
  with the tag, so what holds a tag is found without reading the whole table.
- `journal_subject` is indexed by `entry_id`, `item_id` and `folder_id`, so the journal rows about
  a file or a folder are found without reading the journal's JSON.
- `job` is indexed by `kind` and `payload` (`idx_job_payload`, migration 16), so a walk asks
  whether each file's job is already waiting without reading the whole table.

## Tags and labels

- Keys and values are stored folded (`db::fold`): lowercase, trimmed, and one space between
  their words. A folder's title keeps its case; the tag derived from it is folded.
- **A label belongs to a folder only.** Items take tags, and `tags::add_item_tag` has no key
  parameter.
- **A folder holds one value per key.** `tags::set_folder_label` gives a key the folder already
  has its new value in the same row, so the label keeps its place among the folder's own.
- **A key is given once down a branch.** `tags::set_folder_label` refuses a key the folder does
  not hold while a folder above it or a live one below it does (`tags::keys_below`). A move, or
  undoing a delete, can still bring two together; an item's one value per key, below, settles
  them.
- Every folder carries a tag derived from its title (`folder_tag.source = 'title'`), kept in
  step with the title. It is the one tag `tags::remove_folder_tag` never takes off.
- An item carries its own tags plus every tag and label on its folder and on each ancestor,
  **one value per key**: of two folders holding a key, the nearer one's label is the one carried
  (`tags::ancestor_tags`). `item_effective_tag.origin_id` records the folder each came from; NULL
  means the item carries it itself.
- `item_effective_tag` is maintained as things change (`tags::rebuild_item`,
  `tags::rebuild_subtree`), not computed when read.

## Lifecycle

- An item has three states. Live: `deleted_at` is NULL. Retired, its file gone: `deleted_at` is
  set and `trashed_at` is NULL, and a file arriving under its name again is the same item.
  Trashed, its file in the Recycle Bin: both are set, and a file arriving under its name is a
  new item.
- A deleted folder, and every folder under it, is retired with one stamp in `deleted_at`, which
  is how an undo finds exactly those again. A retired folder frees its spot for a new folder of
  the same name.
- A walk retires the items it did not find, one source at a time, and the folders whose
  directory is gone — only in sources it could actually read.
- `source.indexed_at` is stamped when a walk finishes reading the whole source. A source it
  could not read keeps the stamp it had, which is what "last indexed" reports while it is away.
- Removing a source deletes its rows outright. Its directory is never touched.
- A trashed item whose file is gone from the Recycle Bin, and not back at its path, is retired
  where it was: `trashed_at` and its place in the bin are cleared and `deleted_at` kept, so it
  keeps its name and tags. Where another row out of the Trash now holds its name, it is deleted
  outright instead.
  One whose file is back at its path is live again; a row a walk made meanwhile under that name
  is deleted outright.
- A file moved or restored to a name that only a retired row holds takes it: that row is deleted
  outright. A trashed row never holds a name.
- A folder moved into another source takes its items with it: their `source_id` follows the
  folder's new ancestry.
- `item.probed_at` is set when the file is read for its shape and dates, and cleared when a walk
  refreshes the row because the file changed. NULL means it is still to be read.
- `item.frame_us` is one of a video's frames in microseconds, written by the same read and
  cleared with `probed_at`. NULL for a file with no rate, and for one read before migration 10.
- `captured_at` is only ever the file's own metadata, and `captured_src` says which: `exif` or
  `container`. Neither is ever filled with a guess.

## The undo journal

- A row holds one change: its `op`, the change itself as JSON in `forward`, and what reverses it
  in `inverse`. `batch_id` groups the rows one act wrote, so one undo reverses the act.
- Rows are written in the same transaction as the change to the index they describe, and only
  after the disk has changed.
- An undo applies a batch's rows newest first, in the reverse of the order below, and writes no row
  of its own. Each row leaves its batch as it comes back, so a batch that came back in part keeps
  exactly the rows that stayed: migration 17's `undone` marks it with a number one higher than any
  the journal holds, so one undo's rows share it, and the row is the redo's. What its redo needs
  that the undo took away is kept under `forward`'s `redo`: a folder a copy made keeps when it was
  retired (`retiredAt`). A folder made needs nothing kept, since its undo retires its row, which the
  redo brings back.
  Nothing else reads an undone row as part of its batch, and `journal::latest_batch` passes over it.
- A redo takes the batch with the highest `undone` and carries its rows out again oldest first, but a
  `folder_delete` after the rest, the deepest folder first, and a row that put something in a folder its
  batch made, by `folder_copy` or `folder_create`, after the row of each such folder above it, since a
  redo that stopped leaves rows with ids out of that order (`journal::in_order`); each only while it is
  still marked: a tags screen act can drop the redo partway, and the redo stops at the next row it
  checks. Each row that goes is written again as the newest from the row in hand, its `redo` taken off,
  and the undone row deleted in the same transaction, so the triggers keep its subjects and the next
  undo reaches it first. A `retag` row is journalled afresh by the act itself, found by the words its
  `change` names, since an undo can give terms back under other ids. What stayed keeps its mark; one
  gone from the bin or bound for a drive with no bin is deleted, as an undo's is.
- Every undone row is deleted as a row of a new act is written, unless its batch is the one being
  redone, and as a file is deleted for good or a restore sets the floor (`journal::drop_redo`).
  Undone rows are marked and dropped with the rest when a file leaves the journal.
- A folder made for what is moved, or restored, into it is a `folder_create` row and theirs in one
  batch: DECISIONS.md "A new folder while moving". Its row goes in with the folder's own and drops no
  redo; the first row after it does, as any act's. An act nothing followed deletes the row again. A
  folder it was made to take is its `forFolder`, and files from the Trash its `forTrashed`, for an
  undo to clear what a crash left of a copy from another drive.
- A set tagged at once is one row, `items_tag` or `items_untag`, naming every file it changed;
  an untag keeps each file's `added_at`, so an undo puts the tag back in its place. One file's
  tag is not journalled.
- An act on the tags screen is one row, `retag`: the terms it reworded, made or forgot, and
  every `folder_tag` and `item_tag` row it moved onto another term or took away, each with its
  `rowid`, so an undo puts it back in its place.
- An undo that finds a trashed file gone from the Recycle Bin reports it and deletes the row
  that sent it there.
- Every file's row deleted outright leaves the journal in the same transaction: through
  `items::forget`, a trashed row whose name another file holds once a Restore or an undo finds
  its file emptied from the Recycle Bin, a row a file put back from Explorer replaces, and a retired row whose name a file
  the app moves, renames, pastes or restores takes (`items::forget_retired`); and every row of a
  source Remove Source deletes, all at once (`journal::forget_source`). Each journal row about it
  alone gains `gone`, its name, its folder and why it went (`why`: `emptiedFromBin`,
  `notOnDisk`, or `sourceRemoved` with the source's title; a mark without one reads as
  `emptiedFromBin`), for an undo to report and delete, and its id leaves every `items_tag`,
  `items_untag` and `retag` row, an emptied tag row going with it. A marked row is never acted
  on, since SQLite may give its id to another file.
- A removed source's folders leave the journal with its files, in the same statements
  (`journal::forget_source`). A row about one of them alone, by its `folderId`, gains `gone` with
  `folder` set, its title, its parent and `sourceRemoved`. A row about a file or folder that stays
  in another source but names a removed folder anywhere, as an `item_move`'s way back, an
  `item_restore`'s `leftFolderId` or an `item_copy`'s `into` do, gains `gone` with
  `placeRemoved`, the source's title and the folder it is in now; forgetting that file, or
  removing its own source too, rewrites the mark to say so. Every mark keeps the titles of the removed folders its row names
  in `places`, for the undo's line to name them, and the removed folders leave every `retag`
  row's `folderUses`, since SQLite may give their ids to other folders. A mark's `id` names the
  file or folder; one written before folders were marked names a file by `itemId`.
- A file Empty Trash… deleted, or the Trash's look in the Recycle Bin found emptied from it,
  leaves the journal in the transaction that retires or forgets its row (`journal::drop_item`):
  each row about it alone is deleted outright, unmarked, and its id leaves every row about
  several as above, so an undo passes over it to the act before. A `folder_delete` row left alone in its
  batch by the last of them is deleted too; one whose batch never held a file stays.
- A delete on the queue, once it has ended or is cancelled as it waits, deletes each `item_trash` row
  of its batch whose file has been put back since: out of the Trash, or sent there again by a later
  row not undone (`journal::let_go_of_put_back`). They go in the transaction that deletes the `job`
  row, since a run after a crash passes over the files its batch has rows about; a job that failed
  keeps them, as it can be run again. A row marked `gone` stays, for the undo to report.
- Migration 14 added `journal_subject` and filled it from every row already written. Triggers on
  `journal` keep it: a row inserted gains one subject per file or folder it is about, and one
  deleted takes them with it. No trigger follows an update: marking a row `gone` leaves its
  subjects as they are, and taking ids out of a row about several deletes their subjects in the
  same statements (`journal::leave_several`). A row
  about one file names it by `itemId`, one about one folder by `folderId`; `items_tag` names
  each of `itemIds`, `items_untag` each `itemId` of `items`, and `retag` each `itemId` of
  `itemUses` and each `folderId` of `folderUses`. The folders a row names only as a place, a
  move's way back among them, are not its subjects. Forgetting and dropping files find their rows
  through it, and `journal::drop_items` drops many files in one set of statements. Of the folder
  subjects only `retag`'s are read so far; a one-folder row's are kept for
  `journal::forget_source`, which still reads the journal's JSON.
- Undo never reaches a row at or below `setting.undo_floor`, which a restore sets to the newest
  row the restored journal holds.
- Each launch keeps the newest `journal::KEPT_ACTS` batches, ranked by their newest row, and
  deletes every other batch whole, its subjects going by the trigger (`journal::prune`). A batch
  with any undone row, one a copy, move or delete job names by `batchId`, and one an unsettled
  send in `setting.recycling` names, stay whatever their rank. The newest row always stays, so a
  row written after a restore is numbered above its floor.

## Destination keys

- A key names a folder, not a path, so a rename or a move keeps it.
- One folder per key and one key per folder: binding a key takes it from the folder that held it,
  and frees any other key the new folder held.
- A folder retired by a delete or a walk keeps its row, so its key stays, reported gone; an undo
  that brings the folder back makes it work again. A folder deleted outright, as removing its
  source does, takes its key with it.
- Binding is not journalled, as a favourite is not.

## Query language

A query is text, and the text is all there is to a search. Terms are ANDed unless `OR` joins
them; `-` negates one, and brackets group.

```text
path:Pictures/Trips    that folder and everything below it; the first title is a source's
path:=Pictures/Trips   that folder alone
tag:dawn  tag:da*      a tag, exactly or by its start
location:cairo         a label by its key; location:ca* by its start, location:* any value
:cairo  @ana           a label's value under any key
type:video             image | video | other
year:2024              the date it was taken, or else modified
date:2024-06..2024-08  whole periods, both ends included; date:2024-06 one alone
dur:>30s  size:>100mb  s | m | h, and b | kb | mb | gb in binary units
w:>=1920  h:<1080
is:favorite  is:untagged  is:sorting  is:trashed
status:wip  status:complete  status:none
"old town"             a quoted span is one term, and quoting works after any key
say\"hi  a\\b          \" is a quote and \\ a backslash, quoted or not; path: also takes \/
```

- A key the language does not reserve names a label: `anything:value` reads, and finds nothing
  until such a label exists.
- **A bare word matches a tag's or a label's value, a folder's title, which every file below it
  carries, and a word of the file's name, all at once.** `item_fts` holds the name and the tags;
  `folder_fts` a folder's own tags and never an ancestor's. Against those two it matches the
  beginning of a word, so `lis` finds Lisbon and `isbon` does not; a tag's or a label's value it
  matches whole.
- A folder is found by what it carries itself. A `path:` limits the folders found and is never
  one of them; `path:=` limits them to the folders directly inside.
- A trashed file is found only by a query that names `is:trashed`. A retired one never is.
- `item_fts` is rewritten from the item whenever what it carries changes (`tags::rebuild_item`)
  and when its name does. `folder_fts` is rewritten when a folder's tags or title change. A row
  left behind by an item deleted outright finds nothing, since every search joins `item`.
