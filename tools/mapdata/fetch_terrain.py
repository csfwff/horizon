"""Fetch Mapzen Terrarium elevation tiles for the reference area."""
from __future__ import annotations

import json
import math
import os
import time
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(ROOT, 'raw')
TILE_DIR = os.path.join(RAW, 'terrain')
os.makedirs(TILE_DIR, exist_ok=True)
USER_AGENT = 'horizon-local-dev/0.1 (game map generator)'

TILE_Z = 13
# Covers the full in-game world at 0.075 deg→metre scale around 29.100N, 119.648E.
LAT_N, LAT_S = 29.240, 28.960
LON_W, LON_E = 119.490, 119.810


def tile_xy(lon: float, lat: float, z: int):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


x0, y0 = tile_xy(LON_W, LAT_N, TILE_Z)
x1, y1 = tile_xy(LON_E, LAT_S, TILE_Z)
tx0, ty0, tx1, ty1 = int(math.floor(x0)), int(math.floor(y0)), int(math.floor(x1)), int(math.floor(y1))
print(f'Terrarium z={TILE_Z} tiles x {tx0}..{tx1}, y {ty0}..{ty1}')
for tx in range(tx0, tx1 + 1):
    for ty in range(ty0, ty1 + 1):
        path = os.path.join(TILE_DIR, f'{TILE_Z}_{tx}_{ty}.png')
        if os.path.exists(path):
            continue
        url = f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{TILE_Z}/{tx}/{ty}.png'
        req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
        for attempt in range(5):
            try:
                with urllib.request.urlopen(req, timeout=120) as resp:
                    data = resp.read()
                with open(path, 'wb') as fh:
                    fh.write(data)
                break
            except Exception as exc:  # noqa: BLE001
                print(f'  retry {tx}/{ty}: {exc}')
                time.sleep(4 * (attempt + 1))
        else:
            raise SystemExit(f'failed to fetch tile {tx}/{ty}')
        print(f'  fetched {tx}/{ty}')
info = {
    'tileZoom': TILE_Z,
    'tileX': [tx0, tx1],
    'tileY': [ty0, ty1],
    'bbox': [LON_W, LAT_S, LON_E, LAT_N],
    'source': 'Mapzen Terrarium elevation tiles on AWS Open Data',
}
with open(os.path.join(RAW, 'terrain_meta.json'), 'w', encoding='utf-8') as fh:
    json.dump(info, fh)
print('Done')
