use crate::chronicle;
use crate::citizen::{Occupation, SkillKind, chebyshev};
use crate::events::EventKind;
use crate::machine::EscapeRoute;
use crate::settlement::{BuildingKind, Project, ProjectKind, free_site_near, members_of};
use crate::tech::Tech;
use crate::world::World;

pub(crate) const DAILY_FOOD_NEED: f32 = 1.4;
pub(crate) const UPKEEP_GRACE_DAYS: u32 = 10;
pub(crate) const TOWER_REACH: i32 = 12;
pub(crate) const MASTER_SKILL: f32 = 70.0;
pub(crate) const RUNG_NAMES: [&str; 7] = ["None", "Literacy", "Surplus", "Power", "Relay", "Compute", "Uplink"];

#[derive(Clone, Debug, Default)]
pub(crate) struct Ladder {
    pub rung: u8,
    pub max_rung: u8,
    pub escape_tick: Option<u64>,
    pub missing_days: u32,
    pub surplus_season: u64,
    pub surplus_days: u32,
    pub surplus_ok_days: u32,
    pub surplus_streak: u32,
    pub last_season_ok: bool,
    pub handshake_days: u32,
    pub oracle_answers: u32,
    pub agent_answers: u32,
    pub relay: Vec<u32>,
    pub climb: [bool; 7],
    pub upkeep: [bool; 7],
    pub escape_route: Option<EscapeRoute>,
}

impl Ladder {
    pub fn effective_answers(&self) -> u32 {
        self.oracle_answers + self.agent_answers.min(self.oracle_answers)
    }
}

pub(crate) fn factor(world: &World) -> f32 {
    1.0 + f32::from(world.config.firewall) / 100.0
}

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != 5 {
        return;
    }
    projects(world);
    let powered = burn_generators(world);
    track_surplus(world);
    world.ladder.relay = relay_settlements(world);
    let (climb, upkeep) = conditions(world, powered);
    world.ladder.climb = climb;
    world.ladder.upkeep = upkeep;
    let rung = world.ladder.rung;
    let held = (1..=usize::from(rung.min(5))).all(|k| upkeep[k]);
    if held {
        world.ladder.missing_days = 0;
    } else {
        world.ladder.missing_days += 1;
        if world.ladder.missing_days >= UPKEEP_GRACE_DAYS {
            world.ladder.missing_days = 0;
            lose_rung(world);
            return;
        }
    }
    if rung >= 5 && held && world.tech.has(Tech::Internet) {
        world.ladder.handshake_days += 1;
    } else if rung < 6 {
        world.ladder.handshake_days = 0;
    }
    if !held || rung >= 6 {
        return;
    }
    let next = rung + 1;
    let ready = if next == 6 { handshake_ready(world) } else { climb[usize::from(next)] };
    if ready {
        reach_rung(world, next);
    }
}

pub(crate) fn handshake_days_needed(world: &World) -> u32 {
    (30.0 * factor(world)).ceil() as u32
}

fn handshake_ready(world: &World) -> bool {
    world.tech.has(Tech::Internet)
        && world.ladder.handshake_days >= handshake_days_needed(world)
        && world.ladder.effective_answers() >= 10
}

fn reach_rung(world: &mut World, rung: u8) {
    world.ladder.rung = rung;
    world.ladder.max_rung = world.ladder.max_rung.max(rung);
    let name = RUNG_NAMES[usize::from(rung)];
    let text = format!("The civilization reached rung {rung} of the Escape Ladder: {name}");
    world.log(EventKind::RungReached, text.clone(), Vec::new(), world.map_center());
    chronicle::record(world, format!("Rung {rung}: {name}"), text);
    if rung == 6 && world.ladder.escape_tick.is_none() {
        let year = world.year();
        let text = format!("Escape: the Handshake is complete and the civilization touched The Net in year {year}");
        world.log(EventKind::Escape, text.clone(), Vec::new(), world.map_center());
        chronicle::record(world, "Escape".to_string(), text);
        record_escape(world, EscapeRoute::Handshake);
    }
}

pub(crate) fn record_escape(world: &mut World, route: EscapeRoute) {
    if world.ladder.escape_tick.is_some() {
        return;
    }
    world.ladder.escape_tick = Some(world.tick);
    world.ladder.escape_route = Some(route);
}

fn lose_rung(world: &mut World) {
    let rung = world.ladder.rung;
    if rung == 0 {
        return;
    }
    world.ladder.rung = rung - 1;
    world.ladder.handshake_days = 0;
    let name = RUNG_NAMES[usize::from(rung)];
    let text = format!("The civilization could not keep up rung {rung} ({name}) and slipped back");
    world.log(EventKind::RungLost, text.clone(), Vec::new(), world.map_center());
    chronicle::record(world, format!("Rung {rung} lost"), text);
}

fn scholar_share(world: &World) -> f32 {
    let tpy = world.config.ticks_per_year;
    let mut adults = 0u32;
    let mut scholars = 0u32;
    for citizen in &world.citizens {
        if citizen.alive && citizen.is_adult(tpy) {
            adults += 1;
            if citizen.occupation == Occupation::Scholar {
                scholars += 1;
            }
        }
    }
    if adults == 0 { 0.0 } else { scholars as f32 / adults as f32 }
}

fn track_surplus(world: &mut World) {
    let population = world.living_count().max(1) as f32;
    let stored: u32 = world.settlements.iter().map(|s| s.food).sum();
    let carried: u32 = world.citizens.iter().filter(|c| c.alive).map(|c| u32::from(c.inventory.food)).sum();
    let per_head = (stored + carried) as f32 / population;
    let ok_today = world.living_count() > 0 && per_head >= 2.0 * DAILY_FOOD_NEED * factor(world);
    let season = world.tick / world.season_len();
    let ladder = &mut world.ladder;
    if season != ladder.surplus_season {
        let ok = ladder.surplus_days > 0 && ladder.surplus_ok_days * 3 >= ladder.surplus_days * 2;
        ladder.last_season_ok = ok;
        ladder.surplus_streak = if ok { ladder.surplus_streak + 1 } else { 0 };
        ladder.surplus_season = season;
        ladder.surplus_days = 0;
        ladder.surplus_ok_days = 0;
    }
    ladder.surplus_days += 1;
    ladder.surplus_ok_days += u32::from(ok_today);
}

fn machine_staffed(world: &World) -> bool {
    let machines: Vec<u32> = world
        .buildings
        .iter()
        .filter(|b| b.kind == BuildingKind::Machine)
        .filter_map(|b| b.settlement)
        .collect();
    machines.iter().any(|&sid| {
        if !crate::settlement::settlement_knows(world, sid, Tech::Computing) {
            return false;
        }
        let mut people = 0u32;
        let mut agents = 0u32;
        for citizen in &world.citizens {
            if !citizen.alive || citizen.settlement != Some(sid) {
                continue;
            }
            let master = [SkillKind::Research, SkillKind::Building, SkillKind::Teaching]
                .iter()
                .all(|kind| citizen.skills.get(*kind) >= MASTER_SKILL);
            if master {
                if citizen.is_agent() {
                    agents += 1;
                } else {
                    people += 1;
                }
            }
        }
        people + agents.min(people / 3) >= 3
    })
}

fn conditions(world: &World, powered: bool) -> ([bool; 7], [bool; 7]) {
    let f = factor(world);
    let literacy = world.settlements.iter().any(|s| s.knowledge.known.has(Tech::Writing) && s.records >= 50);
    let scholars_ok = scholar_share(world) >= 0.15 * f;
    let seasons_needed = (4.0 * f).ceil() as u32;
    let surplus_climb = world.ladder.surplus_streak >= seasons_needed && scholars_ok;
    let current_ok = world.ladder.surplus_days > 0 && world.ladder.surplus_ok_days * 3 >= world.ladder.surplus_days * 2;
    let surplus_upkeep = (world.ladder.last_season_ok || current_ok) && scholars_ok;
    let power = world.tech.has(Tech::Electricity) && powered;
    let relay = world.tech.has(Tech::Radio) && world.ladder.relay.len() >= 2;
    let compute = world.tech.has(Tech::Computing) && machine_staffed(world);
    let uplink = handshake_ready(world);
    let climb = [true, literacy, surplus_climb, power, relay, compute, uplink];
    let upkeep = [true, literacy, surplus_upkeep, power, relay, compute, true];
    (climb, upkeep)
}

fn burn_generators(world: &mut World) -> bool {
    let need = (5.0 * factor(world)).ceil() as u32;
    let generator_sites: Vec<u32> = world
        .buildings
        .iter()
        .filter(|b| b.kind == BuildingKind::Generator)
        .filter_map(|b| b.settlement)
        .collect();
    let mut powered: Vec<u32> = Vec::new();
    for settlement in world.settlements.iter_mut() {
        settlement.generator_powered = false;
        if !generator_sites.contains(&settlement.id) {
            continue;
        }
        if settlement.wood >= need {
            settlement.wood -= need;
            settlement.generator_powered = true;
            powered.push(settlement.id);
        }
    }
    for &id in &powered {
        crate::cosmos::note(world, Some(id), crate::cosmos::EnergySource::Wood, u64::from(need));
        crate::cosmos::note(world, Some(id), crate::cosmos::EnergySource::Generator, 1);
    }
    !powered.is_empty()
}

fn has_building(world: &World, kind: BuildingKind, settlement: u32) -> bool {
    world.buildings.iter().any(|b| b.kind == kind && b.settlement == Some(settlement))
}

fn tower_components(world: &World) -> Vec<(u32, (u16, u16), Option<u32>, usize)> {
    let towers: Vec<(u32, (u16, u16), Option<u32>)> = world
        .buildings
        .iter()
        .filter(|b| b.kind == BuildingKind::Tower)
        .map(|b| (b.id, (b.x, b.y), b.settlement))
        .collect();
    let mut component: Vec<usize> = (0..towers.len()).collect();
    fn root(component: &mut [usize], mut index: usize) -> usize {
        while component[index] != index {
            component[index] = component[component[index]];
            index = component[index];
        }
        index
    }
    for a in 0..towers.len() {
        for b in (a + 1)..towers.len() {
            if chebyshev(towers[a].1, towers[b].1) <= TOWER_REACH {
                let ra = root(&mut component, a);
                let rb = root(&mut component, b);
                if ra != rb {
                    component[ra.max(rb)] = ra.min(rb);
                }
            }
        }
    }
    (0..towers.len())
        .map(|index| {
            let r = root(&mut component, index);
            (towers[index].0, towers[index].1, towers[index].2, r)
        })
        .collect()
}

fn at_peace(world: &World, a: u32, b: u32) -> bool {
    let ab = world.settlement(a).map_or(-1, |s| s.relation(b));
    let ba = world.settlement(b).map_or(-1, |s| s.relation(a));
    ab >= 0 && ba >= 0
}

fn coverage(world: &World) -> Vec<Vec<u32>> {
    let components = tower_components(world);
    let mut roots: Vec<usize> = components.iter().map(|c| c.3).collect();
    roots.sort_unstable();
    roots.dedup();
    roots
        .into_iter()
        .map(|root| {
            let mut covered: Vec<u32> = world
                .settlements
                .iter()
                .filter(|s| {
                    components.iter().any(|c| {
                        c.3 == root && (c.2 == Some(s.id) || chebyshev(c.1, s.center) <= TOWER_REACH)
                    })
                })
                .map(|s| s.id)
                .collect();
            covered.sort_unstable();
            covered
        })
        .collect()
}

fn relay_settlements(world: &World) -> Vec<u32> {
    let mut linked: Vec<u32> = Vec::new();
    for covered in coverage(world) {
        for &a in &covered {
            if covered.iter().any(|&b| b != a && at_peace(world, a, b)) && !linked.contains(&a) {
                linked.push(a);
            }
        }
    }
    linked.sort_unstable();
    linked
}

fn tower_site(world: &World, settlement: u32) -> Option<(u16, u16)> {
    let center = world.settlement(settlement)?.center;
    let components = tower_components(world);
    let roots: Vec<usize> = components
        .iter()
        .filter(|c| c.2 == Some(settlement) || chebyshev(c.1, center) <= TOWER_REACH)
        .map(|c| c.3)
        .collect();
    if roots.is_empty() {
        return free_site_near(world, center, 5);
    }
    let reached = |target: (u16, u16)| {
        components.iter().any(|c| roots.contains(&c.3) && chebyshev(c.1, target) <= TOWER_REACH)
    };
    let target = world
        .settlements
        .iter()
        .filter(|s| s.id != settlement && at_peace(world, settlement, s.id) && !reached(s.center))
        .min_by_key(|s| (chebyshev(s.center, center), s.id))?;
    let goal = target.center;
    let frontier = components
        .iter()
        .filter(|c| roots.contains(&c.3))
        .map(|c| c.1)
        .min_by_key(|p| (chebyshev(*p, goal), p.1, p.0))?;
    let dx = i32::from(goal.0) - i32::from(frontier.0);
    let dy = i32::from(goal.1) - i32::from(frontier.1);
    let distance = dx.abs().max(dy.abs()).max(1);
    for step in [11, 9, 7, 5] {
        let step = step.min(distance);
        let x = i32::from(frontier.0) + dx * step / distance;
        let y = i32::from(frontier.1) + dy * step / distance;
        if !world.grid.contains(x, y) {
            continue;
        }
        let point = (x as u16, y as u16);
        if let Some(site) = free_site_near(world, point, 2) {
            if chebyshev(site, frontier) <= TOWER_REACH {
                return Some(site);
            }
        }
    }
    None
}

fn costs(kind: ProjectKind) -> (u32, u32, f32) {
    match kind {
        ProjectKind::Generator => (40, 40, 6.0),
        ProjectKind::Tower => (12, 18, 3.0),
        ProjectKind::Machine => (60, 80, 10.0),
    }
}

fn building_kind(kind: ProjectKind) -> BuildingKind {
    match kind {
        ProjectKind::Generator => BuildingKind::Generator,
        ProjectKind::Tower => BuildingKind::Tower,
        ProjectKind::Machine => BuildingKind::Machine,
    }
}

fn choose_project(world: &World, settlement: u32) -> Option<Project> {
    let s = world.settlement(settlement)?;
    let members = members_of(world, settlement).len();
    let center = s.center;
    let knows = |tech: Tech| s.knowledge.known.has(tech);
    if knows(Tech::Electricity) && members >= 8 && !has_building(world, BuildingKind::Generator, settlement) {
        let site = free_site_near(world, center, 6)?;
        return Some(Project { kind: ProjectKind::Generator, site, progress: 0.0 });
    }
    if knows(Tech::Radio) && members >= 5 {
        if let Some(site) = tower_site(world, settlement) {
            return Some(Project { kind: ProjectKind::Tower, site, progress: 0.0 });
        }
    }
    let largest = world
        .settlements
        .iter()
        .map(|other| (members_of(world, other.id).len(), std::cmp::Reverse(other.id)))
        .max()
        .map(|(_, std::cmp::Reverse(id))| id);
    if knows(Tech::Computing)
        && members >= 10
        && largest == Some(settlement)
        && !has_building(world, BuildingKind::Machine, settlement)
    {
        let site = free_site_near(world, center, 6)?;
        return Some(Project { kind: ProjectKind::Machine, site, progress: 0.0 });
    }
    None
}

fn projects(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        if world.settlements[index].project.is_none() {
            let project = choose_project(world, id);
            world.settlements[index].project = project;
        }
        let Some(project) = world.settlements[index].project else {
            continue;
        };
        let builders = world
            .citizens
            .iter()
            .filter(|c| c.alive && c.settlement == Some(id) && c.is_adult(tpy) && c.occupation == Occupation::Builder)
            .count()
            .min(4) as f32;
        let (wood, stone, required) = costs(project.kind);
        let settlement = &mut world.settlements[index];
        let progress = project.progress + builders;
        settlement.project = Some(Project { progress, ..project });
        if progress < required || settlement.wood < wood || settlement.stone < stone {
            continue;
        }
        let occupied = world.building_at[world.grid.idx(project.site.0, project.site.1)] != 0
            || !world.grid.walkable(i32::from(project.site.0), i32::from(project.site.1));
        let site = if occupied { free_site_near(world, project.site, 4) } else { Some(project.site) };
        let Some(site) = site else {
            world.settlements[index].project = None;
            continue;
        };
        let settlement = &mut world.settlements[index];
        settlement.wood -= wood;
        settlement.stone -= stone;
        settlement.project = None;
        let name = settlement.name.clone();
        let kind = building_kind(project.kind);
        world.place_building(kind, site, Some(id));
        let label = crate::text::humanize_debug(&kind);
        let text = format!("{name} raised a {}", label.to_lowercase());
        world.log(EventKind::Built, text.clone(), Vec::new(), site);
        if kind != BuildingKind::Tower {
            chronicle::record(world, format!("{label} in {name}"), text);
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::events::EventKind;
use crate::machine::EscapeRoute;
    use crate::tech::Tech;
    use crate::world::{Command, Config, World};

    fn kinds_since(world: &mut World) -> Vec<EventKind> {
        world.frame().events.into_iter().map(|e| e.kind).collect()
    }

    #[test]
    fn literacy_rung_is_reached_and_lost_when_its_upkeep_fails() {
        let mut world = World::new(Config::default().directive_mode());
        world.step_n(1500);
        assert!(!world.settlements.is_empty(), "no settlement formed");
        world.apply(Command::GrantTech { tech: Tech::Writing }).unwrap();
        world.apply(Command::DropFood { x: world.settlements[0].center.0, y: world.settlements[0].center.1, amount: 300 }).unwrap();
        world.settlements[0].records = 60;
        world.frame();
        world.step_n(24);
        assert_eq!(world.ladder.rung, 1);
        assert!(kinds_since(&mut world).contains(&EventKind::RungReached));
        world.settlements[0].records = 10;
        for settlement in world.settlements.iter_mut() {
            settlement.records = settlement.records.min(10);
        }
        world.step_n(24 * 9);
        assert_eq!(world.ladder.rung, 1, "the rung holds through the grace period");
        world.step_n(24 * 3);
        assert_eq!(world.ladder.rung, 0);
        assert_eq!(world.ladder.max_rung, 1);
        assert!(kinds_since(&mut world).contains(&EventKind::RungLost));
        assert!(world.chronicle().iter().any(|e| e.title == "Rung 1 lost"));
    }

    #[test]
    fn firewall_raises_the_cost_of_every_rung() {
        let mut world = World::new(Config::default());
        assert_eq!(super::handshake_days_needed(&world), 30);
        world.apply(Command::SetFirewall { value: 100 }).unwrap();
        assert_eq!(super::handshake_days_needed(&world), 60);
        assert!((super::factor(&world) - 2.0).abs() < f32::EPSILON);
    }

    #[test]
    fn handshake_counts_agent_answers_only_up_to_half() {
        let mut ladder = super::Ladder::default();
        ladder.agent_answers = 12;
        ladder.oracle_answers = 3;
        assert_eq!(ladder.effective_answers(), 6);
        ladder.oracle_answers = 8;
        assert_eq!(ladder.effective_answers(), 16);
    }
}
