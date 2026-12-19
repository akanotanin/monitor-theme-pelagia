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
  function fmtAgeSec(sec) {
    if (sec == null || !isFinite(sec)) return '';
    if (sec < 60) return Math.max(1, Math.round(sec)) + ' 秒前';
    if (sec < 3600) return Math.round(sec / 60) + ' 分钟前';
    return Math.round(sec / 3600) + ' 小时前';
  }
  function fmtClockSec(ms) {
    if (!ms) return '—';
    const d = new Date(ms);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  /* ---------------- health thresholds (single source of truth) ----------------
   * 1h loss comes from /metrics?series=ping (loss map + last latency);
   * latency is the mean of each task's latest valid value;
   * loss severity uses both the node mean and the worst carrier cell so one bad
   * line in a multi-node city is never averaged away. */
  const HEALTH = {
    freshMs: 15000,
    loss: { warn: 1, bad: 5, worstWarn: 5, worstBad: 10 },
    latency: { warn: 180, bad: 250 },
    peak: { warn: 200, bad: 400 },
    traffic: { warn: 80, bad: 95 },
    expiry: { warn: 30, bad: 7 },
    gap: { warnMin: 1, badMin: 30 },
    cpu: { warn: 80, bad: 95 },
    mem: { warn: 90, bad: 95 },
    disk: { warn: 90, bad: 95 },
  };
  const STATE_RANK = { bad: 3, warn: 2, unknown: 1, ok: 0 };
  const REASON_LABEL = {
    offline: '离线', loss: '丢包', latency: '延迟', traffic: '流量', expiry: '到期',
    gap: '离线/缺桶', cpu: 'CPU', mem: '内存', disk: '磁盘', peak: '延迟峰值',
  };
  const REASON_PRIORITY = {
    offline: 100, loss: 90, latency: 80, expiry: 70, traffic: 60, gap: 55,
    cpu: 50, mem: 45, disk: 40, peak: 30,
  };
  function reasonCmp(a, b) {
    // Expiry counts down: fewer days left (expired < today < N days) is worse.
    // Every other reason is a magnitude where higher is worse.
    const av = a.key === 'expiry' ? -(Number(a.value) || 0) : (Number(a.value) || 0);
    const bv = b.key === 'expiry' ? -(Number(b.value) || 0) : (Number(b.value) || 0);
    return (STATE_RANK[b.sev] - STATE_RANK[a.sev])
      || ((REASON_PRIORITY[b.key] || 0) - (REASON_PRIORITY[a.key] || 0))
      || (bv - av);
  }
  function healthIcon(state) {
    return state === 'bad' ? '▲' : state === 'warn' ? '△' : state === 'unknown' ? '◌' : state === 'stale' ? '◌' : '●';
  }
  function stateWord(state) {
    return state === 'bad' ? '异常' : state === 'warn' ? '注意' : state === 'unknown' ? '检测中' : state === 'stale' ? '数据过期' : '正常';
  }
  function cityShort(reg) {
    const label = (reg && reg.label) || '';
    if (label === 'Frankfurt am Main') return 'Frankfurt';
    return label;
  }
  function nodeShortName(node) {
    const reg = regionOf(node);
    const city = reg ? cityShort(reg) : '';
    let n = String(node.name || '');
    if (city) {
      const escCity = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('(?:\\s+' + escCity + ')(\\s+Gen\\s*\\d+)?$', 'i');
      if (re.test(n)) n = n.replace(re, '$1').trim();
      if (!n) n = city;
    }
    return n;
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
    try {
      // Chinese display name: the Chinese alternative already present in every
      // city regex (e.g. 东京|東京); only used when the node's own name/group is
      // written in Chinese, so English-named fleets keep their English labels.
      const zh = (String(c.re).match(/[\u3400-\u9fff]+/g) || [])[0] || '';
      return [new RegExp(c.re, c.flags), c.ll, c.name, zh];
    } catch (e) { return null; }
  }).filter(Boolean);

  function cityHint(node) {
    const text = [node.name, node.group].filter(Boolean).join(' ');
    const cjk = /[\u3400-\u9fff]/.test(text);
    for (const h of CITY_RULES) {
      const m = h[0].exec(text);
      if (!m) continue;
      const zh = cjk ? (/[\u3400-\u9fff]/.test(m[0]) ? m[0] : (h[3] || '')) : '';
      return { ll: h[1], name: h[2], zh: zh };
    }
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
    const label = (hint && hint.zh) || city || countryZh(code) || code || '未知位置';
    return { code: code, city: city, label: label, base: base };
  }
  function hasCJK(s) { return /[\u3400-\u9fff]/.test(String(s || '')); }
  /** City/place for alerts & panels. A Chinese city already contained in the
   *  node name (东京 · 软银 / 香港 · BGP) is not repeated as a second label. */
  function nodePlaceSmall(node, reg) {
    reg = reg || regionOf(node);
    if (!reg) return '位置未知';
    const p = reg.label;
    return (hasCJK(p) && String(node.name || '').indexOf(p) >= 0) ? '' : p;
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
    healthFitDone: false,
    flat: false,
    flatReady: false,
    reduceMotion: false,
    pingErrors: 0,
    pingStartedAt: 0,
    listFilter: 'all',
    healthSnap: null,
    railSig: '',
    statusSig: '',
    edgeSig: '',
    flatSig: '',
    evoOpen: false,
    bootAt: Date.now(),
    pgAttached: false,
    homeReady: false,
    touched: false,
    listOpen: false,
    listSig: '',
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
  let rootEl = null;
  let barEl = null;
  let railEl = null;
  let railAllEl = null;
  let edgeEl = null;
  let evoEl = null;
  let evoPopEl = null;
  let flatEl = null;
  let brandEl = null;
  let hudElRef = null;
  let canvasRef = null;
  let reduceMq = null;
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
        if (!S.wsOpen) { S.wsOpen = true; if (S.panel === 'about') renderPanel(false); renderList(false); refreshHealthUI(); }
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
        if (S.wsOpen) { S.wsOpen = false; if (S.panel === 'about') renderPanel(false); renderList(false); refreshHealthUI(); }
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
        if (d.site_name) {
          try { localStorage.setItem(SITE_KEY, d.site_name); } catch (e) { /* ignore */ }
        }
      }
    } catch (e) { /* /api/me is a nicety; the page works without it */ }
    applyTitle();
    if (S.panel === 'about' || S.panel === 'help') renderPanel(false);
    if (railEl) refreshHealthUI();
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

  function applyTitle(h) {
    const site = (S.me && S.me.site_name) || (function () { try { return localStorage.getItem(SITE_KEY) || ''; } catch (e) { return ''; } })();
    const node = S.selected != null ? nodeById(S.selected) : null;
    const hh = h || S.healthSnap || (S.loaded ? fleetHealth() : null);
    const parts = [];
    if (node) parts.push(node.name);
    if (site) parts.push(site);
    parts.push('洄星 PELAGIA');
    let prefix = '';
    if (hh && S.loaded) {
      if (hh.fresh.stale) prefix = '⏳ 数据过期 · ';
      else if (hh.counts.bad > 0) prefix = '⚠ ';
      else if (hh.counts.warn > 0) prefix = '△ ';
    }
    document.title = prefix + parts.join(' · ');
    const siteEl = document.getElementById('pg-site');
    if (siteEl) { siteEl.textContent = site || ''; siteEl.hidden = !site; }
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
    shared.fieldRingGeo = new T3.RingGeometry(0.42, 0.46, 40);
    shared.arcGeos = [
      new T3.RingGeometry(0.34, 0.40, 18, 1, 0.0, 1.5),
      new T3.RingGeometry(0.34, 0.40, 18, 1, 2.0, 1.7),
      new T3.RingGeometry(0.34, 0.40, 18, 1, 4.25, 1.3),
    ];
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

    /* B-lite "probe field": broken arcs for loss, slow pulse/mist for latency,
       embers for offline, a gold ring for warnings. Display only: never writes
       to world state, saves or the evolution clock. */
    const fx = { group: new T3.Group(), arcs: [], pulse: null, mist: null, ember: null, sparks: [] };
    fx.group.position.copy(dir.clone().multiplyScalar(radius + 0.035));
    fx.group.quaternion.setFromUnitVectors(new T3.Vector3(0, 0, 1), dir);
    fx.group.renderOrder = 5;
    for (let i = 0; i < shared.arcGeos.length; i++) {
      const m = new T3.Mesh(shared.arcGeos[i], new T3.MeshBasicMaterial({
        color: 0xff7d63, transparent: true, opacity: 0.9, side: T3.DoubleSide, depthWrite: false, toneMapped: false,
      }));
      m.visible = false;
      m.renderOrder = 5;
      fx.group.add(m);
      fx.arcs.push(m);
    }
    fx.pulse = new T3.Mesh(shared.fieldRingGeo, new T3.MeshBasicMaterial({
      color: 0xff7058, transparent: true, opacity: 0.5, side: T3.DoubleSide, depthWrite: false, toneMapped: false,
    }));
    fx.pulse.visible = false;
    fx.pulse.renderOrder = 5;
    fx.group.add(fx.pulse);
    for (let i = 0; i < 4; i++) {
      const s = new T3.Sprite(new T3.SpriteMaterial({
        map: shared.sparkTex, color: 0xffd8c8, transparent: true, opacity: 0.7, depthWrite: false, depthTest: false, toneMapped: false,
      }));
      s.scale.setScalar(0.22);
      s.visible = false;
      s.renderOrder = 10;
      fx.group.add(s);
      fx.sparks.push(s);
    }
    fx.mist = new T3.Sprite(new T3.SpriteMaterial({
      map: shared.glowTex, color: 0xff7058, transparent: true, opacity: 0.16, blending: T3.AdditiveBlending,
      depthWrite: false, depthTest: false, toneMapped: false,
    }));
    fx.mist.position.copy(dir.clone().multiplyScalar(radius + 0.55));
    fx.mist.scale.setScalar(2.6);
    fx.mist.visible = false;
    fx.mist.renderOrder = 7;
    probeGroup.add(fx.mist);
    fx.ember = new T3.Sprite(new T3.SpriteMaterial({
      map: shared.glowTex, color: 0xff7058, transparent: true, opacity: 0.3, blending: T3.AdditiveBlending,
      depthWrite: false, depthTest: false, toneMapped: false,
    }));
    fx.ember.position.copy(pos);
    fx.ember.scale.setScalar(0.9);
    fx.ember.visible = false;
    fx.ember.renderOrder = 7;
    probeGroup.add(fx.ember);
    probeGroup.add(fx.group);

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
      fx: fx,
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
      if (c.fx) {
        probeGroup.remove(c.fx.group); probeGroup.remove(c.fx.mist); probeGroup.remove(c.fx.ember);
        for (const a of c.fx.arcs) a.material.dispose();
        for (const s of c.fx.sparks) s.material.dispose();
        if (c.fx.pulse) c.fx.pulse.material.dispose();
        if (c.fx.mist) c.fx.mist.material.dispose();
        if (c.fx.ember) c.fx.ember.material.dispose();
      }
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

  /* ---------------- unified fleet health ---------------- */
  function pingStateOf(id) {
    const pd = S.pingByNode[String(id)];
    if (pd && pd.status === 'ready') return 'ready';
    if (pd && pd.status === 'error') return 'error';
    return S.pingStartedAt ? 'pending' : 'none';
  }
  function lossOfNet(net) {
    const cells = (net && net.cells) || [];
    let sum = 0, n = 0, worst = null;
    for (const c of cells) {
      if (c.lossVal == null || !isFinite(c.lossVal)) continue;
      sum += c.lossVal; n++;
      if (!worst || c.lossVal > worst.lossVal) worst = { label: c.label, lossVal: c.lossVal };
    }
    return { avg: n ? sum / n : null, worst: worst, n: n };
  }
  function resourceReasons(node, out) {
    if (!node.online || !node.metrics) return;
    const m = node.metrics;
    const memT = Number(node.mem_total || m.mem_total) || 0;
    const diskT = Number(node.disk_total || m.disk_total) || 0;
    const mem = memT ? (Number(m.mem_used) || 0) / memT * 100 : 0;
    const disk = diskT ? (Number(m.disk_used) || 0) / diskT * 100 : 0;
    if (m.cpu != null && Number(m.cpu) >= HEALTH.cpu.bad) out.push({ key: 'cpu', sev: 'bad', text: 'CPU ' + Number(m.cpu).toFixed(0) + '%', value: Number(m.cpu), window: '当前' });
    if (mem >= HEALTH.mem.warn) out.push({ key: 'mem', sev: mem >= HEALTH.mem.bad ? 'bad' : 'warn', text: '内存 ' + Math.round(mem) + '%', value: mem, window: '当前' });
    if (disk >= HEALTH.disk.warn) out.push({ key: 'disk', sev: disk >= HEALTH.disk.bad ? 'bad' : 'warn', text: '磁盘 ' + Math.round(disk) + '%', value: disk, window: '当前' });
  }

  function nodeHealth(node) {
    const reasons = [];
    const online = !!node.online;
    if (!online) {
      reasons.push({ key: 'offline', sev: 'bad', text: '离线' + (node.last_seen_ago != null ? '（上次上报 ' + fmtAgo(node.last_seen_ago) + '前）' : ''), value: 999, window: '当前' });
    }
    const ex = expiryInfo(node);
    if (ex && ex.days <= HEALTH.expiry.warn) {
      reasons.push({ key: 'expiry', sev: ex.days <= HEALTH.expiry.bad ? 'bad' : 'warn', text: '到期：' + ex.text, value: ex.days, window: '按天' });
    }
    let used = isNum(node.month_used) ? node.month_used : (isNum(node.month_rx) && isNum(node.month_tx) ? node.month_rx + node.month_tx : null);
    if (used == null && node.metrics && isNum(node.metrics.month_rx) && isNum(node.metrics.month_tx)) used = node.metrics.month_rx + node.metrics.month_tx;
    const limit = isNum(node.traffic_limit) && node.traffic_limit > 0 ? node.traffic_limit : 0;
    if (used != null && limit) {
      const pct = used / limit * 100;
      if (pct >= HEALTH.traffic.warn) {
        reasons.push({ key: 'traffic', sev: pct >= HEALTH.traffic.bad ? 'bad' : 'warn', text: '本月流量 ' + Math.round(pct) + '%', value: pct, window: '本月' });
      }
    }
    resourceReasons(node, reasons);
    const pstate = online ? pingStateOf(node.id) : 'na';
    let net = { cells: [], avg: null };
    if (online && pstate === 'ready') {
      net = nodeNet(node.id);
      const l = lossOfNet(net);
      if (l.avg != null || l.worst) {
        const av = l.avg, wv = l.worst ? l.worst.lossVal : null;
        let sev = 'ok';
        if ((av != null && av >= HEALTH.loss.bad) || (wv != null && wv >= HEALTH.loss.worstBad)) sev = 'bad';
        else if ((av != null && av > HEALTH.loss.warn) || (wv != null && wv >= HEALTH.loss.worstWarn)) sev = 'warn';
        if (sev !== 'ok') {
          let text = '丢包 ' + fmtLossPct(av != null ? av : wv);
          if (l.worst && wv != null && wv >= HEALTH.loss.worstWarn && (av == null || wv > av + 0.5)) text += '（最差 ' + l.worst.label + ' ' + fmtLossPct(wv) + '）';
          reasons.push({ key: 'loss', sev: sev, text: text, value: av != null ? av : wv, window: '近 1 小时', worst: l.worst });
        }
      }
      if (net.avg != null) {
        const lat = net.avg;
        let sev = 'ok';
        if (lat >= HEALTH.latency.bad) sev = 'bad';
        else if (lat >= HEALTH.latency.warn) sev = 'warn';
        if (sev !== 'ok') reasons.push({ key: 'latency', sev: sev, text: '延迟 ' + Math.round(lat) + ' ms', value: lat, window: '最新' });
      }
    }
    // 24h history (offline gaps, sustained CPU/memory/disk) joins the same
    // health model once the ops snapshot is available, so a node with a real
    // 12-minute gap can never sit under an "全部正常" screen.
    if (S.ops && S.ops.status === 'ready') {
      const d = S.ops.byId[String(node.id)];
      if (d) {
        const row = historyIssues(node, d);
        for (const r of (row.reasons || [])) {
          if (r.sev === 'bad' || r.sev === 'warn') reasons.push(Object.assign({}, r));
        }
      }
    }
    reasons.sort(reasonCmp);
    let state;
    if (!online) state = 'bad';
    else if (reasons.some(function (r) { return r.sev === 'bad'; })) state = 'bad';
    else if (reasons.some(function (r) { return r.sev === 'warn'; })) state = 'warn';
    else if (pstate !== 'ready') state = 'unknown';
    else state = 'ok';
    return {
      id: node.id, name: node.name, node: node, online: online,
      state: state, reasons: reasons, primary: reasons[0] || null,
      net: net, loss: lossOfNet(net), pingState: pstate,
      text: reasons.length ? reasons[0].text : (state === 'unknown' ? '线路检测中' : '正常'),
    };
  }

  function clusterHealth(c) {
    const members = (c.nodes || []).map(nodeHealth);
    let state = 'ok';
    for (const k of members) if (STATE_RANK[k.state] > STATE_RANK[state]) state = k.state;
    let latSum = 0, latN = 0, lossSum = 0, lossN = 0, badN = 0, warnN = 0, on = 0;
    for (const k of members) {
      if (k.online) on++;
      if (k.state === 'bad') badN++;
      if (k.state === 'warn') warnN++;
      if (k.online && k.pingState === 'ready') {
        if (k.net.avg != null) { latSum += k.net.avg; latN++; }
        if (k.loss.avg != null) { lossSum += k.loss.avg; lossN++; }
      }
    }
    const lat = latN ? latSum / latN : null;
    const loss = lossN ? lossSum / lossN : null;
    const reasons = [];
    for (const k of members) for (const r of k.reasons) reasons.push(Object.assign({ nodeId: k.id }, r));
    reasons.sort(reasonCmp);
    return { state: state, lat: lat, loss: loss, members: members, reasons: reasons, badN: badN, warnN: warnN, online: on, total: members.length };
  }

  /** short label suffix: "丢包 8.6%", "延迟 190 ms", "2 台异常", "离线" ... */
  function clusterReasonText(c, ch) {
    if (!ch || (ch.state !== 'bad' && ch.state !== 'warn')) return '';
    const reasons = ch.reasons || [];
    // Follow the sorted reason list and prefer a reason at the cluster's own
    // severity: a bad city (traffic 112% + expiry warn) must say 流量, not 到期.
    const hit = reasons.find(function (r) { return r.sev === ch.state; }) || reasons[0];
    if (!hit) return ch.badN ? ch.badN + ' 台异常' : ch.warnN + ' 台注意';
    const key = hit.key;
    if (key === 'offline') return ch.online < ch.total ? ch.online + '/' + ch.total + ' 在线' : '离线';
    if (key === 'loss') {
      const v = ch.loss != null ? ch.loss : hit.value;
      return v != null ? '丢包 ' + fmtLossPct(v) : hit.text;
    }
    if (key === 'latency') {
      const v = ch.lat != null ? ch.lat : hit.value;
      return v != null ? '延迟 ' + Math.round(v) + ' ms' : hit.text;
    }
    if (key === 'expiry') return expiryShortText(hit.value, hit.text);
    return hit.text;
  }
  function expiryShortText(value, text) {
    const t = String(text || '').replace(/^到期：?/, '').trim();
    if (/^还有/.test(t)) return '到期 ' + t;
    if (t) return t;
    return (Number(value) || 0) < 0 ? '已过期' : (Number(value) || 0) === 0 ? '今天到期' : '到期';
  }

  function freshness(now) {
    now = now || Date.now();
    const ageMs = S.updatedAt ? Math.max(0, now - S.updatedAt) : null;
    let mode = 'loading';
    if (S.loaded) mode = S.wsOpen ? 'live' : 'poll';
    // Once we have data, staleness is purely a function of age (15s): a WS drop
    // or a failed poll while the last frame is still recent keeps the last known
    // health readable and shows 轮询; the state flips to 数据过期 only after 15s
    // without a fresh frame. Before the first load an error surfaces immediately.
    const stale = S.loaded ? !!(ageMs != null && ageMs > HEALTH.freshMs) : !!S.error;
    if (stale) mode = S.loaded ? 'stale' : 'error';
    return { at: now, updatedAt: S.updatedAt, ageMs: ageMs, mode: mode, stale: stale, error: S.error || '', wsOpen: !!S.wsOpen };
  }

  function groupClusters() {
    const groups = new Map();
    for (const n of S.nodes) {
      const reg = regionOf(n);
      if (!reg) continue;
      const key = regionKeyOf(reg);
      let g = groups.get(key);
      if (!g) { g = { key: key, label: reg.label, code: reg.code, base: reg.base, nodes: [] }; groups.set(key, g); }
      g.nodes.push(n);
    }
    return groups;
  }

  function fleetHealth(now) {
    const fresh = freshness(now);
    const nodes = S.nodes.map(nodeHealth);
    const byId = {};
    const counts = { bad: 0, warn: 0, ok: 0, unknown: 0 };
    let pending = 0, pingErrors = 0;
    for (const k of nodes) {
      byId[String(k.id)] = k;
      counts[k.state]++;
      if (k.online && k.pingState !== 'ready') {
        if (k.pingState === 'error') pingErrors++;
        else pending++;
      }
    }
    const clusters = [];
    for (const g of groupClusters().values()) {
      const ch = clusterHealth(g);
      clusters.push(Object.assign({ key: g.key, label: cityShort(g), fullLabel: g.label, code: g.code, nodes: g.nodes }, ch));
    }
    const badCities = clusters.filter(function (c) { return c.state === 'bad'; }).length;
    const warnCities = clusters.filter(function (c) { return c.state === 'warn'; }).length;
    const attention = counts.bad + counts.warn;
    let worst = null;
    for (const k of nodes) {
      if (!worst) { worst = k; continue; }
      const d = STATE_RANK[k.state] - STATE_RANK[worst.state];
      if (d > 0 || (d === 0 && k.primary && worst.primary && reasonCmp(k.primary, worst.primary) < 0)) worst = k;
    }
    let worstLoss = null, worstLatency = null;
    for (const k of nodes) {
      // Node-level headline: the mean of its three carriers' 1h loss map, as
      // specified (a single bad carrier is surfaced in the node's own reason,
      // e.g. "丢包 1.1%（最差 移动 3.3%）", not promoted over the whole fleet).
      if (k.online && k.pingState === 'ready' && k.loss.avg != null && (worstLoss == null || k.loss.avg > worstLoss.value)) worstLoss = { id: k.id, name: k.name, value: k.loss.avg };
      if (k.online && k.pingState === 'ready' && k.net.avg != null && (worstLatency == null || k.net.avg > worstLatency.value)) worstLatency = { id: k.id, name: k.name, value: k.net.avg };
    }
    let state = 'ok';
    if (counts.bad > 0) state = 'bad';
    else if (counts.warn > 0) state = 'warn';
    else if (pending > 0 || counts.unknown > 0) state = 'unknown';
    let dataState = state;
    if (!S.loaded) dataState = S.error ? 'error' : 'loading';
    else if (fresh.stale) dataState = 'stale';
    else if (state === 'unknown' && pending > 0 && pingErrors === 0) dataState = 'loading';
    return {
      at: fresh.at, fresh: fresh, nodes: nodes, byId: byId, clusters: clusters,
      counts: counts, attention: attention, badCities: badCities, warnCities: warnCities,
      pending: pending, pingErrors: pingErrors, state: state, dataState: dataState,
      worst: worst, worstLoss: worstLoss, worstLatency: worstLatency,
      total: nodes.length, online: nodes.filter(function (k) { return k.online; }).length,
    };
  }

  const CLUSTER_COLORS = {
    ok: { star: 0xfff3d6, glow: 0xf3d99d, beam: 0xf3d99d, spark: 0xffffff },
    warn: { star: 0xffe2a6, glow: 0xffbb5c, beam: 0xffbb5c, spark: 0xfff0d0 },
    bad: { star: 0xffb39e, glow: 0xff7058, beam: 0xff7058, spark: 0xffd0c2 },
    offline: { star: 0xd98574, glow: 0xff8d72, beam: 0xff8d72, spark: 0xff9b84 },
    unknown: { star: 0xd9dee6, glow: 0x9fb0c4, beam: 0x9fb0c4, spark: 0xe8edf4 },
  };

  function paintCluster(c) {
    const live = clusterLive(c);
    const health = clusterHealth(c);
    const state = health.state;
    const colorKey = live.state === 'off' ? 'offline' : state;
    const col = CLUSTER_COLORS[colorKey] || CLUSTER_COLORS.ok;
    c.star.material.color.setHex(col.star);
    c.spark.material.color.setHex(col.spark);
    c.glow.material.color.setHex(col.glow);
    c.beam.material.color.setHex(col.beam);
    if (c.fx) c.fx.tint = col.glow;
    const reason = clusterReasonText(c, health);
    c.labelText.textContent = live.text + ((state === 'bad' || state === 'warn') && reason ? ' · ' + reason : '');
    c.labelEl.classList.toggle('offline', live.state === 'off');
    c.labelEl.classList.toggle('mixed', live.state === 'mixed');
    c.labelEl.classList.toggle('multi', live.multi);
    c.health = state;
    c.healthFull = health;
    c.labelEl.dataset.health = state;
    c.labelEl.classList.toggle('hlth-ok', state === 'ok');
    c.labelEl.classList.toggle('hlth-warn', state === 'warn');
    c.labelEl.classList.toggle('hlth-bad', state === 'bad');
    c.labelEl.classList.toggle('hlth-unknown', state === 'unknown');
    const netTxt = (health.lat != null ? ' · 延迟 ' + Math.round(health.lat) + ' ms' : '') + (health.loss != null ? ' · 丢包 ' + fmtLossPct(health.loss) : '');
    const reasonTxt = health.reasons.length ? ' · ' + health.reasons.map(function (r) { return r.text; }).join(' · ') : (state === 'unknown' ? ' · 线路检测中' : '');
    c.labelEl.title = (live.multi
      ? c.label + ' · ' + live.n + ' 台 · ' + live.on + ' 在线'
      : (c.nodes[0].name + (c.nodes[0].online ? ' · 在线' : ' · 离线'))) + netTxt + reasonTxt;
    c.badgeEl.textContent = live.multi ? (live.state === 'mixed' ? live.on + '/' + live.n : String(live.n)) : '';
    c.badgeEl.classList.toggle('off', live.state === 'off');
    c.badgeEl.classList.toggle('mixed', live.state === 'mixed');
    c.badgeEl.classList.toggle('bad', state === 'bad');
    applyClusterFx(c, health, live);
    return live;
  }

  function shortReason(nh) {
    const r = nh && nh.primary;
    if (!r) return '';
    if (r.key === 'offline') return '离线';
    if (r.key === 'loss') return '丢包 ' + fmtLossPct(r.value);
    if (r.key === 'latency') return '延迟 ' + Math.round(r.value) + ' ms';
    if (r.key === 'expiry') return expiryShortText(r.value, r.text);
    if (r.key === 'traffic') return '流量 ' + Math.round(r.value) + '%';
    if (r.key === 'cpu') return 'CPU ' + Math.round(r.value) + '%';
    if (r.key === 'mem') return '内存 ' + Math.round(r.value) + '%';
    if (r.key === 'disk') return '磁盘 ' + Math.round(r.value) + '%';
    return r.text || '';
  }

  const FX_STATE = {};
  function applyClusterFx(c, ch, live) {
    const fx = c.fx;
    if (!fx) return;
    const state = ch.state;
    const lossReasons = ch.reasons.filter(function (r) { return r.key === 'loss'; });
    const latReasons = ch.reasons.filter(function (r) { return r.key === 'latency'; });
    const lossBad = lossReasons.some(function (r) { return r.sev === 'bad'; });
    const latBad = latReasons.some(function (r) { return r.sev === 'bad'; });
    const offlineAll = live.on === 0;
    const anyOffline = ch.reasons.some(function (r) { return r.key === 'offline'; });
    const lossVal = ch.loss != null ? ch.loss : 0;
    let mode = 'ok';
    if (offlineAll) mode = 'offline';
    else if (lossBad) mode = lossVal >= 10 ? 'loss2' : 'loss1';
    else if (latBad) mode = 'latency';
    else if (state === 'warn') mode = 'warn';
    else if (anyOffline || state === 'bad') mode = 'alert';
    if (state === 'unknown') mode = 'unknown';
    fx.mode = mode;
    fx.lossBad = lossBad;
    fx.latBad = latBad;
    const coral = 0xff7d63;
    const gold = 0xffbb5c;
    // broken arcs: loss >= 5% (5–10% shows 2 arcs, >=10% shows 1 -> more gap)
    const arcCount = mode === 'loss2' ? 1 : mode === 'loss1' ? 2 : 0;
    fx.arcs.forEach(function (m, i) {
      m.visible = i < arcCount;
      m.material.color.setHex(coral);
      m.material.opacity = 0.9;
    });
    fx.sparks.forEach(function (s) {
      s.visible = mode === 'loss1' || mode === 'loss2';
      s.material.color.setHex(0xffe2d4);
    });
    fx.pulse.visible = mode === 'latency' || mode === 'warn' || mode === 'alert' || mode === 'offline';
    fx.pulse.material.color.setHex(mode === 'warn' || mode === 'alert' ? gold : coral);
    fx.pulse.material.opacity = 0.45;
    fx.pulse.scale.setScalar(1);
    fx.mist.visible = mode === 'latency' || mode === 'alert';
    fx.mist.material.color.setHex(mode === 'alert' ? gold : coral);
    fx.mist.material.opacity = mode === 'alert' ? 0.1 : 0.16;
    fx.mist.scale.setScalar(2.6);
    fx.ember.visible = mode === 'offline';
    fx.ember.material.opacity = 0.3;
    fx.ember.scale.setScalar(0.9);
    fx.group.visible = arcCount > 0 || fx.pulse.visible || fx.sparks.some(function (s) { return s.visible; });
    FX_STATE[c.key] = { mode: mode, lossBad: lossBad, latBad: latBad, offlineAll: offlineAll };
  }

  function animateClusterFx(tsec) {
    if (!PG) return;
    const reduce = !!S.reduceMotion;
    for (const c of S.clusters.values()) {
      const fx = c.fx;
      if (!fx || !fx.group) continue;
      const mode = fx.mode || 'ok';
      if (mode === 'loss1' || mode === 'loss2') {
        for (let i = 0; i < fx.sparks.length; i++) {
          const s = fx.sparks[i];
          if (!s.visible) continue;
          const ang = (i / fx.sparks.length) * Math.PI * 2 + 0.5;
          if (reduce) {
            s.position.set(Math.cos(ang) * 0.37, Math.sin(ang) * 0.37, 0.04);
            s.material.opacity = 0.6;
            s.scale.setScalar(0.2);
          } else {
            const j = Math.sin(tsec * 5.2 + i * 1.7);
            s.position.set(Math.cos(ang + j * 0.12) * (0.37 + 0.03 * j), Math.sin(ang + j * 0.12) * (0.37 + 0.03 * j), 0.04);
            s.material.opacity = 0.28 + 0.5 * Math.abs(Math.sin(tsec * 4.1 + i * 2.1));
            s.scale.setScalar(0.17 + 0.08 * Math.abs(Math.sin(tsec * 3.3 + i)));
          }
        }
        fx.group.rotation.z = reduce ? 0 : Math.sin(tsec * 0.35) * 0.05;
      } else if (mode === 'latency' || mode === 'warn' || mode === 'alert') {
        const period = mode === 'latency' ? 5.2 : 3.4;
        const ph = (tsec % period) / period;
        if (reduce) {
          fx.pulse.scale.setScalar(1.06);
          fx.pulse.material.opacity = 0.42;
        } else {
          fx.pulse.scale.setScalar(1 + ph * (mode === 'latency' ? 0.55 : 0.34));
          fx.pulse.material.opacity = 0.5 * (1 - ph);
        }
        if (fx.mist.visible) fx.mist.material.opacity = reduce ? 0.15 : (mode === 'alert' ? 0.08 + 0.04 * Math.sin(tsec * 0.7) : 0.14 + 0.05 * Math.sin(tsec * 0.8));
      } else if (mode === 'offline') {
        if (fx.ember.visible) fx.ember.material.opacity = reduce ? 0.28 : 0.22 + 0.08 * Math.sin(tsec * 1.4);
      }
      if (fx.group) fx.group.visible = true;
    }
  }

  function syncFlatClusters() {
    const groups = groupClusters();
    for (const key of Array.from(S.clusters.keys())) {
      if (!groups.has(key)) S.clusters.delete(key);
    }
    for (const g of groups.values()) {
      let c = S.clusters.get(g.key);
      if (!c) {
        c = {
          key: g.key, label: g.label, code: g.code, base: g.base, dir: null, radius: 0,
          group: null, star: null, spark: null, glow: null, beam: null, ring: null, fx: null,
          labelEl: null, labelText: { textContent: '' }, badgeEl: null,
          nodes: [], online: 0, expanded: false, grow: 0, labelShown: false,
          sx: -9999, sy: -9999, visible: false, order: 1,
        };
        S.clusters.set(g.key, c);
      }
      c.label = g.label; c.code = g.code; c.base = g.base;
      c.nodes = g.nodes.slice().sort(function (a, b) { return (Number(a.id) || 0) - (Number(b.id) || 0); });
      c.online = c.nodes.filter(function (n) { return n.online; }).length;
      const ch = clusterHealth(c);
      c.health = ch.state; c.healthFull = ch;
    }
    for (const m of Array.from(S.members.values())) disposeMember(m);
    S.members.clear();
    if (S.selected != null && !nodeById(S.selected)) S.selected = null;
    if (S.expandedCluster && !S.clusters.has(S.expandedCluster)) S.expandedCluster = '';
    if (S.cityKey && !S.clusters.has(S.cityKey)) S.cityKey = '';
  }

  function syncClusters() {
    if (S.flat || !PG || !probeGroup) { syncFlatClusters(); return; }
    const groups = groupClusters();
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
          const nh = nodeHealth(n);
          const mcol = CLUSTER_COLORS[!n.online ? 'offline' : nh.state] || CLUSTER_COLORS.ok;
          m.labelEl.dataset.health = nh.state;
          m.labelEl.dataset.node = id;
          m.labelEl.classList.toggle('hlth-ok', nh.state === 'ok');
          m.labelEl.classList.toggle('hlth-warn', nh.state === 'warn');
          m.labelEl.classList.toggle('hlth-bad', nh.state === 'bad');
          m.labelEl.classList.toggle('hlth-unknown', nh.state === 'unknown');
          m.labelEl.classList.toggle('offline', !m.online);
          m.labelEl.classList.toggle('sel', S.selected != null && String(S.selected) === id);
          m.labelEl.title = n.name + (m.online ? ' · 在线' : ' · 离线') + (nh.reasons.length ? ' · ' + nh.reasons.map(function (r) { return r.text; }).join(' · ') : '');
          m.spark.material.color.setHex(mcol.spark);
          m.glow.material.color.setHex(mcol.glow);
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
    const show = !!(c && c.visible && !c.expanded && c.nodes.length > 1 && S.mouse);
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
        const nh = nodeHealth(n);
        const netTxt = nh.pingState === 'ready' && nh.net.avg != null
          ? Math.round(nh.net.avg) + ' ms' + (nh.loss.avg != null ? ' · ' + fmtLossPct(nh.loss.avg) : '')
          : (n.online ? '检测中' : '离线');
        rows += '<button type="button" class="pg-tip-row' + (n.online ? '' : ' off') + '" data-node="' + esc(n.id) + '" data-health="' + nh.state + '">' +
          '<i></i><span>' + esc(n.name) + '</span><span class="pg-tip-net">' + esc(netTxt) + '</span><em>' + esc(cpu) + '</em></button>';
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
      if (c.labelEl) hideLabelEl(c.labelEl, true);
      entries.push({
        el: c.labelEl, text: c.labelText.textContent || '', sx: c.sx, sy: c.sy, order: c.order,
        sel: S.selected != null && c.nodes.length === 1 && String(c.nodes[0].id) === String(S.selected),
        hover: (S.hover === c.key && S.hoverNode == null), cluster: c,
      });
    }
    for (const m of S.members.values()) {
      const c = S.clusters.get(m.cluster);
      if (!c || !c.expanded || !m.visible) { if (m.labelEl) hideLabelEl(m.labelEl, true); continue; }
      entries.push({
        el: m.labelEl, text: m.labelText.textContent || '', sx: m.sx, sy: m.sy, order: m.order,
        sel: S.selected != null && String(S.selected) === m.id,
        hover: S.hoverNode === m.id, grow: c.grow, gap: 13,
      });
    }
    entries.sort((a, b) => (a.order - b.order) || (a.sy - b.sy));
    const placed = [];
    // Screen rects of the labels actually shown this frame; updateEdges keeps
    // edge pills out of their way (labels win: a city name is never covered).
    const shownLabelRects = [];
    S.visibleLabelRects = shownLabelRects;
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
      const txt = e.text || '';
      let tw = 30;
      for (const ch of txt) tw += ch.charCodeAt(0) > 255 ? 12 : 6.9;
      if (show) {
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
      hideLabelEl(el, !show);
      if (show && pos) {
        el.style.transform = 'translate3d(' + Math.round(pos.tx) + 'px,' + Math.round(pos.ty) + 'px,0) ' + pos.tf;
        shownLabelRects.push({ x: pos.x, y: pos.y, w: tw, h: 26 });
      }
      if (e.cluster) e.cluster.labelShown = show;
    }

    // 5) 3D sprites, rings, badges and leader lines
    const tsec = S.reduceMotion ? 0 : now / 1000;
    const mscale = w <= 700 ? 1.55 : 1;
    for (const c of S.clusters.values()) {
      const isSel = clusterSelected(c);
      const isHover = S.hover === c.key;
      const multi = c.nodes.length > 1;
      const showStar = c.visible && c.grow < 0.5;
      c.group.visible = showStar;
      c.beam.visible = showStar;
      if (!showStar || c.expanded) hideLabelEl(c.labelEl, true);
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
      if (!vis || g < 0.55) hideLabelEl(m.labelEl, true);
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
    animateClusterFx(tsec);
    updateEdges();
    S.focused = true;
  }

  function hideLabelEl(el, hidden) {
    if (!el) return;
    el.classList.toggle('hidden', !!hidden);
    el.setAttribute('aria-hidden', hidden ? 'true' : 'false');
    el.tabIndex = hidden ? -1 : 0;
  }

  /** Edge indicators for clusters that are on the far side / out of frame.
   *  An abnormal city must never silently disappear; normal hidden cities get a
   *  quiet marker so "all nodes accounted for" holds even before opening the rail. */
  function hideAllEdges() {
    if (!S.edgeEls) return;
    for (const el of S.edgeEls.values()) {
      el.classList.add('hidden');
      el.style.display = 'none';
    }
  }
  function edgeBounds(w, h) {
    const key = w + 'x' + h + '|' + (S.panel || '') + '|' + (S.statusModel ? S.statusModel.main + '|' + S.statusModel.sub : '');
    if (S._edgeBounds && S._edgeBounds.key === key) return S._edgeBounds;
    const rectOf = function (el) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const st = rectOf(statusEl);
    const nav = rectOf(document.querySelector('#hud > nav') || document.querySelector('nav'));
    const tools = rectOf(document.getElementById('tools'));
    const evo = rectOf(document.getElementById('pg-evo'));
    const bar = rectOf(barEl);
    const pad = Math.max(14, Math.min(54, Math.ceil(w * 0.0265)));
    // Left pills sit right of the nav rail; right pills end left of the tool
    // stack. Vertical bands start below the status pill (left) / evolution
    // capsule (right) and stop above the bottom bar.
    const b = {
      key: key,
      leftX: Math.round(nav ? nav.right + 10 : pad + 56),
      rightX: Math.round(tools ? tools.left - 10 : w - pad - 44),
      topLeft: Math.round(st ? st.bottom + 10 : 140),
      topRight: Math.round(evo ? evo.bottom + 10 : 120),
      bottom: Math.round((bar ? bar.top : h - 46) - 8),
    };
    S._edgeBounds = b;
    return b;
  }
  function updateEdges() {
    if (!edgeEl || !PG) return;
    const w = window.innerWidth, h = window.innerHeight;
    const cam = PG.camera;
    if (!cam) return;
    if (w <= 700 || S.flat || S.panel || S.listOpen) { hideAllEdges(); return; }
    const inv = cam.quaternion.clone().invert();
    const v = new T3.Vector3();
    if (!S.edgeEls) S.edgeEls = new Map();
    const bounds = edgeBounds(w, h);
    const labelRects = S.visibleLabelRects || [];
    // With 28 cities / 30 nodes, marking every healthy back-side city clutters
    // the viewport; only abnormal cities get an edge then. Small fleets keep the
    // quiet healthy markers so "all nodes accounted for" still holds at a glance.
    const many = S.clusters.size > 8;
    const items = [];
    const seen = new Set();
    for (const c of S.clusters.values()) {
      seen.add(c.key);
      let el = S.edgeEls.get(c.key);
      const ch = c.healthFull || clusterHealth(c);
      const state = ch.state;
      const abnormal = state === 'bad' || state === 'warn';
      // Hide the marker when the city is expanded or has a visible label; an
      // abnormal city whose label lost the declutter fight is still surfaced.
      const show = !c.expanded && (abnormal ? (!c.visible || !c.labelShown) : (!many && !c.visible));
      if (!el) {
        el = document.createElement('button');
        el.type = 'button';
        el.className = 'pg-edge hidden';
        el.dataset.cluster = c.key;
        el.addEventListener('click', function (ev) {
          ev.stopPropagation();
          S.touched = true;
          openCluster(c.key);
        });
        edgeEl.appendChild(el);
        S.edgeEls.set(c.key, el);
      }
      if (!show || !c.dir) { el.classList.add('hidden'); el.style.display = 'none'; continue; }
      const reason = clusterReasonText(c, ch);
      const cShort = cityShort(c);
      const text = (c.nodes.length > 1 ? cShort + ' · ' + c.nodes.length : cShort) + (abnormal && reason ? ' · ' + reason : '');
      const sig = state + '|' + text;
      if (el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.dataset.health = state;
        el.className = 'pg-edge lv-' + state;
        el.innerHTML = '<span class="pg-edge-ic">' + healthIcon(state) + '</span><span class="pg-edge-tx">' + esc(text) + '</span><span class="pg-edge-go">↻</span>';
        el.title = '转到 ' + cShort + '（' + stateWord(state) + '）';
        el.setAttribute('aria-label', '转到 ' + cShort + ' · ' + text);
        el.style.display = '';
        el.style.transform = 'translate3d(-9999px,-9999px,0)';
        const mr = el.getBoundingClientRect();
        el._w = Math.ceil(mr.width) || Math.min(320, 46 + text.length * 12);
        el._h = Math.ceil(mr.height) || 27;
      }
      const side = (c.visible && c.sx > 0 && c.sy > 0) ? (c.sx < w / 2 ? -1 : 1) : null;
      v.copy(c.dir).applyQuaternion(inv);
      const targetSide = side != null ? side : (v.x >= 0 ? 1 : -1);
      const idealY = side != null ? c.sy : (h / 2 - v.y * h * 0.34);
      items.push({
        el: el, key: c.key, state: state, side: targetSide, idealY: idealY,
        w: el._w || 160, h: el._h || 27,
      });
    }
    for (const [key, el] of Array.from(S.edgeEls)) {
      if (!seen.has(key)) { if (el.parentNode) el.parentNode.removeChild(el); S.edgeEls.delete(key); }
    }
    // Group by side, then stack with collision avoidance against earlier pills
    // and visible labels. A pill that cannot fit anywhere is hidden (the rail
    // and alerts still list the city).
    for (const s of [-1, 1]) {
      const list = items.filter(function (it) { return it.side === s; });
      if (!list.length) continue;
      const colX = s < 0 ? bounds.leftX : bounds.rightX;
      const top = s < 0 ? bounds.topLeft : bounds.topRight;
      const maxBottom = bounds.bottom;
      const occ = [];
      const fits = function (x, y, wd, ht) {
        if (y < top - 0.5 || y + ht > maxBottom + 0.5) return false;
        const r = { x: x, y: y, w: wd, h: ht };
        for (const o of occ) if (r.x < o.x + o.w + 4 && r.x + r.w + 4 > o.x && r.y < o.y + o.h + 3 && r.y + r.h + 3 > o.y) return false;
        for (const o of labelRects) if (r.x < o.x + o.w + 4 && r.x + r.w + 4 > o.x && r.y < o.y + o.h + 3 && r.y + r.h + 3 > o.y) return false;
        return true;
      };
      list.sort(function (a, b) { return (a.idealY - b.idealY) || (STATE_RANK[b.state] - STATE_RANK[a.state]) || String(a.key).localeCompare(String(b.key)); });
      const pending = [];
      for (const it of list) {
        it.x = s < 0 ? colX : colX - it.w;
        const want = Math.round(Math.max(top, Math.min(maxBottom - it.h, it.idealY - it.h / 2)));
        let slot = null;
        for (let y = want; y + it.h <= maxBottom; y += 5) if (fits(it.x, y, it.w, it.h)) { slot = y; break; }
        if (slot == null) { pending.push(it); continue; }
        it.y = slot;
        occ.push({ x: it.x, y: slot, w: it.w, h: it.h });
      }
      // Anything that didn't fit below its ideal spot gets the first free gap
      // in severity order before being dropped.
      pending.sort(function (a, b) { return (STATE_RANK[b.state] - STATE_RANK[a.state]) || (a.idealY - b.idealY); });
      for (const it of pending) {
        let slot = null;
        for (let y = top; y + it.h <= maxBottom; y += 5) if (fits(it.x, y, it.w, it.h)) { slot = y; break; }
        if (slot == null) continue;
        it.y = slot;
        occ.push({ x: it.x, y: slot, w: it.w, h: it.h });
      }
      for (const it of list) {
        if (it.y == null) { it.el.classList.add('hidden'); it.el.style.display = 'none'; continue; }
        it.el.classList.remove('hidden');
        it.el.style.display = '';
        it.el.style.transform = 'translate3d(' + Math.round(it.x) + 'px,' + Math.round(it.y) + 'px,0)';
      }
    }
  }

  /* ---------------- panels ---------------- */
  const PANELS = {
    node: { title: '节点观测', sub: 'NODE SURVEY', nav: 'explore' },
    city: { title: '城市节点', sub: 'CITY NODES', nav: 'explore' },
    alerts: { title: '预警', sub: 'ALERTS & ANOMALIES', nav: 'history' },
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
    if (node.online && !node.metrics) bits.push('等待首次上报');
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
      const nh = nodeHealth(node);
      const t = (node.online ? '在线' : '离线') + (m ? ' · 已运行 ' + fmtUptime(m.uptime) : '') + ' · ' + osShort(node.os) + (nh.reasons.length ? ' · ' + nh.reasons.map(function (r) { return r.text; }).join(' · ') : '');
      if (bio.textContent !== t) bio.textContent = t;
    }
    const netBox = sheet.querySelector('[data-node-net]');
    if (netBox) {
      const sig = netSig(node);
      if (netBox.dataset.sig !== sig) { netBox.dataset.sig = sig; netBox.outerHTML = networkMiniHtml(node); }
    }
  }

  function htmlCity(c) {
    const live = clusterLive(c);
    const ch = clusterHealth(c);
    const country = countryZh(c.code);
    const place = c.label + (country && country !== c.label && country.indexOf(c.label) < 0 && c.label.indexOf(country) < 0 ? ' · ' + country : '');
    const out = [];
    const cr = clusterReasonText(c, ch);
    out.push('<div class="placard"><div class="location">' + IC.pin + ' ' + esc(place) + '</div>' +
      '<h2 data-city-title>' + esc(c.label) + ' · ' + live.n + ' 台</h2>' +
      '<div class="bio" data-city-bio>' + live.on + ' 在线' + (live.on < live.n ? ' · ' + (live.n - live.on) + ' 离线' : '') + (ch.state === 'bad' || ch.state === 'warn' ? ' · ' + stateWord(ch.state) + (cr ? '：' + cr : '') : '') + ' · 点击任一台查看观测</div></div>');
    let rows = '';
    for (const n of c.nodes) {
      const cpu = n.metrics ? n.metrics.cpu : null;
      const nh = nodeHealth(n);
      const sel = S.selected != null && String(S.selected) === String(n.id);
      const sub = (n.online ? '在线' : '离线') + (n.group ? ' · ' + esc(n.group) : '') + (nh.reasons.length ? ' · ' + esc(nh.reasons.map(function (r) { return r.text; }).join(' · ')) : '');
      rows += '<button type="button" class="pg-node' + (n.online ? '' : ' off') + (sel ? ' chosen' : '') + (nh.state === 'bad' ? ' hlth-bad' : nh.state === 'warn' ? ' hlth-warn' : '') + '" data-node="' + esc(n.id) + '" data-health="' + nh.state + '">' +
        '<span class="pg-state"></span>' +
        '<div><b>' + esc(n.name) + '</b><p>' + sub + '</p></div>' +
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
        const nh = nodeHealth(n);
        row.classList.toggle('off', !n.online);
        row.classList.toggle('chosen', S.selected != null && String(S.selected) === id);
        row.dataset.health = nh.state;
        row.classList.toggle('hlth-bad', nh.state === 'bad');
        row.classList.toggle('hlth-warn', nh.state === 'warn');
        const p = row.querySelector('p');
        if (p) {
          const t = (n.online ? '在线' : '离线') + (n.group ? ' · ' + n.group : '') + (nh.reasons.length ? ' · ' + nh.reasons.map(function (r) { return r.text; }).join(' · ') : '');
          if (p.textContent !== t) p.textContent = t;
        }
      }
    }
  }

  /** Why a node has no network cells, so "在线但没数据" is never rendered as
   *  "线路检测中…" forever:  a freshly connected agent (online, no metrics yet),
   *  a node with no probe tasks assigned, or a ready probe with an empty window
   *  are three different, normal situations. */
  function probeCountOf(node) {
    const pd = S.pingByNode[String(node.id)];
    const probes = pd && pd.data && pd.data.probes;
    return probes && typeof probes === 'object' ? Object.keys(probes).length : 0;
  }
  function netKind(node, nh) {
    nh = nh || nodeHealth(node);
    if (!node.online) return 'offline';
    if (nh.pingState === 'error') return 'error';
    if (nh.pingState !== 'ready') return 'pending';
    if (nh.net && nh.net.cells && nh.net.cells.length) return 'ok';
    if (!probeCountOf(node)) return 'noprobe';
    if (!node.metrics) return 'fresh';
    return 'nodata';
  }
  const NET_KIND_TEXT = {
    noprobe: '未分配探测', fresh: '等待上报', nodata: '暂无读数',
    pending: '检测中', error: '读取失败', offline: '离线',
  };

  function networkMiniHtml(node) {
    const nh = nodeHealth(node);
    const cells = (nh.net && nh.net.cells) || [];
    const kind = netKind(node, nh);
    const chipCls = (kind === 'noprobe' || kind === 'fresh' || kind === 'nodata') ? 'unknown' : (kind === 'pending' && nh.state === 'ok' ? 'unknown' : nh.state);
    const chipTxt = (kind === 'noprobe' || kind === 'fresh' || kind === 'nodata')
      ? NET_KIND_TEXT[kind]
      : (kind === 'pending' && nh.state === 'ok' ? '检测中' : stateWord(nh.state));
    let h = '<div class="pg-net-mini" data-node-net data-sig="' + esc(netSig(node)) + '">';
    h += '<div class="pg-net-mini-h">' + IC.radar + ' <b>网络健康</b><span class="pg-net-mini-st ' + chipCls + '">' + chipTxt + '</span></div>';
    if (nh.reasons.length) h += '<p class="pg-net-mini-r">' + esc(nh.reasons.map(function (r) { return r.text + (r.window ? '（' + r.window + '）' : ''); }).join(' · ')) + '</p>';
    if (cells.length) h += '<div class="pg-net-mini-c">' + cells.map(function (c) {
      return '<span class="pg-net"><b>' + esc(c.label) + '</b><span>' + esc(c.lat) + '</span><em class="' + c.cls + '">' + esc(c.lossTxt) + '</em></span>';
    }).join('') + '</div>';
    else if (kind === 'offline') h += '<p class="pg-net-mini-r">离线，无网络读数</p>';
    else if (kind === 'error') h += '<p class="pg-net-mini-r">线路数据读取失败</p>';
    else if (kind === 'noprobe') h += '<p class="pg-net-mini-r">未分配探测线路，暂无三网延迟与丢包读数</p>';
    else if (kind === 'fresh') h += '<p class="pg-net-mini-r">刚连上，等待首次上报；暂无网络与资源读数</p>';
    else if (kind === 'nodata') h += '<p class="pg-net-mini-r">近 1 小时暂无线路读数</p>';
    else h += '<p class="pg-net-mini-r">线路检测中…</p>';
    return h + '</div>';
  }
  function netSig(node) {
    const nh = nodeHealth(node);
    return netKind(node, nh) + '|' + nh.state + '|' + nh.reasons.map(function (r) { return r.key + ':' + r.sev + ':' + Math.round((r.value || 0) * 10); }).join(',') + '|' + ((nh.net && nh.net.cells) || []).map(function (c) { return c.lat + '/' + c.lossTxt; }).join(',');
  }

  function htmlNode(node) {
    const reg = regionOf(node);
    const m = node.metrics;
    const nh = nodeHealth(node);
    const place = reg ? reg.label : '位置未知';
    const country = reg ? countryZh(reg.code) : '';
    const loc = [place, country && country !== place && country.indexOf(place) < 0 && place.indexOf(country) < 0 ? country : ''].filter(Boolean).join(' · ');
    const online = !!node.online;
    const lines = [];
    lines.push('<div class="placard"><div class="location">' + IC.pin + ' ' + esc(loc || '位置未知') + '</div>' +
      '<h2>' + esc(node.name) + '</h2>' +
      '<div class="bio">' + (online ? '在线' : '离线') + (m ? ' · 已运行 ' + esc(fmtUptime(m.uptime)) : '') + ' · ' + esc(osShort(node.os)) + (nh.reasons.length ? ' · ' + esc(nh.reasons.map(function (r) { return r.text; }).join(' · ')) : '') + '</div></div>');

    const f = nodeFields(node).map((x) => field(x[1], x[2], x[3], x[4], x[0]));
    lines.push('<div class="grid">' + f.join('') + '</div>');
    lines.push(networkMiniHtml(node));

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
    const row = { lvl: 0, state: 'ok', items: [], reasons: [], offMin: 0, runs: 0, cpuPeak: 0, cpuHigh: 0, memHigh: 0, diskHigh: 0 };
    const pts = (data && data.metrics) || [];
    if (!n.online) {
      row.lvl = 3;
      row.items.push('当前离线' + (n.last_seen_ago != null ? '（上次上报 ' + fmtAgo(n.last_seen_ago) + '前）' : ''));
    }
    if (!pts.length) {
      if (n.online) row.items.push(n.metrics ? '暂无历史数据' : '暂无历史数据（等待首次上报）');
      row.state = row.lvl >= 3 ? 'bad' : row.lvl === 2 ? 'warn' : row.lvl === 1 ? 'info' : 'ok';
      return row;
    }
    const step = Number(data.step) || 0;
    const stepMin = step ? step / 60 : 6;
    const nowSec = Math.floor(Date.now() / 1000);
    let offMin = 0, runs = 0, inRun = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const mins = p.minutes != null && isFinite(p.minutes) ? Number(p.minutes) : stepMin;
      // The newest bucket and the window's first bucket can be partial: a
      // still-filling 6-minute bucket reports minutes=1..2 and must never be
      // counted as an offline gap (this used to report all 7 nodes as
      // "离线/缺桶" for the first ~3 minutes of every 6-minute cycle).
      const isLast = i === pts.length - 1;
      const partial = (isLast && p.ts + step > nowSec) || (i === 0 && mins < stepMin);
      const deficit = partial ? 0 : Math.max(0, stepMin - mins);
      let gapSlots = 0;
      if (i > 0) {
        const dt = p.ts - pts[i - 1].ts;
        if (step && dt > step * 1.5) gapSlots = Math.max(1, Math.round(dt / step) - 1);
      }
      offMin += deficit + gapSlots * stepMin;
      const bad = gapSlots > 0 || (!partial && mins < stepMin * 0.5);
      if (bad) { if (!inRun) { runs++; inRun = true; } } else inRun = false;
    }
    row.offMin = offMin; row.runs = runs;
    if (runs > 0 && offMin >= 1) {
      row.items.push('离线/缺桶 ' + runs + ' 次 · 共约 ' + fmtMins(offMin));
      row.lvl = Math.max(row.lvl, offMin >= HEALTH.gap.badMin ? 3 : 2);
      row.reasons.push({ key: 'gap', sev: offMin >= HEALTH.gap.badMin ? 'bad' : 'warn', text: '离线/缺桶 ' + runs + ' 次 · 约 ' + fmtMins(offMin), value: offMin, window: '近 24 小时' });
    }
    let cpuPeak = 0, cpuAvgHigh = 0, spikeRun = 0, spikeMaxRun = 0, spike95Run = 0, spike95Max = 0;
    for (const p of pts) {
      const avg = Number(p.cpu) || 0;
      const mx = Math.max(Number(p.cpu_max != null ? p.cpu_max : 0) || 0, avg);
      if (mx > cpuPeak) cpuPeak = mx;
      if (avg >= HEALTH.cpu.warn) cpuAvgHigh++;
      if (mx >= 90) { spikeRun++; if (spikeRun > spikeMaxRun) spikeMaxRun = spikeRun; } else spikeRun = 0;
      if (mx >= HEALTH.cpu.bad) { spike95Run++; if (spike95Run > spike95Max) spike95Max = spike95Run; } else spike95Run = 0;
    }
    row.cpuPeak = cpuPeak; row.cpuHigh = cpuAvgHigh;
    if (cpuAvgHigh > 0) {
      row.items.push('CPU 高负载 ' + cpuAvgHigh + ' 格 ≥' + HEALTH.cpu.warn + '%（峰值 ' + cpuPeak.toFixed(0) + '%）');
      row.lvl = Math.max(row.lvl, cpuAvgHigh >= 6 ? 3 : cpuAvgHigh >= 2 ? 2 : 1);
      row.reasons.push({ key: 'cpu', sev: cpuAvgHigh >= 6 ? 'bad' : cpuAvgHigh >= 2 ? 'warn' : 'info', text: 'CPU 高负载 ' + cpuAvgHigh + ' 格 ≥' + HEALTH.cpu.warn + '%', value: cpuAvgHigh, window: '近 24 小时' });
    } else if (spikeMaxRun >= 3) {
      row.items.push('CPU 连续 ' + spikeMaxRun + ' 格峰值 ≥90%（最高 ' + cpuPeak.toFixed(0) + '%）');
      row.lvl = Math.max(row.lvl, spike95Max >= 3 ? 3 : 2);
      row.reasons.push({ key: 'cpu', sev: spike95Max >= 3 ? 'bad' : 'warn', text: 'CPU 连续 ' + spikeMaxRun + ' 格峰值 ≥90%', value: spikeMaxRun, window: '近 24 小时' });
    }
    const memT = Number(n.mem_total || (n.metrics && n.metrics.mem_total)) || 0;
    const diskT = Number(n.disk_total) || 0;
    let memHigh = 0, diskHigh = 0;
    for (const p of pts) {
      if (memT > 0 && Number(p.mem_used) / memT >= HEALTH.mem.warn / 100) memHigh++;
      if (diskT > 0 && Number(p.disk_used) / diskT >= HEALTH.disk.warn / 100) diskHigh++;
    }
    row.memHigh = memHigh; row.diskHigh = diskHigh;
    if (memHigh > 0) {
      row.items.push('内存 ≥' + HEALTH.mem.warn + '%：' + memHigh + ' 格'); row.lvl = Math.max(row.lvl, memHigh >= 3 ? 3 : 2);
      row.reasons.push({ key: 'mem', sev: memHigh >= 3 ? 'bad' : 'warn', text: '内存 ≥' + HEALTH.mem.warn + '%：' + memHigh + ' 格', value: memHigh, window: '近 24 小时' });
    }
    if (diskHigh > 0) {
      row.items.push('磁盘 ≥' + HEALTH.disk.warn + '%：' + diskHigh + ' 格'); row.lvl = Math.max(row.lvl, diskHigh >= 3 ? 3 : 2);
      row.reasons.push({ key: 'disk', sev: diskHigh >= 3 ? 'bad' : 'warn', text: '磁盘 ≥' + HEALTH.disk.warn + '%：' + diskHigh + ' 格', value: diskHigh, window: '近 24 小时' });
    }
    if (!row.items.length) row.items.push('在线与资源：近 24 小时无异常');
    row.state = row.lvl >= 3 ? 'bad' : row.lvl === 2 ? 'warn' : row.lvl === 1 ? 'info' : 'ok';
    return row;
  }

  function alertRowHtml(n, rightText, lvl, sub) {
    const reg = regionOf(n);
    const st = lvl === 'bad' ? 'bad' : lvl === 'warn' ? 'warn' : 'ok';
    return '<button type="button" class="pg-alert-row lv-' + lvl + '" data-node="' + esc(n.id) + '" data-health="' + st + '">' +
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
    const h = fleetHealth();
    const keyCount = {};
    for (const k of h.nodes) for (const r of k.reasons) keyCount[r.key] = (keyCount[r.key] || 0) + 1;
    const reasonBits = ['offline', 'loss', 'latency', 'gap', 'expiry', 'traffic', 'cpu', 'mem', 'disk']
      .filter(function (k) { return keyCount[k]; }).map(function (k) { return REASON_LABEL[k] + ' ' + keyCount[k]; });
    const sumHead = h.attention > 0
      ? '<b>' + h.attention + ' 台需关注</b><span>' + esc((h.badCities ? h.badCities + ' 城异常' : '') + (h.badCities && h.warnCities ? ' · ' : '') + (h.warnCities ? h.warnCities + ' 城注意' : '') + (reasonBits.length ? ' · ' + reasonBits.join(' · ') : '') + (h.worstLoss ? ' · 丢包最高 ' + fmtLossPct(h.worstLoss.value) + '（' + h.worstLoss.name + '）' : '') + (h.worstLatency ? ' · 延迟最高 ' + Math.round(h.worstLatency.value) + ' ms（' + h.worstLatency.name + '）' : '')) + '</span>'
      : (h.fresh.stale ? '<b>数据已过期</b><span>最后更新 ' + fmtClockSec(h.fresh.updatedAt) + '</span>'
        : h.pending > 0 ? '<b>线路检测中</b><span>' + h.pending + ' 台待检测</span>'
          : '<b>当前无异常</b><span>' + h.counts.ok + ' 台正常</span>');
    out.push('<div class="pg-alert-sum" data-pg-alert-summary>' + sumHead + '<em>分析于 ' + fmtClockSec(S.ops.at || Date.now()) + '</em></div>');
    if (h.fresh.stale) out.push('<p class="desc pg-stale-note">数据已过期 ' + Math.round((h.fresh.ageMs || 0) / 1000) + ' 秒（最后更新 ' + fmtClockSec(h.fresh.updatedAt) + '）；以下为最后已知状态。</p>');

    // 1) current issues (1h network + offline + expiry/traffic + current resources)
    out.push('<h3>当前异常</h3>');
    const current = h.nodes.filter(function (k) { return k.state === 'bad' || k.state === 'warn'; })
      .sort(function (a, b) {
        return (STATE_RANK[b.state] - STATE_RANK[a.state])
          || (a.primary && b.primary ? reasonCmp(a.primary, b.primary) : 0)
          || ((Number(a.id) || 0) - (Number(b.id) || 0));
      });
    if (current.length) {
      let rows = '<div class="pg-alert-list pg-alert-current">';
      for (const k of current) {
        const node = nodeById(k.id);
        const reg = node ? regionOf(node) : null;
        const place = node ? nodePlaceSmall(node, reg) : '位置未知';
        rows += '<button type="button" class="pg-alert-row lv-' + k.state + '" data-node="' + esc(k.id) + '" data-health="' + k.state + '">' +
          '<span class="pg-state"></span>' +
          '<div><b>' + esc(k.name) + (place ? ' <small>' + esc(place) + '</small>' : '') + '</b>' +
          '<p class="pg-issue-items">' + esc(k.reasons.map(function (r) { return r.text + (r.window ? '（' + r.window + '）' : ''); }).join(' · ')) + '</p></div>' +
          '<em>' + (k.state === 'bad' ? '异常' : '注意') + '</em></button>';
      }
      rows += '</div>';
      out.push(rows);
      if (h.pending > 0) out.push('<p class="desc">另有 ' + h.pending + ' 台线路检测中，稍后自动补全。</p>');
    } else if (!S.loaded) {
      out.push('<p class="desc">正在读取节点与线路…</p>');
    } else if (h.pending > 0) {
      out.push('<div class="inset"><div class="flex"><strong>' + IC.radar + ' 线路检测中…</strong></div><p>' + h.pending + ' 台正在读取三网延迟与丢包；未就绪前不会写成“正常”。</p></div>');
    } else if (h.pingErrors > 0) {
      out.push('<p class="desc">有 ' + h.pingErrors + ' 台线路数据读取失败，暂时无法判断网络健康；可在探针列表里重试或稍后再看。</p>');
    } else {
      out.push('<p class="desc pg-current-ok">当前无异常 · ' + h.counts.ok + ' 台正常' + (h.warnCities ? '' : '') + '。</p>');
    }

    // 2) expiry (only ≤30 days shown; the rest folded)
    const ex = [];
    for (const n of S.nodes) {
      const e = expiryInfo(n);
      if (e) ex.push({ n: n, e: e });
    }
    ex.sort(function (a, b) { return a.e.days - b.e.days || (Number(a.n.id) || 0) - (Number(b.n.id) || 0); });
    out.push('<h3>到期提醒</h3>');
    if (!ex.length) {
      out.push('<p class="desc">列表里的节点都没有填写到期时间。</p>');
    } else {
      const overdue = ex.filter(function (x) { return x.e.days < 0; }).length;
      const soon = ex.filter(function (x) { return x.e.days >= 0 && x.e.days <= 30; }).length;
      const week = ex.filter(function (x) { return x.e.days >= 0 && x.e.days <= 7; }).length;
      const due = ex.filter(function (x) { return x.e.days <= 30; });
      const later = ex.filter(function (x) { return x.e.days > 30; });
      let sum;
      if (overdue) sum = overdue + ' 台已过期' + (soon ? ' · ' + soon + ' 台 30 天内到期' : '');
      else if (soon) sum = soon + ' 台 30 天内到期' + (week ? '（其中 ' + week + ' 台一周内）' : '') + ' · 最近一台还有 ' + ex[0].e.days + ' 天';
      else sum = '30 天内无到期 · 最近一台还有 ' + ex[0].e.days + ' 天';
      out.push('<p class="desc">' + esc(sum) + '</p>');
      if (due.length) {
        let rows = '<div class="pg-alert-list pg-alert-expiry">';
      for (const x of due) {
        const reg = regionOf(x.n);
        const place = nodePlaceSmall(x.n, reg);
        const sub = [place || (reg ? '' : '位置未知'), x.n.expires_at ? '到期 ' + x.n.expires_at : ''].filter(Boolean).join(' · ');
        rows += alertRowHtml(x.n, x.e.text, x.e.lvl, sub);
      }
        rows += '</div>';
        out.push(rows);
      }
      if (later.length) {
        let rows = '';
        for (const x of later) {
          const reg = regionOf(x.n);
          const place = nodePlaceSmall(x.n, reg);
          const sub = [place || (reg ? '' : '位置未知'), x.n.expires_at ? '到期 ' + x.n.expires_at : ''].filter(Boolean).join(' · ');
          rows += alertRowHtml(x.n, x.e.text, x.e.lvl, sub);
        }
        out.push('<details class="pg-exp-more"><summary>其余 ' + later.length + ' 台（30 天以上）</summary><div class="pg-alert-list">' + rows + '</div></details>');
      }
    }

    // 3) 24h history: online + resource stability only (network lives in 当前异常)
    out.push('<h3>近 24 小时 · 在线与资源</h3>');
    out.push('<p class="desc">只看离线缺口、CPU 持续高负载与内存/磁盘高水位；网络质量见上方「当前异常」（1 小时窗口），这里不含网络。</p>');
    if (S.ops.status === 'error') {
      out.push('<div class="inset pg-empty"><p>读取历史失败：' + esc(S.ops.error) + '</p><button type="button" class="action" data-pg-act="ops-refresh">重新分析</button></div>');
    } else if (S.ops.status === 'loading') {
      out.push('<div class="inset"><div class="flex"><strong>' + IC.radar + ' 正在分析近 24 小时历史…</strong></div><p>逐台读取探针的历史桶。</p></div>');
    } else if (S.ops.status === 'ready') {
      const rows = [];
      for (const n of S.nodes) {
        const d = S.ops.byId[String(n.id)];
        if (!d) { rows.push({ n: n, lvl: 1, state: 'info', items: ['历史读取失败'], err: true }); continue; }
        const r = historyIssues(n, d);
        rows.push({ n: n, lvl: r.lvl, state: r.state, items: r.items });
      }
      rows.sort(function (a, b) { return b.lvl - a.lvl || (Number(a.n.id) || 0) - (Number(b.n.id) || 0); });
      let html = '<div class="pg-alert-list" data-pg-alert-24h>';
      for (const r of rows) {
        const reg = regionOf(r.n);
        const place = nodePlaceSmall(r.n, reg);
        const st = r.lvl >= 3 ? 'bad' : r.lvl === 2 ? 'warn' : r.lvl === 1 ? 'info' : 'ok';
        html += '<div class="pg-alert-row pg-issue lv-' + st + '" data-health="' + (st === 'info' ? 'ok' : st) + '">' +
          '<span class="pg-state"></span>' +
          '<div><b>' + esc(r.n.name) + (place ? ' <small>' + esc(place) + '</small>' : '') + '</b>' +
          '<p class="pg-issue-items">' + esc(r.items.join(' · ')) + '</p></div></div>';
      }
      html += '</div>';
      out.push(html);
      if (S.ops.failed) out.push('<p class="desc">有 ' + S.ops.failed + ' 台的历史读取失败' + (S.ops.error ? '：' + esc(S.ops.error) : '') + '。</p>');
      out.push('<div class="row"><button type="button" class="action" data-pg-act="ops-refresh">重新分析</button><span class="desc" style="margin:0;align-self:center">分析于 ' + fmtClockSec(S.ops.at) + ' · 数据每 5 分钟自动过期，不会请求外部服务</span></div>');
    }

    // 4) transitions observed live by this browser (stored locally)
    out.push('<h3>现场记录</h3>');
    if (!S.transitions.length) {
      out.push('<p class="desc">这个浏览器还没有观察到掉线或恢复——页面开着时，探针在线状态的变化会记在这里（只保存在本机缓存）。</p>');
    } else {
      let tr = '<div class="pg-alert-list">';
      for (const ev of S.transitions.slice(0, 12)) {
        const down = ev.kind === 'down';
        const right = (!down && ev.dur != null) ? '离线 ' + fmtMins(ev.dur / 60) : '';
        tr += '<div class="pg-alert-row pg-issue lv-' + (down ? 'bad' : 'ok') + '" data-health="' + (down ? 'bad' : 'ok') + '">' +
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
    refreshHealthUI();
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
    const h = fleetHealth();
    const site = (S.me && S.me.site_name) || '';
    const days = S.me && S.me.history_days != null ? S.me.history_days + ' 天' : '—';
    const freshTxt = h.fresh.stale
      ? '数据已过期 · 最后更新 ' + fmtClockSec(h.fresh.updatedAt)
      : (h.fresh.wsOpen ? '实时推送 · 每 2 秒' : '轮询 · 每 5 秒') + ' · 最后更新 ' + fmtClockSec(h.fresh.updatedAt);
    return '<div class="placard"><div class="location">' + IC.pin + ' 站点</div>' +
      '<h2>' + esc(site || '洄星 · PELAGIA') + '</h2>' +
      '<div class="bio">洄星 · PELAGIA · 探针主题</div></div>' +
      '<div class="inset">' +
      '<div class="flex"><strong>' + IC.radar + ' 机群</strong><span>' + (S.loaded ? h.online + ' / ' + h.total + ' 在线 · ' + h.attention + ' 台需关注' : '读取中…') + '</span></div>' +
      '<div class="flex"><strong>数据通道</strong><span>' + esc(freshTxt) + '</span></div>' +
      '<div class="flex"><strong>历史保留</strong><span>' + esc(days) + '</span></div>' +
      '<div class="flex"><strong>城市星标</strong><span>' + (h.clusters.length || 0) + ' 座 · ' + h.total + ' 台</span></div>' +
      '</div>' +
      '<h3>怎么读这台探针</h3>' +
      '<p class="desc">首屏状态台先给结论与最差值：有几城/几台需关注、丢包最高多少、延迟最高多少、数据几秒前更新。星标与标签按健康变色并写出原因；底部「机群」条始终列出全部机器（异常在前，手机大机群时单行横滑），星球背面的异常城市会在左右边缘给出指示（少城时正常出画城市也留安静标记；城市多时只留异常/注意，并避开侧栏、工具栏与可见标签）。底部探针条左端的「探针事件」（手机在顶部状态台下方）只播当前异常与摘要，不再用“正常”稀释异常。预警面板第一屏是「当前异常」，其后才是到期与近 24 小时在线/资源历史。</p>' +
      '<h3>状态口径</h3>' +
      '<div class="pg-legend-list">' +
      '<div><i class="pg-lg-ok"></i><b>正常</b><span>在线、线路就绪，无下列原因；延迟 &lt;180 ms 且丢包 ≤1%。刚连上还没首次上报时显示「等待首次上报」，未分配探测线路显示「未分配探测」，网络读数留空，都不误报成检测中</span></div>' +
      '<div><i class="pg-lg-warn"></i><b>注意</b><span>丢包 &gt;1%（或最差线路 ≥5%）、延迟 ≥180 ms、流量 ≥80%、到期 ≤30 天、内存/磁盘当前 ≥90%</span></div>' +
      '<div><i class="pg-lg-bad"></i><b>异常</b><span>离线、丢包 ≥5%（或最差线路 ≥10%）、延迟 ≥250 ms、流量 ≥95%、到期 ≤7 天、CPU ≥95%、内存/磁盘 ≥95%</span></div>' +
      '<div><i class="pg-lg-unknown"></i><b>检测中 / 数据不足</b><span>线路尚未返回或读取失败；不显示为绿点，也不写“正常”</span></div>' +
      '<div><i class="pg-lg-stale"></i><b>数据过期</b><span>超过 15 秒没有新数据或接口报错；显示最后更新时间，不再写“实时推送”</span></div>' +
      '</div>' +
      '<p class="desc">丢包取近 1 小时（每格 6 分钟）；延迟取各探测任务最新一次有效值的均值；星标/聚类按成员最严重状态判定，不被平均稀释。近 24 小时历史只用于「在线与资源」（离线缺口、CPU 持续 ≥80%、内存/磁盘持续 ≥90%），不计入当前异常数；当前未完成的 6 分钟桶不会算作缺口。</p>' +
      '<h3>关于</h3>' +
      '<p class="desc">大陆按真实地球重塑，雪线、森林与鹿群在 40,962 格的地球上自行演化。每台服务器是一枚落在真实城市上的星标：正常暖金、注意琥珀、异常珊瑚红、离线暗珊瑚、无数据中性灰。生态是这台探针的环境与气质，不参与、也不污染探针口径。</p>' +
      '<h3>数据与隐私</h3>' +
      '<p class="desc">只读取探针的公开接口（站点信息、节点列表、实时推送与单节点历史）；界面与资源随主题自带，不请求任何外部服务。掉线/恢复现场只保存在本机浏览器（最多 40 条），不上传；无主题设置项。</p>' +
      '<h3>兼容与降级</h3>' +
      '<p class="desc">需要 Monitor hub 1.3.2+（完整字段建议 1.6+），需要 WebGL 2。不支持 WebGL 2 时自动进入纯列表模式（状态台、机群条、列表、预警、详情仍可用）；系统开启“减弱动态效果”时暂停星球演化与自动环绕，数据仍照常刷新。节点名是中文时城市标签用中文（香港 / 东京），英文名保持英文（Tokyo / San Jose）。详见 README。</p>';
  }

  function htmlHelp() {
    const phone = window.innerWidth <= 700;
    const openListTxt = phone ? '点底部导航第 1 项「节点」或机群条末尾的「全部 N 台」' : '按 L 键、或点左栏第 1 项「节点」/ 机群条末尾的「全部 N 台」';
    const opText = phone
      ? '手机：底部导航依次是 节点 / 图层 / 生态 / 预警 / 关于；状态台与机群条在顶部，可横向滑动机群条点任意一台。'
      : '按 1–5 打开左栏面板；按 L 打开或关闭探针列表（Tab 现在只用于在页面控件间移动焦点）；按 Esc 关闭列表/面板；空格暂停/继续演化；A 自动环绕；R 回到轨道；? 打开本手册。';
    return '<article>' +
      '<h3>先读机群（探针优先）</h3>' +
      '<p>左上状态台是结论：<b>N 城异常 / M 台需关注 · 在线数</b>，下面一行是最好的判读线索：丢包最高、延迟最高、最后更新与通道。加载中写“检测中”，断网或超 15 秒写“数据已过期”，都不写“正常”。数据未检测完时，机群不会先显示绿色。</p>' +
      '<p>底部的「机群」条（手机在顶部，可横滑；大机群在手机上保持单行，不再铺满星球）始终列出全部机器：异常在前并写出原因（丢包 / 延迟 / 离线 / 到期 / 流量），健康只写城市/短名；点任意一枚芯片直接定位并打开该台观测，点末尾「全部 N 台」打开探针列表。星球转到背面或出画时，左右边缘会出现城市指示（如 <b>Tokyo · 3 · 丢包 8.4% ↻</b>），点它转过去；城市多（超过 8 城）时只为异常/注意城市留边缘指示，正常的出画城市改由机群条与列表承载，指示会自动避开侧栏、工具栏、机群条与可见标签；异常城市不会因为镜头角度而消失。</p>' +
      '<p>「探针事件」只播当前异常与异常摘要：如「Tokyo 丢包 17%」「异常概览 · 3 台需关注」；没有异常时才显示「全部正常」。点事件直达对应节点，点摘要打开预警。</p>' +
      '<h3>星标、颜色与阈值</h3>' +
      '<p>每台服务器按城市落点：一座城市一枚主星标，徽标是台数；点开后按台展开（细线指回城市），同时打开城市面板逐台看原因与三网读数。星标本体、光晕、光柱按健康变色：<b>正常暖金、注意琥珀、异常珊瑚红、离线暗珊瑚、检测中/失败中性灰</b>；标签直接写原因（如 <b>Tokyo · 3 · 丢包 8.4%</b> 或 <b>香港 · 2 · 今天到期</b>）。节点名是中文时城市标签用中文，英文节点名保持英文；同城多台聚合时标签带台数。丢包 ≥5% 会出现<b>断裂光环 + 静电</b>，高延迟 ≥250 ms 出现<b>慢脉冲环与薄雾</b>，离线是<b>余烬</b>；这些只影响星标近地显示，不改变生态、存档与时钟。</p>' +
      '<p>悬停星标、城市标签或底部机群条芯片，可看该台的延迟与丢包（以及 CPU；多台城市逐台列出）；点开看原因与三网读数。</p>' +
      '<p><b>阈值</b>：丢包 注意 &gt;1% / 异常 ≥5%（最差线路 5% / 10% 兜底）；延迟 注意 ≥180 ms / 异常 ≥250 ms；流量 80% / 95%；到期 30 天 / 7 天；CPU 95%、内存/磁盘 90% / 95%（当前值；24 小时持续高水位见预警）。丢包是近 1 小时窗口，延迟是最新一次；星标/聚类按成员最严重状态判定，不被平均稀释。</p>' +
      '<h3>列表、详情与预警</h3>' +
      '<p>' + (phone ? '底部导航第 1 项「节点」' : '左栏第 1 项「节点」') + '：未选中节点时打开探针列表，选中节点后显示原位观测（含网络健康块）；「完整详情」打开曲线与历史。' + openListTxt + '。列表按风险排序（异常/注意在前），卡片带异常原因徽标与「全部 / 只看异常」筛选；头部汇总写「N 台 · N 在线 · N 台异常（N 城）· 最后更新」。点任意卡片进入详情：九格读数、探测概览（探针在线率 / 延迟均值 / 峰值 / 丢包，随 1 小时 / 24 小时 / 7 天切换）、资源与网络延迟页签；「在星球上定位」把镜头转到该城。</p>' +
      '<p>「预警」面板第一段是<b>当前异常</b>（离线、1h 丢包/延迟、到期、流量、当前资源），随后是<b>近 24 小时 · 在线与资源</b>（不含网络；当前未完成的 6 分钟桶不算缺口）、<b>到期提醒</b>（30 天内展开，其余折叠）与<b>现场记录</b>（只存本机）。导航「预警」角标 = 当前需关注台数（与状态台/列表/机群条同数）。</p>' +
      '<h3>让星球继续演化（仅画面）</h3>' +
      '<p>演化时钟不再占画面中心：右上角 <b>演化 1×</b> 胶囊（手机在右侧下方）打开小面板，里面有暂停/继续、1× 5× 20× 60× 与当前「第 N 年 · 季节」；「生态」里的雨水、干旱、播种、林火、鹿群、狐狸、珊瑚与鱼群仍会真的改变星球，但<b>只影响生态与画面，不影响探针数据，也不会触发探针告警</b>；暂停演化不再停掉镜头自动环绕。「图层」切换的是地表观测色（温度/湿度/森林/积雪等），与探针健康层互不干扰。</p>' +
      '<h3>操作与降级</h3>' +
      '<p>' + opText + '</p>' +
      '<p>右上：声音、无界面照片、沉浸观赏、全屏、探针后台、手册；右侧：返回轨道、自动环绕、俯视/斜视、缩放。沉浸观赏会连同探针层一起收起，退出恢复。不支持 WebGL 2 时自动进入<b>纯列表模式</b>：状态台、机群条、按风险排序的机器卡片、列表、预警与详情仍可用。系统开启“减弱动态效果”时，星球暂停演化与自动环绕、探针场静态、事件不轮播，数据仍实时刷新。</p>' +
      '<p class="desc">只读取探针公开接口的数据；不需要登录，也不请求任何外部服务。需要 Monitor hub 1.3.2+（完整字段建议 1.6+）。</p>' +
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
    closeEvoPop();
    resetAppPanel();
    S.panel = mode;
    panel.hidden = false;
    hud.classList.add('open');
    document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', (PANELS[mode] && PANELS[mode].nav) === b.id));
    const helpBtn = document.getElementById('help');
    if (helpBtn) helpBtn.classList.toggle('active', mode === 'help');
    renderPanel(true);
    placeStatusPill();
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
    restoreAutoOrbit();
    placeStatusPill();
  }

  // Selecting a star / city pauses the automatic orbit so the camera can fly to
  // it; closing the panel gives the orbit back if the visitor had not turned it
  // off with A / the orbit button. Reduced motion keeps auto off.
  function restoreAutoOrbit() {
    if (PG && !S.flat && !S.reduceMotion && S.selAutoWas === true) {
      try { PG.view.auto = true; } catch (e) { /* ignore */ }
    }
    S.selAutoWas = null;
  }

  function togglePanel(mode) {
    if (S.panel === mode) closePanel();
    else openPanel(mode);
  }

  function openNodeEntry() {
    if (S.panel === 'node') { closePanel(); return; }
    if (S.panel) closePanel();
    if (S.flat) { openList(); return; }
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
    closeEvoPop();
    if (c.nodes.length === 1) { selectNode(c.nodes[0].id); return; }
    S.expandedCluster = key;
    S.cityKey = key;
    S.touched = true;
    S.hover = null; S.hoverNode = null;
    if (tipEl) { S.tipKey = ''; tipEl.classList.add('hidden'); }
    if (PG && c.dir) {
      if (S.selAutoWas == null) S.selAutoWas = PG.view.auto;
      try {
        PG.view.auto = false;
        PG.view.goto(c.dir, Math.min(PG.view.alt, 15.2), PG.view.tilt);
        if (c.dir.dot(PG.state.f.sun) < 0.2) PG.state.sunMode = 'day';
      } catch (e) { /* ignore */ }
    }
    openPanel('city');
  }

  function selectNode(id, opts) {
    opts = opts || {};
    const node = nodeById(id);
    if (!node) return;
    closeEvoPop();
    S.selected = String(id);
    S.hover = null; S.hoverNode = null;
    if (tipEl) { S.tipKey = ''; tipEl.classList.add('hidden'); }
    const c = clusterOfNode(id);
    if (PG && S.selAutoWas == null) S.selAutoWas = PG.view.auto;
    if (c) {
      S.expandedCluster = c.key;
      if (opts.fly !== false && PG && c.dir) {
        try {
          PG.view.auto = false;
          PG.view.goto(c.dir, Math.min(PG.view.alt, PG.view.homeDist * 0.46), PG.view.tilt);
          if (c.dir.dot(PG.state.f.sun) < 0.2) PG.state.sunMode = 'day';
        } catch (e) { /* ignore */ }
      }
    }
    for (const m of S.members.values()) if (m.labelEl) m.labelEl.classList.toggle('sel', m.id === String(id));
    for (const k of S.clusters.values()) if (k.labelEl) k.labelEl.classList.toggle('sel', k.nodes.length === 1 && String(k.nodes[0].id) === String(id));
    markRailSel();
    scrollRailToSelected();
    applyTitle();
    if (opts.panel !== false) openPanel('node');
  }

  function clearSelection() {
    S.selected = null;
    S.hover = null; S.hoverNode = null;
    S.expandedCluster = '';
    S.cityKey = '';
    if (tipEl) { S.tipKey = ''; tipEl.classList.add('hidden'); }
    for (const m of S.members.values()) if (m.labelEl) m.labelEl.classList.remove('sel');
    for (const c of S.clusters.values()) if (c.labelEl) c.labelEl.classList.remove('sel');
    markRailSel();
    applyTitle();
    if (S.panel === 'node') closePanel({ keepSelection: true });
    else restoreAutoOrbit();
  }

  function diveToSelected(id) {
    if (S.flat || !PG) { openNodeDetail(id); return; }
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
  function clusterWeight(c) {
    const ch = clusterHealth(c);
    const base = Math.max(1, c.nodes.length);
    // Abnormal clusters dominate regardless of size: one warn city beats three
    // healthy nodes, and a bad city beats every healthy/pending combination.
    if (ch.state === 'bad') return 200 + base * 4;
    if (ch.state === 'warn') return 100 + base * 2;
    if (ch.state === 'unknown') return 1;
    return base;
  }

  function fitInitialView(force) {
    if (!PG || S.flat || S.touched) return false;
    if (S.viewFitted && !force) return false;
    if (force && S.healthFitDone) return false;
    const cs = Array.from(S.clusters.values()).filter(function (c) { return !!c.dir; });
    if (cs.length < 2) return false;
    const dirs = cs.map((c) => c.dir);
    const weights = cs.map(clusterWeight);
    const chs = cs.map(clusterHealth);
    let best = null;
    // 1) Anything abnormal: center the worst cluster itself (bad beats warn, then
    //    weight / affected members / node count). No pair averaging — with Tokyo
    //    and Ashburn both bad, a Tokyo+San Jose midpoint pulled focus off Tokyo and
    //    left no city at the centre. Edge markers cover whatever ends up off-centre.
    const abn = cs.map(function (_, i) { return i; })
      .filter(function (i) { return chs[i].state === 'bad' || chs[i].state === 'warn'; })
      .sort(function (i, j) {
        return (STATE_RANK[chs[j].state] - STATE_RANK[chs[i].state])
          || (weights[j] - weights[i])
          || ((chs[j].badN + chs[j].warnN) - (chs[i].badN + chs[i].warnN))
          || (cs[j].nodes.length - cs[i].nodes.length);
      });
    if (abn.length) {
      best = dirs[abn[0]].clone().normalize();
    } else {
      // 2) All healthy: cover as many nodes as possible (single cluster or a pair).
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
        let sc = 0;
        for (let i = 0; i < dirs.length; i++) {
          const q = c.dot(dirs[i]);
          if (q > 0.22) sc += weights[i] * (q - 0.22);
        }
        return sc;
      };
      let bs = -1;
      for (const c of cands) { const sc = score(c); if (sc > bs) { bs = sc; best = c; } }
    }
    if (!best) return false;
    const cur = PG.view.focus ? PG.view.focus.clone().normalize() : null;
    const cs0 = cur ? cur.dot(best) : 0;
    if (force || cs0 < 0.9) {
      const wasAuto = PG.view.auto;
      try {
        PG.view.goto(best, Math.max(PG.view.alt, PG.view.homeDist), 0, true);
        if (wasAuto && !S.reduceMotion) PG.view.auto = true;
        else PG.view.auto = false;
      } catch (e) { /* ignore */ }
      S.viewFitted = true;
      return true;
    }
    return false;
  }

  function maybeFitHealth() {
    if (!PG || S.flat || S.touched || S.healthFitDone) return;
    if (!S.loaded || !S.nodes.length) return;
    const h = fleetHealth();
    const age = S.pingStartedAt ? Date.now() - S.pingStartedAt : 0;
    if (h.attention > 0) {
      if (h.pending === 0 || age > 2500) {
        if (fitInitialView(true)) S.healthFitDone = true;
      }
    } else if (h.pending === 0 && S.pingStartedAt) {
      if (fitInitialView(true) || S.viewFitted) S.healthFitDone = true;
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

  function statusModel(h) {
    h = h || fleetHealth();
    const bits = [];
    if (h.badCities > 0) bits.push(h.badCities + ' 城异常');
    else if (h.warnCities > 0) bits.push(h.warnCities + ' 城注意');
    if (h.counts.bad > 0) bits.push(h.counts.bad + ' 台异常');
    if (h.counts.warn > 0) bits.push(h.counts.warn + ' 台注意');
    let offN = 0;
    for (const k of h.nodes) if (!k.online) offN++;
    if (offN > 0) bits.push('离线 ' + offN);
    // Non-network reasons (gap / expiry / traffic / current resources) also answer
    // "why is it amber?" in the first line, e.g. 1 城注意 · 1 台注意 · 离线/缺桶 1.
    const extraKeys = ['gap', 'expiry', 'traffic', 'cpu', 'mem', 'disk'];
    const extraCount = {};
    for (const k of h.nodes) for (const r of k.reasons) if (extraKeys.indexOf(r.key) >= 0) extraCount[r.key] = (extraCount[r.key] || 0) + 1;
    for (const key of extraKeys) if (extraCount[key]) bits.push(REASON_LABEL[key] + ' ' + extraCount[key]);
    if (!bits.length && h.attention > 0) bits.push(h.attention + ' 台需关注');
    let state = h.state;
    if (!S.loaded) state = S.error && !S.nodes.length ? 'error' : 'loading';
    else if (h.fresh.stale) state = 'stale';
    else if (h.counts.bad > 0) state = 'bad';
    else if (h.counts.warn > 0) state = 'warn';
    else if (h.pending > 0 && h.pingErrors === 0) state = 'loading';
    else if (h.pingErrors > 0 || h.counts.unknown > 0) state = 'unknown';
    else state = 'ok';
    let main, subBits = [];
    if (!S.loaded && !S.nodes.length) {
      main = S.error ? '探针读取失败' : '正在读取探针…';
    } else if (state === 'stale') {
      main = '数据过期 ' + Math.round((h.fresh.ageMs || 0) / 1000) + ' 秒' + (bits.length ? ' · ' + bits.join(' · ') : '') + ' · ' + h.online + '/' + h.total + ' 在线';
    } else if (h.counts.bad > 0 || h.counts.warn > 0) {
      main = bits.join(' · ') + ' · ' + h.online + '/' + h.total + ' 在线';
    } else if (state === 'loading') {
      main = '检测中 · ' + h.online + '/' + h.total + ' 在线';
    } else if (state === 'unknown') {
      main = '网络数据不足 · ' + h.online + '/' + h.total + ' 在线';
    } else if (h.pending === 0 && h.counts.ok === h.total && h.total > 0) {
      main = '全部正常 · ' + h.online + '/' + h.total + ' 在线';
    } else {
      main = h.online + '/' + h.total + ' 在线';
    }
    if (h.attention > 0) {
      if (h.worstLoss && h.worstLoss.value > 0) subBits.push('丢包最高 ' + fmtLossPct(h.worstLoss.value));
      if (h.worstLatency) subBits.push('延迟最高 ' + Math.round(h.worstLatency.value) + ' ms');
    } else if (state === 'ok' || state === 'loading') {
      if (h.worstLoss) subBits.push('最差丢包 ' + fmtLossPct(h.worstLoss.value));
      if (h.worstLatency) subBits.push('最差延迟 ' + Math.round(h.worstLatency.value) + ' ms');
    }
    if (state === 'loading' && h.total) subBits.push('线路 ' + Math.max(0, h.total - h.pending - h.pingErrors) + '/' + h.total + ' 就绪');
    if (state === 'unknown' && h.pingErrors > 0) subBits.push(h.pingErrors + ' 台线路读取失败');
    if (S.loaded) {
      if (state === 'stale') {
        subBits.push('最后更新 ' + fmtClockSec(h.fresh.updatedAt) + ' · 数据中断' + (h.fresh.error ? '（' + h.fresh.error + '）' : ''));
      } else {
        subBits.push('最后更新 ' + fmtClockSec(h.fresh.updatedAt) + ' · ' + fmtAgeSec((h.fresh.ageMs || 0) / 1000) + ' · ' + (h.fresh.wsOpen ? '实时推送' : '轮询'));
      }
    } else if (S.error) {
      subBits.push(S.error);
    }
    const sub = subBits.join(' · ');
    const title = main + (sub ? ' · ' + sub : '') + ' · 点击' + (h.attention > 0 ? '查看预警' : '打开探针列表');
    return { state: state, main: main, sub: sub, title: title, health: h };
  }

  function updateStatusPill(h) {
    if (!statusEl) return;
    const m = statusModel(h);
    S.statusModel = m;
    const html = '<span class="pg-st-dot"></span><span class="pg-st-copy"><b class="pg-st-main">' + esc(m.main) + '</b><span class="pg-st-sub">' + esc(m.sub) + '</span></span>';
    if (statusEl._html !== html) { statusEl._html = html; statusEl.innerHTML = html; }
    statusEl.className = 'pg-status pg-status-' + m.state;
    statusEl.classList.toggle('bad', m.state === 'bad' || m.state === 'error');
    statusEl.classList.toggle('warn', m.state === 'warn' || m.state === 'stale');
    statusEl.classList.toggle('loading', m.state === 'loading' || m.state === 'unknown');
    statusEl.dataset.health = m.state;
    statusEl.title = m.title;
    statusEl.setAttribute('aria-label', m.title);
    statusEl.setAttribute('aria-live', 'polite');
  }

  function placeStatusPill() {
    if (!statusEl) return;
    const br = document.getElementById('brand');
    const panel = document.getElementById('panel');
    const phone = window.innerWidth <= 700;
    statusEl.style.maxWidth = '';
    let left = 14, top = 14;
    const r = br ? br.getBoundingClientRect() : null;
    if (r && r.width > 0) { left = Math.round(r.left); top = Math.round(r.bottom + 10); }
    else if (S.flat) { left = 14; top = 14; }
    if (S.flat) {
      // flat brand is absolutely placed inside #pg-root; keep the status under it
      left = 14;
      top = Math.round((r && r.height > 0 ? r.bottom : 64) + 10);
    }
    statusEl.style.left = left + 'px';
    statusEl.style.top = top + 'px';
    let moved = false;
    if (!S.flat && !phone && panel && !panel.hidden) {
      // Move the status pill beside a side panel only when the panel really
      // covers it (the old "panel is past the middle" guess missed the
      // 128–464 px alerts/node panel at 1600 px and left the pill underneath).
      const pr = panel.getBoundingClientRect();
      const sr = statusEl.getBoundingClientRect();
      const overlap = pr.width > 0 && pr.right > sr.left && pr.left < sr.right && pr.bottom > sr.top && pr.top < sr.bottom;
      if (overlap) {
        const beside = Math.round(pr.right + 14);
        const avail = window.innerWidth - beside - 14;
        if (avail >= 240) {
          statusEl.style.maxWidth = Math.min(460, avail) + 'px';
          statusEl.style.left = beside + 'px';
          const hNow = statusEl.getBoundingClientRect().height || sr.height || 48;
          statusEl.style.top = Math.round(Math.max(pr.top + 10, Math.min(top, window.innerHeight - hNow - 12))) + 'px';
          moved = true;
        }
      }
    }
    statusEl.classList.toggle('beside-panel', moved);
    if (barEl) {
      if (phone) {
        const sr = statusEl.getBoundingClientRect();
        barEl.style.setProperty('--pg-bar-top', Math.round(sr.bottom + 8) + 'px');
      } else {
        barEl.style.removeProperty('--pg-bar-top');
      }
    }
  }

  function updateNavBadge(h) {
    const btn = document.querySelector('nav #history');
    if (!btn) return;
    let b = btn.querySelector('.pg-nav-badge');
    if (!b) { b = document.createElement('span'); b.className = 'pg-nav-badge'; b.hidden = true; btn.appendChild(b); }
    const hh = h || fleetHealth();
    const n = S.loaded ? hh.attention : 0;
    b.hidden = n <= 0;
    b.textContent = n > 99 ? '99+' : String(n);
    b.classList.toggle('bad', hh.counts.bad > 0);
    b.classList.toggle('warn', hh.counts.bad === 0 && n > 0);
    const t = n > 0
      ? '预警 · ' + n + ' 台需关注' + (hh.counts.bad ? '（' + hh.counts.bad + ' 台异常）' : '') + ' · 当前异常/到期/24h 历史'
      : '预警 · 当前无异常/到期/历史记录';
    btn.title = t; btn.setAttribute('aria-label', '预警');
  }

  function tickerBody(k, r) {
    // Head is the reason label (离线 / 丢包 / 延迟 / 到期 / 流量 …), so the body
    // never repeats it: "离线 吉隆坡 · 上次上报 7 天前", "到期 香港 · CMI · 今天".
    const txt = String(r.text || '');
    if (r.key === 'loss') return k.name + ' ' + txt.replace(/^丢包 /, '') + ' · 近 1 小时';
    if (r.key === 'latency') return k.name + ' ' + txt.replace(/^延迟 /, '') + ' · 最新';
    if (r.key === 'offline') {
      const rest = txt.replace(/^离线/, '').trim().replace(/^[（(]/, '').replace(/[）)]$/, '');
      return k.name + (rest ? ' · ' + rest : '');
    }
    if (r.key === 'expiry') {
      let t = txt.replace(/^到期：?/, '').trim();
      if (t === '今天到期') t = '今天';
      return k.name + (t ? ' · ' + t : '');
    }
    if (r.key === 'traffic') return k.name + ' · ' + txt.replace(/^本月流量 /, '本月 ');
    const label = REASON_LABEL[r.key] || '';
    if (label) {
      const re = new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[：: ]*');
      return k.name + ' · ' + txt.replace(re, '');
    }
    return k.name + ' ' + txt;
  }

  function tickerItems(h) {
    h = h || fleetHealth();
    const items = [];
    const seen = new Set();
    function add(key, it) { if (seen.has(key)) return; seen.add(key); items.push(it); }
    if (S.loaded || S.nodes.length) {
      const rows = h.nodes.filter(function (k) { return k.reasons.length > 0; })
        .sort(function (a, b) {
          return (STATE_RANK[b.state] - STATE_RANK[a.state]) || (a.primary && b.primary ? reasonCmp(a.primary, b.primary) : 0) || ((Number(a.id) || 0) - (Number(b.id) || 0));
        });
      for (const k of rows) {
        const r = k.primary;
        if (!r) continue;
        const act = r.key === 'expiry' ? { panel: 'alerts' } : { node: k.id };
        add('n' + k.id, {
          lvl: r.sev === 'bad' ? 'bad' : 'warn',
          head: REASON_LABEL[r.key] || '异常',
          text: tickerBody(k, r),
          act: act,
          node: k.id,
        });
      }
    }
    const total = h.total;
    let sum = null;
    if (!S.loaded && S.error) {
      sum = { lvl: 'bad', head: '读取失败', text: '读取节点失败 · ' + S.error, act: { panel: 'alerts' } };
    } else if (!S.loaded) {
      sum = { lvl: 'none', head: '探针检测中', text: '正在读取节点与线路…', act: { list: true } };
    } else if (h.fresh.stale) {
      sum = { lvl: 'warn', head: '数据延迟', text: '数据已过期 ' + Math.round((h.fresh.ageMs || 0) / 1000) + ' 秒 · 最后更新 ' + fmtClockSec(h.fresh.updatedAt), act: { panel: 'alerts' } };
    } else if (h.attention > 0) {
      const bits = [];
      if (h.badCities > 0) bits.push(h.badCities + ' 城异常');
      else if (h.warnCities > 0) bits.push(h.warnCities + ' 城注意');
      if (h.worstLoss) bits.push('丢包最高 ' + fmtLossPct(h.worstLoss.value));
      if (h.worstLatency) bits.push('延迟最高 ' + Math.round(h.worstLatency.value) + ' ms');
      sum = { lvl: h.counts.bad > 0 ? 'bad' : 'warn', head: '异常概览', text: h.attention + ' 台需关注' + (bits.length ? ' · ' + bits.join(' · ') : '') + ' · ' + h.online + '/' + h.total + ' 在线', act: { panel: 'alerts' } };
    } else if (h.pending > 0) {
      sum = { lvl: 'none', head: '线路检测中', text: h.online + '/' + h.total + ' 在线 · 线路 ' + Math.max(0, total - h.pending - h.pingErrors) + '/' + total + ' 就绪', act: { list: true } };
    } else if (h.pingErrors > 0 || h.counts.unknown > 0) {
      sum = { lvl: 'warn', head: '数据不足', text: h.online + '/' + h.total + ' 在线 · ' + (h.pingErrors || h.counts.unknown) + ' 台线路读取失败', act: { list: true } };
    } else {
      sum = { lvl: 'ok', head: '全部正常', text: h.online + '/' + h.total + ' 在线' + (h.worstLatency ? ' · 最差延迟 ' + Math.round(h.worstLatency.value) + ' ms' : '') + ' · ' + fmtAgeSec((h.fresh.ageMs || 0) / 1000) + ' · ' + (h.fresh.wsOpen ? '实时推送' : '轮询'), act: { list: true } };
    }
    // While the data is stale, stop cycling old per-node readings and pin the
    // stale summary so the ticker itself says 数据延迟 (never 实时推送/正常).
    if (S.loaded && h.fresh.stale && sum) return [sum];
    const out = items.slice(0, 7);
    if (sum) out.push(sum);
    return out;
  }

  function renderTickerItem() {
    if (!newsEl) return;
    const items = TICKER.items;
    if (!items.length) return;
    if (TICKER.idx >= items.length) TICKER.idx = 0;
    const it = TICKER.items[TICKER.idx];
    TICKER.cur = it;
    if (!it) return;
    newsEl.className = 'pg-news lv-' + (it.lvl || 'none');
    newsEl.dataset.health = it.lvl === 'bad' ? 'bad' : it.lvl === 'warn' ? 'warn' : it.lvl === 'ok' ? 'ok' : 'loading';
    newsEl.dataset.act = it.act ? (it.act.node != null ? 'node' : it.act.panel ? 'panel' : 'list') : '';
    const h = newsEl.querySelector('.pg-news-head');
    const t = newsEl.querySelector('.pg-news-text');
    if (h) h.textContent = it.head || '探针事件';
    if (t) t.textContent = it.text || '';
    newsEl.title = (it.head || '探针事件') + '：' + (it.text || '');
    newsEl.setAttribute('aria-label', (it.head || '探针事件') + '：' + (it.text || ''));
  }

  function updateTicker(h) {
    const items = tickerItems(h);
    const key = items.map(function (x) { return x.head + '|' + x.text; }).join(';;');
    if (key === TICKER.key) {
      if (S.reduceMotion && TICKER.idx !== 0 && TICKER.items.length) { TICKER.idx = 0; renderTickerItem(); }
      return;
    }
    TICKER.key = key;
    TICKER.items = items;
    if (S.reduceMotion) TICKER.idx = 0;
    else if (TICKER.idx >= items.length) TICKER.idx = 0;
    renderTickerItem();
  }

  function netBrief(nh) {
    if (!nh || !nh.online) return '离线';
    const node = nh.node || {};
    const kind = netKind(node, nh);
    if (kind === 'pending') return '线路检测中';
    if (kind === 'error') return '线路读取失败';
    if (kind === 'noprobe') return '未分配探测';
    if (kind === 'fresh') return '等待首次上报';
    if (kind === 'nodata') return '暂无线路读数';
    const bits = [];
    if (nh.net && nh.net.avg != null) bits.push('延迟 ' + Math.round(nh.net.avg) + ' ms');
    if (nh.loss && nh.loss.avg != null) bits.push('丢包 ' + fmtLossPct(nh.loss.avg));
    return bits.join(' · ');
  }
  function markRailSel() {
    if (!railEl) return;
    for (const ch of railEl.querySelectorAll('.pg-chip')) ch.classList.toggle('sel', S.selected != null && ch.dataset.node === String(S.selected));
  }
  function scrollRailToSelected() {
    if (!railEl || S.selected == null) return;
    const chip = railEl.querySelector('.pg-chip[data-node="' + String(S.selected) + '"]');
    if (!chip || railEl.scrollWidth <= railEl.clientWidth + 1) return;
    const cr = chip.getBoundingClientRect(), rr = railEl.getBoundingClientRect();
    if (cr.left < rr.left + 14) railEl.scrollLeft += cr.left - rr.left - 14;
    else if (cr.right > rr.right - 14) railEl.scrollLeft += cr.right - rr.right + 14;
  }

  function renderRail(h) {
    if (!railEl || !railAllEl) return;
    const hh = h || fleetHealth();
    if (barEl) barEl.classList.toggle('pg-bar-many', hh.total > 10);
    if (!S.loaded && !S.nodes.length) {
      const sig = 'empty|' + (S.error || 'loading');
      if (sig !== S.railSig) {
        S.railSig = sig;
        railEl.innerHTML = '<span class="pg-rail-empty">' + (S.error ? '节点读取失败' : '正在读取机群…') + '</span>';
      }
      railAllEl.hidden = true;
      return;
    }
    const groups = hh.clusters.slice().sort(function (a, b) {
      // Worst state first; inside a state, follow the same severity order as
      // the ticker/alerts (offline → loss → latency → expiry → traffic), so
      // offline cities lead the rail instead of hiding behind arbitrary labels.
      const ra = a.reasons && a.reasons[0], rb = b.reasons && b.reasons[0];
      return (STATE_RANK[b.state] - STATE_RANK[a.state])
        || (ra && rb ? reasonCmp(ra, rb) : (rb ? 1 : ra ? -1 : 0))
        || ((b.badN + b.warnN) - (a.badN + a.warnN))
        || (b.nodes.length - a.nodes.length)
        || String(a.label).localeCompare(String(b.label));
    });
    const placed = new Set();
    let html = '';
    // Disambiguate duplicate short names across cities: <short> → <short>·<City>.
    const shortSeen = {};
    for (const k of hh.nodes) { const s = nodeShortName(k.node); shortSeen[s] = (shortSeen[s] || 0) + 1; }
    function chip(k, cityPref) {
      placed.add(String(k.id));
      let short = nodeShortName(k.node);
      if (shortSeen[short] > 1) {
        const reg = regionOf(k.node);
        const city = cityPref && cityPref !== '未定位' ? cityPref : (reg ? cityShort(reg) : '');
        if (city) short = short + '·' + city.replace(/\s+/g, '');
      }
      const r = k.primary;
      const showReason = (k.state === 'bad' || k.state === 'warn') && r;
      const reason = showReason ? shortReason(k) : (k.state === 'unknown' ? '检测中' : '');
      const text = short + (reason ? ' · ' + reason : '');
      const netTxt = netBrief(k);
      const cpu = k.node && k.node.metrics && k.node.metrics.cpu != null ? ' · CPU ' + Math.round(Number(k.node.metrics.cpu)) + '%' : '';
      const title = k.name + ' · ' + stateWord(k.state) + (k.reasons.length ? ' · ' + k.reasons.map(function (x) { return x.text; }).join(' · ') : '') + (netTxt ? ' · ' + netTxt : '') + cpu + ' · 点击定位并打开观测';
      return '<button type="button" class="pg-chip lv-' + k.state + '" data-node="' + esc(k.id) + '" data-health="' + k.state + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' +
        '<i></i><span>' + esc(text) + '</span></button>';
    }
    for (const g of groups) {
      const cityPref = cityShort({ label: g.label });
      const nodes = g.nodes.map(function (n) { return hh.byId[String(n.id)] || nodeHealth(n); })
        .sort(function (a, b) {
          return (STATE_RANK[b.state] - STATE_RANK[a.state])
            || (a.primary && b.primary ? reasonCmp(a.primary, b.primary) : 0)
            || ((Number(a.id) || 0) - (Number(b.id) || 0));
        });
      for (const k of nodes) html += chip(k, cityPref);
    }
    for (const k of hh.nodes) {
      if (placed.has(String(k.id))) continue;
      html += chip(k, '未定位');
    }
    const sig = html;
    if (sig !== S.railSig) {
      S.railSig = sig;
      const keepScroll = railEl.scrollLeft;
      railEl.innerHTML = html;
      railEl.scrollLeft = keepScroll;
      markRailSel();
    }
    railAllEl.hidden = false;
    railAllEl.textContent = '全部 ' + hh.total + ' 台 ▸';
    railAllEl.setAttribute('aria-label', '打开探针列表，全部 ' + hh.total + ' 台');
  }

  function focusNode(id) {
    closeEvoPop();
    if (S.flat) { openNodeDetail(id); return; }
    S.touched = true;
    selectNode(id, { panel: true });
  }

  function openAlertsOrList() {
    const h = S.healthSnap || fleetHealth();
    if (h.attention > 0 || (S.panel === 'alerts')) {
      if (S.panel === 'alerts') closePanel();
      else openPanel('alerts');
    } else {
      openList();
    }
  }

  function refreshHealthUI() {
    if (!railEl) return;
    const h = fleetHealth();
    S.healthSnap = h;
    updateStatusPill(h);
    if (window.innerWidth <= 700) placeStatusPill();
    updateNavBadge(h);
    updateTicker(h);
    renderRail(h);
    if (S.flat) renderFlatBoard(h);
    if (S.listOpen) {
      if (S.listView === 'detail') refreshDetailLive();
      else renderList(false);
    }
    if (S.panel === 'alerts') {
      const sig = h.attention + '|' + h.counts.bad + '|' + h.counts.warn + '|' + h.pending + '|' + h.pingErrors + '|' + (h.fresh.stale ? 1 : 0) + '|' + S.ops.status + '|' + S.ops.at + '|' + S.ops.failed + '|' + S.transitions.length;
      if (sig !== S.alertSig) { S.alertSig = sig; renderPanel(false); }
    } else if (S.panel === 'node') refreshNodeLive();
    else if (S.panel === 'city') refreshCityLive();
    if (PG && !S.flat) updateEdges();
    applyTitle(h);
    placeStatusPill();
    maybeFitHealth();
    updateEvoLabels();
  }

  function onNodesChanged() {
    trackTransitions();
    syncClusters();
    if (S.loaded && S.nodes.length && !S.pingBusy) loadPings(false);
    if (S.ops.status === 'idle') {
      clearTimeout(onNodesChanged._opsT);
      onNodesChanged._opsT = setTimeout(function () {
        if (S.ops.status === 'idle' && S.loaded) loadOps(false);
      }, 1600);
    }
    refreshHealthUI();
  }

  const BACK_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  const LIST_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.7" cy="6.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="4.7" cy="12" r="1.05" fill="currentColor" stroke="none"/><circle cx="4.7" cy="17.5" r="1.05" fill="currentColor" stroke="none"/></svg>';

  function flagHtml(code) {
    const cc = String(code || '').trim().toLowerCase();
    if (!cc) return '';
    const uri = FLAGS[cc];
    if (uri) return '<img class="pg-fl" src="' + uri + '" alt="' + esc(cc.toUpperCase()) + '" loading="lazy">';
    return '<span class="pg-fl pg-fl-txt">' + esc(cc.toUpperCase()) + '</span>';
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
    if (v < 0.1) return '<0.1%';
    if (v >= 10) return Math.round(v) + '%';
    return (Math.round(v * 10) / 10) + '%';
  }

  function lossCls(v) { return v == null ? 'none' : (v >= HEALTH.loss.bad ? 'bad' : (v > HEALTH.loss.warn ? 'warn' : '')); }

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

  function latencyRowHtml(n, nh) {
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
    const kind = netKind(n, nh || nodeHealth(n));
    if (kind === 'noprobe') return '<span class="pg-pfoot"><span>线路</span><span class="pg-hi">未分配探测</span></span>';
    if (kind === 'fresh') return '<span class="pg-pfoot"><span>线路</span><span class="pg-hi">等待首次上报</span></span>';
    if (kind === 'pending') return '<span class="pg-pfoot"><span>线路</span><span class="pg-hi">检测中…</span></span>';
    if (kind === 'nodata') return '<span class="pg-pfoot"><span>线路</span><span class="pg-hi">暂无读数</span></span>';
    if (kind === 'error') return '<span class="pg-pfoot"><span>线路</span><span class="pg-hi">读取失败</span></span>';
    return '';
  }

  function listCardHtml(n) {
    const m = n.metrics || {};
    const live = !!n.online && !!n.metrics;
    const nh = nodeHealth(n);
    const memTotal = Number(n.mem_total || m.mem_total) || 0;
    const diskTotal = Number(n.disk_total || m.disk_total) || 0;
    const memP = memTotal ? Math.min(100, (Number(m.mem_used) || 0) / memTotal * 100) : 0;
    const diskP = diskTotal ? Math.min(100, (Number(m.disk_used) || 0) / diskTotal * 100) : 0;
    const cpuP = Math.max(0, Math.min(100, Number(m.cpu) || 0));
    const on = !!n.online;
    const state = on ? '在线' : (n.last_seen_ago != null ? '离线 ' + fmtAgo(n.last_seen_ago) + '前' : '离线');
    const osName = osShort(n.os);
    const sys = [osName === '未知系统' ? '' : osName, n.virt ? String(n.virt).toUpperCase() : '', n.cpu_cores ? (Number(n.cpu_cores) || 0) + ' 核' : '']
      .filter(Boolean).join(' · ') || '—';
    const rate = (v) => (live && v != null && isFinite(v) ? fmtRate(v) : '—');
    const bytes = (v) => (live && v != null && isFinite(v) ? fmtBytes(v) : '—');
    const up = live && m.uptime != null && isFinite(m.uptime) ? fmtUptime(m.uptime) : null;
    const note = n.public_remark ? String(n.public_remark) : '';
    const reason = shortReason(nh);
    const badge = (nh.state === 'bad' || nh.state === 'warn')
      ? '<span class="pg-pbadge lv-' + nh.state + '">' + (nh.state === 'bad' ? '▲ 异常' : '△ 注意') + (reason ? ' · ' + esc(reason) : '') + '</span>'
      : '';
    const ponTxt = on && nh.state === 'unknown' ? '检测中' : state;
    const titleTxt = '点开 ' + n.name + ' 的详情 · ' + stateWord(nh.state) + (nh.reasons.length ? ' · ' + nh.reasons.map(function (r) { return r.text; }).join(' · ') : '') + (on && up ? ' · 已运行 ' + up : '');
    const staleAttrs = freshness().stale ? ' data-stale="1"' : '';
    return '<button type="button" class="pg-pcard' + (on ? '' : ' off') + (nh.state === 'bad' ? ' hlth-bad' : nh.state === 'warn' ? ' hlth-warn' : '') + '" data-pgcard="' + esc(n.id) + '" data-health="' + nh.state + '"' + staleAttrs + ' title="' + esc(titleTxt) + '">' +
      '<span class="pg-phead">' + flagHtml(n.country) + '<b class="pg-pname">' + esc(n.name) + '</b>' + badge +
      '<span class="pg-pon">' + esc(ponTxt) + '</span></span>' +
      '<span class="pg-psub">' + esc(sys) + '</span>' +
      cardBar('CPU', cpuP, live) + cardBar('内存', memP, live) + cardBar('磁盘', diskP, live) + cardFlow(n, live) +
      '<span class="pg-pnetbox">' +
      '<span class="pg-pfoot pg-pio"><span title="实时网速">↓ ' + rate(m.net_rx) + ' ↑ ' + rate(m.net_tx) + '</span>' +
      '<span title="今日流量">↓ ' + bytes(n.day_rx) + ' ↑ ' + bytes(n.day_tx) + '</span></span>' +
      latencyRowHtml(n, nh) +
      '</span>' +
      (note ? '<span class="pg-pre" title="' + esc(note) + '">' + esc(note) + '</span>' : '') +
      '</button>';
  }

  function listNodesSorted() {
    const h = fleetHealth();
    return S.nodes.slice().sort(function (a, b) {
      const ha = h.byId[String(a.id)] || nodeHealth(a);
      const hb = h.byId[String(b.id)] || nodeHealth(b);
      return (STATE_RANK[hb.state] - STATE_RANK[ha.state])
        || (ha.primary && hb.primary ? reasonCmp(ha.primary, hb.primary) : (hb.primary ? 1 : ha.primary ? -1 : 0))
        || ((b.online && b.metrics ? 1 : 0) - (a.online && a.metrics ? 1 : 0))
        || (Number(a.sort) || 0) - (Number(b.sort) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0);
    });
  }

  function listFilteredNodes() {
    const all = listNodesSorted();
    if (S.listFilter !== 'issues') return all;
    const h = fleetHealth();
    return all.filter(function (n) {
      const k = h.byId[String(n.id)];
      return k && (k.state === 'bad' || k.state === 'warn');
    });
  }

  function overlayHead(view, titleHtml, sum, extra) {
    return '<div class="pg-dash-head">' +
      (view === 'detail' ? '<button type="button" class="pg-dash-back" data-list-back title="返回列表" aria-label="返回列表">' + BACK_ICON + '</button>' : '') +
      '<b class="pg-dash-title">' + titleHtml + '</b>' +
      '<span class="pg-dash-sum" data-pglist-meta>' + esc(sum || '') + '</span>' +
      (extra || '') +
      '<button type="button" class="pg-dash-x" data-list-close title="关闭（L / Esc）" aria-label="关闭">✕</button>' +
      '</div>';
  }

  function listSumText(nodes) {
    const h = fleetHealth();
    const states = nodes.map(function (n) { return h.byId[String(n.id)] || nodeHealth(n); });
    const total = nodes.length;
    const on = nodes.filter(function (n) { return n.online; }).length;
    const bad = states.filter(function (k) { return k.state === 'bad'; });
    const warn = states.filter(function (k) { return k.state === 'warn'; });
    const badCities = new Set();
    const warnCities = new Set();
    for (const k of bad) { const reg = regionOf(k.node); if (reg) badCities.add(regionKeyOf(reg)); }
    for (const k of warn) { const reg = regionOf(k.node); if (reg) warnCities.add(regionKeyOf(reg)); }
    let sum = (S.listFilter === 'issues' ? '只看异常 · ' : '共 ') + total + ' 台 · ' + on + ' 在线';
    if (bad.length || warn.length) {
      if (badCities.size) sum += ' · ' + badCities.size + ' 城异常';
      if (warnCities.size) sum += ' · ' + warnCities.size + ' 城注意';
      if (bad.length) sum += ' · ' + bad.length + ' 台异常';
      if (warn.length) sum += ' · ' + warn.length + ' 台注意';
    } else if (h.pending > 0) {
      sum += ' · 检测中';
    } else if (h.pingErrors > 0 || states.some(function (k) { return k.state === 'unknown'; })) {
      sum += ' · 线路数据不足';
    } else {
      sum += ' · 全部正常';
    }
    if (S.listFilter === 'issues') sum += ' / 共 ' + S.nodes.length + ' 台';
    sum += ' · 最后更新 ' + fmtClockSec(h.fresh.updatedAt) + '（' + fmtAgeSec((h.fresh.ageMs || 0) / 1000) + '）';
    if (h.fresh.stale) sum = '数据已过期 · ' + sum;
    return sum;
  }

  function listFilterBar() {
    const h = fleetHealth();
    return '<div class="pg-list-filter" role="group" aria-label="筛选节点">' +
      '<button type="button" class="pg-filter' + (S.listFilter === 'all' ? ' on' : '') + '" data-pg-filter="all" aria-pressed="' + (S.listFilter === 'all') + '">全部 ' + S.nodes.length + '</button>' +
      '<button type="button" class="pg-filter' + (S.listFilter === 'issues' ? ' on' : '') + '" data-pg-filter="issues" aria-pressed="' + (S.listFilter === 'issues') + '">只看异常 ' + h.attention + '</button>' +
      (S.listFilter === 'issues' ? '<button type="button" class="pg-filter pg-filter-goto" data-pg-filter="all">显示全部</button>' : '') +
      '</div>';
  }

  function listBodyHtml(nodes) {
    const bar = listFilterBar();
    if (!nodes.length) {
      const msg = S.listFilter === 'issues'
        ? '当前没有异常或注意节点。'
        : (S.error ? S.error : (S.loaded ? '监控后端里还没有节点' : '正在读取节点…'));
      return bar + '<div class="pg-dash-empty">' + esc(msg) + '</div>';
    }
    return bar + nodes.map(listCardHtml).join('');
  }

  function listLayerHtml() {
    const nodes = listFilteredNodes();
    return '<div class="pg-dash" role="dialog" aria-modal="true" aria-label="探针列表">' +
      overlayHead('list', LIST_ICON + ' 探针列表', listSumText(nodes)) +
      '<div class="pg-dash-body" data-pglist-body>' + listBodyHtml(nodes) + '</div>' +
      '<p class="pg-dash-note">点任意一张卡片看这台机器的详情 · 按需实时刷新<span class="pg-note-kb"> · L / Esc 开关本面板</span></p>' +
      '<p class="pg-dash-credit">Theme: Pelagia · for Monitor.</p>' +
      '</div>';
  }

  function listSig() {
    const h = fleetHealth();
    return (S.listFilter || 'all') + '|' + (S.updatedAt ? Math.round(S.updatedAt / 2000) : 0) + '|' + S.nodes.map(function (n) {
      const m = n.metrics || {};
      const live = !!n.online && !!n.metrics;
      const nh = h.byId[String(n.id)] || nodeHealth(n);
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
        live && m.procs != null ? m.procs : -1, seen, latSig, nh.state, nh.text, netKind(n, nh)].join(',');
    }).join('|');
  }

  function renderList(force, rebuildShell) {
    if (!listEl || !S.listOpen || S.listView !== 'list') return;
    const sig = listSig();
    if (!force && sig === S.listSig) return;
    S.listSig = sig;
    const nodes = listFilteredNodes();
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
      out.push({ k: '探针在线率', v: txt, cls: pct < 98 ? 'bad' : (pct < 99.9 ? 'warn' : 'ok'), title: '探针上报桶的覆盖率（sum(minutes) / 窗口分钟），不是网络可用率；网络质量看丢包与延迟' });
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
        out.push({ k: '延迟均值', v: Math.round(avg) + ' ms', cls: avg >= HEALTH.latency.bad ? 'bad' : (avg >= HEALTH.latency.warn ? 'warn' : 'ok'), title: '所选窗口内各线路有效延迟的均值（与星标 180/250 ms 阈值一致）' });
        out.push({ k: '延迟峰值', v: Math.round(mx) + ' ms', cls: mx >= HEALTH.peak.bad ? 'bad' : (mx >= HEALTH.peak.warn ? 'warn' : 'ok'), title: '所选窗口内单次最高延迟' });
      }
      // Loss must come from the same `loss` map the line chips use. Counting
      // latency==null rows only catches whole missing buckets and made a 24h
      // node show "丢包 0%" next to nine red 7–19% chips.
      const lm = (pg.data.loss && typeof pg.data.loss === 'object') ? pg.data.loss : {};
      const vals = Object.keys(lm).map(function (k) { return Number(lm[k]); }).filter(function (v) { return isFinite(v); });
      let lossPct = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
      if (lossPct == null) lossPct = arr.length ? lost / arr.length * 100 : null;
      if (lossPct != null) {
        const lc = lossCls(lossPct);
        const worst = vals.length ? Math.max.apply(null, vals) : null;
        out.push({ k: '丢包', v: fmtLossPct(lossPct), cls: lc === 'bad' ? 'bad' : (lc === 'warn' ? 'warn' : 'ok'), title: '与下方线路 chips 同源：所选窗口各 ping 任务 loss 的均值' + (worst != null ? '（最差线路 ' + fmtLossPct(worst) + '）' : '') });
      }
    }
    if (!out.length) return '';
    const rr = detailRange();
    return '<div class="pg-sum-wrap"><span class="pg-sum-win">探测概览 · 最近 ' + esc(rr.label) + '</span><div class="pg-summary">' + out.map(function (x) {
      return '<span class="pg-sm ' + x.cls + '"' + (x.title ? ' title="' + esc(x.title) + '"' : '') + '><em>' + esc(x.k) + '</em><b>' + esc(x.v) + '</b></span>';
    }).join('') + '</div></div>';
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
      // A freshly connected node (online, never reported) has no metrics,
      // traffic or three-carrier history yet: explain it once instead of
      // showing six empty charts and a 0 B traffic row with no context.
      if (node.online && !node.metrics && pts.length === 0) {
        body = '<div data-pgdetail-facts>' + detailFacts(node) + '</div>' +
          '<div class="inset" data-pgdetail-fresh><div class="flex"><strong>' + IC.radar + ' 等待首次上报</strong></div>' +
          '<p>这台节点刚连上，探针还没有上报过资源、流量与三网数据；首次上报后会自动出现，无需手动刷新。</p></div>';
      } else {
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
      return '<div class="pg-dash-empty">' + (hasTasks ? '这个时间窗里没有延迟记录。' : '这台节点未分配探测线路，暂无三网延迟数据。') + '</div>';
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
    closeList();
    selectNode(id, { panel: true });
    if (clusterOfNode(id)) notice('已定位到 ' + node.name);
    else notice(node.name + ' 没有城市坐标，已在左栏显示观测');
  }

  function openNodeDetail(id) {
    const node = nodeById(id);
    if (!node) return;
    if (!listEl) return;
    closeEvoPop();
    if (S.panel) closePanel({ keepSelection: true });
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
    S.pingStartedAt = now;
    const reqId = ++S.pingReq;
    const queue = S.nodes.map(function (n) { return String(n.id); });
    refreshHealthUI();
    const afterOne = function (id) {
      if (reqId !== S.pingReq) return;
      const c = clusterOfNode(id);
      if (c && !S.flat) { try { paintCluster(c); } catch (e) { /* ignore */ } }
      refreshHealthUI();
    };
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
        afterOne(id);
      }
    };
    const workers = [];
    const wn = Math.min(4, Math.max(1, queue.length));
    for (let i = 0; i < wn; i++) workers.push(worker());
    try { await Promise.all(workers); } catch (e) { /* ignore */ }
    if (reqId === S.pingReq) {
      for (const c of S.clusters.values()) { try { if (!S.flat) paintCluster(c); } catch (e) { /* ignore */ } }
      S.pingBusy = false;
      refreshHealthUI();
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
  }

  function pulseEnter() {
    if (!listEl) return;
    listEl.classList.add('pg-enter');
    clearTimeout(enterTimer);
    enterTimer = setTimeout(function () { if (listEl) listEl.classList.remove('pg-enter'); }, 260);
  }

  function openList() {
    if (!listEl) return;
    closeEvoPop();
    if (S.panel) closePanel();
    if (S.evoOpen) closeEvoPop();
    S.listOpen = true;
    S.listView = 'list';
    S.listFilter = 'all';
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
    const b = document.getElementById('explore');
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
      hi.title = '预警 · 当前异常 / 到期 / 24h 历史 · 4'; hi.setAttribute('aria-label', '预警');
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

  function wireEvents() {
    const hud = document.getElementById('hud');
    const sheet = document.getElementById('sheet');
    const canvas = PG ? PG.renderer.domElement : null;

    // hud click (capture: runs before the app's own #hud handler)
    if (hud) hud.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      if (btn.id === 'pg-status') {
        e.stopPropagation(); e.stopImmediatePropagation();
        if (S.panel === 'alerts') closePanel(); else openAlertsOrList();
        return;
      }
      if (btn.id === 'pg-news') {
        e.stopPropagation(); e.stopImmediatePropagation();
        const it = TICKER.cur;
        if (it && it.act && it.act.node != null) focusNode(it.act.node);
        else if (it && it.act && it.act.panel) { if (S.panel === it.act.panel) closePanel(); else openPanel(it.act.panel); }
        else openList();
        return;
      }
      if (btn.id === 'pg-rail-all') { e.stopPropagation(); e.stopImmediatePropagation(); openList(); return; }
      if (btn.classList.contains('pg-chip') && btn.dataset.node != null) {
        e.stopPropagation(); e.stopImmediatePropagation();
        focusNode(btn.dataset.node);
        return;
      }
      if (btn.id === 'pg-evo') { e.stopPropagation(); e.stopImmediatePropagation(); toggleEvoPop(); return; }
      if (btn.dataset.pgEvo != null) {
        e.stopPropagation(); e.stopImmediatePropagation();
        const act = btn.dataset.pgEvo;
        if (act === 'pause') setEvoPaused(!isEvoPaused());
        else if (act === 'speed') setEvoSpeed(Number(btn.dataset.v) || 1);
        else if (act === 'eco') { closeEvoPop(); const eco = document.querySelector('nav #act'); if (eco && eco.click) eco.click(); }
        else if (act === 'close') closeEvoPop();
        return;
      }
      if (btn.dataset.pgFlatNode != null) {
        e.stopPropagation(); e.stopImmediatePropagation();
        if (S.panel) closePanel({ keepSelection: true });
        openNodeDetail(btn.dataset.pgFlatNode);
        return;
      }
      if (btn.dataset.pgFlatAct != null) {
        e.stopPropagation(); e.stopImmediatePropagation();
        const act = btn.dataset.pgFlatAct;
        if (act === 'alerts') openPanel('alerts');
        else if (act === 'about') openPanel('about');
        else if (act === 'list') openList();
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
        if (S.flat) { e.stopPropagation(); e.stopImmediatePropagation(); closePanel(); return; }
        const wasPanel = S.panel;
        S.panel = '';
        if (wasPanel === 'node') clearSelection();
      }
    }, true);

    // panel content actions
    if (sheet) {
      sheet.addEventListener('click', (e) => {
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
      sheet.addEventListener('click', (e) => { if (S.panel) e.stopPropagation(); }, false);
    }

    // labels & tooltip: click to select / open a city (planet mode only)
    if (labelsEl) {
      labelsEl.addEventListener('click', (e) => {
        const row = e.target.closest('.pg-tip-row');
        if (row) { e.stopPropagation(); selectNode(row.dataset.node); return; }
        const b = e.target.closest('.pg-label');
        if (!b) return;
        e.stopPropagation();
        if (b.dataset.node != null) selectNode(b.dataset.node);
        else if (b.dataset.cluster != null) openCluster(b.dataset.cluster);
      });
      labelsEl.addEventListener('pointerover', (e) => {
        const b = e.target.closest('.pg-label');
        if (!b) return;
        if (b.dataset.cluster != null) { S.hover = b.dataset.cluster; S.hoverNode = null; return; }
        if (b.dataset.node != null) {
          const m = S.members.get(String(b.dataset.node));
          if (m) { S.hover = m.cluster; S.hoverNode = m.id; }
          else { const c = clusterOfNode(b.dataset.node); if (c) { S.hover = c.key; S.hoverNode = null; } }
        }
      });
      labelsEl.addEventListener('pointerout', (e) => {
        const to = e.relatedTarget;
        if (!to || !(to.closest && to.closest('.pg-label,.pg-tip'))) { S.hover = null; S.hoverNode = null; }
      });
    }

    // the onboarding view-fit only runs before the visitor touches anything
    window.addEventListener('pointerdown', () => { S.touched = true; }, true);
    window.addEventListener('wheel', () => { S.touched = true; }, { capture: true, passive: true });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      S.touched = true;
    }, true);

    if (PG && canvas) {
      // pointer tracking (hover)
      window.addEventListener('pointermove', (e) => {
        S.mouse = {
          x: e.clientX, y: e.clientY,
          target: e.target === canvas ? 'canvas' : 'other',
          overLabel: !!(e.target.closest && e.target.closest('.pg-label')),
          overTip: !!(e.target.closest && e.target.closest('.pg-tip')),
        };
      }, true);
      window.addEventListener('pointerleave', () => { S.mouse = null; });

      // star / city clicks on the canvas — capture phase so the app's own select() doesn't fire
      window.addEventListener('pointerdown', (e) => {
        if (e.target !== canvas || e.button !== 0) return;
        const hit = findHit(e.clientX, e.clientY, 20);
        if (hit) {
          S.press = { hit: hit, x: e.clientX, y: e.clientY, t: performance.now() };
          e.stopPropagation();
        }
      }, true);
      window.addEventListener('pointerup', (e) => {
        if (!S.press) return;
        const p = S.press; S.press = null;
        const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
        e.stopPropagation();
        if (moved >= 8 || performance.now() - p.t >= 700) return;
        if (p.hit.type === 'node') selectNode(p.hit.id);
        else openCluster(p.hit.key);
      }, true);
    }

    // keyboard: our shortcuts run in capture so the app's handlers don't double-fire
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === 'Escape') {
        if (S.evoOpen && !S.listOpen && !S.panel) { e.stopPropagation(); e.preventDefault(); closeEvoPop(); return; }
        if (S.listOpen) { e.stopPropagation(); e.preventDefault(); if (S.listView === 'detail') backToList(); else closeList(); return; }
        if (S.panel) { e.stopPropagation(); e.preventDefault(); closePanel(); }
        return;
      }
      if (typing) return;
      const k = e.key.toLowerCase();
      if (k === 'l') {
        e.stopPropagation(); e.preventDefault();
        if (S.evoOpen) closeEvoPop();
        toggleList();
        return;
      }
      if (S.listOpen) {
        // modal open: don't let our nav shortcuts or the app's planet shortcuts fire behind it
        if (e.key !== ' ' && e.key !== 'Enter') e.stopPropagation();
        return;
      }
      if (e.key === '?') { e.stopPropagation(); e.preventDefault(); togglePanel('help'); return; }
      if (k === 'r') clearSelection();
      else if (k === '1') { e.stopPropagation(); e.preventDefault(); openNodeEntry(); }
      else if (k === '4') { e.stopPropagation(); e.preventDefault(); togglePanel('alerts'); }
      else if (k === '5') { e.stopPropagation(); e.preventDefault(); togglePanel('about'); }
      else if (k === '2' || k === '3') {
        if (S.flat) { e.stopPropagation(); e.preventDefault(); }
        // normal mode: the app handles layers / ecology panels itself
      }
    }, true);

    // probe-list dashboard: card -> detail view, back, ×, filters, tabs, range chips
    if (listEl) {
      listEl.addEventListener('click', (e) => {
        if (e.target === listEl) { closeList(); return; }
        const x = e.target.closest('[data-list-close]');
        if (x) { e.stopPropagation(); closeList(); return; }
        const bk = e.target.closest('[data-list-back]');
        if (bk) { e.stopPropagation(); backToList(); return; }
        const ft = e.target.closest('[data-pg-filter]');
        if (ft) {
          e.stopPropagation();
          const f = ft.dataset.pgFilter === 'issues' ? 'issues' : 'all';
          if (f !== S.listFilter) { S.listFilter = f; S.listSig = ''; renderList(true, true); }
          return;
        }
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

    // close the evolution popover on any outside click
    window.addEventListener('pointerdown', (e) => {
      if (!S.evoOpen) return;
      const t = e.target;
      if (t && t.closest && t.closest('#pg-evo, #pg-evo-pop')) return;
      closeEvoPop();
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

  /* ---------------- evolution clock (display-only, split from probe time) ---------------- */
  function evoAttached() { return !!(PG && PG.f && !S.flat); }
  function isEvoPaused() { return !!(evoAttached() && PG.f.paused); }
  function currentEvoSpeed() { return evoAttached() && PG.f.speed ? Number(PG.f.speed) : 1; }
  function setEvoPaused(p) {
    if (!evoAttached()) return;
    try { PG.f.paused = !!p; } catch (e) { /* ignore */ }
    updateEvoLabels();
    if (S.evoOpen) renderEvoPop();
  }
  function setEvoSpeed(v) {
    if (!evoAttached()) return;
    try { PG.f.speed = Number(v) || 1; PG.f.paused = false; } catch (e) { /* ignore */ }
    updateEvoLabels();
    if (S.evoOpen) renderEvoPop();
  }
  function evoClockText() {
    const y = document.getElementById('year');
    const sea = document.getElementById('season');
    const a = y ? String(y.textContent || '').trim() : '';
    const b = sea ? String(sea.textContent || '').trim() : '';
    return [a, b].filter(Boolean).join(' · ') || '第 1 年 · 春分';
  }
  function renderEvoPop() {
    if (!evoPopEl || S.flat) return;
    const speed = currentEvoSpeed();
    const paused = isEvoPaused();
    const html = '<div class="pg-evo-head"><b>演化时钟</b><span>仅画面 · 不参与探针</span></div>' +
      '<div class="pg-evo-now">' + esc(evoClockText()) + '</div>' +
      '<div class="pg-evo-row">' +
      '<button type="button" class="pg-evo-btn pg-evo-pause" data-pg-evo="pause">' + (paused ? '继续演化' : '暂停演化') + '</button>' +
      [1, 5, 20, 60].map(function (v) {
        return '<button type="button" class="pg-evo-btn' + (speed === v && !paused ? ' on' : '') + '" data-pg-evo="speed" data-v="' + v + '">' + v + '×</button>';
      }).join('') + '</div>' +
      '<p class="pg-evo-note">演化只改变星球生态与画面；停顿时探针数据仍实时刷新，镜头自动环绕也不再被暂停带走。</p>' +
      '<button type="button" class="pg-evo-link" data-pg-evo="eco">打开生态面板 ▸</button>';
    if (evoPopEl._html !== html) { evoPopEl._html = html; evoPopEl.innerHTML = html; }
  }
  function openEvoPop() {
    if (!evoPopEl || S.flat) return;
    if (S.listOpen) closeList();
    if (S.panel) closePanel();
    S.evoOpen = true;
    renderEvoPop();
    evoPopEl.hidden = false;
    if (evoEl) evoEl.classList.add('open');
    updateEvoLabels();
  }
  function closeEvoPop(keepFlag) {
    if (evoPopEl) { evoPopEl.hidden = true; evoPopEl._html = ''; }
    if (evoEl) evoEl.classList.remove('open');
    if (!keepFlag) S.evoOpen = false;
  }
  function toggleEvoPop() {
    if (S.flat) return;
    if (S.evoOpen) closeEvoPop();
    else openEvoPop();
  }
  function updateEvoLabels() {
    if (!evoEl) return;
    if (S.flat) { evoEl.style.display = 'none'; if (evoPopEl) evoPopEl.hidden = true; return; }
    const speed = currentEvoSpeed();
    const paused = isEvoPaused();
    const tx = evoEl.querySelector('.pg-evo-tx');
    const label = paused ? '演化 暂停' : '演化 ' + speed + '×';
    if (tx && tx.textContent !== label) tx.textContent = label;
    evoEl.setAttribute('aria-expanded', S.evoOpen ? 'true' : 'false');
    evoEl.setAttribute('aria-label', '演化时钟（仅画面）：' + label + '，点击展开暂停与倍速');
    if (S.evoOpen) {
      const sig = (paused ? 'p' : 'r') + ':' + speed + ':' + evoClockText();
      if (S.evoPopSig !== sig) { S.evoPopSig = sig; renderEvoPop(); }
    } else {
      S.evoPopSig = '';
    }
  }

  /* ---------------- flat (no WebGL) board ---------------- */
  function flatSummaryText(h) {
    const bits = [];
    if (!S.loaded) return S.error ? '读取节点失败：' + S.error : '正在读取机群…';
    if (h.fresh.stale) bits.push('数据已过期 ' + Math.round((h.fresh.ageMs || 0) / 1000) + ' 秒');
    else if (h.counts.bad > 0 || h.counts.warn > 0) {
      if (h.badCities > 0) bits.push(h.badCities + ' 城异常');
      else if (h.warnCities > 0) bits.push(h.warnCities + ' 城注意');
      if (h.counts.bad > 0) bits.push(h.counts.bad + ' 台异常');
      if (h.counts.warn > 0) bits.push(h.counts.warn + ' 台注意');
    } else if (h.pending > 0) bits.push('检测中');
    else if (h.pingErrors > 0 || h.counts.unknown > 0) bits.push('网络数据不足');
    else bits.push('全部正常');
    bits.push(h.online + '/' + h.total + ' 在线');
    bits.push('最后更新 ' + (S.loaded ? fmtClockSec(h.fresh.updatedAt) : '—') + '（' + fmtAgeSec((h.fresh.ageMs || 0) / 1000) + '）');
    if (S.loaded) bits.push(h.fresh.wsOpen ? '实时推送' : '轮询');
    return bits.join(' · ');
  }
  function flatBoardHtml(h) {
    const site = (S.me && S.me.site_name) || '';
    const nodes = listNodesSorted();
    const cards = nodes.map(function (n) {
      const k = h.byId[String(n.id)] || nodeHealth(n);
      const reg = regionOf(n);
      const place = reg ? reg.label : '位置未知';
      const m = n.metrics || {};
      const kind = netKind(n, k);
      const lat = k.online && k.pingState === 'ready' && k.net.avg != null ? Math.round(k.net.avg) + ' ms' : (kind === 'pending' ? '检测中' : '—');
      const loss = k.online && k.pingState === 'ready' && k.loss.avg != null ? fmtLossPct(k.loss.avg) : '—';
      const reasonKeys = {};
      for (const r of k.reasons) reasonKeys[r.key] = true;
      const reason = k.reasons.length ? k.reasons.map(function (r) { return r.text; }).join(' · ')
        : (k.state === 'unknown' ? '线路检测中'
          : kind === 'noprobe' ? '未分配探测'
            : kind === 'fresh' ? '等待首次上报'
              : kind === 'nodata' ? '暂无线路读数' : '正常');
      const expiry = expiryInfo(n);
      // Don't repeat a reading the reason line already states; keep CPU,
      // expiry and the complementary carrier readings in the meta row.
      const meta = [];
      if (k.online && !reasonKeys.latency) meta.push('<span>延迟 <b>' + esc(lat) + '</b></span>');
      if (k.online && !reasonKeys.loss) meta.push('<span>丢包 <b>' + esc(loss) + '</b></span>');
      if (m.cpu != null && !reasonKeys.cpu) meta.push('<span>CPU <b>' + Number(m.cpu).toFixed(0) + '%</b></span>');
      if (expiry && !reasonKeys.expiry) meta.push('<span>到期 <b>' + esc(expiry.text) + '</b></span>');
      return '<button type="button" class="pg-fcard lv-' + k.state + '" data-pg-flat-node="' + esc(n.id) + '" data-health="' + k.state + '">' +
        '<span class="pg-fcard-top"><b>' + esc(n.name) + '</b><span class="pg-fstate">' + healthIcon(k.state) + ' ' + stateWord(k.state) + '</span></span>' +
        '<span class="pg-fcard-sub">' + esc(place) + ' · ' + (n.online ? '在线' : '离线') + (n.public_remark ? ' · ' + esc(n.public_remark) : '') + '</span>' +
        '<span class="pg-fcard-reason">' + esc(reason) + '</span>' +
        (meta.length ? '<span class="pg-fcard-meta">' + meta.join('') + '</span>' : '') +
        '</button>';
    }).join('');
    return '<div class="pg-flat-inner">' +
      '<div class="pg-flat-head"><div><h2>机群状态</h2>' +
      '<p>当前设备不支持 WebGL 2，星球在此收起；探针数据、在线状态与告警照常工作——点任意一台看详情。</p></div>' +
      '<div class="pg-flat-acts"><button type="button" data-pg-flat-act="alerts">预警 ' + h.attention + '</button>' +
      '<button type="button" data-pg-flat-act="list">探针列表</button>' +
      '<button type="button" data-pg-flat-act="about">关于</button></div></div>' +
      '<p class="pg-flat-note" data-pg-flat-summary>' + esc(flatSummaryText(h)) + '</p>' +
      '<div class="pg-flat-grid">' + cards + '</div></div>';
  }
  function renderFlatBoard(h) {
    if (!flatEl || !S.flat) return;
    const hh = h || fleetHealth();
    const site = (S.me && S.me.site_name) || '';
    const sig = hh.state + '|' + (hh.fresh.stale ? 1 : 0) + '|' + hh.attention + '|' + hh.pending + '|' + hh.pingErrors + '|' + Math.round((hh.fresh.ageMs || 0) / 5000) + '|' + site + '|' +
      S.nodes.map(function (n) {
        const k = hh.byId[String(n.id)] || nodeHealth(n);
        const m = n.metrics || {};
        return [n.id, n.online ? 1 : 0, k.state, k.text, k.online && k.pingState === 'ready' && k.net.avg != null ? Math.round(k.net.avg) : '', k.loss.avg == null ? '' : k.loss.avg.toFixed(1),
          n.public_remark || '', m.cpu == null ? '' : Math.round(Number(m.cpu)), n.expires_in == null ? '' : n.expires_in, n.country || '', netKind(n, k)].join(',');
      }).join('|');
    if (sig === S.flatSig) return;
    S.flatSig = sig;
    flatEl.innerHTML = flatBoardHtml(hh);
  }

  /* ---------------- UI construction ---------------- */
  function initUI(flat) {
    const hudEl0 = document.getElementById('hud');
    hudElRef = hudEl0 || document.body;
    rootEl = document.createElement('div');
    rootEl.id = 'pg-root';
    rootEl.className = 'pg-root' + (flat ? ' pg-root-flat' : '');

    statusEl = document.createElement('button');
    statusEl.type = 'button';
    statusEl.id = 'pg-status';
    statusEl.className = 'pg-status pg-status-loading';
    statusEl.innerHTML = '<span class="pg-st-dot"></span><span class="pg-st-copy"><b class="pg-st-main">正在读取探针…</b></span>';
    rootEl.appendChild(statusEl);

    barEl = document.createElement('div');
    barEl.id = 'pg-bar';
    barEl.className = 'pg-bar';
    newsEl = document.createElement('button');
    newsEl.type = 'button';
    newsEl.id = 'pg-news';
    newsEl.className = 'pg-news lv-none';
    newsEl.setAttribute('aria-live', 'polite');
    newsEl.innerHTML = '<span class="signal"></span><span class="pg-news-head">探针事件</span><span class="pg-news-text"></span>';
    railEl = document.createElement('div');
    railEl.id = 'pg-rail';
    railEl.className = 'pg-rail';
    railEl.setAttribute('role', 'group');
    railEl.setAttribute('aria-label', '全部机器');
    // 30-node fleets overflow the rail horizontally: let a plain mouse wheel
    // scroll it (Shift/trackpad horizontal already works natively).
    railEl.addEventListener('wheel', function (ev) {
      if (railEl.scrollWidth <= railEl.clientWidth + 1) return;
      if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
        railEl.scrollLeft += ev.deltaY;
        ev.preventDefault();
      }
    }, { passive: false });
    railAllEl = document.createElement('button');
    railAllEl.type = 'button';
    railAllEl.id = 'pg-rail-all';
    railAllEl.className = 'pg-rail-all';
    railAllEl.hidden = true;
    barEl.appendChild(newsEl);
    barEl.appendChild(railEl);
    barEl.appendChild(railAllEl);
    rootEl.appendChild(barEl);

    edgeEl = document.createElement('div');
    edgeEl.id = 'pg-edge';
    edgeEl.className = 'pg-edge-layer';
    rootEl.appendChild(edgeEl);

    evoEl = document.createElement('button');
    evoEl.type = 'button';
    evoEl.id = 'pg-evo';
    evoEl.className = 'pg-evo';
    evoEl.innerHTML = '<span class="pg-evo-ic">◐</span><span class="pg-evo-tx">演化 1×</span>';
    evoEl.title = '演化时钟（仅画面） · 不参与探针';
    evoPopEl = document.createElement('div');
    evoPopEl.id = 'pg-evo-pop';
    evoPopEl.className = 'pg-evo-pop';
    evoPopEl.hidden = true;
    rootEl.appendChild(evoEl);
    rootEl.appendChild(evoPopEl);

    if (flat) {
      flatEl = document.createElement('div');
      flatEl.id = 'pg-flat';
      flatEl.className = 'pg-flat';
      rootEl.appendChild(flatEl);

      const brand = document.createElement('div');
      brand.id = 'brand';
      brand.className = 'pg-brand pg-brand-flat';
      brand.innerHTML = '<span class="pg-brandmark" aria-hidden="true">✦</span><div><h1>洄星</h1><small>PELAGIA</small></div><span id="pg-site" class="pg-site" hidden></span>';
      rootEl.appendChild(brand);

      const top = document.createElement('div');
      top.id = 'top';
      top.className = 'pg-flat-top';
      top.innerHTML = '<button type="button" id="help" class="icon" title="观测手册 · ?" aria-label="观测手册">' + IC.info + '</button>';
      rootEl.appendChild(top);

      const nav = document.createElement('nav');
      nav.className = 'glass pg-flat-nav';
      nav.setAttribute('aria-label', '探针导航');
      nav.innerHTML = '<button type="button" id="explore" title="节点"><span>节点</span></button>' +
        '<button type="button" id="history" title="预警"><span>预警</span></button>' +
        '<button type="button" id="save" title="关于"><span>关于</span></button>';
      rootEl.appendChild(nav);

      const panel = document.createElement('aside');
      panel.id = 'panel';
      panel.className = 'glass pg-flat-panel';
      panel.hidden = true;
      panel.innerHTML = '<header><div><small id="sub"></small><h2 id="title"></h2></div>' +
        '<button type="button" id="close" class="pg-flat-close" title="关闭面板 · Esc" aria-label="关闭">✕</button></header>' +
        '<section id="sheet"></section>';
      rootEl.appendChild(panel);
    } else {
      const brand = document.getElementById('brand');
      if (brand && !document.getElementById('pg-site')) {
        const sp = document.createElement('span');
        sp.id = 'pg-site';
        sp.className = 'pg-site';
        sp.hidden = true;
        brand.appendChild(sp);
      }
    }

    const host = hudEl0 || document.body;
    host.appendChild(rootEl);
    if (!flat) rootEl.classList.add('pg-root-planet');
  }

  function applyReduceMotion() {
    const on = !!(reduceMq && reduceMq.matches);
    S.reduceMotion = on;
    document.body.classList.toggle('pg-reduce', on);
    if (on) {
      if (PG && PG.f) { try { PG.f.paused = true; } catch (e) { /* ignore */ } }
      if (PG && PG.view) { try { PG.view.auto = false; } catch (e) { /* ignore */ } }
      TICKER.idx = 0;
      if (TICKER.items.length) renderTickerItem();
    }
    updateEvoLabels();
  }
  function initReducedMotion() {
    reduceMq = (typeof window.matchMedia === 'function') ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    applyReduceMotion();
    if (reduceMq) {
      if (reduceMq.addEventListener) reduceMq.addEventListener('change', applyReduceMotion);
      else if (reduceMq.addListener) reduceMq.addListener(applyReduceMotion);
    }
  }

  function exposeProbeApi() {
    const probe = {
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
      nodeHealth: nodeHealth,
      health: function (now) { return fleetHealth(now); },
      openAlerts: function () { closeEvoPop(); openPanel('alerts'); },
      openRailNode: focusNode,
      setFilter: function (f) {
        S.listFilter = f === 'issues' ? 'issues' : 'all';
        S.listSig = '';
        if (S.listOpen && S.listView === 'list') renderList(true, true);
      },
      setEvo: function (o) {
        o = o || {};
        if (o.paused != null) setEvoPaused(!!o.paused);
        if (o.speed != null) setEvoSpeed(Number(o.speed) || 1);
        return { paused: isEvoPaused(), speed: currentEvoSpeed() };
      },
      evoState: function () { return { paused: isEvoPaused(), speed: currentEvoSpeed(), clock: evoClockText() }; },
      renderRail: renderRail,
      refreshHealthUI: refreshHealthUI,
      updateEvoLabels: updateEvoLabels,
    };
    try {
      Object.defineProperty(probe, 'flat', { get: function () { return !!S.flat; }, enumerable: true });
      Object.defineProperty(probe, 'reduceMotion', { get: function () { return !!S.reduceMotion; }, enumerable: true });
    } catch (e) {
      probe.flat = !!S.flat;
      probe.reduceMotion = !!S.reduceMotion;
    }
    window.__pgProbe = probe;
  }

  /* ---------------- boot ---------------- */
  function startPlanet() {
    patchPlaceNames(PG);
    T3 = PG.THREE;
    initShared();
    // Reduced motion: freeze the evolution clock and the auto orbit as soon as
    // the 3D app exists (initReducedMotion() runs before window.__pg is ready).
    if (S.reduceMotion) {
      try { PG.f.paused = true; PG.view.auto = false; } catch (e) { /* ignore */ }
    }
    // expose the split clock on the app state too: `state.paused` / `state.speed`
    // are aliases of the evolution flags (`PG.f`), so `state.paused` answers
    // "is the evolution clock paused" for hooks and external checks.
    try {
      if (PG.state && !Object.prototype.hasOwnProperty.call(PG.state, 'paused')) {
        Object.defineProperty(PG.state, 'paused', {
          get: function () { return !!(PG.f && PG.f.paused); },
          set: function (v) { try { if (PG.f) PG.f.paused = !!v; } catch (e) { /* ignore */ } },
          enumerable: false, configurable: true,
        });
      }
      if (PG.state && !Object.prototype.hasOwnProperty.call(PG.state, 'speed')) {
        Object.defineProperty(PG.state, 'speed', {
          get: function () { return PG.f ? PG.f.speed : 1; },
          set: function (v) { try { if (PG.f) PG.f.speed = Number(v) || 1; } catch (e) { /* ignore */ } },
          enumerable: false, configurable: true,
        });
      }
    } catch (e) { /* ignore */ }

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

    initUI(false);
    loadTransitions();
    decorateChrome();
    wireEvents();
    updateStatusPill();
    updateNavBadge();
    updateTicker();
    renderRail();
    placeStatusPill();
    applyTitle();
    updateEvoLabels();

    // restore cached site name early
    try {
      const cached = localStorage.getItem(SITE_KEY);
      if (cached) document.title = cached;
    } catch (e) { /* ignore */ }

    startLive();
    setTimeout(placeStatusPill, 350);
    setTimeout(placeStatusPill, 900);
    setInterval(function () {
      if (S.reduceMotion) return;
      if (TICKER.items.length > 1) {
        TICKER.idx = (TICKER.idx + 1) % TICKER.items.length;
        renderTickerItem();
      }
    }, 6000);
    setInterval(function () { if (S.loaded) refreshHealthUI(); }, 1000);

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

    // immersive / photo mode (the app toggles #hud.away): hide probe labels & list too
    try {
      const hudNode = document.getElementById('hud');
      if (hudNode && typeof MutationObserver !== 'undefined') {
        new MutationObserver(function () {
          document.body.classList.toggle('pg-away', hudNode.classList.contains('away'));
        }).observe(hudNode, { attributes: true, attributeFilter: ['class'] });
      }
    } catch (e) { /* ignore */ }

    exposeProbeApi();
  }

  function enterFlat() {
    if (S.flat) return;
    S.flat = true;
    S.flatReady = true;
    document.body.classList.add('pg-flat');
    const bootEl = document.getElementById('boot');
    if (bootEl) { bootEl.classList.add('off'); bootEl.style.display = 'none'; }
    const space = document.getElementById('space');
    if (space) space.style.display = 'none';

    // The probe list overlay lives outside #hud; the flat board opens it just
    // like the 3D view does (list, cards, detail, 2D charts all work unmodified).
    if (!listEl) {
      listEl = document.createElement('div');
      listEl.id = 'pg-list';
      listEl.className = 'pg-list-closed';
      document.body.appendChild(listEl);
      setListVisible(false);
    }

    initUI(true);
    loadTransitions();
    decorateChrome();
    wireEvents();
    updateStatusPill();
    updateNavBadge();
    updateTicker();
    renderRail();
    placeStatusPill();
    applyTitle();
    updateEvoLabels();

    try {
      const cached = localStorage.getItem(SITE_KEY);
      if (cached) document.title = cached;
    } catch (e) { /* ignore */ }

    startLive();
    setTimeout(placeStatusPill, 350);
    setTimeout(placeStatusPill, 900);
    setInterval(function () {
      if (S.reduceMotion) return;
      if (TICKER.items.length > 1) {
        TICKER.idx = (TICKER.idx + 1) % TICKER.items.length;
        renderTickerItem();
      }
    }, 6000);
    setInterval(function () { if (S.loaded) refreshHealthUI(); }, 1000);

    exposeProbeApi();
  }

  function boot() {
    initReducedMotion();
    const started = Date.now();
    (function wait() {
      PG = window.__pg;
      if (PG) { startPlanet(); return; }
      const bootEl = document.getElementById('boot');
      const failed = !!(bootEl && (bootEl.querySelector('p') || /WebGL/i.test(bootEl.textContent || '')));
      if (failed || Date.now() - started > 2400) { enterFlat(); return; }
      setTimeout(wait, 60);
    })();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
