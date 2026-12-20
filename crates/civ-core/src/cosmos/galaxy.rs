use super::Cosmos;
use super::colony::{CULTURE_DEEP, CULTURE_FREE, ColonyChoice, Home, Options, SpaceSet, SpaceTech, decide, new_colony, sample_founders};
use super::energy::log10_milli;
use super::tables::SINE_256;
use super::view::{Detail, FrameTail, GalaxyOwner, GalaxyView, PulseKind, Signal, Pulse, SiteStatus};
use crate::dna::Locus;
use crate::events::EventKind;
use crate::rng::hash3;
use crate::trace::{Scope, Tracer};

pub(crate) const STARS: usize = 2_048;
pub(crate) const HOME_STAR: u16 = 0;
pub(crate) const FRONT_CAP: usize = 32;
pub(crate) const FLIGHT_CAP: usize = 4_096;
pub(crate) const STAR_BASE_MILLIDEX: i32 = 29_875;
pub(crate) const LIGHT_MILLI_C: u32 = 1_000;
const NEIGHBORS: usize = 6;
const LY_PER_UNIT: u64 = 4;
const YEARS_PER_TURN: u64 = 1_000;
const CORE_SHARE: u64 = 15;
const CORE_RADIUS: i64 = 2_600;
const DISK_RADIUS: i64 = 12_000;
const SCHISM_UNITS: i64 = 2_400;
const SIGNAL_CAP: usize = 32;
const LUMINOSITY: [u64; 8] = [3_000, 1_500, 600, 250, 100, 40, 10, 2];
const STAR_SALT: u64 = 0x5354_4152;
const FRONT_SALT: u64 = 0x4652_4F4E;
const DARK_SALT: u64 = 0x4441_524B;
const DARK_BEFORE_III_PERMILLE: u64 = 6;
const DARK_AFTER_III_PERMILLE: u64 = 9;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Star {
    pub x: i16,
    pub y: i16,
    pub class: u8,
    pub flags: u8,
    pub sector: u16,
}

fn sin256(angle: i64) -> i64 {
    i64::from(SINE_256[(angle.rem_euclid(256)) as usize])
}

fn cos256(angle: i64) -> i64 {
    sin256(angle + 64)
}

fn star_class(roll: u64) -> u8 {
    match roll % 10_000 {
        0..25 => 0,
        25..125 => 1,
        125..525 => 2,
        525..1_265 => 3,
        1_265..2_265 => 4,
        2_265..4_025 => 5,
        4_025..9_125 => 6,
        _ => 7,
    }
}

pub(crate) fn generate(seed: u64) -> Vec<Star> {
    let mut stars = Vec::with_capacity(STARS);
    let sol_radius = 6_500i64;
    let sol_angle = 1 * 64 + (sol_radius - CORE_RADIUS) * 160 / (DISK_RADIUS - CORE_RADIUS);
    stars.push(Star {
        x: (sol_radius * cos256(sol_angle) / 32_767) as i16,
        y: (sol_radius * sin256(sol_angle) / 32_767) as i16,
        class: 4,
        flags: 1 | 2 | 8,
        sector: 1 << 8 | (sol_radius * 255 / DISK_RADIUS) as u16,
    });
    for index in 1..STARS as u64 {
        let h = hash3(seed ^ STAR_SALT, index, 0);
        let h2 = hash3(seed ^ STAR_SALT, index, 1);
        let class = star_class(h2 >> 20);
        let habitable = matches!(class, 3..=5) && (h2 >> 40) % 3 == 0;
        if h % 100 < CORE_SHARE {
            let along = ((h >> 8) % (2 * CORE_RADIUS as u64)) as i64 - CORE_RADIUS;
            let across = ((h >> 24) % 1_600) as i64 - 800;
            let bar = 21i64;
            let x = along * cos256(bar) / 32_767 - across * sin256(bar) / 32_767;
            let y = along * sin256(bar) / 32_767 + across * cos256(bar) / 32_767;
            let radius = along.abs().max(across.abs());
            stars.push(Star {
                x: x as i16,
                y: y as i16,
                class,
                flags: 4 | if habitable { 2 } else { 0 },
                sector: 255 << 8 | (radius * 255 / CORE_RADIUS).clamp(0, 255) as u16,
            });
            continue;
        }
        let arm = (h >> 8) % 4;
        let t = ((h >> 12) % 1_000) as i64;
        let radius = CORE_RADIUS + t * (DISK_RADIUS - CORE_RADIUS) / 1_000 + ((h >> 24) % 600) as i64 - 300;
        let angle = arm as i64 * 64 + (radius - CORE_RADIUS) * 160 / (DISK_RADIUS - CORE_RADIUS) + ((h >> 36) % 15) as i64 - 7;
        stars.push(Star {
            x: (radius * cos256(angle) / 32_767) as i16,
            y: (radius * sin256(angle) / 32_767) as i16,
            class,
            flags: 8 | if habitable { 2 } else { 0 },
            sector: (arm as u16) << 8 | (radius.clamp(0, DISK_RADIUS) * 255 / DISK_RADIUS) as u16,
        });
    }
    stars
}

pub(crate) fn star_bytes(stars: &[Star]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(stars.len() * 8);
    for star in stars {
        bytes.extend_from_slice(&star.x.to_le_bytes());
        bytes.extend_from_slice(&star.y.to_le_bytes());
        bytes.push(star.class);
        bytes.push(star.flags);
        bytes.extend_from_slice(&star.sector.to_le_bytes());
    }
    bytes
}

fn distance_units(a: &Star, b: &Star) -> u64 {
    let dx = i64::from(a.x) - i64::from(b.x);
    let dy = i64::from(a.y) - i64::from(b.y);
    isqrt((dx * dx + dy * dy) as u64)
}

pub(crate) fn isqrt(value: u64) -> u64 {
    if value < 2 {
        return value;
    }
    let mut x = value;
    let mut y = x.div_ceil(2);
    while y < x {
        x = y;
        y = (x + value / x) / 2;
    }
    x
}

fn neighbors(stars: &[Star]) -> Vec<[u16; NEIGHBORS]> {
    const CELL: i64 = 512;
    const SPAN: i64 = 52;
    let cell_of = |star: &Star| {
        let cx = ((i64::from(star.x) + SPAN / 2 * CELL) / CELL).clamp(0, SPAN - 1);
        let cy = ((i64::from(star.y) + SPAN / 2 * CELL) / CELL).clamp(0, SPAN - 1);
        (cx, cy)
    };
    let mut buckets: Vec<Vec<u16>> = vec![Vec::new(); (SPAN * SPAN) as usize];
    for (index, star) in stars.iter().enumerate() {
        let (cx, cy) = cell_of(star);
        buckets[(cy * SPAN + cx) as usize].push(index as u16);
    }
    let mut result = Vec::with_capacity(stars.len());
    for (index, star) in stars.iter().enumerate() {
        let (cx, cy) = cell_of(star);
        let mut found: Vec<(u64, u16)> = Vec::new();
        let mut reach = 1;
        while found.len() < NEIGHBORS && reach < SPAN {
            found.clear();
            for y in (cy - reach).max(0)..=(cy + reach).min(SPAN - 1) {
                for x in (cx - reach).max(0)..=(cx + reach).min(SPAN - 1) {
                    for other in &buckets[(y * SPAN + x) as usize] {
                        if usize::from(*other) != index {
                            let o = &stars[usize::from(*other)];
                            let dx = i64::from(o.x) - i64::from(star.x);
                            let dy = i64::from(o.y) - i64::from(star.y);
                            found.push(((dx * dx + dy * dy) as u64, *other));
                        }
                    }
                }
            }
            reach += 1;
        }
        if found.len() > NEIGHBORS {
            found.select_nth_unstable(NEIGHBORS - 1);
            found.truncate(NEIGHBORS);
        }
        found.sort_unstable();
        let mut row = [u16::MAX; NEIGHBORS];
        for (slot, (_, other)) in found.iter().take(NEIGHBORS).enumerate() {
            row[slot] = *other;
        }
        result.push(row);
    }
    result
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Ship {
    pub to: u16,
    pub owner: u8,
    pub arrive: u64,
    pub war: bool,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Message {
    pub from: u16,
    pub to: u16,
    pub sent: u64,
    pub arrive: u64,
    pub kind: PulseKind,
    pub owner: u8,
    pub tech: Option<SpaceTech>,
}

#[derive(Clone, Debug)]
pub(crate) struct Galaxy {
    pub stars: Vec<Star>,
    pub neighbors: Vec<[u16; NEIGHBORS]>,
    pub owner: Vec<u8>,
    pub dev: Vec<u8>,
    pub attacker: Vec<u8>,
    pub colonized: Vec<u64>,
    pub inbound: Vec<bool>,
    pub ships: Vec<Ship>,
    pub messages: Vec<Message>,
    pub signals: Vec<Signal>,
    pub fronts: Vec<u32>,
    pub capitals: Vec<u16>,
    pub dark: Vec<bool>,
    pub heard: Vec<bool>,
    pub counts: Vec<u32>,
    pub start_turn: u64,
}

impl Galaxy {
    pub fn delay_to_home(&self, star: usize) -> u64 {
        light_turns(distance_units(&self.stars[star], &self.stars[usize::from(HOME_STAR)]))
    }

    pub fn reached(&self) -> u32 {
        self.owner.iter().filter(|o| **o != 0).count() as u32
    }

    pub fn power_units(&self) -> u64 {
        self.owner
            .iter()
            .zip(self.dev.iter())
            .zip(self.stars.iter())
            .filter(|((owner, _), _)| **owner != 0)
            .map(|((_, dev), star)| LUMINOSITY[usize::from(star.class.min(7))] * u64::from(*dev))
            .sum()
    }

    pub fn millidex(&self) -> Option<i32> {
        log10_milli(self.power_units()).map(|log| STAR_BASE_MILLIDEX + log)
    }

    pub fn hash_into(&self, mut hash: u64) -> u64 {
        for index in 0..self.owner.len() {
            if self.owner[index] != 0 {
                hash = hash3(hash, index as u64, u64::from(self.owner[index]) << 16 | u64::from(self.dev[index]) << 8 | u64::from(self.attacker[index]));
            }
        }
        for ship in &self.ships {
            hash = hash3(hash, u64::from(ship.to) << 8 | u64::from(ship.owner), ship.arrive);
        }
        for message in &self.messages {
            hash = hash3(hash, u64::from(message.to) << 16 | u64::from(message.from), message.arrive);
        }
        hash
    }

    fn bucket(&self, star: usize, turn: u64) -> u8 {
        if self.owner[star] == 0 {
            return 255;
        }
        let delay = self.delay_to_home(star);
        if turn < self.colonized[star] + delay {
            return 255;
        }
        if delay == 0 {
            return 0;
        }
        (64 - delay.leading_zeros()).min(254) as u8
    }
}

fn light_turns(units: u64) -> u64 {
    (units * LY_PER_UNIT).div_ceil(YEARS_PER_TURN * u64::from(LIGHT_MILLI_C) / 1_000)
}

fn ship_turns(units: u64, speed_milli_c: u32) -> u64 {
    let years = units * LY_PER_UNIT * 1_000 / u64::from(speed_milli_c.max(1));
    years.div_ceil(YEARS_PER_TURN).max(1)
}

pub(crate) fn ship_speed(known: SpaceSet) -> u32 {
    let mut speed = 50;
    if known.has(SpaceTech::Antimatter) {
        speed = 120;
    }
    if known.has(SpaceTech::StarLifting) {
        speed += 30;
    }
    speed
}

#[derive(Clone, Debug)]
pub(crate) struct StarMap {
    pub stars: Vec<Star>,
    pub neighbors: Vec<[u16; NEIGHBORS]>,
}

pub(crate) fn star_map(seed: u64) -> StarMap {
    let stars = generate(seed);
    let neighbors = neighbors(&stars);
    StarMap { stars, neighbors }
}

pub(crate) fn start(cosmos: &mut Cosmos) {
    let StarMap { stars, neighbors } = cosmos.star_map.take().unwrap_or_else(|| star_map(cosmos.config_seed));
    let count = stars.len();
    let mut galaxy = Galaxy {
        stars,
        neighbors,
        owner: vec![0; count],
        dev: vec![0; count],
        attacker: vec![0; count],
        colonized: vec![0; count],
        inbound: vec![false; count],
        ships: Vec::new(),
        messages: Vec::new(),
        signals: Vec::new(),
        fronts: Vec::new(),
        capitals: Vec::new(),
        dark: Vec::new(),
        heard: Vec::new(),
        counts: Vec::new(),
        start_turn: cosmos.turn,
    };
    let earth = cosmos.colony(0).cloned();
    let mut known = SpaceSet::default();
    for colony in cosmos.colonies.iter().filter(|c| c.alive() && (c.parent.is_some() || c.id == 0)) {
        known.0 |= colony.known.0;
    }
    let id = cosmos.next_colony_id();
    let suffix = match cosmos.climber {
        super::view::Climber::Concord => "Concord",
        super::view::Climber::Machine => "Mind",
        super::view::Climber::Humans => "Reach",
    };
    let mut home = new_colony(id, format!("Sol {suffix}"), Home::Star(u32::from(HOME_STAR)), earth.as_ref(), cosmos.turn);
    home.parent = None;
    home.known = known;
    home.population = earth.as_ref().map_or(1_000_000_000, |e| e.population);
    home.capacity = u64::MAX / 4;
    home.status = SiteStatus::Colony;
    home.owner = 1;
    home.hue = 212;
    galaxy.owner[usize::from(HOME_STAR)] = 1;
    galaxy.dev[usize::from(HOME_STAR)] = 64;
    galaxy.fronts.push(id);
    galaxy.capitals.push(HOME_STAR);
    galaxy.dark.push(false);
    galaxy.heard.push(true);
    galaxy.counts.push(1);
    galaxy.signals.push(Signal { star: u32::from(HOME_STAR), born_turn: cosmos.turn, speed_milli_c: LIGHT_MILLI_C });
    cosmos.colonies.push(home);
    cosmos.galaxy = Some(galaxy);
    let text = "The first interstellar ark leaves Sol; from now on one turn is a thousand years".to_string();
    cosmos.event(EventKind::Launch, text, Some(id), None, None, Some(u32::from(HOME_STAR)));
}

pub(crate) fn step(cosmos: &mut Cosmos, tracer: &mut Tracer) {
    arrivals(cosmos);
    messages(cosmos);
    fronts(cosmos, tracer);
    develop(cosmos);
    launch(cosmos);
    news(cosmos);
    tally(cosmos);
}

fn front_index(galaxy: &Galaxy, owner: u8) -> Option<usize> {
    let index = usize::from(owner).checked_sub(1)?;
    (index < galaxy.fronts.len()).then_some(index)
}

fn arrivals(cosmos: &mut Cosmos) {
    let turn = cosmos.turn;
    let Some(galaxy) = cosmos.galaxy.as_mut() else {
        return;
    };
    let (due, flying): (Vec<Ship>, Vec<Ship>) = galaxy.ships.iter().partition(|ship| ship.arrive <= turn);
    galaxy.ships = flying;
    let mut founded: Vec<(u8, usize)> = Vec::new();
    for ship in due {
        let star = usize::from(ship.to);
        galaxy.inbound[star] = galaxy.ships.iter().any(|other| other.to == ship.to);
        let current = galaxy.owner[star];
        if current == 0 {
            galaxy.owner[star] = ship.owner;
            galaxy.dev[star] = 8;
            galaxy.colonized[star] = turn;
            founded.push((ship.owner, star));
        } else if current != ship.owner && ship.war {
            galaxy.attacker[star] = ship.owner;
        }
    }
    for (owner, star) in founded {
        schism_or_count(cosmos, owner, star);
    }
}

fn schism_or_count(cosmos: &mut Cosmos, owner: u8, star: usize) {
    let turn = cosmos.turn;
    let seed = cosmos.seed;
    let Some(galaxy) = cosmos.galaxy.as_ref() else {
        return;
    };
    let Some(front) = front_index(galaxy, owner) else {
        return;
    };
    let capital = usize::from(galaxy.capitals[front]);
    let far = distance_units(&galaxy.stars[star], &galaxy.stars[capital]) as i64 > SCHISM_UNITS;
    let parent_id = galaxy.fronts[front];
    let can_split = far && galaxy.fronts.len() < FRONT_CAP;
    let parent = cosmos.colony(parent_id).cloned();
    let split = can_split
        && parent.as_ref().is_some_and(|p| {
            let fire = u64::from(p.drive(Locus::Fire));
            let chance = 60 + fire / 6 + u64::from(1000 - p.loyalty.min(1000)) / 8;
            hash3(seed ^ FRONT_SALT, star as u64, turn) % 1000 < chance
        });
    if !split {
        if let Some(galaxy) = cosmos.galaxy.as_mut() {
            galaxy.counts[front] += 1;
            let count = galaxy.counts[front];
            if count.is_power_of_two() && count >= 8 {
                let name = parent.as_ref().map_or_else(String::new, |p| p.name.clone());
                let text = format!("{name} now holds {count} star regions");
                cosmos.event(EventKind::ColonyFounded, text, Some(parent_id), None, None, Some(star as u32));
            }
        }
        return;
    }
    let Some(parent) = parent else {
        return;
    };
    let id = cosmos.next_colony_id();
    let arm = cosmos.galaxy.as_ref().map_or(0, |g| g.stars[star].sector >> 8);
    let region = match arm {
        0 => "Perseus",
        1 => "Orion",
        2 => "Sagittarius",
        3 => "Scutum",
        _ => "Core",
    };
    let culture = ["Spur", "Reach", "Arm", "Drift", "Rim", "Free"][(hash3(seed ^ FRONT_SALT, u64::from(id), 1) % 6) as usize];
    let name = format!("{region} {culture}");
    let mut colony = new_colony(id, name.clone(), Home::Star(star as u32), Some(&parent), turn);
    colony.alleles = sample_founders(&parent.alleles, 10, seed, u64::from(id) << 20 | star as u64);
    colony.population = 1_000_000_000;
    colony.capacity = u64::MAX / 4;
    colony.status = SiteStatus::Colony;
    colony.loyalty = 700;
    colony.lean_culture(CULTURE_FREE, 250);
    let owner = cosmos.galaxy.as_ref().map_or(0, |g| g.fronts.len() as u8 + 1);
    colony.owner = owner;
    colony.hue = (hash3(seed ^ FRONT_SALT, u64::from(id), 2) % 360) as u16;
    let alleles = colony.alleles;
    cosmos.colonies.push(colony);
    if let Some(galaxy) = cosmos.galaxy.as_mut() {
        galaxy.owner[star] = owner;
        galaxy.fronts.push(id);
        galaxy.capitals.push(star as u16);
        galaxy.dark.push(false);
        galaxy.heard.push(false);
        galaxy.counts.push(1);
        galaxy.signals.push(Signal { star: star as u32, born_turn: turn, speed_milli_c: LIGHT_MILLI_C });
        if galaxy.signals.len() > SIGNAL_CAP {
            galaxy.signals.remove(0);
        }
    }
    let parent_name = parent.name.clone();
    let hero = cosmos.hero(Some(id), &alleles, Locus::Roam, format!("woke the sleepers of a far ark and founded {name} beyond the reach of {parent_name}'s orders"));
    if let Some(colony) = cosmos.colony_mut(id) {
        colony.founder = hero;
    }
    let text = format!("{name} breaks away from {parent_name}: its orders arrive too late to matter");
    cosmos.event(EventKind::Secession, text, Some(id), hero, None, Some(star as u32));
}

#[cfg(test)]
pub(crate) fn step_messages_for_test(cosmos: &mut Cosmos) {
    messages(cosmos);
}

fn messages(cosmos: &mut Cosmos) {
    let turn = cosmos.turn;
    let Some(galaxy) = cosmos.galaxy.as_mut() else {
        return;
    };
    let (due, waiting): (Vec<Message>, Vec<Message>) = galaxy.messages.iter().partition(|m| m.arrive <= turn);
    galaxy.messages = waiting;
    for message in due {
        match message.kind {
            PulseKind::Knowledge => {
                let Some(tech) = message.tech else {
                    continue;
                };
                let target = cosmos.galaxy.as_ref().and_then(|g| g.capitals.iter().position(|c| *c == message.to)).and_then(|f| cosmos.galaxy.as_ref().map(|g| g.fronts[f]));
                if let Some(colony) = target.and_then(|id| cosmos.colony_mut(id)) {
                    if colony.known.ready(tech) {
                        colony.known.insert(tech);
                    }
                }
            }
            PulseKind::News => {
                let Some(front) = cosmos.galaxy.as_ref().and_then(|g| front_index(g, message.owner)) else {
                    continue;
                };
                let first = cosmos.galaxy.as_ref().is_some_and(|g| !g.heard[front]);
                if first {
                    if let Some(galaxy) = cosmos.galaxy.as_mut() {
                        galaxy.heard[front] = true;
                    }
                    let id = cosmos.galaxy.as_ref().map_or(0, |g| g.fronts[front]);
                    let name = cosmos.colony(id).map_or_else(String::new, |c| c.name.clone());
                    let years = (turn - message.sent) * YEARS_PER_TURN;
                    let text = format!("A beacon from {name} is heard at Sol, {} after it was sent", crate::text::count(u64::from(years), "year", "years"));
                    cosmos.event(EventKind::FirstSignal, text, Some(id), None, None, Some(u32::from(message.from)));
                }
            }
            PulseKind::Order => {
                let target = cosmos.galaxy.as_ref().and_then(|g| g.capitals.iter().position(|c| *c == message.to)).and_then(|f| cosmos.galaxy.as_ref().map(|g| g.fronts[f]));
                if let Some(colony) = target.and_then(|id| cosmos.colony_mut(id)) {
                    colony.loyalty = (colony.loyalty + 15).min(1000);
                }
            }
        }
    }
}

fn fronts(cosmos: &mut Cosmos, tracer: &mut Tracer) {
    let turn = cosmos.turn;
    let seed = cosmos.seed;
    let count = cosmos.galaxy.as_ref().map_or(0, |g| g.fronts.len());
    let universe_ready = cosmos.tier >= 3;
    for front in 0..count {
        let Some((id, dark, capital)) = cosmos.galaxy.as_ref().map(|g| (g.fronts[front], g.dark[front], g.capitals[front])) else {
            return;
        };
        if dark {
            continue;
        }
        let Some(index) = cosmos.colonies.iter().position(|c| c.id == id) else {
            continue;
        };
        let options = Options { can_build: true, can_launch: true, can_trade: front > 0, can_secede: false, can_raid: front > 0 };
        let scored = decide(&cosmos.colonies[index], options, seed, turn);
        tracer.record_colony(Scope::Colony, turn, id, &scored);
        let choice = scored.first().map_or(ColonyChoice::Grow, |(_, c)| *c);
        let points = cosmos.colonies[index].research_points(choice == ColonyChoice::Research) * 4;
        let roll = hash3(seed ^ FRONT_SALT, u64::from(id), turn) % 3;
        let points = points * (1 + roll as u32) / 2;
        let home = front == 0;
        let learned = cosmos.colonies[index].study(points, |tech| {
            tech >= SpaceTech::Antimatter && (tech <= SpaceTech::StarLifting || universe_ready && home && tech == SpaceTech::GalacticRelay)
        });
        if let Some(tech) = learned {
            cosmos.learned(id, tech);
            broadcast(cosmos, front, tech);
        }
        if choice == ColonyChoice::Raid {
            war(cosmos, front);
        }
        if choice == ColonyChoice::Trade {
            if let Some(colony) = cosmos.colony_mut(id) {
                colony.loyalty = (colony.loyalty + 30).min(1000);
            }
        }
        let drive = cosmos.colonies[index].drive(Locus::Drive);
        let base = if cosmos.tier < 3 { DARK_BEFORE_III_PERMILLE } else { DARK_AFTER_III_PERMILLE };
        let chance = base.saturating_sub(u64::from(drive) / 250);
        let reached = cosmos.galaxy.as_ref().map_or(0, |g| g.counts[front]);
        if reached >= 4 && cosmos.universe.is_none() && hash3(seed ^ DARK_SALT, u64::from(id), turn) % 1000 < chance {
            if let Some(galaxy) = cosmos.galaxy.as_mut() {
                galaxy.dark[front] = true;
            }
            let name = cosmos.colonies[index].name.clone();
            cosmos.colonies[index].lean_culture(CULTURE_DEEP, 500);
            let alleles = cosmos.colonies[index].alleles;
            let hero = cosmos.hero(Some(id), &alleles, Locus::Wonder, format!("turned {name} inward and stopped its arks"));
            let text = format!("{name} goes quiet: its arks stop flying and it turns to its own worlds");
            cosmos.event(EventKind::HeroMoment, text, Some(id), hero, None, Some(u32::from(capital)));
        }
    }
}

fn broadcast(cosmos: &mut Cosmos, from_front: usize, tech: SpaceTech) {
    let turn = cosmos.turn;
    let Some(galaxy) = cosmos.galaxy.as_mut() else {
        return;
    };
    let from = galaxy.capitals[from_front];
    for (front, capital) in galaxy.capitals.clone().into_iter().enumerate() {
        if front == from_front || galaxy.ships.len() + galaxy.messages.len() >= FLIGHT_CAP {
            continue;
        }
        let delay = light_turns(distance_units(&galaxy.stars[usize::from(from)], &galaxy.stars[usize::from(capital)])).max(1);
        galaxy.messages.push(Message {
            from,
            to: capital,
            sent: turn,
            arrive: turn + delay,
            kind: PulseKind::Knowledge,
            owner: from_front as u8 + 1,
            tech: Some(tech),
        });
    }
}

fn war(cosmos: &mut Cosmos, front: usize) {
    let turn = cosmos.turn;
    let speed = cosmos.galaxy.as_ref().and_then(|g| cosmos.colony(g.fronts[front])).map_or(50, |c| ship_speed(c.known));
    let Some(galaxy) = cosmos.galaxy.as_mut() else {
        return;
    };
    let owner = front as u8 + 1;
    for star in 0..galaxy.owner.len() {
        if galaxy.owner[star] != owner || galaxy.dev[star] < 128 {
            continue;
        }
        for neighbor in galaxy.neighbors[star] {
            let Some(target) = (neighbor != u16::MAX).then_some(usize::from(neighbor)) else {
                continue;
            };
            let other = galaxy.owner[target];
            if other != 0 && other != owner && galaxy.attacker[target] == 0 && galaxy.ships.len() + galaxy.messages.len() < FLIGHT_CAP {
                let arrive = turn + ship_turns(distance_units(&galaxy.stars[star], &galaxy.stars[target]), speed);
                galaxy.ships.push(Ship { to: neighbor, owner, arrive, war: true });
                return;
            }
        }
    }
}

fn develop(cosmos: &mut Cosmos) {
    let mut mason: Vec<u32> = Vec::new();
    if let Some(galaxy) = cosmos.galaxy.as_ref() {
        for id in &galaxy.fronts {
            mason.push(cosmos.colony(*id).map_or(500, |c| c.drive(Locus::Mason)));
        }
    }
    let Some(galaxy) = cosmos.galaxy.as_mut() else {
        return;
    };
    for star in 0..galaxy.owner.len() {
        let owner = galaxy.owner[star];
        if owner == 0 {
            continue;
        }
        let attacker = galaxy.attacker[star];
        if attacker != 0 {
            let dev = galaxy.dev[star].saturating_sub(24);
            galaxy.dev[star] = dev;
            if dev == 0 {
                galaxy.owner[star] = attacker;
                galaxy.dev[star] = 8;
                galaxy.attacker[star] = 0;
                galaxy.colonized[star] = cosmos.turn;
            }
            continue;
        }
        let rate = 5 + mason.get(usize::from(owner) - 1).copied().unwrap_or(500) / 250;
        galaxy.dev[star] = galaxy.dev[star].saturating_add(rate as u8);
    }
}

fn launch(cosmos: &mut Cosmos) {
    let turn = cosmos.turn;
    let speeds: Vec<(u32, bool)> = cosmos
        .galaxy
        .as_ref()
        .map(|g| g.fronts.iter().enumerate().map(|(f, id)| (cosmos.colony(*id).map_or(50, |c| ship_speed(c.known)), g.dark[f])).collect())
        .unwrap_or_default();
    let Some(galaxy) = cosmos.galaxy.as_mut() else {
        return;
    };
    for star in 0..galaxy.owner.len() {
        let owner = galaxy.owner[star];
        if owner == 0 || galaxy.dev[star] < 96 || (turn + star as u64) % 3 != 0 {
            continue;
        }
        let Some(&(speed, dark)) = speeds.get(usize::from(owner) - 1) else {
            continue;
        };
        if dark || galaxy.ships.len() + galaxy.messages.len() >= FLIGHT_CAP {
            continue;
        }
        let target = galaxy.neighbors[star].iter().copied().find(|n| *n != u16::MAX && galaxy.owner[usize::from(*n)] == 0 && !galaxy.inbound[usize::from(*n)]);
        let Some(target) = target else {
            continue;
        };
        let arrive = turn + ship_turns(distance_units(&galaxy.stars[star], &galaxy.stars[usize::from(target)]), speed);
        galaxy.inbound[usize::from(target)] = true;
        galaxy.ships.push(Ship { to: target, owner, arrive, war: false });
    }
}

fn news(cosmos: &mut Cosmos) {
    let turn = cosmos.turn;
    let Some(galaxy) = cosmos.galaxy.as_mut() else {
        return;
    };
    if turn % 8 != 0 {
        return;
    }
    let home = galaxy.capitals[0];
    for front in 1..galaxy.fronts.len() {
        if galaxy.ships.len() + galaxy.messages.len() + 2 > FLIGHT_CAP {
            break;
        }
        let capital = galaxy.capitals[front];
        let delay = light_turns(distance_units(&galaxy.stars[usize::from(capital)], &galaxy.stars[usize::from(home)])).max(1);
        let owner = front as u8 + 1;
        galaxy.messages.push(Message { from: capital, to: home, sent: turn, arrive: turn + delay, kind: PulseKind::News, owner, tech: None });
        galaxy.messages.push(Message { from: home, to: capital, sent: turn, arrive: turn + delay, kind: PulseKind::Order, owner: 1, tech: None });
    }
    let cutoff = 200_000 / (YEARS_PER_TURN * u64::from(LIGHT_MILLI_C) / 1_000);
    galaxy.signals.retain(|signal| turn.saturating_sub(signal.born_turn) <= cutoff);
}

fn tally(cosmos: &mut Cosmos) {
    let Some(galaxy) = cosmos.galaxy.as_ref() else {
        return;
    };
    let mut units = vec![0u64; galaxy.fronts.len()];
    let mut stars = vec![0u32; galaxy.fronts.len()];
    for star in 0..galaxy.owner.len() {
        let owner = galaxy.owner[star];
        if owner == 0 {
            continue;
        }
        let slot = usize::from(owner) - 1;
        units[slot] += LUMINOSITY[usize::from(galaxy.stars[star].class.min(7))] * u64::from(galaxy.dev[star]);
        stars[slot] += 1;
    }
    let fronts = galaxy.fronts.clone();
    for (slot, id) in fronts.into_iter().enumerate() {
        if let Some(colony) = cosmos.colony_mut(id) {
            colony.population = u64::from(stars[slot]).saturating_mul(5_000_000_000).max(if stars[slot] > 0 { 1 } else { 0 });
            colony.millidex = log10_milli(units[slot]).map_or(0, |log| STAR_BASE_MILLIDEX + log);
            if stars[slot] == 0 && slot > 0 {
                colony.status = SiteStatus::Lost;
            }
        }
    }
}

pub(crate) fn stalled(galaxy: &Galaxy) -> bool {
    galaxy.dark.iter().all(|dark| *dark) && galaxy.ships.iter().all(|ship| ship.war)
}

pub(crate) fn view(cosmos: &Cosmos, galaxy: &Galaxy, detail: Detail) -> GalaxyView {
    let owners = galaxy
        .fronts
        .iter()
        .enumerate()
        .filter_map(|(slot, id)| cosmos.colony(*id).map(|c| GalaxyOwner { owner: slot as u8 + 1, colony: *id, name: c.name.clone(), hue: c.hue }))
        .collect();
    GalaxyView {
        detail,
        home_star: u32::from(HOME_STAR),
        stars_total: galaxy.stars.len() as u32,
        stars_reached: galaxy.reached(),
        ships_in_flight: galaxy.ships.len() as u32,
        messages_in_flight: galaxy.messages.len() as u32,
        owners,
    }
}

pub(crate) fn frame(galaxy: &Galaxy, turn: u64, events: Vec<super::view::CosmosEvent>) -> Vec<u8> {
    let count = galaxy.stars.len();
    let mut bytes = Vec::with_capacity(22 + count * 4 + 256);
    bytes.extend_from_slice(b"TCCF");
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&turn.to_le_bytes());
    bytes.extend_from_slice(&(count as u32).to_le_bytes());
    let signal_stars: Vec<u32> = galaxy.signals.iter().map(|s| s.star).collect();
    for star in 0..count {
        let mut flags = 0u8;
        if galaxy.owner[star] != 0 {
            flags |= 1;
        }
        if galaxy.attacker[star] != 0 {
            flags |= 2;
        }
        if signal_stars.contains(&(star as u32)) {
            flags |= 4;
        }
        if galaxy.inbound[star] {
            flags |= 8;
        }
        if galaxy.capitals.contains(&(star as u16)) {
            flags |= 16;
        }
        bytes.push(galaxy.owner[star]);
        bytes.push(galaxy.dev[star]);
        bytes.push(flags);
        bytes.push(galaxy.bucket(star, turn));
    }
    let pulses = galaxy
        .messages
        .iter()
        .take(512)
        .map(|m| Pulse { from: u32::from(m.from), to: u32::from(m.to), sent_turn: m.sent, arrive_turn: m.arrive, kind: m.kind })
        .collect();
    let tail = FrameTail { signals: galaxy.signals.clone(), pulses, events };
    let json = serde_json::to_vec(&tail).unwrap_or_else(|_| b"{\"signals\":[],\"pulses\":[],\"events\":[]}".to_vec());
    bytes.extend_from_slice(&(json.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&json);
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_star_table_is_fixed_size_with_sol_first() {
        let stars = generate(42);
        assert_eq!(stars.len(), STARS);
        assert_eq!(stars[0].flags & 1, 1);
        assert!(stars.iter().skip(1).all(|s| s.flags & 1 == 0));
        assert_eq!(star_bytes(&stars).len(), STARS * 8);
        assert_eq!(generate(42), stars);
        let near = neighbors(&stars);
        assert!(near.iter().all(|row| row.iter().all(|n| *n != u16::MAX)));
    }

    #[test]
    fn light_and_ship_delays_round_up() {
        assert_eq!(light_turns(0), 0);
        assert_eq!(light_turns(250), 1);
        assert_eq!(light_turns(251), 2);
        assert_eq!(ship_turns(500, 50), 40);
        assert_eq!(isqrt(1_000_000), 1_000);
        assert_eq!(isqrt(999_999), 999);
    }
}
