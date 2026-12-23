(function () {
  'use strict';
  var boot = document.getElementById('boot');
  var canvas = document.getElementById('pg-boot-earth');
  if (!boot || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var N = 96, HALF = (N - 1) / 2, CX = HALF, CY = HALF, R = 30.5, ORB = 36.6;
  var MW = 180, MH = 90;
  var PL = 6;
  var PAL = [
    ['#06141f', '#081c2c', '#0b2539', '#0e3048', '#133e5a', '#1a506e'],
    ['#0a2737', '#0e3547', '#134459', '#18566c', '#1f6c80', '#2a8894'],
    ['#10312f', '#17463c', '#1f5a49', '#2a7255', '#3b8c62', '#5fac70'],
    ['#2f5063', '#4a7183', '#6d95a3', '#98bcc0', '#c6dcd5', '#f0ead2']
  ];
  var CLOUD = ['#3a5364', '#5d7784', '#86a0a8', '#aebfc0'];
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  var LX = -0.52, LY = 0.44, LZ = 0.73;
  var llen = Math.sqrt(LX * LX + LY * LY + LZ * LZ);
  LX /= llen; LY /= llen; LZ /= llen;

  var raw = null;
  try {
    var b64 = '__PG_BOOT_MASK__';
    var bin = atob(b64);
    raw = new Uint8Array(bin.length);
    for (var bi = 0; bi < bin.length; bi++) raw[bi] = bin.charCodeAt(bi);
  } catch (e) { raw = null; }

  function clsAt(col, row) {
    if (!raw) return 0;
    col = ((col % MW) + MW) % MW;
    if (row < 0) row = 0; else if (row >= MH) row = MH - 1;
    var idx = row * MW + col;
    return (raw[idx >> 2] >> (6 - 2 * (idx & 3))) & 3;
  }

  /* deterministic smooth value noise for the cloud deck */
  function hash2(x, y, seed) {
    var n = (x * 374761393 + y * 668265263 + seed * 144665) | 0;
    n = (n ^ (n >>> 13)) | 0;
    n = Math.imul(n, 1274126177) | 0;
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967295;
  }
  function fade(v) { return v * v * (3 - 2 * v); }
  function sampleNoise(x, y, seed) {
    var xi = Math.floor(x), yi = Math.floor(y);
    var xf = fade(x - xi), yf = fade(y - yi);
    var a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
    var c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return (a + (b - a) * xf) * (1 - yf) + (c + (d - c) * xf) * yf;
  }
  var CW = 120, CH = 60;
  var CLOUDS = new Float32Array(CW * CH);
  for (var cyI = 0; cyI < CH; cyI++) {
    for (var cxI = 0; cxI < CW; cxI++) {
      var u = cxI / CW, v = cyI / CH;
      var n1 = sampleNoise(u * 9, v * 5.2, 11);
      var n2 = sampleNoise(u * 21, v * 11, 23);
      var n3 = sampleNoise(u * 5.5, v * 3.2, 37);
      var val = n1 * 0.52 + n2 * 0.22 + n3 * 0.26;
      var band = 0.92 - 0.34 * Math.abs(v - 0.5) * 2;
      CLOUDS[cyI * CW + cxI] = val * band;
    }
  }
  function cloudAt(col, row) {
    col = ((col % CW) + CW) % CW;
    if (row < 0) row = 0; else if (row >= CH) row = CH - 1;
    return CLOUDS[row * CW + col];
  }

  /* per-pixel sphere geometry (static) */
  var TOTAL = N * N;
  var PX = new Float32Array(TOTAL), PY = new Float32Array(TOTAL), PZ = new Float32Array(TOTAL);
  var PV = new Uint8Array(TOTAL), PR = new Float32Array(TOTAL);
  for (var y = 0; y < N; y++) {
    for (var x = 0; x < N; x++) {
      var i = y * N + x;
      var nx = (x - CX) / R, ny = (CY - y) / R;
      var r2 = nx * nx + ny * ny;
      PR[i] = Math.sqrt(r2);
      if (r2 <= 1) {
        PV[i] = 1;
        PX[i] = nx; PY[i] = ny; PZ[i] = Math.sqrt(1 - r2);
      }
    }
  }

  /* stars + dotted orbit ring, deterministic so every load looks the same */
  var stars = [];
  for (var si = 0; si < 160 && stars.length < 30; si++) {
    var sx = Math.floor(hash2(si + 1, 7, 5) * N);
    var sy = Math.floor(hash2(si + 11, 3, 9) * N);
    if (Math.hypot(sx - CX, sy - CY) < ORB + 3) continue;
    stars.push({ x: sx, y: sy, ph: hash2(si + 21, 17, 3) * 6.28, sp: 0.7 + hash2(si + 31, 29, 7) * 1.4, gold: si % 5 === 0 });
  }
  var ring = [];
  for (var ry = 0; ry < N; ry++) {
    for (var rx = 0; rx < N; rx++) {
      var rr = Math.hypot(rx - CX, ry - CY);
      if (Math.abs(rr - ORB) < 0.5) {
        var rseg = Math.floor((Math.atan2(ry - CY, rx - CX) / (Math.PI * 2) + 0.5) * 96) % 96;
        if (rseg % 4 === 0) ring.push([rx, ry, rseg % 16 === 0]);
      }
    }
  }

  var cellsEl = document.getElementById('pg-boot-cells');
  var cells = [];
  if (cellsEl) {
    cellsEl.innerHTML = '';
    for (var ci = 0; ci < 18; ci++) {
      var sp = document.createElement('span');
      cellsEl.appendChild(sp);
      cells.push(sp);
    }
  }
  var pctEl = document.getElementById('pg-boot-pct');
  var labelEl = document.getElementById('pg-boot-label');

  function fit() {
    var avail = Math.min(window.innerWidth * 0.8, window.innerHeight * 0.58, 500);
    var scale = Math.round(avail / N);
    if (scale < 2) scale = 2; else if (scale > 6) scale = 6;
    var px = N * scale;
    canvas.style.width = px + 'px';
    canvas.style.height = px + 'px';
  }
  fit();
  window.addEventListener('resize', fit);

  var reduce = false;
  try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { reduce = false; }

  var started = performance.now();
  var lastDraw = 0;
  var shownPct = -1;
  var finished = false;
  var dead = false;
  var finTimer = 0;

  function drawGlobe(t) {
    ctx.clearRect(0, 0, N, N);
    var k, i, x, y;
    for (k = 0; k < stars.length; k++) {
      var st = stars[k];
      var tw = reduce ? 0.65 : 0.32 + 0.68 * Math.pow(0.5 + 0.5 * Math.sin(t * st.sp + st.ph), 2);
      ctx.globalAlpha = tw;
      ctx.fillStyle = st.gold ? '#f3d99d' : '#a9bed4';
      ctx.fillRect(st.x, st.y, 1, 1);
    }
    ctx.globalAlpha = 1;
    for (k = 0; k < ring.length; k++) {
      ctx.fillStyle = ring[k][2] ? '#3a6278' : '#1e384d';
      ctx.fillRect(ring[k][0], ring[k][1], 1, 1);
    }
    var sat = 0.6 + t * 0.55;
    var satX = Math.round(CX + Math.cos(sat) * ORB);
    var satY = Math.round(CY + Math.sin(sat) * ORB);
    ctx.fillStyle = '#8cead2';
    ctx.fillRect(satX, satY, 1, 1);
    ctx.fillStyle = '#3f7f84';
    ctx.fillRect(Math.round(CX + Math.cos(sat - 0.06) * ORB), Math.round(CY + Math.sin(sat - 0.06) * ORB), 1, 1);
    ctx.fillRect(Math.round(CX + Math.cos(sat - 0.1) * ORB), Math.round(CY + Math.sin(sat - 0.1) * ORB), 1, 1);

    var ang = reduce ? 0.6 : t * 0.38;
    var ca = Math.cos(ang), sa = Math.sin(ang);
    var cang = ang * 0.94 + 0.35;
    var cca = Math.cos(cang), csa = Math.sin(cang);
    var TWO_PI = Math.PI * 2;

    for (y = 0; y < N; y++) {
      for (x = 0; x < N; x++) {
        i = y * N + x;
        var r = PR[i];
        if (!PV[i]) {
          if (r <= 1.13) {
            var hx = (x - CX) / R, hy = (CY - y) / R;
            var hl = (hx * LX + hy * LY) / (r || 1);
            var intens = hl > 0 ? hl * (1.13 - r) / 0.13 : (1.13 - r) / 0.13 * 0.16;
            var bayer = BAYER[(y & 3) * 4 + (x & 3)] / 16;
            if (intens > bayer * 0.95) {
              ctx.fillStyle = hl > 0.62 ? '#2a5b73' : (hl > 0.22 ? '#183b52' : '#0d2639');
              ctx.fillRect(x, y, 1, 1);
            }
          }
          continue;
        }
        var nx = PX[i], ny = PY[i], nz = PZ[i];
        var wx = nx * ca - nz * sa;
        var wz = nx * sa + nz * ca;
        var lat = Math.asin(ny < -1 ? -1 : (ny > 1 ? 1 : ny));
        var lon = Math.atan2(wx, wz);
        var col = Math.floor((lon / TWO_PI + 0.5) * MW);
        var row = Math.floor((0.5 - lat / Math.PI) * MH);
        var kind = clsAt(col, row);
        var lum = 0.17 + 0.86 * Math.max(0, nx * LX + ny * LY + nz * LZ);
        lum *= 0.84 + 0.16 * nz;
        var b = BAYER[(y & 3) * 4 + (x & 3)] / 16;
        var cwx = nx * cca - nz * csa;
        var cwz = nx * csa + nz * cca;
        var clon = Math.atan2(cwx, cwz);
        var ccol = Math.floor((clon / TWO_PI + 0.5) * CW);
        var crow = Math.floor((0.5 - lat / Math.PI) * CH);
        var cl = cloudAt(ccol, crow);
        if (cl > 0.6 + (b - 0.5) * 0.12 && lum > 0.22) {
          var cidx = Math.floor(lum * 0.8 * CLOUD.length + (b - 0.5) * 0.7);
          if (cidx < 0) cidx = 0; else if (cidx >= CLOUD.length) cidx = CLOUD.length - 1;
          ctx.fillStyle = CLOUD[cidx];
        } else {
          var pal = PAL[kind];
          var idx = Math.floor(lum * PL + (b - 0.5) * 0.78);
          if (idx < 0) idx = 0; else if (idx >= PL) idx = PL - 1;
          ctx.fillStyle = pal[idx];
        }
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  function labelFor(p) {
    if (p >= 97) return '即将进入轨道';
    if (p >= 84) return '点亮城市星标';
    if (p >= 56) return '铺设海洋与大陆';
    if (p >= 26) return '绘制洋流与云层';
    return '正在唤醒星球';
  }

  function updateProgress(p) {
    var v = Math.round(p);
    if (v > 99 && !finished) v = 99;
    if (v === shownPct) return;
    shownPct = v;
    if (pctEl) pctEl.textContent = v + '%';
    if (labelEl) labelEl.textContent = labelFor(v);
    var on = Math.floor(p / 100 * cells.length);
    if (finished) on = cells.length;
    for (var i = 0; i < cells.length; i++) cells[i].className = i < on ? 'on' : '';
  }

  function finish() {
    if (finished) return;
    finished = true;
    updateProgress(100);
    clearTimeout(finTimer);
    finTimer = setTimeout(function () { dead = true; observer.disconnect(); }, 460);
  }

  function check() {
    if (boot.classList.contains('off')) finish();
    if (!document.getElementById('pg-boot-earth')) { dead = true; observer.disconnect(); }
  }
  var observer = new MutationObserver(check);
  observer.observe(boot, { attributes: true, attributeFilter: ['class'], childList: true });
  check();

  function frame(now) {
    if (dead) return;
    requestAnimationFrame(frame);
    if (now - lastDraw < 30) return;
    lastDraw = now;
    var t = (now - started) / 1000;
    drawGlobe(reduce ? 0.6 : t);
    if (!finished) {
      var p = 92 * (1 - Math.exp(-(now - started) / 900));
      if (window.__pg) p = Math.max(p, 95);
      if (document.readyState === 'complete') p = Math.max(p, 98);
      updateProgress(p);
    }
  }
  drawGlobe(0.6);
  updateProgress(2);
  requestAnimationFrame(frame);
})();
