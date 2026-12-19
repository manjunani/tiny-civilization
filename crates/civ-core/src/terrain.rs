use serde::{Deserialize, Serialize};

use crate::earth::{self, EarthAsset, MapKind, RIVER_FLAG, STRAIT_FLAG, TerrainLabel};
use crate::rng::{Rng, hash3};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum TileKind {
    Water,
    Sand,
    Grass,
    Forest,
    Hills,
    Mountain,
    Farm,
    Tundra,
    Jungle,
    Shallows,
}

impl TileKind {
    pub fn index(self) -> u8 {
        match self {
            TileKind::Water => 0,
            TileKind::Sand => 1,
            TileKind::Grass => 2,
            TileKind::Forest => 3,
            TileKind::Hills => 4,
            TileKind::Mountain => 5,
            TileKind::Farm => 6,
            TileKind::Tundra => 7,
            TileKind::Jungle => 8,
            TileKind::Shallows => 9,
        }
    }

    pub fn from_index(index: u8) -> Option<TileKind> {
        Some(match index {
            0 => TileKind::Water,
            1 => TileKind::Sand,
            2 => TileKind::Grass,
            3 => TileKind::Forest,
            4 => TileKind::Hills,
            5 => TileKind::Mountain,
            6 => TileKind::Farm,
            7 => TileKind::Tundra,
            8 => TileKind::Jungle,
            9 => TileKind::Shallows,
            _ => return None,
        })
    }

    pub fn walkable(self, can_sail: bool) -> bool {
        match self {
            TileKind::Water | TileKind::Mountain => false,
            TileKind::Shallows => can_sail,
            _ => true,
        }
    }

    pub fn has_wood(self) -> bool {
        matches!(self, TileKind::Forest | TileKind::Jungle)
    }

    pub fn buildable(self) -> bool {
        matches!(self, TileKind::Grass | TileKind::Sand | TileKind::Hills | TileKind::Tundra | TileKind::Jungle)
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Tile {
    pub kind: TileKind,
    pub food: u16,
    pub wood: u16,
    pub stone: u16,
    pub growth: u16,
    pub max_yield: u8,
    pub wear: u8,
    pub harvested: bool,
}

pub(crate) const RIPE: u16 = 10_000;
pub(crate) const FULL_YIELD: u8 = 20;
pub(crate) const MIN_YIELD: u8 = 4;
pub(crate) const FALLOW_YIELD: u8 = 9;

impl Tile {
    pub fn wear_out(&mut self, units: u16) {
        self.harvested = true;
        let mut total = u16::from(self.wear) + units;
        while total >= 10 {
            total -= 10;
            self.max_yield = self.max_yield.saturating_sub(1).max(MIN_YIELD);
        }
        self.wear = total as u8;
    }

    pub fn yield_scale(&self) -> f32 {
        f32::from(self.max_yield) / f32::from(FULL_YIELD)
    }

    pub fn scaled_cap(&self, base: u16) -> u16 {
        ((f32::from(base) * self.yield_scale()).round() as u16).max(1)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TerrainView {
    pub width: u16,
    pub height: u16,
    pub tiles: Vec<u8>,
    pub map: MapKind,
    pub flags: Vec<u8>,
    pub labels: Vec<TerrainLabel>,
    pub lat_top: f32,
    pub lon0: f32,
    pub deg_per_tile: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct TileChange {
    pub x: u16,
    pub y: u16,
    pub kind: u8,
}

#[derive(Clone, Debug)]
pub(crate) struct Grid {
    pub width: u16,
    pub height: u16,
    pub tiles: Vec<Tile>,
    changed_flags: Vec<bool>,
    changed: Vec<u32>,
    pub map: MapKind,
    pub flags: Vec<u8>,
    pub landmass: Vec<u16>,
    pub sea_landmass: Vec<u16>,
    pub labels: Vec<TerrainLabel>,
    pub lat_top: f32,
    pub lon0: f32,
    pub deg_per_tile: f32,
}

impl Grid {
    pub fn idx(&self, x: u16, y: u16) -> usize {
        usize::from(y) * usize::from(self.width) + usize::from(x)
    }

    pub fn xy(&self, idx: usize) -> (u16, u16) {
        let width = usize::from(self.width);
        ((idx % width) as u16, (idx / width) as u16)
    }

    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < i32::from(self.width) && y < i32::from(self.height)
    }

    pub fn tile(&self, x: u16, y: u16) -> &Tile {
        &self.tiles[self.idx(x, y)]
    }

    pub fn tile_mut(&mut self, x: u16, y: u16) -> &mut Tile {
        let idx = self.idx(x, y);
        &mut self.tiles[idx]
    }

    pub fn walkable(&self, x: i32, y: i32) -> bool {
        self.walkable_for(x, y, false)
    }

    pub fn walkable_for(&self, x: i32, y: i32, can_sail: bool) -> bool {
        self.contains(x, y) && self.tiles[self.idx(x as u16, y as u16)].kind.walkable(can_sail)
    }

    pub fn walkable_idx(&self, idx: usize) -> bool {
        self.tiles[idx].kind.walkable(false)
    }

    pub fn set_kind(&mut self, idx: usize, kind: TileKind) {
        let before = self.tiles[idx].kind;
        if before == kind {
            return;
        }
        self.tiles[idx].kind = kind;
        if !self.changed_flags[idx] {
            self.changed_flags[idx] = true;
            self.changed.push(idx as u32);
        }
        if before.walkable(false) != kind.walkable(false) || before.walkable(true) != kind.walkable(true) {
            self.compute_landmass();
        }
    }

    pub fn river(&self, idx: usize) -> bool {
        self.flags[idx] & RIVER_FLAG != 0
    }

    pub fn latitude(&self, y: u16) -> Option<f32> {
        match self.map {
            MapKind::Island => None,
            MapKind::Earth => Some(self.lat_top - (f32::from(y) + 0.5) * self.deg_per_tile),
        }
    }

    pub fn same_landmass(&self, a: (u16, u16), b: (u16, u16)) -> bool {
        self.same_landmass_for(a, b, false)
    }

    pub fn same_landmass_for(&self, a: (u16, u16), b: (u16, u16), can_sail: bool) -> bool {
        let layer = if can_sail { &self.sea_landmass } else { &self.landmass };
        let first = layer[self.idx(a.0, a.1)];
        let second = layer[self.idx(b.0, b.1)];
        first == 0 || second == 0 || first == second
    }

    pub fn compute_landmass(&mut self) {
        self.landmass = self.flood_landmass(false);
        self.sea_landmass = self.flood_landmass(true);
    }

    fn flood_landmass(&self, can_sail: bool) -> Vec<u16> {
        let count = self.tiles.len();
        let mut landmass = vec![0u16; count];
        let mut next = 0u16;
        let mut queue: Vec<usize> = Vec::new();
        for start in 0..count {
            if landmass[start] != 0 || !self.tiles[start].kind.walkable(can_sail) {
                continue;
            }
            next = next.saturating_add(1);
            landmass[start] = next;
            queue.clear();
            queue.push(start);
            let mut head = 0;
            while head < queue.len() {
                let current = queue[head];
                head += 1;
                let (cx, cy) = self.xy(current);
                for dy in -1i32..=1 {
                    for dx in -1i32..=1 {
                        let nx = i32::from(cx) + dx;
                        let ny = i32::from(cy) + dy;
                        if (dx == 0 && dy == 0) || !self.contains(nx, ny) {
                            continue;
                        }
                        let neighbour = self.idx(nx as u16, ny as u16);
                        if landmass[neighbour] == 0 && self.tiles[neighbour].kind.walkable(can_sail) {
                            landmass[neighbour] = next;
                            queue.push(neighbour);
                        }
                    }
                }
            }
        }
        landmass
    }

    pub fn take_changes(&mut self) -> Vec<TileChange> {
        let changed = std::mem::take(&mut self.changed);
        changed
            .into_iter()
            .map(|idx| {
                let idx = idx as usize;
                self.changed_flags[idx] = false;
                let (x, y) = self.xy(idx);
                TileChange { x, y, kind: self.tiles[idx].kind.index() }
            })
            .collect()
    }

    pub fn view(&self) -> TerrainView {
        TerrainView {
            width: self.width,
            height: self.height,
            tiles: self.tiles.iter().map(|tile| tile.kind.index()).collect(),
            map: self.map,
            flags: self.flags.clone(),
            labels: self.labels.clone(),
            lat_top: self.lat_top,
            lon0: self.lon0,
            deg_per_tile: self.deg_per_tile,
        }
    }

    pub fn walkable_count(&self) -> usize {
        self.tiles.iter().filter(|tile| tile.kind.walkable(false)).count()
    }

    pub fn rest_fallow(&mut self) {
        for tile in self.tiles.iter_mut() {
            if !tile.harvested && tile.max_yield < FULL_YIELD {
                tile.max_yield += 1;
            }
            tile.harvested = false;
        }
    }
}

fn lattice(seed: u64, salt: u64, ix: i64, iy: i64) -> f32 {
    (hash3(seed ^ salt, ix as u64, iy as u64) >> 40) as f32 / 16_777_216.0
}

fn smooth(t: f32) -> f32 {
    t * t * (3.0 - 2.0 * t)
}

fn value_noise(seed: u64, salt: u64, x: f32, y: f32, cell: f32) -> f32 {
    let gx = x / cell;
    let gy = y / cell;
    let fx0 = gx.floor();
    let fy0 = gy.floor();
    let ix = fx0 as i64;
    let iy = fy0 as i64;
    let tx = smooth(gx - fx0);
    let ty = smooth(gy - fy0);
    let a = lattice(seed, salt, ix, iy);
    let b = lattice(seed, salt, ix + 1, iy);
    let c = lattice(seed, salt, ix, iy + 1);
    let d = lattice(seed, salt, ix + 1, iy + 1);
    let top = a + (b - a) * tx;
    let bottom = c + (d - c) * tx;
    top + (bottom - top) * ty
}

fn fractal(seed: u64, salt: u64, x: f32, y: f32) -> f32 {
    0.5 * value_noise(seed, salt, x, y, 24.0)
        + 0.27 * value_noise(seed, salt.wrapping_add(1), x, y, 12.0)
        + 0.15 * value_noise(seed, salt.wrapping_add(2), x, y, 6.0)
        + 0.08 * value_noise(seed, salt.wrapping_add(3), x, y, 3.0)
}

fn quantile(values: &[f32], fraction: f32) -> f32 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let position = ((sorted.len() - 1) as f32 * fraction) as usize;
    sorted[position.min(sorted.len() - 1)]
}

pub(crate) fn generate(seed: u64, width: u16, height: u16) -> Grid {
    let count = usize::from(width) * usize::from(height);
    let mut elevation = Vec::with_capacity(count);
    let mut moisture = Vec::with_capacity(count);
    for y in 0..height {
        for x in 0..width {
            let fx = f32::from(x);
            let fy = f32::from(y);
            let mut e = fractal(seed, 11, fx, fy);
            let nx = (2.0 * fx / f32::from(width.max(2) - 1) - 1.0).abs();
            let ny = (2.0 * fy / f32::from(height.max(2) - 1) - 1.0).abs();
            let edge = nx.max(ny);
            if edge > 0.78 {
                e -= (edge - 0.78) * 1.4;
            }
            elevation.push(e);
            moisture.push(fractal(seed, 101, fx, fy));
        }
    }
    let water_line = quantile(&elevation, 0.20);
    let sand_line = quantile(&elevation, 0.25);
    let hills_line = quantile(&elevation, 0.87);
    let mountain_line = quantile(&elevation, 0.95);
    let land_moisture: Vec<f32> = elevation
        .iter()
        .zip(moisture.iter())
        .filter(|(e, _)| **e >= sand_line && **e < hills_line)
        .map(|(_, m)| *m)
        .collect();
    let forest_line = quantile(&land_moisture, 0.62);
    let mut rng = Rng::new(seed ^ 0x7E44_A1B5);
    let mut tiles = Vec::with_capacity(count);
    for idx in 0..count {
        let e = elevation[idx];
        let kind = if e < water_line {
            TileKind::Water
        } else if e < sand_line {
            TileKind::Sand
        } else if e >= mountain_line {
            TileKind::Mountain
        } else if e >= hills_line {
            TileKind::Hills
        } else if moisture[idx] >= forest_line {
            TileKind::Forest
        } else {
            TileKind::Grass
        };
        tiles.push(seeded_tile(&mut rng, kind, false));
    }
    let mut grid = Grid {
        width,
        height,
        tiles,
        changed_flags: vec![false; count],
        changed: Vec::new(),
        map: MapKind::Island,
        flags: vec![0; count],
        landmass: Vec::new(),
        sea_landmass: Vec::new(),
        labels: Vec::new(),
        lat_top: 0.0,
        lon0: 0.0,
        deg_per_tile: 0.0,
    };
    grid.compute_landmass();
    grid
}

pub(crate) const RIVER_FOOD_CAP: u16 = 8;

fn seeded_tile(rng: &mut Rng, kind: TileKind, river: bool) -> Tile {
    let (food, wood, stone) = match kind {
        TileKind::Water | TileKind::Shallows => (0, 0, 0),
        TileKind::Sand => (rng.between(0, 2), 0, 0),
        TileKind::Grass => (rng.between(4, 8), 0, 0),
        TileKind::Forest => (rng.between(6, 12), rng.between(30, 60), 0),
        TileKind::Hills => (rng.between(0, 3), 0, rng.between(25, 50)),
        TileKind::Mountain => (0, 0, 60),
        TileKind::Farm => (0, 0, 0),
        TileKind::Tundra => (rng.between(0, 3), rng.between(0, 6), rng.between(0, 10)),
        TileKind::Jungle => (rng.between(8, 14), rng.between(30, 60), 0),
    };
    let food = if river && kind.walkable(false) { food.max(rng.between(4, 8)) } else { food };
    Tile {
        kind,
        food: food as u16,
        wood: wood as u16,
        stone: stone as u16,
        growth: 0,
        max_yield: FULL_YIELD,
        wear: 0,
        harvested: false,
    }
}

pub(crate) fn earth_asset() -> Result<EarthAsset, String> {
    earth::decode(earth::EARTH_ASSET)
}

pub(crate) fn generate_earth(seed: u64) -> Result<Grid, String> {
    let asset = earth_asset()?;
    let count = usize::from(asset.width) * usize::from(asset.height);
    let mut rng = Rng::new(seed ^ 0xEA27_4D0C);
    let mut tiles = Vec::with_capacity(count);
    let mut flags = Vec::with_capacity(count);
    for &cell in &asset.cells {
        let kind = TileKind::from_index(cell & 0x0F).ok_or("earth asset has an unknown tile kind")?;
        let mut flag = 0;
        if cell & 0x10 != 0 {
            flag |= RIVER_FLAG;
        }
        if cell & 0x20 != 0 {
            flag |= STRAIT_FLAG;
        }
        tiles.push(seeded_tile(&mut rng, kind, flag & RIVER_FLAG != 0));
        flags.push(flag);
    }
    let mut grid = Grid {
        width: asset.width,
        height: asset.height,
        tiles,
        changed_flags: vec![false; count],
        changed: Vec::new(),
        map: MapKind::Earth,
        flags,
        landmass: Vec::new(),
        sea_landmass: Vec::new(),
        labels: asset.labels,
        lat_top: asset.lat_top,
        lon0: asset.lon0,
        deg_per_tile: 360.0 / f32::from(asset.width),
    };
    grid.compute_landmass();
    Ok(grid)
}
