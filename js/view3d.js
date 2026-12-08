// 3D visualisation of the plan with camera presets and PNG renders.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { VIEWER, state, itemOf, emit } from './state.js';
import { venueBounds, visibleSegments } from './dxf.js';
import { buildItem, M } from './models.js';
import { texMat } from './textures.js';
import { buildLook, autoLook } from './venuelook.js';

const host = document.getElementById('threeHost');
let renderer, scene, camera, controls, root, lights, framed = false;
const groups = new Map(); // placed id → THREE.Group
let selBoxes = [];

function init() {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;

  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop); if (!host.offsetParent) return;
    const dt = Math.min(0.05, ((now || performance.now()) - last) / 1000); last = now || performance.now();
    if (walk) stepWalk(dt); else controls.update();
    selBoxes.forEach((b) => b.update()); renderer.render(scene, camera);
  };
  loop();
  initPicking();
  initWalkInput();
}

// ---------- click to select, drag on the floor to move ----------
function initPicking() {
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitPt = new THREE.Vector3();
  let drag = null, down = null;
  const el = renderer.domElement;
  const setRay = (e) => { const r = el.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); };
  const pidOf = (obj) => { while (obj && !obj.userData.pid) obj = obj.parent; return obj?.userData.pid; };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || walk || VIEWER) return;
    down = { x: e.clientX, y: e.clientY };
    setRay(e);
    const hits = ray.intersectObjects([...groups.values()], true);
    const pid = hits.length ? pidOf(hits[0].object) : null;
    if (!pid) return;
    const p = state.placed.find((q) => q.id === pid);
    if (!state.selection.includes(pid)) { state.selection = e.shiftKey ? [...state.selection, pid] : [pid]; state.selectedId = pid; emit('select'); }
    if (p.locked) return;
    ray.ray.intersectPlane(floor, hitPt);
    drag = { start: hitPt.clone(), items: state.placed.filter((q) => state.selection.includes(q.id) && !q.locked).map((q) => ({ q, x: q.x, y: q.y })) };
    controls.enabled = false;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    setRay(e);
    if (!ray.ray.intersectPlane(floor, hitPt)) return;
    const dx = (hitPt.x - drag.start.x) / M, dy = -(hitPt.z - drag.start.z) / M;
    const snap = document.getElementById('snapToggle')?.checked ? (v) => Math.round(v / 10) * 10 : (v) => v;
    for (const o of drag.items) { o.q.x = snap(o.x + dx); o.q.y = snap(o.y + dy); }
    emit('move');
  });
  el.addEventListener('pointerup', (e) => {
    if (drag) { drag = null; controls.enabled = true; emit('placed'); return; }
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) { // plain click on empty space
      setRay(e);
      if (!ray.intersectObjects([...groups.values()], true).length && state.selection.length) { state.selection = []; state.selectedId = null; emit('select'); }
    }
    down = null;
  });
}

// Move existing models to match the plan (cheap — used while dragging). Returns false if a full rebuild is needed.
// Table-top pieces (lamps) stand on the table they are placed over; everything else on the floor.
const TABLETOP = ['lamp'], TABLES = ['rectTable', 'roundTable', 'bistro', 'cocktail', 'lowTable', 'counter', 'bar', 'buffet'];
function standOn(p) {
  if (!TABLETOP.includes(itemOf(p)?.kind)) return 0;
  for (const q of state.placed) {
    const t = itemOf(q); if (!t || !TABLES.includes(t.kind)) continue;
    const a = (-q.rot * Math.PI) / 180, dx = p.x - q.x, dy = p.y - q.y;
    const u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(u) <= t.w / 2 && Math.abs(v) <= t.d / 2) return t.h * M;
  }
  return 0;
}
export function sync() {
  if (!root) return false;
  if (groups.size !== state.placed.length) { rebuild(); return true; }
  for (const p of state.placed) {
    const g = groups.get(p.id); if (!g) { rebuild(); return true; }
    g.position.set(p.x * M, standOn(p), -p.y * M); g.rotation.y = (p.rot * Math.PI) / 180;
  }
  highlight();
  return true;
}

export function highlight() {
  if (!scene) return;
  selBoxes.forEach((b) => scene.remove(b));
  selBoxes = state.selection.map((id) => groups.get(id)).filter(Boolean).map((g) => { const b = new THREE.BoxHelper(g, '#e8a24a'); scene.add(b); return b; });
}

export function resize() {
  if (!renderer) return;
  const r = host.getBoundingClientRect();
  if (!r.width) return;
  renderer.setSize(r.width, r.height);
  camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
}


const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...opts });
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function rebuild() {
  if (!renderer) init();
  if (root) scene.remove(root);
  root = new THREE.Group();
  scene.add(root);
  const b = state.venue ? venueBounds(state.venue) : { minX: 0, minY: 0, maxX: 2000, maxY: 1500 };
  const W = (b.maxX - b.minX) * M, D = (b.maxY - b.minY) * M;
  const cx = (b.minX + b.maxX) / 2 * M, cz = -(b.minY + b.maxY) / 2 * M;
  const roles = state.mood.roles || {};

  autoLook(state.venue);
  const wallH0 = (state.venue?.wallHeight || 320) * M;
  const look = buildLook(state.venue, { wallH: wallH0, cx, cz, W, D }); // the real hall's finishes, when the venue has a look
  // floor
  const floorMat = look ? look.floorMat : roles.floor ? texMat('walnut', roles.floor, Math.max(W, D) / 1.5, { roughness: 0.5 }) : mat('#cdbfae', { roughness: 0.55 });
  const floor = mesh(new THREE.PlaneGeometry(W + 4, D + 4), floorMat, cx, 0, cz);
  floor.rotation.x = -Math.PI / 2; root.add(floor);
  if (state.venue?.image && state.venue.layers?.PHOTO !== false) {
    const im = state.venue.image, tex = new THREE.TextureLoader().load(im.src);
    tex.colorSpace = THREE.SRGBColorSpace;
    const plan = mesh(new THREE.PlaneGeometry(im.w * M, im.h * M), new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.85, roughness: 0.9 }), ((im.x || 0) + im.w / 2) * M, 0.005, -((im.y || 0) + im.h / 2) * M);
    plan.rotation.x = -Math.PI / 2; plan.castShadow = false; root.add(plan);
  }

  // walls from venue segments
  const wallH = (state.venue?.wallHeight || 320) * M;
  const wallMat = look ? look.wallMat : texMat('linen', roles.walls || '#f2ece4', 3, { roughness: 0.95 });
  for (const s of visibleSegments(state.venue)) {
    const dx = (s.x2 - s.x1) * M, dz = -(s.y2 - s.y1) * M, len = Math.hypot(dx, dz);
    if (len < 0.05 || /dim/i.test(s.layer)) continue; // dimension lines belong to the 2D plan only
    const isCol = /col/i.test(s.layer), isWin = /win|glass/i.test(s.layer);
    if (isCol) continue; // columns are built below as solid blocks of their true size (or by the hall look)
    // Doors, furniture, labels and the client's old layout are only marked on the floor; fixed units are low counters.
    const flat = /door|furn|table|station|chair|label|note|text|dim|client|hatch|detail|balcony/i.test(s.layer);
    const fixed = !flat && /fix|counter|cabinet|bar|rail/i.test(s.layer); // counters, bars and balcony railings are low
    const h = flat ? 0.01 : fixed ? 0.95 : isWin ? wallH * 0.75 : wallH;
    const m = flat ? mat('#6f5a52') : isWin ? mat('#cfe3ef', { transparent: true, opacity: 0.25, roughness: 0.05 }) : isCol ? mat('#e8e2da') : fixed ? mat('#d8cfc3') : wallMat;
    const wmesh = mesh(new THREE.BoxGeometry(len, h, flat ? 0.03 : isCol ? 0.5 : 0.15), m, (s.x1 + s.x2) / 2 * M, (isWin ? wallH * 0.15 : 0) + h / 2, -(s.y1 + s.y2) / 2 * M);
    wmesh.rotation.y = Math.atan2(-dz, dx);
    root.add(wmesh);
  }

  if (look) root.add(look.group);
  // curtains from the curtain plan: pleated panels along each drawn line, from the floor to their height
  const solidSegs = visibleSegments(state.venue).filter((q) => !/dim|note|text|label|door/i.test(q.layer)), cols = [];
  for (const q of solidSegs.filter((q) => /col/i.test(q.layer))) {
    const mx = (q.x1 + q.x2) / 2, my = (q.y1 + q.y2) / 2;
    let r = cols.find((o) => Math.abs(o.cx - mx) < 80 && Math.abs(o.cy - my) < 80);
    if (!r) cols.push((r = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, cx: mx, cy: my }));
    r.x0 = Math.min(r.x0, q.x1, q.x2); r.x1 = Math.max(r.x1, q.x1, q.x2); r.y0 = Math.min(r.y0, q.y1, q.y2); r.y1 = Math.max(r.y1, q.y1, q.y2);
  }
  // plain columns: one solid block per column, exactly its drawn size (a curtain 12 cm outside it then shows all round)
  if (!look) for (const r of cols) {
    const cw = (r.x1 - r.x0) * M, cd = (r.y1 - r.y0) * M; if (cw < 0.05 || cd < 0.05) continue;
    root.add(mesh(new THREE.BoxGeometry(cw, wallH, cd), mat('#e8e2da'), ((r.x0 + r.x1) / 2) * M, wallH / 2, -((r.y0 + r.y1) / 2) * M));
  }
  for (const c of state.curtains || []) {
    const h = (c.height || 300) * M, col = c.color || '#f4efe6';
    const m = c.fabric === 'sheer' ? new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: 0.5, roughness: 0.9, side: THREE.DoubleSide, depthWrite: false })
      : c.fabric === 'velvet' ? texMat('velvet', col, 2, { side: THREE.DoubleSide }) : c.fabric === 'linen' ? texMat('linen', col, 2, { side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ color: col, roughness: 0.95, side: THREE.DoubleSide });
    for (let i = 1; i < c.pts.length; i++) {
      const a = c.pts[i - 1], b = c.pts[i], dx = (b.x - a.x) * M, dz = -(b.y - a.y) * M, len = Math.hypot(dx, dz); if (len < 0.05) continue;
      const geo = new THREE.PlaneGeometry(len, h, Math.max(8, Math.round(len * 16)), 1), pos = geo.attributes.position, amp = 0.025 * (c.fullness || 2);
      for (let k = 0; k < pos.count; k++) pos.setZ(k, Math.sin((pos.getX(k) / 0.16) * Math.PI) * amp);
      geo.computeVertexNormals();
      const cm = new THREE.Mesh(geo, m); cm.castShadow = c.fabric !== 'sheer'; cm.receiveShadow = true;
      // drawn along a column → hang it 12 cm outside the column (and a little longer, so the corners close around it);
      // drawn on a wall line → 12 cm in front of the wall, on the room's side; drawn in open space → right on the line
      let mx = ((a.x + b.x) / 2) * M, mz = -((a.y + b.y) / 2) * M, nx = -dz / len, nz = dx / len;
      const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
      const col = cols.find((r) => midX > r.x0 - 8 && midX < r.x1 + 8 && midY > r.y0 - 8 && midY < r.y1 + 8);
      const onWall = !col && solidSegs.some((q) => { const ex = q.x2 - q.x1, ey = q.y2 - q.y1, L2 = ex * ex + ey * ey; if (L2 < 100) return false; const t = ((midX - q.x1) * ex + (midY - q.y1) * ey) / L2; return t > -0.02 && t < 1.02 && Math.abs((midX - q.x1) * ey - (midY - q.y1) * ex) / Math.sqrt(L2) < 6; });
      if (col) { const ox = ((col.x0 + col.x1) / 2) * M, oz = -((col.y0 + col.y1) / 2) * M; if ((mx - ox) * nx + (mz - oz) * nz < 0) { nx = -nx; nz = -nz; } mx += nx * 0.12; mz += nz * 0.12; cm.scale.x = (len + 0.24) / len; }
      else if (onWall) { if ((cx - mx) * nx + (cz - mz) * nz < 0) { nx = -nx; nz = -nz; } mx += nx * 0.12; mz += nz * 0.12; }
      cm.position.set(mx, h / 2 + 0.01, mz); cm.rotation.y = Math.atan2(-dz, dx);
      root.add(cm);
    }
  }

  groups.clear();
  for (const p of state.placed) {
    const it = itemOf(p); if (!it) continue;
    const g = buildItem(it);
    g.userData.pid = p.id;
    g.position.set(p.x * M, standOn(p), -p.y * M);
    g.rotation.y = (p.rot * Math.PI) / 180;
    groups.set(p.id, g);
    root.add(g);
  }

  setLighting(document.getElementById('lightMood').value, { cx, cz, W, D, wallH });
  highlight();
  // the room itself (walls only — dimension lines and notes around the drawing are left out), for the walking start point
  const ws = visibleSegments(state.venue).filter((q) => /wall/i.test(q.layer)), wb = ws.length ? ws.reduce((o, q) => ({ x0: Math.min(o.x0, q.x1, q.x2), x1: Math.max(o.x1, q.x1, q.x2), y0: Math.min(o.y0, q.y1, q.y2), y1: Math.max(o.y1, q.y1, q.y2) }), { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }) : null;
  const inner = look?.room || (wb && { cx: ((wb.x0 + wb.x1) / 2) * M, cz: -((wb.y0 + wb.y1) / 2) * M, W: (wb.x1 - wb.x0) * M, D: (wb.y1 - wb.y0) * M });
  root.userData = { cx, cz, W, D, wallH, ceiling: look?.ceiling, inner };
  // the ceiling, beams and chandeliers only show while the camera is inside the room
  scene.onBeforeRender = (r, sc, cam) => { const c = root?.userData.ceiling; if (c) c.visible = cam.position.y < root.userData.wallH - 0.05; };
  if (!framed) { setCamera('perspective'); framed = true; }
}

export function setLighting(mood, dims = root?.userData) {
  if (!dims) return;
  if (lights) scene.remove(lights);
  lights = new THREE.Group();
  const { cx, cz, W, D, wallH } = dims;
  const presets = {
    evening: { bg: '#1f1a17', amb: ['#ffdcb0', 0.35], key: ['#ffd2a0', 1.2], spot: '#ffbf80', exp: 1.0 },
    candle: { bg: '#120d0a', amb: ['#ffb877', 0.18], key: ['#ffb877', 0.45], spot: '#ffa95e', exp: 1.15 },
    day: { bg: '#e9e4dc', amb: ['#ffffff', 0.8], key: ['#ffffff', 2.2], spot: '#ffffff', exp: 1.1 },
    party: { bg: '#120f1a', amb: ['#a58cff', 0.25], key: ['#ff9ad5', 0.8], spot: '#8fd3ff', exp: 1.0 },
  };
  const P = presets[mood] || presets.evening;
  scene.background = new THREE.Color(P.bg);
  renderer.toneMappingExposure = P.exp;
  lights.add(new THREE.HemisphereLight(P.amb[0], '#3a2f28', P.amb[1]));
  const key = new THREE.DirectionalLight(P.key[0], P.key[1]);
  key.position.set(cx + W * 0.3, wallH * 4, cz + D * 0.4); key.target.position.set(cx, 0, cz);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -W, right: W, top: D, bottom: -D, far: 200 });
  lights.add(key, key.target);
  // a soft grid of ceiling pin-spots
  const nx = Math.max(2, Math.round(W / 6)), nz = Math.max(2, Math.round(D / 6));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const l = new THREE.PointLight(P.spot, mood === 'day' ? 2 : 6, 9, 2);
    l.position.set(cx - W / 2 + (W * (i + 0.5)) / nx, wallH - 0.2, cz - D / 2 + (D * (j + 0.5)) / nz);
    lights.add(l);
  }
  scene.add(lights);
}

export function setCamera(name) {
  if (name === 'walk') { startWalk(); return; }
  stopWalk();
  const { cx, cz, W, D, wallH } = root.userData;
  const eye = 1.65;
  const stage = state.placed.find((p) => itemOf(p)?.kind === 'stage');
  const sx = stage ? stage.x * M : cx, sz = stage ? -stage.y * M : cz - D / 2;
  const views = {
    perspective: [[cx, Math.max(W, D) * 0.55, cz + D * 0.9], [cx, 0, cz]],
    top: [[cx, Math.max(W, D) * 1.1, cz + 0.01], [cx, 0, cz]],
    entrance: [[cx + (cx - sx) * 0.9, eye, cz + (cz - sz) * 0.9], [sx, 1, sz]],
    stage: [[sx, eye + 0.6, sz], [cx + (cx - sx), 0.8, cz + (cz - sz)]],
    corner: [[cx - W / 2 + 0.8, wallH - 0.3, cz + D / 2 - 0.8], [cx, 0.6, cz]],
    walk: [[cx - W * 0.25, eye, cz + D * 0.3], [cx + W * 0.1, 1.2, cz - D * 0.2]],
  };
  const [pos, tgt] = views[name] || views.perspective;
  camera.position.set(...pos); controls.target.set(...tgt); controls.update();
}

// Render the current camera at high resolution and return a PNG data URL (selection boxes hidden).
export function capture(w = 2400, h = 1350, type = 'image/png') {
  if (!renderer) rebuild();
  selBoxes.forEach((b) => (b.visible = false));
  const old = renderer.getSize(new THREE.Vector2());
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL(type, 0.9);
  renderer.setSize(old.x, old.y, false); camera.aspect = old.x / old.y || 1; camera.updateProjectionMatrix();
  selBoxes.forEach((b) => (b.visible = true));
  return url;
}

export function snapshot(name = 'render') {
  const a = document.createElement('a');
  a.href = capture(); a.download = `${(state.eventName || 'event').replace(/[\\/:*?"<>|]/g, '')} - ${name}.png`; a.click();
}

// Renders of several angles (for the presentation).
export function captureViews(names = ['perspective', 'entrance', 'walk', 'corner']) {
  rebuild();
  const saved = [camera.position.clone(), controls.target.clone()];
  const out = names.map((n) => { setCamera(n); return { name: n, url: capture(1600, 900, 'image/jpeg') }; });
  camera.position.copy(saved[0]); controls.target.copy(saved[1]); controls.update();
  return out;
}

export function renderAll() {
  ['perspective', 'entrance', 'walk', 'stage', 'corner', 'top'].forEach((v, i) => setTimeout(() => { setCamera(v); controls.update(); snapshot(v); }, i * 500));
}

// Close-up of a plan point (cm), used for detail checks.
export function lookAt(x, y) {
  camera.position.set(x * M + 2.5, 1.7, -y * M - 3); controls.target.set(x * M, 0.4, -y * M); controls.update();
}


// ---------- walking mode: eye-level camera, drag to look, arrows to walk where you look ----------
let walk = null;
const EYE = 1.65;
export const isWalking = () => !!walk;
function startWalk() {
  if (!root) rebuild();
  const { cx, cz, W, D } = root.userData.inner || root.userData;
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const inside = camera.position.y < root.userData.wallH && Math.abs(camera.position.x - cx) < W / 2 - 0.3 && Math.abs(camera.position.z - cz) < D / 2 - 0.3;
  if (!inside) { camera.position.set(cx, EYE, cz + D / 2 - 1.5); dir.set(0, 0, -1); } // start near the front wall, facing in
  walk = { yaw: Math.atan2(-dir.x, -dir.z), pitch: 0, keys: new Set() };
  camera.position.y = EYE; controls.enabled = false;
  state.selection = []; state.selectedId = null; highlight();
  document.dispatchEvent(new CustomEvent('walk-mode', { detail: true }));
}
export function stopWalk() {
  if (!walk) return;
  const f = new THREE.Vector3(); camera.getWorldDirection(f);
  controls.target.copy(camera.position).addScaledVector(f, 2); controls.enabled = true; controls.update();
  walk = null;
  document.dispatchEvent(new CustomEvent('walk-mode', { detail: false }));
}
function stepWalk(dt) {
  const k = walk.keys, run = k.has('Shift') ? 2.6 : 1.2;
  if (k.has('ArrowLeft')) walk.yaw += 1.6 * dt;
  if (k.has('ArrowRight')) walk.yaw -= 1.6 * dt;
  const fwd = (k.has('ArrowUp') || k.has('w') ? 1 : 0) - (k.has('ArrowDown') || k.has('s') ? 1 : 0);
  const side = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
  const sx = -Math.sin(walk.yaw), sz = -Math.cos(walk.yaw); // forward on the floor, following the head
  camera.position.x += (sx * fwd + -sz * side) * run * dt;
  camera.position.z += (sz * fwd + sx * side) * run * dt;
  const { cx, cz, W, D } = root.userData, m = 0.35;
  camera.position.x = Math.max(cx - W / 2 + m, Math.min(cx + W / 2 - m, camera.position.x));
  camera.position.z = Math.max(cz - D / 2 + m, Math.min(cz + D / 2 - m, camera.position.z));
  camera.position.y = EYE;
  camera.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ');
}
function initWalkInput() {
  const el = renderer.domElement;
  let look = null;
  el.addEventListener('pointerdown', (e) => { if (!walk) return; look = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (!walk || !look) return;
    walk.yaw -= (e.clientX - look.x) * 0.004; walk.pitch = Math.max(-1.1, Math.min(1.1, walk.pitch - (e.clientY - look.y) * 0.004));
    look = { x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointerup', () => { look = null; });
  const key = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
  window.addEventListener('keydown', (e) => {
    if (!walk || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    if (e.key === 'Escape') { stopWalk(); return; }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift', 'w', 'a', 's', 'd'].includes(key(e))) { walk.keys.add(key(e)); e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('keyup', (e) => { walk?.keys.delete(key(e)); if (e.key === 'Shift') walk?.keys.delete('Shift'); });
  window.addEventListener('blur', () => walk?.keys.clear());
}

// ---------- beauty render: the current frame, finished with soft shadows, ambient occlusion, glow and a warm grade ----------
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.32 }, warmth: { value: 0.05 }, grain: { value: 0.025 }, seed: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vignette, warmth, grain, seed; varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + seed) * 43758.5453); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      c.rgb += vec3(warmth, warmth * 0.45, -warmth * 0.6) * c.rgb;            // warm, candle-lit grade
      float d = distance(vUv, vec2(0.5)); c.rgb *= mix(1.0, smoothstep(0.85, 0.25, d), vignette);
      c.rgb += (rnd(vUv * 1000.0) - 0.5) * grain;                                // fine film grain
      gl_FragColor = c; }`,
};
export async function beautyRender(w = 2560, h = 1440) {
  if (!renderer) rebuild();
  selBoxes.forEach((b) => (b.visible = false));
  const old = renderer.getSize(new THREE.Vector2()), oldAspect = camera.aspect, oldExp = renderer.toneMappingExposure;
  const shadowLights = []; scene.traverse((o) => { if (o.isLight && o.castShadow) { shadowLights.push([o, o.shadow.mapSize.x, o.shadow.radius]); o.shadow.mapSize.set(4096, 4096); o.shadow.radius = 4; o.shadow.map?.dispose(); o.shadow.map = null; } });
  const oldFog = scene.fog; scene.fog = new THREE.FogExp2(scene.background || new THREE.Color('#1f1416'), 0.008);
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.toneMappingExposure = oldExp * 0.96;
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }));
  composer.setSize(w, h);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, w, h); ao.blendIntensity = 0.9; composer.addPass(ao);
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.4, 0.9));
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader); grade.uniforms.seed.value = Math.random() * 10; composer.addPass(grade);
  await new Promise((r) => requestAnimationFrame(r));
  composer.render();
  const url = renderer.domElement.toDataURL('image/jpeg', 0.93);
  composer.dispose(); ao.dispose?.();
  scene.fog = oldFog; renderer.toneMappingExposure = oldExp;
  for (const [l, size, rad] of shadowLights) { l.shadow.mapSize.set(size, size); l.shadow.radius = rad; l.shadow.map?.dispose(); l.shadow.map = null; }
  renderer.setSize(old.x, old.y, false); camera.aspect = oldAspect; camera.updateProjectionMatrix();
  selBoxes.forEach((b) => (b.visible = true));
  return url;
}
