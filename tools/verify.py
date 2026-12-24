"""Static gates for the pelagia theme package (run before packing/release).

Checks the shipped artifact, the manifest and the public-repo hygiene rules:
  * theme.json manifest fields
  * dist/index.html: no comments, no external requests, real-Earth height field,
    probe layer hooks present, no private hostnames / node names
  * preview.png dimensions (1440x900 @2x expected when present)
  * release/theme.tar.gz member list when present
"""
from __future__ import annotations

import base64
import json
import re
import struct
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist" / "index.html"

failures: list[str] = []


def check(cond: bool, msg: str) -> None:
    if not cond:
        failures.append(msg)
        print("FAIL", msg)
    else:
        print("ok  ", msg)


def main() -> int:
    meta = json.loads((ROOT / "theme.json").read_text(encoding="utf-8"))
    for k in ("name", "short", "description", "version", "author", "url"):
        check(k in meta and isinstance(meta[k], str), f"theme.json has string field {k}")
    check(meta.get("short") == "pelagia", "theme.json short == pelagia (dir name)")
    check(re.fullmatch(r"\d+\.\d+\.\d+", meta.get("version", "")) is not None, "theme.json version is x.y.z")
    url = meta.get("url", "")
    check(url == "" or url.startswith("https://github.com/"), "theme.json url empty or a github repo")
    check("config" not in meta, "theme declares no config (zero settings)")

    check(DIST.exists(), "dist/index.html exists")
    s = DIST.read_text(encoding="utf-8")
    check(len(s) > 1_200_000, "dist/index.html is the full single-file theme")
    check("<!--" not in s, "dist has no HTML comments")
    check("/*" not in s, "dist has no block comments")
    check('id="pg-probe"' in s, "probe layer script is present")
    check("window.__pg=" in s, "app exposes window.__pg hook")
    check("t.set(PGT())" in s, "terrain generator is replaced by the real-Earth field")
    b64m = re.search(r'atob\("([A-Za-z0-9+/=]+)"\)', s)
    okb64 = bool(b64m) and len(b64m.group(1)) == 218464
    check(s.count('atob("') == 1 and okb64,
          "embedded earth height field is 40,962 x float32 (218,464 base64 chars)")
    raw = base64.b64decode(b64m.group(1)) if okb64 else b""
    hs = struct.unpack("<%df" % (len(raw) // 4), raw)
    land_n = sum(1 for x in hs if x > 0)
    check(len(hs) == 40962 and 11700 <= land_n <= 12000, f"real-Earth land cells ~29% ({land_n}/40962)")
    check(len(hs) == 40962 and hs[440] > 0.5 and hs[26862] < -1.0, "west Antarctica is land; South Pacific (24S 128.5W) is deep ocean")
    check(len(hs) == 40962 and hs[1124] > -0.1, "coastal ocean is shallow (near-coast height close to sea level)")
    check("Hg(s),Gg(s);" not in s and "t.set(PGT());Gg(s);" in s,
          "real-Earth heights applied after procedural Hg/erosion passes are removed")
    pn = json.loads((ROOT / "assets" / "placenames.json").read_text(encoding="utf-8"))
    pids = struct.unpack("<%dH" % pn["n"], base64.b64decode(pn["cellIdsB64"]))
    check(pn["names"][pids[26862]] == "太平洋", "South Pacific 24S 128.5W named 太平洋 (not 新西兰)")
    check("for(let n=0;n<6;n++){let o=function(c,l){" in s, "grid subdivided to 40,962 cells")
    check("let c=96,l=c*c,h=new Uint16Array(6*l);" in s, "voxel seed map scaled for 40,962 cells")
    check("r=new Uint32Array(s.tri.length*4)" in s, "hydro mesh indices widened to Uint32")
    check("Ji(i,1,65535)" in s and "a1=8*1024*1024" in s, "save validator / size cap raised for 40,962 cells")
    check("function PGK(n){return n>10242?10242/n:1}" in s, "species density helper PGK present")
    check(s.count("PG4=PGK(") == 5, "5 density gates installed (IS, W1, wS, Y1, sx)")
    for gate in ["e()>PG4)continue;let T=E+b*Kt/3", "ze(ee,re+3)<PG4&&c.push", "ze(w,x+809)>.26*PG4", "ze(Be,H+977)>PG4", "ze(Z,i+7)<.61*PG4"]:
        check(gate in s, f"density gate {gate[:22]!r}...")
    check("let PG4=PGK(s.n)*1.55," in s, "forest gate calibrated to 1.55x (3.0 trees per original-cell area)")

    urls = sorted(set(re.findall(r"https?://[^\s\"'<>)]+", s)))
    check(urls == ["http://www.w3.org/1999/xhtml", "http://www.w3.org/2000/svg"],
          f"only XML namespace URLs in dist ({len(urls)} URLs)")

    tokens_file = ROOT / "build" / "private-tokens.json"
    if tokens_file.exists():
        tokens = json.loads(tokens_file.read_text(encoding="utf-8"))
        for word in tokens:
            check(word not in s, f"no private/source token {word!r} in dist")
    else:
        print("skip private-token scan (build/private-tokens.json not present)")
    for ep in ["api('/me'", "api('/nodes'", "/api/ws", "/metrics?hours="]:
        check(ep in s, f"public API reference {ep} present")
    check("__PG_FLAGS__" not in s and s.count("data:image/png;base64,") >= 200, "250 flag icons embedded as data URIs")
    check("__PG_PLACENAMES__" not in s and "cellIdsB64" in s and "function patchPlaceNames(" in s, "real Earth place names table embedded + patched")
    check("function clearSelection()" in s and "btn.id === 'home'" in s, "title resets on back-to-orbit")
    check("function listSumText(" in s and "rebuildShell" in s and "pg-enter" in s, "overlay list refreshes in place without animation replay")
    check("a.id = 'pg-admin'" in s and "a.href = '/admin/'" in s and "a.target = '_blank'" in s and "pointer-events:auto}" in s, "top-bar admin button (/admin/, new tab, clickable)")
    check("id = 'pg-probes'" not in s and "pg-dash-about" not in s, "top-bar list button & overlay admin link removed")
    check("function webgl2Available()" in s and "function initNo3d()" in s and "no3dNote.id = 'pg-no3d'" in s,
          "no-WebGL 2 fallback opens the probe list overlay directly")
    check("function applyBrandTitle()" in s and "pg-bsite" in s and "function siteName()" in s and "applyBrandTitle();" in s,
          "top-left brand shows the hub site title instead of fixed 洄星 / PELAGIA")
    check("#brand .pg-bsite-box{min-width:0;max-width:min(44vw,520px,calc(100vw - 410px))}" in s,
          "long site titles stay clear of the top-right toolbar at 701px+")
    check("no3dNote.hidden = open" in s and "body.pg-no3d #space" in s, "no-WebGL fallback hides the 3D page and keeps a reopen note")
    check("if (S.no3d && no3dNote) b = no3dNote.querySelector('button');" in s and "已改用探针列表展示" in s, "no-WebGL close returns focus to the reopen note button")
    check("hasOwnProperty.call(d, 'site_name')" in s and "else if (hasSn) localStorage.removeItem(SITE_KEY)" in s,
          "cached site title clears when the hub empties site_name")
    check("S.listFilter" not in s and "(a.online && a.metrics) ? 0 : 1" in s and "fleetHealth" not in s and "pg-rail" not in s and "pg-flat" not in s,
          "1.0.1 probe list order kept; 1.1.0 fleet rail / risk filter / flat board removed")
    check("wasNode && !(opts && opts.keepSelection)" in s and "const wasDetail = S.listView === 'detail'" in s and "IC.info" in s, "deselect on closing node panel/detail card; distinct about icon")
    check("function openNodeEntry()" in s and "htmlNodes" not in s and "PANELS.nodes" not in s, "left nav item 1 opens overlay list or selected-node survey (no duplicate list)")
    check("data-detail-locate" not in s and "pg-locate" not in s and "在星球上定位" not in s and "完整详情" in s and "历史走势" not in s, "detail locate button removed; left detail button renamed")
    check("节点年鉴" not in s and "S.hist" not in s, "old chronicle panel removed")
    bootm = re.search(r"var b64 = '([A-Za-z0-9+/=]+)'", s)
    check(bool(bootm) and len(bootm.group(1)) == 5400,
          "boot land mask embedded (180x90 x 2bit = 5400 base64 chars)")
    check('id="pg-boot-earth"' in s and 'id="pg-boot-fx"' in s and 'id="pg-boot"' in s and "正在唤醒星球" in s and "即将进入轨道" in s,
          "globe boot loader markup, script and stage labels present")
    check("getContext('webgl'" in s and "precision highp float" in s and "rotY(spin) * rotZ(0.41)" in s,
          "WebGL boot globe shader (rotating lit Earth, clouds, rim, orbit rings) present")
    check("function initFallback2d" in s and "function drawSpark" in s and "CITIES" in s,
          "boot globe keeps a canvas-2D fallback and gilded city-star overlay")
    check('<div id="boot"><div>洄 星</div>' not in s and 'id="pg-boot-cells"' not in s and 'pg-boot-track' in s and 'pg-boot-brand' in s,
          "old text-only boot and pixel progress cells removed from the loading screen")
    check("function renderFleet(" in s and "id = 'pg-fleet'" in s and "pg-frow" in s and "服务器列表" in s and "SERVER LIST" in s,
          "right-hand fleet rail (server info column) present")
    check("function nodeHealth(" in s and "function fleetFilterMatch(" in s and "data-pgfleet-list" in s and "筛选服务器…" in s,
          "fleet rail cards, health dots and live filter present")
    check("data-pg-globe-toggle" not in s and "pg-globe-solo" not in s and "setGlobeSolo" not in s and "pg-solo" not in s,
          "duplicate in-rail fullscreen toggle removed; immersive view handles full-globe mode")
    check("cam.setViewOffset = function" in s and "S.globeShift" in s,
          "camera view offset shifts the globe into the left column")
    check("buildFleetRail();" in s and "pelagia:globe_solo" in s and "removeItem('pelagia:globe_solo')" in s,
          "fleet rail wired at planet boot; stale solo preference cleaned up")
    check(".pg-dash.is-detail{max-height:min(95vh,900px)}" in s and ".pg-dash-detail::-webkit-scrollbar{display:none" in s and "scrollbar-width:none" in s,
          "detail view fits desktop viewport and hides its scrollbar")
    check(".pg-fleet-list{flex:1;min-height:0;overflow-y:auto" in s and ".pg-fleet-list::-webkit-scrollbar{display:none" in s and "scrollbar-width:none" in s,
          "server list keeps wheel/touch scrolling but hides its scrollbar")
    check("function pauseGlobeAuto(" in s and "function resumeGlobeAuto(" in s and "S.autoPaused" in s and "resumeGlobeAuto();" in s,
          "globe auto-rotation pauses while focusing a node and resumes when selection clears")
    check("function openFleetDetail(" in s and "function backToFleet(" in s and "function renderRailDetail(" in s and "data-pgfleet-detail-back" in s and "pg-fdetail-body" in s,
          "master-detail: server detail opens inside the right server-list rail and returns with the back button")
    check("S.fleetDetail" in s and "pg-detail-open" in s and ".pg-fdetail-body{flex:1;min-height:0;overflow-y:auto" in s and "body.pg-detail-open.pg-split{--pg-fleet-w:" in s,
          "rail detail state widens the right column, keeps the globe visible and scrolls without a scrollbar")
    check("if (S.fleetDetail) { e.stopPropagation(); e.preventDefault(); backToFleet(); return; }" in s and "if (S.fleetDetail) { backToFleet(); return; }" in s,
          "Esc and selection clearing exit the rail detail back to the list")
    check("function shouldAutoResume(" in s and "function scheduleAutoResume(" in s and "S.autoWanted" in s and "scheduleAutoResume(420)" in s and "scheduleAutoResume(1800)" in s,
          "auto-rotation resumes after wheel zoom-out / drag end; explicit A toggle is respected")
    check("pg-fdetail-kicker" in s and "NODE PROFILE" in s and "系统读数" in s and "pg-fdetail-credit" in s and ".pg-fdetail-body [data-pgdetail-facts]::before" in s,
          "refined rail-detail design matched to theme (kicker, glass facts card, summary tiles, chart cards)")
    check(".pg-lat{margin-top:12px}" in s and ".pg-fdetail-body .pg-lat{margin-top:10px}" in s,
          "latency card spacing matches the resource tab gap below the time-range chips")
    check(re.search(r"if \(on\) \{\s+renderFleet\(true\);\s+\}", s) is not None,
          "mobile server-list drawer opens without auto-focusing the search input (no keyboard pop)")
    check("id = 'pg-status'" not in s and "#hud nav,#transport,#tools,#pg-status{display:none!important}" in s,
          "legacy HUD chrome removed (left nav, bottom transport, status pill, right tools)")
    check("id = 'pg-news'" in s and "function tickerItems(" in s and "pg-nav-badge" in s and "function updateNavBadge(" in s, "probe event ticker + alert nav badge")
    check("function clusterHealth(" in s and "hlth-bad" in s and "function detailSummaryHtml(" in s and "延迟峰值" in s and "可用率" in s, "star health dots + detail probe summary")
    check("#news{display:none!important}" in s and "sp.textContent = '生态'" in s, "original chronicle hidden; 干预 renamed 生态")
    check(".pg-summary{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 2px}" in s, "detail summary chips keep breathing room below facts grid")
    check("function cardFlow(" in s and "pg-pflow" in s and "本月流量" in s, "card traffic row under disk")
    check("Tab 探针列表" not in s and "data-pghint-tab" not in s and "e.key === 'Tab'" not in s, "Tab probe-list entry removed; details open from fleet cards")
    check("#hud #help{display:none!important}" in s and "pg-fchev" in s, "help (?) icon removed; fleet cards show an expand chevron")
    check("pg-fleet-fab" in s and "pg-mobile-fleet" in s and "data-pgfleet-close" in s, "narrow screens reach the fleet rail from a floating button")
    check("没有定位到城市，无法近地观察" in s and "pg-locate" not in s, "locate button removed from detail; no-geo dive fallback kept")
    check("function setListVisible(" in s and "aria-hidden" in s and "inert" in s and "pg-note-kb" in s and "if (S.listOpen) {" in s, "round2 QA: overlay inert/aria-hidden, modal key blocking, phone-only copy")
    check("function countryZh(" in s and "_regionZh.of(c)" in s and "读取节点失败" in s and "JSON.parse(t)" in s and "S.panel === 'nodes'" not in s, "round1 QA: friendly API errors, alerts retry state, localized country names")
    for needle, what in [
        ("function openCluster(key)", "city cluster expansion"),
        ("pg-label pg-cluster", "cluster labels"),
        ("pg-label pg-member", "fan member labels"),
        ("pg-badge", "count badge"),
        ("pg-tip", "hover member tooltip"),
        ("pg-leader", "leader lines"),
        ("EXPAND_ALT", "near-zoom auto expansion"),
        ("id = 'pg-list'", "probe list layer (no-WebGL fallback)"),
        ("pg-dash-head", "probe dashboard modal"),
        ("pg-pcard", "probe dashboard cards"),
        ("pg-dash-credit", "credit line inside the sheet"),
        ("pg-ctip", "chart hover tooltip"),
        ("function fitCanvas(", "dpr-aware chart canvas"),
        ("function netCells(", "niwatori-style carrier cells"),
        ("function htmlAlerts()", "alerts panel (expiry + instability)"),
        ("function openNodeDetail(id)", "overlay detail view"),
        ("pg-chart-grid", "detail chart grid"),
        ("function trackTransitions()", "live transition log"),
        ("pg-alert-row", "alert rows"),
        ("function nodeNet(id)", "three-carrier latency summary"),
        ("function latencySectionHtml(r)", "latency tab section"),
        ("function drawLatencyChart(cursorTs)", "latency multi-line chart"),
        ("data-detail-tab=\"lat\"", "resource/latency tabs"),
        ("data-detail-ping-retry", "latency retry button"),
        ("pg-pnet", "card latency row"),
        ("series=ping", "ping series query"),
    ]:
        check(needle in s, f"cluster UI piece present: {what}")
    for word in ["innerHTML =", "localStorage"]:
        pass  # expected in the original app + probe layer; nothing to assert here

    preview_sizes = {
        "preview.png": (2880, 1800),
        "preview-home.png": (2880, 2200),
        "preview-boot.png": (2880, 2200),
        "preview-detail.png": (2880, 2200),
        "preview-latency.png": (2880, 2200),
        "preview-mobile-list.png": (780, 1688),
        "preview-mobile-detail.png": (780, 1688),
    }
    for name, want in preview_sizes.items():
        pv = ROOT / name
        if not pv.exists():
            check(False, f"{name} exists")
            continue
        head = pv.read_bytes()[:24]
        w = int.from_bytes(head[16:20], "big")
        h = int.from_bytes(head[20:24], "big")
        check((w, h) == want, f"{name} is {want[0]}x{want[1]} (got {w}x{h})")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    for ref in sorted(set(re.findall(r'(?:src|href)="(preview[^"?#]+)', readme))):
        check((ROOT / ref).exists(), f"README image reference exists: {ref}")

    tgz = ROOT / "release" / "theme.tar.gz"
    if tgz.exists():
        with tarfile.open(tgz, "r:gz") as t:
            names = sorted(t.getnames())
        check("theme.json" in names and "LICENSE" in names and "dist/index.html" in names, "theme.tar.gz has manifest, license and dist")
        check("preview.png" in names, "theme.tar.gz carries preview.png")

    print()
    if failures:
        print(f"{len(failures)} FAIL")
        return 1
    print("ALL OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
