mod fields;
mod genome;
mod milestones;
mod species;
mod view;

use serde::{Deserialize, Serialize};

use crate::rng::{Rng, hash3};
use crate::terrain::{self, TerrainView};
use fields::{FIELD_TILES, FIELD_WIDTH, Fields, tile_index};
use genome::{
    ADHESION, ARMOUR, Action, CHEM, EYE, FLAGELLUM, Genome, MAX_RULES, MEMBRANE, MOUTH, PIGMENT, Rule, SIZE, SPIKE, Sensor,
    TINT, Target,
};
use species::SpeciesBook;

pub use genome::{Action as OriginAction, BODY_LEN, BODY_NAMES, Condition, Genome as OriginGenome, Rule as OriginRule, Sensor as OriginSensor};
pub use milestones::{MILESTONE_KINDS, Milestone, MilestoneKind};
pub use view::{
    ColonyMember, FRAME_MAGIC, FRAME_RECORD_BYTES, FRAME_VERSION, FieldKind, InspectRule, OriginEvent, OriginEventKind,
    OriginInspect, OriginStats, SpeciesNode, TreeView,
};

pub const LATTICE_SCALE: usize = 4;
pub const LATTICE_WIDTH: usize = FIELD_WIDTH * LATTICE_SCALE;
pub const LATTICE_HEIGHT: usize = fields::FIELD_HEIGHT * LATTICE_SCALE;
pub const DEFAULT_MAX_ORGANISMS: u32 = 6000;
pub const DEFAULT_MUTATION_RATE: f32 = 0.06;
pub const ORIGIN_FLOOR: usize = 200;
pub const MAX_COLONY: u16 = 16;
const INITIAL_FOUNDERS: usize = 24;
const INITIAL_PER_FOUNDER: usize = 16;
const SYNTH_COST: i32 = 12;
const DETRITUS_ENERGY: i32 = 5;
const MEAT_ENERGY: i32 = 7;
const SPECIES_THRESHOLD: u32 = 150;
const CHECK_TICKS: u64 = 250;
const PRUNE_TICKS: u64 = 1000;
const UPKEEP: [i32; 6] = [0, 6, 10, 14, 17, 20];
const DIRS: [(i32, i32); 8] = [(0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1)];
const NO_RULE: u8 = u8::MAX;
const SPAWN_SALT: u64 = 0x0819_1A75;
const LIFE_SALT: u64 = 0x11FE_0F_CE11;
const STORM_SALT: u64 = 0x5701_2A11;
const STORM_EVERY: u64 = 100;
const STORM_MAX: u64 = 4;
const STORM_RADIUS_MIN: i32 = 6;
const STORM_RADIUS_SPAN: u64 = 9;
const STORM_KILL_PERCENT: u64 = 30;
const PHOTO_SHARE: u32 = 2;
const PHOTO_FLOOR: u32 = 4;
const CHEM_SHARE: u32 = 8;
const CHEM_FLOOR: u32 = 4;
const DRYING: [i32; 4] = [36, 20, 9, 3];
const SHORE_DRYING_DIVISOR: i32 = 3;
const MEMORY_FADE_TICKS: u64 = 4;
const KIN_GUARD: u32 = 1;
const HERD_MAX: u32 = 4;
const RULES_PER_UPKEEP: i32 = 8;
const READS_PER_UPKEEP: i32 = 8;
const SELF_MARKER_RANGE: u8 = 20;
const SELF_MARKER_GUARD: u32 = 8;
const SHELTER_BUILT: u32 = 8;
const COLONY_UPKEEP_STEP: u16 = 3;
const COLONY_UPKEEP_RELIEF_MAX: i32 = 4;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum OriginStart {
    #[default]
    Ocean,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct OriginConfig {
    #[serde(default)]
    pub seed: u64,
    #[serde(default)]
    pub max_organisms: Option<u32>,
    #[serde(default)]
    pub mutation_rate: Option<f32>,
    #[serde(default)]
    pub start: OriginStart,
}

fn level(byte: u8) -> u8 {
    byte >> 6
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Traits {
    pub size: u8,
    pub min_mass: u32,
    pub divide_mass: u32,
    pub max_mass: u32,
    pub max_energy: i32,
    pub upkeep: i32,
    pub copy_cost: i32,
    pub pigment: u32,
    pub chem: u32,
    pub mouth: u8,
    pub flagellum: u8,
    pub adhesion: u8,
    pub armour: u8,
    pub spike: u8,
    pub eye: u8,
    pub membrane: u8,
}

impl Traits {
    fn of(genome: &Genome) -> Traits {
        let body = &genome.body;
        let size = 1 + body[SIZE] / 52;
        let organs = u32::from(level(body[PIGMENT]))
            + u32::from(level(body[CHEM]))
            + u32::from(level(body[MOUTH]))
            + u32::from(level(body[FLAGELLUM]))
            + u32::from(level(body[ADHESION]))
            + 2 * u32::from(level(body[ARMOUR]))
            + u32::from(level(body[SPIKE]))
            + u32::from(level(body[EYE]))
            + u32::from(level(body[MEMBRANE]));
        let sized = u32::from(size);
        Traits {
            size,
            min_mass: 4 * sized,
            divide_mass: 8 * sized,
            max_mass: 12 * sized,
            max_energy: 300 * size as i32,
            upkeep: UPKEEP[usize::from(size)] + organs as i32 + i32::from(genome.len) / RULES_PER_UPKEEP,
            copy_cost: 16 + i32::from(genome.len),
            pigment: u32::from(body[PIGMENT]),
            chem: u32::from(body[CHEM]),
            mouth: level(body[MOUTH]),
            flagellum: level(body[FLAGELLUM]),
            adhesion: level(body[ADHESION]),
            armour: level(body[ARMOUR]),
            spike: level(body[SPIKE]),
            eye: 1 + level(body[EYE]),
            membrane: level(body[MEMBRANE]),
        }
    }

    fn photosynthetic(&self) -> bool {
        self.pigment >= 32
    }

    fn chemotrophic(&self) -> bool {
        self.chem >= 32
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Organism {
    pub id: u32,
    pub x: u16,
    pub y: u16,
    pub heading: u8,
    pub alive: bool,
    pub memory: [u8; 2],
    pub genome: Genome,
    pub traits: Traits,
    pub new_mask: u32,
    pub species: u32,
    pub parent_species: u32,
    pub generation: u32,
    pub energy: i32,
    pub mass: u32,
    pub age: u32,
    pub born: u64,
    pub last_division: u64,
    pub colony: u16,
    pub fired: [u16; MAX_RULES],
    pub first_rule: u8,
    pub last_rule: u8,
    pub signal_until: u64,
    pub bite_until: u64,
    pub mate_until: u64,
    pub memory_set: bool,
    pub mind: bool,
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Colony {
    pub used: bool,
    pub born: u64,
    pub size: u16,
    pub moved: u64,
    pub mask: u32,
    pub split_ticks: u32,
}

#[derive(Clone, Copy, Debug, Default)]
struct Near {
    index: u32,
    dx: i32,
    dy: i32,
    dist: i32,
}

#[derive(Default)]
struct Scan {
    crowd: Option<u8>,
    nearest: Option<Option<Near>>,
}

#[derive(Clone, Debug)]
pub struct OriginWorld {
    seed: u64,
    max_organisms: usize,
    mutation_permille: u32,
    tick: u64,
    fields: Fields,
    cells: Vec<u32>,
    organisms: Vec<Organism>,
    alive: usize,
    next_id: u32,
    species: SpeciesBook,
    colonies: Vec<Colony>,
    free_colonies: Vec<u16>,
    colony_start: Vec<u32>,
    colony_members: Vec<u32>,
    colony_cursor: Vec<u32>,
    events: Vec<OriginEvent>,
    next_event: u64,
    last_frame_event: u64,
    last_frame_tick: u64,
    milestones: Vec<Milestone>,
    generation_x16: u32,
    max_generation: u32,
    births: u64,
    mating_births: u64,
    bites: u64,
    stranger_bites: u64,
    origin_events: u64,
    differentiation_streak: u32,
}

fn wrap_x(x: i32) -> usize {
    x.rem_euclid(LATTICE_WIDTH as i32) as usize
}

fn cell_index(x: usize, y: usize) -> usize {
    y * LATTICE_WIDTH + x
}

fn tile_of(x: u16, y: u16) -> usize {
    tile_index(usize::from(x) / LATTICE_SCALE, usize::from(y) / LATTICE_SCALE)
}

impl OriginWorld {
    pub fn new(config: OriginConfig) -> Result<OriginWorld, String> {
        let fields = Fields::new(config.seed)?;
        let max_organisms = config.max_organisms.unwrap_or(DEFAULT_MAX_ORGANISMS).clamp(100, 20_000) as usize;
        let rate = config.mutation_rate.unwrap_or(DEFAULT_MUTATION_RATE);
        let rate = if rate.is_finite() { rate.clamp(0.0, 0.5) } else { DEFAULT_MUTATION_RATE };
        let mut world = OriginWorld {
            seed: config.seed,
            max_organisms,
            mutation_permille: (rate * 1000.0).round() as u32,
            tick: 0,
            fields,
            cells: vec![0; LATTICE_WIDTH * LATTICE_HEIGHT],
            organisms: Vec::with_capacity(max_organisms + 64),
            alive: 0,
            next_id: 1,
            species: SpeciesBook::default(),
            colonies: vec![Colony::default()],
            free_colonies: Vec::new(),
            colony_start: Vec::new(),
            colony_members: Vec::new(),
            colony_cursor: Vec::new(),
            events: Vec::new(),
            next_event: 1,
            last_frame_event: 0,
            last_frame_tick: u64::MAX,
            milestones: Vec::new(),
            generation_x16: 100 * 16,
            max_generation: 0,
            births: 0,
            mating_births: 0,
            bites: 0,
            stranger_bites: 0,
            origin_events: 0,
            differentiation_streak: 0,
        };
        world.seed_life();
        Ok(world)
    }

    pub fn tick(&self) -> u64 {
        self.tick
    }

    pub fn organism_count(&self) -> usize {
        self.alive
    }

    pub fn max_organisms(&self) -> usize {
        self.max_organisms
    }

    pub fn species_alive(&self) -> u32 {
        self.species.alive
    }

    pub fn species_created(&self) -> u32 {
        self.species.created
    }

    pub fn milestones(&self) -> &[Milestone] {
        &self.milestones
    }

    pub fn origin_event_count(&self) -> u64 {
        self.origin_events
    }

    pub fn generation_ticks(&self) -> u32 {
        self.generation_x16 / 16
    }

    pub fn terrain(&self) -> TerrainView {
        match terrain::generate_earth(self.seed) {
            Ok(grid) => grid.view(),
            Err(_) => TerrainView {
                width: 0,
                height: 0,
                tiles: Vec::new(),
                map: crate::earth::MapKind::Earth,
                flags: Vec::new(),
                labels: Vec::new(),
                lat_top: 0.0,
                lon0: 0.0,
                deg_per_tile: 0.0,
            },
        }
    }

    pub fn total_matter(&self) -> u64 {
        self.fields.total_matter() + self.organisms.iter().filter(|o| o.alive).map(|o| u64::from(o.mass)).sum::<u64>()
    }

    pub fn biomass(&self) -> u64 {
        self.organisms.iter().filter(|o| o.alive).map(|o| u64::from(o.mass)).sum()
    }

    pub fn state_hash(&self) -> u64 {
        let mut h = hash3(self.seed, self.tick, self.alive as u64);
        for organism in self.organisms.iter().filter(|o| o.alive) {
            let mut word = u64::from(organism.id) | (u64::from(organism.x) << 32) | (u64::from(organism.y) << 48);
            h = hash3(h, word, (organism.energy as u32 as u64) | (u64::from(organism.mass) << 32));
            word = u64::from(organism.species) | (u64::from(organism.colony) << 32) | (u64::from(organism.genome.len) << 48);
            h = hash3(h, word, u64::from(u32::from_le_bytes([organism.genome.body[0], organism.genome.body[1], organism.genome.body[2], organism.genome.body[3]])));
            for rule in organism.genome.rules() {
                h = hash3(h, u64::from(u32::from_le_bytes(*rule)), 1);
            }
        }
        for index in (0..FIELD_TILES).step_by(7) {
            h = hash3(h, u64::from(self.fields.nutrient[index]), u64::from(self.fields.detritus[index]) | (u64::from(self.fields.light[index]) << 32));
        }
        hash3(h, u64::from(self.species.created), self.milestones.len() as u64)
    }

    fn log(&mut self, kind: OriginEventKind, text: String, species: Option<u32>) {
        let id = self.next_event;
        self.next_event += 1;
        self.events.push(OriginEvent { id, tick: self.tick, kind, text, species });
        if self.events.len() > 1024 {
            self.events.drain(0..256);
        }
    }

    fn seed_life(&mut self) {
        let mut rng = Rng::new(hash3(self.seed, SPAWN_SALT, 0));
        let mut placed = 0;
        for founder in 0..INITIAL_FOUNDERS {
            let genome = genome::random_replicator(&mut rng);
            let species = self.species.create(0, 0, genome);
            for copy in 0..INITIAL_PER_FOUNDER {
                let near_vent = copy % 2 == 0 && !self.fields.vents.is_empty();
                let tile = if near_vent {
                    self.fields.vents[(founder * 7 + copy) % self.fields.vents.len()] as usize
                } else {
                    self.random_water_tile(&mut rng)
                };
                if self.spawn(genome, species, tile, &mut rng) {
                    placed += 1;
                }
            }
            self.species.retire_if_empty(species, 0);
        }
        self.origin_events += 1;
        self.log(OriginEventKind::Origin, format!("Life begins: {placed} replicators of {INITIAL_FOUNDERS} kinds stir in the ocean"), None);
    }

    fn random_water_tile(&self, rng: &mut Rng) -> usize {
        for _ in 0..64 {
            let tile = rng.below(FIELD_TILES as u32) as usize;
            if !self.fields.land[tile] {
                return tile;
            }
        }
        self.fields.vents.first().map(|v| *v as usize).unwrap_or(0)
    }

    fn free_cell_in_tile(&self, tile: usize, rng: &mut Rng) -> Option<(u16, u16)> {
        let tx = tile % FIELD_WIDTH;
        let ty = tile / FIELD_WIDTH;
        let start = rng.below(16) as usize;
        for step in 0..16 {
            let k = (start + step * 5) % 16;
            let x = tx * LATTICE_SCALE + k % 4;
            let y = ty * LATTICE_SCALE + k / 4;
            if self.cells[cell_index(x, y)] == 0 {
                return Some((x as u16, y as u16));
            }
        }
        None
    }

    fn take_matter_near(&mut self, tile: usize, amount: u32) -> bool {
        let tx = (tile % FIELD_WIDTH) as i32;
        let ty = (tile / FIELD_WIDTH) as i32;
        for radius in 0..=3i32 {
            for dy in -radius..=radius {
                for dx in -radius..=radius {
                    if dx.abs().max(dy.abs()) != radius {
                        continue;
                    }
                    let ny = ty + dy;
                    if !(0..fields::FIELD_HEIGHT as i32).contains(&ny) {
                        continue;
                    }
                    let nx = (tx + dx).rem_euclid(FIELD_WIDTH as i32) as usize;
                    let index = tile_index(nx, ny as usize);
                    if self.fields.nutrient[index] >= amount {
                        self.fields.nutrient[index] -= amount;
                        return true;
                    }
                    if self.fields.detritus[index] >= amount {
                        self.fields.detritus[index] -= amount;
                        return true;
                    }
                }
            }
        }
        false
    }

    fn spawn(&mut self, genome: Genome, species: u32, tile: usize, rng: &mut Rng) -> bool {
        if self.alive >= self.max_organisms {
            return false;
        }
        let Some((x, y)) = self.free_cell_in_tile(tile, rng) else {
            return false;
        };
        let traits = Traits::of(&genome);
        if !self.take_matter_near(tile, traits.min_mass) {
            return false;
        }
        let organism = self.make_organism(genome, traits, 0, species, 0, x, y, traits.min_mass, traits.max_energy / 3, rng.below(8) as u8);
        self.insert(organism);
        true
    }

    #[allow(clippy::too_many_arguments)]
    fn make_organism(
        &mut self,
        genome: Genome,
        traits: Traits,
        new_mask: u32,
        species: u32,
        generation: u32,
        x: u16,
        y: u16,
        mass: u32,
        energy: i32,
        heading: u8,
    ) -> Organism {
        let id = self.next_id;
        self.next_id = self.next_id.wrapping_add(1).max(1);
        Organism {
            id,
            x,
            y,
            heading,
            alive: true,
            memory: [0; 2],
            genome,
            traits,
            new_mask,
            species,
            parent_species: species,
            generation,
            energy,
            mass,
            age: 0,
            born: self.tick,
            last_division: self.tick,
            colony: 0,
            fired: [0; MAX_RULES],
            first_rule: NO_RULE,
            last_rule: NO_RULE,
            signal_until: 0,
            bite_until: 0,
            mate_until: 0,
            memory_set: false,
            mind: false,
        }
    }

    fn insert(&mut self, organism: Organism) -> usize {
        let index = self.organisms.len();
        self.cells[cell_index(usize::from(organism.x), usize::from(organism.y))] = index as u32 + 1;
        self.species.add_member(organism.species);
        self.max_generation = self.max_generation.max(organism.generation);
        self.organisms.push(organism);
        self.alive += 1;
        index
    }

    pub fn step_n(&mut self, ticks: u32) {
        for _ in 0..ticks {
            self.step();
        }
    }

    pub fn step(&mut self) {
        self.tick += 1;
        self.fields.update(self.tick);
        self.count_tiles_and_colonies();
        let count = self.organisms.len();
        for index in 0..count {
            if self.organisms[index].alive {
                self.live(index);
            }
        }
        self.share_colony_energy();
        if self.tick.is_multiple_of(STORM_EVERY) {
            self.storms();
        }
        self.compact();
        if self.alive < ORIGIN_FLOOR {
            self.origin_event();
        }
        if self.tick.is_multiple_of(CHECK_TICKS) {
            self.check_milestones();
            self.species.reset_windows();
        }
        if self.tick.is_multiple_of(PRUNE_TICKS) {
            self.species.prune();
        }
    }

    fn count_tiles_and_colonies(&mut self) {
        let colonies = self.colonies.len();
        self.colony_start.clear();
        self.colony_start.resize(colonies + 1, 0);
        for organism in self.organisms.iter().filter(|o| o.alive) {
            let tile = tile_of(organism.x, organism.y);
            let crowd = &mut self.fields.crowd[tile];
            *crowd = crowd.saturating_add(1);
            if organism.traits.photosynthetic() {
                let count = &mut self.fields.photo_count[tile];
                *count = count.saturating_add(1);
            }
            if organism.traits.chemotrophic() {
                let count = &mut self.fields.chem_count[tile];
                *count = count.saturating_add(1);
            }
            if organism.colony != 0 {
                self.colony_start[usize::from(organism.colony) + 1] += 1;
            }
        }
        for index in 1..=colonies {
            self.colony_start[index] += self.colony_start[index - 1];
        }
        let total = self.colony_start[colonies] as usize;
        self.colony_members.clear();
        self.colony_members.resize(total, 0);
        if total > 0 {
            self.colony_cursor.clear();
            self.colony_cursor.extend_from_slice(&self.colony_start[..colonies]);
            for (index, organism) in self.organisms.iter().enumerate() {
                if organism.alive && organism.colony != 0 {
                    let slot = &mut self.colony_cursor[usize::from(organism.colony)];
                    self.colony_members[*slot as usize] = index as u32;
                    *slot += 1;
                }
            }
        }
        for colony in self.colonies.iter_mut() {
            colony.mask = 0;
        }
    }

    fn members(&self, colony: u16) -> std::ops::Range<usize> {
        let c = usize::from(colony);
        if c + 1 >= self.colony_start.len() {
            return 0..0;
        }
        self.colony_start[c] as usize..self.colony_start[c + 1] as usize
    }

    fn chance(&self, id: u32, salt: u64) -> u64 {
        hash3(self.seed ^ LIFE_SALT, u64::from(id) | (salt << 32), self.tick)
    }

    fn live(&mut self, index: usize) {
        let (x, y, traits, age, species, colony) = {
            let o = &self.organisms[index];
            (o.x, o.y, o.traits, o.age, o.species, o.colony)
        };
        let tile = tile_of(x, y);
        let land = self.fields.land[tile];
        let mut gain = 0i32;
        if traits.photosynthetic() {
            let light = u32::from(self.fields.light[tile]);
            let power = light * traits.pigment / 255;
            let crowd = u32::from(self.fields.photo_count[tile]).max(PHOTO_FLOOR);
            let power = if land { power * 3 / 2 } else { power };
            gain += (power / crowd / PHOTO_SHARE) as i32;
        }
        if traits.chemotrophic() {
            let chem = u32::from(self.fields.chem[tile]);
            let power = chem * traits.chem / 255;
            let crowd = u32::from(self.fields.chem_count[tile]).max(CHEM_FLOOR);
            gain += (power * 4 / crowd / CHEM_SHARE) as i32;
        }
        let mut cost = traits.upkeep + (age / 300) as i32;
        if colony != 0 {
            let relief = i32::from(self.colonies[usize::from(colony)].size / COLONY_UPKEEP_STEP).min(COLONY_UPKEEP_RELIEF_MAX);
            cost -= relief.min(traits.upkeep / 2);
        }
        if land {
            let drying = DRYING[usize::from(traits.membrane).min(DRYING.len() - 1)];
            let drying = if self.fields.built[tile] >= SHELTER_BUILT { drying / 2 } else { drying };
            cost += if self.fields.shore[tile] { drying / SHORE_DRYING_DIVISOR } else { drying };
        }
        let mut scan = Scan::default();
        let (fired, reads) = self.choose(index, tile, &mut scan);
        cost += reads / READS_PER_UPKEEP;
        let rule = fired.map(|rule_index| Rule::decode(self.organisms[index].genome.rules[rule_index]));
        if rule.is_none_or(|rule| rule.action == Action::Rest) {
            cost -= traits.upkeep / 2;
        }
        {
            let fade = (self.tick + u64::from(self.organisms[index].id)).is_multiple_of(MEMORY_FADE_TICKS);
            let o = &mut self.organisms[index];
            o.energy = (o.energy + gain - cost).min(traits.max_energy);
            o.age += 1;
            if fade {
                o.memory = [o.memory[0].saturating_sub(1), o.memory[1].saturating_sub(1)];
            }
        }
        if let Some(window) = self.species.get_mut(species).map(|s| &mut s.window) {
            window.intake += gain.max(0) as u64;
        }
        if let (Some(rule_index), Some(rule)) = (fired, rule) {
            self.record_firing(index, rule_index, rule);
            self.perform(index, tile, rule);
        }
        let o = &self.organisms[index];
        if o.alive && o.energy <= 0 {
            self.kill(index);
        }
    }

    fn record_firing(&mut self, index: usize, rule_index: usize, rule: Rule) {
        let (colony, species, signal_driven) = {
            let o = &mut self.organisms[index];
            o.fired[rule_index] = o.fired[rule_index].saturating_add(1);
            if o.first_rule == NO_RULE {
                o.first_rule = rule_index as u8;
            }
            o.last_rule = rule_index as u8;
            let signal_driven = [Some(rule.first), rule.second].into_iter().flatten().any(|c| c.sensor.is_signal() && c.above);
            let memory_driven = rule.first.sensor.is_memory() || rule.second.is_some_and(|c| c.sensor.is_memory());
            if memory_driven && o.memory_set && o.first_rule != rule_index as u8 {
                o.mind = true;
            }
            (o.colony, o.species, signal_driven)
        };
        if colony != 0 {
            self.colonies[usize::from(colony)].mask |= 1 << rule_index;
        }
        if let Some(species) = self.species.get_mut(species) {
            species.window.firings += 1;
            if signal_driven {
                species.window.signal_firings += 1;
            }
            if rule.action == Action::Toward && Target::from_arg(rule.arg) == Target::Kin {
                species.window.kin_moves += 1;
            }
        }
    }

    fn choose(&self, index: usize, tile: usize, scan: &mut Scan) -> (Option<usize>, i32) {
        let o = &self.organisms[index];
        let mut reads = 0;
        for (rule_index, bytes) in o.genome.rules().iter().enumerate() {
            let rule = Rule::decode(*bytes);
            reads += 1;
            if !rule.first.holds(self.sense(o, index, tile, rule.first.sensor, scan)) {
                continue;
            }
            if let Some(second) = rule.second {
                reads += 1;
                if !second.holds(self.sense(o, index, tile, second.sensor, scan)) {
                    continue;
                }
            }
            return (Some(rule_index), reads);
        }
        (None, reads)
    }

    fn neighbour_cell(&self, x: u16, y: u16, dir: usize) -> Option<(usize, usize)> {
        let (dx, dy) = DIRS[dir & 7];
        let ny = i32::from(y) + dy;
        if !(0..LATTICE_HEIGHT as i32).contains(&ny) {
            return None;
        }
        Some((wrap_x(i32::from(x) + dx), ny as usize))
    }

    fn occupant(&self, x: usize, y: usize) -> Option<usize> {
        let value = self.cells[cell_index(x, y)];
        (value != 0).then(|| value as usize - 1)
    }

    fn crowding(&self, index: usize) -> u8 {
        let o = &self.organisms[index];
        let mut count = 0u32;
        for dir in 0..8 {
            if let Some((x, y)) = self.neighbour_cell(o.x, o.y, dir) {
                if self.cells[cell_index(x, y)] != 0 {
                    count += 1;
                }
            }
        }
        (count * 32).min(255) as u8
    }

    fn nearest(&self, index: usize, mut accept: impl FnMut(&Organism) -> bool) -> Option<Near> {
        let o = &self.organisms[index];
        let radius = i32::from(o.traits.eye);
        for dist in 1..=radius {
            for dy in -dist..=dist {
                let ny = i32::from(o.y) + dy;
                if !(0..LATTICE_HEIGHT as i32).contains(&ny) {
                    continue;
                }
                let edge = dy.abs() == dist;
                let mut dx = -dist;
                while dx <= dist {
                    let nx = wrap_x(i32::from(o.x) + dx);
                    let value = self.cells[cell_index(nx, ny as usize)];
                    if value != 0 {
                        let other = value as usize - 1;
                        if other != index && self.organisms[other].alive && accept(&self.organisms[other]) {
                            return Some(Near { index: other as u32, dx, dy, dist });
                        }
                    }
                    dx += if edge { 1 } else { 2 * dist };
                }
            }
        }
        None
    }

    fn nearest_any(&self, index: usize, scan: &mut Scan) -> Option<Near> {
        if let Some(cached) = scan.nearest {
            return cached;
        }
        let found = self.nearest(index, |_| true);
        scan.nearest = Some(found);
        found
    }

    #[inline]
    fn sense(&self, o: &Organism, index: usize, tile: usize, sensor: Sensor, scan: &mut Scan) -> u8 {
        match sensor {
            Sensor::Energy => (o.energy.max(0) as u32 * 255 / o.traits.max_energy.max(1) as u32).min(255) as u8,
            Sensor::Age => (o.age / 16).min(255) as u8,
            Sensor::Light => self.fields.light[tile],
            Sensor::Chemistry => self.fields.chem[tile],
            Sensor::Nutrient => (self.fields.nutrient[tile] * 8).min(255) as u8,
            Sensor::Detritus => (self.fields.detritus[tile] * 8).min(255) as u8,
            Sensor::SignalA => self.fields.signal[tile][0],
            Sensor::SignalB => self.fields.signal[tile][1],
            Sensor::MemoryA => o.memory[0],
            Sensor::MemoryB => o.memory[1],
            Sensor::Chance => ((self.chance(o.id, 1) & 1) * 255) as u8,
            Sensor::Mass => (o.mass.min(o.traits.max_mass) * 255 / o.traits.max_mass.max(1)).min(255) as u8,
            Sensor::Season => self.fields.season_light[tile / FIELD_WIDTH],
            _ => self.sense_surroundings(o, index, tile, sensor, scan),
        }
    }

    #[inline(never)]
    fn sense_surroundings(&self, o: &Organism, index: usize, tile: usize, sensor: Sensor, scan: &mut Scan) -> u8 {
        match sensor {
            Sensor::Crowding => {
                if let Some(value) = scan.crowd {
                    return value;
                }
                let value = self.crowding(index);
                scan.crowd = Some(value);
                value
            }
            Sensor::KinNear => match self.nearest_any(index, scan) {
                Some(near) if self.organisms[near.index as usize].species == o.species => 255,
                _ => 0,
            },
            Sensor::OtherSize => match self.nearest_any(index, scan) {
                Some(near) => {
                    let other = &self.organisms[near.index as usize];
                    (128 + (other.mass as i32 - o.mass as i32) * 8).clamp(0, 255) as u8
                }
                None => 128,
            },
            Sensor::OtherDistance => match self.nearest_any(index, scan) {
                Some(near) => (near.dist * 60).min(255) as u8,
                None => 255,
            },
            Sensor::Bonded => {
                if o.colony == 0 {
                    0
                } else {
                    (u32::from(self.colonies[usize::from(o.colony)].size) * 16).min(255) as u8
                }
            }
            Sensor::Land => {
                if self.fields.land[tile] {
                    255
                } else if self.fields.coast[tile] {
                    128
                } else {
                    0
                }
            }
            Sensor::LightAhead => {
                let (dx, dy) = DIRS[usize::from(o.heading) & 7];
                let ty = (tile / FIELD_WIDTH) as i32 + dy;
                if self.neighbour_cell(o.x, o.y, usize::from(o.heading)).is_none() || !(0..fields::FIELD_HEIGHT as i32).contains(&ty) {
                    return 128;
                }
                let tx = (tile % FIELD_WIDTH) as i32 + dx;
                let ahead = tile_index(tx.rem_euclid(FIELD_WIDTH as i32) as usize, ty as usize);
                (128 + i32::from(self.fields.light[ahead]) - i32::from(self.fields.light[tile])).clamp(0, 255) as u8
            }
            _ => self.sense(o, index, tile, sensor, scan),
        }
    }

    fn perform(&mut self, index: usize, tile: usize, rule: Rule) {
        match rule.action {
            Action::Rest => {}
            Action::Forward => {
                let heading = self.organisms[index].heading;
                self.travel(index, usize::from(heading));
            }
            Action::Toward | Action::Away => {
                let target = Target::from_arg(rule.arg);
                let dir = match self.direction_to(index, tile, target) {
                    Some(dir) if rule.action == Action::Toward => dir,
                    Some(dir) => (dir + 4) % 8,
                    None => (self.chance(self.organisms[index].id, 2) % 8) as usize,
                };
                self.organisms[index].heading = dir as u8;
                self.travel(index, dir);
            }
            Action::Turn => {
                let o = &self.organisms[index];
                let heading = if rule.arg & 15 == 8 {
                    (self.chance(o.id, 3) % 8) as u8
                } else {
                    (o.heading + (rule.arg & 7)) % 8
                };
                self.organisms[index].heading = heading;
            }
            Action::Absorb => self.absorb(index, tile),
            Action::EatDetritus => self.eat_detritus(index, tile),
            Action::Bite => self.bite(index, rule.arg),
            Action::Divide => self.divide(index, rule.arg),
            Action::Bond => self.bond(index, rule.arg),
            Action::Release => self.release(index),
            Action::Share => self.share(index, rule.arg),
            Action::Signal => self.signal(index, tile, rule.arg),
            Action::Mate => self.mate(index),
            Action::Deposit => self.deposit(index, tile, rule.arg),
            Action::Remember => {
                let o = &mut self.organisms[index];
                o.memory[usize::from(rule.arg & 1)] = (rule.arg >> 1) * 36;
                o.memory_set = true;
            }
        }
    }

    fn direction_to(&self, index: usize, tile: usize, target: Target) -> Option<usize> {
        let o = &self.organisms[index];
        let field: &dyn Fn(usize) -> u32 = match target {
            Target::Light => &|t| u32::from(self.fields.light[t]),
            Target::Chemistry => &|t| u32::from(self.fields.chem[t]),
            Target::Detritus => &|t| self.fields.detritus[t],
            Target::Nutrient => &|t| self.fields.nutrient[t],
            Target::SignalA => &|t| u32::from(self.fields.signal[t][0]),
            Target::SignalB => &|t| u32::from(self.fields.signal[t][1]),
            Target::Kin | Target::Stranger | Target::Smaller | Target::Larger => {
                let species = o.species;
                let mass = o.mass;
                let near = match target {
                    Target::Kin => self.nearest(index, |other| other.species == species),
                    Target::Stranger => self.nearest(index, |other| other.species != species),
                    Target::Smaller => self.nearest(index, |other| other.mass < mass),
                    _ => self.nearest(index, |other| other.mass > mass),
                };
                return near.map(|near| direction_of(near.dx, near.dy));
            }
        };
        let tx = (tile % FIELD_WIDTH) as i32;
        let ty = (tile / FIELD_WIDTH) as i32;
        let here = field(tile);
        let mut best = None;
        let mut best_value = here;
        let start = usize::from(o.heading);
        for step in 0..8 {
            let dir = (start + step) % 8;
            let (dx, dy) = DIRS[dir];
            let ny = ty + dy;
            if !(0..fields::FIELD_HEIGHT as i32).contains(&ny) {
                continue;
            }
            let neighbour = tile_index((tx + dx).rem_euclid(FIELD_WIDTH as i32) as usize, ny as usize);
            let value = field(neighbour);
            if value > best_value {
                best_value = value;
                best = Some(dir);
            }
        }
        best
    }

    fn travel(&mut self, index: usize, dir: usize) {
        let (id, colony, traits, x, y) = {
            let o = &self.organisms[index];
            (o.id, o.colony, o.traits, o.x, o.y)
        };
        let on_land = self.fields.land[tile_of(x, y)];
        let cost = if on_land { 3 + i32::from(traits.size) } else { 1 + i32::from(traits.size) / 2 };
        self.organisms[index].energy -= cost;
        let roll = self.chance(id, 4);
        if traits.flagellum == 0 && !roll.is_multiple_of(4) {
            return;
        }
        if (roll >> 8) % 6 < u64::from(traits.armour) {
            return;
        }
        if colony != 0 {
            self.move_colony(colony, dir);
            return;
        }
        let Some((nx, ny)) = self.neighbour_cell(x, y, dir) else {
            return;
        };
        let target = cell_index(nx, ny);
        if self.cells[target] != 0 {
            return;
        }
        self.cells[cell_index(usize::from(x), usize::from(y))] = 0;
        self.cells[target] = index as u32 + 1;
        let o = &mut self.organisms[index];
        o.x = nx as u16;
        o.y = ny as u16;
    }

    fn move_colony(&mut self, colony: u16, dir: usize) {
        let c = usize::from(colony);
        if self.colonies[c].moved == self.tick {
            return;
        }
        self.colonies[c].moved = self.tick;
        let range = self.members(colony);
        for slot in range.clone() {
            let member = self.colony_members[slot] as usize;
            let m = &self.organisms[member];
            if !m.alive || m.colony != colony {
                continue;
            }
            let Some((nx, ny)) = self.neighbour_cell(m.x, m.y, dir) else {
                return;
            };
            if let Some(other) = self.occupant(nx, ny) {
                if self.organisms[other].colony != colony || !self.colony_contains(range.clone(), other) {
                    return;
                }
            }
        }
        for slot in range.clone() {
            let member = self.colony_members[slot] as usize;
            let m = &self.organisms[member];
            if m.alive && m.colony == colony {
                self.cells[cell_index(usize::from(m.x), usize::from(m.y))] = 0;
            }
        }
        for slot in range {
            let member = self.colony_members[slot] as usize;
            let (alive, mx, my, owned) = {
                let m = &self.organisms[member];
                (m.alive, m.x, m.y, m.colony == colony)
            };
            if !alive || !owned {
                continue;
            }
            if let Some((nx, ny)) = self.neighbour_cell(mx, my, dir) {
                self.cells[cell_index(nx, ny)] = member as u32 + 1;
                let m = &mut self.organisms[member];
                m.x = nx as u16;
                m.y = ny as u16;
            }
        }
    }

    fn colony_contains(&self, range: std::ops::Range<usize>, organism: usize) -> bool {
        self.colony_members[range].iter().any(|member| *member as usize == organism)
    }

    fn absorb(&mut self, index: usize, tile: usize) {
        let o = &self.organisms[index];
        let room = o.traits.max_mass.saturating_sub(o.mass);
        let affordable = (o.energy.max(0) / SYNTH_COST) as u32;
        let amount = self.fields.nutrient[tile].min(1 + u32::from(o.traits.size) / 2).min(room).min(affordable);
        if amount == 0 {
            return;
        }
        self.fields.nutrient[tile] -= amount;
        let o = &mut self.organisms[index];
        o.mass += amount;
        o.energy -= amount as i32 * SYNTH_COST;
    }

    fn eat_detritus(&mut self, index: usize, tile: usize) {
        let o = &self.organisms[index];
        let room = o.traits.max_mass.saturating_sub(o.mass);
        let amount = self.fields.detritus[tile].min(1 + u32::from(o.traits.mouth)).min(room);
        if amount == 0 {
            return;
        }
        self.fields.detritus[tile] -= amount;
        let species = o.species;
        let o = &mut self.organisms[index];
        o.mass += amount;
        let gain = amount as i32 * DETRITUS_ENERGY;
        o.energy = (o.energy + gain).min(o.traits.max_energy);
        if let Some(window) = self.species.get_mut(species).map(|s| &mut s.window) {
            window.intake += gain as u64;
        }
    }

    fn bite(&mut self, index: usize, arg: u8) {
        let (id, x, y, heading, traits, species, colony, mass) = {
            let o = &self.organisms[index];
            (o.id, o.x, o.y, o.heading, o.traits, o.species, o.colony, o.mass)
        };
        self.organisms[index].energy -= 3;
        if traits.mouth == 0 {
            return;
        }
        let mode = arg & 3;
        let mut victim: Option<usize> = None;
        let mut weakest = i32::MAX;
        for step in 0..8 {
            let dir = (usize::from(heading) + step) % 8;
            let Some((nx, ny)) = self.neighbour_cell(x, y, dir) else {
                continue;
            };
            let Some(other) = self.occupant(nx, ny) else {
                continue;
            };
            let target = &self.organisms[other];
            if !target.alive || (colony != 0 && target.colony == colony) {
                continue;
            }
            let fits = match mode {
                0 => true,
                1 => target.species != species,
                2 => target.mass < mass,
                _ => true,
            };
            if !fits {
                continue;
            }
            if mode == 3 {
                if target.energy < weakest {
                    weakest = target.energy;
                    victim = Some(other);
                }
            } else {
                victim = Some(other);
                break;
            }
        }
        let Some(victim) = victim else {
            return;
        };
        let (v_traits, v_colony, v_x, v_y, v_species) = {
            let v = &self.organisms[victim];
            (v.traits, v.colony, v.x, v.y, v.species)
        };
        let v_tile = tile_of(v_x, v_y);
        let colony_guard = if v_colony == 0 { 0 } else { u32::from(self.colonies[usize::from(v_colony)].size).min(16) };
        let shelter = if self.fields.built[v_tile] >= SHELTER_BUILT { 4 } else { 0 };
        let herd = KIN_GUARD * self.kin_around(victim, index).min(HERD_MAX);
        let self_like = if self.organisms[index].genome.body[TINT].abs_diff(self.organisms[victim].genome.body[TINT]) <= SELF_MARKER_RANGE { SELF_MARKER_GUARD } else { 0 };
        let power = 2 * u32::from(traits.size) + 3 * u32::from(traits.spike) + 2 * u32::from(traits.mouth);
        let defence = 2 * u32::from(v_traits.size) + 3 * u32::from(v_traits.armour) + 2 * u32::from(v_traits.spike) + colony_guard + shelter + herd + self_like;
        if self.chance(id, 5) % u64::from(power + defence).max(1) >= u64::from(power) {
            return;
        }
        let (chunk, energy_taken) = {
            let v = &mut self.organisms[victim];
            let chunk = v.mass.min(1 + 2 * u32::from(traits.mouth) + u32::from(traits.size));
            let energy_taken = if v.mass == 0 { 0 } else { (i64::from(v.energy.max(0)) * i64::from(chunk) / i64::from(v.mass)) as i32 };
            v.mass -= chunk;
            v.energy -= energy_taken;
            (chunk, energy_taken)
        };
        let attacker_tile = tile_of(x, y);
        let gain = {
            let o = &mut self.organisms[index];
            let room = o.traits.max_mass.saturating_sub(o.mass);
            let kept = chunk.min(room);
            let digested = chunk - kept;
            o.mass += kept;
            self.fields.detritus[attacker_tile] += digested;
            let gain = energy_taken + digested as i32 * MEAT_ENERGY;
            o.energy = (o.energy + gain).min(o.traits.max_energy);
            o.bite_until = self.tick + 24;
            gain + kept as i32 * SYNTH_COST
        };
        self.bites += 1;
        if v_species != species {
            self.stranger_bites += 1;
        }
        if let Some(window) = self.species.get_mut(species).map(|s| &mut s.window) {
            window.intake += gain.max(0) as u64;
            if v_species != species {
                window.bite_intake += gain.max(0) as u64;
                window.bites += 1;
            }
        }
        let v = &self.organisms[victim];
        if v.mass < v_traits.min_mass / 2 || v.energy <= 0 {
            self.kill(victim);
        }
    }

    fn kin_around(&self, index: usize, except: usize) -> u32 {
        let o = &self.organisms[index];
        let mut count = 0;
        for dir in 0..8 {
            if let Some((nx, ny)) = self.neighbour_cell(o.x, o.y, dir)
                && let Some(other) = self.occupant(nx, ny)
                && other != except
                && self.organisms[other].species == o.species
            {
                count += 1;
            }
        }
        count
    }

    fn free_neighbour(&self, x: u16, y: u16, salt: u64) -> Option<(usize, usize)> {
        let start = (salt % 8) as usize;
        for step in 0..8 {
            if let Some((nx, ny)) = self.neighbour_cell(x, y, (start + step * 3) % 8) {
                if self.cells[cell_index(nx, ny)] == 0 {
                    return Some((nx, ny));
                }
            }
        }
        None
    }

    fn classify(&mut self, parent_species: u32, child: &Genome) -> u32 {
        let Some(species) = self.species.get(parent_species) else {
            return self.species.create(0, self.tick, *child);
        };
        let sig = child.signature();
        if child.distance(&sig, &species.type_genome, &species.sig) > SPECIES_THRESHOLD {
            self.species.create(parent_species, self.tick, *child)
        } else {
            parent_species
        }
    }

    fn note_generation(&mut self, index: usize) {
        let o = &mut self.organisms[index];
        let span = (self.tick - o.last_division.max(o.born)).min(5000) as u32;
        o.last_division = self.tick;
        self.generation_x16 = self.generation_x16 - self.generation_x16 / 64 + span * 16 / 64;
    }

    fn divide(&mut self, index: usize, arg: u8) {
        let parent = self.organisms[index];
        if parent.mass < parent.traits.divide_mass || parent.energy < parent.traits.copy_cost + 8 || self.alive >= self.max_organisms {
            self.organisms[index].energy -= 1;
            return;
        }
        let salt = self.chance(parent.id, 6);
        let Some((cx, cy)) = self.free_neighbour(parent.x, parent.y, salt) else {
            self.organisms[index].energy -= 1;
            return;
        };
        let mut rng = Rng::new(salt);
        let (genome, new_mask) = genome::mutate(&parent.genome, &mut rng, self.mutation_permille);
        let traits = Traits::of(&genome);
        let species = self.classify(parent.species, &genome);
        let mut child_mass = parent.mass / 2;
        let available = parent.energy - parent.traits.copy_cost;
        let child_energy = available * (i32::from(arg & 7) + 1) / 9;
        {
            let p = &mut self.organisms[index];
            p.mass -= child_mass;
            p.energy = available - child_energy;
        }
        if child_mass > traits.max_mass {
            let excess = child_mass - traits.max_mass;
            self.fields.detritus[tile_of(cx as u16, cy as u16)] += excess;
            child_mass = traits.max_mass;
        }
        let mut child = self.make_organism(
            genome,
            traits,
            new_mask,
            species,
            parent.generation + 1,
            cx as u16,
            cy as u16,
            child_mass,
            child_energy.min(traits.max_energy),
            (salt >> 8) as u8 % 8,
        );
        child.parent_species = parent.species;
        let child_index = self.insert(child);
        self.births += 1;
        self.note_generation(index);
        if let Some(window) = self.species.get_mut(species).map(|s| &mut s.window) {
            window.births += 1;
        }
        if arg & 8 != 0 && parent.traits.adhesion > 0 && traits.adhesion > 0 {
            self.join(index, child_index);
        }
    }

    fn allocate_colony(&mut self) -> u16 {
        let id = match self.free_colonies.pop() {
            Some(id) => id,
            None => {
                if self.colonies.len() >= u16::MAX as usize {
                    return 0;
                }
                self.colonies.push(Colony::default());
                (self.colonies.len() - 1) as u16
            }
        };
        self.colonies[usize::from(id)] = Colony { used: true, born: self.tick, size: 0, moved: 0, mask: 0, split_ticks: 0 };
        id
    }

    fn join(&mut self, a: usize, b: usize) -> bool {
        let ca = self.organisms[a].colony;
        let cb = self.organisms[b].colony;
        match (ca, cb) {
            (0, 0) => {
                let id = self.allocate_colony();
                if id == 0 {
                    return false;
                }
                self.organisms[a].colony = id;
                self.organisms[b].colony = id;
                self.colonies[usize::from(id)].size = 2;
                true
            }
            (c, 0) | (0, c) => {
                if self.colonies[usize::from(c)].size >= MAX_COLONY {
                    return false;
                }
                self.colonies[usize::from(c)].size += 1;
                self.organisms[a].colony = c;
                self.organisms[b].colony = c;
                true
            }
            _ => false,
        }
    }

    fn bond(&mut self, index: usize, arg: u8) {
        let (x, y, heading, adhesion, species) = {
            let o = &self.organisms[index];
            (o.x, o.y, o.heading, o.traits.adhesion, o.species)
        };
        self.organisms[index].energy -= 2;
        if adhesion == 0 {
            return;
        }
        for step in 0..8 {
            let Some((nx, ny)) = self.neighbour_cell(x, y, (usize::from(heading) + step) % 8) else {
                continue;
            };
            let Some(other) = self.occupant(nx, ny) else {
                continue;
            };
            let target = &self.organisms[other];
            if !target.alive || target.traits.adhesion == 0 || (arg & 1 != 0 && target.species != species) {
                continue;
            }
            if self.join(index, other) {
                return;
            }
        }
    }

    fn release(&mut self, index: usize) {
        let colony = self.organisms[index].colony;
        if colony == 0 {
            return;
        }
        self.organisms[index].colony = 0;
        let c = &mut self.colonies[usize::from(colony)];
        c.size = c.size.saturating_sub(1);
    }

    fn share(&mut self, index: usize, arg: u8) {
        let (x, y, colony, species, energy) = {
            let o = &self.organisms[index];
            (o.x, o.y, o.colony, o.species, o.energy)
        };
        if energy <= 0 {
            return;
        }
        let mut best: Option<usize> = None;
        let mut lowest = i32::MAX;
        for dir in 0..8 {
            let Some((nx, ny)) = self.neighbour_cell(x, y, dir) else {
                continue;
            };
            let Some(other) = self.occupant(nx, ny) else {
                continue;
            };
            let target = &self.organisms[other];
            let eligible = if arg & 8 != 0 { target.species == species } else { colony != 0 && target.colony == colony };
            if target.alive && eligible && target.energy < lowest {
                lowest = target.energy;
                best = Some(other);
            }
        }
        let Some(target) = best else {
            return;
        };
        let amount = energy * (i32::from(arg & 7) + 1) / 16;
        self.organisms[index].energy -= amount;
        let t = &mut self.organisms[target];
        t.energy = (t.energy + amount).min(t.traits.max_energy);
    }

    fn signal(&mut self, index: usize, tile: usize, arg: u8) {
        let channel = usize::from(arg & 1);
        let strength = 64 + (arg >> 1) * 24;
        let slot = &mut self.fields.signal_next[tile][channel];
        *slot = (*slot).max(strength);
        let tx = (tile % FIELD_WIDTH) as i32;
        let ty = (tile / FIELD_WIDTH) as i32;
        for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            let ny = ty + dy;
            if !(0..fields::FIELD_HEIGHT as i32).contains(&ny) {
                continue;
            }
            let near = tile_index((tx + dx).rem_euclid(FIELD_WIDTH as i32) as usize, ny as usize);
            let slot = &mut self.fields.signal_next[near][channel];
            *slot = (*slot).max(strength / 2);
        }
        let species = {
            let o = &mut self.organisms[index];
            o.energy -= 2;
            o.signal_until = self.tick + 8;
            o.species
        };
        if let Some(window) = self.species.get_mut(species).map(|s| &mut s.window) {
            window.emits += 1;
        }
    }

    fn mate(&mut self, index: usize) {
        let me = self.organisms[index];
        self.organisms[index].energy -= 2;
        if self.alive >= self.max_organisms || me.energy < me.traits.copy_cost + 8 {
            return;
        }
        let mut partner: Option<usize> = None;
        for step in 0..8 {
            let Some((nx, ny)) = self.neighbour_cell(me.x, me.y, (usize::from(me.heading) + step) % 8) else {
                continue;
            };
            let Some(other) = self.occupant(nx, ny) else {
                continue;
            };
            let target = &self.organisms[other];
            if target.alive && target.species == me.species && target.genome.has_action(Action::Mate) {
                partner = Some(other);
                break;
            }
        }
        let Some(partner) = partner else {
            return;
        };
        let salt = self.chance(me.id, 7);
        let Some((cx, cy)) = self.free_neighbour(me.x, me.y, salt) else {
            return;
        };
        let other = self.organisms[partner];
        let partner_cost = other.traits.copy_cost / 2;
        if other.energy < partner_cost + 8 {
            return;
        }
        let mut rng = Rng::new(salt);
        let mixed = genome::crossover(&me.genome, &other.genome, &mut rng);
        let (genome, new_mask) = genome::mutate(&mixed, &mut rng, self.mutation_permille / 2);
        let traits = Traits::of(&genome);
        let need = traits.min_mass;
        let from_me = need / 2;
        let from_other = need - from_me;
        if me.mass < me.traits.min_mass + from_me || other.mass < other.traits.min_mass + from_other {
            return;
        }
        let species = self.classify(me.species, &genome);
        let my_available = me.energy - me.traits.copy_cost / 2;
        let partner_available = other.energy - partner_cost;
        let my_gift = my_available / 4;
        let partner_gift = partner_available / 4;
        let child_energy = my_gift + partner_gift;
        {
            let m = &mut self.organisms[index];
            m.mass -= from_me;
            m.energy = my_available - my_gift;
            m.mate_until = self.tick + 24;
        }
        {
            let p = &mut self.organisms[partner];
            p.mass -= from_other;
            p.energy = partner_available - partner_gift;
            p.mate_until = self.tick + 24;
        }
        let mut child = self.make_organism(
            genome,
            traits,
            new_mask,
            species,
            me.generation.max(other.generation) + 1,
            cx as u16,
            cy as u16,
            need,
            child_energy.min(traits.max_energy),
            (salt >> 8) as u8 % 8,
        );
        child.parent_species = me.species;
        self.insert(child);
        self.births += 1;
        self.mating_births += 1;
        self.note_generation(index);
        if let Some(window) = self.species.get_mut(species).map(|s| &mut s.window) {
            window.births += 1;
            window.mating_births += 1;
        }
    }

    fn deposit(&mut self, index: usize, tile: usize, arg: u8) {
        let (mass, min_mass, max_mass, species) = {
            let o = &self.organisms[index];
            (o.mass, o.traits.min_mass, o.traits.max_mass, o.species)
        };
        let amount = u32::from(arg >> 1) + 1;
        self.organisms[index].energy -= 2;
        if arg & 1 == 0 {
            let spare = mass.saturating_sub(min_mass).min(amount);
            let placed = self.fields.deposit_built(tile, spare, species, self.tick);
            self.organisms[index].mass -= placed;
        } else {
            let room = max_mass.saturating_sub(mass).min(amount);
            let taken = self.fields.take_built(tile, room);
            self.organisms[index].mass += taken;
        }
    }

    fn kill(&mut self, index: usize) {
        let (x, y, mass, species, colony) = {
            let o = &mut self.organisms[index];
            if !o.alive {
                return;
            }
            o.alive = false;
            (o.x, o.y, o.mass, o.species, o.colony)
        };
        self.organisms[index].mass = 0;
        self.fields.detritus[tile_of(x, y)] += mass;
        self.cells[cell_index(usize::from(x), usize::from(y))] = 0;
        self.species.remove_member(species, self.tick);
        if colony != 0 {
            let c = &mut self.colonies[usize::from(colony)];
            c.size = c.size.saturating_sub(1);
        }
        self.alive -= 1;
    }

    fn share_colony_energy(&mut self) {
        for colony in 1..self.colonies.len() {
            if !self.colonies[colony].used {
                continue;
            }
            let range = self.members(colony as u16);
            if range.len() < 2 {
                continue;
            }
            let mut total: i64 = 0;
            let mut count: i64 = 0;
            for slot in range.clone() {
                let o = &self.organisms[self.colony_members[slot] as usize];
                if o.alive && usize::from(o.colony) == colony {
                    total += i64::from(o.energy);
                    count += 1;
                }
            }
            if count < 2 {
                continue;
            }
            let mean = (total / count) as i32;
            let mut fired = 0u32;
            for slot in range {
                let member = self.colony_members[slot] as usize;
                let o = &mut self.organisms[member];
                if o.alive && usize::from(o.colony) == colony {
                    o.energy += (mean - o.energy) / 4;
                    fired += 1;
                }
            }
            let c = &mut self.colonies[colony];
            if fired >= 4 && c.mask.count_ones() >= 2 {
                c.split_ticks += 1;
            }
        }
    }

    fn compact(&mut self) {
        let dead = self.organisms.len() - self.alive;
        if dead > 0 && (dead > self.alive / 8 + 64 || self.alive < ORIGIN_FLOOR) {
            self.organisms.retain(|o| o.alive);
            for (index, organism) in self.organisms.iter().enumerate() {
                self.cells[cell_index(usize::from(organism.x), usize::from(organism.y))] = index as u32 + 1;
            }
        }
        for colony in self.colonies.iter_mut() {
            colony.size = 0;
        }
        for organism in self.organisms.iter().filter(|o| o.alive) {
            if organism.colony != 0 {
                self.colonies[usize::from(organism.colony)].size += 1;
            }
        }
        for organism in self.organisms.iter_mut() {
            if organism.colony != 0 && self.colonies[usize::from(organism.colony)].size < 2 {
                organism.colony = 0;
            }
        }
        for id in 1..self.colonies.len() {
            let colony = &mut self.colonies[id];
            if colony.used && colony.size < 2 {
                *colony = Colony::default();
                self.free_colonies.push(id as u16);
            }
        }
    }

    fn storms(&mut self) {
        let epoch = self.tick / STORM_EVERY;
        let salt = self.seed ^ STORM_SALT;
        let count = hash3(salt, epoch, 0) % (STORM_MAX + 1);
        for storm in 0..count {
            let roll = hash3(salt, epoch, storm + 1);
            let centre = (roll % FIELD_TILES as u64) as usize;
            let radius = STORM_RADIUS_MIN + ((roll >> 24) % STORM_RADIUS_SPAN) as i32;
            let cx = (centre % FIELD_WIDTH) as i32;
            let cy = (centre / FIELD_WIDTH) as i32;
            for dy in -radius..=radius {
                let ny = cy + dy;
                if !(0..fields::FIELD_HEIGHT as i32).contains(&ny) {
                    continue;
                }
                for dx in -radius..=radius {
                    if dx * dx + dy * dy > radius * radius {
                        continue;
                    }
                    let tile = tile_index((cx + dx).rem_euclid(FIELD_WIDTH as i32) as usize, ny as usize);
                    let stirred = self.fields.detritus[tile];
                    self.fields.detritus[tile] = 0;
                    self.fields.nutrient[tile] += stirred;
                }
            }
            for index in 0..self.organisms.len() {
                let o = &self.organisms[index];
                if !o.alive {
                    continue;
                }
                let tile = tile_of(o.x, o.y);
                let raw = ((tile % FIELD_WIDTH) as i32 - cx).rem_euclid(FIELD_WIDTH as i32);
                let dx = raw.min(FIELD_WIDTH as i32 - raw);
                let dy = (tile / FIELD_WIDTH) as i32 - cy;
                if dx * dx + dy * dy > radius * radius {
                    continue;
                }
                let sheltered = self.fields.built[tile] >= SHELTER_BUILT;
                let hold = u64::from(o.traits.armour) * 10 + u64::from(o.traits.size) * 5 + if o.colony != 0 { 15 } else { 0 } + if sheltered { 30 } else { 0 };
                let threshold = STORM_KILL_PERCENT.saturating_sub(hold);
                if hash3(salt ^ u64::from(o.id), epoch, storm) % 100 < threshold {
                    self.kill(index);
                }
            }
        }
    }

    fn origin_event(&mut self) {
        if self.fields.vents.is_empty() {
            return;
        }
        let mut rng = Rng::new(hash3(self.seed, SPAWN_SALT, self.tick));
        let genome = genome::random_replicator(&mut rng);
        let mut placed = 0;
        let mut species = 0;
        for attempt in 0..6u32 {
            let vent = self.fields.vents[rng.below(self.fields.vents.len() as u32) as usize] as usize;
            let active = self.fields.vent_of[vent] != fields::NO_VENT && self.fields.vent_active[usize::from(self.fields.vent_of[vent])];
            if !active && attempt < 5 {
                continue;
            }
            if species == 0 {
                species = self.species.create(0, self.tick, genome);
            }
            for _ in 0..4 {
                if self.spawn(genome, species, vent, &mut rng) {
                    placed += 1;
                }
            }
            break;
        }
        if species != 0 {
            self.species.retire_if_empty(species, self.tick);
        }
        if placed > 0 {
            self.origin_events += 1;
            let name = self.species.name_of(species);
            self.log(OriginEventKind::Origin, format!("Origin event: {placed} new replicators ({name}) formed at a vent"), Some(species));
        }
    }
}

fn direction_of(dx: i32, dy: i32) -> usize {
    let sx = dx.signum();
    let sy = dy.signum();
    DIRS.iter().position(|d| *d == (sx, sy)).unwrap_or(0)
}
