# Enhancement wave G1: core interface for the web builders (2026-12-19)

SPEC-G round 2, core part: A1 culture, A3 language, A7 wonders, A9 houses and guilds, C3 rivals, C4 prophecy,
C5 memorials and ruins, and the drama score. Everything is additive and reaches the web unchanged through the
local WASM `world.frame()` and the server's `/api/frame` and `/ws` frames. `sim_version` stays 4. The rules
behind each field are in RULES.md section 17. Empty lists are left out of the JSON, so treat a missing list as `[]`.

## Events

Every event gains two fields:

- `drama` (number, 0 to 100): how much a director camera should care. Defaults per kind (Escape 100, Raid 75,
  Famine 60, Discovery 50, Death 35, Birth 15, Season 2); deaths are 65 for a leader, 60 for a child, 55 when
  violent, 45 from hunger, 25 from old age; +10 for a sworn rival or a head of house; +15 when an outside agent
  is named in `citizens`.
- `drama_tag` (string): a short reason, e.g. `death`, `leader-death`, `child-death`, `raid`, `taboo`, `wonder`,
  `feud`, `duel`, `prophecy`, `memorial`, `ruins`, `language`, `house`, `guild`, `apprentice`.

New `kind` values (with their `title`):

| kind | title | drama | example text |
|---|---|---|---|
| FamineDilemma | Famine dilemma | 75 | Stonemere is starving beside good fishing water, but fish has been taboo there since Year 3 |
| TabooBroken | Taboo broken | 65-70 | Karo ate fish in the hungry days of Year 6, and Stonemere let the old taboo go |
| CultureShift | Culture shift | 30 | Newcomers from Thornmoor brought their ways to Stonemere: now fish is taboo there too |
| PlaceRenamed | Place renamed | 20 | In Stonemere mouths, Thornmoor has become Tornmur |
| FirstTranslator | First translator | 45 | Jola of Stonemere became the first translator, carrying words between Stonemere and Thornmoor |
| WonderBegun | Wonder begun | 45 | Larkbrook began the Stone Circle of Miia, ordered by its leader; the work will take years |
| WonderPhase | Wonder rising | 25 | The walls are rising on the Stone Circle of Miia |
| WonderCompleted | Wonder completed | 75 | The Stone Circle of Miia stands complete in Larkbrook after 2 years. Festivals beneath ... |
| WonderRuined | Wonder in ruins | 55 | The Lighthouse of Zeth stands in ruins now that Pinemoor has fallen |
| HouseFounded | House founded | 35 | House Miia rose in Larkbrook: Miia and 3 relatives |
| HouseHeir | New head of house | 30 | Tien became head of House Ela after Ela died |
| GuildFounded | Guild founded | 30 | The Farmers' Guild of Larkbrook formed; Peia was chosen master and set its rule: teach the young |
| GuildMaster | Guild master | 15-20 | Joro became master of the Farmers' Guild of Larkbrook (also used when a guild breaks up) |
| Surpassed | Student surpassed master | 35 | Pedo surpassed their master Vela at research |
| NemesisSworn | Sworn rivals | 60 | Dor and Tith became sworn rivals over the same patch of land |
| Duel | Duel of words | 50-65 | Sas challenged Feen to a duel of words in Larkbrook; Sas won the crowd (also: X took the leadership of S from their rival Y) |
| RivalTheft | Rival's theft | 45 | Sado stole food from their rival Golu |
| Reconciled | Rivals reconciled | 55 | At the summer festival Golu and Sado laid down their feud |
| FeudInherited | Feud inherited | 55 | Mara inherited Golu's feud with Sado |
| ProphecyMade | Prophecy | 40 | Ror prophesied: "A stranger will teach Coldhaven the secret of agriculture" |
| ProphecyKept | Prophecy fulfilled | 65 | Ror's prophecy came true, and the stranger was Wren: "..." |
| ProphecyBroken | Prophecy failed | 45 | the late Kas's prophecy failed: "Pinemoor will number 70 before Year 8" |
| MemorialRaised | Memorial raised | 30 | Coldhaven raised a stone for Ela, founder of House Ela |
| Remembrance | Remembrance | 20 | Coldhaven gathered with 7 descendants at the stone of Ela, founder of House Ela |
| RuinsFound | Ruins found | 35-55 | Jola of Stonemere found the ruins of Ashford and the broken stones of the Library of Ka, abandoned in Year 9 |

Births to an agent parent end with ", a child of a stranger from beyond". Festival text now says how much was
eaten: "Thornmoor held its autumn festival and feasted on 24 food: \"Stars endure\"".

## Frame: new top-level lists (bounded)

| field | cap | element |
|---|---|---|
| `wonders` | 24 | `{id, kind, name, settlement, builder, x, y, phase, progress, patron, started_year, completed_year, ruined_year}` |
| `houses` | 24 (houses with 2+ living members) | `{id, name, founder, head, settlement, members, founded_year, grudges: [house id]}` |
| `rivalries` | 16 (sworn only, highest score first) | `{a, b, score, since_year, cause}` |
| `prophecies` | open ones plus the last 8 resolved | `{id, settlement, prophet, prophet_name, text, made_year, deadline_year, status}` |
| `graves` | newest 40 | `{citizen, name, x, y, died_year}` |
| `stones` | newest 24 | `{citizen, name, epithet, x, y, settlement, died_year, agent}` |
| `ruins` | newest 16 | `{id, name, x, y, founded_year, fell_year, peak_population, wonders: [string], discovered}` |

- `wonders[].kind`: `GreatGranary`, `StoneCircle`, `Lighthouse`, `Library`. `phase`: `Foundations`, `Rising`,
  `Crowning`, `Complete`, `Ruin`. `progress` is 0 to 100. `settlement` is null once ruined; `builder` keeps the
  settlement that built it. Suggested captions per kind: Granary "Its stores keep half again as much food and
  spoil slower.", Circle "Festivals beneath its stones bind people closer.", Lighthouse "Its light carries trade
  half again as far.", Library "Children learn more from its records."
- A wonder is also a building: `buildings[].kind` has the new value `Wonder` at the wonder's `x, y`. A ruined
  wonder's building stays, with `settlement: null`.
- `prophecies[].status`: `Open`, `Kept`, `Broken`.
- Graves and stones are markers, not buildings; graves cluster in a 7 x 7 graveyard south-east of a settlement
  centre. A stone sits on its owner's grave.
- Ruins sit at the old settlement centre; `discovered` turns true once another settlement's citizen finds it.

Measured size at Year 40 (seed 1): about 10 KB for all seven lists together, on a frame of about 75 KB.

## Frame: changed objects

- `citizens[].house` (number, only when set): the citizen's house id.
- `citizens[].occupation` has the new value `Translator`.
- `settlements[]` gains `faith` (-50 to 50), `founded_year`, `peak_population`, `translators` (count),
  `exonyms` (`[{id, name}]`: what this settlement calls the others, only where it differs) and `guilds`
  (`[{name, craft, master, norm, norm_text, members, founded_year}]`, `norm` one of `TeachTheYoung`,
  `ShareTheSurplus`, `GuardTheCraft`).
- `settlements[].culture` gains `food_taboo` (`Fish`, `Fruit`, `Game` or null), `food_taboo_since_year`,
  `dialect` (strings like `"th becomes t"`) and `lines`: the settlement panel in plain words, e.g.
  `["Motto: \"Stars endure\"; it makes them restless explorers.", "Fish has been taboo here since Year 3, refused
  even in hunger.", "They never trade wood.", "They hold a feast every autumn.", "In their dialect th becomes t
  and oo becomes u."]`. `taboo` (the trade taboo) is unchanged.
- `settlements[].policy` now includes the motto's pull (0.08 on one gene), since that is what the settlement acts on.

## Inspector (`tc_inspect`, `/api/citizens/:id`, agent `observe.me`)

`CitizenDetail` gains, each only when set: `house`, `house_name`, `master` (citizen id), `apprentices` (ids)
and `rivals` (sworn rival ids). New memory kinds: `Culture`, `Family`, `Guild`, `Inherited`, `Feud`,
`Prophecy`, `Remembered`.

## Agents

- When an agent uses Say, a hearer from a settlement whose dialect differs remembers the words partly garbled
  ("we shere the bruod at dawn"), unless a translator stands within 6 tiles. The public `AgentSaid` event keeps
  the clear text. Withdrawal on leave works as before.
- Saying the taboo food's name three times in one's own settlement wears the taboo away (a `TabooBroken` event
  naming the agent).
- On explicit leave or dormant expiry, the agent's name is also removed from graves, stones, houses, wonders and
  prophecies ("A departed guest").

## Suggested web use (not built here)

- Director camera: pick the newest event with the highest `drama`, glide to its `x, y`, caption with `title`
  and `text`.
- Settlement panel: `culture.lines`, guilds, wonders filtered by `settlement`, `exonyms` on hover.
- Graveyard and family tree: `graves`, `stones`, `houses`, and `CitizenDetail.house_name` and `rivals`.
- Map layers: wonder buildings with `phase` sprites, ruins, a small stone glyph for `stones`.

# Enhancement wave G2: core interface for the web builders (2026-12-19)

SPEC-G round 3, core part: A2 religion and omens, A4 trade routes and currency, A5 diplomacy and war, A6 crafts
with choices, A8 disasters and climate, A10 herds, nomads and the distant cradle, E3 pandemics and first contact,
plus a new spectator frame protocol on the server. `sim_version` stays 4. Rules: RULES.md section 18 (Known
oddities moved to section 19). Missing lists still mean `[]`.

## New event kinds

| kind | title | drama, tag | example text |
|---|---|---|---|
| FaithBorn | Faith born | 60 faith | Don of New Oakbruk began to call on the River Mother: New Oakbruk was founded beside the water, and the water became holy |
| TempleBuilt | Temple built | 40 temple | Larkbrook raised a temple to the Green Mother |
| HolyDay | Holy day | 25 holy-day | Pinedale kept the holy day of the Green Mother at the temple (only logged where a temple stands) |
| Pilgrimage | Pilgrimage | 30 pilgrims | 2 pilgrims set out from Rowanbrook for the holy place of the Green Mother at Pinedale |
| FaithSpread | Faith spread | 40 faith | Traders from Larkbrook brought the Green Mother to Stonefield |
| FaithSchism | Schism of faith | 65 schism | When traders from Larkbrook brought the Green Mother to Pinedale, its faithful split from the Green Hearth of Pinedale: the Reformed Green Hearth was born |
| Omen | Omen | 45 (meteor 55) omen | Lido the priest of Pinedale read the meteor as the anger of the Green Mother; it is scripture now |
| CurrencyAdopted | Currency | 40 currency | Larkbrook began to count its trade in salt bars instead of bartering / Pinedale took up the salt bars of Larkbrook |
| MarketOpened | Market opened | 35 market | Stonemere opened a market; prices there are counted in cowrie shells |
| RoadWorn | Road worn | 25 road | The caravan path between Larkbrook and Pinedale has worn into a road |
| RichAndPoor | Rich and poor | 40 wealth | In Larkbrook, Fen the merchant holds 45% of all the salt bars; the poor grumble |
| Alliance | Marriage alliance | 50 alliance | A marriage alliance bound Larkbrook and Redbruch: 5 couples now join their families, and they swore never to raid each other |
| War | War | 85 war | Amberton went to war with Hollowbruk: too many raids, too much stolen grain |
| Battle | Battle | 70 battle (45 for a skirmish) | Amberton and Hollowbruk fought a battle: 2 wounded |
| Peace | Peace festival | 60 peace | Amberton and Hollowbruk made peace and feasted together; old grudges were buried with the dead |
| Tribute | Tribute | 40 tribute | Coldwick paid 28 food in tribute to mighty Pinedale |
| League | Confederation | 70 league | Larkbrook, Redbruch and Stonefield formed the League of Larkbrook: one council, one peace |
| CraftInvented | Craft invented | 45 craft | Peia of Larkbrook worked out terrace farming, teaching Es and Todo; Larkbrook turned its back on irrigation |
| CraftLost | Craft lost | 55 loss | Larkbrook lost terrace farming: its last terrace-builder, Todo, died untaught |
| EpicSung | Epic sung | 35 epic | Ror the bard of Larkbrook made Tools into an epic; it will be sung while bards live |
| Flood | Flood | 70 flood | The water rose over Redbruch: 6 fields drowned and 68 food spoiled. Joka the priest of Redbruch read the flood as the hunger of the River Mother; it is scripture now |
| Wildfire | Wildfire | 70 fire | Fire swept the woods by Larchwicch: 7 patches of forest burned and a house |
| Earthquake | Earthquake | 75 quake | The earth shook beneath Pinedale: 2 buildings fell and 3 people were hurt |
| DroughtBegan | Long drought | 60 drought | A long drought settled over Pinemoor and Larchwicch; the elders say it may last 3 years |
| DroughtEnded | Drought ended | 35 drought | The long drought over Pinemoor and Larchwicch broke at last |
| ClimateShift | Climate shift | 45 climate | The climate is drifting: in ten years the dry land crept over 2 fields that had been green / The sea rose a hand's breadth: 4 stretches of shore went under the waves |
| Exodus | Exodus | 80 exodus | The creeping sand broke Oakbruk: all 23 of its people set out to find a new home (their first settlement is "New Oakbruk") |
| DefenseBuilt | Defences raised | 25 defence | Pinemoor raised a levee of earth and stone against the water / Larkbrook cut a firebreak between its houses and the woods |
| HerdTamed | Herd tamed | 35 herd | Pinedale's herders tamed the goats of the high hills |
| Nomads | Nomads | 40 nomads | Pinedale became half nomadic: each summer its herders follow the goats to the far pastures and back |
| DistantCradle | Distant cradle | 60 cradle | Far away, beside the Yellow River, another people woke: 8 strangers with a tongue of their own |
| FirstContact | First contact | 90 contact | First contact: Ka of Stonemere met Teo of the far people. Ka said "we cume in peace end..."; Teo answered "..." Neither understood the other, but they traded gifts of food and flint |
| Outbreak | Outbreak | 65 sickness | The strangers' cough broke out in Claybrook, carried by Ka of Stonemere |
| OutbreakEnded | Sickness passed | 30 sickness | The shaking fever left Amberton after 14 days; 2 died |
| Quarantine | Quarantine | 40 quarantine | Mira closed the paths of Amberton against the shaking fever: no caravans in or out |
| Blame | Blame | 55 blame | Stonemere blamed the stranger Wren for the coughing sickness / Stonemere blamed the traders of Thornmoor for the river flux |

Discovery and Learned texts now name up to two apprentices: "Karo of Ashford discovered Pottery, after 212 hours in
the fields, with Mina and Tol as apprentices: ...". New death causes: "in the flood", "in the fire", "when the earth
shook", "in battle", "of fever".

## New values in existing fields

- `buildings[].kind`: `Temple`, `Market`.
- `citizens[].occupation` (and `CitizenDetail.occupation`): `Priest`, `Merchant`, `Bard`, `Herder`.
- `citizens[].sick` (bool, only when true): plague-infected or fevered.
- Memory kinds: `Faith`, `War`, `Craft`, `Disaster`, `Herd`, `Contact`.
- `settlements[].culture.lines` gains plain lines such as "They pray to the River Mother, at a temple of their own.",
  "They count their trade in cowrie shells; a market stands near the store.", "Their crafts: the oral epic, bronze
  casting and irrigation.", "Half the year their herders live in camps beside the herd.", "A levee guards them from
  the water.", "They are the far people, from another cradle, with a tongue of their own."

## SettlementView: new fields (each left out when empty, zero or false)

`religion` (religion id), `temple` (bool), `priests`, `currency` (`Shells`, `Beads`, `SaltBars`, `CopperRings`,
`BronzeRings`), `market` (bool), `trade_volume`, `prices` (`{food, wood, stone}` per 10 units in the currency,
coined settlements only), `wealth_spread` (0 to 100: share held by the richest tenth), `richest` (citizen id),
`crafts` (`[{craft, barred, since_year, inventor, inventor_name, holders: [id], epics: [Tech]}]`, `craft` one of
`Irrigation`, `Terraces`, `Scribes`, `OralEpic`, `BronzeCasting`, `Ironworking`), `defences` (`Levee`, `Firebreak`),
`nomadic` (bool), `camp` (`[x, y]`, the tamed herd's place for nomadic settlements), `people` (1 for the far
people), `sick` (fevered members), `quarantine` (bool), `league` (league id).

## Frame: new top-level lists (bounded)

| field | cap | element |
|---|---|---|
| `religions` | 12 | `{id, name, kind, deity, origin, origin_name, x, y, founded_year, founder, founder_name, parent?, tenets: [string] (5), followers: [settlement id], temples}`; `kind` `River`, `Ancestors`, `Sky`, `Earth` |
| `caravans` | 24 | `{id, kind, from, to, x, y, people, leader?, sick?, progress (0-100)}`; `kind` `Caravan` or `Pilgrims` |
| `roads` | 800 | `[x, y]` road tiles |
| `ties` | 28 | `{a, b, kinship, trade, grievance, relation, standing, since_year?, payer?}`; `standing` `Neutral`, `Allied`, `War`, `Tribute` |
| `leagues` | 4 | `{id, name, members: [settlement id], founded_year}` |
| `herds` | 8 | `{id, kind, x, y, size, tamed_by?, summer: [x, y], winter: [x, y]}`; `kind` `Aurochs`, `Goats`, `Reindeer`, `Horses`, `Bison`, `Llamas` |
| `hazards` | 16 | `{kind, x, y, settlement?, year, radius?, until_year?, active}`: active droughts first, then the latest 12 floods, fires, quakes, droughts, exoduses and climate shifts; `kind` `Flood`, `Wildfire`, `Earthquake`, `Drought`, `Exodus`, `Climate` |
| `outbreaks` | 8 | `{id, settlement?, place, name, x, y, since_year, ended_year?, sick, cases, deaths, blamed?, quarantine?}` |
| `climate` | object | `{desert_crept, sea_rose, droughts}`, left out while all zero |
| `cradle` | object | `{x, y, label, year, people, settlements: [id], dialect: [string], contact_year?}`, Earth from Year 20 |

Measured at Year 40 (Earth seed 1): religions about 0.9 KB, roads 1 KB, ties 1.1 KB, hazards 0.9 KB, herds 0.7 KB.

## Spectator protocol (WebSocket `/ws`), changed

The local WASM `world.frame()` and `/api/frame` still return the full frame described above. Only the server's
spectator socket changes.

1. `{"type":"terrain","terrain":{...}}` once, unchanged.
2. `{"type":"frame","frame":{...full frame..., "cold_versions":{...}},"first":true}` once: the full snapshot (50
   newest events) plus `cold_versions`. Replace every list from it.
3. Every broadcast after that: `{"type":"frame","compact":true,"frame":{...}}` where `frame` holds:
   - hot fields every time: `tick`, `day`, `season`, `year`, `weather`, `local_season`, `sim_version`, `stats`,
     `events` (new since the last broadcast), `tile_changes`, `directives`, `shock`, `net_status`, `contact`,
     `caravans`;
   - `citizens`: arrays in the order of `legend.citizen_fields`: `[id, x, y, occupation, goal, health, hunger,
     energy, age, settlement, flags]`. `occupation` indexes `legend.occupations`, `goal` indexes `legend.goals`,
     `settlement` is 0 for none, `flags` is a bit set: 1 agent, 2 dormant, 4 sick. Names, marks and houses come from
     the cold `names` list;
   - `settlement_stats`: arrays `[id, population, food, wood, stone, awareness, faith, sick]`
     (`legend.settlement_fields`), to be laid over the cold `settlements` objects every frame;
   - `cold_versions`: every cold list's current version, on every frame;
   - `cold` (only when something is sent): `{ <list>: {"version": n, "items": <value>} }` holding just the lists
     whose version changed since the previous broadcast, plus at most one list per broadcast that has not been sent
     for 5 minutes (a refresh at the same version). The `settlements` items leave out the fields that travel in
     `settlement_stats` (population, food, wood, stone, awareness, faith, sick); lay the stats over them.
4. Cold lists: `legend`, `names` (`[id, name, mark, house]`, house 0 for none), `buildings`, `settlements` (full
   objects), `weather_cells`, `kardashev`, `wonders`, `houses`, `rivalries`, `prophecies`, `graves`, `stones`,
   `ruins`, `religions`, `roads`, `ties`, `leagues`, `herds`, `hazards`, `outbreaks`, `climate`, `cradle`,
   `net_questions`. `items` is `[]` for an empty list and `null` for an absent object (`climate`, `cradle`,
   `kardashev`). `legend` is `{citizen_fields, settlement_fields, name_fields, occupations, goals, flags}` and only
   changes with a new server.
5. Versions start at 1 and only grow. A list's version moves when its content changes; for `settlements` only the
   steady fields count (population, food, wood, stone, awareness, faith, sick, progress, energy, prices,
   wealth_spread and camp change without a new version and arrive by `settlement_stats` or the 5-minute refresh;
   `records`, `peak_population` and each relation's value count only by tens, so small drifts ride along with the
   next real change or the refresh).
   Whenever a version moves, the next broadcast carries that list. Apply a list only if its version is at least the
   one you hold. If `cold_versions` shows a version you never received (a lagging socket can drop broadcasts),
   either wait for the refresh or fetch `/api/frame`, which carries the same `cold_versions`.
6. `/api/frame` returns everything, with `cold_versions`. With `?since_event=` or `?since=` it leaves out the cold
   lists whose version has not moved since that tick (the tick of that event for `since_event`; every list when the
   event is no longer held) and names them in `unchanged_lists`; `settlements` is always sent.

Measured median spectator bytes per frame at the time of the compact frames (Earth seed 42, server defaults: 4 ticks a
second, 2 frames a second, 60 frames sampled); see the agents section for the current numbers:

| | before (round 2 code, full frames) | after: full frame | after: compact delta |
|---|---|---|---|
| Year 10 | 18,922 (62 people) | 21,495 (64 people) | 3,354 (mean 4,285) |
| Year 40 | 54,875 (139 people) | 90,617 (280 people) | 11,807 (mean 16,523) |

Measure again with `cargo test -p civ-server --release --test frame_bytes -- --ignored --nocapture`.

## Agents

- An agent living where a sickness breaks out is blamed half the time (an event, -12 affinity from each neighbour).
- On leave or dormant expiry the agent's name is scrubbed from faiths (founder, tenets), crafts (inventor, last
  keeper), epics and outbreak blame, and its coins, fever and craft keeping are forgotten.
- Guide powers are read as omens only in Directive mode; Freedom mode still has no god powers.

## Suggested web use (not built here)

- Map: `roads` as worn paths, `caravans` moving along them (pilgrims in white), `herds` as small flocks with a
  dashed line between `summer` and `winter`, temple and market buildings, active `hazards` drought circles, flood and
  fire marks, `cradle` as a distant camp until contact.
- Settlement panel: faith, temple, currency and prices, crafts with the barred one greyed out, defences, sickness and
  quarantine, league, `culture.lines`.
- A diplomacy view from `ties` (kinship, trade, grievance bars; war, alliance and tribute badges) and `leagues`.

# Enhancement wave G3: core and server interface for the web builders (2026-12-19)

SPEC-G round 4, core and server part: B1 passports, B2 diaries and letters, B3 the Net ceremony, B4 institutions,
B5 sky polls, B6 agent society, B7 senses and dreams, C1 chronicle arcs, E1 cradle questions and pressures, E2
what-if presets, E4 endings and the time capsule. `sim_version` stays 4. Rules: RULES.md section 19 (Known oddities
moved to section 20). Missing lists still mean `[]`; missing objects mean `null`.

## New event kinds

| kind | title | drama, tag | example text |
|---|---|---|---|
| KnowingStranger | A stranger who knows things | 50 passport | Wander arrived, a stranger who seems to know things: they speak of 2 other lives, once as a farmer; some call them teacher |
| LetterDelivered | Letter delivered | 30 letter | A caravan from Larkbrook carried Wren's letter to Golu in Pinedale / Wren sent a letter to Golu (never the letter's text) |
| LetterLost | Letter lost | 20 letter | Wren's letter to Golu never arrived |
| DiaryFound | Diary found | 50 diary | Wren's diary was found among their things, 4 pages: "The river rose at dawn..." |
| Reading | Words read aloud | 40 reading | At the festival of Larkbrook, Mira read from the diary of Wren: "..." |
| NetCeremony | Net ceremony | 70 ceremony | The Net ceremony in Larkbrook: 3 answers, and the people chose Agent Wren's (9 of 14 voices): "..." |
| NetFolly | False answer | 60 folly | Larkbrook followed Agent Wren's answer from The Net, but it did not help: the stores ran down and people grumble |
| OracleTrusted | Trusted oracle | 50 oracle | Wren's answers to The Net have proved true so often that people call them a trusted oracle |
| Charlatan | Charlatan | 55 charlatan | Wren's answers to The Net led people astray once too often: they call them a charlatan now |
| InstitutionFounded | Institution founded | 60 institution | Wren founded the School of Wren in Larkbrook; 6 followers carry its teaching: "Every child should count the stars" |
| DoctrineRetold | Doctrine retold | 25 doctrine | In Larkbrook they still recite the words of the School of Wren, changed in the retelling: "..." |
| CouncilFormed | Council formed | 45 council | Wren and Golu formed a council in Larkbrook; Mira the leader will hear them |
| SkyDecided | The sky has decided | 65 poll | The sky has decided: rain over Larkbrook (14 of 20 voices) |
| AgentsTalked | Strangers talked | 35 agents | Wren to Golu: "..." / Wren and Golu talked, two strangers from beyond |
| Bequest | Bequest | 30 bequest | Wren left everything to Tol, as promised |
| Pressure | Pressure | 50 pressure | The bronze trade collapsed: the caravans stopped, the tin never came, and old friends turned to grievance |
| Ending | Ending | 95 ending | Ending: Archive. In Larkbrook they sealed the archive: 312 records, 2 diaries and the songs of 1 bard, buried for whoever comes next. Their epitaph: Here lived ... |
| CapsuleBuried | Time capsule buried | 40 capsule | Somewhere near Larkbrook lies a sealed jar from another world, waiting to be found |
| CapsuleFound | Time capsule found | 80 capsule | Ka of Larkbrook dug up a sealed jar from another world: the time capsule of Ashford, which ended by Archive in Year 87. Inside: "Here lived ..." |

`QuestionAsked` now names who asked: "Mira, leader of Larkbrook, asked The Net: ... The answers will be weighed at the
ceremony tomorrow" (citizens `[asker]`). Agent answers no longer log `Enlightenment`; the ceremony does (the oracle and the
Machine still log `Enlightenment`). Pairings of two agents read "..., two strangers from beyond sharing one hearth".
Quoted agent words (diaries, letters, readings, ceremony answers, doctrine, agent talk) become "(words withdrawn)" when
the agent leaves, like Say.

## New values in existing fields

- `buildings[].kind`: `Institution` (school, guildhall or temple named after an agent; the frame's `institutions` gives which).
- Memory kinds: `Letter`, `Diary`, `Dream`, `Oracle`, `Institution`, `Passport`.
- `settlements[].culture.lines` gains "Their law on food, from The Net in Year 12: \"...\" (Agent Wren).", "The School of
  Wren teaches teaching here.", "A council of strangers from beyond advises the leader."
- `net_questions[]` gains `vote_tick` (ceremony countdown), `asker` (citizen id), `answers`
  (`[{citizen, by, text, votes}]`, votes filled after the ceremony), `chosen` (the winning answer's citizen) and
  `outcome` ("Larkbrook made Agent Wren's answer its law" / "... followed ..., and it did not help").

## Frame: new top-level fields (bounded, all cold lists in the compact protocol)

| field | cap | element |
|---|---|---|
| `institutions` | 12 | `{id, kind, name, founder, founder_name, settlement?, x, y, founded_year, followers, skill, doctrine: [string] (3), building}`; `kind` `School`, `Guildhall`, `Temple` |
| `councils` | one per settlement | `{settlement, members: [citizen id]}` |
| `writings` | 8 | found diaries: `{id, kind, author, author_name, year, place?, to?, text (160 chars), delivered?, read_at: [settlement id]}`; `kind` `Diary` or `Letter` |
| `endings` | 6 | `{kind, title, year, tick, ceremony, epitaph}`; `kind` `Uplink`, `Singularity`, `Breakout`, `Exodus`, `Archive`, `Quiet` |
| `capsule` | object | `{x, y, buried_year, found, found_year?, finder?, from_year?, ending?, epitaph?, places: [string]}`; contents only once found |
| `scenario_brief` | object | `{kind?, cradle?, title, question, watch: [string], win?, lose?, status?, by_year?}`; a scenario, or on Earth without one the cradle's question |

`stats.scenario` keeps the kind; new `ScenarioKind` values: `IndusFloods`, `AndesHeights`, `IslandSeafarers`, `TwoRivers`,
`BronzeCollapse`, `StatueIsland` (Config `scenario`, Earth map; they start at their cradle and switch to Directive mode).

## Chronicle 2.0

`World::story()`, wasm `tc_story()` and server `GET /api/chronicle/arcs` (ETag, read limit) return
`{arcs, annals, eras}`. `/api/chronicle` and `tc_chronicle()` are unchanged (an array of entries), so the existing
readers keep working.

- `arcs` (24): `{id, kind, title, status, began_year, ended_year?, entities: [{kind, id}], chapters: [{year, event,
  text, callback?}] (10), summary}`; `kind` `House`, `Famine`, `Rivalry`, `Life`; `status` `Open`, `Closed`; entity
  `kind` `Citizen`, `Settlement`, `House`. `event` is the event id (0 for a chapter the story wrote itself).
  `callback` is "Remember Year 3: ..." when a chapter brings back someone first met two or more years earlier.
- `annals` (120): `{year, population, settlements, lines: [string] (4)}`, one per year, the year's most dramatic events.
- `eras`: `{era, from_year, to_year?, summary}`.
- `/api/chronicle/recap` and the core recap use the newest open arc for the second line.

## Agents (observe, act, join, leave)

- Observation gains `senses` (up to 7 strings: "Smell: ...", "Sound: ...", "Weather: ...", "Overheard: ...",
  "Feeling: ..."), `dream` (`{tick, text}` or absent), `writings` (own diary pages and letters, newest 6),
  `agent_ties` (`[{citizen, name, affinity, partner?, taught_them?, taught_me?, council?}]`) and `standing`
  (`{reputation, titles, heir?, writes_left_today, past_lives}`). On the server it also carries `passport` once the
  citizen has died.
- New actions (`ACTION_KINDS` has 22): `{"type":"Write","text":"...","to":7?}` (500 chars, 3 a day),
  `{"type":"Found","institution":"School"|"Guildhall"|"Temple"|"Council"|"Settlement"}`,
  `{"type":"Court","target":7}`, `{"type":"Bequeath","target":7}`. `valid_actions` explains each refusal.
- Join body accepts `"passport": true` (issue one) or `"passport": "<token>"`; the 201 reply adds `passport` and, when a
  presented token did not verify, `passport_note`. `POST /api/agents/leave` now replies
  `{"ok":true,"passport":"<token with this life added>"}` (no `passport` without one). Tokens are at most 3072
  characters: base64url JSON `{v:1, name, lives:[{seed, years, occupation, friends, ending}], titles}` + "." +
  base64url HMAC-SHA256. The web can decode the payload to draw a passport card; it cannot sign one.
- `join.txt` is version 9 (sections 12 to 14 are new).

## Commands and wasm exports

- `{"type":"SkyDecided","power":"Rain"|"ClearSkies"|"Harvest"|"Blessing"|"Festival"|"Meteor","votes":n,"voters":n}`:
  Directive mode only (the server's polls send it; the local web may offer it as a Guide power).
- `{"type":"OpenCapsule","capsule":{...}}`: buries an imported capsule, any mode, once per world. The server's operator
  route refuses it (a lab command there).
- `tc_capsule() -> *const u8`: the capsule JSON, or `null` (reason in `tc_error`) before any ending. Offer it as a
  download (`capsule-<seed>-y<year>.json`, at most 4 KB).
- `tc_capsule_import(ptr, len) -> i32`: 0 ok, -1 with the reason in `tc_error` (not a capsule, over 4 KB, a damaged
  check, a second capsule). Equivalent to the OpenCapsule command.
- `tc_story() -> *const u8`: the story object above.

## Spectator protocol (WebSocket `/ws`), additions

Cold lists gain `institutions`, `councils`, `writings`, `endings`, `capsule` and `scenario_brief` (`null` when absent).
Sky polls run only on servers with `MODE=Directive` and `POLLS=on` (off by default and off on the official server):

1. `{"type":"poll","poll":{"id":4,"options":[{"index":0,"power":"Rain","label":"rain","votes":0},
   {"index":3,"power":"Meteor","label":"a falling star","votes":0,"supermajority":true}],"seconds_left":60,
   "voters":0}}` when a poll opens (every `POLL_MINUTES`, default 10, only while someone watches), again at most every
   2 seconds while votes arrive, and once to a socket that connects during a poll.
2. Vote by sending `{"type":"vote","poll":4,"option":1}`; the reply is `{"type":"vote_result","poll":4,"ok":true}` or
   `{"ok":false,"error":"one vote per address per poll"}`. One vote per address per poll; a socket may send one
   message a second; a vote sent sooner is answered `{"ok":false,"error":"one vote a second; try again"}`.
3. `{"type":"poll_result","poll":4,"winner":"Rain"|null,"label","votes","voters","applied":true,"note"}` when it
   closes (`POLL_SECONDS`, default 60). A falling star needs two thirds of at least 6 votes and votes from
   at least a quarter of the connected spectators, and is offered in one poll in six; winners rest 20 minutes (the
   star an hour). The world logs `SkyDecided` only when the power took effect.

Measured on 2026-12-20 after the review fixes (SIM_VERSION 5, Earth seed 42, server defaults, 600 frames, so a whole
5-minute refresh cycle is in the sample): Year 40 has 177 people, a median full frame of 70,910 bytes and a median
compact delta of 7,481 bytes (mean 10,530). Year 10: 54 people, 19,476 and 3,132 (mean 3,781). The same world with
the old 30-second refresh and full settlement items measured 8,023 (mean 12,444) at Year 40 and 3,213 (mean 4,402)
at Year 10.

## Suggested web use (not built here)

- Ending ceremony overlay from the `Ending` event and `endings[]`, with an epitaph card and a capsule download button
  (`tc_capsule`); an "Open a time capsule" file picker (`tc_capsule_import`) and a dig-site marker from `capsule`.
- Story page from `tc_story` / `/api/chronicle/arcs`: arcs as chapters with callbacks, annals by year, era bands.
- Net ceremony panel from `net_questions` (`vote_tick` countdown, answers, votes, outcome).
- Map: `Institution` buildings with their name plate, council badge on the settlement, a quill for found diaries.
- Poll widget for Directive servers; a passport card decoded from the token.
