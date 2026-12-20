use serde::{Deserialize, Serialize};

use crate::citizen::{ADULT_AGE, ELDER_AGE, MemoryKind, Occupation, SkillKind, chebyshev};
use crate::events::{Drama, EventKind};
use crate::lore::roll;
use crate::settlement::Settlement;
use crate::world::World;

const SHIFTS: [(&str, &str); 20] = [
    ("th", "t"),
    ("oo", "u"),
    ("or", "ur"),
    ("ee", "i"),
    ("a", "e"),
    ("k", "ch"),
    ("s", "z"),
    ("o", "au"),
    ("ll", "l"),
    ("w", "v"),
    ("i", "y"),
    ("d", "t"),
    ("ck", "k"),
    ("nd", "n"),
    ("er", "ar"),
    ("en", "an"),
    ("u", "o"),
    ("ow", "au"),
    ("ea", "e"),
    ("v", "f"),
];
const MAX_SHIFTS: usize = 6;
const DRIFT_SALT: u64 = 0x1A46_0001;
const GARBLE_SALT: u64 = 0x1A46_0002;
const TRANSLATOR_NEED: f32 = 0.8;
const TRADE_MEMORY_YEARS: u64 = 2;
const DRIFT_ALONE: f32 = 0.1;
const DRIFT_TALKING: f32 = 0.05;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Exonym {
    pub id: u32,
    pub name: String,
}

pub(crate) fn gain_shift(dialect: &mut Vec<u8>, seed: u64, salt: u64) -> Option<u8> {
    if dialect.len() >= MAX_SHIFTS {
        return None;
    }
    let free: Vec<u8> = (0..SHIFTS.len() as u8).filter(|shift| !dialect.contains(shift)).collect();
    if free.is_empty() {
        return None;
    }
    let pick = free[(crate::rng::hash3(seed ^ DRIFT_SALT, salt, dialect.len() as u64) % free.len() as u64) as usize];
    dialect.push(pick);
    Some(pick)
}

pub(crate) fn apply(word: &str, shifts: &[u8]) -> String {
    if shifts.is_empty() || word.is_empty() {
        return word.to_string();
    }
    let capital = word.chars().next().is_some_and(char::is_uppercase);
    let mut out = word.to_lowercase();
    for &shift in shifts {
        let (from, to) = SHIFTS[usize::from(shift) % SHIFTS.len()];
        out = out.replace(from, to);
        if out.len() > 40 {
            break;
        }
    }
    if out.is_empty() {
        return word.to_string();
    }
    if capital {
        let mut chars = out.chars();
        if let Some(first) = chars.next() {
            out = first.to_uppercase().chain(chars).collect();
        }
    }
    out
}

pub(crate) fn dialect_of(world: &World, settlement: Option<u32>) -> Vec<u8> {
    settlement.and_then(|sid| world.settlement(sid)).map(|s| s.culture.dialect.clone()).unwrap_or_default()
}

pub(crate) fn local_place_name(world: &mut World, name: &str, dialect: &[u8]) -> String {
    let local = apply(name, dialect);
    if local == name || world.used_settlement_names.contains(&local) {
        return name.to_string();
    }
    world.used_settlement_names.retain(|used| used != name);
    world.used_settlement_names.push(local.clone());
    local
}

pub(crate) fn shift_labels(dialect: &[u8]) -> Vec<String> {
    dialect
        .iter()
        .map(|&shift| {
            let (from, to) = SHIFTS[usize::from(shift) % SHIFTS.len()];
            format!("{from} becomes {to}")
        })
        .collect()
}

pub(crate) fn describe(dialect: &[u8]) -> String {
    let labels = shift_labels(dialect);
    match labels.as_slice() {
        [] => "They speak the old tongue, unchanged.".to_string(),
        [only] => format!("Their dialect has one quirk: {only}."),
        [first, second] => format!("In their dialect {first} and {second}."),
        [first, second, rest @ ..] => format!(
            "In their dialect {first}, {second} and {}.",
            crate::text::count(rest.len() as u64, "other shift", "other shifts")
        ),
    }
}

fn foreign_shifts(own: &[u8], other: &[u8]) -> Vec<u8> {
    own.iter().copied().filter(|shift| !other.contains(shift)).collect()
}

pub(crate) fn exonyms(world: &World, settlement: &Settlement) -> Vec<Exonym> {
    world
        .settlements
        .iter()
        .filter(|other| other.id != settlement.id)
        .filter_map(|other| {
            let shifts = foreign_shifts(&settlement.culture.dialect, &other.culture.dialect);
            let name = apply(&other.name, &shifts);
            (name != other.name).then_some(Exonym { id: other.id, name })
        })
        .take(12)
        .collect()
}

pub(crate) fn understanding(a: &Settlement, b: &Settlement) -> f32 {
    if a.id == b.id {
        return 1.0;
    }
    let differences = foreign_shifts(&a.culture.dialect, &b.culture.dialect).len()
        + foreign_shifts(&b.culture.dialect, &a.culture.dialect).len();
    let distance = (chebyshev(a.center, b.center) - 20).max(0) as f32;
    (1.0 - 0.12 * differences as f32 - 0.004 * distance).clamp(0.05, 1.0)
}

pub(crate) fn intelligibility(world: &World, a: Option<u32>, b: Option<u32>) -> f32 {
    match (a.and_then(|id| world.settlement(id)), b.and_then(|id| world.settlement(id))) {
        (Some(first), Some(second)) => understanding(first, second),
        _ => 1.0,
    }
}

fn mangle(word: &str, shifts: &[u8]) -> String {
    let shifted = apply(word, shifts);
    if shifted != word {
        return shifted;
    }
    word.chars()
        .map(|c| match c {
            'a' => 'o',
            'e' => 'a',
            'i' => 'e',
            'o' => 'u',
            'u' => 'i',
            'A' => 'O',
            'E' => 'A',
            'I' => 'E',
            'O' => 'U',
            'U' => 'I',
            other => other,
        })
        .collect()
}

pub(crate) fn garble(text: &str, speaker: &[u8], hearer: &[u8], clarity: f32, seed: u64, salt: u64) -> String {
    let shifts = foreign_shifts(speaker, hearer);
    let mut out = String::with_capacity(text.len() + 8);
    for (index, word) in text.split(' ').enumerate() {
        if index > 0 {
            out.push(' ');
        }
        let letters = word.chars().filter(|c| c.is_alphabetic()).count();
        if letters >= 3 && crate::rng::hash_unit(seed ^ GARBLE_SALT, salt, index as u64) > clarity {
            out.push_str(&mangle(word, &shifts));
        } else {
            out.push_str(word);
        }
    }
    out
}

pub(crate) fn heard(world: &World, speaker: usize, hearer: usize, words: &str) -> String {
    let (from, to) = (world.citizens[speaker].settlement, world.citizens[hearer].settlement);
    let clarity = intelligibility(world, from, to);
    if clarity >= 0.95 {
        return words.to_string();
    }
    let position = world.citizens[hearer].position();
    let translated = world.citizens.iter().any(|c| {
        c.alive && c.occupation == Occupation::Translator && chebyshev(c.position(), position) <= 6
    });
    if translated {
        return words.to_string();
    }
    let salt = u64::from(world.citizens[hearer].id) << 32 | world.tick & 0xFFFF_FFFF;
    garble(words, &dialect_of(world, from), &dialect_of(world, to), clarity, world.config.seed, salt)
}

pub(crate) fn yearly(world: &mut World) {
    let year = world.tick / u64::from(world.config.ticks_per_year).max(1);
    let tick = world.tick;
    let horizon = u64::from(world.config.ticks_per_year) * TRADE_MEMORY_YEARS;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        let talking = world.settlements[index].last_trades.values().any(|last| *last + horizon > tick);
        let chance = if talking { DRIFT_TALKING } else { DRIFT_ALONE };
        if roll(world, DRIFT_SALT, u64::from(id), year) >= chance {
            continue;
        }
        let before = exonyms(world, &world.settlements[index]);
        let seed = world.config.seed;
        let Some(_) = gain_shift(&mut world.settlements[index].culture.dialect, seed, u64::from(id) << 16 | year) else {
            continue;
        };
        let after = exonyms(world, &world.settlements[index]);
        let center = world.settlements[index].center;
        let renamed = after.iter().find(|exonym| !before.contains(exonym)).and_then(|exonym| {
            world.settlement(exonym.id).map(|other| (other.name.clone(), exonym.name.clone()))
        });
        let Some((original, local)) = renamed else {
            continue;
        };
        let name = world.settlements[index].name.clone();
        let text = format!("In {name} mouths, {original} has become {local}");
        world.log_drama(EventKind::PlaceRenamed, text, Vec::new(), center, Drama::new(20, "language"));
    }
}

fn trading_partners(world: &World, settlement: &Settlement) -> Vec<u32> {
    let horizon = u64::from(world.config.ticks_per_year) * TRADE_MEMORY_YEARS;
    settlement
        .last_trades
        .iter()
        .filter(|(_, last)| **last + horizon > world.tick)
        .filter(|(other, _)| world.settlement(**other).is_some_and(|o| understanding(settlement, o) < TRANSLATOR_NEED))
        .map(|(other, _)| *other)
        .collect()
}

pub(crate) fn assign_translators(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let Some(settlement) = world.settlement(id) else {
            continue;
        };
        let partners = trading_partners(world, settlement);
        let Some(&partner) = partners.first() else {
            continue;
        };
        let leader = settlement.leader;
        let pick = (0..world.citizens.len())
            .filter(|&i| {
                let c = &world.citizens[i];
                c.alive
                    && c.settlement == Some(id)
                    && !c.is_agent()
                    && Some(c.id) != leader
                    && c.age_years(tpy) >= ADULT_AGE
                    && c.age_years(tpy) < ELDER_AGE
            })
            .max_by(|&a, &b| {
                let (ca, cb) = (&world.citizens[a], &world.citizens[b]);
                ca.skills.get(SkillKind::Trading).total_cmp(&cb.skills.get(SkillKind::Trading)).then(cb.id.cmp(&ca.id))
            });
        let Some(pick) = pick else {
            continue;
        };
        world.citizens[pick].occupation = Occupation::Translator;
        if world.lore.first_translator.is_some() {
            continue;
        }
        let citizen = world.citizens[pick].id;
        world.lore.first_translator = Some(citizen);
        let tick = world.tick;
        let own = world.settlement(id).map(|s| s.name.clone()).unwrap_or_default();
        let other = world.settlement(partner).map(|s| s.name.clone()).unwrap_or_default();
        let name = world.citizens[pick].name.clone();
        let position = world.citizens[pick].position();
        world.citizens[pick].remember(tick, MemoryKind::Culture, format!("Learned to carry words between {own} and {other}"));
        let text = format!("{name} of {own} became the first translator, carrying words between {own} and {other}");
        world.log_drama(EventKind::FirstTranslator, text, vec![citizen], position, Drama::new(45, "translator"));
    }
}

pub(crate) fn translator_bonus(world: &World, a: u32, b: u32) -> f32 {
    let has = |sid: u32| world.citizens.iter().any(|c| c.alive && c.settlement == Some(sid) && c.occupation == Occupation::Translator);
    if has(a) || has(b) { 0.1 } else { 0.0 }
}

#[cfg(test)]
mod tests {
    use super::{apply, garble};

    #[test]
    fn shifts_change_names_and_keep_capitals() {
        assert_eq!(apply("Thornmoor", &[0, 1]), "Tornmur");
        assert_eq!(apply("Thornmoor", &[]), "Thornmoor");
        assert_eq!(apply("Karo", &[4]), "Kero");
    }

    #[test]
    fn a_retelling_passes_through_its_own_dialect() {
        assert_eq!(garble("sow seeds", &[6], &[], 0.0, 1, 2), "zow zeedz");
        assert_eq!(garble("sow seeds", &[], &[6], 0.0, 1, 2), "suw saads");
    }

    #[test]
    fn garbling_is_deterministic_and_keeps_short_words() {
        let first = garble("we share the bread at dawn", &[1, 4], &[], 0.2, 7, 3);
        let second = garble("we share the bread at dawn", &[1, 4], &[], 0.2, 7, 3);
        assert_eq!(first, second);
        assert!(first.starts_with("we "));
        assert_ne!(first, "we share the bread at dawn");
        assert_eq!(garble("we share", &[1], &[], 1.0, 7, 3), "we share");
    }
}
