use super::genome::{ADHESION, ARMOUR, CHEM, EYE, FLAGELLUM, Genome, MEMBRANE, MOUTH, PIGMENT, SIG_LEN, SIZE, SPIKE};
use crate::rng::hash3;

pub const PRUNE_PEAK: u32 = 20;
pub const TREE_CAP: usize = 4096;
const NO_SLOT: u32 = u32::MAX;
const NAME_SALT: u64 = 0x5BEC_1E5;

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Window {
    pub intake: u64,
    pub bite_intake: u64,
    pub bites: u32,
    pub births: u32,
    pub mating_births: u32,
    pub firings: u32,
    pub signal_firings: u32,
    pub kin_moves: u32,
    pub emits: u32,
}

#[derive(Clone, Debug)]
pub(crate) struct Species {
    pub id: u32,
    pub parent: u32,
    pub born: u64,
    pub extinct: Option<u64>,
    pub population: u32,
    pub peak: u32,
    pub type_genome: Genome,
    pub sig: [u32; SIG_LEN],
    pub name: String,
    pub announced: bool,
    pub window: Window,
    pub land_streak: u32,
    pub predation_streak: u32,
    pub sex_streak: u32,
    pub signal_streak: u32,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct SpeciesBook {
    pub nodes: Vec<Species>,
    slot_of: Vec<u32>,
    pub created: u32,
    pub alive: u32,
}

const ONSETS: [&str; 20] = ["b", "c", "d", "f", "g", "k", "l", "m", "n", "p", "r", "s", "t", "v", "z", "th", "ph", "ch", "qu", "x"];
const VOWELS: [&str; 7] = ["a", "e", "i", "o", "u", "ae", "y"];
const ENDINGS: [&str; 8] = ["a", "um", "us", "ia", "ella", "on", "ix", "ina"];

fn genus(id: u32) -> String {
    let h = hash3(NAME_SALT, u64::from(id), 7);
    let syllables = 1 + (h & 1) as usize;
    let mut name = String::new();
    for index in 0..syllables {
        let bits = h >> (8 + index * 10);
        name.push_str(ONSETS[(bits % 20) as usize]);
        name.push_str(VOWELS[((bits >> 5) % 7) as usize]);
    }
    name.push_str(ONSETS[((h >> 40) % 20) as usize]);
    name.push_str(ENDINGS[((h >> 48) % 8) as usize]);
    let mut chars = name.chars();
    match chars.next() {
        Some(head) => head.to_uppercase().collect::<String>() + chars.as_str(),
        None => "Protista".to_string(),
    }
}

pub fn epithet(body: &[u8]) -> &'static str {
    let traits = [
        (u32::from(body[PIGMENT]), "photica"),
        (u32::from(body[CHEM]), "chemica"),
        ((u32::from(body[MOUTH]) + u32::from(body[SPIKE])) / 2 + 20, "mordax"),
        (u32::from(body[FLAGELLUM]), "natans"),
        (u32::from(body[ADHESION]) + 10, "socialis"),
        (u32::from(body[ARMOUR]) + 10, "armata"),
        (u32::from(body[EYE]), "oculata"),
        (u32::from(body[MEMBRANE]) + 10, "terrestris"),
    ];
    if body[SIZE] >= 200 {
        return "magna";
    }
    traits.iter().max_by_key(|(score, _)| *score).map(|(_, word)| *word).unwrap_or("vulgaris")
}

impl SpeciesBook {
    pub fn create(&mut self, parent: u32, born: u64, genome: Genome) -> u32 {
        self.created += 1;
        let id = self.created;
        let name = format!("{} {}", genus(id), epithet(&genome.body));
        let sig = genome.signature();
        self.nodes.push(Species {
            id,
            parent,
            born,
            extinct: None,
            population: 0,
            peak: 0,
            type_genome: genome,
            sig,
            name,
            announced: false,
            window: Window::default(),
            land_streak: 0,
            predation_streak: 0,
            sex_streak: 0,
            signal_streak: 0,
        });
        self.slot_of.push((self.nodes.len() - 1) as u32);
        self.alive += 1;
        id
    }

    fn slot(&self, id: u32) -> Option<usize> {
        let slot = *self.slot_of.get(id.checked_sub(1)? as usize)?;
        (slot != NO_SLOT).then_some(slot as usize)
    }

    pub fn get(&self, id: u32) -> Option<&Species> {
        self.slot(id).map(|slot| &self.nodes[slot])
    }

    pub fn get_mut(&mut self, id: u32) -> Option<&mut Species> {
        self.slot(id).map(|slot| &mut self.nodes[slot])
    }

    pub fn add_member(&mut self, id: u32) {
        let mut revived = false;
        if let Some(species) = self.get_mut(id) {
            species.population += 1;
            species.peak = species.peak.max(species.population);
            if species.extinct.take().is_some() {
                revived = true;
            }
        }
        if revived {
            self.alive += 1;
        }
    }

    pub fn remove_member(&mut self, id: u32, tick: u64) {
        let mut died = false;
        if let Some(species) = self.get_mut(id) {
            species.population = species.population.saturating_sub(1);
            if species.population == 0 && species.extinct.is_none() {
                species.extinct = Some(tick);
                died = true;
            }
        }
        if died {
            self.alive = self.alive.saturating_sub(1);
        }
    }

    pub fn retire_if_empty(&mut self, id: u32, tick: u64) {
        let mut retired = false;
        if let Some(species) = self.get_mut(id)
            && species.population == 0
            && species.extinct.is_none()
        {
            species.extinct = Some(tick);
            retired = true;
        }
        if retired {
            self.alive = self.alive.saturating_sub(1);
        }
    }

    pub fn prune(&mut self) {
        let mut remove: Vec<bool> = self.nodes.iter().map(|node| node.extinct.is_some() && node.peak < PRUNE_PEAK).collect();
        let mut kept = remove.iter().filter(|gone| !**gone).count();
        if kept > TREE_CAP {
            let mut extinct: Vec<usize> = (0..self.nodes.len()).filter(|slot| !remove[*slot] && self.nodes[*slot].extinct.is_some()).collect();
            extinct.sort_by_key(|slot| (self.nodes[*slot].peak, self.nodes[*slot].id));
            for slot in extinct {
                if kept <= TREE_CAP {
                    break;
                }
                remove[slot] = true;
                kept -= 1;
            }
        }
        if !remove.iter().any(|gone| *gone) {
            return;
        }
        let parents: Vec<u32> = (0..self.nodes.len())
            .map(|slot| {
                let mut parent = self.nodes[slot].parent;
                while let Some(parent_slot) = self.slot(parent) {
                    if !remove[parent_slot] {
                        break;
                    }
                    parent = self.nodes[parent_slot].parent;
                }
                parent
            })
            .collect();
        let old = std::mem::take(&mut self.nodes);
        for (slot, mut node) in old.into_iter().enumerate() {
            if remove[slot] {
                continue;
            }
            node.parent = parents[slot];
            self.nodes.push(node);
        }
        self.slot_of.fill(NO_SLOT);
        for (slot, node) in self.nodes.iter().enumerate() {
            self.slot_of[(node.id - 1) as usize] = slot as u32;
        }
    }

    pub fn living(&self) -> impl Iterator<Item = &Species> {
        self.nodes.iter().filter(|node| node.extinct.is_none())
    }

    pub fn reset_windows(&mut self) {
        for node in self.nodes.iter_mut() {
            node.window = Window::default();
        }
    }

    pub fn name_of(&self, id: u32) -> String {
        self.get(id).map(|species| species.name.clone()).unwrap_or_default()
    }
}
