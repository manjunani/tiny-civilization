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
}

#[derive(Clone, Debug)]
pub(crate) struct QuestionState {
    pub public: Question,
    pub answered: bool,
    pub answered_by: Option<u32>,
}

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
    if world.tick % 24 == 4 && world.ladder.rung >= 4 {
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
        world.questions.push(QuestionState {
            public: Question { id: question_id, settlement: id, topic, tick: world.tick, text: text.clone() },
            answered: false,
            answered_by: None,
        });
        while world.questions.len() > QUESTION_CAPACITY {
            let drop_index = world.questions.iter().position(|q| q.answered).unwrap_or(0);
            world.questions.remove(drop_index);
        }
        let (name, center) = world.settlement(id).map_or((String::new(), world.map_center()), |s| (s.name.clone(), s.center));
        let event_text = format!("{} asks The Net: {}", name, text);
        world.log(EventKind::QuestionAsked, event_text, Vec::new(), center);
    }
}

fn oracle(world: &mut World) {
    let days = if world.agents.is_empty() { ORACLE_PATIENCE_DAYS } else { ORACLE_PATIENCE_DAYS + 2 };
    let patience = days * 24;
    let tick = world.tick;
    let due: Vec<(u32, NetTopic)> = world
        .questions
        .iter()
        .filter(|q| !q.answered && q.public.tick + patience <= tick)
        .map(|q| (q.public.id, q.public.topic))
        .collect();
    for (id, topic) in due {
        let _ = answer(world, id, topic.oracle_answer(), "The oracle", None, None);
    }
    let local: Vec<(u32, NetTopic, u32)> = world
        .questions
        .iter()
        .filter(|q| !q.answered && crate::machine::answers_locally(world, q.public.settlement))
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
        })
        .collect()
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
    answer_with(world, question_id, text, by, citizen_id, agent_id, agent_id.is_some())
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
        for question in open.iter().take(2) {
            world.agent_act(5, AgentAction::Answer { question: question.id, text: "Rotate the fields".to_string(), contact: None }).unwrap();
            world.step();
        }
        let refused = world.agent_act(5, AgentAction::Answer { question: open[2].id, text: "More".to_string(), contact: None }).unwrap_err();
        assert!(refused.contains("charter"));
        let events = world.frame().events;
        assert_eq!(events.iter().filter(|e| e.kind == EventKind::Enlightenment && e.text.contains("Sage")).count(), 2);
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
            .filter(|e| e.kind == EventKind::Enlightenment && e.text.starts_with("Agent A departed guest answered"))
            .map(|e| e.text)
            .collect();
        assert_eq!(answers.len(), 2);
        assert!(answers.iter().all(|text| text.ends_with(": (words withdrawn)")), "{answers:?}");
    }
}
