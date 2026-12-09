// Camper Island prototype v3: pre-rendered orbit frames, drag to spin, depth parallax in WebGL2.
// Rule of this renderer: a frame is only ever drawn after it is fully decoded. If the frame we need
// is not ready, we hold the last good image instead of drawing something blank or far away.
import { TRACK } from './track-data.js';
import { MANIFEST } from '../media/manifest.js';

const body = document.body;
if (body.className !== 'booting') {
  window.__islandReady = true; // plain mode (no WebGL or ?plain)
} else {
  try { boot(); } catch (err) { console.error(err); body.className = 'plain'; }
}

function boot() {
  const PROBE = /[?&]probe\b/.test(location.search);
  const TRACE = /[?&]trace\b/.test(location.search);
  const trace = [];
  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceMQ.matches;
  const smallMQ = matchMedia('(max-width: 760px)');
  const phone = smallMQ.matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse) document.querySelector('.hint-text').textContent = 'drag to rotate, tap anything';

  const N = TRACK.n; // 149 frames
  const LAST = N - 1;
  const SET = phone ? MANIFEST.m : MANIFEST.d;
  const FW = SET.w, FH = SET.h;
  const POOL = 10; // GPU textures kept for frames
  const AHEAD = phone ? 16 : 18, BEHIND = phone ? 6 : 8; // decoded bitmaps kept around the view
  const MAXDEC = 3; // parallel decodes
  const MAXV = phone ? 90 : 110; // fastest the picture may spin, frames per second
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeIn = (t) => t * t * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

  // ---------- WebGL2 ----------
  const stage = document.getElementById('stage');
  const canvas = document.createElement('canvas');
  stage.appendChild(canvas);
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no webgl2');
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); body.className = 'plain'; });

  const vs = `#version 300 es
    in vec2 p; out vec2 vS;
    void main(){ vS = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
  const fs = `#version 300 es
    precision highp float;
    in vec2 vS; out vec4 o;
    uniform sampler2D uA, uB, uStill, uDepth;
    uniform float uMix, uStillMix, uStrength, uFade, uSharpF, uSharpS;
    uniform vec2 uC, uS, uPar, uGrid, uTA, uTB;
    float dep(vec2 uv, vec2 tile){ vec2 u = clamp(uv, 0.01, 0.99); return texture(uDepth, (tile + u) / uGrid).r; }
    vec3 sharp(sampler2D t, vec2 uv, float k){
      vec2 px = 1.0 / vec2(textureSize(t, 0));
      vec3 c = texture(t, uv).rgb;
      if (k <= 0.0) return c;
      vec3 b = 0.25 * (texture(t, uv + vec2(px.x, 0.0)).rgb + texture(t, uv - vec2(px.x, 0.0)).rgb
                     + texture(t, uv + vec2(0.0, px.y)).rgb + texture(t, uv - vec2(0.0, px.y)).rgb);
      return c + (c - b) * k;
    }
    void main(){
      vec2 s = vec2(vS.x, 1.0 - vS.y);
      vec2 uv = uC + (s - 0.5) * uS;
      float d = mix(dep(uv, uTA), dep(uv, uTB), uMix);
      vec2 uv2 = uv + uPar * (d - 0.45) * uStrength;
      vec3 col;
      if (uStillMix > 0.999) {
        col = sharp(uStill, uv2, uSharpS);
      } else {
        vec3 f = sharp(uA, uv2, uSharpF);
        if (uMix > 0.001) f = mix(f, sharp(uB, uv2, uSharpF), uMix);
        col = uStillMix < 0.001 ? f : mix(f, sharp(uStill, uv2, uSharpS), uStillMix);
      }
      float a = 1.0;
      if (uFade > 0.0) {
        a = smoothstep(0.0, uFade, uv.y) * (1.0 - smoothstep(1.0 - uFade * 0.6, 1.0, uv.y));
        a *= smoothstep(0.0, 0.015, uv.x) * (1.0 - smoothstep(0.985, 1.0, uv.x));
      }
      o = vec4(clamp(col, 0.0, 1.0) * a, a);
    }`;
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
  gl.useProgram(prog); // compiled once, never recompiled
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; for (const n of ['uA', 'uB', 'uStill', 'uDepth', 'uMix', 'uStillMix', 'uStrength', 'uFade', 'uSharpF', 'uSharpS', 'uC', 'uS', 'uPar', 'uGrid', 'uTA', 'uTB']) U[n] = gl.getUniformLocation(prog, n);
  gl.uniform1i(U.uA, 0); gl.uniform1i(U.uB, 1); gl.uniform1i(U.uStill, 2); gl.uniform1i(U.uDepth, 3);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  function newTex() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function texFromBitmap(bm) { const t = newTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bm); return t; }
  // frame pool: fixed-size immutable textures, reused with texSubImage2D (no reallocation, no flicker)
  const pool = [];
  for (let i = 0; i < POOL; i++) { const t = newTex(); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, FW, FH); pool.push({ t, frame: -1, used: 0 }); }
  const blank = newTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([180, 150, 150, 255]));
  let useClock = 0; let uploads = 0, holds = 0;

  // ---------- decoded frame storage ----------
  const blobs = new Array(N).fill(null);   // compressed bytes, kept for every loaded frame (small)
  const bitmaps = new Array(N).fill(null); // decoded ImageBitmaps, only a window around the view
  const decoding = new Set();
  let loadedMax = -1; // highest index such that 0..index are all downloaded
  let packsDone = 0;
  const progress = document.getElementById('progress');
  // fetch with two retries, so one dropped request never leaves a hole in the spin
  async function fget(u) {
    for (let k = 0; ; k++) {
      try { const r = await fetch(u); if (!r.ok) throw new Error(u); return r; } catch (e) { if (k >= 2) throw e; await new Promise((res) => setTimeout(res, 400 * (k + 1))); }
    }
  }
  async function loadPacks() {
    const packs = SET.packs; let next = 0;
    const worker = async () => {
      while (next < packs.length) {
        const pk = packs[next++];
        try {
          const buf = await (await fget(pk.u)).arrayBuffer();
          let off = 0;
          for (let k = 0; k < pk.len.length; k++) { blobs[pk.first + k] = new Blob([buf.slice(off, off + pk.len[k])], { type: 'image/webp' }); off += pk.len[k]; }
        } catch (e) { console.warn('pack failed', pk.u); }
        packsDone++;
        while (loadedMax + 1 < N && blobs[loadedMax + 1]) loadedMax++;
        progress.firstElementChild.textContent = `Loading the spin ${Math.round((packsDone / packs.length) * 100)}%`;
        progress.classList.toggle('done', packsDone >= packs.length);
      }
    };
    // in order, two at a time, so the spin range grows from the still outward
    await Promise.all([worker(), worker()]);
  }
  function manageBitmaps(center, dirn) {
    const c = Math.round(center);
    const lo = Math.max(0, c - (dirn >= 0 ? BEHIND : AHEAD)), hi = Math.min(LAST, c + (dirn >= 0 ? AHEAD : BEHIND));
    for (let i = 0; i < N; i++) {
      if (bitmaps[i] && (i < lo - 3 || i > hi + 3)) { bitmaps[i].close(); bitmaps[i] = null; }
    }
    if (decoding.size >= MAXDEC) return;
    const order = []; for (let i = lo; i <= hi; i++) if (blobs[i] && !bitmaps[i] && !decoding.has(i)) order.push(i);
    order.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
    for (const i of order) {
      if (decoding.size >= MAXDEC) break;
      decoding.add(i);
      createImageBitmap(blobs[i], { premultiplyAlpha: 'none' }).then((bm) => {
        decoding.delete(i);
        if (Math.abs(i - pos) > AHEAD + BEHIND + 6) bm.close(); else bitmaps[i] = bm;
        dirty = true;
      }).catch(() => { decoding.delete(i); });
    }
  }
  function slotFor(i, keep) {
    let s = pool.find((x) => x.frame === i);
    if (!s) {
      s = null;
      for (const x of pool) { if (x.frame === keep) continue; if (!s || x.used < s.used) s = x; }
      gl.bindTexture(gl.TEXTURE_2D, s.t);
      const u0 = PROBE ? performance.now() : 0;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmaps[i]);
      if (PROBE) probe.up.push(performance.now() - u0);
      s.frame = i; uploads++;
    }
    s.used = ++useClock;
    return s;
  }
  const hasBitmap = (i) => !!bitmaps[i] || !!pool.find((x) => x.frame === i);
  function showable(p) {
    const a = Math.floor(p), b = Math.min(LAST, a + 1);
    return a >= 0 && a <= LAST && (bitmaps[a] || poolHas(a)) && (a === b || bitmaps[b] || poolHas(b));
  }
  const poolHas = (i) => pool.some((x) => x.frame === i);

  // ---------- stills ----------
  let stillTex = blank, stillReady = false;
  let underTex = null, underDepthTex = null, underData = false;
  let depthTex = blank;
  async function fetchBitmap(u) { const r = await fget(u); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none' }); }
  async function loadStill() {
    const bm = await fetchBitmap(SET.still);
    stillTex = texFromBitmap(bm); bm.close(); stillReady = true; dirty = true;
    const dep = await fetchBitmap('media/depth-atlas.webp'); depthTex = texFromBitmap(dep); dep.close();
    // on dense screens fetch the larger still and swap it in, same picture, more pixels
    if (!phone && canvas.width > 1750) {
      fetchBitmap(MANIFEST.stillHi).then((hi) => { const t = texFromBitmap(hi); hi.close(); stillTex = t; dirty = true; }).catch(() => {});
    }
  }
  let under = null;
  function loadUnder() {
    if (!under) under = Promise.all([fetchBitmap(phone ? 'media/underwater-m.webp' : 'media/underwater.webp'), fetchBitmap('media/underwater-depth.webp')]).then(([a, d]) => {
      underTex = texFromBitmap(a); underDepthTex = texFromBitmap(d); a.close(); d.close(); underData = true; dirty = true;
    });
    return under;
  }

  // ---------- state ----------
  let mode = 'island';
  let target = 0, pos = 0, vel = 0; // target = where the user wants to be, pos = what is drawn
  let dragging = false, sm = 1; // sm: how much of the sharp still is mixed in
  let lastInteract = performance.now();
  const view = { cx: 0.5, cy: 0.5, z: 1 };
  const par = { x: 0, y: 0, tx: 0, ty: 0, lastMove: 0 };
  let dirty = true, busy = false, hold = false, userActed = false;
  let W = innerWidth, H = innerHeight;
  const tall = () => W / H < 0.9;
  const PADZ = 0.975;

  function visible() {
    const va = W / H, ia = 16 / 9;
    if (tall()) { const sx = mode === 'under' ? 0.5 : 0.76; return { sx, sy: (sx * ia) / va }; }
    const f = va >= ia ? { sx: 1, sy: ia / va } : { sx: va / ia, sy: 1 };
    return { sx: f.sx * PADZ, sy: f.sy * PADZ };
  }
  function islandX(p) { const a = Math.floor(clamp(p, 0, LAST)), b = Math.min(LAST, a + 1); return lerp(TRACK.islandX[a], TRACK.islandX[b], clamp(p, 0, LAST) - a); }
  function homeView() {
    if (mode === 'under') return { cx: tall() ? 0.43 : 0.5, cy: tall() ? 0.56 : 0.5, z: 1 };
    return { cx: tall() ? islandX(pos) : 0.5, cy: tall() ? 0.52 : 0.5, z: 1 };
  }
  function effective() {
    const v = visible();
    const sx = v.sx / view.z, sy = v.sy / view.z;
    let cx = view.cx, cy = view.cy;
    if (!tall()) { cx = sx < 1 ? clamp(cx, sx / 2, 1 - sx / 2) : 0.5; cy = sy < 1 ? clamp(cy, sy / 2, 1 - sy / 2) : 0.5; }
    return { cx, cy, sx, sy };
  }
  function toScreen(p, e = effective()) { return [((p[0] - e.cx) / e.sx + 0.5) * W, ((p[1] - e.cy) / e.sy + 0.5) * H]; }

  // ---------- hotspots ----------
  const UNDER_SPOTS = {
    'cap-homeschool': { p: [0.243, 0.785], hit: [0.243, 0.64], card: 'p-homeschool' },
    'cap-stanza': { p: [0.377, 0.758], hit: [0.377, 0.625], card: 'p-stanza' },
    'cap-apg': { p: [0.5125, 0.815], hit: [0.5125, 0.665], card: 'p-apg' },
  };
  const OFF = {
    projects: { d: [-60, -130], m: [-62, -92] }, contact: { d: [70, -95], m: [56, -64] },
    services: { d: [-120, 0], m: [-8, 62] }, about: { d: [90, -40], m: [58, 26] }, dive: { d: [-10, 80], m: [-36, 62] },
    'cap-homeschool': { d: [0, 44], m: [0, 40] }, 'cap-stanza': { d: [0, 44], m: [0, 40] }, 'cap-apg': { d: [0, 44], m: [0, 40] },
  };
  const BEST_FRAME = { services: 16 };
  const spots = {};
  const svg = document.getElementById('leaders'); const NS = 'http://www.w3.org/2000/svg';
  document.querySelectorAll('[data-hotspot]').forEach((el) => {
    const id = el.dataset.hotspot;
    const line = document.createElementNS(NS, 'line'); const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('r', '4');
    svg.append(line, dot);
    spots[id] = { id, el, line, dot, mode: el.dataset.mode, vis: true };
    el.addEventListener('click', () => activate(id));
    el.addEventListener('mouseenter', () => { el.classList.add('is-hot'); touch(); });
    el.addEventListener('mouseleave', () => el.classList.remove('is-hot'));
    el.addEventListener('focus', touch);
  });
  function spotPos(id, p = pos) {
    if (UNDER_SPOTS[id]) return { p: UNDER_SPOTS[id].p, vis: true };
    const t = TRACK.hotspots[id]; const q = clamp(p, 0, LAST); const a = Math.floor(q), b = Math.min(LAST, a + 1), f = q - a;
    return { p: [lerp(t.pts[a][0], t.pts[b][0], f), lerp(t.pts[a][1], t.pts[b][1], f)], vis: !!t.vis[Math.round(q)] };
  }
  let frameNo = 0;
  function updateLabels() {
    const e = effective(); const small = smallMQ.matches;
    const pk = (par.x * 0.25 * 0.012) / e.sx * W;
    for (const id in spots) {
      const s = spots[id];
      if (s.mode !== mode) { s.el.hidden = true; s.hid = undefined; s.line.style.display = s.dot.style.display = 'none'; continue; }
      const sp = spotPos(id);
      let [ax, ay] = toScreen(sp.p, e); ax -= pk;
      if (!s.size || frameNo % 90 === 0) s.size = [s.el.offsetWidth || s.size?.[0] || 80, s.el.offsetHeight || s.size?.[1] || 42];
      const o = OFF[id][small ? 'm' : 'd'];
      let lx = ax + o[0], ly = ay + o[1];
      const mx = s.size[0] / 2 + 10, my = s.size[1] / 2 + 8;
      lx = clamp(lx, mx, W - mx); ly = clamp(ly, my + 70, H - my - 74);
      const off = ax < -20 || ax > W + 20 || ay < -20 || ay > H + 20;
      const hidden = !sp.vis || off;
      if (hidden !== s.hid) { s.hid = hidden; s.el.hidden = hidden; s.line.style.display = s.dot.style.display = hidden ? 'none' : ''; }
      if (hidden) continue;
      s.el.style.transform = `translate(${Math.round(lx - s.size[0] / 2)}px, ${Math.round(ly - s.size[1] / 2)}px)`;
      s.line.setAttribute('x1', ax); s.line.setAttribute('y1', ay); s.line.setAttribute('x2', lx); s.line.setAttribute('y2', ly);
      s.dot.setAttribute('cx', ax); s.dot.setAttribute('cy', ay);
    }
  }
  function hitTest(x, y) {
    const e = effective(); let best = null, bd = 1e9;
    for (const id in spots) {
      const s = spots[id]; if (s.mode !== mode) continue;
      const sp = spotPos(id); if (!sp.vis) continue;
      const p = UNDER_SPOTS[id] ? UNDER_SPOTS[id].hit : sp.p;
      const [sx, sy] = toScreen(p, e);
      const r = (UNDER_SPOTS[id] ? 0.05 : 0.045) / e.sx * W;
      const d = Math.hypot(sx - x, sy - y);
      if (d < r && d < bd) { bd = d; best = id; }
    }
    return best;
  }
  function touch() { lastInteract = performance.now(); }

  // ---------- tweens ----------
  const tweens = [];
  function tween(dur, fn, ez = ease, kind = '') {
    return new Promise((res) => {
      if (reduced || dur <= 0) { fn(1); dirty = true; res(); return; }
      tweens.push({ t0: performance.now(), dur, fn, res, ez, kind });
    });
  }
  function cancelTweens(kind) { for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].kind === kind) { tweens[i].res(); tweens.splice(i, 1); } }
  function runTweens(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i]; if (!tw) continue;
      const k = Math.min(1, (now - tw.t0) / tw.dur);
      tw.fn(tw.ez(k)); dirty = true;
      if (k >= 1) { const j = tweens.indexOf(tw); if (j >= 0) tweens.splice(j, 1); tw.res(); }
    }
  }
  function viewTo(t, dur = 900, ez = ease) {
    const s = { ...view };
    return tween(dur, (k) => { view.cx = lerp(s.cx, t.cx, k); view.cy = lerp(s.cy, t.cy, k); view.z = lerp(s.z, t.z, k); }, ez, 'view');
  }
  async function spinTo(f, dur = 900) {
    cancelTweens('home'); cancelTweens('teaser');
    const s = target; const f2 = clamp(f, 0, Math.max(0, loadedMax));
    await tween(dur, (k) => { target = lerp(s, f2, k); }, ease, 'spin');
    for (let i = 0; i < 60 && Math.abs(pos - target) > 0.25; i++) await new Promise((r) => setTimeout(r, 16));
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));

  // ---------- input ----------
  let down = null, lastX = 0, lastT = 0;
  function startDrag(e, fromLabel) {
    if (busy) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), fromLabel }; lastX = e.clientX; lastT = down.t;
    dragging = mode === 'island'; vel = 0; userActed = true; touch();
    cancelTweens('home'); cancelTweens('teaser');
    if (!fromLabel) canvas.setPointerCapture(e.pointerId);
  }
  canvas.addEventListener('pointerdown', (e) => startDrag(e, false));
  // a drag may also start on a label; a plain tap on it still opens the section through its own click
  document.getElementById('labels').addEventListener('pointerdown', (e) => { if (e.target.closest('.hotspot') && e.isPrimary) startDrag(e, true); });
  function onMove(e) {
    if (down && down.fromLabel && !down.cap) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7) return;
      down.cap = true; try { canvas.setPointerCapture(e.pointerId); } catch (err) {} lastX = down.x; lastT = performance.now();
    }
    if (e.pointerType === 'mouse') {
      par.tx = (e.clientX / W) * 2 - 1; par.ty = (e.clientY / H) * 2 - 1; par.lastMove = performance.now();
      if (!down) { const id = hitTest(e.clientX, e.clientY); stage.classList.toggle('hovering', !!id); for (const k in spots) spots[k].el.classList.toggle('is-hot', k === id); if (id) touch(); }
    }
    if (!down || !dragging) return;
    const now = performance.now(); const dx = e.clientX - lastX;
    const k = (-LAST * 1.15) / Math.max(W, 360);
    let d = dx * k;
    const lim = Math.max(0, loadedMax);
    if ((target <= 0 && d < 0) || (target >= lim && d > 0)) d *= 0.25; // soft ends
    target = clamp(target + d, -0.6, lim + 0.6);
    const dt = Math.max(1, now - lastT) / 1000; vel = lerp(vel, d / dt, 0.4);
    lastX = e.clientX; lastT = now; touch(); dirty = true;
  }
  canvas.addEventListener('pointermove', onMove);
  document.getElementById('labels').addEventListener('pointermove', (e) => { if (down && down.fromLabel && !down.cap) onMove(e); });
  const endDrag = (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t, fromLabel = down.fromLabel;
    down = null; dragging = false;
    if (performance.now() - lastT > 90) vel = 0;
    vel = clamp(vel, -150, 150); touch();
    if (moved < 7 && dt < 600) {
      vel = 0;
      if (fromLabel) return; // the label's own click opens it
      const id = hitTest(e.clientX, e.clientY);
      if (id) activate(id); else if (panelOpen()) closePanel();
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  document.getElementById('labels').addEventListener('pointerup', endDrag);
  document.getElementById('labels').addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => { stage.classList.remove('hovering'); });
  addEventListener('deviceorientation', (e) => {
    if (e.gamma == null) return;
    par.tx = clamp(e.gamma / 25, -1, 1); par.ty = clamp((e.beta - 45) / 25, -1, 1); par.lastMove = performance.now();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePanel();
    if (mode === 'island' && !panelOpen() && document.activeElement === document.body) {
      if (e.key === 'ArrowLeft') { touch(); spinTo(clamp(target - 12, 0, LAST), 600); }
      if (e.key === 'ArrowRight') { touch(); spinTo(clamp(target + 12, 0, LAST), 600); }
    }
  });

  // ---------- panel ----------
  const panel = document.getElementById('panel');
  const panelTitle = document.getElementById('panel-title');
  const titles = { projects: 'Projects', services: 'Services', about: 'About Me', contact: 'Contact' };
  const panelOpen = () => body.classList.contains('panel-open');
  let lastFocus = null;
  function showSection(sec, cardId) {
    document.querySelectorAll('.sec').forEach((s) => s.classList.toggle('active', s.id === sec));
    panelTitle.textContent = titles[sec] || 'Nolen Millington';
    document.getElementById('content').scrollTop = 0;
    if (!panelOpen()) lastFocus = document.activeElement;
    body.classList.add('panel-open');
    setTimeout(() => {
      if (cardId) {
        const card = document.getElementById(cardId);
        card.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
        card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600);
        card.querySelector('a')?.focus({ preventScroll: true });
      } else document.getElementById('h-' + sec)?.focus({ preventScroll: true });
    }, reduced ? 0 : 420);
    cancelTweens('home'); touch();
    if (history.replaceState) history.replaceState(null, '', '#' + sec);
  }
  function focusView(p) {
    const v = visible(); const small = smallMQ.matches;
    const z = small ? 1.25 : 1.3;
    const sx = v.sx / z, sy = v.sy / z;
    let tx = 0.5, ty = 0.5;
    if (small) ty = ((H - panel.offsetHeight - 8) / 2) / H;
    else tx = ((W - panel.offsetWidth - 32) / 2) / W;
    return { cx: p[0] - (tx - 0.5) * sx, cy: p[1] - (ty - 0.5) * sy, z };
  }
  function closePanel(restore = true) {
    if (!panelOpen()) return;
    body.classList.remove('panel-open');
    if (restore && !busy) viewTo(homeView(), 800);
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    touch();
  }
  document.getElementById('panel-close').addEventListener('click', () => closePanel());

  async function activate(id) {
    if (busy) return;
    if (id === 'dive') return dive();
    if (UNDER_SPOTS[id]) { showSection('projects', UNDER_SPOTS[id].card); viewTo(focusView(UNDER_SPOTS[id].hit), 900); return; }
    if (mode === 'under') { showSection(id); return; }
    busy = true; vel = 0; userActed = true; touch();
    cancelTweens('home'); cancelTweens('teaser');
    if (!spotPos(id).vis) await spinTo(BEST_FRAME[id] ?? 0, 1100);
    showSection(id);
    await new Promise((r) => requestAnimationFrame(r));
    await viewTo(focusView(spotPos(id).p), 1000);
    busy = false;
  }
  document.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', (e) => {
    e.preventDefault();
    const sec = el.dataset.open;
    if (mode === 'island' && spots[sec]) activate(sec); else showSection(sec);
  }));

  // ---------- dive / surface ----------
  const wash = document.getElementById('wash');
  function setMode(m) {
    mode = m;
    body.classList.toggle('under', m === 'under');
    document.querySelector('meta[name="theme-color"]').setAttribute('content', m === 'island' ? '#f3b6a4' : '#0c4e6c');
    dirty = true;
  }
  async function dive() {
    if (busy) return; busy = true; closePanel(false); vel = 0; touch(); cancelTweens('home'); cancelTweens('teaser');
    body.classList.add('moving');
    const uw = loadUnder();
    const k = spotPos('dive').p;
    burst(true);
    const zoom = viewTo({ cx: k[0], cy: k[1] + 0.02, z: 2.6 }, 1100, easeIn);
    await wait(550); wash.classList.add('on');
    await zoom; await uw;
    setMode('under');
    Object.assign(view, { cx: 0.5, cy: 0.35, z: 1.5 });
    dirty = true; await wait(120);
    wash.classList.remove('on');
    await viewTo(homeView(), 1500);
    body.classList.remove('moving'); busy = false;
    document.getElementById('surface-btn').focus({ preventScroll: true });
  }
  async function surface() {
    if (busy) return; busy = true; closePanel(false);
    body.classList.add('moving');
    burst(false);
    const up = viewTo({ cx: 0.5, cy: 0.12, z: 1.8 }, 900, easeIn);
    await wait(450); wash.classList.add('on');
    await up;
    setMode('island');
    Object.assign(view, { ...homeView(), z: 1.35, cy: 0.62 });
    dirty = true; await wait(120);
    wash.classList.remove('on');
    await viewTo(homeView(), 1300);
    body.classList.remove('moving'); busy = false; touch();
    spots.dive.el.focus({ preventScroll: true });
  }
  document.getElementById('surface-btn').addEventListener('click', surface);

  // ---------- bubbles (2D overlay) ----------
  const fx = document.getElementById('fx'); const fctx = fx.getContext('2d');
  let bubbles = [];
  function newBubble(anywhere, fast) {
    return { x: Math.random() * W, y: anywhere ? Math.random() * H : H + 20, r: 1 + Math.random() * (fast ? 7 : 3.2), v: (fast ? 260 : 18) + Math.random() * (fast ? 260 : 30), w: Math.random() * 6.28, fast, life: fast ? 1.2 + Math.random() * 0.5 : 1 };
  }
  function seedBubbles() { const n = smallMQ.matches ? 26 : 48; bubbles = []; for (let i = 0; i < n; i++) bubbles.push(newBubble(true)); }
  function burst(down) { if (reduced) return; for (let i = 0; i < 70; i++) { const b = newBubble(false, true); if (!down) b.y = H * (0.6 + Math.random() * 0.5); bubbles.push(b); } }
  let fxClear = true;
  function drawFx(dt) {
    const active = bubbles.some((b) => b.fast) || mode === 'under';
    if (!active) { if (!fxClear) { fctx.clearRect(0, 0, fx.width, fx.height); fxClear = true; } return; }
    fxClear = false; fctx.clearRect(0, 0, fx.width, fx.height);
    const s = fx.width / W; fctx.save(); fctx.scale(s, s);
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      if (!reduced) { b.y -= b.v * dt; b.w += dt * 1.6; }
      if (b.fast) { b.life -= dt; if (b.life <= 0) { bubbles.splice(i, 1); continue; } }
      const x = b.x + Math.sin(b.w) * 6;
      if (b.y < -20) { if (b.fast) { bubbles.splice(i, 1); continue; } Object.assign(b, newBubble(false)); }
      if (mode !== 'under' && !b.fast) continue;
      fctx.beginPath(); fctx.arc(x, b.y, b.r, 0, 6.283);
      fctx.globalAlpha = b.fast ? Math.min(1, b.life * 1.5) : 1;
      fctx.fillStyle = b.fast ? 'rgba(230,250,255,0.55)' : 'rgba(220,245,255,0.28)'; fctx.fill();
      fctx.lineWidth = 1; fctx.strokeStyle = 'rgba(255,255,255,0.55)'; fctx.stroke();
    }
    fctx.restore();
  }

  // ---------- render ----------
  const probe = { rec: [], cost: [], up: [] };
  const px9 = new Uint8Array(324);
  const PSAMP = [[0.5, 0.5], [0.2, 0.3], [0.8, 0.3], [0.5, 0.8], [0.1, 0.9], [0.35, 0.65], [0.65, 0.65], [0.5, 0.2]];
  const px = new Uint8Array(4);
  function render() {
    const e = effective();
    gl.viewport(0, 0, canvas.width, canvas.height);
    const strength = reduced ? 0 : (smallMQ.matches ? 0.008 : 0.012);
    let stillTexUse, mix = 0, effStill, ta = [0, 0], tb = [0, 0], grid = [1, 1], dTex, sharpF = 0.3, sharpS = 0.12;
    if (mode === 'island') {
      const q = clamp(pos, 0, LAST); const a = Math.floor(q), b = Math.min(LAST, a + 1);
      effStill = sm * clamp(1 - q / 0.6, 0, 1);
      if (effStill < 0.999) {
        if (!(bitmaps[a] || poolHas(a))) return false; // never draw without a decoded frame
        if (b !== a && !(bitmaps[b] || poolHas(b))) return false;
        const sa = slotFor(a, b), sb = slotFor(b, a);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sa.t);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sb.t);
        mix = b > a ? q - a : 0;
      } else {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, blank);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, blank);
      }
      stillTexUse = stillTex; dTex = depthTex; grid = [16, 10];
      ta = [a % 16, Math.floor(a / 16)]; tb = [b % 16, Math.floor(b / 16)];
    } else {
      if (!underData) return false;
      effStill = 1; stillTexUse = underTex; dTex = underDepthTex; sharpS = 0.1;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, blank);
    }
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, stillTexUse);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dTex);
    gl.uniform1f(U.uMix, mix); gl.uniform1f(U.uStillMix, effStill);
    gl.uniform1f(U.uStrength, strength); gl.uniform1f(U.uFade, tall() ? 0.16 : 0);
    gl.uniform1f(U.uSharpF, sharpF); gl.uniform1f(U.uSharpS, sharpS);
    gl.uniform2f(U.uC, e.cx, e.cy); gl.uniform2f(U.uS, e.sx, e.sy);
    gl.uniform2f(U.uPar, par.x, par.y * 0.6);
    gl.uniform2f(U.uGrid, grid[0], grid[1]); gl.uniform2f(U.uTA, ta[0], ta[1]); gl.uniform2f(U.uTB, tb[0], tb[1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (PROBE) {
      let lum = 0, al = 255; const w = canvas.width, h = canvas.height;
      for (const [x, y] of PSAMP) {
        gl.readPixels(Math.max(0, ((x * w) | 0) - 4), Math.max(0, ((y * h) | 0) - 4), 9, 9, gl.RGBA, gl.UNSIGNED_BYTE, px9);
        let sum = 0; for (let k = 0; k < 324; k += 4) { sum += (px9[k] + px9[k + 1] + px9[k + 2]) / 3; al = Math.min(al, px9[k + 3]); }
        lum += sum / 81;
      }
      probe.rec.push({ tg: target, t: performance.now(), lum: lum / PSAMP.length, a: al, pos, sm: effStill });
    }
    return true;
  }
  function resize() {
    W = innerWidth; H = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    fx.width = Math.round(W * Math.min(devicePixelRatio || 1, 2)); fx.height = Math.round(H * Math.min(devicePixelRatio || 1, 2));
    body.classList.toggle('small-screen', smallMQ.matches);
    body.classList.toggle('tall', tall());
    if (!panelOpen() && !busy) Object.assign(view, homeView());
    seedBubbles();
    // draw immediately so a cleared canvas is never presented empty
    if (stillReady) { if (render()) { updateLabels(); dirty = false; } else dirty = true; } else dirty = true;
  }
  addEventListener('resize', resize);
  reduceMQ.addEventListener?.('change', (e) => { reduced = e.matches; dirty = true; });

  // ---------- main loop ----------
  let raf = 0, last = performance.now(), ready = false, tClock = 0, skip = 0, teased = false;
  const frameTimes = [];
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; frameNo++;
    if (PROBE) frameTimes.push(now);
    if (TRACE) trace.push([now, pos, target, dragging ? 1 : 0]);
    const c0 = PROBE || TRACE ? performance.now() : 0;
    tClock += dt;
    runTweens(now);
    const lim = Math.max(0, loadedMax);
    if (mode === 'island' && !busy) {
      // inertia moves the target, the drawn position follows it smoothly
      if (!dragging && Math.abs(vel) > 0.3) {
        target += vel * dt; vel *= Math.exp(-dt * 3.4);
        if (target < 0 || target > lim) { target = clamp(target, 0, lim); vel = 0; }
        touch();
      }
      if (!dragging && !tweens.length && (target < 0 || target > lim)) target = lerp(target, clamp(target, 0, lim), damp(10, dt));
    }
    if (mode === 'island') {
      target = Math.min(target, lim + 0.6);
      // smooth follow with a speed cap, and never step onto a frame that is not decoded
      let delta = target - pos;
      if (Math.abs(delta) > 0.002) {
        delta *= damp(16, dt);
        const mx = MAXV * dt; delta = clamp(delta, -mx, mx);
        let cand = pos + delta, ok = false;
        for (const f of [1, 0.6, 0.3]) { cand = pos + delta * f; if (showable(clamp(cand, 0, LAST))) { ok = true; break; } }
        if (ok) { pos = cand; dirty = true; } else holds++;
      } else if (pos !== target && showable(clamp(target, 0, LAST))) { pos = target; dirty = true; }
      pos = clamp(pos, 0, LAST);
      const dirn = vel !== 0 ? Math.sign(vel) : Math.sign(target - pos);
      manageBitmaps(pos, dirn || 1);
      // warm the next frames into the texture pool, one per tick
      const nxt = Math.round(pos) + (dirn || 1);
      for (const k of [0, 1, 2, 3]) { const i = clamp(nxt + (dirn || 1) * k, 0, LAST); if (bitmaps[i] && !poolHas(i)) { slotFor(i, Math.round(pos)); break; } }
      // sharp still: only at rest on the home angle
      const wantStill = !dragging && target < 0.05 && pos < 0.8 && !busyZoomOut();
      const canLeave = showable(clamp(pos, 0, LAST)) || sm < 1;
      const want = wantStill ? 1 : (canLeave ? 0 : 1);
      if (Math.abs(sm - want) > 0.001) { sm = clamp(sm + Math.sign(want - sm) * dt * (want ? 4.5 : 8), 0, 1); dirty = true; }
      // teaser swing once, then drift home after a pause
      if (!hold && !reduced && !userActed && !teased && ready && loadedMax >= 40 && !tweens.length && now > 1800) {
        teased = true;
        tween(3200, (k) => { target = 16 * Math.sin(Math.PI * k) * (1 - 0.2 * k); }, (k) => k, 'teaser');
      }
      if (!hold && !reduced && !dragging && !busy && !panelOpen() && !tweens.length && target > 0.05 && Math.abs(vel) < 0.3 && now - lastInteract > 3500) {
        const s = target;
        tween(clamp(500 + s * 22, 900, 2400), (k) => { target = lerp(s, 0, k); }, ease, 'home');
      }
    }
    // parallax: follows the pointer, otherwise drifts very slowly
    let tx = par.tx, ty = par.ty;
    if (reduced) { tx = 0; ty = 0; }
    else if (now - par.lastMove > 2500) { tx = Math.sin(tClock * 0.4) * 0.45; ty = Math.cos(tClock * 0.31) * 0.3; }
    if (Math.abs(par.x - tx) > 0.0005 || Math.abs(par.y - ty) > 0.0005) { par.x = lerp(par.x, tx, damp(3.2, dt)); par.y = lerp(par.y, ty, damp(3.2, dt)); dirty = true; }
    if (mode === 'island' && tall() && !panelOpen() && !busy) { const hx = islandX(pos); if (Math.abs(view.cx - hx) > 0.0004) { view.cx = lerp(view.cx, hx, damp(4, dt)); dirty = true; } }
    // when nothing but the slow drift is moving, draw every other tick
    const restOnly = !dragging && !tweens.length && Math.abs(pos - target) < 0.01 && mode === 'island' && sm >= 0.999;
    if (restOnly && (skip++ & 1) && !hold) { drawFx(dt); return; }
    if (dirty && stillReady) {
      if (render()) { updateLabels(); dirty = false; if (!ready) { ready = true; onReady(); } }
    }
    drawFx(dt);
    if (PROBE) probe.cost.push(performance.now() - c0);
    if (TRACE) trace[trace.length - 1][4] = performance.now() - c0;
  }
  const busyZoomOut = () => false;
  function onReady() {
    window.__islandReady = true;
    body.className = 'island' + (smallMQ.matches ? ' small-screen' : '') + (tall() ? ' tall' : '');
    loadPacks().then(() => loadUnder().catch(() => {}));
    const sec = location.hash.slice(1);
    if (['projects', 'services', 'about', 'contact'].includes(sec)) setTimeout(() => activate(sec), 300);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf) { last = performance.now(); dirty = true; raf = requestAnimationFrame(frame); }
  });

  setMode('island');
  resize();
  loadStill().then(() => { dirty = true; raf = requestAnimationFrame(frame); }).catch((e) => { console.error(e); body.className = 'plain'; });
  window.__island = {
    activate, dive, surface, closePanel,
    setPos: (p) => { hold = true; cancelTweens('home'); cancelTweens('teaser'); target = p; touch(); },
    hold: (v = true) => { hold = v; if (v) { cancelTweens('home'); cancelTweens('teaser'); } },
    state: () => ({ pos, target, mode, loaded: loadedMax + 1, wanted: N, packs: packsDone, packsTotal: SET.packs.length, sm, uploads, holds, bitmaps: bitmaps.filter(Boolean).length, view: { ...view }, canvas: [canvas.width, canvas.height] }),
    spotScreen: (id) => toScreen(spotPos(id).p),
    trace: () => trace,
    probe: () => ({ rec: probe.rec, frames: frameTimes, cost: probe.cost, up: probe.up }),
    probeReset: () => { probe.rec.length = 0; probe.cost.length = 0; probe.up.length = 0; frameTimes.length = 0; uploads = 0; holds = 0; },
  };
}
