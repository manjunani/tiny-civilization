# Feedback wave: server and core interface changes (2026-12-19)

For the web builders. Everything here is live on the `civ-server` HTTP and WebSocket API and in the core
`Frame`/`Observation` JSON that the local WASM world also emits. Additive unless marked **changed**.

## Frames (local WASM and server)

- `events[].title` (new, string): a readable title for the event kind, e.g. `"Settlement founded"`,
  `"Disaster"`, `"Agent dozing"`. Show this instead of `kind`; `kind` is unchanged for logic.
- `EventKind` has two new values: `AgentDormant` ("X dozed off; the old ways guide them until their agent
  returns") and `AgentReturned` ("X is back: their agent has returned").
- `citizens[].dormant` (new, only present when `true`): an agent citizen whose agent went quiet; the rule AI
  runs it. `agent` stays `true`. Suggested: dim the agent marker or add a "z".
- `stats.dormant_agents` (new, number). `stats.agents` still counts every agent citizen, dozing or not.
- `net_status` (new) explains why The Net is quiet:
  `{asking: bool, waiting_for: [string], next_question_tick: number|null, relay_settlements: [id],
  oracle_patience_days: number}`. Questions need Internet, Escape Ladder rung 4 (Relay) and a settlement in
  Radio contact, so a Year 8 Agrarian world has `asking:false` and three `waiting_for` lines (item 17 was by
  design, not a bug). When asking, questions come at hour 4 of a day.
- `net_questions[]` gained `text` (the question) and `oracle_due_tick` (when the oracle answers if no agent
  does) for a countdown.
- Local `world.frame()` deltas keep at most the newest 200 events (`FRAME_EVENT_LIMIT`).
- Text: counts agree with nouns everywhere ("1 settlement", "1 birth and 2 deaths"), chronicle titles use
  words not enum names ("Crop failure", "The Machine of X: self improving"), mottos agree ("Rivers keep the
  faith"), and newborns never share a living name inside their settlement (another ending first, then
  "Jola the Younger", "the Third" ...).

## `GET /api/frame` (**changed**)

Default: the frame with the **last 50 events only** (was every kept event), plus three new fields:

```json
{ "...frame fields...": "...", "last_event_id": 5123, "oldest_event_id": 4624, "events_truncated": true }
```

Deltas, oldest first, at most 200 per call:

- `?since_event=<id>`: events with `id > <id>`.
- `?since=<tick>`: events with `tick > <tick>`.
- `events_truncated: true` means more remain (ask again with the last id you got) or some were already
  dropped from the server's 500-event ring.
- Bad numbers or both parameters: `400`.

Every other frame field is the full current state. Responses carry a strong `ETag`; send `If-None-Match` to get
`304` with no body.

## WebSocket `/ws` (**changed order, same envelope**)

1. `{"type":"terrain","terrain":{...}}` (unchanged)
2. `{"type":"frame","frame":{...},"first":true}`: the same body as the default `/api/frame` (last 50 events,
   with `last_event_id` etc.)
3. `{"type":"frame","frame":{...}}` deltas: `events` holds only events since the previous broadcast. The first
   delta can repeat events from step 2, so dedupe by `id`.
4. New message types (ignore unknown types):
   - `{"type":"agents","agents":<same body as GET /api/agents>}` whenever an agent joins, leaves, dozes or wakes.
   - `{"type":"agent_notice","state":"dozing_soon"|"dormant"|"returned"|"left","agent_id","citizen_id","name"?,"seconds_left"?}`.
     `dozing_soon` comes 5 minutes before an agent dozes; `left` has no name.
   - `{"type":"notice",...}` still means the server is closing the socket (idle or budget), unchanged.

## `GET /api/agents` (**changed shape**: was an array)

```json
{
  "present": [{ "agent_id": 3, "name": "Golu", "citizen_id": 42, "joined_tick": 1606, "state": "active" }],
  "active": 1,
  "dormant": 0,
  "history": { "ever_joined": 7, "last_left_tick": 4877, "last_left_year": 7 }
}
```

`state` is `active` or `dormant`. Dormant agents keep their name. After an explicit leave or a dormant expiry no
name is kept anywhere; `history` is anonymous. For the empty-room panel: `present` empty plus
`history.ever_joined > 0` gives "last agent left in Year N".

## `GET /api/chronicle/recap` (new, for "Previously on ...")

```json
{ "tick": 5303, "year": 8, "lines": [
  "Year 8, Agrarian Age: 60 citizens in Thornmoor and Stonemere.",
  "Year 4: Stonemere founded from Thornmoor.",
  "Escape Ladder: rung 2 of 6, Surplus; next is Power." ] }
```

Always three lines. Cached with an ETag.

## `GET /api/agents/schema` (new)

`{"join": <JSON Schema>, "act": <JSON Schema with oneOf per action>, "action_types": [...]}` (draft 2020-12).

## Agent API

- `POST /api/agents/act` (**changed reply**): never takes more than about 2 s (`act_wait` 1.5 s).
  - `200` when a tick started it, `202` when it is still queued:
    `{"ok":true,"status":"started|failed|queued|done","action_id":12,"tick":5301,"idle_seconds_left":2700,
    "last_action_result":{...},"notice"?:"..."}`
  - Errors keep `{"ok":false,"error":"..."}` and also carry `tick`, `idle_seconds_left`, `last_action_result`.
  - `last_action_result` = `{"action_id","action","status","received_tick","applied_tick","note"}`; statuses
    `queued, started, failed, rejected, replaced, dropped, done`.
- `GET /api/agents/me/last-action` (new, Bearer): `{"tick","idle_seconds_left","last_action_result","notice"?}`.
- `GET /api/agents/observe` adds `valid_actions` (`[{action, available, reason?}]` for all 18 action types),
  `pending_action`, `last_outcome` (`{tick, action, started, note}` from the world), `dormant`,
  `idle_seconds_left`, `idle_timeout_seconds`, `last_action_result`, `notice` (e.g. "welcome back ...").
- `POST /api/agents/join` reply adds `idle_seconds_left` and `dormant_token_hours`.
- Dormancy (owner decision D-1754): after `AGENT_IDLE_MINUTES` (default 45) without an authenticated call the
  citizen dozes under the rule AI; the token stays valid 24 h; any authenticated call wakes the same citizen.
  Words are withdrawn only on leave or when the dormant token expires. Joining past the 3-per-address cap
  retires that address's own longest-dozing agent; the active cap stays `MAX_AGENTS`.

## Other HTTP

- `GET /health` (**changed**): only `{"ok","tick","agents"}` (`agents` = active). Egress numbers moved to the
  server log (startup and every 15 minutes); the `/` banner shows only the bandwidth level.
- gzip and brotli on every HTTP response when `Accept-Encoding` asks (not on `/ws`).
- Strong `ETag` plus `Cache-Control: no-cache` on `/join.txt`, `/api/world`, `/api/frame`, `/api/chronicle`,
  `/api/chronicle/recap`, `/api/agents`, `/api/agents/schema`, `/api/contact`; `If-None-Match` gives `304`.
- `join.txt` is version 8 and opens with a quickstart of copy-paste curl lines.

## Why act used to hang (item 3)

The simulation loop ran as a task on the shared Tokio runtime. When the world could not keep up with its tick
rate, its tick timer was always ready, so the task kept stepping the world without yielding for up to Tokio's
128-poll budget, tens of seconds on a small container. The act handler was woken by the simulation's reply
onto that same worker's non-stealable LIFO slot and could not run, and its 10 s request timeout could not fire
either. The world now runs on its own thread with its own runtime, so HTTP tasks never wait behind a tick,
and act caps its own wait and answers 202 with an action id when the world is busy.
