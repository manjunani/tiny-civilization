use super::colony::{Alleles, rarest_present};
use super::view::{Ancestor, HeroSummary, HeroView};
use crate::dna::Locus;
use crate::rng::hash3;

pub(crate) const HERO_CAP: usize = 512;
const HERO_SALT: u64 = 0x4845_524F;

const FIRST: [&str; 24] = [
    "Ilse", "Tamsin", "Oren", "Seli", "Mira", "Brann", "Kesh", "Asha", "Davi", "Noor", "Talo", "Wren", "Ione", "Rafe", "Suri", "Bex",
    "Coro", "Lune", "Pax", "Vela", "Juno", "Edda", "Ravi", "Tova",
];
const PARTS: [&str; 16] =
    ["Venn", "Oduya", "Vask", "Marr", "Sol", "Anan", "Ilescu", "Thal", "Rook", "Quill", "Dace", "Moro", "Halden", "Ostra", "Kel", "Arun"];

#[derive(Clone, Debug)]
pub(crate) struct Hero {
    pub id: u32,
    pub name: String,
    pub colony: Option<u32>,
    pub tier: u8,
    pub turn: u64,
    pub year_milli: u64,
    pub deed: String,
    pub locus: Locus,
    pub allele: u8,
    pub ancestor: Option<(u32, String)>,
}

pub(crate) struct HeroSeed<'a> {
    pub seed: u64,
    pub id: u32,
    pub colony: Option<u32>,
    pub tier: u8,
    pub turn: u64,
    pub year_milli: u64,
    pub alleles: &'a Alleles,
    pub locus: Locus,
    pub carriers: &'a [[Option<(u32, String)>; 4]; 16],
}

pub(crate) fn make(seed: HeroSeed, deed: String) -> Hero {
    let allele = rarest_present(seed.alleles, seed.locus);
    let ancestor = seed.carriers[seed.locus.index()][usize::from(allele)].clone();
    let roll = hash3(seed.seed ^ HERO_SALT, u64::from(seed.id), seed.turn);
    let first = FIRST[(roll % FIRST.len() as u64) as usize];
    let part = PARTS[((roll >> 20) % PARTS.len() as u64) as usize];
    let name = match &ancestor {
        Some((_, ancestor)) if !ancestor.is_empty() => format!("{first} {ancestor}-{part}"),
        _ => format!("{first} {part}"),
    };
    Hero {
        id: seed.id,
        name,
        colony: seed.colony,
        tier: seed.tier,
        turn: seed.turn,
        year_milli: seed.year_milli,
        deed,
        locus: seed.locus,
        allele,
        ancestor,
    }
}

impl Hero {
    pub fn allele_label(&self) -> String {
        let name = self.locus.alleles()[usize::from(self.allele).min(3)].name;
        format!("{name}/{name}")
    }

    pub fn view(&self) -> HeroView {
        HeroView {
            id: self.id,
            name: self.name.clone(),
            colony: self.colony,
            tier: self.tier,
            turn: self.turn,
            year: self.year_milli as f64 / 1000.0,
            deed: self.deed.clone(),
            locus: self.locus,
            allele: self.allele_label(),
            ancestor: self.ancestor.as_ref().map(|(id, name)| Ancestor { id: *id, name: name.clone() }),
        }
    }

    pub fn summary(&self) -> HeroSummary {
        HeroSummary { name: self.name.clone(), deed: self.deed.clone(), tier: self.tier, year: self.year_milli as f64 / 1000.0 }
    }
}

pub(crate) fn pick_for_summary(heroes: &[Hero], count: usize) -> Vec<&Hero> {
    let mut picked: Vec<&Hero> = Vec::new();
    for tier in (0..=5u8).rev() {
        if let Some(hero) = heroes.iter().find(|hero| hero.tier == tier) {
            picked.push(hero);
        }
    }
    for hero in heroes {
        if picked.len() >= count {
            break;
        }
        if !picked.iter().any(|p| p.id == hero.id) {
            picked.push(hero);
        }
    }
    picked.truncate(count);
    super::sort_small(&mut picked, |a, b| (a.year_milli, a.id).cmp(&(b.year_milli, b.id)));
    picked
}
