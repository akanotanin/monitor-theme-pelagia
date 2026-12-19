"""Build build/placenames.json: replace the procedural Earth region names with real-world names.

Per-cell naming (so that e.g. Bohai Sea cells show 渤海 while neighbouring Yellow Sea cells show 黄海),
with the old per-region majority vote kept as fallback for cells whose centre does not fall inside any
matched polygon (coarse Natural Earth coastlines vs our grid).

Inputs:
  build/regions-raw.json          (components extracted from the live app: orig name, land flag, cell->comp map)
  build/grid-k6.json              (cell directions -> lat/lon)
  build/ne/*.geojson              (Natural Earth: admin-0 countries, geography marine polys, geography regions polys — all with zh names)
Output:
  build/placenames.json           {"n":40962,"names":[...],"cellIdsB64":"..."}  (Uint16LE name id per cell, base64)
"""
from __future__ import annotations

import base64
import json
import math
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
NE = BUILD / "ne"

try:  # 繁 -> 简（Natural Earth 的中文名常是繁体）；没装 OpenCC 时退回原样
    import opencc as _opencc
    _T2S = _opencc.OpenCC("t2s")
except Exception:  # pragma: no cover
    _T2S = None

# 手工润色：NE 直译得别扭或台湾译法的条目
NAME_FIX = {
    "中华人民共和国": "中国",
    "陆地东南亚": "中南半岛",
    "贫瘠之地": "巴伦兰兹",
    "潘帕": "潘帕斯草原",
    "万那杜": "瓦努阿图",
    "玻里尼西亚": "波利尼西亚",
    "哈德森湾": "哈德逊湾",
    "斯匹次卑尔根岛": "斯匹次卑尔根群岛",
    "澳大利亚洲": "澳大利亚大陆",
    "劳伦希山脉": "劳伦琴山脉",
    "洛矶山脉": "落基山脉",
    "衣索比亚高原": "埃塞俄比亚高原",
    "掸部高原": "掸邦高原",
}


def zh_fix(s: str) -> str:
    s = (s or "").strip()
    if s and _T2S is not None:
        try:
            s = _T2S.convert(s)
        except Exception:
            pass
    return NAME_FIX.get(s, s)


def load_ne(name: str, name_key: str, zh_key: str, alt_keys=()):
    d = json.load(open(NE / (name + ".geojson"), encoding="utf-8"))
    feats = []
    for f in d["features"]:
        pr = f["properties"]
        zh = (pr.get(zh_key) or "").strip()
        en = (pr.get(name_key) or pr.get("name_en") or pr.get("NAME_EN") or "").strip()
        if not zh:
            for k in alt_keys:
                if pr.get(k):
                    zh = str(pr[k]).strip()
                    break
        label = zh_fix(zh) or en
        if not label:
            continue
        geom = f["geometry"]
        if not geom:
            continue
        polys = []
        if geom["type"] == "Polygon":
            polys = [geom["coordinates"]]
        elif geom["type"] == "MultiPolygon":
            polys = geom["coordinates"]
        else:
            continue
        flat = []
        minx = miny = 1e9
        maxx = maxy = -1e9
        for poly in polys:
            if not poly:
                continue
            ring_out = [(float(p[0]), float(p[1])) for p in poly[0]]
            holes = []
            for hole in poly[1:]:
                holes.append([(float(p[0]), float(p[1])) for p in hole])
            rminx = min(p[0] for p in ring_out); rmaxx = max(p[0] for p in ring_out)
            rminy = min(p[1] for p in ring_out); rmaxy = max(p[1] for p in ring_out)
            minx = min(minx, rminx); maxx = max(maxx, rmaxx)
            miny = min(miny, rminy); maxy = max(maxy, rmaxy)
            flat.append((ring_out, holes, (rminx, rminy, rmaxx, rmaxy)))
        if not flat:
            continue
        feats.append({
            "label": label, "en": en, "zh": zh,
            "cla": pr.get("featurecla") or pr.get("FEATURECLA") or "",
            "polys": flat, "bbox": (minx, miny, maxx, maxy),
            "area": (maxx - minx) * (maxy - miny),
        })
    return feats


def point_in_ring(x, y, ring) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-18) + xi):
            inside = not inside
        j = i
    return inside


def contains(feat, x, y) -> bool:
    b = feat["bbox"]
    if x < b[0] or x > b[2] or y < b[1] or y > b[3]:
        return False
    for ring_out, holes, rb in feat["polys"]:
        if x < rb[0] or x > rb[2] or y < rb[1] or y > rb[3]:
            continue
        if point_in_ring(x, y, ring_out):
            hit_hole = False
            for h in holes:
                if point_in_ring(x, y, h):
                    hit_hole = True
                    break
            if not hit_hole:
                return True
    return False


def build_index(feats):
    """Spatial hash: 2-degree tiles -> feature indexes whose bbox overlaps the tile."""
    idx = {}
    for k, f in enumerate(feats):
        minx, miny, maxx, maxy = f["bbox"]
        x0 = max(-180, int(math.floor(minx / 2))); x1 = min(179, int(math.floor(maxx / 2)))
        y0 = max(-90, int(math.floor(miny / 2))); y1 = min(89, int(math.floor(maxy / 2)))
        for gx in range(x0, x1 + 1):
            for gy in range(y0, y1 + 1):
                idx.setdefault((gx, gy), []).append(k)
    return idx


def hits(index, feats, x, y):
    key = (int(math.floor(x / 2)), int(math.floor(y / 2)))
    out = []
    for k in index.get(key, ()):
        f = feats[k]
        if contains(f, x, y):
            out.append(f)
    return out


def nearest(feats, lat, lon):
    best = None
    bd = 1e18
    for f in feats:
        b = f["bbox"]
        cx = (b[0] + b[2]) / 2; cy = (b[1] + b[3]) / 2
        d = (cx - lon) ** 2 + (cy - lat) ** 2
        if d < bd:
            bd = d; best = f
    return best


ISLAND_CLA = ("island", "islands", "archipelago", "atoll", "islet")


def is_island_feat(f):
    c = (f["cla"] or "").lower()
    return any(k in c for k in ISLAND_CLA)


def main() -> None:
    raw = json.load(open(BUILD / "regions-raw.json", encoding="utf-8"))
    grid = json.load(open(BUILD / "grid-k6.json", encoding="utf-8"))
    dirs = grid["dirs"]
    n = raw["n"]
    comps = raw["comps"]
    ids = struct.unpack("<%dH" % n, base64.b64decode(raw["cellCompB64"]))
    # regions-raw came from the old runtime (whose heights were distorted by the app's
    # Hg flood-fill); use the corrected per-cell real-Earth heights to decide land vs sea.
    hjson = json.load(open(BUILD / "earth-h-k6.json", encoding="utf-8"))
    assert len(hjson["h"]) == n
    cell_land = [float(x) > 0.0 for x in hjson["h"]]
    cell_lat = [0.0] * n
    cell_lon = [0.0] * n
    for i, d in enumerate(dirs):
        x, y, z = float(d[0]), float(d[1]), float(d[2])
        ln = math.sqrt(x * x + y * y + z * z) or 1.0
        x /= ln; y /= ln; z /= ln
        cell_lat[i] = math.degrees(math.asin(max(-1.0, min(1.0, y))))
        cell_lon[i] = math.degrees(math.atan2(x, z))
    cells_of = [[] for _ in comps]
    for i, cid in enumerate(ids):
        cells_of[cid].append(i)

    countries = load_ne("ne_50m_admin_0_countries", "NAME", "NAME_ZH")
    marine = load_ne("ne_10m_geography_marine_polys", "name", "name_zh", ("name_en", "name"))
    regions = load_ne("ne_10m_geography_regions_polys", "NAME", "NAME_ZH")
    print("NE loaded: countries", len(countries), "marine", len(marine), "regions", len(regions))
    ci_country = build_index(countries)
    ci_marine = build_index(marine)
    ci_region = build_index(regions)

    # ---- 1) per-region majority (fallback for cells whose centre lands outside every polygon)
    comp_default = []
    for cid, comp in enumerate(comps):
        cells = cells_of[cid]
        k = len(cells)
        stride = max(1, k // 36)
        sample = cells[::stride][:36]
        lat, lon = comp["lat"], comp["lon"]
        if comp["land"]:
            cvote = {}
            for ci in sample:
                hs = hits(ci_country, countries, cell_lon[ci], cell_lat[ci])
                if hs:
                    cvote[hs[0]["label"]] = cvote.get(hs[0]["label"], 0) + 1
            country = max(cvote.items(), key=lambda kv: kv[1])[0] if cvote else ""
            rvote = {}
            for ci in sample:
                hs = hits(ci_region, regions, cell_lon[ci], cell_lat[ci])
                if not hs:
                    continue
                hs.sort(key=lambda f: f["area"])
                pick = None
                if k < 40:
                    for f in hs:
                        if is_island_feat(f):
                            pick = f
                            break
                if pick is None:
                    for f in hs:
                        if not is_island_feat(f):
                            pick = f
                            break
                if pick is None:
                    pick = hs[0]
                rvote[pick["label"]] = rvote.get(pick["label"], 0) + 1
            reg = ""
            if rvote:
                best, cnt = max(rvote.items(), key=lambda kv: kv[1])
                if cnt >= max(1, int(len(sample) * 0.4)):
                    reg = best
            if k < 40 and reg:
                chosen = reg
            elif reg and reg != country:
                chosen = reg
            elif country:
                chosen = country
            elif reg:
                chosen = reg
            elif ci_country:
                chosen = nearest(countries, lat, lon)["label"]
            else:
                chosen = comp["orig"]
        else:
            mvote = {}
            for ci in sample:
                hs = hits(ci_marine, marine, cell_lon[ci], cell_lat[ci])
                if hs:
                    hs.sort(key=lambda f: f["area"])
                    mvote[hs[0]["label"]] = mvote.get(hs[0]["label"], 0) + 1
            if mvote:
                chosen = max(mvote.items(), key=lambda kv: kv[1])[0]
            else:
                f = nearest(marine, lat, lon)
                chosen = f["label"] if f else comp["orig"]
        comp_default.append(chosen)

    # ---- 2) per-cell naming with the component default as fallback
    def cjk(s):
        return any('一' <= ch <= '鿿' for ch in s)

    def nearest_country(x, y):
        best = None; bd = 1e18; ba = 1e18
        for f in countries:
            b = f["bbox"]
            dx = 0.0 if b[0] <= x <= b[2] else min(abs(x - b[0]), abs(x - b[2]))
            dy = 0.0 if b[1] <= y <= b[3] else min(abs(y - b[1]), abs(y - b[3]))
            d = dx * dx + dy * dy
            if d < bd - 1e-12 or (abs(d - bd) <= 1e-12 and f["area"] < ba):
                bd = d; ba = f["area"]; best = f
        return best["label"] if best else ""

    def cell_land_name(ci, comp):
        x, y = cell_lon[ci], cell_lat[ci]
        k = comp["n"]
        rh = [f for f in hits(ci_region, regions, x, y) if cjk(f["label"])]
        rh.sort(key=lambda f: f["area"])
        continents = [f for f in rh if (f["cla"] or "").lower() == "continent"]
        islands = [f for f in rh if is_island_feat(f)]
        phys = [f for f in rh if not is_island_feat(f) and (f["cla"] or "").lower() != "continent"]
        ch = hits(ci_country, countries, x, y)
        country = ch[0]["label"] if ch else ""
        if not country:
            country = nearest_country(x, y)
        if k < 40:
            # small component = island: island name > country > landform > continent
            if islands:
                return islands[0]["label"]
            if country:
                return country
            if phys:
                return phys[0]["label"]
            if continents:
                return continents[0]["label"]
        else:
            # big land tile: local landform > country > continent > island
            if phys:
                return phys[0]["label"]
            if country:
                return country
            if continents:
                return continents[0]["label"]
            if islands:
                return islands[0]["label"]
        return ""

    def cell_sea_name(ci):
        x, y = cell_lon[ci], cell_lat[ci]
        mh = hits(ci_marine, marine, x, y)
        if mh:
            mh.sort(key=lambda f: f["area"])
            return mh[0]["label"]
        return ""

    names = []
    name_id = {}

    def vid(name: str) -> int:
        k = name_id.get(name)
        if k is None:
            k = len(names)
            name_id[name] = k
            names.append(name)
        return k

    cell_name = [""] * n
    fallback_count = 0
    for i in range(n):
        cid = ids[i]
        comp = comps[cid]
        if cell_land[i]:
            nm = cell_land_name(i, comp)
            if not nm:
                nm = comp_default[cid]
                fallback_count += 1
        else:
            nm = cell_sea_name(i)
            if not nm:
                f = nearest(marine, cell_lat[i], cell_lon[i])
                nm = f["label"] if f else comp_default[cid]
                fallback_count += 1
        cell_name[i] = nm

    cell_ids = [vid(nm) for nm in cell_name]
    assert len(names) < 65536
    b64 = base64.b64encode(struct.pack("<%dH" % n, *cell_ids)).decode("ascii")
    out = {"n": n, "names": names, "cellIdsB64": b64}
    (BUILD / "placenames.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("unique names:", len(names), "fallback cells:", fallback_count, "size:", (BUILD / "placenames.json").stat().st_size)
    bad = [x for x in names if not any('\u4e00' <= ch <= '\u9fff' for ch in x)]
    print("non-chinese names:", len(bad), bad[:20])

    # preview + spot checks
    with open(BUILD / "placenames-preview.txt", "w", encoding="utf-8") as fh:
        for i in range(n):
            fh.write("%5d %6.1f %7.1f %s %s\n" % (i, cell_lat[i], cell_lon[i], "L" if cell_land[i] else "S", cell_name[i]))

    def at(lat, lon):
        r = math.pi / 180
        y = math.sin(lat * r); x = math.cos(lat * r) * math.sin(lon * r); z = math.cos(lat * r) * math.cos(lon * r)
        bi = max(range(n), key=lambda i: dirs[i][0] * x + dirs[i][1] * y + dirs[i][2] * z)
        return (round(cell_lat[bi], 1), round(cell_lon[bi], 1), cell_name[bi], comps[ids[bi]]["orig"])

    for label, (la, lo) in {
        "bohai-center": (38.7, 119.7), "bohai-bay": (38.4, 118.0), "liaodong-bay": (39.9, 121.4),
        "yellow-sea": (36.0, 123.5), "korea-bay": (39.2, 124.2), "east-china-sea": (29.5, 125.0),
        "taiwan-strait": (24.5, 119.5), "south-china-sea": (16.9, 115.4), "sea-of-japan": (38.0, 135.0),
        "madagascar": (-19.4, 46.7), "sahara": (23.0, 10.0),
        "south-pacific-empty": (-23.8, -128.6), "antarctica": (-80.0, 0.0),
        "west-antarctica": (-75.0, -120.0), "new-zealand": (-41.3, 172.7),
    }.items():
        print(label, "->", at(la, lo))
    from collections import Counter
    cnt = Counter(cell_name)
    print("top names:", cnt.most_common(12))


if __name__ == "__main__":
    main()
