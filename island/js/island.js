// Camper Island prototype: pre-rendered orbit frames, drag to spin, depth parallax in WebGL.
import { TRACK } from './track-data.js';

const body = document.body;
if (body.className !== 'booting') {
  window.__islandReady = true; // plain mode (no WebGL or ?plain)
} else {
  try { boot(); } catch (err) { console.error(err); body.className = 'plain'; }
}

function boot() {
  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceMQ.matches;
  const smallMQ = matchMedia('(max-width: 760px)');
  const phoneFrames = smallMQ.matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse) document.querySelector('.hint-text').textContent = 'drag to rotate, tap anything';

  const N = TRACK.n; // frames in the orbit (75)
  const LAST = N - 1;
  const FRAME_DIR = phoneFrames ? 'media/frames/m/' : 'media/frames/d/';
  const STEP = phoneFrames ? 2 : 1; // phones load every other frame
  const pad = (i) => String(i).padStart(3, '0');
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeIn = (t) => t * t * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- WebGL ----------
  const stage = document.getElementById('stage');
  const canvas = document.createElement('canvas');
  stage.appendChild(canvas);
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) throw new Error('no webgl');
  const vs = 'attribute vec2 p; varying vec2 vS; void main(){ vS = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
  const fs = `precision mediump float;
    varying vec2 vS;
    uniform sampler2D uA, uB, uDA, uDB;
    uniform float uMix, uStrength, uFade;
    uniform vec2 uC, uS, uPar;
    void main(){
      vec2 s = vec2(vS.x, 1.0 - vS.y);
      vec2 uv = uC + (s - 0.5) * uS;
      float d = mix(texture2D(uDA, uv).r, texture2D(uDB, uv).r, uMix);
      vec2 uv2 = uv + uPar * (d - 0.45) * uStrength;
      vec3 col = mix(texture2D(uA, uv2).rgb, texture2D(uB, uv2).rgb, uMix);
      float a = 1.0;
      if (uFade > 0.0) {
        a = smoothstep(0.0, uFade, uv.y) * (1.0 - smoothstep(1.0 - uFade * 0.6, 1.0, uv.y));
        a *= smoothstep(0.0, 0.015, uv.x) * (1.0 - smoothstep(0.985, 1.0, uv.x));
      }
      gl_FragColor = vec4(col, a);
    }`;
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; for (const n of ['uA', 'uB', 'uDA', 'uDB', 'uMix', 'uStrength', 'uFade', 'uC', 'uS', 'uPar']) U[n] = gl.getUniformLocation(prog, n);
  gl.uniform1i(U.uA, 0); gl.uniform1i(U.uB, 1); gl.uniform1i(U.uDA, 2); gl.uniform1i(U.uDB, 3);
  function mkTex() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([200, 160, 160]));
    return t;
  }
  // two slots for colour frames, two for depth; each remembers which key it holds
  const slots = [{ t: mkTex(), key: null }, { t: mkTex(), key: null }];
  const dslots = [{ t: mkTex(), key: null }, { t: mkTex(), key: null }];
  function bindPair(pool, unitBase, keyA, imgA, keyB, imgB) {
    // make sure keyA and keyB are each in a slot, reusing what is already uploaded
    let sa = pool.find((s) => s.key === keyA);
    let sb = pool.find((s) => s.key === keyB && s !== sa);
    if (!sa) { sa = pool.find((s) => s !== sb); upload(sa, keyA, imgA); }
    if (keyB === keyA) sb = sa;
    else if (!sb) { sb = pool.find((s) => s !== sa); upload(sb, keyB, imgB); }
    gl.activeTexture(gl.TEXTURE0 + unitBase); gl.bindTexture(gl.TEXTURE_2D, sa.t);
    gl.activeTexture(gl.TEXTURE0 + unitBase + 1); gl.bindTexture(gl.TEXTURE_2D, sb.t);
  }
  function upload(slot, key, img) {
    gl.bindTexture(gl.TEXTURE_2D, slot.t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    slot.key = key;
  }

  // ---------- loading ----------
  const frames = new Array(N).fill(null); // {img, depth} once both are decoded
  const wanted = []; for (let i = 0; i < N; i += STEP) wanted.push(i); if (wanted[wanted.length - 1] !== LAST) wanted.push(LAST);
  // coarse to fine order, so a rough spin works early
  const order = []; const seen = new Set();
  for (let div = 1; div <= 128 && order.length < wanted.length; div *= 2) {
    for (let k = 0; k <= div; k++) { const w = wanted[Math.round((k / div) * (wanted.length - 1))]; if (!seen.has(w)) { seen.add(w); order.push(w); } }
  }
  for (const w of wanted) if (!seen.has(w)) order.push(w);
  function loadImg(src) { return new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.onload = () => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => res(im)); im.onerror = rej; im.src = src; }); }
  let loadedCount = 0;
  const progress = document.getElementById('progress');
  async function loadFrame(i) {
    const [img, depth] = await Promise.all([loadImg(FRAME_DIR + pad(i) + '.webp'), loadImg('media/depth/' + pad(i) + '.webp')]);
    frames[i] = { img, depth }; loadedCount++;
    const pct = Math.round((loadedCount / wanted.length) * 100);
    progress.firstElementChild.textContent = `Loading the spin ${pct}%`;
    progress.classList.toggle('done', loadedCount >= wanted.length);
    dirty = true;
  }
  let under = null;
  function loadUnder() {
    if (!under) under = Promise.all([loadImg(phoneFrames ? 'media/underwater-m.webp' : 'media/underwater.webp'), loadImg('media/underwater-depth.webp')]).then(([img, depth]) => { underData = { img, depth }; dirty = true; return underData; });
    return under;
  }
  async function loadAll() {
    const queue = order.slice(1); let active = 0;
    await new Promise((done) => {
      const next = () => {
        if (!queue.length && active === 0) return done();
        while (active < 4 && queue.length) {
          const i = queue.shift(); active++;
          loadFrame(i).catch(() => {}).finally(() => { active--; next(); });
        }
      };
      next();
    });
    loadUnder();
  }
  function nearestLoaded(pos) {
    let a = Math.floor(pos), b = Math.ceil(pos);
    while (a > 0 && !frames[a]) a--;
    while (b < LAST && !frames[b]) b++;
    if (!frames[a]) a = b; if (!frames[b]) b = a;
    return [a, b];
  }

  // ---------- state ----------
  let mode = 'island';
  let pos = 0; // fractional frame index
  let vel = 0; // frames per second, after a drag
  let dragging = false;
  let autoplay = !reduced;
  let phase = 0, dir = 1;
  let idleTimer = 0;
  const view = { cx: 0.5, cy: 0.5, z: 1 };
  const par = { x: 0, y: 0, tx: 0, ty: 0 };
  let dirty = true, busy = false, hold = false;
  let underData = null;
  let W = innerWidth, H = innerHeight;
  const tall = () => W / H < 0.9;

  function visible() { // visible fraction of the image at zoom 1
    const va = W / H, ia = 16 / 9;
    if (tall()) { const sx = mode === 'under' ? 0.5 : 0.76; return { sx, sy: (sx * ia) / va }; }
    return va >= ia ? { sx: 1, sy: ia / va } : { sx: va / ia, sy: 1 };
  }
  function islandX(p) { const i = clamp(Math.round(p), 0, LAST); return TRACK.islandX[i]; }
  function homeView() {
    if (mode === 'under') return { cx: tall() ? 0.43 : 0.5, cy: tall() ? 0.56 : 0.5, z: 1 };
    return { cx: tall() ? islandX(pos) : 0.5, cy: tall() ? 0.52 : 0.5, z: 1 };
  }
  let focus = null; // {cx,cy,z} when a panel is open
  function effective() {
    const v = visible();
    const sx = v.sx / view.z, sy = v.sy / view.z;
    let cx = view.cx, cy = view.cy;
    if (!tall()) { // keep the window inside the image on wide screens
      cx = sx < 1 ? clamp(cx, sx / 2, 1 - sx / 2) : 0.5;
      cy = sy < 1 ? clamp(cy, sy / 2, 1 - sy / 2) : 0.5;
    }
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
    projects: { d: [-60, -130], m: [-62, -92] },
    contact: { d: [70, -95], m: [56, -64] },
    services: { d: [-120, 0], m: [-8, 62] },
    about: { d: [90, -40], m: [58, 26] },
    dive: { d: [-10, 80], m: [-36, 62] },
    'cap-homeschool': { d: [0, 44], m: [0, 40] },
    'cap-stanza': { d: [0, 44], m: [0, 40] },
    'cap-apg': { d: [0, 44], m: [0, 40] },
  };
  const BEST_FRAME = { services: 8 };
  const spots = {};
  const svg = document.getElementById('leaders'); const NS = 'http://www.w3.org/2000/svg';
  document.querySelectorAll('[data-hotspot]').forEach((el) => {
    const id = el.dataset.hotspot;
    const line = document.createElementNS(NS, 'line'); const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('r', '4');
    svg.append(line, dot);
    spots[id] = { id, el, line, dot, mode: el.dataset.mode };
    el.addEventListener('click', () => activate(id));
    el.addEventListener('mouseenter', () => { el.classList.add('is-hot'); pauseAuto(); });
    el.addEventListener('mouseleave', () => el.classList.remove('is-hot'));
    el.addEventListener('focus', pauseAuto);
  });
  function spotPos(id, p = pos) {
    if (UNDER_SPOTS[id]) return { p: UNDER_SPOTS[id].p, vis: true };
    const t = TRACK.hotspots[id]; const a = Math.floor(clamp(p, 0, LAST)), b = Math.min(LAST, a + 1), f = clamp(p, 0, LAST) - a;
    return { p: [lerp(t.pts[a][0], t.pts[b][0], f), lerp(t.pts[a][1], t.pts[b][1], f)], vis: !!t.vis[Math.round(clamp(p, 0, LAST))] };
  }
  let frameNo = 0;
  function updateLabels() {
    const e = effective(); const small = smallMQ.matches;
    const pk = (par.x * 0.25 * 0.012) / e.sx * W; // approximate parallax shift for objects in front
    for (const id in spots) {
      const s = spots[id];
      if (s.mode !== mode) { s.el.hidden = true; s.line.style.display = s.dot.style.display = 'none'; continue; }
      const sp = spotPos(id);
      let [ax, ay] = toScreen(sp.p, e); ax -= pk;
      s.el.hidden = false;
      if (!s.size || frameNo % 90 === 0) s.size = [s.el.offsetWidth, s.el.offsetHeight];
      const o = OFF[id][small ? 'm' : 'd'];
      let lx = ax + o[0], ly = ay + o[1];
      const mx = s.size[0] / 2 + 10, my = s.size[1] / 2 + 8;
      lx = clamp(lx, mx, W - mx); ly = clamp(ly, my + 70, H - my - 74);
      s.el.style.transform = `translate(${Math.round(lx - s.size[0] / 2)}px, ${Math.round(ly - s.size[1] / 2)}px)`;
      const off = ax < -20 || ax > W + 20 || ay < -20 || ay > H + 20;
      const hidden = !sp.vis || off;
      s.el.hidden = hidden;
      s.line.style.display = s.dot.style.display = hidden ? 'none' : '';
      if (!hidden) {
        s.line.setAttribute('x1', ax); s.line.setAttribute('y1', ay); s.line.setAttribute('x2', lx); s.line.setAttribute('y2', ly);
        s.dot.setAttribute('cx', ax); s.dot.setAttribute('cy', ay);
      }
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

  // ---------- tweens ----------
  const tweens = [];
  function tween(dur, fn, ez = ease) {
    return new Promise((res) => {
      if (reduced || dur <= 0) { fn(1); dirty = true; res(); return; }
      tweens.push({ t0: performance.now(), dur, fn, res, ez });
    });
  }
  function runTweens(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i]; const k = Math.min(1, (now - tw.t0) / tw.dur);
      tw.fn(tw.ez(k)); dirty = true;
      if (k >= 1) { tweens.splice(i, 1); tw.res(); }
    }
  }
  function viewTo(t, dur = 900, ez = ease) {
    const s = { ...view };
    return tween(dur, (k) => { view.cx = lerp(s.cx, t.cx, k); view.cy = lerp(s.cy, t.cy, k); view.z = lerp(s.z, t.z, k); }, ez);
  }
  function spinTo(target, dur = 900) {
    const s = pos; return tween(dur, (k) => { pos = lerp(s, target, k); });
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));

  // ---------- autoplay ----------
  function pauseAuto() { autoplay = false; clearTimeout(idleTimer); idleTimer = setTimeout(resumeAuto, 6000); }
  function resumeAuto() {
    if (hold) return;
    if (reduced || panelOpen() || busy || mode !== 'island' || dragging) { idleTimer = setTimeout(resumeAuto, 4000); return; }
    phase = Math.acos(clamp(1 - (2 * pos) / LAST, -1, 1));
    if (dir < 0) phase = 2 * Math.PI - phase;
    autoplay = true;
  }

  // ---------- input ----------
  let down = null, lastX = 0, lastT = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (busy) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now() }; lastX = e.clientX; lastT = down.t;
    dragging = mode === 'island'; vel = 0; pauseAuto();
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      par.tx = (e.clientX / W) * 2 - 1; par.ty = (e.clientY / H) * 2 - 1;
      if (!down) { const id = hitTest(e.clientX, e.clientY); stage.classList.toggle('hovering', !!id); for (const k in spots) spots[k].el.classList.toggle('is-hot', k === id); }
    }
    if (!down || !dragging) return;
    const now = performance.now(); const dx = e.clientX - lastX;
    const k = (-(LAST) * 1.15) / Math.max(W, 360);
    let d = dx * k;
    if (pos < 0 || pos > LAST) d *= 0.35; // rubber band at the ends
    pos += d;
    const dt = Math.max(1, now - lastT) / 1000; vel = lerp(vel, d / dt, 0.5);
    if (Math.abs(d) > 0.001) dir = Math.sign(d);
    lastX = e.clientX; lastT = now; dirty = true;
  });
  const endDrag = (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
    down = null; dragging = false;
    if (performance.now() - lastT > 80) vel = 0;
    if (moved < 7 && dt < 600) {
      vel = 0;
      const id = hitTest(e.clientX, e.clientY);
      if (id) activate(id); else if (panelOpen()) closePanel();
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => { par.tx = 0; par.ty = 0; stage.classList.remove('hovering'); });
  addEventListener('deviceorientation', (e) => {
    if (e.gamma == null) return;
    par.tx = clamp(e.gamma / 25, -1, 1); par.ty = clamp((e.beta - 45) / 25, -1, 1);
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePanel();
    if (mode === 'island' && !panelOpen() && document.activeElement === document.body) {
      if (e.key === 'ArrowLeft') { pauseAuto(); spinTo(clamp(pos - 8, 0, LAST), 500); }
      if (e.key === 'ArrowRight') { pauseAuto(); spinTo(clamp(pos + 8, 0, LAST), 500); }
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
    autoplay = false; clearTimeout(idleTimer);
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
    pauseAuto();
  }
  document.getElementById('panel-close').addEventListener('click', () => closePanel());

  async function activate(id) {
    if (busy) return;
    if (id === 'dive') return dive();
    if (UNDER_SPOTS[id]) {
      showSection('projects', UNDER_SPOTS[id].card);
      viewTo(focusView(UNDER_SPOTS[id].hit), 900);
      return;
    }
    if (mode === 'under') { showSection(id); return; }
    busy = true; autoplay = false; vel = 0; clearTimeout(idleTimer);
    if (!spotPos(id).vis) await spinTo(BEST_FRAME[id] ?? 0, 1100);
    showSection(id);
    // the panel needs a frame to lay out before we read its size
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
    for (const s of dslots) s.key = null;
    document.querySelector('meta[name="theme-color"]').setAttribute('content', m === 'island' ? '#f3b6a4' : '#0c4e6c');
    dirty = true;
  }
  async function dive() {
    if (busy) return; busy = true; closePanel(false); autoplay = false; vel = 0; clearTimeout(idleTimer);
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
    body.classList.remove('moving'); busy = false; pauseAuto();
    spots.dive.el.focus({ preventScroll: true });
  }
  document.getElementById('surface-btn').addEventListener('click', surface);

  // ---------- bubbles and particles (2D overlay) ----------
  const fx = document.getElementById('fx'); const fctx = fx.getContext('2d');
  let bubbles = [];
  function seedBubbles() {
    const n = smallMQ.matches ? 26 : 48; bubbles = [];
    for (let i = 0; i < n; i++) bubbles.push(newBubble(true));
  }
  function newBubble(anywhere, fast) {
    return { x: Math.random() * W, y: anywhere ? Math.random() * H : H + 20, r: 1 + Math.random() * (fast ? 7 : 3.2), v: (fast ? 260 : 18) + Math.random() * (fast ? 260 : 30), w: Math.random() * 6.28, fast, life: fast ? 1.2 + Math.random() * 0.5 : 1 };
  }
  function burst(down) {
    if (reduced) return;
    for (let i = 0; i < 70; i++) { const b = newBubble(false, true); if (!down) b.y = H * (0.6 + Math.random() * 0.5); bubbles.push(b); }
  }
  function drawFx(dt) {
    fctx.clearRect(0, 0, fx.width, fx.height);
    if (!bubbles.length) return;
    const s = fx.width / W;
    fctx.save(); fctx.scale(s, s);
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
  let lastKey = '';
  function render() {
    const e = effective();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    let mix = 0;
    if (mode === 'island') {
      const [a, b] = nearestLoaded(clamp(pos, 0, LAST));
      if (!frames[a]) return false;
      mix = b > a ? clamp((clamp(pos, 0, LAST) - a) / (b - a), 0, 1) : 0;
      bindPair(slots, 0, 'f' + a, frames[a].img, 'f' + b, frames[b].img);
      bindPair(dslots, 2, 'd' + a, frames[a].depth, 'd' + b, frames[b].depth);
    } else {
      if (!underData) return false;
      bindPair(slots, 0, 'u', underData.img, 'u', underData.img);
      bindPair(dslots, 2, 'ud', underData.depth, 'ud', underData.depth);
    }
    gl.uniform1f(U.uMix, mix);
    gl.uniform1f(U.uStrength, reduced ? 0 : (smallMQ.matches ? 0.009 : 0.014));
    gl.uniform1f(U.uFade, tall() ? 0.16 : 0);
    gl.uniform2f(U.uC, e.cx, e.cy); gl.uniform2f(U.uS, e.sx, e.sy);
    gl.uniform2f(U.uPar, par.x, par.y * 0.6);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
  function resize() {
    W = innerWidth; H = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    fx.width = Math.round(W * Math.min(devicePixelRatio || 1, 2)); fx.height = Math.round(H * Math.min(devicePixelRatio || 1, 2));
    body.classList.toggle('small-screen', smallMQ.matches);
    body.classList.toggle('tall', tall());
    if (!panelOpen() && !busy) Object.assign(view, homeView());
    seedBubbles(); dirty = true;
  }
  addEventListener('resize', resize);
  reduceMQ.addEventListener?.('change', (e) => { reduced = e.matches; if (reduced) autoplay = false; dirty = true; });

  let raf = 0, last = performance.now(), ready = false;
  const PERIOD = 26; // seconds for a full there-and-back spin
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; frameNo++;
    runTweens(now);
    if (mode === 'island' && !busy && !dragging) {
      if (autoplay && !reduced) {
        phase = (phase + (dt * 2 * Math.PI) / PERIOD) % (2 * Math.PI);
        dir = phase < Math.PI ? 1 : -1;
        pos = (LAST * (1 - Math.cos(phase))) / 2; dirty = true;
      } else if (Math.abs(vel) > 0.05) {
        pos += vel * dt; vel *= Math.exp(-dt * 3.2); dirty = true;
      }
      if (pos < 0 || pos > LAST) { const tgt = clamp(pos, 0, LAST); pos = lerp(pos, tgt, Math.min(1, dt * 12)); vel *= 0.5; if (Math.abs(pos - tgt) < 0.01) pos = tgt; dirty = true; }
      if (tall() && !panelOpen()) { const hx = islandX(pos); if (Math.abs(view.cx - hx) > 0.0005) { view.cx = lerp(view.cx, hx, Math.min(1, dt * 3)); dirty = true; } }
    }
    if (mode === 'under' && !reduced && !down && par.tx === 0 && !coarse) {
      // gentle idle sway underwater
      par.tx = 0; par.x = lerp(par.x, Math.sin(now / 3200) * 0.5, Math.min(1, dt * 2)); dirty = true;
    } else {
      const tx = reduced ? 0 : par.tx, ty = reduced ? 0 : par.ty;
      if (Math.abs(par.x - tx) > 0.001 || Math.abs(par.y - ty) > 0.001) {
        par.x = lerp(par.x, tx, Math.min(1, dt * 3)); par.y = lerp(par.y, ty, Math.min(1, dt * 3)); dirty = true;
      }
    }
    if (dirty) {
      if (render()) { updateLabels(); dirty = false; if (!ready) { ready = true; onReady(); } }
    }
    drawFx(dt);
  }
  function onReady() {
    window.__islandReady = true;
    body.className = 'island' + (smallMQ.matches ? ' small-screen' : '') + (tall() ? ' tall' : '');
    loadAll();
    const sec = location.hash.slice(1);
    if (['projects', 'services', 'about', 'contact'].includes(sec)) setTimeout(() => activate(sec), 300);
    if (!reduced) { autoplay = false; idleTimer = setTimeout(resumeAuto, 2500); }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf) { last = performance.now(); dirty = true; raf = requestAnimationFrame(frame); }
  });

  setMode('island');
  resize();
  loadFrame(0).then(() => { raf = requestAnimationFrame(frame); }).catch((e) => { console.error(e); body.className = 'plain'; });
  window.__island = {
    activate, dive, surface, closePanel,
    setPos: (p) => { autoplay = false; clearTimeout(idleTimer); pos = p; dirty = true; },
    hold: (v = true) => { hold = v; if (v) { autoplay = false; clearTimeout(idleTimer); } },
    state: () => ({ pos, mode, loaded: loadedCount, wanted: wanted.length, view: { ...view } }),
    spotScreen: (id) => toScreen(spotPos(id).p),
  };
}
