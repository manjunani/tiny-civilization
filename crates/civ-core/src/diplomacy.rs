use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::{Harm, MemoryKind, chebyshev};
use crate::events::{Drama, EventKind};
use crate::lore::{roll, year_of};
use crate::realm::{adults_of, place};
use crate::settlement::{adjust_relation, food_per_head, members_of, population_of, set_relation};
use crate::world::World;

const WAR_SALT: u64 = 0xD191_0001;
const BATTLE_SALT: u64 = 0xD191_0002;
const PEACE_SALT: u64 = 0xD191_0003;
const CAP: u16 = 100;
const WAR_GRIEVANCE: u16 = 50;
const WAR_RELATION: i8 = -30;
const WAR_MIN_DAYS: u64 = 20;
const BATTLE_EVERY: u64 = 4;
const ALLIANCE_KINSHIP: u16 = 4;
const TRIBUTE_RATIO: u32 = 18;
const TRIBUTE_RANGE: i32 = 40;
const PATCH_GRIEVANCE_PER_DAY: u16 = 20;
const LEAGUE_CAP: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct War {
    pub since: u64,
    pub attacker: u32,
    pub battles: u16,
    pub fallen: u16,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Tie {
    pub kinship: u16,
    pub trade: u16,
    pub grievance: u16,
    pub allied: Option<u64>,
    pub war: Option<War>,
    pub tribute: Option<(u32, u64)>,
    pub peace: Option<u64>,
}

#[derive(Clone, Debug)]
pub(crate) struct League {
    pub id: u32,
    pub name: String,
    pub members: Vec<u32>,
    pub founded: u64,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Diplomacy {
    pub ties: BTreeMap<(u32, u32), Tie>,
    pub leagues: Vec<League>,
    pub next_league: u32,
    pub patch_today: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Standing {
    Neutral,
    Allied,
    War,
    Tribute,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TieView {
    pub a: u32,
    pub b: u32,
    pub kinship: u16,
    pub trade: u16,
    pub grievance: u16,
    pub relation: i8,
    pub standing: Standing,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since_year: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payer: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LeagueView {
    pub id: u32,
    pub name: String,
    pub members: Vec<u32>,
    pub founded_year: u64,
}

fn key(a: u32, b: u32) -> (u32, u32) {
    (a.min(b), a.max(b))
}

fn tie_mut(world: &mut World, a: u32, b: u32) -> Option<&mut Tie> {
    if a == b || world.settlement(a).is_none() || world.settlement(b).is_none() {
        return None;
    }
    Some(world.realm.diplomacy.ties.entry(key(a, b)).or_default())
}

pub(crate) fn tie(world: &World, a: u32, b: u32) -> Option<&Tie> {
    world.realm.diplomacy.ties.get(&key(a, b))
}

pub(crate) fn grieve(world: &mut World, a: u32, b: u32, amount: u16) {
    if let Some(tie) = tie_mut(world, a, b) {
        tie.grievance = (tie.grievance + amount).min(CAP);
    }
}

pub(crate) fn patch_quarrel(world: &mut World, a: Option<u32>, b: Option<u32>) {
    let (Some(a), Some(b)) = (a, b) else {
        return;
    };
    if a == b || world.realm.diplomacy.patch_today >= PATCH_GRIEVANCE_PER_DAY {
        return;
    }
    world.realm.diplomacy.patch_today += 1;
    grieve(world, a, b, 1);
}

pub(crate) fn on_trade(world: &mut World, a: u32, b: u32) {
    if let Some(tie) = tie_mut(world, a, b) {
        tie.trade = (tie.trade + 3).min(CAP);
    }
}

pub(crate) fn allied(world: &World, a: u32, b: u32) -> bool {
    tie(world, a, b).is_some_and(|t| t.allied.is_some())
}

pub(crate) fn at_war(world: &World, a: u32, b: u32) -> bool {
    tie(world, a, b).is_some_and(|t| t.war.is_some())
}

pub(crate) fn league_of(world: &World, settlement: u32) -> Option<u32> {
    world.realm.diplomacy.leagues.iter().find(|l| l.members.contains(&settlement)).map(|l| l.id)
}

pub(crate) fn views(world: &World) -> Vec<TieView> {
    world
        .realm
        .diplomacy
        .ties
        .iter()
        .filter(|(_, t)| t.kinship > 0 || t.trade > 0 || t.grievance > 0 || t.allied.is_some() || t.war.is_some())
        .map(|(&(a, b), t)| {
            let relation = world.settlement(a).map_or(0, |s| s.relation(b));
            let (standing, since) = if let Some(war) = t.war {
                (Standing::War, Some(war.since))
            } else if let Some(since) = t.allied {
                (Standing::Allied, Some(since))
            } else if let Some((_, since)) = t.tribute {
                (Standing::Tribute, Some(since))
            } else {
                (Standing::Neutral, None)
            };
            TieView {
                a,
                b,
                kinship: t.kinship,
                trade: t.trade,
                grievance: t.grievance,
                relation,
                standing,
                since_year: since.map(|tick| year_of(world, tick)),
                payer: t.tribute.map(|(payer, _)| payer),
            }
        })
        .take(28)
        .collect()
}

pub(crate) fn league_views(world: &World) -> Vec<LeagueView> {
    world
        .realm
        .diplomacy
        .leagues
        .iter()
        .map(|l| LeagueView { id: l.id, name: l.name.clone(), members: l.members.clone(), founded_year: year_of(world, l.founded) })
        .collect()
}

pub(crate) fn daily(world: &mut World) {
    world.realm.diplomacy.patch_today = 0;
    let alive: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    world.realm.diplomacy.ties.retain(|(a, b), _| alive.contains(a) && alive.contains(b));
    let day = world.tick / 24;
    let pairs: Vec<(u32, u32)> = world.realm.diplomacy.ties.keys().copied().collect();
    for (a, b) in pairs {
        if let Some(tie) = world.realm.diplomacy.ties.get_mut(&(a, b)) {
            if day % 3 == 0 {
                tie.grievance = tie.grievance.saturating_sub(1);
            }
            if day % 30 == 0 {
                tie.trade = tie.trade.saturating_sub(1);
            }
        }
        let Some(tie) = world.realm.diplomacy.ties.get(&(a, b)).cloned() else {
            continue;
        };
        if tie.war.is_some() {
            wage_war(world, a, b);
            continue;
        }
        let relation = world.settlement(a).map_or(0, |s| s.relation(b));
        if tie.allied.is_some() && relation < 20 && day % 2 == 0 {
            adjust_relation(world, a, b, 1);
        }
        if tie.allied.is_none()
            && tie.grievance >= WAR_GRIEVANCE
            && relation <= WAR_RELATION
            && tie.peace.is_none_or(|t| t + u64::from(world.config.ticks_per_year) < world.tick)
        {
            consider_war(world, a, b);
        }
    }
    league_drift(world);
}

fn leader_aggression(world: &World, settlement: u32) -> Option<f32> {
    let leader = world.settlement(settlement)?.leader?;
    world.citizen_index(leader).map(|i| world.citizens[i].personality.aggression)
}

fn consider_war(world: &mut World, a: u32, b: u32) {
    let (Some(fa), Some(fb)) = (leader_aggression(world, a), leader_aggression(world, b)) else {
        return;
    };
    let (attacker, defender, aggression) = if fa >= fb { (a, b, fa) } else { (b, a, fb) };
    if aggression <= 0.55 || roll(world, WAR_SALT, u64::from(attacker) << 32 | u64::from(defender), world.tick / 24) >= 0.1 {
        return;
    }
    let tick = world.tick;
    if let Some(tie) = world.realm.diplomacy.ties.get_mut(&key(a, b)) {
        tie.war = Some(War { since: tick, attacker, battles: 0, fallen: 0 });
        tie.tribute = None;
    }
    set_relation(world, a, b, -60);
    let (attacker_name, defender_name) = (place(world, attacker), place(world, defender));
    for (sid, other) in [(attacker, &defender_name), (defender, &attacker_name)] {
        for member in members_of(world, sid) {
            world.citizens[member].remember(tick, MemoryKind::War, format!("Went to war with {other}"));
        }
    }
    let text = format!("{attacker_name} went to war with {defender_name}: too many raids, too much stolen grain");
    let center = world.settlement(defender).map_or((0, 0), |s| s.center);
    let leader = world.settlement(attacker).and_then(|s| s.leader).into_iter().collect();
    world.log_drama(EventKind::War, text.clone(), leader, center, Drama::new(85, "war"));
    chronicle::record(world, format!("War between {attacker_name} and {defender_name}"), text);
}

fn wound(world: &mut World, settlement: u32, salt: u64) -> Option<u32> {
    let adults: Vec<usize> = adults_of(world, settlement).into_iter().filter(|&m| !world.citizens[m].is_agent()).collect();
    if adults.is_empty() {
        return None;
    }
    let pick = adults[crate::lore::pick(world, BATTLE_SALT, salt, world.tick, adults.len())];
    let citizen = &mut world.citizens[pick];
    citizen.health -= 45.0;
    citizen.harm = Harm::War;
    Some(citizen.id)
}

fn wage_war(world: &mut World, a: u32, b: u32) {
    let Some(war) = world.realm.diplomacy.ties.get(&key(a, b)).and_then(|t| t.war) else {
        return;
    };
    let day = world.tick / 24;
    let days = (world.tick - war.since) / 24;
    if days > 0 && days % BATTLE_EVERY == 0 && roll(world, BATTLE_SALT, u64::from(a) << 32 | u64::from(b), day) < 0.5 {
        for sid in [a, b] {
            let cost = population_of(world, sid);
            if let Some(index) = world.settlement_index(sid) {
                world.settlements[index].food = world.settlements[index].food.saturating_sub(cost);
            }
        }
        let mut wounded = Vec::new();
        for (salt, sid) in [(1u64, a), (2u64, b)] {
            if roll(world, BATTLE_SALT, u64::from(sid) << 8 | salt, day) < 0.4 {
                wounded.extend(wound(world, sid, salt));
            }
        }
        if let Some(tie) = world.realm.diplomacy.ties.get_mut(&key(a, b)) {
            if let Some(w) = tie.war.as_mut() {
                w.battles += 1;
            }
        }
        let (name_a, name_b) = (place(world, a), place(world, b));
        let (text, drama) = if wounded.is_empty() {
            (format!("{name_a} and {name_b} skirmished; both sides burned food to keep the fight going"), 45)
        } else {
            (format!("{name_a} and {name_b} fought a battle: {} wounded", wounded.len()), 70)
        };
        let middle = match (world.settlement(a), world.settlement(b)) {
            (Some(x), Some(y)) => ((x.center.0 / 2 + y.center.0 / 2), (x.center.1 / 2 + y.center.1 / 2)),
            _ => (0, 0),
        };
        world.log_drama(EventKind::Battle, text, wounded, middle, Drama::new(drama, "battle"));
    }
    let weary = food_per_head(world, a) < 2.5 || food_per_head(world, b) < 2.5;
    if days >= WAR_MIN_DAYS && (weary || roll(world, PEACE_SALT, u64::from(a) << 32 | u64::from(b), day) < 0.06) {
        make_peace(world, a, b);
    }
}

fn make_peace(world: &mut World, a: u32, b: u32) {
    let tick = world.tick;
    if let Some(tie) = world.realm.diplomacy.ties.get_mut(&key(a, b)) {
        tie.war = None;
        tie.peace = Some(tick);
        tie.grievance /= 3;
    }
    set_relation(world, a, b, 15);
    let members_a = members_of(world, a);
    let members_b = members_of(world, b);
    let ids_a: Vec<u32> = members_a.iter().take(40).map(|&m| world.citizens[m].id).collect();
    let ids_b: Vec<u32> = members_b.iter().take(40).map(|&m| world.citizens[m].id).collect();
    for (members, others) in [(&members_a, &ids_b), (&members_b, &ids_a)] {
        for &member in members.iter().take(40) {
            let citizen = &mut world.citizens[member];
            citizen.energy = (citizen.energy + 10.0).min(100.0);
            for &other in others.iter() {
                citizen.adjust_affinity(other, 3);
            }
            citizen.remember(tick, MemoryKind::War, "Feasted at the peace festival".to_string());
        }
    }
    let (name_a, name_b) = (place(world, a), place(world, b));
    let text = format!("{name_a} and {name_b} made peace and feasted together; old grudges were buried with the dead");
    let center = world.settlement(a).map_or((0, 0), |s| s.center);
    world.log_drama(EventKind::Peace, text.clone(), Vec::new(), center, Drama::new(60, "peace"));
    chronicle::record(world, format!("Peace between {name_a} and {name_b}"), text);
}

fn league_drift(world: &mut World) {
    let day = world.tick / 24;
    if day % 2 != 0 {
        return;
    }
    let leagues: Vec<Vec<u32>> = world.realm.diplomacy.leagues.iter().map(|l| l.members.clone()).collect();
    for members in leagues {
        for (i, &a) in members.iter().enumerate() {
            for &b in &members[i + 1..] {
                if world.settlement(a).is_some_and(|s| s.relation(b) < 25) {
                    adjust_relation(world, a, b, 1);
                }
            }
        }
    }
}

pub(crate) fn yearly(world: &mut World) {
    count_kinship(world);
    alliances(world);
    tribute(world);
    leagues(world);
}

fn count_kinship(world: &mut World) {
    let mut kin: BTreeMap<(u32, u32), u16> = BTreeMap::new();
    for citizen in world.citizens.iter().filter(|c| c.alive) {
        let Some(partner) = citizen.partner.filter(|p| *p > citizen.id).and_then(|p| world.citizen_index(p)) else {
            continue;
        };
        let (Some(a), Some(b)) = (citizen.settlement, world.citizens[partner].settlement) else {
            continue;
        };
        if a != b {
            *kin.entry(key(a, b)).or_insert(0) += 2;
        }
    }
    for s in &world.settlements {
        if let Some(parent) = s.parent.filter(|p| world.settlement(*p).is_some()) {
            *kin.entry(key(s.id, parent)).or_insert(0) += 3;
        }
    }
    for tie in world.realm.diplomacy.ties.values_mut() {
        tie.kinship = 0;
    }
    for ((a, b), value) in kin {
        if let Some(tie) = tie_mut(world, a, b) {
            tie.kinship = value.min(CAP);
        }
    }
}

fn alliances(world: &mut World) {
    let tick = world.tick;
    let candidates: Vec<(u32, u32, u16)> = world
        .realm
        .diplomacy
        .ties
        .iter()
        .filter(|(_, t)| t.allied.is_none() && t.war.is_none() && t.kinship >= ALLIANCE_KINSHIP && t.grievance < 25)
        .map(|(&(a, b), t)| (a, b, t.kinship))
        .collect();
    for (a, b, kinship) in candidates {
        if world.settlement(a).is_none_or(|s| s.relation(b) < 5) {
            continue;
        }
        if let Some(tie) = world.realm.diplomacy.ties.get_mut(&(a, b)) {
            tie.allied = Some(tick);
            tie.tribute = None;
        }
        adjust_relation(world, a, b, 10);
        let couples = (kinship / 2).max(1);
        let text = format!(
            "A marriage alliance bound {} and {}: {} now join their families, and they swore never to raid each other",
            place(world, a),
            place(world, b),
            crate::text::count(u64::from(couples), "couple", "couples")
        );
        let center = world.settlement(a).map_or((0, 0), |s| s.center);
        world.log_drama(EventKind::Alliance, text, Vec::new(), center, Drama::new(50, "alliance"));
    }
    let broken: Vec<(u32, u32)> =
        world.realm.diplomacy.ties.iter().filter(|(_, t)| t.allied.is_some() && t.grievance >= 60).map(|(k, _)| *k).collect();
    for (a, b) in broken {
        if let Some(tie) = world.realm.diplomacy.ties.get_mut(&(a, b)) {
            tie.allied = None;
        }
    }
}

fn tribute(world: &mut World) {
    let tick = world.tick;
    let tpy = u64::from(world.config.ticks_per_year);
    let pairs: Vec<(u32, u32)> = world
        .realm
        .diplomacy
        .ties
        .iter()
        .filter(|(_, t)| t.allied.is_none() && t.war.is_none() && t.tribute.is_none_or(|(_, since)| since + 3 * tpy <= tick))
        .map(|(k, _)| *k)
        .collect();
    for (a, b) in pairs {
        let (pa, pb) = (population_of(world, a), population_of(world, b));
        let (strong, weak, ps, pw) = if pa >= pb { (a, b, pa, pb) } else { (b, a, pb, pa) };
        let (Some(s), Some(w)) = (world.settlement(strong), world.settlement(weak)) else {
            continue;
        };
        if pw < 3 || ps * 10 < pw * TRIBUTE_RATIO || chebyshev(s.center, w.center) > TRIBUTE_RANGE || s.relation(weak) > 0 {
            continue;
        }
        if leader_aggression(world, strong).is_none_or(|a| a <= 0.5) {
            continue;
        }
        let amount = (w.food / 10).min(30);
        if amount < 5 {
            continue;
        }
        if let (Some(wi), Some(si)) = (world.settlement_index(weak), world.settlement_index(strong)) {
            world.settlements[wi].food -= amount;
            world.settlements[si].food += amount;
        }
        if let Some(tie) = world.realm.diplomacy.ties.get_mut(&(a, b)) {
            tie.tribute = Some((weak, tick));
            tie.grievance = (tie.grievance + 6).min(CAP);
        }
        let text = format!("{} paid {amount} food in tribute to mighty {}", place(world, weak), place(world, strong));
        let center = world.settlement(weak).map_or((0, 0), |s| s.center);
        world.log_drama(EventKind::Tribute, text, Vec::new(), center, Drama::new(40, "tribute"));
    }
}

fn leagues(world: &mut World) {
    let allied: Vec<(u32, u32)> = world.realm.diplomacy.ties.iter().filter(|(_, t)| t.allied.is_some()).map(|(k, _)| *k).collect();
    let mut groups: Vec<Vec<u32>> = Vec::new();
    for (a, b) in allied {
        let found: Vec<usize> = groups.iter().enumerate().filter(|(_, g)| g.contains(&a) || g.contains(&b)).map(|(i, _)| i).collect();
        let mut merged = vec![a, b];
        for &i in found.iter().rev() {
            merged.extend(groups.remove(i));
        }
        merged.sort_unstable();
        merged.dedup();
        groups.push(merged);
    }
    for league in world.realm.diplomacy.leagues.iter_mut() {
        if let Some(group) = groups.iter().find(|g| g.iter().any(|id| league.members.contains(id))) {
            league.members = group.clone();
        }
    }
    world.realm.diplomacy.leagues.retain(|l| l.members.len() >= 3);
    let tick = world.tick;
    for group in groups.into_iter().filter(|g| g.len() >= 3) {
        if world.realm.diplomacy.leagues.iter().any(|l| l.members == group) || world.realm.diplomacy.leagues.len() >= LEAGUE_CAP {
            continue;
        }
        let largest = group.iter().copied().max_by_key(|sid| (population_of(world, *sid), std::cmp::Reverse(*sid))).unwrap_or(group[0]);
        let id = world.realm.diplomacy.next_league + 1;
        world.realm.diplomacy.next_league = id;
        let name = format!("the League of {}", place(world, largest));
        let names: Vec<String> = group.iter().map(|sid| place(world, *sid)).collect();
        let listed = match names.split_last() {
            Some((last, rest)) => format!("{} and {last}", rest.join(", ")),
            None => String::new(),
        };
        world.realm.diplomacy.leagues.push(League { id, name: name.clone(), members: group.clone(), founded: tick });
        let text = format!("{listed} formed {name}: one council, one peace");
        let center = world.settlement(largest).map_or((0, 0), |s| s.center);
        world.log_drama(EventKind::League, text.clone(), Vec::new(), center, Drama::new(70, "league"));
        chronicle::record(world, crate::wonders::capitalised(&name), text);
    }
}
