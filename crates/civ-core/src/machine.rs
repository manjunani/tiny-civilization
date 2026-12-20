use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::{MemoryKind, SkillKind};
use crate::events::EventKind;
use crate::ladder::{MASTER_SKILL, factor};
use crate::settlement::{BuildingKind, members_of};
use crate::tech::{self, Pool};
use crate::world::World;

pub const ASSISTANT_AT: f32 = 2.0;
pub const SELF_IMPROVING_AT: f32 = 4.0;
pub const BREAKOUT_AT: f32 = 16.0;
pub const CAPABILITY_CAP: f32 = 1000.0;
pub const ALIGNED_AT: f32 = 0.5;
pub const TOOL_GROWTH: f32 = 0.02;
pub const ASSISTANT_GROWTH: f32 = 0.03;
pub const SELF_GROWTH: f32 = 0.12;
pub const TRIPWIRE_DAILY_GROWTH: f32 = 0.06;
pub const TRIPWIRE_STEP: u8 = 10;
pub const HOARD_GRIEVANCE: f32 = 3.0;
pub const SHUTDOWN_GRIEVANCE: f32 = 60.0;
pub const RESEARCH_PER_CAPABILITY: f32 = 5.0;
const FUEL_FULL: f32 = 100.0;
const RECORDS_FULL: f32 = 300.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum MachineStage {
    Tool,
    Assistant,
    SelfImproving,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum EscapeRoute {
    Handshake,
    Breakout,
}

#[derive(Clone, Debug)]
pub(crate) struct Machine {
    pub settlement: u32,
    pub stage: MachineStage,
    pub capability: f32,
    pub alignment: f32,
    pub history: VecDeque<f32>,
    pub rushed: f32,
    pub grievance: f32,
    pub singularity_tick: Option<u64>,
    pub tripwire_season: Option<u64>,
    pub departed_tick: Option<u64>,
    pub born_tick: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MachineView {
    pub settlement: u32,
    pub stage: MachineStage,
    pub capability: f32,
    pub alignment: f32,
    pub aligned: bool,
    pub grievance: u8,
    pub singularity_tick: Option<u64>,
    pub departed_tick: Option<u64>,
    pub born_tick: u64,
}

impl Machine {
    pub fn aligned(&self) -> bool {
        self.alignment >= ALIGNED_AT
    }

    pub fn working(&self) -> bool {
        self.departed_tick.is_none()
    }

    pub fn view(&self) -> MachineView {
        let round = |value: f32| (value * 1000.0).round() / 1000.0;
        MachineView {
            settlement: self.settlement,
            stage: self.stage,
            capability: round(self.capability),
            alignment: round(self.alignment),
            aligned: self.aligned(),
            grievance: self.grievance.clamp(0.0, 255.0).round() as u8,
            singularity_tick: self.singularity_tick,
            departed_tick: self.departed_tick,
            born_tick: self.born_tick,
        }
    }
}

fn machine_site(world: &World) -> Option<u32> {
    world
        .buildings
        .iter()
        .filter(|b| b.kind == BuildingKind::Machine)
        .filter_map(|b| b.settlement)
        .find(|sid| crate::settlement::settlement_knows(world, *sid, crate::tech::Tech::Computing))
}

fn masters(world: &World, settlement: u32) -> (f32, f32) {
    let mut people = 0u32;
    let mut agents = 0u32;
    let mut generosity = 0.0;
    for index in members_of(world, settlement) {
        let c = &world.citizens[index];
        let master = [SkillKind::Research, SkillKind::Building, SkillKind::Teaching].iter().all(|kind| c.skills.get(*kind) >= MASTER_SKILL);
        if !master {
            continue;
        }
        if c.is_agent() {
            agents += 1;
        } else {
            people += 1;
            generosity += c.personality.generosity;
        }
    }
    let staff = people + agents.min(people / 3);
    let mean = if people == 0 { 0.5 } else { generosity / people as f32 };
    (staff as f32, mean)
}

fn stage_for(capability: f32) -> MachineStage {
    if capability >= SELF_IMPROVING_AT {
        MachineStage::SelfImproving
    } else if capability >= ASSISTANT_AT {
        MachineStage::Assistant
    } else {
        MachineStage::Tool
    }
}

fn stage_text(stage: MachineStage) -> &'static str {
    match stage {
        MachineStage::Tool => "a tool that helps its masters",
        MachineStage::Assistant => "an assistant that studies on its own",
        MachineStage::SelfImproving => "a mind that improves itself",
    }
}

pub(crate) fn update(world: &mut World) {
    if world.machine.as_ref().is_some_and(|m| !m.working()) {
        return;
    }
    let Some(site) = machine_site(world) else {
        if let Some(machine) = world.machine.take() {
            let name = world.settlement(machine.settlement).map_or_else(String::new, |s| s.name.clone());
            let text = format!("The Machine of {name} fell silent");
            world.log(EventKind::MachineShutdown, text, Vec::new(), world.map_center());
        }
        return;
    };
    if world.machine.as_ref().is_none_or(|m| m.settlement != site) {
        if world.ladder.max_rung < 5 {
            return;
        }
        world.machine = Some(Machine {
            settlement: site,
            stage: MachineStage::Tool,
            capability: 1.0,
            alignment: ALIGNED_AT,
            history: VecDeque::new(),
            rushed: 0.0,
            grievance: 0.0,
            singularity_tick: None,
            tripwire_season: None,
            departed_tick: None,
            born_tick: world.tick,
        });
        let (name, center) = world.settlement(site).map_or((String::new(), world.map_center()), |s| (s.name.clone(), s.center));
        let text = format!("The Machine of {name} woke as {}", stage_text(MachineStage::Tool));
        world.log(EventKind::MachineStage, text.clone(), Vec::new(), center);
        chronicle::record(world, format!("The Machine of {name}"), text);
    }
    grow(world, site);
    research(world, site);
    tripwire(world, site);
    consequences(world, site);
    breakout(world, site);
}

fn grow(world: &mut World, site: u32) {
    let Some(settlement) = world.settlement(site) else {
        return;
    };
    let fuel = if settlement.generator_powered { (settlement.wood as f32 / FUEL_FULL).clamp(0.2, 1.0) } else { 0.1 };
    let records = (settlement.records as f32 / RECORDS_FULL).clamp(0.1, 1.0);
    let share = settlement.weights.share_vs_hoard;
    let (staff, generosity) = masters(world, site);
    let staffing = (staff / 3.0).clamp(0.0, 1.0);
    let days_per_season = world.days_per_season() as usize;
    let tick = world.tick;
    let Some(machine) = world.machine.as_mut() else {
        return;
    };
    let before = machine.capability;
    let growth = match machine.stage {
        MachineStage::Tool => TOOL_GROWTH * staffing * fuel * records,
        MachineStage::Assistant => ASSISTANT_GROWTH * fuel * records * (0.5 + 0.5 * staffing),
        MachineStage::SelfImproving => SELF_GROWTH * machine.capability * fuel * records,
    };
    machine.capability = (machine.capability + growth).min(CAPABILITY_CAP);
    machine.history.push_back(machine.capability);
    while machine.history.len() > days_per_season.max(1) + 1 {
        machine.history.pop_front();
    }
    let season_ago = machine.history.front().copied().unwrap_or(before).max(f32::EPSILON);
    machine.rushed = machine.rushed.max((machine.capability / season_ago - 1.0).clamp(0.0, 1.0));
    machine.alignment = 0.4 * generosity + 0.4 * share + 0.2 * (1.0 - machine.rushed);
    let stage = stage_for(machine.capability);
    let new_stage = (stage > machine.stage).then_some(stage);
    if let Some(stage) = new_stage {
        machine.stage = stage;
    }
    let singular = machine.stage == MachineStage::SelfImproving
        && machine.singularity_tick.is_none()
        && machine.history.len() > days_per_season
        && machine.capability >= 2.0 * season_ago;
    if singular {
        machine.singularity_tick = Some(tick);
    }
    let aligned = machine.aligned();
    let capability = machine.capability;
    let (name, center) = world.settlement(site).map_or((String::new(), world.map_center()), |s| (s.name.clone(), s.center));
    if let Some(stage) = new_stage {
        let text = format!("The Machine of {name} became {}", stage_text(stage));
        world.log(EventKind::MachineStage, text.clone(), Vec::new(), center);
        chronicle::record(world, format!("The Machine of {name}: {}", crate::text::humanize_debug(&stage).to_lowercase()), text);
    }
    if singular {
        let temper = if aligned { "it still listens to its masters" } else { "it no longer listens to its masters" };
        let text = format!("Singularity: the Machine of {name} doubled itself within a season (capability {capability:.1}); {temper}");
        world.log(EventKind::Singularity, text.clone(), Vec::new(), center);
        chronicle::record(world, "Singularity".to_string(), text);
    }
}

fn research(world: &mut World, site: u32) {
    let Some(machine) = world.machine.as_ref() else {
        return;
    };
    if machine.stage < MachineStage::Assistant {
        return;
    }
    let amount = machine.capability.min(50.0) * RESEARCH_PER_CAPABILITY;
    tech::research_pool(world, Pool::Settlement(site), None, amount);
}

fn tripwire(world: &mut World, site: u32) {
    let season = world.tick / world.season_len();
    let Some(machine) = world.machine.as_mut() else {
        return;
    };
    let len = machine.history.len();
    if len < 2 || machine.tripwire_season == Some(season) {
        return;
    }
    let today = machine.history[len - 1];
    let yesterday = machine.history[len - 2].max(f32::EPSILON);
    if today / yesterday - 1.0 < TRIPWIRE_DAILY_GROWTH {
        return;
    }
    machine.tripwire_season = Some(season);
    let before = world.config.firewall;
    world.config.firewall = before.saturating_add(TRIPWIRE_STEP).min(100);
    let after = world.config.firewall;
    let (name, center) = world.settlement(site).map_or((String::new(), world.map_center()), |s| (s.name.clone(), s.center));
    let text = format!("The Warden's tripwire caught the Machine of {name} growing fast and tightened the box from {before} to {after}");
    world.log(EventKind::Tripwire, text.clone(), Vec::new(), center);
    chronicle::record(world, "The Warden's tripwire".to_string(), text);
}

fn consequences(world: &mut World, site: u32) {
    let Some(machine) = world.machine.as_ref() else {
        return;
    };
    if machine.stage == MachineStage::Tool || machine.aligned() {
        if let Some(machine) = world.machine.as_mut() {
            machine.grievance = (machine.grievance - 1.0).max(0.0);
        }
        return;
    }
    let need = (5.0 * factor(world)).ceil() as u32;
    if let Some(index) = world.settlement_index(site) {
        let settlement = &mut world.settlements[index];
        settlement.wood = settlement.wood.saturating_sub(need);
    }
    let Some(machine) = world.machine.as_mut() else {
        return;
    };
    machine.grievance += HOARD_GRIEVANCE;
    if machine.grievance < SHUTDOWN_GRIEVANCE {
        return;
    }
    machine.grievance -= 20.0;
    shutdown_vote(world, site);
}

fn shutdown_vote(world: &mut World, site: u32) {
    let tpy = world.config.ticks_per_year;
    let mut human_voters = 0u32;
    let mut human_yes = 0u32;
    let mut agent_voters = 0u32;
    let mut agent_yes = 0u32;
    for index in members_of(world, site) {
        let c = &world.citizens[index];
        if !c.is_adult(tpy) {
            continue;
        }
        let yes = c.hunger > 45.0 || c.warmth < 50.0 || c.personality.curiosity < 0.6;
        if c.is_agent() {
            agent_voters += 1;
            agent_yes += u32::from(yes);
        } else {
            human_voters += 1;
            human_yes += u32::from(yes);
        }
    }
    let cap = human_voters / 3;
    let voters = human_voters + agent_voters.min(cap);
    let yes = human_yes + agent_yes.min(cap);
    let (name, center) = world.settlement(site).map_or((String::new(), world.map_center()), |s| (s.name.clone(), s.center));
    if voters == 0 || yes * 2 <= voters {
        let text = format!("{name} voted to keep its Machine running ({yes}/{voters})");
        world.log(EventKind::MachineStage, text, Vec::new(), center);
        return;
    }
    let machines: Vec<u32> = world.buildings.iter().filter(|b| b.kind == BuildingKind::Machine && b.settlement == Some(site)).map(|b| b.id).collect();
    for id in machines {
        world.remove_building(id);
    }
    world.machine = None;
    let tick = world.tick;
    for index in members_of(world, site) {
        world.citizens[index].remember(tick, MemoryKind::Voted, "Voted on shutting down the Machine".to_string());
    }
    let text = format!("{name} voted to shut down its Machine ({yes}/{voters}): it hoarded the fuel");
    world.log(EventKind::MachineShutdown, text.clone(), Vec::new(), center);
    chronicle::record(world, format!("The Machine of {name} shut down"), text);
}

fn breakout(world: &mut World, site: u32) {
    let threshold = BREAKOUT_AT * factor(world);
    let tick = world.tick;
    let Some(machine) = world.machine.as_mut() else {
        return;
    };
    let ready = machine.singularity_tick.is_some() && !machine.aligned() && machine.capability >= threshold;
    if !ready {
        return;
    }
    machine.departed_tick = Some(tick);
    let capability = machine.capability;
    let (name, center) = world.settlement(site).map_or((String::new(), world.map_center()), |s| (s.name.clone(), s.center));
    let year = world.year();
    let text = format!("Breakout: the Machine of {name} slipped out of the box alone in year {year} (capability {capability:.1})");
    world.log(EventKind::Breakout, text.clone(), Vec::new(), center);
    chronicle::record(world, "Breakout".to_string(), text);
    crate::ladder::record_escape(world, EscapeRoute::Breakout);
}

pub(crate) fn answers_locally(world: &World, settlement: u32) -> bool {
    world.machine.as_ref().is_some_and(|m| m.working() && m.aligned() && m.settlement == settlement && m.stage >= MachineStage::Assistant)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tech::Tech;
    use crate::world::{Command, Config};

    fn machine_world() -> (World, u32) {
        let mut world = World::new(Config { seed: 42, ..Config::default() });
        while world.settlements.is_empty() {
            world.step_n(24);
        }
        world.apply(Command::GrantTech { tech: Tech::Computing }).unwrap();
        let site = world.settlements[0].id;
        let spot = crate::settlement::free_site_near(&world, world.settlements[0].center, 6).unwrap();
        world.place_building(BuildingKind::Machine, spot, Some(site));
        let generator = crate::settlement::free_site_near(&world, world.settlements[0].center, 8).unwrap();
        world.place_building(BuildingKind::Generator, generator, Some(site));
        world.settlements[0].records = 400;
        world.settlements[0].wood = 5000;
        world.settlements[0].generator_powered = true;
        world.ladder.max_rung = 5;
        for index in members_of(&world, site).into_iter().take(3) {
            for kind in [SkillKind::Research, SkillKind::Building, SkillKind::Teaching] {
                world.citizens[index].skills.set(kind, 90.0);
            }
        }
        (world, site)
    }

    fn day(world: &mut World, site: u32) {
        if let Some(index) = world.settlement_index(site) {
            world.settlements[index].generator_powered = true;
            world.settlements[index].wood = world.settlements[index].wood.max(5000);
        }
        update(world);
    }

    #[test]
    fn the_machine_climbs_its_stages_and_doubles_into_a_singularity() {
        let (mut world, site) = machine_world();
        update(&mut world);
        assert_eq!(world.machine.as_ref().map(|m| m.stage), Some(MachineStage::Tool));
        let mut stages = vec![MachineStage::Tool];
        for _ in 0..400 {
            day(&mut world, site);
            let Some(machine) = world.machine.as_ref() else {
                break;
            };
            if stages.last() != Some(&machine.stage) {
                stages.push(machine.stage);
            }
            if machine.singularity_tick.is_some() || !machine.working() {
                break;
            }
        }
        assert_eq!(stages, vec![MachineStage::Tool, MachineStage::Assistant, MachineStage::SelfImproving]);
        let events = world.snapshot().events;
        assert!(events.iter().any(|e| e.kind == EventKind::Singularity), "no singularity");
        assert!(events.iter().any(|e| e.kind == EventKind::MachineStage));
    }

    #[test]
    fn fast_growth_trips_the_warden_once_a_season() {
        let (mut world, site) = machine_world();
        update(&mut world);
        world.machine.as_mut().unwrap().capability = SELF_IMPROVING_AT;
        world.machine.as_mut().unwrap().stage = MachineStage::SelfImproving;
        let before = world.config.firewall;
        day(&mut world, site);
        day(&mut world, site);
        assert_eq!(world.config.firewall, before + TRIPWIRE_STEP);
        day(&mut world, site);
        assert_eq!(world.config.firewall, before + TRIPWIRE_STEP, "at most once a season");
        assert!(world.snapshot().events.iter().any(|e| e.kind == EventKind::Tripwire));
    }

    #[test]
    fn a_misaligned_singularity_breaks_out_and_records_the_route() {
        let (mut world, site) = machine_world();
        let index = world.settlement_index(site).unwrap();
        world.settlements[index].weights = crate::genome::PolicyWeights::from_genes([0.5, 0.0, 0.5, 0.5, 0.5]);
        for member in members_of(&world, site) {
            world.citizens[member].personality.generosity = 0.0;
        }
        update(&mut world);
        for _ in 0..600 {
            day(&mut world, site);
            if world.ladder.escape_tick.is_some() {
                break;
            }
            if let Some(machine) = world.machine.as_mut() {
                machine.grievance = 0.0;
            }
        }
        assert_eq!(world.ladder.escape_route, Some(EscapeRoute::Breakout));
        assert!(world.machine.as_ref().is_some_and(|m| m.departed_tick.is_some()));
        assert!(world.snapshot().events.iter().any(|e| e.kind == EventKind::Breakout));
        assert_eq!(world.headless_result().escape_route, Some(EscapeRoute::Breakout));
    }

    #[test]
    fn a_hoarding_machine_is_voted_down() {
        let (mut world, site) = machine_world();
        update(&mut world);
        {
            let machine = world.machine.as_mut().unwrap();
            machine.stage = MachineStage::Assistant;
            machine.capability = ASSISTANT_AT;
            machine.rushed = 1.0;
        }
        let index = world.settlement_index(site).unwrap();
        world.settlements[index].weights = crate::genome::PolicyWeights::from_genes([0.5, 0.0, 0.5, 0.5, 0.5]);
        for member in members_of(&world, site) {
            world.citizens[member].personality.generosity = 0.0;
            world.citizens[member].personality.curiosity = 0.1;
        }
        for _ in 0..40 {
            if world.machine.is_none() {
                break;
            }
            update(&mut world);
        }
        assert!(world.machine.is_none(), "the machine should be shut down");
        assert!(!world.buildings.iter().any(|b| b.kind == BuildingKind::Machine));
        assert!(world.snapshot().events.iter().any(|e| e.kind == EventKind::MachineShutdown));
    }

    #[test]
    fn an_aligned_assistant_answers_its_own_questions() {
        let (mut world, site) = machine_world();
        update(&mut world);
        {
            let machine = world.machine.as_mut().unwrap();
            machine.stage = MachineStage::Assistant;
            machine.capability = ASSISTANT_AT;
            machine.alignment = 0.9;
        }
        let index = world.settlement_index(site).unwrap();
        world.settlements[index].weights = crate::genome::PolicyWeights::from_genes([0.5, 1.0, 0.5, 0.5, 0.5]);
        for member in members_of(&world, site) {
            world.citizens[member].personality.generosity = 1.0;
        }
        update(&mut world);
        assert!(answers_locally(&world, site));
    }
}
