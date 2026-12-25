"""Compile the fictional open-world layout from reference map + elevation data.

Inputs (downloaded by fetch_mapdata.py / fetch_terrain.py):
  • OpenStreetMap geometry for roads, water, rail, land use and POIs.
  • Mapzen Terrarium elevation tiles.

Outputs (checked into src/data):
  • cityWorld.ts   – road network, terrain grid, river paths, farmland,
                     rail lines, buildings, POIs, power corridors, anchors.

OpenStreetMap data © OpenStreetMap contributors (ODbL).
Elevation tiles: Mapzen Terrarium tiles on AWS Open Data.

This file intentionally never copies OSM names into the generated game data.
Geometry, amenity classes and positions seed a fully fictional city.
"""
from __future__ import annotations

import base64
import json
import math
import os
import random
import struct
from collections import defaultdict

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(ROOT, 'raw')
OUT = os.path.normpath(os.path.join(ROOT, '..', '..', 'src', 'data', 'cityWorld.ts'))

# --- World transform -------------------------------------------------------
# Game space: +x east, +z south. Origin is the river confluence.
WORLD_HALF = 1100.0
SCALE = 0.085
LAT0, LON0 = 29.100, 119.648
M_PER_LAT = 111320.0
M_PER_LON = 111320.0 * math.cos(math.radians(LAT0))
WATER_LEVEL = -2.2
DEM_BASE = 34.0
DEM_SCALE = 0.17
GRID_N = 161
TERRAIN_TILE_Z = 13

# Fictional naming pools. Never reuse a real city / district / road name.
ROAD_BASES = [
    '青岚', '青溪', '青鸾', '霁月', '霁川', '霁江', '霁虹', '栖霞', '栖鹭', '望江',
    '望岳', '听松', '听雨', '云岫', '云起', '松风', '松涛', '白鹭', '丹枫', '星桥',
    '星湖', '鹭洲', '镜湖', '澄江', '霜林', '秋浦', '春晖', '夏岚', '冬青', '南屏',
    '北岚', '西岭', '东阜', '长宁', '晨晖', '迎岚', '嘉禾', '清晏', '瑞鹤', '平安',
    '和乐', '太平', '文澜', '学府', '梧桐', '银杏', '香樟', '玉兰', '碧桃', '樱洲',
    '荷风', '竹影', '梅岭', '桂湖', '石桥', '沙洲', '江滨', '河畔', '桥头', '渡口',
    '古渡', '老街', '新街', '书院', '中轴', '星海', '天河', '金融', '商贸', '科创',
    '文化', '体育', '滨河', '环翠', '叠翠', '染霞', '流苏', '织锦', '澄光', '映月',
    '望舒', '扶摇', '云章', '天章', '星汉', '银河', '朝晖', '晚晴', '明德', '知行',
    '博雅', '弘毅', '致远', '景行', '行健', '厚德', '至诚', '尚贤', '崇文', '启智',
    '润泽', '芳洲', '临川', '枕江', '听涛', '观澜', '玉带', '金鳞', '翠微', '晴岚',
]
SCHOOL_NAMES = [
    '青川第一中学', '青川实验中学', '霁川外国语学校', '北岚高级中学', '南屏中学',
    '栖鹭小学', '听松中学', '云岫中学', '青川第十六中学', '青云小学', '星湖中学',
    '霁州小学', '文澜中学', '启明小学', '东阜中学', '长宁小学', '启智中学',
    '崇文小学', '博雅中学', '青川师范大学', '青川职业技术学院', '霁川学院',
    '知行高级中学', '尚贤小学', '润泽中学', '晨晖小学', '星海中学', '古渡中学',
]
HOSPITAL_NAMES = [
    '霁川人民医院', '青川中心医院', '霁川中医院', '栖鹭妇幼保健院', '北岚医院',
    '云岫医院', '霁南医院', '青川口腔医院', '长宁社区医院', '东阜医院',
]
MALL_NAMES = [
    '云帆广场', '星澜汇', '霁州里', '青川天地', '栖霞生活广场', '听松里',
    '望江广场', '丹枫天地', '松风市集', '镜湖商厦', '青川万象里', '北岚里',
]
OFFICE_NAMES = [
    '霁川中心', '星汇大厦', '青岚大厦', '望江国际', '云起大厦', '霁江金融中心',
    '青川科技大厦', '瑞鹤中心', '天章商务楼', '青云大厦', '霁月中心', '知行大厦',
    '博雅中心', '长宁大厦', '晨曦大厦', '澄江国际', '栖鹭中心', '文澜中心',
    '星汉广场', '东阜大厦', '嘉禾中心', '平安大厦', '和乐大厦', '青川人才大厦',
    '霁川银行大厦', '星海国际', '云章大厦', '听涛中心', '观澜国际', '流苏大厦',
]
HOTEL_NAMES = [
    '望江大酒店', '霁州宾馆', '栖鹭湖畔酒店', '青岚山居', '云岫山庄', '星澜酒店',
    '青川国际酒店', '听松客栈', '澄江大酒店', '松风酒店',
]
SHOP_NAMES = [
    '青川制造', '听松茶行', '栖霞绸庄', '丹枫酒坊', '鹭洲书坊', '云岫茶社',
    '北岚药铺', '青溪面馆', '霁月裁缝', '星湖杂货', '长宁糕点', '南屏木作',
]
FORBIDDEN = [
    '金华', '婺', '双龙', '东阳', '武义', '义乌', '永康', '兰溪', '浦江', '磐安',
    '横店', '古子城', '万佛塔', '八咏楼', '李渔', '八一', '湖海塘', '仙源', '尖峰',
    '金华山', '浙赣', '沪昆', 'G60', '东市', '西市', '海棠路', '丹溪', '宾虹',
    '迎宾大道', '秋滨', '多湖', '赤松', '安地', '人民路', '解放路', '环城',
]


def game(lon: float, lat: float) -> tuple[float, float]:
    return (
        (lon - LON0) * M_PER_LON * SCALE,
        -(lat - LAT0) * M_PER_LAT * SCALE,
    )


def geo(x: float, z: float) -> tuple[float, float]:
    return (
        LON0 + x / (SCALE * M_PER_LON),
        LAT0 - z / (SCALE * M_PER_LAT),
    )


def load(name: str):
    with open(os.path.join(RAW, name + '.json'), encoding='utf-8') as fh:
        return json.load(fh)['elements']


# --- Elevation -------------------------------------------------------------
_TILE_CACHE: dict[tuple[int, int], np.ndarray] = {}


def tile_xy(lon: float, lat: float, z: int = TERRAIN_TILE_Z) -> tuple[float, float]:
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


def dem(lon: float, lat: float) -> float:
    x, y = tile_xy(lon, lat)
    tx, ty = int(math.floor(x)), int(math.floor(y))
    key = (tx, ty)
    path = os.path.join(RAW, 'terrain', f'{TERRAIN_TILE_Z}_{tx}_{ty}.png')
    if key not in _TILE_CACHE:
        _TILE_CACHE[key] = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32)
    im = _TILE_CACHE[key]
    fx = (x - tx) * 256 - 0.5
    fy = (y - ty) * 256 - 0.5
    x0 = max(0, min(255, int(math.floor(fx))))
    y0 = max(0, min(255, int(math.floor(fy))))
    ax = max(0.0, min(1.0, fx - x0))
    ay = max(0.0, min(1.0, fy - y0))

    def one(px: int, py: int) -> float:
        r, g, b = im[py, px]
        return float(r * 256 + g + b / 256 - 32768)

    v00 = one(x0, y0)
    v10 = one(min(255, x0 + 1), y0)
    v01 = one(x0, min(255, y0 + 1))
    v11 = one(min(255, x0 + 1), min(255, y0 + 1))
    return (v00 * (1 - ax) + v10 * ax) * (1 - ay) + (v01 * (1 - ax) + v11 * ax) * ay


def dem_height(x: float, z: float) -> float:
    lon, lat = geo(x, z)
    return dem(lon, lat)


def game_height_from_dem(elev: float) -> float:
    return max(0.0, (elev - DEM_BASE) * DEM_SCALE)


def base_height(x: float, z: float) -> float:
    return game_height_from_dem(dem_height(x, z))


# --- Geometry helpers ------------------------------------------------------
def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def polyline_length(pts):
    return sum(dist(a, b) for a, b in zip(pts, pts[1:]))


def clip_segment(a, b, bound):
    ax, az = a
    bx, bz = b
    dx, dz = bx - ax, bz - az
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, ax + bound), (dx, bound - ax), (-dz, az + bound), (dz, bound - az)):
        if abs(p) < 1e-12:
            if q < 0:
                return None
        else:
            t = q / p
            if p < 0:
                if t > t1:
                    return None
                if t > t0:
                    t0 = t
            else:
                if t < t0:
                    return None
                if t < t1:
                    t1 = t
    return (ax + dx * t0, az + dz * t0), (ax + dx * t1, az + dz * t1)


def clip_polyline(pts, bound=WORLD_HALF - 12):
    parts: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    for a, b in zip(pts, pts[1:]):
        seg = clip_segment(a, b, bound)
        if seg is None:
            if len(current) > 1:
                parts.append(current)
            current = []
            continue
        p, q = seg
        if not current:
            current = [p, q]
        elif dist(current[-1], p) < 1e-6:
            current.append(q)
        else:
            if len(current) > 1:
                parts.append(current)
            current = [p, q]
    if len(current) > 1:
        parts.append(current)
    if not parts:
        return []
    return max(parts, key=polyline_length)


def rdp(pts, eps):
    if len(pts) < 3:
        return list(pts)
    ax, az = pts[0]
    bx, bz = pts[-1]
    dx, dz = bx - ax, bz - az
    length = math.hypot(dx, dz)
    imax, dmax = 0, 0.0
    if length < 1e-9:
        for i in range(1, len(pts) - 1):
            d = dist(pts[i], pts[0])
            if d > dmax:
                imax, dmax = i, d
        if dmax > eps:
            left = rdp(pts[:imax + 1], eps)
            right = rdp(pts[imax:], eps)
            return left[:-1] + right
        return [pts[0], pts[-1]]
    for i in range(1, len(pts) - 1):
        px, pz = pts[i]
        d = abs(dz * (px - ax) - dx * (pz - az)) / length
        if d > dmax:
            imax, dmax = i, d
    if dmax > eps:
        left = rdp(pts[:imax + 1], eps)
        right = rdp(pts[imax:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def rdp_protected(pts, breaks, eps):
    breaks = sorted(set([0, len(pts) - 1, *[b for b in breaks if 0 <= b < len(pts)]]))
    out: list[tuple[float, float]] = []
    for i in range(len(breaks) - 1):
        a, b = breaks[i], breaks[i + 1]
        sub = rdp(pts[a:b + 1], eps)
        if out:
            sub = sub[1:]
        out.extend(sub)
    return out


# --- Rivers ----------------------------------------------------------------
def assemble_named_river(names, order=None):
    els = load('water')
    ways = []
    for e in els:
        if e['type'] != 'way':
            continue
        t = e.get('tags', {})
        if t.get('waterway') != 'river':
            continue
        if t.get('name') not in names:
            continue
        pts = [game(p['lon'], p['lat']) for p in e.get('geometry', [])]
        pts = clip_polyline(pts)
        if len(pts) >= 2:
            ways.append({'id': e['id'], 'name': t.get('name'), 'pts': pts})
    # stitch ways by nearest endpoints
    ordered: list[list[tuple[float, float]]] = []
    remaining = list(ways)
    while remaining:
        seed = remaining.pop(0)
        line = list(seed['pts'])
        changed = True
        while changed and remaining:
            changed = False
            for i, w in enumerate(remaining):
                for rev in (False, True):
                    pts = list(reversed(w['pts'])) if rev else w['pts']
                    if dist(line[-1], pts[0]) < 2.0:
                        line.extend(pts[1:])
                        remaining.pop(i)
                        changed = True
                        break
                    if dist(line[0], pts[-1]) < 2.0:
                        line = pts + line[1:]
                        remaining.pop(i)
                        changed = True
                        break
                if changed:
                    break
        ordered.append(line)
    ordered.sort(key=polyline_length, reverse=True)
    return ordered


def build_river_paths():
    specs = [
        ('jijiang', ['婺江'], 44.0),
        ('qingxi', ['义乌江'], 35.0),
        ('luming', ['武义江'], 35.0),
    ]
    result = []
    for rid, names, width in specs:
        lines = assemble_named_river(names)
        for line in lines:
            if polyline_length(line) < 50:
                continue
            if len(line) > 2:
                line = rdp(line, 3.5)
            if rid == 'jijiang' and line[0][0] > line[-1][0]:
                line = list(reversed(line))
            result.append({'id': rid, 'pts': [(round(x, 2), round(y, 2)) for x, y in line],
                           'width': width})
    return result


def build_terrain_grid():
    """DEM → game height, packed as little-endian int16 decimetres."""
    step = (WORLD_HALF * 2) / (GRID_N - 1)
    heights = []
    for j in range(GRID_N):
        z = -WORLD_HALF + j * step
        for i in range(GRID_N):
            x = -WORLD_HALF + i * step
            lon = LON0 + x / (SCALE * M_PER_LON)
            lat = LAT0 - z / (SCALE * M_PER_LAT)
            h = game_height_from_dem(dem(lon, lat))
            heights.append(max(0, min(240.0, h)))
    raw = struct.pack('<%dh' % len(heights), *[int(round(h * 10)) for h in heights])
    return base64.b64encode(raw).decode('ascii'), heights


# --- Road extraction -------------------------------------------------------
def road_tier(hw: str) -> str:
    base = hw
    for suffix in ('_link',):
        if base.endswith(suffix):
            base = base[:-len(suffix)]
            return base + '_link'
    return base


def road_width(tier: str) -> float:
    return {
        'motorway': 21.5, 'motorway_link': 8.6,
        'trunk': 16.0, 'trunk_link': 8.2,
        'primary': 12.4, 'primary_link': 7.8,
        'secondary': 9.6, 'secondary_link': 7.2,
        'tertiary': 8.2, 'tertiary_link': 6.8,
        'residential': 6.6, 'unclassified': 6.4, 'living_street': 6.0,
    }.get(tier, 7.0)


def road_kind(tier: str) -> str:
    if tier.startswith('motorway') or tier == 'trunk':
        return 'highway'
    return 'street'


ROAD_EXCLUDE_NAMES = {
    '双龙大桥', '罗电线', '罗电线X001', '新朝线', '北山路', '尖峰路', '智者街',
    '芙峰街', '迎宾大道', '环城北路', '环城东路', '环城南路', '环城西路',
    '环西隧道', '大黄山隧道', '丹溪路隧道',
}


def road_inside_core(pts, radius):
    return min(math.hypot(p[0], p[1]) for p in pts) <= radius


def near_anchor(pts, anchors, radius):
    return any(min(dist(p, a) for p in pts) <= radius for a in anchors)


def collect_roads():
    major = load('roads_major')
    minor = load('roads_minor')
    anchors = [game(119.6376, 29.1367), game(119.6325, 29.0441), game(119.6385, 29.0441)]
    ways = []
    for source in (major, minor):
        for e in source:
            t = e.get('tags', {})
            hw = t.get('highway')
            if not hw:
                continue
            tier = road_tier(hw)
            if tier in ('pedestrian',):
                continue
            if tier not in {
                'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link',
                'secondary', 'secondary_link', 'tertiary', 'tertiary_link',
                'residential', 'unclassified', 'living_street',
            }:
                continue
            if t.get('name') in ROAD_EXCLUDE_NAMES:
                continue
            if t.get('tunnel'):
                continue
            pts = [game(p['lon'], p['lat']) for p in e.get('geometry', [])]
            pts = clip_polyline(pts)
            if len(pts) < 2:
                continue
            L = polyline_length(pts)
            if tier in ('tertiary', 'tertiary_link'):
                if not (road_inside_core(pts, 430) or near_anchor(pts, anchors, 190)):
                    continue
            elif tier in ('residential', 'unclassified', 'living_street'):
                if not (road_inside_core(pts, 360) or near_anchor(pts, anchors, 200)):
                    continue
                if L < 26:
                    continue
            elif tier in ('primary', 'primary_link'):
                if not road_inside_core(pts, 620):
                    continue
            elif tier in ('secondary', 'secondary_link'):
                if not road_inside_core(pts, 560):
                    continue
            ways.append({
                'tier': tier, 'name': t.get('name'), 'pts': pts,
                'bridge': bool(t.get('bridge')) and t.get('bridge') != 'no',
                'layer': int(t.get('layer', 0)) if str(t.get('layer', '0')).lstrip('-').isdigit() else 0,
                'length': L,
            })
    return ways


def select_named_roads(ways):
    """Keep the arterial skeleton plus the longest neighbourhood streets.

    The reference city has several hundred kilometres of street geometry in the
    sampled area; the game keeps a legible ~30 km version of that fabric.
    """
    groups: dict[str, list] = defaultdict(list)
    for w in ways:
        if w['name']:
            groups[w['name']].append(w)
    ranked: dict[str, list[tuple[float, str]]] = defaultdict(list)
    for name, ws in groups.items():
        tier_len: dict[str, float] = defaultdict(float)
        for w in ws:
            tier_len[w['tier']] += w['length']
        tier = max(tier_len, key=tier_len.get)
        ranked[tier].append((sum(w['length'] for w in ws), name))
    limit = {
        'secondary': 11, 'secondary_link': 0,
        'tertiary': 24, 'tertiary_link': 0,
        'residential': 10, 'living_street': 4, 'unclassified': 2,
    }
    keep = set()
    for tier, rows in ranked.items():
        rows.sort(reverse=True)
        if tier in ('motorway', 'trunk', 'primary', 'motorway_link', 'trunk_link', 'primary_link'):
            keep.update(name for _, name in rows)
        else:
            keep.update(name for _, name in rows[:limit.get(tier, 0)])
    print('road names kept', len(keep))
    out = []
    for w in ways:
        if w['name'] in keep:
            out.append(w)
    return out


def merge_named_road_chains(ways):
    """Merge OSM ways of the same named road into continuous polylines.

    Intersections with differently named roads break the merge because the
    endpoint degree within the name group drops below / rises above two.
    """
    by_name: dict[str, list] = defaultdict(list)
    for w in ways:
        if not w['name']:
            continue
        by_name[w['name']].append(w)
    all_chains = []
    for name, group in by_name.items():
        # dominant tier
        tier_len: dict[str, float] = defaultdict(float)
        for w in group:
            tier_len[w['tier']] += w['length']
        tier = max(tier_len, key=tier_len.get)
        end_map = defaultdict(list)
        for i, w in enumerate(group):
            end_map[(round(w['pts'][0][0], 1), round(w['pts'][0][1], 1))].append((i, 0))
            end_map[(round(w['pts'][-1][0], 1), round(w['pts'][-1][1], 1))].append((i, 1))
        # For named roads we also allow merging at shared endpoints even when
        # another same-name segment passes through (degree > 2).
        adjacency: list[list[tuple[int, int, int]]] = [[] for _ in group]
        for key, entries in end_map.items():
            if len(entries) < 2:
                continue
            for (a, ea) in entries:
                for (b, eb) in entries:
                    if a == b:
                        continue
                    adjacency[a].append((b, ea, eb))
        used = [False] * len(group)
        for seed in range(len(group)):
            if used[seed]:
                continue
            first_end = 0
            order: list[tuple[int, int]] = []
            cur, cur_end = seed, first_end
            while True:
                used[cur] = True
                order.append((cur, cur_end))
                nxt = None
                for (other, my_end, other_end) in adjacency[cur]:
                    if used[other]:
                        continue
                    if my_end == (1 - cur_end):
                        nxt = (other, other_end)
                        break
                if nxt is None:
                    break
                cur, cur_end = nxt
            chain_pts: list[tuple[float, float]] = []
            chain_bridge: list[bool] = []
            chain_layer: list[int] = []
            for idx, orient in order:
                w = group[idx]
                pts = list(reversed(w['pts'])) if orient else w['pts']
                if chain_pts:
                    # The first point duplicates the previous way's last point.
                    pts = pts[1:]
                    for p in pts:
                        chain_pts.append(p)
                        chain_bridge.append(w['bridge'])
                        chain_layer.append(w['layer'])
                else:
                    for k, p in enumerate(pts):
                        chain_pts.append(p)
                        if k > 0:
                            chain_bridge.append(w['bridge'])
                            chain_layer.append(w['layer'])
            if len(chain_pts) < 2:
                continue
            all_chains.append({
                'tier': tier, 'name': name, 'pts': chain_pts, 'bridge': chain_bridge,
                'layer': chain_layer, 'source': 'osm',
            })
    return all_chains


# --- Road finalisation -----------------------------------------------------
def rdp_indices(pts, a, b, eps):
    if b - a < 2:
        return [a, b]
    ax, az = pts[a]
    bx, bz = pts[b]
    dx, dz = bx - ax, bz - az
    length = math.hypot(dx, dz)
    imax, dmax = a, 0.0
    for i in range(a + 1, b):
        px, pz = pts[i]
        if length < 1e-9:
            d = dist(pts[i], pts[a])
        else:
            d = abs(dz * (px - ax) - dx * (pz - az)) / length
        if d > dmax:
            imax, dmax = i, d
    if dmax > eps:
        left = rdp_indices(pts, a, imax, eps)
        right = rdp_indices(pts, imax, b, eps)
        return left[:-1] + right
    return [a, b]


def segment_distance(p, a, b):
    ax, az = a
    bx, bz = b
    dx, dz = bx - ax, bz - az
    l2 = dx * dx + dz * dz
    if l2 < 1e-9:
        return dist(p, a)
    t = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - az) * dz) / l2))
    return math.hypot(p[0] - (ax + dx * t), p[1] - (az + dz * t))


def point_near_water(p, rivers, lakes):
    for r in rivers:
        if segment_distance(p, r['pts'][0], r['pts'][-1]) > r['width'] * 2:
            pass
        for a, b in zip(r['pts'], r['pts'][1:]):
            if segment_distance(p, a, b) <= r['width'] * 0.5 + 1.5:
                return True
    for l in lakes:
        if ((p[0] - l['x']) / (l['rx'] + 2)) ** 2 + ((p[1] - l['z']) / (l['rz'] + 2)) ** 2 <= 1:
            return True
    return False


def finalize_road_chains(chains, rivers, lakes):
    # stable fictional names per real road name
    groups: dict[str, list] = defaultdict(list)
    for c in chains:
        groups[c['name']].append(c)
    tier_order = {'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4,
                  'residential': 5, 'living_street': 6, 'unclassified': 7}
    names = sorted(groups, key=lambda n: -sum(polyline_length(c['pts']) for c in groups[n]))
    real_to_fictional = {}
    used_names = set()
    for idx, real_name in enumerate(names):
        longest = max(groups[real_name], key=lambda c: polyline_length(c['pts']))
        tier = longest['tier']
        base = ROAD_BASES[idx % len(ROAD_BASES)]
        if idx >= len(ROAD_BASES):
            base = base + '新'
        suffix = {
            'motorway': '高速', 'trunk': '快速路', 'primary': '大道', 'secondary': '路',
            'tertiary': '街', 'residential': '巷', 'living_street': '巷', 'unclassified': '路',
        }.get(tier, '路')
        name = base + suffix
        n = 1
        while name in used_names:
            n += 1
            name = base + suffix + str(n)
        used_names.add(name)
        real_to_fictional[real_name] = name

    roads = []
    node_total = 0
    next_id = 0
    # longest motorway chain becomes the main expressway used for highway furniture
    largest_motorway = None
    for c in chains:
        if c['tier'].startswith('motorway'):
            if largest_motorway is None or polyline_length(c['pts']) > polyline_length(largest_motorway['pts']):
                largest_motorway = c
    for c in chains:
        pts = c['pts']
        br = c['bridge']
        lay = c.get('layer', [0] * max(0, len(pts) - 1))
        n = len(pts)
        if n < 2 or polyline_length(pts) < 12:
            continue
        # water crossings without an explicit bridge tag are still carried on a deck
        br2 = list(br)
        for i in range(n - 1):
            if not br2[i]:
                mid = ((pts[i][0] + pts[i + 1][0]) * 0.5, (pts[i][1] + pts[i + 1][1]) * 0.5)
                if point_near_water(mid, rivers, lakes):
                    br2[i] = True
        breaks = {0, n - 1}
        for i in range(1, n - 1):
            if br2[i] != br2[i - 1]:
                breaks.add(i)
        keep: list[int] = []
        sorted_breaks = sorted(breaks)
        for a, b in zip(sorted_breaks, sorted_breaks[1:]):
            part = rdp_indices(pts, a, b, 3.4)
            keep.extend(part if not keep else part[1:])
        if len(keep) < 2:
            continue
        new_pts = [pts[i] for i in keep]
        new_bridge = [br2[keep[k]] for k in range(len(keep) - 1)]
        new_layer = [lay[keep[k]] if keep[k] < len(lay) else 0 for k in range(len(keep) - 1)]
        # heights: base DEM + bridge/viaduct clearance with smooth ramps
        base_y = [max(0.2, base_height(x, z)) for x, z in new_pts]
        clearance = []
        for k, is_bridge in enumerate(new_bridge):
            if not is_bridge:
                clearance.append(0.0)
                continue
            tier = c['tier']
            layer = new_layer[k]
            if tier in ('motorway', 'motorway_link', 'trunk', 'trunk_link'):
                clearance.append(6.6 if layer >= 2 else 6.0)
            elif tier in ('primary', 'primary_link', 'secondary', 'secondary_link'):
                clearance.append(3.0 if layer >= 1 else 1.6)
            else:
                clearance.append(1.2)
        extra = [0.0] * len(new_pts)
        for k, clr in enumerate(clearance):
            if clr <= 0:
                continue
            ramp = 42.0 if clr > 4 else 12.0
            a = new_pts[k]
            b = new_pts[k + 1]
            for j, p in enumerate(new_pts):
                d = segment_distance(p, a, b)
                if d < ramp:
                    extra[j] = max(extra[j], clr * (1.0 - d / ramp))
        heights = [round(base_y[i] + extra[i], 2) for i in range(len(new_pts))]
        # closed loop detection
        closed = dist(new_pts[0], new_pts[-1]) < 0.6 and len(new_pts) > 3
        if closed:
            new_pts = new_pts[:-1]
            heights = heights[:-1]
            # bridge flags for the closing segment
            if new_bridge:
                new_bridge.append(new_bridge[-1])
        special = c is largest_motorway
        road_id = 'expressway_main' if special else f'rd_{next_id:03d}'
        if special:
            road_name = 'S12 霁川绕城高速'
        else:
            road_name = real_to_fictional[c['name']]
        tier = c['tier']
        surface = 'asphalt'
        kind = road_kind(tier)
        road = {
            'id': road_id, 'name': road_name, 'width': road_width(tier),
            'surface': surface, 'kind': kind,
        }
        if closed:
            road['closed'] = True
        if new_bridge and any(new_bridge):
            if all(new_bridge):
                road['isBridge'] = True
            else:
                road['bridgeFrom'] = [i for i, b in enumerate(new_bridge) if b]
        road['nodes'] = [{'x': round(p[0], 2), 'y': heights[i], 'z': round(p[1], 2)}
                         for i, p in enumerate(new_pts)]
        roads.append(road)
        node_total += len(new_pts)
        next_id += 1
    return roads, node_total, real_to_fictional


# Water features shared by road height logic and the generated data.
RIVERS: list[dict] = []
LAKES: list[dict] = [
    {'x': -128.0, 'z': 529.0, 'rx': 24.0, 'rz': 34.0},      # 栖鹭湖
    {'x': -135.0, 'z': -965.0, 'rx': 28.0, 'rz': 22.0},     # 瑶镜天湖
    {'x': -360.0, 'z': 860.0, 'rx': 55.0, 'rz': 55.0},      # 云岫湖
]
RAILS: list[dict] = []


# --- POIs / land use / buildings -------------------------------------------
GRID = 2.0
CELLS = int((WORLD_HALF * 2) / GRID)


def w2p(x: float, z: float) -> tuple[float, float]:
    return (x + WORLD_HALF) / GRID, (z + WORLD_HALF) / GRID


def poi_center(e):
    if e['type'] == 'node':
        return e.get('lon'), e.get('lat')
    c = e.get('center')
    if c:
        return c['lon'], c['lat']
    return None, None


def collect_pois():
    out = {'edu': [], 'hospital': [], 'hotel': [], 'commercial': [], 'apartment': []}
    for e in load('pois'):
        lon, lat = poi_center(e)
        if lon is None:
            continue
        x, z = game(lon, lat)
        if abs(x) > WORLD_HALF - 10 or abs(z) > WORLD_HALF - 10:
            continue
        t = e.get('tags', {})
        rec = {'x': x, 'z': z, 'name': t.get('name', ''), 'tags': t, 'id': e['id'],
               'type': e['type']}
        amen = t.get('amenity')
        bld = t.get('building')
        if amen in ('school', 'university', 'college'):
            rec['kind'] = 'university' if amen in ('university', 'college') else 'school'
            out['edu'].append(rec)
        elif amen == 'hospital':
            rec['kind'] = 'hospital'
            out['hospital'].append(rec)
        if bld in ('school', 'university', 'college') and amen not in ('school', 'university', 'college'):
            rec2 = dict(rec)
            rec2['kind'] = 'university' if bld in ('university', 'college') else 'school'
            out['edu'].append(rec2)
        if bld == 'hospital' and amen != 'hospital':
            rec2 = dict(rec)
            rec2['kind'] = 'hospital'
            out['hospital'].append(rec2)
        if bld == 'hotel':
            out['hotel'].append(rec)
        if bld == 'apartments':
            out['apartment'].append(rec)
        if bld in ('commercial', 'office', 'mall', 'retail') or t.get('shop') or t.get('office'):
            out['commercial'].append(rec)
    # dedupe near-identical centres from building / amenity twins
    for key, radius in (('edu', 14.0), ('hospital', 14.0), ('hotel', 6.0),
                        ('commercial', 7.0), ('apartment', 1.6)):
        items = out[key]
        kept = []
        for rec in items:
            if any(dist((rec['x'], rec['z']), (o['x'], o['z'])) < radius for o in kept):
                continue
            kept.append(rec)
        out[key] = kept
    return out


def landuse_polygons():
    rows = []
    for e in load('landuse'):
        if e['type'] != 'way' or len(e.get('geometry', [])) < 3:
            continue
        t = e.get('tags', {})
        kind = (t.get('landuse') or t.get('leisure') or t.get('amenity') or '').lower()
        pts = [game(p['lon'], p['lat']) for p in e['geometry']]
        xs = [p[0] for p in pts]
        zs = [p[1] for p in pts]
        if max(xs) < -WORLD_HALF or min(xs) > WORLD_HALF or max(zs) < -WORLD_HALF or min(zs) > WORLD_HALF:
            continue
        area = abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                       for i in range(len(pts)))) / 2
        if area < 120:
            continue
        simp = rdp(pts, 2.0)
        if len(simp) >= 3 and abs(sum(simp[i][0] * simp[(i + 1) % len(simp)][1] -
                                     simp[(i + 1) % len(simp)][0] * simp[i][1]
                                     for i in range(len(simp)))) > 40:
            rows.append({'kind': kind, 'pts': [(round(x, 2), round(z, 2)) for x, z in simp],
                         'area': area})
    return rows


def build_farmland(landuse):
    farms = [r for r in landuse if r['kind'] == 'farmland' and r['area'] > 250]
    farms.sort(key=lambda r: -r['area'])
    out = []
    for i, r in enumerate(farms):
        pts = r['pts']
        # ensure polygon is inside the world; clip roughly by dropping far-out polygons
        if max(p[0] for p in pts) < -WORLD_HALF + 8 or min(p[0] for p in pts) > WORLD_HALF - 8:
            continue
        if max(p[1] for p in pts) < -WORLD_HALF + 8 or min(p[1] for p in pts) > WORLD_HALF - 8:
            continue
        out.append({'idx': i, 'pts': pts})
    return out


def build_rails():
    """Long railway / metro corridors used for scenery."""
    names = {'沪昆线': 'rail', '沪昆高速线': 'highspeed',
             '金义东市域轨道交通金义线': 'metro', '金华轨道交通金义线': 'metro',
             '金千线': 'branch', '金华南联络线': 'branch', '金建高速线': 'highspeed'}
    ways_by_name: dict[str, list] = defaultdict(list)
    for e in load('rail'):
        t = e.get('tags', {})
        if t.get('railway') not in ('rail', 'subway', 'light_rail') or not t.get('name'):
            continue
        if t.get('name') not in names:
            if names and t.get('service') not in (None, 'main'):
                continue
        if t.get('service') not in (None, 'main') and not t.get('name'):
            continue
        if t.get('service') not in (None, 'main'):
            continue
        pts = clip_polyline([game(p['lon'], p['lat']) for p in e.get('geometry', [])])
        if len(pts) < 2:
            continue
        nm = t['name']
        if nm not in names:
            nm = '沪昆线'
        ways_by_name[nm].append({
            'pts': pts, 'name': nm, 'tier': 'rail', 'bridge': bool(t.get('bridge')),
            'layer': 0, 'length': polyline_length(pts),
        })
    out = []
    idx = 0
    for nm, ways in ways_by_name.items():
        chains = merge_named_road_chains(ways)
        chains.sort(key=lambda c: -polyline_length(c['pts']))
        kept = 0
        for c in chains:
            L = polyline_length(c['pts'])
            if L < 90:
                continue
            pts = rdp(c['pts'], 4.0)
            out.append({'id': f'rail_{idx}', 'kind': names[nm],
                        'pts': [(round(x, 2), round(z, 2)) for x, z in pts],
                        'length': round(L)})
            idx += 1
            kept += 1
            if kept >= 2:
                break
    print('rail lines', [(r['kind'], r['length']) for r in out])
    return out


class Occupancy:
    def __init__(self, N: int):
        self.N = N
        self.mask = np.zeros((N, N), dtype=bool)

    def _bounds(self, cx, cz, w, d, yaw):
        c, s = abs(math.cos(yaw)), abs(math.sin(yaw))
        hx = c * w / 2 + s * d / 2
        hz = s * w / 2 + c * d / 2
        x0 = max(0, int(math.floor((cx - hx + WORLD_HALF) / GRID)))
        x1 = min(self.N - 1, int(math.ceil((cx + hx + WORLD_HALF) / GRID)))
        y0 = max(0, int(math.floor((cz - hz + WORLD_HALF) / GRID)))
        y1 = min(self.N - 1, int(math.ceil((cz + hz + WORLD_HALF) / GRID)))
        return x0, x1, y0, y1

    def free(self, cx, cz, w, d, yaw):
        x0, x1, y0, y1 = self._bounds(cx, cz, w, d, yaw)
        if x0 > x1 or y0 > y1:
            return False
        return not bool(self.mask[y0:y1 + 1, x0:x1 + 1].any())

    def mark(self, cx, cz, w, d, yaw):
        x0, x1, y0, y1 = self._bounds(cx, cz, w, d, yaw)
        if x0 <= x1 and y0 <= y1:
            self.mask[y0:y1 + 1, x0:x1 + 1] = True


def draw_mask(ops):
    img = Image.new('L', (CELLS, CELLS), 0)
    dr = ImageDraw.Draw(img)
    for op in ops:
        kind = op[0]
        if kind == 'poly':
            _, pts, fill = op
            dr.polygon([w2p(x, z) for x, z in pts], fill=fill)
        elif kind == 'line':
            _, pts, width, fill = op
            xy = [w2p(x, z) for x, z in pts]
            dr.line(xy, fill=fill, width=max(1, int(round(width))), joint='curve')
        elif kind == 'ellipse':
            _, cx, cz, rx, rz, fill = op
            x0, z0 = w2p(cx - rx, cz - rz)
            x1, z1 = w2p(cx + rx, cz + rz)
            dr.ellipse((x0, z0, x1, z1), fill=fill)
    return np.asarray(img, dtype=bool)


def road_shoulder(road):
    kind = road.get('kind')
    if road.get('isBridge'):
        return 0.7
    if road.get('isTunnel'):
        return 0.8
    if kind == 'highway':
        return 1.3
    if kind == 'mountain':
        return 1.2
    if kind == 'rural':
        return 1.4
    return 1.6


def build_occupancy(roads, rivers, lakes, rails, landuse, farms):
    N = CELLS
    occ = Occupancy(N)
    ops = []
    for road in roads:
        clear_radius = road['width'] * 0.5 + road_shoulder(road) + 1.5
        width_cells = (clear_radius * 2) / GRID
        nodes = road['nodes']
        pts = [(n['x'], n['z']) for n in nodes]
        count = len(pts) if road.get('closed') else len(pts) - 1
        for i in range(count):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            ops.append(('line', [a, b], width_cells, 255))
        # End caps: a building may not sit inside the clearance circle at a
        # road endpoint either (PIL strokes do not extend past the last node).
        for p in pts:
            ops.append(('ellipse', p[0], p[1], clear_radius, clear_radius, 255))
    for r in rivers:
        ops.append(('line', r['pts'], (r['width'] + 7.0) / GRID, 255))
    for l in lakes:
        ops.append(('ellipse', l['x'], l['z'], l['rx'] + 3, l['rz'] + 3, 255))
    for rail in rails:
        ops.append(('line', rail['pts'], 3.0, 255))
    # land-use masks for packing/filler
    # blocked: parks / farmland / water bodies keep their green / fields
    for row in landuse:
        if row['kind'] in ('park', 'forest', 'grass', 'farmland', 'orchard', 'garden',
                           'recreation_ground', 'pitch', 'water'):
            ops.append(('poly', row['pts'], 255))
    mask = draw_mask(ops)
    occ.mask |= mask
    # landmark reservations
    reserves = [
        (131.5, -46.4, 15),     # pagoda
        (86.0, -42.0, 17),      # pavilion
        (-136.0, -101.0, 21),   # station
        (700.0, 760.0, 55),     # palace
        (920.0, 250.0, 70),     # market
        (-830.0, -560.0, 66),   # village
        (-830.0, 660.0, 120),   # danxia
        (-20.0, 610.0, 38),     # stadium
        (-159.0, -948.0, 36),   # mountain lake
        (-360.0, 860.0, 62),    # xianyuan lake
    ]
    for cx, cz, r in reserves:
        ops2 = [('ellipse', cx, cz, r, r, 255)]
        occ.mask |= draw_mask(ops2)
    # Rectangular reserves for the large authored landmark complexes.
    # railway barn sits beside the freight yard, clear of the tunnel mouth
    occ.mask |= draw_mask([('ellipse', -290, -200, 10, 10, 255)])
    rect_reserves = [
        (850, 110, 992, 398),     # market blocks
        (648, 726, 752, 796),     # movie palace
        (620, 700, 748, 740),     # palace forecourt / avenue approach
        (-880, -620, -860, -580), # village barn
        (740, 780, 764, 804),     # palace barn
        (-146, -168, -104, -142), # station building
    ]
    for x0, z0, x1, z1 in rect_reserves:
        ix0 = max(0, int(math.floor(w2p(x0, z0)[0])))
        iy0 = max(0, int(math.floor(w2p(x0, z0)[1])))
        ix1 = min(N - 1, int(math.ceil(w2p(x1, z1)[0])))
        iy1 = min(N - 1, int(math.ceil(w2p(x1, z1)[1])))
        occ.mask[iy0:iy1 + 1, ix0:ix1 + 1] = True
    # keep farmland free of new buildings as well
    return occ, mask


def slope_ok(cx, cz, w, d, yaw, max_h=42.0, max_dh=7.0):
    c, s = math.cos(yaw), math.sin(yaw)
    pts = []
    for lx, lz in ((0, 0), (w / 2, d / 2), (-w / 2, d / 2), (w / 2, -d / 2), (-w / 2, -d / 2)):
        wx = cx + lx * c + lz * s
        wz = cz - lx * s + lz * c
        if abs(wx) > WORLD_HALF - 8 or abs(wz) > WORLD_HALF - 8:
            return False
        pts.append(base_height(wx, wz))
    if max(pts) > max_h or max(pts) - min(pts) > max_dh:
        return False
    return True


def build_road_segments(roads):
    segs = []
    for road in roads:
        nodes = road['nodes']
        pts = [(n['x'], n['z']) for n in nodes]
        count = len(pts) if road.get('closed') else len(pts) - 1
        half = road['width'] * 0.5 + road_shoulder(road) + 2.0
        for i in range(count):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            dx, dz = b[0] - a[0], b[1] - a[1]
            L = math.hypot(dx, dz)
            if L < 1e-6:
                continue
            ang = math.atan2(-dz, dx)
            segs.append((a[0], a[1], b[0], b[1], half, ang, dx / L, dz / L, L))
    return segs


def nearest_road(segs, x, z):
    best = None
    bestd = 1e18
    for (ax, az, bx, bz, half, ang, ux, uz, L) in segs:
        t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (L * L)
        t = max(0.0, min(1.0, t))
        px, pz = ax + (bx - ax) * t, az + (bz - az) * t
        d = math.hypot(x - px, z - pz)
        if d < bestd:
            bestd = d
            # building long axis along road; make the facade face the street
            ang2 = math.atan2(-uz, ux)
            if ang2 > math.pi / 2:
                ang2 -= math.pi
            if ang2 < -math.pi / 2:
                ang2 += math.pi
            best = (bestd, ang2, half, px, pz)
    if best is None:
        return (1e9, 0.0, 0.0, x, z)
    return best


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0))) if edge1 != edge0 else 0.0
    return t * t * (3 - 2 * t)


def point_in_water_basin(x, z, margin=0.0):
    for river in RIVERS:
        pts = river['pts']
        best = 1e18
        for a, b in zip(pts, pts[1:]):
            dx, dz = b[0] - a[0], b[1] - a[1]
            l2 = dx * dx + dz * dz
            if l2 < 1e-9:
                continue
            t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / l2))
            best = min(best, math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t)))
        boost = 14.0 * (1 - smoothstep(60, 220, math.hypot(x, z)))
        if best < river['width'] * 0.5 + boost + 16.0 + margin:
            return True
    for lake in LAKES:
        e = math.sqrt(((x - lake['x']) / (lake['rx'] + margin)) ** 2 +
                      ((z - lake['z']) / (lake['rz'] + margin)) ** 2)
        if e < 1.14:
            return True
    return False


def building_water_ok(x, z, w, d, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    for lx in (-w * 0.5, 0.0, w * 0.5):
        for lz in (-d * 0.5, 0.0, d * 0.5):
            wx = x + lx * c + lz * s
            wz = z - lx * s + lz * c
            if point_in_water_basin(wx, wz, 2.0):
                return False
    return True


def try_place(occ, segs, cx, cz, w, d, yaw_opts, *, offsets=(0, 2, 4, 7, 10, 14, 20, 28),
              margin=0.0, max_h=42.0, max_dh=7.0, allow_slope=True):
    tried = set()
    for ox, oz in [(0, 0)] + [(ox, oz) for r in offsets for ox, oz in
                              ((r, 0), (-r, 0), (0, r), (0, -r), (r, r), (-r, r), (r, -r), (-r, -r))]:
        for _ in range(1):
            for yaw in yaw_opts:
                key = (round(cx + ox, 2), round(cz + oz, 2), round(yaw, 3))
                if key in tried:
                    continue
                tried.add(key)
                x, z = cx + ox, cz + oz
                ww, dd = w, d
                if not occ.free(x, z, ww, dd, yaw):
                    continue
                if not building_water_ok(x, z, ww, dd, yaw):
                    continue
                if allow_slope and not slope_ok(x, z, ww, dd, yaw, max_h, max_dh):
                    continue
                occ.mark(x, z, ww, dd, yaw)
                return x, z, yaw
    return None


def local_to_world(cx, cz, yaw, lx, lz):
    c, s = math.cos(yaw), math.sin(yaw)
    return cx + lx * c + lz * s, cz - lx * s + lz * c


BUILDING_COLORS = {
    'tower': [0xb9c5cc, 0x9fb2bc, 0xd3d9d8, 0xc2c0b4, 0xa9b8bb, 0xe0d9c9],
    'apartment': [0xd9cfbd, 0xe7dfd0, 0xc9c1b2, 0xc0c8c6, 0xe3d4b8, 0xb7a999],
    'shop': [0xf0eadf, 0xe8dfce, 0xe3d6c1, 0xefe8da, 0xd9c9b2],
    'mall': [0xd8d2c4, 0xcfd6d4, 0xe6dfd0, 0xbfcace],
    'hotel': [0xc8cdd0, 0xbac4c9, 0xd8d2c6],
    'hospital': [0xe9e5da, 0xdfe3e0, 0xf0ece2],
    'school': [0xe3d7c2, 0xd8cbb6, 0xefe6d4, 0xd2c8b7],
    'university': [0xd9d1c1, 0xe6ddcb, 0xc9c6ba],
    'industrial': [0xb8b9b1, 0xa9b0ad, 0xc7c3b7, 0x9fa8a6],
}


def pick_color(rng, kind):
    return rng.choice(BUILDING_COLORS.get(kind, [0xd0cabc]))


def build_city(roads, rivers, lakes, landuse, farms, rng_seed=20261223):
    rng = random.Random(rng_seed)
    pois = collect_pois()
    segs = build_road_segments(roads)
    occ, base_mask = build_occupancy(roads, rivers, lakes, RAILS, landuse, farms)
    buildings = []
    campuses = []
    labels = {k: 0 for k in ('school', 'hospital', 'mall', 'office', 'hotel')}
    label_sets = {
        'school': [n for n in SCHOOL_NAMES if '大学' not in n and '学院' not in n],
        'hospital': HOSPITAL_NAMES,
        'mall': MALL_NAMES,
        'office': OFFICE_NAMES,
        'hotel': HOTEL_NAMES,
    }
    used_labels = set()

    def next_label(kind):
        pool = label_sets[kind]
        while labels[kind] < len(pool):
            name = pool[labels[kind]]
            labels[kind] += 1
            if name not in used_labels:
                used_labels.add(name)
                return name
        return None

    def claim_label(name):
        if name and name not in used_labels:
            used_labels.add(name)
            return name
        return None

    def add_building(x, z, w, d, h, yaw, kind, *, name=None, color=None):
        base = max(0.2, base_height(x, z))
        spec = {
            'x': round(x, 2), 'z': round(z, 2), 'w': round(w, 1), 'd': round(d, 1),
            'h': round(h, 1), 'yaw': round(yaw, 4), 'kind': kind,
            'color': color if color is not None else pick_color(rng, kind),
        }
        if name:
            spec['name'] = name
        spec['id'] = f'b{len(buildings):04d}'
        buildings.append(spec)
        return spec

    # 0. landmark malls / towers first so the skyline is guaranteed
    def place_landmark(x, z, w, d, h, kind, name, *, scales=(1.0, 0.82, 0.68, 0.55),
                       offsets=(0, 4, 8, 12, 18, 26, 36, 48, 64, 84, 105)):
        near = nearest_road(segs, x, z)
        for scale in scales:
            placed = try_place(occ, segs, x, z, w * scale, d * scale,
                               [near[1], 0.0, math.pi / 2], offsets=offsets,
                               max_h=48, max_dh=9)
            if placed:
                px, pz, pyaw = placed
                add_building(px, pz, w * scale, d * scale, h, pyaw, kind,
                             name=claim_label(name))
                return px, pz
        return None

    fixed_landmarks = [
        (8.0, -52.0, 36.0, 26.0, 27.0, 'mall', '星澜汇'),
        (195.0, 53.0, 40.0, 28.0, 24.0, 'mall', '云帆广场'),
        (37.0, 338.0, 30.0, 22.0, 21.0, 'mall', '栖霞生活广场'),
        (-34.0, 123.0, 30.0, 24.0, 58.0, 'tower', '星汇中心'),
        (-128.0, 154.0, 28.0, 22.0, 52.0, 'tower', '霁川中心'),
        (0.0, 150.0, 30.0, 22.0, 20.0, 'mall', '青川商城'),
    ]
    mall_positions = []
    for (x, z, w, d, h, kind, name) in fixed_landmarks:
        p = place_landmark(x, z, w, d, h, kind, name)
        if p:
            mall_positions.append(p)
    print('malls/landmark towers', len(mall_positions), 'of', len(fixed_landmarks))

    # 1. campuses ------------------------------------------------------------
    def place_campus(cx, cz, kind, w, d, real_section):
        near = nearest_road(segs, cx, cz)
        yaw0 = near[1]
        # Keep campus blocks on the city grid: arbitrary rotations make the
        # conservative AABB collision shapes of adjacent blocks overlap.
        quant = round(yaw0 / (math.pi / 2)) * (math.pi / 2)
        yaws = [quant, 0.0, math.pi / 2]
        placed = try_place(occ, segs, cx, cz, w, d, yaws,
                           offsets=(0, 4, 8, 12, 16, 22, 30, 42, 55), margin=0.3,
                           max_h=48, max_dh=9)
        if not placed:
            return None
        x, z, yaw = placed
        if kind == 'university':
            # higher-education names come from a dedicated list
            opt = [n for n in ('青川师范大学', '青川职业技术学院', '霁川学院')
                   if n not in used_labels]
            label = opt[0] if opt else None
            if label:
                used_labels.add(label)
        elif kind == 'hospital':
            label = next_label('hospital')
        else:
            label = next_label('school')
        camp = {'x': round(x, 2), 'z': round(z, 2), 'w': round(w, 1), 'd': round(d, 1),
                'yaw': round(yaw, 4), 'kind': kind, 'name': label or '', 'id': f'c{len(campuses):02d}'}
        campuses.append(camp)
        # internal blocks
        if kind == 'school':
            blocks = [
                (-0.27, -0.20, 0.34, 0.26, 15.0, 'school'),
                (-0.27, 0.18, 0.34, 0.26, 13.0, 'school'),
                (0.18, -0.35, 0.42, 0.16, 11.0, 'school'),
            ]
            field = True
        elif kind == 'university':
            blocks = [
                (-0.28, -0.22, 0.36, 0.28, 24.0, 'university'),
                (-0.28, 0.18, 0.36, 0.28, 21.0, 'university'),
                (0.17, -0.37, 0.44, 0.16, 19.0, 'university'),
                (0.29, -0.16, 0.22, 0.22, 26.0, 'university'),
                (0.12, 0.37, 0.42, 0.14, 15.0, 'university'),
            ]
            field = True
        else:
            blocks = [
                (-0.16, -0.05, 0.5, 0.52, 32.0, 'hospital'),
                (0.25, 0.06, 0.26, 0.4, 21.0, 'hospital'),
                (0.05, 0.36, 0.5, 0.15, 14.0, 'hospital'),
            ]
            field = False
        camp['field'] = field
        for (lx, lz, bw, bd, bh, bkind) in blocks:
            wx, wz = local_to_world(x, z, yaw, lx * w, lz * d)
            add_building(wx, wz, bw * w, bd * d, bh + rng.uniform(-2, 3), yaw, bkind)
        return camp

    edu_sorted = sorted(pois['edu'], key=lambda r: (0 if r['kind'] == 'university' else 1, r['x'], r['z']))
    placed_edu = 0
    placed_uni = 0
    for rec in edu_sorted:
        if rec['kind'] == 'university':
            if placed_uni >= 3:
                continue
            size = (58.0, 40.0)
            c = place_campus(rec['x'], rec['z'], 'university', *size, rec)
            if c:
                placed_uni += 1
                placed_edu += 1
        else:
            if placed_edu >= 20:
                continue
            c = place_campus(rec['x'], rec['z'], 'school', 34.0, 25.0, rec)
            if c:
                placed_edu += 1
    hosp_sorted = sorted(pois['hospital'], key=lambda r: (r['x'] ** 2 + r['z'] ** 2))
    placed_h = 0
    for rec in hosp_sorted:
        if placed_h >= 4:
            break
        c = place_campus(rec['x'], rec['z'], 'hospital', 35.0, 26.0, rec)
        if c:
            placed_h += 1
    print('campuses', len(campuses), 'uni', sum(1 for c in campuses if c['kind'] == 'university'),
          'school', sum(1 for c in campuses if c['kind'] == 'school'),
          'hospital', sum(1 for c in campuses if c['kind'] == 'hospital'))

    # 1b. old-town shop houses (placed before generic apartment infill)
    placed_shop = 0
    for _ in range(32000):
        if placed_shop >= 86:
            break
        x = rng.uniform(20, 172)
        z = rng.uniform(-115, 55)
        near = nearest_road(segs, x, z)
        if near[0] > 32:
            continue
        w, d = rng.uniform(7.0, 11.0), rng.uniform(5.2, 7.6)
        placed = try_place(occ, segs, x, z, w, d, [near[1], 0.0], offsets=(0, 2, 4, 7, 10),
                           max_h=26, max_dh=5)
        if not placed:
            continue
        px, pz, pyaw = placed
        add_building(px, pz, w, d, rng.uniform(6.0, 9.5), pyaw, 'shop')
        placed_shop += 1
    print('old-town shops', placed_shop)

    # 2. office towers from commercial POI centres
    def distance_to_center(x, z):
        # two-centre city: old town / river south commercial district
        return min(math.hypot(x - 20, z + 30), math.hypot(x - 120, z - 100))

    office_candidates = []
    for rec in pois['commercial']:
        if rec['name'] in ('银泰城', '永盛购物广场', '恒大百货', '第一百货', '万达广场西区',
                           '万达广场东区', '保集广场', '金城国际酒店'):
            continue
        office_candidates.append(rec)
    # assign malls by proximity to fixed malls so duplicates vanish
    office_candidates = [r for r in office_candidates if all(
        math.hypot(r['x'] - mx, r['z'] - mz) > 15 for mx, mz in mall_positions)]
    office_candidates.sort(key=lambda r: (-r['x'], r['z']))
    rng.shuffle(office_candidates)
    office_candidates.sort(key=lambda r: distance_to_center(r['x'], r['z']))
    placed_office = 0
    for rec in office_candidates:
        if placed_office >= 34:
            break
        near = nearest_road(segs, rec['x'], rec['z'])
        w = rng.uniform(12.0, 20.0)
        d = rng.uniform(9.5, 14.0)
        h = rng.choice([26, 32, 38, 46, 56, 68])
        placed = try_place(occ, segs, rec['x'], rec['z'], w, d, [near[1], 0.0],
                           offsets=(0, 4, 8, 12, 18, 26, 36, 50, 68), max_h=46, max_dh=8)
        if not placed:
            continue
        px, pz, pyaw = placed
        name = next_label('office') if placed_office < len(OFFICE_NAMES) else None
        add_building(px, pz, w, d, h, pyaw, 'tower', name=name)
        placed_office += 1
    print('office towers', placed_office)

    # hotels
    placed_hotel = 0
    for rec in sorted(pois['hotel'], key=lambda r: distance_to_center(r['x'], r['z'])):
        if placed_hotel >= 6:
            break
        near = nearest_road(segs, rec['x'], rec['z'])
        placed = try_place(occ, segs, rec['x'], rec['z'], 14.0, 11.0, [near[1], 0.0],
                           offsets=(0, 4, 8, 12, 18, 26, 36, 50, 68), max_h=44, max_dh=8)
        if not placed:
            continue
        px, pz, pyaw = placed
        name = next_label('hotel')
        add_building(px, pz, 14.0, 11.0, rng.choice([28, 34, 40, 48]), pyaw, 'hotel',
                     name=name)
        placed_hotel += 1
    print('hotels', placed_hotel)

    # 3. apartments from real building centres ------------------------------
    apartments = sorted(pois['apartment'], key=lambda r: distance_to_center(r['x'], r['z']))
    placed_apt = 0
    for rec in apartments:
        if placed_apt >= 300:
            break
        near = nearest_road(segs, rec['x'], rec['z'])
        w = rng.uniform(11.0, 17.0)
        d = rng.uniform(8.0, 12.5)
        far = distance_to_center(rec['x'], rec['z'])
        h = rng.choice([12, 16, 20, 24, 28, 34, 42]) if far < 60 else rng.choice([10, 12, 15, 18, 24, 30])
        placed = try_place(occ, segs, rec['x'], rec['z'], w, d, [near[1], 0.0],
                           offsets=(0, 3, 6, 10, 15, 22, 30), max_h=40, max_dh=7)
        if not placed:
            continue
        px, pz, pyaw = placed
        add_building(px, pz, w, d, h, pyaw, 'apartment')
        placed_apt += 1
    print('apartments from building centres', placed_apt)

    # 3b. filler in residential zones, old-town shops, industrial sheds
    # Build zone masks (using landuse type)
    zone_img = Image.new('RGB', (CELLS, CELLS), (0, 0, 0))
    zd = ImageDraw.Draw(zone_img)
    type_colors = {
        'residential': (255, 0, 0), 'commercial': (0, 255, 0), 'retail': (0, 220, 80),
        'industrial': (0, 0, 255), 'farmland': (255, 255, 0),
    }
    for row in landuse:
        col = type_colors.get(row['kind'])
        if col:
            zd.polygon([w2p(x, z) for x, z in row['pts']], fill=col)
    zone = np.asarray(zone_img)

    def sample_zone_near_road(mask_pred, target, max_attempts, kind):
        placed = 0
        attempts = 0
        while placed < target and attempts < max_attempts:
            attempts += 1
            x = rng.uniform(-WORLD_HALF + 30, WORLD_HALF - 30)
            z = rng.uniform(-WORLD_HALF + 30, WORLD_HALF - 30)
            ix = min(CELLS - 1, max(0, int(w2p(x, z)[0])))
            iz = min(CELLS - 1, max(0, int(w2p(x, z)[1])))
            if not mask_pred(zone[iz, ix]):
                continue
            near = nearest_road(segs, x, z)
            if near[0] > 24:
                continue
            if kind == 'industrial':
                w, d, h, bk = rng.uniform(16, 28), rng.uniform(10, 18), rng.uniform(5, 9.5), 'industrial'
            else:
                w, d = rng.uniform(11, 17), rng.uniform(8, 12)
                h = rng.choice([10, 12, 15, 18, 22, 28, 34])
                bk = 'apartment'
            placed_pt = try_place(occ, segs, x, z, w, d, [near[1], 0.0],
                                  offsets=(0, 3, 6, 9), max_h=40, max_dh=7)
            if not placed_pt:
                continue
            px, pz, pyaw = placed_pt
            add_building(px, pz, w, d, h, pyaw, bk)
            placed += 1
        return placed

    filler_res = sample_zone_near_road(lambda c: c[0] > 180 and c[1] < 80 and c[2] < 80,
                                       155, 24000, 'apartment')
    filler_ind = sample_zone_near_road(lambda c: c[0] < 80 and c[1] < 80 and c[2] > 180,
                                       55, 16000, 'industrial')
    print('filler residential', filler_res, 'industrial', filler_ind)

    # final safety pass: road clearance and conservative AABB overlaps --------
    def rect_seg_distance(b, ax, az, bx, bz):
        cs, sn = abs(math.cos(b['yaw'])), abs(math.sin(b['yaw']))
        hx = cs * b['w'] / 2 + sn * b['d'] / 2
        hz = sn * b['w'] / 2 + cs * b['d'] / 2

        def point_rect(px, pz):
            return math.hypot(max(0.0, abs(px - b['x']) - hx), max(0.0, abs(pz - b['z']) - hz))

        def point_seg(px, pz):
            dx, dz = bx - ax, bz - az
            l2 = dx * dx + dz * dz
            if l2 < 1e-9:
                return math.hypot(px - ax, pz - az)
            t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / l2))
            return math.hypot(px - (ax + dx * t), pz - (az + dz * t))

        best = min(point_rect(ax, az), point_rect(bx, bz))
        for cx, cz in ((b['x'] - hx, b['z'] - hz), (b['x'] + hx, b['z'] - hz),
                       (b['x'] - hx, b['z'] + hz), (b['x'] + hx, b['z'] + hz)):
            best = min(best, point_seg(cx, cz))
        # A segment crossing the rectangle has distance zero.
        for t in (0.0, 0.25, 0.5, 0.75, 1.0):
            px, pz = ax + (bx - ax) * t, az + (bz - az) * t
            if abs(px - b['x']) <= hx and abs(pz - b['z']) <= hz:
                return 0.0
        return best

    road_checks = []
    for road in roads:
        clearance = road['width'] / 2 + road_shoulder(road) + 0.25
        closed = bool(road.get('closed'))
        pts = road_game_points(road)
        count = len(pts) if closed else len(pts) - 1
        for i in range(count):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            road_checks.append((a[0], a[1], b[0], b[1], clearance))

    def building_hits_road(b):
        for ax, az, bx, bz, clearance in road_checks:
            if rect_seg_distance(b, ax, az, bx, bz) < clearance:
                return True
        return False

    filtered = []
    dropped_road = []
    for b in sorted(buildings, key=lambda item: (0 if item.get('name') else 1)):
        if building_hits_road(b):
            dropped_road.append(b)
            continue
        drop = False
        # conservative AABB overlap with already accepted buildings
        cs, sn = abs(math.cos(b['yaw'])), abs(math.sin(b['yaw']))
        hx = cs * b['w'] / 2 + sn * b['d'] / 2
        hz = sn * b['w'] / 2 + cs * b['d'] / 2
        for k in filtered:
            ks, kn = abs(math.cos(k['yaw'])), abs(math.sin(k['yaw']))
            khx = ks * k['w'] / 2 + kn * k['d'] / 2
            khz = kn * k['w'] / 2 + ks * k['d'] / 2
            if abs(b['x'] - k['x']) < hx + khx and abs(b['z'] - k['z']) < hz + khz:
                drop = True
                break
        if not drop:
            filtered.append(b)
    buildings = filtered
    print('post-filter dropped road-clearance', len(dropped_road), 'overlap', len(buildings) - len(filtered))
    if dropped_road:
        print('  dropped sample', [(b['kind'], round(b['x']), round(b['z']), b.get('name')) for b in dropped_road[:8]])
    # stats / sanity
    from collections import Counter
    print('buildings', len(buildings), Counter(b['kind'] for b in buildings))
    labels_used = {k: v for k, v in labels.items()}
    print('labels', labels_used)
    return buildings, campuses, pois


def save_preview(path, roads, rivers, lakes, rails, landuse, farms, buildings, campuses, power):
    W = 1400
    img = Image.new('RGB', (W, W), (247, 244, 235))
    dr = ImageDraw.Draw(img)

    def px(x, z):
        return ((x + WORLD_HALF) / (2 * WORLD_HALF) * W, (z + WORLD_HALF) / (2 * WORLD_HALF) * W)

    # land use
    colors = {'farmland': (222, 233, 190), 'residential': (238, 231, 218),
              'commercial': (242, 221, 210), 'retail': (246, 226, 200),
              'industrial': (224, 217, 230), 'park': (207, 227, 204),
              'forest': (200, 222, 196), 'grass': (214, 233, 205),
              'school': (245, 231, 190), 'university': (245, 231, 190),
              'hospital': (246, 222, 213), 'pitch': (225, 238, 205)}
    for row in landuse:
        c = colors.get(row['kind'])
        if c:
            dr.polygon([px(x, z) for x, z in row['pts']], fill=c)
    # water
    for r in rivers:
        dr.line([px(x, z) for x, z in r['pts']], fill=(120, 185, 225), width=max(2, int(r['width'] * W / (2 * WORLD_HALF))))
    for l in lakes:
        x0, z0 = px(l['x'] - l['rx'], l['z'] - l['rz'])
        x1, z1 = px(l['x'] + l['rx'], l['z'] + l['rz'])
        dr.ellipse((x0, z0, x1, z1), fill=(170, 214, 242))
    # rail
    for rail in rails:
        dr.line([px(x, z) for x, z in rail['pts']], fill=(105, 105, 105), width=1)
    # buildings
    for b in buildings:
        c = (b['x'], b['z'])
        w, d, yaw = b['w'], b['d'], b['yaw']
        cs, sn = math.cos(yaw), math.sin(yaw)
        corners = [(c[0] + lx * cs + lz * sn, c[1] - lx * sn + lz * cs)
                   for lx, lz in ((w / 2, d / 2), (-w / 2, d / 2), (-w / 2, -d / 2), (w / 2, -d / 2))]
        fill = {
            'apartment': (196, 181, 160), 'tower': (113, 140, 154), 'shop': (158, 128, 96),
            'mall': (205, 122, 96), 'hotel': (140, 130, 150), 'hospital': (220, 130, 130),
            'school': (210, 166, 82), 'university': (210, 166, 82),
            'industrial': (128, 124, 150),
        }.get(b['kind'], (170, 170, 170))
        dr.polygon([px(x, z) for x, z in corners], fill=fill, outline=(75, 75, 75))
    # campuses outline
    for c in campuses:
        yaw = c['yaw']
        cs, sn = math.cos(yaw), math.sin(yaw)
        w, d = c['w'], c['d']
        corners = [(c['x'] + lx * cs + lz * sn, c['z'] - lx * sn + lz * cs)
                   for lx, lz in ((w / 2, d / 2), (-w / 2, d / 2), (-w / 2, -d / 2), (w / 2, -d / 2))]
        dr.line([px(x, z) for x, z in corners + corners[:1]], fill=(190, 120, 40), width=2)
    # roads
    for r in roads:
        pts = [px(n['x'], n['z']) for n in r['nodes']]
        if r.get('closed'):
            pts.append(pts[0])
        kind = r.get('kind')
        col = (255, 255, 255) if kind in ('highway', 'street', 'bridge', 'tunnel') else (180, 150, 105)
        width_px = max(1, int(r['width'] * W / (2 * WORLD_HALF) * 0.9))
        dr.line(pts, fill=col, width=width_px)
        dr.line(pts, fill=(90, 90, 90), width=max(1, width_px // 5))
    for p in power:
        for x, z in p['towers']:
            q = px(x, z)
            dr.ellipse((q[0] - 4, q[1] - 4, q[0] + 4, q[1] + 4), outline=(150, 60, 180), width=2)
    # labels of the tallest / named buildings
    for b in buildings:
        if b.get('name'):
            q = px(b['x'], b['z'])
            dr.text((q[0] + 3, q[1] - 6), b['name'], fill=(20, 20, 20))
    # scale + north
    dr.rectangle((12, 12, 100, 48), fill=(255, 255, 255), outline=(150, 150, 150))
    dr.text((20, 18), '2200 m x 2200 m', fill=(30, 30, 30))
    dr.text((20, 32), 'north = up', fill=(30, 30, 30))
    img.save(path)
    print('preview saved', path)


# --- power lines -----------------------------------------------------------
def build_power_lines():
    corridors = [
        [(-640, -520), (-430, -645), (-205, -706), (35, -760), (285, -775)],
        [(-805, -205), (-715, 15), (-655, 240), (-575, 430), (-500, 600)],
        [(540, 160), (640, 320), (760, 470), (840, 650)],
        [(-205, 930), (-25, 960), (175, 940), (355, 980)],
    ]
    out = []
    for ci, pts in enumerate(corridors):
        # densify to 1.1 towers per ~160m and keep towers on reasonably open ground
        line = []
        for a, b in zip(pts, pts[1:]):
            segments = max(1, round(dist(a, b) / 160.0))
            for k in range(segments):
                t = k / segments
                line.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        line.append(pts[-1])
        out.append({'id': f'power_{ci}', 'towers': [(round(x, 1), round(z, 1)) for x, z in line],
                    'height': 24 + ci * 2})
    return out


# --- Custom authored roads (gameplay / landmark routes) --------------------
def raw_named_chains(names):
    ways = []
    for source in (load('roads_major'), load('roads_minor')):
        for e in source:
            t = e.get('tags', {})
            if t.get('name') not in names or not t.get('highway') or t.get('tunnel'):
                continue
            pts = clip_polyline([game(p['lon'], p['lat']) for p in e.get('geometry', [])])
            if len(pts) < 2:
                continue
            ways.append({
                'tier': road_tier(t['highway']), 'name': t['name'], 'pts': pts,
                'bridge': bool(t.get('bridge')) and t.get('bridge') != 'no',
                'layer': int(t.get('layer', 0)) if str(t.get('layer', 0)).lstrip('-').isdigit() else 0,
                'length': polyline_length(pts),
            })
    return merge_named_road_chains(ways)


def pick_chain(chains, name, a, b):
    cands = [c for c in chains if c['name'] == name]
    best, best_score = None, 1e18
    for c in cands:
        p0, p1 = c['pts'][0], c['pts'][-1]
        s1 = dist(p0, a) + dist(p1, b)
        s2 = dist(p1, a) + dist(p0, b)
        if s1 < best_score:
            best, best_score = (c, False), s1
        if s2 < best_score:
            best, best_score = (c, True), s2
    c, reverse = best
    pts = list(reversed(c['pts'])) if reverse else list(c['pts'])
    return pts


def stitch(parts, eps=3.6, max_gap=80):
    pts: list[tuple[float, float]] = []
    for part in parts:
        if not part:
            continue
        piece = list(part)
        if pts:
            if dist(pts[-1], piece[0]) > max_gap:
                # don't silently bridge a big hole; still connect with a straight link
                pass
            if dist(pts[-1], piece[0]) < 0.5:
                piece = piece[1:]
        pts.extend(piece)
    pts = rdp_protected(pts, [0, len(pts) - 1], eps)
    return pts


def chaikin_points(points, closed=False, iterations=2):
    """Mirror of src/data/roadSmooth.ts so building clearance is checked
    against the road centrelines the game actually renders."""
    pts = [(p[0], p[1]) for p in points]
    if len(pts) < 3:
        return pts
    for _ in range(iterations):
        nxt = []
        if closed:
            for i in range(len(pts)):
                a = pts[i]
                b = pts[(i + 1) % len(pts)]
                nxt.append((a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25))
                nxt.append((a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75))
        else:
            nxt.append(pts[0])
            for i in range(len(pts) - 1):
                a = pts[i]
                b = pts[i + 1]
                nxt.append((a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25))
                nxt.append((a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75))
            nxt.append(pts[-1])
        pts = nxt
    return pts


def road_tight_turns(points, closed, clearance):
    n = len(points)
    total = n if closed else max(0, n - 2)
    count = 0
    for i in range(total):
        a = points[(i - 1) % n] if closed else points[i]
        b = points[i] if closed else points[i + 1]
        c = points[(i + 1) % n] if closed else points[i + 2]
        l1 = math.hypot(b[0] - a[0], b[1] - a[1])
        l2 = math.hypot(c[0] - b[0], c[1] - b[1])
        if l1 < 0.2 or l2 < 0.2:
            continue
        dot = max(-1.0, min(1.0, ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2)))
        turn = math.acos(dot)
        if turn < 0.1:
            continue
        radius = (l1 + l2) / (2 * math.tan(min(math.pi - 0.001, turn) / 2))
        if radius < clearance:
            count += 1
    return count


def relax_road_points(points, closed, clearance, cap, max_passes=30):
    """Mirror of the mountain/rural curvature relaxation in roadSmooth.ts."""
    def relax_once(pts):
        n = len(pts)
        out = list(pts)
        for i in range(n):
            if not closed and (i == 0 or i == n - 1):
                continue
            prev = pts[(i - 1 + n) % n]
            nxt = pts[(i + 1) % n]
            out[i] = (
                pts[i][0] + ((prev[0] + nxt[0]) * 0.5 - pts[i][0]) * 0.5,
                pts[i][1] + ((prev[1] + nxt[1]) * 0.5 - pts[i][1]) * 0.5,
            )
        return out

    start = list(points)
    current = list(points)
    best = list(points)
    best_danger = road_tight_turns(points, closed, clearance)
    if best_danger == 0:
        return points
    stale = 0
    for _ in range(max_passes):
        current = relax_once(current)
        danger = road_tight_turns(current, closed, clearance)
        if danger < best_danger:
            best = list(current)
            best_danger = danger
            stale = 0
        else:
            stale += 1
        displacement = max(
            math.hypot(current[i][0] - start[i][0], current[i][1] - start[i][1])
            for i in range(len(current))
        )
        if displacement > cap:
            break
        if best_danger == 0 or stale > 7:
            break
    return best


def road_game_points(road):
    pts = [(n['x'], n['z']) for n in road['nodes']]
    closed = bool(road.get('closed'))
    if road.get('isTunnel') or len(pts) < 3:
        return pts
    pts = chaikin_points(pts, closed, 2)
    if road.get('kind') in ('mountain', 'rural'):
        clearance = road['width'] * 0.5 + 1.7
        cap = 10.0 if road.get('kind') == 'mountain' else 6.0
        pts = relax_road_points(pts, closed, clearance, cap)
    return pts


def smooth_ys(values, passes=3):
    out = list(values)
    for _ in range(passes):
        nxt = list(out)
        for i in range(1, len(out) - 1):
            nxt[i] = (out[i - 1] + 2 * out[i] + out[i + 1]) * 0.25
        out = nxt
    return out


def auto_y(points, closed=False):
    base = [max(0.2, base_height(x, z)) for x, z in points]
    br = []
    seg_count = len(points) if closed else len(points) - 1
    for i in range(seg_count):
        a = points[i]
        b = points[(i + 1) % len(points)]
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        br.append(point_near_water(mid, RIVERS, LAKES))
    extra = [0.0] * len(points)
    for i, is_bridge in enumerate(br):
        if not is_bridge:
            continue
        clearance = 1.5
        ramp = 13.0
        a = points[i]
        b = points[(i + 1) % len(points)]
        for j, p in enumerate(points):
            d = segment_distance(p, a, b)
            if d < ramp:
                extra[j] = max(extra[j], clearance * (1 - d / ramp))
    return [round(base[i] + extra[i], 2) for i in range(len(points))], br


def road_definition(rid, name, width, kind, points, *, surface='asphalt', closed=False,
                    is_bridge=False, ys=None, bridge_flags=None, extra=None,
                    tunnel_range=None, is_tunnel=False, y_profile=None):
    if ys is None:
        base = [max(0.2, base_height(x, z)) for x, z in points]
        if y_profile:
            ys = [round(base[i] + y_profile[i], 2) for i in range(len(points))]
        else:
            ys, br = auto_y(points, closed)
            if is_bridge:
                br = [True] * (len(points) if closed else len(points) - 1)
        if bridge_flags is None and not is_bridge and not is_tunnel:
            bridge_flags = br
    road = {
        'id': rid, 'name': name, 'width': width, 'surface': surface, 'kind': kind,
    }
    if closed:
        road['closed'] = True
    if is_bridge:
        road['isBridge'] = True
    elif is_tunnel:
        road['isTunnel'] = True
        if tunnel_range:
            road['tunnelRange'] = list(tunnel_range)
    elif bridge_flags and any(bridge_flags):
        if all(bridge_flags):
            road['isBridge'] = True
        else:
            road['bridgeFrom'] = [i for i, b in enumerate(bridge_flags) if b]
    road['nodes'] = [{'x': round(p[0], 2), 'y': round(ys[i], 2), 'z': round(p[1], 2)}
                     for i, p in enumerate(points)]
    return road


def build_custom_roads():
    roads = []
    # 1. ring boulevard loop through the old town / riverfront
    ring_pts = [
        (-250, -190), (-60, -212), (130, -205), (270, -160), (350, -60), (368, 80),
        (335, 200), (220, 258), (40, 262), (-150, 238), (-270, 150), (-300, 10),
    ]
    ring_ys, ring_br = auto_y(ring_pts, closed=True)
    roads.append(road_definition(
        'city_ring', '霁州环路', 14, 'street', ring_pts, closed=True,
        ys=ring_ys, bridge_flags=ring_br))

    # 2. red arch bridge over the river near the confluence
    rz = [95, 76, 52, 28, 2, -26, -50, -72]
    rprofile = [0, 0.5, 2.0, 4.5, 7.2, 4.8, 2.0, 0]
    rpts = [(-20, z) for z in rz]
    rys = [round(max(0.2, base_height(x, z)) + rprofile[i], 2)
           for i, (x, z) in enumerate(rpts)]
    roads.append(road_definition(
        'red_bridge', '赤龙飞渡', 12, 'bridge', rpts, surface='bridge',
        is_bridge=True, ys=rys))

    # 3. the real crossing bridge (geometry from the reference map) + approaches
    bridge_chains = raw_named_chains({'双龙大桥'})
    bchain = pick_chain(bridge_chains, '双龙大桥', (-76, 74), (-113, -42))
    bpts = [(-75.0, 112.0)] + bchain + [(-118.0, -70.0)]
    bpts = rdp_protected(bpts, [0, 1, len(bpts) - 2, len(bpts) - 1], 2.4)
    n = len(bpts)
    prof = []
    for i in range(n):
        t = i / (n - 1)
        prof.append(3.2 * math.sin(math.pi * t) ** 1.15)
    bys = [round(max(0.2, base_height(x, z)) + prof[i], 2) for i, (x, z) in enumerate(bpts)]
    roads.append(road_definition(
        'qingluan_bridge', '青鸾桥', 14, 'bridge', bpts, surface='bridge',
        is_bridge=True, ys=bys))

    # 4. straight station boulevard (race strip)
    drag_pts = [(-440, -130), (-300, -130), (-140, -130), (20, -130), (150, -130)]
    roads.append(road_definition(
        'railway_drag', '铁笛直线驿道', 16, 'street', drag_pts))

    # 5. northern mountain loop, stitched from real hillside road geometry
    names = {'芙峰街', '新朝线', '罗电线', '罗电线X001', '尖峰路', '智者街', '迎宾大道'}
    mchains = raw_named_chains(names)
    climb_parts = [
        pick_chain(mchains, '芙峰街', (13, -141), (21, -213)),
        pick_chain(mchains, '芙峰街', (21, -219), (15, -525)),
        pick_chain(mchains, '新朝线', (15, -525), (-21, -904)),
        pick_chain(mchains, '新朝线', (-21, -904), (-204, -950)),
    ]
    climb_pts = stitch(climb_parts, 3.6)
    # Trim the short south-facing spur at the foot of the road so the course
    # leaves the bridge and climbs directly north without a back-track.
    start_i = min(range(len(climb_pts)), key=lambda i: dist(climb_pts[i], (13, -141)))
    if start_i > 0:
        climb_pts = climb_pts[start_i:]
    climb_ys = smooth_ys([max(0.2, base_height(x, z)) for x, z in climb_pts], 3)
    # Meet the tunnel floor exactly at the south portal.
    climb_ys[-1] = round(max(0.2, base_height(-203.8, -952.0)) + 0.1, 2)
    climb_ys[-2] = max(climb_ys[-2], climb_ys[-1] - 0.35)
    roads.append(road_definition(
        'mountain_climb', '岚山盘道', 8.6, 'mountain', climb_pts, ys=climb_ys))

    descent_parts = [
        [(-203.0, -1015.0), (-239.0, -1011.0)],
        pick_chain(mchains, '罗电线', (-239, -1011), (-226, -662)),
        pick_chain(mchains, '罗电线X001', (-226, -662), (-236, -604)),
        pick_chain(mchains, '智者街', (-245, -593), (-236, -604)),
        pick_chain(mchains, '尖峰路', (-245, -593), (-10, -374)),
        pick_chain(mchains, '迎宾大道', (-9, -374), (4, -221)),
    ]
    descent_pts = stitch(descent_parts, 3.6)
    # Drop the tight portal loop and keep a clean descent from the tunnel mouth.
    join_i = min(range(len(descent_pts)), key=lambda i: dist(descent_pts[i], (-268, -963)))
    if join_i > 1:
        descent_pts = [descent_pts[0]] + descent_pts[join_i:]
    descent_ys = smooth_ys([max(0.2, base_height(x, z)) for x, z in descent_pts], 3)
    roads.append(road_definition(
        'beishan_serpentine', '岚山回环', 8.0, 'mountain', descent_pts, ys=descent_ys))

    # 6. scenic tunnel through the northern ridge
    tunnel_pts = [(-203.0, -1015.0), (-203.2, -995.0), (-203.4, -975.0), (-203.8, -952.0)]
    north_y = max(0.2, base_height(*tunnel_pts[0])) + 0.1
    south_y = max(0.2, base_height(*tunnel_pts[-1])) + 0.1
    tys = [round(north_y + (south_y - north_y) * i / (len(tunnel_pts) - 1), 2)
           for i in range(len(tunnel_pts))]
    road_tunnel = road_definition(
        'dragon_tunnel', '卧舟水洞', 13, 'tunnel', tunnel_pts, surface='tunnel',
        is_tunnel=True, ys=tys, tunnel_range=[-1015, -952])
    roads.append(road_tunnel)

    # 7. lakefront and stadium loop
    lake_pts = [
        (-128, 481), (-104, 500), (-91, 529), (-104, 558),
        (-128, 576), (-155, 562), (-166, 535), (-159, 497),
    ]
    roads.append(road_definition(
        'huhaitang_loop', '栖鹭湖环湖路', 10, 'street', lake_pts, closed=True))
    sport_pts = [(24, 474), (8, 504), (-2, 540), (-14, 570), (-20, 583)]
    roads.append(road_definition(
        'tiyu_road', '体育场路', 9.2, 'street', sport_pts))
    # real west-ring tunnel corridor (north-south), as a second drivable bore
    tunnel2 = [(-205, -112), (-205, -99), (-205, -70), (-205, -39), (-205, -24)]
    floor2 = round(max(0.2, base_height(-205, -70)), 2)
    y2 = [round(max(0.2, base_height(x, z)), 2) for x, z in tunnel2]
    y2[1] = y2[2] = y2[3] = floor2
    roads.append(road_definition(
        'ring_west_tunnel', '栖霞隧道', 15, 'tunnel', tunnel2, surface='tunnel',
        is_tunnel=True, ys=y2, tunnel_range=[-99, -39]))

    # 8. southern mountain reservoir + approach
    xian_pts = [(-125, 590), (-190, 660), (-270, 760), (-330, 820)]
    roads.append(road_definition(
        'xianyuan_approach', '云岫山道', 8.6, 'mountain', xian_pts))
    xian_loop = [
        (-360, 785), (-305, 800), (-276, 850), (-300, 905), (-355, 932),
        (-418, 910), (-448, 860), (-423, 803),
    ]
    roads.append(road_definition(
        'xianyuan_loop', '云岫湖环库路', 8.6, 'mountain', xian_loop, closed=True))

    # 9. fictional satellite sites (movie palace, market, village, red cliffs)
    palace_pts = [(330, 170), (470, 260), (575, 395), (635, 570), (675, 690)]
    roads.append(road_definition(
        'east_palace_loop', '梦华御风大道', 14, 'street', palace_pts))
    market_pts = [(440, 260), (600, 262), (760, 256), (920, 250)]
    roads.append(road_definition(
        'market_access', '锦帆云肆大道', 14, 'street', market_pts))
    village_pts = [(-610, -300), (-675, -370), (-745, -440), (-800, -500)]
    roads.append(road_definition(
        'village_dirt', '烟萝花海古道', 10.5, 'rural', village_pts, surface='dirt'))
    # A loop around the red-cliff plateau, keeping the rock pillars and hamlet
    # clear of the driving line.
    offroad_pts = [
        (-560, 420), (-680, 360), (-850, 380), (-980, 480), (-1010, 660),
        (-950, 820), (-800, 880), (-640, 820), (-560, 680), (-520, 560),
    ]
    roads.append(road_definition(
        'southwest_offroad', '赤壁玄石野径', 11, 'rural', offroad_pts, surface='dirt'))

    # ensure no id collisions with auto roads
    for r in roads:
        if r['id'] == 'expressway_main':
            raise RuntimeError('custom road id collision')
    return roads


def write_city_world(roads, rivers, lakes, rails, farms, buildings, campuses, power,
                     terrain_data, terrain_heights):
    uni = next((c for c in campuses if c['kind'] == 'university'), None)
    bridge = next(r for r in roads if r['id'] == 'qingluan_bridge')
    bmid = bridge['nodes'][len(bridge['nodes']) // 2]
    exp = next(r for r in roads if r['id'] == 'expressway_main')
    emid = exp['nodes'][len(exp['nodes']) // 2]
    lake_meta = []
    water_y = {
        'qilu': WATER_LEVEL,
        'yaojing': round(max(0.2, base_height(-135.0, -965.0)) - 1.0, 1),
        'yunxiu': 8.0,
    }
    names = {'qilu': '栖鹭湖', 'yaojing': '瑶镜天湖', 'yunxiu': '云岫湖'}
    ids = ['qilu', 'yaojing', 'yunxiu']
    for i, l in enumerate(lakes):
        lake_meta.append({'id': ids[i], 'name': names[ids[i]], 'x': l['x'], 'z': l['z'],
                          'rx': l['rx'], 'rz': l['rz'], 'waterY': water_y[ids[i]]})
    anchors = {
        'confluence': [0, 0],
        'oldTown': [93.4, -47.3],
        'pagoda': [131.5, -46.4],
        'pavilion': [86.0, -42.0],
        'station': [-125.0, -155.0],
        'university': [uni['x'], uni['z']] if uni else [-129, -344],
        'lake': [-128.0, 529.0],
        'stadium': [-20.0, 610.0],
        'mountainPeak': [-96.7, -652.9],
        'mountainLake': [-135.0, -965.0],
        'tunnel': [-203.0, -980.0],
        'xianyuan': [-360.0, 860.0],
        'palace': [700.0, 760.0],
        'market': [920.0, 250.0],
        'village': [-830.0, -560.0],
        'danxia': [-830.0, 660.0],
        'bridge': [bmid['x'], bmid['z']],
        'redBridge': [-20.0, 0.0],
        'ringTunnel': [-205.0, -69.0],
        'expressway': [emid['x'], emid['z']],
        'cityCenter': [-1.7, 141.9],
    }
    def js(obj):
        return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))

    parts = []
    parts.append("// Generated by tools/mapdata/compile_mapdata.py — do not edit by hand.\n")
    parts.append("// Geometry and elevation are derived from OpenStreetMap (ODbL, © OpenStreetMap\n")
    parts.append("// contributors) and Mapzen Terrarium tiles. All names, labels and lore are fictional.\n")
    parts.append("import type {\n  RoadDefinition, CityBuildingSpec, CityCampusSpec, CityRailLine,\n")
    parts.append("  CityPowerLine, CityFarmland,\n} from '../types/game';\n\n")
    parts.append('export const CITY_TERRAIN: { size: number; extent: number; scale: number; data: string } = ')
    parts.append(js({'size': GRID_N, 'extent': WORLD_HALF, 'scale': 0.1, 'data': terrain_data}) + ';\n\n')
    parts.append(f'export const CITY_RIVER_PATHS: {{ id: string; pts: [number, number][]; width: number }}[] = {js(rivers)};\n\n')
    parts.append(f'export const CITY_LAKES = {js(lake_meta)};\n\n')
    parts.append(f'export const CITY_ROADS: RoadDefinition[] = {js(roads)};\n\n')
    parts.append(f'export const CITY_RAILS: CityRailLine[] = {js([{"id": r["id"], "kind": r["kind"], "pts": r["pts"]} for r in rails])};\n\n')
    parts.append(f'export const CITY_FARMLAND: CityFarmland[] = {js(farms)};\n\n')
    parts.append(f'export const CITY_BUILDINGS: CityBuildingSpec[] = {js(buildings)};\n\n')
    parts.append(f'export const CITY_CAMPUSES: CityCampusSpec[] = {js(campuses)};\n\n')
    parts.append(f'export const CITY_POWER_LINES: CityPowerLine[] = {js(power)};\n\n')
    parts.append(f'export const CITY_ANCHORS: Record<string, [number, number]> = {js(anchors)};\n\n')
    parts.append('export const CITY_TERRAIN_MIN = ' + js(min(terrain_heights)) + ';\n')
    parts.append('export const CITY_TERRAIN_MAX = ' + js(max(terrain_heights)) + ';\n')
    with open(OUT, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(''.join(parts))
    print('wrote', OUT, os.path.getsize(OUT), 'bytes')


# ---------------------------------------------------------------------------
def main():
    roads = select_named_roads(collect_roads())
    chains = merge_named_road_chains(roads)
    print('selected ways', len(roads), 'merged chains', len(chains))
    total_nodes = sum(len(c['pts']) for c in chains)
    total_len = sum(polyline_length(c['pts']) for c in chains)
    from collections import Counter
    print(Counter(c['tier'] for c in chains))
    print('nodes', total_nodes, 'length', round(total_len))
    rivers = build_river_paths()
    global RIVERS, LAKES, RAILS
    RIVERS = rivers
    RAILS = build_rails()
    final, nodes2, name_map = finalize_road_chains(chains, rivers, LAKES)
    custom = build_custom_roads()

    # Remove auto roads that would run through the two engineered tunnel
    # corridors at ground level; they would be buried under the tunnel hill
    # and would steal the driving layer from the tunnel itself.
    tunnel_roads = [r for r in custom if r.get('isTunnel')]
    def hits_tunnel(road):
        for i in range(len(road['nodes']) - (1 if road.get('closed') else 0)):
            a = road['nodes'][i]
            b = road['nodes'][(i + 1) % len(road['nodes'])]
            for t in (0.0, 0.25, 0.5, 0.75, 1.0):
                x = a['x'] + (b['x'] - a['x']) * t
                z = a['z'] + (b['z'] - a['z']) * t
                y = a['y'] + (b['y'] - a['y']) * t
                for tr in tunnel_roads:
                    rng = tr.get('tunnelRange')
                    if not rng or not (rng[0] - 4 <= z <= rng[1] + 4):
                        continue
                    cx = tr['nodes'][0]['x']
                    if abs(x - cx) < tr['width'] * 0.5 + 7 and y < tr['nodes'][0]['y'] + 8:
                        return True
        return False
    dropped_tunnel = [r for r in final if hits_tunnel(r)]
    final = [r for r in final if not hits_tunnel(r)]
    print('dropped auto roads crossing tunnels', len(dropped_tunnel),
          [r['id'] for r in dropped_tunnel[:10]])
    all_roads = final + custom
    print('final auto roads', len(final), 'nodes', nodes2,
          'length', round(sum(polyline_length([(n['x'], n['z']) for n in r['nodes']]) for r in final)))
    print('custom roads', len(custom))
    from collections import Counter
    print(Counter(r['kind'] for r in final))
    print('bridge roads', sum(1 for r in all_roads if 'bridgeFrom' in r or r.get('isBridge')))
    print('total roads', len(all_roads), 'total nodes', sum(len(r['nodes']) for r in all_roads))
    landuse = landuse_polygons()
    farms = build_farmland(landuse)
    print('landuse polygons', len(landuse), 'farmland polygons', len(farms))
    buildings, campuses, pois = build_city(all_roads, rivers, LAKES, landuse, farms)
    power = build_power_lines()
    print('power lines', len(power))
    save_preview(os.path.join(ROOT, 'preview.png'), all_roads, RIVERS, LAKES, RAILS,
                 landuse, farms, buildings, campuses, power)
    for b in buildings:
        if b.get('name'):
            print('label', b['kind'], b['name'], round(b['x']), round(b['z']))
    for c in campuses:
        if c['name']:
            print('campus', c['kind'], c['name'], round(c['x']), round(c['z']), c['w'], c['d'])
    terrain_b64, terrain_heights = build_terrain_grid()
    write_city_world(all_roads, RIVERS, LAKES, RAILS, farms, buildings, campuses, power,
                     terrain_b64, terrain_heights)
    # diagnostics: top chains
    for c in sorted(chains, key=lambda c: -polyline_length(c['pts']))[:10]:
        print(c['tier'], round(polyline_length(c['pts'])), len(c['pts']), 'bridges', sum(c['bridge']))


if __name__ == '__main__':
    main()
