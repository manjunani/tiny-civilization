use serde::Serialize;

use super::fields::FIELD_TILES;
use super::genome::{ADHESION, ARMOUR, BODY_LEN, CHEM, EYE, FLAGELLUM, MEMBRANE, MOUTH, PIGMENT, Rule, SIGNAL_COLOUR, SIZE, SPIKE, TINT};
use super::milestones::Milestone;
use super::species::epithet;
use super::{LATTICE_WIDTH, OriginWorld, tile_of};

pub const FRAME_MAGIC: &[u8; 4] = b"TCOF";
pub const FRAME_VERSION: u16 = 1;
pub const FRAME_HEADER_BYTES: usize = 22;
pub const FRAME_RECORD_BYTES: usize = 12;

pub const FLAG_PHOTOSYNTHESISER: u8 = 1;
pub const FLAG_PREDATOR: u8 = 2;
pub const FLAG_LAND: u8 = 4;
pub const FLAG_BONDED: u8 = 8;
pub const FLAG_SIGNALLING: u8 = 16;
pub const FLAG_MATING: u8 = 32;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum OriginEventKind {
    Origin,
    Milestone,
    Spread,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OriginEvent {
    pub id: u64,
    pub tick: u64,
    pub kind: OriginEventKind,
    pub text: String,
    pub species: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OriginStats {
    pub organisms: u32,
    pub species_alive: u32,
    pub species_total: u32,
    pub colonies: u32,
    pub biomass: u64,
    pub detritus: u64,
    pub max_generation: u32,
    pub built: u64,
    pub generation_ticks: u32,
    pub origin_events: u64,
    pub nutrient: u64,
    pub births: u64,
    pub mating_births: u64,
    pub bites: u64,
    pub stranger_bites: u64,
}

#[derive(Serialize)]
struct FrameTail<'a> {
    stats: OriginStats,
    events: &'a [OriginEvent],
    milestones: &'a [Milestone],
    fields_dirty: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OriginBody {
    pub size: u8,
    pub pigment: u8,
    pub chemistry_uptake: u8,
    pub mouth: u8,
    pub flagellum: u8,
    pub adhesion: u8,
    pub armour: u8,
    pub spike: u8,
    pub eye_range: u8,
    pub membrane: u8,
    pub signal_colour: u8,
    pub tint: u8,
}

impl OriginBody {
    fn from(body: &[u8; BODY_LEN]) -> OriginBody {
        OriginBody {
            size: body[SIZE],
            pigment: body[PIGMENT],
            chemistry_uptake: body[CHEM],
            mouth: body[MOUTH],
            flagellum: body[FLAGELLUM],
            adhesion: body[ADHESION],
            armour: body[ARMOUR],
            spike: body[SPIKE],
            eye_range: body[EYE],
            membrane: body[MEMBRANE],
            signal_colour: body[SIGNAL_COLOUR],
            tint: body[TINT],
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct InspectRule {
    pub text: String,
    pub fired_count: u32,
    pub new_in_this_generation: bool,
    pub code: [u8; 4],
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ColonyMember {
    pub id: u32,
    pub x: u16,
    pub y: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OriginInspect {
    pub id: u32,
    pub x: u16,
    pub y: u16,
    pub species: u32,
    pub species_name: String,
    pub parent_species: u32,
    pub parent_species_name: String,
    pub generation: u32,
    pub energy: i32,
    pub max_energy: i32,
    pub mass: u32,
    pub age: u32,
    pub on_land: bool,
    pub memory: [u8; 2],
    pub body: OriginBody,
    pub rules: Vec<InspectRule>,
    pub colony: u16,
    pub colony_members: Vec<ColonyMember>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TypeGenome {
    pub body: Vec<u8>,
    pub rules: Vec<[u8; 4]>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SpeciesNode {
    pub id: u32,
    pub parent: u32,
    pub born: u64,
    pub extinct: Option<u64>,
    pub peak: u32,
    pub population: u32,
    pub name: String,
    pub epithet: String,
    pub hue: u8,
    pub rules: Vec<String>,
    pub type_genome: TypeGenome,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LivingSpecies {
    pub id: u32,
    pub population: u32,
    pub hue: u8,
    pub body: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TreeView {
    pub tick: u64,
    pub nodes: Vec<SpeciesNode>,
    pub living: Vec<LivingSpecies>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FieldKind {
    Light,
    Chemistry,
    Detritus,
    Nutrient,
    Built,
}

impl FieldKind {
    pub fn parse(name: &str) -> Option<FieldKind> {
        match name.trim().trim_matches('"').to_ascii_lowercase().as_str() {
            "light" => Some(FieldKind::Light),
            "chemistry" | "chem" => Some(FieldKind::Chemistry),
            "detritus" => Some(FieldKind::Detritus),
            "nutrient" | "nutrients" => Some(FieldKind::Nutrient),
            "built" | "structures" => Some(FieldKind::Built),
            _ => None,
        }
    }

    pub fn from_code(code: u32) -> Option<FieldKind> {
        match code {
            0 => Some(FieldKind::Light),
            1 => Some(FieldKind::Chemistry),
            2 => Some(FieldKind::Detritus),
            3 => Some(FieldKind::Nutrient),
            4 => Some(FieldKind::Built),
            _ => None,
        }
    }
}

pub fn body_hue(body: &[u8; BODY_LEN]) -> u8 {
    let pigment = i32::from(body[PIGMENT]);
    let chem = i32::from(body[CHEM]);
    let hunter = (i32::from(body[MOUTH]) + i32::from(body[SPIKE])) / 2;
    let base = if hunter >= 96 && hunter >= pigment && hunter >= chem {
        230
    } else if pigment >= chem {
        85
    } else {
        21
    };
    (base + (i32::from(body[TINT]) - 128) / 4).rem_euclid(256) as u8
}

impl OriginWorld {
    pub fn stats(&self) -> OriginStats {
        OriginStats {
            organisms: self.alive as u32,
            species_alive: self.species.alive,
            species_total: self.species.created,
            colonies: self.colonies.iter().filter(|c| c.used).count() as u32,
            biomass: self.biomass(),
            detritus: self.fields.detritus.iter().map(|v| u64::from(*v)).sum(),
            max_generation: self.max_generation,
            built: self.fields.built.iter().map(|v| u64::from(*v)).sum(),
            generation_ticks: self.generation_ticks(),
            origin_events: self.origin_events,
            nutrient: self.fields.nutrient.iter().map(|v| u64::from(*v)).sum(),
            births: self.births,
            mating_births: self.mating_births,
            bites: self.bites,
            stranger_bites: self.stranger_bites,
        }
    }

    pub fn events(&self) -> &[OriginEvent] {
        &self.events
    }

    pub fn frame_bytes(&mut self) -> Vec<u8> {
        let count = self.alive;
        let mut out = Vec::with_capacity(FRAME_HEADER_BYTES + count * FRAME_RECORD_BYTES + 4096);
        out.extend_from_slice(FRAME_MAGIC);
        out.extend_from_slice(&FRAME_VERSION.to_le_bytes());
        out.extend_from_slice(&self.tick.to_le_bytes());
        out.extend_from_slice(&(count as u32).to_le_bytes());
        out.extend_from_slice(&self.species.alive.to_le_bytes());
        for o in self.organisms.iter().filter(|o| o.alive) {
            let mut flags = 0u8;
            if o.traits.photosynthetic() {
                flags |= FLAG_PHOTOSYNTHESISER;
            }
            if o.bite_until > self.tick {
                flags |= FLAG_PREDATOR;
            }
            if self.fields.land[tile_of(o.x, o.y)] {
                flags |= FLAG_LAND;
            }
            if o.colony != 0 {
                flags |= FLAG_BONDED;
            }
            if o.signal_until > self.tick {
                flags |= FLAG_SIGNALLING;
            }
            if o.mate_until > self.tick {
                flags |= FLAG_MATING;
            }
            let bucket = (i64::from(o.energy.max(0)) * 255 / i64::from(o.traits.max_energy.max(1))).min(255) as u8;
            out.extend_from_slice(&o.x.to_le_bytes());
            out.extend_from_slice(&o.y.to_le_bytes());
            out.extend_from_slice(&(o.species.min(u32::from(u16::MAX)) as u16).to_le_bytes());
            out.extend_from_slice(&o.colony.to_le_bytes());
            out.push(o.genome.body[SIZE]);
            out.push(body_hue(&o.genome.body));
            out.push(flags);
            out.push(bucket);
        }
        let first_new = self.events.iter().position(|event| event.id > self.last_frame_event).unwrap_or(self.events.len());
        let tail = FrameTail {
            stats: self.stats(),
            events: &self.events[first_new..],
            milestones: &self.milestones,
            fields_dirty: self.last_frame_tick != self.tick,
        };
        let json = serde_json::to_vec(&tail).unwrap_or_else(|_| b"{}".to_vec());
        out.extend_from_slice(&(json.len() as u32).to_le_bytes());
        out.extend_from_slice(&json);
        self.last_frame_event = self.events.last().map(|event| event.id).unwrap_or(self.last_frame_event);
        self.last_frame_tick = self.tick;
        out
    }

    pub fn inspect(&self, x: u32, y: u32) -> Option<OriginInspect> {
        let width = LATTICE_WIDTH as i64;
        let mut best: Option<(i64, usize)> = None;
        for (index, o) in self.organisms.iter().enumerate() {
            if !o.alive {
                continue;
            }
            let raw = (i64::from(o.x) - i64::from(x)).rem_euclid(width);
            let dx = raw.min(width - raw);
            let dy = i64::from(o.y) - i64::from(y);
            let distance = dx * dx + dy * dy;
            if best.is_none_or(|(d, _)| distance < d) {
                best = Some((distance, index));
            }
        }
        let (_, index) = best?;
        let o = &self.organisms[index];
        let rules = o
            .genome
            .rules()
            .iter()
            .enumerate()
            .map(|(at, code)| InspectRule {
                text: Rule::decode(*code).text(),
                fired_count: u32::from(o.fired[at]),
                new_in_this_generation: o.new_mask >> at & 1 == 1,
                code: *code,
            })
            .collect();
        let colony_members = if o.colony == 0 {
            Vec::new()
        } else {
            self.organisms.iter().filter(|m| m.alive && m.colony == o.colony).map(|m| ColonyMember { id: m.id, x: m.x, y: m.y }).collect()
        };
        Some(OriginInspect {
            id: o.id,
            x: o.x,
            y: o.y,
            species: o.species,
            species_name: self.species.name_of(o.species),
            parent_species: o.parent_species,
            parent_species_name: self.species.name_of(o.parent_species),
            generation: o.generation,
            energy: o.energy,
            max_energy: o.traits.max_energy,
            mass: o.mass,
            age: o.age,
            on_land: self.fields.land[tile_of(o.x, o.y)],
            memory: o.memory,
            body: OriginBody::from(&o.genome.body),
            rules,
            colony: o.colony,
            colony_members,
        })
    }

    pub fn inspect_species(&self, species: u32) -> Option<OriginInspect> {
        let o = self.organisms.iter().filter(|o| o.alive && o.species == species).max_by_key(|o| (o.age, std::cmp::Reverse(o.id)))?;
        self.inspect(u32::from(o.x), u32::from(o.y))
    }

    pub fn tree(&self) -> TreeView {
        let nodes = self
            .species
            .nodes
            .iter()
            .map(|node| SpeciesNode {
                id: node.id,
                parent: node.parent,
                born: node.born,
                extinct: node.extinct,
                peak: node.peak,
                population: node.population,
                name: node.name.clone(),
                epithet: epithet(&node.type_genome.body).to_string(),
                hue: body_hue(&node.type_genome.body),
                rules: node.type_genome.rules().iter().map(|code| Rule::decode(*code).text()).collect(),
                type_genome: TypeGenome { body: node.type_genome.body.to_vec(), rules: node.type_genome.rules().to_vec() },
            })
            .collect();
        let living = self
            .species
            .living()
            .map(|node| LivingSpecies {
                id: node.id,
                population: node.population,
                hue: body_hue(&node.type_genome.body),
                body: node.type_genome.body.to_vec(),
            })
            .collect();
        TreeView { tick: self.tick, nodes, living }
    }

    pub fn field(&self, kind: FieldKind) -> Vec<u8> {
        let mut out = Vec::with_capacity(FIELD_TILES);
        for index in 0..FIELD_TILES {
            out.push(match kind {
                FieldKind::Light => self.fields.light[index],
                FieldKind::Chemistry => self.fields.chem[index],
                FieldKind::Detritus => (self.fields.detritus[index] * 8).min(255) as u8,
                FieldKind::Nutrient => (self.fields.nutrient[index] * 4).min(255) as u8,
                FieldKind::Built => (self.fields.built[index] * 4).min(255) as u8,
            });
        }
        out
    }
}
