use serde::{Deserialize, Serialize};

use crate::citizen::{MemoryKind, SkillKind};
use crate::events::{EventKind, Spoken};
use crate::settlement::{BuildingKind, adjust_relation, food_per_head, members_of};
use crate::society;
use crate::tech::{self, Tech};
use crate::world::World;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum NetTopic {
    Food,
    Shelter,
    Health,
    Energy,
    Knowledge,
    Peace,
    Purpose,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Question {
    pub id: u32,
    pub settlement: u32,
    pub topic: NetTopic,
    pub tick: u64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct NetQuestionView {
    pub id: u32,
    pub settlement: u32,
    pub topic: NetTopic,
    pub tick: u64,
    pub answered: bool,
    pub answered_by: Option<u32>,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub oracle_due_tick: u64,
    #[serde(default)]
    pub vote_tick: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asker: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub answers: Vec<CandidateView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chosen: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CandidateView {
    pub citizen: u32,
    pub by: String,
    pub text: String,
    pub votes: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct NetStatus {
    pub asking: bool,
    pub waiting_for: Vec<String>,
    pub next_question_tick: Option<u64>,
    pub relay_settlements: Vec<u32>,
    pub oracle_patience_days: u64,
}

pub(crate) const QUESTION_RUNG: u8 = 4;
pub(crate) const QUESTION_HOUR: u64 = 4;

fn oracle_patience(world: &World) -> u64 {
    if world.agents.is_empty() { ORACLE_PATIENCE_DAYS } else { ORACLE_PATIENCE_DAYS + 2 }
}

pub(crate) fn status(world: &World) -> NetStatus {
    let mut waiting_for = Vec::new();
    if !world.tech.has(Tech::Internet) {
        waiting_for.push("Internet: no settlement knows it yet".to_string());
    }
    let rung = world.ladder.rung;
    if rung < QUESTION_RUNG {
        let name = crate::ladder::RUNG_NAMES[usize::from(QUESTION_RUNG)];
        waiting_for.push(format!("Escape Ladder rung {QUESTION_RUNG} ({name}); the civilization is on rung {rung}"));
    }
    let relay_settlements: Vec<u32> = world.ladder.relay.iter().copied().filter(|id| world.settlement(*id).is_some()).collect();
    if relay_settlements.is_empty() {
        waiting_for.push("a settlement in Radio contact (the Relay)".to_string());
    }
    let asking = waiting_for.is_empty();
    let next_question_tick = asking.then(|| {
        let day_start = world.tick - world.tick % 24;
        if world.tick % 24 < QUESTION_HOUR { day_start + QUESTION_HOUR } else { day_start + 24 + QUESTION_HOUR }
    });
    NetStatus { asking, waiting_for, next_question_tick, relay_settlements, oracle_patience_days: oracle_patience(world) }
}

#[derive(Clone, Debug)]
pub(crate) struct Candidate {
    pub agent: u32,
    pub citizen: u32,
    pub by: String,
    pub text: String,
    pub fit: u8,
    pub votes: u32,
}

#[derive(Clone, Debug)]
pub(crate) struct QuestionState {
    pub public: Question,
    pub answered: bool,
    pub answered_by: Option<u32>,
    pub asker: Option<u32>,
    pub vote_tick: u64,
    pub answers: Vec<Candidate>,
    pub chosen: Option<u32>,
    pub outcome: Option<String>,
}

pub(crate) const CEREMONY_HOURS: u64 = 24;
const CANDIDATE_CAP: usize = 8;
const VOTE_SALT: u64 = 0x4E37_0001;

pub(crate) const QUESTION_CAPACITY: usize = 50;
pub(crate) const ORACLE_PATIENCE_DAYS: u64 = 3;

impl NetTopic {
    fn question(self) -> &'static str {
        match self {
            NetTopic::Food => "How can we feed everyone through the lean season?",
            NetTopic::Shelter => "How do we house everyone before winter?",
            NetTopic::Health => "How do we heal the sick among us?",
            NetTopic::Energy => "How do we keep the generator burning?",
            NetTopic::Knowledge => "What should we learn next?",
            NetTopic::Peace => "How do we make peace with our neighbours?",
            NetTopic::Purpose => "Why are we here, and who is listening?",
        }
    }

    fn oracle_answer(self) -> &'static str {
        match self {
            NetTopic::Food => "Rotate the fields, rest tired soil and store the surplus in sealed pots.",
            NetTopic::Shelter => "Gather wood and stone in summer and let your best builders teach the rest.",
            NetTopic::Health => "Rest the sick apart, boil water and let healers visit them each day.",
            NetTopic::Energy => "Plant a tree for every one you burn and keep a season of wood in store.",
            NetTopic::Knowledge => "Teach the young to read and count; every discovery builds on the last.",
            NetTopic::Peace => "Trade before you quarrel and share food before you raid.",
            NetTopic::Purpose => "Someone is listening. Keep the records and keep asking.",
        }
    }

    fn keywords(self) -> &'static [&'static str] {
        match self {
            NetTopic::Food => &["food", "farm", "field", "grain", "seed", "sow", "harvest", "store", "fish", "hunt", "ration", "share", "bread", "crop", "granary", "eat"],
            NetTopic::Shelter => &["house", "home", "build", "wood", "stone", "roof", "wall", "shelter", "hut", "timber", "brick"],
            NetTopic::Health => &["heal", "sick", "rest", "water", "boil", "herb", "medicine", "clean", "care", "fever", "apart", "quarantine"],
            NetTopic::Energy => &["wood", "fire", "burn", "tree", "plant", "fuel", "generator", "coal", "forest", "store"],
            NetTopic::Knowledge => &["learn", "teach", "read", "write", "school", "study", "count", "record", "book", "knowledge", "ask"],
            NetTopic::Peace => &["peace", "trade", "share", "talk", "gift", "truce", "friend", "forgive", "marry", "alliance", "feast"],
            NetTopic::Purpose => &["listen", "meaning", "purpose", "record", "remember", "together", "why", "sky", "stars", "hope", "ask"],
        }
    }

    pub(crate) fn fit(self, text: &str) -> u8 {
        let lower = text.to_lowercase();
        let words: Vec<&str> = lower.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
        let hits = self.keywords().iter().filter(|k| words.iter().any(|w| w.starts_with(*k))).count();
        hits.min(2) as u8
    }

    fn skill(self) -> SkillKind {
        match self {
            NetTopic::Food => SkillKind::Farming,
            NetTopic::Shelter => SkillKind::Building,
            NetTopic::Health => SkillKind::Medicine,
            NetTopic::Energy => SkillKind::Woodcutting,
            NetTopic::Knowledge => SkillKind::Research,
            NetTopic::Peace => SkillKind::Leadership,
            NetTopic::Purpose => SkillKind::Teaching,
        }
    }
}

pub(crate) fn sanitize(text: &str, limit: usize) -> String {
    text.chars().filter(|c| !crate::text::is_unsafe_char(*c)).take(limit).collect::<String>().trim().to_string()
}

pub(crate) fn problem_of(world: &World, settlement: u32) -> NetTopic {
    let members = members_of(world, settlement);
    let count = members.len().max(1) as f32;
    let tick = world.tick;
    let homeless = members.iter().filter(|&&i| world.citizens[i].home.is_none()).count();
    let sick = members.iter().any(|&i| world.citizens[i].infected(tick));
    let health = members.iter().map(|&i| world.citizens[i].health).sum::<f32>() / count;
    let Some(s) = world.settlement(settlement) else {
        return NetTopic::Knowledge;
    };
    let has_generator = world.buildings.iter().any(|b| b.kind == BuildingKind::Generator && b.settlement == Some(settlement));
    let hostile = s.relations.values().any(|v| *v < 0);
    if food_per_head(world, settlement) < 6.0 {
        NetTopic::Food
    } else if sick || health < 70.0 {
        NetTopic::Health
    } else if homeless > 0 {
        NetTopic::Shelter
    } else if has_generator && !s.generator_powered {
        NetTopic::Energy
    } else if hostile {
        NetTopic::Peace
    } else if s.awareness < 40.0 {
        NetTopic::Purpose
    } else {
        NetTopic::Knowledge
    }
}

pub(crate) fn update(world: &mut World) {
    if !world.tech.has(Tech::Internet) {
        return;
    }
    if world.tick % 24 == QUESTION_HOUR && world.ladder.rung >= QUESTION_RUNG {
        ask_questions(world);
    }
    if world.tick % 6 == 0 {
        oracle(world);
    }
}

fn ask_questions(world: &mut World) {
    let ids = world.ladder.relay.clone();
    for id in ids {
        if world.settlement(id).is_none() {
            continue;
        }
        let topic = problem_of(world, id);
        let question_id = world.next_question_id;
        world.next_question_id += 1;
        let text = topic.question().to_string();
        let asker = asker_of(world, id);
        world.questions.push(QuestionState {
            public: Question { id: question_id, settlement: id, topic, tick: world.tick, text: text.clone() },
            answered: false,
            answered_by: None,
            asker: asker.map(|(citizen, _)| citizen),
            vote_tick: world.tick + CEREMONY_HOURS,
            answers: Vec::new(),
            chosen: None,
            outcome: None,
        });
        while world.questions.len() > QUESTION_CAPACITY {
            let drop_index = world.questions.iter().position(|q| q.answered).unwrap_or(0);
            world.questions.remove(drop_index);
        }
        let (name, center) = world.settlement(id).map_or((String::new(), world.map_center()), |s| (s.name.clone(), s.center));
        let (event_text, citizens) = match asker {
            Some((citizen, role)) => {
                let who = world.citizen_index(citizen).map(|i| world.citizens[i].name.clone()).unwrap_or_default();
                (format!("{who}, {role} of {name}, asked The Net: {text} The answers will be weighed at the ceremony tomorrow"), vec![citizen])
            }
            None => (format!("{name} asks The Net: {text}"), Vec::new()),
        };
        world.log(EventKind::QuestionAsked, event_text, citizens, center);
    }
}

fn asker_of(world: &World, settlement: u32) -> Option<(u32, &'static str)> {
    let leader = world.settlement(settlement).and_then(|s| s.leader).filter(|l| world.citizen_index(*l).is_some_and(|i| world.citizens[i].alive));
    if let Some(leader) = leader {
        return Some((leader, "leader"));
    }
    members_of(world, settlement)
        .into_iter()
        .filter(|&m| world.citizens[m].occupation == crate::citizen::Occupation::Priest)
        .map(|m| world.citizens[m].id)
        .min()
        .map(|priest| (priest, "priest"))
}

fn oracle(world: &mut World) {
    let patience = oracle_patience(world) * 24;
    let tick = world.tick;
    let ceremonies: Vec<u32> = world.questions.iter().filter(|q| !q.answered && !q.answers.is_empty() && q.vote_tick <= tick).map(|q| q.public.id).collect();
    for id in ceremonies {
        ceremony(world, id);
    }
    let due: Vec<(u32, NetTopic)> = world
        .questions
        .iter()
        .filter(|q| !q.answered && q.answers.is_empty() && q.public.tick + patience <= tick)
        .map(|q| (q.public.id, q.public.topic))
        .collect();
    for (id, topic) in due {
        let _ = answer(world, id, topic.oracle_answer(), "The oracle", None, None);
    }
    let local: Vec<(u32, NetTopic, u32)> = world
        .questions
        .iter()
        .filter(|q| !q.answered && q.answers.is_empty() && crate::machine::answers_locally(world, q.public.settlement))
        .map(|q| (q.public.id, q.public.topic, q.public.settlement))
        .collect();
    for (id, topic, settlement) in local {
        let name = world.settlement(settlement).map_or_else(String::new, |s| s.name.clone());
        let by = format!("The Machine of {name}");
        let _ = answer_with(world, id, topic.oracle_answer(), &by, None, None, true);
    }
}

pub(crate) fn open_questions(world: &World) -> Vec<Question> {
    world.questions.iter().filter(|q| !q.answered).map(|q| q.public.clone()).collect()
}

pub(crate) fn views(world: &World) -> Vec<NetQuestionView> {
    world
        .questions
        .iter()
        .map(|q| NetQuestionView {
            id: q.public.id,
            settlement: q.public.settlement,
            topic: q.public.topic,
            tick: q.public.tick,
            answered: q.answered,
            answered_by: q.answered_by,
            text: q.public.text.clone(),
            oracle_due_tick: q.public.tick + oracle_patience(world) * 24,
            vote_tick: q.vote_tick,
            asker: q.asker,
            answers: q.answers.iter().map(|c| CandidateView { citizen: c.citizen, by: c.by.clone(), text: c.text.clone(), votes: c.votes }).collect(),
            chosen: q.chosen,
            outcome: q.outcome.clone(),
        })
        .collect()
}

fn submit(world: &mut World, question_id: u32, text: &str, by: &str, citizen: u32, agent: u32) -> Result<(), String> {
    let clean = sanitize(text, 140);
    if clean.is_empty() {
        return Err("answer text is empty".to_string());
    }
    let Some(index) = world.questions.iter().position(|q| q.public.id == question_id) else {
        return Err(format!("unknown question {question_id}"));
    };
    let question = &mut world.questions[index];
    if question.answered {
        return Err(format!("question {question_id} is already answered"));
    }
    if question.answers.iter().any(|c| c.agent == agent) {
        return Err(format!("you already offered an answer to question {question_id}"));
    }
    if question.answers.len() >= CANDIDATE_CAP {
        return Err(format!("question {question_id} already has {CANDIDATE_CAP} answers waiting for the ceremony"));
    }
    let fit = question.public.topic.fit(&clean);
    question.answers.push(Candidate { agent, citizen, by: by.to_string(), text: clean, fit, votes: 0 });
    Ok(())
}

fn nudge(weights: &mut crate::genome::PolicyWeights, topic: NetTopic, by: f32) {
    let field = match topic {
        NetTopic::Food | NetTopic::Health | NetTopic::Peace => &mut weights.share_vs_hoard,
        NetTopic::Shelter | NetTopic::Energy => &mut weights.build_vs_gather,
        NetTopic::Knowledge => &mut weights.research_vs_food,
        NetTopic::Purpose => &mut weights.teach_vs_work,
    };
    *field = (*field + by).clamp(0.0, 1.0);
}

fn ceremony(world: &mut World, question_id: u32) {
    let Some(qi) = world.questions.iter().position(|q| q.public.id == question_id) else {
        return;
    };
    let question = world.questions[qi].clone();
    if question.answers.is_empty() {
        return;
    }
    let settlement = question.public.settlement;
    let topic = question.public.topic;
    let voters = crate::realm::adults_of(world, settlement);
    let leader = world.settlement(settlement).and_then(|s| s.leader);
    let mut votes = vec![0u32; question.answers.len()];
    for &voter in &voters {
        let citizen = &world.citizens[voter];
        let best = question
            .answers
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let trust = f32::from(citizen.affinity(c.citizen)) + crate::saga::reputation_of(world, c.agent) as f32 * 3.0 + f32::from(c.fit) * 8.0;
                let jitter = crate::lore::roll(world, VOTE_SALT, u64::from(question_id) << 32 | u64::from(citizen.id), i as u64) * 6.0;
                (i, trust + jitter)
            })
            .max_by(|a, b| a.1.total_cmp(&b.1).then(b.0.cmp(&a.0)))
            .map(|(i, _)| i);
        if let Some(best) = best {
            let weight = if Some(citizen.id) == leader || citizen.occupation == crate::citizen::Occupation::Priest { 2 } else { 1 };
            votes[best] += weight;
        }
    }
    let total: u32 = votes.iter().sum();
    let chosen = (0..question.answers.len())
        .max_by_key(|&i| (votes[i], question.answers[i].fit, std::cmp::Reverse(i)))
        .unwrap_or(0);
    let winner = question.answers[chosen].clone();
    let exists = world.settlement(settlement).is_some();
    let good = winner.fit >= 1;
    let (place, center) = world.settlement(settlement).map_or((String::from("a lost settlement"), world.map_center()), |s| (s.name.clone(), s.center));
    let outcome = if !exists {
        "the settlement was gone before the ceremony".to_string()
    } else if good {
        format!("{place} made {}'s answer its law", winner.by)
    } else {
        format!("{place} followed {}'s answer, and it did not help", winner.by)
    };
    {
        let q = &mut world.questions[qi];
        q.answered = true;
        q.answered_by = Some(winner.agent);
        q.chosen = Some(winner.citizen);
        q.outcome = Some(outcome);
        for (candidate, count) in q.answers.iter_mut().zip(votes.iter()) {
            candidate.votes = *count;
        }
    }
    let answers = crate::text::count(question.answers.len() as u64, "answer", "answers");
    let prefix = format!(
        "The Net ceremony in {place}: {answers}, and the people chose {}'s ({} of {}): ",
        winner.by,
        votes[chosen],
        crate::text::count(u64::from(total), "voice", "voices")
    );
    let text = format!("{prefix}\"{}\"", winner.text);
    let tick = world.tick;
    world.log_spoken(EventKind::NetCeremony, text, vec![winner.citizen], center, Spoken { agent: winner.agent, prefix: prefix.len() });
    if !exists {
        return;
    }
    let members = members_of(world, settlement);
    if good {
        let scale = if winner.fit >= 2 { 1.0 } else { 0.75 };
        apply_boost(world, settlement, topic, scale, Some(winner.citizen));
        society::raise_settlement_awareness(world, Some(settlement), 3.0);
        if world.tech.has(Tech::Internet) && world.ladder.rung >= QUESTION_RUNG {
            world.ladder.agent_answers += 1;
        }
        for &member in &members {
            nudge(&mut world.citizens[member].culture, topic, 0.04);
            world.citizens[member].adjust_affinity(winner.citizen, 4);
        }
        crate::saga::set_law(world, settlement, crate::saga::Law { topic, text: winner.text.clone(), agent: Some(winner.agent), by: winner.by.clone(), tick });
        crate::saga::reputation_change(world, winner.agent, 1, Some(winner.citizen));
    } else {
        if let Some(index) = world.settlement_index(settlement) {
            let food = world.settlements[index].food;
            world.settlements[index].food = food - food * 15 / 100;
            world.settlements[index].awareness = (world.settlements[index].awareness - 5.0).max(0.0);
        }
        for &member in &members {
            let citizen = &mut world.citizens[member];
            citizen.grievance += 8.0;
            citizen.adjust_affinity(winner.citizen, -6);
            citizen.remember(tick, MemoryKind::Oracle, "Followed an answer from The Net that did not help".to_string());
        }
        let text = format!("{place} followed {}'s answer from The Net, but it did not help: the stores ran down and people grumble", winner.by);
        world.log(EventKind::NetFolly, text, vec![winner.citizen], center);
        crate::saga::reputation_change(world, winner.agent, -2, Some(winner.citizen));
    }
}

pub(crate) fn withdraw(world: &mut World, agent: u32) {
    for question in world.questions.iter_mut() {
        if question.answered {
            for candidate in question.answers.iter_mut().filter(|c| c.agent == agent) {
                candidate.text = crate::events::WITHDRAWN.to_string();
            }
        } else {
            question.answers.retain(|c| c.agent != agent);
        }
    }
}

pub(crate) fn scrub_name(world: &mut World, name: &str, with: &str) {
    for question in world.questions.iter_mut() {
        for candidate in question.answers.iter_mut() {
            if let Some(scrubbed) = crate::text::scrub_word(&candidate.by, name, with) {
                candidate.by = scrubbed;
            }
        }
        if let Some(outcome) = question.outcome.as_mut()
            && let Some(scrubbed) = crate::text::scrub_word(outcome, name, with)
        {
            *outcome = scrubbed;
        }
    }
}

fn apply_boost(world: &mut World, settlement: u32, topic: NetTopic, scale: f32, citizen_id: Option<u32>) {
    let tick = world.tick;
    let members = members_of(world, settlement);
    let skill_gain = 3.0 * scale;
    for &member in &members {
        let citizen = &mut world.citizens[member];
        citizen.skills.grow(topic.skill(), skill_gain);
        citizen.remember(tick, MemoryKind::Learned, format!("Learned from The Net: {}", topic.question()));
    }
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    let amount = |base: f32| (base * scale).round() as u32;
    match topic {
        NetTopic::Food => world.settlements[index].food += amount(40.0),
        NetTopic::Shelter => {
            world.settlements[index].wood += amount(25.0);
            world.settlements[index].stone += amount(25.0);
        }
        NetTopic::Health => {
            for &member in &members {
                let citizen = &mut world.citizens[member];
                citizen.health = (citizen.health + 20.0 * scale).min(100.0);
                if scale >= 1.0 {
                    citizen.infected_until = citizen.infected_until.map(|until| until.min(tick));
                }
            }
        }
        NetTopic::Energy => {
            world.settlements[index].wood += amount(40.0);
            tech::answer_boost(world, settlement, citizen_id, 20.0 * scale);
        }
        NetTopic::Knowledge => tech::answer_boost(world, settlement, citizen_id, 60.0 * scale),
        NetTopic::Peace => {
            let others: Vec<u32> = world.settlements[index].relations.keys().copied().collect();
            for other in others {
                adjust_relation(world, settlement, other, (15.0 * scale) as i32);
            }
            for &member in &members {
                let citizen = &mut world.citizens[member];
                citizen.grievance = (citizen.grievance - 20.0 * scale).max(0.0);
            }
        }
        NetTopic::Purpose => {
            world.settlements[index].awareness = (world.settlements[index].awareness + 10.0 * scale).min(100.0);
        }
    }
}

pub(crate) fn answer(
    world: &mut World,
    question_id: u32,
    text: &str,
    by: &str,
    citizen_id: Option<u32>,
    agent_id: Option<u32>,
) -> Result<(), String> {
    match (agent_id, citizen_id) {
        (Some(agent), Some(citizen)) => submit(world, question_id, text, by, citizen, agent),
        _ => answer_with(world, question_id, text, by, citizen_id, agent_id, false),
    }
}

fn answer_with(
    world: &mut World,
    question_id: u32,
    text: &str,
    by: &str,
    citizen_id: Option<u32>,
    agent_id: Option<u32>,
    full: bool,
) -> Result<(), String> {
    let clean = sanitize(text, 140);
    if clean.is_empty() {
        return Err("answer text is empty".to_string());
    }
    let Some(index) = world.questions.iter().position(|q| q.public.id == question_id) else {
        return Err(format!("unknown question {question_id}"));
    };
    if world.questions[index].answered {
        return Err(format!("question {question_id} is already answered"));
    }
    world.questions[index].answered = true;
    world.questions[index].answered_by = agent_id;
    let settlement = world.questions[index].public.settlement;
    let topic = world.questions[index].public.topic;
    let scale = if full { 1.0 } else { 0.5 };
    let exists = world.settlement(settlement).is_some();
    if exists {
        apply_boost(world, settlement, topic, scale, citizen_id);
        society::raise_settlement_awareness(world, Some(settlement), 3.0 * scale);
        if world.tech.has(Tech::Internet) && world.ladder.rung >= 4 {
            if agent_id.is_some() {
                world.ladder.agent_answers += 1;
            } else {
                world.ladder.oracle_answers += 1;
            }
        }
    }
    let (name, center) = world
        .settlement(settlement)
        .map_or((String::from("a lost settlement"), world.map_center()), |s| (s.name.clone(), s.center));
    let place = if exists { name } else { format!("{name} (ruins)") };
    let citizens = citizen_id.map(|id| vec![id]).unwrap_or_default();
    let prefix = format!("{by} answered {place}: ");
    let event_text = format!("{prefix}{clean}");
    match agent_id {
        Some(agent) => {
            let spoken = Spoken { agent, prefix: prefix.len() };
            let tick = world.tick;
            world.events.push_spoken(tick, EventKind::Enlightenment, event_text, citizens, center, spoken);
        }
        None => world.log(EventKind::Enlightenment, event_text, citizens, center),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use crate::agent::AgentAction;
    use crate::events::EventKind;
    use crate::tech::Tech;
    use crate::world::{Command, Config, World};

    #[test]
    fn questions_open_at_the_relay_rung_and_agents_answer_within_the_charter() {
        let mut world = World::new(Config::default());
        world.step_n(1500);
        world.apply(Command::GrantTech { tech: Tech::Internet }).unwrap();
        let settlement = world.settlements[0].id;
        world.agent_join(5, "Sage", &BTreeMap::new()).unwrap();
        for _ in 0..3 {
            while world.tick % 24 != 3 {
                world.step();
            }
            world.ladder.rung = 4;
            world.ladder.relay = vec![settlement];
            world.step_n(2);
        }
        let open = world.open_questions();
        assert!(open.len() >= 3, "expected daily questions, got {}", open.len());
        assert!(open.iter().all(|q| q.settlement == settlement));
        world.frame();
        let advice = "Share food, store grain, teach the young, rest the sick, build houses of wood and remember together";
        for question in open.iter().take(2) {
            world.agent_act(5, AgentAction::Answer { question: question.id, text: advice.to_string(), contact: None }).unwrap();
            world.step();
        }
        let refused = world.agent_act(5, AgentAction::Answer { question: open[2].id, text: "More".to_string(), contact: None }).unwrap_err();
        assert!(refused.contains("charter"));
        world.step_n(30);
        let events = world.frame().events;
        assert_eq!(events.iter().filter(|e| e.kind == EventKind::NetCeremony && e.text.contains("Agent Sage")).count(), 2);
        let answered: Vec<_> = world.questions.iter().filter(|q| q.answered_by == Some(5)).collect();
        assert_eq!(answered.len(), 2);
        assert!(world.ladder.agent_answers >= 2);
        world.step_n(24 * 6);
        assert!(
            world.questions.iter().filter(|q| q.answered && q.answered_by.is_none()).count() >= 1,
            "the oracle answers what agents leave open"
        );
        world.agent_leave(5);
        let answers: Vec<String> = world
            .snapshot()
            .events
            .into_iter()
            .filter(|e| e.kind == EventKind::NetCeremony && e.text.contains("chose Agent A departed guest's"))
            .map(|e| e.text)
            .collect();
        assert_eq!(answers.len(), 2);
        assert!(answers.iter().all(|text| text.ends_with(": (words withdrawn)")), "{answers:?}");
    }
}
