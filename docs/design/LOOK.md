# The look

For contributors and agents building or drawing the interface. [All docs](../README.md).

Bold type, black outlines, and hard shadows on what can be pressed. The owner chose it in #475, which
lists the steps it is built in. `window.html` and `surfaces.html` draw it and `window.css` holds its
values. `docs/DESIGN.md` describes the app as it is built, so each step moves its part there.

The drawings settle how things look, not what the app does. Where one leaves out something the app
has, the app keeps it; where one shows something the app has not got, no step adds it unless its
issue says so.

## Themes

- **Dark** is the default: dark grey surfaces, so black lines show on them. **Light** and **Black**,
  a near-black one, are choices beside it, and **System** follows Windows, dark meaning Dark.
- **The greys are neutral**, never tinted.
- **Outlines, shadows and the edges of panels are black in every theme.** Never white, never grey.
  Two things are quieter: an unticked box in Settings or a question is outlined in grey so that it
  shows, and the line between the rows of a menu, a table or Settings is grey in Light and Black and
  near-black in Dark.
- **What lies over a picture is the same in every theme**: a video's length and controls, the star's
  plate, the box before it is ticked. Full screen's ground is black in every theme, and its
  bars take the theme's colours.

## What is raised

- **Only what can be pressed is raised**, by a 2px outline and a hard shadow of the same colour, down
  and to the right. Under the pointer it lifts a pixel; pressed, it goes down onto its shadow.
- **Nothing else looks raised.** A count, a heading or a message is flat, so none is taken for a
  button. A menu, a picker and Settings have a larger shadow because they lie over the window.
- **Pictures never move**, gain a shadow or grow under the pointer.
- **A button that cannot be pressed** loses its fill and shadow and keeps a faint outline.
- **Rows, menu options and links in a path** are flat, and take a grey ground under the pointer.

## Colour says what kind of act it is

| Colour | Means |
| --- | --- |
| Green | adds something: a source, a folder, a new tag; and the tick beside what has been done |
| Yellow | a favourite |
| Purple | a tag |
| Blue | moves or restores files, marks the ticked ones, and shows where the keyboard is |
| Orange | the picture the pane shows, and how far a video has played |
| Red | deletes, or removes for good; and what failed or was refused |

- **Everything else is grey.** The open folder, a chosen setting and a chosen option are a lighter
  grey (darker in Light) in bolder type, with no colour.
- **A colour never decorates**, and there is no accent colour. A new use of one fits its row above.
- **The pill that adds a tag or a label** stays grey, with a dashed outline, among the pills it adds.
- **On a button the colour fills it**, under near-black words. In a menu it colours the icon alone,
  in Light a darker shade that reads on white.
- **A mark on a picture is a colour**, never white or black. The picture in the pane has an orange
  ring and an eye, with no words. A ticked one has a blue ring and a blue box. One that is both keeps
  the orange ring and the blue box.

## Type and icons

Archivo for everything, in heavy weights, with figures that line up in columns. Paths and nothing
else are in IBM Plex Mono. Icons are Phosphor's bold ones on what does something, its filled ones for
a thing: a folder, a source, a star that is on.

| For | Size on line, weight |
| --- | --- |
| The place's name | 21 on 28, 800 |
| A dialog's name | 19 on 26, 800 |
| A panel's name, a menu's heading | 15, 800 |
| A source's heading | 14.5, 800 |
| A row | 14, 650; 800 when it is the open one |
| A button | 13 on 20, 700 |
| Other words | 13 on 20, 550 to 650 |
| An empty place's heading | 17, 800; 24 on 32 at first launch |
| Counts, details | 12 to 12.5, 600 to 650 |

**Between two figures stands a short faint upright line**, as in "384 files | 2.9 GB", never a
middle dot or a dash.

## Navigation

- **A folder's row is its name.** No count beside it, and never two figures with a slash, here or in
  any list of folders. The Sorting Box keeps one figure, the files waiting. An offline source says so.
- **Each source is a heading**: a bar across the whole panel in the grid's grey, its lines black, its
  name bold. It stays at the top while its folders scroll under it, until the next one pushes it out.
  Folders straight in a source take no indent.
- **The scrollbar has a column of its own** at the panel's edge behind a black line, there only when
  the list is longer than the panel, so a heading always ends at a line.
- **A folder's menu opens with what it holds**: its name, then "3 folders | 41 files", then
  "36,410 files in all | 277 GB". A folder with none inside says "384 files | 2.9 GB". A source is
  marked Source, and an offline one says the figures are from when it was last seen.
- **That menu holds what is used often**: Show in Pane, Search in Folder (Search in Source
  on a source), Show in Explorer; New
  Subfolder, Favourite, Export…; Rename, Move to…, Delete. A source has Remove Source, alone at the
  end, in place of the last two. Select Everything Inside and Assign Key… are not in it; keys are set
  in Settings. Paste, when there is something to paste, Refresh, and a source's Manage Sources are
  not drawn and stay.
- **The header above the grid** says "384 files", or "41 here | 36,410 in all" when the folder has
  folders in it.

## The filmstrip and scrollbars

- **Previous and Next stand either side of the strip**, not over it, and cannot be pressed at its
  ends. Under it is a slim scrollbar, its ends fade, and the wheel runs it.
- **A scrollbar is a rounded thumb with a black outline**, on no track and with no arrows, one shade
  on under the pointer and another while it is dragged.

## Motion

- What changes eases into place: a ring grows in when a picture is ticked or shown, the eye and the
  star grow in with it, a chosen option's ground slides across, a theme cross-fades.
- The durations are the app's own: 120ms, 180ms and 220ms, on `--ease-out`. The tick, the eye and the
  star alone grow a little past their size and settle, on `--pop` in `window.css`.
- The strip glides to the picture after a click and jumps for the keyboard. The grid never animates
  its layout.
- Under reduced motion everything changes at once.

## What every step is held to

- Words at 4.5:1 and marks that carry meaning at 3:1, in all three themes.
- At rest, under the pointer, pressed, with the keyboard on it, and unable to be pressed.
- The narrowest window the app allows, and text at 200%.
