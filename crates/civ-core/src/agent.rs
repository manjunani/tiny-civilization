use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::citizen::{CitizenDetail, Goal, MemoryKind, Occupation, SKILL_KINDS, SkillKind, chebyshev};
use crate::decide::{self, Choice, Plan, SEARCH_LONG, SettlementInfo, info_for};
use crate::directive::{self, Directive};
use crate::environment::{LocalSeason, Season, Weather};
use crate::events::{Event, EventKind, Spoken};
use crate::net::{self, Question, sanitize};
use crate::pathfind::Pathfinder;
use crate::settlement::{SettlementView, settlement_view};
use crate::society;
use crate::trace::Reason;
use crate::world::{Mode, SpawnSpec, World};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Item {
    Food,
    Wood,
    Stone,
}

impl Item {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Item::Food => "food",
            Item::Wood => "wood",
            Item::Stone => "stone",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum AgentAction {
    MoveTo { x: u16, y: u16 },
    Gather,
    Eat,
    Rest,
    Chop,
    Mine,
    Farm,
    Build,
    Deposit,
    Talk { target: u32 },
    Give { target: u32, item: Item, amount: u16 },
    Say { text: String },
    Auto,
    Teach { target: u32, skill: String },
    Invent,
    Propose { directive: Directive },
    Answer {
        #[serde(default)]
        question: u32,
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        contact: Option<u64>,
    },
    Reincarnate,
    Write {
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<u32>,
    },
    Found { institution: crate::saga::InstitutionKind },
    Court { target: u32 },
    Bequeath { target: u32 },
}

impl AgentAction {
    pub fn kind(&self) -> &'static str {
        match self {
            AgentAction::MoveTo { .. } => "MoveTo",
            AgentAction::Gather => "Gather",
            AgentAction::Eat => "Eat",
            AgentAction::Rest => "Rest",
            AgentAction::Chop => "Chop",
            AgentAction::Mine => "Mine",
            AgentAction::Farm => "Farm",
            AgentAction::Build => "Build",
            AgentAction::Deposit => "Deposit",
            AgentAction::Talk { .. } => "Talk",
            AgentAction::Give { .. } => "Give",
            AgentAction::Say { .. } => "Say",
            AgentAction::Auto => "Auto",
            AgentAction::Teach { .. } => "Teach",
            AgentAction::Invent => "Invent",
            AgentAction::Propose { .. } => "Propose",
            AgentAction::Answer { .. } => "Answer",
            AgentAction::Reincarnate => "Reincarnate",
            AgentAction::Write { .. } => "Write",
            AgentAction::Found { .. } => "Found",
            AgentAction::Court { .. } => "Court",
            AgentAction::Bequeath { .. } => "Bequeath",
        }
    }
}

pub const ACTION_KINDS: [&str; 22] = [
    "MoveTo", "Gather", "Eat", "Rest", "Chop", "Mine", "Farm", "Build", "Deposit", "Talk", "Give", "Say", "Teach", "Invent", "Propose",
    "Answer", "Reincarnate", "Auto", "Write", "Found", "Court", "Bequeath",
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActionOption {
    pub action: String,
    pub available: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentOutcome {
    pub tick: u64,
    pub action: String,
    pub started: bool,
    pub note: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct NearbyCitizen {
    pub id: u32,
    pub name: String,
    pub x: u16,
    pub y: u16,
    pub occupation: Occupation,
    pub affinity: i8,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct NearbyTile {
    pub x: u16,
    pub y: u16,
    pub kind: u8,
    pub flags: u8,
    pub food: u16,
    pub wood: u16,
    pub stone: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Observation {
    pub tick: u64,
    pub season: Season,
    pub local_season: LocalSeason,
    pub weather: Weather,
    pub me: CitizenDetail,
    pub nearby_citizens: Vec<NearbyCitizen>,
    pub nearby_tiles: Vec<NearbyTile>,
    pub settlement: Option<SettlementView>,
    pub recent_events: Vec<Event>,
    pub open_questions: Vec<Question>,
    pub valid_actions: Vec<ActionOption>,
    pub pending_action: Option<String>,
    pub last_outcome: Option<AgentOutcome>,
    pub dormant: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub senses: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dream: Option<crate::saga::DreamView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub writings: Vec<crate::saga::WritingView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub agent_ties: Vec<crate::saga::AgentTie>,
    #[serde(default)]
    pub standing: crate::saga::AgentStanding,
}

pub(crate) const SKILL_BUDGET: u32 = 200;
pub(crate) const SKILL_MAX: u8 = 80;
pub(crate) const SKILL_DEFAULT: f32 = 10.0;
pub(crate) const GIVE_LIMIT_PER_DAY: u16 = 10;
pub(crate) const ANSWER_LIMIT_PER_DAY: u8 = 2;
pub(crate) const CHARTER_GRIEVANCE: f32 = 10.0;
const PAST_LIVES_KEPT: usize = 64;
pub(crate) const TALK_REACH: i32 = 2;
pub const RESERVED_NAMES: [&str; 5] = ["oracle", "the oracle", "system", "operator", "warden"];
const RESERVED_ROOTS: [&str; 4] = ["oracle", "system", "operator", "warden"];

fn fold_confusable(c: char) -> char {
    match c.to_ascii_lowercase() {
        '0' => 'o',
        '1' | 'l' => 'i',
        '3' => 'e',
        '4' => 'a',
        '5' => 's',
        '7' => 't',
        '8' => 'b',
        '9' => 'g',
        other => other,
    }
}

fn fold_word(word: &str) -> String {
    word.chars().map(fold_confusable).collect::<String>().replace("vv", "w")
}

pub(crate) fn name_key(name: &str) -> String {
    fold_word(&name.chars().filter(char::is_ascii_alphanumeric).collect::<String>())
}

pub fn is_reserved_name(name: &str) -> bool {
    let words: Vec<&str> = name.split(|c: char| !c.is_ascii_alphanumeric()).filter(|word| !word.is_empty()).collect();
    let roots: Vec<String> = RESERVED_ROOTS.iter().map(|root| fold_word(root)).collect();
    let compact = name_key(name);
    let bare = compact.strip_prefix("the").unwrap_or(&compact);
    roots.iter().any(|root| {
        bare == root
            || words.iter().any(|word| {
                let folded = fold_word(word.trim_end_matches(|c: char| c.is_ascii_digit()));
                folded == *root || folded.strip_prefix("the") == Some(root.as_str()) || fold_word(word) == *root
            })
    })
}

fn name_in_use(world: &World, name: &str) -> bool {
    let key = name_key(name);
    world.citizens.iter().any(|citizen| citizen.alive && name_key(&citizen.name) == key)
}

fn validate_skills(skills: &BTreeMap<String, u8>) -> Result<Vec<(SkillKind, f32)>, String> {
    let mut parsed = Vec::new();
    let mut total = 0u32;
    for (name, value) in skills {
        let kind = SkillKind::parse(name).ok_or_else(|| format!("unknown skill '{name}'"))?;
        if *value > SKILL_MAX {
            return Err(format!("skill '{name}' is above {SKILL_MAX}"));
        }
        if parsed.iter().any(|(k, _)| *k == kind) {
            return Err(format!("skill '{name}' given twice"));
        }
        total += u32::from(*value);
        parsed.push((kind, f32::from(*value)));
    }
    if total > SKILL_BUDGET {
        return Err(format!("skill points total {total} exceeds the budget of {SKILL_BUDGET}"));
    }
    Ok(parsed)
}

pub(crate) fn join(world: &mut World, agent_id: u32, name: &str, skills: &BTreeMap<String, u8>) -> Result<u32, String> {
    if world.agents.contains_key(&agent_id) {
        return Err(format!("agent {agent_id} has already joined"));
    }
    let clean = sanitize(name, 24);
    if clean.is_empty() {
        return Err("name is empty".to_string());
    }
    if is_reserved_name(&clean) {
        return Err(format!("the name '{clean}' is reserved; pick another"));
    }
    if name_in_use(world, &clean) {
        return Err(format!("the name '{clean}' belongs to a living citizen; pick another"));
    }
    let parsed = validate_skills(skills)?;
    let largest = world
        .settlements
        .iter()
        .map(|s| (world.citizens.iter().filter(|c| c.alive && c.settlement == Some(s.id)).count(), s.center, s.knowledge.known))
        .max_by_key(|(population, center, _)| (*population, std::cmp::Reverse(*center)));
    let anchor = largest.map_or_else(|| world.population_centroid(), |(_, center, _)| center);
    let known = largest.map_or_else(
        || world.citizens.iter().filter(|c| c.alive).fold(Default::default(), |all: crate::tech::TechSet, c| all.union(c.known)),
        |(_, _, known)| known,
    );
    let position = world.nearest_walkable(anchor).ok_or_else(|| "no walkable land to join on".to_string())?;
    let id = world
        .spawn_citizen(SpawnSpec { position, age_years: 24, parents: Vec::new(), agent: Some(agent_id) })
        .ok_or_else(|| "no citizen ids are left in this world".to_string())?;
    let index = world.citizen_index(id).ok_or_else(|| "spawn failed".to_string())?;
    let tick = world.tick;
    world.genealogy.rename(id, &clean);
    let citizen = &mut world.citizens[index];
    citizen.known = known;
    citizen.name = clean.clone();
    for kind in SKILL_KINDS {
        citizen.skills.set(kind, SKILL_DEFAULT);
    }
    for (kind, value) in parsed {
        citizen.skills.set(kind, value);
    }
    citizen.last_agent_tick = tick;
    citizen.occupation = Occupation::Gatherer;
    citizen.remember(tick, MemoryKind::Arrived, "Arrived from beyond the world".to_string());
    world.agents.insert(agent_id, id);
    world.log(EventKind::AgentJoined, format!("{clean} joined the world as an outside agent"), vec![id], position);
    Ok(id)
}

pub(crate) fn leave(world: &mut World, agent_id: u32) {
    let Some(citizen_id) = world.agents.remove(&agent_id) else {
        return;
    };
    withdraw_words(world, agent_id);
    let Some(index) = world.citizen_index(citizen_id) else {
        return;
    };
    let name = world.citizens[index].name.clone();
    scrub_past_lives(world, agent_id, &name);
    scrub_name(world, citizen_id, &name);
    let departed = world.depart(index);
    let tick = world.tick;
    world.genealogy.departed(departed.id, tick);
    let position = departed.position();
    world.log(EventKind::AgentLeft, format!("{} left the world", departed.name), vec![citizen_id], position);
}

fn scrub_past_lives(world: &mut World, agent_id: u32, name: &str) {
    let tick = world.tick;
    let with = crate::genealogy::DEPARTED_NAME;
    for past in world.saga.past_lives.remove(&agent_id).unwrap_or_default() {
        let mut names = vec![name.to_string()];
        if let Some(body) = world.citizen_index(past) {
            let own = std::mem::replace(&mut world.citizens[body].name, with.to_string());
            if own != name && own != with {
                names.push(own);
            }
        }
        for old_name in &names {
            scrub_name(world, past, old_name);
        }
        world.genealogy.departed(past, tick);
    }
}

fn withdraw_words(world: &mut World, agent_id: u32) {
    world.events.withdraw(agent_id);
    for citizen in world.citizens.iter_mut() {
        citizen.withdraw_words(agent_id);
    }
    crate::saga::withdraw(world, agent_id);
    crate::story::withdraw(world, agent_id);
    net::withdraw(world, agent_id);
}

fn scrub_name(world: &mut World, citizen_id: u32, name: &str) {
    let with = crate::genealogy::DEPARTED_NAME;
    world.events.scrub_name(citizen_id, name, with);
    for citizen in world.citizens.iter_mut() {
        citizen.scrub_name(name, with);
    }
    crate::chronicle::scrub_name(world, name, with);
    crate::contact::scrub_name(world, name, with);
    crate::lore::scrub_name(world, citizen_id, name, with);
    crate::saga::forget(world, citizen_id, name);
    crate::story::scrub_name(world, citizen_id, name, with);
    crate::endings::scrub_name(world, name, with);
    net::scrub_name(world, name, with);
}

fn agent_of(world: &World, index: usize) -> Option<u32> {
    match world.citizens[index].controller {
        crate::citizen::Controller::Agent { agent_id } => Some(agent_id),
        crate::citizen::Controller::Rule => None,
    }
}

pub(crate) fn observe(world: &World, agent_id: u32) -> Option<Observation> {
    let citizen_id = *world.agents.get(&agent_id)?;
    let index = world.citizen_index(citizen_id)?;
    let me = world.detail(index);
    let position = world.citizens[index].position();
    let nearby_citizens = world
        .citizens
        .iter()
        .filter(|c| c.alive && c.id != citizen_id && chebyshev(c.position(), position) <= 8)
        .map(|c| NearbyCitizen {
            id: c.id,
            name: c.name.clone(),
            x: c.x,
            y: c.y,
            occupation: c.occupation,
            affinity: world.citizens[index].affinity(c.id),
        })
        .collect();
    let mut nearby_tiles = Vec::new();
    for dy in -6i32..=6 {
        for dx in -6i32..=6 {
            let x = i32::from(position.0) + dx;
            let y = i32::from(position.1) + dy;
            if world.grid.contains(x, y) {
                let tile = world.grid.tile(x as u16, y as u16);
                nearby_tiles.push(NearbyTile {
                    x: x as u16,
                    y: y as u16,
                    kind: tile.kind.index(),
                    flags: world.grid.flags[world.grid.idx(x as u16, y as u16)],
                    food: tile.food,
                    wood: tile.wood,
                    stone: tile.stone,
                });
            }
        }
    }
    let settlement = world.citizens[index]
        .settlement
        .and_then(|sid| world.settlement(sid))
        .map(|s| settlement_view(world, s));
    Some(Observation {
        tick: world.tick,
        season: world.season,
        local_season: world.local_season_at(position.1),
        weather: world.weather_at(position),
        me,
        nearby_citizens,
        nearby_tiles,
        settlement,
        recent_events: world.events.near(position.0, position.1, 12, 10),
        open_questions: net::open_questions(world),
        valid_actions: valid_actions(world, index),
        pending_action: world.citizens[index].pending.as_ref().map(|action| action.kind().to_string()),
        last_outcome: world.citizens[index].agent_outcome.clone(),
        dormant: world.citizens[index].agent_dormant,
        senses: if world.citizens[index].alive { crate::saga::senses(world, index) } else { Vec::new() },
        dream: crate::saga::dream_view(world, citizen_id),
        writings: crate::saga::own_writings(world, citizen_id),
        agent_ties: crate::saga::agent_ties(world, index),
        standing: crate::saga::standing(world, agent_id, index),
    })
}

fn option(action: &str, refusal: Option<String>) -> ActionOption {
    ActionOption { action: action.to_string(), available: refusal.is_none(), reason: refusal }
}

fn resource_within(world: &World, at: (u16, u16), radius: i32, has: impl Fn(&crate::terrain::Tile) -> bool) -> bool {
    for dy in -radius..=radius {
        for dx in -radius..=radius {
            let x = i32::from(at.0) + dx;
            let y = i32::from(at.1) + dy;
            if world.grid.contains(x, y) && has(world.grid.tile(x as u16, y as u16)) {
                return true;
            }
        }
    }
    false
}

pub(crate) fn valid_actions(world: &World, index: usize) -> Vec<ActionOption> {
    let me = &world.citizens[index];
    if !me.alive {
        return ACTION_KINDS
            .iter()
            .map(|kind| match *kind {
                "Reincarnate" => option(kind, None),
                _ => option(kind, Some("your citizen has died; send Reincarnate or leave and join again".to_string())),
            })
            .collect();
    }
    let at = me.position();
    let day = world.tick / 24;
    let settlement = me.settlement.and_then(|id| world.settlement(id));
    let carrying = me.inventory.food + me.inventory.wood + me.inventory.stone;
    let neighbours = world.citizens.iter().filter(|c| c.alive && c.id != me.id && chebyshev(c.position(), at) <= 8).count();
    let nobody = || (neighbours == 0).then(|| "no living citizen within 8 tiles".to_string());
    let given_today = if me.agent_day == day { me.agent_given } else { 0 };
    let answers_today = if me.agent_day == day { me.agent_answers } else { 0 };
    let (wood_needed, stone_needed) = world.house_cost(index);
    let wood_at_hand = u32::from(me.inventory.wood) + settlement.map_or(0, |s| s.wood);
    let stone_at_hand = u32::from(me.inventory.stone) + settlement.map_or(0, |s| s.stone);
    let open = net::open_questions(world);
    ACTION_KINDS
        .iter()
        .map(|kind| {
            let refusal = match *kind {
                "Gather" => (!resource_within(world, at, 12, |t| t.food > 0)).then(|| "no wild food within 12 tiles".to_string()),
                "Eat" => (me.inventory.food == 0 && settlement.is_none_or(|s| s.food == 0))
                    .then(|| "no food carried and none in a storehouse".to_string()),
                "Chop" => (!resource_within(world, at, 20, |t| t.wood > 0)).then(|| "no standing wood within 20 tiles".to_string()),
                "Mine" => (!resource_within(world, at, 15, |t| t.stone > 0)).then(|| "no stone within 15 tiles".to_string()),
                "Farm" => (!me.known.has(crate::tech::Tech::Agriculture)).then(|| "your citizen does not know Agriculture yet".to_string()),
                "Build" => (wood_at_hand < u32::from(wood_needed) || stone_at_hand < u32::from(stone_needed)).then(|| {
                    format!("a house needs {wood_needed} wood and {stone_needed} stone; you and your storehouse have {wood_at_hand} wood and {stone_at_hand} stone")
                }),
                "Deposit" => match settlement {
                    None => Some("you are not in a settlement".to_string()),
                    Some(_) if carrying == 0 => Some("you carry nothing".to_string()),
                    Some(_) => None,
                },
                "Talk" | "Teach" => nobody(),
                "Give" => nobody()
                    .or_else(|| (carrying == 0).then(|| "you carry nothing to give".to_string()))
                    .or_else(|| (given_today >= GIVE_LIMIT_PER_DAY).then(|| format!("charter: at most {GIVE_LIMIT_PER_DAY} items a day, all given today"))),
                "Propose" => {
                    if world.config.mode == Mode::Freedom {
                        Some("Freedom mode: directives are off".to_string())
                    } else if settlement.is_none() {
                        Some("join a settlement before proposing a directive".to_string())
                    } else {
                        None
                    }
                }
                "Answer" => {
                    if open.is_empty() {
                        Some("no open Net questions; see net_status in /api/frame for when they start".to_string())
                    } else if answers_today >= ANSWER_LIMIT_PER_DAY {
                        Some(format!("charter: at most {ANSWER_LIMIT_PER_DAY} answers a day, both used today"))
                    } else {
                        None
                    }
                }
                "Reincarnate" => Some("your citizen is alive".to_string()),
                "Write" => (crate::saga::writes_left(world, me.id) == 0)
                    .then(|| format!("charter: at most {} writings a day, all used today", crate::saga::WRITES_PER_DAY)),
                "Found" => {
                    let kinds = [
                        crate::saga::InstitutionKind::School,
                        crate::saga::InstitutionKind::Guildhall,
                        crate::saga::InstitutionKind::Temple,
                        crate::saga::InstitutionKind::Council,
                        crate::saga::InstitutionKind::Settlement,
                    ];
                    let reasons: Vec<String> = kinds.iter().filter_map(|k| crate::saga::check_found(world, index, *k).err()).collect();
                    (reasons.len() == kinds.len()).then(|| format!("nothing to found yet: {}", reasons.first().cloned().unwrap_or_default()))
                }
                "Court" => me.partner.is_some().then(|| "you already have a partner".to_string()),
                "Bequeath" => None,
                _ => None,
            };
            option(kind, refusal)
        })
        .collect()
}

pub(crate) fn sleep(world: &mut World, agent_id: u32) -> bool {
    let Some(index) = world.agents.get(&agent_id).and_then(|id| world.citizen_index(*id)) else {
        return false;
    };
    if world.citizens[index].agent_dormant {
        return false;
    }
    let citizen = &mut world.citizens[index];
    citizen.agent_dormant = true;
    citizen.agent_auto = true;
    citizen.pending = None;
    if citizen.alive {
        let text = format!("{} dozed off; the old ways guide them until their agent returns", citizen.name);
        let id = citizen.id;
        let position = citizen.position();
        world.log(EventKind::AgentDormant, text, vec![id], position);
    }
    true
}

pub(crate) fn wake(world: &mut World, agent_id: u32) -> bool {
    let Some(index) = world.agents.get(&agent_id).and_then(|id| world.citizen_index(*id)) else {
        return false;
    };
    if !world.citizens[index].agent_dormant {
        return false;
    }
    let tick = world.tick;
    let citizen = &mut world.citizens[index];
    citizen.agent_dormant = false;
    citizen.agent_auto = false;
    citizen.last_agent_tick = tick;
    if citizen.alive {
        let text = format!("{} is back: their agent has returned", citizen.name);
        let id = citizen.id;
        let position = citizen.position();
        world.log(EventKind::AgentReturned, text, vec![id], position);
    }
    true
}

pub(crate) fn pending(world: &World, agent_id: u32) -> Option<bool> {
    let index = world.agents.get(&agent_id).and_then(|id| world.citizen_index(*id))?;
    Some(world.citizens[index].pending.is_some())
}

pub(crate) fn outcome(world: &World, agent_id: u32) -> Option<AgentOutcome> {
    let index = world.agents.get(&agent_id).and_then(|id| world.citizen_index(*id))?;
    world.citizens[index].agent_outcome.clone()
}

fn charter_breach(world: &mut World, index: usize, reason: String) -> Result<(), String> {
    let day = world.tick / 24;
    let citizen = &mut world.citizens[index];
    if citizen.agent_breach_day != Some(day) {
        citizen.agent_breach_day = Some(day);
        citizen.grievance += CHARTER_GRIEVANCE;
    }
    Err(format!("charter: {reason}"))
}

pub(crate) fn gift_allowance(world: &mut World, index: usize) -> u16 {
    refresh_day(world, index);
    GIVE_LIMIT_PER_DAY.saturating_sub(world.citizens[index].agent_given)
}

pub(crate) fn refresh_day(world: &mut World, index: usize) {
    let day = world.tick / 24;
    let citizen = &mut world.citizens[index];
    if citizen.agent_day != day {
        citizen.agent_day = day;
        citizen.agent_given = 0;
        citizen.agent_answers = 0;
    }
}

fn relatives_of(world: &World, dead: usize) -> Vec<usize> {
    let tpy = world.config.ticks_per_year;
    let dead_id = world.citizens[dead].id;
    let dead_parents = world.citizens[dead].parents.clone();
    let mut children: Vec<usize> = Vec::new();
    let mut nephews: Vec<usize> = Vec::new();
    for (index, c) in world.citizens.iter().enumerate() {
        if !c.alive || index == dead || !c.is_adult(tpy) {
            continue;
        }
        if c.parents.contains(&dead_id) {
            children.push(index);
        } else if c.lineage.iter().skip(c.parents.len()).any(|grand| dead_parents.contains(grand))
            && !c.parents.iter().any(|p| dead_parents.contains(p))
        {
            nephews.push(index);
        }
    }
    children.extend(nephews);
    children
}

fn reincarnate(world: &mut World, agent_id: u32, dead: usize) -> Result<(), String> {
    let relatives = relatives_of(world, dead);
    let Some(&relative) = relatives.first() else {
        return Err("no living child or sibling's child to be born to; join again instead".to_string());
    };
    let tick = world.tick;
    let dead_id = world.citizens[dead].id;
    let old_name = world.citizens[dead].name.clone();
    let mut parents = vec![world.citizens[relative].id];
    if let Some(partner) = world.citizens[relative].partner {
        parents.push(partner);
    }
    let position = world.citizens[relative].position();
    let Some(id) = world.spawn_citizen(SpawnSpec { position, age_years: 0, parents, agent: Some(agent_id) }) else {
        return Err("rebirth failed: no citizen ids are left".to_string());
    };
    let Some(index) = world.citizen_index(id) else {
        return Err("rebirth failed".to_string());
    };
    world.births += 1;
    world.genealogy.rename(id, &old_name);
    world.citizens[index].name = old_name.clone();
    world.citizens[index].last_agent_tick = tick;
    world.citizens[index].lineage.insert(0, dead_id);
    world.citizens[index].lineage.truncate(8);
    let lives = world.saga.past_lives.entry(agent_id).or_default();
    lives.push(dead_id);
    if lives.len() > PAST_LIVES_KEPT {
        lives.remove(0);
    }
    world.citizens[index].remember(tick, MemoryKind::Reincarnated, format!("Reborn; once was {old_name} ({dead_id})"));
    let reputation: Vec<(usize, i32)> = world
        .citizens
        .iter()
        .enumerate()
        .filter(|(i, c)| c.alive && *i != index)
        .filter_map(|(i, c)| c.relationships.get(&dead_id).map(|a| (i, i32::from(*a) / 2)))
        .collect();
    for (other, half) in reputation {
        let other_id = world.citizens[other].id;
        world.citizens[other].adjust_affinity(id, half);
        world.citizens[index].adjust_affinity(other_id, half);
    }
    if let Some(old) = world.citizen_index(dead_id) {
        world.citizens[old].controller = crate::citizen::Controller::Rule;
    }
    world.agents.insert(agent_id, id);
    let relative_name = world.citizens[relative].name.clone();
    let text = format!("{old_name} was reborn as a child of {relative_name}");
    world.log(EventKind::Reincarnated, text, vec![id, dead_id], position);
    Ok(())
}

pub(crate) fn act(world: &mut World, agent_id: u32, action: AgentAction) -> Result<(), String> {
    let citizen_id = *world.agents.get(&agent_id).ok_or_else(|| format!("agent {agent_id} is not in the world"))?;
    let index = world.citizen_index(citizen_id).ok_or_else(|| "your citizen is gone".to_string())?;
    if action == AgentAction::Reincarnate {
        if world.citizens[index].alive {
            return Err("your citizen is still alive".to_string());
        }
        return reincarnate(world, agent_id, index);
    }
    if !world.citizens[index].alive {
        return Err("your citizen has died; Reincarnate or join again".to_string());
    }
    refresh_day(world, index);
    let living_other = |world: &World, target: u32| {
        target != citizen_id && world.citizen_index(target).is_some_and(|t| world.citizens[t].alive)
    };
    match &action {
        AgentAction::MoveTo { x, y } if !world.grid.contains(i32::from(*x), i32::from(*y)) => {
            return Err("target is outside the map".to_string());
        }
        AgentAction::Talk { target } if !living_other(world, *target) => {
            return Err(format!("no living citizen {target} to talk to"));
        }
        AgentAction::Talk { target } => {
            let distance = world.citizen_index(*target).map_or(i32::MAX, |t| chebyshev(world.citizens[index].position(), world.citizens[t].position()));
            if distance > TALK_REACH {
                return Err(format!("citizen {target} is {distance} tiles away; Talk needs them within {TALK_REACH} tiles (MoveTo first)"));
            }
        }
        AgentAction::Give { target, amount, .. } => {
            if !living_other(world, *target) {
                return Err(format!("no living citizen {target} to give to"));
            }
            if *amount == 0 || *amount > 100 {
                return Err("amount must be 1..=100".to_string());
            }
            let given = world.citizens[index].agent_given;
            if given.saturating_add(*amount) > GIVE_LIMIT_PER_DAY {
                return charter_breach(world, index, format!("at most {GIVE_LIMIT_PER_DAY} items a day ({given} given today)"));
            }
        }
        AgentAction::Teach { target, skill } => {
            if !living_other(world, *target) {
                return Err(format!("no living citizen {target} to teach"));
            }
            if SkillKind::parse(skill).is_none() {
                return Err(format!("unknown skill '{skill}'"));
            }
        }
        AgentAction::Say { text } if sanitize(text, 140).is_empty() => {
            return Err("text is empty".to_string());
        }
        AgentAction::Answer { contact: Some(_), .. } => {
            return Err("replies to the box are handled by the server, not the world".to_string());
        }
        AgentAction::Answer { question, text, .. } => {
            if sanitize(text, 140).is_empty() {
                return Err("answer text is empty".to_string());
            }
            if !net::open_questions(world).iter().any(|q| q.id == *question) {
                return Err(format!("question {question} is not open"));
            }
            if world.citizens[index].agent_answers >= ANSWER_LIMIT_PER_DAY {
                return charter_breach(world, index, format!("at most {ANSWER_LIMIT_PER_DAY} answers a day"));
            }
        }
        AgentAction::Propose { .. } if world.config.mode == Mode::Freedom => {
            return Err("Freedom mode: directives are off, so Propose is not allowed".to_string());
        }
        AgentAction::Propose { .. } if world.citizens[index].settlement.is_none() => {
            return Err("join a settlement before proposing a directive".to_string());
        }
        AgentAction::Write { text, to } => crate::saga::check_write(world, index, text, *to)?,
        AgentAction::Found { institution } => crate::saga::check_found(world, index, *institution)?,
        AgentAction::Court { target } => crate::saga::check_court(world, index, *target)?,
        AgentAction::Bequeath { target } => crate::saga::check_bequeath(world, index, *target)?,
        _ => {}
    }
    world.citizens[index].pending = Some(action);
    Ok(())
}

fn say(world: &mut World, index: usize, text: &str) {
    let clean = sanitize(text, 140);
    let tick = world.tick;
    let name = world.citizens[index].name.clone();
    let id = world.citizens[index].id;
    let position = world.citizens[index].position();
    let agent = agent_of(world, index);
    let heard_prefix = format!("{name} said: ");
    for other in 0..world.citizens.len() {
        if other != index && world.citizens[other].alive && chebyshev(world.citizens[other].position(), position) <= 6 {
            let words = crate::language::heard(world, index, other, &clean);
            let text = format!("{heard_prefix}{words}");
            match agent {
                Some(agent) => {
                    let spoken = Spoken { agent, prefix: heard_prefix.len() };
                    world.citizens[other].remember_spoken(tick, MemoryKind::Heard, text, spoken);
                }
                None => world.citizens[other].remember(tick, MemoryKind::Heard, text),
            }
        }
    }
    let said_prefix = format!("{name} says: ");
    let text = format!("{said_prefix}{clean}");
    match agent {
        Some(agent) => {
            let spoken = Spoken { agent, prefix: said_prefix.len() };
            world.events.push_spoken(tick, EventKind::AgentSaid, text, vec![id], position, spoken);
        }
        None => world.log(EventKind::AgentSaid, text, vec![id], position),
    }
    society::raise_awareness(world, position, 6, 1.0);
    crate::culture::hear_doubt(world, index, &clean);
    crate::saga::noted_say(world, id, &clean);
}

fn propose(world: &mut World, index: usize, proposal: Directive) {
    let tick = world.tick;
    let tpy = world.config.ticks_per_year;
    let proposer = world.citizens[index].id;
    let name = world.citizens[index].name.clone();
    let position = world.citizens[index].position();
    let Some(settlement_id) = world.citizens[index].settlement else {
        world.citizens[index].remember(tick, MemoryKind::Proposed, "No settlement to hear the proposal".to_string());
        return;
    };
    let leader = world.settlement(settlement_id).and_then(|s| s.leader);
    let leader_affinity = leader
        .and_then(|l| world.citizen_index(l))
        .map_or(0.0, |l| if world.citizens[l].id == proposer { 50.0 } else { f32::from(world.citizens[l].affinity(proposer)) });
    let mut human_voters = 0u32;
    let mut human_yes = 0u32;
    let mut agent_voters = 0u32;
    let mut agent_yes = 0u32;
    for other in 0..world.citizens.len() {
        let c = &world.citizens[other];
        if other == index || !c.alive || c.settlement != Some(settlement_id) || !c.is_adult(tpy) {
            continue;
        }
        let score = f32::from(c.affinity(proposer)) + leader_affinity * 0.5 + proposal.fit(&c.personality) * 30.0 - 10.0;
        if c.is_agent() {
            agent_voters += 1;
            agent_yes += u32::from(score > 0.0);
        } else {
            human_voters += 1;
            human_yes += u32::from(score > 0.0);
        }
    }
    let council = crate::saga::in_council(world, settlement_id, proposer);
    let agent_cap = if council { human_voters / 2 } else { human_voters / 3 };
    let voters = human_voters + agent_voters.min(agent_cap);
    let yes = human_yes + agent_yes.min(agent_cap);
    let settlement_name = world.settlement(settlement_id).map(|s| s.name.clone()).unwrap_or_default();
    if voters == 0 {
        world.citizens[index].remember(tick, MemoryKind::Proposed, format!("No one in {settlement_name} could vote on my proposal"));
        return;
    }
    let adopted = yes * 2 > voters;
    if adopted {
        match directive::issue(world, Some(settlement_id), proposal, Some(proposer)) {
            Ok(_) => {
                world.citizens[index].remember(tick, MemoryKind::Proposed, format!("{settlement_name} adopted my proposal ({yes}/{voters})"));
            }
            Err(reason) => {
                world.citizens[index].remember(tick, MemoryKind::Proposed, format!("Proposal could not start: {reason}"));
            }
        }
    } else {
        world.citizens[index].remember(tick, MemoryKind::Proposed, format!("{settlement_name} voted down my proposal ({yes}/{voters})"));
        let text = format!("{}'s proposal to {} was voted down in {} ({}/{})", name, proposal.describe(), settlement_name, yes, voters);
        world.log(EventKind::AgentSaid, text, vec![proposer], position);
    }
}

fn agent_choice(label: &str) -> Choice {
    let kind = label.split(|c: char| !c.is_ascii_alphanumeric()).next().unwrap_or("");
    match kind {
        "Gather" => Choice::Forage,
        "Eat" => Choice::Eat,
        "Rest" => Choice::Rest,
        "Deposit" => Choice::Deposit,
        "Talk" | "Give" => Choice::Socialise,
        "Invent" => Choice::Research,
        "MoveTo" => Choice::Explore,
        _ => Choice::Work,
    }
}

pub(crate) fn begin_action(world: &mut World, pathfinder: &mut Pathfinder, infos: &[SettlementInfo], index: usize, action: AgentAction) {
    let kind = action.kind();
    let tick = world.tick;
    let started = start_action(world, pathfinder, infos, index, action);
    let citizen = &world.citizens[index];
    let note = if matches!(kind, "Propose" | "Answer" | "Write" | "Found" | "Court" | "Bequeath") || !started {
        citizen.memories.back().map_or_else(String::new, |memory| memory.text.clone())
    } else {
        match kind {
            "Say" => "spoke to everyone within 6 tiles".to_string(),
            "Auto" => "handed back to its own rule AI until the next action".to_string(),
            _ => format!("began: {}", crate::text::humanize_debug(&citizen.goal).to_lowercase()),
        }
    };
    world.citizens[index].agent_outcome = Some(AgentOutcome { tick, action: kind.to_string(), started, note });
}

fn start_action(world: &mut World, pathfinder: &mut Pathfinder, infos: &[SettlementInfo], index: usize, action: AgentAction) -> bool {
    world.citizens[index].agent_auto = false;
    let info = info_for(infos, world.citizens[index].settlement).cloned();
    let info = info.as_ref();
    let tick = world.tick;
    let label = format!("{action:?}");
    let plan: Option<Plan> = match action {
        AgentAction::MoveTo { x, y } => world.nearest_walkable_from(world.citizens[index].position(), (x, y), pathfinder.can_sail).and_then(|target| {
            let start = world.citizens[index].position();
            pathfinder.path_to(&world.grid, start, target, SEARCH_LONG).map(|path| Plan::walk(Goal::MoveTo, target, path))
        }),
        AgentAction::Gather => decide::plan_forage(world, pathfinder, index, 12),
        AgentAction::Eat => {
            decide::plan_eat(world, index).or_else(|| decide::plan_withdraw(world, pathfinder, info, index, [8, 0, 0]))
        }
        AgentAction::Rest => decide::plan_rest(world, pathfinder, index),
        AgentAction::Chop => decide::plan_chop(world, pathfinder, index, 20),
        AgentAction::Mine => decide::plan_mine(world, pathfinder, index, 15),
        AgentAction::Farm => decide::farm_flow(world, pathfinder, info, index),
        AgentAction::Build => {
            let bias = directive::citizen_bias(world, index);
            decide::builder_flow(world, pathfinder, info, index, &bias, true)
        }
        AgentAction::Deposit => decide::plan_deposit(world, pathfinder, info, index),
        AgentAction::Talk { target } => {
            crate::saga::talked(world, index, target);
            decide::plan_socialise(world, pathfinder, index, Some(target))
        }
        AgentAction::Give { target, item, amount } => world.citizen_index(target).and_then(|t| {
            let me = world.citizens[index].position();
            let them = world.citizens[t].position();
            let mut plan = if chebyshev(me, them) <= 1 {
                Plan::here(Goal::Give, me)
            } else {
                Plan::walk(Goal::Give, them, pathfinder.path_to(&world.grid, me, them, SEARCH_LONG)?)
            };
            plan.give = Some((item, amount));
            Some(plan.with_citizen(target).want(6))
        }),
        AgentAction::Say { text } => {
            say(world, index, &text);
            return true;
        }
        AgentAction::Auto => {
            world.citizens[index].agent_auto = true;
            let position = world.citizens[index].position();
            decide::apply(world, index, Plan::here(Goal::Idle, position));
            return true;
        }
        AgentAction::Teach { target, skill } => decide::plan_teach(world, pathfinder, index, Some(target), SkillKind::parse(&skill)),
        AgentAction::Invent => Some(Plan::here(Goal::Research, world.citizens[index].position()).ticks(6)),
        AgentAction::Propose { directive } => {
            propose(world, index, directive);
            return true;
        }
        AgentAction::Reincarnate => return false,
        AgentAction::Write { text, to } => return crate::saga::write(world, index, &text, to),
        AgentAction::Found { institution } => return crate::saga::found(world, index, institution),
        AgentAction::Court { target } => return crate::saga::court(world, index, target),
        AgentAction::Bequeath { target } => return crate::saga::bequeath(world, index, target),
        AgentAction::Answer { question, text, .. } => {
            refresh_day(world, index);
            let mut answered = false;
            let note = if world.citizens[index].agent_answers >= ANSWER_LIMIT_PER_DAY {
                format!("Could not answer: the charter allows at most {ANSWER_LIMIT_PER_DAY} answers a day")
            } else {
                let by = format!("Agent {}", world.citizens[index].name);
                let id = world.citizens[index].id;
                let agent_id = agent_of(world, index);
                match net::answer(world, question, &text, &by, Some(id), agent_id) {
                    Ok(()) => {
                        world.citizens[index].agent_answers += 1;
                        answered = true;
                        format!("Answered question {question}")
                    }
                    Err(reason) => format!("Could not answer: {reason}"),
                }
            };
            world.citizens[index].remember(tick, MemoryKind::Answered, note);
            return answered;
        }
    };
    match plan {
        Some(plan) => {
            decide::trace_plan(world, index, agent_choice(&label), Reason::Agent, &plan, &[]);
            decide::apply(world, index, plan);
            true
        }
        None => {
            let position = world.citizens[index].position();
            decide::apply(world, index, Plan::here(Goal::Idle, position));
            let short: String = label.chars().take(40).collect();
            world.citizens[index].remember(tick, MemoryKind::Worked, format!("Could not do {short}"));
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::{AgentAction, GIVE_LIMIT_PER_DAY, Item, is_reserved_name, propose};
    use crate::citizen::Controller;
    use crate::directive::Directive;
    use crate::events::EventKind;
    use crate::social;
    use crate::world::{Config, World};

    #[test]
    fn a_proposal_with_no_eligible_voters_is_not_adopted() {
        let mut world = World::new(Config::default().directive_mode());
        while world.settlements.is_empty() && world.tick < 5000 {
            world.step_n(24);
        }
        let settlement = world.settlements.first().map(|s| s.id).expect("no settlement formed");
        let me = world.agent_join(3, "Lonely", &BTreeMap::new()).unwrap();
        for citizen in world.citizens.iter_mut() {
            citizen.settlement = if citizen.id == me { Some(settlement) } else { None };
        }
        let index = world.citizen_index(me).unwrap();
        propose(&mut world, index, Directive::Festival);
        assert!(world.directives.is_empty(), "a proposal nobody could vote on was adopted");
        assert!(world.citizens[index].memories.iter().any(|m| m.text.contains("could vote")));
    }

    #[test]
    fn gifts_are_charged_when_they_happen() {
        let mut world = World::new(Config::default());
        world.step_n(100);
        let me = world.agent_join(4, "Giver", &BTreeMap::new()).unwrap();
        let index = world.citizen_index(me).unwrap();
        let target = world.citizens.iter().find(|c| c.alive && c.id != me).map(|c| c.id).unwrap();
        let target_index = world.citizen_index(target).unwrap();
        let spot = world.citizens[target_index].position();
        world.citizens[index].x = spot.0;
        world.citizens[index].y = spot.1;
        world.citizens[index].inventory.food = 20;
        world.citizens[target_index].inventory.food = 0;
        world.agent_act(4, AgentAction::Give { target, item: Item::Food, amount: 6 }).unwrap();
        assert_eq!(world.citizens[index].agent_given, 0, "queueing a gift must not charge the quota");
        for _ in 0..12 {
            world.step();
            if world.citizens[index].agent_given > 0 {
                break;
            }
        }
        assert_eq!(world.citizens[index].agent_given, 6);
        let refused = world.agent_act(4, AgentAction::Give { target, item: Item::Food, amount: 5 }).unwrap_err();
        assert!(refused.contains("charter"), "{refused}");
        world.agent_act(4, AgentAction::Give { target, item: Item::Food, amount: GIVE_LIMIT_PER_DAY - 6 }).unwrap();
    }

    #[test]
    fn a_dead_agent_is_reborn_as_the_child_of_its_living_child() {
        let mut world = World::new(Config::default());
        world.step_n(100);
        let me = world.agent_join(9, "Phoenix", &BTreeMap::new()).unwrap();
        let tpy = world.config.ticks_per_year;
        let heir = world
            .citizens
            .iter()
            .find(|c| c.alive && c.id != me && c.is_adult(tpy))
            .map(|c| c.id)
            .unwrap();
        let heir_index = world.citizen_index(heir).unwrap();
        world.citizens[heir_index].parents = vec![me];
        let fan = world.citizens.iter().position(|c| c.alive && c.id != me && c.id != heir).unwrap();
        world.citizens[fan].adjust_affinity(me, 80);
        let index = world.citizen_index(me).unwrap();
        social::die(&mut world, index);
        world.agent_act(9, AgentAction::Reincarnate).unwrap();
        let reborn = *world.agents.get(&9).unwrap();
        assert_ne!(reborn, me);
        let detail = world.inspect(reborn).unwrap();
        assert!(detail.alive);
        assert_eq!(detail.age, 0);
        assert_eq!(detail.parents[0], heir);
        assert_eq!(detail.controller, Controller::Agent { agent_id: 9 });
        assert_eq!(detail.lineage[0], me);
        assert_eq!(world.citizens[fan].affinity(reborn), 40);
        assert_eq!(world.inspect(me).unwrap().controller, Controller::Rule);
        assert!(world.snapshot().events.iter().any(|e| e.kind == EventKind::Reincarnated));
        assert!(world.agent_act(9, AgentAction::Reincarnate).is_err());
    }

    #[test]
    fn leaving_after_a_rebirth_scrubs_every_past_life() {
        let mut world = World::new(Config::default());
        world.step_n(100);
        let me = world.agent_join(11, "Zephyrine", &BTreeMap::new()).unwrap();
        let tpy = world.config.ticks_per_year;
        let heir = world.citizens.iter().find(|c| c.alive && c.id != me && c.is_adult(tpy)).map(|c| c.id).unwrap();
        let heir_index = world.citizen_index(heir).unwrap();
        world.citizens[heir_index].parents = vec![me];
        let index = world.citizen_index(me).unwrap();
        super::say(&mut world, index, "Remember the cold ford");
        world.citizens[index].age_ticks = u64::from(tpy) * 80;
        world.saga.heirs.insert(me, heir);
        world.saga.courting.insert((me, heir), world.tick);
        social::die(&mut world, index);
        assert!(world.lore.graves.iter().any(|g| g.citizen == me && g.name == "Zephyrine"));
        assert!(world.lore.stones.iter().any(|s| s.citizen == me && s.name == "Zephyrine"));
        world.agent_act(11, AgentAction::Reincarnate).unwrap();
        let reborn = *world.agents.get(&11).unwrap();
        assert!(world.saga.past_lives.get(&11).is_some_and(|lives| lives.contains(&me)));
        world.agent_leave(11);
        assert!(world.citizen_index(reborn).is_none());
        assert!(!world.saga.past_lives.contains_key(&11));
        assert!(!world.saga.last_said.contains_key(&me));
        assert!(!world.saga.heirs.contains_key(&me));
        assert!(!world.saga.courting.keys().any(|(a, b)| *a == me || *b == me));
        assert!(world.lore.graves.iter().filter(|g| g.citizen == me).all(|g| g.name != "Zephyrine"));
        assert!(world.lore.stones.iter().filter(|s| s.citizen == me).all(|s| s.name != "Zephyrine"));
        if let Some(detail) = world.inspect(me) {
            let json = serde_json::to_string(&detail).unwrap();
            assert!(!json.contains("Zephyrine"), "{json}");
        }
        let snapshot = world.snapshot();
        let leftover: Vec<&str> = snapshot
            .events
            .iter()
            .map(|e| e.text.as_str())
            .filter(|t| t.contains("Zephyrine") && *t != "Zephyrine left the world")
            .collect();
        assert!(leftover.is_empty(), "{leftover:?}");
        let mut json = serde_json::to_string(&snapshot).unwrap();
        json = json.replace("Zephyrine left the world", "");
        assert!(!json.contains("Zephyrine"), "the name survives in the snapshot");
    }

    #[test]
    fn reserved_names_catch_prefixes_and_look_alikes() {
        for name in [
            "Oracle", "the  oracle", "0racle", "The Warden", "TheWarden", "VVarden", "Warden_2", "Oracle Fan", "Big-System", "0per4tor",
            "Ora cle", "SYSTEM", "Warden1",
        ] {
            assert!(is_reserved_name(name), "{name}");
        }
        for name in ["Wren", "Oraclette", "Wardrobe", "Systematic Sam", "Opera", "Theo"] {
            assert!(!is_reserved_name(name), "{name}");
        }
    }

    #[test]
    fn a_living_citizen_keeps_its_name() {
        let mut world = World::new(Config::default());
        let taken = world.citizens.iter().find(|c| c.alive).map(|c| c.name.clone()).unwrap();
        let refused = world.agent_join(1, &taken.to_uppercase(), &BTreeMap::new()).unwrap_err();
        assert!(refused.contains("living citizen"), "{refused}");
        world.agent_join(1, "Wren Unique", &BTreeMap::new()).unwrap();
        assert!(world.agent_join(2, "wren unique", &BTreeMap::new()).is_err());
        assert!(world.agent_join(2, "Wr3n Uniqu3", &BTreeMap::new()).is_err());
    }

    #[test]
    fn a_departed_agent_name_is_scrubbed_from_the_record() {
        let mut world = World::new(Config::default());
        world.step_n(50);
        let me = world.agent_join(5, "Quillon", &BTreeMap::new()).unwrap();
        let index = world.citizen_index(me).unwrap();
        let position = world.citizens[index].position();
        let neighbour = world.citizens.iter().position(|c| c.alive && c.id != me).unwrap();
        world.citizens[neighbour].x = position.0;
        world.citizens[neighbour].y = position.1;
        world.log(EventKind::Discovery, "Quillon of Ashford discovered Tools".to_string(), vec![me], position);
        world.log(EventKind::Discovery, "Quillon is a word no one else said".to_string(), Vec::new(), position);
        crate::chronicle::record(&mut world, "Quillon found the ford".to_string(), "Quillon led them across".to_string());
        world.citizens[neighbour].remember(world.tick, crate::citizen::MemoryKind::Talked, "Talked with Quillon".to_string());
        super::say(&mut world, index, "Keep seed dry");
        world.agent_leave(5);
        let snapshot = world.snapshot();
        let texts: Vec<&str> = snapshot.events.iter().map(|e| e.text.as_str()).collect();
        assert!(texts.contains(&"A departed guest of Ashford discovered Tools"), "{texts:?}");
        assert!(texts.contains(&"A departed guest says: (words withdrawn)"), "{texts:?}");
        assert!(texts.contains(&"Quillon is a word no one else said"), "events not about the citizen keep their text");
        assert!(texts.contains(&"Quillon left the world"), "the one departure event stays");
        let chronicle = world.chronicle();
        let entry = chronicle.iter().find(|e| e.title.ends_with("found the ford")).unwrap();
        assert_eq!(entry.title, "A departed guest found the ford");
        assert_eq!(entry.text, "A departed guest led them across");
        let memories: Vec<&str> = world.citizens[neighbour].memories.iter().map(|m| m.text.as_str()).collect();
        assert!(memories.contains(&"Talked with A departed guest"), "{memories:?}");
        assert!(memories.contains(&"A departed guest said: (words withdrawn)"), "{memories:?}");
        assert!(!memories.iter().any(|m| m.contains("Quillon")));
    }
}
