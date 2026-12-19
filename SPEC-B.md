# Tiny Civilization — Addendum B (wave 2, 2026-12-19, D-1711)

Read SPEC.md first (base contract plus Addendum A). This file extends and partly replaces it. Where they
disagree, this file wins.

## B0. Framing changes

- The civilization never gets real internet access. Addendum A's `Internet` tech stays as a tech, but the
  god tier is now **The Net**: contact with the AI agents present in the app, a sealed in-memory layer.
- Reaching The Net is **Escape**, measured by the Escape Ladder (B2). Discovering `Internet` alone is not escape.
- Two modes, chosen at world creation: `Config.mode = "Freedom" | "Directive"`.
  - Freedom: no player directives, no agent `Propose`, no influence commands except Warden (B9); pure emergence
    and evolution. `GrantTech` also passes the core's Freedom gate, but it is a lab and test command that the
    server refuses.
  - Directive: player directives and influence on; optional `Config.scenario` (B10) sets start state and win/fail.

`Config` gains: `mode`, `scenario: Option<ScenarioKind>`, `firewall: u8` (0-100, default 0).

## B1. Self-evolution (selection for capability, not drift)

- Citizen genome: `{ traits: [sociability, ambition, curiosity, aggression, generosity], weights: PolicyWeights }`
  with `PolicyWeights { research_vs_food, share_vs_hoard, teach_vs_work, explore_vs_stay, build_vs_gather }`
  (each 0..1). A child gets per-gene the average of its parents plus seeded mutation (sigma 0.05, clamped).
- Settlement policy genome: settlements hold a `PolicyWeights` vector that biases the leader's occupation
  assignment. A daughter settlement (founded by migrants) copies its parent's vector with mutation. Migrants
  move toward settlements with higher food per head and survival rate and adopt that settlement's vector.
  A dead settlement takes its vector with it. Selection acts on outcomes.
- Pairing score adds the partner's top skill value.
- Master and apprentice (before Writing): a skill above 50 rises only through `Teach` from someone with a
  higher value. A master who dies without an apprentice (someone they taught >= 10 times) lowers the
  settlement's `skill_ceiling` for that skill by 10.
- Tech decay: each tech needs `N` living practitioners (linked skill >= 40; N = 2 for tier 1, 3 for tier 2+)
  across the world; below N for one sim year it is lost (`TechLost` event) unless a settlement library holds
  it (library holds a tech once Writing is known and a scholar spent 10 days recording it).
- Writing library: dead citizens' memories become records; children in that settlement start with skills
  `+ min(records/5, 20)`.

## B2. Escape Ladder

`World.escape_rung: u8` 0-6, shown in Frame `stats.escape_rung`, `stats.escape_tick: Option<u64>`.
Rungs (each must hold its upkeep; missing upkeep for 10 days drops one rung, `RungLost` event):
1. Literacy: Writing known and any library with >= 50 records.
2. Surplus: world food per head >= 2x daily need for 4 consecutive seasons and >= 15% of adults are Scholars.
3. Power: Electricity known and a `Generator` building burning 5 wood/day.
4. Relay: Radio known and a chain of `Tower` buildings (<= 12 tiles apart) linking >= 2 settlements that are at peace.
5. Compute: Computing known and a `Machine` building staffed by 3 citizens each with research, building and
   teaching all >= 70.
6. Uplink (Escape): Internet known and the Handshake: 30 consecutive days with rungs 3-5 kept up and >= 10 Net
   questions answered and applied. The tick it completes is `escape_tick`; `Escape` event; the world keeps running.
Events: `RungReached`, `RungLost`, `Escape`. Tuning target: about 1 seed in 6 escapes unaided within 40 sim years
at default config. Buildings `Generator`, `Tower`, `Machine` added to building kinds.

## B3. Awareness

`Settlement.awareness: u8` 0-100. Rises when citizens witness god acts (DropFood, Meteor, Bless within radius 12),
hear an agent `Say`, or see a directive fulfilled; decays 1 per season without a library. Research priority toward
Radio, Computing and Internet scales with awareness. Frame settlement summary gains `awareness`.

## B4. The Net (sealed)

- `World.net_questions` bounded 50: `{ id, settlement, topic: NetTopic, tick, answered_by: Option<agent_id> }`.
  `NetTopic` enum: `Food, Shelter, Health, Energy, Knowledge, Peace, Purpose`. Questions appear only once a
  settlement has rung >= 4 contact (Radio) and Internet is known; one per settlement per day.
- `AgentAction::Answer { question, text }`: text is display only (140 chars, control chars stripped), never parsed
  into anything. The boost is a fixed amount per topic. With no agents, a rule oracle answers after 3 days with half boost.
- Applied answers count toward the Handshake.

## B5. Agent charter (agents enrich, never dominate)

An agent citizen: plays one citizen on the 200-point budget; can Teach, Propose, Trade/Give, Answer, Say.
Limits enforced in civ-core: Leader at most one term in three; Give at most 10 items a day; Teach cannot raise a
target above the teacher's skill minus 10; at most 2 Answers a day; agents count for at most 25% of a settlement's
votes and of the Machine's staff; agents supply at most half of the Handshake's answers. Exile vote (B7) applies.
Give and Answer quotas are charged when the action executes, not when it is queued, so an action replaced before
it runs costs nothing; a refused call that breaks the charter adds grievance at most once per sim day.
Lineage: when an agent's citizen dies, the agent may `Reincarnate` (new AgentAction) as a newborn of a living
relative (child, sibling's child), keeping half its reputation; else it must re-join.

## B6. Pressure and scarcity

- Scaling shocks: every 3-6 sim years (seeded) a shock: `Plague`, `CropFailure`, `HardWinter`; severity
  proportional to population density; Medicine, Pottery, stores and food-tile variety reduce it. Event `Shock`.
- Soil and forest exhaustion: each tile has `max_yield`; continuous harvest lowers it 1 per 10 harvests; fallow
  recovers 1 per season. Forces rotation or migration.
- Contact epidemics: during Plague, disease spreads along Talk and Trade contacts; leader rule `Quarantine` added.

## B7. Society

- Prophets and factions: when a directive is issued, citizens with high (ambition + sociability) and the
  directive-fitting trait may become Prophets (zealous followers, convert others); high-aggression low-generosity
  citizens may form a Contrarian faction. A settlement whose factions are split > 40/60 for a season may schism:
  the minority founds a new settlement. Events `ProphetRose`, `Schism`. Frame settlement summary gains `factions`.
- Culture drift: settlement `culture { name_style seed, festival_season, taboo (one resource), motto }` drifts by
  mutation each generation and spreads via trade and migration (blend). Festivals give morale and pairing boosts.
- Conflict and truces: when two settlements compete for tiles in scarcity and leaders are aggressive, `Raid`
  events (steal stores, rare deaths); `Truce` after a leader with high generosity takes over or a Peace directive.
  Settlements have `relations: BTreeMap<id, i8>`.
- Exile vote: a citizen (agent or not) whose actions caused harm (theft, raid deaths, broken charter) builds
  `grievance`; above threshold the settlement votes; exiled citizens must leave and cannot rejoin for 2 years.
  Event `Exiled`.

## B8. Chronicle and era moments

- civ-core keeps `chronicle: Vec<ChronicleEntry { tick, era, title, text }>` (bounded 300): one entry per era
  reached, rung reached/lost, settlement founded/fallen, schism, escape, plus a yearly summary line built from
  stats. `World::chronicle()` and WASM `tc_chronicle()` return it as JSON. Client offers "Download chronicle"
  (generated in the browser, Markdown); server exposes `GET /api/chronicle`. Nothing written to disk by the server.
- Era moments: `EraReached` events carry a `summary` of the previous era (population peak, techs, deaths,
  settlements); the client pans the camera and shows a card.

## B9. Warden (Freedom mode contest)

`Config.firewall` and `Command::SetFirewall { value }` (allowed in both modes). Each rung's upkeep cost
(wood, scholars, days) is multiplied by `1 + firewall/100`. The player tightens or loosens the box.

## B10. Directive-mode scenarios

`ScenarioKind`: `FamineRelief, ClimateShock, Pandemic, LiteracyDrive, EnergyTransition, PeaceAndTrade`.
Each sets start conditions and a win/fail check run daily; `scenario_status: Active | Won | Lost` in Frame stats;
events `ScenarioWon`, `ScenarioLost`.
- FamineRelief: start with Drought + Blight. Win: no starvation deaths for 2 consecutive seasons by year 3.
  Fail: population below 50% of start.
- ClimateShock: winters lengthen each year. Win: population >= start and everyone housed at year 6. Fail: a
  settlement spends two winters with no houses.
- Pandemic: Plague in year 1. Win: Medicine discovered and deaths under 20% by year 5. Fail: deaths reach 40%.
- LiteracyDrive. Win: Writing and 60% of adults with any skill >= 50 by year 8. Fail: deadline passes.
- EnergyTransition: wood regrowth halved. Win: Electricity with forest cover >= 70% of start by year 15.
  Fail: cover below 40%.
- PeaceAndTrade: two rival settlements at start. Win: 5 years without conflict deaths and >= 8 trades.
  Fail: either settlement destroyed.

## B11. Lab tools (client, all in memory)

- Seed tournament: run K seeds (default 50, max 200) headless in a second worker (`World::new` + `step_n`, no
  frames) for Y sim years; table and chart of highest rung, escape tick, final population per seed; click a seed to
  load it. WASM ABI gains `tc_run_headless(config_ptr, config_len, years) -> *const u8` returning
  `{ seed, max_rung, escape_tick, population, era }` JSON, without touching the main world.
- Fork and compare: WASM ABI gains `tc_fork() -> u32` (clone current world into slot 1-3) and
  `tc_slot_step(slot, n)`, `tc_slot_frame(slot)`, `tc_slot_command(slot, ptr, len)`, `tc_slot_drop(slot)`.
  Client shows two minimaps and a stats diff after applying a different directive to each fork.

## B12. Sealed-box proof (hard safety)

- civ-core and civ-wasm have no I/O, no net and no fs crates. A test reads `web/public/civ.wasm` (if present) and
  asserts its import section is empty. A script `scripts/check-sealed.sh` runs `cargo tree -p civ-core -p civ-wasm`
  and fails on any of: reqwest, hyper, ureq, tokio, std::net users, curl, isahc, surf, attohttpc.
- civ-server has no HTTP client crate and opens no outbound connections; check-sealed.sh also fails if civ-server's
  tree has reqwest, ureq, hyper-util client features, isahc, surf, curl or attohttpc.
- Agent text is never parsed into a Command or AgentAction.
- Client shows a "Box sealed" badge with the checks it can see (wasm has zero imports, checked at load).

## B13. New JSON additions (summary)

Frame.stats: `era, escape_rung, escape_tick, scenario_status, mode, firewall`.
Frame.settlements[]: `awareness, factions: {prophets, contrarians}, culture: {motto, festival_season, taboo},
relations: [{id, value}]`.
Frame: `shock: Option<{kind, severity, until_tick}>`, `net_questions: [{id, settlement, topic, answered}]`.
CitizenDetail: `genome`, `faction: Option<"Prophet"|"Contrarian">`, `grievance`, `exiled_until`, `lineage: [ids]`.
Event kinds add: `RungReached, RungLost, Escape, TechLost, Shock, ProphetRose, Schism, Raid, Truce, Exiled,
Festival, ScenarioWon, ScenarioLost, Reincarnated`.
Commands add: `SetFirewall {value}`, `GrantTech {tech}` (test and lab only), `Directive` (Directive mode only).
AgentActions add: `Reincarnate`.
