use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};

use crate::citizen::chebyshev;
use crate::events::{Event, EventKind, Spoken};
use crate::lore::year_of;
use crate::saga::quote;
use crate::tech::Era;
use crate::world::World;

const STORY_HOUR: u64 = 21;
const ARC_CAP: usize = 24;
const CHAPTER_CAP: usize = 10;
const ANNAL_CAP: usize = 120;
const ANNAL_LINES: usize = 4;
const LIFE_EVENTS: u8 = 3;
const LIFE_DRAMA: u8 = 45;
const CHAPTER_DRAMA: u8 = 30;
const FAMINE_REACH: i32 = 12;
const RECOVERED_PER_HEAD: f32 = 10.0;
const CALLBACK_YEARS: u64 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ArcKind {
    House,
    Famine,
    Rivalry,
    Life,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ArcStatus {
    Open,
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum EntityKind {
    Citizen,
    Settlement,
    House,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct EntityRef {
    pub kind: EntityKind,
    pub id: u32,
}

impl EntityRef {
    fn citizen(id: u32) -> EntityRef {
        EntityRef { kind: EntityKind::Citizen, id }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Chapter {
    pub tick: u64,
    pub event: u64,
    pub text: String,
    pub spoken: Option<Spoken>,
    pub callback: Option<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct Arc {
    pub id: u32,
    pub kind: ArcKind,
    pub title: String,
    pub status: ArcStatus,
    pub began: u64,
    pub ended: Option<u64>,
    pub entities: Vec<EntityRef>,
    pub chapters: Vec<Chapter>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ChapterView {
    pub year: u64,
    pub event: u64,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub callback: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ArcView {
    pub id: u32,
    pub kind: ArcKind,
    pub title: String,
    pub status: ArcStatus,
    pub began_year: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_year: Option<u64>,
    pub entities: Vec<EntityRef>,
    pub chapters: Vec<ChapterView>,
    pub summary: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Annal {
    pub year: u64,
    pub population: u32,
    pub settlements: u32,
    pub lines: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct EraView {
    pub era: Era,
    pub from_year: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_year: Option<u64>,
    pub summary: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Story {
    pub arcs: Vec<ArcView>,
    pub annals: Vec<Annal>,
    pub eras: Vec<EraView>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct StoryState {
    pub arcs: VecDeque<Arc>,
    pub next_arc: u32,
    pub last_event: u64,
    pub year_best: Vec<(u8, u64, String)>,
    pub annals: VecDeque<Annal>,
    pub eras: Vec<EraView>,
    pub first_seen: BTreeMap<u32, (u64, String)>,
    pub notable: BTreeMap<u32, u8>,
}

fn quiet(kind: EventKind) -> bool {
    matches!(kind, EventKind::Season | EventKind::WeatherChange | EventKind::Built | EventKind::AgentDormant | EventKind::AgentReturned)
}

pub(crate) fn update(world: &mut World) {
    let tpy = u64::from(world.config.ticks_per_year).max(1);
    if world.tick % 24 == STORY_HOUR {
        read_events(world);
        famine_recoveries(world);
    }
    if world.tick > 0 && world.tick % tpy == 0 {
        read_events(world);
        close_year(world);
    }
}

fn read_events(world: &mut World) {
    if world.story.eras.is_empty() {
        world.story.eras.push(EraView { era: Era::Stone, from_year: 1, to_year: None, summary: "The first people woke".to_string() });
    }
    let fresh = world.events.since_bounded(world.story.last_event, crate::events::EVENT_CAPACITY);
    let Some(last) = fresh.last().map(|e| e.id) else {
        return;
    };
    world.story.last_event = last;
    for event in fresh {
        absorb(world, &event);
    }
}

fn absorb(world: &mut World, event: &Event) {
    if quiet(event.kind) {
        return;
    }
    if event.spoken.is_none() && event.drama >= 25 {
        let best = &mut world.story.year_best;
        best.push((event.drama, event.id, quote(&event.text, 160)));
        best.sort_by_key(|(drama, id, _)| (std::cmp::Reverse(*drama), *id));
        best.truncate(ANNAL_LINES);
    }
    if event.kind == EventKind::EraReached {
        let year = year_of(world, event.tick);
        if let Some(open) = world.story.eras.last_mut() {
            open.to_year = Some(year);
            if let Some(summary) = &event.summary {
                open.summary = crate::chronicle::summary_text(summary);
            }
        }
        if let Some(summary) = &event.summary {
            world.story.eras.push(EraView { era: summary.next_era, from_year: year, to_year: None, summary: event.text.clone() });
        }
    }
    match event.kind {
        EventKind::HouseFounded => open_house(world, event),
        EventKind::NemesisSworn => open_rivalry(world, event),
        EventKind::Famine | EventKind::FamineDilemma => open_famine(world, event),
        _ => {}
    }
    if event.drama >= LIFE_DRAMA
        && let Some(&first) = event.citizens.first()
    {
        let agent = world.citizen_index(first).is_some_and(|i| world.citizens[i].is_agent());
        let count = world.story.notable.entry(first).or_insert(0);
        *count = count.saturating_add(1);
        let count = *count;
        if (count >= LIFE_EVENTS || (agent && event.kind == EventKind::AgentJoined)) && !has_life(world, first) {
            open_life(world, first, event);
        }
    }
    follow(world, event);
}

fn has_life(world: &World, citizen: u32) -> bool {
    world.story.arcs.iter().any(|a| a.kind == ArcKind::Life && a.entities.first() == Some(&EntityRef::citizen(citizen)))
}

fn name_of(world: &World, id: u32) -> String {
    world
        .citizen_index(id)
        .map(|i| world.citizens[i].name.clone())
        .or_else(|| world.genealogy.get(id).map(|r| r.name.clone()))
        .unwrap_or_else(|| crate::genealogy::DEPARTED_NAME.to_string())
}

fn push_arc(world: &mut World, kind: ArcKind, title: String, entities: Vec<EntityRef>, event: &Event) {
    world.story.next_arc += 1;
    let id = world.story.next_arc;
    world.story.arcs.push_back(Arc {
        id,
        kind,
        title,
        status: ArcStatus::Open,
        began: event.tick,
        ended: None,
        entities,
        chapters: Vec::new(),
    });
    while world.story.arcs.len() > ARC_CAP {
        let drop = world.story.arcs.iter().position(|a| a.status == ArcStatus::Closed).unwrap_or(0);
        world.story.arcs.remove(drop);
    }
}

fn open_house(world: &mut World, event: &Event) {
    let Some(house) = event.citizens.first().and_then(|founder| world.lore.houses.iter().find(|h| h.founder == *founder)).cloned() else {
        return;
    };
    let key = EntityRef { kind: EntityKind::House, id: house.id };
    if world.story.arcs.iter().any(|a| a.kind == ArcKind::House && a.entities.first() == Some(&key)) {
        return;
    }
    push_arc(world, ArcKind::House, format!("The rise of {}", house.name), vec![key, EntityRef::citizen(house.founder)], event);
}

fn open_rivalry(world: &mut World, event: &Event) {
    let [a, b, ..] = event.citizens[..] else {
        return;
    };
    if open_rivalry_of(world, a, b).is_some() {
        return;
    }
    let title = format!("The feud of {} and {}", name_of(world, a), name_of(world, b));
    push_arc(world, ArcKind::Rivalry, title, vec![EntityRef::citizen(a), EntityRef::citizen(b)], event);
}

fn open_rivalry_of(world: &World, a: u32, b: u32) -> Option<usize> {
    world.story.arcs.iter().position(|arc| {
        arc.kind == ArcKind::Rivalry
            && arc.status == ArcStatus::Open
            && arc.entities.contains(&EntityRef::citizen(a))
            && arc.entities.contains(&EntityRef::citizen(b))
    })
}

fn settlement_near(world: &World, at: (u16, u16)) -> Option<u32> {
    world
        .settlements
        .iter()
        .filter(|s| chebyshev(s.center, at) <= FAMINE_REACH)
        .min_by_key(|s| (chebyshev(s.center, at), s.id))
        .map(|s| s.id)
}

fn open_famine(world: &mut World, event: &Event) {
    let Some(settlement) = settlement_near(world, (event.x, event.y)) else {
        return;
    };
    let key = EntityRef { kind: EntityKind::Settlement, id: settlement };
    if world.story.arcs.iter().any(|a| a.kind == ArcKind::Famine && a.status == ArcStatus::Open && a.entities.first() == Some(&key)) {
        return;
    }
    let name = world.settlement(settlement).map(|s| s.name.clone()).unwrap_or_default();
    push_arc(world, ArcKind::Famine, format!("The hungry years of {name}"), vec![key], event);
}

fn open_life(world: &mut World, citizen: u32, event: &Event) {
    let title = format!("The life of {}", name_of(world, citizen));
    push_arc(world, ArcKind::Life, title, vec![EntityRef::citizen(citizen)], event);
}

fn concerns(world: &World, arc: &Arc, event: &Event) -> bool {
    match arc.kind {
        ArcKind::Famine => {
            matches!(
                event.kind,
                EventKind::Famine | EventKind::FamineDilemma | EventKind::TabooBroken | EventKind::Death | EventKind::Migration | EventKind::Trade | EventKind::Tribute
            ) && arc.entities.first().is_some_and(|e| settlement_near(world, (event.x, event.y)) == Some(e.id))
                && (event.kind != EventKind::Death || event.text.contains("starvation"))
        }
        ArcKind::House => {
            let founder = arc.entities.get(1).map(|e| e.id);
            let house = arc.entities.first().map(|e| e.id);
            let head = house.and_then(|h| world.lore.houses.iter().find(|x| x.id == h)).and_then(|h| h.head);
            event.citizens.first().is_some_and(|c| Some(*c) == founder || Some(*c) == head)
                && matches!(
                    event.kind,
                    EventKind::HouseHeir | EventKind::Death | EventKind::FeudInherited | EventKind::LeaderChosen | EventKind::WonderBegun | EventKind::Discovery | EventKind::CraftInvented
                )
        }
        ArcKind::Rivalry => {
            event.citizens.len() >= 2
                && arc.entities.contains(&EntityRef::citizen(event.citizens[0]))
                && arc.entities.contains(&EntityRef::citizen(event.citizens[1]))
                || (event.kind == EventKind::Death && event.citizens.first().is_some_and(|c| arc.entities.contains(&EntityRef::citizen(*c))))
        }
        ArcKind::Life => event.citizens.first().is_some_and(|c| arc.entities.first() == Some(&EntityRef::citizen(*c))) && event.drama >= CHAPTER_DRAMA,
    }
}

fn closes(arc: &Arc, event: &Event) -> Option<&'static str> {
    match (arc.kind, event.kind) {
        (ArcKind::Rivalry, EventKind::Reconciled) => Some("the feud ended in reconciliation"),
        (ArcKind::Rivalry, EventKind::Death) => Some("the feud ended with a death"),
        (ArcKind::Life, EventKind::Death) => Some("a life ended"),
        (ArcKind::Life, EventKind::AgentLeft) => Some("the stranger left the world"),
        _ => None,
    }
}

fn follow(world: &mut World, event: &Event) {
    let year = year_of(world, event.tick);
    for n in 0..world.story.arcs.len() {
        if world.story.arcs[n].status != ArcStatus::Open || !concerns(world, &world.story.arcs[n], event) {
            continue;
        }
        if world.story.arcs[n].chapters.iter().any(|c| c.event == event.id) {
            continue;
        }
        let callback = callback_for(world, n, event, year);
        let chapter = Chapter { tick: event.tick, event: event.id, text: event.text.clone(), spoken: event.spoken, callback };
        let arc = &mut world.story.arcs[n];
        arc.chapters.push(chapter);
        if arc.chapters.len() > CHAPTER_CAP {
            arc.chapters.remove(2);
        }
        if closes(arc, event).is_some() {
            arc.status = ArcStatus::Closed;
            arc.ended = Some(event.tick);
        }
        if event.spoken.is_none() {
            for citizen in event.citizens.iter().take(2) {
                world.story.first_seen.entry(*citizen).or_insert((year, quote(&event.text, 80)));
            }
        }
    }
}

fn callback_for(world: &World, arc: usize, event: &Event, year: u64) -> Option<String> {
    let current = &world.story.arcs[arc];
    event.citizens.iter().take(2).find_map(|citizen| {
        let (seen, text) = world.story.first_seen.get(citizen)?;
        if seen + CALLBACK_YEARS > year || current.chapters.iter().any(|c| c.text.contains(text.trim_end_matches("..."))) {
            return None;
        }
        Some(format!("Remember Year {seen}: {text}"))
    })
}

fn famine_recoveries(world: &mut World) {
    let tick = world.tick;
    for n in 0..world.story.arcs.len() {
        let arc = &world.story.arcs[n];
        if arc.kind != ArcKind::Famine || arc.status != ArcStatus::Open || arc.began + 30 * 24 > tick {
            continue;
        }
        let Some(settlement) = arc.entities.first().map(|e| e.id) else {
            continue;
        };
        let text = match world.settlement(settlement) {
            None => format!("{} did not survive its hunger", arc.title.trim_start_matches("The hungry years of ")),
            Some(s) if crate::settlement::food_per_head(world, settlement) >= RECOVERED_PER_HEAD => {
                format!("{} recovered: its storehouse filled again", s.name)
            }
            Some(_) => continue,
        };
        let arc = &mut world.story.arcs[n];
        arc.chapters.push(Chapter { tick, event: 0, text, spoken: None, callback: None });
        if arc.chapters.len() > CHAPTER_CAP {
            arc.chapters.remove(2);
        }
        arc.status = ArcStatus::Closed;
        arc.ended = Some(tick);
    }
}

fn close_year(world: &mut World) {
    let tpy = u64::from(world.config.ticks_per_year).max(1);
    let year = world.tick / tpy;
    let mut best = std::mem::take(&mut world.story.year_best);
    best.sort_by_key(|(_, id, _)| *id);
    let annal = Annal {
        year,
        population: world.living_count(),
        settlements: world.settlements.len() as u32,
        lines: best.into_iter().map(|(_, _, text)| text).collect(),
    };
    world.story.annals.push_back(annal);
    while world.story.annals.len() > ANNAL_CAP {
        world.story.annals.pop_front();
    }
}

fn summary(world: &World, arc: &Arc) -> String {
    let began = year_of(world, arc.began);
    let span = match arc.ended {
        Some(ended) => format!("Years {began} to {}", year_of(world, ended)),
        None => format!("since Year {began}"),
    };
    let chapters = crate::text::count(arc.chapters.len() as u64, "chapter", "chapters");
    let last = arc.chapters.last().map(|c| format!(": {}", quote(&c.text, 100))).unwrap_or_default();
    format!("{}, {span}, {chapters}{last}", arc.title)
}

pub(crate) fn story(world: &World) -> Story {
    let arcs = world
        .story
        .arcs
        .iter()
        .filter(|arc| !arc.chapters.is_empty())
        .map(|arc| ArcView {
            id: arc.id,
            kind: arc.kind,
            title: arc.title.clone(),
            status: arc.status,
            began_year: year_of(world, arc.began),
            ended_year: arc.ended.map(|t| year_of(world, t)),
            entities: arc.entities.clone(),
            chapters: arc
                .chapters
                .iter()
                .map(|c| ChapterView { year: year_of(world, c.tick), event: c.event, text: c.text.clone(), callback: c.callback.clone() })
                .collect(),
            summary: summary(world, arc),
        })
        .collect();
    Story { arcs, annals: world.story.annals.iter().cloned().collect(), eras: world.story.eras.clone() }
}

pub(crate) fn recap_line(world: &World) -> Option<String> {
    let arc = world
        .story
        .arcs
        .iter()
        .filter(|a| !a.chapters.is_empty())
        .max_by_key(|a| (a.status == ArcStatus::Open, a.chapters.last().map_or(0, |c| c.tick), a.id))?;
    let last = arc.chapters.last()?;
    let line = format!("Year {}: {}: {}", year_of(world, last.tick), arc.title, last.text.trim_end_matches('.'));
    let mut line = quote(&line, 140);
    if !line.ends_with('.') {
        line.push('.');
    }
    Some(line)
}

pub(crate) fn withdraw(world: &mut World, agent: u32) {
    for arc in world.story.arcs.iter_mut() {
        for chapter in arc.chapters.iter_mut() {
            if let Some(spoken) = chapter.spoken.take_if(|s| s.agent == agent) {
                spoken.withdraw(&mut chapter.text);
            }
        }
    }
}

pub(crate) fn scrub_name(world: &mut World, citizen: u32, name: &str, with: &str) {
    let scrub = |text: &mut String| {
        if let Some(scrubbed) = crate::text::scrub_word(text, name, with) {
            *text = scrubbed;
        }
    };
    for arc in world.story.arcs.iter_mut() {
        scrub(&mut arc.title);
        for chapter in arc.chapters.iter_mut() {
            crate::events::scrub_spoken(&mut chapter.text, &mut chapter.spoken, name, with);
            if let Some(callback) = chapter.callback.as_mut() {
                scrub(callback);
            }
        }
    }
    for annal in world.story.annals.iter_mut() {
        annal.lines.iter_mut().for_each(scrub);
    }
    for (_, _, text) in world.story.year_best.iter_mut() {
        scrub(text);
    }
    world.story.first_seen.remove(&citizen);
    for (_, text) in world.story.first_seen.values_mut() {
        scrub(text);
    }
}
