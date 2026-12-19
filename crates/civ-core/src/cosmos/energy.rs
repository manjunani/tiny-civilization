use serde::{Deserialize, Serialize};

use super::tables::{LOG_ADD_MICRO, LOG10_MANTISSA_MICRO, POW10_FRAC_NANO};

pub const SAGAN_BASE_MILLIDEX: i32 = 6_000;
pub const TYPE_ONE_MILLIDEX: i32 = 16_000;
pub const EARTH_CEILING_MILLIDEX: i32 = 14_500;
const LOG10_TWO_MICRO: i64 = 301_030;
const LOG_ADD_STEP: i32 = 32;

pub fn log10_milli(value: u64) -> Option<i32> {
    if value == 0 {
        return None;
    }
    let bits = 63 - value.leading_zeros();
    let fraction = if bits >= 16 { (value >> (bits - 16)) & 0xFFFF } else { (value << (16 - bits)) & 0xFFFF };
    let index = (fraction >> 8) as usize;
    let rest = (fraction & 0xFF) as i64;
    let low = i64::from(LOG10_MANTISSA_MICRO[index]);
    let high = i64::from(LOG10_MANTISSA_MICRO[index + 1]);
    let mantissa = low + (high - low) * rest / 256;
    let micro = i64::from(bits) * LOG10_TWO_MICRO + mantissa;
    Some(((micro + 500) / 1000) as i32)
}

pub fn log_add(a: i32, b: i32) -> i32 {
    let (high, gap) = if a >= b { (a, a - b) } else { (b, b - a) };
    let index = (gap / LOG_ADD_STEP) as usize;
    if index + 1 >= LOG_ADD_MICRO.len() {
        return high;
    }
    let rest = i64::from(gap % LOG_ADD_STEP);
    let low = i64::from(LOG_ADD_MICRO[index]);
    let next = i64::from(LOG_ADD_MICRO[index + 1]);
    let micro = low + (next - low) * rest / i64::from(LOG_ADD_STEP);
    high + ((micro + 500) / 1000) as i32
}

pub fn log_sum(values: impl IntoIterator<Item = i32>) -> Option<i32> {
    values.into_iter().fold(None, |total, value| Some(total.map_or(value, |total| log_add(total, value))))
}

pub fn pow10_milli(millidex: i32) -> u64 {
    if millidex <= 0 {
        return 1;
    }
    let whole = millidex / 1000;
    let fraction = i64::from(millidex % 1000) * 256;
    let index = (fraction / 1000) as usize;
    let rest = fraction % 1000;
    let low = POW10_FRAC_NANO[index] as i64;
    let high = POW10_FRAC_NANO[index + 1] as i64;
    let nano = (low + (high - low) * rest / 1000) as u128;
    let scaled = if whole >= 9 {
        10u128.checked_pow((whole - 9) as u32).and_then(|power| nano.checked_mul(power))
    } else {
        Some(nano / 10u128.pow((9 - whole) as u32))
    };
    scaled.map_or(u64::MAX, |value| value.min(u128::from(u64::MAX)) as u64)
}

pub fn k_milli(millidex: i32) -> i32 {
    ((millidex - SAGAN_BASE_MILLIDEX) / 10).max(0)
}

pub fn millidex_for_k(k_milli: i32) -> i32 {
    k_milli * 10 + SAGAN_BASE_MILLIDEX
}

pub fn ratio_milli(numerator: u64, denominator: u64) -> u16 {
    if denominator == 0 {
        return 0;
    }
    (u128::from(numerator) * 1000 / u128::from(denominator)).min(1000) as u16
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum EnergySource {
    Food,
    Wood,
    Farm,
    WindWater,
    Generator,
    Grid,
    Machine,
    Mirrors,
    Swarm,
    Stars,
    Galaxies,
    Multiverse,
}

pub(crate) const LEDGER_SOURCES: usize = 8;
pub(crate) const LEDGER_DAYS: usize = 30;

pub(crate) const LEDGER_ORDER: [EnergySource; LEDGER_SOURCES] = [
    EnergySource::Food,
    EnergySource::Wood,
    EnergySource::Farm,
    EnergySource::WindWater,
    EnergySource::Generator,
    EnergySource::Grid,
    EnergySource::Machine,
    EnergySource::Mirrors,
];

pub(crate) struct Tuning;

impl Tuning {
    pub const FOOD: i32 = 6_300;
    pub const WOOD: i32 = 7_000;
    pub const FARM: i32 = 7_300;
    pub const WIND_WATER: i32 = 9_700;
    pub const GENERATOR: i32 = 11_500;
    pub const GRID: i32 = 12_200;
    pub const MACHINE_PER_HUNDREDTH: i32 = 10_500;
    pub const MIRRORS: i32 = 13_000;

    pub fn weight(source: EnergySource) -> i32 {
        match source {
            EnergySource::Food => Tuning::FOOD,
            EnergySource::Wood => Tuning::WOOD,
            EnergySource::Farm => Tuning::FARM,
            EnergySource::WindWater => Tuning::WIND_WATER,
            EnergySource::Generator => Tuning::GENERATOR,
            EnergySource::Grid => Tuning::GRID,
            EnergySource::Machine => Tuning::MACHINE_PER_HUNDREDTH,
            EnergySource::Mirrors => Tuning::MIRRORS,
            _ => 0,
        }
    }
}

impl EnergySource {
    pub(crate) fn slot(self) -> Option<usize> {
        LEDGER_ORDER.iter().position(|source| *source == self)
    }

    pub(crate) fn captured(self) -> bool {
        !matches!(self, EnergySource::Food | EnergySource::Wood)
    }

    pub(crate) fn used(self) -> bool {
        matches!(self, EnergySource::Food | EnergySource::Wood | EnergySource::Generator)
    }
}

#[derive(Clone, Debug)]
pub(crate) struct EnergyLedger {
    today: [u64; LEDGER_SOURCES],
    days: [[u64; LEDGER_SOURCES]; LEDGER_DAYS],
    head: usize,
    filled: usize,
}

impl Default for EnergyLedger {
    fn default() -> EnergyLedger {
        EnergyLedger { today: [0; LEDGER_SOURCES], days: [[0; LEDGER_SOURCES]; LEDGER_DAYS], head: 0, filled: 0 }
    }
}

impl EnergyLedger {
    pub fn add(&mut self, source: EnergySource, units: u64) {
        if let Some(slot) = source.slot() {
            self.today[slot] = self.today[slot].saturating_add(units);
        }
    }

    pub fn close_day(&mut self) {
        self.days[self.head] = self.today;
        self.head = (self.head + 1) % LEDGER_DAYS;
        self.filled = (self.filled + 1).min(LEDGER_DAYS);
        self.today = [0; LEDGER_SOURCES];
    }

    pub fn units(&self, source: EnergySource) -> u64 {
        let Some(slot) = source.slot() else {
            return 0;
        };
        self.days.iter().take(self.filled.max(1)).map(|day| day[slot]).fold(0u64, u64::saturating_add)
    }

    pub fn days(&self) -> usize {
        self.filled
    }

    pub fn source_millidex(&self, source: EnergySource) -> Option<i32> {
        if self.filled == 0 {
            return None;
        }
        let total = log10_milli(self.units(source))?;
        let days = log10_milli(self.filled as u64).unwrap_or(0);
        Some(Tuning::weight(source) + total - days)
    }

    pub fn sources(&self) -> Vec<(EnergySource, i32)> {
        LEDGER_ORDER.iter().filter_map(|source| self.source_millidex(*source).map(|millidex| (*source, millidex))).collect()
    }

    pub fn total(&self, keep: impl Fn(EnergySource) -> bool) -> Option<i32> {
        log_sum(self.sources().into_iter().filter(|(source, _)| keep(*source)).map(|(_, millidex)| millidex))
    }

    pub fn hash_into(&self, mut hash: u64) -> u64 {
        for day in self.days.iter() {
            for units in day {
                hash = crate::rng::hash3(hash, *units, 0x4C45_4447);
            }
        }
        crate::rng::hash3(hash, self.head as u64, self.filled as u64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const REFERENCE: [(u64, i32); 19] = [
        (1, 0),
        (2, 301),
        (3, 477),
        (7, 845),
        (10, 1000),
        (99, 1996),
        (100, 2000),
        (255, 2407),
        (256, 2408),
        (1000, 3000),
        (12_345, 4091),
        (65_535, 4816),
        (65_536, 4816),
        (1_000_003, 6000),
        (2_147_483_647, 9332),
        (1_000_000_000_000, 12_000),
        (3_000_000_000_000_000, 15_477),
        (9_223_372_036_854_775_807, 18_965),
        (9_000_000_000_000_000_000, 18_954),
    ];

    #[test]
    fn integer_log10_is_within_one_milli_of_the_reference() {
        for (value, expected) in REFERENCE {
            let got = log10_milli(value).unwrap();
            assert!((got - expected).abs() <= 1, "log10({value}) = {got}, expected {expected}");
        }
        assert_eq!(log10_milli(0), None);
    }

    #[test]
    fn integer_log10_is_monotonic() {
        let mut last = 0;
        let mut value = 1u64;
        while value < u64::MAX / 3 {
            let got = log10_milli(value).unwrap();
            assert!(got >= last, "log10 fell at {value}");
            last = got;
            value = value * 3 / 2 + 1;
        }
    }

    #[test]
    fn log_add_matches_known_sums() {
        assert_eq!(log_add(3000, 3000), 3301);
        assert_eq!(log_add(3000, 2000), 3041);
        assert_eq!(log_add(16_000, 2000), 16_000);
        assert_eq!(log_add(2000, 3000), log_add(3000, 2000));
        assert_eq!(log_sum([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000]), Some(2000));
        assert_eq!(log_sum(std::iter::empty()), None);
    }

    #[test]
    fn k_is_monotonic_in_power_and_type_one_is_sixteen_thousand_millidex() {
        assert_eq!(k_milli(TYPE_ONE_MILLIDEX), 1000);
        assert_eq!(k_milli(SAGAN_BASE_MILLIDEX), 0);
        let mut last = -1;
        for millidex in (0..60_000).step_by(7) {
            let k = k_milli(millidex);
            assert!(k >= last);
            last = k;
        }
    }

    #[test]
    fn pow10_inverts_log10() {
        for millidex in [3_000, 4_091, 5_301, 9_332, 12_000, 15_477, 18_900] {
            let value = pow10_milli(millidex);
            let back = log10_milli(value).unwrap();
            assert!((back - millidex).abs() <= 1, "pow10({millidex}) = {value}, back {back}");
        }
    }

    #[test]
    fn the_ledger_averages_thirty_days() {
        let mut ledger = EnergyLedger::default();
        for _ in 0..40 {
            ledger.add(EnergySource::Food, 100);
            ledger.close_day();
        }
        assert_eq!(ledger.units(EnergySource::Food), 3000);
        assert_eq!(ledger.source_millidex(EnergySource::Food), Some(Tuning::FOOD + 2000));
        assert_eq!(ledger.source_millidex(EnergySource::Generator), None);
    }
}
