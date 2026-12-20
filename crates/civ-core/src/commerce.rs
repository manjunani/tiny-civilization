use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::citizen::{MemoryKind, Occupation};
use crate::events::{Drama, EventKind};
use crate::lore::roll;
use crate::realm::{free_worker, place};
use crate::settlement::{BuildingKind, free_site_near, members_of, population_of};
use crate::tech::Tech;
use crate::terrain::TileKind;
use crate::world::World;

const JOURNEY_CAP: usize = 24;
const ROAD_CAP: usize = 800;
const WEAR_CAP: usize = 6000;
const ROAD_WEAR: u8 = 3;
const PATH_SEARCH: usize = 16_000;
const CURRENCY_VOLUME: u32 = 200;
const BORROW_VOLUME: u32 = 60;
const MARKET_VOLUME: u32 = 400;
const MARKET_MEMBERS: usize = 12;
const MARKET_WOOD: u32 = 25;
const MARKET_STONE: u32 = 15;
const COIN_CAP: u32 = 100_000;
const WAGE_SALT: u64 = 0xC011_0001;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum JourneyKind {
    Caravan,
    Pilgrims,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Currency {
    Shells,
    Beads,
    SaltBars,
    CopperRings,
    BronzeRings,
}

impl Currency {
    pub fn label(self) -> &'static str {
        match self {
            Currency::Shells => "cowrie shells",
            Currency::Beads => "clay beads",
            Currency::SaltBars => "salt bars",
            Currency::CopperRings => "copper rings",
            Currency::BronzeRings => "bronze rings",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Journey {
    pub id: u32,
    pub kind: JourneyKind,
    pub from: u32,
    pub to: u32,
    pub path: Vec<(u16, u16)>,
    pub step: usize,
    pub people: u8,
    pub leader: Option<u32>,
    pub sick: bool,
    pub cargo: u32,
}

impl Journey {
    fn position(&self) -> (u16, u16) {
        self.path[self.step.min(self.path.len() - 1)]
    }
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Economy {
    pub grumbled: Option<u64>,
    pub volume: u32,
    pub currency: Option<Currency>,
    pub market: Option<u32>,
    pub treasury: u32,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Commerce {
    pub journeys: Vec<Journey>,
    pub next_id: u32,
    pub wear: BTreeMap<u32, u8>,
    pub roads: BTreeSet<u32>,
    pub economies: BTreeMap<u32, Economy>,
    pub wealth: BTreeMap<u32, u32>,
    pub named_roads: BTreeSet<(u32, u32)>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CaravanView {
    pub id: u32,
    pub kind: JourneyKind,
    pub from: u32,
    pub to: u32,
    pub x: u16,
    pub y: u16,
    pub people: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub leader: Option<u32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub sick: bool,
    pub progress: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Prices {
    pub food: u32,
    pub wood: u32,
    pub stone: u32,
}

pub(crate) fn views(world: &World) -> Vec<CaravanView> {
    world
        .realm
        .commerce
        .journeys
        .iter()
        .map(|j| {
            let (x, y) = j.position();
            CaravanView {
                id: j.id,
                kind: j.kind,
                from: j.from,
                to: j.to,
                x,
                y,
                people: j.people,
                leader: j.leader,
                sick: j.sick,
                progress: (j.step.min(j.path.len()) * 100 / j.path.len().max(1)) as u8,
            }
        })
        .collect()
}

pub(crate) fn road_views(world: &World) -> Vec<[u16; 2]> {
    world
        .realm
        .commerce
        .roads
        .iter()
        .map(|idx| {
            let (x, y) = world.grid.xy(*idx as usize);
            [x, y]
        })
        .collect()
}

pub(crate) fn is_road(world: &World, idx: usize) -> bool {
    world.realm.commerce.roads.contains(&(idx as u32))
}

fn store_or_center(world: &World, settlement: u32) -> Option<(u16, u16)> {
    let s = world.settlement(settlement)?;
    Some(world.building(s.storehouse).map_or(s.center, |b| (b.x, b.y)))
}

pub(crate) fn depart(world: &mut World, kind: JourneyKind, from: u32, to: u32, people: u8, cargo: u32) -> bool {
    if world.realm.commerce.journeys.len() >= JOURNEY_CAP || from == to {
        return false;
    }
    if crate::outbreak::closed(world, from) || crate::outbreak::closed(world, to) || crate::scenario::trade_blocked(world) {
        return false;
    }
    let (Some(start), Some(goal)) = (store_or_center(world, from), store_or_center(world, to)) else {
        return false;
    };
    let mut pathfinder = std::mem::take(&mut world.pathfinder);
    pathfinder.can_sail = false;
    let mut path = pathfinder.path_to(&world.grid, start, goal, PATH_SEARCH);
    if path.is_none() && world.sailing_known() {
        pathfinder.can_sail = true;
        path = pathfinder.path_to(&world.grid, start, goal, PATH_SEARCH);
    }
    pathfinder.can_sail = false;
    world.pathfinder = pathfinder;
    let Some(mut path) = path else {
        return false;
    };
    path.reverse();
    path.insert(0, start);
    let leader = if kind == JourneyKind::Caravan {
        members_of(world, from).into_iter().find(|&m| world.citizens[m].occupation == Occupation::Merchant).map(|m| world.citizens[m].id)
    } else {
        None
    };
    let sick = crate::outbreak::has_sick(world, from);
    let id = world.realm.commerce.next_id + 1;
    world.realm.commerce.next_id = id;
    world.realm.commerce.journeys.push(Journey { id, kind, from, to, path, step: 0, people, leader, sick, cargo });
    true
}

pub(crate) fn hourly(world: &mut World) {
    if world.realm.commerce.journeys.is_empty() {
        return;
    }
    let mut arrived = Vec::new();
    for index in 0..world.realm.commerce.journeys.len() {
        let here = world.realm.commerce.journeys[index].position();
        let idx = world.grid.idx(here.0, here.1);
        let stride = if is_road(world, idx) { 2 } else { 1 };
        for _ in 0..stride {
            let journey = &mut world.realm.commerce.journeys[index];
            if journey.step + 1 >= journey.path.len() {
                break;
            }
            journey.step += 1;
            let at = journey.path[journey.step];
            wear(world, at);
        }
        let journey = &world.realm.commerce.journeys[index];
        if journey.step + 1 >= journey.path.len() {
            arrived.push(journey.id);
        }
    }
    for id in arrived {
        let Some(position) = world.realm.commerce.journeys.iter().position(|j| j.id == id) else {
            continue;
        };
        let journey = world.realm.commerce.journeys.remove(position);
        arrive(world, journey);
    }
}

fn wear(world: &mut World, at: (u16, u16)) {
    let idx = world.grid.idx(at.0, at.1);
    if !matches!(world.grid.tiles[idx].kind, TileKind::Grass | TileKind::Sand | TileKind::Hills | TileKind::Tundra | TileKind::Forest | TileKind::Jungle) {
        return;
    }
    let commerce = &mut world.realm.commerce;
    let key = idx as u32;
    if commerce.roads.contains(&key) {
        return;
    }
    if !commerce.wear.contains_key(&key) && commerce.wear.len() >= WEAR_CAP {
        return;
    }
    let count = commerce.wear.entry(key).or_insert(0);
    *count = count.saturating_add(1);
    if *count >= ROAD_WEAR && commerce.roads.len() < ROAD_CAP {
        commerce.wear.remove(&key);
        commerce.roads.insert(key);
    }
}

fn arrive(world: &mut World, journey: Journey) {
    if let Some(leader) = journey.leader.and_then(|id| world.citizen_index(id)).filter(|&i| world.citizens[i].alive) {
        let id = world.citizens[leader].id;
        let coins = world.realm.commerce.wealth.entry(id).or_insert(0);
        *coins = (*coins + 2 + journey.cargo / 10).min(COIN_CAP);
        let tick = world.tick;
        let destination = place(world, journey.to);
        world.citizens[leader].remember(tick, MemoryKind::Traded, format!("Led a caravan to {destination}"));
    }
    match journey.kind {
        JourneyKind::Caravan => crate::faith::carried(world, journey.from, journey.to, crate::faith::Carrier::Caravan),
        JourneyKind::Pilgrims => crate::faith::pilgrims_arrived(world, journey.from, journey.to),
    }
    crate::outbreak::carried(world, journey.from, journey.to, journey.sick);
    if journey.kind == JourneyKind::Caravan {
        crate::saga::on_caravan(world, journey.from, journey.to);
    }
    name_road(world, &journey);
}

fn name_road(world: &mut World, journey: &Journey) {
    let pair = (journey.from.min(journey.to), journey.from.max(journey.to));
    if world.realm.commerce.named_roads.contains(&pair) || journey.path.len() < 6 {
        return;
    }
    let paved = journey.path.iter().filter(|(x, y)| is_road(world, world.grid.idx(*x, *y))).count();
    if paved * 10 < journey.path.len() * 7 {
        return;
    }
    world.realm.commerce.named_roads.insert(pair);
    if world.settlement(journey.from).is_none() || world.settlement(journey.to).is_none() {
        return;
    }
    let text = format!("The caravan path between {} and {} has worn into a road", place(world, journey.from), place(world, journey.to));
    let middle = journey.path[journey.path.len() / 2];
    world.log_drama(EventKind::RoadWorn, text, Vec::new(), middle, Drama::new(25, "road"));
}

pub(crate) fn on_trade(world: &mut World, giver: u32, taker: u32, food: u32, goods: u32) {
    for sid in [giver, taker] {
        let economy = world.realm.commerce.economies.entry(sid).or_default();
        economy.volume = economy.volume.saturating_add(food + goods);
    }
    crate::diplomacy::on_trade(world, giver, taker);
    for (own, partner) in [(giver, taker), (taker, giver)] {
        adopt_currency(world, own, partner);
    }
    let people = 2 + (food / 20).min(3) as u8;
    depart(world, JourneyKind::Caravan, giver, taker, people, food);
}

fn native_currency(world: &World, settlement: u32) -> Currency {
    let Some(s) = world.settlement(settlement) else {
        return Currency::Beads;
    };
    if s.knowledge.known.has(Tech::Bronze) {
        return if crate::crafts::holds(world, settlement, crate::crafts::Craft::BronzeCasting) {
            Currency::BronzeRings
        } else {
            Currency::CopperRings
        };
    }
    let grid = &world.grid;
    let (mut water, mut hills) = (0, 0);
    for dy in -5i32..=5 {
        for dx in -5i32..=5 {
            let x = i32::from(s.center.0) + dx;
            let y = i32::from(s.center.1) + dy;
            if !grid.contains(x, y) {
                continue;
            }
            match grid.tile(x as u16, y as u16).kind {
                TileKind::Water | TileKind::Shallows => water += 1,
                TileKind::Hills | TileKind::Mountain => hills += 1,
                _ => {}
            }
        }
    }
    if water >= 4 {
        Currency::Shells
    } else if hills >= 6 {
        Currency::SaltBars
    } else {
        Currency::Beads
    }
}

fn adopt_currency(world: &mut World, own: u32, partner: u32) {
    let Some(economy) = world.realm.commerce.economies.get(&own) else {
        return;
    };
    if economy.currency.is_some() {
        return;
    }
    let volume = economy.volume;
    let borrowed = world.realm.commerce.economies.get(&partner).and_then(|e| e.currency).filter(|_| volume >= BORROW_VOLUME);
    let (currency, text) = match borrowed {
        Some(currency) => (currency, format!("{} took up the {} of {}", place(world, own), currency.label(), place(world, partner))),
        None if volume >= CURRENCY_VOLUME => {
            let currency = native_currency(world, own);
            (currency, format!("{} began to count its trade in {} instead of bartering", place(world, own), currency.label()))
        }
        None => return,
    };
    if let Some(economy) = world.realm.commerce.economies.get_mut(&own) {
        economy.currency = Some(currency);
    }
    let center = world.settlement(own).map_or((0, 0), |s| s.center);
    world.log_drama(EventKind::CurrencyAdopted, text, Vec::new(), center, Drama::new(40, "currency"));
}

pub(crate) fn currency_bonus(world: &World, a: u32, b: u32) -> f32 {
    let economy = |sid: u32| world.realm.commerce.economies.get(&sid);
    let coined = economy(a).is_some_and(|e| e.currency.is_some()) && economy(b).is_some_and(|e| e.currency.is_some());
    let market = economy(a).is_some_and(|e| e.market.is_some()) || economy(b).is_some_and(|e| e.market.is_some());
    let bronze = crate::crafts::holds(world, a, crate::crafts::Craft::BronzeCasting) || crate::crafts::holds(world, b, crate::crafts::Craft::BronzeCasting);
    (if coined { 0.05 } else { 0.0 }) + (if market { 0.05 } else { 0.0 }) + (if bronze { 0.05 } else { 0.0 })
}

pub(crate) fn daily(world: &mut World) {
    world.realm.commerce.economies.retain(|sid, _| world.settlements.iter().any(|s| s.id == *sid));
    let lost: Vec<u32> = world
        .realm
        .commerce
        .economies
        .iter()
        .filter_map(|(sid, e)| e.market.filter(|b| world.building(*b).is_none()).map(|_| *sid))
        .collect();
    for sid in lost {
        if let Some(economy) = world.realm.commerce.economies.get_mut(&sid) {
            economy.market = None;
        }
    }
    open_markets(world);
    pay_wages(world);
    settle_estates(world);
}

fn open_markets(world: &mut World) {
    let candidates: Vec<u32> = world
        .realm
        .commerce
        .economies
        .iter()
        .filter(|(_, e)| e.currency.is_some() && e.market.is_none() && e.volume >= MARKET_VOLUME)
        .map(|(sid, _)| *sid)
        .collect();
    for sid in candidates {
        let Some(index) = world.settlement_index(sid) else {
            continue;
        };
        let s = &world.settlements[index];
        if s.wood < MARKET_WOOD + 20 || s.stone < MARKET_STONE + 10 || members_of(world, sid).len() < MARKET_MEMBERS {
            continue;
        }
        let Some(site) = free_site_near(world, s.center, 5) else {
            continue;
        };
        world.settlements[index].wood -= MARKET_WOOD;
        world.settlements[index].stone -= MARKET_STONE;
        let building = world.place_building(BuildingKind::Market, site, Some(sid));
        let label = world.realm.commerce.economies.get(&sid).and_then(|e| e.currency).map_or("barter", Currency::label);
        if let Some(economy) = world.realm.commerce.economies.get_mut(&sid) {
            economy.market = Some(building);
        }
        let text = format!("{} opened a market; prices there are counted in {label}", place(world, sid));
        world.log_drama(EventKind::MarketOpened, text, Vec::new(), site, Drama::new(35, "market"));
    }
}

fn pay_wages(world: &mut World) {
    let day = world.tick / 24;
    let coined: Vec<(u32, bool)> = world
        .realm
        .commerce
        .economies
        .iter()
        .filter(|(_, e)| e.currency.is_some())
        .map(|(sid, e)| (*sid, e.market.is_some()))
        .collect();
    for (sid, market) in coined {
        let masters: Vec<u32> = world.lore.guilds.iter().filter(|g| g.settlement == sid).filter_map(|g| g.master).collect();
        for member in members_of(world, sid) {
            let c = &world.citizens[member];
            let pay = match c.occupation {
                Occupation::Merchant => if market { 3 } else { 2 },
                Occupation::Leader => 2,
                _ if masters.contains(&c.id) => 1,
                Occupation::Child => 0,
                _ => u32::from(roll(world, WAGE_SALT, u64::from(c.id), day) < 0.2),
            };
            if pay == 0 {
                continue;
            }
            let id = c.id;
            let coins = world.realm.commerce.wealth.entry(id).or_insert(0);
            *coins = (*coins + pay).min(COIN_CAP);
        }
    }
}

fn settle_estates(world: &mut World) {
    let dead: Vec<(u32, u32)> = world
        .realm
        .commerce
        .wealth
        .iter()
        .filter(|(id, _)| world.citizen_index(**id).is_none_or(|i| !world.citizens[i].alive))
        .map(|(id, coins)| (*id, *coins))
        .collect();
    for (id, coins) in dead {
        world.realm.commerce.wealth.remove(&id);
        let home = world.citizen_index(id).and_then(|i| world.citizens[i].settlement);
        if let Some(economy) = home.and_then(|sid| world.realm.commerce.economies.get_mut(&sid)) {
            economy.treasury = (economy.treasury + coins).min(COIN_CAP);
        }
    }
}

pub(crate) fn wealth_of(world: &World, settlement: u32) -> (u8, Option<u32>) {
    let mut holdings: Vec<(u32, u32)> = members_of(world, settlement)
        .into_iter()
        .map(|m| (world.realm.commerce.wealth.get(&world.citizens[m].id).copied().unwrap_or(0), world.citizens[m].id))
        .collect();
    let total: u32 = holdings.iter().map(|(coins, _)| *coins).sum();
    if total == 0 || holdings.is_empty() {
        return (0, None);
    }
    holdings.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let top = holdings.len().div_ceil(10);
    let held: u32 = holdings.iter().take(top).map(|(coins, _)| *coins).sum();
    ((held * 100 / total).min(100) as u8, Some(holdings[0].1))
}

pub(crate) fn yearly(world: &mut World) {
    let coined: Vec<u32> = world.realm.commerce.economies.iter().filter(|(_, e)| e.currency.is_some()).map(|(sid, _)| *sid).collect();
    for sid in coined {
        let (spread, richest) = wealth_of(world, sid);
        let Some(rich) = richest.and_then(|id| world.citizen_index(id)) else {
            continue;
        };
        let members = members_of(world, sid);
        let total: u32 = members.iter().map(|&m| world.realm.commerce.wealth.get(&world.citizens[m].id).copied().unwrap_or(0)).sum();
        let tpy = u64::from(world.config.ticks_per_year);
        let recent = world.realm.commerce.economies.get(&sid).and_then(|e| e.grumbled).is_some_and(|t| t + 5 * tpy > world.tick);
        if spread < 50 || total < 40 || members.len() < 6 || recent {
            continue;
        }
        let tick = world.tick;
        if let Some(economy) = world.realm.commerce.economies.get_mut(&sid) {
            economy.grumbled = Some(tick);
        }
        let tpy = world.config.ticks_per_year;
        let poorest = members
            .iter()
            .copied()
            .filter(|&m| world.citizens[m].is_adult(tpy) && !world.citizens[m].is_agent() && m != rich)
            .min_by_key(|&m| (world.realm.commerce.wealth.get(&world.citizens[m].id).copied().unwrap_or(0), world.citizens[m].id));
        let rich_id = world.citizens[rich].id;
        let rich_name = world.citizens[rich].name.clone();
        let label = world.realm.commerce.economies.get(&sid).and_then(|e| e.currency).map_or("wealth", Currency::label);
        let share = world.realm.commerce.wealth.get(&rich_id).copied().unwrap_or(0) * 100 / total.max(1);
        let occupation = crate::text::humanize_debug(&world.citizens[rich].occupation).to_lowercase();
        let text = format!("In {}, {rich_name} the {occupation} holds {share}% of all the {label}; the poor grumble", place(world, sid));
        let mut citizens = vec![rich_id];
        if let Some(poor) = poorest {
            world.citizens[poor].grievance += 10.0;
            let poor_id = world.citizens[poor].id;
            citizens.push(poor_id);
            crate::rivalry::offend(world, poor_id, rich_id, 6, "wealth");
        }
        let position = world.citizens[rich].position();
        world.log_drama(EventKind::RichAndPoor, text, citizens, position, Drama::new(40, "wealth"));
    }
}

pub(crate) fn assign_merchants(world: &mut World) {
    let coined: Vec<u32> = world.realm.commerce.economies.iter().filter(|(_, e)| e.currency.is_some()).map(|(sid, _)| *sid).collect();
    for sid in coined {
        let Some(settlement) = world.settlement(sid) else {
            continue;
        };
        let leader = settlement.leader;
        let members = members_of(world, sid);
        let wanted = 1 + usize::from(members.len() >= 30);
        let have = members.iter().filter(|&&m| world.citizens[m].occupation == Occupation::Merchant).count();
        let mut candidates: Vec<usize> = members.into_iter().filter(|&m| free_worker(world, m, sid, leader)).collect();
        candidates.sort_by(|&a, &b| {
            let (ca, cb) = (&world.citizens[a], &world.citizens[b]);
            cb.skills.get(crate::citizen::SkillKind::Trading).total_cmp(&ca.skills.get(crate::citizen::SkillKind::Trading)).then(ca.id.cmp(&cb.id))
        });
        for pick in candidates.into_iter().take(wanted.saturating_sub(have)) {
            world.citizens[pick].occupation = Occupation::Merchant;
        }
    }
}

pub(crate) fn prices(world: &World, settlement: u32) -> Option<Prices> {
    world.realm.commerce.economies.get(&settlement)?.currency?;
    let s = world.settlement(settlement)?;
    let members = population_of(world, settlement).max(1);
    let per_head = |stock: u32| stock / members;
    Some(Prices {
        food: (120 / (per_head(s.food) + 2)).clamp(1, 99),
        wood: (300 / (per_head(s.wood) + 3)).clamp(1, 99),
        stone: (300 / (per_head(s.stone) + 3)).clamp(1, 99),
    })
}

pub(crate) fn culture_line(world: &World, settlement: u32) -> Option<String> {
    let economy = world.realm.commerce.economies.get(&settlement)?;
    let currency = economy.currency?;
    let market = if economy.market.is_some() { "; a market stands near the store" } else { "" };
    Some(format!("They count their trade in {}{market}.", currency.label()))
}
