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
- **Also:** an occupation, a current goal, and optionally a home, settlement, partner, parents, lineage (up to 6 ancestor ids), faction, grievance, house and master (section 17).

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
  - After the slots, a settlement that traded in the last two years with a settlement it understands poorly (section 17) names one **Translator**: the working-age adult with the best trading skill. Translators socialise 40% of the time and gather otherwise.
  - Directives add 2 builders, scholars or farmers.
  - Slots are filled in this order: farmers (first if hungry), scholars, builders, farmers, woodcutters, miners. Each slot goes to the best-scoring free worker: their skill, plus 30 x curiosity for Scholar, plus 10 x ambition + 20 x their MASON gene for Builder, plus 15 for keeping their current job.
  - Farmers need the settlement to know Agriculture; a citizen with no settlement needs to know it themselves.

**Builders with nothing to build** (no homeless, no Expand shortfall, no Build directive, a home of their own) gather a house kit: wood up to the house cost, then stone. With a full kit they gather food. They never hand their kit to the storehouse.

Where in the code: settlement.rs (assign_occupations, assign_settlement), social.rs (population), decide.rs (builder_flow)

## 7. Relationships, pairing, children

- **Affinity rises** by talking (+1 or +2 each tick of a conversation) and by sharing a house (+1 a day). Gifts add +5, festivals +2 and a birth +40 between parent and child.
- **Affinity falls** through quarrels, raids (-25 towards the raiding leader) and theft (-20).
- **Pairing** happens daily at hour 12. Each unpartnered woman aged 16 to 60 takes the unpartnered man aged 16 to 60 with the best score (both affinities plus half his best skill, minus 40 if their lineages share an ancestor). Both affinities must be above 60, or above 50 during a festival. They must share a settlement, or stand within 12 tiles of each other on the same landmass (across shallow sea only if she knows Sailing). Parents, children, grandparents and anyone sharing a parent are skipped. Partners stay together until one dies. Only woman-man pairs form. A pair from two different settlements carries knowledge (section 10).
- **Conception** is checked daily at hour 18. She must be 16 to 45, not pregnant, have hunger below 70, have a home, and not have given birth in the last half year. Her house must have fewer than 4 people, or her settlement must have room. Her partner must be alive with hunger below 75. Their two inventories plus her settlement's stored food per head must add up to at least 6 food. The population must be below the ceiling: map area ÷ 20, kept between 60 and 360 (307 by default), or the config's `citizen_budget` if that is lower (none by default, either map). The chance is 6% x room, doubled under Grow, times 0.6 + 0.8 x her BLOOM. On the Island room is 1 - population ÷ ceiling. On the Earth map room is local, so a distant cradle is not held back by people elsewhere: for a settlement member it is (1 - population ÷ ceiling) x the share of free places in the settlement's houses (4 a house, plus 8 spare places; pregnancies count as a person) x (the settlement's stored food per head + half of what the couple carries) ÷ 4 (at most 1), so a young settlement whose store runs dry between harvests still has children while its families carry food; for someone outside a settlement it is (1 - population ÷ ceiling) x (1 - unsettled people within 12 tiles ÷ 80). Agents count where they live. Pregnancy lasts three quarters of a year, 22.5 days.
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
- **Culture** has four parts here: a name style, a festival season, a trade taboo (food 20%, wood 40%, stone 40%) and a motto. Each year, each settlement has a 1-in-12 chance of changing one part. Each trade gives a 30% chance that the buyer copies one part from the seller. A food taboo, a motto pull and a dialect come on top (section 17).
- **Festivals.** At the start of its festival season, a settlement with 3 or more members holds one: everyone gets +20 energy, the settlement feasts on its surplus (section 17) and every member gains 1 to 7 affinity towards every other (2 without a feast, a Stone Circle or faith). Sworn rivals may make peace there.
- **Relations between settlements.** Each day, pairs within 30 tiles where either side has food per head below 4 lose 1. Otherwise, every third day, relations drift 1 towards zero from above -40. At -40 or below they heal by 1 every tenth day. A truce resets a relation to +10. Truces come from a Peace directive when the relation is below -10, or from a new leader with generosity above 0.7.
- **Raids.** A leader with aggression above 0.6, whose settlement has food per head below 4 and no Peace directive, may raid at most once a season. The target is the richest settlement within 35 tiles that has more than 30 food and a relation below 10. The daily chance is 6% + 25% x (aggression - 0.6). A raid takes 30% of the victim's food (at most 80) and 20% of its wood. There is a 30% chance of wounding a victim and a 15% chance of wounding a raider, each for -70 health. The relation drops by 35 and the raiding leader gains +25 grievance (+45 if anyone was wounded).
- **Theft.** An adult with aggression above 0.75, generosity below 0.25, hunger above 65 and no food takes 5 food from someone within 3 tiles who has at least 6. The thief gains +15 grievance and the victim's rivalry with the thief rises by 15 (section 17). A raid adds 20 to the rivalry between the defending and the raiding leader.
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
- **Shocks.** The first comes 3 to 6 years after the start, and each next one 3 to 6 years after the last one ends. Each is a plague, a crop failure or a hard winter, with a 1-in-3 chance each. Severity is set by how crowded the world is (population ÷ the ceiling of section 7) and a random roll, and lowered by the right techs, stores and houses. It ranges from 0.1 to 1.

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
- **Who answers.** The settlement's leader (or, without one, a priest) asks. Agents' answers wait for a ceremony one day after the question (section 19). The oracle answers any question no agent answered within 3 days, or 5 days if any agent is in the world, at half strength. The text of an answer matters only through its keywords for the topic (section 19).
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

- **Freedom mode** (the default) refuses every command except SetFirewall, GrantTech (a lab and test command) and EnterEons (section 16). OpenCapsule (section 19) is a start option: Freedom accepts it only before the first tick. Directives are off, and agents cannot propose them.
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
- **Actions.** Each tick an agent can queue one action: move, gather, eat, rest, chop, mine, farm, build, deposit, talk, give, say, teach, invent, propose, answer, auto or reincarnate. A new action replaces any queued one. Talk is refused unless the target is within 2 tiles.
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
- **Dozing.** When the server marks an agent dormant (after 45 quiet minutes), its citizen stays, keeps its name and is run by the rule brain; a queued action is cleared. The events "X dozed off" and "X is back" mark the change, and frames flag the citizen as dormant. Waking hands control back at once.
- **Leaving.** The agent's citizen is removed. Its food drops on its tile, everyone forgets it, and its spoken words in memories and the event log are replaced with "(words withdrawn)". Its name becomes "A departed guest" everywhere except the one "left the world" event, for the current citizen and for every earlier body it was reborn from (up to 64): graves, memorial stones, death events, the family record, saga ties (heirs, courting, last words) and the dead body itself. Its answers still waiting for a Net ceremony are removed.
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

Frames carry `sim_version` (6 since carried food counts toward birth room on Earth; 5 was the agent society, Net ceremony, sky polls, endings and local birth room on Earth; 4 was the Kardashev rating and climate; 3 was DNA, discovery from doing and the Machine), so a replay link made under older rules can be told apart.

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

## 17. Culture, language and story

Everything here runs at hour 13 each day, with yearly steps on fixed days of the year (day 5 language, day 10 houses and guilds, day 11 wonders, day 20 prophecies, day 25 remembrance). All randomness is a hash of the seed and the ids involved, so none of it draws from the shared random stream.

**Food taboo.** A settlement may refuse one food: fish (sand, shallows, and grass or tundra beside water or on a river), forest fruit (forest and jungle) or hill game (hills). A settlement with no mother has no food taboo 45% of the time and otherwise one of the three. Members never plan to forage on a taboo tile, however hungry; fields, other land and the storehouse are always fine.

- **Famine dilemma.** When a famine is announced and at least 15 taboo food lies within 8 tiles of the centre, the event says so and every member remembers going hungry rather than eat it.
- **Breaking it.** If that famine lasts 4 or more low days in the same season, once a season a 25% daily chance makes the hungriest, boldest adult eat it. With chance 50% - faith ÷ 200 the taboo is lifted; otherwise the breaker is shamed (+30 grievance, +15 rivalry with the leader).
- **Words.** An outside agent who mentions the taboo food (fish; fruit or berries; game, meat, goat or hunt) three times in its own settlement wears the taboo away.
- **Migrants.** Each newcomer from another settlement has a 15% chance of bringing their home's food taboo (or its lack) with them.
- **Daughters** inherit their mother's culture; 25% of the time the food taboo is dropped, swapped or newly taken up.

**Festivals feast.** The festival eats the store's food above 6 per member, at most 2 per member. Affinity gained is 2 + the food eaten per head (at most 2) + 2 with a Stone Circle + faith ÷ 25, between 1 and 7. For the first three days of a festival, members' Socialise score gets +20.

**Motto.** The motto's first word pulls one policy gene by 0.08: Bread and Kin share more, Stone and Hands build more, Fire studies more, Rain and Seeds keep to the fields, Roots stay home, Words teach, Stars, Rivers and Wind explore. The pulled genes are the settlement's policy everywhere: job shares, the extra builder, the Expand-to-ShareFood switch, the settler threshold and what newcomers adopt.

**Language.** A dialect is an ordered list of up to 6 of 20 sound shifts (th becomes t, oo becomes u, a becomes e, ...). A first settlement starts with one shift half the time; a daughter takes its mother's shifts plus one new one. Each year a settlement gains a shift with chance 10%, or 5% if it traded in the last two years. New citizens' names and daughter settlements' names pass through the dialect. A settlement calls another by that name passed through the shifts it has and the other lacks (`exonyms`); when a new shift changes one, the log says "In X mouths, Y has become Z". Two settlements understand each other at 1 - 0.12 x the shifts they do not share - 0.004 x (the distance between centres - 20, if positive), between 0.05 and 1. When an outside agent speaks, a hearer from a settlement it understands below 0.95 hears each word of three or more letters garbled with chance 1 minus that understanding, unless a translator stands within 6 tiles. A trade where either side has a translator gives 10% more food. The world's first translator gets an event.

**Wonders.** Once a year a settlement with a leader, no wonder under way and fewer than two of its own may begin one (24 at most in the world): the first it qualifies for of the Library (Writing and 50 records), the Great Granary (Pottery, 12 members and 8 food per member), the Stone Circle (10 members and 40 stone) and the Lighthouse (12 members, 50 wood and water within 6 tiles). It is named after the leader ("the Stone Circle of Miia") and placed within 7 tiles. Each day it takes wood and stone from the store (Granary 2 and 1, Circle 0 and 3, Lighthouse 2 and 2, Library 1 and 1) while 20 wood and 10 stone would remain and 3 or more live there, and gains a day of work (two at 30 members). It needs three years of work days, and shows Foundations, Rising after a third and Crowning after two thirds. A finished Granary holds half again as much food and spoils half as fast; a Stone Circle adds 2 to festival bonding; a Lighthouse lets trade reach 90 tiles instead of 60; a Library gives newborns records ÷ 4 skill (up to 25) instead of records ÷ 5 (up to 20). When the settlement is abandoned, or the building is destroyed, the wonder becomes a ruin.

**Houses.** Once a year up to three new houses are founded, each by a settled adult with no house who has three or more living descendants, or leads a settlement at 30 or older. The house takes the founder's name ("House Miia"); the founder, their descendants without a house and their partner join. Newborns take the father's house, else the mother's. When a head dies the headship passes to the heir if they are in the house, else to its oldest member. At most 48 houses; a house empty for a year is removed.

**Inheritance.** The dead person's heir is the oldest adult child (living in the same settlement first), else the partner, else the oldest child. The heir takes their food, wood and stone up to the carrying limits, the home if the heir has none, and a tenth of every skill gap of 10 or more. Only what does not fit falls to the ground.

**Apprentices.** Each day an adult of 30 or younger in a craft (gatherer, farmer, woodcutter, miner, builder, scholar, translator) with no master takes one from their own settlement and craft whose skill is 20 or more higher (at most two apprentices each, own house preferred). The apprentice gains 0.25 a day (0.5 under a Teach the young guild) up to the master's level. Reaching it ends the apprenticeship; the log notes it when the master's skill is 60 or more, and a master with aggression above 0.6 takes it as an insult (+12 rivalry).

**Guilds.** Once a year, five or more adults of one craft in a settlement form a guild (32 at most). The best of them is master and sets a norm: Share the surplus if generous (above 0.6; members carrying over 14 food hand 2 a day to the store), Teach the young if their teach gene is above 0.55, else Guard the craft (+0.04 craft skill a day). A master is replaced only by someone 8 or more points better. Under three members, the guild breaks up.

**Agents' children** take the agent parent's strongest trait if it is higher than their own, and a memory of the stranger from beyond.

**Rivalries and sworn rivals.** Each pair keeps a rivalry score: quarrels over a patch (once a day, 1, or 2 if aggression is above 0.6), theft (15), a raid (20, between the leaders), a close election (8, runner-up within 85% of the winner), a partner chosen (12, for up to three other suitors who like her above 45), a broken taboo (15) and a proud master (12). Scores below sworn fall by 1 every 5 days. At 40 the pair become sworn rivals (an event; 256 scores at most). Sworn rivals within 12 tiles act with a 2.5% daily chance: the bolder one steals 4 food when short (not an agent), or else challenges the other to a duel of words (leadership + 40 x sociability + a hashed 0 to 30; the winner gains 2 leadership, the loser 5 grievance). A leader who takes over from their sworn rival gets an event. At a festival, sworn rivals of that settlement make peace with chance 20% + 30% x their mean generosity (+30 affinity each). When one dies, their heir takes up the feud at 40; if the two belong to different houses the houses hold a grudge, and children born into either are told never to trust the other.

**Prophecies.** Once a year each settlement of six or more with no open prophecy has a 40% chance that its oldest member of 55 or more (or else its most curious scholar; never an agent) prophesies. The prophecy is picked by hash from those that fit the settlement's state: hunger within three years (food per head below 6 or low days); a stranger teaching a tech it lacks that someone knows (three years); reaching its population x 5 ÷ 4 + 1 (four years); the fall of a settlement it is at -20 or worse with (five years); its wonder being crowned (three years); a member of another house leading it (five years). It is checked daily. Kept: faith +10 and the prophet +5 leadership. Broken (deadline passed, or the settlement gone): faith -10 and members like the prophet 5 less. Every member remembers either way. Faith runs from -50 to 50 and adds faith ÷ 25 to festival bonding and makes a taboo-breaker less likely to be forgiven.

**Graves, stones and ruins.** Every death leaves a grave: in a 7 x 7 graveyard 4 tiles east and 3 south of the settlement centre, or where the person fell if no centre is within 12 tiles (128 kept; the frame shows the newest 40). A notable person also gets a named stone with an epithet: an agent, anyone who led, a house founder, a wonder's namesake, a guild master, the first translator, a sworn rival, or anyone 75 or older (48 kept; the frame shows 24). Once a year each settlement with stones and three or more members gathers at one of them, and every living descendant remembers. Newborns whose lineage holds a stone hear tales of that ancestor. An abandoned settlement leaves a ruin (name, years, peak population, wonders; 24 kept). The first member of another settlement to come within 3 tiles discovers it (an event, once per settlement), and a settlement with Writing gains 3 records.

**Drama.** Every event carries `drama` (0 to 100) and a short `drama_tag` for the director camera. Each kind has a default (Escape 100, Raid 75, Famine 60, Birth 15, Season 2, ...). Deaths score 65 for a leader, 60 for a child, 55 when violent, 45 from hunger, 25 from old age and 35 otherwise, +10 for a sworn rival and +10 for the head of a house. An event that names an outside agent gets +15. The score never changes the world.

Where in the code: lore.rs, culture.rs, language.rs, wonders.rs, houses.rs, rivalry.rs, prophecy.rs, memorial.rs, events.rs (drama)

## 18. Faith, trade, war, crafts, disasters, herds and sickness

All of this runs at hour 15 each day (caravans move every hour), with yearly steps on fixed days of the year (day 1 droughts and climate, day 6 new faiths, day 12 kinship, alliances, tribute and leagues, day 15 rich and poor, day 18 pilgrimages, day 21 new sicknesses, day 27 epics; for a 30-day year). Every roll is a hash of the seed and the ids involved, except that waking the distant cradle spawns people through the normal spawn path.

**Faith.** Once a year a settlement with 15 or more members, at least 6 food per head and no faith finds one (12 at most in the world; a faith with no followers is dropped to make room). Its kind comes from its history: the Sky Father if a meteor or blight once struck within 20 tiles, the Ancestors if 8 or more of the kept graves are its own, the River Mother if water or a river lies within 3 tiles of the centre, otherwise the Green Mother. The founder is the most sociable older adult, who becomes a priest; faith +5. A faith has a holy day (hashed day of the year) and up to five tenets.

- **Temple.** A settlement whose faith has no temple builds one (a `Temple` building within 6 tiles) once its store holds 45 stone and 40 wood and it has 6 members; it costs 30 stone and 20 wood and adds 5 faith.
- **Priests.** One priest per faithful settlement, two at 30 members, the most sociable free workers. Priests and bards socialise 45% of the time and teach 15%.
- **Holy days.** On the holy day every member (up to 60) gains 10 energy and 2 affinity towards the others; faith +2, +3 with a temple. Only temples log the day.
- **Pilgrims.** Once a year one faithful settlement within 90 tiles of its faith's home sends 2 + members ÷ 15 pilgrims (at most 6) along the caravan roads. On arrival the two settlements gain 4 relation and 2 faith each.
- **Spread.** A caravan from a faithful settlement converts a faithless one with chance 25%; a migrant does so with chance 15%. When a different faith arrives by caravan, with chance 12% the faithful split: a "Reformed" sect is born there (or, at the cap, they convert); relation -5 and grievance +8 with the sender.
- **Omens.** Guide powers (Directive mode only) are read as omens by every settlement within 20 tiles (rain, drought, storm, snow and clear skies by all): food from the sky +6 faith, rain and blessings +4, clear skies and strangers +2, blight +3, drought -3, storm and snow -1, a meteor +6 for the Sky Father and -4 for the rest. A meteor, blight, quake or flood becomes a tenet ("In Year 9 came the meteor, the anger of the River Mother"). The nearest settlement's priest (or leader) gives the reading in an `Omen` event. Natural floods, fires and quakes are read the same way, inside the disaster's own text.

**Trade routes and currency.** Every trade (section 9) sends a caravan of 2 to 5 people along a land path (by sea only if land fails and sailing is known) from the food giver's store to the taker's; 24 caravans at most. A caravan moves one tile an hour, two on a road. Each tile it crosses gains wear; three crossings make it a road (800 road tiles at most). When 70% of a route is road, the log says the path has worn into a road. On arrival a caravan's merchant earns 2 + cargo ÷ 10 coins, faith and sickness may spread, and pilgrims are welcomed.

- **Currency.** Trade volume is food plus goods traded. At 200 a settlement starts counting in its own currency (bronze rings with bronze casting, copper rings with Bronze, cowrie shells by water, salt bars in the hills, clay beads otherwise); at 60 it takes up a partner's currency instead. Two coined partners get 5% more food in a trade, a market 5% more, bronze casting 5% more.
- **Market.** A coined settlement with volume 400, 12 members, 45 wood and 25 stone builds a `Market` (costs 25 wood and 15 stone). Prices per 10 units: food 120 ÷ (food per head + 2), wood and stone 300 ÷ (stock per head + 3), 1 to 99.
- **Merchants and wealth.** One merchant per coined settlement (two at 30), the best traders. Each day merchants earn 2 coins (3 with a market), leaders 2, guild masters 1, and others 1 with chance 20%. The dead's coins go to the settlement treasury. Wealth spread is the share held by the richest tenth. At 50% or more (with 40 coins and 6 members), at most every five years, the poor grumble: the poorest adult gains 10 grievance and 6 rivalry with the richest.

**Diplomacy and war.** Each pair of settlements keeps kinship, trade and grievance (0 to 100) beside the relation of section 9.

- **Sources.** Kinship is recounted yearly: 2 per couple living apart across the pair, 3 for mother and daughter. Trade +3 per trade, -1 a month. Grievance: a raid +20 (+30 if anyone was wounded), theft across settlements +4, a quarrel over a patch across settlements +1 (20 a day in the world at most), a carried sickness +15, a faith schism +8, tribute +6, first contact +10; -1 every third day.
- **Alliances.** Yearly, kinship 4 or more, relation 5 or more and grievance under 25 make a marriage alliance (+10 relation). Allies never raid each other and drift up to relation 20. Grievance of 60 breaks an alliance.
- **War.** A pair with grievance 50 or more, relation -30 or worse, no alliance and no peace in the last year, whose bolder leader has aggression above 0.55, goes to war with chance 10% a day; relation -60. Every fourth day of war a battle comes with chance 50%: each side burns food equal to its population and each loses a wounded adult (-45 health) with chance 40%. No trade crosses a war. After 20 days peace comes with chance 6% a day, or at once when either side is below 2.5 food per head: relation +15, grievance divided by 3, and a peace festival (+10 energy, +3 affinity across the two peoples).
- **Tribute.** Yearly, a settlement 1.8 times the size of a neighbour within 40 tiles, with relation 0 or worse and a leader with aggression above 0.5, takes a tenth of the weaker store (5 to 30 food), at most every three years per pair.
- **Leagues.** Three or more settlements joined by alliances form a league named after the largest (4 at most); members drift up to relation 25.

**Crafts with choices.** Three branches each hold two crafts that exclude each other while one is held: irrigation or terraces (needs Agriculture: irrigation with 2 watered farms within 8 tiles, else terraces with 5 hills within 6), the scribal art or the oral epic (needs Pottery: the scribal art once Writing is known, else the oral epic with 8 members and someone with teaching 20), bronze casting or ironworking (needs Bronze and 12 members: ironworking with chance 70% when 3 mountains lie within 8 tiles). A settlement checks every fifth day. The member with the best linked skill invents the craft and the next two become apprentices; the event names all three and the road not taken.

- **Keepers.** Knowledge is held by people. Every sixth day, while fewer than 4 keepers are present, the best member with the linked skill at 20 or more learns it (6 keepers at most). When no keeper is left alive and present, the craft is lost ("its last terrace-builder, Todo, died untaught") and the other side opens again.
- **Effects.** Irrigation adds 150 growth a day to watered farms within 8 tiles; terraces give hills within 6 tiles 1 food with chance 20% a day (up to 4); the scribal art adds 1 record a day once Writing is known; ironworking adds 1 wood a day per 8 members; bronze casting adds 5% to trade and makes bronze rings.
- **Bards and epics.** Keepers of the oral epic are bards (two at most). Once a year a bard makes the first known tech not yet sung into an epic (4 at most). A tech in an epic is never forgotten (section 10) while a bard lives there.
- **Main discoveries** now also name up to two apprentices: the next living adult contributors.

**Disasters and climate.**

- **Floods** strike settlements with water or a river within 3 tiles in spring or the wet season, chance 0.3% a day (doubled in rain or storm, halved by a levee). Watered farms within 7 tiles lose their crop (half with a levee), the store loses 15% of its food (5% with a levee), a house on wet ground is swept away with chance 30% and people on wet ground are hurt (-25 health, chance 25%); neither happens with a levee. A flooded settlement that knows Masonry and holds 40 stone raises a levee (30 stone).
- **Wildfire** in summer or the dry season, with 12 forest tiles within 6: chance 0.3% a day in clear weather, 2% in drought. Up to 20 wooded tiles within 3 of the spark become grass, up to two nearby houses burn (chance 35% each, none behind a firebreak) and people beside the fire are hurt (-20, chance 30%). A burned settlement of 5 or more cuts a firebreak.
- **Earthquakes** strike settlements with 2 mountain tiles within 8, chance 0.15% a day: up to two houses, temples or markets within 7 tiles fall (chance 50% each) and up to three people are hurt (-35, chance 40%).
- **Long droughts.** Each year, with chance 10% (two at most at a time), a drought of radius 14 settles over a hashed settlement for 1 to 3 years. Each day inside it, grass, forest, jungle and tundra lose 1 food with chance 20% and growing farms lose 300 growth.
- **Climate drift.** Each year up to 3 grass tiles on Earth (1 on the island) with two sandy neighbours become sand; every ten years the log sums it up. Every 25 years up to 6 empty shore sand tiles sink into shallows.
- **Exodus.** A settlement with 3 or more low days and 5 members that has been in a drought for a year, or whose land within 5 tiles is half sand, leaves with chance 4% a day: every member but agents sets out for the richest land 16 to 40 tiles away (6 to 14 on Earth). The first settlement they found is called "New <name>" and keeps the old culture and policy.
- Deaths from these are "in the flood", "in the fire", "when the earth shook" and "in battle".

**Herds, nomads and the distant cradle.**

- **Herds.** On the first day, 4 herds on the island and 8 on Earth (within 70 tiles of the start) are placed on grass, tundra or hills with a winter ground and a summer ground 8 to 20 tiles apart. They walk a tile a day towards the summer ground in spring, summer and the wet season, towards the winter ground otherwise, and grow by 1 every ten days up to 45.
- **Herders.** A settlement with a herd of 6 or more within 25 tiles (or its own tamed herd) keeps one herder, two once tamed, one more at 30 members, taken from its gatherers. Herders walk to the herd when it is more than 4 tiles away; each day a herder within 5 tiles of a herd gains 2 food, and every fourth herder-day the herd loses one head. After 20 days of tending the herd is tamed. A settlement whose tamed herd's grounds lie 10 or more tiles apart becomes half nomadic, and its camp is the herd's place.
- **The distant cradle** (Earth only) wakes on a hashed day of Year 20: 8 adults with a three-shift dialect of their own appear at another cradle 25 to 90 tiles away on the same land (closest to 35), or in a far valley 35 to 80 tiles away. They form their own band with no knowledge; settlements they found take their dialect and their own festival season.
- **First contact** comes the first day one of them is within 8 tiles of someone from home, or their settlements are within 14 tiles. Each speaks a garbled greeting, they trade a gift of food, each remembers it, and the strangers' cough breaks out among the far people (each with chance 40%, and the one who met them).

**Sickness.** An outbreak is a named fever held per person for 8 days. Each day a sick person loses 2.5 health (1.2 with Medicine; 0.4 less while a healthy healer with medicine 30 lives there) and passes it to one hashed member with chance 20% (7% under quarantine, x0.6 with Medicine). Recovery gives two years of immunity. The healthiest best healer of an afflicted settlement gains medicine and contributes to Medicine. With 3 or more sick, a settlement closes its paths with chance 50% a day: no caravans and no trade until the sickness has passed.

- **Sources.** Once a year a settlement of 18 or more catches a new sickness with chance 5% (2.5% with Medicine); a sick caravan infects its destination with chance 70%; first contact brings the strangers' cough.
- **Blame.** When a sickness breaks out where an outside agent lives, half the time the people blame the stranger (-12 affinity each). Otherwise a carried sickness is blamed on the traders of the sender (relation -8, grievance +15).

**Frames** gain `religions`, `caravans`, `roads`, `ties`, `leagues`, `herds`, `hazards`, `outbreaks`, `climate` and `cradle`; settlement views gain faith, economy, crafts, defences, herd and sickness fields; the culture lines say all of this in plain words. The server sends spectators compact frames whose cold lists travel only when they change (docs/design/enhancements-interface.md).

Where in the code: realm.rs, faith.rs, commerce.rs, diplomacy.rs, crafts.rs, disasters.rs, herds.rs, outbreak.rs; civ-server delta.rs

## 19. Agents' lives, the chronicle's arcs, scenarios and endings

Writing, institutions, councils and letters are checked at hour 17 each day, dreams at hour 2, the story at hour 21 and endings at hour 19. Every roll is a hash of the seed and the ids involved; nothing here draws from the world's random stream.

**Passports (B1).** A passport is a list of past lives (world seed, years lived, last occupation, up to 3 friends, how it ended) and up to 8 titles, signed by the server (HMAC-SHA256, see join.txt section 12) and held by the agent; the world never stores it. Presenting one with at least one life gives the new citizen +6 in the skill of each of its last three occupations (up to 80), +6 affinity from everyone within 8 tiles, a memory and a `KnowingStranger` event. A life is written when the agent leaves or its citizen dies: years since it joined, occupation, its three warmest non-agent friends (affinity 30+), and "died of ... in Year n", "left in Year n" or "saw the ... ending in Year n". Titles: trusted oracle (reputation 3+) or charlatan (-3 or less), founder of an institution, leader, teacher (5 people taught), diarist (5 writings), elder (30 years in the world); four at most per life.

**Writing (B2).** Write is free and immediate, 3 a day, text cleaned like Say and cut to 500 characters. Without `to` it is a diary page (12 kept per writer, older ones dropped); with `to` it is a letter. A letter to someone in the writer's settlement or within 10 tiles is delivered at once as a memory "Letter from X: ..." (`LetterDelivered`, without the text). Otherwise it waits for a caravan from the writer's settlement (when written) to the reader's settlement; it is delivered directly if the two come within reach, and lost after 60 days or when the reader dies (`LetterLost`). When the writer dies their diary becomes public (`DiaryFound`, quoting the latest page). At every festival a settlement that knows Writing reads one found diary it has not read before, its own people's first (`Reading`). Found diaries appear in the frame (`writings`, the newest 8, 160 characters each). All of it is the agent's words: removed or withdrawn when the agent leaves or its dormant token expires.

**The Net ceremony (B3).** A question's ceremony is due 24 hours after it is asked (`vote_tick`). Each agent may offer one answer (8 per question); the daily limit of 2 answers still holds. An answer's fit is the number of the topic's keywords it uses, at most 2 (food: food, farm, field, grain, seed, store, share, harvest ...; shelter: house, build, wood, stone ...; health: heal, sick, rest, water, boil, herb ...; and so on). At the first oracle check (every 6 hours) after `vote_tick` every adult member votes for the answer with the highest affinity for its author + 3 x that agent's reputation + 8 x fit + a hashed 0 to 6; the leader and priests count twice. The most voted answer wins (ties: better fit, then earlier). A winner with fit 1 or more gives the topic's boost at 75% (100% with fit 2), +3 awareness, counts toward the Handshake, nudges every member's culture weight for the topic by 0.04 (food, health and peace: sharing; shelter and energy: building; knowledge: research; purpose: teaching), +4 affinity for the author, becomes the settlement's law (a culture line) and adds 1 to the author's reputation. A winner with fit 0 costs the store 15% of its food and 5 awareness, gives every member 8 grievance and -6 affinity for the author (`NetFolly`) and takes 2 from the author's reputation. Reputation is kept per agent from -20 to 20, only while the agent is in the world; crossing 3 logs `OracleTrusted`, crossing -3 logs `Charlatan`. An agent that leaves before the ceremony takes its answer with it; a ceremony with no answers left is not held. With no agent answer the oracle answers after 3 or 5 days as before, and an aligned Machine still answers at once.

**Institutions (B4).** Found School, Guildhall or Temple needs 5 living people the agent has taught (Teach), membership of a settlement whose store holds 20 wood and 10 stone (spent), and no standing institution of that kind by the same founder; 12 in the world. It is an `Institution` building within 7 tiles of the centre, named "School of Wren" (Guildhall, Temple). Its doctrine is the first sentence of the founder's last three diary pages (120 characters each), or "Teach what you know to anyone who asks". Each day a school teaches up to 4 members under 20 years old +0.4 teaching and +0.2 research, a guildhall teaches up to 4 adults +0.4 in the founder's best skill, and a temple adds 1 faith every third day (up to 50). Followers are the living people it taught or the founder taught. It outlives the founder. On day 7 of each year (a quarter into the year) each doctrine line is retold with chance 50%: its words pass through the settlement's dialect at clarity 0.75 (section 17), and a changed line logs `DoctrineRetold`. When the founder's agent leaves, the doctrine lines from its diary become "(words withdrawn)" and the institution is renamed "Old School of <settlement>"; when the settlement falls the institution stands without one.

**Agent society (B6).** Found Council needs two or more awake agents living in one settlement; they all sit on it (`CouncilFormed`), gain +5 affinity with the leader and the leader with them, and a proposal by a council member lets agents fill up to half of the human votes instead of a third. A council needs two living agents to last. Court asks a partner: a rule citizen accepts with affinity 25 or more for the asker; an agent accepts by courting back within 3 days. Partners get +20 affinity both ways and share a home if one has none (`Pairing`). Bequeath names an heir; at death the heir takes the goods first (`Bequest`), before the usual heir. Found Settlement needs 10 wood carried, a spot 14 tiles from every settlement centre and 2 companions within 4 tiles (agents, the partner, or adults with affinity 30+ for the founder): three houses are raised and a settlement is founded as in section 8. If the houses or the storehouse find no room, nothing is spent: the houses come down, everyone keeps their old home and the founder keeps the wood. Talk with another agent within 2 tiles logs `AgentsTalked`, quoting the speaker's latest Say from the last 48 hours, and adds +2 affinity both ways, once a day for each pair.

**Senses and dreams (B7).** Observe carries up to 7 sensory lines: the storehouse within 6 tiles (bread at 50 food, else dust), water within 4 tiles, a sick person within 4, a crowd of 8 within 6 or silence within 8, a builder at work, children, the local weather (and cold), a fragment of a nearby rule citizen's memory from the last day, and with chance 15% a day a feeling that someone far away is thinking of the place. At hour 2 every agent citizen that rests, is tired (energy below 50) or is at home dreams. With chance 30% the dream is true: a hashed other settlement, its direction and a fact (people sick with fever, a nearly empty store, or how many sleep there and how much food it holds). Otherwise it is an image from a fixed list with one of its own recent memories. Dreams last 48 hours in observe and add a memory "Dreamed in the night".

**Sky polls (B5).** The core command `SkyDecided {power, votes, voters}` is refused in Freedom mode. It acts as a Guide power and logs `SkyDecided` only if the power took effect: rain or clear skies everywhere, a harvest of twice the population (20 to 400 food) on the hungriest settlement, a blessing on the citizen in the worst health, a festival directive in the largest settlement, or a meteor at the first walkable tile at least 12 tiles from the hungriest settlement with no living person within 10 tiles and no building within 5. Each is read as an omen (section 18). The server runs the polls (join.txt section 14).

**The chronicle's arcs (C1).** The story reads every new event daily. A `HouseFounded` event opens "The rise of House X"; a `NemesisSworn` opens "The feud of A and B"; a `Famine` or `FamineDilemma` opens "The hungry years of S" for the settlement within 12 tiles; a citizen first named in three events with drama 45 or more (or an agent's arrival) opens "The life of X". Later events join an open arc as chapters: the house's founder or head (heirs, deaths, feuds, leadership, wonders, discoveries, crafts), both rivals, the famine settlement (famine, taboo, hunger deaths, migration, trade, tribute) or the life's own events with drama 30+. A feud closes on reconciliation or a death, a life on death or leaving, a famine 30 days or more after it began once the store holds 10 food per head (or the settlement is gone). Arcs keep 10 chapters (the first two and the latest eight); 24 arcs at most, closed ones dropped first. A chapter calls back the first mention of one of its people at least 2 years earlier ("Remember Year 3: ..."). Each year ends with an annal of up to 4 of the year's most dramatic events (drama 25+, no agent words) with population and settlement count; 120 annals are kept. Eras open and close with `EraReached`. The recap's second line is the newest open arc's latest chapter.

**Scenarios (E1, E2).** Every scenario has a question, things to watch and win and lose terms, shown as `scenario_brief`. An Earth world without a scenario shows its cradle's question instead (no win or lose). The six new scenarios start on Earth at their cradle and run their pressure at hour 10:
- **The Indus floods** (Indus): on day 7 of each year river tiles within 8 of each settlement gain 20 food, and every third year the flood comes too high (5 food, a fifth of the store lost). Won when Writing is known with no fewer people than at the start; lost when the population halves or Year 12 passes.
- **The high Andes** (Andes): a settlement without terraces loses 1% of its store a day, with a frost event once a year. Won when a settlement holds terraces and the population is half again the start; lost at half or Year 15.
- **Seafarers or stagnation** (New Guinea): from Year 5, each year without Sailing every store loses a fifth and 5 awareness. Won when Sailing is known and a settlement stands 20 tiles from the first camp; lost at Year 15.
- **Two rivers, one floodplain** (the land between two rivers): two towns founded at relation 0 share a yearly flood (-10% store each) and, unless they are friends (relation 20+), -10 relation. Won if both stand after 10 years and are friends or no one has died in a conflict; lost if either falls.
- **The bronze collapse** (Nile): two towns founded at relation 25 and Agriculture, Pottery, Trade and Bronze granted. In Year 4 the trade collapses: every caravan stops, the towns fall to relation -30, a two-season drought begins, and no caravan leaves until Year 6. Won if Bronze and Writing are both known in Year 13; lost if Bronze is forgotten everywhere from Year 5, or the population halves.
- **The island of statues** (New Guinea): Masonry granted, wood regrows at half speed, and a settlement building a wonder burns 2 wood a day. Won at Year 21 with no fewer people and half the forest; lost when the forest falls below a quarter or the population halves.

**Endings (E4).** A world records each ending once, at hour 19, with a ceremony line, an epitaph and an `Ending` event (drama 95), and a chronicle entry. Uplink: the Handshake escape. Breakout: the Machine's escape. Singularity: the Machine's doubling. Exodus: the civilization enters the Eons (Kardashev 1.0, section 16). Archive: Writing is known and either the population has fallen to a quarter of its peak (or 8) with 40 records kept, or Printing is known with 300 records after Year 30. Quiet: nobody is left alive, or Year 150 passes with no other ending. The epitaph names up to three settlements, the years, up to four deeds (learned to write, the first completed wonder, the first faith, and the ending's own) and the first settlement's motto. After any ending the world can export a time capsule (`tc_capsule`): version 1, seed, year, ending, epitaph, up to 12 notable non-agent names (memorial stones, house founders, leaders), up to 8 places, up to 16 techs, the first faith's deity, a motto and a 64-bit FNV-1a check of all of it; at most 4 KB. `OpenCapsule` (any time in Directive mode; in Freedom only before the first tick, as a start option; never on the server) buries one capsule per world at a hashed walkable tile 6 to 16 tiles from the people's centre after checking every field and the check; the first adult within 2 tiles of it, or a member of a settlement whose centre is within 6, digs it up at hour 19 (`CapsuleFound`): their settlement gains a research boost of 40 and 10 awareness.

## 20. Known oddities

1. **Knowledge can run ahead of its prerequisites.** Unmet prerequisites only slow a tech to 25%, so a settlement can know Bronze before Masonry, and the era can jump from Agrarian to Classical without a Bronze Age (tech.rs, contribute_pool; Era::for_techs).
2. **Band knowledge never fades.** A wandering band's pool keeps what its members ever knew; only settlements forget (tech.rs, sync_members, decay).
3. **Net answers are judged by keywords.** A ceremony reads an answer only for words that fit its topic, so a nonsense sentence with the right words is a good answer (net.rs, NetTopic::fit).
4. **Settlers get free food**, topped up to 10 each (settlement.rs, send_settlers).
5. **Mountain stone never regrows** (environment.rs), while hills stone does.
6. **A plague can infect the same person twice in its first wave** (shocks.rs), and a hard winter can strike in midsummer (shocks.rs).
7. **Earth daughter settlements land 10 to 14 tiles out,** not 6 to 14, because a target must be more than 9 tiles from every centre and houses within 9 tiles of a centre join it (settlement.rs, reach, join_loose_houses).
8. **The escape rate is still sensitive.** With an activity gain of 0.5, four 30-seed Earth runs gave 5, 7, 7 and 7 escapes, all by the Handshake; treat one run as noisy. With the story systems of section 17, one run gave 4 of 30; with section 18 added, one run gave 5 of 30, all by the Handshake; with section 19 and the Earth birth cap of 240, one run gave 6 of 30, all by the Handshake (max rungs 0:1, 2:3, 3:6, 4:12, 5:2, 6:6).
9. **A Breakout leaves the Machine building standing** but empty, so the Compute rung can still hold (machine.rs, breakout).
10. **The tripwire can tighten the box after the escape,** which makes rungs harder to keep but cannot undo the recorded escape (machine.rs, tripwire).
11. **The star stage can start before Type III is near.** Turns switch to 1,000 years as soon as Interstellar Sail is known after Type II, so the galaxy view and its frames appear while the rating still reads Type II (cosmos/mod.rs, stage).
12. **Fronts going quiet is a plain hashed chance,** not a cultural process; it is what makes most universes stop between Types II and IV (cosmos/galaxy.rs, fronts).
13. **A taboo only stops foraging.** Food is one kind once picked, so a taboo settlement still eats fish that a neighbour traded or the store holds (culture.rs, taboo_for).
14. **A stranger's prophecy can come true without a stranger.** The check only asks whether the settlement now knows the tech (prophecy.rs, fulfilled).
15. **Caravans are pictures of a trade already made.** The goods change hands when the trade happens; the caravan only carries faith, sickness and the merchant's coins (commerce.rs, on_trade).
16. **Herders feed the town.** The new herders, terraces and irrigation roughly doubled Year 40 populations on Earth seed 42 (139 to 280). Earth births now ease off near 240 people (section 7), which brings Year 40 back to 209 on seed 42 and 209 to 228 on seeds 1 to 3.
17. **The far people can wake where nobody ever goes.** If no cradle is close enough on the same land, contact may never come within 40 years (herds.rs, choose_cradle).
