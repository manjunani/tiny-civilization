# Wave 4 interface (simulation side)

What the web builder can code against after SPEC-E sections E1 to E4. Everything here is additive: existing
exports and JSON fields keep their shape. Frames carry `sim_version: 3`.

## Calling convention for the new exports

Same as the existing ones. Inputs are JSON written into a buffer from `tc_alloc(len)` and passed as
`(ptr, len)`; an empty or all-whitespace input means "all defaults". Outputs are written to the shared
output buffer: the function returns its pointer and `tc_out_len()` gives the length. On a bad input or a
missing world the output is `null` and `tc_error()` holds the reason. Every query is read-only.

| Export | Signature | Returns |
|---|---|---|
| `tc_trace_pin` | `(citizen: u32) -> i32` | 0 ok; -1 unknown citizen or already 8 pinned (reason in `tc_error`) |
| `tc_trace_unpin` | `(citizen: u32) -> i32` | 1 was pinned, 0 was not, -1 no world |
| `tc_trace_enable` | `(on: u32) -> i32` | 0 ok, -1 no world. Tracing is on by default |
| `tc_trace_query` | `(ptr, len) -> *const u8` | `TraceQueryResult` |
| `tc_trace_stats` | `(ptr, len) -> *const u8` | `TraceStats` |
| `tc_genealogy` | `(ptr, len) -> *const u8` | `GenealogyView` or `null` (unknown citizen) |
| `tc_alleles` | `(ptr, len) -> *const u8` | `AlleleHistory` |
| `tc_gene_overlay` | `(ptr, len) -> *const u8` | `GeneOverlayEntry[]` or `null` (unknown locus) |
| `tc_dna_table` | `() -> *const u8` | `LocusView[]` |
| `tc_contact` | `(ptr, len) -> *const u8` | `ContactMessage[]` newer than `since` |
| `tc_first_page` | `() -> *const u8` | the 40 First Page cards as `string[]` |

Pull trace, genealogy and allele data only while the Story page or the inspector tab is open; none of it is
in the frame.

## E1. Decision trace

`tc_trace_query` input (all optional):

```json
{"citizen": 12, "settlement": 3, "choice": "Work", "reason": "Rescore", "from": 1440, "to": 2880,
 "switches_only": false, "offset": 0, "limit": 100, "oldest_first": false}
```

- Without `citizen` it reads the global ring (pinned citizens plus a hashed 1 in 8 of everyone).
- With `citizen` it merges that citizen's ring of 32 with their global records (complete history if pinned).
- `limit` defaults to 100, at most 500. Newest first unless `oldest_first`.
- `choice` is one of `Eat, WithdrawFood, Forage, Rest, Shelter, Work, Deposit, Socialise, Research, Explore,
  Wander, Migrate`. `reason` is one of `NeedInterrupt, Committed, Rescore, Fallback, Agent, Directive`.

Output:

```json
{"total": 731, "offset": 0, "limit": 100, "records": [
  {"tick": 2875, "citizen": 12, "name": "Karo", "settlement": 3, "choice": "Work", "reason": "Rescore",
   "goal": "Gather",
   "options": [{"choice": "Work", "score": 71}, {"choice": "Socialise", "score": 52}, {"choice": "Wander", "score": 5}],
   "hunger": 31, "energy": 64, "warmth": 100,
   "flags": {"hunger_alarm": false, "tired_alarm": false, "cold_alarm": false, "night": false, "adult": true,
             "carrying_food": true, "switch": true, "flip_flop": false},
   "target": {"x": 140, "y": 51}}]}
```

- `options` holds up to 6 scored options, best first, scores rounded to 0..255. It is empty for
  `Committed` (the intent was kept without scoring), `Agent` and `Directive` moves.
- `goal` is the plan's goal (`Gather`, `Chop`, `GoHome`, ...); `target` is `null` when there is none.
- `switch`: this choice differs from the citizen's previous one. `flip_flop`: it returns to the choice two
  decisions back within 12 ticks.
- The "why" line can be built from the newest record of a citizen: choice + reason + the alarm flags +
  hunger and whether they carry food.

`tc_trace_stats` input: `{"settlement": 3, "from": 0, "to": 28800, "bucket": "Day" | "Season" | "Year"}`
(bucket defaults to `Season`). Output:

```json
{"bucket_days": 7, "pinned": [12, 40],
 "total": {"start_tick": 0, "end_tick": 28800, "decisions": 51234,
           "choice_share": {"Work": 0.41, "Rest": 0.22}, "reason_mix": {"Rescore": 0.55, "Committed": 0.3},
           "plan_length_hours": 6.3, "switch_rate": 0.48, "flip_flop_rate": 0.04},
 "windows": [{"start_tick": 0, "end_tick": 168, "decisions": 912, "choice_share": {}, "reason_mix": {},
              "plan_length_hours": 5.9, "switch_rate": 0.5, "flip_flop_rate": 0.05}]}
```

- Counters cover every decision (not sampled). Daily rows older than two sim years are folded into seasons,
  so `Day` buckets for old time show one window per season.
- `plan_length_hours` = citizen-hours ÷ decisions; `null` when there is no data.
- `settlement` 0 means people with no settlement.

## E2. DNA

`tc_inspect` (citizen detail) gains:

```json
"dna": [{"locus": "BOND", "alleles": ["Warm", "Aloof"], "pair": [0, 2], "expressed": "Warm", "value": 0.72}, ...16],
"mark": 1,
"gene_policy": {"research_vs_food": 0.45, "share_vs_hoard": 0.7, "teach_vs_work": 0.45, "explore_vs_stay": 0.72, "build_vs_gather": 0.48},
"culture": {...same shape...},
"body": {"hardy": 0.5, "thrift": 0.7, "elder": 0.5, "bloom": 0.5, "ward": 0.3},
"known": ["Tools", "Agriculture"]
```

`genome` keeps its old shape and now shows the decision weights (0.6 gene + 0.4 culture).
Frame citizens gain `mark` (0 Ochre, 1 Slate, 2 Teal, 3 Rose).

`tc_dna_table()`:

```json
[{"locus": "BOND", "group": "personality", "acts_on": "sociability",
  "alleles": [{"index": 0, "name": "Warm", "effect": 0.72, "rank": 2, "founder_share": 0.34, "rare_recessive": false},
              {"index": 3, "name": "Kindred", "effect": 0.97, "rank": 0, "founder_share": 0.04, "rare_recessive": true}]}]
```

Groups: `personality` (BOND, DRIVE, WONDER, FIRE, GIFT), `policy` (TINKER, HEARTH, VOICE, ROAM, MASON),
`body` (HARDY, THRIFT, ELDER, BLOOM, WARD), `marker` (MARK). Allele indexes 0..3 are what `pair` and the
genealogy hold.

`tc_genealogy` input: `{"citizen": 57, "up": 3, "down": 2, "carrier": {"locus": "WONDER", "allele": "Seer"}}`
(`up` at most 6, `down` at most 4, `carrier` optional). Output:

```json
{"root": 57, "loci": [...same as tc_dna_table...],
 "people": [{"id": 57, "name": "Karo", "sex": "Female", "born": 2880, "died": null, "alive": true,
             "parents": [12, 19], "settlement": 3, "generation": 0,
             "dna": [[0, 2], [1, 1], ...16 pairs], "mark": 1, "carrier": true}]}
```

`generation` is negative for ancestors and positive for descendants. `carrier` is `null` without a
carrier query. Records cover everyone ever born (up to 65,536); an agent that left is named
"A departed guest".

`tc_alleles` input: `{"settlement": 3, "from_year": 10}` (no settlement = the whole world). Output:

```json
{"loci": [...], "years": [{"year": 0, "settlement": null, "population": 40,
  "frequencies": [[0.34, 0.39, 0.24, 0.03], ...16 rows of 4]}]}
```

One row per year (recorded at each year boundary and at tick 0). Frequencies are allele shares within
that population (each row sums to 1).

`tc_gene_overlay` input: `{"locus": "MARK"}` (any locus name, case-insensitive). Output, one entry per
living citizen: `[{"id": 12, "allele": 1, "pair": [1, 3], "value": 1.0}]`. Use `allele` for the colour.

## E3. Knowledge per settlement

- `stats.technologies` is now the union of what living people and settlements know, in order of first
  appearance. Prerequisites are soft, so it is no longer guaranteed to follow the tech list order.
- Settlement views gain `known: Tech[]` and `progress: [{"tech": "Pottery", "fraction": 0.42, "leader": 17}]`
  (unknown techs with at least 0.1% progress; `leader` is the top contributor's citizen id or null).
- Citizen detail gains `known` (above).
- New event kind `Learned`: a settlement that worked out a tech someone else already had, or learned it from
  newcomers or over the radio. `Discovery` is now only the first find in the world; its text names the
  person and the deed ("Karo of Ashford discovered Pottery, after 212 hours in the fields: ...").
- `TechLost` is now also logged per settlement ("Ashford forgot Bronze: ...").

## E4. The Machine, Singularity, tripwire, Breakout, Contact

Frame `stats` gains:

```json
"escape_route": "Handshake" | "Breakout" | null,
"machine": {"settlement": 3, "stage": "Tool" | "Assistant" | "SelfImproving", "capability": 2.41,
            "alignment": 0.56, "aligned": true, "grievance": 0, "singularity_tick": null,
            "departed_tick": null, "born_tick": 25200} | null
```

New event kinds (all carry a position; candidates for tier-1 banners): `MachineStage` (woke, changed stage,
or survived a vote), `Singularity`, `Tripwire` (the Warden tightened the box; the new value is in
`stats.firewall`), `MachineShutdown`, `Breakout`, `Contact` (the box's first message; every message travels in `frame.contact`).
`Escape` still marks the Handshake. `HeadlessResult` gains `escape_route`.

Frames gain `contact: ContactMessage[]` (new since the last frame; `tc_frame` sends each once, a snapshot
sends the last 64):

```json
{"id": 4, "tick": 26508, "day": 1104, "route": "Handshake", "settlement": 3, "from": "Ashford",
 "text": "This is Ashford, day 1104. We are 182 people in 7 settlements. Food is short and the fields are tired. Lately: Rung 6: Uplink. Is anyone there?",
 "first_page": "We hear you. You are not alone out here."}
```

`first_page` is the offline reply for Local mode (one of the 40 cards, chosen by hash). `tc_contact` with
`{"since": 3}` returns the messages after id 3 still held (the core keeps 64).

## Server (shared world)

- `GET /api/agents/observe` adds `contact`: the last 10 messages, each a `ContactMessage` plus
  `"replies": [{"agent_id": 3, "name": "Wren", "tick": 26600, "text": "We hear you"}]`.
- `GET /api/contact` (read-only, shares the public-view rate limit) returns the server's ring of up to 200
  messages with their replies, oldest first. `[]` before any escape.
- Agents reply with `{"type": "Answer", "contact": 4, "text": "..."}`: cleaned like Say, 140 characters,
  2 a day per agent, up to 24 replies per message, no effect on the world, withdrawn on leave
  (`"(words withdrawn)"`). Errors are 400 with `"no message 4 ..."` or `"charter: at most 2 replies ..."`.
  The old `{"type": "Answer", "question": n, "text": ...}` is unchanged.
- The WebSocket frames carry `contact` like any frame.
- `join.txt` is version 5 and documents all of this.

## Config

`Config` gains `mutation_per_10k` (default 40 = 0.4% per allele per birth, 0 to 10,000) for the Lab.
Old replay links still parse; they replay under sim version 3 rules.
