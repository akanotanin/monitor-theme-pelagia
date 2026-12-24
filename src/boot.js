(function () {
  'use strict';
  var boot = document.getElementById('boot');
  var mainCanvas = document.getElementById('pg-boot-earth');
  var stage = mainCanvas ? mainCanvas.parentNode : null;
  if (!boot || !mainCanvas || !stage || !mainCanvas.getContext) return;

  var MW = 180, MH = 90, TW = 512, TH = 256;
  var TILT = 0.41, R = 0.70, SPIN0 = 0.62, SPIN_SPEED = 0.085;

  var reduce = false;
  try { reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { reduce = false; }
  var spinSpeed = reduce ? 0 : SPIN_SPEED;

  var mask = new Uint8Array(MW * MH);
  try {
    var b64 = '__PG_BOOT_MASK__';
    var bin = atob(b64);
    for (var mi = 0; mi < MW * MH; mi++) mask[mi] = (bin.charCodeAt(mi >> 2) >> (6 - 2 * (mi & 3))) & 3;
  } catch (e) {}

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function sstep(e0, e1, x) { var t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
  function mixn(a, b, t) { return a + (b - a) * t; }

  function hash2(x, y, seed) {
    var n = (x * 374761393 + y * 668265263 + seed * 144665) | 0;
    n = (n ^ (n >>> 13)) | 0;
    n = Math.imul(n, 1274126177) | 0;
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967295;
  }
  function vnoise(x, y, seed) {
    var xi = Math.floor(x), yi = Math.floor(y);
    var xf = x - xi, yf = y - yi;
    xf = xf * xf * (3 - 2 * xf);
    yf = yf * yf * (3 - 2 * yf);
    var a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
    var c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return mixn(mixn(a, b, xf), mixn(c, d, xf), yf);
  }


  // ---- equirectangular day-color map (1024 x 512) from the 2-bit land mask ----

  var landF = new Float32Array(TW * TH);
  var iceF = new Float32Array(TW * TH);
  var coastF = new Float32Array(TW * TH);

  (function buildFields() {
    var y, x;
    for (y = 0; y < TH; y++) {
      var fy = (y + 0.5) / TH * MH - 0.5;
      var y0 = Math.floor(fy), ty = fy - y0;
      var y0c = Math.max(0, Math.min(MH - 1, y0));
      var y1c = Math.max(0, Math.min(MH - 1, y0 + 1));
      for (x = 0; x < TW; x++) {
        var fx = (x + 0.5) / TW * MW - 0.5;
        var x0 = Math.floor(fx), tx = fx - x0;
        var x0c = ((x0 % MW) + MW) % MW;
        var x1c = (x0c + 1) % MW;
        var w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        var l = 0, ic = 0, co = 0, v;
        v = mask[y0c * MW + x0c];
        if (v === 2 || v === 3) l += w00;
        if (v === 3) ic += w00;
        if (v === 1) co += w00;
        v = mask[y0c * MW + x1c];
        if (v === 2 || v === 3) l += w10;
        if (v === 3) ic += w10;
        if (v === 1) co += w10;
        v = mask[y1c * MW + x0c];
        if (v === 2 || v === 3) l += w01;
        if (v === 3) ic += w01;
        if (v === 1) co += w01;
        v = mask[y1c * MW + x1c];
        if (v === 2 || v === 3) l += w11;
        if (v === 3) ic += w11;
        if (v === 1) co += w11;
        var i = y * TW + x;
        landF[i] = l; iceF[i] = ic; coastF[i] = co;
      }
    }
  })();

  var blurTmp = new Float32Array(TW * TH);
  function blurField(a, passes) {
    var x, y, pass, row, xl, xr, ru, rd, rc;
    for (pass = 0; pass < passes; pass++) {
      for (y = 0; y < TH; y++) {
        row = y * TW;
        for (x = 0; x < TW; x++) {
          xl = x === 0 ? TW - 1 : x - 1;
          xr = x === TW - 1 ? 0 : x + 1;
          blurTmp[row + x] = a[row + xl] * 0.25 + a[row + x] * 0.5 + a[row + xr] * 0.25;
        }
      }
      for (y = 0; y < TH; y++) {
        ru = (y > 0 ? y - 1 : 0) * TW;
        rd = (y < TH - 1 ? y + 1 : TH - 1) * TW;
        rc = y * TW;
        for (x = 0; x < TW; x++) {
          a[rc + x] = blurTmp[ru + x] * 0.25 + blurTmp[rc + x] * 0.5 + blurTmp[rd + x] * 0.25;
        }
      }
    }
  }
  blurField(landF, 2);
  blurField(iceF, 1);
  blurField(coastF, 1);

  var NW = 256, NH = 128;
  var nA0 = new Float32Array(NW * NH);
  var nB0 = new Float32Array(NW * NH);
  (function buildNoise() {
    for (var ny = 0; ny < NH; ny++) {
      var nlat = 90 - (ny + 0.5) / NH * 180;
      for (var nx = 0; nx < NW; nx++) {
        var nu = (nx + 0.5) / NW;
        var nang = nu * 6.28318530718;
        var ncx = Math.cos(nang), nsx = Math.sin(nang);
        var ni = ny * NW + nx;
        nA0[ni] = vnoise(ncx * 2.1 + 13.7, nsx * 2.1 + nlat * 0.055 + 4.2, 7);
        nB0[ni] = vnoise(ncx * 5.3 + 2.9, nsx * 5.3 + nlat * 0.11 + 8.6, 23);
      }
    }
  })();
  function sampleNoise(arr, x, y) {
    var fx = x / TW * NW, fy = y / TH * NH;
    var x0 = Math.floor(fx), y0 = Math.floor(fy);
    var tx = fx - x0, ty = fy - y0;
    var xa = x0 % NW, xb = (xa + 1) % NW;
    var ya = y0 < 0 ? 0 : y0 > NH - 1 ? NH - 1 : y0;
    var yb = ya + 1 > NH - 1 ? NH - 1 : ya + 1;
    var v00 = arr[ya * NW + xa], v10 = arr[ya * NW + xb];
    var v01 = arr[yb * NW + xa], v11 = arr[yb * NW + xb];
    return (v00 + (v10 - v00) * tx) * (1 - ty) + (v01 + (v11 - v01) * tx) * ty;
  }

  var tex = new Uint8Array(TW * TH * 4);
  (function colorize() {
    var nArow = new Float32Array(TW), nBrow = new Float32Array(TW);
    for (var y = 0; y < TH; y++) {
      var lat = 90 - (y + 0.5) / TH * 180;
      var al = Math.abs(lat) / 90;
      var dzBand = Math.exp(-Math.pow((lat - 23) / 11, 2)) + Math.exp(-Math.pow((lat + 24) / 10, 2));
      dzBand = clamp01(dzBand);
      if ((y & 1) === 0) {
        for (var nx = 0; nx < TW; nx++) {
          nArow[nx] = sampleNoise(nA0, nx, y);
          nBrow[nx] = sampleNoise(nB0, nx, y);
        }
      }
      for (var x = 0; x < TW; x++) {
        var i = y * TW + x;
        var nA = nArow[x];
        var nB = nBrow[x];

        var L = clamp01(landF[i]), C = clamp01(coastF[i]), I = clamp01(iceF[i]);
        var lf = sstep(0.32, 0.62, L);

        var trop = 1 - sstep(0.22, 0.78, al);
        var tv = 0.16 + 0.5 * trop + 0.22 * (nA - 0.5) + 0.1 * (nB - 0.5);
        var ro = mixn(14, 30, tv);
        var go = mixn(52, 102, tv);
        var bo = mixn(104, 158, tv);
        var sh = sstep(0.14, 0.78, C);
        ro = mixn(ro, 44, sh * 0.58); go = mixn(go, 160, sh * 0.58); bo = mixn(bo, 156, sh * 0.58);
        var sh2 = sstep(0.62, 0.96, C);
        ro = mixn(ro, 104, sh2 * 0.46); go = mixn(go, 210, sh2 * 0.46); bo = mixn(bo, 194, sh2 * 0.46);

        var lr = mixn(46, 98, nB * 0.6 + nA * 0.4);
        var lg = mixn(106, 148, nB * 0.6 + nA * 0.4);
        var lb = mixn(70, 84, nB * 0.6 + nA * 0.4);
        var lush = (1 - sstep(0.0, 0.3, al)) * (0.5 + 0.5 * nA);
        lr = mixn(lr, 56, lush * 0.7); lg = mixn(lg, 136, lush * 0.7); lb = mixn(lb, 78, lush * 0.7);
        var dsh = clamp01(dzBand * (0.35 + 0.75 * nB)) * 0.9;
        lr = mixn(lr, 198, dsh); lg = mixn(lg, 160, dsh); lb = mixn(lb, 108, dsh);
        var fsh = sstep(0.62, 0.82, nB) * (1 - dzBand) * (1 - sstep(0.52, 0.7, al)) * 0.55;
        lr = mixn(lr, 186, fsh); lg = mixn(lg, 110, fsh); lb = mixn(lb, 80, fsh);
        var tun = sstep(0.56, 0.72, al);
        lr = mixn(lr, 126, tun * 0.78); lg = mixn(lg, 138, tun * 0.78); lb = mixn(lb, 114, tun * 0.78);
        var shd = 0.86 + 0.28 * nA;
        lr *= shd; lg *= shd; lb *= shd;

        var r = mixn(ro, lr, lf);
        var g = mixn(go, lg, lf);
        var b = mixn(bo, lb, lf);

        var iceMix = sstep(0.16, 0.62, I);
        var snowShade = 0.9 + 0.1 * nA;
        r = mixn(r, 238 * snowShade, iceMix);
        g = mixn(g, 244 * snowShade, iceMix);
        b = mixn(b, 244 * snowShade, iceMix);

        var j = i * 4;
        tex[j] = r < 0 ? 0 : r > 255 ? 255 : r;
        tex[j + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        tex[j + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
        tex[j + 3] = lf * (1 - iceMix) * 255;
      }
    }
  })();

  // ---- WebGL backdrop: starfield, orbit rings, lit globe with clouds & rim ----

  var VS_SRC = [
    'attribute vec2 aPos;',
    'varying vec2 vP;',
    'void main(){ vP = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');

  var FS_SRC = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'varying vec2 vP;',
    'uniform float uTime;',
    'uniform float uRes;',
    'uniform sampler2D uTex;',
    'const float PI = 3.14159265359;',
    'const float R = 0.70;',
    'float hash21(vec2 p){',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    'float vnoise(vec2 p){',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = hash21(i);',
    '  float b = hash21(i + vec2(1.0, 0.0));',
    '  float c = hash21(i + vec2(0.0, 1.0));',
    '  float d = hash21(i + vec2(1.0, 1.0));',
    '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
    '}',
    'float fbm(vec2 p){',
    '  float s = 0.0;',
    '  float a = 0.5;',
    '  for(int i = 0; i < 3; i++){',
    '    s += a * vnoise(p);',
    '    p = p * 2.07 + vec2(13.1, 7.7);',
    '    a *= 0.5;',
    '  }',
    '  return s * 1.15;',
    '}',
    'mat3 rotY(float a){',
    '  float c = cos(a);',
    '  float s = sin(a);',
    '  return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);',
    '}',
    'mat3 rotZ(float a){',
    '  float c = cos(a);',
    '  float s = sin(a);',
    '  return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0);',
    '}',
    'void main(){',
    '  vec2 p = vP;',
    '  float r = length(p);',
    '  float px = 2.0 / uRes;',
    '  vec3 col = vec3(0.0);',
    '  float alpha = 0.0;',
    '  vec2 sgrid = p * 54.0;',
    '  vec2 scell = floor(sgrid);',
    '  vec2 sf = fract(sgrid) - 0.5;',
    '  float sseed = hash21(scell + 17.0);',
    '  if(sseed > 0.935){',
    '    vec2 off = (vec2(hash21(scell + 3.1), hash21(scell + 9.7)) - 0.5) * 0.56;',
    '    float d = length(sf - off);',
    '    float tw = 0.55 + 0.45 * sin(uTime * (0.6 + sseed * 2.4) + sseed * 41.0);',
    '    float st = smoothstep(0.13, 0.01, d) * tw;',
    '    vec3 stc = mix(vec3(0.72, 0.84, 0.97), vec3(0.99, 0.87, 0.62), step(0.88, hash21(scell + 27.0)));',
    '    col += stc * st * 0.95;',
    '  }',
    '  float ea = 0.90;',
    '  float eb = 0.46;',
    '  float eth = 0.52 - uTime * 0.007;',
    '  float ec = cos(eth);',
    '  float es = sin(eth);',
    '  vec2 q = vec2(ec * p.x + es * p.y, -es * p.x + ec * p.y);',
    '  float e = length(q / vec2(ea, eb));',
    '  float g = length(vec2(q.x / (ea * ea), q.y / (eb * eb))) / max(e, 0.0001);',
    '  float dist = abs(e - 1.0) / max(g, 0.0001);',
    '  float ang = atan(q.y / eb, q.x / ea);',
    '  float beads = 0.42 + 0.58 * smoothstep(0.0, 0.55, sin(ang * 108.0));',
    '  float ln = smoothstep(1.7 * px, 0.0, dist) * beads * 0.5 * step(R + 0.012, r);',
    '  col += vec3(0.95, 0.82, 0.58) * ln * 0.7;',
    '  vec3 sun = normalize(vec3(0.55, 0.42, 0.68));',
    '  if(r < R + 0.18){',
    '    float gr = clamp((r - R) / 0.18, 0.0, 1.0);',
    '    float gl = pow(1.0 - gr, 3.4) * step(R - 0.002, r);',
    '    vec2 dp = p / max(r, 0.0001);',
    '    float side = 0.34 + 0.66 * smoothstep(-0.55, 0.8, dot(dp, normalize(sun.xy)));',
    '    col += vec3(0.24, 0.60, 0.96) * gl * side * 0.5;',
    '    alpha = max(alpha, gl * side * 0.26);',
    '  }',
    '  if(r < R + px){',
    '    vec2 sp = p / R;',
    '    float zz = 1.0 - dot(sp, sp);',
    '    vec3 n = vec3(sp.x, sp.y, sqrt(max(zz, 0.0)));',
    '    float spin = 0.62 + uTime * 0.085;',
    '    mat3 m = rotY(spin) * rotZ(0.41);',
    '    vec3 d = m * n;',
    '    float lat = asin(clamp(d.y, -1.0, 1.0));',
    '    float lon = atan(d.x, d.z);',
    '    vec2 uv = vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI);',
    '    vec4 tx = texture2D(uTex, uv);',
    '    vec3 surf = tx.rgb;',
    '    float land = tx.a;',
    '    float clon = lon + uTime * 0.022;',
    '    vec2 cp = vec2(cos(clon), sin(clon));',
    '    vec2 cq = cp * 3.0 + vec2(lat * 2.0, 3.1);',
    '    float cy = fbm(cq) * 0.72 + fbm(cp * 8.2 + vec2(lat * 5.2, 8.2)) * 0.28;',
    '    float cover = smoothstep(0.56, 0.75, cy) * mix(1.0, 0.4, smoothstep(1.05, 1.5, abs(lat)));',
    '    float ndl = dot(n, sun);',
    '    float day = smoothstep(-0.24, 0.34, ndl);',
    '    float lam = max(ndl, 0.0);',
    '    vec3 lit = surf * (0.22 + 0.86 * lam);',
    '    vec3 night = surf * 0.075 + vec3(0.010, 0.026, 0.055);',
    '    vec3 base = mix(night, lit, day);',
    '    float cn = vnoise(cq * 9.0 + vec2(4.0, 7.0));',
    '    float lights = smoothstep(0.70, 0.85, cn) * land * (1.0 - day);',
    '    base += vec3(1.0, 0.76, 0.42) * lights * 0.45;',
    '    vec3 cloudC = vec3(0.92, 0.95, 1.0) * (0.32 + 0.68 * lam);',
    '    base = mix(base, cloudC, cover * (0.10 + 0.64 * day));',
    '    vec3 h = normalize(sun + vec3(0.0, 0.0, 1.0));',
    '    float spec = pow(max(dot(n, h), 0.0), 64.0);',
    '    base += vec3(0.72, 0.92, 1.0) * spec * (1.0 - land) * (1.0 - cover * 0.85) * 0.42 * day;',
    '    float fres = pow(1.0 - n.z, 2.8);',
    '    base += vec3(0.38, 0.76, 1.0) * fres * (0.20 + 0.80 * day) * 0.62;',
    '    float aS = clamp((R - r) / px + 0.5, 0.0, 1.0);',
    '    col = col * (1.0 - aS) + base * aS;',
    '    alpha = max(alpha, aS);',
    '  }',
    '  gl_FragColor = vec4(col, alpha);',
    '}'
  ].join('\n');

  function initGL(cv) {
    var gl = null;
    try {
      gl = cv.getContext('webgl', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true })
        || cv.getContext('experimental-webgl', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true });
    } catch (e) { gl = null; }
    if (!gl) return null;
    try {
      function sh(type, src) {
        var s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return null;
        return s;
      }
      var vs = sh(gl.VERTEX_SHADER, VS_SRC);
      var fs = sh(gl.FRAGMENT_SHADER, FS_SRC);
      if (!vs || !fs) return null;
      var prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
      gl.useProgram(prog);

      var buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      var texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, TW, TH, 0, gl.RGBA, gl.UNSIGNED_BYTE, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);

      var uTime = gl.getUniformLocation(prog, 'uTime');
      var uRes = gl.getUniformLocation(prog, 'uRes');
      var uTex = gl.getUniformLocation(prog, 'uTex');
      gl.uniform1i(uTex, 0);

      return {
        draw: function (t, w, h) {
          gl.viewport(0, 0, w, h);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.uniform1f(uTime, t);
          gl.uniform1f(uRes, w);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      };
    } catch (e2) {
      return null;
    }
  }

  // ---- Canvas2D fallback: one pre-shaded sphere bitmap (no WebGL required) ----

  function initFallback2d(cv) {
    var fresh = document.createElement('canvas');
    fresh.id = cv.id;
    fresh.setAttribute('aria-hidden', 'true');
    if (cv.parentNode) cv.parentNode.replaceChild(fresh, cv);
    cv = fresh;
    var c2 = null;
    try { c2 = cv.getContext('2d'); } catch (e) { c2 = null; }
    if (!c2) return null;

    var S = 220;
    var off = document.createElement('canvas');
    off.width = S; off.height = S;
    var octx = off.getContext('2d');
    var img = octx.createImageData(S, S);
    var data = img.data;
    var sl = Math.sqrt(0.55 * 0.55 + 0.42 * 0.42 + 0.68 * 0.68);
    var sunx = 0.55 / sl, suny = 0.42 / sl, sunz = 0.68 / sl;
    var ca = Math.cos(SPIN0), sa = Math.sin(SPIN0);
    var ct = Math.cos(TILT), st = Math.sin(TILT);
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var px = (x + 0.5) / S * 2 - 1;
        var py = 1 - (y + 0.5) / S * 2;
        var rr = Math.sqrt(px * px + py * py);
        var j = (y * S + x) * 4;
        if (rr > R + 0.012) {
          if (rr < R + 0.17) {
            var g0 = Math.pow(Math.max(0, 1 - (rr - R) / 0.17), 3.2);
            data[j] = 34; data[j + 1] = 110; data[j + 2] = 214;
            data[j + 3] = 255 * Math.min(1, g0 * 0.85);
          }
          continue;
        }
        var nx = px / R, ny = py / R;
        var nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        var x1 = ct * nx - st * ny, y1 = st * nx + ct * ny, z1 = nz;
        var dx = ca * x1 + sa * z1, dy = y1, dz = -sa * x1 + ca * z1;
        var lat = Math.asin(Math.max(-1, Math.min(1, dy)));
        var lon = Math.atan2(dx, dz);
        var u = lon / 6.28318530718 + 0.5, v = 0.5 - lat / 3.14159265359;
        var txf = u * TW - 0.5, tyf = v * TH - 0.5;
        var tx0 = Math.floor(txf), ty0 = Math.floor(tyf);
        var txf2 = txf - tx0, tyf2 = tyf - ty0;
        var xa = ((tx0 % TW) + TW) % TW, xb = (xa + 1) % TW;
        var ya = Math.max(0, Math.min(TH - 1, ty0)), yb = Math.max(0, Math.min(TH - 1, ty0 + 1));
        var i00 = (ya * TW + xa) * 4, i10 = (ya * TW + xb) * 4, i01 = (yb * TW + xa) * 4, i11 = (yb * TW + xb) * 4;
        var w00 = (1 - txf2) * (1 - tyf2), w10 = txf2 * (1 - tyf2), w01 = (1 - txf2) * tyf2, w11 = txf2 * tyf2;
        var sr = tex[i00] * w00 + tex[i10] * w10 + tex[i01] * w01 + tex[i11] * w11;
        var sg = tex[i00 + 1] * w00 + tex[i10 + 1] * w10 + tex[i01 + 1] * w01 + tex[i11 + 1] * w11;
        var sb = tex[i00 + 2] * w00 + tex[i10 + 2] * w10 + tex[i01 + 2] * w01 + tex[i11 + 2] * w11;
        var land = (tex[i00 + 3] * w00 + tex[i10 + 3] * w10 + tex[i01 + 3] * w01 + tex[i11 + 3] * w11) / 255;
        var ndl = nx * sunx + ny * suny + nz * sunz;
        var dayf = sstep(-0.24, 0.34, ndl);
        var lam = Math.max(ndl, 0);
        var litf = 0.22 + 0.86 * lam;
        var rcol = mixn(sr * 0.075 + 3, sr * litf, dayf);
        var gcol = mixn(sg * 0.075 + 7, sg * litf, dayf);
        var bcol = mixn(sb * 0.075 + 14, sb * litf, dayf);
        var fres = Math.pow(1 - nz, 2.8) * (0.20 + 0.80 * dayf) * 0.62;
        rcol += 97 * fres; gcol += 194 * fres; bcol += 255 * fres;
        var spec = Math.pow(Math.max(nx * 0.55 + ny * 0.42 + nz * 0.68, 0), 64) * (1 - land) * 0.42 * dayf;
        rcol += 184 * spec; gcol += 235 * spec; bcol += 255 * spec;
        var aa = clamp01((R - rr) / 0.011 + 0.5);
        data[j] = rcol < 0 ? 0 : rcol > 255 ? 255 : rcol;
        data[j + 1] = gcol < 0 ? 0 : gcol > 255 ? 255 : gcol;
        data[j + 2] = bcol < 0 ? 0 : bcol > 255 ? 255 : bcol;
        data[j + 3] = 255 * aa;
      }
    }
    octx.putImageData(img, 0, 0);

    var stars = [];
    for (var si = 0; si < 26; si++) {
      var sx = hash2(si + 1, 7, 5), sy = hash2(si + 11, 3, 9);
      if (Math.hypot(sx - 0.5, sy - 0.5) < 0.44) continue;
      stars.push([sx, sy, 0.4 + hash2(si + 21, 17, 3) * 0.6, si % 5 === 0]);
    }
    return {
      draw: function (t, w, h) {
        c2.setTransform(1, 0, 0, 1, 0, 0);
        c2.clearRect(0, 0, w, h);
        var u = w / 100;
        var half = w / 2;
        var i;
        for (i = 0; i < stars.length; i++) {
          var st = stars[i];
          var tw = reduce ? 0.7 : 0.4 + 0.6 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.3 + i * 1.9), 2);
          c2.globalAlpha = tw * st[2];
          c2.fillStyle = st[3] ? '#e6c98f' : '#a9bed4';
          c2.beginPath(); c2.arc(st[0] * w, st[1] * h, u * 0.14, 0, 6.2832); c2.fill();
        }
        c2.globalAlpha = 1;
        var ringDefs = [[0.985, 0.30, -0.36 + t * (reduce ? 0 : 0.010), 0.42], [0.90, 0.46, 0.52 - t * (reduce ? 0 : 0.007), 0.26]];
        for (i = 0; i < ringDefs.length; i++) {
          var rd = ringDefs[i];
          c2.save();
          c2.translate(half, half);
          c2.rotate(rd[2]);
          c2.strokeStyle = 'rgba(243, 209, 155,' + rd[3] + ')';
          c2.lineWidth = Math.max(1, w * 0.0016);
          c2.setLineDash([w * 0.012, w * 0.008]);
          c2.beginPath();
          c2.ellipse(0, 0, rd[0] * half, rd[1] * half, 0, 0, 6.2832);
          c2.stroke();
          c2.restore();
        }
        c2.setLineDash([]);
        c2.drawImage(off, 0, 0, w, h);
      }
    };
  }

  // ---- overlay canvas: gilded city stars & orbiting satellite ----

  var fxCanvas = document.getElementById('pg-boot-fx');
  var fctx = null;
  if (fxCanvas && fxCanvas.getContext) {
    try { fctx = fxCanvas.getContext('2d'); } catch (e) { fctx = null; }
  }

  var CITIES = [
    [-122.4, 37.8, 12], [-77.5, 39.0, 20], [-46.6, -23.5, 29],
    [8.7, 50.1, 38], [18.4, -34.0, 47], [55.3, 25.2, 56],
    [72.8, 19.1, 65], [103.8, 1.35, 74], [139.7, 35.7, 82],
    [151.2, -33.9, 90], [-0.1, 51.5, 96]
  ];
  var DUST = [
    [0.085, 0.16, 0.42, 0], [0.92, 0.22, 0.5, 1], [0.95, 0.78, 0.38, 2],
    [0.07, 0.82, 0.46, 3], [0.5, 0.045, 0.34, 4], [0.3, 0.94, 0.3, 5]
  ];

  function drawSpark(ctx, x, y, s, a, warm) {
    if (a <= 0.012) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = a;
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 3.1);
    g.addColorStop(0, 'rgba(255,226,160,0.42)');
    g.addColorStop(0.45, 'rgba(243,201,120,0.13)');
    g.addColorStop(1, 'rgba(243,201,120,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, s * 3.1, 0, 6.2832); ctx.fill();
    var L = s * 2.7, w = s * 0.56;
    ctx.fillStyle = warm ? '#fff3d4' : '#f7ecd8';
    ctx.shadowColor = 'rgba(250,214,140,0.95)';
    ctx.shadowBlur = s * 1.9;
    ctx.beginPath();
    ctx.moveTo(0, -L); ctx.quadraticCurveTo(w, 0, 0, L); ctx.quadraticCurveTo(-w, 0, 0, -L);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-L, 0); ctx.quadraticCurveTo(0, w, L, 0); ctx.quadraticCurveTo(0, -w, -L, 0);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,252,240,0.95)';
    ctx.beginPath(); ctx.arc(0, 0, s * 0.46, 0, 6.2832); ctx.fill();
    ctx.restore();
  }

  // ---- sizing ----

  var bw = 300, bh = 300;
  function resize() {
    var rect = stage.getBoundingClientRect();
    var css = Math.max(140, Math.min(rect.width, rect.height) || 300);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (css * dpr > 940) dpr = 940 / css;
    bw = bh = Math.max(160, Math.round(css * dpr));
    mainCanvas.width = bw;
    mainCanvas.height = bh;
    if (fxCanvas && fctx) { fxCanvas.width = bw; fxCanvas.height = bh; }
  }

  var renderer = initGL(mainCanvas);
  if (!renderer) {
    renderer = initFallback2d(mainCanvas);
    mainCanvas = document.getElementById('pg-boot-earth');
  }
  if (!renderer) return;

  function drawFx(t, p) {
    if (!fctx || !fxCanvas) return;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, bw, bh);
    var half = bw / 2;
    var RR = R * half;
    var u = bw / 100;
    var i;
    for (i = 0; i < DUST.length; i++) {
      var du = DUST[i];
      var da = (reduce ? 0.45 : 0.26 + 0.28 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.1 + du[3] * 1.7), 2));
      drawSpark(fctx, du[0] * bw, du[1] * bw, u * du[2], da, false);
    }
    var spin = SPIN0 + t * spinSpeed;
    var cs = Math.cos(spin), ss = Math.sin(spin);
    var ct = Math.cos(TILT), st = Math.sin(TILT);
    for (i = 0; i < CITIES.length; i++) {
      var c = CITIES[i];
      var la = c[1] * 0.01745329252, lo = c[0] * 0.01745329252;
      var dx = Math.cos(la) * Math.sin(lo), dy = Math.sin(la), dz = Math.cos(la) * Math.cos(lo);
      var x1 = cs * dx - ss * dz, z1 = ss * dx + cs * dz;
      var nx = ct * x1 + st * dy, ny = -st * x1 + ct * dy, nz = z1;
      if (nz < 0.05) continue;
      var lit = clamp01((p - c[2]) / 5.5);
      if (lit <= 0.012) continue;
      var limb = clamp01((nz - 0.05) / 0.3);
      var tw = reduce ? 0.92 : 0.88 + 0.12 * Math.sin(t * 2.1 + i * 1.7);
      var s = u * (0.42 + 0.22 * nz) * (0.82 + 0.26 * lit) * tw;
      drawSpark(fctx, half + nx * RR, half - ny * RR, s, lit * limb, true);
    }
    if (!reduce) {
      var ang = t * 0.42 + 0.9;
      var ea = 0.985, eb = 0.30, eth = -0.36 + t * 0.010;
      var ce = Math.cos(eth), se = Math.sin(eth);
      fctx.save();
      fctx.beginPath();
      for (var oi = 0; oi <= 56; oi++) {
        var oa = oi / 56 * 6.28318530718;
        var ox = Math.cos(oa) * ea, oy = Math.sin(oa) * eb;
        var qx = half + (ce * ox - se * oy) * half;
        var qy = half - (se * ox + ce * oy) * half;
        if (oi === 0) fctx.moveTo(qx, qy); else fctx.lineTo(qx, qy);
      }
      fctx.closePath();
      fctx.strokeStyle = 'rgba(243, 209, 155, 0.26)';
      fctx.lineWidth = Math.max(1, u * 0.14);
      fctx.stroke();
      fctx.strokeStyle = 'rgba(248, 224, 176, 0.5)';
      fctx.lineWidth = Math.max(1, u * 0.18);
      fctx.setLineDash([u * 1.2, u * 1.05]);
      fctx.lineDashOffset = -t * u * 0.5;
      fctx.stroke();
      fctx.restore();
      var sr = u * 1.22;
      for (var k = 4; k >= 0; k--) {
        var ta = ang - k * 0.06;
        var ex = Math.cos(ta) * ea, ey = Math.sin(ta) * eb;
        var spx = half + (ce * ex - se * ey) * half;
        var spy = half - (se * ex + ce * ey) * half;
        if (k > 0) {
          fctx.fillStyle = 'rgba(233, 205, 154,' + (0.22 - k * 0.04) + ')';
          fctx.beginPath(); fctx.arc(spx, spy, sr * (1 - k * 0.14), 0, 6.2832); fctx.fill();
        } else {
          var sg = fctx.createRadialGradient(spx, spy, 0, spx, spy, sr * 3.4);
          sg.addColorStop(0, 'rgba(246,222,170,0.5)');
          sg.addColorStop(1, 'rgba(246,222,170,0)');
          fctx.fillStyle = sg;
          fctx.beginPath(); fctx.arc(spx, spy, sr * 3.4, 0, 6.2832); fctx.fill();
          fctx.fillStyle = '#b08e5c';
          fctx.beginPath(); fctx.arc(spx, spy, sr, 0, 6.2832); fctx.fill();
          fctx.fillStyle = '#ecd9ad';
          fctx.beginPath(); fctx.arc(spx - sr * 0.2, spy - sr * 0.2, sr * 0.76, 0, 6.2832); fctx.fill();
          fctx.fillStyle = 'rgba(255,247,222,0.92)';
          fctx.beginPath(); fctx.arc(spx - sr * 0.34, spy - sr * 0.34, sr * 0.32, 0, 6.2832); fctx.fill();
          fctx.strokeStyle = 'rgba(18, 28, 44, 0.55)';
          fctx.lineWidth = Math.max(1, u * 0.22);
          fctx.beginPath(); fctx.arc(spx, spy, sr, 0, 6.2832); fctx.stroke();
        }
      }
    }
  }

  // ---- progress UI & lifecycle ----

  var barEl = document.getElementById('pg-boot-bar');
  var starEl = document.getElementById('pg-boot-star');
  var pctEl = document.getElementById('pg-boot-pct');
  var labelEl = document.getElementById('pg-boot-label');

  function labelFor(p) {
    if (p >= 97) return '即将进入轨道';
    if (p >= 84) return '点亮城市星标';
    if (p >= 56) return '铺设海洋与大陆';
    if (p >= 26) return '绘制洋流与云层';
    return '正在唤醒星球';
  }

  var started = performance.now();
  var shownPct = -1;
  var pCur = 2;
  var finished = false;
  var dead = false;
  var finTimer = 0;

  function updateProgress(p) {
    var v = Math.round(p);
    if (v > 99 && !finished) v = 99;
    if (v === shownPct) return;
    shownPct = v;
    var pc = Math.max(0, Math.min(100, p));
    if (pctEl) pctEl.textContent = v + '%';
    if (labelEl) labelEl.textContent = labelFor(v);
    if (barEl) barEl.style.width = pc + '%';
    if (starEl) starEl.style.left = pc + '%';
  }

  function finish() {
    if (finished) return;
    finished = true;
    pCur = 100;
    updateProgress(100);
    clearTimeout(finTimer);
    finTimer = setTimeout(function () { dead = true; observer.disconnect(); }, 460);
  }

  function check() {
    if (boot.classList.contains('off')) finish();
    if (!document.getElementById('pg-boot-earth') || !document.getElementById('pg-boot-fx')) {
      dead = true;
      observer.disconnect();
    }
  }
  var observer = new MutationObserver(check);
  observer.observe(boot, { attributes: true, attributeFilter: ['class'], childList: true });
  check();

  function frame(now) {
    if (dead) return;
    requestAnimationFrame(frame);
    var t = (now - started) / 1000;
    if (!finished) {
      var p = 92 * (1 - Math.exp(-(now - started) / 900));
      if (window.__pg) p = Math.max(p, 95);
      if (document.readyState === 'complete') p = Math.max(p, 98);
      pCur = p;
      updateProgress(p);
    }
    renderer.draw(t, bw, bh);
    drawFx(t, pCur);
  }

  function onResize() {
    if (dead) return;
    resize();
    var t = (performance.now() - started) / 1000;
    renderer.draw(t, bw, bh);
    drawFx(t, pCur);
  }
  resize();
  window.addEventListener('resize', onResize);
  updateProgress(2);
  renderer.draw(0.3, bw, bh);
  drawFx(0.3, 2);
  requestAnimationFrame(frame);
})();
