#!/usr/bin/env python3
import csv
import gzip
import math
import os
import struct
import sys
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from build_earth import DEG, HEIGHT, LAT_TOP, LON0, WIDTH, Scanlines, load_geojson, rings_of, wrap_lon

VERSION = 1
ELEVATION_SUB = 4
GRID_W = WIDTH * ELEVATION_SUB
GRID_H = HEIGHT * ELEVATION_SUB
CELL_DEG = DEG / ELEVATION_SUB
LAND_MAX_M = 7000
SEA_MAX_M = 8000
QUANT = 64
LAND_MIN_AREA = 0.004
LAKE_MIN_AREA = 0.01
RIVER_MAX_RANK = 3
COARSE_TOLERANCE = 0.025
FINE_TOLERANCE = 0.012
ETOPO_STEP = 0.4
ETOPO_LAT0 = -57.0
ETOPO_LON0 = -180.0
SIZE_BUDGET = 400 * 1024


def lon_to_x(lon):
    return ((lon - LON0) % 360.0) / DEG


def lat_to_y(lat):
    return (LAT_TOP - lat) / DEG


def unwrap_line(coords):
    if not coords:
        return []
    lon_prev, lat_prev = coords[0][0], coords[0][1]
    x = lon_to_x(lon_prev)
    points = [(x, lat_to_y(lat_prev))]
    for lon, lat, *_ in coords[1:]:
        x += wrap_lon(lon - lon_prev) / DEG
        points.append((x, lat_to_y(lat)))
        lon_prev = lon
    return points


def normalise_x(points):
    low = min(p[0] for p in points)
    shift = math.floor(low / WIDTH) * WIDTH
    return [(x - shift, y) for x, y in points]


def ring_area(points):
    total = 0.0
    for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]):
        total += x1 * y2 - x2 * y1
    return abs(total) / 2.0


def point_segment_distance(p, a, b):
    ax, ay = a
    bx, by = b
    px, py = p
    dx, dy = bx - ax, by - ay
    length = dx * dx + dy * dy
    if length == 0.0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify_open(points, tolerance):
    if len(points) < 3:
        return list(points)
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        best, index = 0.0, -1
        for i in range(first + 1, last):
            distance = point_segment_distance(points[i], points[first], points[last])
            if distance > best:
                best, index = distance, i
        if index >= 0 and best > tolerance:
            keep[index] = True
            stack.append((first, index))
            stack.append((index, last))
    return [p for p, k in zip(points, keep) if k]


def simplify_ring(points, tolerance):
    if len(points) < 4:
        return list(points)
    start = points[0]
    far = max(range(len(points)), key=lambda i: (points[i][0] - start[0]) ** 2 + (points[i][1] - start[1]) ** 2)
    if far == 0:
        return list(points)
    first = simplify_open(points[: far + 1], tolerance)
    second = simplify_open(points[far:] + [start], tolerance)
    return first[:-1] + second[:-1]


def chaikin(points, closed):
    if len(points) < 3:
        return list(points)
    pairs = list(zip(points, points[1:] + points[:1])) if closed else list(zip(points, points[1:]))
    out = [] if closed else [points[0]]
    for (x1, y1), (x2, y2) in pairs:
        out.append((0.75 * x1 + 0.25 * x2, 0.75 * y1 + 0.25 * y2))
        out.append((0.25 * x1 + 0.75 * x2, 0.25 * y1 + 0.75 * y2))
    if not closed:
        out.append(points[-1])
    return out


def smooth_line(points, closed):
    if closed:
        if points and points[0] == points[-1]:
            points = points[:-1]
        coarse = simplify_ring(points, COARSE_TOLERANCE)
        return simplify_ring(chaikin(coarse, True), FINE_TOLERANCE)
    coarse = simplify_open(points, COARSE_TOLERANCE)
    return simplify_open(chaikin(coarse, False), FINE_TOLERANCE)


def inside_map(points):
    ys = [p[1] for p in points]
    return max(ys) >= 0.0 and min(ys) <= HEIGHT


def quantise(points, closed):
    out = []
    for x, y in points:
        q = (int(round(x * QUANT)), int(round(y * QUANT)))
        if not out or out[-1] != q:
            out.append(q)
    if closed and len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def zigzag(value):
    return value * 2 if value >= 0 else -value * 2 - 1


def varint(value, out):
    while value >= 0x80:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    out.append(value)


def encode_lines(lines):
    out = bytearray()
    out += struct.pack("<I", len(lines))
    for closed, rank, runs in lines:
        out.append((1 if closed else 0) | (rank << 4))
        varint(len(runs), out)
        px, py = 0, 0
        for run in runs:
            varint(len(run), out)
            for x, y in run:
                varint(zigzag(x - px), out)
                varint(zigzag(y - py), out)
                px, py = x, y
    return out


def on_antimeridian(point):
    return abs(point[0]) >= 179.999


def split_at_antimeridian(ring):
    if ring and ring[0][:2] == ring[-1][:2]:
        ring = ring[:-1]
    count = len(ring)
    hidden = [i for i in range(count) if on_antimeridian(ring[i]) and on_antimeridian(ring[(i + 1) % count])]
    if not hidden:
        return None
    runs = []
    for k, edge in enumerate(hidden):
        start = (edge + 1) % count
        end = hidden[(k + 1) % len(hidden)]
        length = (end - start) % count + 1
        run = [ring[(start + i) % count] for i in range(length)]
        if len(run) >= 2:
            runs.append(run)
    return runs


def ring_lines(rings, min_area, rank):
    lines = []
    dropped = 0
    for ring in rings:
        points = unwrap_line(ring)
        if len(points) < 4 or abs(points[-1][0] - points[0][0]) > WIDTH / 2:
            dropped += 1
            continue
        if not inside_map(points) or ring_area(points) < min_area:
            dropped += 1
            continue
        split = split_at_antimeridian(ring)
        if split is None:
            runs = [quantise(smooth_line(normalise_x(points), True), True)]
        else:
            unwrapped = normalise_x(unwrap_line([p for run in split for p in run]))
            runs = []
            offset = 0
            for run in split:
                part = unwrapped[offset : offset + len(run)]
                offset += len(run)
                runs.append(quantise(smooth_line(part, False), False))
            runs = [run for run in runs if len(run) >= 2]
        if sum(len(run) for run in runs) >= 3:
            lines.append((True, rank, runs))
        else:
            dropped += 1
    return lines, dropped


def river_lines(features):
    lines = []
    for feature in features:
        props = feature["properties"]
        rank = props.get("scalerank") or 9
        if props.get("featurecla") != "River" or rank > RIVER_MAX_RANK:
            continue
        geometry = feature["geometry"]
        parts = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        for part in parts:
            points = unwrap_line(part)
            if len(points) < 2 or not inside_map(points):
                continue
            quantised = quantise(smooth_line(normalise_x(points), False), False)
            if len(quantised) >= 2:
                lines.append((False, max(1, rank), [quantised]))
    return lines


def build_vectors(data_dir):
    land_rings = [ring for f in load_geojson(os.path.join(data_dir, "ne_50m_land.geojson")) for ring in rings_of(f["geometry"])]
    lake_rings = [ring for f in load_geojson(os.path.join(data_dir, "ne_50m_lakes.geojson")) for ring in rings_of(f["geometry"])]
    rivers = river_lines(load_geojson(os.path.join(data_dir, "ne_50m_rivers_lake_centerlines.geojson")))
    land, land_dropped = ring_lines(land_rings, LAND_MIN_AREA, 0)
    lakes, lake_dropped = ring_lines(lake_rings, LAKE_MIN_AREA, 0)
    payload = bytearray(b"TCEV")
    payload += struct.pack("<HHHHhhH", VERSION, WIDTH, HEIGHT, QUANT, int(round(LON0 * 10)), int(round(LAT_TOP * 10)), 3)
    for lines in (land, lakes, rivers):
        payload += encode_lines(lines)
    points = sum(len(run) for line in land + lakes + rivers for run in line[2])
    print(f"vectors: {len(land)} land rings ({land_dropped} dropped), {len(lakes)} lakes ({lake_dropped} dropped), {len(rivers)} rivers, {points} points")
    return bytes(payload), land_rings, lake_rings


def load_etopo_grid(path):
    rows = int(round((LAT_TOP + 1.0 - ETOPO_LAT0) / ETOPO_STEP)) + 2
    columns = int(round(360.0 / ETOPO_STEP)) + 1
    grid = [[None] * columns for _ in range(rows)]
    with open(path, encoding="utf-8") as handle:
        reader = csv.reader(handle)
        next(reader)
        next(reader)
        for row in reader:
            j = int(round((float(row[0]) - ETOPO_LAT0) / ETOPO_STEP))
            i = int(round((float(row[1]) - ETOPO_LON0) / ETOPO_STEP))
            if 0 <= j < rows and 0 <= i < columns:
                grid[j][i] = float(row[2])
    last = max(j for j in range(rows) if any(v is not None for v in grid[j]))
    grid = grid[: last + 1]
    for j, line in enumerate(grid):
        if any(v is None for v in line):
            raise SystemExit(f"ETOPO row {j} has gaps")
    return grid


def etopo_at(grid, lat, lon):
    fy = (lat - ETOPO_LAT0) / ETOPO_STEP
    fy = max(0.0, min(len(grid) - 1.0, fy))
    fx = (wrap_lon(lon) - ETOPO_LON0) / ETOPO_STEP
    j0 = min(int(math.floor(fy)), len(grid) - 2)
    i0 = min(int(math.floor(fx)), len(grid[0]) - 2)
    ty = fy - j0
    tx = fx - i0
    top = grid[j0][i0] * (1 - tx) + grid[j0][i0 + 1] * tx
    bottom = grid[j0 + 1][i0] * (1 - tx) + grid[j0 + 1][i0 + 1] * tx
    return top * (1 - ty) + bottom * ty


def land_code(altitude):
    return 128 + int(round(127 * math.sqrt(min(1.0, max(0.0, altitude) / LAND_MAX_M))))


def sea_code(depth):
    return 127 - int(round(127 * math.sqrt(min(1.0, max(0.0, depth) / SEA_MAX_M))))


def filter_rows(codes):
    out = bytearray()
    previous = bytes(GRID_W)
    for j in range(GRID_H):
        row = codes[j * GRID_W : (j + 1) * GRID_W]
        candidates = [
            (0, row),
            (1, bytes((row[i] - (row[i - 1] if i else 0)) & 0xFF for i in range(GRID_W))),
            (2, bytes((row[i] - previous[i]) & 0xFF for i in range(GRID_W))),
        ]
        kind, data = min(candidates, key=lambda c: sum(b if b < 128 else 256 - b for b in c[1]))
        out.append(kind)
        out += data
        previous = row
    return bytes(out)


def build_elevation(data_dir, land_rings):
    grid = load_etopo_grid(os.path.join(data_dir, "etopo_1p4deg.csv"))
    lats = [LAT_TOP - (j + 0.5) * CELL_DEG for j in range(GRID_H)]
    lines = Scanlines(land_rings, lats)
    codes = bytearray(GRID_W * GRID_H)
    land_cells = 0
    for j, lat in enumerate(lats):
        for i in range(GRID_W):
            lon = wrap_lon(LON0 + (i + 0.5) * CELL_DEG)
            altitude = etopo_at(grid, lat, lon)
            if lines.inside(j, lon):
                codes[j * GRID_W + i] = land_code(altitude)
                land_cells += 1
            else:
                codes[j * GRID_W + i] = sea_code(-altitude)
    payload = bytearray(b"TCEL")
    payload += struct.pack(
        "<HHHHhhHH", VERSION, GRID_W, GRID_H, ELEVATION_SUB, int(round(LON0 * 10)), int(round(LAT_TOP * 10)), LAND_MAX_M, SEA_MAX_M
    )
    payload += filter_rows(bytes(codes))
    print(f"elevation: {GRID_W} x {GRID_H}, land cells {land_cells / (GRID_W * GRID_H):.4f}")
    return bytes(payload)


def write_asset(path, payload):
    blob = zlib.compress(payload, 9)
    with open(path, "wb") as handle:
        handle.write(blob)
    gz = len(gzip.compress(blob, 9))
    print(f"wrote {path}: {len(payload)} bytes raw, {len(blob)} bytes zlib, {gz} bytes gzipped")
    return gz


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    repo = os.path.dirname(os.path.dirname(here))
    data_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "data")
    out_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(repo, "web", "public", "earth")
    os.makedirs(out_dir, exist_ok=True)
    vectors, land_rings, _ = build_vectors(data_dir)
    elevation = build_elevation(data_dir, land_rings)
    total = write_asset(os.path.join(out_dir, "earth-vectors.bin"), vectors)
    total += write_asset(os.path.join(out_dir, "earth-elevation.bin"), elevation)
    print(f"total {total} bytes gzipped (budget {SIZE_BUDGET})")
    if total > SIZE_BUDGET:
        raise SystemExit("render assets are over the size budget")


if __name__ == "__main__":
    main()
