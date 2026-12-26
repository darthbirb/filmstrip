# Designs

What the interface is built from. Open a page in a browser. They load fonts and icons from the
network to draw, which suits a reference and is never true of the app. Biome skips the folder, and
nothing in `src/` imports from it.

**The look** is new, and being built one step at a time (#475). [LOOK.md](LOOK.md) has its rules.

| Page | Holds |
| --- | --- |
| `window.html` | the main window, working: point, press, use the keyboard, change the theme. `?theme=dark`, `light` or `black`; `?states` shows every state of a button |
| `surfaces.html` | every other surface, standing still. `?theme=`, and `?part=1` to `5` for one group |
| `window.css` | the values both draw with; `surfaces.css` adds what only the other surfaces need |
| `parts.js`, `window.js`, `surfaces.js`, `photos.js` | what draws them; the pictures are made up by code |

**The sheets before it**, rendered by `support.js`, still hold how each surface behaves, its states
and its words. Their colours, type, corners and shadows are the look being replaced, so where one
disagrees with the pages above on how something looks, the pages above are right.

| Sheet | Holds |
| --- | --- |
| `tokens.dc.html` | the token sheet |
| `components.dc.html` | the primitives |
| `artboards.dc.html` | whole surfaces |
| `pane.dc.html` | the pane |
| `notes.dc.html` | notes beside the drawings |
| `old-drawing.html` | an earlier drawing, for structure and behaviour only |

`BACKLOG.md` is what the next pass draws; the `design-pass` skill draws it in these sheets.
To look at them, serve the folder: `npx --yes pnpm@12.4.1 exec vite docs/design --port 1423`.
