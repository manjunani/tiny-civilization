# Tiny Civilization: the rules as the code runs them

This rulebook describes what the simulation on `main` actually does. It was written from the Rust source in `crates/civ-core/src/` only. Where the code disagrees with SPEC.md or other docs, the code wins. All numbers use the default world: a 96 x 64 map, 40 citizens and 720 ticks per year.

## 1. Time

- **Tick.** One tick is one hour. Every citizen does one thing per tick, such as one step, one unit of work or one bite of food.
- **Day.** 24 ticks. Night is hours 21 to 4, which is 8 of the 24 hours.
- **Year.** 720 ticks, so 30 days. A citizen's age is counted in these 30-day years.
- **Season.** A quarter of a year: 180 ticks, or 7.5 days. The order is Spring, Summer, Autumn, Winter. Seasons start at midday and midnight in turn. Any rule that counts "days per season" rounds down to 7. The log says "Winter begins" and so on; on Earth it names the local season at the largest settlement and only when that changes, so tropical towns see "The wet season begins" and "The dry season begins".
- **Order inside a tick.** Weather and regrowth, then needs, then decisions, then actions. After that come social life, settlements, directives, technology, the Escape Ladder, the Machine, the day's Kardashev book-keeping (hour 7), The Net, shocks, society, scenarios, migration and trade. Jobs are reassigned at hour 6. Settler parties leave once a year. Ageing, births and deaths come last, then, after an escape, the day's message from the box.

**Weather** is rolled once a day at hour 0. First the current weather may simply stay:

| Weather | Chance it stays |
|---|---|
| Clear | 60% |
| Rain | 50% |
| Storm | 30% |
| Drought | 82% in summer, 30% in winter, 60% otherwise |
| Snow | 65% in winter, 0% otherwise |

If it does not stay, a new weather is drawn by season, as a percentage chance:

| Season | Clear | Rain | Storm | Drought | Snow |
|---|---|---|---|---|---|
| Spring | 55 | 33 | 9 | 3 | 0 |
| Summer | 56 | 16 | 10 | 18 | 0 |
| Autumn | 50 | 30 | 15 | 5 | 0 |
| Winter | 35 | 8 | 12 | 0 | 45 |

Winter starts with Snow, unless someone has pinned the weather. It counts as "cold" when it is Winter, Snow, Storm, a hard-winter shock, or the Climate Shock scenario's longer winters.

**The world map: Island map (Earth map coming).** The map is an island. Height comes from layered noise and drops off near the edges. The lowest 20% of tiles are Water and the next 5% Sand. The top 5% are Mountain and the 8% below them Hills. On the remaining land, the wettest 38% is Forest and the rest Grass. Water and Mountain cannot be walked on. Tiles start with these stocks:

| Tile | Food | Wood | Stone |
|---|---|---|---|
| Sand | 0 to 2 | - | - |
| Grass | 4 to 8 | - | - |
| Forest | 6 to 12 | 30 to 60 | - |
| Hills | 0 to 3 | - | 25 to 50 |
| Mountain | - | - | 60 |

People start in bands: one band per 14 citizens, at least 1 and at most 4, so 2 bands by default. Each band sits on grass with forest and hills nearby, and bands are at least 24 tiles apart. Pathfinding is a plain search over 8 directions, so diagonal steps are allowed.

Where in the code: world.rs, environment.rs, terrain.rs, pathfind.rs

## 2. A citizen

Each citizen has:

- **Needs:** health, energy, hunger and warmth, each from 0 to 100.
- **DNA:** 16 loci with two alleles each, 32 bytes in all (section 7). Each locus has three or four named alleles with an effect and a rank; the higher rank is expressed and equal ranks average. Every locus has one rare strong recessive.
- **Personality:** five traits from 0 to 1, read from the loci BOND (sociability), DRIVE (ambition), WONDER (curiosity), FIRE (aggression) and GIFT (generosity).
- **Policy genes:** five weights from 0 to 1, read from TINKER (research vs food), HEARTH (share vs hoard), VOICE (teach vs work), ROAM (explore vs stay) and MASON (build vs gather). Decisions use 0.6 x the citizen's own genes + 0.4 x their culture, which is the genes of the settlement they live in (or their own, or their mother's, before they settle). The personality and the decision weights make up the genome in the inspector.
- **Body:** HARDY (cold), THRIFT (hunger), ELDER (ageing), BLOOM (fertility) and WARD (immunity), each from 0 to 1 with 0.5 as the usual value (sections 2, 3 and 7).
- **MARK:** a visible colour (Ochre, Slate, Teal, Rose) with no effect.
- Each expressed value gets a fixed hashed nudge of up to 0.08 either way at birth, so siblings with the same alleles still differ a little.
- **Ten skills** from 0 to 100: gathering, farming, building, woodcutting, mining, leadership, research, medicine, trading and teaching. Starting adults get leadership 0 to 30, research 0 to 20, medicine, trading and teaching 0 to 15, and every other skill 5 to 25.
- **Inventory:** at most 30 food, 30 wood and 24 stone. Starting adults carry 4 to 8 food.
- **Relationships:** an affinity from -100 to +100 towards each person they know. Members of the same starting band begin at +5 to +35 towards each other, drawn at random in each direction.
- **Memories:** the last 12 events, with the oldest dropped first.
- **Knowledge:** the set of techs this person knows (section 10). It travels with them.
- **Also:** an occupation, a current goal, and optionally a home, settlement, partner, parents, lineage (up to 6 ancestor ids), faction and grievance.

Starting ages: 80% are 16 to 45, 12% are 55 to 68 and 8% are children aged 6 to 13. A citizen is an adult from age 14 and an elder from age 60.

**Death.** A citizen dies when health reaches 0. Once a day at hour 20, everyone aged 60 or more may die of old age. The daily chance is (age - 58 - shift)² x 0.04%, where ELDER sets the shift from -4 to +4 years: with the usual ELDER that is 0.16% at 60, 5.8% at 70 and 19% at 80. Everyone also has a 0.3% daily chance of falling ill, or 0.1% if they know Medicine, multiplied by 1.4 - 0.8 x WARD; an illness costs 20 to 40 health. A dead body stays in the list for 48 ticks and is then removed, except a dead outside agent's, which stays until the agent is reborn.

Where in the code: citizen.rs, world.rs (spawn_citizen, populate), social.rs (hazards, die, compact)

## 3. Needs, tick by tick

| Need | Change per tick |
|---|---|
| Hunger | +0.8, or +0.6 for children and +0.65 under the Ration rule, times 1.15 - 0.3 x THRIFT. A hard winter multiplies this by up to 1.3. |
| Energy | -0.3 when not resting, -0.5 in a storm. Each step costs another 0.15 and each work tick another 0.25. |
| Warmth | When it is cold and the citizen is away from home: -0.5, or -0.7 in snow, times 1.3 - 0.6 x HARDY, and up to 2 in a hard winter. Otherwise +1.5. |
| Health | Hunger at 100: -0.5. Hunger above 85: -0.1. Warmth below 20: -0.2. Plague: an extra loss (section 11) times 1.3 - 0.6 x WARD. Healing of +0.03 (+0.1 if they know Medicine) plus medicine skill ÷ 2000 applies only if hunger is below 60, warmth is 20 or more and the citizen is not sick. |

Each food eaten removes 14 hunger. A citizen therefore needs about 1.4 food a day, which the Escape Ladder also uses as its daily need.

Where in the code: needs.rs, act.rs (eat, rest, move_step, tire)

## 4. How a citizen decides

A citizen rethinks when their goal is Idle (the last step of a plan is done) or when a need alarm goes off. Each alarm has an on and an off level, so it does not flicker:

| Alarm | On at | Off at | Interrupts unless already |
|---|---|---|---|
| Hunger | hunger 75 | hunger 40 | eating, withdrawing or gathering |
| Tired | energy 8 | energy 30 | resting, eating or heading home |
| Cold | warmth below 25 while it is cold and they have a home | warmth 70 | resting, heading home or eating |

An alarm interrupts only when it switches on. While any alarm is on, the citizen re-scores every option after each step.

A citizen who is migrating keeps walking. They only stop if hunger reaches 90 and they carry food.

**Intent.** When a citizen picks an option they also commit to it for a while:

- **Work, research and exploring** chosen in daytime (hours 5 to 20) last until dusk (hour 21).
- **Rest** chosen at night lasts until dawn (hour 5). A sleeper does not get up before dawn even when fully rested.
- Everything else lasts one plan.

While the intent holds and no alarm is on, the finished step is followed by a new plan for the same option, without scoring anything. If that option cannot produce a plan any more, the citizen scores everything as below.

**Scoring.** Every option that applies gets a score:

| Option | When it applies | Score |
|---|---|---|
| Eat | hunger above 40 (55 under Ration) and carrying food | 60 + hunger |
| Withdraw food | the same, carrying no food, and the storehouse has food | 58 + hunger |
| Forage | the same, carrying no food | 52 + hunger |
| Forage (top-up) | not hungry, carrying fewer than 3 food, hunger above 20 | 34 |
| Rest | energy below 30 | 40 + (100 - energy) |
| Rest at night | night and energy below 95 | 56, +30 when no alarm is on |
| Shelter (go home) | cold, has a home, and warmth below 55 or the cold alarm on | 62 + (55 - warmth), not below 62 |
| Work | always | 45 + 15 x ambition + 10 x work mood (+15 for builders, woodcutters and miners under a Build directive); children always score 30 |
| Deposit | in a settlement, not a Builder, and carrying spare food (and the store has room), 10+ wood or 8+ stone | 50 |
| Socialise | hunger below 60 and energy above 30 | 20 + 35 x sociability + 10 x social mood, +35 Festival, +12 Grow or Peace |
| Research (directive) | Research directive, adult, hunger below 60 | 50 + 20 x curiosity |
| Research (own taste) | adult, hunger below 50, research gene above 0.65, not a Scholar | 30 + 60 x (gene - 0.65) |
| Explore | Explore directive, adult, hunger below 55, energy above 35 | 42 + 20 x curiosity |
| Wander | always | 5 |

**Hysteresis.** The option the citizen chose last time gets +12 when they score again.

**Order and fallbacks.** Options are tried from the highest score down. Equal scores go in the order of the table (Eat first, Wander last). If an option cannot produce a plan (no reachable target, no path), the next one is tried. If all fail, the citizen rests on the spot for one turn.

**Randomness.** Decisions take nothing from the world's shared random stream. Every roll is a hash of the seed, the citizen and the day (or the tick), so one citizen's choice never shifts anyone else's:

- **Moods.** Each citizen has a work mood and a social mood from 0 to 1, fixed for the day and independent of each other.
- **Choosing who to talk to.** Each person within 10 tiles on the same landmass who can be approached is scored as affinity plus 0 to 30 from a hash of the pair and the day. A person can be approached if they stand still, are idle or wandering, or are already coming to talk.
- **Each job's daily roll.** Children split 50/50 between socialising and wandering. Elders teach with a chance of 30% to 70%, set by the teach gene. Scholars research 60% to 90% of the time. Leaders socialise 35%, research 25% and gather 40%. The roll is fixed for the day, so a leader does one of these all day.
- **Wander:** up to 6 hashed spots on land reachable from where the citizen stands. Adults wander 3 to 7 tiles in each direction around where they stand, set by their ROAM gene. Children wander 5 tiles around a parent within 20 tiles, otherwise around home. If no spot works, a child walks back to that anchor.
- **Explore:** up to 6 hashed spots within 24 tiles that nobody has seen yet.
- **Smaller rolls** still use the shared stream: extra affinity when talking (chance equal to sociability), sharing food with a hungry person (chance equal to generosity) and a quarrel memory (5%).

**Meeting someone.** Talking and teaching are a rendezvous, not a chase:

- If the other person is within 1 tile, the conversation starts at once.
- If they are idle or wandering, the talker hails them. Both walk to the midpoint (or the talker walks to them if the midpoint is not usable), and the hailed person waits there, for at most 24 ticks, while the talker is still coming. The hailed person does not talk back on their own; the conversation is the talker's.
- If they stand still at some task, the talker walks to them.
- If the other person has moved when the talker arrives, the talker re-routes once. After that they give up.
- People busy walking somewhere are skipped when choosing whom to talk to. Only an outside agent that names someone can still follow a walker, again with one re-route.

**Night.** With the +30 bonus, resting at night (86) beats work (at most 82 with hysteresis) for nearly everyone, and the intent keeps sleepers in bed until dawn. Citizens within 25 tiles of home walk home first.

**What still makes paths turn:**

- **Short trips.** A gatherer walks out, fills up, walks to the storehouse and back. Each turn at the end of a trip is a reversal.
- **The day.** Most people walk home at dusk and out again at dawn.
- **Interrupts.** An alarm can turn a walker round mid-path, but only when it switches on.
- **Daily job changes.** Jobs are reassigned every morning (section 6). The plan after that follows the new job.

Seed 42 on Earth over two years: about 3.8 decisions per citizen per day (5.5 before the intent rules), and 1.3 direction reversals per citizen per day (1.0 before), most of them the walk home at night that did not happen before. tests/churn.rs keeps decisions at 8 or fewer.

**The decision trace.** Every decision is written down as a 32-byte record: the tick, the citizen, the option taken, why (a need alarm, a held intent, a fresh score, the fallback, an outside agent, or a directive), the six best options with their scores, hunger, energy, warmth, flags (alarms, night, adult, carrying food, a change of option, a flip back within 12 hours) and the target. Each citizen keeps their last 32. A world ring keeps the last 16,384 for up to 8 pinned citizens and for a hashed 1 in 8 of everyone else. Daily counts per settlement and option are kept for everyone and are folded into seasons after two years. The trace only reads the world; a run with tracing off ends in exactly the same state.

Where in the code: decide.rs (needs_decision, score_options, choose, meet, plan_*), act.rs (interact, rest)

## 5. What each action does

| Action | Effect |
|---|---|
| Gather | Each tick adds 0.8 x (1 + gathering ÷ 100) x the tech multiplier (half for children) to a work meter. Each whole point moves 1 food from the tile to the citizen. Gathering skill +0.03 a tick. Taking food wears the tile down (section 11). |
| Chop | 0.7 x (1 + woodcutting ÷ 100) x the tech multiplier per tick, for wood. Stops at 20 wood or after 40 ticks. A forest cut to 0 wood becomes grass. |
| Mine | 0.5 x (1 + mining ÷ 100) x the tech multiplier per tick. Works on a hills tile, or next to a mountain, taking its stone. Stops at 15 stone or after 50 ticks. |
| Farm | Till grass or sand: needs Agriculture and takes 8 - farming ÷ 25 ticks (at least 3). Plant: 4 ticks, not in winter. Harvest a ripe field: 4 ticks for round((18 + farming ÷ 5) x soil quality) food, at least 2. Food that does not fit stays on the tile. Farming skill +0.05 a tick, +1 per harvest. |
| Build a house | Costs 20 wood and 4 stone, or 10 wood and 12 stone with Masonry. Needs 24 build points at 1 + building ÷ 40 per tick, x1.5 with Masonry and x1.5 again with Engineering. The site must be grass, sand or hills, with no building on any of the 8 surrounding tiles, and within 9 tiles of the anchor (a settlement centre, the nearest house within 14 tiles, or where the builder stands). The builder moves in if homeless, along with a homeless partner. Building skill +2. |
| Deposit | At the storehouse: hands over all food except the keep amount, and all wood and stone unless the citizen is a Builder. The keep amount is 8 (4 under ShareFood, 2 under Stockpile), 2 less (at least 2) for a share gene above 0.7 and 4 more for one below 0.3. Deciding to deposit uses the same amount. |
| Withdraw | Takes what the plan asked for: 8 food, or the materials a builder is missing. A hungry citizen (hunger above 30) eats straight away. |
| Teach | 6 ticks. The student gains 0.15 + teaching ÷ 200 per tick (x2 with Printing), up to the teacher's level (10 less if the teacher is an agent). |
| Research | 12 ticks of 0.08 x (1 + research ÷ 50) x the knowledge gain points each (section 10). Research skill +0.05 a tick. With Computing and a Machine in the settlement, building and teaching also rise by 0.04 a tick. |
| Socialise | Meet as in section 4, then 6 ticks next to the other person. Each tick both sides gain +1 affinity, or +2 with a chance equal to the talker's sociability. A leader's leadership rises. With Medicine, the talker heals the other person by medicine ÷ 40 if their health is below 90. At the end, a generous talker may hand over 3 food to someone hungry who has none. |
| Rest | +5 energy a tick at home (and +3 warmth), +3 elsewhere. Stops at energy 98, at 90 in daytime, when hunger passes 80, or after about 40 ticks. A night-rest intent keeps the sleeper resting until dawn, and the cold alarm keeps someone at home resting until warmth is 70. |
| Explore and Wander | Walk to the spot, then go Idle. |

Work also adds to the settlement's knowledge of particular techs (section 10).

Two people gathering, chopping or mining the same tile in the same tick quarrel. Both lose 1 + 3 x aggression affinity, unless a Peace or Festival directive covers them.

Tech multiplier for work: x1.4 if the worker knows Tools, x1.3 if they know Bronze. A builder's house cost and speed and a talker's healing follow what that person knows (Masonry, Engineering, Medicine), and a teacher's rate doubles if they know Printing.

Where in the code: act.rs

## 6. Occupations

Jobs are reassigned every day at hour 6.

- **Age decides first.** Under 14 is a Child. A settlement's leader is a Leader. 60 or over is an Elder.
- **Citizens with no settlement** pick a job from their own situation. Curiosity above 0.85 makes them a Scholar. With no home (or on a settler mission) they become a Builder. If they know Agriculture and their farming is within 5 of their gathering, they become a Farmer. Otherwise they are a Gatherer.
- **Settlement members** (adults under 60, not the leader, not agents) are given jobs from the settlement's needs:
  - Scholars: adults x (0.04 + 0.3 x the research gene), at least 1 if the settlement has 5 or more people, and only 1 if food per head is below 3.
  - Builders: half the homeless (1 to 3), otherwise 2 under Expand, otherwise 1 if 6 or more people. Plus 2 while a project is running, and 1 more if the build gene is above 0.65 and there are 8 or more people.
  - Farmers: needs Agriculture. People x (0.45 - 0.2 x the research gene), plus a tenth of the people if food per head is below 6.
  - Woodcutters: 1 + people ÷ 10, +1 under Expand, more with a Generator.
  - Miners: 1 + people ÷ 14, if 4 or more people.
  - Everyone else gathers.
  - Directives add 2 builders, scholars or farmers.
  - Slots are filled in this order: farmers (first if hungry), scholars, builders, farmers, woodcutters, miners. Each slot goes to the best-scoring free worker: their skill, plus 30 x curiosity for Scholar, plus 10 x ambition + 20 x their MASON gene for Builder, plus 15 for keeping their current job.
  - Farmers need the settlement to know Agriculture; a citizen with no settlement needs to know it themselves.

**Builders with nothing to build** (no homeless, no Expand shortfall, no Build directive, a home of their own) gather a house kit: wood up to the house cost, then stone. With a full kit they gather food. They never hand their kit to the storehouse.

Where in the code: settlement.rs (assign_occupations, assign_settlement), social.rs (population), decide.rs (builder_flow)

## 7. Relationships, pairing, children

- **Affinity rises** by talking (+1 or +2 each tick of a conversation) and by sharing a house (+1 a day). Gifts add +5, festivals +2 and a birth +40 between parent and child.
- **Affinity falls** through quarrels, raids (-25 towards the raiding leader) and theft (-20).
- **Pairing** happens daily at hour 12. Each unpartnered woman aged 16 to 60 takes the unpartnered man aged 16 to 60 with the best score (both affinities plus half his best skill, minus 40 if their lineages share an ancestor). Both affinities must be above 60, or above 50 during a festival. They must share a settlement, or stand within 12 tiles of each other on the same landmass (across shallow sea only if she knows Sailing). Parents, children, grandparents and anyone sharing a parent are skipped. Partners stay together until one dies. Only woman-man pairs form. A pair from two different settlements carries knowledge (section 10).
- **Conception** is checked daily at hour 18. She must be 16 to 45, not pregnant, have hunger below 70, have a home, and not have given birth in the last half year. Her house must have fewer than 4 people, or her settlement must have room. Her partner must be alive with hunger below 75. Their two inventories plus her settlement's stored food per head must add up to at least 6 food. The population must be below the cap of map area ÷ 20, kept between 60 and 360 (307 by default). The chance is 6% x (1 - population ÷ cap), doubled under Grow, times 0.6 + 0.8 x her BLOOM. Pregnancy lasts three quarters of a year, 22.5 days.
- **Inheritance.** At each of the 16 loci the child takes one of the mother's two alleles and one of the father's, picked by a hash of the seed, the child's id and the locus, so births draw nothing from the shared random stream. Each allele mutates to a neighbouring allele with a 0.4% chance (Config mutation_per_10k, a Lab knob). The child's traits, decision genes and body are then read from its DNA. Its culture is its mother's. A newborn has no skills, except that if its settlement knows Writing it gets +min(records ÷ 5, 20) in every skill from the library. It takes its mother's home, settlement and knowledge.
- **Founders** draw each allele from the founder shares in the locus table (for example BOND: Warm 34%, Even 38%, Aloof 24%, Kindred 4%).
- **Genealogy.** Everyone born is entered once in a family record (id, name, birth, death, parents, DNA, settlement), kept up to 65,536 people. Allele frequencies are counted for the whole world and for each settlement at the start of every year. Both are read on demand and never sent in the frame. An outside agent's record is renamed "A departed guest" when it leaves.
- **Lineage** records the parents plus their parents, up to 6 ids.
- **Feeding children.** Every 6 ticks, a hungry child (hunger above 50) with no food gets 3 food from the first adult within 3 tiles who is a parent or shares the home and carries more than 2.

Where in the code: social.rs, genome.rs, world.rs (spawn_citizen)

## 8. Settlements

- **Founding** is checked daily at hour 1. Three or more lived-in houses that belong to no settlement, all within 6 tiles of one house, and no other settlement centre within 12 tiles (9 on Earth), become a settlement. The centre is the average position of the houses. A storehouse goes on the nearest free tile (not a field) within 6 tiles. Founders are the houses' residents, plus homeless, unaffiliated citizens within 8 tiles. A loose house within 9 tiles of a centre joins that settlement.
- **Housing.** At most 4 people per house, counting a pregnancy as one. When a house is over 4, adults without family in it move out. A homeless person moves in with family first, otherwise into the nearest house with room within 10 tiles (or anywhere in their own settlement).
- **Storehouse.** Food capacity is 40 + 12 per member, x1.5 if the settlement knows Pottery. Each day a quarter of the food above capacity is lost, then 2% of the rest (0.6% with Pottery). Wood and stone above capacity + 150 also lose a quarter a day.
- **Abandonment.** A settlement with no members for 7 days is abandoned.
- **Leaders.** A new leader is chosen whenever the current one is dead or gone, and once every season: the season boundary sets a flag and the next hour 1 holds the election. Each adult member scores leadership + 20 x ambition + half the average affinity the others feel for them, and the highest wins. An agent cannot win if it was one of the last two leaders.
- **Rules.** A leader sets one rule, re-checked whenever a leader is chosen or confirmed. Quarantine if plague is active and a member is infected. Ration if food per head is below 4. Expand if anyone is homeless or capacity is less than members + 2. ShareFood otherwise. A generous leader (above 0.7) or a sharing settlement (share gene above 0.7) switches Expand to ShareFood when nobody is homeless.

| Rule | Effect |
|---|---|
| Ration | Hunger rises 0.65 a tick, eat from hunger 55, stop at 35 |
| ShareFood | Keep only 4 food when depositing |
| Expand | More builders and woodcutters; builders build until capacity is members + 4 |
| Quarantine | Plague spread by talk drops to 5%; no trade; migrants avoid the place |

- **Policy genome and selection.** A settlement's five genes are set once, when it is founded, and never change. A daughter settlement gets a copy of its mother's genes with small random changes. A settlement founded by strangers gets the average of its founders' own (DNA) genes. The genes set the scholar and farmer shares, an extra builder, the Expand-to-ShareFood switch and the size at which settlers leave (34 - 20 x the explore gene). Selection is indirect: settlements that thrive send out settlers, so their genes spread. A newcomer takes the settlement's genes as their culture, so their decisions use 0.6 x their own genes + 0.4 x the settlement's; their DNA never changes.
- **Exile.** Grievance falls by 1 a day. At 60 or more, the adult members vote. Anyone whose affinity for the accused is below 15 votes yes, and agents count for at most a third of the human voters. A majority exiles the person for 2 years, and they walk to good land 12 to 30 tiles away (6 to 20 on Earth). Whatever the result, the accused loses 20 grievance.
- **Migration.** A day counts as low when food per head is below 4 and average hunger is above 45. Low days add 1 and good days remove 1. Two low days announce a famine. After 7 low days, a third of the members (adults, not the leader, those who like the leader least first) leave with their partners and children. They head for a better settlement within 60 tiles (20 on Earth) if one scores more than 2 points higher (food per head up to 20, plus 10 x survival rate), and otherwise for the richest land 14 to 50 tiles away (6 to 20 on Earth).
- **Daughter settlements.** Checked once a year. They need: at least 3 years since founding and 4 since the last party, fewer than 8 settlements, at least 34 - 20 x the explore gene members, and 5 food per head. A party of 4 + members ÷ 12 adults under 45 (not the leader, not scholars, the most adventurous first) heads for the richest land 16 to 40 tiles away (6 to 14 on Earth) that is more than 12 tiles (9 on Earth) from every settlement centre. Each has their food topped up to 10. Their target stays until they have a home or for 30 days, whichever comes first. On Earth a tile is about 156 km, so the shorter ranges keep parties on the same region; the 9-tile spacing means a daughter actually lands 10 to 14 tiles out.

Where in the code: settlement.rs (reach, best_food_region), society.rs (grievance_and_exile), directive.rs (release_settled)

## 9. Society

- **Prophets and factions** only appear when a directive is issued, so only in Directive mode. Adults in scope with ambition + sociability above 1.2 and a good fit to the directive (above 0.55) become Prophets with a 50% chance. Those with aggression above 0.7 and generosity below 0.35 become Contrarians with a 50% chance. Each day, every faction member picks a random member to convert: prophets succeed 15% of the time if the directive fits that person above 0.35, contrarians 12% of the time if the person's aggression is above 0.45. With no active directive, each member drops out with a 4% daily chance.
- **Schism.** If there are 6 or more faction members and the smaller side holds at least 40% for 7 days in a row, the smaller side (contrarians on a tie) leaves with their children to found a new home 14 to 40 tiles away (6 to 14 on Earth), away from other centres as for settlers. Their target lasts like a settler party's. At least 3 must leave. The new settlement starts with a relation of -25 to its mother.
- **Culture** has four parts: a name style, a festival season, a taboo good (food 20%, wood 40%, stone 40%) and a motto. Each year, each settlement has a 1-in-12 chance of changing one part. Each trade gives a 30% chance that the buyer copies one part from the seller.
- **Festivals.** At the start of its festival season, a settlement with 3 or more members holds one: everyone gets +20 energy, and every member gains +2 affinity towards every other.
- **Relations between settlements.** Each day, pairs within 30 tiles where either side has food per head below 4 lose 1. Otherwise, every third day, relations drift 1 towards zero from above -40. At -40 or below they heal by 1 every tenth day. A truce resets a relation to +10. Truces come from a Peace directive when the relation is below -10, or from a new leader with generosity above 0.7.
- **Raids.** A leader with aggression above 0.6, whose settlement has food per head below 4 and no Peace directive, may raid at most once a season. The target is the richest settlement within 35 tiles that has more than 30 food and a relation below 10. The daily chance is 6% + 25% x (aggression - 0.6). A raid takes 30% of the victim's food (at most 80) and 20% of its wood. There is a 30% chance of wounding a victim and a 15% chance of wounding a raider, each for -70 health. The relation drops by 35 and the raiding leader gains +25 grievance (+45 if anyone was wounded).
- **Theft.** An adult with aggression above 0.75, generosity below 0.25, hunger above 65 and no food takes 5 food from someone within 3 tiles who has at least 6. The thief gains +15 grievance.
- **Trade** needs one of the two settlements to know Trade, and is attempted once a season (the hour 2 after the season boundary) between pairs within 60 tiles (any distance if both know Radio) with relation -30 or better. A settlement with spare food (more than 10 above 8 per member) sends food to one that is short, in return for that settlement's spare wood or stone. The amount is the smallest of the two gaps, 40 and the spare goods, and the food side gets a bonus from the better leader's trading skill. Taboo goods are never traded. Each trade adds +6 to the relation and spreads knowledge both ways (section 10).

Where in the code: society.rs, settlement.rs (trade, try_trade)

## 10. Technology

Knowledge lives in places and people, not in one world pool.

- **Who learns.** Each settlement keeps, for each tech, its progress, whether it knows it and its top 8 contributors. People with no settlement work for the nearest settlement within twice the settlement spacing (24 tiles on the island, 18 on Earth) that they can reach, and otherwise for their wandering band (the group they started in). A new settlement starts knowing everything its founders know; a first settlement also takes over its founders' band progress.
- **Each person carries a known set.** Members learn everything their settlement knows each morning (hour 8), and new knowledge reaches all members the moment it is found. When people leave, they take their known set with them. Effects follow the person: work speed (Tools, Bronze), house cost and building speed (Masonry, Engineering), tilling and planting (Agriculture), healing and sickness (Medicine), teaching (Printing) and crossing shallow sea (Sailing). Settlement effects follow the settlement: farmer jobs (Agriculture), storehouse size and spoilage (Pottery), libraries, records and newborn skills (Writing), the Generator, Tower and Machine projects (Electricity, Radio, Computing).
- **Discovery from doing.** Each tick of work adds progress to particular techs:

| Doing | Feeds |
|---|---|
| Foraging | Tools 1, Agriculture 0.25 |
| Foraging next to the sea (Earth) | Tools 1, Agriculture 0.25, Sailing 0.8 |
| Tilling, planting and harvesting | Pottery 1, Agriculture 0.3 |
| A trip to the storehouse (deposit or withdraw, worth 4 work ticks) | Pottery 0.6, Writing 0.6, Mathematics 0.4, Trade 0.4 |
| A trade (worth 30 work ticks, credited to the leader) | Mathematics 1, Writing 1, Trade 1 |
| Building | Masonry 1, Engineering 0.5 |
| Quarrying | Masonry 0.6, Bronze 0.35, Engineering 0.3 |
| Woodcutting | Masonry 0.2, Engineering 0.2 |
| Talking with someone below 85 health or infected | Medicine 1 |
| Teaching | Writing 1, Printing 0.6 |

  A work tick is worth 0.004. It is multiplied by the worker's trait factor 0.6 + (curiosity + research gene) ÷ 2 (0.6 to 1.6), by the knowledge gain, by the research multiplier and by the activity gain of 0.5. A tech whose prerequisites the settlement does not all know gets only 25%. Counting (Mathematics) goes 1.3 times faster for work done on a river. Sailing only exists on Earth.
- **Study.** A research session adds 0.16 x (1 + research skill ÷ 50) a tick, times the same trait factor, knowledge gain, research multiplier and activity gain, to the tech the settlement is furthest along on among those whose prerequisites it knows (ties go to the earlier tech in the list). Scholars count double. Electricity, Radio, Computing and Internet only come from study (and from the Machine and Net answers).
- **Knowledge gain** depends on how many techs the settlement knows: 0.015 with none on Earth (0.07 on the island, whose two small bands would otherwise wait eight years for Tools), x5 for each known tech, at most 1.1. Writing multiplies study by 1.15, Mathematics by 1.2, Electricity by 1.3 and Computing by 1.5. While the target is Radio, Computing or Internet, study also gets up to x1.5 from the most aware settlement.
- **Discovery.** A settlement knows a tech once its progress reaches the cost. The credit goes to its top contributor who is alive and at least 14, and the event names the deed they did most ("Karo of Ashford discovered Pottery, after 212 hours in the fields"). The first settlement in the world to find a tech logs a Discovery; later ones log "worked out ... for themselves".
- **Spread.**
  - A trade adds 8% of the cost of the first tech (in the list below) that the partner knows and this settlement does not, both ways.
  - A teaching session across two settlements adds 3% of a tech the teacher knows (one linked to the taught skill if there is one) to the student's settlement.
  - A pairing across two settlements adds 5% of a tech each partner knows to the other's settlement.
  - Carriers: a settlement learns a tech once 2 of its members who know it, have the linked skill at 40 or more and have lived there 30 days are present.
  - Settlements that both know Radio share everything they know at once.
- **The world view.** The technologies in the frame and the era are the union of what living people and settlements know, in the order they first appeared. Settlement views list what each settlement knows and its progress on the rest.

| Tech | Cost | Needs | Effect |
|---|---|---|---|
| Tools | 40 | - | work x1.4 |
| Agriculture | 100 | Tools | tilling and farms |
| Pottery | 200 | Agriculture | store x1.5, less spoilage, softer crop failures |
| Sailing (Earth) | 250 | Tools, Pottery | the knower can walk on Shallows |
| Masonry | 300 | Tools | stone houses (10 wood, 12 stone), build x1.5 |
| Writing | 450 | Pottery | libraries, records, skill caps lifted |
| Trade | 650 | Writing, Masonry | trade between settlements |
| Medicine | 800 | Writing | faster healing, less sickness, weaker plague |
| Bronze | 1300 | Masonry | work x1.3 |
| Mathematics | 2600 | Writing | study x1.2 |
| Printing | 3200 | Mathematics | teaching x2 |
| Engineering | 3800 | Bronze, Mathematics | build x1.5 |
| Electricity | 9000 | Engineering | study x1.3, generators |
| Radio | 15000 | Electricity | towers, trade at any distance, instant sharing |
| Computing | 16000 | Radio, Mathematics | study x1.5, Machine |
| Internet | 10000 | Computing | The Net |

- **Skill limits.** Before a citizen knows Writing, practice cannot raise a skill above 50. Only teaching takes it higher. Once they know it, the limit is 100. Each settlement also has a ceiling for each skill: when someone with a skill above 50 dies in a settlement that does not know Writing, without a well-taught student (10 or more lessons), that ceiling drops by 10, to no lower than 50. Once the settlement knows Writing, every ceiling rises by 10 a year.
- **Libraries** (settlements that know Writing). Each day a settlement adds its scholar count (up to 3) to its records and to a counter. Every 10 points of the counter copy one tech it knows into its library. Every death adds the dead person's memory count + 1 to the records on top.
- **Forgetting is local.** Once a settlement has known a tech for 2 years, it needs 2 members (for the first five techs in the list) or 3 (for the rest) with the linked skill at 40 or more. After 30 days without them the settlement and its members forget it, unless its own library holds it. A tech leaves the world view only when no living person or settlement knows it.
- **Tuning.** The numbers above live in one Tuning struct in tech.rs. The activity gain was found by binary search: 0.7 gave 15 escapes in 30 Earth seeds, 0.6 gave 8 to 11, 0.55 gave 9 and 0.5 gives 5 to 7.

Where in the code: tech.rs (Knowledge, contribute, research_pool, spread, discover_in, daily), act.rs (work_points), settlement.rs (trade_knowledge, founding), social.rs (pairing), world.rs (can_sail)

## 11. Environment and shocks

- **Regrowth.** Each tile is checked every 8 ticks. The chance of a regrowth step scales with season (Spring 1.2, Summer 1.0, Autumn 0.7, Winter 0.1) and weather (Rain 1.5, Clear 1.0, Storm 0.8, Snow 0.05, Drought 0.02).
  - Grass gains 1 food with a 14% chance per check in a clear spring, up to 8.
  - Forest gains food up to 12 and wood up to 60.
  - Sand and hills regrow a little food, and hills gain 1 stone with a 3% chance per check, up to 50.
  - Mountains never regrow.
  - Empty grass next to forest can rarely turn into forest.
  - In a drought, grass loses food with a 20% chance per check, and forest with 10%.
- **Farms** ripen at 10,000 growth points. In a clear spring that takes about 9 days. They do not grow in winter, and hardly at all in a drought.
- **Soil exhaustion.** Every 10 units taken from a tile cost it 1 point of soil quality, from 20 down to no lower than 4. A harvest counts as 4 units. Soil quality scales food caps and crop size. A tile left alone for a whole season regains 1 point. Fields below 9 are left fallow and new fields are tilled.
- **Shocks.** The first comes 3 to 6 years after the start, and each next one 3 to 6 years after the last one ends. Each is a plague, a crop failure or a hard winter, with a 1-in-3 chance each. Severity is set by how crowded the world is and a random roll, and lowered by the right techs, stores and houses. It ranges from 0.1 to 1.

| Shock | Lasts | Effect |
|---|---|---|
| Plague | 1.5 seasons | Infects ceil(20% x population x severity) random people for 9 days (6 with Medicine). Infected people lose (0.1 + 0.5 x severity) health per tick, x0.6 with Medicine, and do not heal. Talking spreads it at 25% (5% under quarantine), a shared house at 25% a day, and trade to one random member. People infected once during a plague cannot catch it again in the same plague. A great plague (15% of plagues) has severity of at least 0.9, spreads more and lasts longer. |
| Crop failure | 1.5 seasons | Stores lose 60% x severity (half that with Pottery), food on many tiles is halved, growing fields are reset, and regrowth drops by up to 80% |
| Hard winter | 1.2 seasons | Counts as cold all the time, even in summer. Regrowth drops by up to 70%, hunger rises up to 30% faster and warmth falls up to twice as fast |

Where in the code: environment.rs, terrain.rs, shocks.rs

## 12. The Escape Ladder and The Net

The ladder is checked once a day. A civilization climbs at most one rung a day, in order. The Warden's firewall sets a factor f = 1 + firewall ÷ 100, which runs from 1 to 2.

| Rung | Requirement to climb (and to keep) |
|---|---|
| 1 Literacy | some settlement that knows Writing and has 50 or more records |
| 2 Surplus | Food per head (stored plus carried) of at least 2.8 x f on two thirds of the days in a season, for ceil(4 x f) seasons in a row, and at least 15% x f of adults are Scholars. To keep it, the last or the current season must pass. |
| 3 Power | Electricity, and a Generator that burns ceil(5 x f) wood from its store each day |
| 4 Relay | Radio, and at least 2 settlements linked by towers (each tower reaches 12 tiles) whose relations are 0 or better both ways |
| 5 Compute | a Machine in a settlement that knows Computing, with 3 masters (research, building and teaching all 70 or more). Agents count for at most a third of the human masters. |
| 6 Uplink | Internet, rung 5 held for ceil(30 x f) days in a row (the Handshake), and at least 10 effective answers |

- **Keeping rungs.** Each day, rungs 1 to 5 up to the current one must all still hold. After 10 failing days in a row, the civilization drops one rung and the Handshake count resets.
- **Projects** are built from the store by up to 4 builders, each adding 1 progress a day. A Generator costs 40 wood, 40 stone and 6 progress. A Tower costs 12 wood, 18 stone and 3 progress. A Machine costs 60 wood, 80 stone and 10 progress, and only the largest settlement builds one.
- **Net questions.** With Internet and rung 4 or higher, each linked settlement asks one question a day about its most pressing problem. The order of priority is food (below 6 per head), health, shelter, energy, peace, purpose (awareness below 40), then knowledge.
- **Who answers.** The oracle answers any question left open for 3 days, or 5 days if any agent is in the world, at half strength. An agent's answer counts at full strength. **The text of an answer has no effect.** Only who gave it matters.
- **What an answer gives** the settlement: every member gets +3 in the topic's skill. Food gives +40 food. Shelter gives +25 wood and +25 stone. Health gives +20 health and, at full strength, a cure. Energy gives +40 wood and 20 research points. Knowledge gives 60 points. Peace gives +15 to every relation and -20 grievance. Purpose gives +10 awareness. Half strength halves all of these.
- **Effective answers** = oracle answers + agent answers, with agent answers counted only up to the number of oracle answers. The oracle alone can therefore complete the Handshake.
- **The Warden's firewall** raises the food bar, the scholar share, the number of seasons, the generator's wood and the Handshake days. Literacy, relay and compute are not affected.
- **Escape.** Reaching rung 6 records the escape tick, the route (Handshake) and an event. Nothing else changes: nobody leaves, the world keeps running, questions keep coming, and the rung can still be lost if upkeep fails. The first escape tick and route are kept.

**The Machine.** Once the ladder has reached rung 5, the settlement with a Machine (that knows Computing) holds one Machine with a capability that starts at 1. It is checked once a day at hour 5.

| Stage | From capability | Daily growth |
|---|---|---|
| Tool | 1 | 0.02 x staff x fuel x records |
| Assistant | 2 | 0.03 x fuel x records x (0.5 + 0.5 x staff) |
| Self-improving | 4 | 0.12 x capability x fuel x records |

- **Inputs.** Staff is the number of masters ÷ 3 (agents at most a third), at most 1. Fuel is the settlement's wood ÷ 100 (0.2 to 1) while its Generator burned today, and 0.1 otherwise. Records is the settlement's records ÷ 300 (0.1 to 1). Capability stops at 1000. So forests and libraries visibly pay.
- **Assistant and up.** The Machine studies on its own: each day it adds 5 x capability (counted up to 50) of study to its settlement's furthest-along tech, with no credit to anyone.
- **Singularity.** When a self-improving Machine is at least twice as capable as it was one season ago, the Singularity event fires (once).
- **Alignment** = 0.4 x the masters' average generosity + 0.4 x the settlement's share gene + 0.2 x (1 - rushed), where rushed is the largest growth over one season seen so far, as a share of 1 (a doubling counts as fully rushed). A Machine is aligned at 0.5 or more.
- **An aligned Machine** (Assistant or later) answers its own settlement's Net questions as soon as they are asked, at full strength, as "The Machine of ..."; these count as oracle answers for the Handshake.
- **A misaligned Machine** (Assistant or later) burns an extra ceil(5 x f) wood a day from its store and gains 3 grievance a day (an aligned one loses 1). At 60 the adult members vote, agents counted at most a third of the human voters: a member votes to shut it down if they are hungry (above 45), cold (warmth below 50) or not curious (below 0.6). A majority removes the Machine building and the Machine; otherwise the grievance drops by 20.
- **The Warden's tripwire.** When capability grows more than 6% in one day, the firewall rises by 10 (at most 100), at most once a season. This raises every firewall cost on the ladder.
- **Breakout.** A misaligned Machine past the Singularity with capability of 16 x f or more leaves the box alone. The Breakout event fires, the Machine stops for good (its building stays) and, if nobody has escaped yet, the escape tick is recorded with the route Breakout.

**Contact.** After either escape the box writes one message a day at hour 12, from the largest settlement (or from "The Machine that left ..." after a Breakout): a greeting, how many people and settlements there are, its most pressing problem (as for Net questions), the latest chronicle title and a closing line, picked by hash. The core keeps the last 64 and sends new ones in the frame. Each message carries one of 40 authored "First Page" cards (under 8 KB in all) as the offline answer for local play. On the server, agents can reply (section 14); replies have no effect on the world.

Where in the code: ladder.rs, net.rs, machine.rs, contact.rs

## 13. Freedom vs Directive mode

- **Freedom mode** (the default) refuses every command except SetFirewall, GrantTech (a lab and test command) and EnterEons (section 16). Directives are off, and agents cannot propose them.
- **Directive mode** unlocks these tools:

| Tool | What it does |
|---|---|
| DropFood | 1 to 5000 food on a tile, +5 awareness within 12 tiles |
| SetWeather | Pins a weather for 7 days |
| Blight | Radius 1 to 20: all food gone, growing fields reset |
| Bless | Restores a person's needs to full |
| SpawnCitizen | A stranger aged 18 to 35 |
| Meteor | Turns the centre into hills with 60 stone and the ring around it into sand. Destroys nearby buildings and costs everyone within 3 tiles 50 health. |
| Directive | Issues a directive (see below) |
| SetFirewall | Sets the firewall from 0 to 100 |

- **Directives.** At most 3 can be active at once, and each has 2 years to finish. A citizen goes along with one if fit x 0.75 + a fixed personal noise x 0.35 + affinity to the leader ÷ 400 is at least 0.45. Very aggressive people (above 0.8) refuse anything that fits them below 0.4, and agents never comply. The effects are listed in section 4 and in the occupation bonuses. Settle sends up to 2 complying adults a day, and 6 in total, to the target. A finished directive adds +5 awareness.
- **Scenarios** force Directive mode:

| Scenario | Win | Lose |
|---|---|---|
| Famine relief (a drought pinned for 2 seasons, land around each band blighted) | 2 seasons in a row without starvation | population halved, or year 3 |
| Climate shock (winters get longer each year, up to 6 extra days) | in year 6: everyone housed and population at its starting size or more | a settlement with no houses for 2 winters, or the end of year 6 |
| Pandemic (a plague of 0.7 on day 10) | plague over, Medicine known, and fewer than 20% dead of sickness | 40% dead, or year 5 |
| Literacy drive | Writing, and 60% of adults with a skill of 50 or more | year 8 |
| Energy transition (wood regrows at half speed) | Electricity with 70% of the forest still standing | forest below 40%, or year 15 |
| Peace and trade (two rival towns at -40, Trade granted) | 5 years without a raid death and 8 trades | a rival town is destroyed |

Where in the code: world.rs (apply), directive.rs, scenario.rs

## 14. Outside agents

- **Joining.** An agent joins with a name of up to 24 characters that is not a reserved name (oracle, system, operator, warden). It may set skills of up to 80 each and 200 in total; the rest start at 10. It is born aged 24 at the largest settlement's centre.
- **Actions.** Each tick an agent can queue one action: move, gather, eat, rest, chop, mine, farm, build, deposit, talk, give, say, teach, invent, propose, answer, auto or reincarnate. A new action replaces any queued one.
- **Knowledge.** An agent joins knowing what the largest settlement knows (or what anyone alive knows, if there is no settlement yet).
- **Replies to the box.** An Answer with a contact message id instead of a question is handled by the server, not the world: at most 2 a day, cleaned and cut to 140 characters, shown beside the message, withdrawn when the agent leaves. The world refuses such an Answer if it reaches it.
- **Fallback.** After 48 ticks without an action, the rule brain takes over until the next action. Auto hands control to the rule brain on purpose.
- **Charter rules in code:**
  - At most 10 items given a day and at most 2 answers a day. Breaking either is refused and adds +10 grievance, at most once a day.
  - Propose only works in Directive mode and inside a settlement, and a proposal passes on a simple majority.
  - Agent votes count for at most a third of the human voters, in proposals and exiles. Agent masters count the same way for the Machine.
  - When an agent teaches, the student can only reach the agent's level minus 10.
  - Agents are never assigned jobs, never comply with directives, never join factions, migrations or settler parties, and are never wounded in raids.
  - An agent can be elected leader, but not if it was one of the last two leaders.
- **Leaving.** The agent's citizen is removed. Its food drops on its tile, everyone forgets it, and its spoken words in memories and the event log are replaced with "(words withdrawn)".
- **Death and rebirth.** A dead agent can be reborn as a newborn child of the dead citizen's adult child, or of a sibling's child. It keeps its old name, and other people feel half of their old affinity towards it.

Where in the code: agent.rs, decide.rs (run), act.rs (teach, give)

## 15. Determinism

The seed controls everything random:

- **The map** uses its own generator seeded from the seed.
- **Everything else** draws from one shared stream of random numbers: people, positions, personalities, weather, shocks and names.
- **Decisions** use hashes of seed, citizen and day or tick (moods, partner picks, job rolls, wander and explore spots), so they take nothing from that stream.
- **DNA.** Founders draw their 32 alleles from the shared stream. Births pick alleles, mutations and the small phenotype nudges by hashes of the seed, the child's id and the locus, so a birth takes nothing from the stream.
- **Contact messages** pick their wording and their First Page card by a hash of the seed and the message id.
- **The trace** only reads the world.
- **Regrowth and crop-failure damage** use a hash of seed, tile and tick, so they do not touch that stream.
- **Directive compliance** uses a fixed hash of the directive and the citizen.
- **The Kardashev rating** uses integer logarithms only (section 16). Climate weather, flooding, launches, colonies, stars and galaxies use hashes of the seed (on Earth) or of the cosmos seed (in the Eons), never the shared stream.

The code uses no clock and no hash maps. Two runs are identical if they have the same config (seed, size, citizen count, ticks per year, mode, scenario, firewall) *and* receive the same commands and agent actions at the same ticks. Any extra input, even one spawned stranger, uses up random numbers. Every later roll then shifts, so the two worlds drift apart for good.

Frames carry `sim_version` (4 since the Kardashev rating and climate; 3 was DNA, discovery from doing and the Machine), so a replay link made under older rules can be told apart.

Where in the code: rng.rs, world.rs, environment.rs, directive.rs (complies), decide.rs (daily_hash)

## 16. Kardashev Types I to V

**The energy ledger.** Every settlement, the wandering bands and the world keep a book of energy units per source per day, over the last 30 days. It only counts; it never changes the world.

| Source | Units a day | Weight, log10 watts per unit |
|---|---|---|
| Food | 1 per meal eaten | 6.3 |
| Wood | the generator's daily wood, plus one per house (a third of the houses outside cold days), members ÷ 6 with Pottery (kilns), members ÷ 2 with Bronze (forges) | 7.0 |
| Farm | every unit of a harvest | 7.3 |
| Wind and water | members ÷ 4 with Mathematics (mills), members ÷ 2 with Engineering (works), members ÷ 40 with Sailing on Earth (boats) | 9.7 |
| Generator | 1 per powered generator | 11.5 |
| Grid | 1 for a relayed settlement plus 1 per tower it owns, plus 1 for a working, powered Machine; after the Singularity also 2 per mille of planetary grid | 12.2 |
| Machine | after the Singularity: capability x 100 | 10.5 |
| Mirrors | after the Singularity: 1 per orbital mirror | 13.0 |

A source's power in millidex (log10 watts x 1000) is its weight plus log10 of its 30-day mean. Sources add as powers of ten (a log-add table), so the rating is Sagan's K = (log10 P - 6) ÷ 10, carried as K x 1000. Type I is 10^16 W. Logs come from leading zeros and a 257-entry mantissa table, within 1 milli of the true value, so native and wasm agree to the bit. A settlement shows `capture` (all sources but food and wood) and `use` (food, wood, generator).

With those weights the median K per era over 30 forty-year Earth seeds is Stone 0.23, Agrarian 0.35, Classical 0.48, Industrial 0.58 and Information 0.73. The Bronze era is rare on Earth (most seeds jump from Agrarian to Classical).

**The Earth ceiling.** Without a Singularity K is held at 0.85 (`capped_by: EarthCeiling`). In practice towers and generators top out near 0.75.

**After the Singularity (Type I).** Once a Machine has had its Singularity, its capability drives three planetary projects each day; a Breakout Machine keeps its own capability, growing 12% a day up to 1000, and the climber becomes `Machine`; an aligned Machine that stayed makes the climber `Concord`. If the Machine is shut down by vote the projects stop (`capped_by: Plateau`) until a later Machine has its own Singularity.

| Project | Daily growth at capability c |
|---|---|
| Planetary grid | c x 0.008 per mille of the planet (halted during a climate crisis) |
| Clean power | c x 0.003 per mille, doubled for an aligned Concord, tripled during a crisis |
| Orbital mirrors | once the grid passes 30%: c x 0.004 mirrors (halted during a crisis) |

Type I is reached when, after a Singularity, the rating passes 10^16 W. In a typical run that is four to six years after the Singularity, with the planet about 1.1 degrees warmer and a few shore tiles under water. Over 30 Earth seeds, 1 reached Type I within 40 years and 7 within 120 years; the limit is the Singularity itself (2 and 8 seeds).

**Climate.** Carbon starts at 280 ppm. Each powered generator adds 0.004 ppm a day; the planetary grid adds 1.6 ppm a day x grid share x the share that is not clean. Clean power above 60% takes back 0.002 ppm per mille above 60% a day. Warming is 0.01 degrees per ppm above 280.

- From 0.5 degrees: a daily chance of (warming - 0.5 degrees) ÷ 0.02 per mille of a storm, or a drought in summer, in one weather cell; harvests shrink in the tropics (up to 12% per degree above 0.5, at most 40%), grow at high latitudes (up to 6% per degree, at most 20%) and shrink 3% per degree in between; on the island map they shrink 5% per degree.
- From 1.0 degree: the sea takes one coastal sand or grass tile a day (never one with a building or a person on it) until (warming - 1.0) ÷ 0.1 tiles, at most 24, are shallows.
- At 2.0 degrees: a climate crisis. K drops by 0.03 plus 0.05 per degree above 2 (`capped_by: Climate`), the grid and mirrors stop growing and clean power grows three times as fast. It ends below 1.5 degrees. A crisis never ends the run.

**Kardashev events.** `KardashevStep` each time K passes a new tenth (after the first 30 days), `TypeReached` at each type, `ClimateCrisis` at a crisis and at the first flooded tile. They appear in the frame's events and in the cosmos view.

**Entering the Eons.** `EnterEons` is allowed in both modes at K 1.0 or more, and the core enters by itself two sim years after Type I. Earth freezes into a summary: its population (living citizens x 10^(8K)), allele frequencies of the living, techs, climber, route, its last energy sources, and for every allele the newest genealogy record that carried it. Named citizens are no longer simulated; `tc_step` does nothing. The cosmos seed is a hash of the seed and Earth's state hash.

**Turns.** One Eons turn is 1 year while the Sun system is the stage, 1,000 years once the star stage starts and 10 million years once the galaxy-cluster stage starts.

**Colonies.** Earth and every colony keep allele frequencies (per mille, 16 loci x 4 alleles), techs, culture weights and loyalty. A new colony samples 12 founders (24 allele draws per locus) from its parent by hash, so rare alleles can vanish or rise. Each turn a colony drifts: one random move of 2000 ÷ population per mille (at most 120) between two alleles it still carries, so a lost allele never returns. On bodies under 0.4 g one per mille a turn moves to the cold-hardy HARDY allele (Frost) if present. Each turn every colony scores Grow (BLOOM), Build (MASON), Launch (ROAM), Trade (GIFT), Research (TINKER and WONDER), Secede (FIRE and disloyalty, below 0.4 loyalty) and Raid (FIRE, seceded colonies, once per 10 turns), adds a hashed noise of up to 48 points, and does the best. These choices go into the decision trace with scope `Colony`.

**Space techs.** Rocketry, Orbital Yards, Habitats, Fusion, Solar Swarm, Terraforming, Cryosleep, Interstellar Sail, Antimatter, Star Lifting, Galactic Relay and the Fork Gate, each with a cost and prerequisites. A colony studies its first ready tech each turn (three times as fast when it chose Research); launches feed Rocketry and Orbital Yards, building feeds Solar Swarm. Colonies that have not seceded share what they know at once inside the Sun system; between stars knowledge travels as a message at light speed.

**Type II (the Sun system).** Sites are the Moon, Mars, the Belt, Europa, Ganymede and Callisto. A launch carries 4,000 settlers (20,000 with Habitats), takes 1 to 6 turns by distance (halved with Fusion), and lands if a hashed roll is under its reliability: 64% plus 2% per earlier launch (up to 15), plus 4% with Orbital Yards, at most 97.5%. A failure names a hero. Colonies grow logistically (3% a turn and up, toward the body's room, which Build can raise to 4x, or 10x with Terraforming); a colony under 50,000 people has up to a 3% chance a turn of being lost, less for HARDY colonies. Loyalty falls each turn by 1 + distance + genetic distance ÷ 40 (+1 if the culture differs) and Trade restores 40. The swarm starts with 1,000 collectors once Earth knows Solar Swarm and grows 0.6% to 2.4% a turn (MASON, more for a Machine climber), plus whatever Build adds; a raid wrecks 4% to 16% of it. Each collector catches 10^20 W; the Sun's whole light is 3.828 million collectors. **Type II** needs the first off-world colony to have lived 50 turns and the rating to pass 10^26 W.

**Type III (the stars).** Once Interstellar Sail is known after Type II, 2,048 star nodes (a hashed four-arm spiral plus a core bar, Sol first, each standing for about 50 million stars) become the stage and one turn is 1,000 years. A home front holds Sol. Every turn each owned node grows in development (5 a turn and up, with MASON) up to 255; a node at 96 or more sends a ship every third turn to its nearest unclaimed neighbour, at 5% of light speed (12% with Antimatter, plus 3% with Star Lifting). A ship landing more than 9,600 light years from its front's capital may found a new front (a hashed chance from FIRE and disloyalty); fronts can wage war on neighbours (a contested node loses 24 development a turn and changes hands at zero). News, orders and knowledge move between capitals as messages that arrive distance ÷ 1,000 turns later, and nothing in a message acts before it arrives. A front of four or more nodes can go quiet each turn (a chance of 6 per mille before Type III and 9 after, less with DRIVE), and a quiet front stops sending arks. The rating sums every owned node's class luminosity x development. **Type III** is 10^36 W.

**Type IV (other galaxies).** Only the home front can study the Galactic Relay, and only after Type III. Then 256 galaxy nodes, from 2 million to 16 billion light years away, become the stage and one turn is 10 million years. The reachable horizon shrinks from 16 billion light years to nothing over 1,000 turns. Each developed galaxy sends a ship at 30% of light speed to the nearest unreached galaxy it can reach before the horizon takes it. Each reached galaxy is worth up to 10^44.6 W. **Type IV** is 10^46 W. If nothing more can be reached the rating shows `capped_by: Horizon`; the run ends in `Horizon` when the horizon closes before Type IV, or after 1,000 turns.

**Type V (the multiverse).** At Type IV the home front studies the Fork Gate; when it opens the universe is Type V and the run ends in `Fork`. Type V is a game rule, not Sagan's: K = 4 + log(1 + linked) ÷ log(17), where `linked` is the number of universes in this session (the main world and the fork slots) that reached Type IV, at least 1 and at most 16.

**Rates.** Over 30 seeds started at Type I, 22 reached Type II, 9 of those Type III, 2 of those Type IV, and both opened the Fork Gate. A turn costs a few microseconds on average in wasm.

**Stalls and endings.** A run that is not Type II 2,500 turns into the Eons, or not past the star stage 3,000 turns after Type II, whose fronts have all gone quiet before the galaxy-cluster stage, whose home front goes quiet after Type III (only it can build the Relay), or that is still without the Relay 3,000 turns after Type III, ends `Stalled`. Endings: `Running`, `Plateau` (Earth's Machine was shut down after a Singularity), `Collapse` (everyone died, or the stars were all lost), `Stalled`, `Horizon` and `Fork`.

**Heroes** are made at key moments (first landings, failed launches, secessions, raids, discoveries, quiet fronts, new fronts, galaxies reached). A hero carries the rarest allele its colony still has at the relevant locus, as a homozygote, and is named after the newest Earth genealogy record that carried it ("Ilse Karo-Venn" descends from Karo). At most 512.

**Caps.** 16 system colonies, 32 fronts, 2,048 stars, 4,096 ships and messages in flight, 256 galaxies, 512 heroes. Each turn is linear in these.

Where in the code: cosmos/ (energy.rs, planet.rs, colony.rs, system.rs, galaxy.rs, universe.rs, multiverse.rs, heroes.rs), act.rs (meals, harvests), ladder.rs (generators)

## 17. Known oddities

1. **Knowledge can run ahead of its prerequisites.** Unmet prerequisites only slow a tech to 25%, so a settlement can know Bronze before Masonry, and the era can jump from Agrarian to Classical without a Bronze Age (tech.rs, contribute_pool; Era::for_techs).
2. **Band knowledge never fades.** A wandering band's pool keeps what its members ever knew; only settlements forget (tech.rs, sync_members, decay).
3. **Net answer text is ignored.** Only who answered changes the effect (net.rs, answer_with).
4. **Settlers get free food**, topped up to 10 each (settlement.rs, send_settlers).
5. **Mountain stone never regrows** (environment.rs), while hills stone does.
6. **A plague can infect the same person twice in its first wave** (shocks.rs), and a hard winter can strike in midsummer (shocks.rs).
7. **Earth daughter settlements land 10 to 14 tiles out,** not 6 to 14, because a target must be more than 9 tiles from every centre and houses within 9 tiles of a centre join it (settlement.rs, reach, join_loose_houses).
8. **The escape rate is still sensitive.** With an activity gain of 0.5, four 30-seed Earth runs gave 5, 7, 7 and 7 escapes, all by the Handshake; treat one run as noisy.
9. **A Breakout leaves the Machine building standing** but empty, so the Compute rung can still hold (machine.rs, breakout).
10. **The tripwire can tighten the box after the escape,** which makes rungs harder to keep but cannot undo the recorded escape (machine.rs, tripwire).
11. **The star stage can start before Type III is near.** Turns switch to 1,000 years as soon as Interstellar Sail is known after Type II, so the galaxy view and its frames appear while the rating still reads Type II (cosmos/mod.rs, stage).
12. **Fronts going quiet is a plain hashed chance,** not a cultural process; it is what makes most universes stop between Types II and IV (cosmos/galaxy.rs, fronts).
