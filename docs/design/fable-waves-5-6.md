# Tiny Civilization: design for wave 5 (Kardashev I to V) and wave 6 (VR tabletop)

Read-only pass: nothing edited, built, run or opened in a browser.

**Not verified, check before building**
- Wave 4 is not merged, so the Singularity, DNA, per-settlement knowledge and trace names below are taken from SPEC-E, not from code.
- I found no energy ledger in `civ-core` yet (the review's "add it now" carry-over). Wave 5 phase 1 assumes it is missing.
- `iwer` and `@iwer/sem` licences: I believe MIT, but `node_modules` was not readable. Confirm at install and add to `ATTRIBUTION.md`.
- Quest Browser support for `dom-overlay` in immersive sessions: I assume none, so the design does not use it.
- D-1726 is marked "superseded by D-1738" in DECISIONS.md (the build order changed); the Kardashev content still stands under D-1725.

---

## Wave 5: Kardashev Types I to V

### 5.1 Rating and the energy ledger

**Ledger.** Each settlement gets `energy: EnergyLedger`: integer units per source per day, in a 30-day ring. The rating uses the 30-day mean so it does not flicker.

**Watts.** Each source has a fixed weight stored as log10 watts per unit per day. The weights are calibration constants in `Tuning`: they absorb both per-person energy growth and the growing number of people each of the 40-200 named citizens stands for. They are pinned by a test, not by era lookup.

| Source | Counted when | log10 W per unit/day (start value) |
|---|---|---|
| Food eaten | each meal | 6.3 |
| Wood burned | hearth, kiln, forge | 7.0 |
| Farm harvest | Agriculture fields | 7.5 |
| Wind and water | Sailing trips, Engineering works | 9.7 |
| Generator | each powered day | 11.5 |
| Grid node | powered Relay, Tower, Compute | 12.3 |
| Machine | after Singularity, from `capability` | 12.5 and up |

**Formula.** `K = (log10 P - 6) / 10`, Sagan's. Store power as `millidex: i32` (log10 W x 1000), so `k_milli = (millidex - 6000) / 10`. Type I is 16,000 millidex.

**Determinism.** No `f32::log10`, `ln` or `powf` anywhere in this path: native and wasm libm can differ in the last bit. Use an integer log10 (leading zeros plus a 256-entry mantissa table) and a log-add table for sums. `check-sealed.sh` greps `cosmos/` for those calls.

**Eras inside Type 0.** Eras stay tech-derived. They are drawn as ticks on the 0.0 to 1.0 segment of the bar. A calibration test (30 seeds) keeps the median K per era in these bands:

| Era | Band |
|---|---|
| Stone | 0.15-0.30 |
| Agrarian | 0.25-0.40 |
| Bronze | 0.35-0.48 |
| Classical | 0.45-0.58 |
| Industrial | 0.55-0.68 |
| Information | 0.65-0.75 (Earth today is 0.73) |

Rough check with the start weights: 40 foragers give about 3 x 10^8 W (0.25); five grid nodes give about 10^13 W (0.70).

### 5.2 Module layout (`crates/civ-core/src/cosmos/`)

| File | Holds |
|---|---|
| `energy.rs` | `EnergyLedger`, `Power(millidex)`, integer log, K |
| `mod.rs` | `Cosmos` (owned by `World`), tier machine, `step_day`, `step_turn` |
| `planet.rs` | Type I: grid share, clean capacity, climate |
| `system.rs` | Type II: bodies, launches, colonies, swarm |
| `galaxy.rs` | Type III: star nodes, ships, message queue |
| `universe.rs` | Type IV: galaxy nodes, horizon race |
| `multiverse.rs` | Type V: `UniverseSummary`, fork gate |
| `colony.rs` | shared `Colony` record and its decision scoring |
| `heroes.rs` | named heroes |
| `view.rs` | serialisable views |

Rules as in Origin: pure, no I/O, no new crates, no hash maps in iteration paths, all randomness from `hash(seed, a, b, c)`, fixed caps.

**`Colony`** (the unit past Earth): id, home (body or star), population `u64`, power millidex, `alleles: [[u16; 4]; 16]` (frequencies from the wave 4 loci), `known` bitset (Earth techs plus a new `SpaceTech` enum of about 12), culture weights, loyalty, founder hero, founded turn.

**Caps:** 16 system colonies, 2,048 star nodes, 4,096 ships and messages in flight, 256 galaxy nodes, 512 heroes. Each turn is O(n).

### 5.3 Gates and transitions

| From to | Gate |
|---|---|
| 0.x to 0.85 | Ledger only. Earth sources saturate (forest regrowth, generator fuel): hard ceiling 0.85 without a Singularity |
| 0.85 to 1.0 (Type I) | Wave 4 Singularity event. `climber` is set by the route: Handshake gives `Concord` (humans with an aligned machine), Breakout gives `Machine`. A machine shut down by vote leaves a plateau ending, and a later machine may retry |
| I to II | Entering Eons, Rocketry known, first off-world colony survives 50 turns; then swarm share of the Sun reaches 10^26 W |
| II to III | Interstellar Sail known; rating from summed star-node power (each node stands for about 5 x 10^7 stars) |
| III to IV | Rating from galaxy nodes reached before the cosmic horizon takes them out of reach |
| IV to V | Fork Gate event (a `SpaceTech`), which opens the multiverse grid |

**Type V rating.** Sagan's formula has no Type V and no one universe reaches 10^56 W. I propose a game convention, stated in the UI: `K = 4 + log(1 + linked) / log(17)`, where `linked` is the number of universes in this session's grid that reached IV (cap 16). The owner may prefer another rule.

**Two ladders.** The Escape ladder is untouched. The Kardashev bar reads only the ledger and the Singularity fields. Reaching rung 6 is not itself a gate.

### 5.4 What the sim does

**Type 0 and I (live Earth, hourly ticks, `step_day` once a day).**
- Machine projects after the Singularity: planetary grid (share of settlements linked by Relay and Tower), clean capacity, orbital mirrors.
- Climate: `carbon` rises with wood and generator burn; `warming` in milli-degrees. Three effects only: more drought and storm shocks (reuse `shocks.rs`), crop yield shift by latitude, a bounded number of coastal tiles flooded through `TileChange`.
- Clean capacity or a geoengineering project brings it down. Failure drops K; it does not end the run.

**Eons (Types II and up).** A phase of the same run, not a new mode.
- `Command::EnterEons` is allowed at K of 1.0 or more, and fires automatically 2 sim years after Type I.
- Earth freezes into a `PlanetSummary` (population, allele frequencies, knowledge, climber, route, last genealogy ids). Named citizens stop being simulated.
- The cosmos seed is `hash(seed, earth_state_hash)`.

| Tier | One turn | Typical turns to next type |
|---|---|---|
| II | 1 year | 300-1,500 |
| III | 1,000 years | 100-2,000 |
| IV | 10 million years | 100-1,000 |

- **Colony decisions** use the citizens' scoring pattern: Grow, Build collectors, Launch to X, Trade, Research, Secede, Raid. Weights come from allele frequencies (ROAM to launch, MASON to build, TINKER to research, GIFT to trade, FIRE to raid).
- **Type II.** Fixed body table: Moon, Mars, the belt, Jovian moons, and the Sun swarm. A launch costs power; success is a hash roll against reliability. Failures are events with a named hero. Colony growth is logistic. Loyalty falls with distance and genetic drift, which leads to secession or a raid on the swarm.
- **Type III.** 2,048 star nodes placed by hash in spiral arms, with class and luminosity. Ships travel at 0.05 to 0.2 c. Knowledge, orders and news move as messages that arrive `distance_ly / turn_years` turns later, so colonies act on stale data. Fronts drift apart in genes and culture; schisms and front wars are one mechanic.
- **Type IV.** 256 galaxy nodes. The frontier expands while the reachable horizon shrinks. The outcome is the share captured.
- **Type V.** No in-universe dynamics. A universe emits a `UniverseSummary`.

### 5.5 What carries up

- **DNA.** Earth allele frequencies at ascension are the founder pool. Each colony samples founders by hash (founder effect), then drifts each turn in proportion to 1/population, with light selection by body (low gravity and HARDY, for example). Allele names stay.
- **Heroes.** For key events a hero is generated from the colony's frequencies, conditioned on a rare homozygote, and linked to the last Earth genealogy record carrying that allele ("descendant of Karo").
- **Knowledge.** Per-settlement becomes per-colony. `SpaceTech` is discovered by doing (launches feed Rocketry) and spreads by delayed signal.
- **Story trace.** Add `scope` (Citizen, Settlement, Colony, Civilization) to the 32-byte record. Colony decisions log the same scored options. The Story page gains a tier filter and a universe compare.

### 5.6 What the player sees (PixiJS)

A scale switcher stacks views. Each view is its own root `Container` mounted by a small scene host, so `scene.ts` (48 KB) does not grow.

| Tier | View |
|---|---|
| 0 | Today's map plus a Kardashev bar (decimal, era ticks, source breakdown, next gate) |
| I | Earth zoomed out and wrapped: latitude and longitude grid, network arcs between settlements, night lights, a warming tint |
| II | Orrery: orbits, bodies from period and turn, launch arcs, colony badges, the swarm as up to 2,000 particles |
| III | Galaxy map: 2,048 star sprites in a `ParticleContainer`, owner tint, expanding signal rings, message pulses, "last heard N years ago" on hover |
| IV | Universe timeline on a log-time axis: the K curve, tier markers, hero cards |
| V | Multiverse grid reusing the Lab tournament cards: one card per universe (K sparkline, peak type, climber, route), pick two to compare |

The time pill gains "Eons" with turns per second of 1, 5, 20 or 100. Each new type is a tier-1 banner.

### 5.7 Tuning targets

- Era bands above hold; fewer than 1% of 40-year seeds pass 0.85 without a Singularity.
- Type I: 3-10% of 40-year Earth seeds, 40-60% of 120-year seeds. The Lab gets a 120-year "Long run" preset.
- Types II and up never arrive in a 40-year hourly run. They need Eons.
- Conditional rates, 30 seeds: II given I about 70%, III given II about 40%, IV given III about 25%. Report first without a gate, then gate.
- A full run from Type I to an ending takes 10-15 minutes of viewing at 20 turns a second.
- One Eons turn costs under 0.5 ms in wasm. wasm stays under 1.4 MB (wave 4's limit is 1.2 MB).

### 5.8 Interface contract, wave 5 (core to web)

**Additions to the existing frame**
```
kardashev: { milli, tier, millidex, climber, capped_by, sources: [{kind, millidex}],
             next_gate: {name, progress_milli} }
settlements[i].energy: { capture, use }
```

**New exports** (JSON unless marked)

| Export | Returns |
|---|---|
| `tc_cosmos()` | `{ tier, turn, turn_years, kardashev, planet? \| system? \| galaxy? \| universe?, colonies[], heroes[], events[] }`, active tier in full, lower tiers as summaries |
| `tc_cosmos_static(kind)` | `"bodies"` JSON; `"stars"` binary, 8 bytes per node: x i16, y i16, class u8, flags u8, sector u16 |
| `tc_cosmos_frame()` | binary: magic `TCCF`, version u16, turn u64, count u32, 4 bytes per star (owner, development, flags, last-heard bucket), then a JSON tail as in `TCOF` |
| `tc_cosmos_step(turns)` | steps Eons; no-op before `EnterEons` |
| `tc_universe_summary()` | `{ seed, parent?, peak_milli, tier_turns[], climber, route, top_alleles[], heroes[5], ending }` |
| `tc_run_eons(config, years, turns)` | headless, returns a `UniverseSummary` |
| `tc_slot_cosmos(slot)` | same as `tc_cosmos` for a fork slot |

- New `Command::EnterEons`.
- New `EventKind`s: KardashevStep, TypeReached, ClimateCrisis, Launch, LaunchFailed, ColonyFounded, ColonyLost, Secession, SwarmMilestone, FirstSignal, HeroMoment, ForkGate.
- Worker messages: `cosmos`, `cosmosStatic`, `enterEons`, `eonsSpeed`, `universeSummary`; the lab worker gains `eonsTournament`.
- Web files in `web/src/cosmos/`: store slice, controller, codec, `KardashevBar`, `ScaleSwitcher`, `planetLayer`, `orreryScene`, `galaxyScene`, `UniverseTimeline`, `MultiverseGrid`.
- Summaries live in session memory only. Nothing stored.

### 5.9 Tests

- **Core.** Integer log10 within 1 milli of a reference table; K monotonic in power; ledger sum equals its parts; state hash identical with the ledger view on and off; era bands and the Singularity ceiling (30 seeds, 2 threads at most); native and wasm give the same cosmos hash after 2,000 turns; a fork diverges only after a differing command; no message acts before its arrival turn; colony allele frequencies sum correctly and stay inside the founder set without mutation; heroes are deterministic; caps hold; the Eons rate report.
- **Web.** `TCCF` codec, orrery position math, scale-switch reducer, summary compare, bar formatting.

### 5.10 Build order (two builders)

1. Contract freeze: the shapes in 5.8, with fixture JSON and binary files for the web builder.
2. Core: `energy.rs`, ledger hooks in `act.rs`, `ladder.rs` and `settlement.rs`, K in the frame, calibration. Web: Kardashev bar and planet layer on fixtures.
3. Core: Type I (gate, grid, climate). Web: the Type I view, banners.
4. Core: Eons, `Colony`, Type II. Web: orrery, Eons speed.
5. Core: Type III with signal delay. Web: galaxy map.
6. Core: Type IV, summaries, `tc_run_eons`. Web: timeline and multiverse grid.
7. Trace scope, Story filters, RULES.md, full checks, one review, one fix wave.

**Cut first if the wave runs long:** front wars, then Type IV dynamics (keep the timeline), then flooding.

---

## Wave 6: VR tabletop (Quest 3, WebXR)

### 6.1 Dependencies

`web/package.json` has no three.js today. Add:

| Package | Use | Licence |
|---|---|---|
| `three` ^0.187 | renderer, WebXR manager | MIT |
| `@types/three`, `@types/webxr` (dev) | types | MIT |
| `iwer`, `@iwer/sem` (dev) | WebXR emulator with a synthetic room | MIT, to confirm |

- No react-three-fiber, no UI library, no glTF assets: geometry is procedural and panels are `CanvasTexture`s drawn with the bundled Geist font.
- Load the tabletop with a dynamic `import()` so three.js stays out of the main bundle.
- No CDN, no downloads, no new network path.

**Patterns used**
- `xrSupport()` probe with a button hidden unless supported, and `startXR(mode, ..., onEnd)` in its own module.
- A placement ladder with a virtual fallback, and a flat desktop view of the same scene.
- `iwer` as a dev dependency.

### 6.2 Session flow

1. `navigator.xr.isSessionSupported("immersive-ar")`; if true, show "Put it on the table".
2. `requestSession("immersive-ar", { requiredFeatures: ["local-floor"], optionalFeatures: ["plane-detection", "anchors", "hit-test", "hand-tracking"] })`.
3. Renderer: `WebGLRenderer({ alpha: true })`, `xr.enabled`, fixed foveation on, framebuffer scale 1.0.
4. The Pixi ticker stops while in XR. The sim worker keeps running. The tabletop reads the same store.
5. On session end or `visibilitychange`, dispose and resume Pixi. Pause the sim while the headset is off the face.

**Secure context without a new network path:** `adb reverse tcp:5173 tcp:5173`, so the headset loads `localhost`.

### 6.3 Table detection and anchoring

Ladder, first that works:
1. **Planes.** Take horizontal planes labelled `table`; otherwise the largest horizontal plane 0.5-1.1 m high within 2 m. Outline it; pinch to confirm. If the headset has no room setup, offer `initiateRoomCapture()` once.
2. **Hit test.** A reticle from the hand or controller ray; pinch to place.
3. **Manual.** Float the diorama 0.75 m high and 0.6 m ahead; grab to move.

Create an anchor at the chosen pose and update the diorama root from it every frame. No persistent anchors, since nothing is stored.

### 6.4 Scale and scene

- Earth is 256 x 96 tiles. Default diorama 0.96 m x 0.36 m (3.75 mm a tile), clamped to the plane minus a margin. Island maps fit a 0.5 m square.
- Terrain: one heightfield mesh (about 25k vertices) with vertex colours from `palette.ts`, mild relief, a translucent water plane, seasons through the same latitude blend.
- Figures are exaggerated: 6 mm at overview. Leaning in (head under 0.45 m away) switches to the near tier: 10 mm figures with a two-frame walk, box houses, name tags on the selected citizen.
- Two-hand pinch scales (0.5x to 4x), pans and rotates the world inside a fixed table rectangle, with clipping planes at its edge.
- At Years speed and above, show settlement markers and trails instead of figures, which would flicker.

### 6.5 Rendering budget (Quest 3)

Target 72 Hz, 90 with headroom. At most 60 draw calls and 150k triangles. One directional light, no shadows (instanced blob quads), no post-processing, Lambert or Basic materials.

| Thing | How | Draw calls |
|---|---|---|
| Citizens (256 or fewer) | one `InstancedMesh`, atlas quads | 1 |
| Buildings | one `InstancedMesh` per kind | 8 or fewer |
| Origin organisms (6,000) | one instanced quad with `InstancedBufferAttribute`s filled almost raw from the 12-byte `TCOF` records; the shader blends previous and next position so 10 Hz frames look smooth | 1 |
| Origin far view | density texture on the terrain | 0 extra |
| Bond lines, signal rings | one `LineSegments`, near tier only | 1 |
| Swarm, galaxy | instanced points (2,000 and 2,048) | 1 each |

Guard: if frame time passes 13 ms for 30 frames, lower the framebuffer scale, then drop the near tier.

### 6.6 Input

Hands first, controllers as fallback.

| Gesture | Action |
|---|---|
| Pinch along the hand ray | Ray against the terrain plane (math, not a mesh raycast) gives a tile, then the nearest citizen or organism: select |
| Fingertip within 1.5 cm | Direct select |
| Pinch and twist the dial at the table's right edge | Speed with detents: Pause, Live, Days, Years, Ages (Epochs in Origin, Eons past Type I); haptic tick on controllers |
| Two-hand pinch | Scale, pan, rotate |
| Left palm up | Wrist menu: exit, recenter, panels, scale tier |

Version 1 is watch, select, follow and speed. Influence tools (drop food and the rest) are a stretch goal.

### 6.7 HUD panels

Three flat panels on the far edge of the table, tilted 30 degrees and world-locked:
- Left: time, Kardashev bar, stat chips.
- Centre: banner and event ticker. Tier-1 events also raise a small flag at their tile.
- Right: inspector (citizen or organism, gene chips, the "why" line, rules in sentences).

Textures redraw only on change, at most 4 times a second. Text is at least 28 px on a 1024 px texture across a 0.4 m panel.

### 6.8 Kardashev tiers on the table

- Type I: a 0.18 m globe textured from the terrain grid, with network arcs and night lights.
- Type II: an orrery on the table, with the Sun at the centre and the swarm as points.
- Type III: a 0.8 m galaxy disc with signal rings.
- Types IV and V: panels only. Stretch: one marble per universe, pick two up to compare.

### 6.9 Comfort

- Everything is locked to the table. The camera is never moved; no locomotion.
- The world scales only under the user's hands, with a 150 ms ease.
- A lift (0-30 cm) and tilt (up to 20 degrees) control reduces neck strain, since the content sits below eye line.
- No head-locked panels. No flashes above 3 Hz; clamp the meteor flash.
- Everything within 0.6 m reach, seated or standing.

### 6.10 Testing without a headset

1. **Flat preview.** The same three.js scene in a normal canvas with an orbit camera around a virtual table: click is a pinch, wheel is leaning in, an on-screen dial. It is also a usable 3D view for people without a headset.
2. **Emulator.** With `?xr=emu` in dev, inject an `iwer` Quest 3 device and an `@iwer/sem` room with a table. This exercises session start, planes, anchors and hand input.
3. **Unit tests (vitest, pure logic).** Plane chooser, tile and table transforms, dial detents, LOD choice, the `TCOF` instance packer, panel layout, budget guard.
4. **Headset.** adb reverse and adb screenshots; a WebXR smoke check and a comfort review. Measure frame time unplugged over Wi-Fi adb, since a charger raises the clock limits.

**Test plan, done when:**
- The flat preview shows seed 42 on Earth, Island and Origin.
- The emulator passes: place, select, dial, exit.
- On the headset: 72 Hz held for 10 minutes with 200 citizens, and with 6,000 organisms; placement works on a real table through each rung of the ladder; no new entries in the network panel; `check-sealed.sh` still passes.

### 6.11 Interface contract, wave 6

The tabletop is a view only: it reads the store and calls existing controller actions.

```ts
interface TabletopSource {
  terrain(): TerrainView; frame(): Frame | null;
  originFrame(): ArrayBuffer | null; cosmos(): CosmosView | null;
  onFrame(cb: () => void): () => void;
}
interface TabletopActions { select(id: number | null): void; follow(id: number): void;
  setSpeed(s: Speed): void; pause(): void; play(): void; }
interface Diorama {
  root: Object3D; update(dtMs: number): void;
  pickTile(origin: Vector3, dir: Vector3): { x: number; y: number } | null;
  setLod(t: "far" | "mid" | "near"): void; setScale(s: number): void;
  setTier(t: "map" | "globe" | "orrery" | "galaxy"): void; dispose(): void;
}
```

- **Builder A (scene):** `web/src/tabletop/` diorama, terrain mesh, instanced citizens, buildings and Origin, tier views, LOD, budget, flat preview.
- **Builder B (XR):** `xrSupport`, session, placement and anchor, input (pinch ray, dial, two-hand), canvas panels, wrist menu, the emulator hook.

They meet at `Diorama`.

### 6.12 Build order

1. Add dependencies, lazy entry, `TabletopSource` adapter. A: terrain and citizens in the flat preview. B: session, manual placement, emulator hook.
2. A: buildings, LOD, Origin instancing. B: plane and hit-test placement, anchors, pinch select.
3. A: globe, orrery, galaxy. B: dial, two-hand scale, panels, wrist menu.
4. Comfort pass, budget guard, the headset session with the owner, one review, one fix wave.

Wave 6 needs wave 5's `CosmosView` only for step 3; steps 1 and 2 can start as soon as wave 4 is merged.
