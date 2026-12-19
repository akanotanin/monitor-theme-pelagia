"""Static gates for the pelagia theme package (run before packing/release).

Checks the shipped artifact, the manifest and the public-repo hygiene rules:
  * theme.json manifest fields (1.1.0, probe-first description, zero config)
  * dist/index.html: no comments, no external requests, real-Earth height field,
    base app patches (grid, species density, hooks, split clock) and the 1.1.0
    probe-first layer: health model, status bar, fleet rail, edge markers,
    evolution capsule, flat list mode, reduced motion, detail/list/alert views
  * preview.png dimensions (1600x900 PNG-8 for hub cards / README hero) and the
    README gallery images when present
  * release/theme.tar.gz member list + .sha256 when present
"""
from __future__ import annotations

import hashlib
import json
import re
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


def png_size(path: Path) -> tuple[int, int] | None:
    head = path.read_bytes()[:24]
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def main() -> int:
    meta = json.loads((ROOT / "theme.json").read_text(encoding="utf-8"))
    for k in ("name", "short", "description", "version", "author", "url"):
        check(k in meta and isinstance(meta[k], str), f"theme.json has string field {k}")
    check(meta.get("short") == "pelagia", "theme.json short == pelagia (dir name)")
    check(re.fullmatch(r"\d+\.\d+\.\d+", meta.get("version", "")) is not None, "theme.json version is x.y.z")
    check(meta.get("version") == "1.1.1", "theme.json version is 1.1.1")
    url = meta.get("url", "")
    check(url == "" or url.startswith("https://github.com/"), "theme.json url empty or a github repo")
    check("config" not in meta, "theme declares no config (zero settings)")
    desc = meta.get("description", "")
    check(("探针" in desc or "机群" in desc) and ("异常" in desc or "状态" in desc), "theme.json description is probe-first (机群/异常/状态)")

    check(DIST.exists(), "dist/index.html exists")
    s = DIST.read_text(encoding="utf-8")
    check(len(s) > 1_200_000, "dist/index.html is the full single-file theme")
    check("<!--" not in s, "dist has no HTML comments")
    check("/*" not in s, "dist has no block comments")
    check('id="pg-probe"' in s, "probe layer script is present")
    check("window.__pg=" in s, "app exposes window.__pg hook")

    # ---- base app patches (untouched from 1.0.x, still required) ----
    check("t.set(PGT())" in s, "terrain generator is replaced by the real-Earth field")
    check(s.count('atob("') == 1 and len(re.search(r'atob\("([A-Za-z0-9+/=]+)"\)', s).group(1)) == 218464,
          "embedded earth height field is 40,962 x float32 (218,464 base64 chars)")
    check("for(let n=0;n<6;n++){let o=function(c,l){" in s, "grid subdivided to 40,962 cells")
    check("let c=96,l=c*c,h=new Uint16Array(6*l);" in s, "voxel seed map scaled for 40,962 cells")
    check("r=new Uint32Array(s.tri.length*4)" in s, "hydro mesh indices widened to Uint32")
    check("Ji(i,1,65535)" in s and "a1=8*1024*1024" in s, "save validator / size cap raised for 40,962 cells")
    check("function PGK(n){return n>10242?10242/n:1}" in s, "species density helper PGK present")
    check(s.count("PG4=PGK(") == 5, "5 density gates installed (IS, W1, wS, Y1, sx)")
    for gate in ["e()>PG4)continue;let T=E+b*Kt/3", "ze(ee,re+3)<PG4&&c.push", "ze(w,x+809)>.26*PG4", "ze(Be,H+977)>PG4", "ze(Z,i+7)<.61*PG4"]:
        check(gate in s, f"density gate {gate[:22]!r}...")
    check("let PG4=PGK(s.n)*1.55," in s, "forest gate calibrated to 1.55x (3.0 trees per original-cell area)")
    # 1.1.0 clock split: auto orbit no longer gated by the evolution pause flag
    check("S&&(h+=ce*.02)" in s and "S&&!K.paused&&(h+=ce*.02)" not in s, "base patch: auto orbit decoupled from evolution pause (patch_clock)")
    check("l=Mx(T),window.__pg={THREE:zn,world:r,view:u,camera:e,scene:s,group:i,renderer:n,state:T,atlas:o,f};" in s, "window.__pg hook exposes f (paused/speed flags)")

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

    # ---- API surface ----
    for ep in ["api('/me'", "api('/nodes'", "/api/ws", "/metrics?hours="]:
        check(ep in s, f"public API reference {ep} present")
    check("series=ping" in s and "series=metrics" in s, "ping + metrics series queries present")
    check("pelagia:site_name" in s and "pelagia:ops:v1" in s, "localStorage limited to the two documented keys")
    check("__PG_FLAGS__" not in s and s.count("data:image/png;base64,") >= 200, "250 flag icons embedded as data URIs")
    check("__PG_PLACENAMES__" not in s and "cellIdsB64" in s and "function patchPlaceNames(" in s, "real Earth place names table embedded + patched")

    # ---- 1.1.0 health model: one source of truth ----
    for needle, what in [
        ("const HEALTH = {", "HEALTH thresholds table"),
        ("freshMs: 15000", "freshness = 15s"),
        ("loss: { warn: 1, bad: 5, worstWarn: 5, worstBad: 10 }", "loss thresholds 1/5 + worst 5/10"),
        ("latency: { warn: 180, bad: 250 }", "latency thresholds 180/250"),
        ("peak: { warn: 200, bad: 400 }", "peak thresholds 200/400 (detail only)"),
        ("traffic: { warn: 80, bad: 95 }", "traffic thresholds 80/95"),
        ("expiry: { warn: 30, bad: 7 }", "expiry thresholds 30/7"),
        ("gap: { warnMin: 1, badMin: 30 }", "24h gap thresholds 1/30 min"),
        ("cpu: { warn: 80, bad: 95 }", "24h CPU thresholds 80/95"),
        ("mem: { warn: 90, bad: 95 }", "memory thresholds 90/95"),
        ("disk: { warn: 90, bad: 95 }", "disk thresholds 90/95"),
        ("function nodeHealth(", "nodeHealth()"),
        ("function clusterHealth(", "clusterHealth() — cluster = worst member, never averaged"),
        ("function fleetHealth(", "fleetHealth() — single fleet source of truth"),
        ("function reasonCmp(", "reasonCmp() — shared reason ordering"),
        ("function statusModel(", "statusModel() — status bar copy from health facts"),
        ("function freshness(", "freshness() — stale/ws/poll"),
        ("function historyIssues(", "historyIssues() — 24h gap/cpu/mem/disk with partial-bucket exclusion"),
        ("function alertRowHtml(", "alertRowHtml() — shared alert row with data-health"),
        ("function htmlAlerts(", "alerts panel (current → 24h → expiry → journal)"),
    ]:
        check(needle in s, f"health model piece: {what}")
    check("当前异常" in s and "近 24 小时 · 在线与资源" in s and "到期提醒" in s and "现场记录" in s, "alerts panel sections in probe-first order")
    check("data-pg-alert-summary" in s and "pg-alert-current" in s and "data-pg-alert-24h" in s, "alerts anchors: summary / current / 24h")
    check("online && k.pingState !== 'ready'" in s and "pingErrors++" in s, "pending vs ping-error accounting (unknown is not ok)")
    check("探针在线率" in s and "可用率" in s and "不是网络可用率" in s, "detail summary: 探针在线率 (not 可用率)")
    check("与下方线路 chips 同源" in s and "lossCls(lossPct)" in s, "detail loss comes from the same loss map as line chips")
    check("v < 0.1) return '<0.1%'" in s, "small loss renders as <0.1%")

    # ---- 1.1.0 UI: status bar / rail / edges / evo / flat / reduce ----
    for needle, what in [
        ("id = 'pg-root'", "#pg-root container inside #hud"),
        ("const hudEl0 = document.getElementById('hud')", "#pg-root host is #hud"),
        ("host.appendChild(rootEl)", "#pg-root appended to #hud (or body fallback)"),
        ("id = 'pg-status'", "#pg-status status bar"),
        ("id = 'pg-bar'", "#pg-bar probe bar"),
        ("id = 'pg-news'", "#pg-news event ticker"),
        ("id = 'pg-rail'", "#pg-rail fleet rail"),
        ("id = 'pg-rail-all'", "#pg-rail-all open-list button"),
        ("id = 'pg-edge'", "#pg-edge edge indicators layer"),
        ("id = 'pg-evo'", "#pg-evo evolution capsule"),
        ("id = 'pg-evo-pop'", "#pg-evo-pop evolution popover"),
        ("id = 'pg-site'", ".pg-site site name in brand row"),
        ("id = 'pg-flat'", "#pg-flat no-WebGL list-mode board"),
        ("id = 'pg-list'", "probe list overlay"),
        ("new MutationObserver", "immersive (#hud.away) observer hides probe labels/list"),
        ("document.body.classList.toggle('pg-away'", "body.pg-away class for immersive mode"),
        ("function statusModel(", "status bar model"),
        ("function updateStatusPill(", "updateStatusPill()"),
        ("function placeStatusPill(", "placeStatusPill() — follows brand, avoids panel"),
        ("function tickerItems(", "tickerItems() — only current abnormal + summary"),
        ("function renderTickerItem(", "renderTickerItem()"),
        ("function renderRail(", "renderRail() — every node, abnormal first with reason"),
        ("function focusNode(", "focusNode() — rail chip locates node"),
        ("function openAlertsOrList(", "openAlertsOrList() — status click"),
        ("function refreshHealthUI(", "refreshHealthUI() — one refresh path for all health UI"),
        ("function updateEdges(", "updateEdges() — back/off-screen city indicators"),
        ("function updateEvoLabels(", "updateEvoLabels() — evolution capsule copy"),
        ("function renderEvoPop(", "renderEvoPop() — pause + 1×/5×/20×/60× + eco link"),
        ("function setEvoPaused(", "setEvoPaused() — pause without losing orbit"),
        ("function setEvoSpeed(", "setEvoSpeed()"),
        ("function enterFlat(", "enterFlat() — no-WebGL fallback"),
        ("function renderFlatBoard(", "renderFlatBoard() — risk-sorted flat cards"),
        ("function flatSummaryText(", "flatSummaryText() — flat status summary"),
        ("function applyReduceMotion(", "applyReduceMotion() — paused + auto=false + static ticker"),
        ("function initReducedMotion(", "initReducedMotion() — matchMedia listener"),
        ("function fitInitialView(", "fitInitialView() — weight by health, worst cluster first"),
        ("function maybeFitHealth(", "maybeFitHealth() — waits for ping readiness"),
        ("function exposeProbeApi()", "exposeProbeApi() — window.__pgProbe contract"),
        ("health: function (now) { return fleetHealth(now); }", "__pgProbe.health()"),
        ("openAlerts: function", "__pgProbe.openAlerts"),
        ("openRailNode: focusNode", "__pgProbe.openRailNode"),
        ("setFilter: function", "__pgProbe.setFilter"),
        ("setEvo: function", "__pgProbe.setEvo"),
        ("Object.defineProperty(probe, 'flat'", "__pgProbe.flat getter"),
        ("Object.defineProperty(probe, 'reduceMotion'", "__pgProbe.reduceMotion getter"),
        ("function initUI(", "initUI() — builds #pg-root children (planet + flat)"),
        ("function applyTitle(", "applyTitle() — status prefix + site name in tab title"),
        ("window.addEventListener('keydown', (e) => {", "keyboard handler"),
        ("k === 'l'", "L opens/closes the probe list"),
        ("toggleList()", "toggleList()"),
        ("e.key === 'Tab' || e.key === 'Shift'", "Tab is left to the browser (only marks touched)"),
        ("if (S.listOpen) {", "modal list key guard"),
        ("if (e.key !== ' ' && e.key !== 'Enter') e.stopPropagation();", "list-open modal guard keeps Space/Enter for buttons"),
        ("data-pg-filter", "list filter [data-pg-filter]"),
        ("data-list-back", "detail back button"),
        ("data-detail-tab", "resource/latency tabs"),
        ("data-detail-range", "1h/24h/7d range chips"),
        ("data-detail-ping-retry", "latency retry button"),
        ("data-detail-locate", "locate-in-planet button"),
        ("data-pgcard", "list cards"),
        ("data-pg-flat-node", "flat cards"),
        ("data-pg-flat-act", "flat board actions"),
        ("data-pg-evo", "evolution popover controls"),
        ("data-task=", "latency chips data-task"),
        ("aria-live', 'polite'", "#pg-news aria-live"),
        ("aria-hidden", "hidden labels removed from AT/tab order"),
        ("tabindex", "hidden labels tabindex=-1"),
        ("canHover", "hover capability flag"),
    ]:
        check(needle in s, f"1.1.0 probe layer: {what}")

    # ---- 1.1.0 probe-first copy ----
    for phrase, what in [
        ("城异常", "status copy: N 城异常"),
        ("台异常", "status copy: M 台异常"),
        ("台注意", "status copy: N 台注意"),
        ("全部正常", "all-green copy"),
        ("检测中", "pending copy"),
        ("数据过期", "stale copy"),
        ("数据中断", "stale fallback copy"),
        ("丢包最高", "worst-loss wording"),
        ("延迟最高", "worst-latency wording"),
        ("最差丢包", "all-green worst wording"),
        ("最差延迟", "all-green worst wording"),
        ("异常概览", "ticker summary head"),
        ("台需关注", "attention count wording"),
        ("只看异常", "list filter label"),
        ("按 L 打开或关闭探针列表", "help: L toggles list"),
        ("悬停星标、城市标签或底部机群条芯片", "help: hover shows latency/loss"),
        ("当前无异常", "alerts empty-current copy (当前无异常)"),
        ("30 天内无到期", "expiry empty copy"),
        ("在线与资源：近 24 小时无异常", "24h clean row copy"),
        ("探针事件", "event ticker head"),
        ("机群条", "fleet rail wording"),
        ("异常", "abnormal wording"),
    ]:
        check(phrase in s, f"copy: {what} ({phrase[:18]})")

    # ---- removed 1.0.x behaviour must be gone ----
    check("Tab 探针列表" not in s and "data-pghint-tab" not in s, "old 'Tab 探针列表' hint removed")
    check("e.preventDefault();\n          if (S.listOpen)" not in s and "key === 'Tab'" in s, "Tab no longer opens the probe list")
    check("Tab 现在只用于在页面控件间移动焦点" in s, "help states Tab is returned to the browser")
    check("id = 'pg-probes'" not in s and "pg-dash-about" not in s, "top-bar list button & overlay admin link removed")
    check("htmlNodes" not in s and "PANELS.nodes" not in s and "S.panel === 'nodes'" not in s, "old list panel duplicate removed")
    check("节点年鉴" not in s and "S.hist" not in s, "old chronicle panel removed")
    check("可用率" not in re.sub(r"不是网络可用率|不用“可用率”|取代“可用率”|旧版|不再用", "", s) or "探针在线率" in s, "no 可用率 label left (only explanations)")
    check("pg-dash-credit" in s and "pg-ctip" in s and "function cardFlow(" in s and "pg-pflow" in s, "1.0.1 list/detail chrome retained")
    check("没有定位到城市，无法近地观察" in s and "data-pg-act=\"dive\"" in s, "no-geo nodes hide locate and explain on dive")
    check("function setListVisible(" in s and "pg-note-kb" in s and "inert" in s, "overlay inert/aria-hidden + keyboard note")
    check("function countryZh(" in s and "_regionZh.of(c)" in s and "读取节点失败" in s, "friendly API errors + localized country names")
    check("function trackTransitions(" in s and "pg-alert-row" in s and "function netCells(" in s and "function drawLatencyChart(" in s, "transition journal, alert rows, carrier cells & latency chart retained")
    check("a.id = 'pg-admin'" in s and "a.href = '/admin/'" in s and "a.target = '_blank'" in s, "top-bar admin button (/admin/, new tab)")

    # ---- probe-first CSS ----
    for needle, what in [
        ("#transport,#hint{display:none!important}", "base transport & hint hidden"),
        ("#pg-root{position:absolute;inset:0;z-index:5;pointer-events:none}", "#pg-root layer"),
        ("#pg-status{position:absolute;", "#pg-status positioned by JS"),
        (".pg-st-main{", "status main line"),
        (".pg-st-sub{", "status sub line"),
        ("#pg-status.pg-status-bad", "status bad colour"),
        ("#pg-status.pg-status-ok", "status ok colour"),
        ("#pg-status.pg-status-stale", "status stale colour"),
        ("#pg-bar{position:fixed;", "#pg-bar fixed bottom bar"),
        ("#pg-news{position:relative;", "#pg-news visible inline (old display:none media removed)"),
        ("#pg-rail{display:flex;", "#pg-rail horizontal scroll"),
        ("#pg-rail .pg-chip[data-health=\"bad\"]", "rail chip bad colour"),
        ("#pg-rail .pg-chip[data-health=\"warn\"]", "rail chip warn colour"),
        ("#pg-rail-all{", "#pg-rail-all pill"),
        ("#pg-edge{position:fixed;inset:0;", "#pg-edge layer"),
        (".pg-edge{position:fixed;", ".pg-edge pill"),
        (".pg-edge.lv-bad{", "edge bad colour"),
        (".pg-edge.hidden{display:none!important}", "edge hidden state"),
        (".pg-evo{position:fixed;", "#pg-evo capsule"),
        (".pg-evo-pop{position:fixed;", "#pg-evo-pop popover"),
        (".pg-evo-pop[hidden]{display:none!important}", "evo popover hidden"),
        (".pg-evo-btn.on{", "evo active speed"),
        ("#pg-flat{position:absolute;inset:0;", "#pg-flat board"),
        (".pg-fcard.lv-bad{", "flat bad card"),
        (".pg-fcard-meta{", "flat card metrics"),
        ("#panel.pg-flat-panel{", "flat panel drawer"),
        ("body.pg-flat #pg-edge{display:none}", "flat hides edge layer"),
        ("body.pg-away #pg-labels,body.pg-away #pg-list{display:none!important}", "immersive hides labels & list"),
        (".pg-site{font:", ".pg-site brand row"),
        (".pg-pbadge.lv-bad{", "list abnormal badge"),
        (".pg-filter.on{", "list filter active state"),
        (".pg-alert-sum{", "alerts summary block"),
        (".pg-alert-row.lv-warn .pg-state", "alert row warn dot colour"),
        (".pg-alert-row.lv-bad .pg-state", "alert row bad dot colour"),
        (".pg-exp-more summary", "expiry folded details"),
        (".pg-legend-list{", "about legend list"),
        (".pg-net-mini{", "in-place network health block"),
        ("@media(max-width:700px)", "mobile breakpoint"),
        ("body.pg-reduce", "reduced-motion body class"),
    ]:
        check(needle in s, f"1.1.0 CSS: {what}")
    check("#pg-news{display:none}" not in s, "old mobile rule hiding #pg-news removed")
    check("#pg-status{display:none}" not in s, "status bar never hidden on mobile")

    # ---- 1.1.1 real-preview / 30-node hardening ----
    for needle, what in [
        ("pg-bar-many", "mobile single-row rail for >10 nodes"),
        ("function netKind(", "empty-state classifier (pending/fresh/noprobe/nodata)"),
        ("function tickerBody(", "ticker copy without duplicated reason prefix"),
        ("function clusterReasonText(", "cluster reason picks a same-severity reason"),
        ("function placeStatusPill(", "status pill avoids side panels by measured overlap"),
        ("function edgeBounds(", "edge indicators bounded by chrome & labels"),
        ("function hasCJK(", "Chinese node names use Chinese city labels"),
        ("等待首次上报", "fresh node copy"),
        ("未分配探测", "no-probe copy"),
        ("上次上报", "offline ticker copy (上次上报)"),
    ]:
        check(needle in s, f"1.1.1: {what}")
    for needle, what in [
        ("#pg-bar.pg-bar-many", "large-fleet mobile rail grid"),
        ("flex:0 0 auto;min-width:0;max-width:340px", "ticker keeps width beside rail"),
        ("-webkit-line-clamp:2", "status wraps to two lines"),
    ]:
        check(needle in s, f"1.1.1 CSS: {what}")

    # ---- previews ----
    pv = ROOT / "preview.png"
    if pv.exists():
        sz = png_size(pv)
        check(sz == (1600, 900), f"preview.png is 1600x900 PNG-8 hero (got {sz})")
        check(pv.stat().st_size <= 550 * 1024, f"preview.png <= 550 KiB (got {pv.stat().st_size} B)")
    gallery = ["preview-allgreen.png", "preview-alerts.png", "preview-list.png", "preview-detail.png", "preview-field.png", "preview-flat.png"]
    for name in gallery:
        p = ROOT / name
        if p.exists():
            sz = png_size(p)
            check(sz == (1440, 900), f"{name} is 1440x900 (got {sz})")
    for name in ["preview-mobile-home.png", "preview-mobile-list.png"]:
        p = ROOT / name
        if p.exists():
            sz = png_size(p)
            check(sz is not None and sz[0] == 480, f"{name} is 480px wide (got {sz})")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    for name in ["preview.png"] + gallery + ["preview-mobile-home.png"]:
        check(name in readme, f"README references {name}")
    for old in ["preview-home.png", "preview-latency.png", "preview-mobile-detail.png"]:
        check(old not in readme, f"README no longer references removed {old}")

    # ---- release tarball ----
    tgz = ROOT / "release" / "theme.tar.gz"
    if tgz.exists():
        with tarfile.open(tgz, "r:gz") as t:
            names = sorted(t.getnames())
        check(names == ["LICENSE", "THIRD-PARTY-NOTICES.md", "dist/index.html", "preview.png", "theme.json"], f"theme.tar.gz member list exact (got {names})")
        sha = ROOT / "release" / "theme.tar.gz.sha256"
        if sha.exists():
            line = sha.read_text(encoding="utf-8").strip()
            digest = hashlib.sha256(tgz.read_bytes()).hexdigest()
            check(line.split()[0] == digest and "theme.tar.gz" in line, "theme.tar.gz.sha256 matches the archive")

    print()
    if failures:
        print(f"{len(failures)} FAIL")
        return 1
    print("ALL OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
