use serde::{Deserialize, Serialize};

use crate::agent::Item;
use crate::chronicle;
use crate::citizen::{Faction, Goal, Harm, MemoryKind, Occupation, chebyshev};
use crate::culture::FoodSource;
use crate::decide::SEARCH_LONG;
use crate::directive::{Directive, DirectiveStatus};
use crate::environment::Season;
use crate::events::EventKind;
use crate::rng::Rng;
use crate::settlement::{adjust_relation, best_food_region, reach, food_per_head, members_of, set_relation};
use crate::world::World;

struct MottoNoun {
    word: &'static str,
    plural: bool,
}

const fn one(word: &'static str) -> MottoNoun {
    MottoNoun { word, plural: false }
}

const fn many(word: &'static str) -> MottoNoun {
    MottoNoun { word, plural: true }
}

const MOTTO_FIRST: [MottoNoun; 12] = [
    one("Bread"),
    one("Stone"),
    one("Fire"),
    one("Kin"),
    one("Rain"),
    many("Roots"),
    many("Hands"),
    many("Stars"),
    many("Rivers"),
    many("Words"),
    many("Seeds"),
    one("Wind"),
];

struct MottoPhrase {
    singular: &'static str,
    plural: &'static str,
}

const fn phrase(singular: &'static str, plural: &'static str) -> MottoPhrase {
    MottoPhrase { singular, plural }
}

const MOTTO_SECOND: [MottoPhrase; 12] = [
    phrase("{} before pride", "{} before pride"),
    phrase("{} binds us", "{} bind us"),
    phrase("{} endures", "{} endure"),
    phrase("{} for all", "{} for all"),
    phrase("{} remembers", "{} remember"),
    phrase("{} never sleeps", "{} never sleep"),
    phrase("{} walks with us", "{} walk with us"),
    phrase("{} lights the way", "{} light the way"),
    phrase("{} feeds the bold", "{} feed the bold"),
    phrase("{} outlasts kings", "{} outlast kings"),
    phrase("{} keeps the faith", "{} keep the faith"),
    phrase("{} carries us home", "{} carry us home"),
];

pub(crate) fn motto(first: u8, second: u8) -> String {
    let noun = &MOTTO_FIRST[usize::from(first) % MOTTO_FIRST.len()];
    let template = &MOTTO_SECOND[usize::from(second) % MOTTO_SECOND.len()];
    let pattern = if noun.plural { template.plural } else { template.singular };
    pattern.replacen("{}", noun.word, 1)
}

const GRIEVANCE_LIMIT: f32 = 60.0;
const DEEP_FEUD_HEAL_DAYS: u64 = 10;

#[derive(Clone, Debug)]
pub(crate) struct Culture {
    pub name_style: u32,
    pub festival_season: Season,
    pub taboo: Item,
    pub motto: (u8, u8),
    pub food_taboo: Option<FoodSource>,
    pub taboo_since: u64,
    pub dialect: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CultureView {
    pub motto: String,
    pub festival_season: Season,
    pub taboo: Item,
    pub name_style: u32,
    #[serde(default)]
    pub food_taboo: Option<FoodSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub food_taboo_since_year: Option<u64>,
    #[serde(default)]
    pub dialect: Vec<String>,
    #[serde(default)]
    pub lines: Vec<String>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct FactionCounts {
    pub prophets: u32,
    pub contrarians: u32,
}

fn random_taboo(rng: &mut Rng) -> Item {
    match rng.below(5) {
        0 => Item::Food,
        1 | 2 => Item::Wood,
        _ => Item::Stone,
    }
}

impl Culture {
    pub(crate) fn new(rng: &mut Rng) -> Culture {
        Culture {
            name_style: rng.below(1000),
            festival_season: Season::from_index(u64::from(rng.below(4))),
            taboo: random_taboo(rng),
            motto: (rng.below(MOTTO_FIRST.len() as u32) as u8, rng.below(MOTTO_SECOND.len() as u32) as u8),
            food_taboo: None,
            taboo_since: 0,
            dialect: Vec::new(),
        }
    }

    pub(crate) fn drifted(&self, rng: &mut Rng) -> Culture {
        let mut next = self.clone();
        match rng.below(4) {
            0 => next.name_style = rng.below(1000),
            1 => next.festival_season = Season::from_index(u64::from(rng.below(4))),
            2 => next.taboo = random_taboo(rng),
            _ => {
                if rng.chance(0.5) {
                    next.motto.0 = rng.below(MOTTO_FIRST.len() as u32) as u8;
                } else {
                    next.motto.1 = rng.below(MOTTO_SECOND.len() as u32) as u8;
                }
            }
        }
        next
    }

    pub(crate) fn motto_text(&self) -> String {
        motto(self.motto.0, self.motto.1)
    }

    fn blended_from(&self, other: &Culture, rng: &mut Rng) -> Culture {
        let mut next = self.clone();
        match rng.below(3) {
            0 => next.motto = other.motto,
            1 => next.festival_season = other.festival_season,
            _ => next.taboo = other.taboo,
        }
        next
    }
}

pub(crate) fn faction_counts(world: &World, settlement: u32) -> FactionCounts {
    let mut counts = FactionCounts::default();
    for citizen in &world.citizens {
        if !citizen.alive || citizen.settlement != Some(settlement) {
            continue;
        }
        match citizen.faction {
            Some(Faction::Prophet) => counts.prophets += 1,
            Some(Faction::Contrarian) => counts.contrarians += 1,
            None => {}
        }
    }
    counts
}

pub(crate) fn raise_awareness(world: &mut World, position: (u16, u16), radius: i32, amount: f32) {
    let witnesses: Vec<u32> = world
        .citizens
        .iter()
        .filter(|c| c.alive && chebyshev(c.position(), position) <= radius)
        .filter_map(|c| c.settlement)
        .collect();
    for settlement in world.settlements.iter_mut() {
        if witnesses.contains(&settlement.id) {
            settlement.awareness = (settlement.awareness + amount).min(100.0);
        }
    }
}

pub(crate) fn raise_settlement_awareness(world: &mut World, scope: Option<u32>, amount: f32) {
    for settlement in world.settlements.iter_mut() {
        if scope.is_none_or(|sid| sid == settlement.id) {
            settlement.awareness = (settlement.awareness + amount).min(100.0);
        }
    }
}

pub(crate) fn spread_culture(world: &mut World, from: u32, to: u32) {
    if !world.rng.chance(0.3) {
        return;
    }
    let Some(source) = world.settlement(from).map(|s| s.culture.clone()) else {
        return;
    };
    let Some(index) = world.settlement_index(to) else {
        return;
    };
    let mut rng = world.rng.clone();
    let next = world.settlements[index].culture.blended_from(&source, &mut rng);
    world.rng = rng;
    world.settlements[index].culture = next;
}

pub(crate) fn on_directive(world: &mut World, scope: Option<u32>, directive: &Directive) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let description = directive.describe();
    let mut prophets: Vec<u32> = Vec::new();
    for index in 0..world.citizens.len() {
        let eligible = {
            let c = &world.citizens[index];
            c.alive
                && c.is_adult(tpy)
                && !c.is_agent()
                && c.faction.is_none()
                && c.settlement.is_some()
                && scope.is_none_or(|sid| c.settlement == Some(sid))
        };
        if !eligible {
            continue;
        }
        let personality = world.citizens[index].personality;
        let fit = directive.fit(&personality);
        let zeal = personality.ambition + personality.sociability;
        if zeal > 1.2 && fit > 0.55 && world.rng.chance(0.5) {
            world.citizens[index].faction = Some(Faction::Prophet);
            world.citizens[index].remember(tick, MemoryKind::Faction, format!("Became a prophet of the call to {description}"));
            prophets.push(world.citizens[index].id);
        } else if personality.aggression > 0.7 && personality.generosity < 0.35 && world.rng.chance(0.5) {
            world.citizens[index].faction = Some(Faction::Contrarian);
            world.citizens[index].remember(tick, MemoryKind::Faction, format!("Refused the call to {description}"));
        }
    }
    let Some(first) = prophets.first().and_then(|id| world.citizen_index(*id)) else {
        return;
    };
    let name = world.citizens[first].name.clone();
    let position = world.citizens[first].position();
    let text = match prophets.len() {
        1 => format!("{name} rose as a prophet of the call to {description}"),
        count => format!(
            "{name} and {} rose as prophets of the call to {description}",
            crate::text::count((count - 1) as u64, "other", "others")
        ),
    };
    prophets.truncate(12);
    world.log(EventKind::ProphetRose, text, prophets, position);
}

pub(crate) fn on_new_leader(world: &mut World, settlement: u32, leader: u32) {
    let Some(index) = world.citizen_index(leader) else {
        return;
    };
    if world.citizens[index].personality.generosity <= 0.7 {
        return;
    }
    let hostile: Vec<u32> = world
        .settlement(settlement)
        .map(|s| s.relations.iter().filter(|(_, v)| **v < -10).map(|(id, _)| *id).collect())
        .unwrap_or_default();
    for other in hostile {
        truce(world, settlement, other, "a generous new leader");
    }
}

fn truce(world: &mut World, a: u32, b: u32, reason: &str) {
    set_relation(world, a, b, 10);
    let (Some(first), Some(second)) = (world.settlement(a), world.settlement(b)) else {
        return;
    };
    let text = format!("{} and {} made a truce thanks to {}", first.name, second.name, reason);
    let center = first.center;
    world.log(EventKind::Truce, text, Vec::new(), center);
}

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != 9 {
        return;
    }
    adopt_policies(world);
    factions(world);
    schisms(world);
    festivals(world);
    let tpy = u64::from(world.config.ticks_per_year);
    if world.tick % tpy < 24 {
        drift_cultures(world);
    }
    if world.tick % world.season_len() < 24 {
        fade_awareness(world);
    }
    relations(world);
    raids(world);
    thefts(world);
    grievance_and_exile(world);
}

fn adopt_policies(world: &mut World) {
    for index in 0..world.citizens.len() {
        let (alive, settlement, joined, origin) = {
            let c = &world.citizens[index];
            (c.alive, c.settlement, c.joined_settlement, c.origin)
        };
        if !alive {
            continue;
        }
        let Some(sid) = settlement else {
            continue;
        };
        if joined == Some(sid) {
            continue;
        }
        if joined.is_some() || origin.is_some() {
            if let Some(weights) = world.settlement(sid).map(|s| s.policy()) {
                world.citizens[index].adopt_culture(weights);
            }
            if let Some((from, _)) = origin.filter(|(from, _)| *from != sid) {
                if world.rng.chance(0.2) {
                    spread_culture(world, from, sid);
                }
                let citizen = world.citizens[index].id;
                crate::culture::migrant_arrives(world, from, sid, citizen);
                crate::faith::carried(world, from, sid, crate::faith::Carrier::Migrant);
            }
        }
        world.citizens[index].joined_settlement = Some(sid);
    }
}

fn active_directive_for(world: &World, settlement: u32) -> Option<Directive> {
    world
        .directives
        .iter()
        .filter(|d| d.public.status == DirectiveStatus::Active)
        .find(|d| d.public.settlement.is_none_or(|sid| sid == settlement))
        .map(|d| d.public.directive.clone())
}

fn factions(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let members = members_of(world, id);
        if members.is_empty() {
            continue;
        }
        let Some(directive) = active_directive_for(world, id) else {
            for &member in &members {
                if world.citizens[member].faction.is_some() && world.rng.chance(0.04) {
                    world.citizens[member].faction = None;
                }
            }
            continue;
        };
        let zealots: Vec<(usize, Faction)> =
            members.iter().filter_map(|&m| world.citizens[m].faction.map(|f| (m, f))).collect();
        for (_, faction) in zealots {
            let pick = members[world.rng.below(members.len() as u32) as usize];
            let c = &world.citizens[pick];
            if c.faction.is_some() || c.is_agent() || !c.is_adult(tpy) {
                continue;
            }
            let convert = match faction {
                Faction::Prophet => directive.fit(&c.personality) > 0.35 && world.rng.chance(0.15),
                Faction::Contrarian => c.personality.aggression > 0.45 && world.rng.chance(0.12),
            };
            if convert {
                world.citizens[pick].faction = Some(faction);
            }
        }
    }
}

fn schisms(world: &mut World) {
    let days_per_season = world.days_per_season();
    let tpy = world.config.ticks_per_year;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let counts = faction_counts(world, id);
        let total = counts.prophets + counts.contrarians;
        let split = total >= 6 && counts.prophets.min(counts.contrarians) * 10 >= total * 4;
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        if split {
            world.settlements[index].split_days += 1;
        } else {
            world.settlements[index].split_days = 0;
        }
        if world.settlements[index].split_days < days_per_season {
            continue;
        }
        world.settlements[index].split_days = 0;
        let center = world.settlements[index].center;
        let leader = world.settlements[index].leader;
        let name = world.settlements[index].name.clone();
        let leaving = if counts.prophets < counts.contrarians { Faction::Prophet } else { Faction::Contrarian };
        let reach = reach(world);
        let target = best_food_region(world, center, reach.schism, reach.spacing);
        let members = members_of(world, id);
        let mut movers: Vec<usize> = members
            .iter()
            .copied()
            .filter(|&m| {
                let c = &world.citizens[m];
                c.faction == Some(leaving) && c.is_adult(tpy) && !c.is_agent() && Some(c.id) != leader
            })
            .collect();
        for &member in &members {
            world.citizens[member].faction = None;
        }
        let Some(target) = target else {
            continue;
        };
        let mover_ids: Vec<u32> = movers.iter().map(|&m| world.citizens[m].id).collect();
        for &member in &members {
            let c = &world.citizens[member];
            if !c.is_adult(tpy) && c.parents.iter().any(|p| mover_ids.contains(p)) {
                movers.push(member);
            }
        }
        if movers.len() < 3 {
            continue;
        }
        let tick = world.tick;
        let mut pathfinder = std::mem::take(&mut world.pathfinder);
        let mut ids_moved = Vec::new();
        for &mover in &movers {
            let start = world.citizens[mover].position();
            pathfinder.can_sail = world.can_sail(mover);
            let path = pathfinder.path_to(&world.grid, start, target, SEARCH_LONG);
            let adult = world.citizens[mover].is_adult(tpy);
            let citizen = &mut world.citizens[mover];
            citizen.home = None;
            citizen.settlement = None;
            citizen.origin = Some((id, true));
            if adult {
                citizen.settler_target = Some(target);
                citizen.settler_since = Some(tick);
                citizen.occupation = Occupation::Builder;
            }
            if let Some(path) = path {
                citizen.goal = Goal::Migrate;
                citizen.target = Some(target);
                citizen.path = path;
            }
            citizen.remember(tick, MemoryKind::Migrated, format!("Broke away from {name}"));
            ids_moved.push(citizen.id);
        }
        world.pathfinder = pathfinder;
        let side = if leaving == Faction::Prophet { "prophets" } else { "contrarians" };
        let text = format!("Schism in {name}: {} {side} left to found their own home", ids_moved.len());
        ids_moved.truncate(12);
        world.log(EventKind::Schism, text.clone(), ids_moved, center);
        chronicle::record(world, format!("Schism in {name}"), text);
    }
}

fn festivals(world: &mut World) {
    let season_len = world.season_len();
    if world.tick % season_len >= 24 {
        return;
    }
    let season = world.season;
    let tick = world.tick;
    let ids: Vec<u32> = world
        .settlements
        .iter()
        .filter(|s| s.culture.festival_season == season && s.festival_until <= tick)
        .map(|s| s.id)
        .collect();
    for id in ids {
        let members = members_of(world, id);
        if members.len() < 3 {
            continue;
        }
        let member_ids: Vec<u32> = members.iter().map(|&m| world.citizens[m].id).collect();
        let feasted = crate::culture::feast(world, id, members.len());
        let bond = festival_bond(world, id, feasted, members.len());
        for &member in &members {
            let citizen = &mut world.citizens[member];
            citizen.energy = (citizen.energy + 20.0).min(100.0);
            for &other in &member_ids {
                citizen.adjust_affinity(other, bond);
            }
            let memory = if feasted > 0 { "Feasted and danced at the festival" } else { "Danced at the festival" };
            citizen.remember(tick, MemoryKind::Festival, memory.to_string());
        }
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        world.settlements[index].festival_until = tick + season_len;
        let name = world.settlements[index].name.clone();
        let label = season.label().to_lowercase();
        let motto = world.settlements[index].culture.motto_text();
        let text = if feasted > 0 {
            format!("{name} held its {label} festival and feasted on {feasted} food: \"{motto}\"")
        } else {
            format!("{name} held its {label} festival: \"{motto}\"")
        };
        let center = world.settlements[index].center;
        world.log(EventKind::Festival, text, Vec::new(), center);
        crate::rivalry::festival(world, id);
        crate::saga::festival_reading(world, id);
    }
}

fn festival_bond(world: &World, settlement: u32, feasted: u32, members: usize) -> i32 {
    let per_head = (feasted / members.max(1) as u32).min(2) as i32;
    let circle = crate::wonders::has(world, settlement, crate::wonders::WonderKind::StoneCircle);
    let faith = world.settlement(settlement).map_or(0, |s| i32::from(s.faith) / 25);
    (2 + per_head + if circle { 2 } else { 0 } + faith).clamp(1, 7)
}

fn drift_cultures(world: &mut World) {
    let mut rng = world.rng.clone();
    for settlement in world.settlements.iter_mut() {
        if rng.below(12) == 0 {
            settlement.culture = settlement.culture.drifted(&mut rng);
        }
    }
    world.rng = rng;
}

fn fade_awareness(world: &mut World) {
    for settlement in world.settlements.iter_mut() {
        settlement.deaths_recent *= 0.8;
        if !settlement.has_library() {
            settlement.awareness = (settlement.awareness - 1.0).max(0.0);
        }
    }
}

fn peace_directive(world: &World, settlement: u32) -> bool {
    world.directives.iter().any(|d| {
        d.public.status == DirectiveStatus::Active
            && d.public.directive == Directive::Peace
            && d.public.settlement.is_none_or(|sid| sid == settlement)
    })
}

fn relations(world: &mut World) {
    let day = world.tick / 24;
    let pairs: Vec<(u32, u32, (u16, u16), (u16, u16))> = world
        .settlements
        .iter()
        .enumerate()
        .flat_map(|(i, a)| world.settlements[i + 1..].iter().map(move |b| (a.id, b.id, a.center, b.center)))
        .collect();
    for (a, b, center_a, center_b) in pairs {
        let near = chebyshev(center_a, center_b) <= 30;
        let scarce = food_per_head(world, a) < 4.0 || food_per_head(world, b) < 4.0;
        let current = world.settlement(a).map_or(0, |s| s.relation(b));
        if near && scarce {
            adjust_relation(world, a, b, -1);
        } else if current != 0 && current > -40 && day % 3 == 0 {
            adjust_relation(world, a, b, if current > 0 { -1 } else { 1 });
        } else if current <= -40 && day % DEEP_FEUD_HEAL_DAYS == 0 {
            adjust_relation(world, a, b, 1);
        }
        let current = world.settlement(a).map_or(0, |s| s.relation(b));
        if current < -10 && (peace_directive(world, a) || peace_directive(world, b)) {
            truce(world, a, b, "a call for peace");
        }
    }
}

fn raids(world: &mut World) {
    let tick = world.tick;
    let season_len = world.season_len();
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for raider in ids {
        let Some(index) = world.settlement_index(raider) else {
            continue;
        };
        if world.settlements[index].last_raid_tick.is_some_and(|last| last + season_len > tick) {
            continue;
        }
        let Some(leader) = world.settlements[index].leader.and_then(|l| world.citizen_index(l)) else {
            continue;
        };
        let aggression = world.citizens[leader].personality.aggression;
        if aggression <= 0.6 || food_per_head(world, raider) >= 4.0 || peace_directive(world, raider) {
            continue;
        }
        let center = world.settlements[index].center;
        let victim = world
            .settlements
            .iter()
            .filter(|s| s.id != raider && chebyshev(s.center, center) <= 35 && s.food > 30)
            .filter(|s| world.settlements[index].relation(s.id) < 10)
            .filter(|s| !crate::diplomacy::allied(world, raider, s.id))
            .max_by_key(|s| (s.food, std::cmp::Reverse(s.id)))
            .map(|s| s.id);
        let Some(victim) = victim else {
            continue;
        };
        let chance = 0.06 + (aggression - 0.6) * 0.25;
        if !world.rng.chance(chance) {
            continue;
        }
        raid(world, raider, victim, leader);
    }
}

fn wound_one(world: &mut World, settlement: u32) -> Option<u32> {
    let tpy = world.config.ticks_per_year;
    let members: Vec<usize> = members_of(world, settlement)
        .into_iter()
        .filter(|&m| world.citizens[m].is_adult(tpy) && !world.citizens[m].is_agent())
        .collect();
    if members.is_empty() {
        return None;
    }
    let pick = members[world.rng.below(members.len() as u32) as usize];
    let citizen = &mut world.citizens[pick];
    citizen.health -= 70.0;
    citizen.harm = Harm::Raid;
    Some(citizen.id)
}

fn raid(world: &mut World, raider: u32, victim: u32, leader: usize) {
    let tick = world.tick;
    let (Some(r), Some(v)) = (world.settlement_index(raider), world.settlement_index(victim)) else {
        return;
    };
    let food = (world.settlements[v].food * 3 / 10).min(80);
    let wood = world.settlements[v].wood / 5;
    world.settlements[v].food -= food;
    world.settlements[v].wood -= wood;
    world.settlements[r].food += food;
    world.settlements[r].wood += wood;
    world.settlements[r].last_raid_tick = Some(tick);
    let mut wounded = Vec::new();
    if world.rng.chance(0.3) {
        wounded.extend(wound_one(world, victim));
    }
    if world.rng.chance(0.15) {
        wounded.extend(wound_one(world, raider));
    }
    adjust_relation(world, raider, victim, -35);
    crate::diplomacy::grieve(world, raider, victim, if wounded.is_empty() { 20 } else { 30 });
    let leader_id = world.citizens[leader].id;
    world.citizens[leader].grievance += if wounded.is_empty() { 25.0 } else { 45.0 };
    world.citizens[leader].remember(tick, MemoryKind::Raided, "Led a raid on our neighbours".to_string());
    for member in members_of(world, victim) {
        world.citizens[member].adjust_affinity(leader_id, -25);
    }
    let raider_name = world.settlements[r].name.clone();
    let victim_name = world.settlements[v].name.clone();
    if let Some(defender) = world.settlements[v].leader {
        crate::rivalry::offend(world, defender, leader_id, 20, &format!("the raid on {victim_name}"));
    }
    let text = if wounded.is_empty() {
        format!("{raider_name} raided {victim_name} and took {food} food")
    } else {
        format!("{raider_name} raided {victim_name}, took {food} food and left {} wounded", wounded.len())
    };
    let mut citizens = vec![leader_id];
    citizens.extend(wounded);
    let center = world.settlements[v].center;
    world.log(EventKind::Raid, text, citizens, center);
}

fn thefts(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    for thief in 0..world.citizens.len() {
        let candidate = {
            let c = &world.citizens[thief];
            c.alive
                && c.is_adult(tpy)
                && !c.is_agent()
                && c.personality.aggression > 0.75
                && c.personality.generosity < 0.25
                && c.hunger > 65.0
                && c.inventory.food == 0
        };
        if !candidate {
            continue;
        }
        let position = world.citizens[thief].position();
        let victim = (0..world.citizens.len()).find(|&other| {
            let o = &world.citizens[other];
            other != thief && o.alive && o.inventory.food >= 6 && chebyshev(o.position(), position) <= 3
        });
        let Some(victim) = victim else {
            continue;
        };
        world.citizens[victim].inventory.food -= 5;
        world.citizens[thief].inventory.food += 5;
        world.citizens[thief].grievance += 15.0;
        let thief_id = world.citizens[thief].id;
        let thief_name = world.citizens[thief].name.clone();
        let victim_name = world.citizens[victim].name.clone();
        world.citizens[victim].adjust_affinity(thief_id, -20);
        world.citizens[victim].remember(tick, MemoryKind::Stole, format!("{thief_name} stole my food"));
        world.citizens[thief].remember(tick, MemoryKind::Stole, format!("Took food from {victim_name}"));
        let victim_id = world.citizens[victim].id;
        crate::rivalry::offend(world, victim_id, thief_id, 15, "stolen food");
        if let (Some(a), Some(b)) = (world.citizens[victim].settlement, world.citizens[thief].settlement) {
            crate::diplomacy::grieve(world, a, b, 4);
        }
    }
}

fn grievance_and_exile(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let mut accused: Vec<usize> = Vec::new();
    for index in 0..world.citizens.len() {
        let citizen = &mut world.citizens[index];
        if !citizen.alive {
            continue;
        }
        citizen.grievance = (citizen.grievance - 1.0).max(0.0);
        if citizen.grievance >= GRIEVANCE_LIMIT && citizen.settlement.is_some() {
            accused.push(index);
        }
    }
    for index in accused {
        let Some(sid) = world.citizens[index].settlement else {
            continue;
        };
        let target = world.citizens[index].id;
        let mut human_voters = 0u32;
        let mut human_yes = 0u32;
        let mut agent_voters = 0u32;
        let mut agent_yes = 0u32;
        for other in members_of(world, sid) {
            let c = &world.citizens[other];
            if other == index || !c.is_adult(tpy) {
                continue;
            }
            let yes = c.affinity(target) < 15;
            if c.is_agent() {
                agent_voters += 1;
                agent_yes += u32::from(yes);
            } else {
                human_voters += 1;
                human_yes += u32::from(yes);
            }
        }
        let agent_cap = human_voters / 3;
        let voters = human_voters + agent_voters.min(agent_cap);
        let yes = human_yes + agent_yes.min(agent_cap);
        world.citizens[index].grievance -= 20.0;
        if voters == 0 || yes * 2 <= voters {
            continue;
        }
        exile(world, index, sid, yes, voters);
    }
}

pub(crate) fn exile(world: &mut World, index: usize, settlement: u32, yes: u32, voters: u32) {
    let tick = world.tick;
    let until = tick + 2 * u64::from(world.config.ticks_per_year);
    let id = world.citizens[index].id;
    let position = world.citizens[index].position();
    let name = world.settlement(settlement).map(|s| s.name.clone()).unwrap_or_default();
    if let Some(s) = world.settlement_index(settlement) {
        if world.settlements[s].leader == Some(id) {
            world.settlements[s].leader = None;
        }
    }
    let target = best_food_region(world, position, reach(world).exile, 0);
    let path = target.and_then(|t| {
        let mut pathfinder = std::mem::take(&mut world.pathfinder);
        pathfinder.can_sail = world.can_sail(index);
        let path = pathfinder.path_to(&world.grid, position, t, SEARCH_LONG);
        world.pathfinder = pathfinder;
        path
    });
    let citizen = &mut world.citizens[index];
    citizen.settlement = None;
    citizen.home = None;
    citizen.joined_settlement = None;
    citizen.exiled_from = Some(settlement);
    citizen.exiled_until = Some(until);
    citizen.grievance = 0.0;
    citizen.faction = None;
    if citizen.occupation == Occupation::Leader {
        citizen.occupation = Occupation::Gatherer;
    }
    if let (Some(path), Some(target)) = (path, target) {
        citizen.goal = Goal::Migrate;
        citizen.target = Some(target);
        citizen.path = path;
    }
    citizen.remember(tick, MemoryKind::Exiled, format!("Exiled from {name}"));
    let text = format!("{} was exiled from {} by vote ({}/{})", citizen.name, name, yes, voters);
    world.log(EventKind::Exiled, text, vec![id], position);
}

#[cfg(test)]
mod tests {
    use super::{MOTTO_FIRST, MOTTO_SECOND, motto};

    #[test]
    fn every_motto_agrees_in_number() {
        assert_eq!(motto(8, 10), "Rivers keep the faith");
        assert_eq!(motto(0, 10), "Bread keeps the faith");
        assert_eq!(motto(7, 2), "Stars endure");
        assert_eq!(motto(3, 0), "Kin before pride");
        for first in 0..MOTTO_FIRST.len() as u8 {
            for second in 0..MOTTO_SECOND.len() as u8 {
                let text = motto(first, second);
                assert!(!text.contains("{}"), "{text}");
                assert!(!text.contains("s keeps") && !text.contains("s endures") && !text.contains("s binds"), "{text}");
            }
        }
    }
}
