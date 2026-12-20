use serde::{Deserialize, Serialize};

use crate::scenario::ScenarioKind;

pub(crate) const EARTH_ASSET: &[u8] = include_bytes!("../assets/earth_256x96.bin");
pub(crate) const EARTH_WIDTH: u16 = 256;
pub(crate) const EARTH_HEIGHT: u16 = 96;
pub(crate) const RIVER_FLAG: u8 = 1;
pub(crate) const STRAIT_FLAG: u8 = 2;
pub(crate) const WEATHER_COLUMNS: usize = 8;
pub(crate) const WEATHER_ROWS: usize = 3;
pub(crate) const WEATHER_CELLS: usize = WEATHER_COLUMNS * WEATHER_ROWS;
pub(crate) const TROPIC: f32 = 23.5;
pub(crate) const POLAR: f32 = 60.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum MapKind {
    #[default]
    Island,
    Earth,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Cradle {
    EastAfrica,
    Nile,
    TwoRivers,
    Indus,
    YellowRiver,
    NigerBend,
    Mesoamerica,
    Andes,
    NewGuinea,
}

pub const CRADLES: [Cradle; 8] = [
    Cradle::EastAfrica,
    Cradle::Nile,
    Cradle::TwoRivers,
    Cradle::Indus,
    Cradle::YellowRiver,
    Cradle::NigerBend,
    Cradle::Mesoamerica,
    Cradle::Andes,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Area {
    pub x0: u16,
    pub y0: u16,
    pub x1: u16,
    pub y1: u16,
}

impl Area {
    const fn new(x0: u16, y0: u16, x1: u16, y1: u16) -> Area {
        Area { x0, y0, x1, y1 }
    }

    pub fn center(self) -> (u16, u16) {
        ((self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2)
    }
}

impl Cradle {
    pub fn name(self) -> &'static str {
        match self {
            Cradle::EastAfrica => "the Rift Valley",
            Cradle::Nile => "the Nile",
            Cradle::TwoRivers => "the land between two rivers",
            Cradle::Indus => "the Indus",
            Cradle::YellowRiver => "the Yellow River",
            Cradle::NigerBend => "the bend of the Niger",
            Cradle::Mesoamerica => "the isthmus highlands",
            Cradle::Andes => "the high Andes",
            Cradle::NewGuinea => "the New Guinea highlands",
        }
    }

    pub(crate) fn area(self) -> Area {
        match self {
            Cradle::EastAfrica => Area::new(45, 53, 49, 59),
            Cradle::Nile => Area::new(42, 33, 44, 40),
            Cradle::TwoRivers => Area::new(50, 29, 54, 33),
            Cradle::Indus => Area::new(69, 33, 72, 38),
            Cradle::YellowRiver => Area::new(96, 26, 103, 30),
            Cradle::NigerBend => Area::new(16, 43, 21, 47),
            Cradle::Mesoamerica => Area::new(207, 40, 213, 45),
            Cradle::Andes => Area::new(224, 64, 230, 71),
            Cradle::NewGuinea => Area::new(119, 57, 125, 60),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct StartPlan {
    pub areas: Vec<Area>,
    pub label: &'static str,
}

pub(crate) fn start_plan(start: Option<Cradle>, scenario: Option<ScenarioKind>) -> StartPlan {
    let cradle = |cradle: Cradle| StartPlan { areas: vec![cradle.area()], label: cradle.name() };
    match scenario {
        Some(ScenarioKind::FamineRelief) => cradle(Cradle::Nile),
        Some(ScenarioKind::ClimateShock) => StartPlan { areas: vec![Area::new(25, 17, 35, 20)], label: "the northern plain" },
        Some(ScenarioKind::Pandemic) => cradle(Cradle::TwoRivers),
        Some(ScenarioKind::LiteracyDrive) => cradle(Cradle::YellowRiver),
        Some(ScenarioKind::EnergyTransition) => StartPlan { areas: vec![Area::new(217, 25, 223, 30)], label: "the eastern woods" },
        Some(ScenarioKind::PeaceAndTrade) => StartPlan {
            areas: vec![Area::new(220, 58, 223, 61), Area::new(227, 68, 231, 71)],
            label: "the Andean coast and highlands",
        },
        Some(ScenarioKind::IndusFloods) => cradle(Cradle::Indus),
        Some(ScenarioKind::AndesHeights) => cradle(Cradle::Andes),
        Some(ScenarioKind::IslandSeafarers) | Some(ScenarioKind::StatueIsland) => cradle(Cradle::NewGuinea),
        Some(ScenarioKind::TwoRivers) => cradle(Cradle::TwoRivers),
        Some(ScenarioKind::BronzeCollapse) => cradle(Cradle::Nile),
        None => cradle(start.unwrap_or(Cradle::EastAfrica)),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum LabelKind {
    Ocean,
    Sea,
    River,
    Lake,
    Desert,
    Mountains,
    Forest,
    Plain,
    Region,
}

impl LabelKind {
    fn from_index(index: u8) -> Option<LabelKind> {
        Some(match index {
            0 => LabelKind::Ocean,
            1 => LabelKind::Sea,
            2 => LabelKind::River,
            3 => LabelKind::Lake,
            4 => LabelKind::Desert,
            5 => LabelKind::Mountains,
            6 => LabelKind::Forest,
            7 => LabelKind::Plain,
            8 => LabelKind::Region,
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TerrainLabel {
    pub name: String,
    pub kind: LabelKind,
    pub x: u16,
    pub y: u16,
    pub radius: u8,
}

#[derive(Clone, Debug)]
pub(crate) struct EarthAsset {
    pub width: u16,
    pub height: u16,
    pub lon0: f32,
    pub lat_top: f32,
    pub cells: Vec<u8>,
    pub labels: Vec<TerrainLabel>,
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, len: usize) -> Result<&'a [u8], String> {
        let end = self.at.checked_add(len).filter(|end| *end <= self.bytes.len()).ok_or("earth asset is truncated")?;
        let slice = &self.bytes[self.at..end];
        self.at = end;
        Ok(slice)
    }

    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }

    fn u16(&mut self) -> Result<u16, String> {
        let bytes = self.take(2)?;
        Ok(u16::from_le_bytes([bytes[0], bytes[1]]))
    }

    fn i16(&mut self) -> Result<i16, String> {
        let bytes = self.take(2)?;
        Ok(i16::from_le_bytes([bytes[0], bytes[1]]))
    }
}

pub(crate) fn decode(bytes: &[u8]) -> Result<EarthAsset, String> {
    let mut reader = Reader { bytes, at: 0 };
    if reader.take(4)? != b"TCEA" {
        return Err("earth asset has the wrong magic".to_string());
    }
    let version = reader.u16()?;
    if version != 1 {
        return Err(format!("earth asset version {version} is not supported"));
    }
    let width = reader.u16()?;
    let height = reader.u16()?;
    let lon0 = f32::from(reader.i16()?) / 10.0;
    let lat_top = f32::from(reader.i16()?) / 10.0;
    reader.take(2)?;
    let cells = reader.take(usize::from(width) * usize::from(height))?.to_vec();
    let count = reader.u16()?;
    let mut labels = Vec::with_capacity(usize::from(count));
    for _ in 0..count {
        let kind = LabelKind::from_index(reader.u8()?).ok_or("earth asset has an unknown label kind")?;
        let x = reader.u16()?;
        let y = reader.u16()?;
        let radius = reader.u8()?;
        let len = usize::from(reader.u8()?);
        let name = String::from_utf8(reader.take(len)?.to_vec()).map_err(|_| "earth asset has a label that is not UTF-8")?;
        labels.push(TerrainLabel { name, kind, x, y, radius });
    }
    Ok(EarthAsset { width, height, lon0, lat_top, cells, labels })
}

pub(crate) fn weather_cell(width: u16, height: u16, x: u16, y: u16) -> usize {
    let column = (usize::from(x) * WEATHER_COLUMNS / usize::from(width.max(1))).min(WEATHER_COLUMNS - 1);
    let row = (usize::from(y) * WEATHER_ROWS / usize::from(height.max(1))).min(WEATHER_ROWS - 1);
    row * WEATHER_COLUMNS + column
}

pub(crate) fn cell_center_row(height: u16, cell: usize) -> u16 {
    let row = cell / WEATHER_COLUMNS;
    let rows = usize::from(height);
    ((row * rows + rows / 2) / WEATHER_ROWS) as u16
}
