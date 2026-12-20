# Attribution

The Earth map in `crates/civ-core/assets/earth_256x96.bin` is generated offline by
`tools/earthgen/build_earth.py` from these public-domain sources:

- **Natural Earth** 1:50m physical vectors: land, lakes, rivers and lake centerlines, geography
  regions and marine areas. Made with Natural Earth. Free vector and raster map data at
  naturalearthdata.com. Natural Earth data is in the public domain.
- **NOAA ETOPO1** global relief model (Amante, C. and B.W. Eakins, 2009, NOAA National Geophysical
  Data Center), read through the NOAA ERDDAP `etopo180` dataset at about 0.4 degree spacing. ETOPO1
  is a product of the US government and is in the public domain.

Biomes come from a rule-based climate model in the generator (latitude, elevation, distance to
coast and hand-drawn desert, monsoon and warm-current masks), so every input is public domain.
The raw downloads are not part of the repository (`tools/earthgen/data/` is git-ignored).

The smooth map's render assets in `web/public/earth/` are generated offline by
`tools/earthgen/build_render_assets.py` from the same public-domain sources, on the same grid and seam:

- `earth-vectors.bin`: smoothed and simplified coastlines, lakes and major rivers (Natural Earth 1:50m land,
  lakes, and rivers and lake centerlines), in simulation tile coordinates.
- `earth-elevation.bin`: a 1024 x 384 elevation and depth grid (four cells per tile) from NOAA ETOPO1,
  with land and sea taken from the Natural Earth land polygons.

Both are public domain. They only change how the map is drawn; the simulation never reads them.

## Web dependencies

Licences read from each package's `package.json` in `web/node_modules` on 2026-12-19. Every package below is
bundled into the production build unless marked dev.

### Runtime

| Package | Version | Licence | Use |
|---|---|---|---|
| `react` | 19.3.1 | MIT | UI |
| `react-dom` | 19.3.1 | MIT | UI rendering in the browser |
| `scheduler` | 0.28.0 | MIT | Pulled in by `react-dom` |
| `zustand` | 5.1.0 | MIT | State store |
| `pixi.js` | 8.23.0 | MIT | 2D map and cosmos renderer |
| `three` | 0.187.0 | MIT | 3D renderer and WebXR manager for the tabletop; loaded only when the tabletop opens |
| `@fontsource-variable/geist` | 5.3.1 | SIL Open Font License 1.1 | Geist variable font, self-hosted |
| `@fontsource-variable/geist-mono` | 5.3.1 | SIL Open Font License 1.1 | Geist Mono variable font, self-hosted |

Packages that `pixi.js` pulls in: `earcut` 3.2.5 (ISC), `eventemitter3` 5.0.4 (MIT), `colord` 2.14.1 (MIT),
`ismobilejs` 1.1.1 (MIT), `parse-svg-path` 0.2.0 (MIT), `tiny-lru` 11.4.7 (BSD-3-Clause), `gifuct-js` 2.1.2
(MIT), `js-binary-schema-parser` 2.0.3 (MIT), `@xmldom/xmldom` 0.8.15 (MIT), and the type-only packages
`@types/earcut` 3.0.0 (MIT) and `@webgpu/types` 0.1.74 (BSD-3-Clause), which add nothing to the bundle.

The Geist fonts are Copyright 2024 The Geist Project Authors (github.com/vercel/geist-font) and are used under
the SIL Open Font License 1.1; the full licence text ships in each `@fontsource-variable` package as `LICENSE`.

### Development only

| Package | Version | Licence | Use |
|---|---|---|---|
| `@types/three` | 0.187.0 | MIT | Types |
| `@types/webxr` | 0.5.24 | MIT | Types |
| `iwer` | 2.9.2 | MIT | WebXR emulator (Meta Quest 3 profile), behind `?xr=emu` in the dev server only |
| `@iwer/sem` | 2.9.2 | MIT | Synthetic room with a table for the emulator; its rooms ship inside the package |

Development-only packages that `iwer` and `@iwer/sem` pull in: `gl-matrix` 3.4.4 (MIT),
`webxr-layers-polyfill` 1.1.0 (Apache-2.0), `@bufbuild/protobuf` 2.17.0 (Apache-2.0 and BSD-3-Clause),
`ts-proto` 2.25.0 (ISC), `@drawcall/glts` 0.15.0 (MIT) and a second `three` 0.184.0 (MIT). None of them
reach the production build. The build tools (Vite, Vitest, TypeScript, `@vitejs/plugin-react`) are not
shipped either.
