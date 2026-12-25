---
version: alpha
name: Filmstrip
description: A quiet, dense Windows surface for looking at your own pictures. Warm neutral chrome, no accent, colour kept for what it means.
colors:
  well: "#0e0e0e"
  ground: "#141414"
  panel: "#1b1b1b"
  inset: "#1f1f1f"
  raised: "#242424"
  raised-hi: "#2e2e2e"
  plate: "#b9b6b0"
  hatch: "#3c3a37"
  hatch-alt: "#333130"
  line: "#262626"
  line-control: "#303030"
  line-control-hi: "#3a3a3a"
  line-strong: "#6b6863"
  line-danger: "rgb(194 90 74 / 0.45)"
  danger-wash: "rgb(194 90 74 / 0.1)"
  danger-tint: "rgb(194 90 74 / 0.16)"
  fg-hi: "#f4f3f1"
  fg: "#eceae7"
  fg-mid: "#a8a5a0"
  fg-dim: "#908c86"
  fg-faint: "#5c5a56"
  on-plate: "#17181a"
  on-plate-dim: "rgb(23 24 26 / 0.62)"
  on-plate-wash: "rgb(23 24 26 / 0.14)"
  focus: "#c25a4a"
  in-pane: "#f2f2f2"
  on-mark: "#141414"
  wash: "rgb(255 255 255 / 0.09)"
  veil: "rgb(10 10 10 / 0.82)"
  scrim: "rgb(10 10 10 / 0.55)"
  track: "rgb(242 242 242 / 0.28)"
  track-ring: "rgb(242 242 242 / 0.18)"
  box: "rgb(10 10 10 / 0.5)"
  box-line: "rgb(242 242 242 / 0.9)"
  box-line-quiet: "rgb(242 242 242 / 0.55)"
  danger: "#c25a4a"
  danger-press: "#a94f41"
  on-danger: "#f2f2f2"
typography:
  title:
    fontFamily: IBM Plex Sans
    fontSize: 1.0625rem
    lineHeight: 1.5rem
    fontWeight: 600
    letterSpacing: -0.02em
  row:
    fontFamily: IBM Plex Sans
    fontSize: 0.875rem
    lineHeight: 1.25rem
  ui:
    fontFamily: IBM Plex Sans
    fontSize: 0.8125rem
    lineHeight: 1.25rem
  small:
    fontFamily: IBM Plex Sans
    fontSize: 0.75rem
    lineHeight: 1rem
  eyebrow:
    fontFamily: IBM Plex Sans
    fontSize: 0.6875rem
    lineHeight: 1rem
    fontWeight: 600
    letterSpacing: 0.12em
  micro:
    fontFamily: IBM Plex Sans
    fontSize: 0.625rem
    lineHeight: "1"
    fontWeight: 600
  key:
    fontFamily: IBM Plex Mono
    fontSize: 0.6875rem
    lineHeight: "1"
  wordmark:
    fontFamily: Archivo
    fontSize: 0.875rem
    lineHeight: 1.25rem
    fontWeight: 800
    letterSpacing: -0.035em
  glyph-small:
    fontFamily: Phosphor
    fontSize: 0.75rem
    lineHeight: "1"
  glyph:
    fontFamily: Phosphor
    fontSize: 0.9375rem
    lineHeight: "1"
  icon:
    fontFamily: Phosphor
    fontSize: 1.125rem
    lineHeight: "1"
  glyph-large:
    fontFamily: Phosphor
    fontSize: 2rem
    lineHeight: "1"
rounded:
  mark-badge: 5px
  thumb: 3px
  badge: 6px
  nested: 8px
  control: 10px
spacing:
  caption: 2.25rem
  caption-button: 2.875rem
  mark: 1.125rem
  toolbar: 2.75rem
  rail: 2.75rem
  foot: 2.25rem
  progress: 0.1875rem
  track-gap: 0.25rem
  splitter: 0.25rem
  grip: 1.625rem
  grip-width: 0.125rem
  bar-field: 1.75rem
  bar-search: 36rem
  bar-search-min: 5rem
  header-name-min: 4.5rem
  row: 2.125rem
  row-inset: 0.5rem
  row-gap: 0.1875rem
  indent: 1.75rem
  chevron: 1.25rem
  control: 2rem
  volume: 8.875rem
  chip: 1.625rem
  chip-remove: 1.125rem
  badge: 1.25rem
  mark-badge: 0.875rem
  tile-gap: 0.375rem
  tile-inset: 0.5rem
  heading: 1.5rem
  tile-caption: 1.3125rem
  count: 3.25rem
  row-action: 4.25rem
  head-progress: 6rem
  ghost-thumb: 1.5rem
  card: 17rem
  card-cover: 5rem
  card-cover-height: 3.75rem
  band-cover: 9rem
  band-cover-height: 6.75rem
  cover-choice: 3.25rem
  strip: 6rem
  strip-inset: 0.375rem
  strip-step: 1.5rem
  strip-step-height: 3.25rem
  strip-fade: 3rem
  pane-set-least: 2.25rem
  pane-set-least-long: 4rem
  menu: 14rem
  dialog: 41rem
  dialog-height: 27rem
  dialog-rail: 12rem
  note: 34ch
  first-way: 14rem
components:
  window-bar:
    backgroundColor: "{colors.panel}"
    height: "{spacing.caption}"
  wordmark:
    textColor: "{colors.fg}"
    typography: "{typography.wordmark}"
  caption-button:
    textColor: "{colors.fg-mid}"
    typography: "{typography.glyph}"
    width: "{spacing.caption-button}"
    height: "{spacing.caption}"
  caption-button-hover:
    backgroundColor: "{colors.raised-hi}"
    textColor: "{colors.fg}"
  caption-button-close-hover:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-danger}"
  caption-button-open:
    backgroundColor: "{colors.raised-hi}"
    textColor: "{colors.fg}"
  panel:
    backgroundColor: "{colors.panel}"
  panel-header:
    height: "{spacing.toolbar}"
  panel-caption:
    textColor: "{colors.fg-dim}"
    typography: "{typography.eyebrow}"
  splitter-grip:
    backgroundColor: "{colors.line-control}"
    width: "{spacing.grip-width}"
    height: "{spacing.grip}"
  glyph-button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg-mid}"
    typography: "{typography.icon}"
    rounded: "{rounded.control}"
    size: "{spacing.control}"
  glyph-button-hover:
    backgroundColor: "{colors.raised-hi}"
    textColor: "{colors.fg}"
  glyph-button-disabled:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.fg-faint}"
  tree-row:
    textColor: "{colors.fg-mid}"
    typography: "{typography.row}"
    rounded: "{rounded.control}"
    height: "{spacing.row}"
  tree-row-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg}"
  tree-row-selected:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
  tree-row-count:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg-mid}"
    typography: "{typography.small}"
    rounded: "{rounded.badge}"
    height: "{spacing.badge}"
  tree-row-count-selected:
    backgroundColor: "{colors.on-plate-wash}"
    textColor: "{colors.on-plate}"
  tree-rule:
    backgroundColor: "{colors.line}"
  panel-foot:
    textColor: "{colors.fg-dim}"
    typography: "{typography.small}"
    height: "{spacing.foot}"
  panel-foot-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg-mid}"
  panel-foot-open:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg-mid}"
  progress-track:
    backgroundColor: "{colors.raised}"
    height: "{spacing.progress}"
  progress-fill:
    backgroundColor: "{colors.plate}"
  rail-button:
    textColor: "{colors.fg-mid}"
    typography: "{typography.icon}"
    rounded: "{rounded.control}"
    size: "{spacing.control}"
  rail-button-selected:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
  rail-badge:
    backgroundColor: "{colors.raised-hi}"
    textColor: "{colors.fg}"
    typography: "{typography.micro}"
    rounded: "{rounded.mark-badge}"
    height: "{spacing.mark-badge}"
  rail-badge-selected:
    backgroundColor: "{colors.fg}"
    textColor: "{colors.on-plate}"
  notice:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
  notice-warning:
    textColor: "{colors.danger}"
    borderColor: "{colors.line-danger}"
  breadcrumb-step:
    textColor: "{colors.fg-mid}"
    typography: "{typography.row}"
    rounded: "{rounded.nested}"
    height: "{spacing.control}"
  breadcrumb-title:
    textColor: "{colors.fg-hi}"
    typography: "{typography.title}"
  dropdown:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
  dropdown-hover:
    backgroundColor: "{colors.raised-hi}"
  dropdown-menu:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.control}"
  dropdown-option:
    textColor: "{colors.fg-mid}"
    typography: "{typography.ui}"
    rounded: "{rounded.nested}"
    height: "{spacing.control}"
  dropdown-option-chosen:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
  tile:
    rounded: "{rounded.control}"
  tile-in-pane-badge:
    backgroundColor: "{colors.in-pane}"
    textColor: "{colors.on-mark}"
    typography: "{typography.eyebrow}"
    rounded: "{rounded.badge}"
    height: "{spacing.badge}"
  tile-duration:
    backgroundColor: "{colors.veil}"
    textColor: "{colors.fg}"
    typography: "{typography.small}"
    rounded: "{rounded.badge}"
    height: "{spacing.badge}"
  tile-scrub-track:
    backgroundColor: "{colors.track}"
    height: "{spacing.progress}"
  tile-scrub-fill:
    backgroundColor: "{colors.in-pane}"
  tile-no-preview:
    backgroundColor: "{colors.veil}"
    textColor: "{colors.fg-mid}"
    typography: "{typography.small}"
    rounded: "{rounded.badge}"
    height: "{spacing.badge}"
  pane-picture:
    rounded: "{rounded.control}"
  video-plate:
    backgroundColor: "{colors.veil}"
    textColor: "{colors.in-pane}"
    typography: "{typography.small}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
  video-plate-glyph:
    textColor: "{colors.fg-mid}"
    typography: "{typography.glyph}"
  video-plate-track:
    backgroundColor: "{colors.track}"
    height: "{spacing.progress}"
  video-plate-thumb:
    backgroundColor: "{colors.in-pane}"
    rounded: "{rounded.thumb}"
  video-plate-speed:
    textColor: "{colors.fg-mid}"
    typography: "{typography.small}"
  video-plate-volume:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.control}"
    width: "{spacing.control}"
    height: "{spacing.volume}"
  pane-disclosure:
    textColor: "{colors.fg-mid}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
  pane-disclosure-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg}"
  pane-disclosure-open:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
  action-bar:
    backgroundColor: "{colors.panel}"
    height: "{spacing.toolbar}"
  action-button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg-mid}"
    typography: "{typography.icon}"
    rounded: "{rounded.control}"
    size: "{spacing.control}"
  action-button-on:
    backgroundColor: "{colors.raised-hi}"
    textColor: "{colors.fg}"
  menu:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.control}"
    width: "{spacing.menu}"
  menu-item:
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.nested}"
    height: "{spacing.control}"
  menu-item-hover:
    backgroundColor: "{colors.raised-hi}"
  menu-item-danger:
    textColor: "{colors.danger}"
  menu-item-danger-hover:
    backgroundColor: "{colors.danger-tint}"
  menu-rule:
    backgroundColor: "{colors.line}"
  tally-row:
    textColor: "{colors.fg-dim}"
    typography: "{typography.ui}"
    height: "{spacing.chip}"
  tally-count:
    textColor: "{colors.fg-mid}"
  tally-sum:
    textColor: "{colors.fg}"
  tally-trail:
    textColor: "{colors.fg-dim}"
    typography: "{typography.small}"
  tree-row-field:
    backgroundColor: "{colors.well}"
    rounded: "{rounded.nested}"
    height: "{spacing.chip}"
  empty-state-glyph:
    textColor: "{colors.fg-faint}"
    typography: "{typography.glyph-large}"
  empty-state-action:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
  stand-in:
    backgroundColor: "{colors.inset}"
    rounded: "{rounded.control}"
  filmstrip:
    backgroundColor: "{colors.panel}"
    height: "{spacing.strip}"
    padding: "{spacing.strip-inset}"
  filmstrip-frame:
    rounded: "{rounded.control}"
  filmstrip-fade:
    backgroundColor: "{colors.panel}"
    width: "{spacing.strip-fade}"
  filmstrip-step:
    backgroundColor: "{colors.veil}"
    textColor: "{colors.fg}"
    typography: "{typography.glyph}"
    width: "{spacing.strip-step}"
    height: "{spacing.strip-step-height}"
  stat-chip:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.small}"
    rounded: "{rounded.nested}"
    height: "{spacing.chip}"
  facts-term:
    textColor: "{colors.fg-dim}"
    typography: "{typography.eyebrow}"
  facts-value:
    textColor: "{colors.fg-mid}"
    typography: "{typography.ui}"
  chip-tag:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.small}"
    height: "{spacing.chip}"
  chip-tag-inherited:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.fg-dim}"
  chip-label-key:
    backgroundColor: "{colors.well}"
    textColor: "{colors.fg-dim}"
    rounded: "{rounded.nested}"
  chip-label-value:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
  settings-dialog:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.control}"
    width: "{spacing.dialog}"
    height: "{spacing.dialog-height}"
  settings-backdrop:
    backgroundColor: "{colors.scrim}"
  settings-rail:
    width: "{spacing.dialog-rail}"
  settings-section:
    backgroundColor: "{colors.raised-hi}"
    textColor: "{colors.fg-hi}"
    rounded: "{rounded.nested}"
    height: "{spacing.row}"
  settings-group:
    backgroundColor: "{colors.inset}"
    rounded: "{rounded.control}"
  settings-row:
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    height: "{spacing.toolbar}"
---

# Design

For contributors and agents changing anything visible. [All docs](README.md).

How Filmstrip looks. The values live in `src/styles/app.css`; this file says what each is for,
and `check:docs` fails when the two disagree. It follows Google's open DESIGN.md format: the
tokens above, then its sections in its order. DECISIONS.md "The design file" says why.

**It describes only what is built.** Each feature adds its own shapes here as it lands, so a
token or a component with nothing using it yet does not exist in this file.

## Overview

**Reading this as:** a dense Windows utility for people looking at their own photos and videos
for hours, in a quiet, photo-first language.

**The reference is the Claude Design project in `docs/design/`**: the token sheet, the component
sheet, the whole window at four sizes with Settings over it, the pane in each of its states, and
the notes that say why. Its values are carried into `app.css` and checked here; where the build
departs from the drawings, DECISIONS.md "The look" says so.

The chrome is a warm near-neutral that steps from dark to less dark; the pictures are the only
colour on screen. **There is no accent.** Selection is a neutral pewter plate. **Red means one
thing and is never decoration:** where the keyboard is, and close.

## Colors

| Role | For |
| --- | --- |
| `well` | A recess: a label chip's key half. |
| `ground` | The window body, the grid's surround, the gap a splitter sits in, the filter field. |
| `panel` | The bar, navigation, the pane, the grid's header row, the filmstrip, Settings. |
| `inset` | A sunk trough: a disabled control, an inherited chip, a group of settings, a tile still being read. |
| `raised`, `raised-hi` | A control at rest, and its hover, open or chosen state. |
| `plate`, `on-plate`, `on-plate-dim`, `on-plate-wash` | Selection, and only selection: a chosen place or option, its ink, its count, and the count pill's sunk plate. |
| `hatch`, `hatch-alt` | The stand-in for a picture whose thumbnail is not made yet. |
| `line`, `line-control`, `line-control-hi` | A panel's edge and the rule under a header; a control's ring; a ring on a raised-hi control. |
| `line-strong` | The ring a tile shows under the pointer; a strip step's under the pointer. |
| `fg-hi`, `fg`, `fg-mid`, `fg-dim` | Ink: titles; body; a control's label at rest; counts and captions. |
| `fg-faint` | Glyphs and separators alone: a chevron between steps, a disabled glyph, an offline source's glyph, an unfocused window's caption glyphs, an empty place's glyph. Never text, not even a placeholder, a hint, a zero or a row that cannot be picked: those are `fg-dim`, since it is under 3:1 on every surface. |
| `focus` | Where the keyboard is, and only that: a 2px ring, 2px clear of the element. |
| `in-pane`, `on-mark` | The item the pane shows: the ring drawn on its tile and frame, its plate, and the plate's ink. |
| `wash` | White at 9%, laid over something already filled when the pointer is on it. |
| `veil` | Dark glass over a picture, for what must read on any photograph: a video's length, the strip's steps. |
| `scrim` | Behind the Settings dialog; the window stays legible under it. |
| `track`, `track-ring` | A video's track still to play, and the ring its thumb wears while it is held; a scrubbed tile's line, and its dashes, `track-gap` apart, when it has no frames. |
| `box`, `box-line`, `box-line-quiet` | A tile's selection box before it is checked: its glass, its ring under the pointer, and its quieter ring on the other tiles once one is checked. |
| `danger`, `danger-press`, `on-danger` | The close button under the pointer; a destroying button under the pointer and pressed. |
| `danger-tint` | A destroying button at rest: its ground, under a `line-danger` ring and `danger` ink. |

**Contrast is measured, not asserted.** `fg-hi`, `fg`, `fg-mid` and `fg-dim` reach 4.5:1 on
`well`, `ground`, `panel` and `raised`; `focus` and `in-pane` reach 3:1 on each; `on-plate`
reaches 4.5:1 on the plate and `on-mark` on the in-pane plate. `src/styles/tokens.test.ts`
paints each and fails below, and `src/ui/ink.test.tsx` holds a hint, a placeholder, a count's
slash and a row that cannot be picked to 4.5:1 where each is drawn.

## Typography

IBM Plex Sans, bundled, for everything but the wordmark: its figures are tabular, and this
interface is mostly counts, sizes, dimensions and dates. **The wordmark alone** is Archivo
ExtraBold. **Glyphs** are Phosphor, drawn by codepoint: the fill family in a navigation row or a
settings section, where the glyph names a thing, and the regular family on a control, where it
names an action. All three ship inside the app and are never fetched.

| Role | Size and line | For |
| --- | --- | --- |
| `title` | 17 on 24, semibold, tight | The place the grid shows; the dialog's name. |
| `row` | 14 on 20 | A navigation row; a step back in the breadcrumb. |
| `ui` | 13 on 20 | The working size: a control's label, a fact's value, a setting, prose. |
| `small` | 12 on 16 | A count, a chip, a video's length. |
| `eyebrow` | 11 on 16, semibold, spaced, capitals | A panel's caption, a fact's term, a group of settings, a menu's heading, the in-pane plate. |
| `key` | 11 on 11, Plex Mono for a key | A destination key's digit; the key at the end of a menu's row. |
| `wordmark` | 14 on 20, extra bold, tight | The name beside the mark in the bar. |
| `glyph-small`, `glyph`, `icon` | 12, 15 and 18 | The maximise square, the in-pane eye, a dropdown's caret. Caption glyphs, chevrons, a strip step, a menu option, every glyph on the video plate. A control's or a row's glyph. |
| `glyph-large` | 32 | The glyph that stands in an empty pane or an empty place. |

### Words

Every label is Title Case: a button, a menu row, a tooltip, a segmented option, a dropdown's value,
a Settings row, a section's name and a caption. Each word is capitalised but *a an the and but or
nor as at by for from in into of off on to up via with*, unless it opens or closes the label. A
sentence stays a sentence, and so do a field's placeholder, a reason a file carries, a state word
on a row or in an empty place ("offline", "current": "Archive is offline") and a name the person
chose. A tooltip is a label and a short tail, "Reverse · Not for Random"; what the tail leaves out
goes in the control's `aria-description`, a sentence. Every sentence at the foot ends with a full
stop, the line after an act, a refusal, a failure and the library's notes alike. An act on the
tags screen names the kind of term it touched: "Deleted the label key place from 640 files", "Renamed
the tag dawn to first light on 38 files". A list a filter narrows to nothing says so one way,
Nothing Matches “zebra”. Why something failed or stayed is its
**Reason**, in every list's column and wherever it is said, never Error, and never the words the
error came with. An ellipsis only where a choice or
typing follows before anything happens, and figures for a count. One act has one name everywhere
it appears; the Components sheet's Words block lists them, with the reason each changed.

Names that drifted are held to one. **Sorting Box** is every sorting source wherever one is said: a
question's answer, Move to…, the pick a paste or a drop asks, an act's line, a destination key's row
in Settings › Keys and the lines of a move it makes, and where a search's file or folder sits ("in
Sorting Box", Sorting Box › Day 2). Where there are several, the source's own name follows in
`small` `fg-dim`, cut before Sorting Box is. The pane's Where row says it as its one step and then
goes on by the source's own folder, Sorting Box › Incoming › Day 2: the step opens the Sorting Box,
and the names after it tell its sources apart even before there are two. Where a source's folder is
stood in or written as one folder, it keeps the source's own name, because each has to lead or read
back to that folder, and with several sorting sources "Sorting Box" would name none of them: a
folder's header and its steps back, which open that folder and write its `path:` scope; a favourite
kept on it, which opens that header; a search's text, `path:Incoming/Day 2`, with the list's rows
and the path chip that write it; and Settings › Sources with its Move Its Files To dropdown, where
sources are told apart, renamed and given a kind. A sentence about the source itself, "Incoming is
offline", names it as Settings › Sources does. **Permanently** in a sentence ("Permanently delete
pyramid.jpg, 2 MB?"), never "for good"; Delete Permanently on a button. **Recycle Bin** in full,
never "the bin", and a file emptied from it elsewhere is "Emptied from the Recycle Bin outside
Filmstrip". Delete's line says where the file went: "Moved sphinx.jpg to the Recycle Bin."
**Remove Key** takes a destination key off a folder, in its menu as in Settings › Keys. The tags
screen's keys are **label keys** ("214 tags · 4 label keys", Rename Label Key), so "key" alone is
always a destination key. A paste and a drop that ask which sorting source both ask
**Copy 3 Files Into**. A path written out is joined with " › ". Where Windows has a name, it is
Windows': **Restore Down**, **Copy as Path**, and the system pickers titled **Add Source** and
**Export to Zip**, filtering **Zip files (\*.zip)**. A launch that fails says why in the system's
message box, titled **Filmstrip Could Not Start**: what failed, then the reason's sentence.
Apostrophes are typographic, "Filmstrip’s", and a row's line that reads as a sentence opens with a
capital: "Backing up…".

A line or a question says what happens to the files, never to a part of the app: "Moved 3 of 5
files to Cairo. 2 stayed in Trips.", not that the other two are in the banner. Two facts are two
sentences, never one with a middle dot in it: "Lisbon could not be deleted. Its 214 files are in
Inbox." A question that takes something away names all of it: Remove Source says "The folder and
its files stay on disk. What you added to them in Filmstrip is lost: tags, labels, notes, statuses,
favourites, covers and destination keys.", a folder on a drive with no bin says "USB Drive (E:) has
no Recycle Bin. Its 214 files, 3.1 GB, will be deleted permanently. Undo cannot bring them back.",
and a backup's question ends "…favourites and destination keys go back to then, and Undo forgets
what came after." A question that has several answers asks: "Lisbon holds 214 files. Where should
they go?", over **Move Without Asking Next Time**. With one answer it asks for that one: "Lisbon
holds 214 files. Delete them too?" A tag comes off as it went on, "Removed felucca from 12 files.",
and Undo says "felucca is back on 12 files." An offline source at the foot is "Archive is offline.
Its 6,120 files were last indexed on 3 Oct.", with "last indexed today" on the day. An export names
its files by **Keep Names** or **Folder and Date**, and a taken name is "Trips.zip is already in
Exports. Choose another name." A rename in place has no ellipsis: Rename Tag, Rename Label Key,
Rename Value. The band's pencil is **Choose Cover** while the first picture stands in and **Change
Cover** once one is chosen, since each says what the click does.

A label may be contracted, **Can’t Play Here**; a sentence is not: "A name cannot contain “:”."
**Can’t Show Here** is a picture's. The message is never cut: the extension is beside it, then
**Open with Default App**, whose glyph stands for its words where they do not fit; where the
extension does not fit either, it leads the figures in the header. With no sources the grid says
**No Sources Yet**, "Add a folder of pictures and videos to start. Your files stay where they are,
on this computer." A move into a folder made on the way is one line, "Created Khan in Trips and
moved 3 files to it.", and one Undo, "3 files are back in Cairo. Khan is gone from Trips."

A key is written as Windows menus write it: Esc, Delete, F2, Ctrl+Shift+C. It ends a menu's row in
`key` `fg-dim`, and ends a tooltip after a middle dot, "Undo · Ctrl+Z". **It is shown only where
pressing it does what the row or the button does, to the same thing**, asked each time the menu
opens or the tooltip shows, since a wrong Delete costs files. Delete, Ctrl+C and Ctrl+Shift+C act on
what is checked, or on the pane's one file when nothing is. So Delete, Copy and Copy as Path have
theirs on the set's menu and bar, and on one file's menu, the pane's bar and its ⋯ only while that
file is what the key would act on: a tile right-clicked while others are checked, or while the pane
shows another file, has none. F2 renames the tile or the row that has the focus, so it is on a
tile's menu, a tree row's and a row's in Settings › Tags, and not on the ground's, the pane's
picture's, a strip frame's or the pane's ⋯. Ctrl+V pastes into the place being shown, so it is on
the ground's Paste and not on a tree row's. A folder's Delete has none, because the Delete key acts
on files. Back to Cairo has Esc while nothing is checked, since Esc clears the checks first. A
video's plate has its keys while the focus is on the video or in the plate, Space on Play only while
no other button there has the focus, and the mute of a clip among several has none. The search
field's offer has Tab once something is typed, while no row of the list is plated. While the focus is
on a tag or label that Delete takes off, no tooltip has Delete. A field that has the focus keeps its
own keys, and takes none off what is shown elsewhere.

What the person counts is files: the foot, Sources, a place that is offline, every act and every
question say "files" for the same thing. "Item" is a word of the code and these docs; the person
reads it only for what holds files and folders together, or what Explorer carries before its paths
are read. Every count is figures grouped as the system groups them, its noun singular for one
alone: "1 file", "1 byte", "1 of its files goes", "41,236 files". `src/lib/format.ts` writes them.

Dates come in two styles, both in the system's locale, its order and its clock, and every date
the interface writes is one of them. **The date** is Today, Yesterday, or the day and the short
month, the year only outside the current one: "3 Oct", "3 Oct 2025". **The date and time** is the
date, a comma, then the time to the minute: "Today, 14:02", "12 Jun 2024, 10:33". Inside a
sentence today and yesterday drop their capital: "last indexed today". `src/lib/format.ts` writes
both.

## Layout

**Everything is in rem**, so the interface size scales it all at once, and "does it fit" is
measured, never a breakpoint. DECISIONS.md "The interface size" has the reasoning.

- **The bar** is `caption` tall. **Every column's header row** is `toolbar` tall, so their rules
  meet in one line. A folded panel leaves a `rail` that is as wide as a header is tall.
- **Between columns**, a `splitter`-wide gap of ground holds a small grip. Beside a folded panel the
  gap closes, and the grip lies on the rail's inner edge.
- **Controls** are `control` tall, and no other control height exists. **Navigation rows** are
  `row` tall, inset from the panel edge by `row-inset`, `row-gap` apart; a level of nesting is one
  `indent` and nothing else.
- **Tiles** are `tile-gap` apart; what sits on a tile sits `tile-inset` from its corner.
- **The pane** stacks its details when opened, at most half its height; the picture, taking the
  rest and standing on the panel; and a `strip`-tall filmstrip, its frames `strip-inset` from its top and bottom and
  `tile-gap` apart, each the `--aspect-strip` shape whatever the picture's own. Its ends are
  padded clear of the steps that float over them.
- **The pane shows `--pane-set` files at most**, twelve, a count rather than a length, set from
  the frame rate measured with that many originals on screen. It plays every clip among them that
  the machine keeps time with; the ones added last pause while it falls behind, holding the frame
  they reached with nothing drawn on them, so a paused clip has no shape of its own. Dropped
  together they share one scale, and none is drawn under `pane-set-least` on its shorter side or
  `pane-set-least-long` on its longer, so its × and a video's mute fit a `tile-inset` in. A file
  with no shape to draw stands in at that floor.
- **Settings** is `dialog` wide and `dialog-height` tall, never more than the window, with a
  `dialog-rail`-wide rail of sections.

## Elevation & Depth

Depth is lightness first: `well`, `ground`, `panel` and `raised` step apart, and a hairline of
`line` marks a panel's edge. One shadow exists, `shadow-overlay`: a folded panel opened over the
grid at `--z-overlay`, the Settings dialog, an open menu, and a video's volume column. Menus and
the dialog sit in the browser's top layer, so nothing clips them.

## Shapes

Three radii: `control` for a control, a row, a tile, a menu and the dialog; `nested` for anything
inside one, such as an option or a label chip; `badge` for a small plate over a picture. A tag is
a pill, so the two chip families differ by shape, never by height; a strip step is a pill too.

## Components

Every state is designed: at rest, under the pointer, pressed, keyboard focus, and current or
chosen where it applies. **Hover is one step lighter in the same neutral, never a hue.** Focus is
a 2px `focus` ring outside the element, only for the keyboard; a control flush to the window's
edge, or an option flush in a menu or a segmented trough, takes it inside. Pressing steps back
toward the rest surface.

- **Glyph.** A square 1em across, drawn from its Phosphor codepoint; it takes its size and ink
  from where it sits. Filled names a thing, outlined names an action; the pane's panel glyph is
  the navigation's, mirrored.
- **Wordmark.** The mark and the name in `wordmark`, in `fg`, falling to `fg-dim` while another
  window has focus. Neither shrinks: the search field narrows first, to `bar-search-min`, and in a
  bar narrower than `--container-bar-name` the name goes whole and the mark stays.
- **Caption buttons.** Windows' own proportions, glyphs in `fg-mid`, one step lighter under the
  pointer; close turns `danger`. The gear for Settings sits before them at their width and stays
  `raised-hi` while Settings is open. While another window has focus they fall to `fg-faint`.
- **Panels.** `panel`, a `line` at the edge facing the grid, a header row with the panel's name in
  `eyebrow` capitals and its fold button.
- **Button.** A named move in words: `control`-tall at the `control` corner, `ui` text, a glyph
  before the label in `fg-dim` where it has one and a count or chevron after it. Raised on
  `raised` with a `line-control` ring, or quiet with no ground until the pointer brings a `wash`.
  A raised one stays `raised-hi` in a `line-control-hi` ring while the sheet it opened is open.
  One that destroys or forgets is `danger` ink on `danger-tint` in a `line-danger` ring, filled
  `danger` under the pointer. Its label is Title Case, as every label is: "Words" above.
  A label never wraps: too little room ends it in an ellipsis, and the panel it sits in stops
  before it comes to that. DECISIONS.md "The frame". A row's own button, as a backup's Restore…
  is, is the small raised one: `chip`-tall at the `nested` corner, `small` text in `fg-mid` until
  the pointer brings `fg`. Disabled, either size of any tone sinks to `inset` on a `line` ring,
  its label `fg-dim` and its glyph `fg-faint`, and the pointer lights nothing, as Empty Trash…
  does while its question is open.
- **Glyph button.** A `control` square on `raised` with a `line-control` ring. Disabled, it sinks
  to `inset` on a `line` ring, its glyph `fg-faint`. The one that destroys or forgets takes the
  button's `danger` colours. Beside a title it is the small one, as Details is: a `chip` square at
  the `nested` corner, its glyph `glyph-small`.
- **Tree row.** Chevron, glyph, name and count, and nothing to press: what a row can do is on
  its menu, the Sorting Box's Add Sorting Source… included. At rest the name is `fg-mid`; under
  the pointer a `wash`; selected, a `plate` with `on-plate` ink. An offline source is `fg-dim`
  with an `fg-faint` glyph. The app's own places sit above a `line` rule. Renamed in place, the name
  becomes a `chip`-tall field on `well` at the `nested` corner with a `line-strong` hairline, the
  whole name selected in `plate` with `on-plate` ink; the row keeps everything else. A folder's
  name that is taken turns the hairline `line-danger`, and where it is taken comes down under the
  row as a push-down, in `small` `fg-dim`, lined up with the name. New Folder's row is the same
  field, arriving in its place among the folders it joins. With no sources the app's own two are
  quiet: `fg-dim` names, `fg-faint` glyphs, no count, no wash, no menu and no tab stop. While no
  library source is there, one `small` `fg-dim` line stands under the rule where they will be.
- **Favourite place.** A tree row at the first level: a filled star where the chevron's square
  and the glyph would be, the name, then the folder it is in right after it in `small`, quieter
  than the name, and the count pill at the end. A source's has no parent. The group
  stands between the app's two places and the sources, a `line` rule either side. Where you are,
  it wears the plate, and so does the place's own row.
- **Count pill.** A place's files, always both figures: its own, then everything at or below it, as
  `3/9`, `3/3` or `0/0`. `badge` tall at the `badge` corner, on `raised` with a `line-control` ring,
  figures `fg-mid` and the slash `fg-dim`; on a selected row it sinks to `on-plate-wash`, figures
  and slash `on-plate-dim`; on a row that cannot be picked, figures and slash `fg-dim`. A folded row
  and the same row opened show the same pill. Every row carries one, the Sorting Box and the Trash
  included; an offline source shows its word instead. Move to…'s tree rows and a matched folder's
  card carry it too, but the row the file is in says current in its place; Settings' key rows and
  No Pictures Here print the same figures as text. The folded rail's badges keep one figure.
- **Rail button.** A folded panel's place: a `control` square holding a filled glyph, `plate` with
  `on-plate` ink when it is where you are, a `wash` under the pointer otherwise. Its count rides the
  glyph's top-right corner as a `mark-badge` plate in `micro` figures, ringed in the panel's own
  colour to hold it off the glyph; on the selected square it inverts to `fg` with `on-plate` ink.
  With no sources the Sorting Box's and the Trash's are quiet, as their rows are: the glyph
  `fg-faint`, no wash and nothing to press.
- **Panel foot.** Pinned under a panel: a `foot`-tall baseline of what the library holds and
  weighs, `41,236 files · 312 GB`, in `small` tabular `fg-dim`, and above it, only while a walk
  runs, its line and a `progress`-thin track on `raised` filling with `plate`. The baseline never
  moves; the line appears above it and leaves. The baseline is a button: a `wash` and `fg-mid`
  under the pointer, `raised` while its totals are open, its focus ring inside, flush to the
  edge. Where the line does not fit, "files" goes first, then the size, whole, and the count
  stands alone; the tooltip then gives the whole line. Folded, it keeps its glyph alone, the line
  in its tooltip. While the index cannot be opened it says nothing: its glyph alone in `fg-faint`,
  and it does not open. Its totals open as tallies a `tile-gap` above the foot and whatever line
  stands on it, left edges met, flipping below only without room; folded, a `tile-gap` beside the
  rail, bottoms met.
- **Tallies.** Figures under a heading in the menu's surface and width: the `eyebrow` heading
  `chip` tall, then rows `chip` tall, each a name in `ui` `fg-dim`, its count right-aligned in
  tabular `fg-mid`, `fg` for the figure the rest add up to, and a quiet trail in `small` `fg-dim`,
  a size or how many are away; a `line` rule between groups. What the figures cannot vouch for
  follows in `small` `fg-dim`, a line each, after the `unplugged` glyph in `fg-faint`.
- **Notice.** A banner above the grid on `panel` at the `control` corner, holding a glyph, a line,
  its actions and a dismiss. What needs a decision takes a `line-danger` hairline and a `danger`
  glyph, never a fill; what is only worth knowing takes the ordinary `line-control` ring. Its list
  opens in place beneath it rather than in a dialog: `eyebrow` headings over rows `control` tall,
  each row the name, why, and at its end a quiet way to go and look. What the walk could not read
  is a row per file: its path from inside its source, its Reason and its Attempts. What an act or
  an undo could not finish is grouped under a heading per place it is still in, "Reason" said over
  the first; a file emptied from the Recycle Bin outside the app is under Gone from the Recycle
  Bin, last, and one the index forgot under Gone from the folder or source it was last in, neither
  with a way to look, and Retry stays only while a row of neither kind could succeed. Its toggle is
  Show Files and Hide Files, or Show All and Hide All once a folder is among the rows.
- **Question.** The notice's shape, asking: the `danger` glyph, the question and × to answer none
  on one line; under the question its answers as buttons, the one that destroys last in `danger`;
  under them, where an answer can be kept, a checkbox. The answers hold the line or all fold into
  one raised button with a caret, whose menu names them a `tile-gap` under it; folded answers that
  still do not fit take a line each, left-aligned. Only the answers ever change shape. An answer
  that needs telling from the next carries quiet words after its label, on the line and in the
  fold alike. Why it is
  asked can stand under the question in `small` `fg-dim`. A question about several files has
  Hide Files before × and their list under its answers, as the notice's, each file's size where a
  reason would be. Where an answer cannot be undone the keyboard starts on the way out, ×; over
  the grid, Delete's question about a drive with no Recycle Bin puts a quiet Cancel after its
  answers in place of ×, with the focus, and Hide Files takes ×'s place. The second click of a
  double click on an answer does nothing.
- **Selection bar.** The grid's own foot row while anything is checked: `toolbar` tall on `panel`
  with a `line` hairline above, arriving and leaving as a box pushing down does, the grid giving up
  its height. From the left: the count in `ui` semibold `fg` with its size after it in `small`
  `fg-dim`, Select All, then the set's verbs as raised buttons, a `line-control` rule, Delete with
  the count in `danger`, and the quiet ×. What has no room leaves for a More menu in a fixed order;
  the count, Move to… and × never leave.
- **Dismiss.** A quiet `control` square holding ×, `fg-dim` with no ring at rest, the `wash` under
  the pointer: the way to put something away.
- **Key chip.** A destination key drawn as a key: its digit in `--font-mono` at `key` in `fg-mid`,
  a `badge` square at the `badge` corner on `inset` in a `line-control` ring. It sits beside a
  tree row's count and sinks into a plated row as the count does, on `on-plate-wash` in
  `on-plate-dim`; a key whose folder has gone is `danger` in a `line-danger` ring. A menu row can
  lead with one in place of its glyph, as the list of keys does, or end with its digit alone where
  a row's key goes, as Assign Key… says the key its folder holds.
- **Place button.** A folder as a button that picks another: `bar-field` tall at the `nested` corner
  on `raised` in a `line-control` ring, the filled folder in `fg-dim`, the name in `ui` `fg`, the
  folder it is in after it in `small` `fg-dim` as Move to… says it, and a caret at its end. With
  nothing chosen it has no ground and reads Choose Folder… in `fg-dim` with the Move to… glyph; for
  a folder that has gone it is `danger` in a `line-danger` ring with the dashed folder. A
  destination key's row in Settings is the key chip, this, the count right-aligned in a `count`
  column, and a dismiss.
- **Search field.** The bar's field, `bar-field` tall at the `nested` corner. At rest it is the
  glass and the word Search centred in `fg-dim`, on `ground` in a `line-control` ring; with the
  caret in it, or a query held, it is left-aligned, on `well` in a `line-strong` ring while
  focused: the glass, the terms as chips, then the words in `ui` `fg`. Arriving by Ctrl+F draws the
  focus ring; a click does not. While focused with no scope, where you stand is offered at its end:
  a `badge`-tall plate at the `badge` corner edged in dashed `line-strong`, its place's outlined
  glyph and "in Cairo" in `small` `fg-dim`, then, only while Tab would take it, a key cap,
  `eyebrow` "Tab" on `panel` at the `badge` corner in a `line-control` ring; under the pointer it
  lifts to `panel` with `fg` ink.
  A query that does not read turns the ring `danger`, underlines the character in `danger`, and
  hangs one sentence below it on `panel` in a `line-danger` ring with the warning glyph.
- **Suggestion list.** Under the search field while a word is being typed, at the field's width:
  the menu's surface, `panel` at the `control` corner in a `line-control` ring with the overlay
  shadow, and rows `control` tall at the `nested` corner. A row is its kind's glyph in `fg-dim`
  (text-aa, the filled folder, tag, tag-simple), the term as the field will show it, and the
  kind's word at the end in `small` `fg-dim`: Words, Folder, Tag, Label. A folder is its path in
  `fg-dim` and its title in `fg`; a tag and a label are their term chips. A `line` rule parts the
  Words row from the rest. The row under the pointer or the arrow keys is on `raised-hi`.
- **Term chip.** A search term the field understood, in the shape its kind has in the pane's
  details, at `badge` height in `small`: a folder or a place a square at the `badge` corner with
  its filled glyph in `fg-dim`, a tag a pill in a `line-control-hi` ring, a label its key sunk on
  `panel` beside its value on `raised`. In the field each ends with a `size-4` × at the
  `mark-badge` corner; Backspace plates the last one in `plate` before removing it. Words are
  never chips.
- **Results header.** The grid's header for a search: the back glyph button, then the query's
  terms read-only, words in `ui` `fg` and every other term its chip, the count after them in
  `small` `fg-dim`, and Search Everywhere as a raised button while the query holds a scope.
  Narrowing, it follows the header's order: its count goes before its terms are cut, and after
  everything else Search Everywhere keeps only a search glyph.
- **Folder card.** A folder a search found: `card` wide on `panel` at the `control` corner in a
  `line` hairline, `line-strong` and `inset` under the pointer. Its cover is `card-cover` by
  `card-cover-height` at the `badge` corner; beside it the name in `row` semibold with its count
  pill, the folders above it in `small` `fg-dim`, and what it matched, key first. In its top-right
  corner, a tile-inset in, the glass: a `size-6` square at the `nested` corner, the search glyph
  in `fg-dim`, `raised-hi` with `fg` under the pointer. Folders come under an eyebrow heading
  before the files, which then take one of their own.
- **Drag ghost.** One `control`-tall line following the pointer, `--ghost-x` and `--ghost-y` from
  its tip, or as far to its left where the window has no room on the right, as over the pane:
  `veil` glass at the `control` corner in a `line-control-hi` ring, with the overlay shadow. It
  holds the pressed file's picture, or the first carried one's that has one, as a
  `ghost-thumb` square at the `badge` corner, the rest stacked `--ghost-stack` behind it in
  `line-strong`, then its words in `ui` `fg`: the count, the act, or after a `danger` prohibit the
  reason. A tree row that will take the drop lifts to the `wash` inside a 2px `plate` ring, its
  glyph in `fg`; one that refuses does not change. Files from Explorer wear the same ghost under
  Explorer's own picture, the hatch where a picture will be since nothing is read until they land,
  and say Copy rather than Move. A folder's grid that will take them wears the row's 2px `plate`
  ring inside its edge at the `control` corner, and no wash.
- **Checkbox.** A `badge` square at the `badge` corner on `raised` in a `line-control` ring,
  filled with `plate` and a check in `on-plate` when ticked; its sentence beside it in `fg-mid`,
  `fg` under the pointer or ticked. The ring the keyboard sees is on the square.
- **Breadcrumb.** The folders above as quiet `row` steps back, the folder as the `title`, Details,
  then its two counts in words, "3 here · 9 in all", in `small` tabular `fg-dim`. Details is the
  small glyph button, its caret down while the band is closed and up while it is open. The whole
  header opens the band too, a `wash` under the pointer and `raised` while open, except on the
  steps back. While its source is away the counts become `offline` in `--font-mono` `key`, the
  title `fg-mid` and the steps `fg-dim`. The Sorting Box and the Trash keep a plain header with no
  Details: the title, then what waits or what the Trash holds and its size.
- **The header, narrowing.** What the grid's header has no room for goes in one order, measured and
  never at a breakpoint, and comes back in the other:
  1. the tile size's word;
  2. the folders above, into a … step, from the source down, the one just above last;
  3. "· 9 in all";
  4. the sort's word;
  5. the folder's own count, or `offline`;
  6. the end of the name, down to `header-name-min`, the whole of it then its tooltip;
  7. the separator after … and both dropdowns' carets, which leaves two glyph buttons;
  8. Reverse, which becomes the act at the foot of the sort's menu, its hint what a click gives,
     and half of each gap between the controls. While Random is the key, Shuffle is there alone.

  The … step is a quiet `chip` square, `raised-hi` while open, its tooltip "Folders Above". Its menu
  holds the folders that folded and no others, the source first, each with its filled glyph.
- **Folder band.** Under a folder's header on its `panel`, pushed down: a `band-cover` picture at
  the `control` corner beside the folder's Facts, Path, Status, Labels, Tags and Note. Path is the
  source's directory then each folder down, each a way there, the folder itself in `fg`. Status
  is a chip-sized Segmented, then when it was set in `key` `fg-dim`, then Favourite as a chip
  button. The cover is the chosen one, a *Cover* plate on it, or the first picture standing
  in; a frame on a `line` ring holds no-picture in `line-control-hi` for a folder with nothing at
  or below it, or the unplugged glyph in `fg-faint` while the drive is away, when the path is
  text followed by when it was last indexed in `--font-mono` `key`. It is capped at half the
  grid's height and scrolls past that.
- **Dropdown.** One named choice: a `control`-tall button on `raised` naming what it is on, a
  caret after it, opening a menu of every choice beneath it on `raised` with the overlay shadow.
  The chosen option wears the `plate`. The keyboard opens it with the arrows and Esc puts it
  away. One act among the choices follows them after a `line` rule, its glyph in `fg-dim` and a
  hint at its end in `key` `fg-dim`, as Clear Cover follows the cover picker's pictures. The tile
  size is one, with the grid glyph before its step. A menu with no room above or below its button
  slides along the window's edge, and one taller than the window scrolls.
- **Sort order.** In the grid's header of a folder, the Sorting Box and a search, before the tile
  size: a dropdown naming the key, Date Taken, Date Added, Size, Length or Random, its glyph the
  direction, `sort-descending`, `sort-ascending` or `shuffle`, and its tooltip saying it in words,
  "Sort · Date Taken, Newest First". Beside it Reverse, a glyph button holding `arrows-down-up`
  whose tooltip names what a click gives, "Reverse · Oldest First"; while Random is the key it is
  disabled in place, "Reverse · Not for Random", and Shuffle, "a new order", follows the keys in the menu. The
  Trash has none.
- **Tile.** The picture cropped to a `control`-cornered cell, over the hatch until its thumbnail
  exists. A `line-strong` ring under the pointer. The tile the pane shows carries an `in-pane`
  ring drawn inside its edge and an *In Pane* plate with an eye, which never wraps and drops its
  words on a tile narrower than `--container-badge`. A video's tile writes its length on `veil`
  in the opposite corner, after a filled `glyph-small` play. Under the pointer a video scrubs:
  the frame at the pointer's place in the clip, a `progress`-tall `track` along the tile's foot
  filling with `in-pane` to the pointer, an `h-2` by `w-0.5` `in-pane` tick standing at it,
  and the length plate reading the time there without its glyph. With no scrub frames the track
  is `track-dashed` and a quiet plate says *No Preview* opposite the length, on a tile at least
  `--container-note` wide and not holding the in-pane plate. Keyboard focus is the `focus` ring
  outside, so both can show at once.
  In the Trash a line goes under the tile, in the `tile-caption` room below it: the folder it came
  from in `small` `fg-mid`, and "· gone" after it in `fg-dim`. It ellipsises at the tile's width.
- **Selection box.** A `badge` square at the `badge` corner, a `tile-inset` from the tile's
  top-right. Unchecked it is `box` glass under a `--box-ring` ring, `box-line` under the pointer and
  `box-line-quiet` on the other tiles once one is checked; it shows only under the pointer until
  then. Checked it fills with `in-pane` and holds the outlined tick at `glyph` in `on-mark`, one
  mark on one plate, the same at every tile size, and a checked tile
  carries nothing else: the in-pane ring and plate are not borrowed.
- **Day heading.** Over each run of tiles in the Trash, `eyebrow` capitals in `fg-dim`, standing
  on the `heading` room above the run, a `tile-gap` over its first row.
- **The pane's picture.** Sized by its own shape and centred in what the pane has left, at the
  `control` corner, with nothing drawn behind it: the space around it is the pane.
- **The pane's set.** Several files at one scale, each its original at its own shape and the
  `control` corner, in rows centred in the media area, `tile-gap` apart, each file on its row's
  middle line. A file the area holds below the floor stands centred in a band the floor's size
  across its row. The header counts them and their size in tabular `ui` `fg-mid` and is no
  disclosure; the action bar goes. Under the pointer or the keyboard's focus a file shows a badge
  button with × a `tile-inset` in from its band's top-right; a video loops muted with its mute
  badge button a `tile-inset` in from the bottom-left, the speaker struck through until it has the
  sound; past the clips that play, one holds still on its first frame until it is given the
  sound. A file with nothing to draw, or whose original fails with no thumbnail, is its extension
  in `small` `fg-dim` on the hatch. While a drag over it will be taken, the whole pane wears the
  accepting row's 2px `plate` ring inside its edge at the `control` corner, and no wash.
- **A folder in the pane.** The pane's four parts, filled by a folder. The header's disclosure
  holds its name in `fg`, ending in an ellipsis, then its count pill, which never leaves, or
  `offline` in `small` `fg-dim`. The cover stands in the picture's place at its own shape and
  the `control` corner, with the band's pencil and *Cover* plate, or the extension on the hatch
  when it has nothing to draw, at its own shape or 4:3; an empty folder has the empty
  state there instead, and an offline one the grid's offline state. The bar holds Open, a raised
  worded button with the `goInto` arrow that gives way in an ellipsis, then Show in Explorer and
  the ⋯ from the right. The strip's frames all sit back, none ringed. Gone, the empty state says
  so over its path, with no bar and only the fold in the header.
- **Badge button.** A glyph that acts on a picture: a `badge` square at the `badge` corner on
  `veil`, its glyph `glyph-small` in `fg`, `hover-wash` under the pointer and the focus ring for
  the keyboard; the cover's pencil is one too.
- **Pane disclosure.** The pane's header row: a chevron and the item's shape, length and size in
  tabular `ui` figures. A `wash` under the pointer; opened, it rests on `raised` in `fg`, the
  chevron turns down, and the figures give way to Details, since the File row says them.
- **Action bar.** A `toolbar`-tall row between the picture and the filmstrip, holding what the app
  can do to the file. Favourite sits at the left and never leaves; the rest fill from the right, and
  each one that does not fit moves into a menu under a `more` glyph. What fits is measured against
  the real width, never a width written down. Favourite marks itself with the filled glyph on a
  `raised-hi` plate and never a hue: a flag needing a colour to be legible is drawn too small.
  A file in the Trash has two worded buttons from the left, Restore and Restore to…, and no ⋯.
- **Menu.** A `menu`-wide list of actions on `panel` at the `control` corner, with the
  `line-control` hairline and the overlay shadow. Its rows are `control` tall in `fg`, each glyph
  `glyph`-sized in `fg-dim`, and `raised-hi` under the pointer. A row that needs telling from its
  neighbours ends in quieter words in `small` `fg-dim`, as a Sorting Box row names its source;
  they are cut before the label is, and the label is cut at the row's end, never past it. A row
  whose key would do the same ends in that key, `key` in `--font-mono` `fg-dim`, on a `danger` row
  and under the pointer too, and is never cut; DESIGN.md "Words" says when.
  A rule in `line` stands between two
  groups only when both hold rows. A menu about a thing that is not the row itself, as a
  source's is, opens under a heading: `eyebrow` capitals in `fg-dim`, `chip` tall. The one row
  that cannot be taken back is `danger`, over `danger-tint` under the pointer. It opens from a glyph button, anchored to it, or from a
  right-click: at the pointer, or, from the menu key or Shift+F10, one `tile-gap` clear of the
  focused element's ring, left edges met, flipping above when there is no room below and sliding
  along the window's edge rather than shrinking. From the grid's ground, which is too large to
  hang off, it opens a `tile-gap` inside the grid's top-left corner. A dropdown offers a choice
  and marks the one taken; a menu marks nothing, because every row in it is a thing to do rather
  than a thing to be.
- **Name field.** A file's name as a field where it stands: `bar-field` tall on `ground` at the
  `nested` corner with a `line-control` ring, the text in `fg-hi` and the selection on `plate`.
  At rest the row is the name, and the `rename` glyph in `fg-dim` shows beside it under the
  pointer. A name that is taken turns the ring `line-danger` and says where under the field, in
  `small` `danger`.
- **Picker.** A place to send something: the menu's surface and width, opened against what asked for
  it, with a filter field on `ground` at its head, Recent under an `eyebrow` heading, a rule, then
  the tree. Rows are `control` tall, indented a `chevron` a level with the chevron's square kept on
  every row, a filled glyph in `fg-dim`, the name, and quieter words at the end in `small`: a
  folder's parent, or "current" in place of the pill on the one the file is in, drawn in `fg-dim`
  and never picked. A sorting source's name, after the Sorting Box or a folder in one, is cut
  before the row's name is, and sits before the pill so the pills keep their column. Moving a
  folder, its own branch is drawn the same way. The field keeps the focus; the arrows move a
  `raised-hi` row, Enter picks it, Right and Left open and shut it.
- **Full screen.** The pane takes the frame below the bar, keeping its header, picture and
  filmstrip and losing only the columns beside it. Its control is a glyph button at the header's
  left end, an arrow pointing along the edge that moves: left going in, right coming out, where it
  wears the pressed state and the fold button is gone. It goes with the item, so a pane showing
  nothing has none. The header row keeps its height, its disclosure and its figures either way.
- **Filmstrip.** A frame for each item in the place, the one shown centred and carrying the
  `in-pane` ring, the rest sitting back at `--strip-rest` until the pointer is on one. The panel
  fades in over both ends, and a pill-shaped step floats on `veil` over each; at the first or last
  frame its step falls to `fg-faint`.
- **Empty state.** A `glyph-large` glyph in `fg-faint` over a semibold Title Case line of `ui`,
  but for a state word, which keeps its own case: Archive is offline.
  One shape for every empty place, with its own glyph and its own words: a cleared Sorting Box, an
  emptied Trash, a folder of folders, an empty folder, an unreachable source, the pane with
  nothing clicked or a file gone, a list a filter narrows to nothing, the `search` glyph over
  Nothing Matches “zebra”, and navigation when the index would not open, the `warning`
  glyph over Could Not Open the Index, why under it and Retry. A line under the title carries a
  count, a name, a path, a query or a reason — `small`, held to a `note` measure, a path in
  `--font-mono` — or there is no line; it never explains the app. Where there is one move worth offering it follows as `control`-tall
  buttons on `raised`: a folder's folders, and Add Sorting Source… under Nothing to Sort; most
  places have none.
- **First launch.** The empty state of the grid with no sources, and the one that says what to do:
  its lead in `small` `fg-dim`, then the ways in, each `first-way` wide, a raised button with its
  `plus` over the line saying what it is for. They stand side by side, or one over the other where
  they do not fit. Where the whole is taller than the grid the glyph goes, the lead keeps its second
  half, and each line becomes its button's tooltip. While the picker is open every way waits,
  disabled. The header above it is a bare strip, and the pane beside it is empty.
- **Stand-in.** A tile still being read: `inset` at the `control` corner, in rows of photograph
  shapes at the tile size, filling the view until the place's tiles arrive. Never a spinner.
- **Plate.** A small fact laid over a picture: `badge`-tall at the `badge` corner on `veil`, `small`
  tabular figures in `fg`. A video's length on its tile and a zoom's figure in the pane are the same
  plate. A word that marks the picture, *Cover* or *First*, is the same plate in `eyebrow`
  capitals; what the picture cannot do, *No Preview*, is the same plate in `small` `fg-mid`.
  One that acts takes `hover-wash` under the pointer and the focus ring, never a new ground.
- **Video plate.** A video's controls, over the picture's foot a `tile-gap` in from its edges and
  as wide as the picture rather than the pane: `control`-tall at the `control` corner on `veil`,
  holding play, the frame back and forward, the track, the time, the mute and the speed,
  `tile-gap` apart. Every glyph on it is `glyph`, play included; play is the one filled and in
  `in-pane`, and the steps and the mute are `fg-mid`, `fg` under the pointer and `in-pane` while
  muted. A step at the clip's first or last frame falls to `fg-faint`; a clip with no frame rate
  has none. The speed is its figure in `small` tabular figures, `fg-mid` at 1× and `in-pane` off
  it; pressed, a dropdown's list of the four opens upward, its right edge on the plate's. Under the
  pointer or the focus the mute raises the volume over itself: a `control`-wide, `volume`-tall
  column on `raised` at the `control` corner, with a `line-control-hi` ring and `shadow-overlay`,
  holding the track stood up and thickened, filling with `in-pane` from its foot. The track is a
  `progress`-tall pill of `track` filling with `in-pane`, at least `1.5rem` wide; under the pointer
  or the keyboard's focus it thickens and a `thumb`-cornered thumb stands at the position, taller
  and ringed in `track-ring` while held. Its target is the plate's whole height across the track.
  The time is `small` tabular figures in `in-pane`, the elapsed then a slash and the total. **As
  the plate narrows the speed leaves first, then both steps together, then the total, its slash
  with it, then the mute**; play, the track and the elapsed never leave. Each goes when what is
  left would squeeze the track below its least, measured, never at a width written down. Paused,
  the plate is always up; playing, it is up while the pointer is on the picture, for `--linger`
  after it leaves, and while the keyboard's focus is in it.
- **Unshown plate.** A file the window cannot show stands as its thumbnail, at the size the file
  would fit at, or as the hatch in its shape, 4:3 where that is not known. Across its foot, where a
  video's controls would be, is the video plate's glass: **Can’t Play Here**, or **Can’t Show Here**
  for a picture, in `small` `in-pane`, the extension in `key` `--font-mono` `fg-mid`, and at the end
  **Open with Default App**, a `chip`-tall button at the `badge` corner in `fg-mid`, `fg` under the
  pointer, its focus ring inside. **As the plate narrows the button's words go first**, to the
  `openExternal` glyph with the words as its tooltip, **then the extension**, which begins the
  header's figures instead; the message and the glyph never leave, and over a picture narrower than
  they are the plate runs past its edges. Measured, never at a width written down. It never fades,
  and it is the same in full screen. In the Trash it has no button. In a set it is the message
  alone, and a file with no room for that under its × has no plate, only its extension on the
  hatch when it has no thumbnail. A file whose drive is away has the empty state in the picture's
  place, Archive is offline; in a set those words are its plate's message.
- **Zoom.** Nothing on the picture at fit. Off fit, a plate a `tile-inset` inside the media area's
  bottom-left states the scale, and is the way back: under the pointer the figure becomes the `fit`
  glyph and **Fit**. The media area clips the picture at its `control` corner at every scale. The
  pointer is the grab hand only while there is somewhere to drag to.
- **Stat chip.** A measured value, a shape, a length or a size, on `raised` at `nested` corners.
  The kind of file after them is the same chip in `fg-mid`.
- **Facts.** Terms in `eyebrow` capitals, in a column as wide as the longest of them, values in
  `fg-mid`, each row the height of a chip.
- **Chip.** A tag is a pill, raised with a ring; inherited, it sinks to `inset`. A label splits into
  a sunk key and its value, and is never shown without the key. A folder's name among its tags
  leads with the folder glyph in `glyph-small`. In the pane's details and a folder's band each is
  a control that searches for itself: under the pointer it is one step lighter, `raised-hi` with
  `fg` ink, in a `line-strong` ring, and its tooltip says what a click writes; an inherited one's
  says where it comes from instead.
- **Tag field.** Add Tag… is an outline chip at the end of the Tags row, a folder's band's and a
  file's details' alike; it becomes the field in
  the chip's own shape, a pill on `ground` in a `line-control` ring, `fg-hi` text with "tag" for its
  placeholder. The library's tags are offered under it in the menu's shape, the most carried
  first, each with "on 4 files" in `key` `fg-dim`, the lit one on `raised-hi`, and a last row "New
  tag “…”" for exactly what was typed. They flip above the field when there is no room below, and
  end at its right edge when there is none to the right. A value the folder or file already carries turns the ring
  `line-danger`, outlines the chip it repeats in `line-strong`, and says whose it is underneath in
  `key` `danger`, scrolled into view as it appears when the field sits at the foot of a short
  scroller. Its own tags, never a folder's name or what it inherits, show an × under the
  pointer or the keyboard, a `chip-remove` circle that takes a `wash`. A file's Labels row has no
  field: a file takes tags only.
- **Tag sheet.** Tag… on the selection bar opens it over the grid in the menu's surface and width,
  against the button a `tile-gap` above it, left edges met, or against More while Tag… waits
  there, following it as Tag… leaves for More or comes back. The count heads it in `eyebrow`
  capitals, then the tag field, open from the start, the sheet's width and with no ring when a
  click opened it, then what the set carries: Their Own (Its Own for one file) first, a `line`
  rule, and each folder's under From and its title in path order. Past four folders, those above
  every checked file keep their heading and the rest gather under From N Folders. While it is
  read, chip-shaped stand-ins on `inset` hold the places, under Their Own and under the source's
  own folder. It scrolls past half the grid's height, as tall as the grid is now.
- **Export sheet.** After Windows' save dialog, in the menu's surface and width: against Export…
  on the selection bar a `tile-gap` above it, or against More while Export… waits there, and off a
  folder's row a `tile-gap` under it, flipping above when there is no room, left edges met either
  way. Its head counts the files in `eyebrow` capitals ("Export 5 Files", or "Trips · 1,240 Files"
  for a branch); then Keep Names | Folder and Date as a segmented pair across the sheet, the
  first file as it will be in the zip under it, its folders in `small` `fg-dim` and its name in
  `fg-mid`; a `line` rule; the zip's row, the zip glyph, its name, and its folder in `small`
  `fg-dim`, the whole path in the tooltip; for files on a drive that is away, the unplugged glyph
  in `fg-faint` and the count skipped in `small` `fg-dim`; a rule; then Export, focused, and a
  quiet Cancel.
- **Set chip.** A tag across a set of files: the chip's own shape with "3 of 5" after the name in
  `key` `fg-dim` tabular figures when only some of the set carry it, and nothing when all do. It
  never searches. The set's own lift as the details' chips do and show a + before the × under the
  pointer or the keyboard, `chip-remove` circles taking a `wash`: + adds it to the rest, × takes
  it off every file that holds it. What a folder gives sits sunk with neither. A chip gathered
  under From N Folders takes a keyboard stop, and its tooltip, on focus as under the pointer,
  names the folders it comes from in `small` on `panel`.
- **Label field.** Add Label… is an outline chip at the nested corner; it becomes a label in its
  own two halves, the key on `well` and the value on `ground` in one `line-control` ring, "key" and
  "value" for placeholders, each offered what the library has in the tag field's list with "on 2
  folders" and a last row for a new key or value. A key the folder already has is refused as a tag
  is, the label it repeats outlined; one a folder below holds is refused the same way, the line
  naming that folder, with nothing in the row to outline. A folder's own label shows its × on the
  value half, and a click on that half makes it a field with its text selected in `plate` and
  `on-plate` ink; an emptied one turns its ring `line-danger` and says a label needs a value.
- **Chip button.** An act in a row of the details, a `chip` high at the `nested` corner in `small`
  text. Raised, it is `raised` in a `line-control` ring in `fg-mid`, `raised-hi` and `fg` under
  the pointer: Favourite in a folder's band is one, its star filled while on. A field's Cancel is
  the same and takes a `line-control-hi` ring under the pointer; its Save is `raised-hi` in that
  ring with `fg` ink, and the pointer lays a `wash` over it. The way to add what a row has none of
  yet, Add Note… or Add Tag…, is an outline: no ground, a `line-control-hi` ring and `fg-dim` ink,
  `fg` in a `line-strong` ring under the pointer; Add Tag… is a pill, as a tag is.
- **Cover picker.** A pencil on the band's cover, a `badge` square on `veil` at the `badge`
  corner, a `wash` under the pointer and while its picker is open, ringed in `in-pane` then. The
  picker opens beside the cover in the menu's shape: "Cover for Cairo" in `eyebrow` capitals, then
  every picture in the branch three to a row, `cover-choice` tall at the `badge` corner, scrolling
  past three rows. The first wears a *First* plate and the chosen one a *Cover* plate, the band's
  own; an `in-pane` hairline under the pointer, the `focus` ring for the keyboard.
  While one is chosen a rule and Clear Cover follow, "back to the first" after it in `key` `fg-dim`.
  A folder with nothing at or below it, and one whose drive is away, has no pencil.
- **Note field.** A note reads as prose in `fg-mid`; under the pointer or the keyboard the Name
  row's rename glyph comes after it, and a click anywhere in it opens it. Opened, it is a box on
  `ground` at the `nested` corner in a `line-control` ring, three lines tall to begin with and
  growing as it fills, `fg-hi` text with a sentence-case placeholder, and under it "Ctrl+Enter
  saves · Esc abandons" in `key` `fg-dim` before Cancel and Save. A note that was not saved
  comes back open holding what was written, its ring `line-danger`, "Not saved." and why in `key`
  `danger` where the keys were.
- **Settings.** A dialog over the `scrim`: a header with its `title` and a close button; a rail of
  sections grouped under `eyebrow` captions, with a filter field on `ground` above them, the one
  shown on `raised-hi`; and the section's settings as rows in an `inset` group, each a label and
  its control. A section whose body is its own, as Sources is, can close with a caption of its
  own over such rows. Sources' rows end in its two doorways side by side, raised buttons with the
  plus glyph: Add Source… and Add Sorting Source…. One that heads itself, as Tags does, fills the
  section: its name in semibold `row` with what it holds after it in `small` `fg-dim`, and a list
  that scrolls inside it, so the dialog never grows; its Line stands at the section's foot. Backups
  heads itself the same way, with Back Up Now at the head's end, and its Band stands where the Line
  does. Trash heads itself too, how many files the library has in the Recycle Bin and their size
  after its name, or Nothing in it, over two lines on where a deleted file goes: the recycle glyph,
  and the usb glyph for a drive with no bin, in `glyph`, each sentence in `small` `fg-dim`. Empty
  Trash… in `danger` ends its head while it holds anything, and asks under the head in the row
  question's shape, its own `line-danger` ring round it, disabled while it asks. Emptying, the head
  counts as it goes from the job's line and the `progress` bar, `head-progress` wide, stands where
  the button was.
- **Filter field.** Narrows the list under it as you type: `bar-field` tall on `ground` at the
  `nested` corner in a `line-control` ring, `line-strong` while it has the focus, the search glyph
  before it in `fg-dim` and "3 of 228" at its end in `small` tabular figures once something is
  typed. Esc empties it before it leaves anything.
- **Term table.** The tags screen's list, in the settings' `inset` group: a heading row in
  `eyebrow` capitals over a `line` rule, each heading a button that sorts, the one it is on in
  `fg-mid` with its direction's glyph; then rows `row` tall, each the chip, the files and the
  folders right-aligned in `count` columns in `small` `fg-mid` tabular figures, a zero in
  `fg-dim`, and a `bar-field` square for ⋯. ⋯ stands at rest in `fg-dim`; under the pointer the
  row takes the `wash`, and while its menu is open ⋯ is `raised-hi` and the menu opens a tile-gap
  under it, right edges met. A folder's name is the sunk name chip, "name of Cairo" after it in
  `small` `fg-dim`, and has no ⋯; a tag nothing carries says "unused". A label's key is the key
  half alone, on `well` at the `nested` corner, behind the tree's chevron and "3 values"; its
  values sit under it at the tree's `indent` as split chips.
- **Term field.** A chip becomes the field that renames it, in its own shape on `ground`, its
  text selected in `plate`; for Merge Into… it comes after the chip and an arrow, empty, with
  what the library has offered under it in the tag field's list, less what it cannot take. What
  cannot be taken turns the ring `line-danger` and says why underneath in `key` `danger`, and so
  does Enter on a word nothing offered begins with. While its row asks to merge, the
  field's shape holds what was typed, as it was typed.
- **Backup table.** Settings › Backups' list, in the settings' `inset` group: a heading row in
  `eyebrow` capitals, Taken and Size, over a `line` rule; then rows `row` tall, each when it was
  taken in `ui` `fg`, never cut, and how after it in `small` `fg-dim`, the first to give way, then
  its size right-aligned in the `count` column in `small` `fg-mid` tabular figures, then the small
  Restore… in a `row-action` column, which a row without one keeps empty. The heading row keeps
  the list's scrollbar gutter, so Size stands over its figures whether the list scrolls or not.
  A row that will go at the next backup says so where how it was taken goes, its time in
  `fg-mid`; one that cannot be read says unreadable and has no Restore…; one being written
  arrives at the top as a push-down, "Backing up…" and the `progress` bar in place of its size.
  Restore… asks in the row question's shape, naming in `fg` each source it forgets with files in the Recycle Bin and counting the
  files, which stay there; when what it forgets cannot be read, it says any source added since is
  forgotten and its files stay in the bin, with no names or count, and while it restores the answers give way to the walk's line and bar inside the same
  ring, and Settings holds still: the rail's sections and its filter field are disabled, those
  not shown in `fg-dim`, and Esc and the close wait. The list scrolls inside the group, and No Backups Yet takes its place when there are none.
- **Row question.** A question on the row it is about, in the source row's remove shape: the row
  and the question inside one `line-danger` ring, the `warning` glyph in `danger` at `icon` and the
  question in `ui` `fg-mid` with the terms it names in `fg`, over its answers at the question's
  indent, the one that acts first and Cancel, which has the focus. Esc puts the row back.
- **Band.** What could not be done, at the foot of the panel it was asked from: a sentence, the
  folder's path under it in `--font-mono` or why in `small` `fg-dim`, and a dismiss, on a
  `danger-wash` ground, as when the Recycle Bin would not take a file Delete sent it. A way to go
  and look stands under why as a Button. There is only ever one, and a second refusal replaces it rather
  than stacking. An act that failed is the Band too, "Could not show _DSC4411.ARW in Explorer."
  then why, and Settings, over the foot, shows it at its own foot while it is open. An undo that
  failed is the Band, naming its act and why, with Undo under it to try again. Folded, the rail keeps the Undo glyph button, and the sentence comes out beside it as
  "Nothing to undo." does, in the Band's alarm: the `warning` glyph in `danger` on `danger-wash`
  inside a `line-danger` ring. A long one wraps a `tile-gap` short of the window's edge, growing
  up from the slot, so its reason is never cut off. It goes at the next key or click, and the
  button, the same one the act's Undo was, keeps it in its `aria-description`.
- **Line.** What an act did, in the Band's slot and shape without its alarm: a `glyph` in `fg-dim`
  (a check after an act, the undo arrow after an undo), the sentence in `ui`, the way back under it
  as a raised Undo button, and a dismiss. After an undo the button is Redo, with the redo arrow,
  its tooltip "Redo · Ctrl+Y"; a redo ends with the act's own line and Undo, and one that failed is
  the Band with Redo, as an undo's is, the rail keeping the Redo glyph button. "Nothing to redo."
  is said as "Nothing to undo." is, with the redo arrow. An act that changed nothing in the
  library, as a drop on the pane past its limit, has no Undo, and leaves the folded rail; so does
  an act's line once the act has left the journal, as when the Trash finds its files emptied from
  the Recycle Bin, its sentence kept, and the line after an undo loses its Redo the same way once
  a newer act has dropped the redo. It shares the one slot with the Band, and the newest of the
  two replaces the other. Folded, the rail keeps the Undo glyph button alone, its tooltip
  "Undo · Ctrl+Z" and its sentence in its `aria-description`; "Nothing to undo." comes out beside the rail on `panel` with the overlay shadow, as
  does "The clipboard holds no files.", with the clipboard glyph.
- **Copy line.** A copy in progress has the walk's line of its own at the foot, above the walk:
  "Copying to Lisbon…" in `small` `fg-mid`, its figure in `fg`, a dismiss whose tooltip is Cancel
  Copy, and the `progress` bar in `plate` under them. Its tooltip counts what is left. Each copy
  has one, the newest highest, a copy waiting its turn included at none settled; folded, the rail
  keeps the bar alone. One that stops on its own says why: in the Line after what came in, or in
  the Band when nothing did. What it left out before it stopped is still in the banner, and then
  the Band gives the reason alone.
- **Move line.** A move between drives has the copy's line: "Moving to Lisbon…", its figure,
  Cancel Move on its dismiss, and the bar; it stacks with copies and exports, the newest highest.
  It ends as a move on one drive does, with the Line and Undo, and the banner for what stayed.
  Cancelled, the Line counts what went against what it carried.
  An undo moving files back between drives has the same line, "Moving back to Trips…", or
  "Moving 1,204 files back…" when they go back to more than one place, with Cancel Undo on its
  dismiss; it ends as an undo does, with the Line and Redo, and cancelled, the Line counts what
  came back against the act. A redo moving them between drives again has the move's line,
  "Moving to Lisbon…", with Cancel Redo on its dismiss; it ends as a redo does, with the act's Line
  and Undo, and cancelled, the Line counts what went against what the redo held.
- **Delete line.** A delete on the queue has the move's line: "Deleting 1,204 files…", "Deleting
  1,204 files permanently…" or "Deleting Lisbon…", its figure, Cancel Delete on its dismiss, and the
  bar; Empty Trash's is "Emptying the Trash…" with no dismiss, its description saying it cannot be
  cancelled, its figure at the line's end and its bar the full width. They stack with copies, moves
  and exports, the newest highest. Each ends as its act does inside the command; cancelled, the Line
  counts what went against what was asked, the banner lists what stayed, and a folder's says the
  folder stays. A folder's that stops on its own, on the queue or inside the command, adds why:
  "Moved Lisbon’s 5 files to the Recycle Bin. Lisbon stays. It is open in another app." It is the
  Line with Undo, or the Band, why under the sentence, when there is nothing to undo. A delete of
  files also counts those that had gone before it reached them: "Moved 8 of 12 files to the Recycle
  Bin. 4 were no longer in the library.", and a permanent one, "Permanently deleted 8 of 12 files.",
  the same way. So does the banner's sentence when files stayed, "8 of 12 files went to the Recycle
  Bin · 3 were no longer in the library", and its Retry leaves out a file that changed or is on
  another drive. A permanent delete that left files is the Band, and where another drive had been put
  in at the letter it says so under its sentence, "Another drive is there now.", as the banner does
  in its Reason column. A folder's counts the gone too, and in the banner's sentence when the folder
  stays: "30 of Lisbon’s 40 files are in the Trash · 9 were no longer in the library · Lisbon
  stayed".
- **Export line.** An export's line is the copy's: "Exporting Trips.zip…", its figure, Cancel
  Export on its dismiss, and the bar, its tooltip the whole path and what is left. Copies and
  exports stack together, the newest highest. It ends with the Line and Show in Explorer where
  Undo would be, a raised button with the open folder glyph; folded, the rail keeps that glyph
  button, its tooltip "Show in Explorer" alone and the export's sentence in its
  `aria-description`, as Undo's is, and a Line with nothing to show leaves the rail. A zip that
  could not be written is the Band, its folder under the sentence in the mono a path takes.
- **Segmented.** A value with few enough answers to show them all at once, the one it is on filled
  on `raised-hi` inside an `inset` trough. Real radios, so the arrow keys move between them. Its
  segments sit flush in the trough, so the keyboard's ring is drawn inside the segment. In a
  row of the details it is a `chip` high, its segments at the `badge` corner in `small`, `fg-dim`
  until chosen. In a sheet it fills the width, its segments sharing it, each label centred.
- **Source row.** In Settings, two lines: the source's glyph, its name as a field where it stands,
  its count — or the walk, while one reads this source — its kind as a segmented group, then
  reveal and remove; its path beneath in `--font-mono`. One that cannot be read keeps its remove and loses its reveal,
  whose `control` square stays empty so its kind and remove keep the column of the rows above.
  Remove asks on the row: a `line-danger` ring, the glyph becomes the warning, the kind and the
  buttons give up their space, and the path gives way to what removing forgets, over **Remove
  source** and **Cancel**. The name and the count stay, and Esc puts the row back. A source
  with files in the Trash adds that they stay in the Recycle Bin, out of the app, their count in
  `fg`; Remove source sends nothing, so the row simply goes, with no bar, band or line.
- **Push-down.** A box arriving under the row above it: it grows from no height, lifts the
  `--push-lift` it started above where it settles, and fades, all as one move. Closed, it is out of
  sight and out of the tab order rather than sitting at no height. The pane's details and the
  indexing line are the same shape, and the folder's band will be.

**Three durations, and what moves is always a box changing size.** `--motion-size` (180ms) is every
box that changes size: a panel folding, a push-down, the pane growing to full screen.
`--motion-swap` (220ms) is content cross-fading *under* a size change, and only ever with one — the
longer of the two, so the box settles before the fade finishes rather than under it.
`--motion-quick` (120ms) is a colour, a chevron turning and a frame's opacity. All three take
`--ease-out`, and all three go to zero under reduced motion. `--hold` (600ms) is a wait, not a
motion: how long a dragged ghost rests on a closed row before the row opens, kept to drop targets
that open to take a drop, and left as it is under reduced motion. `--linger` (1500ms) is the other
wait: how long a playing video's plate stays up once the pointer has left the picture, also left
as it is under reduced motion. Nothing else moves: the pane's
contents are replaced without a transition, the grid never animates its layout, the strip never
scrolls smoothly, the splitter follows the pointer exactly, and nothing animates on first paint.

## Do's and Don'ts

- **Do** take every size, colour, radius and duration from a token. A value the scale has no name
  for gets a name in `app.css` and here, in the same change as the feature that needs it.
- **Don't** reach for Tailwind's own palette, radii, text sizes or shadows: they are cleared.
- **Don't** give selection a hue, or use red for anything but focus and what destroys.
- **Don't** write on a tile beyond the in-pane plate, a video's length and its *No Preview*.
- **Don't** animate what the keyboard does, or anything repeated all day.
- **Don't** show sample data on a surface. A surface shows only what it knows.

## Keeping this file true

- The front matter lists every colour, radius, spacing and text token `app.css` defines, at the
  same values. `check:docs` fails on a difference, on a token either side is missing, and on a
  component that names a token that does not exist.
- A feature that adds a shape adds its primitive to `src/ui/` and its entry here, and its states
  are checked on the real surface, in the real window.
