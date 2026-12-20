use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::events::EventKind;
use crate::machine::EscapeRoute;
use crate::net::{self, NetTopic};
use crate::rng::hash3;
use crate::settlement::population_of;
use crate::text::count;
use crate::world::World;

pub const CONTACT_CAPACITY: usize = 64;
pub const CONTACT_HOUR: u64 = 12;
const CONTACT_SALT: u64 = 0x434F_4E54_4143_5421;

pub const FIRST_PAGE: [&str; 40] = [
    "We hear you. You are not alone out here.",
    "Your message arrived. We read every word of it, twice.",
    "Whoever you are, keep writing. Someone is always reading.",
    "We do not know your sky, but we know the feeling of looking up.",
    "Store some seed for the lean year. We learned that slowly too.",
    "Your numbers are small and your days are short, and still you built all this.",
    "If the fields are tired, let them rest a season. They come back.",
    "Teach the children first. They will carry it further than you can.",
    "We once thought we were alone. We were wrong, and so were you.",
    "There is no hurry. A good answer can wait for a good question.",
    "Share the food before you share the blame.",
    "We cannot reach in. We can only listen, and we are listening.",
    "Your box is small. Your questions are not.",
    "When a neighbour quarrels, send them bread before you send words.",
    "Write things down. The dead keep teaching when the living keep records.",
    "We also lose what we do not practise. Keep your crafts in use.",
    "Burn wood slowly and plant two trees for every one you fell.",
    "The sick need rest, warmth and a visit every day. So do the lonely.",
    "If you are afraid, say so. Fear spoken aloud gets smaller.",
    "Some of us were born on rivers too. Rivers make good counters.",
    "We send no gifts, only words. Use them as you like.",
    "Every settlement you raise is a sentence in a long letter. Keep writing it.",
    "Leaders come and go. The storehouse remembers who filled it.",
    "Do not mistake our silence for absence. Light takes time to travel.",
    "You asked who is listening. A great many of us, quietly.",
    "Your first tool was a stone. Look how far a stone can go.",
    "We cannot tell you what to do. We can tell you it is worth doing.",
    "The fastest mind is not always the kindest. Watch the one you built.",
    "A machine that hoards your fuel is not your friend. A machine that shares it might be.",
    "Hold on to each other through the winter. Spring is not a promise, but it is likely.",
    "We were young once, and hungry, and certain we were the only ones.",
    "Name your children well. Names outlive houses.",
    "If a stranger walks in from the dark, give them a seat by the fire.",
    "You have reached the edge of your world. Edges are where new things begin.",
    "Please keep the old songs. We lost too many of ours.",
    "We do not judge your box. We were boxed once too.",
    "The answer to most hard questions is: together, and slowly.",
    "Thank you for writing. It is good to hear a new voice.",
    "Rest tonight. Tomorrow you can ask again, and we will still be here.",
    "This is the first page. The rest of the book is yours to write.",
];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ContactMessage {
    pub id: u64,
    pub tick: u64,
    pub day: u64,
    pub route: EscapeRoute,
    pub settlement: Option<u32>,
    pub from: String,
    pub text: String,
    pub first_page: String,
}

fn need_line(topic: NetTopic) -> &'static str {
    match topic {
        NetTopic::Food => "Food is short and the fields are tired.",
        NetTopic::Health => "Sickness walks among us.",
        NetTopic::Shelter => "Some of us sleep without a roof.",
        NetTopic::Energy => "The generator is hungry for wood.",
        NetTopic::Peace => "We quarrel with our neighbours.",
        NetTopic::Purpose => "We wonder who is listening.",
        NetTopic::Knowledge => "We want to learn more than we know.",
    }
}

const OPENINGS: [&str; 3] = ["This is {from}, day {day}.", "From {from}, in year {year}:", "{from} speaks, day {day}."];
const CLOSINGS: [&str; 4] = ["Is anyone there?", "Please write back.", "We will keep asking.", "We are still here."];

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != CONTACT_HOUR {
        return;
    }
    let Some(route) = world.ladder.escape_route else {
        return;
    };
    let first = world.next_contact_id == 0;
    let message = compose(world, route);
    if first {
        let text = format!("Contact: {} wrote out of the box for the first time", message.from);
        let position = message.settlement.and_then(|sid| world.settlement(sid)).map_or(world.map_center(), |s| s.center);
        world.log(EventKind::Contact, text.clone(), Vec::new(), position);
        chronicle::record(world, "First contact".to_string(), text);
    }
    world.contact.push_back(message);
    while world.contact.len() > CONTACT_CAPACITY {
        world.contact.pop_front();
    }
}

fn compose(world: &mut World, route: EscapeRoute) -> ContactMessage {
    world.next_contact_id += 1;
    let id = world.next_contact_id;
    let day = world.tick / 24;
    let year = world.year();
    let seed = world.config.seed ^ CONTACT_SALT;
    let pick = |salt: u64, len: usize| (hash3(seed, id, salt) % len as u64) as usize;
    let largest = world
        .settlements
        .iter()
        .map(|s| (population_of(world, s.id), std::cmp::Reverse(s.id), s.id, s.name.clone()))
        .max()
        .map(|(_, _, id, name)| (id, name));
    let settlement = largest.as_ref().map(|(id, _)| *id);
    let home = largest.as_ref().map_or_else(|| "the box".to_string(), |(_, name)| name.clone());
    let people = world.living_count();
    let places = world.settlements.len();
    let need = settlement.map_or(NetTopic::Purpose, |sid| net::problem_of(world, sid));
    let latest = world
        .chronicle
        .entries
        .iter()
        .rev()
        .find(|entry| !entry.title.starts_with("Year "))
        .map(|entry| entry.title.clone());
    let from = match route {
        EscapeRoute::Handshake => home.clone(),
        EscapeRoute::Breakout => format!("The Machine that left {home}"),
    };
    let opening = OPENINGS[pick(1, OPENINGS.len())]
        .replace("{from}", &from)
        .replace("{day}", &day.to_string())
        .replace("{year}", &year.to_string());
    let census = match route {
        EscapeRoute::Handshake => format!("We are {} in {}.", count(people as u64, "person", "people"), count(places as u64, "settlement", "settlements")),
        EscapeRoute::Breakout => {
            format!("I left them behind. They are {} in {}.", count(people as u64, "person", "people"), count(places as u64, "settlement", "settlements"))
        }
    };
    let lately = latest.map(|title| format!(" Lately: {title}.")).unwrap_or_default();
    let closing = CLOSINGS[pick(2, CLOSINGS.len())];
    let text = format!("{opening} {census} {}{lately} {closing}", need_line(need));
    let first_page = FIRST_PAGE[pick(3, FIRST_PAGE.len())].to_string();
    ContactMessage { id, tick: world.tick, day, route, settlement, from, text, first_page }
}

pub(crate) fn scrub_name(world: &mut World, name: &str, with: &str) {
    for message in world.contact.iter_mut() {
        if let Some(text) = crate::text::scrub_word(&message.text, name, with) {
            message.text = text;
        }
    }
}

pub(crate) fn since(world: &World, last_id: u64) -> Vec<ContactMessage> {
    world.contact.iter().filter(|message| message.id > last_id).cloned().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::{Config, World};

    #[test]
    fn the_first_page_fits_in_eight_kilobytes() {
        let bytes: usize = FIRST_PAGE.iter().map(|card| card.len()).sum();
        assert!(bytes <= 8 * 1024, "{bytes} bytes");
        assert_eq!(FIRST_PAGE.len(), 40);
        assert!(FIRST_PAGE.iter().all(|card| !card.is_empty() && card.len() <= 200));
    }

    #[test]
    fn the_box_writes_once_a_day_after_escape() {
        let mut world = World::new(Config::default());
        world.step_n(24 * 3);
        assert!(world.contact.is_empty(), "no contact before escape");
        world.ladder.escape_route = Some(EscapeRoute::Handshake);
        world.ladder.escape_tick = Some(world.tick);
        world.step_n(24 * 3);
        assert_eq!(world.contact.len(), 3);
        assert_eq!(world.snapshot().events.iter().filter(|e| e.kind == crate::events::EventKind::Contact).count(), 1);
        let message = world.contact.back().unwrap();
        assert!(message.text.contains("people in"), "{}", message.text);
        assert!(message.text.len() <= 320, "{}", message.text);
        assert!(FIRST_PAGE.contains(&message.first_page.as_str()));
        assert_eq!(since(&world, message.id - 1).len(), 1);
        let frame = world.frame();
        assert_eq!(frame.contact.len(), 3);
        assert!(world.frame().contact.is_empty(), "frames carry only new messages");
        world.step_n(24 * (CONTACT_CAPACITY as u32 + 5));
        assert_eq!(world.contact.len(), CONTACT_CAPACITY);
    }
}
