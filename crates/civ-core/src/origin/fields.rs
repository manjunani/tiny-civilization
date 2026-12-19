use crate::earth::{self, EARTH_HEIGHT, EARTH_WIDTH};
use crate::environment::{LocalSeason, Season};
use crate::rng::hash3;
use crate::terrain::TileKind;

pub const FIELD_WIDTH: usize = EARTH_WIDTH as usize;
pub const FIELD_HEIGHT: usize = EARTH_HEIGHT as usize;
pub const FIELD_TILES: usize = FIELD_WIDTH * FIELD_HEIGHT;
pub const SEASON_TICKS: u64 = 600;
pub const VENT_EPOCH_TICKS: u64 = 1500;
pub const NO_VENT: u16 = u16::MAX;
const ROW_PHASES: u64 = 8;
const CLOUD_SALT: u64 = 0xC10D_5EA5;
const VENT_SALT: u64 = 0x0E17_0E17;
const VENT_PERMILLE: u64 = 5;
const VENT_ACTIVE_TENTHS: u64 = 6;
const BUILT_CAP: u32 = 64;
const REEF_BUILT: u32 = 8;
const BUILT_DECAY_PHASES: u64 = 48;
const CLOUD_MIN: u32 = 100;
const CLOUD_BLOCK_WIDTH: usize = 8;
const CLOUD_BLOCK_HEIGHT: usize = 6;
const CLOUD_ROW_STRIDE: usize = 64;
const CLOUD_BLOCKS: usize = CLOUD_ROW_STRIDE * FIELD_HEIGHT.div_ceil(CLOUD_BLOCK_HEIGHT);
const MEDIUM_LAND: u32 = 300;
const MEDIUM_COAST: u32 = 260;
const MEDIUM_OPEN: u32 = 190;
const NUTRIENT_LAND: u32 = 1;
const NUTRIENT_COAST: u32 = 5;
const NUTRIENT_OPEN: u32 = 1;
const NUTRIENT_VENT_DIVISOR: u32 = 32;

#[derive(Clone, Debug)]
pub(crate) struct Fields {
    pub land: Vec<bool>,
    pub coast: Vec<bool>,
    pub shore: Vec<bool>,
    row_light: Vec<u32>,
    row_latitude: Vec<f32>,
    pub season_light: Vec<u8>,
    pub light: Vec<u8>,
    pub chem: Vec<u8>,
    base_chem: Vec<u8>,
    pub vent_of: Vec<u16>,
    pub vents: Vec<u32>,
    pub vent_active: Vec<bool>,
    vent_epoch: u64,
    season_index: u64,
    clouds: Vec<u8>,
    pub nutrient: Vec<u32>,
    pub detritus: Vec<u32>,
    pub built: Vec<u32>,
    pub built_since: Vec<u64>,
    pub builder: Vec<u32>,
    pub photo_count: Vec<u8>,
    pub chem_count: Vec<u8>,
    pub crowd: Vec<u8>,
    pub signal: Vec<[u8; 2]>,
    pub signal_next: Vec<[u8; 2]>,
    seed: u64,
    dither: u64,
}

fn season_brightness(season: LocalSeason) -> u8 {
    match season {
        LocalSeason::Summer => 255,
        LocalSeason::Spring => 175,
        LocalSeason::Autumn => 130,
        LocalSeason::Winter => 70,
        LocalSeason::Wet => 170,
        LocalSeason::Dry => 255,
    }
}

pub fn tile_index(x: usize, y: usize) -> usize {
    y * FIELD_WIDTH + x
}

impl Fields {
    pub fn new(seed: u64) -> Result<Fields, String> {
        let asset = earth::decode(earth::EARTH_ASSET)?;
        if usize::from(asset.width) != FIELD_WIDTH || usize::from(asset.height) != FIELD_HEIGHT {
            return Err("earth asset has an unexpected size".to_string());
        }
        let kind: Vec<u8> = asset.cells.iter().map(|cell| cell & 0x0F).collect();
        let land: Vec<bool> = kind.iter().map(|k| *k != TileKind::Water.index() && *k != TileKind::Shallows.index()).collect();
        let mut coast = vec![false; FIELD_TILES];
        let mut deep = vec![false; FIELD_TILES];
        let mut shore = vec![false; FIELD_TILES];
        for y in 0..FIELD_HEIGHT {
            for x in 0..FIELD_WIDTH {
                let index = tile_index(x, y);
                if land[index] {
                    shore[index] = (-1i32..=1).any(|dy| {
                        let ny = y as i32 + dy;
                        (0..FIELD_HEIGHT as i32).contains(&ny)
                            && (-1i32..=1).any(|dx| !land[tile_index((x as i32 + dx).rem_euclid(FIELD_WIDTH as i32) as usize, ny as usize)])
                    });
                    continue;
                }
                let mut near_land = 0;
                for dy in -2i32..=2 {
                    for dx in -2i32..=2 {
                        let ny = y as i32 + dy;
                        if !(0..FIELD_HEIGHT as i32).contains(&ny) {
                            continue;
                        }
                        let nx = (x as i32 + dx).rem_euclid(FIELD_WIDTH as i32);
                        if land[tile_index(nx as usize, ny as usize)] {
                            near_land = near_land.max(3 - dx.abs().max(dy.abs()));
                        }
                    }
                }
                coast[index] = kind[index] == TileKind::Shallows.index() || near_land >= 2;
                deep[index] = near_land == 0 && kind[index] == TileKind::Water.index();
            }
        }
        let row_latitude: Vec<f32> =
            (0..FIELD_HEIGHT).map(|y| asset.lat_top - (y as f32 + 0.5) * (360.0 / f32::from(asset.width))).collect();
        let row_light: Vec<u32> = row_latitude
            .iter()
            .map(|lat| {
                let tenths = (lat.abs() * 10.0) as u32;
                let tenths = tenths.min(900);
                255 - 200 * tenths * tenths / 810_000
            })
            .collect();
        let mut vents = Vec::new();
        for y in 2..FIELD_HEIGHT - 2 {
            for x in 0..FIELD_WIDTH {
                let index = tile_index(x, y);
                if deep[index] && hash3(seed ^ VENT_SALT, x as u64, y as u64) % 1000 < VENT_PERMILLE {
                    vents.push(index as u32);
                }
            }
        }
        let mut base_chem = vec![0u8; FIELD_TILES];
        let mut vent_of = vec![NO_VENT; FIELD_TILES];
        for (vent, &index) in vents.iter().enumerate() {
            let vx = index as usize % FIELD_WIDTH;
            let vy = index as usize / FIELD_WIDTH;
            for dy in -3i32..=3 {
                for dx in -3i32..=3 {
                    let ny = vy as i32 + dy;
                    if !(0..FIELD_HEIGHT as i32).contains(&ny) {
                        continue;
                    }
                    let nx = (vx as i32 + dx).rem_euclid(FIELD_WIDTH as i32) as usize;
                    let target = tile_index(nx, ny as usize);
                    if land[target] {
                        continue;
                    }
                    let distance = dx.abs().max(dy.abs()) as u32;
                    let value = (255 - distance * 60) as u8;
                    if value > base_chem[target] {
                        base_chem[target] = value;
                        vent_of[target] = vent as u16;
                    }
                }
            }
        }
        let mut nutrient = vec![0u32; FIELD_TILES];
        for index in 0..FIELD_TILES {
            nutrient[index] = if land[index] {
                NUTRIENT_LAND
            } else if coast[index] {
                NUTRIENT_COAST
            } else {
                NUTRIENT_OPEN
            } + u32::from(base_chem[index]) / NUTRIENT_VENT_DIVISOR;
        }
        let vent_count = vents.len();
        let mut fields = Fields {
            land,
            coast,
            shore,
            row_light,
            row_latitude,
            season_light: vec![255; FIELD_HEIGHT],
            light: vec![0; FIELD_TILES],
            chem: vec![0; FIELD_TILES],
            base_chem,
            vent_of,
            vents,
            vent_active: vec![true; vent_count],
            vent_epoch: u64::MAX,
            season_index: u64::MAX,
            clouds: vec![0; CLOUD_BLOCKS],
            nutrient,
            detritus: vec![0; FIELD_TILES],
            built: vec![0; FIELD_TILES],
            built_since: vec![0; FIELD_TILES],
            builder: vec![0; FIELD_TILES],
            photo_count: vec![0; FIELD_TILES],
            chem_count: vec![0; FIELD_TILES],
            crowd: vec![0; FIELD_TILES],
            signal: vec![[0; 2]; FIELD_TILES],
            signal_next: vec![[0; 2]; FIELD_TILES],
            seed,
            dither: seed | 1,
        };
        fields.refresh_calendar(0);
        for y in 0..FIELD_HEIGHT {
            fields.refresh_row(y, 0, false);
        }
        Ok(fields)
    }

    fn refresh_calendar(&mut self, tick: u64) {
        let season_index = tick / SEASON_TICKS;
        if season_index != self.season_index {
            self.season_index = season_index;
            let season = Season::from_index(season_index);
            for y in 0..FIELD_HEIGHT {
                self.season_light[y] = season_brightness(season.local(Some(self.row_latitude[y])));
            }
            for block in 0..CLOUD_BLOCKS {
                self.clouds[block] = (CLOUD_MIN + (hash3(self.seed ^ CLOUD_SALT, block as u64, season_index) % u64::from(256 - CLOUD_MIN)) as u32) as u8;
            }
        }
        let epoch = tick / VENT_EPOCH_TICKS;
        if epoch != self.vent_epoch {
            self.vent_epoch = epoch;
            for vent in 0..self.vents.len() {
                self.vent_active[vent] = hash3(self.seed ^ VENT_SALT, vent as u64, epoch) % 10 < VENT_ACTIVE_TENTHS;
            }
        }
    }

    fn cloud(&self, x: usize, y: usize) -> u32 {
        u32::from(self.clouds[x / CLOUD_BLOCK_WIDTH + (y / CLOUD_BLOCK_HEIGHT) * CLOUD_ROW_STRIDE])
    }

    fn tile_light(&self, x: usize, y: usize) -> u8 {
        let index = tile_index(x, y);
        let medium = if self.land[index] {
            MEDIUM_LAND
        } else if self.coast[index] || self.built[index] >= REEF_BUILT {
            MEDIUM_COAST
        } else {
            MEDIUM_OPEN
        };
        let value = self.row_light[y] * u32::from(self.season_light[y]) / 255 * self.cloud(x, y) / 255 * medium / 256;
        value.min(255) as u8
    }

    fn refresh_row(&mut self, y: usize, tick: u64, flows: bool) {
        for x in 0..FIELD_WIDTH {
            let index = tile_index(x, y);
            self.light[index] = self.tile_light(x, y);
            let vent = self.vent_of[index];
            self.chem[index] = if vent == NO_VENT {
                0
            } else if self.vent_active[usize::from(vent)] {
                self.base_chem[index]
            } else {
                self.base_chem[index] / 5
            };
            if !flows {
                continue;
            }
            let detritus = self.detritus[index];
            if detritus > 0 {
                let released = detritus.div_ceil(24);
                self.detritus[index] -= released;
                self.nutrient[index] += released;
            }
            if self.built[index] > 0 && (tick / ROW_PHASES).is_multiple_of(BUILT_DECAY_PHASES) {
                self.built[index] -= 1;
                self.detritus[index] += 1;
                if self.built[index] == 0 {
                    self.built_since[index] = 0;
                }
            }
            let right = tile_index((x + 1) % FIELD_WIDTH, y);
            self.exchange(index, right);
            if y + 1 < FIELD_HEIGHT {
                self.exchange(index, tile_index(x, y + 1));
            }
        }
    }

    fn next_dither(&mut self) -> u64 {
        let mut x = self.dither;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.dither = x;
        x
    }

    fn exchange(&mut self, a: usize, b: usize) {
        let (na, nb) = (self.nutrient[a], self.nutrient[b]);
        if na == nb {
            return;
        }
        let divisor: u32 = if self.land[a] || self.land[b] { 24 } else { 6 };
        let (high, low, from_a) = if na > nb { (na, nb, true) } else { (nb, na, false) };
        let diff = high - low;
        let remainder = diff % divisor;
        let mut flow = diff / divisor;
        if remainder != 0 && ((self.next_dither() % u64::from(divisor)) as u32) < remainder {
            flow += 1;
        }
        if flow != 0 {
            if from_a {
                self.nutrient[a] -= flow;
                self.nutrient[b] += flow;
            } else {
                self.nutrient[a] += flow;
                self.nutrient[b] -= flow;
            }
        }
    }

    pub fn update(&mut self, tick: u64) -> bool {
        self.refresh_calendar(tick);
        let phase = (tick % ROW_PHASES) as usize;
        let mut y = phase;
        while y < FIELD_HEIGHT {
            self.refresh_row(y, tick, true);
            y += ROW_PHASES as usize;
        }
        std::mem::swap(&mut self.signal, &mut self.signal_next);
        self.signal_next.fill([0; 2]);
        self.photo_count.fill(0);
        self.chem_count.fill(0);
        self.crowd.fill(0);
        true
    }

    pub fn deposit_built(&mut self, index: usize, amount: u32, species: u32, tick: u64) -> u32 {
        let room = BUILT_CAP.saturating_sub(self.built[index]);
        let placed = amount.min(room);
        if placed > 0 {
            if self.built[index] == 0 {
                self.built_since[index] = tick;
            }
            self.built[index] += placed;
            self.builder[index] = species;
        }
        placed
    }

    pub fn take_built(&mut self, index: usize, amount: u32) -> u32 {
        let taken = amount.min(self.built[index]);
        self.built[index] -= taken;
        if self.built[index] == 0 {
            self.built_since[index] = 0;
        }
        taken
    }

    pub fn total_matter(&self) -> u64 {
        self.nutrient.iter().map(|v| u64::from(*v)).sum::<u64>()
            + self.detritus.iter().map(|v| u64::from(*v)).sum::<u64>()
            + self.built.iter().map(|v| u64::from(*v)).sum::<u64>()
    }
}
