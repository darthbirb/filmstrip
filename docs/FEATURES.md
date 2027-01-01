# Features

For anyone asking what the app can do today. [All docs](README.md).

Every capability Filmstrip has or is to have, and whether it is built yet.

**The four states.** **Built** — it works in the app. **Drawn** — an entry in
`docs/design/BACKLOG.md` marked DRAWN, waiting to be built. **Backlogged** — an entry there waiting
to be drawn. **Not started** — neither.

## The library

| Capability | State | Where |
| --- | --- | --- |
| Register a folder as a source | Built | `add_source`, and both doorways |
| Say what to do first, with no sources | Built | the grid's two ways in, each saying what its kind is for; the first source added opens by itself: DECISIONS.md "Places, not queries" |
| Several sources at once, library and sorting | Built | `list_sources`, `set_source_kind` |
| Rename a source | Built | `rename_source`, in Settings and on its tree row; whatever shows the source reads it again |
| Remove a source, leaving the folder alone | Built | `remove_source`; its trashed rows are forgotten and their files stay in the Recycle Bin, so nothing is sent |
| Reveal a source in Explorer | Built | `reveal_source` |
| Remember the interface's own state | Built | `ui_preferences` |
| Back up the index beside it, at launch once a day and by hand, the newest kept | Built | `list_backups`, `back_up_now`, `set_backups_kept`, `launch_backup_refusal`; DECISIONS.md "Backing up the index"; SQLite's online backup while the app runs, never a copy of the file, and the number kept is a setting |
| Restore the index from a backup | Built | `restore_backup`, on the backup's row in Settings › Backups; the Trash stays as it is now, and undo stops at the restore. A trashed file the restore forgets, from a source added since, stays in the Recycle Bin, as a removed source's do |
| Say why a launch failed | Built | a native message box before the app exits, never a silent exit; a migration refused by two names that fold together names them: DECISIONS.md "A launch that fails says why" |
| First-import review, then a move | **Left out on purpose.** A folder is read where it stands, so there is nothing to review and nothing to move. |

## Reading what is there

| Capability | State | Where |
| --- | --- | --- |
| Walk every source in the background | Built | `start_index`, the job queue; a directory it cannot read, or a drive lost mid-walk, retires nothing, hidden or system entries are never read, and a rename, move or delete waits for one directory of it, never the whole walk: DECISIONS.md "A walk only judges what it read" |
| Report progress | Built | the foot's indexing line, and in Settings › Sources the row of the source the walk is reading |
| Report per-file failures, each by its path and reason, and retry them | Built | the notices above the grid, with Show in Explorer |
| Thumbnails for pictures | Built | `thumb` jobs |
| Thumbnails for video, through ffmpeg | Built | the ffmpeg in `tools\` beside the app, else one on PATH |
| Read a file's shape, dates and length | Built | `probed_at`, `captured_at` |
| Scrub frames for a video's tile | Built | `scrub` jobs, the grid's video tiles |

## Folders

| Capability | State | Where |
| --- | --- | --- |
| The tree, and a folder's children | Built | `folder_children`: each row a name alone, each source a heading that stays at the top while its folders scroll; the Sorting Box says how many files wait, and a source that is away says offline |
| Reveal a folder in Explorer | Built | `reveal_folder`, its row's menu |
| Read one folder again | Built | `read_folder_again`, its row's menu; on the Sorting Box's, each of its sources that can be read |
| A folder's own details | Built | `folder_detail`, the band under a folder's header |
| Create a folder | Built | `create_folder`, New Subfolder on a folder's and a source's menu, a row already in its name field |
| Move a folder | Built | `move_folder`, across drives too; Move to… on its menu, its own branch not a choice, or into a folder made on the way |
| Delete a folder, choosing what happens to what is inside | Built | `folder_to_delete`, `delete_folder`, `folder_file_count`; asks in a banner, and Settings › Sources keeps the answer; an answer covers only the files its question counted, and asks again once the folder holds another; one whose files go to the Recycle Bin, more than ten of them, is a job with its line and Cancel, `cancel_delete`: DECISIONS.md "Background work"; Retry on one that stayed asks again once it holds a file its delete was not asked about, and one stopped part-way says what went and why: DECISIONS.md "Right-click menus" |
| Rename a folder, on disk | Built | `rename_folder`, in its tree row, F2 on it, a name already there said under it, as in New Subfolder, and a name Windows would not take, for a character in it, for being one it keeps, as CON, or for its length, refused there with why rather than changed |
| A folder's cover | Built | `folder_cover_choices`, `set_folder_cover`, the pencil on the band's cover, which takes only a live picture at or below the folder; the first picture stands in while none is chosen |
| A folder's status, notes, favourite | Built | favourite: `set_folder_favorite`, `favourite_places`, a group of its own in navigation and in the band; status: `set_folder_status`, the band's segmented group; notes: `set_folder_note`, written in the band |
| A folder's labels and tags, inherited by everything under it | Built | `add_folder_tag`, `set_folder_label`, `remove_folder_tag` and their offers, the band's Add Tag… and Add Label…; one value per key, and a key given once down a branch, refused above a folder that holds it as below one; where a move, or undoing a delete, brings two together, the nearest folder's; items inherit labels, and never own one |
| What a folder holds, and its size | Built | `folder_holds`: its folders and files, then every file below and what they weigh, over the options of its menu, which opens before the size is read; the header above the grid says the files in words |

## Items

| Capability | State | Where |
| --- | --- | --- |
| List a folder's items | Built | `folder_items` |
| An item in full | Built | `item_detail`, the pane |
| The Sorting Box's items | Built | `sorting_items` |
| Favourite an item | Built | `set_item_favorite`; its tile in the grid wears a star |
| Reveal, open, copy the file | Built | the pane's bar |
| Sort by key and direction, random order held steady | Built | `folder_items`, `sorting_items` and `search` take the order; the grid's header chooses it per kind of place |
| Make a folder while moving | Built | `fill_new_folder`: New Folder in the picker for files, a folder, Restore to… and a destination key, its name typed in the tree; the folder and what goes in it one act with one line, Undo and Redo: DECISIONS.md "A new folder while moving" |
| Move items between folders | Built | `move_items`, Move to… on the pane's bar and a file's menu; a name already taken is reported, never changed; between drives a job with its line and Cancel, `cancel_move`: DECISIONS.md "Undo"; the pane's file moved out of its place moves the pane on, as after a delete |
| Delete items to the trash | Built | `trash_items`, Delete on the pane's bar and a file's menu, sending each file to the Windows Recycle Bin on its own drive through `fs::recycle`; one the bin will not take stays where it was, said at the foot, and one never handed to it, its path too long for the shell or its drive refusing the hard link the send holds it by, stays with that reason in the banner; a fixed exFAT or FAT32 drive, with a bin but no hard links, sends on the shell's word that each file goes to the bin; undo takes an item back out of the bin; one already in the Trash when a delete reaches it is passed over; more than ten files are a job with its line and Cancel, `cancel_delete`, which goes on at the next launch and takes only the files it was chosen for: those no longer in the library are counted, and one given a removed file's id, changed or replaced while the app was closed, or on another drive put in since stays: DECISIONS.md "Background work" |
| Rename a file, on disk | Built | `rename_item`, the pane's Name row, F2 on a tile; a name already taken is refused, and so is one holding a character Windows refuses, which the field names; Enter or Escape gives the focus back to what opened the field: DECISIONS.md "The pane" |
| Paste files in, and take an OS drop | Built | `paste_files`, `drop_files`: Paste on a folder's, a source's and the Sorting Box's menus, on the rows and on the grid's ground, Ctrl+V, and a drop from Explorer on a row or a folder's grid, the tree scrolling near its edges; a copy as a job with Cancel, a name taken refused, never changed; undo sends what came in to the Trash, and on a drive with no Recycle Bin leaves it and lets the act go |
| Copy an item's path | Built | `copy_item_paths`, Copy as Path in a file's menu, a set's and the pane's ⋯; one path to a line |
| Counts: unsorted, trashed, totals, arrival duplicates | Partly | `library_totals`, one query: the foot says what the library holds and weighs, and opens its totals by kind with the Sorting Box, the Trash and the sources, any offline named; arrival duplicates wait for duplicate detection |

## The pane

| Capability | State | Where |
| --- | --- | --- |
| Show the item that was clicked, and keep it | Built | |
| Show each file while arrowing through the grid | Built | #485, while the pane is open and holds one file or none; a key held shows only its first file and the one it stops at: DECISIONS.md "The grid" |
| Details, and the tags on an item | Built | |
| A filmstrip of the place it came from | Built | #225, Previous and Next either side of it and a scrollbar under it, gliding after a click and jumping for a key; Left and Right step it and Home and End go to its ends wherever the focus is in the pane, and anywhere in full screen; DECISIONS.md "The pane" |
| Full screen | Built | #245, #488, Windows' own: the picture alone on black, its bars in over it with the pointer near an edge or the keyboard on a button; F11 goes in and out, Esc out: DECISIONS.md "Full screen" |
| Zoom and pan a picture | Built | DECISIONS.md "The pane" |
| Video playback | Built, on a plate of its own | DECISIONS.md "The pane"; volume and mute are saved preferences |
| Say when a file cannot be shown | Built | #232, Can’t Play Here or Can’t Show Here on the file's still, with its extension and Open with Default App; the words alone in a set; tried again once the file changes: DECISIONS.md "The pane" |
| Frame steps, a named speed set and the volume | Built | #68, `,` `.` step a frame of the probe's rate, `<` `>` along 0.5× to 2×, Space plays, `M` mutes; a file probed before the rate was read has no steps |
| Several items at once, scaled to fit together | Built | #66, dragging files onto the pane adds them, twelve at most, at one scale in the rows that draw them largest; × takes one out, a click or Escape returns to one; videos loop muted, every one playing while the machine keeps time with them and the ones added last paused while it falls behind, one at a time with sound at the saved volume |
| A folder shown in the pane rather than an item | Built | #67, its own thing, not a second mode: Show in Pane heads a folder's, a source's and a search's folder card's menu, offline too; its cover, name and files, the band's rows as its details, Open, Show in Explorer and the folder's menu on the bar, and a strip of its own files; DECISIONS.md "A folder in the pane" |
| Tiled compare and multi-view panes | **Left out on purpose.** The pane has one mode. |

## Tags and labels

| Capability | State | Where |
| --- | --- | --- |
| An item's effective tags, inherited live | Built | `item_tags`: its own as added, then each folder's from the source down |
| Add or remove a tag on an item | Built | `add_item_tag`, `remove_item_tag`, Add Tag… in the pane's details, the band's own control; an item owns tags only, never a label, and what it inherits comes off only at its folder; a tag may be several words, kept lowercase with one space between them |
| A folder's inherited tags | Built | `folder_detail`, in path order in the band, each where it is nearest |
| What a selection's tags cover | Built | `selection_tag_coverage`, `add_items_tag`, `remove_items_tag`; Tag… on the selection bar and the set's menu: each tag on all, on some with the count, or from which folder; added to every checked file that lacks it, or a file's own taken off every file that has it, each as one batch with the Line and Undo |
| The vocabulary, with counts; rename, merge and delete a tag | Built | `list_tags`, `rename_tag`, `merge_tags`, `delete_tag`, and the same for a label's keys and values; Settings › Library › Tags, sorted by its headings and filtered as you type, a click on a chip searching; each act one batch with the Line and Undo, Ctrl+Z in the section; a key merge refused where a branch would hold it twice. A folder's name is listed but only its hand-given uses change |

## Search

| Capability | State | Where |
| --- | --- | --- |
| A query language, compiled to SQL over an FTS index | Built | `read_query`, `search`, `item_fts` and `folder_fts`; typed in the bar, its terms shown as chips, Ctrl+F; a path starts at a source, and `is:sorting` finds the Sorting Box |
| A page of results | Built | a place of its own: matched folders as cards before the files, each file saying where it lives; the whole list at once, as every place is |
| Folders and tags offered as controls that write the query | Built | a search starts everywhere and where you stand is offered, one click away or one Tab once something is typed, and Search Everywhere removes it; a list under the field offers folders, tags and labels for the word being typed (`search_suggestions`); the pane's labels and tags search on a click and add on Ctrl+Click; Search in Folder and Search in Source on their menus; a matched folder's glass scopes the search to it; the syntax is the fallback |

## Selecting, triage and the trash

| Capability | State | Where |
| --- | --- | --- |
| Select in a grid, and act on the selection | Built | a box on each tile, Ctrl and Shift with a click, the keyboard, each tile told to a screen reader as its place among the files and checked or not; a bar at the grid's foot with Favourite, Tag…, Move to…, Copy and Delete, or Restore in the Trash; Delete, Ctrl+C and Ctrl+Shift+C act on the set, else the pane's file; held, Delete and the digits act once, and a second Delete or move of files still going sends nothing: DECISIONS.md "One press, one act" |
| Move a selection somewhere | Built | the bar's Move to…, or dragged onto a row in navigation; one batch undone as one |
| Destination hotkeys | Built | `destination_keys`, `set_destination_key`, `remove_destination_key`; the digits 1 to 0, bound and shown in Settings › Destination Keys, a press moving the set or the pane's file |
| The trash as a place, in the Recycle Bin | Built | `trash_listing`, `library_totals`: newest first under a heading per day, each tile saying where it came from, counted in its header and in Settings › Trash. `look_in_bin` once the window has opened and as the Trash opens retires what was emptied from the bin outside the app, Ctrl+Z passing over it and the foot's line losing Undo for an act that left with it, and restores what was put back from Explorer, except on an exFAT or FAT32 drive, where it takes such a file for emptied. On a drive with no Recycle Bin, Delete asks first (`binless_items`, `folder_to_delete`, `delete_for_good`): the rest of the selection goes to the bin with Undo, the asked files go outright with none, more than ten of them as a job with its line and Cancel, which goes on at the next launch, counting the files no longer in the library and leaving any changed or replaced meanwhile, and a folder's Delete Files Permanently takes its files and then the folder. Files on another drive put in at the letter since the question stay, and the foot or the banner says so. A folder's delete that goes on at the next launch takes only what the folder held when it was asked, whichever way its files go |
| Restore from the trash, or restore to another folder | Built | `restore_items`, journalled, taking the file out of the Recycle Bin; Restore and Restore to… on a trashed file's bar and menu, refused into the banner, a file emptied from the bin under Gone from the Recycle Bin |
| Empty the library's files from the Recycle Bin, which cannot be undone | Built | `trash_to_empty`, `empty_trash`: Empty Trash… in Settings › Trash asks first, then deletes for good each file it counted, found again in the bin by what it is, and nothing else in the bin; one no longer there or that would not go is skipped and said at the foot, one it cannot finish never stops the rest, each that stayed is listed in the banner with why, and Ctrl+Z passes over what went; a job whose line at the foot and Settings' head count it, with no Cancel |

## Export and undo

| Capability | State | Where |
| --- | --- | --- |
| Export a folder's subtree or a selection as a zip, as a job | Built | `export_plan`, `pick_export_zip`, `start_export`, `cancel_export`; DECISIONS.md "Exporting a zip"; renaming the files or keeping their own names is chosen at export |
| An undo journal that survives a restart | Built | `journal`, DECISIONS.md "Undo"; the line at the foot of navigation, Ctrl+Z; the newest 1,000 acts kept, older ones pruned at launch |
| An act that fails says what and why | Built | at the foot, in the Band, and at Settings' foot while it is open; a note keeps its text, a tag its field, and an index that will not open says so in navigation with Retry: DECISIONS.md "Acts say why they failed" |
| Undo the last batch, or a named one | Built | Ctrl+Z takes the last, the line's Undo its own batch; an undo that fails names its act and why in the Band and keeps Undo, `act_to_undo`; one that moves files back between drives is a job with its line and Cancel, `cancel_move`, a row to a turn, the rest still undoable once cancelled: DECISIONS.md "Background work"; no list of batches yet |
| Redo what an undo took back | Built | `redo_last`, `redo_batch`, `act_to_redo`, `can_redo`: Ctrl+Y and Ctrl+Shift+Z, and Redo on the line after an undo and on the tags screen's; the last undone first, an undo on the queue counted from when it was asked, until a new act is journalled or a file is deleted for good, when the line drops its Redo; one that moves files between drives again is a job with its line and Cancel, `cancel_move`, a row to a turn, the rest still the redo's once cancelled: DECISIONS.md "Background work"; a redo a newer act stopped counts what went and says so, in the banner too when rows stayed, without Retry; what cannot go again is in the banner with Retry, and a failed redo names its act in the Band with Redo, on the tags screen too: DECISIONS.md "Undo" |

## The interface

| Capability | State | Where |
| --- | --- | --- |
| Three panels, splitters, folding, the rail | Built | |
| The app's own window chrome | Built | |
| A smallest window that fits half the screen | Built | `set_interface_size`, `window.rs`: follows the interface size, Windows' text size and the screen, and grows a window that is under it: DECISIONS.md "The smallest window" |
| System, Dark, Light and Black themes | Built | `dress_window`, Settings › Appearance; Dark until another is chosen, in place before the window shows, System following Windows as it changes: DECISIONS.md "The look" |
| Settings | Built, with Appearance, Sources, Destination Keys, Tags, Backups and Trash in it | |
| The app's own right-click menus | Built | on a tile, a set of checked tiles, a frame, the pane's picture, a folder and a source, every verb included, each row ending in its key while the key would do the same: DECISIONS.md "Right-click menus" |
| A scrubber for very large folders | Drawn | to be built only if the largest folders still feel unnavigable |
| Compression review, duplicate detection, a storage screen | Not started | PRODUCT.md "Later" |
