---
version: alpha
name: Filmstrip
description: A quiet, dense Windows surface for looking at your own pictures. Neutral grey chrome, black lines, and a colour for each kind of act.
colors:
  ground: "#1f1f1f"
  panel: "#282828"
  card: "#2b2b2b"
  raised: "#383838"
  raised-hi: "#424242"
  wash: "#343434"
  chosen: "#464646"
  drop: "#40515f"
  hatch: "#383838"
  hatch-alt: "#2b2b2b"
  line: "#000000"
  rule: "#111111"
  line-off: "#383838"
  line-strong: "#868686"
  fg: "#f3f3f3"
  fg-mid: "#cecece"
  fg-dim: "#a8a8a8"
  fg-faint: "#868686"
  thumb: "#5a5a5a"
  thumb-hi: "#767676"
  thumb-press: "#929292"
  scrim: "rgb(0 0 0 / 0.6)"
  add: "#8be0b4"
  add-ink: "#8be0b4"
  favourite: "#ffd54f"
  favourite-ink: "#ffd54f"
  tag: "#c2b2ff"
  tag-ink: "#c2b2ff"
  move: "#86c5fb"
  move-ink: "#86c5fb"
  danger: "#ff8d85"
  danger-ink: "#ff8d85"
  in-pane: "#ffab5e"
  tag-ground: "#514189"
  tag-ground-hi: "#6452a4"
  on-tag-ground: "#efeaff"
  focus: "#86c5fb"
  on-act: "#161616"
  stage: "#000000"
  veil: "rgb(8 8 8 / 0.8)"
  veil-wash: "rgb(255 255 255 / 0.09)"
  on-veil: "#ffffff"
  on-veil-mid: "#cecece"
  on-veil-faint: "#868686"
  focus-on-veil: "#86c5fb"
  played: "#ffab5e"
  track: "rgb(255 255 255 / 0.28)"
  track-ring: "rgb(255 255 255 / 0.18)"
  box: "rgb(11 11 11 / 0.42)"
  box-hi: "rgb(11 11 11 / 0.66)"
  box-line: "#ffffff"
  tile-plate: "rgb(11 11 11 / 0.74)"
  tile-star-plate: "rgb(8 8 8 / 0.74)"
  tile-star: "#ffd54f"
  tile-track: "rgb(255 255 255 / 0.35)"
  close: "#c8402f"
  close-press: "#a83425"
  on-close: "#ffffff"
typography:
  title:
    fontFamily: Archivo
    fontSize: 1.3125rem
    lineHeight: 1.75rem
    fontWeight: 800
    letterSpacing: -0.015em
  welcome:
    fontFamily: Archivo
    fontSize: 1.5rem
    lineHeight: 2rem
    fontWeight: 800
  dialog:
    fontFamily: Archivo
    fontSize: 1.1875rem
    lineHeight: 1.625rem
    fontWeight: 800
  empty:
    fontFamily: Archivo
    fontSize: 1.0625rem
    lineHeight: 1.5rem
    fontWeight: 800
  heading:
    fontFamily: Archivo
    fontSize: 0.9375rem
    lineHeight: 1.25rem
    fontWeight: 800
  source:
    fontFamily: Archivo
    fontSize: 0.90625rem
    lineHeight: 1.25rem
    fontWeight: 800
  run:
    fontFamily: Archivo
    fontSize: 0.875rem
    lineHeight: 1.25rem
    fontWeight: 800
  row:
    fontFamily: Archivo
    fontSize: 0.875rem
    lineHeight: 1.25rem
    fontWeight: 600
  ui:
    fontFamily: Archivo
    fontSize: 0.8125rem
    lineHeight: 1.25rem
  small:
    fontFamily: Archivo
    fontSize: 0.75rem
    lineHeight: 1rem
    fontWeight: 600
  eyebrow:
    fontFamily: Archivo
    fontSize: 0.75rem
    lineHeight: 1rem
    fontWeight: 700
  micro:
    fontFamily: Archivo
    fontSize: 0.6875rem
    lineHeight: "1"
    fontWeight: 700
  key:
    fontFamily: Archivo
    fontSize: 0.75rem
    lineHeight: "1"
    fontWeight: 600
  wordmark:
    fontFamily: Archivo
    fontSize: 1rem
    lineHeight: 1.25rem
    fontWeight: 800
    letterSpacing: -0.02em
  glyph-play:
    fontFamily: Phosphor-Fill
    fontSize: 0.625rem
    lineHeight: "1"
  glyph-path:
    fontFamily: Phosphor-Bold
    fontSize: 0.6875rem
    lineHeight: "1"
  glyph-small:
    fontFamily: Phosphor-Bold
    fontSize: 0.75rem
    lineHeight: "1"
  glyph-check:
    fontFamily: Phosphor-Bold
    fontSize: 0.8125rem
    lineHeight: "1"
  glyph:
    fontFamily: Phosphor-Bold
    fontSize: 0.9375rem
    lineHeight: "1"
  glyph-bar:
    fontFamily: Phosphor-Bold
    fontSize: 1rem
    lineHeight: "1"
  icon:
    fontFamily: Phosphor-Bold
    fontSize: 1.125rem
    lineHeight: "1"
  glyph-rail:
    fontFamily: Phosphor-Fill
    fontSize: 1.25rem
    lineHeight: "1"
  glyph-none:
    fontFamily: Phosphor-Bold
    fontSize: 1.375rem
    lineHeight: "1"
  glyph-large:
    fontFamily: Phosphor-Bold
    fontSize: 2.375rem
    lineHeight: "1"
rounded:
  mark-badge: 5px
  thumb: 3px
  badge: 6px
  box: 7px
  nested: 8px
  control: 9px
  plate: 10px
  overlay: 12px
spacing:
  caption: clamp(2.25rem, 10dvh, 3rem)
  header: clamp(2.75rem, 12.5dvh, 3.625rem)
  tick-bar: clamp(2.75rem, 13dvh, 3.875rem)
  caption-button: min(2.875rem, 14dvw)
  mark: 1.5rem
  rail: 3.625rem
  rail-button: 2.375rem
  foot: 2.625rem
  progress: 0.625rem
  track-gap: 0.25rem
  splitter: 0.25rem
  grip: 1.625rem
  grip-width: 0.125rem
  bar-field: 1.75rem
  bar-search: 32.5rem
  bar-search-min: 5rem
  header-name-min: 4.5rem
  row: 2.25rem
  row-inset: 0.5rem
  row-gap: 0.1875rem
  indent: 1.125rem
  row-name-min: 3rem
  chevron: 1.25rem
  control: 2rem
  volume: 9.1875rem
  plate: 2.5rem
  plate-full: 40rem
  message-full: 28rem
  over-foot: 4.5rem
  chip: 1.625rem
  chip-remove: 1.125rem
  badge: 1.25rem
  mark-badge: 1rem
  tile-gap: 0.375rem
  tile-inset: 0.5rem
  grid-gap: 0.625rem
  grid-inset: 0.75rem
  box: 1.5rem
  tile-mark-gap: 0.25rem
  tile-star: 1.625rem
  tile-eye: 1.75rem
  tile-length: 1.375rem
  tile-plate: 0.4375rem
  tile-play: 0.9375rem
  tile-line: 0.25rem
  tile-figure: 0.4375rem
  tile-note: 4.25rem
  tile-none: 2.75rem
  heading: 1.75rem
  tile-caption: 1.5rem
  count: 3.25rem
  row-action: 4.625rem
  head-progress: 6rem
  ghost: 22rem
  ghost-thumb: 2.125rem
  ghost-thumb-height: 1.625rem
  term: 1.375rem
  card: 21.25rem
  card-gap: 0.875rem
  card-cover: 5.75rem
  card-cover-height: 4.375rem
  band-cover: min(11rem, 38dvh)
  band-cover-height: min(8.25rem, 28.5dvh)
  grid-least: max(2rem, 40dvh - 4rem)
  messages-least: 3rem
  band-least: clamp(0rem, 15rem - 100dvh, 3rem)
  notice-list: min(11.25rem, 37.5dvh)
  cover-choice: 3.25rem
  stage: clamp(0.375rem, 3dvh, 0.875rem)
  strip-frame: clamp(1.25rem, 15.5dvh - 1rem, 3.625rem)
  details-least: 4rem
  strip-gap: 0.5625rem
  strip-step: 1.75rem
  pane-set-least: 2.25rem
  pane-set-least-long: 4rem
  menu: 14rem
  menu-facts: 17rem
  offers: 13rem
  source: 2.5rem
  source-stuck: clamp(0rem, (100dvh - 12.5rem) * 1000, 2.5rem)
  picker-none: 8.75rem
  dialog: 47.5rem
  dialog-height: 28.75rem
  dialog-clear: clamp(0rem, 20dvh - 3rem, 2.375rem)
  said-least: 3.5rem
  dialog-rail: 13rem
  note: 34ch
  first-ways: 38.75rem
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
    typography: "{typography.glyph-bar}"
    width: "{spacing.caption-button}"
    height: "{spacing.caption}"
  caption-button-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg}"
  caption-button-close-hover:
    backgroundColor: "{colors.close}"
    textColor: "{colors.on-close}"
  caption-button-open:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg}"
  panel:
    backgroundColor: "{colors.panel}"
  panel-header:
    height: "{spacing.header}"
  panel-caption:
    textColor: "{colors.fg}"
    typography: "{typography.heading}"
  splitter-grip:
    backgroundColor: "{colors.line-strong}"
    width: "{spacing.grip-width}"
    height: "{spacing.grip}"
  button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
  button-hover:
    backgroundColor: "{colors.raised-hi}"
  button-disabled:
    textColor: "{colors.fg-dim}"
    borderColor: "{colors.line-off}"
  button-add:
    backgroundColor: "{colors.add}"
    textColor: "{colors.on-act}"
  button-favourite:
    backgroundColor: "{colors.favourite}"
    textColor: "{colors.on-act}"
  button-tag:
    backgroundColor: "{colors.tag}"
    textColor: "{colors.on-act}"
  button-move:
    backgroundColor: "{colors.move}"
    textColor: "{colors.on-act}"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-act}"
  glyph-button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.icon}"
    rounded: "{rounded.control}"
    size: "{spacing.control}"
  field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.nested}"
    height: "{spacing.bar-field}"
  search-field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
    width: "{spacing.bar-search}"
    height: "{spacing.control}"
  scrollbar-thumb:
    backgroundColor: "{colors.thumb}"
  scrollbar-thumb-hover:
    backgroundColor: "{colors.thumb-hi}"
  scrollbar-thumb-active:
    backgroundColor: "{colors.thumb-press}"
  tree-row:
    textColor: "{colors.fg}"
    typography: "{typography.row}"
    rounded: "{rounded.control}"
    height: "{spacing.row}"
  tree-row-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg}"
  tree-row-selected:
    backgroundColor: "{colors.chosen}"
    textColor: "{colors.fg}"
  tree-row-waiting:
    textColor: "{colors.fg-dim}"
    typography: "{typography.small}"
  tree-heading:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.fg}"
    borderColor: "{colors.line}"
    typography: "{typography.source}"
    height: "{spacing.source}"
  tree-rule:
    backgroundColor: "{colors.rule}"
  panel-foot:
    textColor: "{colors.fg-dim}"
    typography: "{typography.small}"
    height: "{spacing.foot}"
  panel-foot-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg-mid}"
  panel-foot-open:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg-mid}"
  progress-track:
    backgroundColor: "{colors.ground}"
    borderColor: "{colors.line}"
    height: "{spacing.progress}"
  progress-fill:
    backgroundColor: "{colors.fg-mid}"
  rail-button:
    textColor: "{colors.fg-mid}"
    typography: "{typography.glyph-rail}"
    rounded: "{rounded.control}"
    size: "{spacing.rail-button}"
  rail-button-selected:
    backgroundColor: "{colors.chosen}"
    textColor: "{colors.fg}"
  rail-badge:
    backgroundColor: "{colors.fg-mid}"
    textColor: "{colors.panel}"
    typography: "{typography.micro}"
    rounded: "{rounded.mark-badge}"
    height: "{spacing.mark-badge}"
  rail-badge-selected:
    backgroundColor: "{colors.fg-mid}"
    textColor: "{colors.panel}"
  notice:
    backgroundColor: "{colors.card}"
    textColor: "{colors.fg}"
    borderColor: "{colors.line}"
    typography: "{typography.ui}"
    rounded: "{rounded.overlay}"
  notice-warning:
    textColor: "{colors.danger-ink}"
  notice-question:
    textColor: "{colors.fg-mid}"
  notice-row:
    textColor: "{colors.fg}"
    borderColor: "{colors.rule}"
    height: "{spacing.control}"
  notice-row-hover:
    backgroundColor: "{colors.wash}"
  line-done:
    textColor: "{colors.add-ink}"
  breadcrumb-step:
    textColor: "{colors.fg-mid}"
    typography: "{typography.ui}"
    rounded: "{rounded.badge}"
  breadcrumb-step-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg}"
  breadcrumb-arrow:
    textColor: "{colors.fg-dim}"
    typography: "{typography.glyph-path}"
  breadcrumb-title:
    textColor: "{colors.fg}"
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
    backgroundColor: "{colors.card}"
    borderColor: "{colors.line}"
    rounded: "{rounded.overlay}"
  dropdown-option:
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.nested}"
    height: "{spacing.control}"
  dropdown-option-chosen:
    backgroundColor: "{colors.chosen}"
    textColor: "{colors.fg}"
  tile:
    backgroundColor: "{colors.wash}"
    borderColor: "{colors.line}"
    rounded: "{rounded.control}"
  tile-box:
    backgroundColor: "{colors.box}"
    borderColor: "{colors.box-line}"
    rounded: "{rounded.box}"
    size: "{spacing.box}"
  tile-box-hover:
    backgroundColor: "{colors.box-hi}"
  tile-box-ticked:
    backgroundColor: "{colors.move}"
    textColor: "{colors.on-act}"
    borderColor: "{colors.line}"
    typography: "{typography.glyph-check}"
  tile-eye:
    backgroundColor: "{colors.in-pane}"
    textColor: "{colors.on-act}"
    typography: "{typography.glyph-bar}"
    rounded: "{rounded.badge}"
    width: "{spacing.tile-eye}"
    height: "{spacing.box}"
  tile-star:
    backgroundColor: "{colors.tile-star-plate}"
    textColor: "{colors.tile-star}"
    typography: "{typography.glyph}"
    rounded: "{rounded.badge}"
    width: "{spacing.tile-star}"
    height: "{spacing.box}"
  tile-duration:
    backgroundColor: "{colors.tile-plate}"
    textColor: "{colors.on-veil}"
    typography: "{typography.key}"
    rounded: "{rounded.badge}"
    height: "{spacing.tile-length}"
  tile-scrub-track:
    backgroundColor: "{colors.tile-track}"
    rounded: "{rounded.thumb}"
    height: "{spacing.tile-line}"
  tile-scrub-fill:
    backgroundColor: "{colors.played}"
  tile-no-preview:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.fg-mid}"
    typography: "{typography.small}"
  tile-no-frames:
    backgroundColor: "{colors.tile-plate}"
    textColor: "{colors.on-veil-mid}"
    typography: "{typography.key}"
    rounded: "{rounded.badge}"
  tile-caption:
    textColor: "{colors.fg-mid}"
    typography: "{typography.small}"
    height: "{spacing.tile-caption}"
  run-heading:
    textColor: "{colors.fg}"
    typography: "{typography.run}"
    height: "{spacing.heading}"
  run-heading-count:
    textColor: "{colors.fg-dim}"
  selection-bar:
    backgroundColor: "{colors.panel}"
    borderColor: "{colors.line}"
    height: "{spacing.tick-bar}"
  selection-count:
    textColor: "{colors.fg}"
    typography: "{typography.heading}"
  pane-picture:
    borderColor: "{colors.line}"
    rounded: "{rounded.control}"
  video-plate:
    backgroundColor: "{colors.veil}"
    textColor: "{colors.on-veil}"
    typography: "{typography.ui}"
    rounded: "{rounded.plate}"
    height: "{spacing.plate}"
  video-plate-glyph:
    textColor: "{colors.on-veil}"
    typography: "{typography.glyph-bar}"
  video-plate-track:
    backgroundColor: "{colors.track}"
  video-plate-thumb:
    backgroundColor: "{colors.played}"
    rounded: "{rounded.thumb}"
  video-plate-speed:
    textColor: "{colors.on-veil}"
    typography: "{typography.ui}"
  video-plate-volume:
    backgroundColor: "{colors.veil}"
    rounded: "{rounded.control}"
    width: "{spacing.control}"
    height: "{spacing.volume}"
  pane-disclosure:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
  pane-disclosure-hover:
    backgroundColor: "{colors.raised-hi}"
  pane-disclosure-open:
    backgroundColor: "{colors.raised-hi}"
  action-bar:
    backgroundColor: "{colors.panel}"
    borderColor: "{colors.line}"
    height: "{spacing.header}"
  menu:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.line}"
    rounded: "{rounded.overlay}"
    width: "{spacing.menu}"
  menu-item:
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
    rounded: "{rounded.nested}"
    height: "{spacing.control}"
  menu-item-hover:
    backgroundColor: "{colors.chosen}"
  menu-item-glyph:
    textColor: "{colors.fg-mid}"
  menu-item-glyph-add:
    textColor: "{colors.add-ink}"
  menu-item-glyph-favourite:
    textColor: "{colors.favourite-ink}"
  menu-item-glyph-tag:
    textColor: "{colors.tag-ink}"
  menu-item-glyph-move:
    textColor: "{colors.move-ink}"
  menu-item-glyph-danger:
    textColor: "{colors.danger-ink}"
  menu-rule:
    backgroundColor: "{colors.rule}"
  menu-facts:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.fg-mid}"
    typography: "{typography.small}"
    width: "{spacing.menu-facts}"
  menu-facts-name:
    textColor: "{colors.fg}"
    typography: "{typography.heading}"
  offer-list:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.line}"
    rounded: "{rounded.overlay}"
    width: "{spacing.offers}"
  picker-source:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.fg}"
    borderColor: "{colors.line}"
    typography: "{typography.source}"
    height: "{spacing.source}"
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
    backgroundColor: "{colors.ground}"
    rounded: "{rounded.nested}"
    height: "{spacing.chip}"
  empty-state-glyph:
    textColor: "{colors.fg-dim}"
    typography: "{typography.glyph-large}"
  stand-in:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.control}"
  filmstrip:
    backgroundColor: "{colors.panel}"
    padding: "{spacing.strip-gap}"
  filmstrip-frame:
    borderColor: "{colors.line}"
    rounded: "{rounded.box}"
    height: "{spacing.strip-frame}"
  filmstrip-step:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.glyph-bar}"
    rounded: "{rounded.control}"
    width: "{spacing.strip-step}"
    height: "{spacing.strip-frame}"
  facts-term:
    textColor: "{colors.fg-dim}"
    typography: "{typography.ui}"
  facts-value:
    textColor: "{colors.fg}"
    typography: "{typography.ui}"
  chip-tag:
    backgroundColor: "{colors.tag-ground}"
    textColor: "{colors.on-tag-ground}"
    typography: "{typography.small}"
    height: "{spacing.chip}"
  chip-tag-hover:
    backgroundColor: "{colors.tag-ground-hi}"
  chip-tag-inherited:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.fg-mid}"
  chip-label-key:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.fg-mid}"
    rounded: "{rounded.nested}"
  chip-label-value:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
  settings-dialog:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.line}"
    rounded: "{rounded.overlay}"
    width: "{spacing.dialog}"
    height: "{spacing.dialog-height}"
  settings-backdrop:
    backgroundColor: "{colors.scrim}"
  settings-rail:
    backgroundColor: "{colors.panel}"
    width: "{spacing.dialog-rail}"
  settings-title:
    textColor: "{colors.fg}"
    typography: "{typography.dialog}"
  settings-section:
    textColor: "{colors.fg}"
    typography: "{typography.row}"
    rounded: "{rounded.control}"
    height: "{spacing.row}"
  settings-section-chosen:
    backgroundColor: "{colors.chosen}"
  settings-row:
    textColor: "{colors.fg}"
    typography: "{typography.row}"
  settings-box:
    backgroundColor: "{colors.panel}"
    borderColor: "{colors.line}"
    rounded: "{rounded.overlay}"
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

**The reference is [docs/design/LOOK.md](design/LOOK.md)** and the drawings beside it. Where the build
departs from the drawings, DECISIONS.md "The look" says so.

The chrome is neutral grey with black lines, and the type is heavy. The pictures are most of the
colour on screen. **There is no accent, and a colour says what kind of act it is:** green adds, yellow
is a favourite, purple a tag, blue what moves files, what is ticked and where the keyboard is, orange
the picture the pane shows and how far a video has played, red what deletes and what failed.
**What can be pressed looks as if it can**: it stands on a hard black shadow. **The place, the option and the setting
that is on have no colour:** they are a lighter grey, darker in Light, in bolder type.

## Colors

Three themes hang on `data-theme` at the root element. **Dark** is in force without it, and is what
the front matter lists; **Light** and **Black** each list in `app.css` only what they change.
Settings › Appearance chooses one, or **System**, which is Light or Dark as Windows is. The greys are
neutral in all three, never tinted.

| Role | For |
| --- | --- |
| `ground` | The window body, the grid's surround, the gap a splitter sits in; a source heading its folders in navigation or a picker; and what is sunk: a field, a label chip's key half, a trough, a key chip, a progress track. |
| `panel` | The bar, navigation, the pane, the grid's header row, the filmstrip, Settings' rail and the boxes in its sections; an inherited tag that searches, a tile still being read. |
| `card` | What opens over the window: a menu, a picker, a dropdown's list, a sheet, Settings, what is dragged; and a message over the grid or beside the folded rail. |
| `raised`, `raised-hi` | A control at rest, and under the pointer, open or on. |
| `wash` | A row or a control that is not raised under the pointer, or while what it opened is open; an inherited tag that cannot be pressed; a tile under its picture. It is opaque, so a control that stands on one takes `chosen` instead. |
| `chosen` | The place, the option and the setting that is on, in `fg`; a menu's, a list's or a picker's row under the pointer or the keyboard; and a control under the pointer where its row or header is on a `wash`. |
| `drop` | A row of navigation that will take what is dragged over it: about a quarter `move` over `panel`, and opaque, since a source's heading lies over other rows. |
| `hatch`, `hatch-alt` | The stand-in for a picture whose thumbnail is not made yet. |
| `line` | The outline and the hard shadow of a control and of what opens over the window; the outline of a message, a cover and a progress bar; and a panel's edge. Black, or all but, in every theme. |
| `rule` | The quieter line between the rows and groups of a menu, a message's list, a table or Settings. |
| `line-off` | The outline of a button that cannot be pressed now. |
| `line-strong` | An outline that has to be seen: an unticked checkbox, the search field while it has the caret from a click, the dashes round a pill that adds and round the place the search field offers; a splitter's grip; and the files stacked behind a dragged one. |
| `fg`, `fg-mid`, `fg-dim` | Ink: titles and body; a control's label at rest; counts and captions. |
| `fg-faint` | Glyphs alone: the foot's glyph while the index cannot be opened, an offline source's glyph, an unfocused window's caption glyphs. Never text, not even a placeholder, a hint, a zero or a row that cannot be picked: those are `fg-dim`, since it is under 4.5:1. |
| `focus` | Where the keyboard is, and only that: a 3px blue ring, 3px clear of the element and 1px clear of a field. On the glass over a picture it is `focus-on-veil`. |
| `add`, `add-ink` | A button that adds a source or a folder; the icon of an option that adds one, or a new tag, key or value; the check beside what is done. |
| `favourite`, `favourite-ink` | A favourite's button; its icon in a menu, and the star of one in navigation. |
| `tag`, `tag-ink` | A button that tags; the icon of an option that does. |
| `tag-ground`, `tag-ground-hi`, `on-tag-ground` | A tag's pill, under the pointer, and its words. |
| `move`, `move-ink` | A button that moves files or puts them back, the box that is ticked and the ring on its tile; the icon of an option that moves or restores, and the ring on what will take a drag. |
| `in-pane` | The item the pane shows: the ring on its tile and frame, and the plate its eye is on. |
| `danger` | A button that deletes or forgets. |
| `danger-ink` | Words and glyphs that failed or were refused, the icon of an option that deletes, and the outline of a field, a tag or a key that was. |
| `on-act` | Near-black words and glyphs on any of the act colours, in every theme. |
| `stage` | Full screen's ground, black behind the picture in every theme. The bars over it stay on `panel`. |
| `veil`, `veil-wash` | Dark glass over a picture, for what must read on any photograph, and the white laid over it under the pointer. |
| `on-veil`, `on-veil-mid`, `on-veil-faint` | Ink on that glass: what it says; a control on it at rest; one that cannot be pressed. |
| `played`, `track`, `track-ring` | How far a video has played; the track still to play, and the ring its thumb wears while it is held. |
| `box`, `box-hi`, `box-line` | A tile's selection box before it is ticked: its glass, that glass under the pointer, and its white outline. |
| `tile-plate`, `tile-star-plate`, `tile-star`, `tile-track` | On a tile: what a video's length stands on, what the star does, the star, and the part of the scrub line still to come. |
| `close`, `close-press`, `on-close` | The window's close button under the pointer and pressed, red as Windows has it. It is a convention of the window's, not the colour of an act. |
| `scrim` | Behind the Settings dialog; the window stays legible under it. |
| `thumb`, `thumb-hi`, `thumb-press` | A scrollbar's thumb at rest, under the pointer and dragged. |

**Each act has a fill and an ink.** The fill goes under near-black words and is bright in every
theme; under the pointer it is mixed with white, `--act-lit` of it kept. The ink is the same colour as a mark or a word on a panel, and in Light it is a darker shade,
because the fill does not read on white. In Dark and Black the two are equal.

**What lies over a picture keeps one set of values in every theme**, `veil` to `tile-track`,
since the picture under it does not change. `glass` is the class that lays the `veil` and swaps
the focus ring for its own. `stage` keeps one value in every theme too, and what is written straight
on it takes the `on-veil` inks: an empty place's glyph and words, or a file's extension. The ring of a
picture that fills the window is `focus-on-veil` with a line of `veil` inside it, `focus-ring-window`, so
it is seen on a white picture. It is drawn only as the keyboard comes back to the picture from a bar, in
the room between the bars, and always round a file that cannot be shown; every other ring on `stage` stays the theme's `focus`.

**Contrast is measured, not asserted.** In each theme `src/styles/tokens.test.ts` paints every ink
on every surface it stands on and fails under 4.5:1 for words and 3:1 for a mark that carries
meaning; `src/ui/ink.test.tsx` holds a hint, a placeholder and a row that cannot
be picked to 4.5:1 where each is drawn. **`fg-dim` falls short on `raised-hi` and `chosen`**, so
`ground-lit` and `ground-chosen`, the classes that lay them, make it `fg-mid` for what is inside.
`in-pane` reaches 3:1 on every surface in Dark and Black and on none in Light, where the ring is never
alone in saying it: a tile has the eye, and a frame in the strip, which has no plate,
is the one at full strength while the rest sit back at `--strip-rest`.

## Typography

Archivo, bundled, for everything but a path, in four weights: 500 for words, 600 for rows, options
and counts, 700 for buttons, 800 for titles and for what is chosen. Its figures are not all one
width until `tabular-nums` makes them so, and every count, size, length and date in a column asks for
that; `tokens.test.ts` holds it at each weight. **A path and nothing else** is IBM Plex Mono at 400,
always with `font-normal`, since that is its one weight. **Glyphs** are Phosphor, drawn by codepoint:
the fill family in a navigation row or a settings section, where the glyph names a thing, and the
bold family on a control, where it names an action. All ship inside the app and are never fetched.

| Role | Size and line, weight | For |
| --- | --- | --- |
| `welcome` | 24 on 32, 800 | The first launch's line. |
| `title` | 21 on 28, 800, tight | The place the grid shows, and the words of a search. |
| `dialog` | 19 on 26, 800 | Settings' own name, and the name of the section it shows. |
| `empty` | 17 on 24, 800 | An empty place's line, and the first launch's where it is short of height. |
| `heading` | 15 on 20, 800 | A panel's name, a menu's or a sheet's heading, the name of a folder a search found. |
| `source` | 14.5 on 20, 800 | A source's name, heading its folders in navigation or a picker. |
| `run` | 14 on 20, 800 | The heading over a run of tiles, its count at 600. |
| `row` | 14 on 20, 600 | A navigation row, 800 when it is the open one; a folder in a picker. |
| `ui` | 13 on 20 | The working size: prose and a fact's value at 500, a menu's row and a step back in the breadcrumb at 600, a button at 700. |
| `small` | 12 on 16, 600 | A count, a chip, the line under a tile. |
| `eyebrow` | 12 on 16, 700 | A fact's term, a group of settings, a table's heading row. |
| `key` | 12 on 12, 600 | A destination key's digit; the key at the end of a menu's row; a video's length on its tile, at 700. |
| `micro` | 11 on 11, 700 | A count that rides a glyph. |
| `wordmark` | 16 on 20, 800, tight | The name beside the mark in the bar. |
| `glyph-play`, `glyph-path`, `glyph-check` | 10, 11 and 13 | The play before a video's length. The chevrons of the breadcrumb and of a path in the details. The check in a tile's box. |
| `glyph-small`, `glyph`, `icon` | 12, 15 and 18 | A dropdown's caret, and the pane's details'. Chevrons, a menu option, a tile's star. A control's or a row's glyph. |
| `glyph-bar` | 16 | Every glyph in the window bar and on the video plate, a strip step, and a tile's eye. |
| `glyph-rail` | 20 | A place's glyph in a folded panel's rail, and the glyph of a message over the grid. |
| `glyph-none` | 22 | The glyph on a tile with No Preview, and on a folder's cover with nothing to show. |
| `glyph-large` | 38 | The glyph that stands in an empty pane or an empty place. |

Nothing is set in capitals.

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
it appears: what a menu's row, a tooltip and a banner's button do alike, they call alike.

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
screen's keys are **label keys** (214 tags | 4 label keys, Rename Label Key), so "key" alone is
always a destination key. A paste and a drop that ask which sorting source both ask
**Copy 3 Files Into**. A path written out is joined with " › ". Where Windows has a name, it is
Windows': **Restore Down**, **Copy as Path**, and the system pickers titled **Add Source** and
**Export to Zip**, filtering **Zip files (\*.zip)**. A launch that fails says why in the system's
message box, titled **Filmstrip Could Not Start**: what failed, then the reason's sentence.
Apostrophes are typographic, "Filmstrip’s", and a row's line that reads as a sentence opens with a
capital: "Backing up…".

A line or a question says what happens to the files, never to a part of the app: "Moved 3 of 5 files
to Cairo. 2 stayed in Trips.", not that the other two are in the banner. Two facts are two
sentences, never one with a line or a dot between them: "Lisbon could not be deleted. Its 214 files
are in Inbox." A question that takes something away names all of it: Remove Source says "The folder
and its files stay on disk. What you added to them in Filmstrip is lost: tags, labels, notes,
statuses, favourites, covers and destination keys.", a folder on a drive with no bin says "USB Drive
(E:) has no Recycle Bin. Its 214 files, 3.1 GB, will be deleted permanently. Undo cannot bring them
back.", and a backup's question ends "…favourites and destination keys go back to then, and Undo
forgets what came after." A question that has several answers asks: "Lisbon holds 214 files. Where
should they go?", over **Move Without Asking Next Time**. With one answer it asks for that one:
"Lisbon holds 214 files. Delete them too?" A tag comes off as it went on, "Removed felucca from 12
files." or "Could not remove felucca from 12 files.", and Undo says "felucca is back on 12 files."
An offline source at the foot is "Archive is offline. Its 6,120 files were last indexed on 3 Oct.",
with "last indexed today" on the day. An export names its files by **Keep Names** or
**Folder and Date**, and a taken name is "Trips.zip is already in Exports. Choose another name." A
rename in place has no ellipsis: Rename Tag, Rename Label Key, Rename Value. The band's pencil is
**Choose Cover** while the first picture stands in and **Change Cover** once one is chosen, since
each says what the click does.

A label may be contracted, **Can’t Play Here**; a sentence is not: "A name cannot contain “:”."
**Can’t Show Here** is a picture's. The message is never cut: the extension is beside it, then
**Open with Default App**, whose glyph stands for its words where they do not fit; where the
extension does not fit either, it leads the figures in the header. With no sources the grid says
**No Sources Yet**, "Add a folder of pictures and videos to start. Your files stay where they are,
on this computer." A move into a folder made on the way is one line, "Created Khan in Trips and
moved 3 files to it.", and one Undo, "3 files are back in Cairo. Khan is gone from Trips." With
something else in the folder since, the undo's line ends "Khan is not empty, so it stayed in Trips."
A folder goes in as "…and moved Lisbon to it.", files out of the Trash as "…and restored 3 files to
it.", and one done in part counts as any act does: "Created Khan in Trips and moved 2 of 3 files to it.
1 stayed in Cairo." A folder made for a destination key says "Created Khan in Trips." alone. Under the
name, "A name cannot contain “:”.", "Windows keeps the name NUL.txt for itself." and "Trips already has a
folder named Lisbon." say what is wrong with it; anything else is "Could not create Khan in Trips.
Windows refused access."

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
field's offer has Tab once something is typed, while no row of the list is lit. While the focus is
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

- **The bar** is `caption` tall, **every column's header row** `header`, so their lines meet in one,
  and **the bar for ticked files** `tick-bar`, each with its `--outline` of `line` inside it. In a
  window short for its text the three give up height, down to what they hold: DECISIONS.md
  "The window". A folded panel leaves a `rail`, wide enough for a `rail-button` and the count on it.
- **Between columns**, a `splitter`-wide gap of ground holds a small grip. Beside a folded panel the
  gap closes, and the grip lies on the rail's inner edge.
- **Controls** are `control` tall, and no other control height exists. **Navigation rows** are
  `row` tall, inset from the panel edge by `row-inset`, `row-gap` apart; a level of nesting is one
  `indent` and nothing else, and a source's own folders have none. Too deep for the panel, the indent
  gives way and the name keeps `row-name-min`, as a name being edited does. The Sorting Box's name alone
  goes below it, so that its count is never cut.
- **Tiles** are `grid-gap` apart and `grid-inset` in from the grid's edges, its scrollbar 4px clear of
  the edge; what sits on a tile sits `tile-inset` from its corner.
- **The pane** stacks its details when opened, at most half its height; the picture, taking the
  rest and standing on the panel `stage` in from it; the action bar; and the filmstrip, its frames
  `strip-frame` tall and `strip-gap` apart, each the `--aspect-strip` shape whatever the picture's
  own. A step stands beside either end of the strip, clear of it. In a short window `stage` and
  `strip-frame` get smaller; then open details give way, down to `details-least`; and past the room
  a video's plate needs the pane scrolls. Over the grid the pane is never wider than the window.
- **The pane shows `--pane-set` files at most**, twelve, a count rather than a length, set from
  the frame rate measured with that many originals on screen. It plays every clip among them that
  the machine keeps time with; the ones added last pause while it falls behind, holding the frame
  they reached with nothing drawn on them, so a paused clip has no shape of its own. Dropped
  together they share one scale, and none is drawn under `pane-set-least` on its shorter side or
  `pane-set-least-long` on its longer, so its × and a video's mute fit a `tile-inset` in. A file
  with no shape to draw stands in at that floor.
- **Settings** is `dialog` wide and `dialog-height` tall, never more than the window, with a
  `dialog-rail`-wide rail of sections, never more than half of it.
- **What opens from a button** is a `tile-gap` from it, and on the other side of the button when it
  would not fit where it is with its shadow. A menu or a picker placed at a point stays a `tile-inset`
  inside the window, its shadow included.

## Elevation & Depth

Depth is lightness first: `ground`, `panel`, `card` and `raised` step apart, and an `--outline`
(2px) of `line` marks a panel's edge. A shadow is hard: the black of the outline it belongs to, down and to
the right, with no blur.

**What lies over the window has the larger one.** `overlay` is `card` in an `--outline` (2px) of `line`
at the `overlay` corner, on a shadow `--drop` (4px) deep: a menu, a dropdown's list, suggestions, the
picker, a sheet, the totals and Settings. The outline is a border, so what fills the box to its
edges, as Settings' rail does, never covers it. These sit in the browser's top layer, so nothing
clips them. A tooltip has the outline and no shadow.

**They fade and grow as they open, and go the way they came.** A menu, a list, a picker or a sheet
starts at 0.96 of its size over `--motion-quick`, from the corner nearest what it opened from. One that
hangs from its button and flips to the button's other side keeps the corner it would have had
unflipped, now the far one. Settings starts at 0.97 over `--motion-size`, from its middle, its `scrim`
fading with it. On its way out it keeps what it held and takes no click. A list that follows typing,
suggestions or a tag field's offers, goes at once: it comes and goes between two letters.

**One soft shadow is left**, `shadow-overlay`, under a folded panel opened over the grid at
`--z-overlay`. What is dragged and what the search field refuses lie over the window with the outline
and no shadow, since neither can be pressed.

**The small one says a thing can be pressed.** `raise` draws both parts of it: an `--outline` (2px) in
`line` inside the edge, and a shadow of the same black, `--raise` (2px) down and to the right, with no
blur. Under the pointer the control lifts by `--lift` (1px) and the shadow deepens by as much, so its
far edge stays where it was; pressed, it goes down onto the shadow in `--motion-press` (40ms). While a
menu, a dropdown's choices, the tag sheet or a question's folded answers are open, the button they
came from stays lifted; Move to… and Export… settle back. What opens stands against the button's place
at rest and keeps still while it moves. A button that cannot be pressed now lies flat: no fill, no
shadow, a `line-off` outline, its words and its glyph in `fg-dim`. None of it takes room or moves what
stands beside it. Under reduced motion it lifts and goes down at once. A folder a search found is as
large as several buttons, so `raise-card` makes its shadow `--raise-card` (3px) deep, and its focus
ring stands clear of that.

**Nothing else is raised.** A count, a heading, a message, a plain fact and a tag that cannot be
pressed are flat, and a message's outline alone sets it off: only the buttons in it are raised. So is
a row, in navigation, a menu or a list, and what acts at a row's end or puts a thing away: a ⋯, a ×, a
step back. A picture and a tile never move, and what acts on a picture is glass. A parent that clips
leaves a raised control the shadow's and the focus ring's room; `src/app/raised-room.test.tsx` looks
for one that does not.

## Shapes

Six radii: `overlay` for what lies over the window, a message over the grid and a folder a search found; `plate` for a video's
controls; `control` for a control, a row, a tile and the picture in the pane; `nested` for anything
inside one, such as an option, a label chip or a small button; `box` for a tile's selection box, a
frame of the strip, a destination key, a picture in the cover picker and the one on a folder's card; `badge` for a small plate over a picture, a
checkbox, the Tab key in the search field and a step of the breadcrumb. A tag is a pill, so the two chip families differ by
shape, never by height.

**An upright line stands between two figures side by side**, "384 files | 2.9 GB": `upright`,
2px wide, as tall as the figures, in their own ink at 40%, 8px clear of each. It is read aloud as a
pause and never as a symbol. A tooltip and a control's spoken name are one string, and keep a middle dot.

**A field is sunk**: `field` is `ground` in an `--outline` of `line`, or of `danger-ink` while what it
holds is refused. **A scrollbar is a rounded `thumb` in a `line` outline**, `--scrollbar` (10px) wide,
on no track and with no arrows, `thumb-hi` under the pointer and `thumb-press` while it is dragged. The
grid keeps its room whether it scrolls or not, so a picture never changes size as the bar comes and
goes. Navigation's has a column of its own, `scroll-column`, behind an `--outline` of `line` as tall as
the list, there only when the list is longer than its panel.

## Components

Every state is designed: at rest, under the pointer, pressed, keyboard focus, and current or
chosen where it applies. **Hover is a step along a control's own colour**: a grey one goes lighter in
Dark and Black and darker in Light, one filled with an act's colour goes lighter in all three. Focus is
a 3px blue `focus` ring outside the element and its shadow, only for the keyboard; a control flush to
the window's edge, or an option flush in a menu or a segmented trough, takes it inside.

- **Glyph.** A square 1em across, drawn from its Phosphor codepoint; it takes its size and ink
  from where it sits. Filled names a thing, outlined names an action; the pane's panel glyph is
  the navigation's, mirrored.
- **Wordmark.** The mark, a `mark` square, and the name in `wordmark`, in `fg`, falling to `fg-dim` while another
  window has focus. Neither shrinks: the search field narrows first, to `bar-search-min`, and in a
  bar narrower than `--container-bar-name` the name goes whole and the mark stays.
- **Caption buttons.** As wide as Windows' own, `glyph-bar` glyphs in `fg-mid`, on a `wash` under
  the pointer; close turns `close` red. The gear for Settings sits before them at their width and
  keeps the `wash` while Settings is open. While another window has focus they fall to `fg-faint`.
- **Panels.** `panel`, an `--outline` of `line` at the edge facing the grid, a header row with the
  panel's name in `heading` and its fold button.
- **Button.** A named move in words: raised, `control`-tall at the `control` corner, bold `ui` text, a
  glyph before the label where it has one and a count or chevron after it. **Its `kind` is the act it
  does, and gives it its fill:** `add` for a source, `favourite`, `tag`, `move` for what moves a file
  or puts it back, `danger` for what deletes or forgets, each with its words, its glyph and its count
  in `on-act`. Anything else is `plain`, `fg` on `raised`: copying, exporting, opening, undoing,
  saving, cancelling. A plain one stays `raised-hi` while the sheet it opened is open, and a coloured
  one keeps the lighter fill the pointer gives it. Every button that acts takes a kind, the glyph
  button too. Its label is Title Case, as every label is: "Words" above. A label does not wrap: too
  little room ends it in an ellipsis, and the panel it sits in stops before it comes to that.
  DECISIONS.md "The frame". Only in Settings, which no panel's width protects, a named act goes over
  lines and the button grows with it. A row's own button, as a backup's Restore… is, and a field's own Cancel
  and Save, are the small one: `chip`-tall at the `nested` corner, `small` text. Disabled, either size
  of any kind lies flat and the pointer lights nothing, as Empty Trash… does while its question is
  open.
- **Glyph button.** The button as a `control` square holding a glyph, of any kind. Beside a title it is
  the small one, as Details is: a `chip` square at the `nested` corner, its glyph `glyph-small`.
- **Tree row.** Chevron, glyph and name, and nothing to press: what a row can do is on its menu, the
  Sorting Box's Add Sorting Source… included. The name is `fg` and the glyph `fg-dim`, a folder's open
  while it is; under the pointer a `wash`; selected, `chosen` with both in `fg` at 800. A folder with
  folders in it has a chevron that turns as it opens, on `chosen` under the pointer, and a row
  without, the app's own places and a favourite included, keeps the chevron's room, so every glyph
  at a level stands in one column. A folder whose source is away is `fg-dim`, its glyph too; only
  the heading over it says `offline`. The Sorting Box ends in how many files wait in it, in `small`
  tabular `fg-dim`, and says nothing when none do. No row says what it holds: its menu does. Renamed
  in place, the name becomes a `chip`-tall field at the `nested` corner, the whole name selected in
  `fg-mid` with `panel` ink, as any selected text is; the row keeps everything else. A folder's name
  that is taken turns the outline red, and where it is taken comes down under the row as a
  push-down, in `small` `fg-dim`, lined up with the name; where its longest word has no room there, it
  gives up the indent and the glyph's room and runs across the row. The list scrolls as it opens until
  the field and the whole of it are in sight, or the field alone where both do not fit. New Subfolder's row is the same field,
  arriving in its place among the folders it joins. With no sources the app's own two are quiet:
  `fg-dim` names, `fg-faint` glyphs, no wash, no menu and no tab stop. While no library source is
  there, one `small` `fg-dim` line stands under a `rule` where they will be.
- **Source heading.** A source's row in navigation, the picker's heading in a panel: a `source`-tall bar
  of `ground` across the panel between two `--outline`s of `line`, two that touch sharing one, its
  chevron, its glyph and its name in `source`. It stays at the top while its folders scroll under it,
  until the next one pushes it out, and is a row in every other way: a `wash` under the pointer,
  `chosen` when it is where you are, the focus ring inside its lines. One whose drive is away is
  `fg-dim` with an `fg-faint` glyph and ends in `offline`, `small` `fg-dim`; in a panel narrower than
  `--container-offline` the word goes and its glyph is the `unplugged` one.
- **Favourite place.** A tree row at the first level: a filled star in `favourite-ink` where the
  glyph would be, the name, then the folder it is in right after it in
  `small`, quieter than the name. A source's has no parent. The group
  stands between the app's two places and the sources, a `rule` above it. Where you are, it is
  `chosen`, and so is the place's own row.
- **Rail button.** A folded panel's place: a `rail-button` square holding a filled glyph, `glyph-rail`,
  `chosen` with `fg` ink when it is where you are, a `wash` under the pointer otherwise. The Sorting
  Box's rides how many files wait in it on its top-right corner, a `mark-badge` plate of `fg-mid` with
  `micro` figures in `panel`; where the squares scroll it draws in to clear the scrollbar. With no
  sources the Sorting Box's and the Trash's are quiet, as their rows are: the glyph `fg-faint`, no
  wash and nothing to press. In a window too short for them the squares scroll between the header
  and the foot.
- **Panel foot.** Pinned under a panel: a `foot`-tall baseline of what the library holds and weighs,
  41,236 files | 312 GB, in `small` tabular `fg-dim` after the source glyph, under an `--outline` of
  `line`. What is under way and what has just happened stand above it, each under a line of its own,
  and it never moves. The baseline is a button: a `wash` and `fg-mid` under the pointer, and while its
  totals are open, its focus ring inside, flush to the edge. Where the line does not fit, "files" goes
  first, then the size, whole, and the count stands alone; the tooltip then gives the whole line.
  Folded, it keeps its glyph alone, the line in its tooltip. While the index cannot be opened it says
  nothing: its glyph alone in `fg-faint`, and it does not open. Its totals open as tallies a
  `tile-gap` above the foot and whatever line stands on it and a `tile-gap` in from its left edge,
  which is the window's, flipping below only without room; folded, a `tile-gap` beside the rail and up
  from the window's foot. All of it takes two thirds of the panel at most, what stands over the
  baseline scrolling past that, back to the top for news, or as near it as keeps the button with the
  keyboard in sight.
- **Work line.** Work under way, above the baseline: what is being done in `ui` at 600 in `fg`, on two
  lines at most, its percentage at the end, and a × where it can be stopped; under them a bar the
  panel's width, `progress` tall on `ground` in an `--outline` of `line`, filling with `fg-mid`. Its
  tooltip is the whole of what it says and how much is left. Folded, the rail keeps the bar alone.
  Indexing has the lowest, "Indexing 1,204…", there only while a walk runs, and no ×.
- **Tallies.** Figures under a heading in the menu's surface and width: the `heading`
  `chip` tall, then rows `chip` tall, each a name in `ui` `fg-dim`, its count right-aligned in
  tabular `fg-mid`, `fg` for the figure the rest add up to, and a quiet trail in `small` `fg-dim`,
  a size or how many are away; a `rule` between groups. What the figures cannot vouch for
  follows in `small` `fg-dim`, a line each, after the `unplugged` glyph in `fg-faint`.
- **Notice.** A banner above the grid: flat, on `card` in an `--outline` of `line` at the `overlay`
  corner, `grid-inset` in from the grid's edges and from the one over it. Its glyph is a
  `danger-ink` `warning` at `glyph-rail`, the only colour in it; then the sentence in bold `ui`, its
  buttons, and × at the far end. The buttons go under the sentence where beside it they would leave
  it no room, and × keeps the first line. Its list opens in place under the line, `notice-list` tall
  at most: `eyebrow` headings over rows at least `control` tall, an `--outline` of `rule` over each,
  each row the name in `fg`, ending in an ellipsis and then whole in its tooltip, why in `fg-mid`,
  whole on as many lines as it takes, and at its end a quiet way to go and look, `chosen` under the
  pointer since its row is then on the `wash`. What the walk could not read is a row per file: its
  path from inside its source, its Reason and its Attempts. What an act or an undo could not finish
  is grouped under a heading per place it is still in, "Reason" said over the first; a file emptied
  from the Recycle Bin outside the app is under Gone from the Recycle Bin, last, and one the index
  forgot under Gone from the folder or source it was last in, neither with a way to look, and Retry
  stays only while a row of neither kind could succeed. Its toggle is Show Files and Hide Files, a
  caret after it while open, or Show All and Hide All once a folder is among the rows. However many
  there are they take half the grid's column at most and scroll in it, less when a folder's details
  are open: the grid keeps `grid-least` and the bar for ticked files its whole height, the messages
  are never under `messages-least`, and from there they and the details grow by the same amount,
  each up to what it holds. One that arrives out of sight is scrolled to, from its first line where
  it is taller than its room, and leaves the keyboard and a question being answered where they are.
- **Question.** The notice's shape, asking: a `question` glyph in `fg-mid`, since nothing has
  failed, the question and × to answer none on one line; under the question its answers as buttons,
  those that move the files `move` with the folder glyph and, at the far end of the line, the one
  that destroys, `danger` with the trash; under them, where an answer can be kept, a checkbox. The
  answers hold the line or all fold into one button with a caret, whose menu names them, glyphs in
  `move-ink`, a `tile-gap` under it; folded answers that still do not fit take a line each,
  left-aligned, their words over two where one is too short. Only the answers ever change shape. An
  answer that needs telling from the next carries quiet words after its label, on the line and in
  the fold alike. Why it is asked can stand under the question in `small` `fg-dim`. A question about
  several files has Hide Files before × and their list under its answers, as the notice's, each
  file's size where a reason would be. Where an answer cannot be undone the keyboard starts on the
  way out, ×; over the grid, Delete's question about a drive with no Recycle Bin puts Cancel after
  its answers in place of ×, with the focus, and Hide Files takes ×'s place. Asked while the
  messages are scrolled, it is scrolled to, and where it does not all fit, to the button that has
  the keyboard. The second click of a double click on an answer does nothing.
- **Selection bar.** The grid's own foot row while anything is ticked: `tick-bar` tall on `panel`
  under an `--outline` of `line`, growing up from the foot over `--motion-size`, the grid giving up its
  height; nothing in it fades or slides. From the left: "2 selected" in `heading` `fg`, **flat words
  and never a button**, its size after an upright line in `small` `fg-dim`, and an `--outline`-wide
  `rule` that parts what is said from what can be pressed. Then Select All, the set's verbs as
  buttons, each of its kind, Delete with the count, and × at the far end. What has no room leaves for a
  More menu in a fixed order. Past that the space closes up, then Move to… or Restore keeps its glyph
  alone, the `rule` goes, and last the word "selected"; the count, that button and × never leave.
- **Dismiss.** A flat `control` square holding ×, `fg-mid` with no outline, the `wash` and `fg` under
  the pointer: the way to put something away.
- **Key chip.** A destination key drawn as a key: its digit in bold `ui` in `fg`, a `chip` square
  at the `box` corner on `ground` in a `line` outline, flat. It heads its row in Settings › Destination Keys and
  is drawn nowhere else; a key whose folder has gone is `danger-ink` in an outline of the same.
- **Place button.** A folder as a plain button that picks another: `control` tall at the `control`
  corner, the folder's glyph in `fg-mid`, the name in bold `ui` `fg`, the folder it is in after it in
  `small` `fg-dim` as Move to… says it, and a caret at its end. With nothing chosen it reads Choose
  Folder… in `fg-mid`, with neither glyph nor caret; for a folder that has gone its name and its
  outline are `danger-ink`, with the dashed folder, the name `fg` under the pointer.
- **Search field.** The bar's field, `bar-search` wide and `control` tall at the `control` corner, on
  `ground` in a `line` outline, a `wash` under the pointer until it has the caret. From the left: the
  glass in `glyph-bar` `fg-dim`, the terms as chips, then the words in `ui` `fg`, or the word Search in
  `fg-dim` while it holds nothing, the caret in it or not. Arriving by Ctrl+F draws the focus ring; a
  click makes the outline `line-strong` instead. While focused with no scope,
  where you stand is offered at its end: `term` tall at the `nested` corner in a dashed `line-strong`
  outline, its place's outlined glyph and "in Cairo" in bold `small` `fg-mid`, then, only while Tab
  would take it, "Tab" in `key` `fg-dim` on `panel` at the `badge` corner; under the pointer it takes
  the `wash` and `fg`. It takes half the field at most, a long name cut. The words keep 4rem while the
  caret is in them, and at rest no more than they are long. A field narrower than `--container-offer`
  makes no offer, and one narrower than `--container-search-glass` that holds terms leaves out the
  glass, so the … that stands for them always has its place. A query that does not read turns the outline
  `danger-ink`, underlines the character in it, and hangs one sentence below it, flat on `card` in an
  `--outline` of `line` with the `danger-ink` warning glyph: only what is wrong is red.
- **Suggestion list.** Under the search field while a word is being typed, at the field's width and
  never under `offers`: the menu's surface and its options. A row is its kind's glyph in `fg-mid`, since
  finding a tag is not tagging
  (text-aa, the filled folder, tag, tag-simple), the term as the field will show it, and the
  kind's word at the end in `small` `fg-dim`: Words, Folder, Tag, Label. A folder is its path in
  `fg-dim` and its title in `fg`; a tag and a label are their term chips. A `rule` parts the
  Words row from the rest. The row under the pointer or the arrow keys is on `chosen`. In a window too
  short for all of them the list scrolls, and keeps the arrows' row in sight.
- **Term chip.** A search term the field understood, in the shape its kind has in the pane's
  details, bold `small`: a folder or a place a square at the `nested` corner with its
  filled glyph in `fg-dim`, a tag a `tag-ground` pill, a label its key sunk beside its value. **It has
  neither outline nor shadow**, since it cannot be pressed. `term` tall in the field and the list,
  `chip` tall in the results' header. Its grey is `raised` in the field and the `wash` elsewhere, a
  label's key `panel` in the field and `ground` elsewhere. In the field each ends with a round
  `chip-remove` ×, on `chosen` under the pointer, `raised` on a tag; Backspace turns the last one
  `fg-mid` with `panel` ink before removing it. Words are never chips.
- **Line of terms.** What has no room is cut between two terms and never through one, and a … in
  `fg-mid` stands where it was, its tooltip the whole query. The field keeps the last terms, where the
  next is added, and the results' header the first. The only term there is
  room for ends in an ellipsis: words at any width, a chip down to `header-name-min`. Under that a
  letter of it would say less, and the … stands for them all, though a term Backspace has lit stays.
  A term out of sight is still read aloud.
- **Results header.** The grid's header for a search: the back glyph button, then the query's
  terms read-only and in its order, words in `title` `fg` and every other term its chip, the count after them in
  `small` `fg-dim`, and Search Everywhere as a button while the query holds a scope.
  Narrowing, it follows the header's order: its count goes before its terms are cut, and after
  everything else Search Everywhere keeps only a search glyph.
- **Folder card.** A folder a search found, raised as one plain button on its deeper shadow: `card`
  wide, or as wide as the grid where that is less, at the `overlay` corner, `card-gap` apart. Its
  picture is `card-cover` by `card-cover-height` at the `box` corner in an `--outline` of `line`, and
  **stays where it is while the card lifts and goes down**. Beside it the name in `heading` `fg`; the
  folders above it and what it holds, in Pictures | 5 files; and what it matched, Tag: **dawn**, those two
  in `small` `fg-mid` with the match in bold `fg`. An empty folder's holds no-picture at `glyph-none`.
  In a card narrower than `--container-card` the picture goes over the words. In its top-right
  corner is the glass: a flat `size-7` square at the `box` corner, the search glyph
  in `fg-mid`, `chosen` with `fg` under the pointer. Folders come under a run heading, before the files,
  which then take one of their own.
- **Drag ghost.** What a drag carries, following the pointer `--ghost-x` and `--ghost-y` from
  its tip, or to its left and over it where the window has no room, and always whole in the window. Flat
  on `card` at the `control` corner in an `--outline` of `line`. It holds the pressed file's
  picture, or the first carried one's that has one, `ghost-thumb` by `ghost-thumb-height` in an outline
  of its own, the rest stacked `--ghost-stack` behind it in `line-strong`, then its words in bold `ui`
  `fg`: the count, the act, or after a `danger-ink` prohibit the reason. A long name wraps, `ghost` wide
  at most, and is cut to two lines where the window is too low for all of it clear of the pointer. A tree row that will take the drop, a
  source's heading included, is on `drop` inside a 2px `move-ink` ring, all its ink `fg` and a folder's
  glyph open; on one that refuses, what the row holds fades to `--refused` and the pointer lights
  nothing. Files from Explorer wear the same ghost under Explorer's own picture, the hatch where a
  picture will be since nothing is read until they land, and say Copy rather than Move. A folder's grid
  that will take them wears the row's 2px `move-ink` ring inside its edge at the `control` corner, over
  the tiles, and no tint.
- **Checkbox.** A `badge` square at the `badge` corner on `ground` in a `line-strong` outline, since a
  black one would not be seen; ticked, filled with `move` in a `line` outline, the check in `on-act`; its sentence beside it in `fg-mid`,
  `fg` under the pointer or ticked. The ring the keyboard sees is on the square.
- **Breadcrumb.** The folders above as quiet steps back, `ui` at 600 in `fg-mid` at the `badge` corner
  with a `glyph-path` chevron in `fg-dim` after each, the folder as the `title`, Details,
  then what it holds in words, 384 files, or 3 here | 9 in all when it has folders in it, in `small`
  tabular `fg-dim`. Details is the
  small glyph button, its caret down while the band is closed and up while it is open. The whole
  header opens the band too, a `wash` under the pointer, except on the steps back, which take the
  `wash` themselves with `fg` ink while the header keeps its `panel`. While its source is away the counts become `offline` in
  `key`, the title `fg-mid` and the steps `fg-dim`. The Sorting Box and the Trash keep a plain
  header with no Details: the title, then what waits or what the Trash holds and its size.
- **The header, narrowing.** What the grid's header has no room for goes in one order, measured and
  never at a breakpoint, and comes back in the other:
  1. the tile size's word;
  2. the folders above, into a … step, from the source down, the one just above last;
  3. "9 in all", its line with it;
  4. the sort's word;
  5. the folder's own count, or `offline`;
  6. the end of the name, down to `header-name-min`, the whole of it then its tooltip;
  7. the separator after …, its space with it, and both dropdowns' carets, which leaves two glyph
     buttons;
  8. Reverse, which becomes the act at the foot of the sort's menu, its hint what a click gives,
     half of each gap between the controls, and the space at the row's end. While Random is the key,
     Shuffle is there alone.

  The … step is a quiet `chip` square, on a `wash` under the pointer and while open, its tooltip
  "Folders Above". Its menu holds the folders that folded and no others, the source first, each with
  its filled glyph.
- **Folder band.** Under a folder's header on its `panel`, pushed down: a `band-cover` picture at
  the `control` corner in an `--outline` of `line`, beside the folder's Facts, Path, Status, Labels,
  Tags and Note, or over them where the column is narrow. Path is in mono, the source's directory
  then each folder down, each a way there, the folder itself in `fg`. Status is a Segmented that
  stacks, then when it was set in `key` `fg-dim`, then Favourite as a button, plain until it is on
  and then `favourite` with its star filled. The date never shares a line with Favourite alone. The
  cover is the chosen one, a *Cover* plate a `tile-inset` in from its corner, or the first picture
  standing in; the same frame on the `wash` holds no-picture at `glyph-none` in `fg-dim` for a
  folder with nothing at or below it, or the unplugged glyph while the drive is away, when the path
  is text followed by when it was last indexed in `key`. With the header it takes half the column at
  most, less under a message as Notice says, and scrolls past that, the scrollbar's room kept beside
  it as in the pane's details.
- **Dropdown.** One named choice: a plain button naming what it is on, a caret after it that turns
  over while it is open, opening the menu's surface beneath it with an option for every choice.
  The chosen one is on `chosen` at 800 and ends in the `done` glyph in `fg-dim`, which is `fg-mid`
  there; the rest are at 600. The keyboard opens it with the arrows and Esc
  puts it away. A choice that is cut has its whole words as a tooltip, on the button and in the list.
  Where something stands beside it in a row of several, as a source's kind does, it is as wide on every
  choice as on its longest. One act among the choices follows them after a `rule`, its glyph in `fg-mid` and a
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
- **Tile.** `tile-frame`: the picture cropped to a `control`-cornered cell inside an `--outline` of
  `line`, on a `wash`. **It never moves, grows or gains a shadow**, under the pointer or marked; the
  pointer only brings out its box. **What is marked has a ring `--tile-ring` (4px) wide outside the
  outline**, over the gap between tiles, so it takes no room: `in-pane` for the one the pane shows,
  `move` for a ticked one, and `in-pane` for one that is both. The keyboard's `focus` ring stands
  outside that again, over the tiles beside it.
- **Tile marks.** Each is a colour, never white or black, a `tile-inset` in from a corner of its own.
  The box is top-left. The star of a favourite is top-right, filled, `tile-star` on `tile-star-plate`,
  26 by 24. The eye of the one in the pane is bottom-left, filled, `on-act` on `in-pane`, 28 by 24,
  with no word. A video's length is bottom-right, 22 tall on `tile-plate`, bold `key` in `on-veil`
  after a filled `glyph-play`. **On a tile too low for two rows of them, 76px, they stand in one line
  across its middle**: the box, the eye, then at the right the length and the star. `tileFit` gives each
  its room in turn, the box and the eye, the star, the length, then the play, `tile-mark-gap` apart, and
  leaves out what has none, so no two marks ever meet. A tile too low for a second row and too narrow
  for the eye beside the box has its ring alone to say it is in the pane.
- **Marks easing in.** A ring grows from nothing over `--motion-size`, and the star, the eye and the
  check from `--mark-from` or `--check-from` of their size on `--ease-pop`, fading in over
  `--motion-quick`; they go the same way. **Only a mark that changes eases**: a tile scrolled into view
  is drawn with its marks on. Under reduced motion they come and go at once.
- **Scrubbing a tile.** Under the pointer a video shows the frame at the pointer's place in the clip. A
  `tile-line` stands 36px over the tile's outer foot, `tile-track` filling with `played`, and the length
  reads the time there, an upright line, then the whole, or the time alone where both do not fit. On a
  low tile the line lies along the foot, under the marks, and under 48px there is none. With no scrub
  frames the line is `track-dashed`, its dashes `track-gap` apart, and a plate says *No Preview* at the
  left where there is room.
- **Tile with no picture.** No Preview, once the job that makes it has failed: a `glyph-none` image
  glyph in `fg-dim` over the words in `small` `fg-mid`, or a `glyph-bar` one beside them between the
  marks on a tile too low for that. Without room for the words the glyph stands alone. While the picture
  is still to be made the tile says nothing, its outline and its `wash` at `--unmade` of themselves.
- **Tile caption.** In the Trash and a search a line goes under the tile, in the `tile-caption` room
  below it: the folder the file came from or is in, in `small` `fg-mid`, and an upright line and "gone"
  after it in `fg-dim`. It ellipsises at the tile's width. The words stand on the foot of that room,
  never less than `--tile-caption-least`, so the focus ring of the tile over them never covers them.
- **Selection box.** A `box` square at the `box` corner. Unticked it is `box` glass in an `--outline` of
  `box-line`, `box-hi` under the pointer; it shows only under the pointer until something in the place
  is ticked, and on every tile from then on. Ticked it is `move` in an `--outline` of `line`, with an
  outlined `glyph-check` in `on-act`. Pressed, it goes to nine tenths of its size. The pointer brings
  it and takes it at once, since tiles pass under a still pointer as the grid scrolls; ticking eases.
- **Run heading.** Over a run of tiles, a day in the Trash, a search's folders or its files: `run` in
  `fg`, a count after it in `fg-dim` at 600, in the `heading` room, 8px over what it heads, and never
  less than `--heading-least`, which keeps the focus ring under it off its words.
- **The pane's picture.** `pane-picture`: sized by its own shape and centred in what the pane has
  left, in an `--outline` of `line` outside it, so none of it is covered, at the `control` corner. It
  has no shadow and never moves. Nothing is drawn behind it: the space around it is the pane.
- **The pane's set.** Several files at one scale, each its original at its own shape and the
  `control` corner, outlined as the pane's picture is, in rows centred in the media area, their
  outlines `grid-gap` apart, each file on its row's middle line. A file the area holds below the floor stands centred in a band the floor's size
  across its row. The header counts them and their size in tabular `ui` `fg-mid` and is no
  disclosure; the action bar goes. Under the pointer or the keyboard's focus a file shows a badge
  button with × a `tile-inset` in from its band's top-right; a video loops muted with its mute
  badge button a `tile-inset` in from the bottom-left, the speaker struck through until it has the
  sound; past the clips that play, one holds still on its first frame until it is given the
  sound. A file with nothing to draw, or whose original fails with no thumbnail, is its extension
  in `small` `fg-dim` on the hatch. While a drag over it will be taken, the whole pane wears the
  accepting row's 2px `move-ink` ring inside its edge at the `control` corner, and no wash.
- **A folder in the pane.** The pane's four parts, filled by a folder. The header's disclosure
  holds its name in `fg`, ending in an ellipsis, then its files, all of them, which never leave, or
  `offline`, in `small` `fg-dim`. The cover stands in the picture's place at its own shape,
  outlined as the picture is, with the band's pencil and *Cover* plate, or the extension on the hatch
  when it has nothing to draw, at its own shape or 4:3; an empty folder has the empty
  state there instead, and an offline one the grid's offline state. The bar holds Open, a
  worded button with the `goInto` arrow that gives way in an ellipsis, then Show in Explorer and
  the ⋯ from the right. The strip's frames all sit back, none ringed. Gone, the empty state says
  so over its path, with no bar and only the fold in the header.
- **Badge button.** A glyph that acts on a picture: a `badge` square at the `badge` corner on
  `veil`, its glyph `glyph-small` in `on-veil`, `hover-wash` under the pointer and the focus ring
  for the keyboard, as on the pane's set.
- **Pane disclosure.** The pane's header row, a plain button the row's width: a `glyph-small` caret
  in `fg-dim` and the item's shape, length and size in bold tabular `ui` figures, uprights between
  them. With no room for all three the last goes first, and is still read aloud. Opened, it keeps
  `raised-hi`, the caret turns over, and the figures give way to Details, since the File row says
  them. No line parts the header from what is under it, but in full screen.
- **Action bar.** A row as tall as the header, between the picture and the filmstrip, under an
  `--outline` of `line`, holding what the app can do to the file, 8px apart. Favourite sits at the left and never leaves; the rest fill from the right, and
  each one that does not fit moves into a menu under a `more` glyph. What fits is measured against
  the real width, never a width written down. Each is of its kind, but Favourite, which is plain until
  it is on: then it is `favourite` and its star is filled, so it reads by its shape as well as its colour.
  As it is turned on the star swells to `--star-swell` and back, once.
  A file in the Trash has two worded buttons from the left, Restore and Restore to…, and no ⋯.
- **Menu.** A `menu`-wide list of actions on the `overlay` surface, its options a `tile-gap` inside the
  outline. Each is `control` tall in `fg` at 600, and on `chosen` under the pointer or with the keyboard
  on it, whose ring is drawn inside. **Its `kind` colours its glyph and nothing else**: `add-ink`,
  `favourite-ink`, `tag-ink`, `move-ink` or `danger-ink` for what adds, favourites, tags, moves or
  restores, and deletes, and `fg-mid` for the rest. Remove Source is one of the rest: it only opens the
  question, whose button is red. A row that needs telling from its neighbours ends in
  quieter words in `small` `fg-dim`, as a Sorting Box row names its source; they are cut before the
  label is, and the label is cut at the row's end, never past it. A row whose key would do the same
  ends in that key, `key` in `fg-dim`, `fg-mid` on `chosen`, and is
  never cut; DESIGN.md "Words" says when. A `rule` stands between two groups only when both hold rows. A
  menu that only asks which, as the Sorting Box's paste does, opens under a heading: `heading`
  in `fg`, `chip` tall. It opens from a glyph button, anchored to it, or from a right-click: at the
  pointer, or, from the menu key or Shift+F10, one `tile-gap` clear of the focused element's ring,
  left edges met, flipping above when there is no room below and sliding along the window's edge
  rather than shrinking. From the grid's ground, which is too large to hang off, it opens a
  `tile-gap` inside the grid's top-left corner. A dropdown offers a choice and marks the one taken;
  a menu's rows are things to do, and it marks none.
- **Menu facts.** What a menu's subject is and holds, in a block over its first option: `panel` to the
  outline on three sides, an `--outline` of `line` under it. The name in `heading` after its filled
  glyph, `icon` in `fg-dim`, and cut before the one word at its end, as Source, in `small` `fg-dim`;
  then a line or two of figures in `small` tabular `fg-mid`, lined up with the name, an upright line
  between each two. A menu with one is `menu-facts` wide, so neither line wraps. A
  folder's says what is straight in it, 3 folders | 41 files, then 36,410 files in all | 277 GB, or 384
  files | 2.9 GB alone with no folders in it; the Sorting Box's how many files wait and their size; one
  whose drive is away has Offline, last seen with: over them. The size joins its line once it is read,
  and no line is added for it. It is not an option:
  the arrows pass it, and it is the menu's description to a screen reader.
- **Name field.** A file's name as a field where it stands: `bar-field` tall on `ground` at the
  `nested` corner, the text in `fg`, selected in `fg-mid` with `panel` ink.
  At rest the row is the name, and the `rename` glyph in `fg-dim` shows beside it under the
  pointer. A name that is taken turns the outline red and says where under the field, in
  `small` `danger-ink`.
- **Picker.** A place to send something: the menu's surface and width, opened against what asked for it,
  with a filter field on `ground` at its head, Recent under an `eyebrow` heading, then the sources as
  navigation lists them and, after them, the Sorting Box, or a row for each sorting source. **Each
  source is a heading that can be picked**: a `source`-tall bar of `ground` across the whole list
  between two `line`s, its name in `source`. It stays at the top while its folders scroll under it,
  until the next one pushes it out, and two with nothing between them share a line, as the last shares
  the menu's outline. A folder is `control` tall in `row`; one straight in a source takes no indent, and
  each level under that a `chevron`, the chevron's own square kept on every row. Both hold a filled
  glyph in `fg-dim`, the name, and quieter words at the end in `small`: a folder's parent where the tree
  does not say it, or "current" on the one the file is in, drawn in `fg-dim` and never picked. None has
  a count. A sorting source's name, after the Sorting Box or a folder in one, is cut before the row's
  name is. Moving a folder, its own branch is drawn as the current one is, and a source that is away is
  a heading in `fg-dim` that ends in "offline", with none of its folders. A deep folder's indent gives
  way before its name does. The field keeps the focus; the arrows move the `chosen` row through sources
  and folders alike, those that cannot be picked too, and keep it in sight, Enter picks it, Right and
  Left open and shut it. A source that is shut stays in sight too. In a window too short for its text
  the headings scroll with their folders. A filter that finds nothing says Nothing Matches in the list's
  place. As its rows come and go the edge next to what asked for it keeps its place: it grows away from
  its button, and scrolls once it is a `tile-inset` from the window's edge. Where neither side has room
  for its field, a source and two folders, as beside a tile or a picture that fills the window, it goes
  over what asked for it, from the window's top and as tall as the window lets it be.
- **New folder in a picker.** Between the filter field and the list, and not scrolling with it, a
  `control`-tall row holds `plus` in `add-ink` and New Folder in Lisbon…, naming the folder the keyboard
  is on. Up from the first row reaches it, `chosen` as any lit row is, and it keeps the name it had. A
  long name is cut, and its tooltip has it whole. Where no folder can be made it stays, in `fg-dim`, and
  cannot be pressed: in a source that is away, its tooltip "Archive is offline", and, moving a folder,
  on that folder and all below it, "Lisbon cannot go inside itself". When the filter finds nothing the
  row is the one lit and takes its words, New Folder “khan” in Lisbon…, for the folder lit before they
  were typed or one the arrows chose since, never a match the filter lit by itself on the way. If that
  folder has gone, it is the one the picker opens on. **Under the pointer** any other row, a source's
  heading and the current folder's too, ends in a small green glyph button holding `plus`, tooltip New
  Folder in Trips, in place of its quiet words. **The name** is typed on a row of its own inside its
  folder, which opens for it, where the name it starts with puts it: a filled folder in `fg-dim`, then a
  field a `chip` tall as navigation's is, all of the name selected. Under it, in a push-down, a line in
  `small` `fg-dim` says what Enter does, "Enter makes it and moves 3 files in.", or why the name cannot
  be used, the field's outline then `danger-ink`; an empty name says nothing, and Enter waits. The row
  over the list goes while a name is typed, so the field and its line have its room in the shortest
  window. While the folder is made, nothing in the picker answers but what closes it; one that was not
  made says why on that line, the field focused, or at the window's foot once the row or the picker has
  gone. Escape drops the name and lights its folder again, and a second one closes the picker. The name
  goes with its folder too, when that is shut away, deleted or offline.
- **Full screen.** The picture alone on `stage`, as large as the screen lets it be but never past its own
  pixels, with no corner, outline or margin, and no title bar. Two bars come in over it, on `panel`, edged in `line`: the header at the
  top, with the open details under it in half the window at most and never nearer the bar at the foot than
  `over-foot`, a plate's room, and the action bar with the filmstrip at the foot. They slide in from their edges over `--motion-size` with the pointer near either edge or the
  keyboard in one, and go `--linger` after nothing holds them. The header's control is a glyph button at
  its left end, an arrow pointing along the edge that moves: left going in, right coming out, where it
  wears the pressed state and the fold button is gone. It goes with the item, so a pane showing nothing
  has none, but in full screen, where it is the way out. The disclosure is there as wide as its figures.
  A folder's cover, several files and an empty place stand in the room between the bars, open details one
  of them.
- **Message in full screen.** What an act came to, which the foot of navigation or the messages over the
  grid would say, over the picture at the right: `message-full` wide at most, a grid inset from the edges,
  under the header and the open details and, with room for it, `over-foot` above the bar at the foot, on `panel` in an
  `--outline` of `line` at the `overlay` corner. What was done goes after `--linger-message` and is back
  with the bars; what failed stays. The lines of what is still running, a copy or indexing among them, and
  the banner that files could not be indexed wait behind the picture: they are about the library, and are
  still there on leaving.
- **Filmstrip.** A frame for each item in the place, `strip-frame`: outlined in `line` at the `box`
  corner, the one shown centred and carrying the `in-pane` ring, `--strip-ring` (3px) wide outside the
  outline, the rest sitting back at `--strip-rest` until the pointer is on one. A frame never moves
  or gains a shadow. Under the frames is the slim scrollbar every list has, the wheel runs the strip
  sideways, and `strip-ends` fades its last `strip-gap` at either end. A step stands on either side of
  it, a plain raised button `strip-step` wide and as tall as a frame, disabled at the first or last.
  The `in-pane` ring grows in over `--motion-size`, and over `--motion-key` (60ms) for the keyboard,
  whose own ring lies inside a frame's outline, since the strip would cut one outside it.
- **Empty state.** A `glyph-large` glyph in `fg-dim` over a Title Case line in `empty`,
  but for a state word, which keeps its own case: Archive is offline.
  One shape for every empty place, with its own glyph and its own words: a cleared Sorting Box, an
  emptied Trash, a folder of folders, an empty folder, an unreachable source, the pane with
  nothing clicked or a file gone, a list a filter narrows to nothing, the `search` glyph over
  Nothing Matches “zebra”, and navigation when the index would not open, the `warning`
  glyph over Could Not Open the Index, why under it and Retry. A line under the title carries a
  count, a name, a path, a query or a reason — `ui` at 600 in `fg-mid`, held to a `note` measure, a
  query in `fg` at 800, a path in `--font-mono` — or there is no line; it never explains the app. Where there is one move worth offering it follows as
  buttons: a folder's folders, and Add Sorting Source… under Nothing to Sort; most
  places have none. One taller than its place scrolls from its glyph down:
  in the grid with the grid, in the pane with the pane, and under a filter field or a section's name, as
  in Settings, in the room left to it, `EmptyRoom`, or with the section where that is too low to. In a room under 8rem tall it leaves out its glyph.
- **First launch.** The empty state of the grid with no sources, and the one that says what to do:
  its line in `welcome`, its lead in `ui` at 600 in `fg-mid`, then the ways in, `first-ways` across
  between them, each an `add` button with its `plus` over the line saying what it is for, left-aligned.
  They stand side by side, or one over the other where one would be under `first-way`. Where the whole
  is taller than the grid the glyph goes; where that is not enough its line is in `empty`, the lead
  keeps its second half, and each way's line becomes its button's tooltip; and in the lowest grid the
  two buttons stand alone. While the picker is open
  every way waits, disabled. The header above it is a bare strip, and the pane beside it is empty.
- **Stand-in.** A tile still being read: `panel` at the `control` corner, in rows of photograph
  shapes at the tile size, filling the view until the place's tiles arrive. Never a spinner.
- **Plate.** A small fact laid over a picture: `badge`-tall at the `badge` corner on `veil`, bold
  `small` tabular figures in `on-veil`, as a zoom's figure in the pane is. A word that marks the
  picture, *Cover* or *First*, is the same plate in `eyebrow`.
  One that acts takes `hover-wash` under the pointer and the focus ring, never a new ground.
- **Video plate.** A video's controls, over the picture's foot a `tile-gap` in from its edges and as
  wide as the picture rather than the pane: `plate`-tall at the `plate` corner on `veil`, holding
  play, the frame back and forward, the time gone, the track, the length, the mute and the speed,
  12px apart. All of it is in `on-veil`, the glyphs `glyph-bar`, play the one filled, and the figures
  bold tabular `ui`. A control takes `hover-wash` under the pointer, reaching 6px past its glyph into
  the gaps. A step at the clip's first or last frame falls to `on-veil-faint` and takes none; a clip
  with no frame rate has no steps. The speed is its figure; pressed, a dropdown's list of the four
  opens upward, its right edge on the plate's. Under the pointer or the focus the mute raises the
  volume over itself: a `control`-wide, `volume`-tall column on `veil` at the `control` corner in an
  `--outline` of `line`, in the top layer so a short picture never cuts it, holding the track stood
  up and filling with `on-veil` from its foot. The track is a 6px pill of `track` filling with
  `played`, at least `1.5rem` wide; under the pointer or the keyboard's focus a `thumb`-cornered thumb
  stands at the position, taller and ringed in `track-ring` while held. Its target is the plate's whole height. **As the plate narrows the
  speed leaves first, then both steps together, then the length, then the mute**; play, the time gone
  and the track never leave, and the plate runs past a clip narrower than they are. Each goes when
  what is left would squeeze the track below its least, measured, never at a width written down.
  Over a picture shorter than itself the plate stands across the middle. Paused, the plate is always up; playing, it is
  up while the pointer is on the picture, for `--linger` after it leaves, and while the keyboard's
  focus is in it. In full screen it stands 16px over the bar at the foot, in the middle, `plate-full` wide
  at most, and comes and goes with the bars whether it plays or not.
- **Unshown plate.** A file the window cannot show stands as its thumbnail, at the size the file
  would fit at, or as the hatch in its shape, 4:3 where that is not known. Across its foot, where a
  video's controls would be, is the video plate's glass: **Can’t Play Here**, or **Can’t Show Here**
  for a picture, in bold `ui` `on-veil`, the extension in `on-veil-mid`, and at the end **Open
  with Default App**, a button at the `badge` corner that takes `hover-wash` under the pointer, its
  focus ring inside. **As the plate narrows the button's words go first**, to the
  `openExternal` glyph with the words as its tooltip, **then the extension**, which begins the
  header's figures instead; the message and the glyph never leave, and over a picture narrower than
  they are the plate runs past its edges. Measured, never at a width written down. It never fades,
  and in full screen it moves clear of the bar that comes in at the foot and of the open details. In the Trash it has no button. In a set it is the message
  alone, and a file with no room for that under its × has no plate, only its extension on the hatch
  when it has no thumbnail. A file whose drive is away has the empty state in the picture's place,
  Archive is offline; in a set those words are its plate's message.
- **Zoom.** Nothing on the picture at fit. Off fit, a plate a `tile-inset` inside the media area's
  bottom-left states the scale, and is the way back: under the pointer the figure becomes the `fit`
  glyph and **Fit**. In full screen it stands as far over the bar at the foot, and shows with the bars and
  for `--linger` after the scale changes. The media area clips the picture at its `control` corner at every scale. The
  pointer is the grab hand only while there is somewhere to drag to.
- **Facts.** Terms in `ui` at 600 in `fg-dim`, in a column 52px wide, 62 in a folder's band, or as
  wide as the longest of them, a term beside a control on the control's middle, values in `ui` at 600
  in `fg`, each row at least the height of a chip. In a folder's band narrower than `--container-facts`
  each term stands over its value. **What a file measures is plain figures**, its
  shape, length and size in `fg`, then its kind and codec in `fg-dim`, an upright between each two and
  none where a line starts. A folder of a path is words that take the `wash` under the pointer, a
  chevron after each.
- **Chip.** A tag is a pill in bold `small`, `on-tag-ground` on `tag-ground`; one that comes from a
  folder is quieter, `fg-mid` on `panel`. A label is `split`: its key sunk on `ground` in `fg-mid` and
  its value on `raised`, the outline running round the two and between them, and it is never shown
  without the key. What is too long for its row ends in an ellipsis, the key as much as the value. A folder's name among its tags
  leads with the folder glyph in `glyph-small`. In the pane's details and a folder's band each is
  a control that searches for itself: outlined in `line` with no shadow at rest, under the pointer it
  takes a lighter ground and the shadow, and its tooltip says what a click writes; an inherited one's
  says where it comes from instead. One that cannot be pressed has neither outline nor shadow, and an
  inherited one is then on the `wash`.
- **Tag field.** Add Tag… is the pill that adds, at the end of the Tags row, a folder's band's and a
  file's details' alike; it becomes the field in the chip's own shape, a pill, `fg` text with "tag" for its placeholder. The library's tags are offered under it in
  the menu's surface, `offers` wide, the most carried first, each a tag glyph in `tag-ink`, its name and
  "on 4 files" in `key` `fg-dim`, the lit one on `chosen`, and a last row "New tag “…”" for exactly what
  was typed, its plus in `add-ink`. They flip above the field when
  there is no room below, and end at its right edge when there is none to the right. A value the
  folder or file already carries turns the outline red, outlines the chip it repeats in the same
  red, and says whose it is underneath in `key` `danger-ink`, scrolled into view as it
  appears when the field sits at the foot of a short scroller. Its own tags, never a folder's name
  or what it inherits, show an × under the pointer or the keyboard, a `chip-remove` circle that
  turns `raised` under the pointer. A file's Labels row has no field: a file takes tags only.
- **Tag sheet.** Tag… on the selection bar opens it over the grid in the menu's surface and width,
  against the button a `tile-gap` above it, left edges met, or against More while Tag… waits there,
  following it as Tag… leaves for More or comes back. The count heads it in `heading`, then the tag
  field, open from the start, the sheet's width and with no ring when a click opened it, then what
  the set carries: Their Own (Its Own for one file) first, a `rule`, and each folder's under From
  and its title in path order. Past four folders, those above every checked file keep their heading
  and the rest gather under From N Folders. While it is read, chip-shaped stand-ins on `ground` hold
  the places, under Their Own and under the source's own folder. It scrolls past half the grid's
  height, as tall as the grid is now.
- **Export sheet.** After Windows' save dialog, in the menu's surface, `menu-facts` wide so both
  namings keep their padding: against Export… on the selection bar a `tile-gap` above it, or against
  More while Export… waits there, and off a folder's row a `tile-gap` under it, flipping above when
  there is no room, left edges met either way unless that would leave the window, which it never
  does; one taller than the window scrolls. Its head counts the files in `heading` ("Export 5
  Files", or Trips | 1,240 Files for a branch); then Keep Names | Folder and Date as a segmented
  pair across the sheet, the first file as it will be in the zip under it, its folders in `small`
  `fg-dim` and its name in `fg-mid`; a `rule`; the zip's row, the zip glyph, its name, and its
  folder in `small` `fg-dim`, the whole path in the tooltip; for files on a drive that is away, the
  unplugged glyph in `fg-faint` and the count skipped in `small` `fg-dim`; a rule; then Export,
  focused, and a Cancel.
- **Set chip.** A tag across a set of files: the chip's own shape with "3 of 5" after the name in
  `key` tabular figures, in the chip's own ink, when only some of the set carry it, and nothing when
  all do. It never searches, so it is flat. The set's own take the lighter ground and show a + before
  the × under the pointer or the keyboard, `chip-remove` circles that turn `raised` under the
  pointer: + adds it to the rest, × takes it off every file that holds it. What a folder gives is on
  the `wash` with neither. A chip gathered under From N Folders takes a keyboard stop, and its
  tooltip, on focus as under the pointer, names the folders it comes from in `small` on `card`, in an
  `--outline` of `line`.
- **Label field.** Add Label… is the pill that adds, at the `nested` corner; it becomes a label in its
  own two halves in the one outline, "key" and "value"
  for placeholders, each offered what the library has in the tag field's list, its label glyph in
  `fg-mid`, with "on 2 folders" and a last row for a new key or value, its plus in `add-ink`. A key
  the folder already has is refused as a tag is, the label it repeats outlined; one a folder below
  holds is refused the same way, the line naming that folder, with nothing in the row to outline. A
  folder's own label shows its × on the value half, and a click on that half makes it a field with
  its text selected; an emptied one turns its outline red and says a label needs a value.
- **Pill that adds.** The way to add what a row has none of yet, Add Note…, Add Label… or Add Tag…:
  the small button with no fill and no shadow, a `plus` before its words in `fg-mid`, in a dashed
  `--outline` of `line-strong`; the `wash` and `fg` under the pointer, and it stays where it is. It is
  grey whatever it adds. Add Tag… is a full pill, as a tag is.
- **Cover picker.** A pencil on the cover, a small glyph button a `tile-inset` in from its corner,
  which stays lifted while its picker is open. The picker opens beside the cover in the menu's shape:
  "Cover for Cairo" in `heading`, then every picture in the branch three to a row, `cover-choice` tall
  at the `box` corner in an `--outline` of `line`, scrolling past three rows. The first wears a
  *First* plate and the chosen one a *Cover* plate, the cover's own; the outline is `line-strong`
  under the pointer, and the focus ring is inside it. While one is chosen a rule and Clear Cover
  follow, "back to the first" after it in `key` `fg-dim`. With no room beside the cover it goes over
  it or into the window's corner, always whole. A folder with nothing at or below it, and one whose
  drive is away, has no pencil.
- **Note field.** A note reads as prose in `fg-mid`; under the pointer or the keyboard the Name
  row's rename glyph comes after it, and a click anywhere in it opens it. Opened, it is a box on
  `ground` at the `nested` corner, three lines tall to begin with and growing as it fills, `fg` text
  with a sentence-case placeholder, and under it Ctrl+Enter saves | Esc abandons in `key` `fg-dim`
  before Cancel and Save, which go under it where the row is too narrow for both. A note that was
  not saved comes back open holding what was written, its outline red, "Not saved." and why in `key`
  `danger-ink` where the keys were.
- **Settings.** The `overlay` surface over the `scrim`, in two parts with an `--outline` of `line`
  between them. On `panel`, the rail: Settings in `dialog`, a filter field, then the
  sections as flat `row`-tall rows in `row` type grouped under `eyebrow` captions, a filled `icon`
  glyph in `fg-dim` before each, the `wash` under the pointer and the one shown on `chosen` at 800,
  its glyph in `fg`. Beside it the section under its own name in `dialog`, the close button in the
  corner across from it. What the section holds scrolls under its name, with the scrollbar's room
  kept, and what failed or was done is said at its foot, in a third of its height at most, or `said-least` where that is less.
  - **A setting** is a row on the dialog's own ground: its label in bold `row`, its control at the
    far end, an `--outline` of `rule` between two rows. Where the two do not fit on one line the
    control goes under its label, and a segmented one stacks.
  - **A thing the library has is a box**, `settings-box`: flat on `panel` in an `--outline` of `line`
    at the `overlay` corner, 10px from the next. A source and a destination key have one each, the
    Trash has one, and the tags and the backups stand in one as a list, their rows parted by an
    `--outline` of `rule`. Where a section has nothing yet the empty state stands there without a box.
  - **Sources** end in their two doorways side by side, `add` buttons with the plus glyph, Add
    Source… and Add Sorting Source…, then Deleting a Folder, a caption over a setting of its own. **A
    destination key** is the key chip, the place button and a dismiss.
  - **Tags** and **Backups** say what they hold in `small` `fg-dim` over a list that scrolls inside
    the section, so the dialog never grows; Back Up Now ends that line of the backups.
  - **Trash** is one box: how many files the library has in the Recycle Bin and their size in bold
    `row`, or Nothing in it, with Empty Trash…, a destroying button, at the end while it holds
    anything, disabled while its question stands under it. Emptying, the line counts as it goes and the
    `progress` bar, `head-progress` wide, stands where the button was. Under the box two lines say
    where a deleted file goes, the recycle glyph and the usb glyph for a drive with no bin before
    them, in `small` `fg-dim`.
  - **A section under 20rem wide**, as at 200% in a small window, puts a row's columns over two lines
    and gives up part of its margin. **One under 20rem tall** scrolls whole, its list with it.
- **Filter field.** Narrows the list under it as you type: a field `control` tall at the `control`
  corner, the search glyph before it in `fg-dim` and "3 of 228" at its end in `small` tabular figures
  once something is typed. Over the tags, Esc empties it before it leaves anything.
- **Term table.** The tags screen's list, in a box of Settings: a heading row in `eyebrow`, each
  heading a button that sorts, on the `wash` under the pointer, the one it is on in `fg-mid` with its
  direction's glyph; then rows at least `row` tall, each the chip, the files and the folders
  right-aligned in `count` columns in `small` `fg-mid` tabular figures, a zero in `fg-dim`, and a
  `bar-field` square for ⋯. ⋯ stands at rest in `fg-dim`; under the pointer the row takes the `wash`,
  and ⋯ is `chosen` under the pointer and while its menu is open, and the menu opens a tile-gap under
  it, right edges met. A folder's name is the sunk name chip, "name of Cairo" after it in `small`
  `fg-dim`, and has no ⋯; a tag nothing carries says "unused". A label's key is the key half alone, on
  `ground` at the `nested` corner, behind the tree's chevron and "3 values"; its values sit under it,
  clear of the chevron, as split chips. In a narrow section the two counts go under the chip, and their headings
  under the first.
- **Term field.** A chip becomes the field that renames it, in its own shape on `ground`, its
  text selected; for Merge Into… it comes after the chip and an arrow, empty, with
  what the library has offered under it in the tag field's list, less what it cannot take. What
  cannot be taken turns the outline red and says why underneath in `key` `danger-ink`, and so
  does Enter on a word nothing offered begins with. While its row asks to merge, the
  field's shape holds what was typed, as it was typed.
- **Backup table.** Settings › Backups' list, in a box: a heading row in `eyebrow`, Taken and Size;
  then rows with a `tile-gap` over and under their button, each when it was taken in bold `ui` `fg`,
  never cut, and how after it in `small` `fg-dim`, the first to give way, then its size right-aligned
  in the `count` column in `small` `fg-mid` tabular figures, then the small Restore… in a
  `row-action` column, which a row without one keeps empty. The heading row keeps the list's scrollbar
  gutter, so Size stands over its figures whether the list scrolls or not. In a narrow section the
  size and the button go under the time. A row that will go at the next backup says so where how it
  was taken goes, its time in `fg-mid`; one that cannot be read says unreadable and has no Restore…;
  one being written arrives at the top as a push-down, "Backing up…" and the `progress` bar in place
  of its size. Restore… asks as a row question, its answers under it, naming each source it forgets
  with files in the Recycle Bin and counting the files, which stay there; when what it forgets cannot
  be read, it says any source added since is forgotten and its files stay in the bin, with no names or
  count. Restore Index is `move`, since it puts something back. While it restores the question gives
  way to the walk's line and bar, and Settings holds still: the rail's sections and its filter field
  are disabled, those not shown in `fg-dim`, and Esc and the close wait.
- **Row question.** A question on the row it is about, which stays as it is over it. Under a line of
  `rule` the width of what the row holds comes the question in `ui` at 600 in `fg`, the terms it names
  at 800, then at the far end Cancel, which has the focus, and the answer that acts, in the colour of
  its act. Where the words would have less than 15rem beside the answers, and for a long question at
  any width, the answers go under them. It pushes down over `--motion-size`, scrolled no further than
  it takes to see it, and its Cancel is always in sight. It is a group named by its own words, so a
  screen reader says them as the keyboard comes to Cancel. Esc or Cancel puts it away and gives the
  keyboard back to the button that asked.
- **Band.** What could not be done, at the foot of the panel it was asked from: flat, under an
  `--outline` of `line` with no ground of its own, a `danger-ink` `warning` at `icon`, the sentence in
  `ui` at 600, why in `small` `fg-dim` or the folder's path in mono under it, and a dismiss, as when
  the Recycle Bin would not take a file Delete sent it. Where its longest word has no room between the
  glyph and the ×, the words and what stands under them go below the two, across the panel. A way to go and look stands under why as a
  Button. Standing among other things, as in Settings › Sources, it is outlined all round at the
  `control` corner. There is only ever one, and a second refusal replaces it rather than stacking. An
  act that failed is the Band too, "Could not show _DSC4411.ARW in Explorer." then why, and Settings,
  over the foot, shows it at its own foot while it is open. An undo that failed is the Band, naming
  its act and why, with Undo under it to try again. Folded, the rail keeps one control, × or the
  Band's way on, and the words come out beside it, flat on `card` in an `--outline` of `line` with the
  same glyph. Long ones wrap a `tile-gap` short of the window's edge, growing up from the slot, so a
  reason is never cut off. They go at the next key or click, which reaches what is under them, and the
  control keeps them in its tooltip or its `aria-description`; an undo that failed keeps the act's own
  Undo button.
- **Line.** What an act did, in the Band's slot and shape, its words giving way as the Band's do, without its alarm: a check in `add-ink`
  after an act, the undo arrow in `fg-mid` after an undo; the sentence, the way back under it as an
  Undo button, and a dismiss. After an undo the button is Redo, with the redo arrow, its tooltip "Redo
  · Ctrl+Y"; a redo ends with the act's own line and Undo, and one that failed is the Band with Redo,
  as an undo's is, the rail keeping the Redo glyph button. "Nothing to redo." is said as "Nothing to
  undo." is, with the redo arrow. An act that changed nothing in the library, as a drop on the pane
  past its limit, has no Undo, and leaves the folded rail; so does an act's line once the act has left
  the journal, as when the Trash finds its files emptied from the Recycle Bin, its sentence kept, and
  the line after an undo loses its Redo the same way once a newer act has dropped the redo. It shares
  the one slot with the Band, and the newest of the two replaces the other. Folded, the rail keeps the
  Undo glyph button alone, its tooltip "Undo · Ctrl+Z" and its sentence in its `aria-description`;
  "Nothing to undo." comes out beside the rail as the Band's words do, without a glyph, as does "The
  clipboard holds no files.", with the clipboard glyph in the slot.
- **Copy line.** A copy in progress has a work line of its own above the walk's: "Copying to Lisbon…",
  its × called Cancel Copy. Each copy has one, the newest highest, a copy waiting its turn included at
  none settled. One that stops on its own says why: in the Line after what came in, or in the Band
  when nothing did. What it left out before it stopped is still in the banner, and then the Band gives
  the reason alone.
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
  Bin. 3 were no longer in the library.", and its Retry leaves out a file that changed or is on
  another drive. A permanent delete that left files is the Band, and where another drive had been
  put in at the letter it says so under its sentence, "Another drive is there now.", as the banner
  does in its Reason column. A folder's counts the gone too, and in the banner's sentence when the
  folder stays: "30 of Lisbon’s 40 files are in the Trash. 9 were no longer in the library. Lisbon
  could not be deleted." A banner of one fact has no full stop, as a heading has none.
- **Export line.** An export's line is the copy's: "Exporting Trips.zip…", its figure, Cancel
  Export on its dismiss, and the bar, its tooltip the whole path and what is left. Copies and
  exports stack together, the newest highest. It ends with the Line and Show in Explorer where
  Undo would be, a button with the open folder glyph; folded, the rail keeps that glyph
  button, its tooltip "Show in Explorer" alone and the export's sentence in its
  `aria-description`, as Undo's is, and a Line with nothing to show leaves the rail. A zip that
  could not be written is the Band, its folder under the sentence in the mono a path takes.
- **Segmented.** A value with few enough answers to show them all at once, in a field's trough. The one
  it is on has a `chosen` ground that slides to the next, so every segment is as wide as the widest;
  the others are `fg-mid`. Real radios, so the arrow keys move between them. Its
  segments sit flush in the trough, so the keyboard's ring is drawn inside the segment. In a sheet it
  fills the width. A folder's status and the theme **stack**: where the place is too narrow for the words side by side,
  one answer stands over another and the ground slides down.
- **Source row.** A source's box in Settings, two lines: its glyph, the Sorting Box's own for a sorting
  source, its name in bold `row`, a field where it stands once clicked, its kind as a dropdown as wide
  on either word, then reveal and remove as glyph buttons, the three going under the name together
  where they do not fit beside it; under the name its path in `--font-mono`, "offline" after an
  upright line while its drive is away, and at the end its count, or the walk while one reads it, when
  it has no kind to choose. One that is offline keeps its remove and loses its reveal, whose `control`
  square stays empty so its kind and remove keep the column of the boxes above. Remove asks as a row
  question: the whole row stays where it was, its name, kind and buttons disabled, and under it stands
  what removing forgets, with **Cancel** and **Remove Source**. One with files in the Trash adds that
  they stay in the Recycle Bin, out of the app; Remove Source sends nothing, so the box simply goes,
  with no bar, band or line, and the keyboard goes to the next source's remove, or the one before, or
  Add Source… when none is left.
- **Push-down.** A box arriving under the row above it: it grows from no height, lifts the
  `--push-lift` it started above where it settles, and fades, all as one move. Closed, it is out of
  sight and out of the tab order rather than sitting at no height. A row's question is put there with its words
  and grows all the same. The pane's details and the
  indexing line are the same shape, and so is the folder's band.

**Three durations, and what moves is a box changing size.** `--motion-size` (180ms) is every box
that changes size: a panel folding, a push-down, the pane growing to full screen, Settings and its
`scrim` coming and going, a tile's ring and marks growing in, and full screen's bars, which slide. `--motion-swap`
(220ms) is content cross-fading *under* a size change — the longer of the two, so the box settles
before the fade finishes rather than under it. Two fades have no size change: a theme giving way to
another, the whole window at once, and a picture arriving in the pane, the one before it gone at once. `--motion-quick` (120ms) is a colour, a chevron
turning, a frame's opacity, and anything else that opens over the window coming and going.
All three take `--ease-out`, but for a tile's star, eye and check, which grow on `--ease-pop`, a little
past their size and back; and all three go to zero under reduced motion.

**The strip glides to the picture after a click**, on a frame or on a step, at the browser's own pace
and never from further than its own width away. For the keyboard, in another place and under reduced
motion it is there at once. DECISIONS.md "The pane".

`--hold` (600ms) is a wait, not a motion: how long a dragged ghost rests on a closed row before the
row opens, kept to drop targets that open to take a drop, and left as it is under reduced motion.
`--linger` (1500ms) is the other wait: how long a playing video's plate stays up once the pointer
has left the picture, and in full screen the bars once nothing holds them. `--linger-message` (6000ms) is
how long news of what was done stays over the picture there. Both are left as they are under reduced
motion. Nothing else moves: the grid never
animates its layout, the splitter follows the pointer exactly, and nothing animates on first paint.

## Do's and Don'ts

- **Do** take every size, colour, radius and duration from a token. A value the scale has no name
  for gets a name in `app.css` and here, in the same change as the feature that needs it.
- **Don't** reach for Tailwind's own palette, radii, text sizes or shadows: they are cleared.
- **Don't** use a colour that does not say what kind of act it is, or give one a second meaning.
  Red is for what deletes and what failed; where the keyboard is, is blue.
- **Don't** give the place, the option or the setting that is on a colour: it is `chosen` and
  bolder.
- **Don't** use a fill as ink. Words and marks on a panel take the `-ink` of their colour.
- **Don't** let what lies over a picture follow the theme.
- **Don't** write on a tile beyond a video's length and *No Preview*, or mark one in white or black.
- **Don't** animate what the keyboard does, or anything repeated all day, beyond what opens coming and going.
- **Don't** show sample data on a surface. A surface shows only what it knows.

## Keeping this file true

- The front matter lists every colour, radius, spacing and text token `app.css` defines, at the
  same values. `check:docs` fails on a difference, on a token either side is missing, and on a
  component that names a token that does not exist.
- A feature that adds a shape adds its primitive to `src/ui/` and its entry here, and its states
  are checked on the real surface, in the real window.
