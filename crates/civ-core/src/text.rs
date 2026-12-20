pub fn is_format_char(c: char) -> bool {
    matches!(
        u32::from(c),
        0x00AD
            | 0x0600..=0x0605
            | 0x061C
            | 0x06DD
            | 0x070F
            | 0x0890..=0x0891
            | 0x08E2
            | 0x180E
            | 0x200B..=0x200F
            | 0x202A..=0x202E
            | 0x2060..=0x2064
            | 0x2066..=0x206F
            | 0xFEFF
            | 0xFFF9..=0xFFFB
            | 0x110BD
            | 0x110CD
            | 0x13430..=0x1343F
            | 0x1BCA0..=0x1BCA3
            | 0x1D173..=0x1D17A
            | 0xE0001
            | 0xE0020..=0xE007F
    )
}

pub fn is_line_separator(c: char) -> bool {
    matches!(c, '\u{2028}' | '\u{2029}')
}

pub fn is_unsafe_char(c: char) -> bool {
    c.is_control() || is_format_char(c) || is_line_separator(c)
}

pub fn count(n: impl Into<u64>, singular: &str, plural: &str) -> String {
    let n = n.into();
    format!("{n} {}", if n == 1 { singular } else { plural })
}

pub fn humanize(name: &str) -> String {
    let mut out = String::with_capacity(name.len() + 4);
    for (at, c) in name.chars().enumerate() {
        if at > 0 && c.is_ascii_uppercase() {
            out.push(' ');
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(c);
        }
    }
    out
}

pub fn humanize_debug<T: std::fmt::Debug>(value: &T) -> String {
    humanize(&format!("{value:?}"))
}

pub fn scrub_word(text: &str, word: &str, with: &str) -> Option<String> {
    if word.is_empty() || !text.contains(word) {
        return None;
    }
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    let mut changed = false;
    for (at, _) in text.match_indices(word) {
        let before = text[..at].chars().next_back();
        let after = text[at + word.len()..].chars().next();
        if before.is_some_and(char::is_alphanumeric) || after.is_some_and(char::is_alphanumeric) {
            continue;
        }
        out.push_str(&text[last..at]);
        out.push_str(with);
        last = at + word.len();
        changed = true;
    }
    if !changed {
        return None;
    }
    out.push_str(&text[last..]);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_and_separator_characters_are_unsafe() {
        for c in ['\u{202E}', '\u{2066}', '\u{2069}', '\u{200B}', '\u{200D}', '\u{FEFF}', '\u{2028}', '\u{2029}', '\u{00AD}', '\u{E0041}'] {
            assert!(is_unsafe_char(c), "{:04X}", u32::from(c));
        }
        for c in ['a', ' ', 'é', '中', '\u{1F600}'] {
            assert!(!is_unsafe_char(c), "{c}");
        }
        assert!(is_unsafe_char('\u{0007}'));
    }

    #[test]
    fn counts_agree_with_their_nouns() {
        assert_eq!(count(1u32, "settlement", "settlements"), "1 settlement");
        assert_eq!(count(0u32, "settlement", "settlements"), "0 settlements");
        assert_eq!(count(2u64, "birth", "births"), "2 births");
        assert_eq!(count(1u8, "person", "people"), "1 person");
    }

    #[test]
    fn enum_names_read_as_words() {
        assert_eq!(humanize("CropFailure"), "Crop failure");
        assert_eq!(humanize("SelfImproving"), "Self improving");
        assert_eq!(humanize("Plague"), "Plague");
        assert_eq!(humanize_debug(&Some(1)), "Some(1)");
    }

    #[test]
    fn scrub_word_replaces_whole_words_only() {
        assert_eq!(scrub_word("Wren met Wrenna and Wren.", "Wren", "A guest").as_deref(), Some("A guest met Wrenna and A guest."));
        assert_eq!(scrub_word("Wrenna", "Wren", "A guest"), None);
        assert_eq!(scrub_word("nothing here", "Wren", "A guest"), None);
        assert_eq!(scrub_word("Lost Big Tom", "Big Tom", "A guest").as_deref(), Some("Lost A guest"));
    }
}
