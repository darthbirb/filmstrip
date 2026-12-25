# Designs

The drawn sheets the interface is built from, one file per sheet, with the `support.js` that
renders them; open one in a browser. They load fonts and icons from the network to draw, which
suits a reference and is never true of the app. Biome skips the folder, and nothing in `src/`
imports from it.

| Sheet | Holds |
| --- | --- |
| `tokens.dc.html` | the token sheet |
| `components.dc.html` | the primitives |
| `artboards.dc.html` | whole surfaces |
| `pane.dc.html` | the pane |
| `notes.dc.html` | notes beside the drawings |
| `old-drawing.html` | an earlier drawing, for structure and behaviour only |

The colour tokens are written once at the top of the artboards, components and pane sheets, dark and
light. A board drawn in token names shows in light with `data-theme="light"` on it; the older boards
write the dark values out.

`BACKLOG.md` is what the next pass draws; the `design-pass` skill draws it in these sheets.
To look at them, serve the folder: `npx --yes pnpm@12.4.1 exec vite docs/design --port 1423`.
