# Architecture

For contributors and agents who want to know how the app fits together. [All docs](README.md).

## The big picture

Filmstrip is a Windows app for looking at and sorting pictures and videos in your own folders.
It is one Tauri program with two halves. A React window draws everything. A Rust core does all
the work on files and data.

The window asks the core to do things through commands. The core answers, and sends events as
background work moves on. The window loads pictures and videos straight from disk, but only from
your sources, the thumbnail cache and a trashed file the pane has shown. A removed source stays
loadable until the app closes.

Your folders are the library. The database is an index of them: moving a file in the app moves
the file on disk. There is no account and no network service.

```mermaid
flowchart TB
  ui["Window: src/app and src/ui"]
  ipc["src/ipc: command wrappers"]

  subgraph core["Rust core: src-tauri/src"]
    commands["commands"]
    jobs["jobs: background queue"]
    query["query: search language"]
    startup["launch, config, theme, error"]
    subgraph work["Where the work happens"]
      fs["fs: files"]
      media["media: thumbnails, video"]
      db["db: the index"]
    end
  end

  subgraph data["Where data lives"]
    disk["Your folders and the Recycle Bin"]
    appdata[("App data: index, thumbnails, backups")]
  end

  ui --> ipc
  ipc -->|commands| commands
  commands --> jobs
  commands --> query
  commands --> work
  jobs --> work
  fs --> disk
  db --> appdata
  media --> appdata
  media --> disk
  jobs -.->|events| ui
  ui -.->|pictures and video| data
```

The diagram shows the main direction only. A solid line is one part using the next. A dotted
line goes round the commands: events come up, and the window loads pictures and videos itself.

## Code map

`src/`, the window:

| Folder | Job |
| --- | --- |
| `app/` | The surfaces (frame, navigation, grid, pane, search, settings) and what they do. |
| `ui/` | The shared primitives the surfaces are built from. |
| `ipc/` | A wrapper per command, and the types generated from Rust. |
| `lib/` | Small helpers with no interface. |
| `styles/` | The design tokens. |
| `dev/` | A mock core and other development tools, kept out of the production build. |
| `assets/` | The mark. |

`src-tauri/src/`, the core:

| Folder | Job |
| --- | --- |
| `commands/` | What the window can ask for: open a connection, call a function, return. |
| `db/` | The index: connections, migrations and queries. |
| `fs/` | Everything done to files: walking, moving, the Recycle Bin, undo, export, backups. |
| `jobs/` | The queue and its worker threads. |
| `media/` | Decoding, probing, thumbnails and scrub frames. |
| `query/` | Search text to a tree and back. It knows nothing of the database. |

Five small modules sit beside them: `launch` readies the index before the window shows,
`config` reads the settings file, `theme` dresses the window in the theme chosen, `window` holds it to its least, and `error` turns
failures into reasons the window can word.
`lib.rs` starts the app and registers every command.

## Invariants

The code relies on these. Read the linked section before changing anything near one.

- **Your files are never overwritten.** A move, rename, copy or export refuses a name already taken. See [DECISIONS.md](DECISIONS.md#bringing-files-in) "Bringing files in".
- **Changes to files are journalled, and the newest thousand acts can be undone.** Not permanent deletes, which ask first, nor a copy or a Restore to… onto a drive with no Recycle Bin, whose undo leaves the file there. See [DECISIONS.md](DECISIONS.md#undo) "Undo".
- **Delete means the Recycle Bin.** The Trash lists what the library sent there. See [DECISIONS.md](DECISIONS.md#the-trash-is-the-recycle-bin) "The Trash is the Recycle Bin".
- **A walk retires only what it could read.** An unplugged drive empties nothing. See [DECISIONS.md](DECISIONS.md#a-walk-only-judges-what-it-read) "A walk only judges what it read".
- **Names are compared as NTFS compares them**, with the `NAME_FOLD` collation. See [DECISIONS.md](DECISIONS.md#names-as-ntfs-compares-them) "Names as NTFS compares them".
- **Paths are derived, not stored.** A folder's or file's place comes from its source's root and the folder titles. See [SCHEMA.md](SCHEMA.md#where-things-live-on-disk) "Where things live on disk".
- **A uuid is identity, never location.** Thumbnails are named by it, so a move keeps them. See [SCHEMA.md](SCHEMA.md#uniqueness) "Uniqueness".
- **A writing transaction takes the write lock as it begins**, through `db::begin`, `db::in_transaction` or `tags::atomically`. See [DECISIONS.md](DECISIONS.md#background-work) "Background work".
- **The window never gets raw error text**, only a kind and a reason. See [DECISIONS.md](DECISIONS.md#reasons-never-raw-errors) "Reasons, never raw errors".
- **What the app keeps for itself stays beside its executable.** See [DECISIONS.md](DECISIONS.md#nothing-outside-the-app-folder) "Nothing outside the app folder".

## Key decisions

- Tauri and Rust for the file work, React for the interface. See [DECISIONS.md](DECISIONS.md#the-stack) "The stack".
- Everything in navigation is a real place on disk, not a saved query. See [DECISIONS.md](DECISIONS.md#places-not-queries) "Places, not queries".
- Slow work such as walks and thumbnails runs on a queue that survives a restart. See [DECISIONS.md](DECISIONS.md#background-work) "Background work".
- Files brought in from Explorer are copied, never moved. See [DECISIONS.md](DECISIONS.md#bringing-files-in) "Bringing files in".
- The index is backed up with SQLite's own backup, never by copying its file. See [DECISIONS.md](DECISIONS.md#backing-up-the-index) "Backing up the index".
- Thumbnails are small WebP files, and the job that makes one also reads the file's dimensions and capture date. See [DECISIONS.md](DECISIONS.md#thumbnails) "Thumbnails".
- A capture date comes only from the file's metadata, never a guess. See [DECISIONS.md](DECISIONS.md#capture-dates) "Capture dates".
- ffmpeg is found beside the app or on PATH, never installed. See [DECISIONS.md](DECISIONS.md#video-and-ffmpeg) "Video and ffmpeg".
- The app draws its own title bar, with search in it. See [DECISIONS.md](DECISIONS.md#the-window) "The window".
- Interface tests run in a real browser, never jsdom. See [DECISIONS.md](DECISIONS.md#testing-in-a-real-browser-never-jsdom) "Testing in a real browser, never jsdom".

## Glossary

| Term | Meaning |
| --- | --- |
| Source | A folder you added to the app. It is a library source or a sorting source. |
| Sorting Box | The files of all sorting sources, shown as one place for incoming files. |
| Folder | A real directory inside a source. |
| Item | A real file the index knows about. |
| Tag | A single word or phrase on a folder or item. |
| Label | A key and a value on a folder, such as `location: cairo`. |
| Inheritance | An item carries the tags and labels of its folder and those above it: one value per key, the nearest folder's. |
| Walk | Reading a source's tree into the index. |
| Retired | A row kept for a file or folder that is gone from disk. |
| Trash | The files the library sent to the Recycle Bin. |
| Job | A piece of background work in the queue. |
| Act | One thing you did that changed files or tags. |
| Journal | The record of changes, kept in batches, that undo and redo work from. |
| Navigation, grid, pane | The three columns: the tree of places, the thumbnails, and the viewer. |
| Destination key | A digit bound to a folder; pressing it moves files there. |
| Scrub frames | Stills from a video, shown as the pointer moves across its thumbnail. |
| Drawing | A page in `docs/design/` that the interface is built from. |
