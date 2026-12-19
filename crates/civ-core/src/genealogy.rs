use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::citizen::Sex;
use crate::dna::{self, Dna, LOCI, LOCUS_ORDER, Locus, LocusView, MAX_ALLELES};
use crate::world::World;

pub const GENEALOGY_CAPACITY: usize = 65_536;
pub const ALLELE_HISTORY_CAPACITY: usize = 4_096;
pub const MAX_UP: u8 = 6;
pub const MAX_DOWN: u8 = 4;
pub const DEPARTED_NAME: &str = "A departed guest";

#[derive(Clone, Debug)]
pub(crate) struct GenealogyRecord {
    pub id: u32,
    pub name: String,
    pub sex: Sex,
    pub born: u64,
    pub died: Option<u64>,
    pub parents: [u32; 2],
    pub dna: Dna,
    pub settlement: u32,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Genealogy {
    records: VecDeque<GenealogyRecord>,
}

impl Genealogy {
    pub fn add(&mut self, record: GenealogyRecord) {
        self.records.push_back(record);
        while self.records.len() > GENEALOGY_CAPACITY {
            self.records.pop_front();
        }
    }

    fn position(&self, id: u32) -> Option<usize> {
        self.records.binary_search_by_key(&id, |record| record.id).ok()
    }

    pub fn get(&self, id: u32) -> Option<&GenealogyRecord> {
        self.position(id).map(|index| &self.records[index])
    }

    fn get_mut(&mut self, id: u32) -> Option<&mut GenealogyRecord> {
        self.position(id).map(|index| &mut self.records[index])
    }

    pub fn died(&mut self, id: u32, tick: u64, settlement: Option<u32>) {
        if let Some(record) = self.get_mut(id) {
            record.died = Some(tick);
            if let Some(settlement) = settlement {
                record.settlement = settlement;
            }
        }
    }

    pub fn moved(&mut self, id: u32, settlement: Option<u32>) {
        if let (Some(record), Some(settlement)) = (self.get_mut(id), settlement) {
            record.settlement = settlement;
        }
    }

    pub fn rename(&mut self, id: u32, name: &str) {
        if let Some(record) = self.get_mut(id) {
            record.name = name.to_string();
        }
    }

    pub fn departed(&mut self, id: u32, tick: u64) {
        if let Some(record) = self.get_mut(id) {
            record.name = DEPARTED_NAME.to_string();
            record.died.get_or_insert(tick);
        }
    }

    fn children_of(&self, id: u32) -> Vec<u32> {
        self.records.iter().filter(|record| record.parents.contains(&id)).map(|record| record.id).collect()
    }

    pub fn len(&self) -> usize {
        self.records.len()
    }

    pub fn last_carrier(&self, locus: crate::dna::Locus, allele: u8) -> Option<(u32, String)> {
        self.records
            .iter()
            .rev()
            .find(|record| record.name != DEPARTED_NAME && record.dna.carries(locus, allele))
            .map(|record| (record.id, record.name.clone()))
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct CarrierQuery {
    pub locus: String,
    pub allele: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct GenealogyQuery {
    pub citizen: u32,
    pub up: Option<u8>,
    pub down: Option<u8>,
    pub carrier: Option<CarrierQuery>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PersonView {
    pub id: u32,
    pub name: String,
    pub sex: Sex,
    pub born: u64,
    pub died: Option<u64>,
    pub alive: bool,
    pub parents: Vec<u32>,
    pub settlement: Option<u32>,
    pub generation: i8,
    pub dna: Vec<[u8; 2]>,
    pub mark: u8,
    pub carrier: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct GenealogyView {
    pub root: u32,
    pub people: Vec<PersonView>,
    pub loci: Vec<LocusView>,
}

fn person(world: &World, record: &GenealogyRecord, generation: i8, carrier: Option<(Locus, u8)>) -> PersonView {
    let alive = record.died.is_none() && world.citizen_index(record.id).is_some_and(|index| world.citizens[index].alive);
    PersonView {
        id: record.id,
        name: record.name.clone(),
        sex: record.sex,
        born: record.born,
        died: record.died,
        alive,
        parents: record.parents.iter().copied().filter(|id| *id != 0).collect(),
        settlement: (record.settlement != 0).then_some(record.settlement),
        generation,
        dna: record.dna.0.to_vec(),
        mark: record.dna.expressed(Locus::Mark).0,
        carrier: carrier.map(|(locus, allele)| record.dna.carries(locus, allele)),
    }
}

pub(crate) fn query(world: &World, query: &GenealogyQuery) -> Option<GenealogyView> {
    let book = &world.genealogy;
    let root = book.get(query.citizen)?;
    let carrier = query.carrier.as_ref().and_then(|c| {
        let locus = Locus::parse(&c.locus)?;
        Some((locus, locus.allele_index(&c.allele)?))
    });
    let up = query.up.unwrap_or(3).min(MAX_UP);
    let down = query.down.unwrap_or(2).min(MAX_DOWN);
    let mut people = vec![person(world, root, 0, carrier)];
    let mut seen = vec![root.id];
    let mut frontier = vec![root.id];
    for generation in 1..=up {
        let mut next = Vec::new();
        for id in &frontier {
            let Some(record) = book.get(*id) else {
                continue;
            };
            for parent in record.parents.iter().copied().filter(|p| *p != 0) {
                if seen.contains(&parent) {
                    continue;
                }
                seen.push(parent);
                if let Some(parent_record) = book.get(parent) {
                    people.push(person(world, parent_record, -(generation as i8), carrier));
                    next.push(parent);
                }
            }
        }
        frontier = next;
    }
    let mut frontier = vec![root.id];
    for generation in 1..=down {
        let mut next = Vec::new();
        for id in &frontier {
            for child in book.children_of(*id) {
                if seen.contains(&child) {
                    continue;
                }
                seen.push(child);
                if let Some(child_record) = book.get(child) {
                    people.push(person(world, child_record, generation as i8, carrier));
                    next.push(child);
                }
            }
        }
        frontier = next;
    }
    Some(GenealogyView { root: root.id, people, loci: dna::table() })
}

#[derive(Clone, Debug)]
pub(crate) struct AlleleRow {
    pub year: u64,
    pub settlement: u32,
    pub population: u32,
    pub counts: [[u16; MAX_ALLELES]; LOCI],
}

pub(crate) fn record_alleles(world: &mut World) {
    let year = world.tick / u64::from(world.config.ticks_per_year.max(1));
    let mut rows: Vec<AlleleRow> = Vec::new();
    let mut keys: Vec<u32> = vec![0];
    keys.extend(world.settlements.iter().map(|s| s.id));
    for key in keys {
        let mut row = AlleleRow { year, settlement: key, population: 0, counts: [[0; MAX_ALLELES]; LOCI] };
        for citizen in world.citizens.iter().filter(|c| c.alive && (key == 0 || c.settlement == Some(key))) {
            row.population += 1;
            for (locus, pair) in citizen.dna.0.iter().enumerate() {
                for allele in pair {
                    let slot = &mut row.counts[locus][usize::from(*allele).min(MAX_ALLELES - 1)];
                    *slot = slot.saturating_add(1);
                }
            }
        }
        rows.push(row);
    }
    world.allele_history.extend(rows);
    while world.allele_history.len() > ALLELE_HISTORY_CAPACITY {
        world.allele_history.pop_front();
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AlleleQuery {
    pub settlement: Option<u32>,
    pub from_year: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AlleleYear {
    pub year: u64,
    pub settlement: Option<u32>,
    pub population: u32,
    pub frequencies: Vec<[f32; MAX_ALLELES]>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AlleleHistory {
    pub loci: Vec<LocusView>,
    pub years: Vec<AlleleYear>,
}

pub(crate) fn allele_history(world: &World, query: &AlleleQuery) -> AlleleHistory {
    let wanted = query.settlement.unwrap_or(0);
    let years = world
        .allele_history
        .iter()
        .filter(|row| row.settlement == wanted && query.from_year.is_none_or(|from| row.year >= from))
        .map(|row| {
            let total = row.population.saturating_mul(2).max(1) as f32;
            let frequencies = row
                .counts
                .iter()
                .map(|counts| {
                    let mut out = [0.0f32; MAX_ALLELES];
                    for (slot, count) in out.iter_mut().zip(counts) {
                        *slot = (f32::from(*count) / total * 1000.0).round() / 1000.0;
                    }
                    out
                })
                .collect();
            AlleleYear { year: row.year, settlement: (row.settlement != 0).then_some(row.settlement), population: row.population, frequencies }
        })
        .collect();
    AlleleHistory { loci: dna::table(), years }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct GeneOverlayQuery {
    pub locus: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct GeneOverlayEntry {
    pub id: u32,
    pub allele: u8,
    pub pair: [u8; 2],
    pub value: f32,
}

pub(crate) fn gene_overlay(world: &World, query: &GeneOverlayQuery) -> Result<Vec<GeneOverlayEntry>, String> {
    let locus = Locus::parse(&query.locus).ok_or_else(|| {
        let names: Vec<&str> = LOCUS_ORDER.iter().map(|l| l.name()).collect();
        format!("unknown locus '{}'; use one of {}", query.locus, names.join(", "))
    })?;
    Ok(world
        .citizens
        .iter()
        .filter(|c| c.alive)
        .map(|c| {
            let (allele, value) = c.dna.expressed(locus);
            GeneOverlayEntry { id: c.id, allele, pair: c.dna.pair(locus), value }
        })
        .collect())
}
