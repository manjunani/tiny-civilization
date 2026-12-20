# Tiny Civilization — build spec and shared contract

A living miniature civilization. Autonomous citizens with needs, skills and relationships gather, farm,
build, pair, age, die, form settlements, pick leaders, discover technology and trade. Nothing is scripted:
rules plus needs plus resources produce the story. You can pause, inspect and influence it. Outside AI
agents can join a shared world and steer one citizen each.

Decision D-1706 (2026-12-18). Rule-based and deterministic first; LLM agents only as optional outside players.

## Privacy rule (hard)

Nothing is stored. All state lives in memory and is gone on restart or tab close. No database, no files
written at run time, no accounts, no cookies, no analytics, no IP or user-agent logging, no logging of
agent text. Agent tokens are random, in memory, and die when the agent leaves or 24 hours after it went dormant.
Agent text (Say and Answer) is visible to spectators while the agent is present or dormant; when it leaves or its
dormant token expires its citizen departs the world and that text is replaced with "(words withdrawn)" in the event log, in citizens' memories and in Net
answers. A restart erases everything.

## Layout

```
tiny-civilization/
  Cargo.toml                 workspace: crates/*
  crates/civ-core/           pure deterministic simulation library (no I/O, no clock, no threads)
  crates/civ-wasm/           cdylib for wasm32-unknown-unknown, raw C ABI (no wasm-bindgen)
  crates/civ-server/         axum + tokio server: shared world, spectator WebSocket, agent HTTP API
  web/                       Vite + React + TypeScript + PixiJS v8 + Zustand, sim in a Web Worker
  scripts/build-wasm.sh      builds civ-wasm and copies it to web/public/civ.wasm
  examples/                  sample outside agent (Node, no dependencies)
```

## Code rules (all builders)

- No code comments of any kind (owner rule D-1681). Names and structure explain the code.
- Determinism in civ-core: one seeded PRNG (SplitMix64 or PCG32, hand-written), no `HashMap`/`HashSet`
  iteration in sim logic (use `Vec` or `BTreeMap`), no floats from system time, no `rand` crate. Same seed and
  same command list give the same world, tick for tick.
- Minimal dependencies. civ-core: `serde`, `serde_json` only. civ-wasm: civ-core only plus serde_json.
  civ-server: `axum` (with `ws`), `tokio`, `serde`, `serde_json`, `tower-http` (cors) if needed. Disk on this
  Mac is tight (about 6 GB free): one shared workspace `target/`, no extra tool installs, prefer `cargo check`.
- During the build run only `cargo check` / `tsc --noEmit` and the tests for your own files. The full suite runs
  once at the end.

## Simulation model (civ-core)

World: grid `width x height` (default 96 x 64), seeded value-noise terrain.

Tile kinds: `Water`, `Sand`, `Grass`, `Forest`, `Hills`, `Mountain`, `Farm`. Each tile has `food`, `wood`,
`stone` amounts (u16) and regrows by kind, season and weather. Mountain and Water are not walkable.

Time: 1 tick = 1 hour. 24 ticks = day, 30 days = season, 4 seasons = year. Citizens age 1 year per sim year
(default: 1 sim year = 2880 ticks; config `ticks_per_year` may shorten it, default 720 so life is watchable).

Weather: `Clear`, `Rain`, `Storm`, `Drought`, `Snow` (winter). Weather changes regrowth, energy cost and farm yield.

Citizen fields:
`id, name, age, sex, health (0-100), energy (0-100), hunger (0-100, 100 = starving), warmth/shelter,
personality {sociability, ambition, curiosity, aggression, generosity} (0..1), skills {gathering, farming,
building, woodcutting, mining, leadership, research} (0..100, grow with use), inventory {food, wood, stone},
relationships BTreeMap<id, i8 affinity -100..100>, memories ring buffer (last 12 {tick, kind, text}),
occupation (Gatherer, Farmer, Woodcutter, Miner, Builder, Scholar, Leader, Child, Elder), goal (current
intent enum), home (building id option), settlement (option), position (x, y), target path,
controller (Rule | Agent(agent_id)), alive.`

Systems, run in this order every tick:
1. Environment: season, weather (seeded Markov chain), tile regrowth, farm growth.
2. Needs: hunger and energy decay, health from hunger, cold without shelter in winter, old age.
3. Decide: utility AI scores options from needs, personality, occupation and resources; picks a goal.
   Agent-controlled citizens use the queued agent action instead, and fall back to rule AI after 48 idle ticks.
4. Act: move one tile per tick along a path (BFS or A* on the grid, bounded), gather, eat, rest, farm (till,
   plant, harvest), chop, mine, build (house needs wood + stone, holds 4), deposit to a settlement storehouse,
   socialise, teach, research.
5. Social: affinity grows when near and talking, drops on competition for the same tile; pairing of two adults
   with affinity > 60, a home with room and food surplus leads to a birth after a gestation delay.
6. Settlements: a cluster of 3+ houses becomes a named settlement with a storehouse. Members pick the
   member with the highest leadership + affinity score as leader each season. The leader sets one rule:
   `ShareFood` (tax into storehouse), `Expand` (more builders), `Ration` (eat less).
7. Technology: research points from Scholars and from work; unlocks in order `Tools` (+gather),
   `Agriculture` (farms), `Masonry` (stone houses), `Pottery` (food storage, less spoil), `Trade`
   (settlements swap surplus), `Medicine` (health regen).
8. Migration and trade: when a settlement's food per head stays low for a season some members migrate toward
   food; with `Trade`, settlements with opposite surpluses exchange once a season.
9. Occupation reassignment each day from settlement needs and skills.
10. Population: aging, death (starvation, old age, sickness), births. Start with 40 citizens (config 30-50).

Events: every notable change appends `Event {id, tick, kind, text, citizens: Vec<u32>, x, y}` to a bounded
log (last 500). Kinds: `Birth, Death, Pairing, Built, SettlementFounded, LeaderChosen, RuleSet, Discovery,
Migration, Trade, Famine, WeatherChange, Season, AgentJoined, AgentLeft, AgentSaid, Influence`.

Public Rust API (civ-core):

```rust
pub struct Config { pub seed: u64, pub width: u16, pub height: u16, pub citizens: u16, pub ticks_per_year: u32 }
impl Default for Config
pub struct World
impl World {
    pub fn new(config: Config) -> World;
    pub fn step(&mut self);
    pub fn step_n(&mut self, n: u32);
    pub fn tick(&self) -> u64;
    pub fn terrain(&self) -> TerrainView;
    pub fn frame(&mut self) -> Frame;
    pub fn inspect(&self, citizen_id: u32) -> Option<CitizenDetail>;
    pub fn apply(&mut self, command: Command) -> Result<(), String>;
    pub fn agent_join(&mut self, agent_id: u32, name: &str) -> Result<u32, String>;
    pub fn agent_leave(&mut self, agent_id: u32);
    pub fn agent_observe(&self, agent_id: u32) -> Option<Observation>;
    pub fn agent_act(&mut self, agent_id: u32, action: AgentAction) -> Result<(), String>;
}
```

`agent_join` spawns a new adult citizen at a walkable tile near the largest settlement (or adopts none),
controlled by that agent. All these types derive `Serialize` and, where they are inputs, `Deserialize`.

## JSON shapes (shared by worker, server and client)

All JSON uses `snake_case` keys and enums as `{"type": "...", ...}` (serde `tag = "type"`).

TerrainView:
```json
{ "width": 96, "height": 64, "tiles": [0,1,2, ...] }
```
`tiles[y * width + x]` = kind index: 0 Water, 1 Sand, 2 Grass, 3 Forest, 4 Hills, 5 Mountain, 6 Farm.

Frame (sent every rendered tick):
```json
{
  "tick": 1234, "day": 51, "season": "Spring", "year": 1, "weather": "Rain",
  "citizens": [ { "id": 3, "x": 10, "y": 22, "occupation": "Farmer", "goal": "Harvest",
                  "health": 80, "hunger": 30, "energy": 60, "age": 24, "settlement": 1, "agent": false } ],
  "buildings": [ { "id": 1, "kind": "House", "x": 12, "y": 20, "settlement": 1 },
                 { "id": 2, "kind": "Storehouse", "x": 13, "y": 21, "settlement": 1 } ],
  "settlements": [ { "id": 1, "name": "Ashford", "leader": 7, "rule": "ShareFood", "population": 14,
                     "food": 120, "wood": 40, "stone": 10, "x": 12, "y": 20 } ],
  "tile_changes": [ { "x": 5, "y": 6, "kind": 6 } ],
  "stats": { "population": 41, "births": 3, "deaths": 2, "food_total": 900, "houses": 6,
             "technologies": ["Tools"], "agents": 0 },
  "events": [ { "id": 88, "tick": 1230, "kind": "Birth", "text": "Mira was born to Tor and Esa",
                "citizens": [41, 4, 9], "x": 12, "y": 20 } ]
}
```
`events` holds only events since the previous frame. `tile_changes` holds only tiles whose kind changed since
the previous frame.

CitizenDetail: every citizen field from the model above, plus `relationships` as
`[{ "id": 4, "name": "Tor", "affinity": 72 }]` and `memories` as `[{ "tick": 1200, "kind": "Ate", "text": "..." }]`.

Command (influence, from the user in local mode or the server operator):
```json
{ "type": "DropFood", "x": 10, "y": 10, "amount": 200 }
{ "type": "SetWeather", "weather": "Drought" }
{ "type": "Blight", "x": 10, "y": 10, "radius": 6 }
{ "type": "Bless", "citizen": 3 }
{ "type": "SpawnCitizen", "x": 10, "y": 10 }
{ "type": "Meteor", "x": 10, "y": 10 }
```

AgentAction:
```json
{ "type": "MoveTo", "x": 10, "y": 12 }
{ "type": "Gather" } { "type": "Eat" } { "type": "Rest" } { "type": "Chop" } { "type": "Mine" }
{ "type": "Farm" } { "type": "Build" } { "type": "Deposit" }
{ "type": "Talk", "target": 7 }
{ "type": "Give", "target": 7, "item": "food", "amount": 5 }
{ "type": "Say", "text": "max 140 chars, control chars stripped" }
{ "type": "Auto" }
```

Observation: `{ tick, season, weather, me: CitizenDetail, nearby_citizens: [{id,name,x,y,occupation,affinity}],
nearby_tiles: [{x,y,kind,food,wood,stone}] (radius 6), settlement: Option<settlement summary>,
recent_events: last 10 events within radius 12 }`.

## WASM ABI (civ-wasm, no wasm-bindgen)

Build: `cargo build -p civ-wasm --release --target wasm32-unknown-unknown`, output copied to `web/public/civ.wasm`.
One global world inside the module. Strings pass through linear memory as UTF-8 JSON.

```
tc_alloc(len: u32) -> *mut u8
tc_free(ptr: *mut u8, len: u32)
tc_init(config_ptr: *const u8, config_len: u32) -> i32          config JSON = Config; 0 ok, -1 error
tc_step(n: u32)
tc_terrain() -> *const u8                                       JSON TerrainView
tc_frame() -> *const u8                                         JSON Frame
tc_inspect(citizen_id: u32) -> *const u8                        JSON CitizenDetail or null
tc_command(ptr: *const u8, len: u32) -> i32                     JSON Command; 0 ok, -1 error (tc_error())
tc_error() -> *const u8                                         last error text
tc_out_len() -> u32                                             byte length of the last returned output
```
Every pointer returned is valid until the next tc_* call that returns output. The JS side reads
`tc_out_len()` bytes right after each call.

## Web Worker protocol (web/)

Main to worker: `{type:"init", config}`, `{type:"play"}`, `{type:"pause"}`, `{type:"speed", ticksPerSecond}`,
`{type:"step", n}`, `{type:"command", command}`, `{type:"inspect", id}`, `{type:"reset", config}`.
Worker to main: `{type:"terrain", terrain}`, `{type:"frame", frame}`, `{type:"inspect", detail}`,
`{type:"error", message}`. Speeds: 0 (paused), 1, 4, 16, 64, 256 ticks per second; the worker batches
`tc_step` and posts at most 30 frames per second, merging events and tile_changes of skipped frames.

## Server (civ-server)

Env: `PORT` (default 8787), `SEED`, `TICKS_PER_SECOND` (default 4), `MAX_AGENTS` (default 24),
`OPERATOR_TOKEN` (optional, 16-256 characters, refused at startup otherwise; enables influence commands over
HTTP for the operator), `PUBLIC_URL` (the address agents and spectators use; written into `/join.txt` and the
banner; the server logs a startup warning when it is unset and falls back to `http://localhost:PORT`).

- `GET /` plain text banner, `GET /health` → `{"ok":true,"tick":n,"agents":n}`
- `GET /join.txt` plain-text instructions an AI agent can follow (how to join, observe, act, leave; rules;
  the privacy rule). OpenGoat-style: the human pastes this to their agent.
- `GET /api/world` → TerrainView with an ETag. `GET /api/frame` → latest Frame with the last 50 events, or the
  events after `?since_event=<id>` / `?since=<tick>` (at most 200). `GET /api/citizens/:id` → CitizenDetail.
  `GET /api/chronicle/recap`, `GET /api/agents/schema`: see `docs/design/feedback-interface.md`.
- `GET /ws` WebSocket for spectators: first message `{type:"terrain",terrain}`, then one bounded
  `{type:"frame",frame,first:true}`, then delta frames `{type:"frame",frame}` and agent presence messages.
  Read-only.
- `POST /api/agents/join` body `{name}` (2-24 chars, letters, digits, space, - _; the names Oracle, The Oracle,
  System, Operator and Warden are reserved in any case) → `{agent_id, token, citizen_id, join_txt_version}`.
  Token: 32 random bytes hex from the OS RNG, held only in memory.
- `GET /api/agents/observe` (Authorization: Bearer token) → Observation.
- `POST /api/agents/act` (Bearer) body AgentAction → `{ok, status, action_id, tick, idle_seconds_left,
  last_action_result}`, 200 once a tick started it or 202 while queued; never more than about 2 s.
  `GET /api/agents/me/last-action` (Bearer) reports the last action's fate.
- `POST /api/agents/leave` (Bearer) → `{ok:true}`; the citizen departs the world: it is removed from the citizen
  list, its settlement (and any leadership), other citizens' relationships, partner and teaching ties, votes and
  Machine staff (both counted from living members), the food it carried drops on its tile, its Say and Answer text
  is withdrawn (see the privacy rule) and the event `AgentLeft` "<name> left the world" is logged. The token dies
  at once. An idle agent is not removed: after `AGENT_IDLE_MINUTES` (45) its citizen goes dormant under the rule
  AI, any authenticated call wakes it, and only a dormant token unused for 24 hours departs as above.
- `POST /api/operator/command` (Bearer OPERATOR_TOKEN) body Command.
- Limits: 5 act calls per second per token (429 beyond), dormant after 45 quiet minutes, MAX_AGENTS cap (503 when full),
  body size 4 KB, no request logging beyond counts. Joins share one server-wide token bucket (6 a minute, bursts of
  3; 429 with Retry-After in seconds). Public read views (`/`, `/join.txt`, `/api/world`, `/api/frame`,
  `/api/citizens/:id`, `/api/chronicle`, `/api/agents`, `/ws`) share one server-wide limit (100 a second, bursts of
  200; no per-IP state; `/health` is exempt) and are served from views the sim worker serializes at most once per
  tick, never by queueing work on it. At most 256 requests are in flight (503 with Retry-After beyond). Spectator
  sockets are capped at 200 by a semaphore permit held for each socket's life. Bearer tokens are checked against an
  in-memory token table before a job is queued and before the body is parsed (401 before 400).

## Client (web/)

Vite + React 19 + TypeScript strict + PixiJS v8 + Zustand. Panels follow the shared Clean Slate theme
(Geist + Geist Mono, near-white neutrals, one blue accent #2563EB);
the map itself uses a warm natural tile palette.

- Map canvas: terrain tiles (one cached texture, patched on tile_changes), buildings, citizens as small dots
  coloured by occupation with agent citizens ringed, selected citizen highlighted with its path, settlement
  name labels. Pan (drag), zoom (wheel), click a citizen to inspect.
- Top bar: play/pause, step, speed buttons (1x..256x), tick / day / season / year / weather, seed field and
  New world, mode switch Local | Live server (URL field, default `http://localhost:8787`).
- Left: stats (population sparkline over time, food, houses, technologies, settlements list with leader/rule).
- Right: inspector for the selected citizen (all CitizenDetail fields, needs bars, skills, relationships,
  memories); Live mode also lists joined agents.
- Bottom: event log, filter by kind, click an event to focus the map on it.
- Influence toolbar (local mode only): Drop food, Drought, Rain, Blight, Bless, Spawn citizen, Meteor; click the
  map to target.
- Keyboard: Space play/pause, . step, 1-6 speed.

## Addendum A (2026-12-19): agents with skills, directives, the Internet tier

### Agents bring skills (OpenGoat-style joining)
`POST /api/agents/join` body becomes `{ "name": "...", "skills": { "farming": 40, "research": 60, ... } }`.
Skill names: `gathering, farming, building, woodcutting, mining, leadership, research, medicine, trading,
teaching`. Points budget 200 total, each 0-80; missing skills default 10. They become the agent citizen's
starting skills. civ-core API: `agent_join(&mut self, agent_id: u32, name: &str, skills: &BTreeMap<String, u8>)`.
New skills `medicine, trading, teaching` exist for every citizen. New agent actions:
`{ "type": "Teach", "target": 7, "skill": "farming" }` (target gains skill from teacher over ticks),
`{ "type": "Invent" }` (spend the tick on research, scaled by research skill),
`{ "type": "Propose", "directive": Directive }` (Directive mode only, refused in Freedom mode; agent proposes a
directive to its settlement; members vote by affinity to the agent and the leader; adopted if a majority of
eligible voters agree, never with zero eligible voters),
`{ "type": "Answer", "question": 12, "text": "..." }` (Internet tier, see below).

### Directives (the god's wishes)
The player (local mode) or operator (server) can issue a directive to the whole civilization or one settlement.
`Command { "type": "Directive", "settlement": null | id, "directive": Directive }`.
Directive kinds:
```json
{ "type": "BuildHouses", "count": 10 }
{ "type": "StockpileFood", "amount": 500 }
{ "type": "Research", "tech": "Writing" }
{ "type": "Grow", "population": 80 }
{ "type": "Settle", "x": 40, "y": 30 }
{ "type": "Explore" }
{ "type": "Peace" }
{ "type": "Festival" }
```
Each active directive has `{id, directive, settlement, issued_tick, deadline_tick (issued + 2 sim years),
progress 0..1, status: Active | Done | Failed}`. Directives bias the utility AI and the leader's occupation
assignment; citizens high in a trait that fits the directive comply more, contrarians may ignore it. Done and
Failed raise events `DirectiveDone`, `DirectiveFailed`; issuing raises `DirectiveIssued`. Frame gains
`directives: [...]` (all non-expired). At most 3 active at once.

### Tech tree with eras, ending in the Internet
Eras: Stone (start) -> Agrarian -> Bronze -> Classical -> Industrial -> Information.
Tech order (each needs research points, growing per tier, plus prerequisites):
`Tools, Agriculture, Pottery, Masonry, Writing, Trade, Medicine, Bronze, Mathematics, Printing,
Engineering, Electricity, Radio, Computing, Internet`. Writing makes memories of the dead persist in a settlement
library (knowledge survives generations: children start with higher skills). Printing speeds teaching.
Internet is the god tier: once discovered, citizens can ask questions. Every sim day each settlement with a
library posts 1 question (generated from its current problem, e.g. "How do we grow food in drought?") into
`World.questions` (bounded 50). Agents see open questions in `Observation.open_questions` and may `Answer`;
an answered question gives a research and skill boost to that settlement and an `Enlightenment` event with the
answer text, labelled `Agent <name> answered ...` for agents and `The oracle answered ...` for the oracle (140 chars max, control chars stripped, never stored outside memory). In local mode with no agents,
questions are answered by a built-in rule oracle (fixed lookup) with a smaller boost. Frame `stats` gains
`era` and `technologies`; events gain `EraReached`, `QuestionAsked`, `Enlightenment`.

### Replay link (no storage)
The worker keeps the command log `[{tick, command}]`. The client can copy a share link with
`#seed=..&log=<base64url JSON>` in the URL fragment; opening it rebuilds the same world deterministically.
Nothing is sent to any server.
