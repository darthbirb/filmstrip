# Designs

What the interface is built from. Open a page in a browser. They load fonts and icons from the
network to draw, which suits a reference and is never true of the app. Biome skips the folder, and
nothing in `src/` imports from it.

[LOOK.md](LOOK.md) has the rules of the look. How each surface behaves is in
[PRODUCT.md](../PRODUCT.md), and its states and words are in [DESIGN.md](../DESIGN.md).

| Page | Holds |
| --- | --- |
| `window.html` | the main window, working: point, press, use the keyboard, change the theme. `?theme=dark`, `light` or `black`; `?states` shows every state of a button |
| `surfaces.html` | every other surface, standing still. `?theme=`, and `?part=1` to `5` for one group |
| `window.css` | the values both draw with; `surfaces.css` adds what only the other surfaces need |
| `parts.js`, `window.js`, `surfaces.js`, `photos.js` | what draws them; the pictures are made up by code |

[BACKLOG.md](BACKLOG.md) is what the next pass draws, in `surfaces.js`, and what is drawn and not yet
built. To look at a page, serve the folder: `npx --yes pnpm@12.4.1 exec vite docs/design --port 1423`.
