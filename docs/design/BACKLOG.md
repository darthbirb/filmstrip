# Design backlog

For contributors and agents drawing the next design pass. [All docs](../README.md).

What the next Claude Design pass should draw. Each entry is one issue and the fix recommended
for it; once the fix is drawn and built, the entry is deleted. An entry marked **DRAWN** has
been through a pass already and is waiting to be built, so it does not need drawing again.

An entry marked **DEFECT** is a fault in what a pass drew — a contradiction between two sheets, a
drawing that disagrees with what is already built, or a state that was never drawn at all. Defects
are drawn before anything else and nothing is built from a sheet that carries one: a surface built
from an incomplete drawing is built twice.

"The old drawing" is `old-drawing.html` in this folder. Where an entry borrows from it,
take its structure and behaviour, and fit its values to the current token sheet: Plex, Phosphor,
the blue focus ring, the in-pane mark.

Always update the existing sheets in place. A new drawing belongs on the sheet its subject
already lives on, never in a file of its own.

## Plainer words · DRAWN

#243. The strings the sheets carried wrong. Each is redrawn where it stood, and DESIGN.md "Words"
and Components › Words hold the names. Two reasons name an old string and change with the build:
DECISIONS.md "Right-click menus" and "Exporting a zip". The Remove Source question goes first.

One is a change of layout and not of words: a folder's "set 14 Jun 2025" moves from after Favourite
to after Status, in the band and in the pane, since it is the date the status was set and beside
Favourite it read as the favourite's.

## Keys where the act is · DRAWN

#227. Drawn in Components › Keys, and on every menu and tooltip in the sheets: which rows have a
key and which have none, how a key is spelled, and where it sits.

A key is shown only while pressing it would do what the row or the button does, to the same thing,
asked each time the menu opens or the tooltip shows; DESIGN.md "Words" has the rule. So a file's
Delete, Copy and Copy as Path, and the pane's tooltips for them, have theirs only while that file is
what `chosenFiles` in `src/app/keys.ts` would return, and Components › Keys draws the tile
right-clicked while others are checked, which has none of the three. F2 is on a tile's menu and a
tree row's, and off the ground's, the picture's, a strip frame's and the pane's ⋯, though a tile, the
picture and a frame share one `itemMenu`. Back to Cairo loses Esc while anything is checked. The
video plate has its keys only with the focus on the video or in it, and a clip among several has
none. The search field's offer hides its Tab while a row of the list is plated, which the app does
not do yet.

## The header in a narrow window · DRAWN

#228. Drawn in Artboards › The header, narrowing, at 1280, 1024, 800 and 640, and at 640 × 480 at
200%: what goes first, the … menu of the folders above, and the Details button after the name. It
adds two sizes, both on the token sheet: `header-name-min`, 4.5rem, the shortest the header cuts a
folder's name, and `bar-search-min`, 5rem, the narrowest the window bar's search field gets. DESIGN.md
"Components", Breadcrumb, still describes the header as built, with its chevron before the path: it
changes with the build.

## The first launch · DRAWN

#233. Drawn in Artboards › Sources, first, and in Components › Standing in for something: the grid
with no sources, its two ways in, the picker open, a folder refused, and the first source being
indexed. Two things the app does not do yet: a first source that is a sorting source opens the
Sorting Box, and the Sorting Box and the Trash stand quiet in navigation before there is any
source. It adds one size, on the token sheet: `first-way`, 14rem, the width of each of the two ways
in.

## A file that cannot be shown · DRAWN

#232. Drawn in Pane › A file that cannot be shown: the plate and its button, alone, in a set
and in a narrow pane, for a video and for a picture.

## A new folder while moving · DRAWN

#235. Drawn in Pane › A new folder from the picker: the row, the name in the tree, a name taken, a
name Windows does not take, a refusal, and the lines after it, after Undo and after Redo.

## A light theme that follows Windows · DRAWN

#247. Two values for every colour token, with the contrast of each pair, in Tokens › Colour, in both
themes; Contrast, measured; and Two themes, one list of names. The window, Settings with its Theme
row, first launch, a selection with its menu, and a question that cannot be undone are in Artboards
› F · In light, and the shapes and the tile's states in Components › In light. Theme is also on E ·
Settings. The light values stand once at the top of each of the three sheets, under
`[data-theme="light"]`: any board drawn in token names turns light with that attribute on it.

**How it is meant to be built**

- A theme is a value for every `--color-*` and for `color-scheme`, on the root as `data-theme`.
  No component asks which theme it is in. The attribute is there before the first paint.
- **System** is the default and follows `prefers-color-scheme` live. Light and Dark hold, and
  Tauri's window theme is set to match, so the frame agrees. The change is instant, with no fade.
- **The dark values are also a set of their own**, on `[data-theme="dark"]`, for the root while the
  pane is full screen and for whatever is laid over a picture. Both rules set `color` too, since an
  inherited colour has already been worked out from the other set. The speed list and the volume are
  inside the plate in the page, so they take the set with it.
- One token is new: `shade`, the shadow's colour.

**What in `src/` assumes a dark ground**

| Where | What |
| --- | --- |
| `styles/app.css` `--shadow-overlay` | Holds its own black, and Tailwind writes a shadow's value into the class, so overriding the variable does nothing: it has to name `var(--color-shade)`. |
| `styles/app.css` `:root` | `color-scheme: dark`, which also colours the native caret, fields and scrollbars. |
| `ui/Plate.tsx`, `ui/BadgeButton.tsx`, `ui/StepButton.tsx`, `ui/DragGhost.tsx` | `fg`, `fg-mid`, `line-control-hi` and `wash` on `veil`: dark ink on dark glass in light. They take the dark set. |
| `app/pane/VideoPlate.tsx` | The same, and its volume column: a pale `track` on `raised`. The dark set on the plate covers both, and `ui/Dropdown.tsx` where it is on a plate. |
| `ui/SelectBox.tsx` | A checked box is `in-pane`, which turns dark in light. The dark set keeps it white. |
| `ui/Thumb.tsx` | The scrub's line, fill and tick take the dark set. The in-pane ring and its plate do not. |
| `app/grid/FolderBand.tsx`, no cover | A hairline's token, `line-control-hi`, as a glyph's ink. It should be `fg-faint`. |
| `src-tauri/src/lib.rs` | The window is made with no background colour, so what shows before the page paints is not the theme's. |
| `styles/tokens.test.ts` | Reads the root in one theme, on four surfaces. The pairs are in Contrast, measured. |

The hatch, the washes, the scrim and the strip's fades are tokens throughout and need nothing. The
mark, `assets/mark.svg`, is a picture of its own colours and stays as it is in both.

**No dark value changes in this build but `focus`.** The token sheet's figures show where the dark
theme already falls short: `fg-dim` on `raised-hi`, under a hover and on the hatch, `danger` as words,
`on-plate-dim`, `on-danger` on `danger`, and `line-strong` on `inset`. Those have an issue of their
own, #463, and are not mended here. Light passes every one.

DECISIONS.md "The look" and DESIGN.md "Colors", "Overview", "Elevation & Depth" and "Components"
describe one dark palette, and change with the build: hover is one step toward the ink, not lighter,
and `wash` is not white.

## The focus ring stops using the danger red · DRAWN

#248. Drawn in Components › Focus, in both themes, and in every focus ring on the sheets. `focus` is
`#5f9bd1` in the dark and `#1d5fa3` in light: one token, with nothing else blue. The ring's shape is
as it was. It reaches 3:1 on every surface; it cannot on a plate or on a picture, so in three places
it moves:

- **A chosen option in a menu or a list** draws its plate in by `focus-width` and `focus-gap` while it
  has the focus, so the ring has the list's own surface on both sides.
- **A control laid over a picture** takes the inset ring, on the glass: `ui/BadgeButton.tsx`,
  `ui/StepButton.tsx` and the button in `ui/Plate.tsx`.
- **A button in the video plate** is `badge` tall and not the plate's height, the track and the speed
  included, so its ring falls on the glass.

`app/search/SearchField.tsx` draws its own outline rather than a `focus-ring` utility, from the same
token. A search that cannot be read keeps its `danger` ring, and a refused name its `line-danger` one.

The reason under a refused field is `danger` wherever the field is, as a name in the pane, a tag, a
label and a note have it today. `ui/Tree.tsx` alone says it in `fg-dim` and changes, with DESIGN.md
"Components", Tree row. It is drawn in Components › Focus and Right-click, and in Pane › A new
folder from the picker.

DECISIONS.md "The look" says the ring is the red of close, and DESIGN.md "Overview" that red is where
the keyboard is: both change with the build.

## Scrubbing a video's tile · DRAWN

A video's tile shows one frame.

Moving the pointer across a video's tile shows the frame at that point in the clip. Draw what
shows while it scrubs, a thin position line along the tile's foot and the time under the pointer
in the length plate, and what a video with no scrub frames shows, since they need ffmpeg.

## A scrubber for the grid · DRAWN

A large folder scrolls with a thin scrollbar, and reaching the middle of forty thousand pictures
is slow.

Consider the old drawing's scrubber: a 16px channel at the grid's edge with a square thumb, held
to jump anywhere; the position is the information. Investigate whether it replaces the
scrollbar or sits beside it. The pass that drew it recommends building the other ten first, and
only building this if the largest folders still feel unnavigable afterwards.

## Delete to the Recycle Bin, and restore from it · DRAWN

#192. Delete sends a file to the Windows Recycle Bin on its own drive, not into `data\trash`, and
the Trash lists what the library sent there. The Trash's limits, expiry and the too-large refusal
go. Replaces what Artboards › The Trash's limits drew for #70 and #186.

Drawn in Artboards › The Trash in the Recycle Bin:

- **Settings › Library › Trash** without its limits: the head with how many files the library
  has in the bin and their size, Empty Trash… in `danger`, and two lines under it on where a
  deleted file goes and what a drive with no bin does. Nothing in the Trash drops Empty Trash….
- **The foot for a file the bin refused**: alone, it stays where it was and the line says it may
  be too large for the bin or the bin off, with nothing deleted; in a set, the rest are one batch
  with Undo and the refused one is named.
- **Restore from the bin**: the Trash's restore banner gains a heading, Gone from the Recycle
  Bin, for a file emptied from the bin outside the app, with no row button; Retry only while a
  row under Still in the Trash could succeed. A taken name and a gone folder stay as The Trash,
  holding files draws them. One already back at its path counts as restored.
- **Reconciling** at launch and when the Trash opens: gone from the bin and not back, the row
  retires; back at its path, it is restored in the index.

Redrawn with it, by the owner's decision of 2026-11-15:

- **Removing a source**, in Artboards › Sources ("What removing does with its trashed files"):
  files the library already sent to the bin stay there. The question says how many of the
  source's files are in the Recycle Bin and that they stay there, out of the app; removing
  forgets their rows, sends nothing and so cannot be refused. An offline source's trashed files
  are in its own drive's bin and are counted from the index the same way. The sending bar and
  the refusal band go.
- **A backup restore that forgets rows**, in Artboards › Backups ("Restore… · a source added
  since"): the question names the source and counts its files in the Recycle Bin, which stay
  there; nothing is sent while restoring. "Not restored · the Recycle Bin cannot take a file"
  goes.
