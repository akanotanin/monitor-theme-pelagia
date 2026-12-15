"""Generate real-Earth heights for 洄星 PELAGIA's 10,242-cell geodesic grid.

Inputs (build/):
  grid.json          directions + triangle indices of the planet grid (from the work's own G2())
  land110m.geojson   Natural Earth 1:110m land polygons (mask)
  earthbump1k.jpg    global relief raster (grayscale, land only) for relative elevation

Outputs (build/):
  earth-h.json       { "n": 10242, "h": [ ... ] }  heights in the work's own [-1.39, 1.59] range
  earth-h.b64.txt    base64(LE Float32Array(10242)) ready to embed
  earth-verify.png   equirect check map: land/ocean + heights
"""
from __future__ import annotations

import base64
import json
import math
import struct
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
B = ROOT / "build"

# The original terrain's quantile->height breakpoints (Wg in the work source).
B_ALL = [0, .085, .26, .435, .535, .57, .675, .8, .92, .971, .993, .999, 1]
H_ALL = [-1.39, -1.1, -.77, -.31, -.072, 0, .15, .37, .67, .96, 1.26, 1.52, 1.59]


def rgb_terrain(land: np.ndarray, h: np.ndarray) -> Image.Image:
    W, H = 1024, 512
    img = np.zeros((H, W, 3), dtype=np.uint8)
    img[:] = (10, 22, 40)
    for (x, y, z), is_land, hh in zip(DIRS, land, h):
        lon = math.atan2(x, z)
        lat = math.asin(max(-1.0, min(1.0, y)))
        px = int((lon / (2 * math.pi) + 0.5) * W) % W
        py = min(H - 1, int((0.5 - lat / math.pi) * H))
        if is_land:
            t = max(0.0, min(1.0, hh / 1.59))
            img[py, px] = (int(150 + 105 * t), int(175 + 70 * t * (1 - 0.4 * t)), int(95 + 150 * t))
        else:
            t = max(0.0, min(1.0, -hh / 1.39))
            img[py, px] = (int(40 - 30 * t), int(80 - 50 * t), int(140 - 60 * t))
    return Image.fromarray(img).resize((2048, 1024), Image.NEAREST)


def raster_land_mask(W: int = 4096, H: int = 2048) -> np.ndarray:
    geo = json.loads((B / "land110m.geojson").read_text(encoding="utf-8"))
    mask = Image.new("L", (W, H), 0)
    dr = ImageDraw.Draw(mask)

    def unwrap(ring):
        out = []
        prev = None
        for lon, lat in ring:
            if prev is not None:
                while lon - prev > 180:
                    lon -= 360
                while lon - prev < -180:
                    lon += 360
            out.append((lon, lat))
            prev = lon
        return out

    for feat in geo["features"]:
        g = feat["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            for ri, ring in enumerate(poly):
                pts = unwrap([(c[0], c[1]) for c in ring])
                lons = [p[0] for p in pts]
                cx = sum(lons) / len(lons)
                # draw on the nearest wrap copy (covers antimeridian-crossing rings)
                for shift in (-360, 0, 360):
                    lx = lons[0] + shift
                    if lx < -200 or lx > 200:
                        continue
                    xy = [(((lon + shift) + 180) / 360 * W, (90 - lat) / 180 * H) for lon, lat in pts]
                    dr.polygon(xy, fill=255 if ri == 0 else 0)
    return np.asarray(mask) > 127


def main() -> None:
    global DIRS
    grid_name = sys.argv[1] if len(sys.argv) > 1 else "grid.json"
    prefix = sys.argv[2] if len(sys.argv) > 2 else "earth-h"
    grid = json.loads((B / grid_name).read_text(encoding="utf-8"))
    DIRS = np.array(grid["dirs"], dtype=np.float64)  # (n,3) unit vectors
    tri = np.array(grid["tri"], dtype=np.int32).reshape(-1, 3)
    n = len(DIRS)
    assert n in (10242, 40962), n

    lon = np.degrees(np.arctan2(DIRS[:, 0], DIRS[:, 2]))
    lat = np.degrees(np.arcsin(np.clip(DIRS[:, 1], -1, 1)))

    # ---- land mask from Natural Earth polygons (rasterised at 4096x2048) ----
    W, H = 4096, 2048
    mask = raster_land_mask(W, H)
    px = np.clip(((lon + 180) / 360 * W).astype(int), 0, W - 1)
    py = np.clip(((90 - lat) / 180 * H).astype(int), 0, H - 1)
    land = mask[py, px]
    print(f"land cells {land.sum()} / {n} = {land.mean()*100:.1f}% (Earth's real land ≈ 29.2%)")

    # ---- elevation raster (bilinear) ----
    bump = np.asarray(Image.open(B / "earthbump1k.jpg").convert("L"), dtype=np.float64)
    bh, bw = bump.shape
    fx = (lon + 180) / 360 * bw - 0.5
    fy = (90 - lat) / 180 * bh - 0.5
    x0 = np.floor(fx).astype(int)
    y0 = np.clip(np.floor(fy).astype(int), 0, bh - 2)
    wx = fx - x0
    wy = fy - y0
    x0m = x0 % bw
    x1m = (x0 + 1) % bw
    elev = (bump[y0, x0m] * (1 - wx) * (1 - wy) + bump[y0, x1m] * wx * (1 - wy)
            + bump[y0 + 1, x0m] * (1 - wx) * wy + bump[y0 + 1, x1m] * wx * wy)

    # ---- graph adjacency from triangles ----
    adj = [[] for _ in range(n)]
    for a, b, c in tri:
        adj[a].extend((b, c))
        adj[b].extend((a, c))
        adj[c].extend((a, b))
    adj = [list(set(x)) for x in adj]

    # ---- ocean depth: BFS from coast (ocean cells touching land) ----
    dist = np.full(n, -1, dtype=np.int32)
    dq = deque()
    land_set = set(np.nonzero(land)[0].tolist())
    for i in range(n):
        if not land[i] and any(j in land_set for j in adj[i]):
            dist[i] = 0
            dq.append(i)
    while dq:
        u = dq.popleft()
        for v in adj[u]:
            if not land[v] and dist[v] < 0:
                dist[v] = dist[u] + 1
                dq.append(v)
    ocean_idx = np.nonzero(~land)[0]
    print(f"ocean cells {len(ocean_idx)}, max coast distance {dist[ocean_idx].max()} steps, "
          f"unreached {(dist[ocean_idx] < 0).sum()}")

    # ---- rank -> height mapping ----
    rng = np.random.default_rng(1999)
    h = np.zeros(n, dtype=np.float64)

    # ocean: rank by distance (shallow near coasts), map through the work's ocean breakpoints
    o_depth = dist[ocean_idx].astype(float) + rng.uniform(0, 0.45, len(ocean_idx))
    o_rank = o_depth.argsort().argsort() / max(1, len(ocean_idx) - 1)
    ocean_B = [b / B_ALL[5] for b in B_ALL[:6]]
    h[ocean_idx] = np.interp(o_rank, ocean_B, H_ALL[:6])

    # land: rank by relief, map through the work's land breakpoints
    l_idx = np.nonzero(land)[0]
    l_relief = elev[l_idx] + rng.uniform(0, 1.2, len(l_idx))
    l_rank = l_relief.argsort().argsort() / max(1, len(l_idx) - 1)
    land_B = [(b - B_ALL[5]) / (1 - B_ALL[5]) for b in B_ALL[5:]]
    h[l_idx] = np.interp(l_rank, land_B, H_ALL[5:])
    # make sure the lowest land cell is clearly above sea level
    h[l_idx] = np.maximum(h[l_idx], 0.012)

    print(f"h range {h.min():.3f} .. {h.max():.3f}; land h range {h[land].min():.3f} .. {h[land].max():.3f}")
    print(f"land fraction {np.mean(h > 0)*100:.1f}%")

    # ---- outputs ----
    (B / (prefix + ".json")).write_text(json.dumps({"n": n, "h": [round(float(x), 4) for x in h]}), encoding="utf-8")
    raw = struct.pack(f"<{n}f", *h.astype(np.float32))
    (B / (prefix + ".b64.txt")).write_text(base64.b64encode(raw).decode("ascii"), encoding="ascii")
    print("b64 len", len(base64.b64encode(raw)))
    rgb_terrain(land, h).save(B / (prefix + "-verify.png"))
    print("wrote earth-verify.png")


if __name__ == "__main__":
    main()
