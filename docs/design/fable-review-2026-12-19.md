# Tiny Civilization: wave 3 review, wave 4 design, Origin mode

Read-only: no files edited, no servers touched. I read the specs, RULES.md, the core and web code, and drove the running app at 655 x 704 (seed 42, Earth then Island) in my own tab. I did not run cargo tests.

## Part A. Top 15 problems, ranked

1. **Nobody keeps a plan.** `decide.rs:241` draws fresh jitter on every decision, `:273/:287` push Work and Socialise in opposite directions, `act.rs:46-54` returns everyone to Idle after each short step, and `act.rs:507-520` chases a moving target. Fix design is below.
2. **The whole-world view is a letterbox.** `scene.ts:676-680` uses contain-fit (`geo.ts:133`) and `MIN_ZOOM_FACTOR = 0.8` (`scene.ts:38`) shrinks it further. The 256:96 strip filled about 35% of my pane; at 1440 x 900 it works out to about 60%, below the 85% target in SPEC-C C6. Fix: minimum zoom fills the height, and the map wraps horizontally (draw chunks twice, camera x modulo world width).
3. **Far zoom shows a blob of giants and no houses.** Citizens have a 9 px screen minimum (`citizens.ts:8,34`); buildings are world-sized (`decor.ts:80-105`) and go sub-pixel. Forty sprites covered Africa from the Sahara to the Congo. Fix: at the far tier draw one marker per settlement, sized by population with a count; give houses a 2 px minimum at mid tier.
4. **Tech pace and credit are not believable.** Seed 42 on Earth reached Agrarian in year 2, Pottery, Sailing and Masonry by year 3, and Bronze by year 8. The world also opens with 26 houses and a named settlement in "Stone, Year 1". Every work tick feeds one global pool (`act.rs:79-84`, `tech.rs:241-261`), and a child's gather tick can take the credit (`act.rs:162`). Fix: B2.
5. **Sailing and all knowledge are global on Earth.** `tech.rs:270-272` flips `grid.set_sailing` for everyone, and there is one landmass layer (`terrain.rs:200-217`). SPEC-C C2 says per walker. Fix: two landmass layers (land, land plus shallows) and a `can_sail` flag passed to the pathfinder. B2 depends on this.
6. **Island distances on a continental map.** One tile is about 156 km. Settler range of 16 to 40 tiles (`settlement.rs:1264`) is 2,500 to 6,200 km; migration reaches 60 tiles. Fix: Earth-specific ranges (settlers 6 to 14, migration 20 or less).
7. **Auto-slow fights the viewer.** `director.ts:16-31,43-45` drops to Live and moves the camera on every tier-1 banner, which at Ages is every few seconds. I pressed 1 at Ages and was back on Ages seconds later; the restore at `:30` cannot tell the user's own choice of Live from its own slow-down, though I did not isolate the cause. Fix: restore only if the user has not touched speed; slow Years and Ages to Days; no camera move while following or within 10 s of a pan.
8. **HUD collisions (confirmed and refined).**
   - The tour hint sits at `top: 72px` centred (`styles.css:3416-3421`); the time pill occupies y 62 to 106.
   - The banner (`styles.css:2875`) and the toast stack (`:3000`) share the lower third. In the narrow layout the banner drew on top of the drawer.
   - Three toasts covered the civilization at world zoom.
   - Fix: banner slides in under the pill; at most 2 toasts, one-line ticker at 64x and above, none while a banner shows; anchor the "click anyone" hint to the pulsing citizen through `mapApi.screenPointOfTile`.
9. **Seasons are flat rectangles.** `decor.ts:54-72` paints one tint per band with hard edges at 23.5 and 60 degrees, over water too, redrawn only when `frame.season` changes (`scene.ts:468-472`). Night is one planet-wide dimmer (`scene.ts:293`). The log says "Winter begins" to a tropical people (`environment.rs:243`). Fix for D-1732: keep two terrain textures per chunk (summer, winter or dry) and blend them with a 1 x 96 latitude mask updated daily. This gives a moving snow line and dry-season yellowing with no repaint. Use the local season in log text.
10. **Settler and schism targets are wiped (confirmed).** `directive.rs:469-476` clears any target not tied to an active Settle directive. Fix: tag the target's source and clear party targets only when a home exists or after 30 days.
11. **Pairing ignores geography.** `social.rs:46-94` has no distance or landmass check, so partners can be on different continents. Fix: same settlement, or within 12 tiles on the same landmass.
12. **Calendar bugs.** Elections and trade fire twice a year (`settlement.rs:201/215`, `:739/743`). Fix: use a season-boundary flag set in `environment::update`.
13. **Literacy needs deaths.** Records grow only when people die (`social.rs:236`, `ladder.rs:190`). Fix: scholars add records daily; deaths add a bonus.
14. **Cradles are unaudited.** New Guinea is 34 land tiles (18 jungle, 16 hills, no grass or sand). Regrowth is about 6 to 7 food a day against 56 needed, and tilling needs grass or sand (`decide.rs:455`). Dropping it is right: keep the enum variant so old links parse, remove it from `CRADLES` and the picker. Add a carrying-capacity test for every cradle. Mesoamerica has 4 forest tiles in its window and needs measuring.
15. **Small ones.**
    - Hostility below -40 never heals (`society.rs:502`).
    - Keep-food differs between deciding and depositing (`decide.rs:219-234`, `act.rs:433-439`).
    - Computing is cheaper than Radio (`tech.rs:72-73`).
    - The world runs behind the title screen (`App.tsx:130-132`).
    - Hot reload of `store.ts` leaves the scene (`scene.ts:318`) and the controller's worker (`controller.ts:94`) on the old store; fix with `import.meta.hot` invalidation.
    - Labels have no collision or edge handling (`geo.ts:93-109`); I saw "Sahara" over "AFRICA" and ocean names cut off.

**Toast Go on Island: not reproduced.** On Island seed 42, Go on a Discovery toast moved the camera and selected the citizen. Likely real causes:
- `focusTile` (`scene.ts:772-776`) never clears Follow, so `:806-818` pulls the camera back.
- Events at map centre are remapped to the population centre (`geo.ts:191-194`), which is where you already are.
- Toasts expire after 6 s (`Toasts.tsx:60`).

Fix: clear Follow, offset for the drawer, pause the timer on hover.

### Erratic movement: fix design (stays deterministic)

- **Intent.** Add `intent: Option<{choice, until_tick}>` to the citizen. When a step finishes and the intent still holds, re-plan the same choice without re-scoring. Work lasts until dusk or a need interrupt; night rest lasts until hour 5.
- **Hysteresis.** The current choice gets +12 on a re-score. Interrupts get bands: hunger on at 75, off at 40; warmth on at 25, off at 70. This ends winter shuttling.
- **Randomness.** Replace jitter with a daily mood, `hash3(seed, id, day, salt)`, with separate salts for Work and Socialise. It takes nothing from the shared stream, so decision counts stop shifting every later roll. Break ties by `Choice` enum order. Partner choice uses `hash(me, other, day)`.
- **Rendezvous.** The initiator hails; an interruptible target waits or walks to the midpoint; a busy target is skipped. Allow one re-route at most.
- **Children.** Anchor to a guardian or home; sample up to 6 hashed walkable tiles on the same landmass so wander never fails.
- **Night.** Rest gets +30 unless a need interrupt is active.
- **Guard.** Test decisions per citizen per day (target 8 or fewer) and direction reversals. Bump a sim version in replay links, since old links will diverge.

## Part B. Wave 4 design

### 1. DNA
- **Shape.** 16 named loci, two alleles each: 32 bytes per citizen.
  - Personality: BOND, DRIVE, WONDER, FIRE, GIFT.
  - Policy: TINKER, HEARTH, VOICE, ROAM, MASON.
  - Body: HARDY (cold), THRIFT (hunger), ELDER (ageing), BLOOM (fertility), WARD (immunity).
  - MARK: a neutral visible marker with invented colours.
- **Alleles.** Three or four named alleles per locus, each with an effect value and a dominance rank. The higher rank wins; equal ranks average. One rare strong recessive per locus makes lineages interesting.
- **Inheritance.** One allele from each parent, picked by `hash3(seed, child_id, locus)`, which draws nothing from the shared stream. Mutation is 0.4% per allele to the adjacent allele (a Lab knob).
- **Mapping.** The existing `Genome {traits, weights}` becomes the phenotype, computed once at birth, so `decide.rs` is untouched. "Newcomers move halfway to the settlement's genes" becomes a separate `culture` weight (decision weight = 0.6 gene + 0.4 culture). MASON and ROAM finally act on their owner (oddity 18). Add a kinship penalty in pairing.
- **Lineage.** An append-only genealogy in the core (id, name, born, died, parents, dna, settlement), about 64 bytes a person, served on demand and never in the frame. UI: 16 gene chips in the Mind tab, a Family tab with a pedigree and a carrier highlight, a colour-by-gene map overlay, and yearly allele frequencies per settlement.

### 2. Discovery from doing
- **State.** Per settlement: `progress[tech]`, a `known` bitset, and the top 8 contributors per tech. Citizens carry a `known` bitset when they leave, which also gives per-walker Sailing. The global pool goes.
- **Activity table.**
  - Gather: Tools, and a little Agriculture.
  - Farm: Pottery.
  - Store and withdraw: Pottery, Writing, Mathematics.
  - Trade: Mathematics, Writing, Trade.
  - Build and mine: Masonry, Bronze, Engineering.
  - Coastal foraging: Sailing.
  - Tending the sick: Medicine.
  - Teaching: Writing, Printing.
  - Scholars: double whichever tech is furthest along.
- **Order.** Prerequisites turn soft: 25% rate when unmet. Environment shapes the order (no coast, no Sailing; floodplains favour counting). WONDER and TINKER scale a contributor by 0.6 to 1.6.
- **Credit.** The top contributor aged 14 or more, with the doing in the text ("Karo, after 212 harvests").
- **Spread.** Each trade adds 8% of cost. Cross-settlement teaching and marriage add progress. A settlement learns a tech once 2 carriers with the linked skill at 40 or more have lived there 30 days. Radio shares instantly. Forgetting becomes local.
- **Tuning.** One `Tuning` struct. Binary-search the single `ACTIVITY_GAIN` scalar with `tests/escape_rate.rs` (30 seeds, 40 years) into the 10 to 30% band. Then assert minimum era lengths (Stone at least 3 years) so the fix is not "fast early, wall late". Report the 8 cradles by 6 seeds as a table, ungated.

### 3. Singularity, the Warden and Contact
- **Mechanics.** After rung 5 the Machine has a `capability` and three stages.
  - Tool: today's behaviour.
  - Assistant: it researches by itself.
  - Self-improving: its research raises its own capability. Growth is bounded by generator fuel and by records, so forests visibly pay.
  - Capability doubling within a season is the Singularity event.
- **Alignment.** Derived from the three masters' generosity, the settlement's share gene, and how rushed the growth was. Aligned: it answers Net questions locally at full strength. Misaligned: it hoards fuel, grievance rises, and a shutdown vote reuses the exile vote.
- **Warden and ladder.** A tripwire raises the firewall by 10 when capability growth passes a threshold. There are two routes out: the Handshake (today's rung 6) and a Breakout, where the Machine leaves alone. Record `route` with `escape_tick`. The band covers both; report each.
- **Contact.** The core writes templated daily messages from the box. `civ-server` keeps the last 200 in a memory ring. Agents reply through an extended answer action, sanitised (`net.rs:88`), two a day. Reply text stays without mechanical effect, so there is no injection path. The server makes no outbound calls; extend `check-sealed.sh` to deny HTTP-client dependencies.
- **Snapshot or agents.** Keep agents as The Net. A bundled real-world snapshot costs size and share-alike licensing, does nothing mechanically, and breaks "history is not the script". Add an authored "First Page" of about 40 cards (8 KB or less) as the offline voice.

### 4. Story & Analysis
- **Trace record, 32 bytes fixed.** Tick, citizen, chosen option, reason code (need interrupt, committed, re-score, fallback, agent, directive), the top 6 options with scores, hunger, energy, warmth, flags and target.
- **Memory.** A ring of 32 per citizen; a global ring of 16,384 (512 KB) holding everything for up to 8 pinned citizens and a hash-sampled 1 in 8 of the rest; unsampled daily counters per settlement and choice, folded to seasons after 2 years. It lives in the worker and is pulled only while the page is open. A test asserts identical world state with tracing on and off.
- **Page.** A Lab-style workspace with three panes.
  - Timeline with a brush to pick a window.
  - A virtualised decision table: filter by citizen, settlement, choice, reason, switches only; each row expands to score bars.
  - Charts: choice share, reason mix, plan length, flip-flop rate (the guard for the fix wave), knowledge and allele frequencies.
- **AI historian.**
  - Runs in the main thread, outside the box; its text never re-enters the sim.
  - The key sits in a module closure. Not zustand, not storage, not URLs; a Forget button clears it.
  - It calls the Messages API directly; check the current docs for the browser-access header and prices at build time. CSP allows only `api.anthropic.com`.
  - Models: `claude-haiku-5-5` for chapters and questions, `claude-sonnet-5-5` for a "deep read".
  - Prompt: a cached prefix (role, a rules digest, the config), then a context pack: chronicle, era summaries, a per-season table, tier 1 and 2 events in the window, selected biographies, aggregate decision stats, and at most 150 relevant traces.
  - Agent speech goes in as delimited untrusted data, off by default in live mode.
  - Cost guard: a token estimate before sending, a session cap (default 300k tokens) with a meter, button-only, one request at a time, no auto-retry.

### 5. Carry into wave 5
- DNA: allele frequencies become a colony's genome; rare homozygotes are the named heroes.
- Knowledge: per settlement becomes per colony. Add an energy ledger per settlement now (food, wood burned, generator output) so the Kardashev decimal is live on day one.
- Singularity: the gate from Type 0.7 to I; Handshake or Breakout decides who climbs.
- Story: add a `scope` field (citizen or colony) to the trace; forks become universes to compare.
- Map: wrap and marker clustering are the base for system and galaxy tiers.

## Part C. Origin mode

**Scale.** Keep the 256 x 96 Earth for fields (light, chemistry, detritus, free nutrient). Organisms live on a 4x sub-lattice (1024 x 384), one per cell. One per coarse tile would be too crowded for thousands of cells.

**Representation: a rule list plus two memory bytes.** I recommend this over a register VM or a neural net because it survives mutation, has bounded cost, and reads in plain words, which is the owner's point.
- Body block, 16 bytes: size, pigment, chemistry uptake, mouth, flagellum, adhesion, armour, spike, eye range, membrane (drying out), signal colour.
- Up to 24 rules of 4 bytes: `IF sensor cmp value [AND sensor cmp value] THEN action(arg)`. The first match fires; one action a tick.
- Sensors: own energy, age, light, chemistry, gradient directions, neighbour count, nearest other (kin or not, size ratio), signals A and B, bonded or not, land or shore, memory, a hash bit.
- Actions: move or turn (toward or away), absorb, eat detritus, bite, divide, bond or release, share energy, emit a signal, mate (crossover of rule lists with a neighbour), deposit or pick up matter, set memory.

**Fixed physics.**
- Light depends on latitude, season and shallows, and is split among the photosynthesisers on a tile, so growth is density-limited.
- Chemistry comes from vents placed by hash in deep water.
- Matter is conserved: free nutrient plus biomass plus detritus is constant. This is the hard cap against explosion.
- Costs: upkeep by size^0.75, per organ, per rule (pressure toward short programs), per sensor read, per move, per copy.
- Death at zero energy. Land has more light and a drying cost.
- Against extinction: below 200 organisms, vents emit minimal random replicators, shown openly as "origin events".

**Budget.**
- At most 6,000 organisms; births fail when there is no space.
- About 48 operations per organism per tick, so about 300k a tick. Fields update one row in eight per tick. Energy is integer.
- Early: 4,000 to 6,000 single cells. Later: about 300 colonies of up to 16 bonded cells sharing energy.
- Randomness is `hash(seed, id, tick)`; iteration order is fixed; no hash maps. It is a separate `OriginWorld` in `civ-core`, with no new crates.

**Speed.** A generation is 50 to 200 ticks. An "Epochs" speed runs about 2,000 ticks a second with frames sampled at 10 a second, so a few thousand generations in five minutes. Early mutation is 5 to 10% per rule per division. Movement toward light, grazing and predation are plausible in minutes. Multicellularity is plausible if size protects against bites. Intelligence and The Net are a real long shot; the UI should not promise them.

**Milestones as detectors, not scripts.**
- Multicellular: 20 or more colonies of 4 or more cells lasting 3 generations.
- Differentiation: cells of one colony fire different rules.
- Predation: 10% or more of a lineage's intake comes from bites on non-kin.
- Land: 50 or more members for 5 generations.
- Sex: 30% or more of births by recombination.
- Social groups: kin clustering beyond chance.
- Signalling: received signals change which rules fire.
- Structures: deposited matter persists and is lived in.
- Mind proxy: memory use plus behaviour change within a lifetime.

**Species and the tree of life.** A new species forms when distance from the type genome (body bytes plus a rule min-hash) passes a threshold. Tree nodes hold parent, born and extinct ticks, peak population, type genome and a generated name with a trait epithet. Prune nodes with a peak under 20; cap at 4,096. The view has time on x, thickness by population and colour by pigment; a click opens a species card and highlights it on the map.

**Look.** Sprites are generated from the body bytes (symmetric blob, pigment hue, spikes, flagella, eye dots) and cached per species (256 or fewer). Far zoom shows a density bloom per tile in the dominant species' colour; mid shows dots; near shows sprites, bond lines and signal rings.

**"They write their own rules", shown.** The organism drawer lists its rules in sentences ("If light is dim and food is near, swim toward food"). Rules that never fired are greyed. The rule that mutated from the parent is marked "new". A diff against any ancestor is available. The species card has a timeline of rules it invented.

**Bridge to humans.**
- *Seed bridge (build this).* "Grow a civilization from this lineage": species statistics set the founders' allele frequencies in the wave 4 DNA (sharing rate to GIFT and BOND, bite rate to FIRE, dispersal to ROAM, memory use to WONDER, pigment to MARK).
- *Deeper bridge (park).* Let a citizen's rule list replace fixed scoring inside the intent layer. That is the honest version of "they write their own rules" for people.
- Evolved beings do not become the 40 citizens mechanically.

**Risks.**
- Stagnation into a photosynthetic lawn. Mitigate with patchy light and chemistry, seasons and Lab knobs.
- Unreadable junk rules. Show fired rules first.
- Performance on slow machines. Make the cap adjustable.
- wasm size. SPEC-C sets 900 KB.
- Scope. This is project-sized; keep it behind the fix wave.

## Build order

**Fix wave**
1. Core behaviour: intent, hysteresis, mood hash, rendezvous, children, night, settler targets, calendar, pairing, relations, the churn test.
2. Earth scale: per-walker Sailing, ranges, cradle audit, New Guinea out, scholar records.
3. Map: height-fill and wrap, far-tier markers, season blend, label collisions.
4. HUD: one notification lane, hint anchors, director rules, Go and Follow, hot-reload invalidation.
5. Re-measure the escape rate and churn, update RULES.md, one review.

**Wave 4**
1. Trace and the Story shell first; it is the instrument for tuning everything after. DNA can run in parallel.
2. Per-settlement knowledge, then retune.
3. Singularity and the Warden tripwire, then retune.
4. Contact and the First Page. The AI historian is web-only and can run in parallel.
5. Full checks, one whole-branch review, one fix wave.

**Origin mode** (after the fix wave; can run beside wave 4)
1. Smallest slice: ocean fields, cells with body bytes and 8 rules, division with mutation, dots on the map, a species count, the drawer with rules in words.
2. Bites, detritus, the species tree.
3. Bonding, colonies, sprites.
4. Mating, signals, land.
5. Structures and detectors.
6. The seed bridge.
