# SPEC-D: Origin mode (life from cells in the ocean)

Decisions D-1734 and D-1738 (2026-12-19). Design source: Part C of
`docs/design/fable-review-2026-12-19.md`; where this file is more specific, this file wins. The human modes
stay as they are.

## D0. Goal

Life starts as single cells in Earth's ocean. Each organism carries a body and an evolvable rule-program in
its genome; mutation and recombination change both. Only physics is fixed. No species, behaviour or milestone
is scripted: the sim detects and names what happens. The viewer can read any organism's rules in plain words.

## D1. Scope of this build

Fable's phases 1 to 5 (cells, bites and detritus, species tree, bonding and colonies, sprites, mating,
signals, land, structures, milestone detectors). Not in this build: the seed bridge to human DNA (needs
wave 4), Directive powers in Origin mode, Live server support for Origin (local only for now).

## D2. Core (`crates/civ-core/src/origin/`)

- `OriginWorld` is separate from `World`; no shared mutable state. Pure, deterministic, no I/O, no new
  crates, no hash maps in iteration paths, integer energy. Randomness only from `hash(seed, a, b, c)`
  functions; iteration order fixed.
- Fields on the 256 x 96 Earth grid (reuse the Earth asset): light (latitude, local season, shallows, split
  among photosynthesisers on the tile), chemistry (vents placed by hash in deep water), detritus, free
  nutrient. Fields update one row in eight per tick.
- Organisms on a 4x sub-lattice (1024 x 384), at most one per cell. Cap 6,000 organisms (config
  `max_organisms`, Lab knob); births fail without space.
- Genome: a 16-byte body block (size, pigment, chemistry uptake, mouth, flagellum, adhesion, armour, spike, eye
  range, membrane, signal colour and reserved) plus up to 24 rules of 4 bytes:
  `IF sensor cmp value [AND sensor cmp value] THEN action(arg)`, first match fires, one action a tick.
  Sensors and actions as in Part C, plus two memory bytes per organism.
- Physics: matter conserved (free nutrient + biomass + detritus constant; a test asserts it), upkeep by
  size^0.75 plus per organ, per rule, per sensor read, per move, per copy. Death at zero energy leaves
  detritus. Land: more light, drying cost reduced by membrane. Below 200 organisms vents emit minimal random
  replicators, logged as "origin events".
- Reproduction: division copies the genome with mutation (default 6% per rule per division, body bytes
  nudged, rules inserted, deleted or duplicated); mating crosses rule lists with an adjacent organism.
- Bonding: bonded cells form a colony (max 16), share energy, move together.
- Species: a new species when distance from the type genome (body bytes plus a rule min-hash) passes a
  threshold. Tree nodes: id, parent, born tick, extinct tick, peak population, type genome, generated name
  with a trait epithet. Prune peaks under 20, cap 4,096 nodes.
- Milestone detectors exactly as Part C lists (multicellular, differentiation, predation, land, sex, social
  groups, signalling, structures, mind proxy), each firing once with an event and the species credited.
- Rule text: a pure function turning a rule into a short English sentence
  ("If light is dim and food is near, swim toward food").

## D3. WASM ABI (`crates/civ-wasm`), all JSON unless marked binary

- `tc_origin_init(config_json)`: `{ seed, max_organisms?, mutation_rate?, start?: "Ocean" }`.
- `tc_origin_step(ticks)`.
- `tc_origin_terrain()`: same shape as `TerrainView` (Earth).
- `tc_origin_frame()`: **binary**. Header (little-endian): magic `TCOF`, version u16, tick u64,
  organism count u32, species alive u32, then per organism 12 bytes: x u16 (sub-lattice), y u16,
  species index u16, colony id u16 (0 none), size u8, hue u8, flags u8 (bit 0 photosynthesiser, 1 predator, 2 on land, 3 bonded, 4 signalling, 5 mating),
  energy bucket u8. Then a JSON tail (u32 length + UTF-8): `{ stats, events, milestones, fields_dirty }`
  where stats = `{ organisms, species_alive, species_total, colonies, biomass, detritus, max_generation }`.
- `tc_origin_inspect(x, y)`: JSON for the organism at or nearest that sub-lattice cell: id, species,
  generation, energy, age, body (named fields), rules (each `{ text, fired_count, new_in_this_generation }`),
  parent species, colony members.
- `tc_origin_tree()`: JSON species tree nodes (D2) plus each living species' body block for sprite drawing.
- `tc_origin_fields(kind)`: binary u8 grid 256 x 96 for "light", "chemistry", "detritus".
- Existing `tc_*` human-mode exports are unchanged.

## D4. Web (`web/`)

- New World and the title screen gain "Origin: life from cells". The worker gets an Origin path using the
  D3 exports; the store gets an `origin` slice; human mode is untouched.
- Map: reuse the Earth terrain and camera. Far zoom: a density bloom per tile in the dominant species'
  colour. Mid: dots. Near: procedural sprites generated from the body block (symmetric blob, pigment hue,
  spikes, flagella, eye dots), cached per species (at most 256), bond lines and signal rings.
- HUD (dark glass): time pill with an extra "Epochs" speed (about 2,000 ticks a second, frames at
  10 a second), stat chips (organisms, species, colonies, biomass, max generation), a milestones rail in
  place of the Escape ladder (detected milestones light up with the species name and tick).
- Organism drawer: body traits, energy and age, and the rule list in sentences; rules that never fired
  greyed; the mutated rule marked "new"; "Compare with ancestor" diff.
- Tree of life panel: time on x, thickness by population, colour by pigment; click a branch to open a
  species card and highlight it on the map.
- Field overlays toggle (light, chemistry, detritus).
- Nothing stored.

## D5. Done when

- `cargo test --workspace`, `scripts/check-sealed.sh` (zero imports), web `tsc`, vitest and `pnpm build`
  pass; wasm under 1.1 MB.
- Determinism test: same seed, same Origin state after 20,000 ticks; matter conservation test.
- Seed 42 Origin run, 200,000 ticks headless in release: never extinct without an origin event, never above
  the cap, at least 5 species alive at the end, and a report of which milestones fired and when.
- In the browser: at Epochs speed the population visibly changes colour and form within five minutes, the
  tree grows branches, clicking an organism shows readable rules.
