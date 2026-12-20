use serde::{Deserialize, Serialize};

use crate::citizen::MemoryKind;
use crate::events::{Drama, EventKind};
use crate::genome::PolicyWeights;
use crate::lore::{roll, year_of};
use crate::settlement::{Settlement, members_of};
use crate::society::{Culture, CultureView};
use crate::terrain::{Grid, TileKind};
use crate::world::World;

const TABOO_SALT: u64 = 0x7AB0_0001;
const DAUGHTER_SALT: u64 = 0x7AB0_0002;
const BREAK_SALT: u64 = 0x7AB0_0003;
const MIGRANT_SALT: u64 = 0x7AB0_0004;
const DILEMMA_RADIUS: i32 = 8;
const DILEMMA_FOOD: u32 = 15;
pub(crate) const MOTTO_PULL: f32 = 0.08;
pub(crate) const DOUBTS_TO_LIFT: u8 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum FoodSource {
    Fish,
    Fruit,
    Game,
}

const SOURCES: [FoodSource; 3] = [FoodSource::Fish, FoodSource::Fruit, FoodSource::Game];

impl FoodSource {
    pub fn word(self) -> &'static str {
        match self {
            FoodSource::Fish => "fish",
            FoodSource::Fruit => "forest fruit",
            FoodSource::Game => "hill game",
        }
    }

    fn capital(self) -> &'static str {
        match self {
            FoodSource::Fish => "Fish",
            FoodSource::Fruit => "Forest fruit",
            FoodSource::Game => "Hill game",
        }
    }

    fn place(self) -> &'static str {
        match self {
            FoodSource::Fish => "good fishing water",
            FoodSource::Fruit => "a forest heavy with fruit",
            FoodSource::Game => "hills full of game",
        }
    }

    pub(crate) fn spoken(self) -> &'static [&'static str] {
        match self {
            FoodSource::Fish => &["fish"],
            FoodSource::Fruit => &["fruit", "berries", "berry"],
            FoodSource::Game => &["game", "meat", "goat", "hunt"],
        }
    }
}

fn wet(grid: &Grid, x: i32, y: i32) -> bool {
    grid.contains(x, y) && matches!(grid.tile(x as u16, y as u16).kind, TileKind::Water | TileKind::Shallows)
}

pub(crate) fn source_of(grid: &Grid, idx: usize) -> Option<FoodSource> {
    match grid.tiles[idx].kind {
        TileKind::Forest | TileKind::Jungle => Some(FoodSource::Fruit),
        TileKind::Hills => Some(FoodSource::Game),
        TileKind::Sand | TileKind::Shallows => Some(FoodSource::Fish),
        TileKind::Grass | TileKind::Tundra => {
            let (x, y) = grid.xy(idx);
            let (x, y) = (i32::from(x), i32::from(y));
            let shore = wet(grid, x + 1, y) || wet(grid, x - 1, y) || wet(grid, x, y + 1) || wet(grid, x, y - 1);
            (shore || grid.river(idx)).then_some(FoodSource::Fish)
        }
        _ => None,
    }
}

pub(crate) fn taboo_for(world: &World, index: usize) -> Option<FoodSource> {
    world.citizens[index].settlement.and_then(|sid| world.settlement(sid)).and_then(|s| s.culture.food_taboo)
}

pub(crate) fn motto_pull(culture: &Culture) -> [f32; 5] {
    let mut pull = [0.0; 5];
    let slot = match culture.motto.0 % 12 {
        0 | 3 => 1,
        1 | 6 => 4,
        2 => 0,
        4 | 10 => 0,
        5 => 3,
        9 => 2,
        _ => 3,
    };
    let sign = match culture.motto.0 % 12 {
        4 | 10 | 5 => -1.0,
        _ => 1.0,
    };
    pull[slot] = MOTTO_PULL * sign;
    pull
}

pub(crate) fn biased(weights: PolicyWeights, culture: &Culture) -> PolicyWeights {
    let mut genes = weights.genes();
    for (gene, pull) in genes.iter_mut().zip(motto_pull(culture)) {
        *gene += pull;
    }
    PolicyWeights::from_genes(genes)
}

fn motto_leaning(culture: &Culture) -> &'static str {
    let pull = motto_pull(culture);
    let (slot, value) = pull.iter().copied().enumerate().find(|(_, v)| *v != 0.0).unwrap_or((0, 0.0));
    match (slot, value > 0.0) {
        (0, true) => "it pulls them toward study",
        (0, false) => "it keeps them close to the fields",
        (1, _) => "it makes them quick to share",
        (2, _) => "it makes them eager teachers",
        (3, true) => "it makes them restless explorers",
        (3, false) => "it keeps them at home",
        _ => "it makes them builders",
    }
}

pub(crate) fn seed_new(culture: &mut Culture, seed: u64, settlement: u32, tick: u64) {
    let roll = crate::rng::hash_unit(seed ^ TABOO_SALT, u64::from(settlement), 1);
    culture.food_taboo = if roll < 0.45 { None } else { Some(SOURCES[((roll - 0.45) / 0.55 * 3.0).min(2.0) as usize]) };
    culture.taboo_since = tick;
    culture.dialect.clear();
    if crate::rng::hash_unit(seed ^ TABOO_SALT, u64::from(settlement), 2) < 0.5 {
        crate::language::gain_shift(&mut culture.dialect, seed, u64::from(settlement));
    }
}

pub(crate) fn mutate_daughter(culture: &mut Culture, seed: u64, settlement: u32, tick: u64) {
    let roll = crate::rng::hash_unit(seed ^ DAUGHTER_SALT, u64::from(settlement), 1);
    if roll < 0.25 {
        let pick = crate::rng::hash3(seed ^ DAUGHTER_SALT, u64::from(settlement), 2);
        culture.food_taboo = match culture.food_taboo {
            Some(_) if pick.is_multiple_of(2) => None,
            Some(old) => Some(SOURCES[(SOURCES.iter().position(|s| *s == old).unwrap_or(0) + 1 + (pick as usize / 2) % 2) % 3]),
            None => Some(SOURCES[(pick % 3) as usize]),
        };
        culture.taboo_since = tick;
    }
    crate::language::gain_shift(&mut culture.dialect, seed, u64::from(settlement) << 8 | 3);
}

fn taboo_food_near(world: &World, center: (u16, u16), taboo: FoodSource) -> u32 {
    let grid = &world.grid;
    let mut total = 0u32;
    for dy in -DILEMMA_RADIUS..=DILEMMA_RADIUS {
        for dx in -DILEMMA_RADIUS..=DILEMMA_RADIUS {
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if !grid.contains(x, y) {
                continue;
            }
            let idx = grid.idx(x as u16, y as u16);
            if grid.tiles[idx].food > 0 && source_of(grid, idx) == Some(taboo) {
                total += u32::from(grid.tiles[idx].food);
            }
        }
    }
    total
}

pub(crate) fn famine_dilemma(world: &mut World, settlement: u32, season_index: u64) {
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    let Some(taboo) = world.settlements[index].culture.food_taboo else {
        return;
    };
    if world.settlements[index].dilemma_season == Some(season_index) {
        return;
    }
    let center = world.settlements[index].center;
    if taboo_food_near(world, center, taboo) < DILEMMA_FOOD {
        return;
    }
    world.settlements[index].dilemma_season = Some(season_index);
    let name = world.settlements[index].name.clone();
    let since = year_of(world, world.settlements[index].culture.taboo_since);
    let tick = world.tick;
    for member in members_of(world, settlement) {
        world.citizens[member].remember(tick, MemoryKind::Culture, format!("Went hungry rather than eat {}", taboo.word()));
    }
    let text = format!("{name} is starving beside {}, but {} has been taboo there since Year {since}", taboo.place(), taboo.word());
    world.log_drama(EventKind::FamineDilemma, text, Vec::new(), center, Drama::new(75, "taboo"));
}

pub(crate) fn test_taboo(world: &mut World, settlement: u32, season_index: u64) {
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    let s = &world.settlements[index];
    let Some(taboo) = s.culture.food_taboo else {
        return;
    };
    if s.dilemma_season != Some(season_index) || s.taboo_tested == Some(season_index) || s.low_food_days < 4 {
        return;
    }
    let day = world.tick / 24;
    if roll(world, BREAK_SALT, u64::from(settlement), day) >= 0.25 {
        return;
    }
    world.settlements[index].taboo_tested = Some(season_index);
    let tpy = world.config.ticks_per_year;
    let breaker = members_of(world, settlement)
        .into_iter()
        .filter(|&m| world.citizens[m].is_adult(tpy) && !world.citizens[m].is_agent())
        .max_by(|&a, &b| {
            let score = |i: usize| {
                let c = &world.citizens[i];
                c.hunger + c.personality.aggression * 30.0 + c.personality.curiosity * 20.0
            };
            score(a).total_cmp(&score(b)).then(world.citizens[b].id.cmp(&world.citizens[a].id))
        });
    let Some(breaker) = breaker else {
        return;
    };
    let faith = world.settlements[index].faith;
    let name = world.settlements[index].name.clone();
    let center = world.settlements[index].center;
    let leader = world.settlements[index].leader;
    let breaker_id = world.citizens[breaker].id;
    let breaker_name = world.citizens[breaker].name.clone();
    let tick = world.tick;
    let year = year_of(world, tick);
    let lifted = roll(world, BREAK_SALT, u64::from(settlement), day + 1) < 0.5 - f32::from(faith) / 200.0;
    if lifted {
        world.settlements[index].culture.food_taboo = None;
        world.citizens[breaker].remember(tick, MemoryKind::Culture, format!("Ate {} when nobody else dared", taboo.word()));
        let text = format!("{breaker_name} ate {} in the hungry days of Year {year}, and {name} let the old taboo go", taboo.word());
        world.log_drama(EventKind::TabooBroken, text, vec![breaker_id], center, Drama::new(70, "taboo"));
    } else {
        world.citizens[breaker].grievance += 30.0;
        world.citizens[breaker].remember(tick, MemoryKind::Culture, format!("Was shamed for eating {}", taboo.word()));
        let text = format!("{breaker_name} ate {} in secret, and {name} shamed them for breaking the taboo", taboo.word());
        world.log_drama(EventKind::TabooBroken, text, vec![breaker_id], center, Drama::new(65, "taboo"));
        if let Some(leader) = leader.filter(|l| *l != breaker_id) {
            crate::rivalry::offend(world, breaker_id, leader, 15, "the broken taboo");
        }
    }
}

pub(crate) fn hear_doubt(world: &mut World, speaker: usize, words: &str) {
    let Some(settlement) = world.citizens[speaker].settlement else {
        return;
    };
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    let Some(taboo) = world.settlements[index].culture.food_taboo else {
        return;
    };
    let lower = words.to_lowercase();
    if !taboo.spoken().iter().any(|word| lower.contains(word)) {
        return;
    }
    world.settlements[index].taboo_doubt += 1;
    if world.settlements[index].taboo_doubt < DOUBTS_TO_LIFT {
        return;
    }
    world.settlements[index].taboo_doubt = 0;
    world.settlements[index].culture.food_taboo = None;
    let name = world.settlements[index].name.clone();
    let center = world.settlements[index].center;
    let speaker_id = world.citizens[speaker].id;
    let speaker_name = world.citizens[speaker].name.clone();
    let text = format!("{speaker_name}'s words wore down the old taboo: {name} eats {} again", taboo.word());
    world.log_drama(EventKind::TabooBroken, text, vec![speaker_id], center, Drama::new(65, "taboo"));
}

pub(crate) fn migrant_arrives(world: &mut World, from: u32, to: u32, citizen: u32) {
    if roll(world, MIGRANT_SALT, u64::from(citizen), u64::from(to)) >= 0.15 {
        return;
    }
    let Some(source) = world.settlement(from).map(|s| s.culture.food_taboo) else {
        return;
    };
    let Some(index) = world.settlement_index(to) else {
        return;
    };
    let current = world.settlements[index].culture.food_taboo;
    if source == current {
        return;
    }
    let from_name = world.settlement(from).map(|s| s.name.clone()).unwrap_or_default();
    let to_name = world.settlements[index].name.clone();
    world.settlements[index].culture.food_taboo = source;
    world.settlements[index].culture.taboo_since = world.tick;
    let text = match (current, source) {
        (Some(old), None) => format!("Newcomers from {from_name} changed the ways of {to_name}: {} is no longer taboo", old.word()),
        (_, Some(new)) => format!("Newcomers from {from_name} brought their ways to {to_name}: now {} is taboo there too", new.word()),
        (None, None) => return,
    };
    let center = world.settlements[index].center;
    world.log_drama(EventKind::CultureShift, text, vec![citizen], center, Drama::new(30, "culture"));
}

pub(crate) fn festive(world: &World, settlement: &Settlement) -> bool {
    let days = 3 * 24;
    let season = world.season_len();
    settlement.festival_until > world.tick && settlement.festival_until.saturating_sub(season) + days > world.tick
}

pub(crate) fn feast(world: &mut World, settlement: u32, members: usize) -> u32 {
    let Some(index) = world.settlement_index(settlement) else {
        return 0;
    };
    let keep = members as u32 * 6;
    let surplus = world.settlements[index].food.saturating_sub(keep);
    let eaten = surplus.min(members as u32 * 2);
    world.settlements[index].food -= eaten;
    eaten
}

pub(crate) fn view(world: &World, settlement: &Settlement) -> CultureView {
    let culture = &settlement.culture;
    let mut lines = Vec::new();
    lines.push(format!("Motto: \"{}\"; {}.", culture.motto_text(), motto_leaning(culture)));
    match culture.food_taboo {
        Some(taboo) => lines.push(format!(
            "{} has been taboo here since Year {}, refused even in hunger.",
            taboo.capital(),
            year_of(world, culture.taboo_since)
        )),
        None => lines.push("No food is taboo here.".to_string()),
    }
    lines.push(format!("They never trade {}.", culture.taboo.name()));
    lines.push(format!("They hold a feast every {}.", culture.festival_season.label().to_lowercase()));
    lines.push(crate::language::describe(&culture.dialect));
    if settlement.faith >= 15 {
        lines.push("Their prophets have been proved right; faith runs high.".to_string());
    } else if settlement.faith <= -15 {
        lines.push("Broken prophecies have left them doubtful.".to_string());
    }
    lines.extend(crate::realm::culture_lines(world, settlement));
    CultureView {
        motto: culture.motto_text(),
        festival_season: culture.festival_season,
        taboo: culture.taboo,
        name_style: culture.name_style,
        food_taboo: culture.food_taboo,
        food_taboo_since_year: culture.food_taboo.map(|_| year_of(world, culture.taboo_since)),
        dialect: crate::language::shift_labels(&culture.dialect),
        lines,
    }
}
