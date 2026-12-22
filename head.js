// 真人臉型的頭：MakeHuman（CC0）頭型＋卡通上色＋程式做的頭髮與表情
import * as THREE from 'three';
import { HEAD, EYE, LASH } from './headdata.js';

const dec = (s, T) => new T(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);
const load = o => ({ p: Float32Array.from(dec(o.p, Int16Array), v => v / 1e4), i: dec(o.i, Uint16Array) });
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const EX = 0.29, EY = 0.2; // 眼睛中心

// 眼睛放大：以眼睛為中心往外推，越遠影響越小
function bigEyes(p, k) {
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 2] < 0.45) continue;
    for (const s of [-1, 1]) {
      const dx = p[i] - s * EX, dy = p[i + 1] - EY, w = 1 - smooth(0.06, 0.46, Math.hypot(dx, dy));
      if (w > 0) { p[i] += dx * (k - 1) * 0.75 * w; p[i + 1] += dy * (k - 1) * 3.7 * w; }
    }
  }
}
const short = y => 0.13 * Math.min(0.95, Math.max(0, 0.12 - y)); // 眼睛以下縮短
function cute(p) {
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] < -0.4) { // 脖子收成細的圓柱，肩膀外擴的部分收進來
      const w = Math.max(smooth(-0.6, -0.8, p[i + 1]) * (1 - smooth(0.42, 0.62, p[i + 2])), smooth(-0.4, -0.6, p[i + 1]) * (1 - smooth(0.05, 0.4, p[i + 2]))), d = Math.hypot(p[i], p[i + 2] + 0.02), m = 0.23;
      if (d > m) { const f = 1 + (m / d - 1) * w; p[i] *= f; p[i + 2] = (p[i + 2] + 0.02) * f - 0.02; }
    }
    const y = p[i + 1], z = p[i + 2];
    if (y > 0.5) { const w = smooth(0.5, 0.66, y) * 0.09; p[i] *= 1 - w; p[i + 1] -= (y - 0.27) * w; p[i + 2] = 0.09 + (z - 0.09) * (1 - w); }
    if (z > 0.35 && y < 0.05) {
      const n = Math.exp(-((p[i] / 0.15) ** 2) - (((y + 0.14) / 0.13) ** 2)); p[i] *= 1 - 0.22 * n; p[i + 2] -= 0.05 * n;
      p[i] *= 1 - 0.1 * smooth(-0.3, -0.7, y);
    }
    p[i + 1] += short(y);
  }
}
const raw = { head: load(HEAD), eye: load(EYE), lash: load(LASH) };
function geoOf(o, p) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(new THREE.BufferAttribute(o.i, 1)); g.computeVertexNormals();
  return g;
}
// 臉的貼圖座標：從正面投影，後腦勺固定取一塊素皮膚
const U0 = -0.9, V0 = -1, SPAN = 1.8;
function faceUV(g, p) {
  const uv = new Float32Array(p.length / 3 * 2);
  for (let i = 0, k = 0; i < p.length; i += 3, k += 2) {
    const front = p[i + 2] > 0.15;
    uv[k] = front ? (p[i] - U0) / SPAN : 0.5; uv[k + 1] = front ? (p[i + 1] - V0) / SPAN : 0.93;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export const toonRamp = (() => { // 三階明暗，邊界帶一點點柔
  const n = 64, d = new Uint8Array(n * 4);
  for (let k = 0; k < n; k++) { const x = k / (n - 1), v = 0.62 + 0.2 * smooth(0.36, 0.44, x) + 0.18 * smooth(0.6, 0.68, x); d.set([v * 255, v * 255, v * 255, 255], k * 4); }
  const t = new THREE.DataTexture(d, n, 1); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();
// 顏色補一點自發光，不然店裡的燈會把粉色壓成土色
export const toon = (color, x = {}) => new THREE.MeshToonMaterial({ color, gradientMap: toonRamp, emissive: color, emissiveIntensity: 0.32, ...x });

function drawFace(g, S, v, o) { // v：0 開心～1 氣炸
  const X = x => (x - U0) / SPAN * S, Y = y => (1 - (y - V0) / SPAN) * S, L = l => l / SPAN * S;
  const mad = smooth(0.35, 0.85, v);
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  const spot = (x, y, r, c) => { const q = g.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), L(r)); q.addColorStop(0, c); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(X(x - r), Y(y + r), L(2 * r), L(2 * r)); };
  for (const s of [-1, 1]) {
    spot(s * 0.4, -0.1, 0.24, `rgba(255,120,120,${o.female ? 0.38 + mad * 0.2 : 0.12})`);
    spot(s * EX, EY + 0.06, 0.24, o.female ? 'rgba(214,130,110,.28)' : 'rgba(190,130,100,.15)');
    spot(s * 0.05, -0.2, 0.05, 'rgba(180,95,80,.25)');
  }
  // 嘴唇：上唇兩個小山，下唇一道弧
  const my = -0.44, lw = o.female ? 0.15 : 0.19, lh = o.female ? 0.72 : 1;
  g.fillStyle = o.lips;
  g.beginPath(); g.moveTo(X(-lw), Y(my)); g.quadraticCurveTo(X(-0.1), Y(my + 0.07 * lh), X(-0.035), Y(my + 0.085 * lh)); g.quadraticCurveTo(X(0), Y(my + 0.06 * lh), X(0.035), Y(my + 0.085 * lh)); g.quadraticCurveTo(X(0.1), Y(my + 0.07 * lh), X(lw), Y(my));
  g.quadraticCurveTo(X(0.11), Y(my - 0.1 * lh), X(0), Y(my - 0.1 * lh)); g.quadraticCurveTo(X(-0.11), Y(my - 0.1 * lh), X(-lw), Y(my)); g.fill();
  g.strokeStyle = 'rgba(90,25,35,.8)'; g.lineWidth = L(0.012); g.lineCap = 'round'; g.beginPath(); g.moveTo(X(-lw), Y(my)); g.quadraticCurveTo(X(-0.08), Y(my + 0.008), X(0), Y(my - 0.006)); g.quadraticCurveTo(X(0.08), Y(my + 0.008), X(lw), Y(my)); g.stroke();
  if (o.female) { g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(X(0), Y(my - 0.055), L(0.05), L(0.012), 0, 0, 7); g.fill(); }
  // 眉毛：越氣，眉頭越往下壓
  g.fillStyle = o.brow;
  for (const s of [-1, 1]) {
    const w = o.female ? 0.021 : 0.034, iy = 0.4 - mad * 0.1, oy = 0.4 + mad * 0.045, mid = 0.445 - mad * 0.03;
    g.beginPath(); g.moveTo(X(s * 0.13), Y(iy + w)); g.quadraticCurveTo(X(s * 0.3), Y(mid + w), X(s * 0.47), Y(oy)); g.quadraticCurveTo(X(s * 0.3), Y(mid - w), X(s * 0.13), Y(iy - w)); g.fill();
  }
  if (mad > 0.5) { g.strokeStyle = `rgba(140,60,50,${(mad - 0.5) * 1.1})`; g.lineWidth = L(0.012); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(s * 0.035), Y(0.3)); g.lineTo(X(s * 0.05), Y(0.38)); g.stroke(); } }
}
const eyeTex = {};
function eyeTexture(color) {
  if (eyeTex[color]) return eyeTex[color];
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#fbf7f4'; g.fillRect(0, 0, 256, 256); g.translate(0, 10);
  const q = g.createLinearGradient(0, 50, 0, 206); q.addColorStop(0, '#1b0f0c'); q.addColorStop(0.55, color); q.addColorStop(1, '#a8714a');
  g.fillStyle = q; g.beginPath(); g.arc(128, 128, 84, 0, 7); g.fill(); g.lineWidth = 7; g.strokeStyle = '#1b0f0c'; g.stroke();
  g.fillStyle = '#0d0706'; g.beginPath(); g.arc(128, 128, 33, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(156, 98, 19, 0, 7); g.fill(); g.beginPath(); g.arc(102, 160, 9, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return eyeTex[color] = t;
}

// 頭髮：從頭頂往四周長的一片網格，每個方向長度不同（瀏海短、鬢角中、後面長）
function hairGeo(female) {
  const NA = 144, NT = 26, pos = [], col = [], idx = [];
  const rx = 0.8, ry = 0.94, rz = 0.98, cy = 0.27, cz = 0.09;
  const noise = a => Math.sin(a * 17) * 0.5 + Math.sin(a * 31 + 1) * 0.3 + Math.sin(a * 53 + 2) * 0.2;
  for (let a = 0; a <= NA; a++) {
    const th = a / NA * Math.PI * 2, d = Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) / Math.PI * 180; // 0＝正前方
    let end;
    if (female) end = d < 34 ? 0.47 - 0.08 * smooth(8, 34, d) + Math.abs(Math.sin(th * 19 + 0.6)) * 0.055 : d < 42 ? 0.4 - smooth(34, 42, d) * 0.9 : -0.75 - smooth(42, 95, d) * 0.85 + noise(th) * 0.025;
    else end = d < 50 ? 0.6 + noise(th) * 0.05 : d < 80 ? 0.6 - smooth(50, 80, d) * 0.4 : d < 105 ? 0.24 : 0.24 - smooth(105, 135, d) * 0.55;
    const maxPhi = end > cy ? Math.acos(Math.min(1, (end - cy) / ry)) : Math.PI / 2, drop = Math.max(0, cy - end), arc = maxPhi * 0.95, total = arc + drop;
    for (let t = 0; t <= NT; t++) {
      const s = t / NT * total, phi = Math.min(maxPhi, s / 0.95), down = Math.max(0, s - arc), q = t / NT;
      const ridge = 1 + (female ? 0.022 : 0.03) * noise(th * 1.0) * smooth(0.1, 0.5, q), flare = female ? 1 - 0.1 * smooth(0.0, 0.5, down) * (d > 72 ? 0.6 : 0.2) - 0.1 * smooth(0.85, 1, q) * (down > 0 ? 1 : 0) : 1 - 0.13 * smooth(0, 0.5, down) - 0.05 * smooth(0.8, 1, q);
      const r = Math.sin(phi) * ridge * flare, y = cy + ry * Math.cos(phi) - down;
      pos.push(rx * r * Math.sin(th), y, cz + rz * r * Math.cos(th));
      const shine = Math.exp(-(((y - 0.98 - noise(th) * 0.03) / 0.06) ** 2)) * 0.55 + 1 - 0.18 * q + 0.16 * (Math.sin(th * 61) * 0.6 + Math.sin(th * 97 + 1) * 0.4) * smooth(0.05, 0.3, q); col.push(shine, shine, shine);
    }
  }
  const W = NT + 1;
  for (let a = 0; a < NA; a++) for (let t = 0; t < NT; t++) { const k = a * W + t; idx.push(k, k + 1, k + W, k + W, k + 1, k + W + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const cache = {};
const HAIR = f => cache[f ? 'hf' : 'hm'] ??= hairGeo(f);

export function makeHead(o) {
  o = { female: true, skin: '#f6d0b0', hair: '#4a2a1c', lips: 'rgba(222,92,104,.72)', eye: '#5a3320', ...o };
  if (!o.female) o.lips = o.lipsM || 'rgba(190,110,95,.5)';
  o.brow = o.brow || new THREE.Color(o.hair).multiplyScalar(0.8).getStyle();
  const root = new THREE.Group(), g = new THREE.Group(); root.add(g); g.scale.setScalar(o.female ? 0.222 : 0.2); g.position.y = o.female ? 0.005 : 0.03;
  const k = o.female ? 1.34 : 1.12;
  const p0 = raw.head.p.slice(), l0 = raw.lash.p.slice(); bigEyes(p0, k); bigEyes(l0, k); const flat = p0.slice(); if (o.female) cute(p0);
  const hg = geoOf(raw.head, p0.slice());
  if (o.female) { // 脖子用身體那根圓柱，頭型自帶的脖子拿掉
    const neck = v => flat[v * 3 + 1] < -0.55 && flat[v * 3 + 2] < 0.45, ix = [];
    for (let i = 0; i < raw.head.i.length; i += 3) { const t = [raw.head.i[i], raw.head.i[i + 1], raw.head.i[i + 2]]; if (!t.some(neck)) ix.push(...t); }
    hg.setIndex(ix);
  } faceUV(hg, flat);
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const cx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const skin = toon(o.skin, { map: tex, emissiveMap: tex }), face = new THREE.Mesh(hg, skin); face.castShadow = true; g.add(face);
  // 眼球與睫毛
  const eg = geoOf(raw.eye, raw.eye.p.slice()), ep = eg.attributes.position.array, eu = new Float32Array(ep.length / 3 * 2), R = 0.135;
  for (let i = 0, n = 0; i < ep.length; i += 3, n += 2) { eu[n] = (ep[i] - 0.275) / (2 * R) + 0.5; eu[n + 1] = (ep[i + 1] - 0.195) / (2 * R) + 0.5; }
  eg.setAttribute('uv', new THREE.BufferAttribute(eu, 2));
  const eyeM = new THREE.MeshBasicMaterial({ map: eyeTexture(o.eye), side: THREE.DoubleSide }), lashM = new THREE.MeshBasicMaterial({ color: '#1d1210', side: THREE.DoubleSide });
  const lashes = [];
  for (const s of [1, -1]) {
    const h = new THREE.Group(); h.position.set(s * EX, EY, 0.75); g.add(h);
    const e = new THREE.Mesh(eg, eyeM); e.scale.set(s * 1.3, 1.45, 1); e.position.set(-s * 0.275 * 1.3, -0.195 * 1.45, -0.75); h.add(e);
    const l = new THREE.Mesh(geoOf(raw.lash, l0.slice()), lashM); l.scale.x = s; l.visible = o.female; g.add(l); lashes.push(l);
  }
  const hair = new THREE.Mesh(HAIR(o.female), toon(o.hair, { vertexColors: true, side: THREE.DoubleSide })); hair.castShadow = true; g.add(hair);

  // 表情：嘴角、眼皮跟著怒氣動
  const move = [];
  for (let i = 0; i < p0.length; i += 3) {
    const rp = flat, x = Math.abs(rp[i]), y = rp[i + 1], z = rp[i + 2]; if (z < 0.4) continue;
    const c = Math.exp(-(((x - 0.2) / 0.1) ** 2) - (((y + 0.44) / 0.1) ** 2)), up = Math.exp(-(((x - EX) / 0.17) ** 2) - (((y - EY - 0.1) / 0.075) ** 2)), lo = Math.exp(-(((x - EX) / 0.15) ** 2) - (((y - EY + 0.1) / 0.06) ** 2));
    if (c > 0.02 || up > 0.02 || lo > 0.02) move.push([i, c, up, lo]);
  }
  let last = -1;
  function set(v) {
    v = Math.min(1, Math.max(0, v)); const n = Math.round(v * 40) / 40; if (n === last) return; last = n;
    const mad = smooth(0.35, 0.85, n), happy = 1 - smooth(0.1, 0.4, n), a = hg.attributes.position.array;
    for (const [i, c, up, lo] of move) {
      a[i] = p0[i] + Math.sign(p0[i]) * c * (happy * 0.02 - mad * 0.02);
      a[i + 1] = p0[i + 1] + c * (happy * 0.065 - mad * 0.085) - up * mad * 0.05 + lo * (happy * 0.025 + mad * 0.02);
    }
    hg.attributes.position.needsUpdate = true;
    for (const l of lashes) { const q = l.geometry.attributes.position; for (let i = 1; i < l0.length; i += 3) q.array[i] = l0[i] - mad * 0.045; q.needsUpdate = true; }
    drawFace(cx, 1024, n, o); tex.needsUpdate = true;
  }
  set(0.2);
  return { root, set, skin, base: skin.color.clone(), hair };
}
