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
joined, for a folder and Restore to… as for files. Giving a folder a key says no line and is not
undone, so for a destination key only the new folder's is left, "Created Khan in Trips.":

| After | The line |
| --- | --- |
| the act, and its redo | Created Khan in Trips and moved 3 files to it. |
| one file | Created Khan in Trips and moved nile.jpg to it. |
| Undo | 3 files are back in Cairo. Khan is gone from Trips. |
| Undo, with something else in Khan since | 3 files are back in Cairo. Khan is not empty, so it stayed in Trips. |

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
