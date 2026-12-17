// 3D models for every furniture kind. Units: metres (plan data is cm). Shared by the scene view,
// the inventory preview and the GLB exporter.
import * as THREE from 'three';
import { state } from './state.js';
import { chairPositions, curvedGeom } from './plan2d.js';
import { texMat, photoMat } from './textures.js';

export const M = 0.01; // cm → m

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...opts });
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}

function chair(color) {
  const g = new THREE.Group();
  const frame = mat('#c8a46a', { metalness: 0.6, roughness: 0.35 });
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.05, 0.42), mat(color), 0, 0.46, 0));
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.45, 0.03), frame, 0, 0.7, -0.2));
  for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.46), frame, x, 0.23, z));
  return g;
}

const BLACK = () => mat('#141210', { roughness: 0.35, metalness: 0.1 });

// Cabriole leg: curved tube with a small foot, kicking outward at the bottom.
function cabrioleLeg(h, sx, sz, m) {
  const out = 0.05;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, h, 0), new THREE.Vector3(-out * sx, h * 0.6, -out * sz),
    new THREE.Vector3(out * 0.4 * sx, h * 0.18, out * 0.4 * sz), new THREE.Vector3(out * 0.9 * sx, 0.03, out * 0.9 * sz),
  ]);
  const g = new THREE.Group();
  g.add(mesh(new THREE.TubeGeometry(curve, 16, 0.028, 8), m));
  g.add(mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.04, 8), m, out * 0.9 * sx, 0.02, out * 0.9 * sz));
  return g;
}

// Square linen cloth draped over a top (corners hang lower).
function linenCloth(size, top, color, drop = 0.18) {
  const geo = new THREE.PlaneGeometry(size, size, 24, 24);
  geo.rotateX(-Math.PI / 2); geo.rotateY(Math.PI / 4);
  const pos = geo.attributes.position, half = top / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), r = Math.max(Math.abs(x), Math.abs(z));
    const over = Math.max(0, Math.hypot(x, z) - half);
    pos.setY(i, -Math.min(over * 1.4, drop + r * 0.1));
  }
  geo.computeVertexNormals();
  return mesh(geo, texMat('linen', color, 4, { side: THREE.DoubleSide }));
}

function hurricane(h) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 24, 1, true), mat('#d9d2c6', { transparent: true, opacity: 0.35, roughness: 0.05, side: THREE.DoubleSide }), 0.12, h + 0.16, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 24), mat('#b08d57', { metalness: 0.8, roughness: 0.3 }), 0.12, h + 0.01, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 12), mat('#f6efe2'), 0.12, h + 0.08, 0));
  const flame = new THREE.PointLight('#ffb866', 1.2, 2.5, 2); flame.position.set(0.12, h + 0.2, 0); g.add(flame);
  for (const x of [-0.1, -0.18]) {
    g.add(mesh(new THREE.CylinderGeometry(0.035, 0.02, 0.08, 16, 1, true), mat('#ffffff', { transparent: true, opacity: 0.3, roughness: 0.05, side: THREE.DoubleSide }), x, h + 0.15, x / 3));
    g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.1), mat('#ffffff', { transparent: true, opacity: 0.4 }), x, h + 0.06, x / 3));
  }
  return g;
}

// Carved black wooden armchair: upholstered seat, arched high back, padded arms, curved legs, brass studs
function baroqueChair(g, it, c) {
  const w = it.w * M, d = it.d * M, h = it.h * M, sh = (it.seatH || 44) * M;
  const wood = texMat('lacquer', it.trim || '#141210', 1), fab = texMat(it.finish || 'velvet', c, 1.5);
  const brass = mat('#b8924a', { metalness: 0.8, roughness: 0.35 });
  const base = sh - 0.14;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const l = cabrioleLeg(base, sx, sz, wood); l.position.set(sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.07)); g.add(l); }
  g.add(mesh(new THREE.BoxGeometry(w - 0.04, 0.08, d - 0.04), wood, 0, base + 0.04, 0)); // carved apron
  g.add(mesh(new THREE.BoxGeometry(w - 0.14, 0.1, d - 0.12), fab, 0, base + 0.13, 0.03)); // seat cushion
  const backH = h - base - 0.08, bz = -d / 2 + 0.05;
  g.add(mesh(new THREE.BoxGeometry(w - 0.12, backH, 0.08), wood, 0, base + 0.08 + backH / 2, bz));
  g.add(mesh(new THREE.BoxGeometry(w - 0.2, backH - 0.1, 0.03), fab, 0, base + 0.08 + backH / 2, bz + 0.05));
  const crest = mesh(new THREE.CylinderGeometry((w - 0.12) / 2, (w - 0.12) / 2, 0.08, 32, 1, false, -Math.PI / 2, Math.PI), wood, 0, h - 0.05, bz);
  crest.rotation.x = -Math.PI / 2; crest.scale.set(1, 1, 0.35); g.add(crest);
  for (const sx of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.07, 0.22, d - 0.14), fab, sx * (w / 2 - 0.06), base + 0.27, 0.02));
    g.add(mesh(new THREE.BoxGeometry(0.09, 0.05, d - 0.1), wood, sx * (w / 2 - 0.06), base + 0.4, 0.03));
    g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 12), wood, sx * (w / 2 - 0.06), base + 0.4, d / 2 - 0.06));
  }
  for (let i = 0; i <= 14; i++) g.add(mesh(new THREE.SphereGeometry(0.006, 6, 4), brass, -w / 2 + 0.06 + ((w - 0.12) * i) / 14, base + 0.03, d / 2 - 0.015));
}

// Round or square table on four curved legs (low coffee tables and the dining-height version)
function cabrioleTable(g, it, c) {
  const w = it.w * M, d = it.d * M, h = it.h * M;
  const m = texMat(it.finish || 'lacquer', c, 1), round = it.shape === 'round';
  g.add(mesh(round ? new THREE.CylinderGeometry(w / 2, w / 2, 0.05, 48) : new THREE.BoxGeometry(w, 0.05, d), m, 0, h - 0.025, 0));
  const lx = round ? w * 0.3 : w / 2 - 0.06, lz = round ? d * 0.3 : d / 2 - 0.06;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const l = cabrioleLeg(h - 0.05, sx, sz, m); l.position.set(lx * sx, 0, lz * sz); g.add(l); }
  if (it.cloth) { const cl = linenCloth(Math.max(w, d) * 1.05, Math.max(w, d), it.cloth, 0.14); cl.position.y = h + 0.005; g.add(cl); }
}

export function buildItem(it, { chairs = true } = {}) {
  const g = new THREE.Group();
  if (it.kind === 'note') return g; // text notes live on the plan only
  const w = it.w * M, d = it.d * M, h = it.h * M, c = it.color;
  const accent = state.mood.roles?.florals || state.mood.palette[1] || '#c8a46a';
  switch (it.kind) {
    case 'roundTable': {
      g.add(mesh(new THREE.CylinderGeometry(w / 2 + 0.02, w / 2 + 0.15, h, 48, 1, true), mat(c, { side: THREE.DoubleSide, roughness: 0.9 }), 0, h / 2, 0));
      g.add(mesh(new THREE.CylinderGeometry(w / 2 + 0.02, w / 2 + 0.02, 0.01, 48), mat(c, { roughness: 0.9 }), 0, h, 0));
      if (!it.invId) g.add(centerpiece(accent, h)); // tables from the inventory come bare — no automatic flowers
      break;
    }
    case 'rectTable': case 'buffet': {
      g.add(mesh(new THREE.BoxGeometry(w, h, d), mat(c, { roughness: 0.9 }), 0, h / 2, 0));
      if (it.kind === 'rectTable' && !it.invId) for (let x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 1.2) { const cp = centerpiece(accent, h); cp.position.x = x; g.add(cp); }
      break;
    }
    case 'cocktail':
      g.add(mesh(new THREE.CylinderGeometry(w / 2, 0.25, h, 32, 1, true), mat(c, { side: THREE.DoubleSide }), 0, h / 2, 0));
      g.add(mesh(new THREE.CylinderGeometry(w / 2, w / 2, 0.02, 32), mat(c), 0, h, 0));
      break;
    case 'sofa': case 'armchair': {
      if (it.style === 'baroque') { baroqueChair(g, it, c); break; }
      const m = texMat(it.finish || 'velvet', c, 2);
      g.add(mesh(new THREE.BoxGeometry(w, 0.42, d), m, 0, 0.21, 0));
      g.add(mesh(new THREE.BoxGeometry(w, h - 0.42, 0.18), m, 0, 0.42 + (h - 0.42) / 2, -d / 2 + 0.09));
      if (it.armless) { // open-ended module on short black feet
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.CylinderGeometry(0.012, 0.008, 0.05), BLACK(), x * (w / 2 - 0.06), 0.025, z * (d / 2 - 0.06)));
        g.children.slice(0, 2).forEach((o) => (o.position.y += 0.05));
        break;
      }
      g.add(mesh(new THREE.BoxGeometry(0.15, 0.25, d), m, -w / 2 + 0.075, 0.55, 0));
      g.add(mesh(new THREE.BoxGeometry(0.15, 0.25, d), m, w / 2 - 0.075, 0.55, 0));
      break;
    }
    case 'bar':
      g.add(mesh(new THREE.BoxGeometry(w, h, d), mat(c, { roughness: 0.4 }), 0, h / 2, 0));
      g.add(mesh(new THREE.BoxGeometry(w + 0.06, 0.04, d + 0.1), mat('#e9e4dc', { roughness: 0.2 }), 0, h + 0.02, 0));
      break;
    case 'stage':
      g.add(mesh(new THREE.BoxGeometry(w, h, d), mat(c, { roughness: 0.5 }), 0, h / 2, 0));
      g.add(mesh(new THREE.BoxGeometry(1.4, 0.9, 0.6), mat('#1d1a18'), 0, h + 0.45, -d / 4));
      break;
    case 'danceFloor':
      g.add(mesh(new THREE.BoxGeometry(w, Math.max(h, 0.02), d), mat(c, { roughness: 0.08, metalness: 0.1 }), 0, 0.01, 0));
      break;
    case 'chuppah': {
      const m = mat(c, { roughness: 0.6 });
      for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, h), m, x, h / 2, z));
      g.add(mesh(new THREE.BoxGeometry(w + 0.1, 0.03, d + 0.1), mat(c, { transparent: true, opacity: 0.7, side: THREE.DoubleSide }), 0, h, 0));
      for (const x of [-w / 2, w / 2]) g.add(mesh(new THREE.SphereGeometry(0.35, 16, 12), mat(accent, { roughness: 1 }), x, h, d / 2));
      break;
    }
    case 'hanging': { // big inflatable moon hung in the air: cratered grey sphere with a soft inner glow
      const r = w / 2, wh = (state.venue?.wallHeight || 320) * M;
      const cy = Math.max(r + 0.3, wh - r - 0.3); // as high as the room allows, 30 cm under the ceiling
      const c2 = document.createElement('canvas'); c2.width = 1024; c2.height = 512;
      const x = c2.getContext('2d'), rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
      x.fillStyle = '#c9c7c2'; x.fillRect(0, 0, 1024, 512);
      for (let i = 0; i < 14; i++) { x.fillStyle = `rgba(90,90,95,${0.25 + rnd() * 0.25})`; x.beginPath(); x.ellipse(rnd() * 1024, 80 + rnd() * 350, 40 + rnd() * 110, 30 + rnd() * 70, rnd() * 3, 0, Math.PI * 2); x.fill(); } // dark seas
      for (let i = 0; i < 420; i++) { const cx = rnd() * 1024, cyy = rnd() * 512, cr = 2 + rnd() ** 3 * 26; x.fillStyle = 'rgba(70,70,75,.35)'; x.beginPath(); x.arc(cx, cyy, cr, 0, Math.PI * 2); x.fill(); x.strokeStyle = 'rgba(245,245,240,.45)'; x.lineWidth = Math.max(1, cr / 6); x.beginPath(); x.arc(cx - cr * 0.15, cyy - cr * 0.15, cr, Math.PI * 0.9, Math.PI * 1.9); x.stroke(); } // craters
      const tex = new THREE.CanvasTexture(c2); tex.colorSpace = THREE.SRGBColorSpace;
      const moon = mesh(new THREE.SphereGeometry(r, 64, 48), new THREE.MeshStandardMaterial({ map: tex, emissive: '#fffaf0', emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.95 }), 0, cy, 0);
      moon.castShadow = false; g.add(moon);
      const wire = mesh(new THREE.CylinderGeometry(0.004, 0.004, Math.max(0.01, wh - cy - r)), mat('#888'), 0, (wh + cy + r) / 2, 0); g.add(wire);
      break;
    }
    case 'platform': { // low white lounge bed / daybed base: slab top on square legs set in from the edge
      const m = mat(c || '#f2f0ec', { roughness: 0.6 }), top = 0.05, leg = 0.05;
      g.add(mesh(new THREE.BoxGeometry(w, top, d), m, 0, h - top / 2, 0));
      for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) g.add(mesh(new THREE.BoxGeometry(leg, h - top, leg), m, sx * (w / 2 - 0.06), (h - top) / 2, sz * (d / 2 - 0.06)));
      g.add(mesh(new THREE.BoxGeometry(w - 0.1, 0.04, 0.03), m, 0, h - top - 0.02, d / 2 - 0.06)); // apron
      break;
    }
    case 'djbooth': { // DJ booth wrapped in long faux fur, decks and mixer on top
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const x = cv.getContext('2d');
      const base = new THREE.Color(c || '#7a0f16');
      x.fillStyle = `#${base.getHexString()}`; x.fillRect(0, 0, 256, 256);
      let sd = 5; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 900; i++) { // long strands hanging down, lighter and darker
        const sx = rnd() * 256, sy = rnd() * 256, len = 30 + rnd() * 70, k = 0.55 + rnd() * 0.9;
        x.strokeStyle = `#${base.clone().multiplyScalar(k).getHexString()}`; x.lineWidth = 1 + rnd() * 2.5;
        x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(sx + (rnd() - 0.5) * 10, sy + len / 2, sx + (rnd() - 0.5) * 14, sy + len); x.stroke();
      }
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(Math.max(1, w / 0.6), Math.max(1, h / 0.6));
      const fur = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, bumpMap: tex, bumpScale: 0.02 });
      // shaggy sides: a box whose side walls bulge a little, top slightly rounded
      const geo = new THREE.BoxGeometry(w, h - 0.02, d, Math.round(w * 20), 6, Math.round(d * 20)), pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) { const py = pos.getY(i); if (py < h / 2 - 0.08) { const f = 1 + 0.03 * Math.sin(pos.getX(i) * 47 + pos.getZ(i) * 31) * (0.5 - py / h); pos.setX(i, pos.getX(i) * f); pos.setZ(i, pos.getZ(i) * f); } }
      geo.computeVertexNormals();
      g.add(mesh(geo, fur, 0, (h - 0.02) / 2, 0));
      const black = mat('#141210', { metalness: 0.4, roughness: 0.4 }), silver = mat('#8d8a85', { metalness: 0.8, roughness: 0.3 });
      g.add(mesh(new THREE.BoxGeometry(Math.min(1.5, w * 0.5), 0.06, Math.min(0.42, d * 0.5)), black, 0, h + 0.01, 0.05)); // mixer + decks base
      for (const sx of [-1, 1]) { const deck = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 32), silver, sx * Math.min(0.5, w * 0.17), h + 0.05, 0.05); g.add(deck); }
      g.add(mesh(new THREE.BoxGeometry(0.3, 0.04, 0.3), black, 0, h + 0.06, 0.05));
      break;
    }
    case 'animal': { // life-size standing cheetah: spotted body, head up, long tail (faces -y like every piece)
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const x = cv.getContext('2d');
      x.fillStyle = c || '#e2b56e'; x.fillRect(0, 0, 256, 256);
      let sd = 11; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      x.fillStyle = '#1c1612'; for (let i = 0; i < 140; i++) { x.beginPath(); x.ellipse(rnd() * 256, rnd() * 256, 3 + rnd() * 4, 3 + rnd() * 3.5, rnd() * 3, 0, Math.PI * 2); x.fill(); }
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(2, 2);
      const fur = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 }), belly = mat('#f2ead8'), dark = mat('#1c1612');
      const L = d, legH = h * 0.5, bodyY = legH + h * 0.12; // the length runs along the piece's depth (toward its front)
      const body = mesh(new THREE.SphereGeometry(1, 24, 16), fur, 0, bodyY, 0); body.scale.set(w * 0.42, h * 0.16, L * 0.34); g.add(body);
      const chest = mesh(new THREE.SphereGeometry(1, 16, 12), belly, 0, bodyY - h * 0.02, -L * 0.22); chest.scale.set(w * 0.36, h * 0.15, L * 0.14); g.add(chest);
      const neck = mesh(new THREE.CylinderGeometry(w * 0.13, w * 0.2, h * 0.28, 12), fur, 0, bodyY + h * 0.14, -L * 0.33); neck.rotation.x = -0.55; g.add(neck);
      const head = mesh(new THREE.SphereGeometry(1, 18, 14), fur, 0, bodyY + h * 0.3, -L * 0.42); head.scale.set(w * 0.2, h * 0.09, L * 0.1); g.add(head);
      const muzzle = mesh(new THREE.SphereGeometry(1, 12, 10), belly, 0, bodyY + h * 0.27, -L * 0.5); muzzle.scale.set(w * 0.1, h * 0.05, L * 0.05); g.add(muzzle);
      for (const sx of [-1, 1]) { const ear = mesh(new THREE.ConeGeometry(w * 0.05, h * 0.05, 8), fur, sx * w * 0.13, bodyY + h * 0.38, -L * 0.42); g.add(ear); }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.CylinderGeometry(w * 0.06, w * 0.05, legH + h * 0.08, 10), fur, sx * w * 0.24, (legH + h * 0.08) / 2, sz * L * 0.24));
      const tail = new THREE.CatmullRomCurve3([new THREE.Vector3(0, bodyY, L * 0.33), new THREE.Vector3(0, bodyY - h * 0.25, L * 0.45), new THREE.Vector3(0, h * 0.08, L * 0.5)]);
      g.add(mesh(new THREE.TubeGeometry(tail, 16, w * 0.035, 8), fur));
      g.add(mesh(new THREE.SphereGeometry(w * 0.045, 8, 6), dark, 0, h * 0.08, L * 0.5));
      break;
    }
    case 'lamp': { // tall table lamp: round black foot, turned black metal stem, cream square shade with black edges
      const metal = mat('#1b1916', { metalness: 0.6, roughness: 0.4 }), shadeH = h * 0.3, sw = w;
      g.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.04, 32), metal, 0, 0.02, 0));
      const prof = [[0, 0], [0.05, 0], [0.04, 0.05], [0.025, 0.12], [0.045, 0.22], [0.02, 0.3], [0.018, 0.55], [0.035, 0.62], [0.016, 0.68], [0.014, 1], [0, 1]]
        .map(([x, y]) => new THREE.Vector2(x, y * (h - shadeH * 0.6)));
      g.add(mesh(new THREE.LatheGeometry(prof, 20), metal, 0, 0.04, 0));
      const shadeGeo = new THREE.CylinderGeometry(sw * 0.33, sw * 0.71, shadeH, 4, 1, true); shadeGeo.rotateY(Math.PI / 4);
      const shade = mesh(shadeGeo, mat(c || '#f1e6c8', { side: THREE.DoubleSide, emissive: '#ffe7b8', emissiveIntensity: 0.55, roughness: 0.9 }), 0, h - shadeH / 2, 0);
      shade.castShadow = false; g.add(shade);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(shadeGeo), new THREE.LineBasicMaterial({ color: '#111' })); edges.position.y = h - shadeH / 2; g.add(edges);
      break;
    }
    case 'statue': { // white figure on a fluted stone column
      const pH = (it.podiumH || 75) * M, r = w / 2;
      const stone = mat(it.trim || '#bfae9c', { roughness: 0.95 });
      if (it.podium === 'square') { // carved square pedestal: wide base, panelled shaft, moulded cap
        const panel = it.podiumTex ? photoMat(it.podiumTex, 1, 1, { roughness: 0.9, sheen: 0 }) : stone;
        g.add(mesh(new THREE.BoxGeometry(w, pH * 0.14, d), stone, 0, pH * 0.07, 0));
        g.add(mesh(new THREE.BoxGeometry(w * 0.86, pH * 0.06, d * 0.86), stone, 0, pH * 0.17, 0));
        g.add(mesh(new THREE.BoxGeometry(w * 0.74, pH * 0.62, d * 0.74), [panel, panel, stone, stone, panel, panel], 0, pH * 0.51, 0));
        g.add(mesh(new THREE.BoxGeometry(w * 0.86, pH * 0.08, d * 0.86), stone, 0, pH * 0.86, 0));
        g.add(mesh(new THREE.BoxGeometry(w * 0.98, pH * 0.1, d * 0.98), stone, 0, pH * 0.95, 0));
      } else {
        const col = new THREE.CylinderGeometry(r * 0.92, r, pH, 24, 1);
        const pos = col.attributes.position; // flutes: push every other edge in a little
        for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i), a = Math.atan2(z, x), k = 1 - 0.04 * (0.5 + 0.5 * Math.cos(a * 12)); pos.setX(i, x * k); pos.setZ(i, z * k); }
        col.computeVertexNormals();
        g.add(mesh(col, stone, 0, pH / 2, 0));
      }
      const marble = mat(c || '#f2efe9', { roughness: 0.45 }), sH = h - pH, s = sH / 0.85;
      g.add(mesh(new THREE.BoxGeometry(r * 1.1, 0.04 * s, r * 0.9), marble, 0, pH + 0.02 * s, 0)); // plinth
      const prof = [[0, 0], [0.11, 0], [0.12, 0.08], [0.13, 0.3], [0.12, 0.42], [0.095, 0.48], [0.085, 0.56], [0.1, 0.64], [0.11, 0.68], [0.06, 0.72], [0.035, 0.75], [0, 0.76]]
        .map(([x, y]) => new THREE.Vector2(x * s, y * s));
      const body = mesh(new THREE.LatheGeometry(prof, 28), marble, 0, pH + 0.04 * s, 0); body.scale.z = 0.7; g.add(body);
      g.add(mesh(new THREE.SphereGeometry(0.055 * s, 20, 16), marble, 0.01 * s, pH + 0.04 * s + 0.8 * s, 0));
      break;
    }
    case 'plant':
      g.add(mesh(new THREE.CylinderGeometry(w / 3, w / 4, 0.4, 20), mat('#e7e0d6'), 0, 0.2, 0));
      const foliage = mesh(new THREE.SphereGeometry(w / 2, 20, 16), mat(c, { roughness: 1 }), 0, 0.4 + h * 0.35, 0);
      foliage.scale.set(1, (h * 0.8) / w, 1);
      g.add(foliage);
      break;
    case 'lowTable': {
      if (it.legs === 'pyramid') { // square top on a tapered wooden pedestal, wider at the floor
        const wood = texMat(it.finish || 'walnut', c, 1);
        g.add(mesh(new THREE.BoxGeometry(w, 0.025, d), wood, 0, h - 0.0125, 0));
        const base = mesh(new THREE.CylinderGeometry(w * 0.2, w * 0.38, h - 0.025, 4, 1), wood, 0, (h - 0.025) / 2, 0); base.rotation.y = Math.PI / 4; g.add(base);
        break;
      }
      cabrioleTable(g, it, c);
      break;
    }
    case 'bistro': {
      if (it.legs === 'cabriole') { cabrioleTable(g, it, c); break; } // a dining-height table on the same curved legs
      const m = texMat('iron', '#1a1816', 2);
      g.add(mesh(new THREE.CylinderGeometry(w / 2, w / 2 - 0.02, 0.04, 48), texMat(it.finish || 'lacquer', c, 1), 0, h - 0.02, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, h - 0.2), m, 0, (h - 0.2) / 2 + 0.16, 0));
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.22, 0), new THREE.Vector3(Math.cos(a) * 0.15, 0.2, Math.sin(a) * 0.15), new THREE.Vector3(Math.cos(a) * 0.27, 0.02, Math.sin(a) * 0.27));
        g.add(mesh(new THREE.TubeGeometry(curve, 12, 0.018, 6), m));
      }
      if (it.cloth) { const cl = linenCloth(1.05, w, it.cloth, 0.32); cl.position.y = h + 0.005; g.add(cl); }
      if (it.candle) g.add(hurricane(h));
      break;
    }
    case 'club': {
      const m = texMat(it.finish || 'leather', c, 1.5);
      g.add(mesh(new THREE.BoxGeometry(w, 0.3, d), m, 0, 0.27, 0));
      g.add(mesh(new THREE.BoxGeometry(w - 0.2, 0.12, d - 0.15), m, 0, 0.48, 0.05));
      g.add(mesh(new THREE.BoxGeometry(w, h - 0.12, 0.16), m, 0, 0.12 + (h - 0.12) / 2, -d / 2 + 0.08));
      for (const x of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.12, 0.55, d), m, x * (w / 2 - 0.06), 0.4, 0));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.CylinderGeometry(0.02, 0.015, 0.12), mat('#3a2216'), x * (w / 2 - 0.06), 0.06, z * (d / 2 - 0.06)));
      break;
    }
    case 'slipper': {
      const m = texMat(it.finish || 'velvet', c, 1.5);
      g.add(mesh(new THREE.BoxGeometry(w, 0.44, d), m, 0, 0.24, 0));
      g.add(mesh(new THREE.BoxGeometry(w, h - 0.44, 0.12), m, 0, 0.46 + (h - 0.46) / 2, -d / 2 + 0.06));
      break;
    }
    case 'channelSofa': {
      const m = texMat(it.finish || 'velvet', c, 3);
      g.add(mesh(new THREE.BoxGeometry(w, 0.32, d), m, 0, 0.3, 0));
      g.add(mesh(new THREE.BoxGeometry(w, h - 0.14, 0.16), m, 0, 0.14 + (h - 0.14) / 2, -d / 2 + 0.08));
      for (const x of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.14, h - 0.2, d), m, x * (w / 2 - 0.07), 0.14 + (h - 0.2) / 2, 0));
      const groove = mat(shade(c, 0.6), { roughness: 1 });
      for (let x = -w / 2 + 0.12; x < w / 2 - 0.1; x += 0.1) g.add(mesh(new THREE.BoxGeometry(0.008, h - 0.5, 0.01), groove, x, 0.46 + (h - 0.5) / 2, -d / 2 + 0.165));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.CylinderGeometry(0.012, 0.006, 0.14), BLACK(), x * (w / 2 - 0.05), 0.07, z * (d / 2 - 0.05)));
      break;
    }
    case 'curvedSofa': {
      const cg = curvedGeom(it), m = texMat(it.finish || 'velvet', c, 1.2);
      const band = (r0, r1, y0, y1) => {
        const s = new THREE.Shape();
        s.absarc(0, 0, r1 * M, cg.a0, cg.a1, false);
        s.absarc(0, 0, r0 * M, cg.a1, cg.a0, true);
        const geo = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 48 });
        geo.rotateX(-Math.PI / 2); // shape (x,y) → (x,-z); extrude goes up
        const mm = mesh(geo, m, 0, y0, -cg.cy * M);
        return mm;
      };
      g.add(band(cg.r, cg.R, 0.08, 0.45));          // seat
      g.add(band(cg.R - 14, cg.R, 0.45, h));        // back
      for (const f of [0.15, 0.5, 0.85]) {
        const a = cg.a0 + (cg.a1 - cg.a0) * f, rr = (cg.R + cg.r) / 2 * M;
        g.add(mesh(new THREE.BoxGeometry(0.07, 0.08, 0.07), BLACK(), Math.cos(a) * rr, 0.04, -cg.cy * M - Math.sin(a) * rr));
      }
      break;
    }
    case 'counter': { // wooden counter on a recessed plinth, brass trim, black marble top
      const wood = texMat('walnut', '#3a2a24', 2, { roughness: 0.5 }), brass = mat('#b8914a', { metalness: 0.85, roughness: 0.3 });
      const top = 0.04, plinth = 0.12;
      g.add(mesh(new THREE.BoxGeometry(w - 0.12, plinth, d - 0.12), wood, 0, plinth / 2, 0));
      g.add(mesh(new THREE.BoxGeometry(w - 0.02, h - plinth - top, d - 0.02), wood, 0, plinth + (h - plinth - top) / 2, 0));
      for (const y of [h - top - 0.16, plinth + 0.18]) g.add(mesh(new THREE.BoxGeometry(w, 0.025, d), brass, 0, y, 0));
      g.add(mesh(new THREE.BoxGeometry(w + 0.02, top, d + 0.02), brass, 0, h - top / 2, 0));
      g.add(mesh(new THREE.BoxGeometry(w - 0.03, 0.006, d - 0.03), texMat('marble', c, 2), 0, h + 0.003, 0));
      break;
    }
    case 'stool': { // round wooden seat on four splayed black hairpin legs with a foot ring
      const steel = texMat('iron', '#151413', 2), seatR = Math.min(w, d) * 0.45;
      g.add(mesh(new THREE.CylinderGeometry(seatR, seatR, 0.035, 32), texMat(it.finish || 'walnut', c, 1), 0, h - 0.018, 0));
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2, top = new THREE.Vector3(Math.cos(a) * seatR * 0.7, h - 0.035, Math.sin(a) * seatR * 0.7);
        const foot = new THREE.Vector3(Math.cos(a) * w * 0.5, 0, Math.sin(a) * w * 0.5);
        g.add(mesh(new THREE.TubeGeometry(new THREE.LineCurve3(top, foot), 1, 0.008, 6), steel));
      }
      const ring = mesh(new THREE.TorusGeometry(w * 0.42, 0.007, 6, 40), steel, 0, h * 0.32, 0); ring.rotation.x = Math.PI / 2; g.add(ring);
      break;
    }
    case 'chair': {
      g.add(chair(c)); // back toward +y in plan, seat facing -y, like every seat
      break;
    }
    case 'pouf': {
      const r = w / 2, fringeH = h * 0.42;
      const tiles = 3, tileH = ((Math.PI * w) / tiles) * 0.38; // photo crops are ~2.6:1
      const body = it.texture ? photoMat(it.texture, tiles, (h - 0.02) / tileH) : texMat('velvet', c, 2);
      const top = it.texture ? photoMat(it.texture, 1.2, 1.2) : body;
      g.add(mesh(new THREE.CylinderGeometry(r, r, h - 0.02, 48, 1, true), body, 0, (h - 0.02) / 2, 0));
      const cap = mesh(new THREE.CylinderGeometry(r - 0.01, r, 0.04, 48), [body, top, top], 0, h - 0.02, 0);
      g.add(cap);
      const piping = texMat('velvet', new THREE.Color(it.trim || '#7a2418').multiplyScalar(0.6), 4);
      for (const y of [h - 0.05, h - 0.13]) { const t = mesh(new THREE.TorusGeometry(r + 0.004, 0.008, 8, 64), piping, 0, y, 0); t.rotation.x = Math.PI / 2; g.add(t); }
      const fringe = photoMat('assets/textures/fringe.jpg', 6, 1, { side: THREE.DoubleSide, color: new THREE.Color(it.trim || '#ffffff') });
      g.add(mesh(new THREE.CylinderGeometry(r + 0.012, r + 0.028, fringeH, 64, 1, true), fringe, 0, fringeH / 2 + 0.005, 0));
      const band = mesh(new THREE.TorusGeometry(r + 0.013, 0.012, 8, 64), piping, 0, fringeH, 0); band.rotation.x = Math.PI / 2; g.add(band);
      break;
    }
    case 'cushion': {
      const face = it.texture ? photoMat(it.texture, 1, 1) : texMat('velvet', c, 1);
      const side = texMat('velvet', it.trim || '#8a6a2a', 2);
      const cu = mesh(new THREE.BoxGeometry(w, h, d), [side, side, side, side, face, face], 0, h / 2, 0);
      g.add(cu);
      break;
    }
    case 'bench': {
      const m = texMat(it.finish || 'velvet', c, 2.5);
      g.add(mesh(new THREE.BoxGeometry(w, 0.33, d), m, 0, 0.12 + 0.165, 0));
      g.add(mesh(new THREE.BoxGeometry(w, h - 0.12, 0.15), m, 0, 0.12 + (h - 0.12) / 2, -d / 2 + 0.075));
      const groove = mat(shade(c, 0.55), { roughness: 1 });
      const panels = Math.max(2, Math.round(w / 0.4));
      for (let i = 1; i < panels; i++) g.add(mesh(new THREE.BoxGeometry(0.008, h - 0.47, 0.01), groove, -w / 2 + (w * i) / panels, 0.45 + (h - 0.45) / 2, -d / 2 + 0.152));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.CylinderGeometry(0.01, 0.007, 0.12), BLACK(), x * (w / 2 - 0.06), 0.06, z * (d / 2 - 0.06)));
      break;
    }
    case 'loungeChair': { // upholstered shell on a black steel frame with an X stretcher
      const m = texMat(it.finish || 'velvet', c, 1.5), steel = texMat('iron', '#151413', 2);
      const legH = 0.2;
      g.add(mesh(new THREE.BoxGeometry(w - 0.14, 0.18, d - 0.1), m, 0, legH + 0.09 + 0.12, 0.03));
      g.add(mesh(new THREE.BoxGeometry(w - 0.1, h - legH, 0.1), m, 0, legH + (h - legH) / 2, -d / 2 + 0.05));
      for (const x of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.08, 0.42, d), m, x * (w / 2 - 0.04), legH + 0.21 + 0.1, 0));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, legH + 0.1), steel, x * (w / 2 - 0.08), (legH + 0.1) / 2, z * (d / 2 - 0.08)));
      const diag = Math.hypot(w - 0.16, d - 0.16);
      for (const s of [1, -1]) { const b = mesh(new THREE.CylinderGeometry(0.008, 0.008, diag), steel, 0, 0.08, 0); b.rotation.z = Math.PI / 2; b.rotation.y = s * Math.atan2(d - 0.16, w - 0.16); g.add(b); }
      break;
    }
    default:
      g.add(mesh(new THREE.BoxGeometry(w, h, d), mat(c), 0, h / 2, 0));
  }
  if (chairs) for (const ch of chairPositions(it)) {
    const cm = chair(state.mood.roles?.chairs || state.mood.palette[2] || '#e8e0d4');
    cm.position.set(ch.x * M, 0, -ch.y * M);
    cm.rotation.y = ch.a + Math.PI;
    g.add(cm);
  }
  return g;
}

function centerpiece(color, h) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.25, 16), mat('#ffffff', { transparent: true, opacity: 0.5, roughness: 0.05 }), 0, h + 0.13, 0));
  g.add(mesh(new THREE.SphereGeometry(0.2, 16, 12), mat(color, { roughness: 1 }), 0, h + 0.35, 0));
  const flame = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 12), mat('#fff5e0', { emissive: '#ffcc88', emissiveIntensity: 2 }), 0.28, h + 0.06, 0);
  g.add(flame);
  return g;
}
