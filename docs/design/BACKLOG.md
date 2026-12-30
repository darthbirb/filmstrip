# Design backlog

For contributors and agents drawing the next design pass. [All docs](../README.md).

What is still to be drawn, and what is drawn and still to be built. Each entry is one issue and what
is recommended for it; once it is built, the entry is deleted. An entry marked **DRAWN** needs no
drawing: what it says here is the drawing, in words, and it is built from that in the new look
(`LOOK.md`).

An entry marked **DEFECT** is a fault in what a pass drew: two drawings that contradict each other,
one that disagrees with what is already built, or a state that was never drawn. Defects are drawn
before anything else, and nothing is built from a drawing that carries one: a surface built from an
incomplete drawing is built twice.

A new drawing goes in `surfaces.js`, beside what it belongs with, and takes its values from
`window.css`.

## Plainer words · DRAWN

#243. DESIGN.md "Words" has the names and the rules. These strings do not follow them yet. The Remove
Source question goes first, since it understates what is lost.

| Where | Says now | Is to say |
| --- | --- | --- |
| The Remove Source question | The folder stays on disk. Its tags and notes are lost. | The folder and its files stay on disk. What you added to them in Filmstrip is lost: tags, labels, notes, statuses, favourites, covers and destination keys. |
| An offline source, in the totals at the foot | Archive is offline. Its 6,120 files are counted from the last walk, 3 Oct 2025. | Archive is offline. Its 6,120 files were last indexed on 3 Oct 2025. |
| The same, indexed today | …the last walk, today. | …were last indexed today. |
| The line after a tag comes off a set | Took felucca off 12 files. | Removed felucca from 12 files. |
| The end of a line for an act finished in part | The other 2 are in the banner. | 2 stayed in Cairo. |
| The same, from several places | The other 2 are in the banner. | 2 stayed where they were. |
| The end of a copy's line, files brought in | The other 2 are in the banner. | 2 were not copied. |
| The end of a delete's line, files left on a drive with no Recycle Bin | The other 2 are in the banner. | 2 were not moved. |
| The end of an export's line | The other 2 are in the banner. | 2 were left out. |
| The end of a folder's line, the folder kept by files that stayed | Lisbon is in the banner. | 3 stayed in Lisbon. |
| The banner of a folder that stayed | Lisbon could not go. Its 214 files are in Inbox. | Lisbon could not be deleted. Its 214 files are in Inbox. |
| The same, stopped partway | 211 of Lisbon’s 214 files are in Inbox. Lisbon stayed. | 211 of Lisbon’s 214 files are in Inbox. Lisbon could not be deleted. |
| The question on a folder with files | Lisbon holds 214 files | Lisbon holds 214 files. Where should they go? |
| The same, with no sorting source | Lisbon holds 214 files | Lisbon holds 214 files. Delete them too? |
| Its box | Always Move to the One I Choose | Move Without Asking Next Time |
| The same question, on a drive with no Recycle Bin | USB Drive (E:) has no Recycle Bin. Deleting it permanently deletes its files, 3.1 GB, and Undo cannot bring them back. | USB Drive (E:) has no Recycle Bin. Its 214 files, 3.1 GB, will be deleted permanently. Undo cannot bring them back. |
| An export's name already taken | Filmstrip never replaces a file. Trips.zip is already in Exports. | Trips.zip is already in Exports. Choose another name. |
| How an export names its files | From Folders | Folder and Date |
| The question that restores a backup | …favourites, keys and the undo journal go back to then. | …favourites and destination keys go back to then, and Undo forgets what came after. |
| A row's menu in Settings › Tags | Rename…, Rename Label Key…, Rename Value… | Rename Tag, Rename Label Key, Rename Value |

What the Remove Source question adds after its warning stays as it is: "Its 2 files in the Recycle Bin
stay there, out of the app." So does what a restore's adds.

DESIGN.md "Components" has "Lisbon stayed." for the banner of a folder's delete that found files gone,
and changes with it. Two reasons name an old string and change with the build too:
DECISIONS.md "Right-click menus" has the box's, and DECISIONS.md "Exporting a zip" has From Folders.

One is a change of layout and not of words: a folder's "set 14 Jun 2025" moves from after Favourite
to after Status, in the band and in the pane, since it is the date the status was set and beside
Favourite it reads as the favourite's.

## A new folder while moving · DRAWN

#235. The picker makes a folder that is not there yet, and moves the files into it in one act. It
opens from Move to…, a folder's Move to…, Restore to… and a destination key, and each has it.

**The row.** New Folder in Lisbon…, `plus` in `add-ink`, `control` tall between the filter field and
the list, and it does not scroll with the list. It names the folder the keyboard is on: the arrows or
the filter's best match choose the parent, a source included. A long name is cut and its tooltip has
it whole. The picker still opens with its first folder lit, so Enter alone still moves there. Up from
the first folder reaches the row, which keeps the name it had, on `chosen` as any lit row is; Enter
starts the name, Down goes back.

**Its own way in for the pointer**, since a click on a folder moves there: under the pointer a
folder's row, a source's heading included, ends in a small glyph button holding `plus`, tooltip "New
Folder in Trips", in place of the quiet words at its end, on the current folder's row too.

**The name is typed in the tree**, on a row of its own inside its parent, in the field New Subfolder
has in navigation. The parent opens if it was shut and the list scrolls to the field. It holds "New
folder", or "New folder (2)" where that is taken, all of it selected. Under it, in the push-down a
taken name has: "Enter makes it and moves 3 files in."

| Picker for | The line |
| --- | --- |
| files | Enter makes it and moves 3 files in. |
| a folder | Enter makes it and moves Lisbon in. |
| Restore to… | Enter makes it and restores 3 files to it. |
| a destination key | Enter makes it and gives it key 3. |

**What is refused** is said on that line as it is typed, the field's outline `danger-ink`, and Enter
does nothing until the name changes:

- a name already there: "Trips already has a folder named Lisbon.";
- a name Windows does not take: "A name cannot contain “:”.", one character at a time. An empty name
  says nothing and Enter waits. A full stop or a space at the end is dropped, as Explorer drops it;
- Windows refusing the folder: "Could not create Khan in Trips. Permission denied." The picker stays
  open with the name as typed, and no file has moved.

**A filter that finds nothing** keeps the row, and its words become the name: New Folder “khan” in
Lisbon… over Nothing Matches “khan”. The row is lit, being the only one left, and the parent is the
last folder that was. Enter puts khan in the field, still to be confirmed.

**Where none can be made** the row stays in place and cannot be pressed: in a source that is away,
its tooltip "Archive Is Offline", and, moving a folder, on that folder and all below it. No glyph
button comes on those rows.

**Keys.** Enter makes the folder, moves the files and closes the picker. Esc drops the name and goes
back to the parent, the picker still open; a second Esc closes it. A click on another folder moves
the files there as ever, and nothing is made.

**It is one act**: one line at the foot, one Undo, one Redo. The lines are the two acts' own,
joined, for a folder, Restore to… and a destination key as for files:

| After | The line |
| --- | --- |
| the act, and its redo | Created Khan in Trips and moved 3 files to it. |
| one file | Created Khan in Trips and moved nile.jpg to it. |
| Undo | 3 files are back in Cairo. Khan is gone from Trips. |
| Undo, with something else in Khan since | 3 files are back in Cairo. Khan holds other files, so it stayed in Trips. |

The grid stays where it is, and Khan heads Recent the next time the picker opens. Where some files
cannot follow, the folder is made, the rest go and the banner is the move's own: "2 of 3 files moved
to Khan". Where none can, the folder is taken away again.

## A scrubber for the grid · DRAWN

#72. A large folder scrolls with a slim scrollbar, and reaching the middle of forty thousand pictures
with it is slow. This one is to consider, not to do: build it only if the largest folders still feel
unnavigable once the rest is built.

A channel 16px wide at the grid's edge, there only when the folder is more than a screenful, in place
of the scrollbar and never beside it, since two tracks at one edge answer one question twice. Its
thumb is as wide as the channel and square, its length what is on screen, never under 28px, and its
position where you are. At rest the thumb shows alone; under the pointer the channel takes a ground;
a press anywhere jumps there. Held, a plate beside the thumb says the date and the file's number:
"June 2024", an upright line, then "18,240". The thumb takes the scrollbar's own colours and black
outline (LOOK.md "The filmstrip and scrollbars").

Not drawn: paging by keyboard, the wheel and touch, which replacing the scrollbar means owning.
