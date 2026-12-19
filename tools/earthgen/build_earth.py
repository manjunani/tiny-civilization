#!/usr/bin/env python3
import csv
import hashlib
import json
import math
import os
import struct
import sys
from bisect import bisect_left
from collections import deque

WIDTH = 256
HEIGHT = 96
DEG = 360.0 / WIDTH
LON0 = -30.0
LAT_TOP = 78.0
SUB = 4
VERSION = 1

WATER, SAND, GRASS, FOREST, HILLS, MOUNTAIN, FARM, TUNDRA, JUNGLE, SHALLOWS = range(10)
RIVER_BIT = 0x10
STRAIT_BIT = 0x20
WALKABLE = {SAND, GRASS, FOREST, HILLS, FARM, TUNDRA, JUNGLE}
GLYPHS = {WATER: "~", SAND: ":", GRASS: ".", FOREST: "f", HILLS: "h", MOUNTAIN: "M", TUNDRA: "t", JUNGLE: "J", SHALLOWS: "-"}

LABEL_KINDS = ["Ocean", "Sea", "River", "Lake", "Desert", "Mountains", "Forest", "Plain", "Region"]

MARINE_LABELS = [
    ("North Atlantic Ocean", "Ocean", "North Atlantic Ocean"),
    ("South Atlantic Ocean", "Ocean", "South Atlantic Ocean"),
    ("North Pacific Ocean", "Ocean", "North Pacific Ocean"),
    ("South Pacific Ocean", "Ocean", "South Pacific Ocean"),
    ("INDIAN OCEAN", "Ocean", "Indian Ocean"),
    ("Arctic Ocean", "Ocean", "Arctic Ocean"),
    ("Mediterranean Sea", "Sea", "Mediterranean Sea"),
    ("Caribbean Sea", "Sea", "Caribbean Sea"),
    ("Arabian Sea", "Sea", "Arabian Sea"),
    ("Bay of Bengal", "Sea", "Bay of Bengal"),
    ("South China Sea", "Sea", "South China Sea"),
    ("Red Sea", "Sea", "Red Sea"),
    ("Gulf of Mexico", "Sea", "Gulf of Mexico"),
]

REGION_LABELS = [
    ("SAHARA", "Desert", "Sahara"),
    ("RUB’ AL KHALI", "Desert", "Empty Quarter"),
    ("GOBI DESERT", "Desert", "Gobi"),
    ("KALAHARI DESERT", "Desert", "Kalahari"),
    ("GREAT VICTORIA DESERT", "Desert", "Great Victoria Desert"),
    ("HIMALAYAS", "Mountains", "Himalayas"),
    ("ANDES", "Mountains", "Andes"),
    ("ROCKY MOUNTAINS", "Mountains", "Rocky Mountains"),
    ("ALPS", "Mountains", "Alps"),
    ("URAL MOUNTAINS", "Mountains", "Urals"),
    ("ETHIOPIAN HIGHLANDS", "Mountains", "Ethiopian Highlands"),
    ("AMAZON BASIN", "Forest", "Amazon Basin"),
    ("CONGO BASIN", "Forest", "Congo Basin"),
    ("GREAT PLAINS", "Plain", "Great Plains"),
    ("KAZAKH STEPPE", "Plain", "Kazakh Steppe"),
    ("PAMPAS", "Plain", "Pampas"),
    ("PLATEAU OF TIBET", "Region", "Tibetan Plateau"),
    ("AFRICA", "Region", "Africa"),
    ("EUROPE", "Region", "Europe"),
    ("ASIA", "Region", "Asia"),
    ("NORTH AMERICA", "Region", "North America"),
    ("SOUTH AMERICA", "Region", "South America"),
    ("AUSTRALIA", "Region", "Australia"),
]

LAKE_LABELS = [
    ("Lake Victoria", "Lake", "Lake Victoria"),
]

RIVER_LABELS = [
    (("Nile",), "Nile"),
    (("Amazonas",), "Amazon"),
    (("Congo",), "Congo"),
    (("Niger",), "Niger"),
    (("Ganges",), "Ganges"),
    (("Indus",), "Indus"),
    (("Chang Jiang", "Yangtze"), "Yangtze"),
    (("Huang",), "Yellow River"),
    (("Euphrates", "Al Furat", "Firat"), "Euphrates"),
]

DESERT_REGIONS = {
    "SAHARA", "RUB’ AL KHALI", "GOBI DESERT", "NAMIB DESERT", "WESTERN DESERT", "NUBIAN DESERT", "GREAT SANDY DESERT",
    "LIBYAN DESERT", "GREAT VICTORIA DESERT", "THAR DESERT", "SYRIAN DESERT", "GARAGUM DESERT", "QIZILQUM DESERT",
    "DESIERTO DE ATACAMA", "TAKLIMAKAN DESERT", "LUT DESERT", "Gibson Desert", "SONORAN DESERT", "CHIHUAHUAN DESERT",
    "BETPAQDALA DESERT", "TARIM BASIN", "Mu Us Desert", "Idhän Murzuq", "Ténéré", "Grand Erg Oriental",
    "Grand Erg Occidental", "‘Erg Chech", "El Djouf", "Hamada du Drâa", "Great Salt Lake Desert", "Qaidam Basin",
}
JUNGLE_REGIONS = {"AMAZON BASIN", "CONGO BASIN", "GREATER SUNDA ISLANDS", "NEW GUINEA", "BORNEO", "SUMATRA", "SELVAS"}
DRY_REGIONS = {"ARABIAN PENINSULA", "KALAHARI DESERT", "WESTERN PLATEAU", "GREAT ARTESIAN BASIN", "GREAT BASIN", "PATAGONIA", "SAHEL"}

WET_MASKS = [
    (5.0, 28.0, 72.0, 98.0, 0.78),
    (8.0, 26.0, 98.0, 110.0, 0.8),
    (20.0, 40.0, 105.0, 123.0, 0.68),
    (25.0, 37.0, -98.0, -75.0, 0.66),
    (4.0, 11.0, -17.0, 10.0, 0.82),
    (-28.0, -5.0, -52.0, -35.0, 0.7),
    (-38.0, -15.0, 145.0, 154.0, 0.66),
    (-25.0, -12.0, 44.0, 50.5, 0.72),
    (30.0, 46.0, 128.0, 146.0, 0.72),
]

DRY_MASKS = [
    (12.0, 35.0, -17.0, 60.0, 0.12),
    (-32.0, -18.0, 115.0, 142.0, 0.14),
    (35.0, 47.0, 50.0, 80.0, 0.2),
    (37.0, 46.0, 80.0, 112.0, 0.18),
    (25.0, 40.0, -118.0, -103.0, 0.22),
    (-28.0, -15.0, -72.0, -69.0, 0.1),
    (24.0, 34.0, 55.0, 72.0, 0.18),
    (-12.0, 12.0, 34.0, 52.0, 0.42),
]

WARM_MASKS = [
    (45.0, 72.0, -12.0, 32.0, 5.0),
    (45.0, 60.0, -135.0, -120.0, 4.0),
]

CHECKS_TOGETHER = [
    ("Africa and Eurasia", (-1.0, 37.0), (49.0, 2.5)),
    ("Africa and East Asia", (-1.0, 37.0), (39.0, 116.0)),
    ("the Americas", (19.5, -99.0), (-23.0, -47.0)),
    ("North America", (40.0, -100.0), (19.5, -99.0)),
]
CHECKS_APART = [
    ("Britain from Europe", (52.5, -1.5), (48.8, 2.4)),
    ("Japan from Asia", (36.3, 138.5), (39.0, 116.0)),
    ("Madagascar from Africa", (-19.0, 46.8), (-1.0, 37.0)),
    ("Australia from Asia", (-25.0, 134.0), (39.0, 116.0)),
    ("the Americas from Eurasia", (40.0, -100.0), (49.0, 2.5)),
]
CHECKS_SAILING = [
    ("Britain to Europe by sea", (52.5, -1.5), (48.8, 2.4)),
    ("Asia to the Americas over Beringia", (62.0, 170.0), (64.0, -150.0)),
]


def wrap_lon(lon):
    return (lon + 180.0) % 360.0 - 180.0


def tile_center(x, y):
    return LAT_TOP - (y + 0.5) * DEG, wrap_lon(LON0 + (x + 0.5) * DEG)


def to_tile(lat, lon):
    x = int(((lon - LON0) % 360.0) / DEG) % WIDTH
    y = int((LAT_TOP - lat) / DEG)
    return x, max(0, min(HEIGHT - 1, y))


def neighbours(x, y, diagonal=True):
    steps = [(0, -1), (1, 0), (0, 1), (-1, 0)]
    if diagonal:
        steps += [(1, -1), (1, 1), (-1, 1), (-1, -1)]
    for dx, dy in steps:
        nx, ny = x + dx, y + dy
        if 0 <= nx < WIDTH and 0 <= ny < HEIGHT:
            yield nx, ny


def load_geojson(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)["features"]


def rings_of(geometry):
    if geometry is None:
        return []
    if geometry["type"] == "Polygon":
        return list(geometry["coordinates"])
    if geometry["type"] == "MultiPolygon":
        return [ring for polygon in geometry["coordinates"] for ring in polygon]
    return []


class Scanlines:
    def __init__(self, rings, lats):
        self.lats = lats
        self.rows = [[] for _ in lats]
        step = lats[0] - lats[1] if len(lats) > 1 else 1.0
        top = lats[0]
        for ring in rings:
            for i in range(len(ring) - 1):
                lon1, lat1 = ring[i][0], ring[i][1]
                lon2, lat2 = ring[i + 1][0], ring[i + 1][1]
                if lat1 == lat2:
                    continue
                low, high = min(lat1, lat2), max(lat1, lat2)
                first = max(0, int(math.floor((top - high) / step)))
                last = min(len(lats) - 1, int(math.ceil((top - low) / step)))
                for k in range(first, last + 1):
                    lat = lats[k]
                    if (lat1 > lat) != (lat2 > lat):
                        t = (lat - lat1) / (lat2 - lat1)
                        self.rows[k].append(lon1 + t * (lon2 - lon1))
        for row in self.rows:
            row.sort()

    def inside(self, k, lon):
        return bisect_left(self.rows[k], lon) % 2 == 1


def sample_lats():
    step = DEG / SUB
    return [LAT_TOP - (k + 0.5) * step for k in range(HEIGHT * SUB)]


def center_lats():
    return [LAT_TOP - (y + 0.5) * DEG for y in range(HEIGHT)]


def fraction_grid(rings):
    lats = sample_lats()
    lines = Scanlines(rings, lats)
    step = DEG / SUB
    grid = [[0.0] * WIDTH for _ in range(HEIGHT)]
    for y in range(HEIGHT):
        for x in range(WIDTH):
            hits = 0
            for sy in range(SUB):
                k = y * SUB + sy
                for sx in range(SUB):
                    lon = wrap_lon(LON0 + x * DEG + (sx + 0.5) * step)
                    if lines.inside(k, lon):
                        hits += 1
            grid[y][x] = hits / (SUB * SUB)
    return grid


def center_mask(rings):
    lats = center_lats()
    lines = Scanlines(rings, lats)
    tiles = set()
    lons = [r[0] for ring in rings for r in ring]
    if not lons:
        return tiles
    for y in range(HEIGHT):
        if not lines.rows[y]:
            continue
        for x in range(WIDTH):
            lat, lon = tile_center(x, y)
            if lines.inside(y, lon):
                tiles.add((x, y))
    return tiles


def load_etopo(path):
    sums = [[0.0] * WIDTH for _ in range(HEIGHT)]
    counts = [[0] * WIDTH for _ in range(HEIGHT)]
    highs = [[-99999] * WIDTH for _ in range(HEIGHT)]
    lows = [[99999] * WIDTH for _ in range(HEIGHT)]
    land_sums = [[0.0] * WIDTH for _ in range(HEIGHT)]
    land_counts = [[0] * WIDTH for _ in range(HEIGHT)]
    with open(path, encoding="utf-8") as handle:
        reader = csv.reader(handle)
        next(reader)
        next(reader)
        for row in reader:
            lat = float(row[0])
            lon = float(row[1])
            if lon >= 180.0:
                continue
            altitude = float(row[2])
            if lat > LAT_TOP or lat <= LAT_TOP - HEIGHT * DEG:
                continue
            x, y = to_tile(lat, lon)
            sums[y][x] += altitude
            counts[y][x] += 1
            highs[y][x] = max(highs[y][x], altitude)
            lows[y][x] = min(lows[y][x], altitude)
            if altitude > 0:
                land_sums[y][x] += altitude
                land_counts[y][x] += 1
    mean = [[sums[y][x] / counts[y][x] if counts[y][x] else 0.0 for x in range(WIDTH)] for y in range(HEIGHT)]
    land_mean = [
        [land_sums[y][x] / land_counts[y][x] if land_counts[y][x] else 0.0 for x in range(WIDTH)] for y in range(HEIGHT)
    ]
    return mean, land_mean, highs, lows


def parse_toml(path):
    sections = []
    current = None
    with open(path, encoding="utf-8") as handle:
        for raw in handle:
            line = raw.strip()
            if not line:
                continue
            if line.startswith("[[") and line.endswith("]]"):
                current = {"section": line[2:-2].strip()}
                sections.append(current)
                continue
            if current is None or "=" not in line:
                raise ValueError(f"unsupported line in {path}: {raw!r}")
            key, value = line.split("=", 1)
            current[key.strip()] = json.loads(value.strip())
    return sections


def line_tiles(points):
    tiles = []
    for (lat1, lon1), (lat2, lon2) in zip(points, points[1:] or points):
        steps = max(1, int(max(abs(lat2 - lat1), abs(wrap_lon(lon2 - lon1))) / (DEG / 4)) + 1)
        for i in range(steps + 1):
            t = i / steps
            lat = lat1 + (lat2 - lat1) * t
            lon = wrap_lon(lon1 + wrap_lon(lon2 - lon1) * t)
            tile = to_tile(lat, lon)
            if tile not in tiles:
                tiles.append(tile)
    return tiles


def in_lon_range(lon, west, east):
    if west <= east:
        return west <= lon <= east
    return lon >= west or lon <= east


def smoothstep(edge0, edge1, value):
    t = max(0.0, min(1.0, (value - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def lat_moisture(lat):
    a = abs(lat)
    points = [(0, 0.92), (8, 0.85), (14, 0.55), (20, 0.3), (28, 0.22), (35, 0.42), (42, 0.55), (55, 0.62), (65, 0.55), (80, 0.45)]
    for (a0, m0), (a1, m1) in zip(points, points[1:]):
        if a0 <= a <= a1:
            return m0 + (m1 - m0) * (a - a0) / (a1 - a0)
    return 0.45


def tile_hash(x, y, salt):
    digest = hashlib.sha256(f"{x},{y},{salt}".encode()).digest()
    return digest[0] / 255.0


def distance_from(sources, passable):
    distance = [[None] * WIDTH for _ in range(HEIGHT)]
    queue = deque()
    for x, y in sources:
        distance[y][x] = 0
        queue.append((x, y))
    while queue:
        x, y = queue.popleft()
        for nx, ny in neighbours(x, y, diagonal=False):
            if distance[ny][nx] is None and passable(nx, ny):
                distance[ny][nx] = distance[y][x] + 1
                queue.append((nx, ny))
    return distance


def components(kinds, can_sail):
    walk = set(WALKABLE)
    if can_sail:
        walk.add(SHALLOWS)
    label = [[0] * WIDTH for _ in range(HEIGHT)]
    next_id = 0
    for y in range(HEIGHT):
        for x in range(WIDTH):
            if label[y][x] or kinds[y][x] not in walk:
                continue
            next_id += 1
            label[y][x] = next_id
            queue = deque([(x, y)])
            while queue:
                cx, cy = queue.popleft()
                for nx, ny in neighbours(cx, cy):
                    if not label[ny][nx] and kinds[ny][nx] in walk:
                        label[ny][nx] = next_id
                        queue.append((nx, ny))
    return label


def nearest_label(label, lat, lon):
    x0, y0 = to_tile(lat, lon)
    for radius in range(0, 4):
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                x, y = x0 + dx, y0 + dy
                if 0 <= x < WIDTH and 0 <= y < HEIGHT and label[y][x]:
                    return label[y][x]
    raise SystemExit(f"no walkable land near {lat}, {lon}")


def region_components(tiles):
    remaining = set(tiles)
    parts = []
    while remaining:
        start = min(remaining)
        remaining.discard(start)
        part = [start]
        queue = deque([start])
        while queue:
            x, y = queue.popleft()
            for nx, ny in neighbours(x, y):
                if (nx, ny) in remaining:
                    remaining.discard((nx, ny))
                    part.append((nx, ny))
                    queue.append((nx, ny))
        parts.append(part)
    return parts


def label_for_tiles(name, kind, tiles):
    if not tiles:
        return None
    part = max(region_components(tiles), key=len)
    cx = sum(t[0] for t in part) / len(part)
    cy = sum(t[1] for t in part) / len(part)
    best = min(part, key=lambda t: ((t[0] - cx) ** 2 + (t[1] - cy) ** 2, t))
    radius = max(1, min(255, int(round(math.sqrt(len(part) / math.pi)))))
    return {"name": name, "kind": kind, "x": best[0], "y": best[1], "radius": radius}


def build(data_dir, out_path, overrides_path):
    land_rings = [ring for f in load_geojson(os.path.join(data_dir, "ne_50m_land.geojson")) for ring in rings_of(f["geometry"])]
    land_fraction = fraction_grid(land_rings)
    lake_features = load_geojson(os.path.join(data_dir, "ne_50m_lakes.geojson"))
    lake_rings = [ring for f in lake_features for ring in rings_of(f["geometry"])]
    lake_fraction = fraction_grid(lake_rings)
    mean, land_mean, highs, lows = load_etopo(os.path.join(data_dir, "etopo_1p4deg.csv"))
    region_features = load_geojson(os.path.join(data_dir, "ne_50m_geography_regions_polys.geojson"))
    marine_features = load_geojson(os.path.join(data_dir, "ne_50m_geography_marine_polys.geojson"))
    river_features = load_geojson(os.path.join(data_dir, "ne_50m_rivers_lake_centerlines.geojson"))
    overrides = parse_toml(overrides_path)

    land = [[land_fraction[y][x] >= 0.5 for x in range(WIDTH)] for y in range(HEIGHT)]
    lake = [[land[y][x] and lake_fraction[y][x] >= 0.5 for x in range(WIDTH)] for y in range(HEIGHT)]
    forced_water = set()
    forced_land = set()
    straits = set()
    for entry in overrides:
        if entry["section"] == "land":
            for x, y in line_tiles(entry["points"]):
                forced_land.add((x, y))
        elif entry["section"] == "water":
            for x, y in line_tiles(entry["points"]):
                forced_water.add((x, y))
        elif entry["section"] == "strait":
            for x, y in line_tiles(entry["points"]):
                straits.add((x, y))
    for x, y in forced_land:
        land[y][x] = True
        lake[y][x] = False
    for x, y in forced_water | straits:
        land[y][x] = False
        lake[y][x] = False

    region_tiles = {}
    for feature in region_features:
        name = feature["properties"]["NAME"]
        region_tiles.setdefault(name, set()).update(center_mask(rings_of(feature["geometry"])))
    desert_tiles = set().union(*(region_tiles.get(n, set()) for n in DESERT_REGIONS))
    jungle_tiles = set().union(*(region_tiles.get(n, set()) for n in JUNGLE_REGIONS))
    dry_tiles = set().union(*(region_tiles.get(n, set()) for n in DRY_REGIONS))

    ocean_sources = [(x, y) for y in range(HEIGHT) for x in range(WIDTH) if not land[y][x]]
    coast = distance_from(ocean_sources, lambda x, y: land[y][x] and not lake[y][x])

    kinds = [[WATER] * WIDTH for _ in range(HEIGHT)]
    for y in range(HEIGHT):
        for x in range(WIDTH):
            if not land[y][x] or lake[y][x]:
                continue
            lat, lon = tile_center(x, y)
            elevation = land_mean[y][x] if land_mean[y][x] > 0 else max(mean[y][x], 0.0)
            relief = highs[y][x] - max(lows[y][x], 0.0)
            inland = coast[y][x] if coast[y][x] is not None else 0
            temperature = 27.0 - 0.0065 * elevation - 0.7 * max(0.0, abs(lat) - 15.0) - 0.12 * min(inland, 15) * smoothstep(30, 50, abs(lat))
            for south, north, west, east, warmth in WARM_MASKS:
                if south <= lat <= north and in_lon_range(lon, west, east):
                    temperature += warmth
            moisture = lat_moisture(lat) - 0.018 * max(0, min(inland, 18) - 3)
            for south, north, west, east, wet in WET_MASKS:
                if south <= lat <= north and in_lon_range(lon, west, east):
                    moisture = max(moisture, wet)
            for south, north, west, east, dry in DRY_MASKS:
                if south <= lat <= north and in_lon_range(lon, west, east):
                    moisture = min(moisture, dry + 0.08 * max(0, 3 - inland))
            if (x, y) in dry_tiles:
                moisture = min(moisture, 0.3)
            noise = tile_hash(x, y, "moisture") * 0.16 - 0.08
            moisture += noise
            if elevation >= 4000 or (elevation >= 3000 and relief >= 2500) or highs[y][x] >= 6000:
                kind = MOUNTAIN
            elif temperature < -7.5:
                kind = TUNDRA
            elif (x, y) in desert_tiles or moisture < 0.2:
                kind = SAND
            elif (x, y) in jungle_tiles or (temperature >= 21.0 and moisture >= 0.76 and abs(lat) <= 20):
                kind = JUNGLE
            elif moisture >= 0.58 or (moisture >= 0.5 and tile_hash(x, y, "forest") < 0.4):
                kind = FOREST
            else:
                kind = GRASS
            if kind not in (MOUNTAIN, TUNDRA) and (elevation >= 1900 or relief >= 1700 or (elevation >= 1000 and relief >= 1500)):
                kind = HILLS
            kinds[y][x] = kind

    for entry in overrides:
        if entry["section"] != "shallows":
            continue
        for y in range(HEIGHT):
            for x in range(WIDTH):
                lat, lon = tile_center(x, y)
                if kinds[y][x] == WATER and not lake[y][x] and entry["south"] <= lat <= entry["north"] and in_lon_range(lon, entry["west"], entry["east"]):
                    if any(kinds[ny][nx] in WALKABLE for nx, ny in neighbours(x, y)) or highs[y][x] > -120:
                        kinds[y][x] = SHALLOWS
    for y in range(HEIGHT):
        for x in range(WIDTH):
            if kinds[y][x] != WATER or lake[y][x] or (x, y) in forced_water:
                continue
            near_land = any(kinds[ny][nx] in WALKABLE for nx, ny in neighbours(x, y))
            if near_land and highs[y][x] > -120 and mean[y][x] > -140:
                kinds[y][x] = SHALLOWS
    for x, y in straits:
        kinds[y][x] = SHALLOWS

    flags = [[0] * WIDTH for _ in range(HEIGHT)]
    for x, y in straits:
        flags[y][x] |= STRAIT_BIT
    for feature in river_features:
        props = feature["properties"]
        if props.get("featurecla") != "River" or (props.get("scalerank") or 9) > 3:
            continue
        geometry = feature["geometry"]
        lines = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        for line in lines:
            points = [(p[1], p[0]) for p in line]
            for x, y in line_tiles(points):
                if kinds[y][x] in WALKABLE:
                    flags[y][x] |= RIVER_BIT

    labels = []
    marine_tiles = {}
    for feature in marine_features:
        name = feature["properties"]["name"]
        marine_tiles.setdefault(name, set()).update(center_mask(rings_of(feature["geometry"])))
    for source, kind, name in MARINE_LABELS:
        tiles = {t for t in marine_tiles.get(source, set()) if kinds[t[1]][t[0]] in (WATER, SHALLOWS)}
        label = label_for_tiles(name, kind, tiles)
        if label:
            labels.append(label)
    lake_tiles = {}
    for feature in lake_features:
        name = feature["properties"].get("name")
        if name:
            lake_tiles.setdefault(name, set()).update(center_mask(rings_of(feature["geometry"])))
    for source, kind, name in LAKE_LABELS:
        label = label_for_tiles(name, kind, lake_tiles.get(source, set()))
        if label is None:
            lat_lon = {"Lake Victoria": (-1.0, 33.0), "Lake Baikal": (53.5, 108.0), "Lake Superior": (47.7, -87.5)}[source]
            x, y = to_tile(*lat_lon)
            label = {"name": name, "kind": kind, "x": x, "y": y, "radius": 1}
        labels.append(label)
    caspian = region_tiles.get("Caspian Sea", set()) | {
        (x, y) for y in range(HEIGHT) for x in range(WIDTH)
        if kinds[y][x] == WATER and 36.5 <= tile_center(x, y)[0] <= 47.0 and 46.5 <= tile_center(x, y)[1] <= 54.5
    }
    label = label_for_tiles("Caspian Sea", "Sea", caspian)
    if label:
        labels.append(label)
    for source, kind, name in REGION_LABELS:
        tiles = {t for t in region_tiles.get(source, set()) if kinds[t[1]][t[0]] != WATER}
        label = label_for_tiles(name, kind, tiles)
        if label:
            labels.append(label)
    for sources, name in RIVER_LABELS:
        tiles = []
        for feature in river_features:
            if feature["properties"].get("name") in sources:
                geometry = feature["geometry"]
                lines = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
                for line in lines:
                    for tile in line_tiles([(p[1], p[0]) for p in line]):
                        if tile not in tiles:
                            tiles.append(tile)
        if not tiles:
            continue
        middle = tiles[len(tiles) // 2]
        span = max(max(t[0] for t in tiles) - min(t[0] for t in tiles), max(t[1] for t in tiles) - min(t[1] for t in tiles))
        labels.append({"name": name, "kind": "River", "x": middle[0], "y": middle[1], "radius": max(1, min(255, span // 2))})

    check_connectivity(kinds)

    blob = bytearray(b"TCEA")
    blob += struct.pack("<HHHhhH", VERSION, WIDTH, HEIGHT, int(round(LON0 * 10)), int(round(LAT_TOP * 10)), 0)
    for y in range(HEIGHT):
        for x in range(WIDTH):
            blob.append(kinds[y][x] | flags[y][x])
    blob += struct.pack("<H", len(labels))
    for label in labels:
        name = label["name"].encode("utf-8")
        blob += struct.pack("<BHHBB", LABEL_KINDS.index(label["kind"]), label["x"], label["y"], label["radius"], len(name))
        blob += name
    with open(out_path, "wb") as handle:
        handle.write(bytes(blob))

    land_tiles = sum(1 for y in range(HEIGHT) for x in range(WIDTH) if kinds[y][x] not in (WATER, SHALLOWS))
    counts = {GLYPHS[k]: sum(row.count(k) for row in kinds) for k in GLYPHS}
    rivers = sum(1 for y in range(HEIGHT) for x in range(WIDTH) if flags[y][x] & RIVER_BIT)
    print_preview(kinds, flags)
    print(f"tiles by kind: {counts}; river tiles {rivers}; strait tiles {len(straits)}")
    print(f"land fraction (not Water or Shallows): {land_tiles / (WIDTH * HEIGHT):.4f} ({land_tiles} of {WIDTH * HEIGHT})")
    print(f"labels: {len(labels)}")
    print(f"wrote {out_path}: {len(blob)} bytes, sha256 {hashlib.sha256(bytes(blob)).hexdigest()}")


def print_preview(kinds, flags):
    for y in range(0, HEIGHT, 2):
        row = []
        for x in range(0, WIDTH, 2):
            kind = kinds[y][x]
            glyph = GLYPHS[kind]
            if flags[y][x] & RIVER_BIT and kind in (SAND, GRASS):
                glyph = "r"
            row.append(glyph)
        print("".join(row))


def check_connectivity(kinds):
    walkers = components(kinds, False)
    sailors = components(kinds, True)
    failures = []
    for name, a, b in CHECKS_TOGETHER:
        if nearest_label(walkers, *a) != nearest_label(walkers, *b):
            failures.append(f"{name} should be joined on foot")
    for name, a, b in CHECKS_APART:
        if nearest_label(walkers, *a) == nearest_label(walkers, *b):
            failures.append(f"{name} should be apart on foot")
    for name, a, b in CHECKS_SAILING:
        if nearest_label(sailors, *a) != nearest_label(sailors, *b):
            failures.append(f"{name} should be joined for sailors")
    if failures:
        print_preview(kinds, [[0] * WIDTH for _ in range(HEIGHT)])
        raise SystemExit("connectivity check failed: " + "; ".join(failures))
    print("connectivity checks passed")


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    repo = os.path.dirname(os.path.dirname(here))
    data_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "data")
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(repo, "crates", "civ-core", "assets", "earth_256x96.bin")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    build(data_dir, out_path, os.path.join(here, "overrides.toml"))


if __name__ == "__main__":
    main()
