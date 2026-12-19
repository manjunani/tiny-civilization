use std::sync::{Mutex, PoisonError};

use crate::random;

#[derive(Default)]
pub struct TokenTable {
    entries: Mutex<Vec<(u32, String)>>,
}

impl TokenTable {
    pub fn insert(&self, agent_id: u32, token: String) {
        let mut entries = self.entries.lock().unwrap_or_else(PoisonError::into_inner);
        entries.retain(|(id, _)| *id != agent_id);
        entries.push((agent_id, token));
    }

    pub fn remove(&self, agent_id: u32) {
        self.entries.lock().unwrap_or_else(PoisonError::into_inner).retain(|(id, _)| *id != agent_id);
    }

    pub fn find(&self, token: &str) -> Option<u32> {
        let entries = self.entries.lock().unwrap_or_else(PoisonError::into_inner);
        let mut found = None;
        for (agent_id, known) in entries.iter() {
            if random::constant_time_eq(known.as_bytes(), token.as_bytes()) {
                found = Some(*agent_id);
            }
        }
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_resolve_until_removed() {
        let table = TokenTable::default();
        table.insert(1, "a".repeat(64));
        table.insert(2, "b".repeat(64));
        assert_eq!(table.find(&"a".repeat(64)), Some(1));
        assert_eq!(table.find(&"b".repeat(64)), Some(2));
        assert_eq!(table.find("nope"), None);
        table.remove(1);
        assert_eq!(table.find(&"a".repeat(64)), None);
    }
}
