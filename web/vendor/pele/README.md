# pele 1.13.0 (vendored)

Draws the Blueprint map (`web/live.js` → `web/blueprint.js`). From [pele](https://pele.run) by kepano / the Obsidian team, MIT licence (see `LICENSE`), npm package `pele@1.13.0`.

Only the files the flowchart needs are here: `dist/esm/core.js`, `dist/esm/diagrams/flowchart.js` and the chunks they import (about 160 KB). They are unchanged and make no network requests. The browser loads them only when the Blueprint opens.

To update: `npm pack pele@<version>`, then copy `dist/esm/core.js`, `dist/esm/diagrams/flowchart.js` and every chunk they import (follow the `import` lines) into this folder, update the version here and in `AGENTS.md`, and run `npm test`.
