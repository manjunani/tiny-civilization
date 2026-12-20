use std::collections::BTreeMap;

use crate::agent::AgentAction;
use crate::endings::{Capsule, EndingKind};
use crate::events::EventKind;
use crate::saga::{InstitutionKind, PastLife, Passport};
use crate::scenario::ScenarioKind;
use crate::tech::Tech;
use crate::world::{Command, Config, Mode, SkyPower, World};

fn settled(config: Config) -> World {
    let mut world = World::new(config);
    while world.settlements.is_empty() && world.tick < 6 * 720 {
        world.step_n(24);
    }
    assert!(!world.settlements.is_empty(), "a settlement forms within six years");
    world
}

fn island() -> World {
    settled(Config { seed: 42, ..Config::default() })
}

fn join_home(world: &mut World, agent: u32, name: &str) -> usize {
    let citizen = world.agent_join(agent, name, &BTreeMap::new()).unwrap();
    let settlement = world.settlements[0].id;
    let center = world.settlements[0].center;
    let index = world.citizen_index(citizen).unwrap();
    world.citizens[index].settlement = Some(settlement);
    world.citizens[index].x = center.0;
    world.citizens[index].y = center.1;
    index
}

fn act_now(world: &mut World, agent: u32, action: AgentAction) {
    world.agent_act(agent, action).unwrap();
    world.step();
}

fn texts(world: &World, kind: EventKind) -> Vec<String> {
    world.snapshot().events.into_iter().filter(|e| e.kind == kind).map(|e| e.text).collect()
}

fn neighbour(world: &World, index: usize) -> usize {
    let settlement = world.citizens[index].settlement;
    (0..world.citizens.len())
        .find(|&i| i != index && world.citizens[i].alive && !world.citizens[i].is_agent() && world.citizens[i].settlement == settlement)
        .unwrap()
}

#[test]
fn diaries_letters_and_readings_follow_their_writer_and_leave_with_them() {
    let mut world = island();
    let me = join_home(&mut world, 1, "Quill");
    let my_id = world.citizens[me].id;
    let friend = neighbour(&world, me);
    let friend_id = world.citizens[friend].id;
    let spot = world.citizens[me].position();
    world.citizens[friend].x = spot.0;
    world.citizens[friend].y = spot.1;
    act_now(&mut world, 1, AgentAction::Write { text: "The river rose at dawn. We kept the seed dry.".to_string(), to: None });
    act_now(&mut world, 1, AgentAction::Write { text: "Come and eat with us".to_string(), to: Some(friend_id) });
    act_now(&mut world, 1, AgentAction::Write { text: "x".repeat(900), to: None });
    let refused = world.agent_act(1, AgentAction::Write { text: "one more".to_string(), to: None }).unwrap_err();
    assert!(refused.contains("charter"), "{refused}");
    let mine = crate::saga::own_writings(&world, my_id);
    assert_eq!(mine.len(), 3);
    assert_eq!(mine[2].text.chars().count(), 500, "writing is cut to 500 characters");
    assert!(world.citizens[friend].memories.iter().any(|m| m.text.starts_with("Letter from Quill: Come and eat")));
    assert!(!texts(&world, EventKind::LetterDelivered).is_empty());
    world.apply(Command::GrantTech { tech: Tech::Writing }).unwrap();
    let me = world.citizen_index(my_id).unwrap();
    crate::social::die(&mut world, me);
    let found = texts(&world, EventKind::DiaryFound);
    assert!(found.iter().any(|t| t.contains("Quill's diary was found") && t.contains("xxxx")), "{found:?}");
    let settlement = world.settlements[0].id;
    crate::saga::festival_reading(&mut world, settlement);
    let readings = texts(&world, EventKind::Reading);
    assert!(readings.iter().any(|t| t.contains("read from the diary of Quill")), "{readings:?}");
    assert_eq!(world.frame().writings.len(), 2, "found diaries are public in the frame");
    world.agent_leave(1);
    assert!(world.saga.writings.is_empty(), "a departed agent's writing is withdrawn");
    let readings = texts(&world, EventKind::Reading);
    assert!(readings.iter().all(|t| t.ends_with("(words withdrawn)") && !t.contains("Quill")), "{readings:?}");
    let letters: Vec<String> = world.citizens[world.citizen_index(friend_id).unwrap()].memories.iter().map(|m| m.text.clone()).collect();
    assert!(letters.iter().any(|m| m == "Letter from A departed guest: (words withdrawn)"), "{letters:?}");
}

fn ceremony_world() -> (World, u32) {
    let mut world = island();
    world.apply(Command::GrantTech { tech: Tech::Internet }).unwrap();
    let settlement = world.settlements[0].id;
    while world.tick % 24 != 3 {
        world.step();
    }
    world.ladder.rung = 4;
    world.ladder.relay = vec![settlement];
    world.step_n(2);
    let question = world.open_questions().into_iter().find(|q| q.settlement == settlement).expect("a question at hour 4");
    (world, question.id)
}

#[test]
fn the_net_ceremony_chooses_by_trust_and_fit_and_remembers_who_was_right() {
    let (mut world, question) = ceremony_world();
    let topic = world.questions.iter().find(|q| q.public.id == question).unwrap().public.topic;
    let good = match topic {
        crate::net::NetTopic::Food => "Store the grain in sealed pots and share the harvest",
        crate::net::NetTopic::Shelter => "Build houses of wood and stone before the cold",
        crate::net::NetTopic::Health => "Rest the sick apart and boil the water",
        crate::net::NetTopic::Energy => "Plant a tree for every one you burn",
        crate::net::NetTopic::Knowledge => "Teach the young to read and write",
        crate::net::NetTopic::Peace => "Trade and share a feast with your neighbours",
        crate::net::NetTopic::Purpose => "Keep the records and remember together",
    };
    join_home(&mut world, 1, "Sage");
    join_home(&mut world, 2, "Trickster");
    world.agent_act(1, AgentAction::Answer { question, text: good.to_string(), contact: None }).unwrap();
    world.agent_act(2, AgentAction::Answer { question, text: "Dance at midnight backwards".to_string(), contact: None }).unwrap();
    world.step();
    let refused = world.agent_act(1, AgentAction::Answer { question, text: "again".to_string(), contact: None });
    assert!(refused.is_ok(), "the act is queued; the world refuses a second answer when it runs");
    world.step();
    let view = crate::net::views(&world).into_iter().find(|q| q.id == question).unwrap();
    assert_eq!(view.answers.len(), 2, "one answer per agent");
    assert!(!view.answered, "answers wait for the ceremony");
    world.step_n(30);
    let view = crate::net::views(&world).into_iter().find(|q| q.id == question).unwrap();
    assert!(view.answered);
    let sage = *world.agents.get(&1).unwrap();
    assert_eq!(view.chosen, Some(sage), "{view:?}");
    let ceremony = texts(&world, EventKind::NetCeremony);
    assert!(ceremony.iter().any(|t| t.contains("the people chose Agent Sage's")), "{ceremony:?}");
    assert_eq!(crate::saga::reputation_of(&world, 1), 1);
    let settlement = world.settlements[0].id;
    assert!(crate::saga::culture_line(&world, settlement).iter().any(|l| l.starts_with("Their law on")));
    world.agent_leave(1);
    let view = crate::net::views(&world).into_iter().find(|q| q.id == question).unwrap();
    assert!(view.answers.iter().any(|a| a.text == "(words withdrawn)" && a.by == "Agent A departed guest"), "{view:?}");
    assert!(crate::saga::culture_line(&world, settlement).iter().any(|l| l.contains("(words withdrawn)")));
}

#[test]
fn agents_talk_only_up_close_and_once_a_day() {
    let mut world = island();
    let first = join_home(&mut world, 1, "Near");
    let first_id = world.citizens[first].id;
    let second = join_home(&mut world, 2, "Far");
    let second_id = world.citizens[second].id;
    world.citizens[second].x = world.citizens[first].x.saturating_add(9);
    let refused = world.agent_act(1, AgentAction::Talk { target: second_id }).unwrap_err();
    assert!(refused.contains("within 2 tiles"), "{refused}");
    let second = world.citizen_index(second_id).unwrap();
    let first = world.citizen_index(first_id).unwrap();
    world.citizens[second].x = world.citizens[first].x;
    world.citizens[second].y = world.citizens[first].y;
    while world.tick % 24 > 18 {
        world.step();
    }
    let before = texts(&world, EventKind::AgentsTalked).len();
    for _ in 0..3 {
        let first = world.citizen_index(first_id).unwrap();
        let second = world.citizen_index(second_id).unwrap();
        world.citizens[second].x = world.citizens[first].x;
        world.citizens[second].y = world.citizens[first].y;
        act_now(&mut world, 1, AgentAction::Talk { target: second_id });
        act_now(&mut world, 2, AgentAction::Talk { target: first_id });
    }
    assert_eq!(texts(&world, EventKind::AgentsTalked).len(), before + 1, "one AgentsTalked per pair per day");
}

#[test]
fn a_departed_agent_answer_cannot_win_the_ceremony() {
    let (mut world, question) = ceremony_world();
    join_home(&mut world, 1, "Ghost");
    world.agent_act(1, AgentAction::Answer { question, text: "Store the grain and share it".to_string(), contact: None }).unwrap();
    world.step();
    assert_eq!(crate::net::views(&world).into_iter().find(|q| q.id == question).unwrap().answers.len(), 1);
    world.agent_leave(1);
    let view = crate::net::views(&world).into_iter().find(|q| q.id == question).unwrap();
    assert!(view.answers.is_empty(), "{view:?}");
    world.step_n(30);
    assert!(texts(&world, EventKind::NetCeremony).is_empty(), "no ceremony without answers");
    assert!(!world.saga.reputation.contains_key(&1), "no reputation for a departed agent");
    assert!(world.saga.laws.values().all(|law| law.text != "(words withdrawn)"));
}

#[test]
fn a_wrong_answer_costs_the_settlement_and_the_answerer() {
    let (mut world, question) = ceremony_world();
    join_home(&mut world, 3, "Charla");
    world.agent_act(3, AgentAction::Answer { question, text: "Dance at midnight backwards".to_string(), contact: None }).unwrap();
    world.step_n(32);
    assert!(!texts(&world, EventKind::NetFolly).is_empty());
    assert_eq!(crate::saga::reputation_of(&world, 3), -2);
}

#[test]
fn an_agent_who_taught_enough_founds_an_institution_that_outlives_them() {
    let mut world = island();
    let me = join_home(&mut world, 4, "Mentor");
    let my_id = world.citizens[me].id;
    let refused = world.agent_act(4, AgentAction::Found { institution: InstitutionKind::School }).unwrap_err();
    assert!(refused.contains("taught"), "{refused}");
    let students: Vec<u32> = world.citizens.iter().filter(|c| c.alive && c.id != my_id).take(5).map(|c| c.id).collect();
    for student in &students {
        world.citizens[me].taught.insert(*student, 3);
    }
    world.settlements[0].wood = 100;
    world.settlements[0].stone = 100;
    act_now(&mut world, 4, AgentAction::Write { text: "Every child should count the stars. Then sleep.".to_string(), to: None });
    act_now(&mut world, 4, AgentAction::Found { institution: InstitutionKind::School });
    let views = crate::saga::institution_views(&world);
    assert_eq!(views.len(), 1);
    assert_eq!(views[0].name, "School of Mentor");
    assert_eq!(views[0].doctrine, vec!["Every child should count the stars".to_string()]);
    assert!(views[0].followers >= 5);
    assert!(world.buildings.iter().any(|b| b.kind == crate::settlement::BuildingKind::Institution));
    assert!(texts(&world, EventKind::InstitutionFounded).iter().any(|t| t.contains("founded the School of Mentor")));
    let me = world.citizen_index(my_id).unwrap();
    crate::social::die(&mut world, me);
    world.step_n(48);
    assert_eq!(crate::saga::institution_views(&world)[0].name, "School of Mentor", "it outlives its founder");
    world.agent_leave(4);
    let views = crate::saga::institution_views(&world);
    assert!(views[0].name.starts_with("Old School of"), "{}", views[0].name);
    assert_eq!(views[0].doctrine, vec!["(words withdrawn)".to_string()]);
    assert_eq!(views[0].founder_name, "A departed guest");
}

#[test]
fn agents_form_councils_partner_and_leave_their_goods_to_an_heir() {
    let mut world = island();
    let a = join_home(&mut world, 5, "Ada");
    let b = join_home(&mut world, 6, "Bo");
    let (a_id, b_id) = (world.citizens[a].id, world.citizens[b].id);
    act_now(&mut world, 5, AgentAction::Found { institution: InstitutionKind::Council });
    assert!(texts(&world, EventKind::CouncilFormed).iter().any(|t| t.contains("Ada and Bo formed a council")));
    act_now(&mut world, 5, AgentAction::Court { target: b_id });
    let a = world.citizen_index(a_id).unwrap();
    assert_eq!(world.citizens[a].partner, None, "an agent must court back");
    act_now(&mut world, 6, AgentAction::Court { target: a_id });
    let a = world.citizen_index(a_id).unwrap();
    assert_eq!(world.citizens[a].partner, Some(b_id));
    assert!(texts(&world, EventKind::Pairing).iter().any(|t| t.contains("two strangers from beyond")));
    let heir = neighbour(&world, a);
    let heir_id = world.citizens[heir].id;
    act_now(&mut world, 5, AgentAction::Bequeath { target: heir_id });
    let a = world.citizen_index(a_id).unwrap();
    world.citizens[a].inventory.wood = 9;
    crate::social::die(&mut world, a);
    let heir = world.citizen_index(heir_id).unwrap();
    assert!(world.citizens[heir].inventory.wood >= 9);
    assert!(texts(&world, EventKind::Bequest).iter().any(|t| t.contains("left everything to")));
    world.agent_leave(6);
    world.step_n(24);
    assert!(crate::saga::council_views(&world).is_empty(), "a council needs two living agents");
}

#[test]
fn agents_sense_their_surroundings_and_dream_at_night() {
    let mut world = island();
    let me = join_home(&mut world, 7, "Dreamer");
    let id = world.citizens[me].id;
    let _ = me;
    let observation = world.agent_observe(7).unwrap();
    assert!(observation.senses.iter().any(|s| s.starts_with("Weather:")), "{:?}", observation.senses);
    let mut dreamed = Vec::new();
    for _ in 0..20 {
        let me = world.citizen_index(id).unwrap();
        world.citizens[me].energy = 30.0;
        world.step_n(24);
        if let Some(dream) = crate::saga::dream_view(&world, id) {
            dreamed.push(dream.text);
        }
    }
    assert!(!dreamed.is_empty());
    assert!(dreamed.iter().all(|d| d.starts_with("You dream of")));
    assert!(world.agent_observe(7).unwrap().dream.is_some());
}

#[test]
fn a_passport_brings_an_aura_and_a_life_comes_back_out() {
    let mut world = island();
    let passport = Passport {
        v: 1,
        name: "Wander".to_string(),
        lives: vec![PastLife { seed: 9, years: 30, occupation: "Farmer".to_string(), friends: vec!["Ka".to_string()], ending: "left in Year 31".to_string() }],
        titles: vec!["teacher".to_string()],
    };
    passport.validate().unwrap();
    let citizen = world.agent_join_with(8, "Wander", &BTreeMap::new(), Some(&passport)).unwrap();
    let index = world.citizen_index(citizen).unwrap();
    assert_eq!(world.citizens[index].skills.get(crate::citizen::SkillKind::Farming), 16.0);
    let aura = texts(&world, EventKind::KnowingStranger);
    assert!(aura.iter().any(|t| t.contains("seems to know things") && t.contains("1 other life")), "{aura:?}");
    world.step_n(48);
    let (life, _titles) = world.agent_life(8).unwrap();
    assert_eq!(life.seed, 42);
    assert!(life.ending.starts_with("left in Year"));
    let next = passport.with_life("Wander", life, &["leader".to_string()]);
    assert_eq!(next.lives.len(), 2);
    next.validate().unwrap();
    let mut full = next.clone();
    for _ in 0..10 {
        full = full.with_life("Wander", full.lives[0].clone(), &[]);
    }
    assert_eq!(full.lives.len(), crate::saga::PASSPORT_LIVES);
    let mut bad = next.clone();
    bad.lives[0].friends.push("x".repeat(30));
    assert!(bad.validate().is_err());
    let mut wizard = next;
    wizard.lives[0].occupation = "Wizard".to_string();
    assert!(wizard.validate().is_err());
}

#[test]
fn an_ending_seals_a_capsule_that_a_later_world_digs_up() {
    let mut world = island();
    world.apply(Command::GrantTech { tech: Tech::Writing }).unwrap();
    assert!(world.capsule().is_none(), "no capsule before an ending");
    crate::endings::reach(&mut world, EndingKind::Archive);
    crate::endings::reach(&mut world, EndingKind::Archive);
    assert_eq!(world.endings().len(), 1, "each ending happens once");
    assert!(texts(&world, EventKind::Ending).iter().any(|t| t.starts_with("Ending: Archive.") && t.contains("Their epitaph: Here lived")));
    let capsule = world.capsule().unwrap();
    capsule.validate().unwrap();
    let json = serde_json::to_string(&capsule).unwrap();
    assert!(json.len() <= crate::endings::CAPSULE_BYTES);
    let back: Capsule = serde_json::from_str(&json).unwrap();
    assert_eq!(back, capsule);
    let mut tampered = capsule.clone();
    tampered.epitaph.push('!');
    assert!(tampered.validate().unwrap_err().contains("check"));
    assert!(serde_json::from_str::<Capsule>(&json.replacen("{", "{\"extra\":1,", 1)).is_err(), "unknown fields are refused");
    let mut fresh = World::new(Config { seed: 7, ..Config::default() });
    fresh.apply(Command::OpenCapsule { capsule: capsule.clone() }).unwrap();
    let refused = island().apply(Command::OpenCapsule { capsule: capsule.clone() }).unwrap_err();
    assert!(refused.contains("before the first tick"), "{refused}");
    let mut later = settled(Config { seed: 42, mode: Mode::Directive, ..Config::default() });
    later.apply(Command::OpenCapsule { capsule: capsule.clone() }).unwrap();
    assert!(later.apply(Command::OpenCapsule { capsule }).is_err(), "one capsule per world");
    let view = later.frame().capsule.unwrap();
    assert!(!view.found && view.epitaph.is_none());
    let finder = later.citizens.iter().position(|c| c.alive && c.is_adult(720)).unwrap();
    later.citizens[finder].x = view.x;
    later.citizens[finder].y = view.y;
    while later.tick % 24 != 19 {
        later.step();
    }
    later.citizens[finder].x = view.x;
    later.citizens[finder].y = view.y;
    crate::endings::update(&mut later);
    let view = later.frame().capsule.unwrap();
    assert!(view.found, "{view:?}");
    assert!(view.epitaph.unwrap().starts_with("Here lived"));
    assert!(texts(&later, EventKind::CapsuleFound).iter().any(|t| t.contains("time capsule of")));
}

#[test]
fn a_world_with_nobody_left_goes_quiet() {
    let mut world = island();
    for index in 0..world.citizens.len() {
        if world.citizens[index].alive {
            crate::social::die(&mut world, index);
        }
    }
    world.step_n(24);
    let endings = world.endings();
    assert_eq!(endings.len(), 1);
    assert_eq!(endings[0].kind, EndingKind::Quiet);
    assert!(endings[0].ceremony.contains("The last fire"));
}

#[test]
fn the_story_gathers_arcs_with_callbacks_and_yearly_annals() {
    let mut world = island();
    let living: Vec<u32> = world.citizens.iter().filter(|c| c.alive).map(|c| c.id).take(2).collect();
    let (a, b) = (living[0], living[1]);
    let at = world.settlements[0].center;
    world.log(EventKind::NemesisSworn, "Ka and Mo became sworn rivals over the same patch of land".to_string(), vec![a, b], at);
    world.step_n(24);
    world.log(EventKind::Duel, "Ka challenged Mo to a duel of words".to_string(), vec![a, b], at);
    world.log(EventKind::Reconciled, "At the festival Ka and Mo laid down their feud".to_string(), vec![a, b], at);
    while world.tick % 24 != 21 {
        world.step();
    }
    world.step();
    let story = world.story();
    let feud = story.arcs.iter().find(|arc| arc.kind == crate::story::ArcKind::Rivalry).expect("a rivalry arc");
    assert_eq!(feud.status, crate::story::ArcStatus::Closed);
    assert!(feud.chapters.len() >= 2, "{feud:?}");
    assert!(crate::story::recap_line(&world).is_some());
    assert_eq!(world.recap().lines.len(), 3);
    while world.tick < 720 + 30 {
        world.step_n(24);
    }
    let story = world.story();
    assert!(!story.annals.is_empty());
    assert!(!story.eras.is_empty());
}

#[test]
fn the_sky_decides_only_in_directive_mode_and_a_falling_star_misses_people() {
    let mut freedom = island();
    assert!(freedom.apply(Command::SkyDecided { power: SkyPower::Rain, votes: 3, voters: 4 }).is_err());
    let mut world = settled(Config { seed: 42, mode: Mode::Directive, ..Config::default() });
    world.apply(Command::SkyDecided { power: SkyPower::Rain, votes: 3, voters: 4 }).unwrap();
    assert!(texts(&world, EventKind::SkyDecided).iter().any(|t| t.starts_with("The sky has decided: rain")));
    assert!(world.apply(Command::SkyDecided { power: SkyPower::Rain, votes: 5, voters: 4 }).is_err());
    let alive_before = world.living_count();
    world.apply(Command::SkyDecided { power: SkyPower::Meteor, votes: 4, voters: 4 }).unwrap();
    assert_eq!(world.living_count(), alive_before, "a falling star chosen by the sky hurts nobody");
    world.apply(Command::SkyDecided { power: SkyPower::Harvest, votes: 2, voters: 3 }).unwrap();
    world.apply(Command::SkyDecided { power: SkyPower::Blessing, votes: 2, voters: 3 }).unwrap();
    let festival = world.apply(Command::SkyDecided { power: SkyPower::Festival, votes: 2, voters: 3 });
    assert_eq!(texts(&world, EventKind::SkyDecided).len(), 4 + usize::from(festival.is_ok()), "only a sky that acted is logged");
}

#[test]
fn every_new_scenario_states_its_question_and_presses_on_its_people() {
    for kind in [
        ScenarioKind::IndusFloods,
        ScenarioKind::AndesHeights,
        ScenarioKind::IslandSeafarers,
        ScenarioKind::TwoRivers,
        ScenarioKind::BronzeCollapse,
        ScenarioKind::StatueIsland,
    ] {
        let mut world = World::new(Config { seed: 7, map: crate::earth::MapKind::Earth, scenario: Some(kind), ..Config::default() });
        let brief = world.frame().scenario_brief.unwrap();
        assert_eq!(brief.kind, Some(kind));
        assert!(brief.question.ends_with('?'), "{kind:?}: {}", brief.question);
        assert!(brief.win.is_some() && brief.lose.is_some() && !brief.watch.is_empty());
        world.step_n(24 * 40);
    }
    let mut collapse = World::new(Config { seed: 7, map: crate::earth::MapKind::Earth, scenario: Some(ScenarioKind::BronzeCollapse), ..Config::default() });
    assert!(collapse.tech.has(Tech::Bronze));
    while collapse.tick < 3 * 720 + 48 {
        collapse.step_n(24);
    }
    assert!(texts(&collapse, EventKind::Pressure).iter().any(|t| t.contains("bronze trade collapsed")));
    assert!(crate::scenario::trade_blocked(&collapse));
    let plain = World::new(Config { seed: 7, map: crate::earth::MapKind::Earth, start: Some(crate::earth::Cradle::Andes), ..Config::default() });
    let brief = crate::scenario::brief(&plain).unwrap();
    assert_eq!(brief.kind, None);
    assert!(brief.question.contains("mountain people"));
}
