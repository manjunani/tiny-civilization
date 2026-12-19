use crate::rng::{Rng, hash3};

pub const BODY_LEN: usize = 16;
pub const MAX_RULES: usize = 24;
pub const SIG_LEN: usize = 8;

pub const SIZE: usize = 0;
pub const PIGMENT: usize = 1;
pub const CHEM: usize = 2;
pub const MOUTH: usize = 3;
pub const FLAGELLUM: usize = 4;
pub const ADHESION: usize = 5;
pub const ARMOUR: usize = 6;
pub const SPIKE: usize = 7;
pub const EYE: usize = 8;
pub const MEMBRANE: usize = 9;
pub const SIGNAL_COLOUR: usize = 10;
pub const TINT: usize = 11;
pub const EVOLVING_BODY: usize = 12;

pub const BODY_NAMES: [&str; EVOLVING_BODY] = [
    "size",
    "pigment",
    "chemistry_uptake",
    "mouth",
    "flagellum",
    "adhesion",
    "armour",
    "spike",
    "eye_range",
    "membrane",
    "signal_colour",
    "tint",
];

const SIG_SALT: u64 = 0x5EED_0F_6E0E;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sensor {
    Energy,
    Age,
    Light,
    Chemistry,
    Nutrient,
    Detritus,
    Crowding,
    KinNear,
    OtherSize,
    OtherDistance,
    SignalA,
    SignalB,
    Bonded,
    Land,
    MemoryA,
    MemoryB,
    Chance,
    Mass,
    LightAhead,
    Season,
}

pub const SENSORS: [Sensor; 20] = [
    Sensor::Energy,
    Sensor::Age,
    Sensor::Light,
    Sensor::Chemistry,
    Sensor::Nutrient,
    Sensor::Detritus,
    Sensor::Crowding,
    Sensor::KinNear,
    Sensor::OtherSize,
    Sensor::OtherDistance,
    Sensor::SignalA,
    Sensor::SignalB,
    Sensor::Bonded,
    Sensor::Land,
    Sensor::MemoryA,
    Sensor::MemoryB,
    Sensor::Chance,
    Sensor::Mass,
    Sensor::LightAhead,
    Sensor::Season,
];

impl Sensor {
    pub fn from_code(code: u8) -> Sensor {
        SENSORS[usize::from(code) % SENSORS.len()]
    }

    pub fn code(self) -> u8 {
        SENSORS.iter().position(|sensor| *sensor == self).unwrap_or(0) as u8
    }

    pub fn is_signal(self) -> bool {
        matches!(self, Sensor::SignalA | Sensor::SignalB)
    }

    pub fn is_memory(self) -> bool {
        matches!(self, Sensor::MemoryA | Sensor::MemoryB)
    }

    fn words(self) -> (&'static str, &'static str, &'static str) {
        match self {
            Sensor::Energy => ("energy", "low", "high"),
            Sensor::Age => ("it", "young", "old"),
            Sensor::Light => ("light", "dim", "bright"),
            Sensor::Chemistry => ("vent chemistry", "faint", "strong"),
            Sensor::Nutrient => ("nutrient", "scarce", "plentiful"),
            Sensor::Detritus => ("detritus", "scarce", "plentiful"),
            Sensor::Crowding => ("the neighbourhood", "empty", "crowded"),
            Sensor::KinNear => ("kin", "absent", "near"),
            Sensor::OtherSize => ("the nearest cell", "smaller", "larger"),
            Sensor::OtherDistance => ("the nearest cell", "close", "far"),
            Sensor::SignalA => ("signal A", "quiet", "heard"),
            Sensor::SignalB => ("signal B", "quiet", "heard"),
            Sensor::Bonded => ("its colony", "small", "large"),
            Sensor::Land => ("the ground", "wet", "dry"),
            Sensor::MemoryA => ("memory A", "low", "high"),
            Sensor::MemoryB => ("memory B", "low", "high"),
            Sensor::Chance => ("a coin toss", "tails", "heads"),
            Sensor::Mass => ("its body", "thin", "full"),
            Sensor::LightAhead => ("the light ahead", "dimmer", "brighter"),
            Sensor::Season => ("the season", "dark", "bright"),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Rest,
    Forward,
    Toward,
    Away,
    Turn,
    Absorb,
    EatDetritus,
    Bite,
    Divide,
    Bond,
    Release,
    Share,
    Signal,
    Mate,
    Deposit,
    Remember,
}

pub const ACTIONS: [Action; 16] = [
    Action::Rest,
    Action::Forward,
    Action::Toward,
    Action::Away,
    Action::Turn,
    Action::Absorb,
    Action::EatDetritus,
    Action::Bite,
    Action::Divide,
    Action::Bond,
    Action::Release,
    Action::Share,
    Action::Signal,
    Action::Mate,
    Action::Deposit,
    Action::Remember,
];

impl Action {
    pub fn from_code(code: u8) -> Action {
        ACTIONS[usize::from(code & 15)]
    }

    pub fn code(self) -> u8 {
        ACTIONS.iter().position(|action| *action == self).unwrap_or(0) as u8
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Target {
    Light,
    Chemistry,
    Detritus,
    Nutrient,
    Kin,
    Stranger,
    Smaller,
    Larger,
    SignalA,
    SignalB,
}

impl Target {
    pub fn from_arg(arg: u8) -> Target {
        match arg & 15 {
            8 => Target::SignalA,
            9 => Target::SignalB,
            _ => Target::from_low_bits(arg),
        }
    }

    fn from_low_bits(arg: u8) -> Target {
        match arg & 7 {
            0 => Target::Light,
            1 => Target::Chemistry,
            2 => Target::Detritus,
            3 => Target::Nutrient,
            4 => Target::Kin,
            5 => Target::Stranger,
            6 => Target::Smaller,
            _ => Target::Larger,
        }
    }

    fn noun(self) -> &'static str {
        match self {
            Target::Light => "the light",
            Target::Chemistry => "the vents",
            Target::Detritus => "detritus",
            Target::Nutrient => "nutrients",
            Target::Kin => "kin",
            Target::Stranger => "strangers",
            Target::Smaller => "smaller cells",
            Target::Larger => "larger cells",
            Target::SignalA => "the call of signal A",
            Target::SignalB => "the call of signal B",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Condition {
    pub sensor: Sensor,
    pub above: bool,
    pub value: u8,
}

impl Condition {
    pub fn always_true(self) -> bool {
        (self.above && self.value == 0 && matches!(self.sensor, Sensor::Energy | Sensor::Mass)) || (!self.above && self.value == 255 && self.sensor != Sensor::Chance)
    }

    pub fn holds(self, reading: u8) -> bool {
        if self.above { reading > self.value } else { reading < self.value }
    }

    fn text(self) -> String {
        let (subject, low, high) = self.sensor.words();
        let phrase = match (self.above, self.value) {
            (true, 0..=63) => format!("not very {low}"),
            (true, 64..=159) => format!("fairly {high}"),
            (true, 160..=223) => high.to_string(),
            (true, _) => format!("very {high}"),
            (false, 193..=255) => format!("not very {high}"),
            (false, 96..=192) => format!("fairly {low}"),
            (false, 32..=95) => low.to_string(),
            (false, _) => format!("very {low}"),
        };
        match self.sensor {
            Sensor::KinNear => {
                if self.above {
                    "kin are near".to_string()
                } else {
                    "no kin are near".to_string()
                }
            }
            Sensor::Chance => {
                if self.above {
                    "a coin toss comes up heads".to_string()
                } else {
                    "a coin toss comes up tails".to_string()
                }
            }
            Sensor::SignalA | Sensor::SignalB if self.above => format!("{subject} is heard"),
            Sensor::SignalA | Sensor::SignalB => format!("{subject} is quiet"),
            _ => format!("{subject} is {phrase}"),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rule {
    pub first: Condition,
    pub second: Option<Condition>,
    pub action: Action,
    pub arg: u8,
}

pub fn second_value(level: u8) -> u8 {
    (level & 7) * 32 + 16
}

impl Rule {
    pub fn decode(bytes: [u8; 4]) -> Rule {
        let first = Condition { sensor: Sensor::from_code(bytes[0] & 31), above: bytes[0] & 32 != 0, value: bytes[1] };
        let second = (bytes[0] & 64 != 0).then(|| Condition {
            sensor: Sensor::from_code(bytes[2] & 31),
            above: bytes[0] & 128 != 0,
            value: second_value(bytes[2] >> 5),
        });
        Rule { first, second, action: Action::from_code(bytes[3] & 15), arg: bytes[3] >> 4 }
    }

    pub fn encode(self) -> [u8; 4] {
        let mut b0 = self.first.sensor.code() & 31;
        if self.first.above {
            b0 |= 32;
        }
        let mut b2 = 0;
        if let Some(second) = self.second {
            b0 |= 64;
            if second.above {
                b0 |= 128;
            }
            b2 = (second.sensor.code() & 31) | ((second.value / 32).min(7) << 5);
        }
        [b0, self.first.value, b2, (self.action.code() & 15) | ((self.arg & 15) << 4)]
    }

    pub fn reads(self, sensor: Sensor) -> bool {
        self.first.sensor == sensor || self.second.is_some_and(|second| second.sensor == sensor)
    }

    pub fn text(self) -> String {
        let mut conditions: Vec<String> = Vec::with_capacity(2);
        for condition in [Some(self.first), self.second].into_iter().flatten() {
            if !condition.always_true() {
                conditions.push(condition.text());
            }
        }
        let action = action_text(self.action, self.arg);
        if conditions.is_empty() {
            let mut chars = action.chars();
            match chars.next() {
                Some(head) => format!("Always {}{}", head.to_lowercase(), chars.as_str()),
                None => "Always rest".to_string(),
            }
        } else {
            format!("If {}, {}", conditions.join(" and "), action)
        }
    }
}

pub fn action_text(action: Action, arg: u8) -> String {
    match action {
        Action::Rest => "rest".to_string(),
        Action::Forward => "swim ahead".to_string(),
        Action::Toward => format!("swim toward {}", Target::from_arg(arg).noun()),
        Action::Away => format!("move away from {}", Target::from_arg(arg).noun()),
        Action::Turn => match arg & 7 {
            0 if arg & 8 != 0 => "turn at random".to_string(),
            0 => "keep its heading".to_string(),
            1 | 2 | 3 => "turn right".to_string(),
            4 => "turn around".to_string(),
            _ => "turn left".to_string(),
        },
        Action::Absorb => "absorb nutrients".to_string(),
        Action::EatDetritus => "eat detritus".to_string(),
        Action::Bite => match arg & 3 {
            0 => "bite a neighbour".to_string(),
            1 => "bite a stranger".to_string(),
            2 => "bite a smaller cell".to_string(),
            _ => "bite the weakest neighbour".to_string(),
        },
        Action::Divide => {
            let share = (u32::from(arg & 7) + 1) * 100 / 9;
            if arg & 8 != 0 {
                format!("divide and stay bonded, giving the child {share}% of its energy")
            } else {
                format!("divide, giving the child {share}% of its energy")
            }
        }
        Action::Bond => {
            if arg & 1 != 0 {
                "bond with kin".to_string()
            } else {
                "bond with a neighbour".to_string()
            }
        }
        Action::Release => "release its bonds".to_string(),
        Action::Share => {
            if arg & 8 != 0 {
                "share energy with hungry kin".to_string()
            } else {
                "share energy with its colony".to_string()
            }
        }
        Action::Signal => {
            let channel = if arg & 1 == 0 { "A" } else { "B" };
            if arg >> 1 >= 4 { format!("call loudly with signal {channel}") } else { format!("emit signal {channel}") }
        }
        Action::Mate => "mate with kin".to_string(),
        Action::Deposit => {
            if arg & 1 == 0 {
                "deposit matter to build".to_string()
            } else {
                "pick up built matter".to_string()
            }
        }
        Action::Remember => {
            let slot = if arg & 1 == 0 { "A" } else { "B" };
            format!("set memory {slot} to {}", u32::from(arg >> 1) * 36)
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Genome {
    pub body: [u8; BODY_LEN],
    pub rules: [[u8; 4]; MAX_RULES],
    pub len: u8,
}

impl Genome {
    pub fn empty() -> Genome {
        Genome { body: [0; BODY_LEN], rules: [[0; 4]; MAX_RULES], len: 0 }
    }

    pub fn rules(&self) -> &[[u8; 4]] {
        &self.rules[..usize::from(self.len)]
    }

    pub fn push(&mut self, rule: [u8; 4]) -> bool {
        if usize::from(self.len) >= MAX_RULES {
            return false;
        }
        self.rules[usize::from(self.len)] = rule;
        self.len += 1;
        true
    }

    pub fn has_action(&self, action: Action) -> bool {
        self.rules().iter().any(|rule| Action::from_code(rule[3] & 15) == action)
    }

    pub fn signature(&self) -> [u32; SIG_LEN] {
        let mut sig = [u32::MAX; SIG_LEN];
        for rule in self.rules() {
            let code = u64::from(u32::from_le_bytes(*rule));
            for (slot, value) in sig.iter_mut().enumerate() {
                let hashed = (hash3(SIG_SALT, slot as u64, code) >> 32) as u32;
                if hashed < *value {
                    *value = hashed;
                }
            }
        }
        sig
    }

    pub fn distance(&self, sig: &[u32; SIG_LEN], other: &Genome, other_sig: &[u32; SIG_LEN]) -> u32 {
        let body: u32 = (0..EVOLVING_BODY).map(|index| u32::from(self.body[index].abs_diff(other.body[index]))).sum();
        let mismatched = sig.iter().zip(other_sig.iter()).filter(|(a, b)| a != b).count() as u32;
        body / 4 + mismatched * 12
    }
}

fn random_rule(rng: &mut Rng) -> [u8; 4] {
    let raw = rng.next_u64();
    [raw as u8, (raw >> 8) as u8, (raw >> 16) as u8, (raw >> 24) as u8]
}

fn nudge(value: u8, rng: &mut Rng) -> u8 {
    let delta = rng.between(-14, 14);
    (i32::from(value) + delta).clamp(0, 255) as u8
}

fn mutate_rule(rule: [u8; 4], rng: &mut Rng) -> [u8; 4] {
    let mut out = rule;
    let byte = rng.below(4) as usize;
    if rng.below(2) == 0 {
        out[byte] ^= 1 << rng.below(8);
    } else if byte == 1 {
        out[byte] = nudge(out[byte], rng);
    } else {
        out[byte] = rng.next_u64() as u8;
    }
    out
}

pub(crate) fn mutate(parent: &Genome, rng: &mut Rng, rate_permille: u32) -> (Genome, u32) {
    let mut child = *parent;
    let mut new_mask = 0u32;
    for index in 0..EVOLVING_BODY {
        if rng.below(16) == 0 {
            child.body[index] = nudge(child.body[index], rng);
        }
    }
    for index in 0..usize::from(child.len) {
        if rng.below(1000) < rate_permille {
            child.rules[index] = mutate_rule(child.rules[index], rng);
            new_mask |= 1 << index;
        }
    }
    let structural = rng.below(1000);
    let len = usize::from(child.len);
    if structural < rate_permille / 3 && len < MAX_RULES {
        let at = rng.below(len as u32 + 1) as usize;
        child.rules.copy_within(at..len, at + 1);
        child.rules[at] = random_rule(rng);
        child.len += 1;
        new_mask = insert_bit(new_mask, at);
    } else if structural < rate_permille * 2 / 3 && len > 1 {
        let at = rng.below(len as u32) as usize;
        child.rules.copy_within(at + 1..len, at);
        child.len -= 1;
        child.rules[usize::from(child.len)] = [0; 4];
        new_mask = remove_bit(new_mask, at);
    } else if structural < rate_permille && len < MAX_RULES && len > 0 {
        let from = rng.below(len as u32) as usize;
        let rule = child.rules[from];
        let at = rng.below(len as u32 + 1) as usize;
        child.rules.copy_within(at..len, at + 1);
        child.rules[at] = mutate_rule(rule, rng);
        child.len += 1;
        new_mask = insert_bit(new_mask, at);
    }
    (child, new_mask)
}

fn insert_bit(mask: u32, at: usize) -> u32 {
    let low = mask & ((1u32 << at) - 1);
    let high = (mask >> at) << (at + 1);
    (low | high | (1 << at)) & ((1u32 << MAX_RULES) - 1)
}

fn remove_bit(mask: u32, at: usize) -> u32 {
    let low = mask & ((1u32 << at) - 1);
    let high = (mask >> (at + 1)) << at;
    low | high
}

pub(crate) fn crossover(a: &Genome, b: &Genome, rng: &mut Rng) -> Genome {
    let mut child = Genome::empty();
    let pick = rng.next_u64();
    for index in 0..BODY_LEN {
        child.body[index] = if pick >> index & 1 == 0 { a.body[index] } else { b.body[index] };
    }
    let cut_a = rng.below(u32::from(a.len) + 1) as usize;
    let cut_b = cut_a.min(usize::from(b.len));
    for rule in a.rules()[..cut_a].iter().chain(b.rules()[cut_b..].iter()) {
        if !child.push(*rule) {
            break;
        }
    }
    if child.len == 0 {
        let source = if a.len > 0 { a } else { b };
        for rule in source.rules().iter().take(1) {
            child.push(*rule);
        }
    }
    child
}

fn condition(sensor: Sensor, above: bool, value: u8) -> Condition {
    Condition { sensor, above, value }
}

fn rule(first: Condition, second: Option<Condition>, action: Action, arg: u8) -> [u8; 4] {
    Rule { first, second, action, arg }.encode()
}

pub(crate) fn random_replicator(rng: &mut Rng) -> Genome {
    let mut genome = Genome::empty();
    let mut range = |hi: u32| rng.below(hi) as u8;
    genome.body[SIZE] = range(48);
    genome.body[PIGMENT] = range(256);
    genome.body[CHEM] = range(256);
    genome.body[MOUTH] = range(140);
    genome.body[FLAGELLUM] = range(110);
    genome.body[ADHESION] = range(90);
    genome.body[ARMOUR] = range(64);
    genome.body[SPIKE] = range(80);
    genome.body[EYE] = range(90);
    genome.body[MEMBRANE] = range(64);
    genome.body[SIGNAL_COLOUR] = range(256);
    genome.body[TINT] = range(256);
    let energy_gate = 60 + rng.below(100) as u8;
    genome.push(rule(condition(Sensor::Energy, true, energy_gate), Some(condition(Sensor::Mass, true, second_value(5))), Action::Divide, 3 + rng.below(2) as u8));
    if rng.below(2) == 0 {
        genome.push(random_rule(rng));
    }
    genome.push(rule(condition(Sensor::Nutrient, true, rng.below(8) as u8), None, Action::Absorb, 0));
    if rng.below(2) == 0 {
        genome.push(rule(condition(Sensor::Light, false, 60 + rng.below(80) as u8), None, Action::Toward, 0));
    }
    genome.push(random_rule(rng));
    genome
}
