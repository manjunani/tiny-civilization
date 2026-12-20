use crate::citizen::{ADULT_AGE, ELDER_AGE, Occupation};
use crate::lore::{day_of_year, days_per_year};
use crate::settlement::{Settlement, members_of};
use crate::world::World;

pub(crate) const REALM_HOUR: u64 = 15;

#[derive(Clone, Debug, Default)]
pub(crate) struct Realm {
    pub faith: crate::faith::FaithState,
    pub commerce: crate::commerce::Commerce,
    pub diplomacy: crate::diplomacy::Diplomacy,
    pub crafts: crate::crafts::Crafts,
    pub nature: crate::disasters::Nature,
    pub wilds: crate::herds::Wilds,
    pub sickness: crate::outbreak::Sickness,
}

pub(crate) fn update(world: &mut World) {
    crate::commerce::hourly(world);
    if world.tick % 24 != REALM_HOUR {
        return;
    }
    let day = day_of_year(world);
    let per_year = days_per_year(world);
    crate::herds::daily(world);
    crate::outbreak::daily(world);
    crate::diplomacy::daily(world);
    crate::faith::daily(world, day);
    crate::commerce::daily(world);
    crate::crafts::daily(world);
    crate::disasters::daily(world);
    if day == 1 {
        crate::disasters::yearly(world);
    }
    if day == per_year / 5 {
        crate::faith::yearly(world);
    }
    if day == per_year * 2 / 5 {
        crate::diplomacy::yearly(world);
    }
    if day == per_year / 2 {
        crate::commerce::yearly(world);
    }
    if day == per_year * 3 / 5 {
        crate::faith::pilgrimages(world);
    }
    if day == per_year * 7 / 10 {
        crate::outbreak::yearly(world);
    }
    if day == per_year * 9 / 10 {
        crate::crafts::yearly(world);
    }
}

pub(crate) fn assign_roles(world: &mut World) {
    crate::faith::assign_priests(world);
    crate::commerce::assign_merchants(world);
    crate::crafts::assign_bards(world);
    crate::herds::assign_herders(world);
}

pub(crate) fn free_worker(world: &World, index: usize, settlement: u32, leader: Option<u32>) -> bool {
    let tpy = world.config.ticks_per_year;
    let c = &world.citizens[index];
    c.alive
        && c.settlement == Some(settlement)
        && !c.is_agent()
        && Some(c.id) != leader
        && c.age_years(tpy) >= ADULT_AGE
        && c.age_years(tpy) < ELDER_AGE
        && matches!(c.occupation, Occupation::Gatherer | Occupation::Farmer | Occupation::Woodcutter | Occupation::Miner | Occupation::Builder)
}

pub(crate) fn place(world: &World, settlement: u32) -> String {
    world.settlement(settlement).map(|s| s.name.clone()).unwrap_or_else(|| "a fallen place".to_string())
}

pub(crate) fn adults_of(world: &World, settlement: u32) -> Vec<usize> {
    let tpy = world.config.ticks_per_year;
    members_of(world, settlement).into_iter().filter(|&m| world.citizens[m].is_adult(tpy)).collect()
}

pub(crate) fn culture_lines(world: &World, settlement: &Settlement) -> Vec<String> {
    let mut lines = Vec::new();
    lines.extend(crate::faith::culture_line(world, settlement.id));
    lines.extend(crate::commerce::culture_line(world, settlement.id));
    lines.extend(crate::crafts::culture_line(world, settlement.id));
    lines.extend(crate::herds::culture_line(world, settlement.id));
    lines.extend(crate::disasters::culture_line(world, settlement.id));
    lines.extend(crate::saga::culture_line(world, settlement.id));
    lines
}

pub(crate) fn forget(world: &mut World, citizen: u32) {
    world.realm.commerce.wealth.remove(&citizen);
    world.realm.sickness.fever.remove(&citizen);
    world.realm.sickness.immune.remove(&citizen);
    for holds in world.realm.crafts.held.values_mut() {
        for hold in holds.iter_mut() {
            hold.holders.retain(|id| *id != citizen);
        }
    }
    for journey in world.realm.commerce.journeys.iter_mut() {
        if journey.leader == Some(citizen) {
            journey.leader = None;
        }
    }
}

pub(crate) fn scrub_name(world: &mut World, citizen: u32, name: &str, with: &str) {
    let scrub = |text: &mut String| {
        if let Some(scrubbed) = crate::text::scrub_word(text, name, with) {
            *text = scrubbed;
        }
    };
    for religion in world.realm.faith.religions.iter_mut() {
        if religion.founder == citizen {
            religion.founder_name = with.to_string();
        }
        religion.tenets.iter_mut().for_each(scrub);
    }
    for holds in world.realm.crafts.held.values_mut() {
        for hold in holds.iter_mut() {
            if hold.inventor == citizen {
                hold.inventor_name = with.to_string();
            }
            scrub(&mut hold.last_name);
        }
    }
    for epics in world.realm.crafts.epics.values_mut() {
        for epic in epics.iter_mut() {
            if epic.bard == citizen {
                epic.bard_name = with.to_string();
            }
        }
    }
    for outbreak in world.realm.sickness.outbreaks.iter_mut() {
        if let Some(source) = outbreak.source.as_mut() {
            scrub(source);
        }
    }
}

pub(crate) fn on_abandoned(world: &mut World, settlement: u32) {
    world.realm.faith.of.remove(&settlement);
    world.realm.faith.temples.remove(&settlement);
    world.realm.commerce.economies.remove(&settlement);
    world.realm.crafts.held.remove(&settlement);
    world.realm.crafts.epics.remove(&settlement);
    world.realm.wilds.nomads.remove(&settlement);
    world.realm.nature.levees.remove(&settlement);
    world.realm.nature.firebreaks.remove(&settlement);
    world.realm.diplomacy.ties.retain(|(a, b), _| *a != settlement && *b != settlement);
    for league in world.realm.diplomacy.leagues.iter_mut() {
        league.members.retain(|id| *id != settlement);
    }
    world.realm.diplomacy.leagues.retain(|league| league.members.len() >= 2);
}
