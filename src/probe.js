/* ============================================================
 * 洄星 · PELAGIA — Monitor probe layer
 *  - nodes on the real Earth: 3D beacons + labels
 *  - panels: 节点 / 节点观测 / 预警 / 设置 / 观测手册
 *  - data: /api/me, /api/nodes, /api/ws, /api/nodes/:id/metrics
 * Appended after the (patched) 洄星 app script; relies on window.__pg.
 * ============================================================ */
(() => {
  'use strict';

  const GEO = __PG_GEO__;
  const FLAGS = __PG_FLAGS__;
  const PLACE_NAMES = __PG_PLACENAMES__;
  const SITE_KEY = 'pelagia:site_name';

  /* ---------------- format helpers ---------------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  const isNum = (v) => typeof v === 'number' && isFinite(v) && v >= 0;

  function fmtBytes(n, base) {
    base = base || 1024;
    if (!isNum(n)) return '—';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = n, i = 0;
    while (v >= base && i < u.length - 1) { v /= base; i++; }
    return (i === 0 ? String(Math.round(v)) : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + u[i];
  }
  function fmtRate(n) { return isNum(n) ? fmtBytes(n) + '/s' : '—'; }
  function pctOf(a, b) { return (isNum(a) && isNum(b) && b > 0) ? Math.max(0, Math.min(100, Math.round(a / b * 100))) : null; }
  function fmtPct(a, b) { const p = pctOf(a, b); return p == null ? '—' : p + '%'; }
  function fmtUptime(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return '—';
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    return d > 0 ? d + ' 天 ' + h + ' 小时' : h > 0 ? h + ' 小时 ' + m + ' 分' : m + ' 分';
  }
  function fmtAgo(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '—';
    if (sec < 60) return Math.round(sec) + ' 秒';
    if (sec < 3600) return Math.round(sec / 60) + ' 分钟';
    if (sec < 86400) return Math.round(sec / 3600) + ' 小时';
    return Math.round(sec / 86400) + ' 天';
  }
  function osShort(os) {
    return String(os || '').replace(/\s*\(.*$/, '').replace('GNU/Linux ', '').trim() || '未知系统';
  }
  function fmtClock(ts) { const d = new Date(ts * 1000); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fmtDayClock(ts) { const d = new Date(ts * 1000); return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function histStepMin(pts) {
    if (!pts || pts.length < 2) return 1;
    const dt = pts[pts.length - 1].ts - pts[pts.length - 2].ts;
    return dt > 0 ? Math.round(dt / 60) : 1;
  }
  function fmtStep(pts) {
    const m = histStepMin(pts);
    return m >= 60 ? (m % 60 === 0 ? (m / 60) + ' 小时' : m + ' 分钟') : m + ' 分钟';
  }

  /* ---------------- icons (inline, same stroke language as the app) ---------------- */
  const svg = (d, size) => '<svg width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const IC = {
    pin: svg('<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z"/><circle cx="12" cy="10" r="2.4"/>', 17),
    spark: svg('<path d="M12 3v3.6M12 17.4V21M3 12h3.6M17.4 12H21M5.6 5.6l2.5 2.5M15.9 15.9l2.5 2.5M18.4 5.6l-2.5 2.5M8.1 15.9l-2.5 2.5"/>', 16),
    radar: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><path d="M12 12l6-6"/>', 17),
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.02A1.7 1.7 0 0 0 10.1 3.5V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.02a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03Z"/>', 22),
    info: svg('<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5"/><path d="M12 7.7v.2"/>', 22),
  };

  /* ---------------- geodata: node -> lat/lon + place name ---------------- */
  const CITY_RULES = GEO.cities.map((c) => {
    try { return [new RegExp(c.re, c.flags), c.ll, c.name]; } catch (e) { return null; }
  }).filter(Boolean);

  function cityHint(node) {
    const text = [node.name, node.group].filter(Boolean).join(' ');
    for (const h of CITY_RULES) if (h[0].test(text)) return { ll: h[1], name: h[2] };
    return null;
  }
  let _regionZh = null;
  function countryZh(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!c) return '';
    if (c === 'HK') return '中国香港';
    if (c === 'MO') return '中国澳门';
    try {
      if (_regionZh === null) _regionZh = (typeof Intl !== 'undefined' && Intl.DisplayNames) ? new Intl.DisplayNames(['zh-CN'], { type: 'region' }) : false;
      if (_regionZh) {
        const v = _regionZh.of(c);
        if (v && v !== c && v !== '未知地区') return v;
      }
    } catch (e) { /* older browser: fall back below */ }
    return GEO.countryName[c] || '';
  }
  function regionOf(node) {
    const code = String(node.country || '').trim().toUpperCase();
    const hint = cityHint(node);
    const base = (hint && hint.ll) || GEO.countryLL[code];
    if (!base) return null;
    const city = (hint && hint.name) || GEO.countryCityFallback[code] || '';
    const label = city || countryZh(code) || code || '未知位置';
    return { code: code, city: city, label: label, base: base };
  }
  function dirFromLL(lon, lat) {
    const l = lon * Math.PI / 180, b = lat * Math.PI / 180;
    return { x: Math.cos(b) * Math.sin(l), y: Math.sin(b), z: Math.cos(b) * Math.cos(l) };
  }

  /* ---------------- state ---------------- */
  const S = {
    pg: null,
    nodes: [],
    loaded: false,
    error: '',
    updatedAt: 0,
    me: null,
    selected: null,
    panel: '',
    hover: null,      // cluster key under the pointer (canvas or label)
    hoverNode: null,  // fan member node id under the pointer
    press: null,
    mouse: null,
    clusters: new Map(), // region key -> cluster record (one star per city)
    members: new Map(),  // node id -> fan member record (nodes of multi-node cities)
    expandedCluster: '',
    cityKey: '',
    tipKey: '',
    tipStamp: -1,
    listView: 'list',
    detail: { nodeId: null, hours: 24, points: 240, tab: 'res', data: null, status: 'idle', error: '', reqId: 0, ping: null, pingReq: 0 },
    pingByNode: {},
    pingReq: 0,
    pingAt: 0,
    pingBusy: false,
    latHi: null,
    netCache: null,
    lastCardId: null,
    detailSig: '',
    detailFactsSig: '',
    ops: { status: 'idle', at: 0, byId: {}, error: '', failed: 0, reqId: 0 },
    transitions: [],
    onlineMap: {},
    focused: false,
    wsOpen: false,
    viewFitted: false,
    touched: false,
    listOpen: false,
    listSig: '',
    no3d: false,
  };

  let PG = null;
  let T3 = null;
  let labelsEl = null;
  let linesSvg = null;
  let tipEl = null;
  let listEl = null;
  let probeGroup = null;
  let statusEl = null;
  let newsEl = null;
  let no3dNote = null;
  const TICKER = { items: [], idx: 0, cur: null, key: '' };
  const shared = {};

  /* ---------------- data layer ---------------- */
  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  async function api(path, timeout, init) {
    timeout = timeout || 12000;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      let res;
      try {
        res = await fetch('/api' + path, Object.assign({}, init || {}, { signal: ctrl.signal }));
      } catch (e) {
        throw new ApiError(0, '网络错误');
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const t = body.trim();
        let msg = '';
        if (t && t.length <= 400 && t.charAt(0) !== '<') {
          if (t.charAt(0) === '{' || t.charAt(0) === '[') {
            try {
              const j = JSON.parse(t);
              const raw = j && !Array.isArray(j) ? (j.error != null ? j.error : (j.message != null ? j.message : j.msg)) : '';
              if (typeof raw === 'string' && raw.trim()) msg = raw.trim().slice(0, 120);
            } catch (e2) { /* not JSON: fall back to HTTP status */ }
          } else {
            msg = t.slice(0, 120);
          }
        }
        if (!msg) msg = '请求失败（HTTP ' + res.status + '）';
        throw new ApiError(res.status, msg);
      }
      return res.status === 204 ? undefined : await res.json();
    } catch (e) {
      if (e && e.name === 'AbortError') throw new ApiError(0, '请求超时（' + Math.round(timeout / 1000) + ' 秒）');
      throw e instanceof ApiError ? e : new ApiError(0, '网络错误');
    } finally {
      clearTimeout(timer);
    }
  }

  function safeNodes(raw) {
    const core = ['uptime', 'cpu', 'mem_total', 'mem_used', 'disk_total', 'disk_used', 'net_rx', 'net_tx', 'total_rx', 'total_tx', 'month_rx', 'month_tx'];
    const opt = ['swap_total', 'swap_used', 'tcp', 'udp', 'procs'];
    const str = (v) => (typeof v === 'string' ? v : '');
    const strs = ['name', 'country', 'group', 'os', 'kernel', 'arch', 'virt', 'cpu_name', 'currency', 'billing_cycle', 'traffic_mode', 'agent_version', 'month_start', 'expires_at', 'public_remark', 'remark'];
    return (Array.isArray(raw) ? raw : [])
      .filter((n) => n && typeof n === 'object' && !Array.isArray(n))
      .map((n) => {
        const o = Object.assign({}, n);
        for (const k of strs) o[k] = str(o[k]);
        o.name = o.name || ('节点 ' + (o.id != null ? o.id : '?'));
        const m = o.metrics;
        if (m && typeof m === 'object') {
          const ok = core.every((k) => isNum(m[k])) && Array.isArray(m.load) && m.load.length === 3 && m.load.every(isNum);
          if (!ok) o.metrics = null;
          else {
            const mm = Object.assign({}, m);
            for (const k of opt) if (!isNum(mm[k])) mm[k] = null;
            o.metrics = mm;
          }
        } else o.metrics = null;
        return o;
      });
  }

  function nodeById(id) {
    for (const n of S.nodes) if (String(n.id) === String(id)) return n;
    return null;
  }

  function applyNodes(list) {
    S.nodes = safeNodes(list);
    S.loaded = true;
    S.error = '';
    S.updatedAt = Date.now();
    onNodesChanged();
  }

  function startLive() {
    let socket = null, poll = null, retry = null, beat = null, disposed = false;
    let visible = document.visibilityState !== 'hidden';
    let lastFrame = 0, connectingAt = 0, dataSeq = 0, inflight = null;
    const STALE_MS = 15000, CONNECT_MS = 10000;

    refreshMe();

    const receive = (list) => {
      if (!Array.isArray(list)) return false;
      let safe;
      try { safe = safeNodes(list); } catch (e) { return false; }
      dataSeq += 1;
      if (!disposed) {
        S.nodes = safe;
        S.loaded = true;
        S.error = '';
        S.updatedAt = Date.now();
        onNodesChanged();
      }
      return true;
    };

    const fetchOnce = () => {
      if (inflight) return inflight;
      const startedAt = dataSeq;
      inflight = api('/nodes').then((d) => {
        if (disposed || dataSeq !== startedAt) return;
        if (!d || !Array.isArray(d.nodes)) throw new ApiError(0, '节点数据格式不对');
        if (!receive(d.nodes)) throw new ApiError(0, '节点数据格式不对');
      }).catch((e) => {
        if (disposed || dataSeq !== startedAt) return;
        S.error = (e && e.message) || '读取失败';
        if (e instanceof ApiError && e.status === 401) S.error = '探针未公开节点列表';
        onNodesChanged();
      }).finally(() => { inflight = null; });
      return inflight;
    };

    const startFallback = () => {
      if (!poll) {
        fetchOnce();
        poll = setInterval(fetchOnce, 5000);
      }
      if (!retry) retry = setTimeout(() => { retry = null; connect(); }, 5000);
    };

    const connect = () => {
      if (socket && typeof WebSocket !== 'undefined' && socket.readyState !== WebSocket.CLOSED) {
        try { socket.close(); } catch (e) { /* ignore */ }
      }
      let ws;
      try {
        ws = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/api/ws');
      } catch (e) { startFallback(); return; }
      socket = ws;
      lastFrame = Date.now();
      connectingAt = Date.now();
      ws.onopen = () => {
        if (socket !== ws) return;
        connectingAt = 0; lastFrame = Date.now();
        if (!S.wsOpen) { S.wsOpen = true; if (S.panel === 'about') renderPanel(false); renderList(false); updateStatusPill(); }
      };
      ws.onmessage = (ev) => {
        if (socket !== ws) return;
        let frame = null;
        try { frame = JSON.parse(ev.data); } catch (e) { fetchOnce(); return; }
        if (!frame || !receive(frame.nodes)) return;
        lastFrame = Date.now();
        if (poll) { clearInterval(poll); poll = null; }
      };
      ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
      ws.onclose = () => {
        if (socket !== ws) return;
        if (S.wsOpen) { S.wsOpen = false; if (S.panel === 'about') renderPanel(false); renderList(false); updateStatusPill(); }
        if (disposed || !visible) return;
        startFallback();
      };
    };

    const checkStale = () => {
      if (disposed || !visible || typeof WebSocket === 'undefined') return;
      if (socket && socket.readyState === WebSocket.CONNECTING) {
        if (Date.now() - connectingAt <= CONNECT_MS) return;
        try { socket.close(); } catch (e) { /* ignore */ }
        socket = null;
        startFallback();
        return;
      }
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastFrame <= STALE_MS) return;
      try { socket.close(); } catch (e) { /* ignore */ }
      socket = null;
      startFallback();
    };

    const onVisibility = () => {
      const next = document.visibilityState !== 'hidden';
      if (next === visible) return;
      visible = next;
      if (visible) {
        fetchOnce();
        if (!socket || socket.readyState > WebSocket.OPEN) connect();
      } else {
        try { socket && socket.close(); } catch (e) { /* ignore */ }
        if (poll) { clearInterval(poll); poll = null; }
        if (retry) { clearTimeout(retry); retry = null; }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    beat = setInterval(checkStale, 5000);
    if (visible) { fetchOnce(); connect(); } else { fetchOnce(); }
  }

  async function refreshMe() {
    try {
      const d = await api('/me', 12000);
      if (d && typeof d === 'object') {
        S.me = d;
        const hasSn = Object.prototype.hasOwnProperty.call(d, 'site_name');
        const sn = hasSn && d.site_name != null ? String(d.site_name).trim() : '';
        try {
          if (sn) localStorage.setItem(SITE_KEY, sn);
          else if (hasSn) localStorage.removeItem(SITE_KEY);
        } catch (e) { /* ignore */ }
      }
    } catch (e) { /* /api/me is a nicety; the page works without it */ }
    applyTitle();
    applyBrandTitle();
    if (S.panel === 'about' || S.panel === 'help') renderPanel(false);
  }

  function patchPlaceNames(pg) {
    try {
      const atlas = pg && pg.atlas;
      if (!atlas || typeof atlas.place !== 'function' || !PLACE_NAMES || !PLACE_NAMES.names) return;
      const orig = atlas.place.bind(atlas);
      const names = PLACE_NAMES.names;
      const bin = atob(PLACE_NAMES.cellIdsB64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const ids = new Uint16Array(u8.buffer, 0, bin.length >> 1);
      atlas.place = function (cell) {
        const c = typeof cell === 'number' ? (cell | 0) : -1;
        if (c >= 0 && c < ids.length) {
          const nm = names[ids[c]];
          if (nm) return nm;
        }
        return orig(cell);
      };
    } catch (e) { /* keep the procedural names */ }
  }

  function siteName() {
    const fromMe = S.me && S.me.site_name ? String(S.me.site_name).trim() : '';
    if (fromMe) return fromMe;
    try { return String(localStorage.getItem(SITE_KEY) || '').trim(); } catch (e) { return ''; }
  }

  function applyTitle() {
    const site = siteName();
    const node = S.selected != null ? nodeById(S.selected) : null;
    const parts = [];
    if (node) parts.push(node.name);
    if (site) parts.push(site);
    document.title = parts.length ? parts.join(' · ') : '洄星 · PELAGIA';
  }

  /** Top-left brand text is the site title set in the hub (falls back to 洄星). */
  function applyBrandTitle() {
    const brand = document.getElementById('brand');
    if (!brand) return;
    const h1 = brand.querySelector('h1');
    if (!h1) return;
    const small = brand.querySelector('small');
    if (small && small.parentNode) small.parentNode.removeChild(small);
    const box = h1.parentElement;
    if (box && box !== brand) box.classList.add('pg-bsite-box');
    h1.classList.add('pg-bsite');
    const title = siteName() || '洄星';
    if (h1.textContent !== title) h1.textContent = title;
    h1.title = title;
    placeStatusPill();
  }

  /* ---------------- 3D beacons ---------------- */
  function makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.22, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.14)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const t = new T3.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function makeSparkTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    // four-point sparkle: two thin lens shapes + a hot core.
    // a baked dark halo keeps the star readable over bright clouds and snow.
    g.translate(64, 64);
    function star(fill, stroke, lineWidth, scale) {
      g.save();
      g.scale(scale, scale);
      g.fillStyle = fill;
      g.strokeStyle = stroke || 'rgba(0,0,0,0)';
      g.lineWidth = lineWidth || 0;
      g.lineJoin = 'round';
      for (let i = 0; i < 2; i++) {
        g.save();
        g.rotate(i * Math.PI / 2);
        g.beginPath();
        g.moveTo(0, -58);
        g.quadraticCurveTo(8, -9, 0, 0);
        g.quadraticCurveTo(-8, -9, 0, -58);
        g.moveTo(0, 58);
        g.quadraticCurveTo(8, 9, 0, 0);
        g.quadraticCurveTo(-8, 9, 0, 58);
        g.fill();
        if (lineWidth) g.stroke();
        g.restore();
      }
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, 20);
      grad.addColorStop(0, fill);
      grad.addColorStop(0.45, fill);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(0, 0, 20, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    // soft dark rim, then warm gold and a nearly-white core
    star('rgba(4,10,20,0.62)', 'rgba(4,10,20,0.62)', 7, 1.04);
    star('rgba(255,220,150,0.98)', 'rgba(255,214,138,0.9)', 2.5, 1.0);
    star('rgba(255,248,224,1)', 'rgba(0,0,0,0)', 0, 0.52);
    const t = new T3.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function initShared() {
    shared.glowTex = makeGlowTexture();
    shared.sparkTex = makeSparkTexture();
    shared.starGeo = new T3.OctahedronGeometry(0.13, 0);
    shared.beamGeo = new T3.CylinderGeometry(0.024, 0.075, 1, 6, 1, true);
    shared.ringGeo = new T3.RingGeometry(0.25, 0.31, 40);
    shared.LIFT = 0.56;
  }

  function regionKeyOf(reg) { return reg.code + '|' + reg.label; }

  function offsetDir(base, angle, rad) {
    const up = Math.abs(base.y) > 0.94 ? new T3.Vector3(1, 0, 0) : new T3.Vector3(0, 1, 0);
    const east = new T3.Vector3().crossVectors(up, base).normalize();
    const north = new T3.Vector3().crossVectors(base, east).normalize();
    return base.clone().addScaledVector(east, Math.sin(angle) * rad).addScaledVector(north, Math.cos(angle) * rad).normalize();
  }

  function buildCluster(reg) {
    const world = PG.world;
    const b = dirFromLL(reg.base[0], reg.base[1]);
    const dir = new T3.Vector3(b.x, b.y, b.z).normalize();
    const radius = world.surface(dir);
    const lift = shared.LIFT;
    const pos = dir.clone().multiplyScalar(radius + lift);

    const group = new T3.Group();
    group.position.copy(pos);
    group.name = 'probe-city-' + reg.code + '-' + reg.label;

    const color = 0xf3d99d;
    const star = new T3.Mesh(shared.starGeo, new T3.MeshBasicMaterial({ color: 0xfff3d6, toneMapped: false }));
    star.scale.setScalar(0.95);
    group.add(star);

    const spark = new T3.Sprite(new T3.SpriteMaterial({
      map: shared.sparkTex, color: 0xffffff, transparent: true, opacity: 1,
      depthWrite: false, depthTest: false, toneMapped: false,
    }));
    spark.scale.setScalar(1.05);
    spark.renderOrder = 9;
    group.add(spark);

    const glow = new T3.Sprite(new T3.SpriteMaterial({
      map: shared.glowTex, color: color, transparent: true, opacity: 0.55,
      blending: T3.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false,
    }));
    glow.scale.setScalar(1.5);
    glow.renderOrder = 8;
    group.add(glow);

    // a faint light column from the surface up to the star
    const beam = new T3.Mesh(shared.beamGeo, new T3.MeshBasicMaterial({
      color: color, transparent: true, opacity: 0.42, blending: T3.AdditiveBlending,
      depthWrite: false, side: T3.DoubleSide, toneMapped: false,
    }));
    beam.position.copy(dir.clone().multiplyScalar(radius + lift / 2));
    beam.quaternion.setFromUnitVectors(new T3.Vector3(0, 1, 0), dir);
    beam.scale.set(1, lift, 1);
    beam.renderOrder = 6;
    probeGroup.add(beam);

    const ring = new T3.Mesh(shared.ringGeo, new T3.MeshBasicMaterial({
      color: 0xffe6ae, transparent: true, opacity: 0.85, side: T3.DoubleSide, depthWrite: false, toneMapped: false,
    }));
    ring.position.copy(dir.clone().multiplyScalar(radius + 0.02));
    ring.quaternion.setFromUnitVectors(new T3.Vector3(0, 0, 1), dir);
    ring.visible = false;
    ring.renderOrder = 4;
    probeGroup.add(ring);

    probeGroup.add(group);

    const labelEl = document.createElement('button');
    labelEl.type = 'button';
    labelEl.className = 'pg-label pg-cluster hidden';
    labelEl.dataset.cluster = reg.key;
    labelEl.innerHTML = '<i></i><span></span>';
    labelsEl.appendChild(labelEl);

    const badgeEl = document.createElement('div');
    badgeEl.className = 'pg-badge hidden';
    labelsEl.appendChild(badgeEl);

    return {
      key: reg.key, code: reg.code, label: reg.label, base: reg.base,
      dir: dir, radius: radius,
      group: group, star: star, spark: spark, glow: glow, beam: beam, ring: ring,
      labelEl: labelEl, labelText: labelEl.querySelector('span'), badgeEl: badgeEl,
      nodes: [], online: 0, expanded: false, grow: 0, labelShown: false,
      sx: -9999, sy: -9999, visible: false, order: 1,
    };
  }

  function buildMember(c, node, i, count) {
    const world = PG.world;
    const angle = i * Math.PI * 2 / count;
    const rad = 0.036 + 0.005 * Math.min(count, 5);
    const dir = offsetDir(c.dir, angle, rad);
    const radius = world.surface(dir);
    const pos = dir.clone().multiplyScalar(radius + 0.3);

    const spark = new T3.Sprite(new T3.SpriteMaterial({
      map: shared.sparkTex, color: 0xffffff, transparent: true, opacity: 1,
      depthWrite: false, depthTest: false, toneMapped: false,
    }));
    spark.position.copy(pos);
    spark.scale.setScalar(0.66);
    spark.renderOrder = 9;
    spark.visible = false;
    probeGroup.add(spark);

    const glow = new T3.Sprite(new T3.SpriteMaterial({
      map: shared.glowTex, color: 0xf3d99d, transparent: true, opacity: 0.42,
      blending: T3.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false,
    }));
    glow.position.copy(pos);
    glow.scale.setScalar(0.9);
    glow.renderOrder = 8;
    glow.visible = false;
    probeGroup.add(glow);

    const ring = new T3.Mesh(shared.ringGeo, new T3.MeshBasicMaterial({
      color: 0xffe6ae, transparent: true, opacity: 0.85, side: T3.DoubleSide, depthWrite: false, toneMapped: false,
    }));
    ring.position.copy(dir.clone().multiplyScalar(radius + 0.02));
    ring.quaternion.setFromUnitVectors(new T3.Vector3(0, 0, 1), dir);
    ring.scale.setScalar(0.62);
    ring.visible = false;
    ring.renderOrder = 4;
    probeGroup.add(ring);

    const labelEl = document.createElement('button');
    labelEl.type = 'button';
    labelEl.className = 'pg-label pg-member hidden';
    labelEl.dataset.node = String(node.id);
    labelEl.innerHTML = '<i></i><span></span>';
    labelsEl.appendChild(labelEl);

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('class', 'pg-leader');
    line.style.display = 'none';
    if (linesSvg) linesSvg.appendChild(line);

    return {
      cluster: c.key, id: String(node.id), node: node, dir: dir, pos: pos,
      spark: spark, glow: glow, ring: ring,
      labelEl: labelEl, labelText: labelEl.querySelector('span'), line: line,
      grow: 0, sx: -9999, sy: -9999, visible: false, online: true, order: 1,
    };
  }

  function disposeCluster(c) {
    try {
      probeGroup.remove(c.group); probeGroup.remove(c.ring); probeGroup.remove(c.beam);
      c.star.material.dispose(); c.spark.material.dispose(); c.glow.material.dispose(); c.beam.material.dispose(); c.ring.material.dispose();
      if (c.labelEl && c.labelEl.parentNode) c.labelEl.parentNode.removeChild(c.labelEl);
      if (c.badgeEl && c.badgeEl.parentNode) c.badgeEl.parentNode.removeChild(c.badgeEl);
    } catch (e) { /* ignore */ }
  }

  function disposeMember(m) {
    try {
      probeGroup.remove(m.spark); probeGroup.remove(m.glow); probeGroup.remove(m.ring);
      m.spark.material.dispose(); m.glow.material.dispose(); m.ring.material.dispose();
      if (m.labelEl && m.labelEl.parentNode) m.labelEl.parentNode.removeChild(m.labelEl);
      if (m.line && m.line.parentNode) m.line.parentNode.removeChild(m.line);
    } catch (e) { /* ignore */ }
  }

  function clusterLive(c) {
    const n = c.nodes.length;
    let on = 0;
    for (const x of c.nodes) if (x.online) on++;
    c.online = on;
    const multi = n > 1;
    let text, state;
    if (!multi) {
      text = c.nodes[0].name;
      state = c.nodes[0].online ? 'on' : 'off';
    } else if (on === 0) { text = c.label + ' · ' + n + ' 离线'; state = 'off'; }
    else if (on === n) { text = c.label + ' · ' + n; state = 'on'; }
    else { text = c.label + ' · ' + on + '/' + n; state = 'mixed'; }
    return { n: n, on: on, multi: multi, text: text, state: state };
  }

  function clusterHealth(c) {
    let latSum = 0, latN = 0, lossSum = 0, lossN = 0;
    for (const n of c.nodes) {
      if (!n.online) continue;
      const net = nodeNet(n.id);
      if (net && net.avg != null) { latSum += net.avg; latN++; }
      for (const cell of (net && net.cells) || []) {
        if (cell.lossVal != null) { lossSum += cell.lossVal; lossN++; }
      }
    }
    const lat = latN ? latSum / latN : null;
    const loss = lossN ? lossSum / lossN : null;
    let state = 'none';
    if (lat != null || loss != null) {
      if ((loss != null && loss >= 5) || (lat != null && lat >= 250)) state = 'bad';
      else if ((loss != null && loss > 1) || (lat != null && lat >= 180)) state = 'warn';
      else state = 'ok';
    }
    return { state: state, lat: lat, loss: loss };
  }

  function paintCluster(c) {
    const live = clusterLive(c);
    const off = live.state === 'off';
    const col = off ? 0xff8d72 : 0xf3d99d;
    c.star.material.color.setHex(off ? 0xffb39e : 0xfff3d6);
    c.spark.material.color.setHex(off ? 0xff8d72 : 0xffffff);
    c.glow.material.color.setHex(col);
    c.beam.material.color.setHex(col);
    c.labelText.textContent = live.text;
    c.labelEl.classList.toggle('offline', off);
    c.labelEl.classList.toggle('mixed', live.state === 'mixed');
    c.labelEl.classList.toggle('multi', live.multi);
    const health = clusterHealth(c);
    c.health = health.state;
    c.labelEl.classList.toggle('hlth-ok', health.state === 'ok');
    c.labelEl.classList.toggle('hlth-warn', health.state === 'warn');
    c.labelEl.classList.toggle('hlth-bad', health.state === 'bad');
    const netTxt = (health.lat != null ? ' · 延迟 ' + Math.round(health.lat) + ' ms' : '') + (health.loss != null ? ' · 丢包 ' + fmtLossPct(health.loss) : '');
    c.labelEl.title = (live.multi
      ? c.label + ' · ' + live.n + ' 台 · ' + live.on + ' 在线'
      : (c.nodes[0].name + (c.nodes[0].online ? ' · 在线' : ' · 离线'))) + netTxt;
    c.badgeEl.textContent = live.multi ? (live.state === 'mixed' ? live.on + '/' + live.n : String(live.n)) : '';
    c.badgeEl.classList.toggle('off', off);
    c.badgeEl.classList.toggle('mixed', live.state === 'mixed');
    return live;
  }

  function syncClusters() {
    if (!PG || !probeGroup) return;
    const groups = new Map();
    for (const n of S.nodes) {
      const reg = regionOf(n);
      if (!reg) continue;
      const key = regionKeyOf(reg);
      if (!groups.has(key)) groups.set(key, { key: key, label: reg.label, code: reg.code, base: reg.base, nodes: [] });
      groups.get(key).nodes.push(n);
    }
    for (const [key, c] of Array.from(S.clusters)) {
      if (!groups.has(key)) {
        for (const m of Array.from(S.members.values())) if (m.cluster === key) { disposeMember(m); S.members.delete(m.id); }
        disposeCluster(c);
        S.clusters.delete(key);
      }
    }
    const wanted = new Set();
    for (const g of groups.values()) for (const n of g.nodes) wanted.add(String(n.id));
    for (const [id, m] of Array.from(S.members)) if (!wanted.has(id)) { disposeMember(m); S.members.delete(id); }

    for (const g of groups.values()) {
      g.nodes.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
      let c = S.clusters.get(g.key);
      if (!c) { c = buildCluster(g); S.clusters.set(g.key, c); }
      c.label = g.label; c.code = g.code; c.base = g.base;
      c.nodes = g.nodes;
      const multi = g.nodes.length > 1;
      if (!multi) {
        for (const m of Array.from(S.members.values())) if (m.cluster === c.key) { disposeMember(m); S.members.delete(m.id); }
      } else {
        const alive = new Set(c.nodes.map((n) => String(n.id)));
        for (const m of Array.from(S.members.values())) if (m.cluster === c.key && !alive.has(m.id)) { disposeMember(m); S.members.delete(m.id); }
        c.nodes.forEach((n, i) => {
          const id = String(n.id);
          let m = S.members.get(id);
          if (!m) {
            m = buildMember(c, n, i, c.nodes.length);
            S.members.set(id, m);
          } else {
            m.node = n;
          }
          m.online = !!n.online;
          m.labelText.textContent = n.name;
          m.labelEl.classList.toggle('offline', !m.online);
          m.labelEl.classList.toggle('sel', S.selected != null && String(S.selected) === id);
          m.labelEl.title = n.name + (m.online ? ' · 在线' : ' · 离线');
          m.spark.material.color.setHex(m.online ? 0xffffff : 0xff8d72);
          m.glow.material.color.setHex(m.online ? 0xf3d99d : 0xff8d72);
          const angle = i * Math.PI * 2 / c.nodes.length;
          const rad = 0.036 + 0.005 * Math.min(c.nodes.length, 5);
          const nd = offsetDir(c.dir, angle, rad);
          if (nd.distanceToSquared(m.dir) > 1e-8) {
            m.dir = nd;
            const radius = PG.world.surface(nd);
            m.pos = nd.clone().multiplyScalar(radius + 0.3);
            m.spark.position.copy(m.pos);
            m.glow.position.copy(m.pos);
            m.ring.position.copy(nd.clone().multiplyScalar(radius + 0.02));
            m.ring.quaternion.setFromUnitVectors(new T3.Vector3(0, 0, 1), nd);
          }
        });
      }
      paintCluster(c);
      c.labelEl.classList.toggle('sel', !multi && S.selected != null && String(S.selected) === String(c.nodes[0].id));
    }
    if (S.selected != null && !nodeById(S.selected)) S.selected = null;
    if (S.detail.nodeId != null && !nodeById(S.detail.nodeId)) {
      S.detail.nodeId = null; S.detail.data = null; S.detail.status = 'idle'; S.detail.reqId++;
      if (S.listView === 'detail') S.listView = 'list';
    }
    if (S.expandedCluster && !S.clusters.has(S.expandedCluster)) S.expandedCluster = '';
    if (S.cityKey && !S.clusters.has(S.cityKey)) S.cityKey = '';
  }

  /* ---------------- overlay (labels + hover + per-frame) ---------------- */
  const EXPAND_ALT = 16;
  const tmpV = { v: null, c: null };
  function clusterSelected(c) {
    if (S.selected == null) return false;
    for (const n of c.nodes) if (String(n.id) === String(S.selected)) return true;
    return false;
  }

  function updateTip(w, h) {
    const tip = tipEl;
    if (!tip) return;
    const key = (S.hover && S.hoverNode == null) ? S.hover : null;
    const c = key ? S.clusters.get(key) : null;
    const show = !!(shared.canHover && c && c.visible && !c.expanded && c.nodes.length > 1 && S.mouse);
    if (!show) {
      if (S.tipKey) { S.tipKey = ''; tip.classList.add('hidden'); }
      return;
    }
    const stamp = Math.floor(performance.now() / 900);
    if (S.tipKey !== c.key || S.tipStamp !== stamp) {
      S.tipKey = c.key; S.tipStamp = stamp;
      const live = clusterLive(c);
      let rows = '';
      for (const n of c.nodes) {
        const cpu = n.metrics ? n.metrics.cpu.toFixed(0) + '%' : '—';
        rows += '<button type="button" class="pg-tip-row' + (n.online ? '' : ' off') + '" data-node="' + esc(n.id) + '">' +
          '<i></i><span>' + esc(n.name) + '</span><em>' + esc(cpu) + '</em></button>';
      }
      tip.innerHTML = '<b>' + esc(c.label) + ' · ' + live.n + ' 台 <small>' + live.on + ' 在线</small></b>' +
        '<div class="pg-tip-list">' + rows + '</div>';
      S.tipW = tip.offsetWidth; S.tipH = tip.offsetHeight;
    }
    tip.classList.remove('hidden');
    const tw = S.tipW || 180, th = S.tipH || 120;
    let x = c.sx + 20, y = c.sy - th / 2;
    if (x + tw > w - 8) x = c.sx - 20 - tw;
    x = Math.max(8, Math.min(w - tw - 8, x));
    y = Math.max(8, Math.min(h - th - 8, y));
    tip.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
  }

  function updateOverlay() {
    if (!PG) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - (updateOverlay._t || now)) / 1000);
    updateOverlay._t = now;
    const cam = PG.camera;
    const w = window.innerWidth, h = window.innerHeight;
    const alt = PG.view.alt;

    // panel rect (labels underneath the open panel are pointless)
    let panelRight = 0;
    const panelEl = document.getElementById('panel');
    if (panelEl && !panelEl.hidden) panelRight = panelEl.getBoundingClientRect().right + 16;

    tmpV.c = tmpV.c || new T3.Vector3();
    tmpV.v = tmpV.v || new T3.Vector3();

    // 1) project clusters + decide whether each multi-node city is expanded
    for (const c of S.clusters.values()) {
      const pos = c.group.position;
      tmpV.c.subVectors(cam.position, pos);
      const front = tmpV.c.dot(c.dir) > 0.02;
      tmpV.v.copy(pos).project(cam);
      const sx = (tmpV.v.x + 1) * w / 2;
      const sy = (1 - tmpV.v.y) * h / 2;
      c.sx = sx; c.sy = sy;
      c.visible = front && tmpV.v.z < 1 && sx > -80 && sx < w + 80 && sy > -40 && sy < h + 40;
      const isSel = clusterSelected(c);
      const want = c.nodes.length > 1 && c.visible && (alt < EXPAND_ALT || S.expandedCluster === c.key || isSel);
      c.expanded = want;
      c.order = isSel ? 0 : (S.hover === c.key ? 0.5 : 1);
      c.grow += ((want ? 1 : 0) - c.grow) * Math.min(1, dt * 10);
      if (c.grow < 0.02 && !want) c.grow = 0;
    }

    // 2) project fan members of expanded clusters
    for (const m of S.members.values()) {
      const c = S.clusters.get(m.cluster);
      if (!c || !c.expanded) { m.visible = false; continue; }
      tmpV.c.subVectors(cam.position, m.pos);
      const front = tmpV.c.dot(m.dir) > 0.02;
      tmpV.v.copy(m.pos).project(cam);
      const sx = (tmpV.v.x + 1) * w / 2;
      const sy = (1 - tmpV.v.y) * h / 2;
      m.sx = sx; m.sy = sy;
      m.visible = front && tmpV.v.z < 1 && sx > -60 && sx < w + 60 && sy > -40 && sy < h + 40;
      const isSel = S.selected != null && String(S.selected) === m.id;
      m.order = isSel ? 0 : (S.hoverNode === m.id ? 0.5 : 1);
    }

    // 3) hover hit-test (canvas) — label / tooltip hover is kept from pointer events
    if (S.mouse && !S.press && S.mouse.target === 'canvas' && !S.mouse.overTip && !S.mouse.overLabel) {
      const hit = findHit(S.mouse.x, S.mouse.y, 22);
      let hover = null, hoverNode = null;
      if (hit) {
        if (hit.type === 'node') { hoverNode = hit.id; hover = hit.cluster; }
        else hover = hit.key;
      }
      S.hover = hover; S.hoverNode = hoverNode;
    } else if (!S.mouse) {
      S.hover = null; S.hoverNode = null;
    }
    const cnv = PG.renderer.domElement;
    if (cnv) {
      const wantCursor = !!S.hover;
      if (cnv.style.cursor !== (wantCursor ? 'pointer' : '')) cnv.style.cursor = wantCursor ? 'pointer' : '';
    }

    // 4) labels: declutter with 4 candidate anchors (above / below / right / left)
    const entries = [];
    for (const c of S.clusters.values()) {
      if (!c.visible || c.expanded) continue;
      c.labelShown = false;
      entries.push({
        el: c.labelEl, text: c.labelText.textContent || '', sx: c.sx, sy: c.sy, order: c.order,
        sel: S.selected != null && c.nodes.length === 1 && String(c.nodes[0].id) === String(S.selected),
        hover: (S.hover === c.key && S.hoverNode == null), cluster: c,
      });
    }
    for (const m of S.members.values()) {
      const c = S.clusters.get(m.cluster);
      if (!c || !c.expanded || !m.visible) continue;
      entries.push({
        el: m.labelEl, text: m.labelText.textContent || '', sx: m.sx, sy: m.sy, order: m.order,
        sel: S.selected != null && String(S.selected) === m.id,
        hover: S.hoverNode === m.id, grow: c.grow, gap: 13,
      });
    }
    entries.sort((a, b) => (a.order - b.order) || (a.sy - b.sy));
    const placed = [];
    function overlaps(rect) {
      if (rect.x < 6 || rect.y < 6 || rect.x + rect.w > w - 6 || rect.y + rect.h > h - 6) return true;
      if (panelRight && rect.x < panelRight) return true;
      for (const p of placed) {
        if (rect.x < p.x + p.w + 4 && rect.x + rect.w + 4 > p.x && rect.y < p.y + p.h + 3 && rect.y + rect.h + 3 > p.y) return true;
      }
      return false;
    }
    for (const e of entries) {
      const el = e.el;
      el.classList.toggle('hover', !!e.hover);
      el.classList.toggle('sel', !!e.sel);
      let show = true;
      if (e.grow != null && e.grow < 0.55) show = false;
      let pos = null;
      if (show) {
        const txt = e.text || '';
        let tw = 30;
        for (const ch of txt) tw += ch.charCodeAt(0) > 255 ? 12 : 6.9;
        const gap = e.gap || 9;
        const cands = [
          { x: e.sx - tw / 2, y: e.sy - gap - 26, tx: e.sx, ty: e.sy - gap, tf: 'translate(-50%,-100%)' },
          { x: e.sx - tw / 2, y: e.sy + 14, tx: e.sx, ty: e.sy + 14, tf: 'translate(-50%,0)' },
          { x: e.sx + 14, y: e.sy - 13, tx: e.sx + 14, ty: e.sy, tf: 'translate(0,-50%)' },
          { x: e.sx - 14 - tw, y: e.sy - 13, tx: e.sx - 14, ty: e.sy, tf: 'translate(-100%,-50%)' },
        ];
        if (e.sel || e.hover) {
          pos = cands[0];
          placed.push({ x: pos.x, y: pos.y, w: tw, h: 26 });
        } else {
          for (const c of cands) {
            const r = { x: c.x, y: c.y, w: tw, h: 26 };
            if (!overlaps(r)) { pos = c; placed.push(r); break; }
          }
        }
        if (!pos) show = false;
      }
      el.classList.toggle('hidden', !show);
      if (show && pos) el.style.transform = 'translate3d(' + Math.round(pos.tx) + 'px,' + Math.round(pos.ty) + 'px,0) ' + pos.tf;
      if (e.cluster) e.cluster.labelShown = show;
    }

    // 5) 3D sprites, rings, badges and leader lines
    const tsec = now / 1000;
    const mscale = w <= 700 ? 1.55 : 1;
    for (const c of S.clusters.values()) {
      const isSel = clusterSelected(c);
      const isHover = S.hover === c.key;
      const multi = c.nodes.length > 1;
      const showStar = c.visible && c.grow < 0.5;
      c.group.visible = showStar;
      c.beam.visible = showStar;
      if (!showStar || c.expanded) c.labelEl.classList.add('hidden');
      const ringScale = multi ? 1.12 : 1;
      c.ring.visible = c.visible && (c.expanded || ((isSel || isHover) && !c.expanded));
      if (c.expanded) {
        c.ring.scale.setScalar((0.46 + 0.05 * Math.sin(tsec * 2.6)) * Math.max(0.05, c.grow));
        c.ring.material.opacity = 0.55 * c.grow;
      } else if (c.ring.visible) {
        const k = 1 + 0.12 * Math.sin(tsec * 3.2) + (isSel ? 0.18 : 0);
        c.ring.scale.setScalar(k * ringScale);
        c.ring.material.opacity = isSel ? 0.9 : 0.55;
      }
      const cscale = mscale * ringScale;
      const pulse = 0.92 + 0.08 * Math.sin(tsec * 2.2);
      c.glow.scale.setScalar((isSel || isHover ? 1.8 : 1.35) * pulse * cscale);
      c.spark.scale.setScalar((isSel || isHover ? 1.5 : 1.05) * pulse * cscale);
      c.star.scale.setScalar((isSel ? 1.25 : isHover ? 1.15 : 0.95) * Math.min(mscale, 1.3) * (multi ? 1.05 : 1));
      const showBadge = multi && c.visible && c.grow < 0.5 && !c.labelShown;
      c.badgeEl.classList.toggle('hidden', !showBadge);
      if (showBadge) {
        c.badgeEl.style.transform = 'translate3d(' + Math.round(c.sx + 7) + 'px,' + Math.round(c.sy - 22) + 'px,0)';
      }
    }
    for (const m of S.members.values()) {
      const c = S.clusters.get(m.cluster);
      const g = c ? c.grow : 0;
      const vis = !!(c && c.expanded && m.visible && g > 0.02);
      m.spark.visible = vis;
      m.glow.visible = vis;
      const isSel = S.selected != null && String(S.selected) === m.id;
      const isHover = S.hoverNode === m.id;
      if (vis) {
        const pulse = 0.92 + 0.08 * Math.sin(tsec * 3.1 + (Number(m.id) || 0));
        m.spark.scale.setScalar((isSel ? 1.15 : isHover ? 1.0 : 0.66) * g * mscale);
        m.glow.scale.setScalar((isSel || isHover ? 1.3 : 0.82) * g * mscale * pulse);
        m.glow.material.opacity = 0.42 * g;
        m.spark.material.opacity = Math.min(1, g * 1.2);
      }
      m.ring.visible = vis && isSel;
      if (m.ring.visible) {
        m.ring.scale.setScalar((0.62 + 0.08 * Math.sin(tsec * 3.2)) * g);
        m.ring.material.opacity = 0.9;
      } else {
        m.labelEl.classList.toggle('hover', isHover);
      }
      if (!vis || g < 0.55) m.labelEl.classList.add('hidden');
      const showLine = vis && g > 0.35;
      if (showLine) {
        m.line.style.display = '';
        m.line.setAttribute('x1', c.sx.toFixed(1));
        m.line.setAttribute('y1', c.sy.toFixed(1));
        m.line.setAttribute('x2', m.sx.toFixed(1));
        m.line.setAttribute('y2', m.sy.toFixed(1));
        m.line.setAttribute('stroke-opacity', (0.68 * g).toFixed(2));
      } else {
        m.line.style.display = 'none';
      }
    }

    // 6) hover tooltip for collapsed multi-node cities
    updateTip(w, h);
    S.focused = true;
  }

  /* ---------------- panels ---------------- */
  const PANELS = {
    node: { title: '节点观测', sub: 'NODE SURVEY', nav: 'explore' },
    city: { title: '城市节点', sub: 'CITY NODES', nav: 'explore' },
    alerts: { title: '到期与异常', sub: 'ALERTS & ANOMALIES', nav: 'history' },
    about: { title: '关于', sub: 'ABOUT & SETTINGS', nav: 'save' },
    help: { title: '观测手册', sub: "OBSERVER'S GUIDE", nav: 'help' },
  };

  function notice(text, ms) {
    const el = document.getElementById('notice');
    if (!el) return;
    el.textContent = text;
    el.classList.add('visible');
    clearTimeout(notice._t);
    notice._t = setTimeout(() => el.classList.remove('visible'), ms || 2200);
  }

  function field(label, value, small, cls, key) {
    const k = key ? ' data-pgf="' + key + '"' : '';
    const sk = key && small ? ' data-pgs="' + key + '"' : '';
    return '<div class="field' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span><b' + k + '>' + esc(value) + '</b>' + (small ? '<small' + sk + '>' + esc(small) + '</small>' : '') + '</div>';
  }

  function nodeFields(node) {
    const m = node.metrics;
    const out = [];
    out.push(['cpu', 'CPU', m ? m.cpu.toFixed(1) + '%' : '—', '', '']);
    out.push(['load', '负载', m ? m.load.map((x) => (+x).toFixed(2)).join(' / ') : '—', '', '']);
    out.push(['mem', '内存', m ? fmtPct(m.mem_used, m.mem_total) : '—', m ? fmtBytes(m.mem_used) + ' / ' + fmtBytes(m.mem_total) : '', '']);
    out.push(['disk', '硬盘', m ? fmtPct(m.disk_used, m.disk_total) : '—', m ? fmtBytes(m.disk_used) + ' / ' + fmtBytes(m.disk_total) : '', '']);
    out.push(['today', '今日流量', '↓ ' + fmtBytes(node.day_rx) + ' · ↑ ' + fmtBytes(node.day_tx), '', 'wide']);
    const used = isNum(node.month_used) ? node.month_used : (isNum(node.month_rx) && isNum(node.month_tx) ? node.month_rx + node.month_tx : null);
    const tb = node.traffic_base || 1024;
    out.push(['month', '本月用量', used == null ? '—' : fmtBytes(used, tb) + (node.traffic_limit ? ' / ' + fmtBytes(node.traffic_limit, tb) : ''), '', 'wide']);
    out.push(['net', '网络', m ? '↓ ' + fmtRate(m.net_rx) + ' · ↑ ' + fmtRate(m.net_tx) : '—', '', 'wide']);
    out.push(['conn', '连接', m && m.tcp != null ? 'TCP ' + m.tcp + ' · UDP ' + (m.udp == null ? '—' : m.udp) : '—', '', '']);
    out.push(['procs', '进程', m && m.procs != null ? String(m.procs) : '—', '', '']);
    out.push(['expires', '到期', node.expires_in == null ? '—' : (node.expires_in < 0 ? '已过期' : node.expires_in + ' 天'), node.expires_at || '', 'wide']);
    return out;
  }

  function nodeNote(node) {
    const bits = [];
    if (node.public_remark) bits.push(node.public_remark);
    if (node.last_seen_ago != null) bits.push('上次上报 ' + fmtAgo(node.last_seen_ago) + '前');
    bits.push('节点 #' + node.id);
    if (node.arch) bits.push(node.arch);
    return bits.join(' · ');
  }

  function refreshNodeLive() {
    if (S.panel !== 'node' || S.selected == null) return;
    const node = nodeById(S.selected);
    const sheet = document.getElementById('sheet');
    if (!node || !sheet) return;
    const title = document.getElementById('title');
    if (title && title.textContent !== node.name) title.textContent = node.name;
    const vals = {};
    for (const x of nodeFields(node)) { vals[x[0]] = [x[2], x[3]]; }
    sheet.querySelectorAll('[data-pgf]').forEach((el) => {
      const v = vals[el.dataset.pgf];
      if (v && el.textContent !== v[0]) el.textContent = v[0];
    });
    sheet.querySelectorAll('[data-pgs]').forEach((el) => {
      const v = vals[el.dataset.pgs];
      if (v && el.textContent !== v[1]) el.textContent = v[1];
    });
    const note = sheet.querySelector('[data-pgnote]');
    if (note) { const t = nodeNote(node); if (note.textContent !== t) note.textContent = t; }
    const bio = sheet.querySelector('.placard .bio');
    const m = node.metrics;
    if (bio) {
      const t = (node.online ? '在线' : '离线') + (m ? ' · 已运行 ' + fmtUptime(m.uptime) : '') + ' · ' + osShort(node.os);
      if (bio.textContent !== t) bio.textContent = t;
    }
  }

  function htmlCity(c) {
    const live = clusterLive(c);
    const country = countryZh(c.code);
    const place = c.label + (country && country !== c.label ? ' · ' + country : '');
    const out = [];
    out.push('<div class="placard"><div class="location">' + IC.pin + ' ' + esc(place) + '</div>' +
      '<h2 data-city-title>' + esc(c.label) + ' · ' + live.n + ' 台</h2>' +
      '<div class="bio" data-city-bio>' + live.on + ' 在线' + (live.on < live.n ? ' · ' + (live.n - live.on) + ' 离线' : '') + ' · 点击任一台查看观测</div></div>');
    let rows = '';
    for (const n of c.nodes) {
      const cpu = n.metrics ? n.metrics.cpu : null;
      const sel = S.selected != null && String(S.selected) === String(n.id);
      rows += '<button type="button" class="pg-node' + (n.online ? '' : ' off') + (sel ? ' chosen' : '') + '" data-node="' + esc(n.id) + '">' +
        '<span class="pg-state"></span>' +
        '<div><b>' + esc(n.name) + '</b><p>' + (n.online ? '在线' : '离线') + ' · ' + esc(osShort(n.os)) + (n.group ? ' · ' + esc(n.group) : '') + '</p></div>' +
        '<div class="pg-load"><em data-city-cpu="' + esc(n.id) + '">' + (cpu == null ? '—' : cpu.toFixed(0) + '%') + '</em>' +
        '<span class="pg-meter"><i data-city-meter="' + esc(n.id) + '" style="width:' + (cpu == null ? 0 : Math.max(2, Math.min(100, cpu))) + '%"></i></span></div>' +
        '</button>';
    }
    out.push('<div class="pg-nodes">' + rows + '</div>');
    out.push('<p class="desc">城市星标展开后，小星标按台排列并以细线指回城市；点星标或在上面选一台，镜头会保持在这里并打开它的实时观测。</p>');
    return out.join('');
  }

  function refreshCityLive() {
    if (S.panel !== 'city' || !S.cityKey) return;
    const c = S.clusters.get(S.cityKey);
    const sheet = document.getElementById('sheet');
    if (!c || !sheet) return;
    const live = clusterLive(c);
    const bio = sheet.querySelector('[data-city-bio]');
    if (bio) {
      const t = live.on + ' 在线' + (live.on < live.n ? ' · ' + (live.n - live.on) + ' 离线' : '') + ' · 点击任一台查看观测';
      if (bio.textContent !== t) bio.textContent = t;
    }
    const head = sheet.querySelector('[data-city-title]');
    if (head) { const t = c.label + ' · ' + live.n + ' 台'; if (head.textContent !== t) head.textContent = t; }
    for (const n of c.nodes) {
      const id = String(n.id);
      const em = sheet.querySelector('[data-city-cpu="' + id + '"]');
      const bar = sheet.querySelector('[data-city-meter="' + id + '"]');
      const row = sheet.querySelector('.pg-node[data-node="' + id + '"]');
      const cpu = n.metrics ? n.metrics.cpu : null;
      if (em) { const t = cpu == null ? '—' : cpu.toFixed(0) + '%'; if (em.textContent !== t) em.textContent = t; }
      if (bar) bar.style.width = (cpu == null ? 0 : Math.max(2, Math.min(100, cpu))) + '%';
      if (row) {
        row.classList.toggle('off', !n.online);
        row.classList.toggle('chosen', S.selected != null && String(S.selected) === id);
      }
    }
  }

  function htmlNode(node) {
    const reg = regionOf(node);
    const m = node.metrics;
    const place = reg ? reg.label : '位置未知';
    const country = reg ? countryZh(reg.code) : '';
    const loc = [place, country && country !== place ? country : ''].filter(Boolean).join(' · ');
    const online = !!node.online;
    const lines = [];
    lines.push('<div class="placard"><div class="location">' + IC.pin + ' ' + esc(loc || '位置未知') + '</div>' +
      '<h2>' + esc(node.name) + '</h2>' +
      '<div class="bio">' + (online ? '在线' : '离线') + (m ? ' · 已运行 ' + esc(fmtUptime(m.uptime)) : '') + ' · ' + esc(osShort(node.os)) + '</div></div>');

    const f = nodeFields(node).map((x) => field(x[1], x[2], x[3], x[4], x[0]));
    lines.push('<div class="grid">' + f.join('') + '</div>');

    lines.push('<div class="note">' + IC.spark + '<span data-pgnote>' + esc(nodeNote(node)) + '</span></div>');
    lines.push('<div class="row"><button type="button" class="action primary" data-pg-act="dive" data-id="' + esc(node.id) + '">近地观察</button>' +
      '<button type="button" class="action" data-pg-act="detail" data-id="' + esc(node.id) + '" title="打开悬浮层的完整详情与曲线">完整详情</button></div>');
    return lines.join('');
  }

  /* ---------------- alerts & incidents (replaces the old chronicle) ---------------- */
  const OPS_KEY = 'pelagia:ops:v1';
  const downSince = {};

  function fmtMins(min) {
    if (!(min > 0)) return '0 分钟';
    if (min < 1) return '<1 分钟';
    if (min < 60) return Math.round(min) + ' 分钟';
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h + ' 小时' + (m ? ' ' + m + ' 分' : '');
  }

  function expiryInfo(n) {
    if (n.expires_in == null || !isFinite(Number(n.expires_in))) return null;
    const d = Math.round(Number(n.expires_in));
    const lvl = d <= 7 ? 'bad' : d <= 30 ? 'warn' : 'ok';
    const text = d < 0 ? '已过期 ' + (-d) + ' 天' : d === 0 ? '今天到期' : '还有 ' + d + ' 天';
    return { days: d, lvl: lvl, text: text };
  }

  function historyIssues(n, data) {
    const row = { lvl: 0, items: [], offMin: 0, runs: 0, cpuPeak: 0, cpuHigh: 0, memHigh: 0, diskHigh: 0 };
    const pts = (data && data.metrics) || [];
    if (!n.online) {
      row.lvl = 3;
      row.items.push('当前离线' + (n.last_seen_ago != null ? '（上次上报 ' + fmtAgo(n.last_seen_ago) + '前）' : ''));
    }
    if (!pts.length) {
      if (n.online) row.items.push('暂无历史数据');
      return row;
    }
    const step = Number(data.step) || 0;
    const stepMin = step ? step / 60 : 6;
    let offMin = 0, runs = 0, inRun = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const mins = p.minutes != null && isFinite(p.minutes) ? Number(p.minutes) : stepMin;
      const deficit = Math.max(0, stepMin - mins);
      let gapSlots = 0;
      if (i > 0) {
        const dt = p.ts - pts[i - 1].ts;
        if (step && dt > step * 1.5) gapSlots = Math.max(1, Math.round(dt / step) - 1);
      }
      offMin += deficit + gapSlots * stepMin;
      const bad = (mins < stepMin * 0.5) || gapSlots > 0;
      if (bad) { if (!inRun) { runs++; inRun = true; } } else inRun = false;
    }
    row.offMin = offMin; row.runs = runs;
    if (runs > 0 && offMin >= 1) {
      row.items.push('离线/缺桶 ' + runs + ' 次 · 共约 ' + fmtMins(offMin));
      row.lvl = Math.max(row.lvl, offMin >= 30 ? 3 : 2);
    }
    let cpuPeak = 0, cpuAvgHigh = 0, spikeRun = 0, spikeMaxRun = 0;
    for (const p of pts) {
      const avg = Number(p.cpu) || 0;
      const mx = Math.max(Number(p.cpu_max != null ? p.cpu_max : 0) || 0, avg);
      if (mx > cpuPeak) cpuPeak = mx;
      if (avg >= 80) cpuAvgHigh++;
      if (mx >= 90) { spikeRun++; if (spikeRun > spikeMaxRun) spikeMaxRun = spikeRun; } else spikeRun = 0;
    }
    row.cpuPeak = cpuPeak; row.cpuHigh = cpuAvgHigh;
    if (cpuAvgHigh > 0) {
      row.items.push('CPU 高负载 ' + cpuAvgHigh + ' 格 ≥80%（峰值 ' + cpuPeak.toFixed(0) + '%）');
      row.lvl = Math.max(row.lvl, cpuAvgHigh >= 2 ? 2 : 1);
    } else if (spikeMaxRun >= 3) {
      row.items.push('CPU 连续 ' + spikeMaxRun + ' 格峰值 ≥90%（最高 ' + cpuPeak.toFixed(0) + '%）');
      row.lvl = Math.max(row.lvl, 2);
    }
    const memT = Number(n.mem_total || (n.metrics && n.metrics.mem_total)) || 0;
    const diskT = Number(n.disk_total) || 0;
    let memHigh = 0, diskHigh = 0;
    for (const p of pts) {
      if (memT > 0 && Number(p.mem_used) / memT >= 0.9) memHigh++;
      if (diskT > 0 && Number(p.disk_used) / diskT >= 0.9) diskHigh++;
    }
    row.memHigh = memHigh; row.diskHigh = diskHigh;
    if (memHigh > 0) { row.items.push('内存 ≥90%：' + memHigh + ' 格'); row.lvl = Math.max(row.lvl, memHigh >= 3 ? 2 : 1); }
    if (diskHigh > 0) { row.items.push('磁盘 ≥90%：' + diskHigh + ' 格'); row.lvl = Math.max(row.lvl, diskHigh >= 3 ? 2 : 1); }
    if (!row.items.length) row.items.push('近 24 小时运行平稳');
    return row;
  }

  function alertRowHtml(n, rightText, lvl, sub) {
    const reg = regionOf(n);
    return '<button type="button" class="pg-alert-row lv-' + lvl + '" data-node="' + esc(n.id) + '">' +
      '<span class="pg-state"></span>' +
      '<div><b>' + esc(n.name) + '</b><p>' + esc(sub) + '</p></div>' +
      (rightText ? '<em>' + esc(rightText) + '</em>' : '') +
      '</button>';
  }

  function htmlAlerts() {
    if (!S.loaded && !S.nodes.length) {
      if (S.error) {
        return '<div class="inset pg-empty"><div class="flex"><strong>' + IC.radar + ' 读取节点失败</strong></div>' +
          '<p>' + esc(S.error) + '</p><button type="button" class="action" data-pg-act="retry">重新读取</button></div>';
      }
      return '<div class="inset"><div class="flex"><strong>' + IC.radar + ' 正在读取节点…</strong></div></div>';
    }
    if (!S.nodes.length) return '<div class="inset pg-empty"><p>' + esc(S.error || '节点列表为空，暂时没有预警。') + '</p></div>';
    if (S.ops.status === 'idle') loadOps();
    const out = [];

    // 1) expiry warnings
    const ex = [];
    for (const n of S.nodes) {
      const e = expiryInfo(n);
      if (e) ex.push({ n: n, e: e });
    }
    ex.sort(function (a, b) { return a.e.days - b.e.days || (Number(a.n.id) || 0) - (Number(b.n.id) || 0); });
    out.push('<h3>到期预警</h3>');
    if (!ex.length) {
      out.push('<p class="desc">列表里的节点都没有填写到期时间。</p>');
    } else {
      const overdue = ex.filter(function (x) { return x.e.days < 0; }).length;
      const soon = ex.filter(function (x) { return x.e.days >= 0 && x.e.days <= 30; }).length;
      const week = ex.filter(function (x) { return x.e.days >= 0 && x.e.days <= 7; }).length;
      let sum;
      if (overdue) sum = overdue + ' 台已过期' + (soon ? ' · ' + soon + ' 台 30 天内到期' : '');
      else if (soon) sum = soon + ' 台 30 天内到期' + (week ? '（其中 ' + week + ' 台一周内）' : '') + ' · 最近一台还有 ' + ex[0].e.days + ' 天';
      else sum = '30 天内无到期 · 最近一台还有 ' + ex[0].e.days + ' 天';
      out.push('<p class="desc">' + esc(sum) + '</p>');
      let rows = '<div class="pg-alert-list">';
      for (const x of ex) {
        const reg = regionOf(x.n);
        const sub = [reg ? reg.label : '位置未知', x.n.expires_at ? '到期 ' + x.n.expires_at : ''].filter(Boolean).join(' · ');
        rows += alertRowHtml(x.n, x.e.text, x.e.lvl, sub);
      }
      rows += '</div>';
      out.push(rows);
    }

    // 2) instability from the last 24h of history buckets
    out.push('<h3>不稳定记录</h3>');
    out.push('<p class="desc">依据探针近 24 小时的历史桶：离线缺口、CPU 持续高负载与内存/磁盘高水位；再叠加本浏览器现场观察到的掉线。</p>');
    if (S.ops.status === 'error') {
      out.push('<div class="inset pg-empty"><p>读取历史失败：' + esc(S.ops.error) + '</p><button type="button" class="action" data-pg-act="ops-refresh">重新分析</button></div>');
    } else if (S.ops.status === 'loading') {
      out.push('<div class="inset"><div class="flex"><strong>' + IC.radar + ' 正在分析近 24 小时历史…</strong></div><p>逐台读取探针的历史桶。</p></div>');
    } else if (S.ops.status === 'ready') {
      const rows = [];
      for (const n of S.nodes) {
        const d = S.ops.byId[String(n.id)];
        if (!d) { rows.push({ n: n, lvl: 1, items: ['历史读取失败'], err: true }); continue; }
        const r = historyIssues(n, d);
        rows.push({ n: n, lvl: r.lvl, items: r.items });
      }
      rows.sort(function (a, b) { return b.lvl - a.lvl || (Number(a.n.id) || 0) - (Number(b.n.id) || 0); });
      let html = '<div class="pg-alert-list">';
      for (const r of rows) {
        const reg = regionOf(r.n);
        const place = reg ? reg.label : '位置未知';
        html += '<div class="pg-alert-row pg-issue lv-' + r.lvl + '">' +
          '<span class="pg-state"></span>' +
          '<div><b>' + esc(r.n.name) + ' <small>' + esc(place) + '</small></b>' +
          '<p class="pg-issue-items">' + esc(r.items.join(' · ')) + '</p></div></div>';
      }
      html += '</div>';
      out.push(html);
      if (S.ops.failed) out.push('<p class="desc">有 ' + S.ops.failed + ' 台的历史读取失败' + (S.ops.error ? '：' + esc(S.ops.error) : '') + '。</p>');
      out.push('<div class="row"><button type="button" class="action" data-pg-act="ops-refresh">重新分析</button><span class="desc" style="margin:0;align-self:center">数据每 5 分钟自动过期，不会请求外部服务</span></div>');
    }

    // 3) transitions observed live by this browser (stored locally)
    out.push('<h3>现场记录</h3>');
    if (!S.transitions.length) {
      out.push('<p class="desc">这个浏览器还没有观察到掉线或恢复——页面开着时，探针在线状态的变化会记在这里（只保存在本机缓存）。</p>');
    } else {
      let tr = '<div class="pg-alert-list">';
      for (const ev of S.transitions.slice(0, 12)) {
        const down = ev.kind === 'down';
        const right = (!down && ev.dur != null) ? '离线 ' + fmtMins(ev.dur / 60) : '';
        tr += '<div class="pg-alert-row pg-issue lv-' + (down ? 'bad' : 'ok') + '">' +
          '<span class="pg-state"></span>' +
          '<div><b>' + esc(ev.name || ('节点 #' + ev.id)) + '</b><p class="pg-issue-items">' + (down ? '离线' : '恢复') + ' · ' + esc(fmtDayClock(ev.t / 1000)) + '</p></div>' +
          (right ? '<em>' + esc(right) + '</em>' : '') + '</div>';
      }
      tr += '</div>';
      out.push(tr);
      out.push('<p class="desc">现场记录只保存在这个浏览器的本地缓存里，最多 40 条。</p>');
    }
    return out.join('');
  }

  async function loadOps(force) {
    if (!S.nodes.length) return;
    if (!force && S.ops.status === 'ready' && Date.now() - S.ops.at < 300000) {
      if (S.panel === 'alerts') renderPanel(false);
      return;
    }
    const reqId = ++S.ops.reqId;
    S.ops.status = 'loading';
    S.ops.error = '';
    if (S.panel === 'alerts') renderPanel(false);
    const ids = S.nodes.map(function (n) { return String(n.id); });
    const results = {};
    let errMsg = '';
    const queue = ids.slice();
    const worker = async function () {
      for (;;) {
        const id = queue.shift();
        if (id == null) return;
        try {
          const d = await api('/nodes/' + encodeURIComponent(id) + '/metrics?hours=24&points=240&series=metrics', 20000);
          results[id] = d && Array.isArray(d.metrics) ? d : { metrics: [] };
        } catch (e) {
          results[id] = null;
          if (!errMsg) errMsg = (e && e.message) || '读取失败';
        }
      }
    };
    const workers = [];
    const wn = Math.min(4, Math.max(1, queue.length));
    for (let i = 0; i < wn; i++) workers.push(worker());
    await Promise.all(workers);
    if (reqId !== S.ops.reqId) return;
    let failed = 0;
    for (const id of ids) if (results[id] == null) failed++;
    S.ops.byId = results;
    S.ops.at = Date.now();
    S.ops.failed = failed;
    S.ops.error = errMsg;
    S.ops.status = failed === ids.length ? 'error' : 'ready';
    if (S.panel === 'alerts') renderPanel(false);
  }

  function loadTransitions() {
    try {
      const raw = localStorage.getItem(OPS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      S.transitions = Array.isArray(arr) ? arr.filter(function (e) { return e && e.name && e.kind && e.t; }).slice(0, 40) : [];
    } catch (e) { S.transitions = []; }
  }

  function saveTransitions() {
    try { localStorage.setItem(OPS_KEY, JSON.stringify(S.transitions.slice(0, 40))); } catch (e) { /* ignore */ }
  }

  function trackTransitions() {
    const prev = S.onlineMap || {};
    const next = {};
    const now = Date.now();
    let changed = false;
    for (const n of S.nodes) {
      const id = String(n.id);
      const on = !!n.online;
      next[id] = on;
      if (prev[id] != null && prev[id] !== on) {
        const ev = { t: now, id: id, name: n.name, kind: on ? 'up' : 'down' };
        if (on) {
          if (downSince[id] != null) { ev.dur = Math.max(0, Math.round((now - downSince[id]) / 1000)); delete downSince[id]; }
        } else {
          downSince[id] = now;
        }
        S.transitions.unshift(ev);
        changed = true;
      }
    }
    S.onlineMap = next;
    if (changed) {
      S.transitions = S.transitions.slice(0, 40);
      saveTransitions();
      if (S.panel === 'alerts') renderPanel(false);
    }
  }

  function htmlAbout() {
    const on = S.nodes.filter((n) => n.online).length;
    const site = (S.me && S.me.site_name) || '';
    const days = S.me && S.me.history_days != null ? S.me.history_days + ' 天' : '—';
    return '<div class="placard"><div class="location">' + IC.pin + ' 站点</div>' +
      '<h2>' + esc(site || '洄星 · PELAGIA') + '</h2>' +
      '<div class="bio">洄星 · PELAGIA · 探针主题</div></div>' +
      '<div class="inset">' +
      '<div class="flex"><strong>' + IC.radar + ' 节点</strong><span>' + (S.loaded ? on + ' / ' + S.nodes.length + ' 在线' : '读取中…') + '</span></div>' +
      '<div class="flex"><strong>数据通道</strong><span>' + (S.error ? esc(S.error) : (S.wsOpen ? '实时推送 · 每 2 秒' : '轮询 · 每 5 秒')) + '</span></div>' +
      '<div class="flex"><strong>历史保留</strong><span>' + esc(days) + '</span></div>' +
      '<div class="flex"><strong>城市星标</strong><span>' + (S.clusters.size || 0) + ' 座 · ' + S.nodes.length + ' 台</span></div>' +
      '</div>' +
      '<h3>关于</h3>' +
      '<p class="desc">大陆按真实地球重塑，雪线、森林与鹿群在 40,962 格的地球上自行演化。每台服务器是一枚落在真实城市上的星标：在线暖金，离线绯红。</p>' +
      '<h3>数据</h3>' +
      '<p class="desc">只读取探针的公开接口（站点信息、节点列表、实时推送与单节点历史）；界面与资源随主题自带，不请求任何外部服务。</p>';
  }

  function htmlHelp() {
    const phone = window.innerWidth <= 700;
    const opText = phone
      ? '点底部导航第 1 项「节点」（未选中节点时）打开悬浮的探针列表；探针后台在右上角齿轮按钮（新标签页打开 /admin/，仅授权网络可访问）；点任意卡片进入该节点的详情：九格信息、六张资源曲线与「网络延迟」页签（三网延迟 + 各探测点延迟曲线，1 小时 / 24 小时 / 7 天），列表卡片上也会直接显示三网延迟与丢包；详情表头的「在星球上定位」会关掉悬浮层、把镜头转向这台机器并打开原位观测。点左上返回或 × 关闭悬浮层；详情里点返回回到列表。'
      : '按 1–5 打开左栏面板；按 Tab 键、或点左栏第 1 项「节点」（未选中节点时）开关悬浮的探针列表；探针后台在右上角齿轮按钮（新标签页打开 /admin/，仅授权网络可访问）；点任意卡片进入该节点的详情：九格信息、六张资源曲线与「网络延迟」页签（三网延迟 + 各探测点延迟曲线，1 小时 / 24 小时 / 7 天），列表卡片上也会直接显示三网延迟与丢包；详情表头的「在星球上定位」会关掉悬浮层、把镜头转向这台机器并打开左栏原位观测。左上返回或 Esc 回列表，再按 Esc 关闭。';
    return '<article>' +
      '<h3>一颗活着的真实地球</h3>' +
      '<p>' + (phone ? '单指拖动旋转，双指捏合缩放。轻点星标看节点，轻点地表看当地生态。' : '拖动星球旋转，滚轮向前靠近，点击地表读取当地生态；点击金色星标打开节点观测。按住 Shift 拖动，或按 T 斜看地平线。') + '</p>' +
      '<p>左栏第一项「节点」：没有选中节点时打开探针列表悬浮层，选中节点后显示它的原位观测（「近地观察」拉近镜头，「完整详情」打开悬浮层的曲线与历史）；关闭观测面板或详情卡片会取消选中，标题恢复为站点名。第四项是到期预警与不稳定记录：按剩余天数排出的到期清单，以及依据近 24 小时历史桶算出的离线缺口、CPU 持续高负载与内存/磁盘高水位，外加本浏览器现场看到的掉线/恢复记录。</p>' +
      '<h3>星标与节点</h3>' +
      '<p>每台服务器按城市落点：一座城市一枚主星标，星标旁的数字徽标是这座城市里的服务器台数。悬停可看这台城市的名单；点击后镜头会平滑靠近，主星标展开成按台排列的小星标（细线指回城市），同时打开城市面板逐台选择；把镜头拉近到任何多台城市也会自动展开。暖金色 = 在线，绯红 = 离线，金中带红 = 部分在线。也可随时' + (phone ? '点底部导航第 1 项「节点」（未选中节点时）' : '用 Tab 键或左栏第 1 项（未选中节点时）') + '打开探针列表逐台查看。</p>' +
      '<h3>让星球继续演化</h3>' +
      '<p>「生态」里的雨水、干旱、播种、林火、鹿群、狐狸、珊瑚与鱼群都会真的改变这颗星球；「图层」可以切换温度、湿度、森林、积雪等观测色，以及昼夜与云雨。底部时间条控制演化速度。</p>' +
      '<h3>探针优先</h3>' +
      '<p>品牌下方是实时状态胶囊（在线数 / 平均延迟 / 实时推送或轮询），点击打开探针列表；左下角「探针事件」会轮播离线/恢复、到期、流量 ≥80%、丢包 ≥5% 与高延迟节点，点击直达对应节点或预警面板；「预警」有异常时会亮起数字角标。星标旁的圆点颜色表示网络健康（按城市平均）：绿 = 正常，金 = 延迟 ≥180ms 或平均丢包 >1%，红 = 平均丢包 ≥5% 或延迟 ≥250ms（离线仍为珊瑚红）。节点详情九格下方还有「可用率 / 延迟均值 / 延迟峰值 / 丢包」探测概览。</p>' +
      '<h3>操作</h3>' +
      '<p>右上是声音、无界面照片、沉浸观赏、全屏、探针后台与本手册；右侧竖排是返回轨道、自动环绕、俯视/斜视与缩放。' + opText + '</p>' +
      '<p class="desc">只读取探针公开接口的数据；不需要登录，也不请求任何外部服务。</p>' +
      '</article>';
  }

  function renderPanel(resetScroll) {
    const mode = S.panel;
    if (!mode) return;
    const sheet = document.getElementById('sheet');
    const title = document.getElementById('title');
    const sub = document.getElementById('sub');
    if (!sheet || !title || !sub) return;
    let meta = PANELS[mode] || PANELS.node;
    let html = '';
    if (mode === 'node') {
      const node = S.selected != null ? nodeById(S.selected) : null;
      if (node) { meta = { title: node.name, sub: 'NODE SURVEY' }; html = htmlNode(node); }
      else { meta = { title: '节点观测', sub: 'NODE SURVEY' }; html = '<div class="inset"><p>没有选中节点。</p></div>'; }
    }
    else if (mode === 'city') {
      const c = S.clusters.get(S.cityKey);
      if (c) { meta = { title: c.label + ' · ' + c.nodes.length + ' 台', sub: 'CITY NODES' }; html = htmlCity(c); }
      else { meta = { title: '城市节点', sub: 'CITY NODES' }; html = '<div class="inset"><p>这个城市现在没有节点。</p></div>'; }
    }
    else if (mode === 'alerts') html = htmlAlerts();
    else if (mode === 'about') html = htmlAbout();
    else if (mode === 'help') html = htmlHelp();
    title.textContent = meta.title;
    sub.textContent = meta.sub;
    const sc = resetScroll ? 0 : sheet.scrollTop;
    sheet.innerHTML = html;
    sheet.scrollTop = sc;
  }

  function resetAppPanel() {
    // The app keeps its own panel mode in a closure. If its panel is showing,
    // click its close button so that closure resets (d = "") before we take over.
    if (S.panel) return;
    const panel = document.getElementById('panel');
    if (panel && !panel.hidden) {
      const c = document.getElementById('close');
      if (c) c.click();
    }
  }

  function openPanel(mode) {
    const panel = document.getElementById('panel');
    const hud = document.getElementById('hud');
    if (!panel || !hud) return;
    resetAppPanel();
    S.panel = mode;
    panel.hidden = false;
    hud.classList.add('open');
    document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', (PANELS[mode] && PANELS[mode].nav) === b.id));
    const helpBtn = document.getElementById('help');
    if (helpBtn) helpBtn.classList.toggle('active', mode === 'help');
    renderPanel(true);
  }

  function closePanel(opts) {
    const panel = document.getElementById('panel');
    const hud = document.getElementById('hud');
    if (panel) panel.hidden = true;
    if (hud) hud.classList.remove('open');
    document.querySelectorAll('nav button').forEach((b) => b.classList.remove('active'));
    const helpBtn = document.getElementById('help');
    if (helpBtn) helpBtn.classList.remove('active');
    const wasCity = S.panel === 'city';
    const wasNode = S.panel === 'node';
    S.panel = '';
    if (wasCity) { S.expandedCluster = ''; S.cityKey = ''; }
    if (wasNode && !(opts && opts.keepSelection)) clearSelection();
  }

  function togglePanel(mode) {
    if (S.panel === mode) closePanel();
    else openPanel(mode);
  }

  function openNodeEntry() {
    if (S.panel === 'node') { closePanel(); return; }
    if (S.panel) closePanel();
    if (S.selected != null && nodeById(S.selected)) openPanel('node');
    else openList();
  }

  /* ---------------- node selection ---------------- */
  function clusterOfNode(id) {
    const m = S.members.get(String(id));
    if (m) return S.clusters.get(m.cluster) || null;
    for (const c of S.clusters.values()) for (const n of c.nodes) if (String(n.id) === String(id)) return c;
    return null;
  }

  function openCluster(key) {
    const c = S.clusters.get(key);
    if (!c) return;
    if (c.nodes.length === 1) { selectNode(c.nodes[0].id); return; }
    S.expandedCluster = key;
    S.cityKey = key;
    S.touched = true;
    S.hover = null; S.hoverNode = null;
    if (tipEl) { S.tipKey = ''; tipEl.classList.add('hidden'); }
    try {
      PG.view.auto = false;
      PG.view.goto(c.dir, Math.min(PG.view.alt, 15.2), PG.view.tilt);
      if (c.dir.dot(PG.state.f.sun) < 0.2) PG.state.sunMode = 'day';
    } catch (e) { /* ignore */ }
    openPanel('city');
  }

  function selectNode(id, opts) {
    opts = opts || {};
    const node = nodeById(id);
    if (!node) return;
    S.selected = String(id);
    S.hover = null; S.hoverNode = null;
    if (tipEl) { S.tipKey = ''; tipEl.classList.add('hidden'); }
    const c = clusterOfNode(id);
    if (c) {
      S.expandedCluster = c.key;
      if (opts.fly !== false) {
        try {
          PG.view.auto = false;
          PG.view.goto(c.dir, Math.min(PG.view.alt, PG.view.homeDist * 0.46), PG.view.tilt);
          if (c.dir.dot(PG.state.f.sun) < 0.2) PG.state.sunMode = 'day';
        } catch (e) { /* ignore */ }
      }
    }
    for (const m of S.members.values()) m.labelEl.classList.toggle('sel', m.id === String(id));
    for (const k of S.clusters.values()) k.labelEl.classList.toggle('sel', k.nodes.length === 1 && String(k.nodes[0].id) === String(id));
    applyTitle();
    if (opts.panel !== false) openPanel('node');
  }

  function clearSelection() {
    S.selected = null;
    S.hover = null; S.hoverNode = null;
    S.expandedCluster = '';
    S.cityKey = '';
    if (tipEl) { S.tipKey = ''; tipEl.classList.add('hidden'); }
    for (const m of S.members.values()) m.labelEl.classList.remove('sel');
    for (const c of S.clusters.values()) c.labelEl.classList.remove('sel');
    applyTitle();
    if (S.panel === 'node') closePanel({ keepSelection: true });
  }

  function diveToSelected(id) {
    const c = clusterOfNode(id);
    if (!c) { notice('这台节点还没有定位到城市，无法近地观察'); return; }
    closePanel({ keepSelection: true });
    try {
      PG.view.auto = false;
      PG.view.goto(c.dir, 2.55, 0.81);
      if (c.dir.dot(PG.state.f.sun) < 0.2) PG.state.sunMode = 'day';
    } catch (e) { /* ignore */ }
    const n = nodeById(id);
    notice('镜头已贴近 ' + (n ? n.name : '节点'));
  }

  /* ---------------- app wiring ---------------- */
  function fitInitialView() {
    if (S.no3d || !PG || S.viewFitted || S.touched) return;
    const cs = Array.from(S.clusters.values());
    if (cs.length < 2) return;
    S.viewFitted = true;
    const dirs = cs.map((c) => c.dir);
    const weights = cs.map((c) => (c.online > 0 ? 1 : 0.55));
    const cands = [];
    for (let i = 0; i < dirs.length; i++) {
      cands.push(dirs[i]);
      for (let j = i + 1; j < dirs.length; j++) {
        if (dirs[i].dot(dirs[j]) > 0.15) {
          const v = dirs[i].clone().add(dirs[j]);
          if (v.lengthSq() > 1e-6) cands.push(v.normalize());
        }
      }
    }
    const score = (c) => {
      let s = 0;
      for (let i = 0; i < dirs.length; i++) {
        const q = c.dot(dirs[i]);
        if (q > 0.22) s += weights[i] * (q - 0.22);
      }
      return s;
    };
    let best = null, bs = -1;
    for (const c of cands) { const sc = score(c); if (sc > bs) { bs = sc; best = c; } }
    if (!best) return;
    const cur = PG.view.focus ? PG.view.focus.clone().normalize() : null;
    const cs0 = cur ? score(cur) : 0;
    if (bs > cs0 * 1.12 + 0.05) {
      const wasAuto = PG.view.auto;
      try {
        PG.view.goto(best, Math.max(PG.view.alt, PG.view.homeDist), 0, true);
        if (wasAuto) PG.view.auto = true;
      } catch (e) { /* ignore */ }
    }
  }

  function fleetNet() {
    let sum = 0, n = 0;
    for (const x of S.nodes) {
      const net = nodeNet(x.id);
      if (net.avg != null) { sum += net.avg; n++; }
    }
    return n ? { avg: sum / n, n: n } : { avg: null, n: 0 };
  }

  function updateStatusPill() {
    if (!statusEl) return;
    let cls = '', main = '', sub = '';
    if (!S.loaded && !S.nodes.length) {
      if (S.error) { cls = 'bad'; main = '探针读取失败'; }
      else main = '正在读取探针…';
    } else {
      const total = S.nodes.length;
      const on = S.nodes.filter(function (x) { return x.online; }).length;
      const off = total - on;
      const fn = fleetNet();
      const latTxt = fn.avg != null ? Math.round(fn.avg) + ' ms' : '延迟 …';
      const conn = S.wsOpen ? '实时推送' : '轮询';
      if (!total) main = '暂无节点';
      else {
        main = on + '/' + total + ' 在线';
        sub = (off ? off + ' 离线 · ' : '') + latTxt + ' · ' + conn;
        cls = off ? 'warn' : '';
      }
    }
    const html = '<span class="pg-st-dot"></span><b>' + esc(main) + '</b>' + (sub ? '<i>' + esc(sub) + '</i>' : '');
    if (statusEl._html !== html) { statusEl._html = html; statusEl.innerHTML = html; }
    statusEl.className = 'pg-status' + (cls ? ' ' + cls : '');
    statusEl.title = '探针概览 · 点击打开探针列表';
  }

  function placeStatusPill() {
    if (!statusEl) return;
    const br = document.getElementById('brand');
    if (!br) return;
    const r = br.getBoundingClientRect();
    if (r.width > 0) {
      statusEl.style.left = Math.round(r.left) + 'px';
      statusEl.style.top = Math.round(r.bottom + 10) + 'px';
    }
  }

  function updateNavBadge() {
    const btn = document.querySelector('nav #history');
    if (!btn) return;
    let b = btn.querySelector('.pg-nav-badge');
    if (!b) { b = document.createElement('span'); b.className = 'pg-nav-badge'; b.hidden = true; btn.appendChild(b); }
    let n = 0, bad = false;
    if (S.loaded) {
      for (const x of S.nodes) {
        if (!x.online) { n++; bad = true; }
        const e = expiryInfo(x);
        if (e && e.days <= 30) { n++; if (e.days <= 7) bad = true; }
      }
    }
    b.hidden = n <= 0;
    b.textContent = n > 99 ? '99+' : String(n);
    b.classList.toggle('bad', bad);
    b.classList.toggle('warn', !bad);
  }

  function tickerItems() {
    const items = [];
    const seen = new Set();
    function add(key, it) { if (seen.has(key)) return; seen.add(key); items.push(it); }
    if (S.loaded || S.nodes.length) {
      for (const ev of S.transitions.slice(0, 2)) {
        if (!(ev.t >= Date.now() - 48 * 3600 * 1000)) continue;
        const nm = ev.name || ('节点 #' + ev.id);
        const when = fmtDayClock(ev.t / 1000);
        if (ev.kind === 'down') add('tr' + ev.t + ev.id, { lvl: 'bad', head: '掉线', text: nm + ' 离线 · ' + when, act: { node: ev.id } });
        else add('tr' + ev.t + ev.id, { lvl: 'ok', head: '恢复', text: nm + ' 恢复上线' + (ev.dur != null ? ' · 离线 ' + fmtMins(ev.dur / 60) : '') + ' · ' + when, act: { node: ev.id } });
      }
      for (const n of S.nodes) {
        if (!n.online) add('off' + n.id, { lvl: 'bad', head: '离线', text: n.name + ' 当前离线' + (n.last_seen_ago != null ? ' · 上次上报 ' + fmtAgo(n.last_seen_ago) + '前' : ''), act: { node: n.id } });
        const e = expiryInfo(n);
        if (e && e.days <= 30) {
          const expTxt = e.days < 0 ? '已过期 ' + (-e.days) + ' 天' : (e.days === 0 ? '今天到期' : '还有 ' + e.days + ' 天到期');
          add('exp' + n.id, { lvl: e.days <= 7 ? 'bad' : 'warn', head: '到期', text: n.name + ' ' + expTxt, act: { panel: 'alerts' } });
        }
        const m = n.metrics || {};
        let used = isNum(n.month_used) ? n.month_used : (isNum(m.month_used) ? m.month_used : null);
        if (used == null && isNum(n.month_rx) && isNum(n.month_tx)) used = n.month_rx + n.month_tx;
        const limit = isNum(n.traffic_limit) && n.traffic_limit > 0 ? n.traffic_limit : 0;
        if (used != null && limit) {
          const pct = used / limit * 100;
          if (pct >= 80) add('flow' + n.id, { lvl: pct >= 95 ? 'bad' : 'warn', head: '流量', text: n.name + ' 本月流量 ' + Math.round(pct) + '%（' + fmtBytes(used, n.traffic_base || 1024) + ' / ' + fmtBytes(limit, n.traffic_base || 1024) + '）', act: { node: n.id } });
        }
      }
      for (const n of S.nodes) {
        if (!n.online) continue;
        const net = nodeNet(n.id);
        let lossSum = 0, lossN = 0;
        for (const cell of (net.cells || [])) if (cell.lossVal != null) { lossSum += cell.lossVal; lossN++; }
        const loss = lossN ? lossSum / lossN : null;
        if (loss != null && loss >= 5) add('loss' + n.id, { lvl: 'bad', head: '丢包', text: n.name + ' 丢包 ' + fmtLossPct(loss), act: { node: n.id } });
        else if (net.avg != null && net.avg >= 200) add('lat' + n.id, { lvl: 'warn', head: '延迟', text: n.name + ' 平均延迟 ' + Math.round(net.avg) + ' ms', act: { node: n.id } });
      }
    }
    const total = S.nodes.length;
    const fn = fleetNet();
    if (!S.loaded && S.error) {
      items.push({ lvl: 'bad', head: '读取失败', text: '读取节点失败 · ' + S.error, act: { list: true } });
    } else if (total) {
      const on = S.nodes.filter(function (x) { return x.online; }).length;
      const off = total - on;
      items.push({
        lvl: off ? (off === total ? 'bad' : 'warn') : 'ok',
        head: off ? '概览' : '正常',
        text: on + '/' + total + ' 在线' + (fn.avg != null ? ' · 平均延迟 ' + Math.round(fn.avg) + ' ms' : '') + ' · ' + (S.wsOpen ? '实时推送' : '轮询'),
        act: { list: true },
      });
    } else {
      items.push({ lvl: 'none', head: '探针事件', text: '等待探针数据…', act: { list: true } });
    }
    return items.slice(0, 8);
  }

  function renderTickerItem() {
    if (!newsEl) return;
    const items = TICKER.items;
    if (!items.length) return;
    if (TICKER.idx >= items.length) TICKER.idx = 0;
    const it = items[TICKER.idx];
    TICKER.cur = it;
    newsEl.className = 'pg-news lv-' + (it.lvl || 'none');
    const h = newsEl.querySelector('.pg-news-head');
    const t = newsEl.querySelector('.pg-news-text');
    if (h) h.textContent = it.head || '探针事件';
    if (t) t.textContent = it.text || '';
  }

  function updateTicker() {
    const items = tickerItems();
    const key = items.map(function (x) { return x.head + '|' + x.text; }).join(';;');
    if (key === TICKER.key) return;
    TICKER.key = key;
    TICKER.items = items;
    if (TICKER.idx >= items.length) TICKER.idx = 0;
    renderTickerItem();
  }

  function onNodesChanged() {
    trackTransitions();
    syncClusters();
    if (S.loaded) fitInitialView();
    if (S.listOpen && S.listView === 'detail') refreshDetailLive();
    else renderList(false);
    if (S.panel === 'alerts') renderPanel(false);
    else if (S.panel === 'node') refreshNodeLive();
    else if (S.panel === 'city') {
      const c = S.clusters.get(S.cityKey);
      if (c) {
        const t = document.getElementById('title');
        if (t) t.textContent = c.label + ' · ' + c.nodes.length + ' 台';
        refreshCityLive();
      } else renderPanel(false);
    }
    updateStatusPill();
    updateNavBadge();
    updateTicker();
    applyTitle();
  }

  const BACK_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  const LIST_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.7" cy="6.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="4.7" cy="12" r="1.05" fill="currentColor" stroke="none"/><circle cx="4.7" cy="17.5" r="1.05" fill="currentColor" stroke="none"/></svg>';

  function flagHtml(code) {
    const cc = String(code || '').trim().toLowerCase();
    const uri = FLAGS[cc];
    if (uri) return '<img class="pg-fl" src="' + uri + '" alt="' + esc(cc.toUpperCase()) + '" loading="lazy">';
    return '<span class="pg-fl pg-fl-txt">' + esc((cc || '??').toUpperCase()) + '</span>';
  }

  function pctTier(p) { return p >= 85 ? 2 : p >= 60 ? 1 : 0; }

  function cardBar(label, pct, live) {
    const v = live ? Math.max(0, Math.min(100, pct || 0)) : 0;
    return '<span class="pg-pbar"><span>' + label + '</span>' +
      '<span class="pg-ptrack"><i class="lv' + pctTier(v) + '" style="width:' + (live && v > 0 ? Math.max(2, v).toFixed(1) : 0) + '%"></i></span>' +
      '<em>' + (live ? Math.round(v) + '%' : '—') + '</em></span>';
  }

  function cardFlow(n, live) {
    const m = n.metrics || {};
    let used = isNum(n.month_used) ? n.month_used : (isNum(m.month_used) ? m.month_used : null);
    if (used == null && isNum(n.month_rx) && isNum(n.month_tx)) used = n.month_rx + n.month_tx;
    const base = Number(n.traffic_base) > 0 ? Number(n.traffic_base) : 1024;
    const limit = isNum(n.traffic_limit) && n.traffic_limit > 0 ? n.traffic_limit : 0;
    if (used == null && !limit) return '';
    const rawPct = (limit && used != null) ? used / limit * 100 : null;
    const pct = rawPct == null ? 0 : Math.max(0, Math.min(100, rawPct));
    const txt = !live || used == null ? '—' : (fmtBytes(used, base) + (limit ? ' / ' + fmtBytes(limit, base) : ''));
    const tip = '本月流量' + (used != null ? ' ' + fmtBytes(used, base) : '') + (limit ? ' / ' + fmtBytes(limit, base) : '') +
      (rawPct != null ? '（' + Math.round(rawPct) + '%）' : '') + ' · 今日 ↓' + fmtBytes(n.day_rx) + ' ↑' + fmtBytes(n.day_tx);
    return '<span class="pg-pbar pg-pflow" title="' + esc(tip) + '"><span>流量</span>' +
      '<span class="pg-ptrack"><i class="lv' + pctTier(pct) + '" style="width:' + (live && pct > 0 ? Math.max(2, pct).toFixed(1) : 0) + '%"></i></span>' +
      '<em>' + esc(txt) + '</em></span>';
  }

  const CARRIER_ORDER = ['电信', '联通', '移动'];
  const LAT_COLORS = ['#75e1c4', '#8ab8ff', '#efc382', '#f09ab8', '#c7a4ee', '#8fd88a', '#ff9d7a', '#7fd9e8', '#e8d36a', '#b0b8ff', '#ffc2a8', '#9be3b4'];

  function carrierOf(name) {
    const t = String(name || '');
    if (t.indexOf('电信') >= 0) return '电信';
    if (t.indexOf('联通') >= 0) return '联通';
    if (t.indexOf('移动') >= 0) return '移动';
    return t || '延迟';
  }

  function fmtLossPct(v) {
    if (v == null || !isFinite(v)) return '—';
    if (v <= 0) return '0%';
    if (v >= 10) return Math.round(v) + '%';
    return (Math.round(v * 10) / 10) + '%';
  }

  function lossCls(v) { return v == null ? 'none' : (v >= 5 ? 'bad' : (v > 0 ? 'warn' : '')); }

  /** niwatori netCells 口径：按运营商归组，最多三格（电信→联通→移动，其余补位）；
   *  组内取各任务的最新有效延迟与窗口丢包率求均值；每格带逐任务明细的 title。 */
  function netCells(data) {
    const ping = (data && data.ping) || [];
    const probes = (data && data.probes) || {};
    const lossMap = (data && data.loss) || {};
    if (!ping.length) return { cells: [], avg: null };
    const byTask = new Map();
    for (const x of ping) {
      if (!byTask.has(x.task_id)) byTask.set(x.task_id, []);
      byTask.get(x.task_id).push(x);
    }
    const ids = new Set();
    for (const k of Object.keys(probes)) { const tid = Number(k); if (Number.isFinite(tid)) ids.add(tid); }
    for (const tid of byTask.keys()) ids.add(tid);
    const groups = new Map();
    const info = {};
    const allLat = [];
    for (const tid of Array.from(ids).sort(function (a, b) { return a - b; })) {
      const full = String(probes[tid] || ('#' + tid));
      const arr = byTask.get(tid) || [];
      let last = null;
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i].latency != null && isFinite(arr[i].latency)) { last = arr[i]; break; }
      }
      if (last == null) { for (const e of arr) if (!last || e.ts > last.ts) last = e; }
      const lat = last && last.latency != null && isFinite(last.latency) ? Number(last.latency) : null;
      let loss = lossMap[tid] != null && isFinite(lossMap[tid]) ? Number(lossMap[tid]) : null;
      if (loss == null) {
        let lost = 0, tot = 0;
        for (const e of arr) { tot++; if (e.latency == null) lost++; }
        loss = tot ? lost / tot * 100 : null;
      }
      info[tid] = { full: full, lat: lat, loss: loss };
      if (lat != null) allLat.push(lat);
      const key = carrierOf(full);
      const rank = CARRIER_ORDER.indexOf(key);
      if (!groups.has(key)) groups.set(key, { key: key, rank: rank < 0 ? 9 : rank, tasks: [] });
      groups.get(key).tasks.push(tid);
    }
    const pick = Array.from(groups.values())
      .sort(function (a, b) { return a.rank - b.rank || a.tasks[0] - b.tasks[0]; })
      .slice(0, 3);
    const cells = [];
    for (const g of pick) {
      const lats = [], losses = [], parts = [];
      for (const tid of g.tasks) {
        const v = info[tid];
        if (v.lat != null) lats.push(v.lat);
        if (v.loss != null) losses.push(v.loss);
        parts.push(v.full + ' ' + (v.lat == null ? '—' : Math.round(v.lat) + 'ms') + (v.loss == null ? '' : '/' + fmtLossPct(v.loss)));
      }
      const mean = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
      const latV = mean(lats), lossV = mean(losses);
      const latTxt = latV == null ? '—' : Math.round(latV) + 'ms';
      const lossTxt = lossV == null ? '—' : fmtLossPct(lossV);
      const cls = lossCls(lossV);
      const title = (g.tasks.length > 1
        ? g.key + '：' + parts.join(' · ') + ' · 平均延迟 ' + latTxt
        : info[g.tasks[0]].full + ' · 延迟 ' + latTxt) + ' · 丢包 ' + lossTxt;
      cells.push({ label: g.key, lat: latTxt, lossTxt: lossTxt, cls: cls, title: title, latVal: latV, lossVal: lossV });
    }
    const avg = allLat.length ? allLat.reduce(function (a, b) { return a + b; }, 0) / allLat.length : null;
    return { cells: cells, avg: avg };
  }

  function nodeNet(id) {
    const pd = S.pingByNode[String(id)];
    if (!pd || pd.status !== 'ready') return { cells: [], avg: null };
    if (!S.netCache || S.netCache.data !== pd.data) S.netCache = { data: pd.data, map: new Map() };
    let r = S.netCache.map.get(String(id));
    if (!r) { r = netCells(pd.data); S.netCache.map.set(String(id), r); }
    return r;
  }

  function latencyRowHtml(n) {
    const net = nodeNet(n.id);
    const cells = net.cells || [];
    if (cells.length) {
      return '<span class="pg-pfoot pg-pnet">' + cells.map(function (c) {
        return '<span class="pg-net" title="' + esc(c.title) + '"><b>' + esc(c.label) + '</b>' +
          '<span>' + esc(c.lat) + '</span><em class="' + c.cls + '">' + esc(c.lossTxt) + '</em></span>';
      }).join('') + '</span>';
    }
    if (net.avg != null) {
      return '<span class="pg-pfoot"><span>平均延迟</span><span class="pg-hi">' + Math.round(net.avg) + ' ms</span></span>';
    }
    return '';
  }

  function listCardHtml(n) {
    const m = n.metrics || {};
    const live = !!n.online && !!n.metrics;
    const memTotal = Number(n.mem_total || m.mem_total) || 0;
    const diskTotal = Number(n.disk_total || m.disk_total) || 0;
    const memP = memTotal ? Math.min(100, (Number(m.mem_used) || 0) / memTotal * 100) : 0;
    const diskP = diskTotal ? Math.min(100, (Number(m.disk_used) || 0) / diskTotal * 100) : 0;
    const cpuP = Math.max(0, Math.min(100, Number(m.cpu) || 0));
    const on = !!n.online;
    const state = on ? '在线' : (n.last_seen_ago != null ? '离线 ' + fmtAgo(n.last_seen_ago) : '离线');
    const osName = osShort(n.os);
    const sys = [osName === '未知系统' ? '' : osName, n.virt ? String(n.virt).toUpperCase() : '', n.cpu_cores ? (Number(n.cpu_cores) || 0) + ' 核' : '']
      .filter(Boolean).join(' · ') || '—';
    const rate = (v) => (live && v != null && isFinite(v) ? fmtRate(v) : '—');
    const bytes = (v) => (live && v != null && isFinite(v) ? fmtBytes(v) : '—');
    const up = live && m.uptime != null && isFinite(m.uptime) ? fmtUptime(m.uptime) : null;
    const note = n.public_remark ? String(n.public_remark) : '';
    return '<button type="button" class="pg-pcard' + (on ? '' : ' off') + '" data-pgcard="' + esc(n.id) + '" title="点开 ' + esc(n.name) + ' 的详情' + (on && up ? ' · 已运行 ' + esc(up) : '') + '">' +
      '<span class="pg-phead">' + flagHtml(n.country) + '<b class="pg-pname">' + esc(n.name) + '</b>' +
      '<span class="pg-pon">' + esc(state) + '</span></span>' +
      '<span class="pg-psub">' + esc(sys) + '</span>' +
      cardBar('CPU', cpuP, live) + cardBar('内存', memP, live) + cardBar('磁盘', diskP, live) + cardFlow(n, live) +
      '<span class="pg-pnetbox">' +
      '<span class="pg-pfoot pg-pio"><span title="实时网速">↓ ' + rate(m.net_rx) + ' ↑ ' + rate(m.net_tx) + '</span>' +
      '<span title="今日流量">↓ ' + bytes(n.day_rx) + ' ↑ ' + bytes(n.day_tx) + '</span></span>' +
      latencyRowHtml(n) +
      '</span>' +
      (note ? '<span class="pg-pre" title="' + esc(note) + '">' + esc(note) + '</span>' : '') +
      '</button>';
  }

  function listNodesSorted() {
    return S.nodes.slice().sort(function (a, b) {
      const ra = (a.online && a.metrics) ? 0 : 1;
      const rb = (b.online && b.metrics) ? 0 : 1;
      return ra - rb || (Number(a.sort) || 0) - (Number(b.sort) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0);
    });
  }

  function overlayHead(view, titleHtml, sum, extra) {
    return '<div class="pg-dash-head">' +
      (view === 'detail' ? '<button type="button" class="pg-dash-back" data-list-back title="返回列表" aria-label="返回列表">' + BACK_ICON + '</button>' : '') +
      '<b class="pg-dash-title">' + titleHtml + '</b>' +
      '<span class="pg-dash-sum" data-pglist-meta>' + esc(sum || '') + '</span>' +
      (extra || '') +
      '<button type="button" class="pg-dash-x" data-list-close title="关闭（Tab / Esc）" aria-label="关闭">✕</button>' +
      '</div>';
  }

  function listSumText(nodes) {
    const total = nodes.length;
    const on = nodes.filter(function (n) { return n.online; }).length;
    let sum = '共 ' + total + ' 台 · 在线 ' + on;
    const avgs = [];
    for (const n of nodes) { const net = nodeNet(n.id); if (net.avg != null) avgs.push(net.avg); }
    if (avgs.length) sum += ' · 平均延迟 ' + Math.round(avgs.reduce(function (a, b) { return a + b; }, 0) / avgs.length) + ' ms';
    return sum;
  }

  function listBodyHtml(nodes) {
    if (!nodes.length) {
      const msg = S.error ? S.error : (S.loaded ? '监控后端里还没有节点' : '正在读取节点…');
      return '<div class="pg-dash-empty">' + esc(msg) + '</div>';
    }
    return nodes.map(listCardHtml).join('');
  }

  function listLayerHtml() {
    const nodes = listNodesSorted();
    return '<div class="pg-dash" role="dialog" aria-modal="true" aria-label="探针列表">' +
      overlayHead('list', LIST_ICON + ' 探针列表', listSumText(nodes)) +
      '<div class="pg-dash-body" data-pglist-body>' + listBodyHtml(nodes) + '</div>' +
      '<p class="pg-dash-note">点任意一张卡片看这台机器的详情 · 数据实时刷新<span class="pg-note-kb"> · Tab 开关本面板</span></p>' +
      '<p class="pg-dash-credit">Theme: Pelagia · for Monitor.</p>' +
      '</div>';
  }

  function listSig() {
    return S.nodes.map(function (n) {
      const m = n.metrics || {};
      const live = !!n.online && !!n.metrics;
      const memT = Number(n.mem_total || m.mem_total) || 0;
      const dkT = Number(n.disk_total || m.disk_total) || 0;
      const memP = memT ? Math.round(Math.min(100, (Number(m.mem_used) || 0) / memT * 100)) : -1;
      const dkP = dkT ? Math.round(Math.min(100, (Number(m.disk_used) || 0) / dkT * 100)) : -1;
      const rate = function (v) { return live && v != null && isFinite(v) ? fmtRate(v) : ''; };
      const bytes = function (v) { return live && v != null && isFinite(v) ? fmtBytes(v) : ''; };
      const load = live && Array.isArray(m.load) && m.load.length ? (+m.load[0]).toFixed(2) : '-';
      const tcp = live && (m.tcp != null || m.udp != null) ? (Number(m.tcp) || 0) + (Number(m.udp) || 0) : -1;
      const seen = n.online ? 0 : (n.last_seen_ago != null ? Math.round(n.last_seen_ago / 60) : -1);
      const net = nodeNet(n.id);
      const latSig = net.cells.map(function (c) { return c.label + ':' + c.lat + ':' + c.lossTxt; }).join('/') + '|' + (net.avg == null ? '' : Math.round(net.avg));
      return [n.id, n.online ? 1 : 0, n.metrics ? 1 : 0, n.name, n.country, n.os, n.virt, n.cpu_cores,
        n.public_remark, n.expires_in, live ? Math.round(Number(m.cpu) || 0) : -1, memP, dkP,
        rate(m.net_rx), rate(m.net_tx), bytes(n.day_rx), bytes(n.day_tx), load, tcp,
        live && m.procs != null ? m.procs : -1, seen, latSig].join(',');
    }).join('|');
  }

  function renderList(force, rebuildShell) {
    if (!listEl || !S.listOpen || S.listView !== 'list') return;
    const sig = listSig();
    if (!force && sig === S.listSig) return;
    S.listSig = sig;
    const nodes = listNodesSorted();
    let body = listEl.querySelector('[data-pglist-body]');
    let meta = listEl.querySelector('[data-pglist-meta]');
    if (rebuildShell || !body || !meta) {
      // full shell only when opening / returning from detail; live refresh updates body in place
      listEl.innerHTML = listLayerHtml();
      return;
    }
    const active = document.activeElement;
    let focusId = null;
    if (active && body.contains(active) && active.closest) {
      const card = active.closest('.pg-pcard');
      if (card) focusId = card.dataset.pgcard;
    }
    const keep = body.scrollTop;
    body.classList.add('pg-swap');
    body.innerHTML = listBodyHtml(nodes);
    void body.offsetWidth;
    body.classList.remove('pg-swap');
    body.scrollTop = keep;
    const sum = listSumText(nodes);
    if (meta.textContent !== sum) meta.textContent = sum;
    if (focusId != null) {
      const card = body.querySelector('.pg-pcard[data-pgcard="' + String(focusId).replace(/"/g, '') + '"]');
      if (card) { try { card.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }
  }

  /* ---------------- overlay detail view (niwatori-style) ---------------- */
  const RANGES = [
    { label: '1 小时', hours: 1, points: 60 },
    { label: '24 小时', hours: 24, points: 240 },
    { label: '7 天', hours: 168, points: 336 },
  ];

  function detailRange() {
    for (const r of RANGES) if (r.hours === S.detail.hours) return r;
    return RANGES[1];
  }

  function detailFacts(node) {
    const m = node.metrics || {};
    const memT = Number(m.mem_total || node.mem_total) || 0;
    const diskT = Number(m.disk_total || node.disk_total) || 0;
    const swapT = Number(m.swap_total != null ? m.swap_total : node.swap_total) || 0;
    const load = Array.isArray(m.load) && m.load.length ? m.load.map(function (x) { return Number(x).toFixed(2); }) : null;
    const rows = [
      ['系统', [osShort(node.os), node.kernel].filter(Boolean).join(' · ')],
      ['架构', [node.arch, node.virt && node.virt !== 'none' ? String(node.virt).toUpperCase() : '', (m.procs > 0 ? m.procs + ' 进程' : '')].filter(Boolean).join(' · ')],
      ['负载', load ? load[0] : null, load ? '1 / 5 / 15 分钟：' + load.slice(0, 3).join(' ') : ''],
      ['CPU', m && m.cpu != null ? (+m.cpu).toFixed(1) + '%' : null, node.cpu_name || ''],
      [swapT > 0 ? '内存 / 交换分区' : '内存', memT > 0 ? fmtBytes(memT) + (swapT > 0 ? ' / ' + fmtBytes(swapT) : '') : null,
        m ? fmtPct(m.mem_used, memT) + ' · ' + fmtBytes(m.mem_used) + ' / ' + fmtBytes(memT) : ''],
      ['硬盘', diskT > 0 ? fmtBytes(diskT) : null, m ? fmtPct(m.disk_used, diskT) + ' · ' + fmtBytes(m.disk_used) : ''],
      ['TCP / UDP 连接', m && (m.tcp != null || m.udp != null) ? (m.tcp == null ? '—' : m.tcp) + ' / ' + (m.udp == null ? '—' : m.udp) : null],
      ['今日流量', (node.day_rx != null || node.day_tx != null) ? '↓ ' + fmtBytes(node.day_rx) + ' · ↑ ' + fmtBytes(node.day_tx) : null],
      ['在线时间', node.online ? (m && m.uptime != null ? fmtUptime(m.uptime) : null) : '离线'],
    ];
    return '<dl class="pg-grid">' + rows.filter(function (r) { return r[1] != null && r[1] !== ''; }).map(function (r) {
      return '<div class="pg-cell"><dt>' + esc(r[0]) + '</dt><dd title="' + esc(String(r[2] || r[1])) + '">' + esc(String(r[1])) + '</dd></div>';
    }).join('') + '</dl>';
  }

  function detailFactsSig(node) {
    const m = node.metrics || {};
    return [node.id, node.online ? 1 : 0, node.name, node.os, node.kernel, node.arch, node.virt, node.day_rx, node.day_tx,
      m.cpu, m.mem_used, m.mem_total, m.disk_used, m.disk_total, m.procs, m.tcp, m.udp, m.uptime,
      Array.isArray(m.load) ? m.load.map(function (x) { return (+x).toFixed(2); }).join('/') : ''].join(',');
  }

  function detailPanels(node, pts) {
    const m = node.metrics || {};
    const memT = Number(m.mem_total || node.mem_total) || 0;
    const diskT = Number(m.disk_total || node.disk_total) || 0;
    const peak = function (pick) { let hi = 0; for (const x of pts) { const v = Number(pick(x)) || 0; if (v > hi) hi = v; } return hi; };
    const cap = function (v, step, top) { return Math.min(top == null ? Infinity : top, Math.max(step, Math.ceil(v * 1.15 / step) * step)); };
    const round4 = function (v) { const t = Math.max(4, Math.ceil(v * 1.15)); return t + ((4 - (t % 4)) % 4); };
    const cpuTop = cap(peak(function (x) { return x.cpu; }), 10, 100);
    const netTop = cap(peak(function (x) { return Math.max(x.net_rx || 0, x.net_tx || 0); }), 1024);
    const connTop = round4(peak(function (x) { return Math.max(x.tcp || 0, x.udp || 0); }));
    const procTop = round4(peak(function (x) { return x.procs || 0; }));
    const fRate = function (v) { return isFinite(v) ? fmtRate(v) : '—'; };
    const fNum = function (v) { return isFinite(v) ? String(Math.round(v)) : '—'; };
    const fPct = function (v) { return isFinite(v) ? v.toFixed(1) + '%' : '—'; };
    const fBytes = function (v) { return isFinite(v) ? fmtBytes(v) : '—'; };
    return [
      { title: '网络速率', lines: [{ name: '下行', color: '#75e1c4', pick: function (x) { return x.net_rx; } }, { name: '上行', color: '#8ab8ff', pick: function (x) { return x.net_tx; } }], max: netTop, fmt: fRate },
      { title: 'TCP / UDP 连接', lines: [{ name: 'TCP', color: '#8ab8ff', pick: function (x) { return x.tcp; } }, { name: 'UDP', color: '#f09ab8', pick: function (x) { return x.udp; } }], max: connTop, fmt: fNum },
      { title: m.procs != null ? '进程 · ' + m.procs : '进程', lines: [{ name: '进程', color: '#c7a4ee', pick: function (x) { return x.procs; } }], max: procTop, fmt: fNum },
      { title: 'CPU', lines: [{ name: 'CPU', color: '#8ab8ff', pick: function (x) { return x.cpu; } }], max: cpuTop, fmt: fPct },
      { title: memT > 0 ? '内存 · ' + fmtBytes(memT) : '内存', lines: [{ name: '内存', color: '#efc382', pick: function (x) { return x.mem_used; } }], max: memT || null, fmt: fBytes },
      { title: diskT > 0 ? '硬盘 · ' + fmtBytes(diskT) : '硬盘', lines: [{ name: '硬盘', color: '#8fd88a', pick: function (x) { return x.disk_used; } }], max: diskT || null, fmt: fBytes },
    ];
  }

  function detailSummaryHtml(node) {
    const out = [];
    const d = S.detail.data;
    if (d && Array.isArray(d.metrics) && d.metrics.length) {
      const hrs = S.detail.hours || 24;
      const stepSec = Number(d.step) || (hrs * 3600 / Math.max(1, S.detail.points));
      const stepMin = stepSec / 60;
      let sumMin = 0;
      for (const p of d.metrics) sumMin += (p.minutes != null && isFinite(p.minutes) ? Number(p.minutes) : stepMin);
      const pct = Math.max(0, Math.min(100, sumMin / (hrs * 60) * 100));
      const txt = pct >= 99.95 ? '100%' : (pct >= 99 ? pct.toFixed(2) : pct.toFixed(1)) + '%';
      out.push({ k: '可用率', v: txt, cls: pct < 98 ? 'bad' : (pct < 99.9 ? 'warn' : 'ok') });
    }
    const pg = S.detail.ping;
    if (pg && pg.status === 'ready' && pg.data && Array.isArray(pg.data.ping) && pg.data.ping.length) {
      const arr = pg.data.ping;
      let sum = 0, cnt = 0, mx = 0, lost = 0;
      for (const e of arr) {
        if (e.latency != null && isFinite(e.latency)) { const v = Number(e.latency); sum += v; cnt++; if (v > mx) mx = v; }
        else lost++;
      }
      if (cnt) {
        const avg = sum / cnt;
        out.push({ k: '延迟均值', v: Math.round(avg) + ' ms', cls: avg >= 250 ? 'bad' : (avg >= 150 ? 'warn' : 'ok') });
        out.push({ k: '延迟峰值', v: Math.round(mx) + ' ms', cls: mx >= 400 ? 'bad' : (mx >= 200 ? 'warn' : 'ok') });
      }
      const lossPct = arr.length ? lost / arr.length * 100 : null;
      if (lossPct != null) {
        const lc = lossCls(lossPct);
        out.push({ k: '丢包', v: fmtLossPct(lossPct), cls: lc === 'bad' ? 'bad' : (lc === 'warn' ? 'warn' : 'ok') });
      }
    }
    if (!out.length) return '';
    return '<div class="pg-summary">' + out.map(function (x) {
      return '<span class="pg-sm ' + x.cls + '"><em>' + esc(x.k) + '</em><b>' + esc(x.v) + '</b></span>';
    }).join('') + '</div>';
  }

  function detailLayerHtml() {
    const node = nodeById(S.detail.nodeId);
    if (!node) return listLayerHtml();
    const r = detailRange();
    let body = '';
    if (S.detail.status === 'error') {
      body = '<div class="pg-dash-empty">读取历史失败：' + esc(S.detail.error || '未知错误') +
        ' <button type="button" class="action" data-detail-range="' + S.detail.hours + '">重试</button></div>';
    } else if (!S.detail.data) {
      body = '<div class="pg-dash-empty">正在读取 ' + esc(node.name) + ' 的探针数据…</div>';
    } else {
      const pts = S.detail.data.metrics || [];
      const panels = detailPanels(node, pts);
      const tab = S.detail.tab === 'lat' ? 'lat' : 'res';
      const tabsHtml = '<div class="pg-tabs">' +
        '<button type="button" class="pg-tab' + (tab === 'res' ? ' on' : '') + '" data-detail-tab="res" aria-pressed="' + (tab === 'res') + '">资源</button>' +
        '<button type="button" class="pg-tab' + (tab === 'lat' ? ' on' : '') + '" data-detail-tab="lat" aria-pressed="' + (tab === 'lat') + '">网络延迟</button>' +
        '</div>';
      let main;
      if (tab === 'lat') {
        main = latencySectionHtml(r);
      } else {
        main = '<div class="pg-chart-grid">' + panels.map(function (p, i) {
          const lg = p.lines.length < 2 ? '' : '<span class="pg-cl">' + p.lines.map(function (l) { return '<i style="background:' + l.color + '"></i>' + esc(l.name); }).join('') + '</span>';
          return '<section class="pg-cpanel"><h5><span>' + esc(p.title) + '</span>' + lg + '</h5><canvas id="pg-dch' + i + '" width="720" height="170" role="img" aria-label="' + esc(p.title) + '"></canvas></section>';
        }).join('') + '</div>' +
          '<p class="pg-note">' + (pts.length ? '最近 ' + esc(r.label) + ' · 每格 ' + esc(fmtStep(pts)) + (S.me && S.me.history_days ? ' · 探针最多保留 ' + S.me.history_days + ' 天' : '') : '这个时间窗里没有历史桶') + '</p>';
      }
      body = '<div data-pgdetail-facts>' + detailFacts(node) + '</div>' + detailSummaryHtml(node) + tabsHtml +
        '<div class="pg-ranges">' + RANGES.map(function (x) {
          return '<button type="button" class="pg-rng' + (x.hours === S.detail.hours ? ' on' : '') + '" data-detail-range="' + x.hours + '">' + esc(x.label) + '</button>';
        }).join('') + '</div>' + main;
    }
    const locateBtn = clusterOfNode(node.id) ? '<button type="button" class="pg-locate" data-detail-locate="' + esc(node.id) + '" title="在星球上定位" aria-label="在星球上定位">' + IC.pin + '<span class="pg-lt">在星球上定位</span></button>' : '';
    return '<div class="pg-dash is-detail" role="dialog" aria-modal="true" aria-label="' + esc(node.name) + ' 详情">' +
      overlayHead('detail', flagHtml(node.country) + '<span class="pg-dash-name">' + esc(node.name) + '</span>', '', locateBtn) +
      '<div class="pg-dash-detail" data-pgdetail>' + body + '</div>' +
      '<p class="pg-dash-credit">Theme: Pelagia · for Monitor.</p>' +
      '</div>';
  }

  function latencyTaskList(ping, probes) {
    const tasks = Array.from(new Set(ping.map(function (x) { return x.task_id; })));
    tasks.sort(function (a, b) {
      const ra = CARRIER_ORDER.indexOf(carrierOf(probes[a] || ('#' + a)));
      const rb = CARRIER_ORDER.indexOf(carrierOf(probes[b] || ('#' + b)));
      return (ra < 0 ? 9 : ra) - (rb < 0 ? 9 : rb) || a - b;
    });
    return tasks;
  }

  function latPalette(probes, tasks) {
    const map = {};
    const shades = {
      '电信': ['#9cc4ff', '#6f9fff', '#4f7fdb', '#3d66b8'],
      '联通': ['#a6e8a0', '#7fd07a', '#57b05f', '#3f9150'],
      '移动': ['#ffd79a', '#efbf74', '#d09a4f', '#b57f3c'],
    };
    const extra = ['#c7a4ee', '#f09ab8', '#7fd9e8', '#e8d36a', '#b0b8ff', '#ffc2a8'];
    const count = {};
    let ei = 0;
    for (const tid of tasks) {
      const nm = probes[tid] || ('#' + tid);
      const c = carrierOf(nm);
      if (shades[c]) {
        const i = count[c] || 0;
        map[tid] = shades[c][Math.min(i, shades[c].length - 1)];
        count[c] = i + 1;
      } else {
        map[tid] = extra[ei % extra.length];
        ei++;
      }
    }
    return map;
  }

  function taskLossPct(tid, lossMap, ping) {
    if (lossMap && lossMap[tid] != null && isFinite(lossMap[tid])) return Number(lossMap[tid]);
    let lost = 0, tot = 0;
    for (const e of ping) { if (e.task_id !== tid) continue; tot++; if (e.latency == null) lost++; }
    return tot ? lost / tot * 100 : null;
  }

  function latencySectionHtml(r) {
    const pg = S.detail.ping;
    if (!pg || pg.status === 'idle' || pg.status === 'loading') {
      return '<div class="pg-dash-empty">正在读取网络延迟数据…</div>';
    }
    if (pg.status === 'error') {
      return '<div class="pg-dash-empty">读取网络延迟失败：' + esc(pg.error || '未知错误') +
        ' <button type="button" class="action" data-detail-ping-retry>重试</button></div>';
    }
    const data = pg.data || {};
    const ping = data.ping || [];
    const probes = data.probes || {};
    const lossMap = data.loss || {};
    if (!ping.length) {
      const hasTasks = Object.keys(probes).length > 0;
      return '<div class="pg-dash-empty">' + (hasTasks ? '这个时间窗里没有延迟记录。' : '探针还没有配置延迟探测任务，暂时没有三网延迟数据。') + '</div>';
    }
    const tasks = latencyTaskList(ping, probes);
    const pal = latPalette(probes, tasks);
    const legend = tasks.map(function (tid) {
      const nm = probes[tid] || ('#' + tid);
      const lv = taskLossPct(tid, lossMap, ping);
      return '<span class="pg-chip" data-task="' + esc(tid) + '" title="' + esc(nm + (lv != null ? ' · 丢包 ' + fmtLossPct(lv) : '')) + '">' +
        '<i style="background:' + pal[tid] + '"></i>' + esc(nm) +
        (lv != null ? '<em class="' + lossCls(lv) + '">' + esc(fmtLossPct(lv)) + '</em>' : '') + '</span>';
    }).join('');
    return '<section class="pg-cpanel pg-lat"><h5><span>网络延迟（' + esc(r.label) + '，共 ' + tasks.length + ' 条）</span></h5>' +
      '<canvas id="pg-dlat" width="1000" height="330" role="img" aria-label="网络延迟曲线"></canvas></section>' +
      '<div class="pg-chips">' + legend + '</div>' +
      '<p class="pg-note">实线为各探测任务的平均延迟（ms）；颜色按运营商分组（电信蓝 / 联通绿 / 移动琥珀），悬停图例可高亮对应曲线；纵轴按曲线分布自适应，曲线断开表示该时段整格丢包，尖峰超出纵轴时贴顶。</p>';
  }

  function drawLatencyChart(cursorTs) {
    const canvas = document.getElementById('pg-dlat');
    const pg = S.detail.ping;
    if (!canvas || !pg || pg.status !== 'ready' || !pg.data) return;
    const ping = pg.data.ping || [];
    const probes = pg.data.probes || {};
    const W = 1000, H = 330;
    const ctx = fitCanvas(canvas, W, H);
    if (!ping.length) { ctx.fillStyle = '#8fa6b8'; ctx.font = '17px "Segoe UI",sans-serif'; ctx.fillText('暂无延迟数据', 24, 160); return; }
    const pts = ping.slice().sort(function (a, b) { return a.ts - b.ts || a.task_id - b.task_id; });
    const tasks = latencyTaskList(pts, probes);
    const pal = latPalette(probes, tasks);
    const ts0 = pts[0].ts, ts1 = pts[pts.length - 1].ts;
    const vals = [];
    for (const p of pts) if (p.latency != null && isFinite(p.latency)) vals.push(Number(p.latency));
    vals.sort(function (a, b) { return a - b; });
    const q = function (f) { return vals.length ? vals[Math.min(vals.length - 1, Math.max(0, Math.floor(vals.length * f)))] : 100; };
    const p05 = q(0.05), p95 = q(0.95);
    const span = Math.max(50, p95 - p05);
    let vmin = Math.max(0, Math.floor((p05 - span * 0.35) / 25) * 25);
    let vmax = Math.ceil((p95 + span * 0.35) / 25) * 25;
    if (vmax - vmin < 50) { const mid = (vmax + vmin) / 2; vmin = Math.max(0, mid - 25); vmax = mid + 25; }
    const L = 82, R = 978, T = 20, B = 272;
    const xOf = function (ts) { return ts1 === ts0 ? L : L + (R - L) * (ts - ts0) / (ts1 - ts0); };
    const yOf = function (v) { return B - (B - T) * Math.max(0, Math.min(1, (v - vmin) / (vmax - vmin || 1))); };
    ctx.font = '15px "Segoe UI",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 4; i++) {
      const val = vmin + (vmax - vmin) * (1 - i / 3);
      const y = yOf(val);
      ctx.fillStyle = '#93a8b9';
      ctx.fillText(Math.round(val) + ' ms', 0, y);
      ctx.strokeStyle = 'rgba(196,221,240,.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke();
    }
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#93a8b9';
    for (let i = 0; i < 5; i++) {
      const ts = ts0 + (ts1 - ts0) * i / 4;
      const x = L + (R - L) * i / 4;
      ctx.textAlign = i === 0 ? 'left' : (i === 4 ? 'right' : 'center');
      ctx.fillText(fmtDayClock(ts), i === 0 ? L : (i === 4 ? R : x), 304);
    }
    ctx.textAlign = 'left';
    const hi = S.latHi != null ? String(S.latHi) : null;
    const order = tasks.slice().sort(function (a, b) { return (String(a) === hi ? 1 : 0) - (String(b) === hi ? 1 : 0); });
    for (const tid of order) {
      const isHi = hi != null && String(tid) === hi;
      ctx.globalAlpha = hi == null ? 1 : (isHi ? 1 : 0.12);
      ctx.strokeStyle = pal[tid];
      ctx.fillStyle = pal[tid];
      ctx.lineWidth = isHi ? 3.6 : 2.2;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      let started = false, last = null;
      for (const p of pts) {
        if (p.task_id !== tid) continue;
        if (p.latency == null || !isFinite(p.latency)) { started = false; continue; }
        const x = xOf(p.ts), y = yOf(Number(p.latency));
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        last = { x: x, y: y };
      }
      ctx.stroke();
      if (last) { ctx.beginPath(); ctx.arc(last.x, last.y, isHi ? 4.2 : 3, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    if (cursorTs != null) {
      const x = xOf(cursorTs);
      ctx.strokeStyle = 'rgba(255,255,255,.30)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, B); ctx.stroke();
      ctx.setLineDash([]);
      let lo = 0, hi = pts.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].ts < cursorTs) lo = mid + 1; else hi = mid; }
      for (let i = lo; i < pts.length && pts[i].ts === cursorTs; i++) {
        const e = pts[i];
        if (e.latency != null && isFinite(e.latency)) {
          ctx.fillStyle = pal[e.task_id] || '#ffffff';
          ctx.beginPath(); ctx.arc(x, yOf(Number(e.latency)), 3, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  function detailSig() {
    const d = S.detail;
    const pg = d.ping;
    return [d.nodeId, d.status, d.hours, d.tab, d.error, d.data && d.data.metrics ? d.data.metrics.length : -1,
      pg ? pg.status + ':' + (pg.data && pg.data.ping ? pg.data.ping.length : 0) : ''].join('|');
  }

  function fitCanvas(canvas, W, H) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (!canvas.style.aspectRatio) canvas.style.aspectRatio = W + ' / ' + H;
    const cw = canvas.clientWidth || W;
    const k = Math.max(0.4, Math.min(3.2, (cw * dpr) / W));
    const bw = Math.max(1, Math.round(W * k)), bh = Math.max(1, Math.round(H * k));
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, W, H);
    return ctx;
  }

  function fmtTipTime(ts) {
    const d = new Date(ts * 1000);
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function pointAt(pts, ts) {
    let lo = 0, hi = pts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = pts[mid].ts;
      if (t === ts) return pts[mid];
      if (t < ts) lo = mid + 1; else hi = mid - 1;
    }
    return null;
  }

  function bindChartHover(canvas, model) {
    if (canvas.__pgHoverCleanup) { try { canvas.__pgHoverCleanup(); } catch (e) { /* ignore */ } }
    const host = canvas.parentElement;
    if (!host || !model.tsList.length) return;
    const tip = document.createElement('div');
    tip.className = 'pg-ctip pg-hidden';
    host.appendChild(tip);
    let evt = null, raf = 0;
    const drawHover = function () {
      raf = 0;
      const e = evt;
      if (!e) return;
      const r = canvas.getBoundingClientRect();
      const px = (e.clientX - r.left) / (r.width || 1) * model.W;
      const ts = model.tsList;
      let lo = 0, hi = ts.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (model.xOf(ts[mid]) < px) lo = mid + 1; else hi = mid; }
      const cands = [ts[lo], ts[Math.max(0, lo - 1)]];
      const best = cands.sort(function (a, b) { return Math.abs(model.xOf(a) - px) - Math.abs(model.xOf(b) - px); })[0];
      canvas.__pgCursor = best;
      model.redraw(best);
      const row = model.rows.get(best) || {};
      tip.innerHTML = '<div class="ct">' + esc(fmtTipTime(best)) + '</div>' + model.series.map(function (sr, i) {
        const has = Object.prototype.hasOwnProperty.call(row, i);
        return '<div class="cr"><i style="background:' + sr.color + '"></i><span>' + esc(sr.name) + '</span><b>' + esc(String(has ? model.fmt(row[i]) : '—')) + '</b></div>';
      }).join('');
      tip.classList.remove('pg-hidden');
      const hr = host.getBoundingClientRect();
      const hostW = host.clientWidth || 1, hostH = host.clientHeight || 1;
      const tw = tip.offsetWidth || 0, th = tip.offsetHeight || 0;
      const cx = e.clientX - hr.left, cy = e.clientY - hr.top;
      const gap = 12;
      let left = cx + gap, top = cy + gap;
      if (left + tw > hostW - 4) left = cx - tw - gap;
      if (top + th > hostH - 4) top = cy - th - gap;
      left = Math.max(4, Math.min(hostW - tw - 4, left));
      top = Math.max(4, Math.min(hostH - th - 4, top));
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    };
    const onMove = function (e) {
      if (!model.tsList.length) return;
      evt = e;
      if (!raf) raf = requestAnimationFrame(drawHover);
    };
    const onLeave = function () {
      evt = null;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      canvas.__pgCursor = null;
      model.redraw(null);
      tip.classList.add('pg-hidden');
    };
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
    canvas.__pgHoverCleanup = function () {
      canvas.removeEventListener('mousemove', onMove);
      canvas.removeEventListener('mouseleave', onLeave);
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (tip.parentNode) tip.parentNode.removeChild(tip);
    };
  }

  function drawDetailChart(canvas, panel, pts, cursorTs) {
    const W = 720, H = 170;
    const ctx = fitCanvas(canvas, W, H);
    if (!pts.length) { ctx.fillStyle = '#93a8b9'; ctx.font = '17px "Segoe UI",sans-serif'; ctx.fillText('暂无历史数据', 24, 92); return; }
    const L = 74, R = 706, T = 16, B = 132;
    const ts0 = pts[0].ts, ts1 = pts[pts.length - 1].ts;
    const xOf = function (ts) { return ts1 === ts0 ? L : L + (R - L) * (ts - ts0) / (ts1 - ts0); };
    let vmax = 0;
    for (const l of panel.lines) for (const p of pts) { const v = Number(l.pick(p)); if (isFinite(v) && v > vmax) vmax = v; }
    if (panel.max) vmax = panel.max;
    else vmax = Math.max(vmax * 1.18, 1);
    if (!(vmax > 0)) vmax = 1;
    const yOf = function (v) { return B - (B - T) * Math.max(0, Math.min(1, v / vmax)); };
    ctx.font = '14px "Segoe UI",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const val = vmax * (1 - i / 2);
      const y = yOf(val);
      ctx.fillStyle = '#93a8b9';
      ctx.fillText(panel.fmt(val), 0, y);
      ctx.strokeStyle = 'rgba(196,221,240,.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke();
    }
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#93a8b9';
    ctx.fillText(fmtDayClock(ts0), L, 158);
    ctx.textAlign = 'right';
    ctx.fillText(fmtDayClock(ts1), R, 158);
    ctx.textAlign = 'left';
    for (const l of panel.lines) {
      ctx.strokeStyle = l.color; ctx.fillStyle = l.color;
      ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      let started = false, last = null;
      for (const p of pts) {
        const v = Number(l.pick(p));
        if (!isFinite(v)) { started = false; continue; }
        const x = xOf(p.ts), y = yOf(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        last = { x: x, y: y };
      }
      ctx.stroke();
      if (last) { ctx.beginPath(); ctx.arc(last.x, last.y, 3.2, 0, Math.PI * 2); ctx.fill(); }
    }
    if (cursorTs != null) {
      const x = xOf(cursorTs);
      ctx.strokeStyle = 'rgba(255,255,255,.30)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, B); ctx.stroke();
      ctx.setLineDash([]);
      const pt = pointAt(pts, cursorTs);
      if (pt) {
        for (const l of panel.lines) {
          const v = Number(l.pick(pt));
          if (isFinite(v)) { ctx.fillStyle = l.color; ctx.beginPath(); ctx.arc(x, yOf(v), 2.8, 0, Math.PI * 2); ctx.fill(); }
        }
      }
    }
  }

  function setupPanelHover(canvas, panel, pts) {
    const W = 720, H = 170, L = 74, R = 706;
    const sorted = pts.slice().sort(function (a, b) { return a.ts - b.ts; });
    const tsList = sorted.map(function (p) { return p.ts; });
    const ts0 = tsList[0], ts1 = tsList[tsList.length - 1];
    const xOf = function (ts) { return ts1 === ts0 ? L : L + (R - L) * (ts - ts0) / (ts1 - ts0); };
    const rows = new Map();
    for (const p of sorted) {
      rows.set(p.ts, panel.lines.map(function (l) { const v = Number(l.pick(p)); return v == null || !isFinite(v) ? null : v; }));
    }
    bindChartHover(canvas, {
      W: W, H: H, xOf: xOf, tsList: tsList, rows: rows,
      series: panel.lines.map(function (l) { return { name: l.name, color: l.color }; }),
      fmt: function (v) { return v == null || !isFinite(v) ? '—' : panel.fmt(v); },
      redraw: function (c) { try { drawDetailChart(canvas, panel, sorted, c); } catch (e) { /* ignore */ } },
    });
  }

  function setupLatencyHover(canvas, data) {
    const W = 1000, H = 330, L = 82, R = 978;
    const ping = data.ping || [];
    const probes = data.probes || {};
    const pts = ping.slice().sort(function (a, b) { return a.ts - b.ts || a.task_id - b.task_id; });
    if (!pts.length) return;
    const tasks = latencyTaskList(pts, probes);
    const pal = latPalette(probes, tasks);
    const tsList = Array.from(new Set(pts.map(function (x) { return x.ts; }))).sort(function (a, b) { return a - b; });
    const ts0 = tsList[0], ts1 = tsList[tsList.length - 1];
    const xOf = function (ts) { return ts1 === ts0 ? L : L + (R - L) * (ts - ts0) / (ts1 - ts0); };
    const idx = {};
    tasks.forEach(function (tid, i) { idx[tid] = i; });
    const rows = new Map();
    for (const p of pts) {
      let r = rows.get(p.ts);
      if (!r) { r = new Array(tasks.length); rows.set(p.ts, r); }
      const i = idx[p.task_id];
      if (i != null) r[i] = (p.latency == null || !isFinite(p.latency)) ? null : Number(p.latency);
    }
    bindChartHover(canvas, {
      W: W, H: H, xOf: xOf, tsList: tsList, rows: rows,
      series: tasks.map(function (tid) { return { name: probes[tid] || ('#' + tid), color: pal[tid] }; }),
      fmt: function (v) { return v == null ? '无响应' : Math.round(v) + ' ms'; },
      redraw: function (c) { try { drawLatencyChart(c); } catch (e) { /* ignore */ } },
    });
  }

  function drawDetailCharts() {
    if (S.detail.tab === 'lat') {
      const canvas = document.getElementById('pg-dlat');
      const pg = S.detail.ping;
      if (!canvas || !pg || pg.status !== 'ready' || !pg.data) return;
      setupLatencyHover(canvas, pg.data);
      drawLatencyChart(null);
      return;
    }
    if (!S.detail.data) return;
    const node = nodeById(S.detail.nodeId);
    if (!node) return;
    const pts = S.detail.data.metrics || [];
    const panels = detailPanels(node, pts);
    panels.forEach(function (p, i) {
      const c = document.getElementById('pg-dch' + i);
      if (!c) return;
      setupPanelHover(c, p, pts);
      try { drawDetailChart(c, p, pts, null); } catch (e) { /* ignore */ }
    });
  }

  function renderOverlay(force) {
    if (!listEl || !S.listOpen) return;
    if (S.listView !== 'detail') { renderList(force); return; }
    const sig = detailSig();
    if (!force && sig === S.detailSig) return;
    S.detailSig = sig;
    const old = listEl.querySelector('[data-pgdetail]');
    const keep = old ? old.scrollTop : 0;
    listEl.innerHTML = detailLayerHtml();
    const nd = listEl.querySelector('[data-pgdetail]');
    if (nd) nd.scrollTop = keep;
    drawDetailCharts();
  }

  function refreshDetailLive() {
    if (!S.listOpen || S.listView !== 'detail') return;
    const node = nodeById(S.detail.nodeId);
    const el = listEl.querySelector('[data-pgdetail-facts]');
    if (!node || !el) return;
    const sig = detailFactsSig(node);
    if (sig === S.detailFactsSig) return;
    S.detailFactsSig = sig;
    el.innerHTML = detailFacts(node);
  }

  async function loadDetail() {
    const id = S.detail.nodeId;
    if (id == null) return;
    const reqId = ++S.detail.reqId;
    S.detail.status = 'loading'; S.detail.error = '';
    if (!S.detail.ping) loadDetailPing();
    S.detailSig = '';
    if (S.listOpen && S.listView === 'detail') renderOverlay(true);
    try {
      const d = await api('/nodes/' + encodeURIComponent(id) + '/metrics?hours=' + S.detail.hours + '&points=' + S.detail.points + '&series=metrics', 20000);
      if (reqId !== S.detail.reqId || S.detail.nodeId !== id) return;
      S.detail.data = d && Array.isArray(d.metrics) ? d : { metrics: [] };
      S.detail.status = 'ready';
    } catch (e) {
      if (reqId !== S.detail.reqId || S.detail.nodeId !== id) return;
      S.detail.status = 'error';
      S.detail.error = (e && e.message) || '读取失败';
      S.detail.data = null;
    }
    if (S.listOpen && S.listView === 'detail' && S.detail.nodeId === id) renderOverlay(true);
  }

  async function loadDetailPing() {
    const id = S.detail.nodeId;
    if (id == null) return;
    const reqId = ++S.detail.pingReq;
    S.detail.ping = { status: 'loading', data: null, error: '' };
    if (S.listOpen && S.listView === 'detail') renderOverlay(true);
    try {
      const d = await api('/nodes/' + encodeURIComponent(id) + '/metrics?hours=' + S.detail.hours + '&points=' + S.detail.points + '&series=ping', 20000);
      if (reqId !== S.detail.pingReq || S.detail.nodeId !== id) return;
      S.detail.ping = { status: 'ready', data: d && Array.isArray(d.ping) ? d : { ping: [], probes: {}, loss: {} }, error: '' };
    } catch (e) {
      if (reqId !== S.detail.pingReq || S.detail.nodeId !== id) return;
      S.detail.ping = { status: 'error', data: null, error: (e && e.message) || '读取失败' };
    }
    if (S.listOpen && S.listView === 'detail' && S.detail.nodeId === id) renderOverlay(true);
  }

  function locateInPlanet(id) {
    const node = nodeById(id);
    if (!node) return;
    if (S.no3d) return;
    closeList();
    selectNode(id, { panel: true });
    if (clusterOfNode(id)) notice('已定位到 ' + node.name);
    else notice(node.name + ' 没有城市坐标，已在左栏显示观测');
  }

  function openNodeDetail(id) {
    const node = nodeById(id);
    if (!node) return;
    if (!listEl) return;
    if (!S.listOpen) {
      S.listOpen = true;
      setListVisible(true);
      pulseEnter();
    }
    S.listView = 'detail';
    S.listSig = '';
    S.detail.nodeId = String(id);
    S.lastCardId = String(id);
    S.detail.hours = 24; S.detail.points = 240;
    S.detail.tab = 'res';
    S.latHi = null;
    S.detail.data = null; S.detail.status = 'loading'; S.detail.error = '';
    S.detail.ping = null; S.detail.pingReq++;
    S.detailSig = ''; S.detailFactsSig = '';
    listEl.innerHTML = detailLayerHtml();
    drawDetailCharts();
    const back = listEl.querySelector('[data-list-back]');
    if (back) { try { back.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    selectNode(id, { panel: false });
    loadDetail();
  }

  function backToList() {
    if (!listEl || !S.listOpen) return;
    S.listView = 'list';
    S.latHi = null;
    S.detail.nodeId = null;
    S.detail.data = null; S.detail.status = 'idle'; S.detail.reqId++;
    S.detail.ping = null; S.detail.pingReq++;
    S.listSig = '';
    S.listOpen = true;
    clearSelection();
    renderList(true, true);
    setTimeout(function () {
      const want = S.lastCardId != null ? String(S.lastCardId).replace(/"/g, '') : null;
      const c = (want != null && listEl.querySelector('.pg-pcard[data-pgcard="' + want + '"]')) || listEl.querySelector('.pg-pcard');
      if (c) { try { c.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }, 0);
  }

  async function loadPings(force) {
    if (!S.nodes.length || S.pingBusy) return;
    const now = Date.now();
    if (!force && S.pingAt && now - S.pingAt < 60000) return;
    S.pingBusy = true;
    S.pingAt = now;
    const reqId = ++S.pingReq;
    const queue = S.nodes.map(function (n) { return String(n.id); });
    const worker = async function () {
      for (;;) {
        const id = queue.shift();
        if (id == null) return;
        const cur = S.pingByNode[id];
        if (!force && cur && cur.status === 'ready' && now - cur.at < 60000) continue;
        try {
          const d = await api('/nodes/' + encodeURIComponent(id) + '/metrics?hours=1&points=60&series=ping', 15000);
          if (reqId !== S.pingReq) return;
          S.pingByNode[id] = { status: 'ready', at: Date.now(), data: d && Array.isArray(d.ping) ? d : { ping: [], probes: {}, loss: {} }, error: '' };
        } catch (e) {
          if (reqId !== S.pingReq) return;
          if (!S.pingByNode[id] || S.pingByNode[id].status !== 'ready') {
            S.pingByNode[id] = { status: 'error', at: 0, data: null, error: (e && e.message) || '读取失败' };
          }
        }
      }
    };
    const workers = [];
    const wn = Math.min(4, Math.max(1, queue.length));
    for (let i = 0; i < wn; i++) workers.push(worker());
    try { await Promise.all(workers); } catch (e) { /* ignore */ }
    if (reqId === S.pingReq) {
      for (const c of S.clusters.values()) { try { paintCluster(c); } catch (e) { /* ignore */ } }
      updateStatusPill();
      updateTicker();
      if (S.listOpen && S.listView === 'list') renderList(false);
    }
    S.pingBusy = false;
  }

  let enterTimer = 0;
  function setListVisible(open) {
    if (!listEl) return;
    listEl.classList.toggle('pg-list-closed', !open);
    if (open) {
      listEl.removeAttribute('aria-hidden');
      listEl.removeAttribute('inert');
    } else {
      listEl.setAttribute('aria-hidden', 'true');
      listEl.setAttribute('inert', '');
    }
    const hud = document.getElementById('hud');
    if (hud) {
      if (open) hud.setAttribute('inert', '');
      else hud.removeAttribute('inert');
    }
    if (no3dNote) no3dNote.hidden = open;
  }

  function pulseEnter() {
    if (!listEl) return;
    listEl.classList.add('pg-enter');
    clearTimeout(enterTimer);
    enterTimer = setTimeout(function () { if (listEl) listEl.classList.remove('pg-enter'); }, 260);
  }

  function openList() {
    if (!listEl) return;
    S.listOpen = true;
    S.listView = 'list';
    S.latHi = null;
    S.detail.nodeId = null; S.detail.data = null; S.detail.status = 'idle'; S.detail.reqId++;
    S.detail.ping = null; S.detail.pingReq++;
    S.listSig = '';
    renderList(true, true);
    setListVisible(true);
    pulseEnter();
    setTimeout(function () {
      const c = listEl.querySelector('[data-list-close]');
      if (c) { try { c.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }, 0);
    loadPings(false);
  }

  function closeList() {
    if (!listEl || !S.listOpen) return;
    const wasDetail = S.listView === 'detail';
    S.listOpen = false;
    S.listView = 'list';
    S.latHi = null;
    S.detail.nodeId = null; S.detail.data = null; S.detail.status = 'idle'; S.detail.reqId++;
    S.detail.ping = null; S.detail.pingReq++;
    setListVisible(false);
    const b = S.no3d && no3dNote ? no3dNote.querySelector('button') : document.getElementById('explore');
    if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    if (wasDetail) clearSelection();
  }

  function toggleList() { if (S.listOpen) closeList(); else openList(); }

  function decorateChrome() {
    // nav labels: explore -> 节点 ; save -> 关于 (info icon; gear stays on the admin entry)
    const ex = document.querySelector('nav #explore');
    if (ex) {
      const sp = ex.querySelector('span'); if (sp) sp.textContent = '节点';
      ex.title = '节点 · 1（未选中时打开探针列表）'; ex.setAttribute('aria-label', '节点');
    }
    const hi = document.querySelector('nav #history');
    if (hi) {
      const sp = hi.querySelector('span'); if (sp) sp.textContent = '预警';
      hi.title = '到期预警与异常记录 · 4'; hi.setAttribute('aria-label', '到期预警与异常记录');
    }
    const ac = document.querySelector('nav #act');
    if (ac) {
      const sp = ac.querySelector('span'); if (sp) sp.textContent = '生态';
      ac.title = '生态干预 · 3'; ac.setAttribute('aria-label', '生态干预');
    }
    const sv = document.querySelector('nav #save');
    if (sv) {
      const sp = sv.querySelector('span'); if (sp) sp.textContent = '关于';
      sv.title = '关于 · 5'; sv.setAttribute('aria-label', '关于');
      const old = sv.querySelector('svg'); if (old) old.outerHTML = IC.info;
    }
    if (document.querySelector('nav #history')) updateNavBadge();
    const hs = document.getElementById('hint');
    if (hs) {
      const spans = hs.querySelectorAll('span');
      if (spans.length >= 3) spans[spans.length - 1].textContent = '点击星标';
      if (!hs.querySelector('[data-pghint-tab]')) {
        const em = document.createElement('em'); em.textContent = '·';
        const sp = document.createElement('span'); sp.textContent = 'Tab 探针列表'; sp.setAttribute('data-pghint-tab', '1');
        hs.appendChild(em); hs.appendChild(sp);
      }
    }
    // any pre-rendered "自然寻踪" strings in the top help tooltip text
    const helpBtn = document.getElementById('help');
    if (helpBtn) { helpBtn.title = '观测手册 · ?'; helpBtn.setAttribute('aria-label', '观测手册'); }
    const topBar = document.getElementById('top');
    if (topBar && !document.getElementById('pg-admin')) {
      const a = document.createElement('a');
      a.id = 'pg-admin';
      a.className = 'icon';
      a.href = '/admin/';
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = '探针后台（仅授权网络可访问）';
      a.setAttribute('aria-label', '探针后台');
      a.innerHTML = IC.gear;
      if (helpBtn && helpBtn.parentElement === topBar) topBar.insertBefore(a, helpBtn);
      else topBar.appendChild(a);
    }
  }

  function findHit(px, py, radius) {
    const R = radius || 20, rr = R * R;
    let best = null, bd = rr;
    for (const m of S.members.values()) {
      const c = S.clusters.get(m.cluster);
      if (!c || !c.expanded || !m.visible) continue;
      const dx = m.sx - px, dy = (m.sy - 4) - py;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = { type: 'node', id: m.id, cluster: c.key }; }
    }
    if (best) return best;
    for (const c of S.clusters.values()) {
      if (!c.visible || c.expanded) continue;
      const dx = c.sx - px, dy = (c.sy - 4) - py;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = { type: 'cluster', key: c.key, id: c.nodes.length === 1 ? String(c.nodes[0].id) : null }; }
    }
    return best;
  }

  function findMarkerNear(px, py, radius) { return findHit(px, py, radius); }

  function wireEvents(no3d) {
    const hud = document.getElementById('hud');
    const sheet = document.getElementById('sheet');
    const canvas = PG ? PG.renderer.domElement : null;

    // nav / help interception (capture: runs before the app's own #hud click handler)
    if (hud) hud.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.id === 'pg-status') {
        e.stopPropagation(); e.stopImmediatePropagation();
        openList();
        return;
      }
      if (btn.id === 'pg-news') {
        e.stopPropagation(); e.stopImmediatePropagation();
        const it = TICKER.cur;
        if (it && it.act && it.act.node != null) selectNode(it.act.node);
        else if (it && it.act && it.act.panel) openPanel(it.act.panel);
        else openList();
        return;
      }
      if (btn.closest('nav')) {
        if (btn.id === 'explore' || btn.id === 'history' || btn.id === 'save') {
          e.stopPropagation(); e.stopImmediatePropagation();
          if (btn.id === 'explore') openNodeEntry();
          else togglePanel(btn.id === 'history' ? 'alerts' : 'about');
        } else {
          // the app opens its own panels (layers / act): our panel state resets on the next frame
          S.panel = '';
        }
        return;
      }
      if (btn.id === 'help') {
        e.stopPropagation(); e.stopImmediatePropagation();
        togglePanel('help');
        return;
      }
      if (btn.id === 'home') { clearSelection(); return; }
      if (btn.id === 'close') {
        const wasPanel = S.panel;
        S.panel = '';
        if (wasPanel === 'node') clearSelection();
      }
    }, true);

    // panel content actions
    if (sheet) sheet.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const ds = btn.dataset;
      if (ds.node != null) { e.stopPropagation(); selectNode(ds.node); return; }
      if (ds.pgAct) {
        e.stopPropagation();
        const act = ds.pgAct;
        if (act === 'retry') { S.error = ''; refreshNodes(); renderPanel(false); }
        else if (act === 'ops-refresh') loadOps(true);
        else if (act === 'dive' && ds.id != null) diveToSelected(ds.id);
        else if (act === 'detail' && ds.id != null) openNodeDetail(ds.id);
        return;
      }
    });
    // while one of OUR panels is showing, keep the app's #hud handler away from its buttons;
    // for the app's own panels (layers / act) clicks must bubble so its delegated handler runs.
    if (sheet) sheet.addEventListener('click', (e) => { if (S.panel) e.stopPropagation(); }, false);

    // labels & tooltip: click to select / open a city
    if (labelsEl) labelsEl.addEventListener('click', (e) => {
      const row = e.target.closest('.pg-tip-row');
      if (row) { e.stopPropagation(); selectNode(row.dataset.node); return; }
      const b = e.target.closest('.pg-label');
      if (!b) return;
      e.stopPropagation();
      if (b.dataset.cluster != null) openCluster(b.dataset.cluster);
      else if (b.dataset.node != null) selectNode(b.dataset.node);
    });
    if (labelsEl) labelsEl.addEventListener('pointerover', (e) => {
      const b = e.target.closest('.pg-label');
      if (!b) return;
      if (b.dataset.cluster != null) { S.hover = b.dataset.cluster; S.hoverNode = null; return; }
      if (b.dataset.node != null) {
        const m = S.members.get(String(b.dataset.node));
        if (m) { S.hover = m.cluster; S.hoverNode = m.id; }
        else { const c = clusterOfNode(b.dataset.node); if (c) { S.hover = c.key; S.hoverNode = null; } }
      }
    });
    if (labelsEl) labelsEl.addEventListener('pointerout', (e) => {
      const to = e.relatedTarget;
      if (!to || !(to.closest && to.closest('.pg-label,.pg-tip'))) { S.hover = null; S.hoverNode = null; }
    });

    // the onboarding view-fit only runs before the visitor touches anything
    window.addEventListener('pointerdown', () => { S.touched = true; }, true);
    window.addEventListener('wheel', () => { S.touched = true; }, { capture: true, passive: true });
    window.addEventListener('keydown', () => { S.touched = true; }, true);

    // pointer tracking (hover)
    if (!no3d) window.addEventListener('pointermove', (e) => {
      S.mouse = {
        x: e.clientX, y: e.clientY,
        target: e.target === canvas ? 'canvas' : 'other',
        overLabel: !!(e.target.closest && e.target.closest('.pg-label')),
        overTip: !!(e.target.closest && e.target.closest('.pg-tip')),
      };
    }, true);
    if (!no3d) window.addEventListener('pointerleave', () => { S.mouse = null; });

    // star / city clicks on the canvas — capture phase so the app's own select() doesn't fire
    if (canvas) window.addEventListener('pointerdown', (e) => {
      if (e.target !== canvas || e.button !== 0) return;
      const hit = findHit(e.clientX, e.clientY, 20);
      if (hit) {
        S.press = { hit: hit, x: e.clientX, y: e.clientY, t: performance.now() };
        e.stopPropagation();
      }
    }, true);
    if (canvas) window.addEventListener('pointerup', (e) => {
      if (!S.press) return;
      const p = S.press; S.press = null;
      const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      e.stopPropagation();
      if (moved >= 8 || performance.now() - p.t >= 700) return;
      if (p.hit.type === 'node') selectNode(p.hit.id);
      else openCluster(p.hit.key);
    }, true);

    // keyboard: our shortcuts run in capture so the app's handlers don't double-fire
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === 'Escape') {
        if (S.listOpen) { e.stopPropagation(); e.preventDefault(); if (S.listView === 'detail') backToList(); else closeList(); return; }
        if (S.panel) { e.stopPropagation(); e.preventDefault(); closePanel(); }
        return;
      }
      if (typing) return;
      if (e.key === 'Tab' && !e.shiftKey) {
        e.stopPropagation(); e.preventDefault(); toggleList(); return;
      }
      if (S.listOpen) {
        // modal open: don't let our nav shortcuts or the app's planet shortcuts fire behind it
        if (e.key !== ' ' && e.key !== 'Enter') e.stopPropagation();
        return;
      }
      if (no3d) return;
      const k = e.key.toLowerCase();
      if (k === 'r') clearSelection();
      else if (k === '1') { e.stopPropagation(); e.preventDefault(); openNodeEntry(); }
      else if (k === '4') { e.stopPropagation(); e.preventDefault(); togglePanel('alerts'); }
      else if (k === '5') { e.stopPropagation(); e.preventDefault(); togglePanel('about'); }
      else if (e.key === '?') { e.stopPropagation(); e.preventDefault(); togglePanel('help'); }
    }, true);

    // probe-list dashboard: card -> detail view, back, ×, 关于, range chips
    if (listEl) {
      listEl.addEventListener('click', (e) => {
        if (e.target === listEl) { closeList(); return; }
        const x = e.target.closest('[data-list-close]');
        if (x) { e.stopPropagation(); closeList(); return; }
        const bk = e.target.closest('[data-list-back]');
        if (bk) { e.stopPropagation(); backToList(); return; }
        const lc = e.target.closest('[data-detail-locate]');
        if (lc) { e.stopPropagation(); locateInPlanet(lc.dataset.detailLocate); return; }
        const tb = e.target.closest('[data-detail-tab]');
        if (tb) {
          e.stopPropagation();
          const tab = tb.dataset.detailTab === 'lat' ? 'lat' : 'res';
          if (tab !== S.detail.tab) {
            S.detail.tab = tab;
            S.latHi = null;
            S.detailSig = '';
            renderOverlay(true);
            if (tab === 'lat' && (!S.detail.ping || S.detail.ping.status === 'idle')) loadDetailPing();
          }
          return;
        }
        const pr = e.target.closest('[data-detail-ping-retry]');
        if (pr) { e.stopPropagation(); loadDetailPing(); return; }
        const rg = e.target.closest('[data-detail-range]');
        if (rg) {
          e.stopPropagation();
          const h = Number(rg.dataset.detailRange);
          const r = RANGES.find(function (z) { return z.hours === h; });
          if (r) {
            if (r.hours !== S.detail.hours) {
              S.detail.hours = r.hours; S.detail.points = r.points; S.detail.data = null;
              S.detail.ping = null; S.detail.pingReq++;
            }
            loadDetail();
          }
          return;
        }
        const card = e.target.closest('[data-pgcard]');
        if (card) { e.stopPropagation(); openNodeDetail(card.dataset.pgcard); }
      });
      listEl.addEventListener('pointerover', (e) => {
        if (S.listView !== 'detail' || S.detail.tab !== 'lat') return;
        const ch = e.target && e.target.closest ? e.target.closest('.pg-chip[data-task]') : null;
        const tv = ch ? String(ch.dataset.task) : null;
        if (tv !== S.latHi) { S.latHi = tv; drawLatencyChart(); }
      });
      listEl.addEventListener('pointerleave', () => {
        if (S.latHi != null) { S.latHi = null; if (S.listView === 'detail' && S.detail.tab === 'lat') drawLatencyChart(); }
      });
    }
    window.addEventListener('pointerdown', (e) => {
      if (!S.listOpen) return;
      const t = e.target;
      if (t && t.closest && t.closest('#pg-list')) return;
      closeList();
    }, true);

    // sync when the panel gets closed from the outside (close button / app state changes)
    let pgResizeT = 0;
    window.addEventListener('resize', () => {
      placeStatusPill();
      if (!S.listOpen || S.listView !== 'detail') return;
      clearTimeout(pgResizeT);
      pgResizeT = setTimeout(() => { try { drawDetailCharts(); } catch (e) { /* ignore */ } }, 140);
    });
  }

  function refreshNodes() {
    api('/nodes', 12000).then((d) => {
      if (!d || !Array.isArray(d.nodes)) throw new ApiError(0, '节点数据格式不对');
      applyNodes(d.nodes);
    }).catch((e) => {
      S.error = (e && e.message) || '读取失败';
      onNodesChanged();
    });
  }

  /* ---------------- boot ---------------- */
  function startPlanet() {
    patchPlaceNames(PG);
    T3 = PG.THREE;
    initShared();

    labelsEl = document.createElement('div');
    labelsEl.id = 'pg-labels';
    document.body.appendChild(labelsEl);

    linesSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    linesSvg.id = 'pg-lines';
    linesSvg.setAttribute('aria-hidden', 'true');
    labelsEl.appendChild(linesSvg);

    tipEl = document.createElement('div');
    tipEl.id = 'pg-tip';
    tipEl.className = 'pg-tip hidden';
    labelsEl.appendChild(tipEl);

    shared.canHover = !(window.matchMedia && window.matchMedia('(hover: none)').matches);

    listEl = document.createElement('div');
    listEl.id = 'pg-list';
    listEl.className = 'pg-list-closed';
    document.body.appendChild(listEl);
    setListVisible(false);

    probeGroup = new T3.Group();
    probeGroup.name = 'probe-beacons';
    PG.group.add(probeGroup);

    const hudEl = document.getElementById('hud');
    if (hudEl) {
      newsEl = document.createElement('button');
      newsEl.type = 'button';
      newsEl.id = 'pg-news';
      newsEl.className = 'pg-news lv-none';
      newsEl.innerHTML = '<span class="signal"></span><span class="pg-news-head">探针事件</span><span class="pg-news-text"></span>';
      hudEl.appendChild(newsEl);
      statusEl = document.createElement('button');
      statusEl.type = 'button';
      statusEl.id = 'pg-status';
      statusEl.className = 'pg-status';
      hudEl.appendChild(statusEl);
    }

    loadTransitions();
    decorateChrome();
    applyBrandTitle();
    wireEvents(false);
    updateStatusPill();
    updateNavBadge();
    updateTicker();
    placeStatusPill();

    // restore cached site name early
    try {
      const cached = localStorage.getItem(SITE_KEY);
      if (cached) document.title = cached;
    } catch (e) { /* ignore */ }

    startLive();
    setTimeout(placeStatusPill, 350);
    setInterval(function () {
      if (TICKER.items.length > 1) {
        TICKER.idx = (TICKER.idx + 1) % TICKER.items.length;
        renderTickerItem();
      }
    }, 6000);

    const loop = () => {
      requestAnimationFrame(loop);
      try { updateOverlay(); } catch (e) { /* never let the overlay take the planet down */ }
    };
    requestAnimationFrame(loop);

    // keep the app's own panel closings in sync
    setInterval(() => {
      const panel = document.getElementById('panel');
      if (S.panel && panel && panel.hidden) {
        const wasPanel = S.panel;
        S.panel = '';
        document.querySelectorAll('nav button').forEach((b) => b.classList.remove('active'));
        if (wasPanel === 'node') clearSelection();
      }
      if (S.loaded && S.nodes.length && !S.pingBusy && (!S.pingAt || Date.now() - S.pingAt > (S.listOpen ? 60000 : 120000))) {
        loadPings(false);
      }
    }, 400);

    // test / QA hook
    exposeProbeApi();
  }

  function exposeProbeApi() {
    window.__pgProbe = {
      S: S,
      selectNode: selectNode,
      openCluster: openCluster,
      openPanel: openPanel,
      closePanel: closePanel,
      renderPanel: renderPanel,
      loadOps: loadOps,
      openNodeDetail: openNodeDetail,
      backToList: backToList,
      loadDetail: loadDetail,
      loadDetailPing: loadDetailPing,
      loadPings: loadPings,
      renderOverlay: renderOverlay,
      refreshNodes: refreshNodes,
      findHit: findHit,
      findMarkerNear: findMarkerNear,
      clusterOfNode: clusterOfNode,
      toggleList: toggleList,
      openList: openList,
      closeList: closeList,
      openNodeEntry: openNodeEntry,
      locateInPlanet: locateInPlanet,
      updateTicker: updateTicker,
      tickerItems: tickerItems,
      updateStatusPill: updateStatusPill,
      updateNavBadge: updateNavBadge,
      clusterHealth: clusterHealth,
    };
  }

  /* ---------------- no-WebGL fallback: the probe list, directly ---------------- */
  function webgl2Available() {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return false;
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }

  function initNo3d() {
    if (S.no3d) return;
    S.no3d = true;
    document.body.classList.add('pg-no3d');
    const bootEl = document.getElementById('boot');
    if (bootEl) { bootEl.classList.add('off'); bootEl.style.display = 'none'; }
    const space = document.getElementById('space');
    if (space) space.style.display = 'none';
    const hudEl = document.getElementById('hud');
    if (hudEl) hudEl.style.display = 'none';

    shared.canHover = !(window.matchMedia && window.matchMedia('(hover: none)').matches);
    listEl = document.createElement('div');
    listEl.id = 'pg-list';
    listEl.className = 'pg-list-closed';
    document.body.appendChild(listEl);
    setListVisible(false);

    no3dNote = document.createElement('div');
    no3dNote.id = 'pg-no3d';
    no3dNote.innerHTML = '<b>3D 星球没有启动</b>' +
      '<p>当前浏览器不支持 WebGL 2，已改用探针列表展示；节点状态与读数仍可正常读取。</p>' +
      '<button type="button">打开探针列表</button>';
    no3dNote.hidden = true;
    const openBtn = no3dNote.querySelector('button');
    if (openBtn) openBtn.addEventListener('click', function () { openList(); });
    document.body.appendChild(no3dNote);

    loadTransitions();
    wireEvents(true);
    applyTitle();
    startLive();
    openList();
    exposeProbeApi();
  }

  function boot() {
    if (!webgl2Available()) { initNo3d(); return; }
    (function wait() {
      PG = window.__pg;
      if (PG) { startPlanet(); return; }
      const bootEl = document.getElementById('boot');
      if (bootEl && (bootEl.querySelector('p') || /WebGL/i.test(bootEl.textContent || ''))) { initNo3d(); return; }
      setTimeout(wait, 80);
    })();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
