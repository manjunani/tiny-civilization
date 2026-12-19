# SPEC-C: Earth world and map-first redesign (wave 3)

Wins over SPEC.md and SPEC-B.md where they conflict. Decisions D-1716 and D-1717 (2026-12-19).
Design input: two Fable reviews (Earth world design and UI/UX critique) on 2026-12-19, condensed here.

## C0. Goals

1. The world is our Earth: real coastlines, mountains, rivers, deserts, jungles and tundra, seasons by
   latitude and hemisphere. Earth is the stage, history is not the script: no countries, borders, cities,
   peoples, languages, religions or named historical events. Citizen and settlement names stay invented.
2. The map is the showcase. It fills the screen; every other surface floats over it or opens on demand.
   The legend is never drawn over the map.

## C1. Earth asset

- Equirectangular grid, 256 x 96 tiles, 1.40625 degrees per tile, columns start at 30 degrees W (seam in the
  mid-Atlantic, so Africa and Europe are on the left, Asia in the middle, the Americas on the right and
  Beringia is contiguous), rows run from 78 N (row 0) to 57 S.
- Sources, generated once offline by `tools/earthgen/build_earth.py` (Python stdlib only, never run by the
  build): Natural Earth 1:50m land, lakes, rivers and geography regions (public domain) and NOAA ETOPO
  elevation (public domain). Climate comes from a rule model (latitude, elevation, distance to coast,
  hand mask for deserts and monsoon belts) so every input is public domain. Raw downloads live in the
  git-ignored `tools/earthgen/data/`. Hand fixes in `tools/earthgen/overrides.toml` keep Panama and Sinai land,
  Red Sea, Bosphorus and Gibraltar water. The script asserts connectivity: Africa-Eurasia joined, the
  Americas joined, Britain, Japan, Madagascar and Australia separate.
- Output `crates/civ-core/assets/earth_256x96.bin`, committed, loaded with `include_bytes!`: 16-byte header
  (magic `TCEA`, version u16, width u16, height u16, lon0 i16 in tenths of a degree, lat_top i16 in tenths,
  2 reserved bytes), then one byte per tile (low 4 bits tile kind, bit 4 river, bit 5 strait), then a label
  table (u16 count; per label: u8 kind, u16 x, u16 y, u8 radius, u8 name length, UTF-8 name). Budget: asset
  under 64 KB, wasm under 900 KB. `ATTRIBUTION.md` names the sources.
- A core test pins the asset's SHA-256, its land fraction and sanity tiles (Nile delta land with river,
  mid-Pacific water, Sahara Sand, Amazon Jungle, Greenland interior Tundra or Mountain).

## C2. Tiles and terrain contract

- Tile kinds (wire index): 0 Water, 1 Sand, 2 Grass, 3 Forest, 4 Hills, 5 Mountain, 6 Farm, 7 Tundra,
  8 Jungle, 9 Shallows. Water and Mountain are never walkable; Shallows is walkable only once a settlement
  of the walker knows `Sailing`. Tundra: low food, slow regrowth. Jungle: high food, slow travel, more disease.
- River flag: the tile stays its kind; farms on it yield +40% and take half the drought penalty, so a Sand
  tile with a river is a farmable floodplain.
- `TerrainView` (JSON) gains: `map` ("Island" or "Earth"), `flags` (array of u8, same length as `tiles`,
  bit 0 river, bit 1 strait; all zero on Island), `labels` (array of `{ name, kind, x, y, radius }`, kind one of
  "Ocean", "Sea", "River", "Lake", "Desert", "Mountains", "Forest", "Plain", "Region"; empty on Island),
  `lat_top` and `lon0` (degrees as f32, 0 on Island) and `deg_per_tile` (f32, 0 on Island).
- New tech `Sailing` after Tools and Pottery, in the Agrarian era column, before Masonry in TECH_ORDER.

## C3. Config, start and determinism

- `Config` gains `map: MapKind` (`Island` or `Earth`, serde default `Island`) and `start: Option<Cradle>`
  (serde default `None`). Earth forces 256 x 96 and ignores width and height.
- `Cradle`: `EastAfrica` (default origin, Rift Valley), `Nile`, `TwoRivers`, `Indus`, `YellowRiver`,
  `NigerBend`, `Mesoamerica`, `Andes`, `NewGuinea`. Each is a fixed tile rectangle. With `start: None` on Earth
  the start is `EastAfrica`. Scenarios on Earth pick their own start: FamineRelief Nile, ClimateShock
  North European plain (about 52 N), Pandemic TwoRivers with two linked towns, LiteracyDrive YellowRiver,
  EnergyTransition a temperate forest, PeaceAndTrade the Andean coast against the highlands.
- The map is a constant; the seed varies tile resource amounts within biome ranges, band positions inside
  the cradle, weather, shocks, mutation and names. Replay links and headless runs carry `map` and `start`.
- Rust `Config::default()` keeps `Island` so existing tests and tuning stay valid. The web client, the
  server (`MAP` env var, default `Earth`) and the New World dialog default to Earth.
- A per-tile `landmass_id` (flood fill at world creation, Shallows counted as land only for sailors) limits
  migration, `best_food_region`, `nearest_walkable` and settlement targets to reachable land.

## C4. Climate and weather

- `world.season` stays the calendar (northern) season. `local_season(y)`: south of 23.5 S shifted by two
  seasons; tropics have wet and dry, no winter or snow; beyond 60 degrees spring and autumn count as winter.
  Regrowth, winter bites, hard winters, extended winters and scenario winter checks use the local season of
  the tile or settlement. HardWinter rolls as CropFailure inside the tropics.
- Weather becomes 24 regional cells (8 columns x 3 rows), each its own Markov chain. `Frame.weather` is the
  cell of the largest settlement (or the origin before any settlement). `Frame` gains `weather_cells`
  (24 strings, row-major) and `local_season` (season string at the largest settlement).

## C5. Map-first UI

- Play view: the PixiJS canvas is full-bleed (`position: fixed; inset: 0`), cover-fit, deep ocean background.
  HUD surfaces float over it as dark glass (`rgba(17,19,24,0.72)`, `backdrop-filter: blur(12px)`, 1px
  `rgba(255,255,255,0.10)` border, radius 10, text `#F4F4F5`, muted `#A1A1AA`), all through CSS variables
  `--hud-*` so the look can be switched back to Clean Slate in one place. Blue `#2563EB` stays the only
  interactive accent; gold `#F5B83D` marks eras, rungs and discoveries and is never a button. Clean Slate stays
  for the Lab, dialogs and the log sheet. Geist and Geist Mono stay.
- Top centre time pill: date in words ("Spring, Year 4"), local weather icon, pause, speeds named Live (1x),
  Days (16x), Years (64x), Ages (256x). Tick and Step behind a dev toggle.
- Left edge: vertical Escape ladder (six rungs, next rung's need in plain words, pulse on gain, red shake on
  loss, Handshake bars under rung 6 only from rung 5).
- Right drawer (340 px) only on selection: a sentence header ("Loro, 34, leader of Ironford, walking to the
  storehouse"), four need bars, Follow and Close, tabs Life (memories first), Ties, Mind (skills, genome).
  Settlement clicks open a settlement card in the same drawer.
- Events in three tiers. Tier 1 (era, rung gain or loss, shock, escape, schism): lower-third banner, camera
  moves there, speed auto-slows to Live for 5 s. Tier 2 (founding, leader, raid, discovery, agent speech, Net
  answer): map ping and a toast (bottom left, at most 3, 6 s, with Go). Tier 3 (birth, season, weather): map
  ping only. The full log is a bottom sheet behind a Log button.
- Bottom bar: stat chips (population, food, houses, settlements; a click expands sparklines), and Powers
  (Directive mode only: wishes and influence tools, armed tool shows a cursor ghost and an Esc hint), Log, Lab.
- Legend: a collapsed Legend button in the bottom bar opens a panel beside the map edge, never over the
  middle of the map. Era chip opens the tech tree. Warden firewall and the sealed-box badge share one Box
  popover. Server URL, Share, Chronicle and New world live in a menu.
- Map: chunked terrain textures (64 x 64 tiles), latitude-aware painting for the new kinds, rivers drawn as
  blue lines, labels by zoom (far: oceans, continents and big regions; mid: settlements; near: citizen names),
  camera drag inertia, wheel zoom to cursor, keys bound to the window (WASD and arrows, F follow, 0 whole
  world), minimap, opening camera on the start cradle, explored-area veil drawn client-side from tiles
  citizens have visited. Citizens as pooled sprites at least 6 px on screen, occupation colour, walk bob,
  agents with a blue halo and name tag. Season tint, rain and storm particles, day and night only at 4x or
  slower, era building skins, trade lines from Bronze, relay beams. Effects capped at 8 per second; at 64x and
  above only tiers 1 and 2. Reduced motion respected.
- First 60 seconds: a title over the live Earth ("Forty people. No instructions. Can they reach The Net?")
  with Watch (Freedom), Guide (Directive scenario) and Join a live world. Camera flies to the origin, one
  citizen pulses with "Click anyone", the ladder pulses with its next need, a hint on the speed pill.
- Lab becomes a full-screen workspace with a Back to world bar. Live mode: same HUD without speed controls, a
  "LIVE · n agents" pill, agent roster on the map edge, `AgentSaid` as speech bubbles.
- Attribution line for map data in the menu's About.

## C6. Done when

- `cargo test --workspace`, `scripts/check-sealed.sh`, web `tsc`, vitest and `pnpm build` pass.
- On Earth, seed 42: people start in East Africa, the continents are recognisable, the first settlement
  forms, seasons differ by hemisphere, and the escape rate over 30 seeds in 40 sim years is measured and
  reported (target band 10% to 30%).
- At 1440 x 900 the map covers at least 85% of the viewport; at 1024 x 768 nothing scrolls sideways.
