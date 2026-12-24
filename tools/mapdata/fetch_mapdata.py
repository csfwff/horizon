"""Fetch reference map data (OpenStreetMap + public elevation tiles) for the
local world generator.

The raw files are only used during development to derive the fictional
in-game layout; they are not shipped with the game. OpenStreetMap data is
© OpenStreetMap contributors (ODbL). Elevation tiles are Mapzen Terrarium
tiles served by AWS Open Data.
"""
from __future__ import annotations

import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(ROOT, 'raw')
os.makedirs(RAW, exist_ok=True)

USER_AGENT = 'horizon-local-dev/0.1 (game map generator)'
OVERPASS = 'https://overpass-api.de/api/interpreter'


def overpass(query: str, name: str, refresh: bool = False):
    path = os.path.join(RAW, name + '.json')
    if os.path.exists(path) and not refresh:
        with open(path, encoding='utf-8') as fh:
            return json.load(fh)
    data = urllib.parse.urlencode({'data': query}).encode()
    req = urllib.request.Request(
        OVERPASS,
        data=data,
        headers={
            'User-Agent': USER_AGENT,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:
                payload = json.loads(resp.read().decode('utf-8'))
            with open(path, 'w', encoding='utf-8') as fh:
                json.dump(payload, fh, ensure_ascii=False)
            print(f'  fetched {name}: {len(payload.get("elements", []))} elements')
            return payload
        except Exception as exc:  # noqa: BLE001
            print(f'  retry {name} ({attempt + 1}/4): {exc}')
            time.sleep(6 * (attempt + 1))
    raise SystemExit(f'failed to fetch {name}')


CORE = '29.045,119.600,29.135,119.700'
WIDE = '29.030,119.580,29.210,119.725'

print('Fetching OpenStreetMap reference data…')
overpass(
    f'''[out:json][timeout:180];
way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link)$"]({WIDE});
out tags geom;''',
    'roads_major',
)

overpass(
    f'''[out:json][timeout:180];
way["highway"~"^(residential|unclassified|living_street|pedestrian)$"]({CORE});
out tags geom;''',
    'roads_minor',
)

overpass(
    f'''[out:json][timeout:180];
way["railway"~"^(rail|light_rail|subway|narrow_gauge)$"]({WIDE});
out tags geom;''',
    'rail',
)

overpass(
    f'''[out:json][timeout:180];
(
  way["waterway"="river"]({WIDE});
  way["natural"="water"]({WIDE});
  relation["natural"="water"]({WIDE});
  relation["waterway"="river"]({WIDE});
);
out tags geom;''',
    'water',
)

overpass(
    f'''[out:json][timeout:180];
(
  way["landuse"~"^(farmland|residential|commercial|industrial|retail|forest|grass|orchard|farmyard|cemetery|recreation_ground)$"]({WIDE});
  way["leisure"~"^(park|garden|pitch|stadium)$"]({CORE});
  way["amenity"~"^(school|university|college|hospital)$"]({CORE});
);
out tags geom;''',
    'landuse',
)

overpass(
    f'''[out:json][timeout:180];
(
  nwr["amenity"~"^(school|university|college|hospital)$"]({CORE});
  nwr["shop"="mall"]({CORE});
  nwr["leisure"="stadium"]({CORE});
  nwr["building"~"^(school|university|college|hospital|mall|commercial|office|hotel|apartments)$"]({CORE});
);
out tags center;''',
    'pois',
)

overpass(
    f'''[out:json][timeout:240];
way["building"]({CORE});
out tags geom;''',
    'buildings',
)

overpass(
    f'''[out:json][timeout:120];
(
  way["power"="line"]({WIDE});
  node["power"="tower"]({WIDE});
);
out tags geom;''',
    'power',
)

# --- Terrain: Mapzen Terrarium elevation tiles (z=14, ~9.5m/px). ---
TILE_Z = 14
# generous bbox for the whole reference area
LAT_N, LAT_S = 29.220, 29.020
LON_W, LON_E = 119.560, 119.745


def lonlat_to_tile(lon: float, lat: float, z: int):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    lat_rad = math.radians(lat)
    y = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return x, y


x0, y0 = lonlat_to_tile(LON_W, LAT_N, TILE_Z)
x1, y1 = lonlat_to_tile(LON_E, LAT_S, TILE_Z)
tx0, ty0, tx1, ty1 = int(math.floor(x0)), int(math.floor(y0)), int(math.floor(x1)), int(math.floor(y1))
print(f'Terrarium tiles: x {tx0}..{tx1}, y {ty0}..{ty1}')
tile_dir = os.path.join(RAW, 'terrain')
os.makedirs(tile_dir, exist_ok=True)
for tx in range(tx0, tx1 + 1):
    for ty in range(ty0, ty1 + 1):
        path = os.path.join(tile_dir, f'{TILE_Z}_{tx}_{ty}.png')
        if os.path.exists(path):
            continue
        url = f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{TILE_Z}/{tx}/{ty}.png'
        req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=120) as resp:
                    data = resp.read()
                with open(path, 'wb') as fh:
                    fh.write(data)
                print(f'  tile {tx}/{ty} {len(data)} bytes')
                break
            except Exception as exc:  # noqa: BLE001
                print(f'  tile retry {tx}/{ty}: {exc}')
                time.sleep(3 * (attempt + 1))
        else:
            raise SystemExit(f'failed to fetch terrain tile {tx}/{ty}')

meta = {
    'tileZoom': TILE_Z,
    'tileX': [tx0, tx1],
    'tileY': [ty0, ty1],
    'bbox': [LON_W, LAT_S, LON_E, LAT_N],
}
with open(os.path.join(RAW, 'terrain_meta.json'), 'w', encoding='utf-8') as fh:
    json.dump(meta, fh)
print('Done. Raw reference data in', RAW)
