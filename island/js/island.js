// Camper Island prototype. Everything is built in code with three.js, no external models.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const body = document.body;
if (body.className !== 'booting') {
  // Plain mode was chosen (no WebGL or ?plain). Nothing to build.
  window.__islandReady = true;
} else {
  try { boot(); } catch (err) { console.error(err); body.className = 'plain'; }
}

function boot() {
  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceMQ.matches;
  const small = matchMedia('(max-width: 760px)');
  const lite = small.matches || matchMedia('(pointer: coarse)').matches;
  if (lite) document.querySelector('.hint-text').textContent = 'drag to rotate, tap anything';

  // ---------- helpers ----------
  let seed = 7;
  const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rr = (a, b) => a + (b - a) * rand();
  const hash3 = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const clay = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0, flatShading: true, ...o });
  const smooth = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
  function mesh(geo, mat, parent, x = 0, y = 0, z = 0, o = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (o.rx) m.rotation.x = o.rx; if (o.ry) m.rotation.y = o.ry; if (o.rz) m.rotation.z = o.rz;
    if (o.s) Array.isArray(o.s) ? m.scale.set(...o.s) : m.scale.setScalar(o.s);
    m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false;
    if (parent) parent.add(m);
    return m;
  }
  function glowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,0.75)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const glowTex = glowTexture();
  const glowSprite = (color, size, opacity = 0.9) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    s.scale.setScalar(size); return s;
  };

  // ---------- renderer ----------
  const stage = document.getElementById('stage');
  const renderer = new THREE.WebGLRenderer({ antialias: !lite || devicePixelRatio < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, lite ? 1.5 : 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(renderer.domElement);
  if (!lite) document.querySelector('.tiltshift').classList.add('on');

  const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  controls.rotateSpeed = 0.6; controls.zoomSpeed = 0.6;
  controls.autoRotate = !reduced; controls.autoRotateSpeed = 0.35;

  // ============================================================
  // ISLAND SCENE
  // ============================================================
  const scene = new THREE.Scene();
  const HORIZON = new THREE.Color('#f4b9a6');
  scene.fog = new THREE.Fog(HORIZON, 40, 120);
  const WATER_Y = -1.6;

  // sky dome
  const sky = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {},
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        float h = vP.y;
        vec3 low = vec3(0.98,0.74,0.62);
        vec3 pink = vec3(0.93,0.62,0.68);
        vec3 lav = vec3(0.68,0.69,0.85);
        vec3 top = vec3(0.47,0.58,0.80);
        vec3 c = mix(low, pink, smoothstep(0.0, 0.12, h));
        c = mix(c, lav, smoothstep(0.10, 0.35, h));
        c = mix(c, top, smoothstep(0.35, 0.9, h));
        c = mix(vec3(0.96,0.72,0.64), c, smoothstep(-0.05, 0.0, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // clouds
  const cloudMat = new THREE.MeshLambertMaterial({ color: '#f9b9a8', emissive: '#e88a8f', emissiveIntensity: 0.45, flatShading: true, fog: false });
  const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 9; i++) {
    const ang = rr(0, Math.PI * 2), dist = rr(85, 130), cy = rr(8, 30);
    const cg = new THREE.Group(); cg.position.set(Math.cos(ang) * dist, cy, Math.sin(ang) * dist); cg.lookAt(0, cy, 0);
    const n = 5 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const s = rr(3.5, 7.5);
      mesh(cloudGeo, cloudMat, cg, rr(-9, 9), rr(-1, 1.5), rr(-2, 2), { s: [s * 1.5, s * 0.55, s], cast: false, receive: false });
    }
    scene.add(cg);
  }
  const sunGlow = glowSprite('#ffd2a0', 34, 0.4); sunGlow.position.set(-120, 7, -60); scene.add(sunGlow);

  // lights
  const hemi = new THREE.HemisphereLight('#ffe1d2', '#3d8a92', 1.7); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffc39a', 2.6);
  sun.position.set(-14, 20, 12);
  if (!lite) {
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 70 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  }
  scene.add(sun);
  const rim = new THREE.DirectionalLight('#c9b8ff', 0.6); rim.position.set(12, 6, -16); scene.add(rim);

  // water
  const waterUniforms = { uTime: { value: 0 } };
  const seg = lite ? 70 : 130;
  const waterGeo = new THREE.PlaneGeometry(240, 240, seg, seg);
  const waterMat = new THREE.MeshStandardMaterial({ color: '#2aa7b2', roughness: 0.22, metalness: 0.05, flatShading: true });
  waterMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterUniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 wpos = modelMatrix * vec4(transformed, 1.0);
      float fall = 1.0 - smoothstep(30.0, 90.0, length(wpos.xz));
      transformed.z += (sin(wpos.x * 0.38 + uTime * 0.9) * 0.13 + sin(wpos.z * 0.52 + uTime * 1.25) * 0.10 + sin((wpos.x + wpos.z) * 0.95 + uTime * 1.8) * 0.045) * (0.35 + 0.65 * fall);`);
  };
  const water = mesh(waterGeo, waterMat, scene, 0, WATER_Y, 0, { rx: -Math.PI / 2, cast: false });
  // foam ring around the island
  const foam = mesh(new THREE.RingGeometry(5.9, 7.4, 48, 1), new THREE.MeshBasicMaterial({ color: '#e9fbff', transparent: true, opacity: 0.35, depthWrite: false }), scene, 0, WATER_Y + 0.12, 0, { rx: -Math.PI / 2, cast: false, receive: false });

  // sparkles on the water
  const spN = lite ? 80 : 180, spPos = new Float32Array(spN * 3);
  for (let i = 0; i < spN; i++) { const a = rr(0, 6.283), d = rr(8, 45); spPos[i * 3] = Math.cos(a) * d; spPos[i * 3 + 1] = WATER_Y + 0.2; spPos[i * 3 + 2] = Math.sin(a) * d; }
  const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  const sparkles = new THREE.Points(spGeo, new THREE.PointsMaterial({ map: glowTex, color: '#ffd9c8', size: 0.55, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(sparkles);

  const island = new THREE.Group(); scene.add(island);
  const solids = []; // meshes that can hide a label

  // rock body
  const rockGeo = new THREE.CylinderGeometry(6.2, 4.4, 3.8, 20, 4);
  {
    const p = rockGeo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = hash3(Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100);
      const r = Math.hypot(v.x, v.z);
      if (r > 0.01) { const k = 1 + n * 0.1; v.x *= k; v.z *= k; }
      if (v.y < 1.89 && v.y > -1.89) v.y += (n - 0.5) * 0.5;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    rockGeo.computeVertexNormals();
  }
  const rock = mesh(rockGeo, clay('#a08672'), island, 0, -1.9, 0); solids.push(rock);
  const rock2 = mesh(new THREE.CylinderGeometry(5.2, 3.2, 2.2, 14, 2), clay('#8d7563'), island, 0, -4.4, 0, { cast: false });
  const soil = mesh(new THREE.CylinderGeometry(6.05, 6.1, 0.3, 24, 1), clay('#d6bd8f'), island, 0, 0.05, 0); solids.push(soil);
  // waterline boulders
  const boulderGeo = new THREE.DodecahedronGeometry(1, 0);
  const boulderMat = clay('#9a8170');
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rr(-0.15, 0.15); const d = rr(5.6, 6.6);
    mesh(boulderGeo, boulderMat, island, Math.cos(a) * d, WATER_Y + rr(-0.2, 0.4), Math.sin(a) * d, { s: [rr(0.6, 1.3), rr(0.5, 0.9), rr(0.6, 1.2)], ry: rr(0, 3) });
  }

  // footprints to keep clear of plants
  const keepClear = [
    { x: -1.4, z: -1.1, r: 2.6 }, { x: 1.9, z: 1.4, r: 1.7 }, { x: 4.3, z: -1.0, r: 0.7 },
    { x: -4.2, z: 3.2, r: 0.9 }, { x: 4.6, z: 2.8, r: 1.2 },
  ];
  const isClear = (x, z, pad = 0) => keepClear.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + pad);

  // ---- camper ----
  const camper = new THREE.Group(); camper.position.set(-1.4, 0, -1.1); camper.rotation.y = 0.22; island.add(camper);
  {
    const cream = smooth('#f4ead3', { roughness: 0.55 });
    const teal = smooth('#7fb5ad', { roughness: 0.6 });
    const dark = smooth('#3b3a40', { roughness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: '#6b4a32', emissive: '#ffb469', emissiveIntensity: 0.55, roughness: 0.4 });
    const bodyM = mesh(new RoundedBoxGeometry(3.7, 1.95, 1.75, 5, 0.5), cream, camper, 0, 1.55, 0); solids.push(bodyM);
    mesh(new RoundedBoxGeometry(3.72, 0.3, 1.77, 3, 0.12), teal, camper, 0, 0.72, 0);
    mesh(new THREE.BoxGeometry(3.4, 0.12, 1.77), teal, camper, 0, 1.25, 0.0, { s: [1, 1, 1.002] });
    for (const z of [0.83, -0.83]) {
      mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 18), dark, camper, 0.25, 0.42, z * 1.02, { rx: Math.PI / 2 });
      mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 12), smooth('#cfcfd4'), camper, 0.25, 0.42, z * 1.04, { rx: Math.PI / 2 });
    }
    // windows on the front side (+z) and back side (-z)
    for (const side of [1, -1]) {
      const z = side * 0.885;
      for (const x of [-1.05, 1.0]) {
        mesh(new RoundedBoxGeometry(0.95, 0.62, 0.05, 2, 0.08), teal, camper, x, 1.78, z);
        mesh(new RoundedBoxGeometry(0.8, 0.48, 0.05, 2, 0.06), glass, camper, x, 1.78, z + side * 0.02, { cast: false });
      }
    }
    // door
    mesh(new RoundedBoxGeometry(0.62, 1.15, 0.05, 2, 0.06), smooth('#ece0c4'), camper, 0.0, 1.3, 0.9);
    mesh(new RoundedBoxGeometry(0.36, 0.28, 0.05, 2, 0.05), glass, camper, 0.0, 1.62, 0.92, { cast: false });
    mesh(new THREE.SphereGeometry(0.04, 8, 6), smooth('#c9a86a'), camper, 0.22, 1.25, 0.94);
    mesh(new THREE.BoxGeometry(0.7, 0.08, 0.4), smooth('#7d6a58'), camper, 0.0, 0.45, 1.05);
    // front wraparound window
    mesh(new RoundedBoxGeometry(0.05, 0.5, 1.15, 2, 0.06), glass, camper, 1.86, 1.8, 0, { cast: false });
    // roof vent and hitch
    mesh(new RoundedBoxGeometry(0.85, 0.26, 0.62, 2, 0.08), smooth('#9cc3bf'), camper, -0.3, 2.6, 0);
    mesh(new THREE.BoxGeometry(1.1, 0.1, 0.1), dark, camper, 2.35, 0.6, 0);
    mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), dark, camper, 2.75, 0.3, 0);
    // warm light spilling out of the windows
    if (!lite) { const pl = new THREE.PointLight('#ffb56b', 2, 4, 2); pl.position.set(0, 1.7, 1.5); camper.add(pl); }
  }

  // ---- palms ----
  const palmTops = [];
  const frondGeo = (() => {
    const s = new THREE.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(0.42, 1.0, 0.05, 2.5); s.quadraticCurveTo(-0.42, 1.0, 0, 0);
    const g = new THREE.ShapeGeometry(s, 6); g.rotateX(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setY(i, p.getY(i) - 0.11 * z * z + Math.abs(p.getX(i)) * 0.25); }
    g.computeVertexNormals(); return g;
  })();
  function palm(x, z, h, leanX, leanZ) {
    const g = new THREE.Group(); g.position.set(x, 0, z); island.add(g);
    const n = 8, pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n; pts.push(new THREE.Vector3(leanX * t * t, t * h, leanZ * t * t)); }
    const bark = [clay('#9c7653'), clay('#86643f')];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[i + 1], len = a.distanceTo(b), r = 0.2 - i * 0.012;
      const seg = mesh(new THREE.CylinderGeometry(r * 0.92, r, len * 1.05, 7), bark[i % 2], g);
      seg.position.copy(a).add(b).multiplyScalar(0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
    const top = pts[n].clone();
    const greens = [clay('#5d8f3c', { side: THREE.DoubleSide }), clay('#6f9e45', { side: THREE.DoubleSide }), clay('#4f7f35', { side: THREE.DoubleSide })];
    for (let i = 0; i < 9; i++) {
      const f = mesh(frondGeo, greens[i % 3], g, top.x, top.y, top.z);
      f.rotation.order = 'YXZ'; f.rotation.y = (i / 9) * Math.PI * 2 + rr(-0.2, 0.2); f.rotation.x = rr(0.15, 0.45);
      f.scale.setScalar(rr(0.9, 1.15));
    }
    const nut = clay('#6b4a2c');
    for (let i = 0; i < 3; i++) mesh(new THREE.SphereGeometry(0.13, 8, 6), nut, g, top.x + Math.cos(i * 2.1) * 0.18, top.y - 0.2, top.z + Math.sin(i * 2.1) * 0.18);
    g.updateMatrixWorld(true);
    palmTops.push(g.localToWorld(pts[5].clone().add(new THREE.Vector3(0, 0.1, 0))));
    keepClear.push({ x, z, r: 0.5 });
    return g;
  }
  island.updateMatrixWorld(true);
  palm(-4.3, -1.6, 5.2, -0.4, 0.2);
  palm(-0.9, -4.1, 6.0, 0.2, -0.5);
  palm(2.4, -3.3, 4.8, 0.6, -0.1);

  // ---- string lights ----
  const bulbs = [];
  {
    island.updateMatrixWorld(true);
    const cTL = camper.localToWorld(new THREE.Vector3(-1.75, 2.45, 0.7));
    const cTR = camper.localToWorld(new THREE.Vector3(1.75, 2.45, 0.7));
    const cBR = camper.localToWorld(new THREE.Vector3(1.6, 2.45, -0.7));
    const spans = [[palmTops[0], cTL], [cTL, cTR], [cTR, palmTops[2]], [palmTops[1], cBR]];
    const wire = new THREE.MeshBasicMaterial({ color: '#3a2e2a' });
    const bulbM = new THREE.MeshBasicMaterial({ color: '#ffe3ad' });
    const bulbGeo = new THREE.SphereGeometry(0.065, 8, 6);
    for (const [a, b] of spans) {
      const mid = a.clone().add(b).multiplyScalar(0.5); mid.y -= a.distanceTo(b) * 0.12;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.014, 4), wire); scene.add(tube);
      const count = Math.max(4, Math.round(a.distanceTo(b) / 0.55));
      for (let i = 1; i < count; i++) {
        const p = curve.getPoint(i / count);
        const bm = new THREE.Mesh(bulbGeo, bulbM); bm.position.copy(p); bm.position.y -= 0.06; scene.add(bm);
        const gl = glowSprite('#ffbf6e', 0.5, 0.8); gl.position.copy(bm.position); scene.add(gl);
        bulbs.push({ s: gl, ph: rr(0, 6.28) });
      }
    }
    if (!lite) {
      const l1 = new THREE.PointLight('#ffcf8a', 6, 7, 2); l1.position.copy(cTL).add(cTR).multiplyScalar(0.5); l1.position.y -= 0.3; l1.position.z += 0.8; scene.add(l1);
    }
  }

  // ---- picnic table with laptop and mug (Projects) ----
  const table = new THREE.Group(); table.position.set(1.9, 0.2, 1.4); table.rotation.y = -0.45; island.add(table);
  const laptopScreenPos = new THREE.Vector3();
  {
    const wood = clay('#a8774f'), wood2 = clay('#946543');
    for (let i = 0; i < 4; i++) mesh(new THREE.BoxGeometry(2.1, 0.1, 0.22), i % 2 ? wood : wood2, table, 0, 0.95, -0.36 + i * 0.24);
    for (const z of [-0.78, 0.78]) {
      mesh(new THREE.BoxGeometry(2.0, 0.09, 0.34), wood2, table, 0, 0.5, z);
    }
    for (const x of [-0.75, 0.75]) {
      mesh(new THREE.BoxGeometry(0.1, 1.15, 0.1), wood, table, x, 0.47, 0.32, { rx: 0.62 });
      mesh(new THREE.BoxGeometry(0.1, 1.15, 0.1), wood, table, x, 0.47, -0.32, { rx: -0.62 });
      mesh(new THREE.BoxGeometry(0.08, 0.08, 1.8), wood2, table, x, 0.42, 0);
    }
    // laptop
    const lap = new THREE.Group(); lap.position.set(-0.15, 1.01, 0.05); lap.rotation.y = 0.15; table.add(lap);
    mesh(new THREE.BoxGeometry(0.82, 0.04, 0.55), smooth('#55596a'), lap, 0, 0.02, 0);
    const hinge = new THREE.Group(); hinge.position.set(0, 0.04, -0.26); hinge.rotation.x = -0.32; lap.add(hinge);
    mesh(new THREE.BoxGeometry(0.82, 0.55, 0.035), smooth('#55596a'), hinge, 0, 0.275, 0);
    const c = document.createElement('canvas'); c.width = 256; c.height = 170;
    const g = c.getContext('2d'); g.fillStyle = '#0f2440'; g.fillRect(0, 0, 256, 170);
    const cols = ['#7fd4ff', '#ffd27f', '#9ef0c0', '#ff9fb4', '#c9b8ff'];
    for (let i = 0; i < 11; i++) { g.fillStyle = cols[i % 5]; g.fillRect(16 + (i % 3) * 14, 14 + i * 13, 50 + ((i * 37) % 140), 6); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    mesh(new THREE.PlaneGeometry(0.74, 0.47), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), hinge, 0, 0.275, 0.02, { cast: false });
    const sg = glowSprite('#7fd0ff', 1.4, 0.45); sg.position.set(0, 0.3, 0.25); hinge.add(sg);
    if (!lite) { const pl = new THREE.PointLight('#8fd4ff', 1.6, 3, 2); pl.position.set(0, 0.35, 0.4); hinge.add(pl); }
    // mug
    mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.18, 14), smooth('#f6f1ea'), table, 0.55, 1.1, 0.2);
    mesh(new THREE.TorusGeometry(0.055, 0.017, 6, 12), smooth('#f6f1ea'), table, 0.65, 1.1, 0.2);
    table.updateMatrixWorld(true);
    laptopScreenPos.copy(hinge.localToWorld(new THREE.Vector3(0, 0.56, 0)));
  }

  // ---- mailbox (Contact) ----
  const mailbox = new THREE.Group(); mailbox.position.set(4.3, 0.2, -1.0); mailbox.rotation.y = -0.6; island.add(mailbox);
  {
    mesh(new THREE.BoxGeometry(0.15, 1.15, 0.15), clay('#8b6844'), mailbox, 0, 0.57, 0);
    const teal = smooth('#4f9294', { roughness: 0.5 });
    mesh(new THREE.BoxGeometry(0.46, 0.32, 0.8), teal, mailbox, 0, 1.3, 0);
    const half = new THREE.CylinderGeometry(0.23, 0.23, 0.8, 16, 1, false, 0, Math.PI); half.rotateX(Math.PI / 2); half.rotateZ(Math.PI / 2);
    mesh(half, teal, mailbox, 0, 1.46, 0);
    mesh(new THREE.BoxGeometry(0.03, 0.36, 0.08), smooth('#d8453a'), mailbox, 0.25, 1.55, 0.18);
    mesh(new THREE.BoxGeometry(0.03, 0.08, 0.22), smooth('#d8453a'), mailbox, 0.25, 1.7, 0.28);
    mesh(new THREE.BoxGeometry(0.44, 0.46, 0.02), smooth('#3f7d80'), mailbox, 0, 1.38, 0.41);
  }

  // ---- toolbox (Services) ----
  const toolbox = new THREE.Group(); toolbox.position.set(-4.2, 0.2, 3.2); toolbox.rotation.y = 0.5; island.add(toolbox);
  {
    mesh(new RoundedBoxGeometry(0.95, 0.5, 0.52, 2, 0.05), smooth('#7a9c94', { roughness: 0.5, metalness: 0.15 }), toolbox, 0, 0.25, 0);
    mesh(new RoundedBoxGeometry(0.99, 0.14, 0.56, 2, 0.04), smooth('#8fb3aa', { roughness: 0.5, metalness: 0.15 }), toolbox, 0, 0.55, 0);
    mesh(new THREE.TorusGeometry(0.2, 0.03, 6, 16, Math.PI), smooth('#3b3a40'), toolbox, 0, 0.62, 0);
    for (const x of [-0.3, 0.3]) mesh(new THREE.BoxGeometry(0.1, 0.12, 0.03), smooth('#c9c9cc', { metalness: 0.5 }), toolbox, x, 0.45, 0.28);
    mesh(new THREE.BoxGeometry(0.5, 0.05, 0.08), smooth('#c9c9cc', { metalness: 0.6 }), toolbox, 0.75, 0.03, 0.1, { ry: 0.6 });
  }

  // ---- dock + kayak (About Me, Dive) ----
  const dock = new THREE.Group(); dock.position.set(4.6, -0.75, 2.9); dock.rotation.y = -0.55; island.add(dock);
  const kayak = new THREE.Group();
  const dockEnd = new THREE.Vector3();
  {
    const w1 = clay('#a27a55'), w2 = clay('#8e6a48'), post = clay('#7a5a3c');
    for (let i = 0; i < 10; i++) mesh(new THREE.BoxGeometry(0.42, 0.09, 1.6), i % 2 ? w1 : w2, dock, 0.3 + i * 0.5, 0, rr(-0.03, 0.03), { ry: rr(-0.03, 0.03) });
    for (const z of [-0.7, 0.7]) mesh(new THREE.BoxGeometry(5.0, 0.12, 0.12), post, dock, 2.55, -0.12, z);
    for (const x of [0.5, 2.6, 4.9]) for (const z of [-0.82, 0.82]) mesh(new THREE.CylinderGeometry(0.11, 0.12, 2.0, 8), post, dock, x, -0.6, z);
    for (const z of [-0.82, 0.82]) mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.5, 8), post, dock, 4.9, 0.35, z);
    dock.updateMatrixWorld(true);
    dockEnd.copy(dock.localToWorld(new THREE.Vector3(4.9, 0.6, -0.82)));

    // kayak
    kayak.position.copy(dock.localToWorld(new THREE.Vector3(3.6, -0.55, 1.45))); kayak.rotation.y = dock.rotation.y + 0.08; kayak.scale.setScalar(0.8);
    scene.add(kayak);
    mesh(new THREE.SphereGeometry(1, 24, 12), smooth('#d95a40', { roughness: 0.45 }), kayak, 0, 0, 0, { s: [1.7, 0.26, 0.4] });
    mesh(new THREE.SphereGeometry(1, 16, 8), smooth('#4a2c26'), kayak, 0.1, 0.13, 0, { s: [0.5, 0.12, 0.22], cast: false });
    mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.0, 6), smooth('#3b3a40'), kayak, 0.1, 0.24, 0, { rz: Math.PI / 2, ry: 0.5 });
    for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.28, 0.02, 0.14), smooth('#f2c14e'), kayak, 0.1 + s * 0.87, 0.24, -s * 0.48, { ry: 0.5 });
  }

  // ---- plants ----
  {
    const grass = [clay('#7f9f4b'), clay('#6d8f42'), clay('#91ad57')];
    const tuftGeo = new THREE.ConeGeometry(0.07, 0.42, 4);
    const bushGeo = new THREE.IcosahedronGeometry(0.45, 0);
    const flowerGeo = new THREE.IcosahedronGeometry(0.075, 0);
    const flowerMats = [clay('#f48fb1'), clay('#ff9d7a'), clay('#ffd76e'), clay('#f6b3d0')];
    let placed = 0, tries = 0;
    while (placed < (lite ? 26 : 44) && tries < 600) {
      tries++;
      const a = rr(0, 6.283), d = Math.sqrt(rand()) * 5.6, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (!isClear(x, z, 0.2)) continue;
      placed++;
      const kind = rand();
      if (kind < 0.45) {
        for (let k = 0; k < 5; k++) mesh(tuftGeo, grass[k % 3], island, x + rr(-0.15, 0.15), 0.38, z + rr(-0.15, 0.15), { rx: rr(-0.3, 0.3), rz: rr(-0.3, 0.3), cast: false });
      } else if (kind < 0.8) {
        const b = mesh(bushGeo, grass[Math.floor(rand() * 3)], island, x, 0.35, z, { s: [rr(0.8, 1.4), rr(0.6, 0.9), rr(0.8, 1.3)] });
        const fm = flowerMats[Math.floor(rand() * 4)];
        for (let k = 0; k < 6; k++) mesh(flowerGeo, fm, island, x + rr(-0.4, 0.4), 0.55 + rr(0, 0.2), z + rr(-0.4, 0.4), { cast: false });
        b.rotation.y = rr(0, 3);
      } else {
        // agave
        const ag = clay('#7fa58a');
        for (let k = 0; k < 7; k++) { const m = mesh(new THREE.ConeGeometry(0.08, 0.7, 4), ag, island, x, 0.45, z); m.rotation.set(rr(0.4, 0.9), (k / 7) * 6.28, 0, 'YXZ'); }
      }
    }
  }

  // ---- hotspots ----
  scene.updateMatrixWorld(true);
  const hotspots = {
    projects: { group: table, anchor: laptopScreenPos.clone(), off: [70, -110], offS: [-70, -95], mode: 'island' },
    contact: { group: mailbox, anchor: mailbox.localToWorld(new THREE.Vector3(0, 1.65, 0)), off: [60, -80], offS: [55, -75], mode: 'island' },
    services: { group: toolbox, anchor: toolbox.localToWorld(new THREE.Vector3(0, 0.6, 0)), off: [-120, 10], offS: [-30, 80], mode: 'island' },
    about: { group: dock, anchor: dockEnd.clone(), off: [40, -80], offS: [75, 10], mode: 'island' },
    dive: { group: kayak, anchor: new THREE.Vector3(), off: [70, 40], offS: [-50, 70], mode: 'island', dynamic: () => kayak.localToWorld(new THREE.Vector3(0.6, 0.15, 0)) },
  };
  for (const id in hotspots) prepHotspot(id, hotspots[id]);

  function prepHotspot(id, h) {
    h.id = id; h.meshes = [];
    h.group.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.userData.hotspot = id;
        o.userData.baseEmissive = o.material.emissive ? o.material.emissive.clone() : null;
        o.userData.baseEI = o.material.emissiveIntensity;
        h.meshes.push(o);
      }
    });
    h.el = document.querySelector(`[data-hotspot="${id}"]`);
    h.baseScale = h.group.scale.clone();
  }

  // ============================================================
  // UNDERWATER SCENE
  // ============================================================
  const under = new THREE.Scene();
  under.background = new THREE.Color('#0f5f80');
  under.fog = new THREE.FogExp2('#0f5f80', lite ? 0.045 : 0.04);
  const rays = [], weeds = [];
  let bubbles;
  const capsuleDefs = [
    { id: 'cap-homeschool', card: 'p-homeschool', img: '../assets/images/projects/homeschool-ai-scheduler-preview.png', x: -4.4 },
    { id: 'cap-stanza', card: 'p-stanza', img: '../assets/images/projects/stanza-preview.jpg', x: 0 },
    { id: 'cap-apg', card: 'p-apg', img: '../assets/images/projects/adirondack-property-group-preview.jpg', x: 4.4 },
  ];
  {
    under.add(new THREE.HemisphereLight('#a6ecff', '#2f5a52', 1.15));
    const d = new THREE.DirectionalLight('#c8f6ff', 1.6); d.position.set(3, 20, 6); under.add(d);
    const floorGeo = new THREE.PlaneGeometry(120, 120, lite ? 50 : 90, lite ? 50 : 90); floorGeo.rotateX(-Math.PI / 2);
    const p = floorGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const flat = Math.min(1, Math.hypot(x / 1.4, z - 0.5) / 9);
      p.setY(i, (Math.sin(x * 0.3) * 0.35 + Math.sin(z * 0.22 + x * 0.1) * 0.5 + hash3(x, 0, z) * 0.18) * (0.25 + flat));
    }
    floorGeo.computeVertexNormals();
    mesh(floorGeo, clay('#b9a37a'), under, 0, -0.2, 0, { cast: false });
    // surface seen from below
    const surf = mesh(new THREE.PlaneGeometry(200, 200, 1, 1), new THREE.MeshBasicMaterial({ color: '#8fe1ee', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }), under, 0, 17, 0, { rx: Math.PI / 2, cast: false, receive: false });
    surf.userData.isSurf = true;
    // light rays
    const rayMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uO: { value: 0.16 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uO; varying vec2 vUv; void main(){ float a = pow(vUv.y, 1.6) * uO * (0.6 + 0.4 * sin(vUv.x * 6.2831)); gl_FragColor = vec4(0.85, 0.97, 1.0, a); }',
    });
    for (let i = 0; i < (lite ? 4 : 7); i++) {
      const r = mesh(new THREE.CylinderGeometry(0.5, rr(2, 3.4), 26, 16, 1, true), rayMat, under, rr(-12, 10), 6, rr(-10, 2), { cast: false, receive: false });
      r.rotation.z = rr(-0.35, -0.15); r.rotation.x = rr(-0.1, 0.1); r.userData.base = r.rotation.z; r.userData.ph = rr(0, 6);
      rays.push(r);
    }
    // rocks, coral, weeds
    const rockM = clay('#6f6a66'), coralMs = [clay('#f08a8a'), clay('#f7b27a'), clay('#c88be0')], weedM = clay('#3f8a5a');
    for (let i = 0; i < 26; i++) {
      const x = rr(-20, 20), z = rr(-16, 4);
      if (Math.abs(x) < 7 && z > -3) continue;
      const kind = rand();
      if (kind < 0.4) mesh(boulderGeo, rockM, under, x, 0, z, { s: [rr(0.6, 1.8), rr(0.4, 1.1), rr(0.6, 1.6)], ry: rr(0, 3) });
      else if (kind < 0.7) { const cm = coralMs[Math.floor(rand() * 3)]; for (let k = 0; k < 6; k++) mesh(new THREE.IcosahedronGeometry(rr(0.2, 0.45), 0), cm, under, x + rr(-0.6, 0.6), rr(0.1, 0.9), z + rr(-0.6, 0.6)); }
      else { for (let k = 0; k < 5; k++) { const w = mesh(new THREE.ConeGeometry(0.12, rr(1.6, 3.2), 4), weedM, under, x + rr(-0.6, 0.6), 0.9, z + rr(-0.6, 0.6)); w.userData.ph = rr(0, 6); weeds.push(w); } }
    }
    // capsules
    const loader = new THREE.TextureLoader();
    for (const def of capsuleDefs) {
      const g = new THREE.Group(); g.position.set(def.x, 0.05, 0); under.add(g);
      mesh(new THREE.CylinderGeometry(1.15, 1.3, 0.38, 28), smooth('#36424c', { metalness: 0.5, roughness: 0.4 }), g, 0, 0.19, 0);
      mesh(new THREE.TorusGeometry(1.1, 0.045, 8, 40), new THREE.MeshBasicMaterial({ color: '#ffd38a', toneMapped: false }), g, 0, 0.39, 0, { rx: Math.PI / 2, cast: false });
      mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 8), smooth('#8a96a0', { metalness: 0.6 }), g, 0, 0.7, 0);
      mesh(new THREE.BoxGeometry(1.4, 0.9, 0.06), smooth('#1c232a'), g, 0, 1.35, -0.02);
      const tex = loader.load(def.img); tex.colorSpace = THREE.SRGBColorSpace;
      mesh(new THREE.PlaneGeometry(1.3, 0.8), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), g, 0, 1.35, 0.015, { cast: false });
      const dome = mesh(new THREE.SphereGeometry(1.08, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: '#e6fbff', transparent: true, opacity: 0.2, roughness: 0.05, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }), g, 0, 0.38, 0, { s: [1, 2.05, 1], cast: false, receive: false });
      dome.renderOrder = 2;
      const gl = glowSprite('#ffcf80', 3.4, 0.55); gl.position.set(0, 0.5, 0.2); g.add(gl);
      if (!lite) { const pl = new THREE.PointLight('#ffd08a', 3, 5, 2); pl.position.set(0, 0.8, 0.8); g.add(pl); }
      hotspots[def.id] = { group: g, anchor: new THREE.Vector3(def.x, -0.25, 0.9), off: [0, 46], mode: 'under', card: def.card };
      prepHotspot(def.id, hotspots[def.id]);
    }
    // bubbles
    const bn = lite ? 120 : 260, bp = new Float32Array(bn * 3);
    for (let i = 0; i < bn; i++) { bp[i * 3] = rr(-16, 16); bp[i * 3 + 1] = rr(0, 16); bp[i * 3 + 2] = rr(-14, 8); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    bubbles = new THREE.Points(bg, new THREE.PointsMaterial({ map: glowTex, color: '#d8f7ff', size: 0.22, transparent: true, opacity: 0.75, depthWrite: false }));
    under.add(bubbles);
  }

  // ============================================================
  // VIEW, LABELS, INTERACTION
  // ============================================================
  let mode = 'island';
  let raf = 0, last = performance.now(), t = 0, dirty = true, ready = false;
  let activeScene = scene;
  const ISLAND_TARGET = new THREE.Vector3(1.2, 0.6, 0.8);
  const UNDER_TARGET = new THREE.Vector3(0, 1.2, 0);
  function homeDistance() {
    const a = innerWidth / innerHeight;
    return mode === 'island' ? THREE.MathUtils.clamp((a < 0.8 ? 21 : 28) / a, 19, 62) : THREE.MathUtils.clamp((a < 0.8 ? 14.5 : 18) / a, 14, 34);
  }
  function applyLimits() {
    const d = homeDistance();
    if (mode === 'island') {
      controls.minPolarAngle = 0.9; controls.maxPolarAngle = 1.4;
      controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity;
      controls.minDistance = d * 0.35; controls.maxDistance = d * 1.2;
      scene.fog.near = d + 12; scene.fog.far = d + 110;
    } else {
      controls.minPolarAngle = 1.05; controls.maxPolarAngle = 1.5;
      controls.minAzimuthAngle = -0.7; controls.maxAzimuthAngle = 0.7;
      controls.minDistance = d * 0.5; controls.maxDistance = d * 1.15;
      under.fog.density = 0.56 / d;
    }
  }
  function homeView() {
    const d = homeDistance();
    if (mode === 'island') {
      const sph = new THREE.Spherical(d, innerWidth / innerHeight < 0.8 ? 1.14 : 1.26, 0.72);
      return { pos: new THREE.Vector3().setFromSpherical(sph).add(ISLAND_TARGET), target: ISLAND_TARGET.clone() };
    }
    return { pos: new THREE.Vector3(0, innerWidth / innerHeight < 0.8 ? 6 : 3.2, d), target: UNDER_TARGET.clone() };
  }
  applyLimits();
  { const h = homeView(); camera.position.copy(h.pos); controls.target.copy(h.target); controls.update(); }

  // tweens
  const tweens = [];
  function tween(dur, fn) {
    return new Promise((res) => {
      if (reduced || dur <= 0) { fn(1); res(); return; }
      tweens.push({ t0: performance.now(), dur, fn, res });
    });
  }
  function runTweens(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i]; const k = Math.min(1, (now - tw.t0) / tw.dur);
      tw.fn(ease(k));
      if (k >= 1) { tweens.splice(i, 1); tw.res(); }
    }
  }
  function flyTo(pos, target, dur = 1100) {
    const p0 = camera.position.clone(), t0 = controls.target.clone();
    return tween(dur, (k) => { camera.position.lerpVectors(p0, pos, k); controls.target.lerpVectors(t0, target, k); });
  }

  // panel view offset, so the focused object sits beside the panel
  let viewShift = 0; // 0..1
  function applyViewOffset() {
    const w = innerWidth, h = innerHeight;
    if (viewShift < 0.001) { camera.clearViewOffset(); return; }
    const panel = document.getElementById('panel');
    if (small.matches) camera.setViewOffset(w, h, 0, (panel.offsetHeight / 2) * viewShift * 0.9, w, h);
    else camera.setViewOffset(w, h, ((panel.offsetWidth + 16) / 2) * viewShift, 0, w, h);
  }
  function shiftTo(v, dur = 700) { const s0 = viewShift; return tween(dur, (k) => { viewShift = s0 + (v - s0) * k; }); }

  // labels
  const svg = document.getElementById('leaders');
  const NS = 'http://www.w3.org/2000/svg';
  for (const id in hotspots) {
    const h = hotspots[id];
    h.line = document.createElementNS(NS, 'line'); h.dot = document.createElementNS(NS, 'circle'); h.dot.setAttribute('r', '4');
    svg.append(h.line, h.dot);
  }
  const tmp = new THREE.Vector3();
  const occRay = new THREE.Raycaster();
  let frameNo = 0;
  function updateLabels() {
    const w = innerWidth, hgt = innerHeight, isSmall = small.matches;
    for (const id in hotspots) {
      const h = hotspots[id];
      const show = h.mode === mode && h.el;
      if (!show) { if (h.el) h.el.hidden = true; h.line.style.display = h.dot.style.display = 'none'; continue; }
      const a = h.dynamic ? h.dynamic() : h.anchor;
      tmp.copy(a).project(camera);
      if (tmp.z > 1) { h.el.hidden = true; h.line.style.display = h.dot.style.display = 'none'; continue; }
      h.el.hidden = false; h.line.style.display = h.dot.style.display = '';
      const ax = (tmp.x * 0.5 + 0.5) * w, ay = (-tmp.y * 0.5 + 0.5) * hgt;
      if (!h.size || frameNo % 60 === 0) h.size = [h.el.offsetWidth, h.el.offsetHeight];
      const o = isSmall ? (h.offS || [h.off[0] * 0.5, h.off[1] * 0.8]) : h.off;
      let lx = ax + o[0], ly = ay + o[1];
      const mx = h.size[0] / 2 + 10, my = h.size[1] / 2 + 10;
      lx = Math.min(w - mx, Math.max(mx, lx)); ly = Math.min(hgt - my - 70, Math.max(my + 70, ly));
      h.el.style.transform = `translate(${(lx - h.size[0] / 2).toFixed(1)}px, ${(ly - h.size[1] / 2).toFixed(1)}px)`;
      h.line.setAttribute('x1', ax); h.line.setAttribute('y1', ay); h.line.setAttribute('x2', lx); h.line.setAttribute('y2', ly);
      h.dot.setAttribute('cx', ax); h.dot.setAttribute('cy', ay);
      if (mode === 'island' && frameNo % 10 === 0) {
        const dist = camera.position.distanceTo(a);
        occRay.set(camera.position, tmp.copy(a).sub(camera.position).normalize());
        occRay.far = dist - 0.4;
        const hit = occRay.intersectObjects(solids, false).length > 0;
        h.el.classList.toggle('dim', hit); h.line.classList.toggle('dim', hit); h.dot.classList.toggle('dim', hit);
      }
    }
  }

  // hover + highlight
  let hovered = null;
  function highlight(id, on) {
    const h = hotspots[id]; if (!h) return;
    for (const m of h.meshes) {
      if (!m.material.emissive || m.material.transparent) continue;
      if (on) { m.material.emissive.set('#ffb08a'); m.material.emissiveIntensity = Math.max(0.35, m.userData.baseEI); }
      else { m.material.emissive.copy(m.userData.baseEmissive); m.material.emissiveIntensity = m.userData.baseEI; }
    }
    const s = on ? 1.06 : 1;
    h.group.scale.set(h.baseScale.x * s, h.baseScale.y * s, h.baseScale.z * s);
    if (h.el) h.el.classList.toggle('is-hot', on);
    dirty = true;
  }
  function setHover(id) {
    if (id === hovered) return;
    if (hovered) highlight(hovered, false);
    hovered = id;
    if (id) highlight(id, true);
    stage.classList.toggle('hovering', !!id);
  }
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(clientX, clientY) {
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const list = [];
    for (const id in hotspots) if (hotspots[id].mode === mode) list.push(...hotspots[id].meshes);
    const hit = ray.intersectObjects(list, false)[0];
    return hit ? hit.object.userData.hotspot : null;
  }
  const canvas = renderer.domElement;
  let downAt = null, busy = false;
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !busy) setHover(pick(e.clientX, e.clientY)); });
  canvas.addEventListener('pointerleave', () => setHover(null));
  canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y), dt = performance.now() - downAt.t; downAt = null;
    if (moved > 8 || dt > 600 || busy) return;
    const id = pick(e.clientX, e.clientY);
    if (id) activate(id); else if (body.classList.contains('panel-open')) closePanel();
  });
  for (const id in hotspots) {
    const h = hotspots[id]; if (!h.el) continue;
    h.el.addEventListener('click', () => activate(id));
    h.el.addEventListener('mouseenter', () => { setHover(id); controls.autoRotate = false; scheduleAuto(); });
    h.el.addEventListener('focus', () => { controls.autoRotate = false; scheduleAuto(); });
    h.el.addEventListener('mouseleave', () => setHover(null));
  }

  // auto rotate pause / resume
  let idleTimer = 0;
  const panelOpen = () => body.classList.contains('panel-open');
  function scheduleAuto() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { controls.autoRotate = !reduced && !panelOpen() && mode === 'island' && !busy; }, 7000);
  }
  controls.addEventListener('start', () => { controls.autoRotate = false; scheduleAuto(); });
  controls.addEventListener('change', () => { dirty = true; });

  // panel
  const panel = document.getElementById('panel');
  const panelTitle = document.getElementById('panel-title');
  const titles = { projects: 'Projects', services: 'Services', about: 'About Me', contact: 'Contact' };
  let returnView = null, lastFocus = null;
  function showSection(sec, cardId) {
    document.querySelectorAll('.sec').forEach((s) => s.classList.toggle('active', s.id === sec));
    panelTitle.textContent = titles[sec] || 'Nolen Millington';
    const pb = document.getElementById('content'); pb.scrollTop = 0;
    body.classList.add('panel-open');
    lastFocus = document.activeElement;
    const h2 = document.getElementById('h-' + sec);
    setTimeout(() => {
      if (cardId) {
        const card = document.getElementById(cardId);
        card.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
        card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600);
        card.querySelector('a')?.focus({ preventScroll: true });
      } else { h2?.focus({ preventScroll: true }); }
    }, reduced ? 0 : 420);
    controls.autoRotate = false; clearTimeout(idleTimer);
    shiftTo(1);
    if (history.replaceState) history.replaceState(null, '', '#' + sec);
  }
  function closePanel(restore = true) {
    if (!panelOpen()) return;
    body.classList.remove('panel-open');
    shiftTo(0);
    if (restore && returnView && mode === 'island') { flyTo(returnView.pos, returnView.target, 900); }
    returnView = null;
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    scheduleAuto();
  }
  document.getElementById('panel-close').addEventListener('click', () => closePanel());
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });

  async function activate(id) {
    if (busy) return;
    const h = hotspots[id];
    if (id === 'dive') { dive(); return; }
    if (mode === 'under') { showSection('projects', h.card); return; }
    if (!returnView) returnView = { pos: camera.position.clone(), target: controls.target.clone() };
    const a = h.anchor.clone();
    const dir = camera.position.clone().sub(controls.target).normalize();
    dir.y = Math.max(dir.y, 0.35); dir.normalize();
    const dist = homeDistance() * (small.matches ? 0.7 : 0.66);
    busy = true; controls.enabled = false; controls.autoRotate = false;
    showSection(id);
    await flyTo(a.clone().add(dir.multiplyScalar(dist)), a, 1100);
    busy = false; controls.enabled = true;
  }
  document.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', (e) => {
    e.preventDefault();
    const sec = el.dataset.open;
    if (mode === 'island' && hotspots[sec]) activate(sec); else showSection(sec);
  }));

  // dive / surface
  const fade = document.getElementById('fade');
  const fadeTo = (on) => new Promise((res) => { fade.classList.toggle('on', on); setTimeout(res, reduced ? 0 : 380); });
  function setMode(m) {
    mode = m; activeScene = m === 'island' ? scene : under;
    body.classList.toggle('under', m === 'under');
    setHover(null); applyLimits();
    document.querySelector('meta[name="theme-color"]').setAttribute('content', m === 'island' ? '#f3b6a4' : '#0c4e6c');
  }
  async function dive() {
    if (busy) return; busy = true; closePanel(false); returnView = null;
    controls.enabled = false; controls.autoRotate = false;
    const k = kayak.position.clone();
    const dir = camera.position.clone().sub(k).setY(0).normalize();
    await flyTo(k.clone().add(dir.clone().multiplyScalar(6)).setY(3), k, 1000);
    await flyTo(k.clone().add(dir.clone().multiplyScalar(1.5)).setY(WATER_Y - 0.6), k.clone().setY(WATER_Y - 4), 650);
    await fadeTo(true);
    setMode('under');
    const h = homeView();
    camera.position.set(0, 13, h.pos.z * 0.9); controls.target.set(0, 4, 0); controls.update();
    renderer.render(under, camera);
    fadeTo(false);
    await flyTo(h.pos, h.target, 1500);
    busy = false; controls.enabled = true;
    document.getElementById('surface-btn').focus({ preventScroll: true });
  }
  async function surface() {
    if (busy) return; busy = true; closePanel(false);
    controls.enabled = false;
    await flyTo(new THREE.Vector3(0, 14, camera.position.z), new THREE.Vector3(0, 18, -4), 800);
    await fadeTo(true);
    setMode('island');
    const h = homeView();
    const k = kayak.position.clone();
    camera.position.copy(k).add(new THREE.Vector3(2, 1.5, 4)); controls.target.copy(k); controls.update();
    renderer.render(scene, camera);
    fadeTo(false);
    await flyTo(h.pos, h.target, 1400);
    busy = false; controls.enabled = true; scheduleAuto();
    document.querySelector('[data-hotspot="dive"]').focus({ preventScroll: true });
  }
  document.getElementById('surface-btn').addEventListener('click', surface);

  // resize
  function onResize() {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    body.classList.toggle('small-screen', small.matches);
    applyLimits(); dirty = true;
  }
  addEventListener('resize', onResize); onResize();
  reduceMQ.addEventListener?.('change', (e) => { reduced = e.matches; controls.autoRotate = !reduced && mode === 'island' && !panelOpen(); });

  // render loop, paused when the tab is hidden
  const bp = () => bubbles.geometry.attributes.position;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; frameNo++;
    runTweens(now);
    controls.update();
    const animating = !reduced;
    if (animating) {
      t += dt;
      if (mode === 'island') {
        waterUniforms.uTime.value = t;
        kayak.position.y = WATER_Y + 0.05 + Math.sin(t * 1.3) * 0.06; kayak.rotation.z = Math.sin(t * 1.1) * 0.03;
        for (const b of bulbs) b.s.material.opacity = 0.7 + Math.sin(t * 2 + b.ph) * 0.18;
        sparkles.material.opacity = 0.5 + Math.sin(t * 3) * 0.2;
      } else {
        for (const r of rays) r.rotation.z = r.userData.base + Math.sin(t * 0.3 + r.userData.ph) * 0.05;
        for (const w of weeds) w.rotation.z = Math.sin(t * 0.9 + w.userData.ph) * 0.12;
        const p = bp();
        for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * 0.9; if (y > 16) y = 0; p.setY(i, y); }
        p.needsUpdate = true;
      }
    }
    applyViewOffset();
    if (animating || dirty || tweens.length || controls.autoRotate) {
      renderer.render(activeScene, camera);
      updateLabels();
      dirty = false;
    }
    if (!ready) { ready = true; onReady(); }
  }
  function onReady() {
    window.__islandReady = true;
    requestAnimationFrame(() => {
      body.className = 'island' + (small.matches ? ' small-screen' : '');
      const sec = location.hash.slice(1);
      if (['projects', 'services', 'about', 'contact'].includes(sec)) setTimeout(() => activate(sec), 300);
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
  raf = requestAnimationFrame(frame);
  if (!lite) scheduleAuto();
  window.__island = { activate, dive, surface, closePanel, camera, controls };
}
