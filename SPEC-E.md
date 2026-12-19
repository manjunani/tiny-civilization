# SPEC-E: Wave 4, minds and history

Decisions D-1723, D-1726, D-1727, D-1731 (2026-12-19). Design source: Part B of
`docs/design/fable-review-2026-12-19.md`; where this file is more specific, this file wins. Applies to the
human modes (Island and Earth). Origin mode is not changed in this wave.

## E1. Decision trace (build first; it is the instrument for tuning the rest)

- 32-byte trace record per decision: tick, citizen, chosen option, reason code (NeedInterrupt, Committed,
  Rescore, Fallback, Agent, Directive), the top 6 options with scores, hunger, energy, warmth, flags, target.
- Per-citizen ring of 32; a global ring of 16,384 holding all decisions of up to 8 pinned citizens plus a
  hash-sampled 1 in 8 of the rest; unsampled daily counters per settlement and choice, folded to seasons after
  2 sim years. Tracing never changes world state (test: identical state hash with tracing on and off).
- WASM: `tc_trace_pin(citizen)`, `tc_trace_unpin(citizen)`, `tc_trace_query(json)` (filters: citizen,
  settlement, choice, reason, tick window, switches only; paged) and `tc_trace_stats(json)` (choice share,
  reason mix, plan length, flip-flop rate per window). JSON outputs through the existing output buffer.

## E2. DNA

- 16 loci, two alleles each, 32 bytes per citizen: personality BOND, DRIVE, WONDER, FIRE, GIFT; policy
  TINKER, HEARTH, VOICE, ROAM, MASON; body HARDY, THRIFT, ELDER, BLOOM, WARD; MARK (neutral colour marker).
  Three or four named alleles per locus with an effect value and a dominance rank (higher rank wins, equal
  ranks average), one rare strong recessive per locus.
- Inheritance one allele from each parent by `hash3(seed, child_id, locus)` (no draws from the shared
  stream); mutation 0.4% per allele to an adjacent allele (Lab knob).
- The existing `Genome {traits, weights}` becomes the phenotype computed at birth, so decide.rs scoring is
  untouched. A separate `culture` weight replaces "newcomers move halfway to the settlement's genes"
  (decision weight = 0.6 gene + 0.4 culture). MASON and ROAM act on their owner. Body loci act on cold,
  hunger, ageing, fertility and immunity. Kinship penalty in pairing.
- Genealogy: append-only records (id, name, born, died, parents, dna, settlement), about 64 bytes each,
  served on demand (`tc_genealogy(json)`), never in the frame. Yearly allele frequencies per settlement
  (`tc_alleles(json)`).

## E3. Discovery from doing

- Per settlement: `progress[tech]`, a `known` bitset, top 8 contributors per tech. Citizens carry a `known`
  bitset when they travel (this gives per-walker Sailing). The global research pool is removed.
- Activity table and soft prerequisites (25% rate when unmet), environment-shaped order, WONDER and TINKER
  scaling 0.6 to 1.6, credit to the top contributor aged 14 or more with the activity in the event text
  ("Karo, after 212 harvests"), spread through trade (8% of cost per trade), teaching, marriage and migration,
  a settlement learns a tech once 2 carriers with the linked skill at 40 or more have lived there 30 days,
  Radio shares instantly, forgetting is local. All exactly as Fable Part B2.
- The world-level `tech` view in frames becomes the union of settlements' knowledge plus per-settlement
  knowledge in settlement views, so the web tech strip keeps working.
- Tuning: one `Tuning` struct; binary-search the single `ACTIVITY_GAIN` with the 30-seed escape test into the
  10-30% band on Earth, keep the era-length floor test (Stone at least 3 years, Agrarian at least 2). Run the
  30-seed tests with at most 2 threads.

## E4. Singularity, the Warden tripwire and Contact

- After rung 5 the Machine has `capability` and stages Tool, Assistant, SelfImproving; growth bounded by
  generator fuel and records; capability doubling within one season is the Singularity event.
- Alignment from the masters' generosity, the settlement's share gene and how rushed growth was; aligned
  machines answer Net questions locally at full strength; misaligned ones hoard fuel, raise grievance and can
  be shut down by the exile vote.
- Warden tripwire: firewall +10 when capability growth passes a threshold. Two escape routes, Handshake and
  Breakout; `escape_route` recorded with `escape_tick`; reports cover both.
- Contact after escape: the core writes templated daily messages from the box (from its chronicle and
  needs); `civ-server` keeps the last 200 in a memory ring and exposes them to agents in `observe` and to
  spectators; agents reply with an extended answer action, sanitised, two a day; replies have no mechanical
  effect. `check-sealed.sh` also denies HTTP-client crates in civ-server. A "First Page" of about 40 authored
  cards (8 KB or less) is the offline voice in Local mode.

## E5. Web

- Story & Analysis page (Lab-style full-screen workspace): timeline with a brush, a virtualised decision table
  with the E1 filters and expandable score bars, charts (choice share, reason mix, plan length, flip-flop rate,
  knowledge per settlement, allele frequencies). Pulls data from the worker only while open.
- Inspector: Mind tab shows 16 gene chips; a Family tab with a pedigree and carrier highlight; a "why" line
  from the latest trace ("Going to the storehouse: hungry, carrying nothing").
- Map: colour-by-gene overlay; Singularity, Breakout and Contact moments as tier-1 banners; a "Signal from the
  box" panel after escape.
- AI historian (D-1731): the key lives only in a module closure (not the store, not storage, not URLs), with a
  Forget button; requests go from the browser straight to the Anthropic Messages API (check the current docs
  for the browser-access header and model ids at build time); models `claude-haiku-5-5` for questions and
  `claude-sonnet-5-5` for a deep read; cached prefix (role, rules digest, config) plus a context pack
  (chronicle, era summaries, per-season table, tier 1 and 2 events in the window, selected biographies,
  aggregate trace stats, at most 150 relevant traces); agent speech included only as delimited untrusted data,
  off by default in Live mode; cost guard: token estimate shown before sending, session cap 300k tokens with a
  meter, button-only, one request at a time, no auto-retry. Its text never re-enters the sim.

## E6. Done when

- All suites and `scripts/check-sealed.sh` pass; wasm under 1.2 MB.
- Earth escape rate 10-30% over 30 seeds; era floors hold; churn guard holds.
- Tracing on/off state-identity test, DNA inheritance and dominance tests, per-settlement discovery tests,
  Singularity and tripwire tests, Contact ring tests in civ-server.
