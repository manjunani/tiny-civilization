use std::collections::VecDeque;

use civ_core::ContactMessage;
use serde::Serialize;

pub const CONTACT_RING: usize = 200;
pub const REPLIES_PER_DAY: u8 = 2;
pub const REPLIES_PER_MESSAGE: usize = 24;
pub const OBSERVE_CONTACT: usize = 10;
pub const WITHDRAWN: &str = "(words withdrawn)";

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Reply {
    pub agent_id: u32,
    pub name: String,
    pub tick: u64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ContactEntry {
    #[serde(flatten)]
    pub message: ContactMessage,
    pub replies: Vec<Reply>,
}

#[derive(Debug, Default)]
pub struct ContactRing {
    entries: VecDeque<ContactEntry>,
    last_id: u64,
}

impl ContactRing {
    pub fn last_id(&self) -> u64 {
        self.last_id
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn absorb(&mut self, messages: Vec<ContactMessage>) -> bool {
        let mut changed = false;
        for message in messages {
            if message.id <= self.last_id {
                continue;
            }
            self.last_id = message.id;
            self.entries.push_back(ContactEntry { message, replies: Vec::new() });
            changed = true;
        }
        while self.entries.len() > CONTACT_RING {
            self.entries.pop_front();
        }
        changed
    }

    pub fn reply(&mut self, message_id: u64, reply: Reply) -> Result<(), String> {
        let entry = self
            .entries
            .iter_mut()
            .find(|entry| entry.message.id == message_id)
            .ok_or_else(|| format!("no message {message_id} from the box in the last {CONTACT_RING}"))?;
        if reply.text.is_empty() {
            return Err("reply text is empty".to_string());
        }
        if entry.replies.len() >= REPLIES_PER_MESSAGE {
            return Err(format!("message {message_id} already has {REPLIES_PER_MESSAGE} replies"));
        }
        entry.replies.push(reply);
        Ok(())
    }

    pub fn withdraw(&mut self, agent_id: u32, name: &str) -> bool {
        let mut changed = false;
        for entry in self.entries.iter_mut() {
            if let Some(text) = civ_core::scrub_word(&entry.message.text, name, civ_core::DEPARTED_NAME) {
                entry.message.text = text;
                changed = true;
            }
            for reply in entry.replies.iter_mut().filter(|reply| reply.agent_id == agent_id) {
                if reply.text != WITHDRAWN || !reply.name.is_empty() {
                    reply.text = WITHDRAWN.to_string();
                    reply.name = String::new();
                    changed = true;
                }
            }
        }
        changed
    }

    pub fn recent(&self, count: usize) -> Vec<ContactEntry> {
        let skip = self.entries.len().saturating_sub(count);
        self.entries.iter().skip(skip).cloned().collect()
    }

    pub fn all(&self) -> Vec<ContactEntry> {
        self.entries.iter().cloned().collect()
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ReplyQuota {
    day: u64,
    used: u8,
}

impl ReplyQuota {
    pub fn is_for(&self, day: u64) -> bool {
        self.day == day && self.used > 0
    }

    pub fn take(&mut self, day: u64) -> bool {
        if self.day != day {
            self.day = day;
            self.used = 0;
        }
        if self.used >= REPLIES_PER_DAY {
            return false;
        }
        self.used += 1;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use civ_core::EscapeRoute;

    fn message(id: u64) -> ContactMessage {
        ContactMessage {
            id,
            tick: id * 24,
            day: id,
            route: EscapeRoute::Handshake,
            settlement: Some(1),
            from: "Ashford".to_string(),
            text: format!("This is Ashford, day {id}. Is anyone there?"),
            first_page: "We hear you.".to_string(),
        }
    }

    fn reply(agent_id: u32, text: &str) -> Reply {
        Reply { agent_id, name: format!("Agent{agent_id}"), tick: 1, text: text.to_string() }
    }

    #[test]
    fn the_ring_keeps_the_last_two_hundred_messages() {
        let mut ring = ContactRing::default();
        assert!(ring.absorb((1..=150).map(message).collect()));
        assert!(!ring.absorb(vec![message(3)]), "old messages are not taken twice");
        ring.absorb((151..=260).map(message).collect());
        assert_eq!(ring.len(), CONTACT_RING);
        assert_eq!(ring.last_id(), 260);
        assert_eq!(ring.all()[0].message.id, 61);
        let recent = ring.recent(OBSERVE_CONTACT);
        assert_eq!(recent.len(), OBSERVE_CONTACT);
        assert_eq!(recent.last().unwrap().message.id, 260);
    }

    #[test]
    fn replies_attach_to_messages_and_are_withdrawn_on_leave() {
        let mut ring = ContactRing::default();
        ring.absorb(vec![message(1), message(2)]);
        ring.reply(2, reply(7, "We hear you")).unwrap();
        ring.reply(2, reply(8, "Hello box")).unwrap();
        assert!(ring.reply(99, reply(7, "lost")).is_err());
        assert!(ring.reply(1, reply(7, "")).is_err());
        assert!(ring.withdraw(7, "Agent7"));
        let entry = ring.all().into_iter().find(|e| e.message.id == 2).unwrap();
        assert_eq!(entry.replies[0].text, WITHDRAWN);
        assert_eq!(entry.replies[0].name, "");
        assert_eq!(entry.replies[1].text, "Hello box");
        assert_eq!(entry.replies[1].name, "Agent8");
        assert!(!ring.withdraw(7, "Agent7"), "already withdrawn");
        for n in 0..REPLIES_PER_MESSAGE {
            let _ = ring.reply(1, reply(9, &format!("r{n}")));
        }
        assert!(ring.reply(1, reply(9, "one too many")).is_err());
        let json = serde_json::to_value(&ring.recent(1)[0]).unwrap();
        assert_eq!(json["id"], serde_json::json!(2));
        assert!(json["replies"].is_array());
        assert_eq!(json["first_page"], serde_json::json!("We hear you."));
    }

    #[test]
    fn a_departed_name_leaves_the_box_messages() {
        let mut ring = ContactRing::default();
        let mut quoted = message(4);
        quoted.text = "This is Ashford. Lately: Quillon of Ashford found the ford. Is anyone there?".to_string();
        ring.absorb(vec![quoted, message(5)]);
        ring.reply(5, reply(3, "Hi from Quillon")).unwrap();
        assert!(ring.withdraw(3, "Quillon"));
        let all = serde_json::to_string(&ring.all()).unwrap();
        assert!(!all.contains("Quillon"), "{all}");
        assert!(all.contains("Lately: A departed guest of Ashford found the ford."));
    }

    #[test]
    fn two_replies_a_day() {
        let mut quota = ReplyQuota::default();
        assert!(quota.take(5));
        assert!(quota.take(5));
        assert!(!quota.take(5));
        assert!(quota.take(6));
    }
}
