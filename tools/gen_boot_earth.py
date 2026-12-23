"""Bake the tiny equirectangular land mask used by the pixel-Earth boot loader.

Reads the real-Earth height field + 40,962-cell geodesic grid used by the theme
(build/grid-k6.json, build/earth-h-k6.json, dev-only build inputs) and writes
assets/boot-earth.b64.txt: 180 x 90 cells at 2 degrees, 2 bits per cell
(0 deep sea, 1 coastal sea, 2 land, 3 ice cap / high ground), base64 encoded.

Run from the repo root with a python that has numpy:
    python tools/gen_boot_earth.py
"""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
W, H = 180, 90  # 2 degrees per cell, lon -180..180, lat 90..-90 (row 0 = north)
CENTER_LAT = 90.0 - (np.arange(H) + 0.5) * (180.0 / H)


def main() -> int:
    grid = json.loads((ROOT / "build" / "grid-k6.json").read_text(encoding="utf-8"))
    earth = json.loads((ROOT / "build" / "earth-h-k6.json").read_text(encoding="utf-8"))
    dirs = np.asarray(grid["dirs"], dtype=np.float32)
    hs = np.asarray(earth["h"], dtype=np.float32)
    assert dirs.shape == (40962, 3) and hs.shape == (40962,)

    # target cell centre directions (unit vectors)
    lon = np.radians((np.arange(W) + 0.5) * (360.0 / W) - 180.0)
    lat = np.radians(CENTER_LAT)
    latg, long_ = np.meshgrid(lat, lon, indexing="ij")  # H x W
    tgt = np.stack([np.cos(latg) * np.sin(long_), np.sin(latg), np.cos(latg) * np.cos(long_)], axis=-1).reshape(-1, 3)

    idx = np.empty(tgt.shape[0], dtype=np.int32)
    step = 512
    for i in range(0, tgt.shape[0], step):
        chunk = tgt[i:i + step]
        idx[i:i + step] = np.argmax(chunk @ dirs.T, axis=1)
    h = hs[idx].reshape(H, W)

    cls = np.zeros((H, W), dtype=np.uint8)
    cls[(h > -0.25) & (h <= 0)] = 1          # coastal sea
    cls[h > 0] = 2                            # land
    polar = np.abs(CENTER_LAT) > 66
    cls[(h > 0.85) | (polar[:, None] & (h > 0))] = 3  # high ground + ice sheets
    cls[np.broadcast_to(np.abs(CENTER_LAT)[:, None] > 72, (H, W))] = 3  # arctic sea ice / antarctic cap

    bits = bytearray()
    acc = 0
    nbits = 0
    for v in cls.reshape(-1):
        acc = (acc << 2) | int(v)
        nbits += 2
        if nbits == 8:
            bits.append(acc)
            acc = 0
            nbits = 0
    if nbits:
        bits.append(acc << (8 - nbits))
    b64 = base64.b64encode(bytes(bits)).decode("ascii")
    out = ROOT / "assets" / "boot-earth.b64.txt"
    out.write_text(b64 + "\n", encoding="ascii")
    print(f"wrote {out.relative_to(ROOT)}: {len(bits)} bytes, {len(b64)} base64 chars")
    print("counts: deep=%d coast=%d land=%d ice=%d" % tuple(int((cls == k).sum()) for k in range(4)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
