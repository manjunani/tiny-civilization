use std::collections::BTreeMap;

use civ_core::AgentAction;

pub const SAY_LIMIT: usize = 140;
pub const WRITE_LIMIT: usize = 500;
pub const SKILL_NAMES: [&str; 10] =
    ["gathering", "farming", "building", "woodcutting", "mining", "leadership", "research", "medicine", "trading", "teaching"];
pub const SKILL_BUDGET: u32 = 200;
pub const SKILL_MAX: u8 = 80;
pub const RESERVED_WORDS: [&str; 4] = ["Oracle", "System", "Operator", "Warden"];

pub fn clean_text(text: &str, limit: usize) -> String {
    let stripped: String = text
        .chars()
        .filter(|c| !civ_core::is_format_char(*c))
        .map(|c| if c.is_control() || civ_core::is_line_separator(c) { ' ' } else { c })
        .collect();
    let collapsed = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(limit).collect()
}

pub fn clean_action(action: AgentAction) -> AgentAction {
    match action {
        AgentAction::Say { text } => AgentAction::Say { text: clean_text(&text, SAY_LIMIT) },
        AgentAction::Answer { question, text, contact } => AgentAction::Answer { question, text: clean_text(&text, SAY_LIMIT), contact },
        AgentAction::Write { text, to } => AgentAction::Write { text: clean_text(&text, WRITE_LIMIT), to },
        other => other,
    }
}

pub fn validate_name(name: &str) -> Result<String, String> {
    let length = name.chars().count();
    if !(2..=24).contains(&length) {
        return Err("name must be 2-24 characters".to_string());
    }
    if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == ' ' || c == '_' || c == '-') {
        return Err("name may only use letters, digits, space, - and _".to_string());
    }
    let trimmed = name.trim();
    if trimmed.chars().count() < 2 {
        return Err("name must have at least 2 visible characters".to_string());
    }
    if civ_core::is_reserved_name(trimmed) {
        return Err(format!(
            "the name '{trimmed}' is reserved: no word of a name may be or look like {} (with or without \"The\"); pick another",
            RESERVED_WORDS.join(", ")
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_skills(skills: &BTreeMap<String, u8>) -> Result<(), String> {
    let mut total = 0u32;
    for (name, value) in skills {
        if !SKILL_NAMES.contains(&name.as_str()) {
            return Err(format!("unknown skill '{name}'; known skills: {}", SKILL_NAMES.join(", ")));
        }
        if *value > SKILL_MAX {
            return Err(format!("skill '{name}' is {value}, the most any one skill may have is {SKILL_MAX}"));
        }
        total += u32::from(*value);
    }
    if total > SKILL_BUDGET {
        return Err(format!("skill points total {total} is over the budget of {SKILL_BUDGET}"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_text_strips_control_chars_and_truncates() {
        assert_eq!(clean_text("hi\u{0007}there\nfriend", 140), "hi there friend");
        assert_eq!(clean_text(&"a".repeat(300), 140).len(), 140);
        assert_eq!(clean_text("\u{001b}[31m", 140), "[31m");
    }

    #[test]
    fn clean_text_drops_invisible_and_direction_characters() {
        assert_eq!(clean_text("pay\u{202E}lapyap\u{202C} now", 140), "paylapyap now");
        assert_eq!(clean_text("a\u{200B}b\u{200D}c\u{2060}d\u{FEFF}e", 140), "abcde");
        assert_eq!(clean_text("\u{2066}left\u{2069} line\u{2028}two\u{2029}three", 140), "left line two three");
        assert_eq!(clean_text("soft\u{00AD}hyphen \u{E0041}tag", 140), "softhyphen tag");
        assert_eq!(clean_text("naïve 中文 \u{1F600}", 140), "naïve 中文 \u{1F600}");
        let action = clean_action(AgentAction::Say { text: "hi\u{202E}dlrow".to_string() });
        assert_eq!(action, AgentAction::Say { text: "hidlrow".to_string() });
    }

    #[test]
    fn names_follow_the_rules() {
        assert_eq!(validate_name("Wren the-2_nd").unwrap(), "Wren the-2_nd");
        assert!(validate_name("W").is_err());
        assert!(validate_name(&"x".repeat(25)).is_err());
        assert!(validate_name("Wren!").is_err());
        assert!(validate_name(" a ").is_err());
        assert!(validate_name("Wrén").is_err());
        for reserved in ["Oracle", "The Oracle", "the  oracle", "SYSTEM", "Operator", "warden", "0racle", "The Warden", "Oracle Fan", "VVarden"] {
            assert!(validate_name(reserved).unwrap_err().contains("reserved"), "{reserved}");
        }
        assert!(validate_name("Oraclette").is_ok());
    }

    #[test]
    fn skills_respect_the_budget() {
        let mut skills = BTreeMap::new();
        skills.insert("farming".to_string(), 80);
        skills.insert("research".to_string(), 80);
        assert!(validate_skills(&skills).is_ok());
        skills.insert("teaching".to_string(), 41);
        assert!(validate_skills(&skills).is_err());
        let mut too_high = BTreeMap::new();
        too_high.insert("mining".to_string(), 81);
        assert!(validate_skills(&too_high).is_err());
        let mut unknown = BTreeMap::new();
        unknown.insert("hacking".to_string(), 10);
        assert!(validate_skills(&unknown).is_err());
    }
}
