# Third-party files

Served at `/vendor`. Nothing here is written by hand.

- `three.min.js`: three.js 0.188.0 (MIT), only the parts `rail.js` uses. To update it, list the names `rail.js` imports in an `entry.js` that re-exports them from `three`, then run `npx esbuild entry.js --bundle --minify --format=esm --legal-comments=inline --outfile=three.min.js`.
- `archivo.woff2`: Archivo, Latin, with its weight and width axes (SIL OFL), from `@fontsource-variable/archivo` 6.0.0.
