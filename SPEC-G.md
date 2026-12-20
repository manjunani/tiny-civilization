# SPEC-G: Enhancement wave (depth, agents, story, director, variety, toybox)

Decision D-1755 (2026-12-19). North star: every feature makes the world's story denser, more legible or more
participatory. Standing rules hold: civ-core pure and deterministic; nothing stored on servers or in browser
storage (files and links instead); Freedom mode has no god powers; cost guards and security fixes stay.
Wins over earlier specs where they conflict.

## A. Depth (civ-core)

- **A1 Culture engine.** Motto, taboo and festival become weights on existing decisions: taboo foods are
  refused even in famine (a famine dilemma event), festivals consume surplus and raise bonding, the motto biases
  policy. Culture drifts with migrants; daughter settlements inherit and mutate it. Settlement panel in plain words.
- **A2 Religion and omens.** A belief emerges once a settlement passes population and surplus thresholds, seeded
  from its history (river faith if founded by water, ancestor faith after many deaths, sky faith after a meteor or
  blight). Temple building, priest occupation, holy days, pilgrims, spread by trade and migration, schism when two
  faiths meet. Guide powers are interpreted by citizens as omens.
- **A3 Language drift.** Per-settlement syllable drift applied to new names and to rendered speech between distant
  settlements (intelligibility by distance and time); place names evolve in other settlements' mouths; a translator
  occupation appears with trade.
- **A4 Trade routes and currency.** Complementary surpluses send caravans along visible paths that wear into road
  tiles; barter, then a currency item past a trade-volume threshold, then a market building, prices, merchants,
  rich and poor.
- **A5 Diplomacy and war.** Settlement relation matrix (kinship, trade, grievance); grievance from patch conflicts
  and theft; raids, tribute, marriage alliances, confederation; war is costly; peace festivals.
- **A6 Tech with choices.** Branches with exclusions on top of discovery-from-doing (irrigation vs terraces,
  writing vs oral epic with bards, bronze vs iron path). Discoveries name an inventor and apprentices; knowledge
  held per citizen; a loss event when the last holder dies untaught; bards preserve knowledge as epics.
- **A7 Wonders.** Great Granary, Stone Circle, Lighthouse, Library of 50 records: multi-year builds named after
  the ordering leader, visible phases, ruins after collapse.
- **A8 Disasters and climate.** Floods on river settlements, wildfire in dry season, earthquakes near mountains,
  multi-year droughts, slow climate drift (sea level, desert creep) forcing exodus; levees, firebreaks;
  "New <name>" refoundings.
- **A9 Houses and guilds.** Named houses from lineage, inherited skills, home and goods, apprenticeships by skill
  gap, guilds when five or more share an occupation (elect a master, set a norm). Children of agents inherit a trait
  and a memory of the parent.
- **A10 Herds, nomads, distant cradles.** Seasonal herds; semi-nomadic settlements following them; a distant
  cradle with its own culture spawns around year 20 on Earth; first contact when explorers meet.

## B. Agent-native (civ-core + civ-server)

- **B1 Passport.** At first join an agent may receive a passport: a token signed by the server (HMAC with env
  PASSPORT_KEY; random per boot if unset, so passports last until restart) that the agent holds. It carries past
  lives (world seed, years lived, occupation, friends, how it ended) and titles earned. Presenting it on join gives
  a "stranger who seems to know things" aura and an event. The server stores nothing.
- **B2 Diaries and letters.** A Write action (500 characters max, sanitised) creates diary items and letters,
  delivered by caravan, found after death, read at festivals once Literacy exists, quotable in the chronicle.
  Withdrawn on explicit leave or dormant expiry as other words are.
- **B3 Net questions as ceremony.** Question chosen by leader or priests from settlement needs; countdown; agents
  answer; citizens vote weighted by trust; the chosen answer becomes a policy or culture effect; wrong answers have
  consequences; per-agent reputation (trusted oracle or charlatan).
- **B4 Institutions.** Agents who teach enough followers can found a school, guildhall or temple named after them;
  it outlives them; doctrine is the founder's diary lines, mutated on retelling over generations.
- **B5 Spectator polls.** Timed polls over WebSocket with curated, non-lethal options executed as Guide powers with
  cooldowns and a "the sky has decided" event citizens interpret. Only on servers running Directive mode with
  POLLS=on; per-address vote limits; meteor needs a supermajority and is rare.
- **B6 Agent society.** Agents can partner, co-found households and settlements, form councils, teach each other,
  leave inheritance; agent-agent talk rendered as speech; agent relationships tracked like citizens'.
- **B7 Senses and dreams.** Observe gains sensory lines (smell, sound, weather, overheard fragments); at rest an
  agent receives a dream built from its memories and world state, sometimes containing true distant information.

## C. Storytelling

- **C1 Chronicle 2.0.** Arc detection (rise of a house, famine and recovery, rivalry, a life), chaptered narrative
  with callbacks by entity id, yearly annals and era summaries.
- **C2 Spotlight.** Arc-potential scoring (orphan, prodigy, exile, last of a house); three "lives to watch" with arc
  beats.
- **C3 Nemesis system.** Rivalry score from repeated negative interactions; challenges, theft, duels of words,
  competition for leadership or partner, reconciliation festivals, grudges inherited by houses; agents included.
- **C4 Prophecy.** Priests and bards generate prophecies bound to latent state; a fulfilment checker; citizens
  remember both kept and broken prophecies; belief effects.
- **C5 Memorials and ruins.** Grave tiles, named stones for notable citizens and agents, annual remembrance,
  descendants inherit a memory; dead settlements leave ruins explorers can find.
- **C6 Cards and recap.** Citizen, event, settlement, era and passport cards as 4:5 and 9:16 PNGs from the world's
  own words; the "Previously on" recap becomes a 15-second auto-advancing slideshow from chronicle arcs.

## D. Director and capture (web, with a drama score from core events)

- **D1 Director mode.** A drama score per event and citizen drives an auto-camera that glides to the highest-drama
  place, holds with a lower-third caption and returns; manual input overrides; on by default for live spectators.
- **D2 Highlight auto-edit.** "Make a 30-second reel of the last N years": top-drama events, camera jumps between
  them (local mode re-simulates from seed and commands; live mode uses a client snapshot ring buffer), captions and
  an era card, exported as vertical WebM.
- **D3 Broadcast overlay.** Settlement name plates, population and food ticker, Escape Ladder progress, an "agent
  present" bug, lower-third captions, minimap inset; presets 16:9, 9:16 and clean.
- **D4 Time as storytelling.** Skip to next drama, era bookmarks from the chronicle, slow motion on deaths and
  discoveries, day and night lighting at Live speed.
- Also the capture items from the feedback: snapshot PNG with optional 1080x1920 crop, MediaRecorder record
  30 or 60 s, vertical reel mode with a safe frame, follow-citizen camera with name plate, big event captions,
  jump-to-event from log and chronicle.

## E. Variety

- **E1 Cradle pressures.** Distinct pressures and a scenario question per cradle (Indus flood-recession farming and
  early writing, Andes altitude and terraces, islands seafaring or stagnation).
- **E2 Gentle what-ifs.** Presets echoing history without naming peoples: two rivers one floodplain, a bronze-age
  trade collapse, an island of statues overshoot.
- **E3 Pandemic and first contact.** Infection via trade and caravans, quarantine policy, blame of strangers and
  agents, medicine; contact ceremonies with language garble, gifts and disease shock.
- **E4 Endings.** Exodus, Archive and Quiet endings beside Uplink, Singularity and Breakout, with an ending ceremony
  and epitaph card. The Archive time capsule is a downloadable file a later world can import and dig up.

## F. Toybox (web, nothing stored)

- **F1 Seed gallery** of curated seeds with one-line hooks; import and export a gallery file; share links.
- **F2 World museum**: export an ended world as an exhibit file (map snapshot, chronicle, notable citizens,
  epitaph, ruins) and open exhibit files in a viewer.
- **F3 Achievements** for the watcher, held for the session and exportable/importable as a file.
- **F4 Daily challenge**: seed and scenario derived from the UTC date, deterministic, shareable result card.
- **F5 Lab weirdness**: one-click tournament presets with weirdness scoring and a podium of worlds to open.
- Also from the feedback: Origin milestone cards with auto-slowdown, a progress bar and a skip-with-recap;
  optional WebAudio sound (muted until a gesture); citizen story cards; settlement panel; graveyard and family tree.

## Rounds

1. Feedback fixes (running).
2. Core G1: A1, A3, A7, A9, C3, C4, C5 and the drama score. Web W1: D1, D3, D4, capture items, C2 and C6 panels,
   settlement culture panel, graveyard and family tree, Origin pacing, sound.
3. Core G2: A2, A4, A5, A6, A8, A10, E3.
4. Core G3 and server: B1 to B7, C1, E1, E2, E4. Web W2: D2, F1 to F5, polls UI, endings, visuals for religion,
   trade, roads, diplomacy, institutions, diaries.
5. Retune the escape and Kardashev bands, one review, one fix pass, publish.
