"""Assemble dist/index.html for the 洄星 · PELAGIA Monitor theme.

Pipeline:
  1. assets/base.html         de-shelled planet sandbox markup + runtime
  2. assets/*                 precomputed terrain / geo / flags / placenames data
  3. inline <script>          patched: real-Earth terrain + window.__pg hook
  4. append src/probe.css + src/probe.js (the probe layer: nodes, panels, WS)

PG_GRID=6 (default) uses the 40,962-cell geodesic grid; PG_GRID=5 keeps the
original 10,242-cell grid (needs an earth-h.b64.txt produced by tools/earth_terrain.py).
"""
from __future__ import annotations

import os
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ASSETS = ROOT / "assets"
DIST = ROOT / "dist"

GRID_LEVEL = int(os.environ.get("PG_GRID", "6"))


def must_replace(text: str, old: str, new: str, count: int = 1) -> str:
    n = text.count(old)
    if n != count:
        raise SystemExit(f"patch anchor count {n} != {count}: {old[:70]!r}")
    return text.replace(old, new)


def patch_grid6(js: str) -> str:
    """One more geodesic subdivision: 10,242 -> 40,962 cells (81,920 tris)."""
    # G2: the second `for(let n=0;n<5;n++)` loop is the subdivision loop
    js = must_replace(js, "for(let n=0;n<5;n++){let o=function(c,l){", "for(let n=0;n<6;n++){let o=function(c,l){")
    # Vg: voxel seed map density for 4x vertices
    js = must_replace(js, "let c=48,l=c*c,h=new Uint16Array(6*l);", "let c=96,l=c*c,h=new Uint16Array(6*l);")
    # save validator: n upper bound 32,000 -> 65,535
    js = must_replace(js, "Ji(i,1,32e3)", "Ji(i,1,65535)")
    # save size cap 4 MiB -> 8 MiB (40,962 cells x 18 arrays ~ 2.95 MiB raw)
    js = must_replace(js, "a1=4*1024*1024", "a1=8*1024*1024")
    # MS(): midpoint vertices exceed Uint16 (40962 + 40960 = 81922) -> Uint32 indices
    js = must_replace(js, "r=new Uint16Array(s.tri.length*4)", "r=new Uint32Array(s.tri.length*4)")
    return js


def patch_species_density(js: str) -> str:
    """Keep discrete flora/fauna per-area density equal to the 10,242-cell original.

    The 40,962-cell grid is four times finer (each cell covers 1/4 the area), so
    every per-cell placement loop must thin out to 1/4:
      * IS()  forest candidates: 3 samples/cell -> gate 0.25/cell; the finer
              grid also rejects ~25% more candidates in the neighbour-collision
              filter, so the gate is calibrated to 0.25 * 1.55 = 0.3875 which
              restores 3.0 trees per original-cell-area (measured)
      * W1()  deer/fox herd sites: local maxima over all cells -> 1/4 kept
      * wS()  ice ridges: hash gate 0.26 -> 0.26/4
      * Y1()  understory details (grass/flowers/ferns/...): triangle loop -> 1/4 kept
      * sx()  firefly anchor list: hash gate 0.61 -> 0.61/4
    PGK(n) = 10242 / n (1 when n is the original grid).
    """
    js = must_replace(
        js,
        "function IS(s){let e=kn(s.seed^383006933),",
        "function PGK(n){return n>10242?10242/n:1}function IS(s){let PG4=PGK(s.n)*1.55,e=kn(s.seed^383006933),",
    )
    js = must_replace(
        js,
        "for(let b=0;b<3;b++){let T=E+b*Kt/3+.61*e(),",
        "for(let b=0;b<3;b++){if(PG4<1&&e()>PG4)continue;let T=E+b*Kt/3+.61*e(),",
    )
    js = must_replace(
        js,
        "function W1(s){let e=ZS(s),t=s.camera,n=s.world,",
        "function W1(s){let e=ZS(s),t=s.camera,n=s.world,PG4=PGK(n.n),",
    )
    js = must_replace(
        js,
        "Z&&c.push({i:ee,fox:C,origin:n.dir[ee],",
        "Z&&ze(ee,re+3)<PG4&&c.push({i:ee,fox:C,origin:n.dir[ee],",
    )
    js = must_replace(
        js,
        "function d(m){let{seed:x,dir:g,h:p,snow:v,n:_,params:y}=m,S=0;",
        "function d(m){let{seed:x,dir:g,h:p,snow:v,n:_,params:y}=m,S=0,PG4=PGK(_);",
    )
    js = must_replace(js, "||ze(w,x+809)>.26)continue;", "||ze(w,x+809)>.26*PG4)continue;")
    js = must_replace(
        js,
        "function fe(ce,pe){let{vertices:C,ids:re,centers:ee,normals:te,steepness:ie,blockers:Z}=F,",
        "function fe(ce,pe){let PG4=PGK(pe.n),{vertices:C,ids:re,centers:ee,normals:te,steepness:ie,blockers:Z}=F,",
    )
    js = must_replace(
        js,
        "for(let Fe=G[we];Fe>=0;Fe=$[Fe]){let Be=re[Fe],",
        "for(let Fe=G[we];Fe>=0;Fe=$[Fe]){let Be=re[Fe];if(PG4<1&&ze(Be,H+977)>PG4)continue;let ",
    )
    js = must_replace(
        js,
        "function sx(s){let{world:e,group:t,camera:n}=s,i=e.seed^244131923,r=kn(i),o=new Ct;",
        "function sx(s){let{world:e,group:t,camera:n}=s,i=e.seed^244131923,r=kn(i),PG4=PGK(e.n),o=new Ct;",
    )
    js = must_replace(js, "ze(Z,i+7)<.61", "ze(Z,i+7)<.61*PG4")
    return js


def patch_terrain(js: str) -> str:
    fname = "earth-h-k6.b64.txt" if GRID_LEVEL == 6 else "earth-h.b64.txt"
    b64 = (ASSETS / fname).read_text(encoding="ascii").strip()
    expect = 218464 if GRID_LEVEL == 6 else 54624
    assert len(b64) == expect, (fname, len(b64), expect)
    helper = (
        "var PGE=new Float32Array(0);"
        'function PGT(){if(!PGE.length){let b=atob("' + b64 + '"),u=new Uint8Array(b.length);'
        "for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);PGE=new Float32Array(u.buffer)}return PGE}"
    )
    js = must_replace(js, "function Wg(s){", helper + "function Wg(s){")

    # Replace the procedural quantile remap AND the post-processing that rewrites
    # heights (Hg flood-fill / land erosion / second Hg+Gg pass) with the real-Earth
    # height field, then recompute flow routing (Gg) on those exact heights.  Leaving
    # Hg in place raised ~5.8k real-Earth cells (and turned 113 ocean cells in the
    # South Pacific into land).
    start = js.find("let L=t.slice().sort(),P=L[Math.floor(e*.57)],F=L[Math.floor(e*.85)]-P;")
    if start < 0:
        raise SystemExit("terrain: quantile block start not found")
    soil_marker = "for(let D=0;D<e;D++){let V=0,Y=o[D];for(let k of i[D])V+=Math.abs(t[k]-t[D])"
    soil = js.find(soil_marker, start)
    if soil < 0:
        raise SystemExit("terrain: soil-pass marker not found")
    old_block = js[start:soil]
    assert "t[D]=H[V-1]+Y*(H[V]-H[V-1])" in old_block, "unexpected terrain block content"
    assert "if(r[D]>=0&&t[D]>0){let V=Math.min(.095,o[D]*.135)" in old_block, "terrain erosion block missing"
    js = js[:start] + "t.set(PGT());Gg(s);" + js[soil:]
    return js


def patch_hooks(js: str) -> str:
    return must_replace(
        js,
        "l=Mx(T);",
        "l=Mx(T),window.__pg={THREE:zn,world:r,view:u,camera:e,scene:s,group:i,renderer:n,state:T,atlas:o,f};",
    )


def extract_inline_script(html: str) -> tuple[int, int, str]:
    boot = html.find('<div id="boot">')
    if boot < 0:
        raise SystemExit("boot div not found")
    open_tag = html.find("<script>", boot)
    close_tag = html.find("</script>", open_tag)
    if open_tag < 0 or close_tag < 0:
        raise SystemExit("inline script not found")
    return open_tag + len("<script>"), close_tag, html[open_tag + len("<script>") : close_tag]


def strip_css_comments(css: str) -> str:
    return re.sub(r"/\*[\s\S]*?\*/", "", css)


def strip_js_line_comments(src: str) -> str:
    """Remove /* block */ comments and // line comments outside string literals.

    Only used on our own probe.js (no template literals, no regex containing //).
    """
    out = re.sub(r"/\*[\s\S]*?\*/", "", src)
    lines = []
    for line in out.split("\n"):
        buf = []
        quote = None
        i = 0
        n = len(line)
        while i < n:
            ch = line[i]
            if quote:
                buf.append(ch)
                if ch == "\\" and i + 1 < n:
                    buf.append(line[i + 1])
                    i += 2
                    continue
                if ch == quote:
                    quote = None
                i += 1
                continue
            if ch in ("'", '"'):
                quote = ch
                buf.append(ch)
                i += 1
                continue
            if ch == "/" and i + 1 < n and line[i + 1] == "/":
                break
            buf.append(ch)
            i += 1
        lines.append("".join(buf).rstrip())
    return "\n".join(lines)


def main() -> None:
    html = (ASSETS / "base.html").read_text(encoding="utf-8")
    # shipped artifacts carry no comments; the three.js MIT notice lives in
    # THIRD-PARTY-NOTICES.md instead of an HTML comment at the bottom.
    html = re.sub(r"<!--.*?-->", "", html, flags=re.S)
    a, b, js = extract_inline_script(html)
    js2 = js
    if GRID_LEVEL == 6:
        js2 = patch_grid6(js2)
        js2 = patch_species_density(js2)
    js2 = patch_terrain(js2)
    js2 = patch_hooks(js2)

    css = (HERE / "probe.css").read_text(encoding="utf-8") if (HERE / "probe.css").exists() else ""
    boot_css = (HERE / "boot.css").read_text(encoding="utf-8") if (HERE / "boot.css").exists() else ""
    boot_js = (HERE / "boot.js").read_text(encoding="utf-8") if (HERE / "boot.js").exists() else ""
    probe = (HERE / "probe.js").read_text(encoding="utf-8") if (HERE / "probe.js").exists() else ""
    if css:
        css = strip_css_comments(css)
        if "/*" in css:
            raise SystemExit("probe.css still has comments after stripping")
    if boot_css:
        boot_css = strip_css_comments(boot_css)
        if "/*" in boot_css:
            raise SystemExit("boot.css still has comments after stripping")
        css = css + "\n" + boot_css
    if boot_js:
        boot_js = strip_js_line_comments(boot_js)
        if "/*" in boot_js:
            raise SystemExit("boot.js still has block comments after stripping")
        if "</script" in boot_js:
            raise SystemExit("boot.js must not contain </script")
        if "__PG_BOOT_MASK__" not in boot_js:
            raise SystemExit("boot.js is missing the __PG_BOOT_MASK__ placeholder")
        mask = (ASSETS / "boot-earth.b64.txt").read_text(encoding="ascii").strip()
        if len(mask) != 5400:
            raise SystemExit(f"boot earth mask length {len(mask)} != 5400")
        boot_js = boot_js.replace("'__PG_BOOT_MASK__'", "'" + mask + "'")
        if "__PG_BOOT_MASK__" in boot_js:
            raise SystemExit("boot.js mask placeholder not replaced")
    if probe:
        probe = strip_js_line_comments(probe)
        if "/*" in probe:
            raise SystemExit("probe.js still has block comments after stripping")
        geo = (ASSETS / "geo.json").read_text(encoding="utf-8")
        if "__PG_GEO__" not in probe:
            raise SystemExit("probe.js is missing the __PG_GEO__ placeholder")
        probe = probe.replace("__PG_GEO__", geo)
        flags = (ASSETS / "flags.json").read_text(encoding="utf-8")
        if "__PG_FLAGS__" not in probe:
            raise SystemExit("probe.js is missing the __PG_FLAGS__ placeholder")
        probe = probe.replace("__PG_FLAGS__", flags)
        placenames = (ASSETS / "placenames.json").read_text(encoding="utf-8")
        if "__PG_PLACENAMES__" not in probe:
            raise SystemExit("probe.js is missing the __PG_PLACENAMES__ placeholder")
        probe = probe.replace("__PG_PLACENAMES__", placenames)
        if "</script" in probe:
            raise SystemExit("probe.js must not contain </script")

    out = html[:a] + js2 + html[b:]
    if css:
        out = out.replace("</style>", "\n" + css + "\n</style>", 1)
    if boot_js:
        old_boot = '<div id="boot"><div>洄 星</div><small>P E L A G I A</small><i></i></div>'
        new_boot = (
            '<div id="boot"><div class="pg-boot-inner">'
            '<div class="pg-boot-stage"><canvas id="pg-boot-earth" aria-hidden="true"></canvas>'
            '<canvas id="pg-boot-fx" aria-hidden="true"></canvas></div>'
            '<div class="pg-boot-brand"><span>PELAGIA</span><em><u></u><b>\u2726</b><u></u></em></div>'
            '<div class="pg-boot-load"><div class="pg-boot-meta"><span id="pg-boot-label">正在唤醒星球</span>'
            '<b id="pg-boot-pct">0%</b></div>'
            '<div class="pg-boot-track"><em id="pg-boot-bar"></em><b id="pg-boot-star">\u2726</b></div></div>'
            '</div></div>'
        )
        out = must_replace(out, old_boot, new_boot + '<script id="pg-boot">' + boot_js + "</script>")
    if probe:
        out = out.replace("</body>", '<script id="pg-probe">' + probe + "</script>\n</body>", 1)

    if re.search(r"<!--", out):
        raise SystemExit("dist/index.html still contains HTML comments")

    DIST.mkdir(parents=True, exist_ok=True)
    with open(DIST / "index.html", "w", encoding="utf-8", newline="") as f:
        f.write(out)
    print(f"wrote dist/index.html ({len(out)} chars) grid={10242 if GRID_LEVEL==5 else 40962}; js {len(js)} -> {len(js2)}")


if __name__ == "__main__":
    main()
