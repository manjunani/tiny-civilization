# Wave 5 interface (core to web), frozen 2026-12-19

The web client codes against this. The TypeScript source of truth is `web/src/cosmos/contract.ts`; fixtures for every
shape are in `web/src/cosmos/fixtures/` (regenerate only together with this file). All integers are little-endian.
Field names are exactly as written (snake_case in JSON). Enum values are strings, exactly as listed.

## Units

- `milli`: Kardashev K x 1000, i32. `k_milli = (millidex - 6000) / 10`. Type I = 16,000 millidex.
- `millidex`: log10(watts) x 1000, i32.
- `*_milli` shares and progress: 0 to 1000 (per mille). `freq_milli`: allele frequency per mille.
- `year`: sim years since the world's first day (f64, may be fractional). `turn`: Eons turns since `EnterEons` (0 on Earth).
- `turn_years`: years per turn of the active tier: 0 on Earth, 1 for Types I-II, 1,000 for III, 10,000,000 for IV-V.

## Enums

| Name | Values |
|---|---|
| tier | integers 0 to 5 |
| Climber | `Humans`, `Concord`, `Machine` |
| Route | `Handshake`, `Breakout` |
| CapReason | `EarthCeiling`, `Climate`, `Plateau`, `Horizon` |
| EnergySource | `Food`, `Wood`, `Farm`, `WindWater`, `Generator`, `Grid`, `Machine`, `Mirrors`, `Swarm`, `Stars`, `Galaxies`, `Multiverse` |
| GateName | `Singularity`, `TypeOne`, `EnterEons`, `Rocketry`, `FirstColony`, `Swarm`, `InterstellarSail`, `StarNodes`, `Horizon`, `ForkGate`, `Linked` |
| EventKind (new) | `KardashevStep`, `TypeReached`, `ClimateCrisis`, `Launch`, `LaunchFailed`, `ColonyFounded`, `ColonyLost`, `Secession`, `SwarmMilestone`, `FirstSignal`, `HeroMoment`, `ForkGate` |
| SpaceTech | `Rocketry`, `OrbitalYards`, `Habitats`, `Fusion`, `SolarSwarm`, `Terraforming`, `Cryosleep`, `InterstellarSail`, `Antimatter`, `StarLifting`, `GalacticRelay`, `ForkGate` |
| Locus | `BOND`, `DRIVE`, `WONDER`, `FIRE`, `GIFT`, `TINKER`, `HEARTH`, `VOICE`, `ROAM`, `MASON`, `HARDY`, `THRIFT`, `ELDER`, `BLOOM`, `WARD`, `MARK` (index order of `alleles`) |
| phase | `Earth`, `Eons` |
| detail | `full` (the active tier), `summary` (a lower tier: lists may be empty) |
| link kind | `Relay`, `Tower`, `Grid` |
| site status | `Empty`, `Outpost`, `Colony`, `Lost` |
| launch status | `InFlight`, `Landed`, `Failed` |
| body kind | `Star`, `Planet`, `Moon`, `Belt`, `Swarm` |
| home kind | `Body`, `Star`, `Galaxy` |
| pulse kind | `Order`, `News`, `Knowledge` |
| Ending | `Running`, `Plateau`, `Collapse`, `Stalled`, `Horizon`, `Fork` |

## Frame additions (`tc_frame`, server frames)

```
kardashev: { milli, tier, millidex, climber, capped_by: CapReason|null,
             sources: [{ kind: EnergySource, millidex }],
             next_gate: { name: GateName, progress_milli } | null }
settlements[i].energy: { capture, use }        both millidex
```

`sources` holds only non-zero sources. `next_gate` is null only at the top (Type V with nothing left). Both fields are
optional for older builds. The new EventKinds may appear in `frame.events` (Type I ones: `KardashevStep`,
`TypeReached`, `ClimateCrisis`). Fixture: `frame-kardashev.json`.

## New exports

All JSON exports return a pointer; the length is `tc_out_len()`, as for the existing ones. An empty output means
"nothing" (for `tc_cosmos_frame` before Type III, for `tc_slot_cosmos` on an empty slot).

| Export | Signature | Returns |
|---|---|---|
| `tc_cosmos` | `() -> ptr` | CosmosView JSON |
| `tc_cosmos_static` | `(ptr, len) -> ptr`, input is the text `bodies` or `stars` | `bodies`: BodyTable JSON; `stars`: binary star table |
| `tc_cosmos_frame` | `() -> ptr` | binary `TCCF` frame, or empty |
| `tc_cosmos_step` | `(turns: u32)` | steps Eons; no-op before `EnterEons` |
| `tc_universe_summary` | `() -> ptr` | UniverseSummary JSON |
| `tc_run_eons` | `(ptr, len, years: u32, turns: u32) -> ptr`, input is the `Config` JSON | UniverseSummary JSON, headless: `years` Earth years hourly, then up to `turns` Eons turns |
| `tc_slot_cosmos` | `(slot: u32) -> ptr` | CosmosView JSON for fork slot 1-3, or empty |

The client checks for `tc_cosmos`; if it is present all of `tc_cosmos`, `tc_cosmos_static`, `tc_cosmos_frame`,
`tc_cosmos_step`, `tc_universe_summary` and `tc_slot_cosmos` must be. `tc_run_eons` is checked on its own (Lab).
`tc_cosmos_static` with arity 1 is also accepted, taking `0` for bodies and `1` for stars.

**Command.** `{"type":"EnterEons"}` through `tc_command`. Allowed in Freedom and Directive mode at K >= 1.0;
returns non-zero with a reason in `tc_error` otherwise. It goes into the replay command log like any command. The
core also enters Eons by itself 2 sim years after Type I; the client sees `phase: "Eons"` in `tc_cosmos`.

## CosmosView (`tc_cosmos`, `tc_slot_cosmos`)

```
{ phase, tier, turn, turn_years, year,
  kardashev,                                   same shape as the frame's
  planet?:   { detail, population, grid_share_milli, clean_milli, carbon_ppm, warming_milli_c,
               flooded_tiles, mirrors, links: [{ a, b, kind }] }          a, b are settlement ids
  system?:   { detail, swarm_share_milli, swarm_collectors,
               sites: [{ body, colony|null, population, status }],
               launches: [{ id, from, to, launched_turn, arrive_turn, status, hero|null }] }   from, to are body ids
  galaxy?:   { detail, home_star, stars_total, stars_reached, ships_in_flight, messages_in_flight,
               owners: [{ owner, colony, name, hue }] }      owner 1-255 is the TCCF owner byte; hue 0-359
  universe?: { detail, galaxies_total, galaxies_reached, galaxies_reachable, captured_milli, horizon_milli,
               k_curve: [{ year, milli }],                   at most 256 points, log-time spaced
               marks: [{ tier, turn, year }] },               first time each type was reached
  colonies:  [{ id, name, home: { kind, id }, parent|null, population, millidex,
               alleles: [[u16; 4]; 16],                      per mille per locus, loci in Locus order
               known: [string],                              Earth tech and SpaceTech names
               culture: [{ name, weight_milli }], loyalty_milli, founder|null, founded_turn }],
  heroes:    [{ id, name, colony|null, tier, turn, year, deed, locus, allele, ancestor: { id, name }|null }],
  events:    [{ id, turn, year, kind, tier, text, colony|null, hero|null, body|null, star|null }] }
```

- A section is present once its tier has been reached (`planet` from Type I). The active tier's section is `full`;
  lower ones are `summary`. Before Type I the view has no sections.
- `phase` and `year` are additions to the 5.8 sketch: the client needs to know when Earth froze and where to put a
  point on the log-time axis.
- `events` holds events since the previous `tc_cosmos` call or the last 64, with ids unique and increasing across the
  run (the client keeps the highest id seen). In the Earth phase the client ignores them (they also come in frames).
- `population` may exceed 2^53 in JSON; the client only displays it.
- Fixtures: `cosmos-tier0.json` to `cosmos-tier5.json`.

## BodyTable (`tc_cosmos_static("bodies")`)

```
{ version: 1, bodies: [{ id, name, kind, parent|null, orbit_micro_au, period_hours, phase_milli, radius_km, gravity_milli }] }
```

`orbit_micro_au` is the distance to the parent (micro-AU). Angle at turn t: `2 pi x frac(phase_milli/1000 + t x
turn_years x 8766 / period_hours)`. The Sun has `parent: null`. Fixture: `bodies.json` (Sun, Earth, Moon, Mars, the
Belt, Jupiter, Europa, Ganymede, Callisto, Sun swarm).

## Star table (`tc_cosmos_static("stars")`), binary

No header. `count = byte length / 8`. One 8-byte record per star node, in star index order:

| Offset | Type | Field |
|---|---|---|
| 0 | i16 | x, galaxy units (1 unit = 4 light years), centre 0,0 |
| 2 | i16 | y |
| 4 | u8 | class: 0 O, 1 B, 2 A, 3 F, 4 G, 5 K, 6 M, 7 remnant |
| 5 | u8 | static flags: 1 home (Sol), 2 habitable, 4 core, 8 arm |
| 6 | u16 | sector: high byte spiral arm 0-3 (255 for the core bar), low byte segment |

Fixture: `stars.bin` (2,048 stars, Sol is index 0).

## TCCF frame (`tc_cosmos_frame`), binary

| Offset | Type | Field |
|---|---|---|
| 0 | 4 bytes | magic `TCCF` |
| 4 | u16 | version, 1 |
| 6 | u64 | turn |
| 14 | u32 | count (stars; equals the star table count) |
| 18 | 4 x count | per star: owner u8 (0 none), development u8 (0-255), flags u8, last-heard bucket u8 |
| 18 + 4 x count | u32 | tail length in bytes |
| + 4 | tail length | UTF-8 JSON tail |

Per-star flags: 1 colony, 2 front (contested), 4 signal source, 8 ship inbound, 16 capital.

Last-heard bucket, from the home capital's point of view: 255 never; 0 this turn; b >= 1 means the newest news is
2^(b-1) to 2^b - 1 turns old.

JSON tail:

```
{ signals: [{ star, born_turn, speed_milli_c }],              ring radius ly = (turn - born_turn) x turn_years x speed_milli_c / 1000
  pulses:  [{ from, to, sent_turn, arrive_turn, kind }],       messages in flight, star indices
  events:  [CosmosEvent] }
```

Fixture: `galaxy-frame.bin` (turn 420, 270 stars owned by 3 fronts).

## UniverseSummary (`tc_universe_summary`, `tc_run_eons`)

```
{ seed, parent?: { seed, slot, tick },
  peak_milli,
  tier_turns: [{ tier, turn, year }],          one per reached type, tier 0 included
  climber, route: Route|null,
  top_alleles: [{ locus, allele, freq_milli }],
  heroes: [{ name, deed, tier, year }],        at most 5
  ending,
  years,                                       sim years the run lasted
  k_curve: [milli] }                           at most 32 samples, evenly spaced in run order
```

`tier_turns` carries objects rather than bare turns so Earth-phase types (no Eons turn yet) still have a year. `years`
and `k_curve` are additions for the multiverse cards (sparkline). Type V rating, a game rule:
`K = 4 + log(1 + linked) / log(17)`, `linked` = universes of the session that reached Type IV, capped at 16.
Fixtures: `universe-summary.json`, `eons-tournament.json` (12 summaries).

## Worker messages (web only)

Main to sim worker: `cosmos`, `cosmosStatic {kind}`, `enterEons`, `eonsSpeed {turnsPerSecond: 1|5|20|100}`,
`universeSummary`. Sim worker to main: `cosmos`, `cosmosFrame`, `cosmosBodies`, `cosmosStars`, `eonsEntered`,
`universeSummary`, each with a `preview` flag where data can come from fixtures. Lab worker: `eonsTournament
{runId, config, seeds, years, turns}` answered by `eonsResult`, `eonsDone`, `eonsError`.

When the wasm has no `tc_cosmos`, the sim worker loads `web/src/cosmos/preview/` (fixtures plus a small stand-in)
and the HUD shows "Preview data". Delete that folder and the fallback branch in `cosmos/source.ts` once the core lands.
Nothing is stored; summaries live in session memory only.

## Core notes (wave 5 core build, 2026-12-19)

Clarifications from building the core against this contract. Shapes, names, layouts and enum spellings are unchanged.

- **Sections follow the active stage, not only the tier reached.** `system` is present from the first Eons turn (the
  orrery is the Type I to II stage), `galaxy` once Interstellar Sail is known after Type II, and `universe` once the
  Galactic Relay is known after Type III. `turn_years` follows the same stage, so it can read 1,000 while `tier` is
  still 2 (and 10,000,000 while it is 3). The active stage's section is `full`, the others `summary`.
- **`tc_cosmos_frame`** returns `TCCF` from the star stage (Interstellar Sail known after Type II), which can be a
  little before Type III. It is empty before that.
- **`heroes` in `tc_cosmos`** carries the newest 64 heroes (the core keeps up to 512); events and launches refer to hero
  ids that may have scrolled out.
- **`tier_turns[].turn` and `marks[].turn`** count Eons turns since `EnterEons` (0 for Earth-phase types); the turn
  length changes between stages, so use `year` for spacing.
- **`galaxies_total` is 256** and `galaxies_reached` and `galaxies_reachable` include the home galaxy.
- **`linked`** for the Type V rating is computed in the wasm module: the main world and the fork slots that reached
  Type IV, at least 1. Forks made with `tc_fork` carry `parent: { seed, slot, tick }` in their summary.
- **Trace.** Every `tc_trace_query` record now has `scope` (`Citizen`, `Settlement`, `Colony`, `Civilization`) and the
  query accepts an optional `scope` filter. Colony records use the colony id as `citizen`, the Eons turn as `tick`, and
  the choices `Grow`, `Build`, `Launch`, `Trade`, `Research`, `Secede`, `Raid`.
- **`settlements[i].energy`** is left out (not null) for a settlement with no ledger yet.
- **`sim_version`** in frames is now 4.
