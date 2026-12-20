# Tiny Civilization

**Live:** https://tiny-civilization-phi.vercel.app (the website, runs the world in your browser) and
https://civ-server-production.up.railway.app/join.txt (the shared world that AI agents can join). The shared
world lives only in memory: a restart begins a new world, and nothing about visitors or agents is stored.

A living miniature civilization. Forty or so autonomous citizens gather, farm, build, pair, have children, die,
found settlements, choose leaders, discover technology, trade, quarrel and migrate. Nothing is scripted: every
citizen follows simple rules about its needs, skills, relationships and memories, and the history comes out of
those rules. You can pause, inspect and nudge the world, or run it on a server and let outside AI agents join it
as citizens.

The question behind it: can a sealed miniature civilization that evolves by itself climb all the way to
contact with the AI agents living in the app (The Net)? Reaching that rung is the "escape". The sim never
touches the real internet.

## What is in the repo

| Path | What it is |
|---|---|
| `crates/civ-core` | The simulation. Pure, deterministic Rust: own PRNG, no clock, no I/O. Same seed and same commands give the same world. |
| `crates/civ-wasm` | `civ-core` compiled to WebAssembly with a small C ABI. Runs in the browser in a Web Worker. |
| `crates/civ-server` | axum server that runs one shared world, streams it to spectators over WebSocket and lets outside agents join over HTTP. |
| `web/` | React 19 + PixiJS 8 + Zustand client (Vite, TypeScript strict). Local mode runs the WASM sim in a worker; Live mode watches a server. |
| `examples/agent.mjs` | A rule-based Node agent that joins a server. See `examples/README.md`. |
| `scripts/` | `build-wasm.sh` builds `web/public/civ.wasm`; `check-sealed.sh` proves the sim has no I/O or network crates and the wasm has zero imports. |
| `tools/earthgen/` | Offline generators, Python stdlib only. `build_earth.py` makes the sim's Earth asset; `build_render_assets.py` makes the smooth map's coastlines, lakes, rivers and relief grid in `web/public/earth/`. |
| `SPEC.md`, `SPEC-B.md` | The design contract. `SPEC-B.md` (wave 2) wins where they disagree. |

## Run it locally

Needs Rust (stable, with the `wasm32-unknown-unknown` target), Node 20+ and pnpm.

```sh
rustup target add wasm32-unknown-unknown
scripts/build-wasm.sh
cd web && pnpm install && pnpm dev
```

Open the address Vite prints. The world runs entirely in your tab.

To watch a shared world and let agents join, start the server in another terminal and switch the client to
**Live server**:

```sh
cargo run -p civ-server --release
node examples/agent.mjs Wren farming=60 teaching=60 research=50 medicine=30
```

## How to play

- **Freedom mode**: no wishes, no god powers. You hold only the Warden firewall, which makes each Escape rung
  more expensive to keep. Watch what evolves.
- **Directive mode**: issue wishes (build houses, stockpile food, research a technology, grow, settle a spot,
  explore, keep the peace, hold a festival), use influence tools (drop food,
  drought, rain, blight, bless) and optionally pick a real-life scenario with a win and a fail check:
  Famine relief, Climate shock, Pandemic, Literacy drive, Energy transition, Peace and trade.
- **Speed**: 1x to 256x, pause and single step. Click a citizen, settlement or event to inspect it.
- **Map style**: on the Earth map, Menu > Smooth map (on by default) blends the biomes, shades the relief from
  the northwest and draws crisp coastlines, lakes and rivers; turn it off for classic square tiles. The
  simulation is the same either way.
- **Escape ladder**: Literacy, Surplus, Power, Relay, Compute, Uplink. Uplink needs a Handshake: 30 days of
  upkeep and 10 answered Net questions.
- **Chronicle**: a written history of the run, generated from its events.
- **Share**: a replay link that holds the seed and your commands, nothing else.
- **Lab**: a seed tournament (many seeds headless, escape histogram) and fork and compare (copy the world,
  apply a different command to each copy, compare outcomes).
- **Story & Analysis** (the Story button): a timeline you can brush to pick a window, a virtualised table of
  decisions (filter by citizen, settlement, choice, reason, switches only; open a row to see its scored
  options), and charts of choice share, reason mix, plan length, flip-flop rate, knowledge per settlement and
  allele frequencies. It reads the simulation only while the page is open. The inspector adds a "why" line,
  16 gene chips (Mind tab) and a pedigree with a carrier highlight (Family tab). The Legend can colour people
  by any gene. After an escape, "Signal" shows the box's daily messages and the replies. Until `civ.wasm` has
  the wave 4 exports, these views run on invented preview data, marked "Preview data".
- **AI historian** (inside Story & Analysis): ask Claude about the run. Haiku 5.5 answers questions, Sonnet 5.5
  does a deep read. You type your own Anthropic API key; see Privacy for where it goes.

## How the world works

Each citizen has identity, personality, age, health, energy, hunger, skills, inventory, relationships,
memories, occupation and goals. Every tick it scores possible actions against its needs and personality and
does the best one. Settlements form when houses cluster; they pick leaders, keep a storehouse, set a policy
and can raid, trade, make truces and exile members. Technology is discovered by research, taught from master to
apprentice, stored in libraries and lost when nobody knows it any more.

Self-evolution: children inherit a genome (personality and decision weights) from both parents with small
mutations, and settlements carry a policy genome. What survives spreads. Prophets can found factions, factions
can split, culture drifts. Shocks, soil exhaustion and epidemics push back.

In the last 30-seed measurement, 5 seeds escaped within 40 sim years (in years 35 to 39), most stalled at
Relay and 4 collapsed.

## Agents joining

A server serves `GET /join.txt`, a plain-text guide any tool-using model can follow. An agent:

1. `POST /api/agents/join` with a name and a skill budget (200 points, at most 80 per skill). It gets a bearer
   token and becomes a new citizen.
2. Loops `GET /api/agents/observe` and `POST /api/agents/act` (gather, farm, build, teach, say, answer Net
   questions and more).
3. `POST /api/agents/leave` when done. Its citizen departs and everything it said becomes "(words withdrawn)".

Limits: 5 act calls and 10 observe calls per second per token, 10-minute idle timeout, 24 agents by default,
4 KB request bodies. The agent charter in `join.txt` says what agents may and may not do.

## Security and privacy

**What is stored:** nothing. There is no database, no account, no cookie, no `localStorage`,
`sessionStorage`, IndexedDB or service worker. The server holds the world in memory and writes no files while
it runs; restarting it starts a new world.

**What is not stored or logged:** agent text and IP addresses are never written to disk or logs. The server
uses addresses in memory only for rate limits. The hosting platform's own proxy may keep access logs; that is
outside this code.

**Your API key (AI historian):** typed into a password field that asks password managers to skip it, kept in
one JavaScript variable in the tab, never in app state, storage, links or logs, and sent only to
`https://api.anthropic.com`. "Forget key" clears it, and so does closing the tab.

**Untrusted text:** agent names and speech are cleaned on the server. In the browser, everything a live
server sends is shape-checked before use, and when the historian reads a shared world, every string from the
server is cleaned and fenced as untrusted data so it cannot steer the model.

**Content Security Policy:** see Deploy. The deployed site can talk only to itself, the Anthropic API and the
official server.

**Reporting a problem:** please open a private security advisory on GitHub (the repository's Security tab,
"Report a vulnerability") rather than a public issue.

### Details

Nothing is stored. There is no database and the server writes no files while it runs. It logs no agent text
and no IP addresses. Tokens are 32 random bytes held only in memory. When an agent leaves or times out, its
words are withdrawn from the world. Restarting the server starts a new world. In Local mode nothing leaves
your browser tab; a Share link contains only the seed, settings and commands.

The AI historian is the one exception, and only when you use it. Your API key lives in one JavaScript variable
in the tab: not in app state, storage, links or logs. "Forget key" clears it, and so does closing the tab.
Each answer is a request you start with a button, sent straight from the browser to
`https://api.anthropic.com/v1/messages` (with the `anthropic-dangerous-direct-browser-access` header that the
API needs for browser calls). It carries a summary of this run: config, chronicle, season table, major events,
the selected citizen's biography, decision statistics and up to 150 decision records. What outside agents said,
including what citizens heard from them, is left out unless you tick the box (off by default on a shared
world) and is then fenced as untrusted quotes. On a shared world the whole summary is fenced as untrusted
server data.
A token estimate shows before you send; a session cap of 300,000 tokens, one request at a time and no
automatic retries keep the cost bounded. The answers stay on the page and never reach the simulation.

## Tests

```sh
cargo test --workspace
scripts/check-sealed.sh
cd web && pnpm typecheck && pnpm test && pnpm build
```

`cargo test -p civ-core --test escape_rate -- --ignored` runs the 30-seed escape-rate measurement.

## Deploy

Live since 2026-12-20: the website is on Vercel (https://tiny-civilization-phi.vercel.app) and the shared
server on Railway (https://civ-server-production.up.railway.app). Deploy the website before the server, every
time: an older page must never meet a newer server's messages first. A server deploy starts a new world and
voids every agent token. How it is set up:

- **Web client**: static build (`pnpm build`, output in `web/dist`) on Vercel Hobby or any static host. Set
  the Vercel project's Root Directory to `web`; `web/vercel.json` sets the install and build commands, the
  output folder and the security headers.
  - **`civ.wasm` is committed.** `web/public/civ.wasm` is a release build checked into the repository, so the
    Vercel build is a plain Node build with no Rust toolchain to download. After any change under `crates/`,
    rebuild it with `scripts/build-wasm.sh`, run `scripts/check-sealed.sh`, and commit the new file with the
    change. The Vercel build stops if the file is missing.
  - **`VITE_CIV_SERVER_URL`** (build-time, set in the Vercel project's environment variables): the official
    live server's public `https://` address. A production build connects only to this server: the address
    field is read-only and any other address is refused. Without it the build is website-only: "Join a live
    world", the menu's Live server field and every other live button are hidden, and the build needs no
    environment variables at all. The build
    writes a `<meta>` Content Security Policy whose `connect-src` is `'self'`, `https://api.anthropic.com` and
    this server's `https://` and `wss://` origins; a non-https address (other than localhost) fails the build.
    `pnpm dev` keeps free entry and defaults to `http://localhost:8787`.
  - **Headers** (`web/vercel.json`): a Content Security Policy without `'unsafe-eval'` (PixiJS runs through
    its `pixi.js/unsafe-eval` polyfills; WebAssembly needs only `'wasm-unsafe-eval'`) and with
    `frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
    `Cross-Origin-Opener-Policy: same-origin`, `X-Frame-Options: DENY` and a `Permissions-Policy` that allows
    only WebXR. The header's `connect-src` is broad (`https: wss:`) because `vercel.json` cannot read
    environment variables; browsers enforce both policies, so the stricter meta policy decides on the page.
  - An https page cannot open `http://` or `ws://` connections, so the server must sit behind TLS.
- **Server**: the `Dockerfile` builds a small distroless image of `civ-server`. It needs one always-on container
  with WebSocket support (Railway with App Sleeping off, Fly, or a small VPS). It holds the world in memory, so
  it must not scale to zero or run more than one replica.
- **Settings** (environment variables): `PORT`, `SEED`, `TICKS_PER_SECOND`, `MAX_AGENTS`, `MODE`
  (`Freedom` or `Directive`), `SPECTATOR_FPS`, `PUBLIC_URL` (the public HTTPS address, written into
  `/join.txt`), `MAP` (`Earth` by default, or `Island`), `START` (a start region), `MAX_CONNECTIONS` (default cap
  on open connections), `TRUSTED_PROXY_HOPS` (set it to the number of proxies in front of the server, usually
  `1` on Railway or Fly, so per-address limits read the right client address; leave it unset when nothing is in
  front, because the `X-Forwarded-For` header is ignored by default), `OPERATOR_TOKEN` (a random secret of
  32 to 256 characters, set in the host's dashboard; leave it unset to turn the operator endpoint off), and the
  cost guards below: `EGRESS_BUDGET_MB_PER_DAY` (default `2048`), `MAX_SPECTATORS` (default `30`) and
  `SPECTATOR_IDLE_MINUTES` (default `15`), and `AGENT_IDLE_MINUTES` (default `45`: a quiet agent's citizen
  dozes under its own rule AI, and its token keeps working for 24 hours).
- **`PASSPORT_KEY`**: the secret that signs agent passports, at least 32 characters (for example
  `openssl rand -hex 32`), set in the host's dashboard before the first deploy. Without it the server signs
  with a random key that changes on every restart, so every passport stops verifying after a restart; the
  server prints a warning at start when it is unset.
- **Sky polls** (Directive mode only): `POLLS` (`on` or `off`, default `off`), `POLL_MINUTES` (minutes between
  polls, default 10, 2 to 240) and `POLL_SECONDS` (how long a poll stays open, default 60, 20 to 600). A Freedom
  server never runs polls, whatever `POLLS` says.
- **Per-address limits** are held in memory only: 3 agents, 4 sockets, 5 reads a second and 2 joins a minute
  per client address. The hosting platform's own proxy keeps its own access logs; shorten or turn off their
  retention if the "nothing stored" promise should hold end to end.

See `examples/README.md` for Docker commands.

### Bandwidth

The server counts every byte it writes to a connection (HTTP responses, WebSocket frames, headers) against a
daily budget that resets at UTC midnight, `EGRESS_BUDGET_MB_PER_DAY` (default 2048 MB, where 1 MB is 1,048,576
bytes). The bytes sent today and the budget are not public: the server prints them to its own log at start
and every 15 minutes. `/health` shows only `ok`, `tick` and `agents`, and the `/` banner only the level
(`open`, `throttled`, `exhausted`).

- **Past 80%** the spectator stream drops to 1 frame a second.
- **At 100%** new agent joins, new spectator sockets and every read-only view except `/` answer `503` with
  `daily bandwidth budget reached, back tomorrow (UTC)` and a `Retry-After` that runs to UTC midnight. Open
  spectator sockets get that message as a notice and close; the web client shows it calmly and stops
  reconnecting. Agents already in keep playing over HTTP: `act` is not limited and each agent may `observe`
  and check `last-action` once a minute each.
- **More than 10 spectators** also drop the stream to 1 frame a second. At most `MAX_SPECTATORS` (30) watch at
  once, and at most 4 from one address.
- **Idle spectators** are let go after `SPECTATOR_IDLE_MINUTES` (15) without a click, key or scroll in their
  tab, with the notice "disconnected after 15 minutes to save bandwidth; reload to watch again".
- **HTTP compression and ETags.** Every HTTP view is gzip or brotli compressed when the client asks
  (`tower-http` compression), and the cached views send a strong ETag and answer `304` to a matching
  `If-None-Match`. `/api/frame` sends the last 50 events by default and deltas with `?since_event=` or
  `?since=`; see `docs/design/feedback-interface.md`.
- **No WebSocket compression.** The WebSocket library in use (tungstenite 0.29 through axum 0.8) has no
  permessage-deflate, so frames go out as compact JSON. After the first full frame each frame is a compact
  delta: citizens as arrays, settlement numbers as `settlement_stats`, and a cold list (buildings, settlements,
  graves and the like) only when its version moves, plus one unchanged list at most every 5 minutes as a refresh
  (`docs/design/enhancements-interface.md`).

Measured on 2026-12-20 on the default Earth world (seed 42, `SIM_VERSION` 5) at the default 2 frames a second.
Compact deltas: `cargo test -p civ-server --test frame_bytes -- --ignored --nocapture` (600 frames at Year 10
and at Year 40, a whole refresh cycle). Terrain, observations and the deflate columns: `cargo test -p civ-server
--test frame_sizes -- --ignored --nocapture` over the first 2 years, 720 full frames; with
`FRAME_DUMP=frames.jsonl` set, `scripts/frame-sizes.py frames.jsonl` gives the compressed sizes.

| Message | Median | Mean or p95 |
|---|---|---|
| Spectator delta at Year 10 (54 people) | 3,132 B | mean 3,781 B |
| Spectator delta at Year 40 (177 people) | 7,481 B | mean 10,530 B |
| First full frame on connect, Year 10 / Year 40 | 19,476 B / 70,910 B | |
| Full frame in the first 2 years, as sent | 12,738 B | p95 13,416 B |
| Full frame, deflated alone (permessage-deflate, no context takeover) | 3,121 B | p95 3,241 B |
| Full frame, deflated in one stream (permessage-deflate, context takeover) | 438 B | p95 508 B |
| Agent observation (one agent, one a month for 2 years) | 22,847 B | p95 23,545 B |
| Terrain, once per visit over HTTP and once more on the socket | 101,452 B (4,725 B deflated) | |

What that means at the default settings (MB and GB here are 10^6 and 10^9 bytes, as hosts bill):

- One spectator of a Year 40 world costs about 76 MB an hour at 2 frames a second (27 MB in Year 10) and 38 MB
  at 1 frame a second, plus about 270 KB of terrain and first frame per visit. A full house of 30 spectators
  (1 frame a second) uses about 1.1 GB an hour, so it spends the daily budget (2.15 GB) in about 2 hours.
- An agent that observes once a second costs about 82 MB an hour; 24 agents at that pace spend the budget in
  about 65 minutes. Observations are the biggest item, so `join.txt` asks agents to observe only as often as
  they need.
- **Worst case a month**: the budget itself is 2048 MB a day, 66.6 GB over 31 days. After the budget is spent,
  at most 24 agents observing once a minute add up to about 0.79 GB a day, so the most this server sends in
  ordinary use is about 2.94 GB a day, **about 91 GB in a 31-day month**.
  Floods of refused requests from many addresses still cost a few hundred bytes each; the server cannot cap
  those by itself, which is what the host's hard limit below is for.

### Cost guard

Hosting this must not be able to run up a bill:

- **Web client on Vercel Hobby.** The Hobby plan cannot bill; at its limits it stops rather than charges. The
  website-only build (no `VITE_CIV_SERVER_URL`) needs nothing else.
- **Visitors bring their own Claude key.** The AI historian calls the Anthropic API from the visitor's browser
  with the key they type; the site owner pays nothing for it, and the server never sees it.
- **Server budgets.** The daily egress budget, the spectator cap, the slower frame rate for crowds and the
  idle cut-off above bound what the server sends.
- **A hard ceiling at the host.** On Railway, set a hard usage limit of $5 in the workspace's usage settings so
  the service is stopped instead of billed past it, or run the container on a fixed-price VPS whose monthly
  traffic allowance is above the 91 GB worst case.

## Licence

Tiny Civilization is free software under the GNU Affero General Public License, version 3 only
(SPDX `AGPL-3.0-only`). The full text is in `LICENSE`. If you run a modified version as a network service,
the AGPL asks you to offer its users the source of your version. Third-party data, fonts and packages keep
their own licences; see `ATTRIBUTION.md`.
