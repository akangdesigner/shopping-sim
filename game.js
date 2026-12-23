import * as THREE from 'three';
import { RoomEnvironment } from './lib/RoomEnvironment.js';
import { RoundedBoxGeometry } from './lib/RoundedBoxGeometry.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ================= 基本設定 =================
const EASE = 0.9;                  // 難度：1＝原本，0.9＝怒氣漲幅、體力消耗、吵架扣血少一成，作答時間多一成
const GAME_SECONDS = 360;          // 14:00 → 21:00
const CORR_HALF = 6;               // 走廊半寬
const SHOP_DEPTH = 12;             // 店深
const SHOP_LEN = 20;               // 每間店長度
const SHOP_N = 11;                 // 一邊幾間
const WALL_H = 4.0;                // 天花板高

const renderer = new THREE.WebGLRenderer({ antialias: true });
const isPhone = matchMedia('(pointer: coarse)').matches || location.search.includes('touch');
if (isPhone) document.body.classList.add('touch'); // 手機：兩個圓圈一直顯示
renderer.setPixelRatio(Math.min(devicePixelRatio, isPhone ? 1.75 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#e9e4dc');
scene.fog = new THREE.Fog('#e9e4dc', 35, 85);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.42;
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 95);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

scene.add(new THREE.HemisphereLight('#fff8ee', '#a08a74', 0.6));
const sun = new THREE.DirectionalLight('#ffe9cc', 2.1); // 跟著玩家走的主光
sun.castShadow = true;
sun.shadow.mapSize.set(isPhone ? 1024 : 2048, isPhone ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 45 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
scene.add(sun, sun.target);

let curParent = scene;             // 蓋店的時候換成那間店的群組
const matCache = {};
function mat(c, rough = 0.72, metal = 0) {
  const k = `${c}|${rough}|${metal}`;
  return matCache[k] || (matCache[k] = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal }));
}
const CHROME = () => mat('#c9c9cc', 0.25, 0.95), GOLD = () => mat('#d2a85a', 0.28, 0.9);
const glow = (c, i = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) });
function mesh(geo, material, x = 0, y = 0, z = 0, parent = curParent, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  parent.add(m); return m;
}
const geoCache = {};
function boxGeo(w, h, d) {         // 小東西帶圓角，牆面用直角
  const k = `${w}|${h}|${d}`;
  if (geoCache[k]) return geoCache[k];
  const s = Math.min(w, h, d);
  return (geoCache[k] = Math.max(w, h, d) > 6 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, Math.min(0.045, s * 0.25)));
}
function box(w, h, d, color, x = 0, y = 0, z = 0, parent = curParent) {
  return mesh(boxGeo(w, h, d), color.isMaterial ? color : mat(color), x, y, z, parent);
}
function cyl(r1, r2, h, material, x, y, z, parent = curParent, seg = 20) {
  return mesh(new THREE.CylinderGeometry(r1, r2, h, seg), material, x, y, z, parent);
}

// ================= 碰撞 =================
const colliders = [];
function addCollider(x1, x2, z1, z2, top = 1) {
  colliders.push({ minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minZ: Math.min(z1, z2), maxZ: Math.max(z1, z2), top });
}
function solid(w, h, d, color, x, y, z) { // 會擋人的方塊
  const m = box(w, h, d, color, x, y, z);
  addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y + h / 2);
  return m;
}
function collide(p, r) {
  for (const b of colliders) {
    const cx = clamp(p.x, b.minX, b.maxX), cz = clamp(p.z, b.minZ, b.maxZ);
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      p.x = cx + dx / d * r; p.z = cz + dz / d * r;
    } else {
      const pen = [[p.x - b.minX + r, -1, 0], [b.maxX - p.x + r, 1, 0], [p.z - b.minZ + r, 0, -1], [b.maxZ - p.z + r, 0, 1]].sort((a, c) => a[0] - c[0])[0];
      p.x += pen[1] * pen[0]; p.z += pen[2] * pen[0];
    }
  }
}
// 鏡頭往後拉時撞到牆就停在牆前面
function cameraReach(from, to) {
  for (let t = 0.15; t <= 1; t += 0.02) {
    const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t, z = from.z + (to.z - from.z) * t;
    for (const c of colliders) if (c.top > y - 0.1 && x > c.minX - 0.2 && x < c.maxX + 0.2 && z > c.minZ - 0.2 && z < c.maxZ + 0.2) return Math.max(0.15, t - 0.08);
  }
  return 1;
}

// ================= 貼圖 =================
function canvasTex(w, h, draw, repeat) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const marble = (base, vein, rep) => canvasTex(1024, 1024, (g, w) => { // 4×4 片大理石磚
  const s = w / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    g.save(); g.beginPath(); g.rect(i * s, j * s, s, s); g.clip();
    g.fillStyle = base; g.fillRect(i * s, j * s, s, s);
    g.fillStyle = `rgba(110,85,60,${Math.random() * 0.06})`; g.fillRect(i * s, j * s, s, s);
    for (let k = 0; k < 7; k++) {
      let x = i * s + Math.random() * s, y = j * s + Math.random() * s, a = rand(0.4, 1.2);
      g.strokeStyle = vein; g.globalAlpha = rand(0.05, 0.28); g.lineWidth = rand(0.6, 3);
      g.beginPath(); g.moveTo(x, y);
      for (let q = 0; q < 14; q++) { a += rand(-0.45, 0.45); x += Math.cos(a) * 22; y += Math.sin(a) * 22; g.lineTo(x, y); }
      g.stroke();
    }
    g.restore();
    g.strokeStyle = 'rgba(120,105,90,.45)'; g.lineWidth = 2; g.strokeRect(i * s, j * s, s, s);
  }
}, rep);
const wood = (base, rep) => canvasTex(1024, 1024, (g, w) => { // 木地板
  const ph = w / 8;
  for (let r = 0; r < 8; r++) for (let c = -1; c < 3; c++) {
    const x = c * w / 2 + (r % 2) * w / 4, y = r * ph;
    g.fillStyle = base; g.fillRect(x, y, w / 2, ph);
    g.fillStyle = `rgba(70,35,10,${Math.random() * 0.2})`; g.fillRect(x, y, w / 2, ph);
    for (let k = 0; k < 16; k++) { g.strokeStyle = `rgba(70,38,14,${rand(0.04, 0.16)})`; g.lineWidth = rand(0.5, 2); const yy = y + Math.random() * ph; g.beginPath(); g.moveTo(x, yy); g.bezierCurveTo(x + 160, yy + rand(-5, 5), x + 340, yy + rand(-5, 5), x + w / 2, yy); g.stroke(); }
    g.strokeStyle = 'rgba(40,20,8,.5)'; g.lineWidth = 2; g.strokeRect(x, y, w / 2, ph);
  }
}, rep);
function textTexture(text, bg, fg = '#222', w = 512, h = 160) {
  return canvasTex(w, h, g => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = fg; g.font = `800 ${h * 0.52}px "PingFang TC","Noto Sans TC",sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4);
  });
}
const signTex = (text, fg) => canvasTex(1024, 160, (g, w, h) => { // 招牌：深色底＋發光字
  g.fillStyle = '#1d1b1e'; g.fillRect(0, 0, w, h);
  g.shadowColor = fg; g.shadowBlur = 26; g.fillStyle = '#fffaf0';
  g.font = '700 88px "PingFang TC","Noto Sans TC",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.letterSpacing = '18px'; g.fillText(text, w / 2 + 9, h / 2 + 4); g.fillText(text, w / 2 + 9, h / 2 + 4);
});
const shelfTex = kind => canvasTex(1024, 640, (g, w, h) => { // 一整面貨架
  g.fillStyle = '#5b4636'; g.fillRect(0, 0, w, h);
  const rows = 5, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const gr = g.createLinearGradient(0, r * rh, 0, (r + 1) * rh); gr.addColorStop(0, '#2c211a'); gr.addColorStop(1, '#6e5644');
    g.fillStyle = gr; g.fillRect(8, r * rh + 8, w - 16, rh - 16);
    let x = 14;
    while (x < w - 40) {
      const bw = kind === 'book' ? rand(12, 30) : rand(34, 70), bh = kind === 'book' ? rand(70, 100) : rand(40, 92);
      g.fillStyle = `hsl(${rand(0, 360)},${rand(15, 50)}%,${rand(30, 75)}%)`; g.fillRect(x, (r + 1) * rh - 10 - bh, bw, bh);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + bw * 0.25, (r + 1) * rh - 10 - bh * 0.75, bw * 0.5, bh * 0.14);
      x += bw + (kind === 'book' ? 1 : 10);
    }
    g.fillStyle = '#a98a6c'; g.fillRect(0, (r + 1) * rh - 10, w, 10);
  }
});
const poster = (hue, line) => canvasTex(512, 720, (g, w, h) => { // 燈箱海報
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, `hsl(${hue},55%,88%)`); gr.addColorStop(1, `hsl(${hue},45%,62%)`);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(w * 0.62, h * 0.42, 170, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = '800 64px "PingFang TC",sans-serif'; g.fillText(line, 40, h - 90);
  g.font = '500 30px "PingFang TC",sans-serif'; g.fillText('滿 3000 送 3 塊（限用一次）', 40, h - 40);
});

// ================= 走廊 =================
const plants = [];
const CORR_START = 8, CORR_END = -(SHOP_N * SHOP_LEN) - 2;
const ceilMat = new THREE.MeshStandardMaterial({ color: '#f4eee4', roughness: 0.95, emissive: '#fff0dc', emissiveIntensity: 0.28 }), lampMat = glow('#fff4e0', 1.6);
{
  const len = CORR_START - CORR_END, mid = (CORR_START + CORR_END) / 2;
  const plane = (w, h, m, x, y, z, rx) => { const p = mesh(new THREE.PlaneGeometry(w, h), m, x, y, z, scene, false); p.rotation.x = rx; return p; };
  plane(CORR_HALF * 2, len, new THREE.MeshStandardMaterial({ map: marble('#d9cbb8', '#6f5a45', [2, len / 6]), roughness: 0.22, metalness: 0.05, envMapIntensity: 1.3 }), 0, 0, mid, -Math.PI / 2);
  for (const s of [-1, 1]) { // 兩側深色收邊
    const e = plane(0.5, len, mat('#5a4a40', 0.25), s * (CORR_HALF - 0.45), 0.006, mid, -Math.PI / 2); e.receiveShadow = true;
    mesh(new THREE.BoxGeometry(1.8, 0.25, len), ceilMat, s * (CORR_HALF - 0.9), WALL_H + 0.1, mid, scene, false);
    mesh(new THREE.BoxGeometry(0.06, 0.05, len), lampMat, s * (CORR_HALF - 1.85), WALL_H + 0.02, mid, scene, false);
  }
  plane(CORR_HALF * 2, len, ceilMat, 0, WALL_H + 0.55, mid, Math.PI / 2);
  for (let z = 4; z > CORR_END; z -= 5) mesh(new THREE.BoxGeometry(3.2, 0.05, 0.28), lampMat, 0, WALL_H + 0.5, z, scene, false);
  // 頭尾牆
  for (const z of [CORR_START, CORR_END]) solid(CORR_HALF * 2, WALL_H + 0.6, 0.4, '#d9cdbf', 0, WALL_H / 2, z);
  for (const s of [-1, 1]) {
    solid(0.3, WALL_H, CORR_START + 2, '#d9cdbf', s * CORR_HALF, WALL_H / 2, (CORR_START - 2) / 2);
    const ps = mesh(new THREE.PlaneGeometry(1.7, 2.4), new THREE.MeshBasicMaterial({ map: poster(s > 0 ? 345 : 200, s > 0 ? '週年慶' : '冬季新品') }), s * (CORR_HALF - 0.17), 1.9, 2, scene, false);
    ps.rotation.y = -s * Math.PI / 2;
  }
  const exitSign = mesh(new THREE.PlaneGeometry(4, 0.63), new THREE.MeshBasicMaterial({ map: signTex('電扶梯', '#7ec8e3') }), 0, 2.7, CORR_END + 0.25, scene, false);
  exitSign.castShadow = false;
  // 盆栽
  const leafG = new THREE.SphereGeometry(1, 8, 6);
  for (let z = -22; z > CORR_END + 10; z -= 40) {
    plants.push({ x: 3.6, z });
    cyl(0.5, 0.38, 0.75, mat('#3b3a3c', 0.4), 3.6, 0.375, z, scene, 28); addCollider(3.1, 4.1, z - 0.5, z + 0.5, 0.75);
    cyl(0.45, 0.45, 0.03, mat('#3a2a1e', 1), 3.6, 0.75, z, scene);
    for (let k = 0; k < 26; k++) {
      const a = k * 2.4, up = rand(0.5, 1.25), l = mesh(leafG, mat(pick(['#3f6b3c', '#4f7f46', '#2f5633']), 0.6), 3.6 + Math.cos(a) * 0.3 * up, 0.75 + up * 0.75, z + Math.sin(a) * 0.3 * up, scene);
      l.scale.set(0.09, 0.42, 0.02); l.rotation.set(Math.sin(a) * 0.65, -a, -Math.cos(a) * 0.65);
    }
  }
}

const SHOP_INFO = {
  beauty: { names: ['屈原氏', '寶鴨', '康是沒', '絲芙蘿蔔'], glow: '#ff8fb0', wall: '#f3e3e2', floor: 'tile' },
  shoes: { names: ['阿迪不達', '耐操', '新百不倫', '勃肯雞'], glow: '#ffc987', wall: '#e8ddcd', floor: 'wood' },
  clothes: { names: ['優衣褲', '無印涼品', '古遲到', 'NEET'], glow: '#a9cfff', wall: '#ebe8e2', floor: 'wood' },
  drink: { names: ['五十難', '可不渴'], glow: '#a8e59b', wall: '#dfe6d8', floor: 'tile' },
  tech: { names: ['燦昆蟲', '水果手機行'], glow: '#b9c4ff', wall: '#e6e7ea', floor: 'tile' },
  food: { names: ['大食呆'], glow: '#ffb067', wall: '#f0e2cf', floor: 'tile' },
  book: { names: ['誠實品', '金石糖'], glow: '#ffd9a0', wall: '#e4d6c3', floor: 'wood' },
  claw: { names: ['夾不到', '夾到哭'], glow: '#ff9dd6', wall: '#e9dcf2', floor: 'tile' },
  bed: { names: ['宜家家居然', '席夢失'], glow: '#dcc2ff', wall: '#ebe4ee', floor: 'wood' },
};
const LOGO_NAMES = ['屈原氏', '寶鴨', '康是沒', '絲芙蘿蔔', '阿迪不達', '耐操', '新百不倫', '勃肯雞', '優衣褲', '無印涼品', '古遲到', 'NEET', '五十難', '可不渴', '燦昆蟲', '水果手機行', '誠實品', '金石糖', '寶島眼淚', '小林看不見', '宜家家居然', '席夢失', '香奶奶', '雅詩蘭呆'];
const CANVAS_LOGO = { 夾不到: ['#ff5c93', '#ffd23f', '#4a1430', '🧸'], 夾到哭: ['#ff5c93', '#ffd23f', '#4a1430', '🧸'], 大食呆: ['#f07a2b', '#fff1c9', '#5a2408', '🍜'] }; // 沒有圖檔的招牌直接畫
const logoCache = {};
function logoMat(name) { // 招牌圖（logos/00.jpg～23.jpg），3:1
  const i = LOGO_NAMES.indexOf(name);
  if (i < 0 && CANVAS_LOGO[name]) return logoCache[name] ??= new THREE.MeshBasicMaterial({ toneMapped: false, map: canvasTex(960, 320, (g, w, h) => {
    const [bg, dot, edge, em] = CANVAS_LOGO[name];
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = dot; for (let k = 0; k < 24; k++) for (const y of [20, h - 20]) { g.beginPath(); g.arc(20 + k * 40, y, 8, 0, 7); g.fill(); }
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = '900 200px "PingFang TC","Noto Sans TC",sans-serif'; g.lineJoin = 'round'; g.lineWidth = 26; g.strokeStyle = edge; g.strokeText(name, 60, h / 2 + 8); g.fillStyle = '#fff'; g.fillText(name, 60, h / 2 + 8);
    g.font = '170px sans-serif'; g.fillText(em, 710, h / 2 + 10);
  }) });
  if (i < 0) return null;
  if (!logoCache[name]) {
    const t = new THREE.TextureLoader().load(`logos/${String(i).padStart(2, '0')}.jpg`);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    logoCache[name] = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
  }
  return logoCache[name];
}
const LIP_BRANDS = ['香奶奶', '雅詩蘭呆', '媚比您', '迪奧特曼'];
// 每局重新洗牌：四種特別的店排在前半段、彼此錯開，其他店隨機填進去
const mix = a => { for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
function makeLayout() {
  for (;;) {
    const L = { '-1': Array(11).fill(null), '1': Array(11).fill(null) }, side = () => Math.random() < 0.5 ? -1 : 1, other = [];
    const put = (i, k) => { const s = side(); L[s][i] = k; other.push([-s, i]); };
    const front = pick([[1, 2, 4, 5], [1, 3, 4, 6], [0, 2, 3, 5], [0, 2, 4, 5], [0, 1, 3, 5], [1, 3, 5, 6]]);
    mix(['drink', 'claw', 'tech', 'food']).forEach((k, n) => put(front[n], k));
    const back = mix([7, 8, 9, 10]); mix(['drink', 'claw', 'tech']).forEach((k, n) => put(back[n], k));
    mix(other); ['book', 'bed', 'bed'].forEach((k, n) => { const [s, i] = other[n]; L[s][i] = k; }); // 進不去的店放在特別的店對面
    const rest = mix(['beauty', 'shoes', 'clothes'].flatMap(k => [k, k, k, k]));
    for (let i = 0; i < 11; i++) for (const s of [-1, 1]) L[s][i] ??= rest.pop();
    let ok = true;
    for (let i = 0; i < 11; i++) { if (L[-1][i] === L[1][i]) ok = false; for (const s of [-1, 1]) if (i && L[s][i] === L[s][i - 1]) ok = false; }
    if (ok) return L;
  }
}
const LAYOUT = makeLayout();
const ENTERABLE = new Set(['beauty', 'shoes', 'clothes']);
const shops = [];
const benches = [];
const doorZ = i => -12 - i * SHOP_LEN;

const FLOORS = {
  wood: new THREE.MeshStandardMaterial({ map: wood('#b88a5e', [3, 5]), roughness: 0.42 }),
  tile: new THREE.MeshStandardMaterial({ map: marble('#ddd6cf', '#8f8680', [2, 3.4]), roughness: 0.2, envMapIntensity: 1.2 }),
};
const GLASS = new THREE.MeshStandardMaterial({ color: '#dcebf0', transparent: true, opacity: 0.16, roughness: 0.03, metalness: 0.1, envMapIntensity: 2.2, depthWrite: false, side: THREE.DoubleSide });
const FRAME = mat('#2b292b', 0.35, 0.6);
const shelfMats = { book: new THREE.MeshStandardMaterial({ map: shelfTex('book'), roughness: 0.8 }), goods: new THREE.MeshStandardMaterial({ map: shelfTex('goods'), roughness: 0.7 }) };
const CLOTH = ['#c9b8a3', '#7d8fa5', '#a8483f', '#efe9df', '#3a3d45', '#8a9a7b', '#d7a6a6'];

const shirtGeo = (() => { // 衣服的輪廓
  const s = new THREE.Shape();
  s.moveTo(-0.12, 0.38); s.quadraticCurveTo(0, 0.28, 0.12, 0.38); s.lineTo(0.3, 0.3); s.lineTo(0.42, -0.05); s.lineTo(0.3, -0.1); s.lineTo(0.24, 0.08);
  s.lineTo(0.27, -0.45); s.quadraticCurveTo(0, -0.5, -0.27, -0.45); s.lineTo(-0.24, 0.08); s.lineTo(-0.3, -0.1); s.lineTo(-0.42, -0.05); s.lineTo(-0.3, 0.3); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 }); g.center(); return g;
})();
const capG = new THREE.SphereGeometry(1, 16, 10), smallCyl = new THREE.CylinderGeometry(1, 1, 1, 14);
function shoe(color, x, y, z, ry = 0) {
  const g = new THREE.Group();
  box(0.13, 0.035, 0.34, '#efece6', 0, 0.018, 0, g);
  mesh(capG, mat(color, 0.45), 0, 0.055, 0.06, g).scale.set(0.062, 0.05, 0.11);
  mesh(capG, mat(color, 0.45), 0, 0.085, -0.08, g).scale.set(0.06, 0.075, 0.085);
  g.position.set(x, y, z); g.rotation.y = ry; curParent.add(g);
}
function lipstick(x, y, z, color) { // 回傳膏體，底座跟著它動
  const m = mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.13, 14), mat(color, 0.35), x, y, z);
  mesh(smallCyl, GOLD(), 0, -0.09, 0, m).scale.set(0.05, 0.06, 0.05);
  mesh(smallCyl, mat('#1c1a1c', 0.25), 0, -0.18, 0, m).scale.set(0.058, 0.13, 0.058);
  return m;
}
function mannequin(x, z, ry) {
  const g = new THREE.Group(), w = mat('#f4f1ec', 0.35), c = mat(pick(CLOTH), 0.85), b = mat(pick(CLOTH), 0.85);
  cyl(0.3, 0.3, 0.03, CHROME(), 0, 0.17, 0, g, 28);
  for (const s of [-1, 1]) { mesh(new THREE.CapsuleGeometry(0.075, 0.68, 4, 12), b, s * 0.1, 0.62, 0, g); const a = mesh(new THREE.CapsuleGeometry(0.05, 0.5, 4, 10), c, s * 0.27, 1.3, 0, g); a.rotation.z = s * 0.14; }
  mesh(new THREE.CapsuleGeometry(0.19, 0.36, 6, 18), c, 0, 1.28, 0, g).scale.z = 0.7;
  cyl(0.05, 0.06, 0.14, w, 0, 1.68, 0, g); mesh(capG, w, 0, 1.86, 0, g).scale.set(0.11, 0.15, 0.125);
  g.position.set(x, 0, z); g.rotation.y = ry; curParent.add(g);
}
function wallShelf(kind, x, z, len, s) { // 靠後牆的貨架
  solid(0.45, 2.4, len, '#4d3c30', x, 1.2, z);
  const f = mesh(new THREE.PlaneGeometry(len - 0.1, 2.3), shelfMats[kind], x - s * 0.24, 1.2, z, curParent, false); f.rotation.y = -s * Math.PI / 2;
}

function makeBench(x, z, yaw) { // 椅子面向 yaw
  const g = new THREE.Group(), w = mat('#9a6b44', 0.5);
  for (const dz of [-0.2, 0, 0.2]) box(2.2, 0.06, 0.17, w, 0, 0.47, dz, g);
  for (const dy of [0.68, 0.88]) box(2.2, 0.15, 0.05, w, 0, dy, -0.32, g);
  for (const sx of [-0.9, 0.9]) { box(0.06, 0.44, 0.06, FRAME, sx, 0.22, 0.22, g); box(0.06, 0.95, 0.06, FRAME, sx, 0.48, -0.27, g); box(0.06, 0.05, 0.55, FRAME, sx, 0.42, 0, g); }
  g.position.set(x, 0, z); g.rotation.y = yaw;
  curParent.add(g);
  benches.push({ pos: V(x, 0, z), yaw });
}

// ---------- 夾娃娃機的零件 ----------
const CLAW = { hx: 0.85, hz: 0.6, r: 0.125, base: 0.95, top: 1.42, cx: -0.35, cz: 0.1 }; // 檯面半寬、娃娃半徑、檯面高；左前角是洞口
const TOY_KINDS = ['熊', '豬', '兔子', '鴨子', '青蛙'];
const TOY_COLORS = [['粉紅', '#ff9dbb'], ['黃色', '#ffd84d'], ['藍色', '#7cb8f0'], ['綠色', '#86cf7a'], ['紫色', '#b79af0']];
const toyUnit = new THREE.SphereGeometry(1, 12, 8);
const toyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
function toyGeo(kind) { // 一隻娃娃合成一個網格；c＝0 用娃娃自己的顏色
  const P1 = [[0, -0.045, 0, 0.1, 0.085, 0.085, 0], [0, 0.055, 0.01, 0.088, 0.08, 0.08, 0]];
  const eye = y => [-1, 1].map(e => [e * 0.035, y, 0.083, 0.012, 0.014, 0.008, '#1c1614']);
  const feet = [-1, 1].map(e => [e * 0.055, -0.1, 0.055, 0.035, 0.03, 0.04, 0]), paws = [-1, 1].map(e => [e * 0.098, -0.02, 0.03, 0.028, 0.042, 0.028, 0]);
  if (kind === 0) P1.push(...eye(0.07), [0, 0.035, 0.083, 0.034, 0.026, 0.022, '#fff6e6'], [0, 0.044, 0.104, 0.011, 0.009, 0.007, '#1c1614'], ...[-1, 1].map(e => [e * 0.065, 0.125, 0, 0.032, 0.032, 0.018, 0]));
  if (kind === 1) P1.push(...eye(0.075), [0, 0.042, 0.09, 0.034, 0.025, 0.02, '#ff7fa0'], ...[-1, 1].map(e => [e * 0.012, 0.042, 0.109, 0.006, 0.009, 0.004, '#8a3048']), ...[-1, 1].map(e => [e * 0.055, 0.125, 0.02, 0.026, 0.034, 0.014, 0]));
  if (kind === 2) P1.push(...eye(0.065), [0, 0.04, 0.09, 0.011, 0.009, 0.007, '#ff7fa0'], ...[-1, 1].map(e => [e * 0.038, 0.175, -0.01, 0.022, 0.075, 0.016, 0]), ...[-1, 1].map(e => [e * 0.038, 0.175, 0.004, 0.011, 0.055, 0.008, '#fff0f0']));
  if (kind === 3) P1.push(...eye(0.08), [0, 0.045, 0.1, 0.045, 0.014, 0.034, '#ff9a2e'], [0, 0.14, 0, 0.012, 0.028, 0.012, 0]);
  if (kind === 4) P1.push(...[-1, 1].map(e => [e * 0.048, 0.125, 0.035, 0.032, 0.032, 0.03, 0]), ...[-1, 1].map(e => [e * 0.048, 0.13, 0.06, 0.016, 0.018, 0.012, '#1c1614']), [0, 0.03, 0.086, 0.045, 0.006, 0.006, '#2f5a2a']);
  P1.push(...feet, ...paws);
  return (colorHex => {
    const base = new THREE.Color(colorHex), c = new THREE.Color(), pos = [], nor = [], col = [], idx = [], p = toyUnit.attributes.position, n = toyUnit.attributes.normal, v = new THREE.Vector3();
    for (const [x, y, z, sx, sy, sz, cc] of P1) {
      const o = pos.length / 3; c.copy(cc ? new THREE.Color(cc) : base);
      for (let k = 0; k < p.count; k++) {
        pos.push(p.getX(k) * sx + x, p.getY(k) * sy + y, p.getZ(k) * sz + z);
        v.set(n.getX(k) / sx, n.getY(k) / sy, n.getZ(k) / sz).normalize(); nor.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b);
      }
      for (let k = 0; k < toyUnit.index.count; k++) idx.push(toyUnit.index.getX(k) + o);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    return g;
  });
}
const toyGeoCache = {};
const toyGeoOf = (k, c) => toyGeoCache[`${k}|${c}`] ??= toyGeo(k)(TOY_COLORS[c][1]);
function clawCabinet(g, color, lite) { // g 的 +z 朝玩家、+x 是玩家的右手邊
  const W = CLAW.hx * 2 + 0.12, D = CLAW.hz * 2 + 0.12, H0 = CLAW.base, H1 = H0 + CLAW.top + 0.12, m = mat(color, 0.4);
  box(W, H0 - 0.02, D - 0.1, m, 0, (H0 - 0.02) / 2, -0.05, g); box(W + 0.04, 0.42, D + 0.04, m, 0, H1 + 0.21, 0, g);
  const sg = mesh(new THREE.PlaneGeometry(W - 0.1, 0.34), clawSign, 0, H1 + 0.21, D / 2 + 0.03, g, false); sg.receiveShadow = false;
  for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.05, H1 - H0, 0.05, m, a * (W / 2 - 0.025), (H0 + H1) / 2, b * (D / 2 - 0.025), g);
  mesh(new THREE.PlaneGeometry(W, H1 - H0), clawBack, 0, (H0 + H1) / 2, -D / 2 + 0.01, g, false);
  mesh(new THREE.BoxGeometry(W - 0.1, 0.03, 0.05), lampMat, 0, H1 - 0.03, D / 2 - 0.08, g, false);
  const gl = mesh(new THREE.PlaneGeometry(W - 0.1, H1 - H0), GLASS, 0, (H0 + H1) / 2, D / 2, g, false); gl.receiveShadow = false;
  // 搖桿檯
  box(W, 0.1, 0.26, '#2b2b30', 0, H0 - 0.08, D / 2 + 0.06, g); cyl(0.012, 0.012, 0.13, CHROME(), -0.25, H0 + 0.03, D / 2 + 0.08, g, 8); cyl(0.032, 0.032, 0.05, mat('#e5383b', 0.3), -0.25, H0 + 0.1, D / 2 + 0.08, g, 14); cyl(0.045, 0.045, 0.03, mat('#ffd23f', 0.3), 0.2, H0 - 0.02, D / 2 + 0.08, g, 18);
  box(0.42, 0.32, 0.02, '#1b1b1f', -0.55, 0.38, D / 2 - 0.09, g); // 取物口
  if (lite) { // 旁邊的機台：娃娃用同一批畫
    const n = 22, im = new THREE.InstancedMesh(toyGeoOf(lite % 5, (lite * 2) % 5), toyMat, n), o = new THREE.Object3D();
    for (let k = 0; k < n; k++) { o.position.set(-0.7 + (k % 7) * 0.235 + rand(-0.03, 0.03), H0 + 0.13 + (k > 13 ? rand(0, 0.12) : 0), -0.45 + Math.floor(k / 7) * 0.3 + rand(-0.03, 0.03)); o.rotation.set(rand(-0.5, 0.5), rand(-0.9, 0.9), rand(-0.5, 0.5)); o.updateMatrix(); im.setMatrixAt(k, o.matrix); }
    g.add(im);
  }
}
const clawSign = new THREE.MeshBasicMaterial({ toneMapped: false, map: canvasTex(768, 150, (g, w, h) => {
  g.fillStyle = '#fff3c4'; g.fillRect(0, 0, w, h); g.fillStyle = '#e5383b'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 78px "PingFang TC","Noto Sans TC",sans-serif'; g.fillText('保證夾不到', w / 2, h / 2 + 4);
}) });
const clawBack = new THREE.MeshBasicMaterial({ map: canvasTex(256, 220, (g, w, h) => {
  const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#5a3d8c'); q.addColorStop(1, '#c95f97'); g.fillStyle = q; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.28)'; for (let k = 0; k < 26; k++) { g.beginPath(); g.arc((k * 67) % w, (k * 41) % h, 2 + k % 4, 0, 7); g.fill(); }
}) });
function makeClawGame(g) { // 真的可以玩的那一台
  clawCabinet(g, '#ff7fa8');
  const y0 = CLAW.base, { hx, hz, cx, cz, top } = CLAW;
  // 檯面分兩塊，左前角空出洞口
  box(hx * 2, 0.02, cz + hz, '#f6e9f0', 0, y0 - 0.01, (cz - hz) / 2, g); box(hx - cx, 0.02, hz - cz, '#f6e9f0', (hx + cx) / 2, y0 - 0.01, (hz + cz) / 2, g);
  box(cx + hx, 0.02, hz - cz, '#17141c', (cx - hx) / 2, y0 - 0.015, (hz + cz) / 2, g);
  const lip = new THREE.MeshStandardMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.4, depthWrite: false });
  mesh(new THREE.BoxGeometry(0.02, 0.2, hz - cz), lip, cx, y0 + 0.1, (hz + cz) / 2, g, false); mesh(new THREE.BoxGeometry(cx + hx, 0.2, 0.02), lip, (cx - hx) / 2, y0 + 0.1, cz, g, false);
  const in_ = new THREE.Group(); in_.position.y = y0; g.add(in_);
  const rail = box(hx * 2, 0.04, 0.05, CHROME(), 0, top - 0.02, 0, in_), car = box(0.2, 0.09, 0.2, '#e9e9ee', 0, top - 0.07, 0, in_);
  const cable = cyl(0.008, 0.008, 1, FRAME, 0, 0, 0, in_, 6); cable.castShadow = false;
  const claw = new THREE.Group(); in_.add(claw); cyl(0.05, 0.065, 0.09, CHROME(), 0, 0.17, 0, claw, 18);
  const fingers = [0, 1, 2].map(k => {
    const a = new THREE.Group(); a.rotation.y = k * Math.PI * 2 / 3 + 0.5; claw.add(a);
    const f = new THREE.Group(); f.position.set(0, 0.14, 0.045); a.add(f);
    const u = box(0.028, 0.16, 0.014, CHROME(), 0, -0.07, 0.035, f); u.rotation.x = -0.5;
    const l = box(0.028, 0.13, 0.014, CHROME(), 0, -0.19, 0.04, f); l.rotation.x = 0.5; return f;
  });
  const ring = mesh(new THREE.RingGeometry(0.075, 0.105, 32), new THREE.MeshBasicMaterial({ color: '#ff2d55', transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }), 0, 0, 0, in_, false); ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5; ring.visible = false;
  const mark = mesh(new THREE.ConeGeometry(0.05, 0.1, 4), new THREE.MeshBasicMaterial({ color: '#ffe14d', depthTest: false, toneMapped: false }), 0, 0, 0, in_, false); mark.rotation.x = Math.PI; mark.renderOrder = 6; mark.visible = false;
  const toys = [];
  for (let k = 0; k < 25; k++) {
    const kind = k % 5, c = Math.floor(k / 5), m = mesh(toyGeoOf(kind, c), toyMat, 0, 0, 0, in_);
    m.rotation.set(rand(-0.35, 0.35), rand(-0.7, 0.7), rand(-0.35, 0.35));
    toys.push({ m, name: `${TOY_COLORS[c][0]}${TOY_KINDS[kind]}`, p: V(rand(-hx, hx) * 0.8, 0.3 + k * 0.05, rand(-hz, 0) * 0.8 + (k % 3 ? 0 : 0.25)), vy: 0, chute: false, gone: false });
  }
  const game = { g, in_, rail, car, cable, claw, fingers, ring, mark, toys };
  for (let k = 0; k < 240; k++) stepToys(game, 1 / 60, true);
  return game;
}
function stepToys(c, dt, settle) { // 娃娃往下掉、互相推開；洞口只收從上面掉進來的
  const { hx, hz, r, cx, cz } = CLAW, live = c.toys.filter(t => !t.gone && !t.held);
  for (const t of live) {
    t.vy -= 9 * dt; t.p.y += t.vy * dt;
    if (t.chute) { t.p.x = clamp(t.p.x, -hx + r, cx - r); t.p.z = clamp(t.p.z, cz + r, hz - r); continue; }
    if (t.p.y < r) { t.p.y = r; t.vy = 0; }
  }
  for (let a = 0; a < live.length; a++) for (let b = a + 1; b < live.length; b++) {
    const A = live[a], B2 = live[b]; if (A.chute || B2.chute) continue;
    let dx = B2.p.x - A.p.x, dy = B2.p.y - A.p.y, dz = B2.p.z - A.p.z; const d = Math.hypot(dx, dy, dz), min = r * 1.8;
    if (d >= min) continue;
    if (Math.hypot(dx, dz) < 0.01) dx = 0.01;
    const k = (min - d) / Math.max(d, 0.02) * 0.3; A.p.x -= dx * k; A.p.z -= dz * k; B2.p.x += dx * k; B2.p.z += dz * k; A.p.y -= dy * k; B2.p.y += dy * k;
    if (dy > 0.05) B2.vy = Math.max(B2.vy, 0); else if (dy < -0.05) A.vy = Math.max(A.vy, 0);
  }
  for (const t of live) if (!t.chute) {
    t.p.x = clamp(t.p.x, -hx + r, hx - r); t.p.z = clamp(t.p.z, -hz + r, hz - r); t.p.y = Math.max(r, t.p.y);
    if (t.p.x < cx + r && t.p.z > cz - r) {
      if (!settle && t.p.x < cx && t.p.z > cz && t.p.y > 0.2) t.chute = true;
      else if (cx + r - t.p.x < t.p.z - (cz - r)) t.p.x = cx + r; else t.p.z = cz - r;
    }
  }
  for (const t of live) t.m.position.copy(t.p);
}

function buildShop(side, i, kind) {
  const s = side, zc = doorZ(i), info = SHOP_INFO[kind];
  info.used = (info.used ?? -1) + 1;
  const shopName = info.names[info.used % info.names.length];
  const group = new THREE.Group(); scene.add(group); curParent = group;
  const fx = s * CORR_HALF, bx = s * (CORR_HALF + SHOP_DEPTH), mx = (fx + bx) / 2;
  const z1 = zc - SHOP_LEN / 2, z2 = zc + SHOP_LEN / 2;
  const ix = d => s * (CORR_HALF + d); // 從前牆往內 d 公尺
  const flat = (m, y, rx) => { const p = mesh(new THREE.PlaneGeometry(SHOP_DEPTH, SHOP_LEN), m, mx, y, zc, curParent, false); p.rotation.x = rx; };
  flat(FLOORS[info.floor], 0.004, -Math.PI / 2);
  flat(ceilMat, WALL_H, Math.PI / 2);
  for (const d of [3, 6, 9]) for (const dz of [-7, -3.5, 0, 3.5, 7]) mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 18), lampMat, ix(d), WALL_H - 0.02, zc + dz, curParent, false);
  // 店面：玻璃櫥窗＋金屬框
  const segLen = SHOP_LEN / 2 - 1.7;
  for (const cz of [z1 + segLen / 2, z2 - segLen / 2]) {
    box(0.3, 0.3, segLen, mat('#3a3536', 0.4), fx, 0.15, cz);
    const gl = mesh(new THREE.PlaneGeometry(segLen, 2.6), GLASS, fx, 1.6, cz, curParent, false); gl.rotation.y = Math.PI / 2; gl.receiveShadow = false;
    for (const dz of [-segLen / 2 + 0.05, 0, segLen / 2 - 0.05]) box(0.1, 2.65, 0.08, FRAME, fx, 1.6, cz + dz);
    addCollider(fx - 0.15, fx + 0.15, cz - segLen / 2, cz + segLen / 2, 0.3);
  }
  // 上方招牌
  box(0.4, 1.12, SHOP_LEN, mat('#1d1b1e', 0.5), fx, 3.46, zc);
  const sign = mesh(new THREE.PlaneGeometry(3.3, 1.1), logoMat(shopName), fx - s * 0.21, 3.46, zc, curParent, false);
  sign.rotation.y = -s * Math.PI / 2;
  mesh(new THREE.BoxGeometry(0.05, 0.04, SHOP_LEN), glow(info.glow, 1.3), fx - s * 0.2, 2.92, zc, curParent, false);
  // 後牆、側牆
  const wm = mat(info.wall, 0.92);
  solid(0.3, WALL_H, SHOP_LEN, wm, bx, WALL_H / 2, zc);
  if (i === 0) solid(SHOP_DEPTH, WALL_H, 0.3, wm, mx, WALL_H / 2, z2);
  solid(SHOP_DEPTH, WALL_H, 0.3, wm, mx, WALL_H / 2, z1);
  box(0.06, 0.14, SHOP_LEN, '#5a4a40', bx - s * 0.17, 0.07, zc);

  const shop = { side: s, i, zc, kind, name: shopName, fx, bx, z1, z2, group };
  if (kind === 'beauty') {
    const cols = ['#b8233f', '#c4455a', '#e06b7d', '#a8323c', '#f19aa7', '#8d1d33'];
    solid(1.2, 0.98, 5, mat('#faf7f5', 0.3), ix(9.5), 0.49, zc);
    box(1.28, 0.05, 5.08, mat('#e9d8d3', 0.12), ix(9.5), 1.0, zc);
    box(0.03, 0.05, 5.0, GOLD(), ix(8.88), 0.9, zc);
    for (let k = 0; k < 9; k++) lipstick(ix(9.3), 1.27, zc - 2 + k * 0.5, cols[k % 6]);
    for (const dz of [-1.4, 1.4]) { // 桌上圓鏡
      cyl(0.13, 0.15, 0.02, GOLD(), ix(9.8), 1.04, zc + dz); cyl(0.015, 0.015, 0.3, GOLD(), ix(9.8), 1.18, zc + dz);
      const r = mesh(new THREE.TorusGeometry(0.2, 0.015, 10, 32), GOLD(), ix(9.8), 1.5, zc + dz); r.rotation.y = Math.PI / 2;
      const m = mesh(new THREE.CircleGeometry(0.2, 32), mat('#e8eef0', 0.03, 1), ix(9.79), 1.5, zc + dz); m.rotation.y = -s * Math.PI / 2;
    }
    for (const dz of [-6, 6]) wallShelf('goods', ix(11.5), zc + dz, 4.4, s);
    const ps = mesh(new THREE.PlaneGeometry(3.2, 2.2), new THREE.MeshBasicMaterial({ map: poster(345, '新色上市') }), ix(11.83), 2.3, zc, curParent, false); ps.rotation.y = -s * Math.PI / 2;
    shop.spot = V(ix(8.4), 0, zc);
    shop.counter = V(ix(9.5), 0, zc);
    // 試色桌：一整排差不多的紅
    const tz = zc + 8.6;
    solid(8.4, 0.98, 0.8, mat('#faf7f5', 0.3), ix(6), 0.49, tz);
    box(8.5, 0.05, 0.88, mat('#e9d8d3', 0.12), ix(6), 1.0, tz);
    const sg = mesh(new THREE.PlaneGeometry(3.6, 0.62), new THREE.MeshBasicMaterial({ map: textTexture(`${LIP_BRANDS[info.used]} 試色區`, '#f7dfe2', '#5b2a35', 700, 122) }), ix(6), 2.9, z2 - 0.18, curParent, false); sg.rotation.y = Math.PI;
    if (logoMat(LIP_BRANDS[info.used])) { const lg = mesh(new THREE.PlaneGeometry(2.4, 0.8), logoMat(LIP_BRANDS[info.used]), ix(9.4), 2.9, z2 - 0.18, curParent, false); lg.rotation.y = Math.PI; }
    shop.brand = LIP_BRANDS[info.used];
    shop.lipItems = [];
    for (let k = 0; k < 12; k++) {
      const x = ix(2.4 + k * 0.65);
      const lm = lipstick(x, 1.2, tz + 0.1, '#b8233f');
      lm.scale.setScalar(1.35);
      const card = mesh(new THREE.PlaneGeometry(0.5, 0.27), new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false }), x, 1.2, tz - 0.46, curParent, false);
      card.rotation.y = Math.PI;
      shop.lipItems.push({ mesh: lm, card, pos: V(x, 0, tz), num: 0 });
    }
  } else if (kind === 'shoes') {
    for (const dz of [-6, 0, 6]) {
      addCollider(ix(11), ix(11.9), zc + dz - 2, zc + dz + 2, 2.3);
      box(0.08, 2.4, 4.1, '#8a6748', ix(11.75), 1.2, zc + dz);
      for (let r = 0; r < 4; r++) {
        const y = 0.35 + r * 0.55;
        box(0.7, 0.05, 4, mat('#a9815a', 0.5), ix(11.4), y, zc + dz);
        mesh(new THREE.BoxGeometry(0.03, 0.02, 3.9), lampMat, ix(11.1), y - 0.035, zc + dz, curParent, false);
        for (let k = 0; k < 5; k++) { const c = pick(['#2a2729', '#f0ebe3', '#8a4a35', '#c9a27e', '#a33a48', '#53667d']); for (const o of [-0.09, 0.09]) shoe(c, ix(11.35), y + 0.025, zc + dz - 1.6 + k * 0.8 + o, -s * Math.PI / 2); }
      }
    }
    makeBench(ix(8.6), zc + 5, -s * Math.PI / 2); // 她坐的
    shop.herSeat = benches[benches.length - 1];
    makeBench(ix(3.2), zc - 7.2, 0);       // 你可以偷坐的
    const rug = cyl(1.5, 1.5, 0.02, mat('#b9a894', 1), ix(6.6), 0.015, zc + 5, curParent, 40); rug.castShadow = false;
    box(1.0, 2.0, 0.07, FRAME, ix(6.4), 1.05, z2 - 0.24); mesh(new THREE.PlaneGeometry(0.88, 1.88), mat('#e8eef0', 0.03, 1), ix(6.4), 1.05, z2 - 0.29, curParent, false).rotation.y = Math.PI;
    for (let k = 0; k < 3; k++) for (let j = 0; j < 2 + k % 2; j++) box(0.36, 0.14, 0.24, pick(['#c9b08c', '#e9e2d6', '#5a4a40']), ix(8.5), 0.07 + j * 0.145, zc + 7 + k * 0.4);
  } else if (kind === 'clothes') {
    for (const dz of [-5, 5]) { // 掛衣桿
      addCollider(ix(9.95), ix(10.65), zc + dz - 2, zc + dz + 2, 1.6);
      const bar = cyl(0.02, 0.02, 4, CHROME(), ix(10.3), 1.65, zc + dz); bar.rotation.x = Math.PI / 2;
      for (const e of [-1.95, 1.95]) { cyl(0.02, 0.02, 1.65, CHROME(), ix(10.3), 0.82, zc + dz + e); box(0.7, 0.04, 0.05, CHROME(), ix(10.3), 0.02, zc + dz + e); }
      for (let k = 0; k < 17; k++) { mesh(shirtGeo, mat(pick(CLOTH), 0.9), ix(10.3), 1.17 + rand(-0.02, 0.02), zc + dz - 1.7 + k * 0.21).rotation.y = rand(-0.12, 0.12); const h = mesh(new THREE.TorusGeometry(0.035, 0.006, 6, 12), CHROME(), ix(10.3), 1.62, zc + dz - 1.7 + k * 0.21); h.castShadow = false; }
    }
    solid(1.7, 0.06, 1.7, mat('#a9815a', 0.45), ix(6), 0.88, zc - 6.5);
    for (const a of [-0.75, 0.75]) for (const b of [-0.75, 0.75]) box(0.06, 0.86, 0.06, FRAME, ix(6) + a, 0.43, zc - 6.5 + b);
    for (const a of [-0.4, 0.4]) for (const b of [-0.4, 0.4]) for (let k = 0; k < 4; k++) box(0.52, 0.06, 0.42, mat(pick(CLOTH), 0.95), ix(6) + a, 0.945 + k * 0.062, zc - 6.5 + b);
    for (const [d, dz] of [[1.2, 4], [1.2, 6.4], [1.2, -4.8]]) { mannequin(ix(d), zc + dz, -s * Math.PI / 2 + rand(-0.4, 0.4)); addCollider(ix(d) - 0.3, ix(d) + 0.3, zc + dz - 0.3, zc + dz + 0.3, 1.5); }
    shop.spot = V(ix(7.6), 0, zc);
    // 試衣間（靠後牆中間）
    for (const dz of [-1.25, 1.25]) solid(2.1, 2.5, 0.12, mat('#d9cbb9', 0.8), ix(10.85), 1.25, zc + dz);
    const rod = cyl(0.025, 0.025, 2.5, GOLD(), ix(9.8), 2.25, zc); rod.rotation.x = Math.PI / 2;
    const cg = new THREE.PlaneGeometry(2.35, 2.15, 60, 1), pa = cg.attributes.position; // 有皺褶的布簾
    for (let k = 0; k < pa.count; k++) pa.setZ(k, Math.sin(pa.getX(k) * 17) * 0.055);
    cg.computeVertexNormals();
    const curtain = mesh(cg, new THREE.MeshStandardMaterial({ color: '#7c2f3c', roughness: 0.95, side: THREE.DoubleSide }), ix(9.8), 1.15, zc);
    curtain.rotation.y = Math.PI / 2;
    addCollider(ix(9.75), ix(9.85), zc - 1.2, zc + 1.2, 2.2);
    const label = (t, w, x, y, z) => { const p = mesh(new THREE.PlaneGeometry(w, 0.36), new THREE.MeshBasicMaterial({ map: textTexture(t, '#f7f1e6', '#3b2f2a', 512, Math.round(512 * 0.36 / w)) }), x, y, z, curParent, false); p.rotation.y = -s * Math.PI / 2; };
    label('試衣間', 1.3, ix(9.72), 2.65, zc);
    makeBench(ix(6.3), zc - 3, s * Math.PI / 2);
    cyl(0.02, 0.02, 1.5, FRAME, ix(6.3), 0.75, zc - 4.4); cyl(0.18, 0.18, 0.02, FRAME, ix(6.3), 0.01, zc - 4.4);
    label('男友休息區', 1.5, ix(6.26), 1.6, zc - 4.4);
    shop.booth = { curtain, in: V(ix(10.9), 0, zc), out: V(ix(8.7), 0, zc) };
  } else if (kind === 'drink') {
    // 櫃檯、封膜機、收銀機
    solid(1.0, 1.05, 5.4, mat('#f4f1ea', 0.35), ix(8.6), 0.525, zc); box(1.1, 0.06, 5.5, mat('#8a5a35', 0.4), ix(8.6), 1.08, zc);
    box(0.02, 0.5, 5.3, mat('#5aa469', 0.5), ix(8.08), 0.6, zc);
    box(0.42, 0.6, 0.42, mat('#d9dcdf', 0.25, 0.5), ix(8.7), 1.41, zc + 1.9); box(0.3, 0.1, 0.3, mat('#d7263d', 0.4), ix(8.7), 1.76, zc + 1.9);
    box(0.3, 0.26, 0.36, FRAME, ix(8.6), 1.24, zc - 0.9);
    const cup = (x, y, z, c) => { cyl(0.07, 0.052, 0.2, mat(c, 0.25), x, y + 0.1, z); cyl(0.073, 0.073, 0.012, mat('#ffffff', 0.4), x, y + 0.206, z); cyl(0.009, 0.009, 0.14, mat('#e2574c', 0.5), x, y + 0.27, z, curParent, 8); };
    ['#c69a6b', '#b9a3cf', '#8a5a3b', '#d88a4a', '#9dbb6a'].forEach((c, k) => cup(ix(8.4), 1.11, zc + 0.1 + k * 0.24, c));
    for (let k = 0; k < 3; k++) cyl(0.075, 0.06, 0.55 + k * 0.12, mat('#fbfbf8', 0.4), ix(8.75), 1.38 + k * 0.06, zc - 1.7 - k * 0.2); // 疊起來的空杯
    // 後面的工作檯和茶桶
    solid(0.8, 0.95, 8, mat('#cfd3d6', 0.25, 0.4), ix(11.35), 0.475, zc);
    for (let k = 0; k < 6; k++) { const z = zc - 3 + k * 1.2; cyl(0.24, 0.24, 0.62, mat('#dfe3e6', 0.18, 0.7), ix(11.35), 1.26, z); cyl(0.25, 0.25, 0.05, mat('#2f3336', 0.4), ix(11.35), 1.6, z); box(0.08, 0.06, 0.05, FRAME, ix(11.07), 1.05, z); }
    // 大菜單
    const menu = canvasTex(1536, 420, (g, w, h) => {
      g.fillStyle = '#21422c'; g.fillRect(0, 0, w, h); g.textBaseline = 'middle';
      const A = ['厚乳', '厚奶', '厚切'], Bb = ['雲朵', '雲頂', '雲霧'], C = ['芋泥', '芋圓', '芋頭'], D = ['波波', '啵啵', '波霸'], E = ['鮮奶茶', '鮮奶綠', '奶蓋茶'];
      for (let k = 0; k < 24; k++) {
        const x = 40 + Math.floor(k / 6) * 376, y = 104 + (k % 6) * 54;
        g.fillStyle = '#fdf6e3'; g.textAlign = 'left'; g.font = '600 27px "PingFang TC","Noto Sans TC",sans-serif';
        g.fillText(A[k % 3] + Bb[(k >> 1) % 3] + C[(k * 2 + (k >> 2)) % 3] + D[(k >> 2) % 3] + E[(k + (k >> 3)) % 3], x, y);
        g.fillStyle = '#ffd23f'; g.textAlign = 'right'; g.fillText(65 + (k * 7) % 30, x + 350, y);
      }
      g.fillStyle = '#ffd23f'; g.textAlign = 'center'; g.font = '800 40px "PingFang TC","Noto Sans TC",sans-serif'; g.fillText('今日菜單（每杯都不一樣）', w / 2, 44);
    });
    const mb = mesh(new THREE.PlaneGeometry(7.6, 2.08), new THREE.MeshBasicMaterial({ map: menu, toneMapped: false }), ix(11.82), 2.78, zc, curParent, false); mb.rotation.y = -s * Math.PI / 2;
    for (const dz of [-6, 6]) { // 站著喝的小圓桌
      addCollider(ix(4.5) - 0.45, ix(4.5) + 0.45, zc + dz - 0.45, zc + dz + 0.45, 1);
      cyl(0.5, 0.5, 0.05, mat('#8a5a35', 0.4), ix(4.5), 1.02, zc + dz); cyl(0.04, 0.04, 1, FRAME, ix(4.5), 0.5, zc + dz); cyl(0.3, 0.3, 0.03, FRAME, ix(4.5), 0.02, zc + dz);
      cup(ix(4.5) - 0.12, 1.05, zc + dz, '#c69a6b'); cup(ix(4.5) + 0.15, 1.05, zc + dz + 0.1, '#b9a3cf');
    }
  } else if (kind === 'tech') {
    solid(1.1, 1.0, 4, mat('#23262e', 0.35), ix(8.5), 0.5, zc); box(1.2, 0.05, 4.1, mat('#f2f4f7', 0.15), ix(8.5), 1.02, zc);
    // 電視牆
    addCollider(ix(11.55), ix(12), zc - 9, zc + 9, 3);
    box(0.12, 3.1, 18, mat('#15171c', 0.6), ix(11.75), 1.6, zc);
    const scr = k => new THREE.MeshBasicMaterial({ toneMapped: false, map: canvasTex(256, 144, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h), c = [['#ff8a5c', '#5b2a86'], ['#36d1dc', '#1b3a8a'], ['#a8e063', '#1f6b3a'], ['#f7b733', '#c0395f'], ['#c471ed', '#12c2e9']][k % 5];
      gr.addColorStop(0, c[0]); gr.addColorStop(1, c[1]); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(190, 42, 16, 0, 7); g.fill();
      g.fillStyle = 'rgba(10,15,40,.55)'; g.beginPath(); g.moveTo(0, h); g.lineTo(60, 66 + (k * 17) % 30); g.lineTo(115, 112); g.lineTo(175, 74); g.lineTo(w, h); g.fill();
    }) });
    const screens = [0, 1, 2, 3, 4].map(scr);
    for (let c = 0; c < 6; c++) for (let q = 0; q < 2; q++) {
      const z = zc - 7.25 + c * 2.9, y = 0.95 + q * 1.42;
      box(0.06, 1.3, 2.3 * 0.99, FRAME, ix(11.66), y, z);
      const p = mesh(new THREE.PlaneGeometry(2.18, 1.2), screens[(c * 2 + q * 3) % 5], ix(11.62), y, z, curParent, false); p.rotation.y = -s * Math.PI / 2;
    }
    for (const dz of [-5.5, 5.5]) {
      solid(1.4, 0.06, 3.4, mat('#f2f4f7', 0.25), ix(4.5), 0.9, zc + dz);
      for (const a of [-0.6, 0.6]) for (const b of [-1.55, 1.55]) box(0.06, 0.88, 0.06, FRAME, ix(4.5) + a, 0.44, zc + dz + b);
      for (let k = 0; k < 5; k++) {
        const z = zc + dz - 1.3 + k * 0.65; box(0.03, 0.34, 0.5, FRAME, ix(4.5), 1.14, z); box(0.2, 0.02, 0.2, FRAME, ix(4.5), 0.94, z);
        for (const o of [-1, 1]) { const p = mesh(new THREE.PlaneGeometry(0.46, 0.3), screens[k], ix(4.5) + o * 0.02, 1.14, z, curParent, false); p.rotation.y = o * Math.PI / 2; }
      }
    }
  } else if (kind === 'claw') {
    const put = (d, dz) => { const g = new THREE.Group(); g.position.set(ix(d), 0, zc + dz); g.rotation.y = -s * Math.PI / 2; group.add(g); addCollider(ix(d) - 0.72, ix(d) + 0.72, zc + dz - 0.93, zc + dz + 0.93, 2.8); return g; };
    shop.clawAt = V(ix(6.2), 0, zc); shop.claw = makeClawGame(put(6.2, 0));
    let n = 1; for (const [d, dz] of [[6.2, -4.6], [6.2, -7], [6.2, 4.6], [6.2, 7], [10.6, -6], [10.6, -3], [10.6, 0], [10.6, 3], [10.6, 6]]) clawCabinet(put(d, dz), ['#7cc7ff', '#ffd23f', '#b79af0', '#7fd6a3'][n % 4], n++);
  } else if (kind === 'food') {
    // 三個攤位的櫃檯
    solid(1.0, 1.05, 15, mat('#efe8dc', 0.35), ix(10.3), 0.525, zc); box(1.1, 0.05, 15.1, mat('#7a5136', 0.4), ix(10.3), 1.07, zc);
    [['鼎泰瘋', '#8c1d18', '#ffe9b8', '🥟'], ['麥當撈', '#d52b1e', '#ffcf33', '🍟'], ['摩斯漢飽', '#1f6b3a', '#ffffff', '🍔']].forEach(([nm, bg, fg, em], k) => {
      const z = zc - 5 + k * 5;
      const p = mesh(new THREE.PlaneGeometry(4.6, 1.05), new THREE.MeshBasicMaterial({ toneMapped: false, map: canvasTex(920, 210, (g, w, h) => {
        g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = '900 120px "PingFang TC","Noto Sans TC",sans-serif'; g.fillText(nm, w / 2 - 80, h / 2 + 6); g.font = '110px sans-serif'; g.fillText(em, w - 130, h / 2 + 8);
      }) }), ix(9.75), 3.0, z, curParent, false); p.rotation.y = -s * Math.PI / 2;
      box(0.1, 1.1, 4.7, '#2b2629', ix(9.82), 3.0, z);
      for (let q = 0; q < 3; q++) { box(0.42, 0.03, 0.32, '#c94f3d', ix(10.2), 1.11, z - 1.2 + q * 1.2); cyl(0.13, 0.09, 0.1, mat('#ffffff', 0.3), ix(10.2), 1.17, z - 1.2 + q * 1.2); }
    });
    shop.tables = [];
    for (const d of [2.9, 7.3]) for (const dz of [-7.4, -4.2, 4.2, 7.4]) {
      const x = ix(d), z = zc + dz;
      addCollider(x - 0.42, x + 0.42, z - 0.95, z + 0.95, 0.75);
      box(0.8, 0.05, 0.8, mat('#e9dcc6', 0.35), x, 0.74, z); cyl(0.04, 0.04, 0.72, FRAME, x, 0.37, z); cyl(0.26, 0.26, 0.03, FRAME, x, 0.02, z);
      for (const e of [-1, 1]) { box(0.42, 0.05, 0.4, mat('#e2703a', 0.5), x, 0.46, z + e * 0.78); box(0.42, 0.44, 0.05, mat('#e2703a', 0.5), x, 0.74, z + e * 0.98); cyl(0.03, 0.03, 0.44, FRAME, x, 0.22, z + e * 0.78); }
      const tray = new THREE.Group(); tray.position.set(x, 0.78, z + 0.12); group.add(tray);
      box(0.44, 0.02, 0.32, '#a5512f', 0, 0, 0, tray); cyl(0.12, 0.08, 0.09, mat('#ffffff', 0.3), 0, 0.05, 0, tray); cyl(0.105, 0.105, 0.01, mat('#d98a3d', 0.6), 0, 0.09, 0, tray);
      const bag = new THREE.Group(); bag.position.set(x, 0.49, z - 0.78); group.add(bag); box(0.3, 0.3, 0.14, pick(CLOTH), 0, 0.15, 0, bag); // 一個人佔兩個位子
      const ring = mesh(new THREE.RingGeometry(0.95, 1.12, 40), new THREE.MeshBasicMaterial({ color: '#35e07a', transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }), x, 0.03, z, curParent, false); ring.rotation.x = -Math.PI / 2; ring.visible = false;
      shop.tables.push({ x, z, side: d < 5 ? 1 : -1, tray, bag, ring, st: 'eat', t: 0, who: null, trayAt: tray.position.clone() });
    }
  } else {
    solid(1.1, 1.05, 4, mat('#4a3d35', 0.45), ix(8.5), 0.525, zc); box(1.2, 0.06, 4.1, mat('#e6ddd2', 0.2), ix(8.5), 1.08, zc);
    for (const dz of [-6, 0, 6]) wallShelf(kind === 'book' ? 'book' : 'goods', ix(11.5), zc + dz, 5, s);
    for (const dz of [-5.5, 5.5]) {
      if (kind === 'bed') {
        solid(2.1, 0.35, 3, mat('#7b5a40', 0.6), ix(4.5), 0.18, zc + dz); box(2.0, 0.28, 2.9, mat('#f5f1ea', 0.95), ix(4.5), 0.48, zc + dz);
        box(2.06, 0.12, 1.9, mat(pick(CLOTH), 0.95), ix(4.5), 0.64, zc + dz - 0.5); for (const o of [-0.48, 0.48]) box(0.75, 0.16, 0.45, mat('#ffffff', 0.95), ix(4.5) + o, 0.7, zc + dz + 1.1);
      } else {
        solid(1.4, 0.06, 3.4, mat('#b08a63', 0.45), ix(4.5), 0.9, zc + dz);
        for (const a of [-0.6, 0.6]) for (const b of [-1.55, 1.55]) box(0.06, 0.88, 0.06, FRAME, ix(4.5) + a, 0.44, zc + dz + b);
        for (let k = 0; k < 5; k++) {
          const z = zc + dz - 1.3 + k * 0.65;
          if (kind === 'book') for (let j = 0; j < 4; j++) box(0.3, 0.045, 0.42, pick(CLOTH), ix(4.5), 0.955 + j * 0.047, z);
          else for (const o of [-0.08, 0.08]) { const r = mesh(new THREE.TorusGeometry(0.065, 0.009, 8, 24), FRAME, ix(4.5), 1.0, z + o); r.rotation.y = Math.PI / 2; }
        }
      }
    }
  }
  if (kind === 'tech') { // 你自己可以決定要不要進去的店：門口地上會亮
    const g = mesh(new THREE.PlaneGeometry(2, 3.2), new THREE.MeshBasicMaterial({ color: '#4fb8ff', transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false }), ix(-1.1), 0.03, zc, curParent, false);
    g.rotation.x = -Math.PI / 2; g.receiveShadow = false; shop.doorGlow = g;
    const bd = mesh(new THREE.PlaneGeometry(1.5, 0.5), new THREE.MeshBasicMaterial({ map: textTexture('新機試玩', '#1f6fd0', '#ffffff', 512, 170), side: THREE.DoubleSide }), ix(-1.1), 2.25, zc, curParent, false);
    shop.doorSign = bd;
    shop.tables = [-5.5, 5.5].map(dz => ({ x: ix(4.5), z: zc + dz }));
  }
  shops.push(shop);
  curParent = scene;
}
for (let i = 0; i < SHOP_N; i++) for (const side of [-1, 1]) buildShop(side, i, LAYOUT[side][i]);
// 走廊上的椅子（兩間店中間）
for (let i = 0; i < SHOP_N - 1; i++) { const x = i % 2 ? 4.9 : -4.9; makeBench(x, doorZ(i) - SHOP_LEN / 2, x > 0 ? -Math.PI / 2 : Math.PI / 2); }

// 色名、顏色、她不耐煩時的補充說明
const SHADES = {
  藍: [['水鑽藍', '#86dcf0', '很淺，會亮的那種藍'], ['霧霾藍', '#8ba3b5', '灰灰的那種藍'], ['牛仔褲藍', '#47689a', '就你那件褲子的顏色'], ['午夜藍', '#1b2550', '看起來像黑的那支'], ['藍莓優格', '#aaa9dc', '有點紫，奶奶的'], ['游泳池藍', '#1fa9cc', '很藍很亮']],
  紅: [['姨媽紅', '#6f0f1d', '很深很深的紅'], ['番茄炒蛋', '#e5502f', '偏橘的紅'], ['辣椒醬', '#b3230f', '有點髒的橘紅'], ['紅包紅', '#dd1020', '最正的那個紅'], ['櫻桃紅', '#a50f3a', '帶一點紫的紅'], ['乾燥玫瑰', '#a8595f', '灰灰粉粉的紅']],
  粉: [['草莓牛奶', '#f9c2cd', '最淺的粉'], ['泡泡糖', '#fb79b4', '很螢光的粉'], ['蜜桃烏龍', '#f4a488', '偏橘的粉'], ['火鶴粉', '#f45d78', '快要變紅的粉'], ['髒髒粉', '#c49a9c', '灰灰的粉'], ['OK 繃', '#dcaa8e', '跟皮膚很像的']],
  棕: [['奶茶三分糖', '#d3b08c', '淺淺的奶茶色'], ['焦糖布丁', '#b9702a', '偏橘的棕'], ['黑糖珍珠', '#3a1f17', '最黑的那支'], ['烤吐司', '#dba157', '黃黃的棕'], ['紙箱色', '#a5805a', '就是紙箱啊'], ['滷蛋棕', '#6e4022', '滷很久的那種棕']],
  紫: [['芋泥', '#aa90bb', '灰灰的紫'], ['茄子', '#3b1c47', '很深的紫'], ['瘀青紫', '#66588f', '你撞到桌腳那個顏色'], ['葡萄果凍', '#8038aa', '最鮮豔的紫'], ['薰衣草', '#bfaae6', '很淺的紫'], ['紫米', '#563a4c', '有點咖啡的紫']],
};
function setLip(it, shade) {
  it.shade = shade; it.mesh.material = mat(shade[1], 0.35);
  it.card.material.color.set(shade[1]); // 前面的色卡就是真正的顏色
}
function fillLips(items) { // 兩個色系混在一起，回傳 12 個顏色
  const fam = Object.keys(SHADES).sort(() => Math.random() - 0.5).slice(0, 2);
  const list = [...SHADES[fam[0]], ...SHADES[fam[1]]].sort(() => Math.random() - 0.5);
  items.forEach((it, k) => setLip(it, list[k])); return list;
}
for (const sh of shops) if (sh.lipItems) fillLips(sh.lipItems);

const shopAt = (side, i) => shops.find(s => s.side === side && s.i === i);
function shopContaining(p) {
  return shops.find(s => p.z > s.z1 && p.z < s.z2 && (s.side > 0 ? p.x > s.fx : p.x < s.fx));
}

// ================= 角色 =================
function makePerson(o) {
  const g = new THREE.Group();
  const root = new THREE.Group(); g.add(root);
  const skin = mat(o.skin, 0.6), shirt = mat(o.shirt, 0.88), pants = mat(o.pants, 0.88), hairM = mat(o.hair, 0.5);
  const ball = (m, x, y, z, sx, sy, sz, p) => { const b = mesh(capG, m, x, y, z, p); b.scale.set(sx, sy, sz); return b; };

  const body = mesh(new THREE.CapsuleGeometry(o.female ? 0.165 : 0.18, 0.36, 8, 20), shirt, 0, 1.2, 0, root);
  body.scale.set(1.08, 1, 0.72);
  cyl(0.055, 0.065, 0.14, skin, 0, 1.55, 0, root);
  if (!o.female) ball(pants, 0, 0.93, 0, 0.172, 0.13, 0.13, root);
  const head = new THREE.Group(); head.position.y = 1.74; root.add(head);
  const faceSkin = skin.clone(), brows = [], eyes = []; // 臉色要能單獨變紅
  ball(faceSkin, 0, 0, 0, 0.135, 0.17, 0.15, head);
  ball(faceSkin, 0, -0.02, 0.15, 0.018, 0.025, 0.02, head);
  for (const e of [-1, 1]) {
    eyes.push(ball(mat('#ffffff', 0.3), e * 0.05, 0.02, 0.128, 0.024, 0.016, 0.014, head));
    ball(mat('#2b1d16', 0.2), e * 0.05, 0.02, 0.14, 0.012, 0.014, 0.008, head);
    const br = box(0.045, 0.009, 0.012, hairM, e * 0.05, 0.058, 0.138, head); br.rotation.z = e * 0.06; br.userData.e = e; brows.push(br);
    ball(skin, e * 0.135, 0, 0, 0.018, 0.032, 0.022, head);
  }
  const mouth = mesh(new THREE.TorusGeometry(0.034, 0.0075, 8, 18, Math.PI), mat(o.female ? '#b9434f' : '#a8685c', 0.5), 0, -0.078, 0.137, head, false);
  mouth.scale.y = -0.4; // 負＝微笑，正＝嘴角往下
  let skirt = null;
  if (o.female) {
    ball(hairM, 0, 0.045, -0.035, 0.158, 0.165, 0.155, head);
    const back = mesh(new THREE.CapsuleGeometry(0.115, 0.28, 6, 16), hairM, 0, -0.15, -0.1, head); back.scale.set(1.2, 1, 0.55);
    for (const e of [-1, 1]) { const l = mesh(new THREE.CapsuleGeometry(0.028, 0.26, 4, 10), hairM, e * 0.135, -0.08, 0.035, head); l.rotation.z = e * 0.05; }
    const fr = ball(hairM, 0.03, 0.115, 0.085, 0.115, 0.05, 0.07, head); fr.rotation.z = -0.2;
    skirt = mesh(new THREE.CylinderGeometry(0.17, 0.3, 0.48, 28), pants, 0, 0.8, 0, root); skirt.scale.z = 0.8;
  } else {
    ball(hairM, 0, 0.065, -0.025, 0.148, 0.135, 0.152, head);
    const fr = ball(hairM, 0.02, 0.135, 0.07, 0.115, 0.045, 0.08, head); fr.rotation.z = -0.12;
  }
  const legs = [], arms = [], sleeves = [];
  for (const sx of [-1, 1]) {
    const lp = new THREE.Group(); lp.position.set(sx * 0.095, 0.85, 0); root.add(lp);
    mesh(new THREE.CapsuleGeometry(o.female ? 0.06 : 0.082, 0.62, 6, 14), o.female ? skin : pants, 0, -0.4, 0, lp);
    box(0.1, 0.03, 0.27, '#eeeae3', 0, -0.835, 0.045, lp);
    ball(mat(o.shoe || '#3a3436', 0.5), 0, -0.79, 0.05, 0.055, 0.05, 0.13, lp);
    legs.push(lp);
    const ap = new THREE.Group(); ap.position.set(sx * (o.female ? 0.215 : 0.24), 1.42, 0); root.add(ap);
    sleeves.push(mesh(new THREE.CapsuleGeometry(0.056, 0.42, 6, 14), shirt, 0, -0.23, 0, ap));
    ball(skin, 0, -0.56, 0, 0.045, 0.065, 0.035, ap);
    arms.push(ap);
  }
  scene.add(g);
  return { g, root, head, legs, arms, body, skirt, sleeves, face: { mouth, brows, eyes, skin: faceSkin, base: faceSkin.color.clone() }, phase: 0 };
}
function animWalk(p, speed, dt) {
  p.phase += speed * dt * 3.2;
  speed = Math.abs(speed);
  const a = Math.min(1, speed / 2) * 0.6;
  p.legs[0].rotation.x = Math.sin(p.phase) * a;
  p.legs[1].rotation.x = -Math.sin(p.phase) * a;
  p.root.position.y = Math.abs(Math.sin(p.phase)) * 0.05 * Math.min(1, speed);
  return Math.sin(p.phase) * a;
}

// 玩家
const me = makePerson({ shirt: '#5b7fb5', pants: '#3a3f55', skin: '#f2c7a0', hair: '#222' });
const P = { pos: V(0, 0, 0), yaw: Math.PI, speed: 0, sitting: null, sway: 0, swayV: 0, moveYaw: Math.PI, vx: 0, vz: 0, back: false, lastYaw: Math.PI, collapsed: false };
const bagGroup = new THREE.Group(); bagGroup.position.set(0, 0.95, 0.38); me.root.add(bagGroup);
const phone = box(0.12, 0.2, 0.03, '#222', 0, -0.62, 0.12, me.arms[1]); phone.visible = false;
const myCup = new THREE.Group(); me.arms[0].add(myCup); myCup.position.set(0, -0.66, 0.1); myCup.rotation.x = 1.1; myCup.visible = false;
cyl(0.062, 0.047, 0.2, mat('#c69a6b', 0.25), 0, 0, 0, myCup); cyl(0.065, 0.065, 0.014, mat('#ffffff', 0.4), 0, 0.105, 0, myCup); cyl(0.009, 0.009, 0.16, mat('#e2574c', 0.5), 0, 0.18, 0, myCup, 8);
const BAG_COLORS = ['#c23b30', '#3f7f78', '#d98a97', '#5f7fa0', '#e9dfcf', '#c9a063', '#5d6b57', '#3b3a40'];
const BAG_LOGOS = ['優衣褲', '屈原氏', '阿迪不達', '寶鴨', '無印涼品', '耐操', '古遲到', '康是沒'];
let logoMats = null;
function paperBag(color, g, n = Math.floor(Math.random() * BAG_LOGOS.length)) {
  logoMats = logoMats || BAG_LOGOS.map(logoMat); // 紙袋：袋身＋提繩＋店標
  mesh(new THREE.BoxGeometry(0.32, 0.4, 0.14), mat(color, 0.6), 0, 0, 0, g);
  for (const z of [-0.05, 0.05]) mesh(new THREE.TorusGeometry(0.075, 0.007, 6, 16, Math.PI), mat('#3a2f2a'), 0, 0.2, z, g);
  for (const e of [-1, 1]) { const l = mesh(new THREE.PlaneGeometry(0.27, 0.09), logoMats[n % logoMats.length], 0, 0.03, e * 0.072, g, false); if (e < 0) l.rotation.y = Math.PI; }
}
function renderBags() {
  while (bagGroup.children.length) bagGroup.remove(bagGroup.children[0]);
  for (let k = 0; k < S.bags; k++) {
    const b = new THREE.Group();
    paperBag(BAG_COLORS[k % BAG_COLORS.length], b, k);
    if (k < 2) b.position.set(k ? 0.27 : -0.27, -0.34, -0.06);
    else { const j = k - 2; b.userData = { j, x: j % 2 ? 0.05 : -0.05, r: j % 2 ? -0.07 : 0.07 }; b.position.set(b.userData.x, 0.16 + j * Math.min(0.32, 2.6 / Math.max(1, S.bags - 2)), 0.02); b.rotation.z = b.userData.r; }
    bagGroup.add(b);
  }
}

// 她
const her = makePerson({ shirt: '#ff8fab', pants: '#fff1c9', skin: '#f6d0b0', hair: '#4a2a1c', female: true });
const H = { pos: V(0, 0, -5), yaw: Math.PI, dir: -1, speed: 0, state: 'walk', timer: 0, path: null, pathDone: null, lastDoor: -1, sinceEnter: 1, look: null, lookT: rand(9, 14), qT: rand(22, 30), yawOverride: null, waitFor: 0 };
const lipsticks = [];
for (const k of [0, 1]) {
  const l = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.12, 14), mat('#b8233f'));
  mesh(smallCyl, GOLD(), 0, -0.08, 0, l).scale.set(0.045, 0.05, 0.045);
  l.position.set(0, -0.72, 0.0); l.rotation.x = Math.PI; l.visible = false; her.arms[k].add(l); lipsticks.push(l);
}
// 她的視線扇形
const cone = (() => {
  const R = 16, half = 0.42, shape = new THREE.Shape();
  shape.moveTo(0, 0);
  for (let a = -half; a <= half + 1e-6; a += half / 8) shape.lineTo(Math.sin(a) * R, -Math.cos(a) * R);
  shape.lineTo(0, 0);
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: '#ff3355', transparent: true, opacity: 0.22, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  const g = new THREE.Group(); g.add(m); g.position.y = 0.04; g.visible = false; scene.add(g);
  return g;
})();

// 掉在地上的袋子
const dropped = [];
// 丟過來的衣服
const flying = [];

// ================= 遊戲狀態 =================
const S = { started: false, over: false, t: 0, stamina: 100, mood: 70, bags: 0, maxBags: 0, lastLine: '都好看啊', place: '2F 走廊',
  stats: { lost: 0, caught: 0, wrong: 0, right: 0, lipWrong: 0, drops: 0, catches: 0 } };

// ================= 計時（給事件用）=================
let waits = [];
const wait = s => new Promise(r => waits.push({ t: S.t + s, r }));
const nextFrame = () => wait(0);

// ================= UI =================
let bubbleT = 0;
function say(text, dur = 2.4) { $('bubble').textContent = text; $('bubble').style.display = 'block'; bubbleT = dur; }
function toast(text, cls = '') {
  const d = document.createElement('div'); d.className = 'toast ' + cls; d.textContent = text;
  $('toasts').appendChild(d); while ($('toasts').children.length > 2) $('toasts').firstChild.remove(); setTimeout(() => d.remove(), 1800);
}
function setTask(t) { $('task').textContent = t; $('task').classList.toggle('hide', t === '跟著她'); }
// 翻舊帳：這局真的惹她生氣的事都記著，吵架時照嚴重程度拿出來講
// why：對應 changeMood 的原因　sorry：認錯時的說法　q：她怎麼罵　o：三個回法
const GRUDGES = {
  ex: { why: ['跟前女友打招呼', '裝沒看到被叫住', '愣在原地看她', '躲太慢被看到'], sorry: '看前女友', q: '那個女的到底是誰', o: [['過去式，你是現在式', 2, '……油死了'], ['以前的同學', 1, '同學會那樣看你？'], ['她好像變瘦了', 0, '你說什麼？']] },
  lazy: { why: ['偷懶被抓'], sorry: '偷坐', q: '你剛剛偷坐，我看到了', o: [['我在幫你占位子', 2, '……那我現在要坐'], ['腳痠，一下下而已', 1, '我穿高跟鞋欸'], ['你眼睛很利欸', 0, '你還有臉講']] },
  phone: { why: ['滑手機被抓', '在滑手機'], sorry: '滑手機', q: '你剛剛在跟誰聊天', o: [['我媽在問你好不好', 2, '……那你怎麼回'], ['看時間而已', 1, '看時間要打字？'], ['群組啦', 0, '哪個群組，念給我聽']] },
  face: { why: ['沒有笑'], sorry: '臭臉', q: '我一回頭你臉就很臭', o: [['我在忍住不要一直看你', 2, '……你很噁欸'], ['我天生就長這樣', 1, '你對店員就會笑'], ['逛這麼久誰笑得出來', 0, '所以是我害的？']] },
  bag: { why: ['袋子掉了', '她發現袋子不見'], sorry: '把袋子甩掉', q: '我的袋子你給我掉在地上', o: [['裡面沒事，我檢查過了', 2, '……真的？'], ['它自己滑下去的', 1, '袋子有腳喔'], ['誰叫你買那麼多', 0, '我花你的錢了嗎']] },
  lost: { why: ['跟丟了', '人不在'], sorry: '跟丟', q: '你剛剛整個人不見欸', o: [['沒有你我也不知道要去哪', 2, '……少來'], ['人太多了', 1, '人哪裡多'], ['你走太快', 0, '我走太快？']] },
  bump: { why: ['撞到她'], sorry: '一直撞你', q: '你今天撞我幾次了', o: [['想離你近一點', 2, '……走旁邊就好'], ['不小心的', 1, '每次都不小心'], ['你突然停下來啊', 0, '怪我喔']] },
  lip: { why: ['選錯了', '拿錯了'], sorry: '搞錯口紅', q: '口紅色號你也可以搞錯', o: [['你擦哪支都好看啊', 2, '……算你會講'], ['店裡燈光怪怪的', 1, '燈很正常'], ['不就都紅色', 0, '都紅色？']] },
  look: { why: ['選錯', '敷衍', '離太遠', '看錯鞋子'], sorry: '沒認真看你試穿', q: '我試穿你根本沒在看', o: [['有啊，你還轉了一圈', 2, '……你有看喔'], ['有啦有看', 1, '那我穿什麼顏色'], ['每套都差不多', 0, '差不多？']] },
  words: { why: ['說錯話', '不講話', '沒回答', '答錯'], sorry: '亂回話', q: '我問你話你都亂回', o: [['我怕講錯你不開心', 2, '……我有那麼可怕嗎'], ['我有認真回', 1, '哪一句認真'], ['你問題很多欸', 0, '我問題多？']] },
  claw: { why: ['放棄了'], sorry: '放棄那隻娃娃', q: '一隻娃娃你也夾不到', o: [['它沒你可愛，不夾了', 2, '……噁心'], ['機台有問題', 1, '別人都夾得到'], ['不然你來夾', 0, '那我要你幹嘛']] },
  drink: { why: ['買太久', '買錯了', '沒幫她改'], sorry: '買錯飲料', q: '叫你買杯飲料搞成這樣', o: [['我再去排，你坐著等', 2, '……不用啦'], ['店員聽錯了', 1, '你推給店員？'], ['喝起來還不是一樣', 0, '哪裡一樣']] },
  seat: { why: ['沒找到位子'], sorry: '沒搶到位子', q: '找個位子你都找不到', o: [['下次我先來占', 2, '……你說的喔'], ['全部都坐滿了', 1, '旁邊那桌剛走'], ['你也可以找啊', 0, '我端著兩碗湯欸']] },
  tech: { why: [], sorry: '跑去玩 3C', q: '你剛剛在 3C 店待多久', o: [['在看你的生日禮物', 2, '……什麼禮物'], ['五分鐘吧', 1, '你再講一次'], ['才玩一下下', 0, '你還真的在玩']] },
  photo: { why: ['沒幫她拍照'], sorry: '沒幫你拍照', q: '叫你拍張照你就跑掉', o: [['那邊光線比較好', 2, '……那現在去拍'], ['我忘了', 1, '三秒前的事你忘了'], ['你不會自拍喔', 0, '那我要你幹嘛']] },
};
const SIN_OF = {}; for (const k in GRUDGES) for (const w of GRUDGES[k].why) SIN_OF[w] = k;
const sins = {}, sinUsed = new Set(); // 每件事累積讓她多氣
const addSin = (k, d) => { if (k) sins[k] = (sins[k] || 0) + d; };
const topSins = () => Object.keys(sins).filter(k => sins[k] > 0).sort((a, b) => sins[b] - sins[a]);
function changeMood(d, why) {
  if (d < 0 && fx.shield) { fx.shield = false; toast(`${why ? why + '：' : ''}免死金牌擋掉了`, 'good'); return; }
  d = Math.sign(d) * Math.max(1, Math.round(Math.abs(d) * (d > 0 ? 0.5 : 1.4 * EASE))); // 難哄、易怒
  if (d < 0) addSin(SIN_OF[why], -d);
  S.mood = clamp(S.mood + d, 0, 100);
  if (d >= 2) M.happy = S.t + 25; else if (d < 0) M.happy = 0; // 剛哄到她才有機會牽手
  F.react = clamp(-d / 30, -0.35, 0.4);
  if (why) toast(`${why}　怒氣 ${d > 0 ? '-' : '+'}${Math.abs(d)}`, d > 0 ? 'good' : 'bad');
}
function addBags(n, why) {
  S.bags = Math.max(0, S.bags + n); S.maxBags = Math.max(S.maxBags, S.bags);
  renderBags();
  if (why) toast(why);
}

// 選擇題
let asking = null;
function ask(q, opts, time = 4, cfg = {}) {
  return new Promise(resolve => {
    const box = $('ask'); box.classList.remove('hide'); box.classList.toggle('menu', !!cfg.menu);
    $('askQ').textContent = q;
    const wrapEl = $('askOpts'); wrapEl.innerHTML = '';
    const btns = opts.map((o, idx) => {
      const b = document.createElement('button');
      b.innerHTML = (o.color ? `<span class="sw" style="background:${o.color}"></span>` : '') + o.label;
      b.onpointerdown = e => { e.stopPropagation(); finish(idx); };
      wrapEl.appendChild(b);
      return b;
    });
    const a = { opts, t0: S.t, time: time / EASE, jitter: cfg.jitter, jt: 0, btns, finish: null };
    function finish(idx) {
      if (asking !== a) return;
      asking = null; box.classList.add('hide');
      resolve(idx);
    }
    a.finish = finish;
    asking = a;
  });
}
function updateAsk(dt) {
  document.body.classList.toggle('noLook', C.on || G.on); document.body.classList.toggle('closeup', camFocus === true);
  if (!asking) return;
  const p = (S.t - asking.t0) / asking.time;
  $('askBar').firstElementChild.style.width = `${Math.max(0, 1 - p) * 100}%`;
  if (asking.jitter) {
    asking.jt -= dt;
    if (asking.jt <= 0) {
      asking.jt = 0.45;
      const w = $('askOpts');
      const arr = [...w.children].sort(() => Math.random() - 0.5);
      arr.forEach(b => w.appendChild(b));
    }
  }
  if (p >= 1) asking.finish(-1);
}

// ================= 輸入 =================
const keys = {};
addEventListener('keydown', e => {
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { if (!$('help').classList.contains('hide')) $('help').classList.add('hide'); else setPause(!S.paused); return; }
  if (S.paused) return;
  keys[e.code] = true;
  if (B.on) { if (B.ask && /^Digit[12345]$/.test(e.code)) { const n = +e.code[5]; if (n <= B.ask.n) B.ask.done(n - 1); else if (n === 5 && B.ask.beg) B.ask.done('sorry'); } if (e.code === 'Space') e.preventDefault(); return; }
  if (!e.repeat && S.started && !S.over) {
    if (/^Digit[12]$/.test(e.code)) useCard(+e.code[5] - 1);
    if (e.code === 'Space') clawQuit();
  }
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'KeyF' && !e.repeat) doAction();
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyF') M.held.phone = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const look = { id: null, mouse: false, ox: 0, x: 0, hold: 0 }; // 轉視角：手機右半邊按住出現圓圈，往左右推；電腦用滑鼠拖曳或 Q／E
function startLook(e) {
  look.id = e.pointerId; look.ox = e.clientX; look.mouse = e.pointerType === 'mouse';
  if (look.mouse) return;
  usedPad('look'); const el = $('look'); el.style.left = e.clientX + 'px'; el.style.top = e.clientY + 'px'; el.classList.add('on');
}
function moveLook(e) {
  if (look.mouse) { camYaw = wrap(camYaw - (e.clientX - look.ox) * 0.005); look.ox = e.clientX; look.hold = 0.8; return; }
  const dx = clamp(e.clientX - look.ox, -44, 44); look.x = dx / 44;
  $('lookKnob').style.transform = `translateX(${dx}px)`;
}
function endLook() {
  look.id = null; look.x = 0; $('lookKnob').style.transform = '';
  const el = $('look'); el.classList.remove('on'); el.style.left = el.style.top = ''; // 放開就回到原本的位置
}
function restJoy() { const el = $('joy'); joy.id = null; joy.x = joy.y = 0; joy.far = false; el.classList.remove('far', 'on'); el.style.left = el.style.top = ''; $('knob').style.transform = ''; }
function usedPad(id) { setTimeout(() => $(id).classList.add('used'), 2500); } // 用過就把說明字收掉
document.addEventListener('gesturestart', e => e.preventDefault()); // iPhone 兩隻手指一起按時，不要把網頁放大
const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
renderer.domElement.addEventListener('pointerdown', e => {
  if (!S.started) return;
  if (e.pointerType === 'mouse' || e.clientX > innerWidth / 2) {
    if (C.on) return;
    if (look.id === null) startLook(e);
    return;
  }
  if (joy.id !== null) return;
  joy.used = true; joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
  const j = $('joy'); j.classList.add('on'); usedPad('joy'); j.style.left = e.clientX + 'px'; j.style.top = e.clientY + 'px';
  $('knob').style.transform = '';
});
addEventListener('pointermove', e => {
  if (e.pointerId === look.id) return moveLook(e);
  if (e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const d = Math.hypot(dx, dy), m = 50;
  joy.far = d > 80; $('joy').classList.toggle('far', joy.far);
  if (d > m) { dx = dx / d * m; dy = dy / d * m; }
  joy.x = dx / m; joy.y = dy / m;
  $('knob').style.transform = `translate(${dx}px,${dy}px)`;
});
const endJoy = e => { if (e.pointerId === look.id) endLook(); if (e.pointerId === joy.id) restJoy(); };
addEventListener('pointerup', endJoy); addEventListener('pointercancel', endJoy);
$('act').addEventListener('pointerdown', e => { e.stopPropagation(); doAction(); });

// ================= 隨時能用的動作 =================
const M = { hand: false, handT: 0, handCD: 0, smile: false, smileT: 0, cramp: 0, phone: false, photoCD: 0, drink: false, held: {} };
for (const ev of ['pointerdown', 'pointerup', 'pointerleave', 'pointercancel']) $('smile').addEventListener(ev, e => { e.stopPropagation(); M.held.smile = ev === 'pointerdown'; if (M.held.smile) clawQuit(); }); // 夾娃娃時這顆是「不夾了」
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('act').addEventListener(ev, () => { M.held.phone = false; });

function dropHand(line) { if (!M.hand) return; M.hand = false; M.handCD = 8; if (line) say(line); }
function toggleHand() {
  if (!S.started || S.over) return;
  if (M.hand) return dropHand('幹嘛放開');
  if (P.sitting) return toast('先站起來');
  if (!(M.reach > 0)) return;
  if (!her.g.visible || H.state === 'event' || distToHer() > 2.6) return toast('走到她旁邊再牽');
  M.reach = 0; M.happy = 0; M.hand = true; M.handT = 0; if (!M.handTip) { M.handTip = true; toast('牽著手，怒氣會一直降', 'good'); } say(pick(['幹嘛啦', '手好冰', '今天很乖喔']));
}
const DRINKS = [['多多綠帽', '多多綠帽？你什麼意思'], ['波霸奶爸', '你在暗示什麼'], ['四季春睏', '你怎麼知道我想喝'], ['烏龍一場', '全糖喔？……算了'], ['珍珠奶嗲', '還是你最懂我']];
function drinkIt() {
  if (!S.started || S.over || !M.drink) return;
  const dk = M.drink[0]; M.drink = false; S.stamina = Math.min(100, S.stamina + 30); toast(`喝掉「${dk}」　體力 +30`, 'good');
  if (her.g.visible && distToHer() < 7) { say('我的呢？'); changeMood(-6, '沒買她的'); S.lastLine = '妳要喝嗎，剩冰塊'; }
}
// 拍照：真的把當下畫面拍下來
const photoCam = new THREE.PerspectiveCamera(38, 0.8, 0.1, 80);
function takePhoto() {
  if (!S.started || S.over || M.photoCD > 0 || P.sitting) return;
  if (!her.g.visible) return toast('她不在，拍什麼');
  M.photoCD = 1.2;
  const d = distToHer(), dirX = (P.pos.x - H.pos.x) / d, dirZ = (P.pos.z - H.pos.z) / d;
  const facing = Math.sin(H.yaw) * dirX + Math.cos(H.yaw) * dirZ; // 1＝她正對你
  photoCam.position.set(P.pos.x, 1.6, P.pos.z); photoCam.lookAt(H.pos.x, 1.15, H.pos.z);
  const vis = me.g.visible; me.g.visible = false; cone.visible = false;
  const size = renderer.getSize(new THREE.Vector2());
  photoCam.aspect = size.x / size.y; photoCam.fov = size.x > size.y ? 40 : 55; photoCam.updateProjectionMatrix();
  renderer.render(scene, photoCam); me.g.visible = vis;
  const src = renderer.domElement, cv = $('photo').querySelector('canvas'), h = src.height, w = Math.min(src.width, h * 0.8);
  cv.getContext('2d').drawImage(src, (src.width - w) / 2, (h - w / 0.8) / 2, w, w / 0.8, 0, 0, cv.width, cv.height);
  let cap, ok = false;
  if (facing < 0.35) cap = '後腦勺'; else if (d < 2) cap = '臉太大'; else if (d > 5) cap = '人太小'; else { cap = '這張可以'; ok = true; }
  $('photo').querySelector('p').textContent = cap;
  for (const id of ['photo', 'flash']) { const el = $(id); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
  if (H.photo) {
    if (ok) { H.photo = false; H.timer = 1.2; changeMood(8, '拍得不錯'); say('這張可以發'); S.stats.right++; setTask('跟著她'); }
    else { changeMood(-3); say({ '後腦勺': '我還沒轉過來', '臉太大': '你退後一點啦', '人太小': '太遠了，走近一點' }[cap]); }
  } else if (ok && M.freePhoto !== H.lastDoor) { M.freePhoto = H.lastDoor; changeMood(2); say('欸偷拍喔'); }
  else say(ok ? '拍夠了沒' : '你在拍什麼');
}
function updateMoves(dt) {
  M.handCD -= dt; M.photoCD -= dt; M.cramp -= dt;
  const free = !P.sitting && !P.collapsed;
  // 假笑：撐太久會抽筋
  const wantSmile = (keys.Space || M.held.smile) && !P.collapsed && !C.on;
  M.smile = !!wantSmile && M.cramp <= 0;
  M.smileT = M.smile ? M.smileT + dt : Math.max(0, M.smileT - dt * 2);
  if (M.smile) S.stamina = Math.max(0, S.stamina - 1.2 * EASE * dt);
  if (M.smileT > 6) { M.smileT = 0; M.cramp = 4; toast('臉抽筋了', 'bad'); if (navigator.vibrate) navigator.vibrate(200); }
  // 偷滑手機：站著也能回體力，但會變慢
  M.phone = !!M.held.phone && free && !M.hand && !M.smile;
  if (M.phone) S.stamina = Math.min(100, S.stamina + 2.5 * dt);
  const demoAt = G.on && tech ? nearTable() : null;
  if (demoAt) P.yaw = turnTo(P.yaw, Math.atan2(demoAt.x - P.pos.x, clamp(P.pos.z, demoAt.z - 1.3, demoAt.z + 1.3) - P.pos.z), dt);
  // 牽手：她帶著你走
  if (M.hand) {
    if ((M.heart = (M.heart || 0) - dt) <= 0) { M.heart = 0.6; const h = document.createElement('i'); h.className = 'heart'; h.textContent = '❤'; $('herFace').parentNode.appendChild(h); setTimeout(() => h.remove(), 1100); }
    M.handT += dt; S.mood = Math.min(100, S.mood + 0.8 * dt);
    if (H.state === 'event' || H.state === 'wait' || !free) dropHand();
    else if (S.bags > 5) dropHand('你袋子一直打到我');
    else if (M.handT > 14) { S.stats.sweat = true; dropHand('你手好多汗'); }
  }
  $('smile').textContent = C.on ? '不夾了' : ex && !ex.done ? '打招呼' : '假笑';
  $('smile').classList.toggle('on', M.smile); $('smile').classList.toggle('call', !!H.look);
  $('act').classList.toggle('on', M.phone); $('act').classList.toggle('call', !!H.photo);
  document.body.classList.toggle('asking', !!asking);
  $('face').textContent = P.collapsed ? '😵' : M.cramp > 0 ? '🥴' : M.smile ? '😁' : P.sitting || M.phone ? '😌' : S.stamina < 25 ? '😩' : S.stamina < 60 ? '😑' : '🙂';
}

// ================= 路邊的幫手卡 =================
const CARDS = {
  energy: { icon: '⚡', name: '蠻牛排', color: '#ffd23f', tip: '體力 +25' },
  coupon: { icon: '🎟️', name: '五折券', color: '#ff8fab', tip: '怒氣 -10，但她會多買一袋' },
  call: { icon: '📞', name: '閨蜜來電', color: '#9fd8ff', tip: '她講電話 8 秒，不回頭也不問問題' },
  cart: { icon: '🛒', name: '購物推車', color: '#b8e6a0', tip: '12 秒袋子不重也不會掉' },
  shield: { icon: '🛡️', name: '免死金牌', color: '#e3c26b', tip: '擋掉下一次惹她生氣' },
};
const hand = [];                    // 手上的卡，最多 2 張
const fx = { call: 0, cart: 0, shield: false };
const cardMats = {};
for (const k in CARDS) cardMats[k] = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, map: canvasTex(256, 352, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = CARDS[k].color; g.fillRect(14, 14, w - 28, h - 28);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '120px sans-serif'; g.fillStyle = '#222'; g.fillText(CARDS[k].icon, w / 2, 145);
  g.font = '800 44px "PingFang TC","Noto Sans TC",sans-serif'; g.fillText(CARDS[k].name, w / 2, 290);
}) });
const roadCards = [];
let cardBag = [];
let shieldOut = false; // 免死金牌一局只有一張
const nextCard = () => { if (!cardBag.length) cardBag = Object.keys(CARDS).filter(k => k !== 'shield' || !shieldOut).sort(() => Math.random() - 0.5); const k = cardBag.pop(); if (k === 'shield') shieldOut = true; return k; };
for (let k = 0, z = -8; z > CORR_END + 8; k++, z -= 30) {
  const kind = nextCard(), g = new THREE.Group();
  const face = mesh(new THREE.PlaneGeometry(0.62, 0.85), cardMats[kind], 0, 1.05, 0, g);
  const ring = mesh(new THREE.RingGeometry(0.42, 0.52, 32), new THREE.MeshBasicMaterial({ color: '#ffb300', transparent: true, opacity: 0.75 }), 0, 0.02, 0, g, false);
  ring.rotation.x = -Math.PI / 2;
  g.position.set((k % 2 ? 1 : -1) * rand(2.2, 2.9), 0, z); scene.add(g);
  roadCards.push({ g, face, kind, back: 0 });
}
let fullCD = 0;
function updateCards(dt) {
  fullCD -= dt;
  for (const c of roadCards) {
    if (c.back) { if (S.t > c.back && Math.abs(c.g.position.z - P.pos.z) > 25) { c.back = 0; c.kind = nextCard(); c.face.material = cardMats[c.kind]; } }
    c.g.visible = !c.back && !camFocus;
    if (!c.g.visible) continue;
    c.face.rotation.y = Math.sin(S.t * 1.6 + c.g.position.z) * 0.5; c.face.position.y = 1.05 + Math.sin(S.t * 3 + c.g.position.z) * 0.07;
    if (Math.hypot(c.g.position.x - P.pos.x, c.g.position.z - P.pos.z) < 0.95) {
      if (hand.length >= 2) { if (fullCD <= 0) { fullCD = 3; toast('卡片滿了，先用一張'); } continue; }
      hand.push(c.kind); c.back = S.t + 150; toast(`撿到「${CARDS[c.kind].name}」`, 'good'); drawHand();
    }
  }
  const left = [];
  if (fx.call > S.t) left.push(`📞 ${Math.ceil(fx.call - S.t)}`);
  if (fx.cart > S.t) left.push(`🛒 ${Math.ceil(fx.cart - S.t)}`);
  if (fx.shield) left.push('🛡️');
  $('fx').textContent = left.join('　');
  cart.visible = fx.cart > S.t && !P.sitting && !P.collapsed;
  bagGroup.position.set(0, cart.visible ? 0.98 : 0.95, cart.visible ? 0.8 : 0.38);
}
function drawHand() {
  $('cards').innerHTML = '';
  hand.forEach((k, i) => {
    const el = document.createElement('div'); el.className = 'card'; el.style.setProperty('--c', CARDS[k].color);
    el.style.setProperty('--r', `${(i - (hand.length - 1) / 2) * 7}deg`);
    el.innerHTML = `<i>${CARDS[k].icon}</i><b>${CARDS[k].name}</b>`;
    let y0 = null, dy = 0;
    el.addEventListener('pointerdown', e => {
      e.stopPropagation(); y0 = e.clientY; dy = 0; try { el.setPointerCapture(e.pointerId); } catch {}
      el.classList.add('drag'); $('tip').textContent = `${CARDS[k].tip}（往上滑打出）`; $('tip').classList.add('show');
    });
    el.addEventListener('pointermove', e => {
      if (y0 === null) return;
      dy = Math.min(0, e.clientY - y0); el.style.setProperty('--y', dy + 'px'); el.classList.toggle('ready', dy < -60);
    });
    const end = ok => {
      if (y0 === null) return;
      y0 = null; $('tip').classList.remove('show'); el.classList.remove('drag', 'ready');
      if (ok && dy < -60) useCard(hand.indexOf(k) === i ? i : hand.findIndex((h, j) => h === k && j >= 0));
      else el.style.setProperty('--y', '0px');
    };
    el.addEventListener('pointerup', () => end(true)); el.addEventListener('pointercancel', () => end(false));
    $('cards').appendChild(el);
  });
}
function useCard(i) {
  const k = hand[i];
  if (!k || !S.started || S.over) return;
  if (k === 'shield' && fx.shield) return toast('已經有一張金牌了');
  const old = $('cards').children[i]; // 打出去的卡飛到畫面中間
  if (old) {
    const r = old.getBoundingClientRect(), fly = old.cloneNode(true); fly.className = 'card fly';
    fly.style.left = r.left + r.width / 2 - 38 + 'px'; fly.style.top = r.top + 'px'; document.body.appendChild(fly); setTimeout(() => fly.remove(), 600);
  }
  hand.splice(i, 1); drawHand();
  toast(`${CARDS[k].name}：${CARDS[k].tip}`, 'good');
  if (k === 'energy') S.stamina = Math.min(100, S.stamina + 25);
  else if (k === 'coupon') { changeMood(20); say('欸五折耶！'); setTimeout(() => { if (!S.over) addBags(1, '打折買的，給你拿'); }, 1500); }
  else if (k === 'shield') fx.shield = true;
  else if (k === 'cart') fx.cart = S.t + 12;
  else if (k === 'call') { fx.call = S.t + 8; H.look = null; cone.visible = false; $('warn').classList.remove('on'); say('喂～我跟你說', 3); }
}
const cart = new THREE.Group(); // 推車
{
  for (const y of [0.55, 0.75, 0.95]) { for (const x of [-0.3, 0.3]) box(0.02, 0.02, 0.8, CHROME(), x, y, 0.85, cart); for (const z of [0.45, 1.25]) box(0.62, 0.02, 0.02, CHROME(), 0, y, z, cart); }
  for (const x of [-0.3, 0.3]) for (const z of [0.45, 1.25]) { box(0.025, 0.85, 0.025, CHROME(), x, 0.53, z, cart); const w = cyl(0.06, 0.06, 0.04, mat('#222'), x, 0.06, z, cart); w.rotation.z = Math.PI / 2; }
  box(0.6, 0.02, 0.8, CHROME(), 0, 0.54, 0.85, cart); box(0.66, 0.04, 0.04, mat('#c0392b', 0.4), 0, 1.0, 0.36, cart);
  cart.visible = false; me.g.add(cart);
}

let actionKind = null, actionTarget = null;
let findTask = null;
function nearestLip() {
  if (!findTask) return null;
  let best = null, bd = 1.35;
  for (const it of findTask.items) { const d = Math.hypot(it.pos.x - P.pos.x, it.pos.z - P.pos.z); if (d < bd) { bd = d; best = it; } }
  return best;
}
function findAction() {
  if (P.collapsed) return [null];
  if (C.on) return ['claw', null, C.phase === 'move' ? '下爪' : '…'];
  if (tech && !P.sitting) { const tb = nearTable(); if (G.on) return ['drop', tb, '放']; if (tb) return ['demo', tb, '試玩']; }
  if (food && food.won) return [null];
  if (food && !P.sitting) { const tb = food.shop.tables.find(t => t.st === 'free' && Math.hypot(P.pos.x - t.x, P.pos.z - t.z) < 1.75); if (tb) return ['grab', tb, '坐下']; }
  if (P.hiding) return ['unhide', null, '站起來'];
  if (ex && !ex.done && !P.sitting) {
    const pl = plants.find(p => Math.hypot(p.x - P.pos.x, p.z - P.pos.z) < 2);
    if (pl) return ['hide', pl, '躲起來'];
    if (S.bags >= 2 && !ex.shield) return ['shield', null, '擋臉'];
  }
  if (order && !P.sitting && !asking) {
    if (!order.got && Math.hypot(P.pos.x - order.shop.side * (CORR_HALF + 7.5), P.pos.z - order.shop.zc) < 2.4) return queueLeft(order.shop) ? ['queue', null, '排隊中'] : ['order', null, '點餐'];
    if (order.got && distToHer() < 2) return ['giveOrder', null, '飲料給她'];
  }
  if (H.photo && !P.sitting) return ['photo', null, '拍照'];
  if (findTask && !P.sitting) { const it = nearestLip(); if (it) return ['takeLip', it, '拿這支']; }
  if (P.sitting) return ['stand', null, '站起來'];
  for (const d of dropped) if (d.pos.distanceTo(P.pos) < 1.6) return ['pickup', d, '撿袋子'];
  if (M.drink && her.g.visible && distToHer() < 2) return ['give', null, '飲料給她'];
  if (!M.drink && !order) for (const sh of shops) if (sh.kind === 'drink' && !(sh.sold > S.t) && Math.hypot(P.pos.x - sh.side * (CORR_HALF + 7.5), P.pos.z - sh.zc) < 2) return ['buy', sh, '買飲料'];
  for (const b of benches) if (b.pos.distanceTo(P.pos) < 1.8) return ['sit', b, '坐下'];
  if (M.hand) return ['hand', null, '放手'];
  if (M.drink) return ['drink', null, '喝掉'];
  if (her.g.visible && M.reach > 0 && distToHer() < 2.4) return ['hand', null, '牽手'];
  return ['phone', null, '滑手機'];
}
function doAction() {
  if (!S.started || S.over) return;
  if (actionKind === 'takeLip') { const f = findTask; findTask = null; f.resolve(actionTarget); return; }
  if (actionKind === 'claw') return clawDrop();
  if (actionKind === 'grab') return grabSeat(actionTarget);
  if (actionKind === 'photo') return takePhoto();
  if (actionKind === 'hand') return toggleHand();
  if (actionKind === 'drink') return drinkIt();
  if (actionKind === 'phone') { M.held.phone = true; return; }
  if (actionKind === 'hide') return hideBehind(actionTarget);
  if (actionKind === 'unhide') { P.hiding = null; return; }
  if (actionKind === 'shield') { ex.shield = true; return; }
  if (actionKind === 'queue') return toast(`前面還有 ${queueLeft(order.shop)} 個人`);
  if (actionKind === 'order') return orderAtCounter();
  if (actionKind === 'giveOrder') { order.given = true; return; }
  if (actionKind === 'demo') return openDemo();
  if (actionKind === 'drop') return dropBlock();
  if (actionKind === 'buy') { M.drink = pick(DRINKS); actionTarget.sold = S.t + 40; toast(`買了「${M.drink[0]}」，拿去給她`, 'good'); return; }
  if (actionKind === 'give') { const [dk, line] = M.drink; M.drink = false; const thirsty = H.thirst === 1; if (thirsty) { H.thirst = 2; H.timer = 2; } changeMood(thirsty ? 30 : 12, `給她「${dk}」`); say(line, 2.8); S.lastLine = '半糖少冰'; return; }
  if (actionKind === 'sit') { M.hand = false; P.sitting = actionTarget; P.pos.copy(actionTarget.pos); P.yaw = actionTarget.yaw; toast('坐下滑手機…'); }
  else if (actionKind === 'stand') { P.sitting = null; const f = V(Math.sin(P.yaw), 0, Math.cos(P.yaw)); P.pos.addScaledVector(f, 0.9); }
  else if (actionKind === 'pickup') {
    scene.remove(actionTarget.mesh); dropped.splice(dropped.indexOf(actionTarget), 1);
    addBags(1, '撿回來了');
  }
}

// ================= 玩家更新 =================
let camYaw = Math.PI;
const turnTo = (a, b, dt) => wrap(a + wrap(b - a) * (1 - Math.exp(-12 * dt)));
function updatePlayer(dt) {
  const push = Math.abs(look.x) < 0.08 ? 0 : look.x;
  const q = clamp((keys.KeyQ ? 1 : 0) - (keys.KeyE ? 1 : 0) - push * Math.pow(Math.abs(push), 0.4), -1, 1);
  if (q) { camYaw = wrap(camYaw + q * 2.4 * dt); look.hold = 0.8; }
  look.hold -= dt;
  let ix = 0, iy = 0;
  if (keys.KeyW || keys.ArrowUp) iy += 1;
  if (keys.KeyS || keys.ArrowDown) iy -= 1;
  if (keys.KeyA || keys.ArrowLeft) ix -= 1;
  if (keys.KeyD || keys.ArrowRight) ix += 1;
  ix += joy.x; iy -= joy.y;
  if (C.on) ix = iy = 0; // 人站著，搖桿拿去控制爪子
  const mag = Math.min(1, Math.hypot(ix, iy));
  const sprint = (keys.ShiftLeft || keys.ShiftRight || joy.far) && S.stamina > 5;
  let moving = false;

  if (M.hand && mag > 0.6 && M.handT > 1.5) dropHand('走那麼快幹嘛');
  if (P.collapsed) { P.speed = 0; }
  else if (M.hand) { // 走在她旁邊
    const side = 0.62, tx = H.pos.x - Math.cos(H.yaw) * side, tz = H.pos.z + Math.sin(H.yaw) * side;
    const dx = tx - P.pos.x, dz = tz - P.pos.z, d = Math.hypot(dx, dz), st = Math.min(d, 3.6 * dt);
    if (d > 0.01) { P.pos.x += dx / d * st; P.pos.z += dz / d * st; collide(P.pos, 0.3); }
    P.speed = Math.min(2.4, st / Math.max(dt, 1e-3)); moving = P.speed > 0.3;
    P.yaw = wrap(P.yaw + clamp(wrap(H.yaw - P.yaw), -4 * dt, 4 * dt));
    if (look.hold <= 0) camYaw = wrap(camYaw + wrap(P.yaw - camYaw) * Math.min(1, dt * 2.2));
  }
  else if (P.hiding) {
    P.speed = 0; P.back = false;
    if (mag > 0.5) P.hiding = null;
  }
  else if (P.sitting) {
    P.speed = 0;
    if (mag > 0.5 && !(food && food.won)) { doActionStandAuto(); }
  } else if (mag > 0.12) {
    const f = V(Math.sin(camYaw), 0, Math.cos(camYaw)), r = V(-Math.cos(camYaw), 0, Math.sin(camYaw));
    const mv = f.multiplyScalar(iy).add(r.multiplyScalar(ix));
    const target = Math.atan2(mv.x, mv.z);
    const tired = S.stamina < 20 ? 0.7 : 1;
    const back = iy < -0.4 && Math.abs(iy) > Math.abs(ix);
    P.speed = (sprint && !back ? 5.6 : 3.3) * mag * tired * (M.phone ? 0.45 : 1) * (back ? 0.65 : 1);
    if (!sprint && her.g.visible && (H.state === 'walk' || H.state === 'window')) { // 走在她後面時自動配合她的步伐，不會一直撞上去
      const hx = H.pos.x - P.pos.x, hz = H.pos.z - P.pos.z, d = Math.hypot(hx, hz);
      if (d > 0.01 && (hx * Math.sin(target) + hz * Math.cos(target)) / d > 0.8) {
        const pace = H.look || H.state === 'window' ? 0 : 2.3;
        P.speed = Math.min(P.speed, pace + Math.max(0, d - 1.5) * 1.6);
      }
    }
    P.moveYaw = wrap(P.moveYaw + clamp(wrap(target - P.moveYaw), -7 * dt, 7 * dt)); // 給提袋晃動用
    // 往哪走就面向哪，鏡頭慢慢轉到背後；只有倒退時維持面向前方
    P.yaw = turnTo(P.yaw, back ? camYaw : target, dt);
    if (!back && look.id === null && look.hold <= 0) camYaw = wrap(camYaw + clamp(wrap(target - camYaw) * 1.2, -1.7, 1.7) * dt);
    const k = 1 - Math.exp(-14 * dt);
    P.vx += (Math.sin(target) * P.speed - P.vx) * k; P.vz += (Math.cos(target) * P.speed - P.vz) * k;
    moving = true; P.back = back;
  } else { // 放開：滑一小步停下；拖視角時人跟著轉
    const k = Math.exp(-12 * dt);
    P.speed = 0; P.vx *= k; P.vz *= k; P.moveYaw = P.yaw;
    if (look.id !== null || q || look.hold > 0) P.yaw = turnTo(P.yaw, camYaw, dt);
  }
  let walkV = P.speed; // 腳步動畫用實際走的速度，頂著牆不會原地踏步
  if (P.collapsed || P.sitting || P.hiding || M.hand) P.vx = P.vz = 0;
  else {
    const x0 = P.pos.x, z0 = P.pos.z;
    P.pos.x += P.vx * dt; P.pos.z += P.vz * dt;
    if (her.g.visible) { // 她是實心的，碰到就從旁邊滑過去
      const ax = P.pos.x - H.pos.x, az = P.pos.z - H.pos.z, d = Math.hypot(ax, az);
      if (d < 0.8 && d > 0.001) {
        const push = Math.min(0.8 - d, 4 * dt), side = P.speed > 0 ? 1.2 * dt * (Math.sin(P.yaw) * az - Math.cos(P.yaw) * ax > 0 ? -1 : 1) : 0;
        P.pos.x += ax / d * push + Math.cos(P.yaw) * side; P.pos.z += az / d * push - Math.sin(P.yaw) * side;
      }
    }
    collide(P.pos, 0.42);
    walkV = Math.min(6, Math.hypot(P.pos.x - x0, P.pos.z - z0) / Math.max(dt, 1e-3));
  }

  // 提袋晃動
  const angVel = wrap(P.moveYaw - P.lastYaw) / Math.max(dt, 1e-4); P.lastYaw = P.moveYaw;
  const target = clamp(angVel * 0.05 * (1 + Math.min(S.bags, 9) * 0.22) * (P.speed / 3.3), -1.6, 1.6) * (fx.cart > S.t ? 0 : 1);
  P.swayV += ((target - P.sway) * 30 - P.swayV * 6) * dt;
  P.sway += P.swayV * dt;
  if (Math.abs(P.sway) > Math.max(0.38, 0.82 - S.bags * 0.036) && S.bags >= 2 && !S.over && S.t > (P.dropAt || 0)) { P.dropAt = S.t + 1.5; dropBag(); }
  bagGroup.rotation.z = P.sway * 0.4;
  for (const b of bagGroup.children) if (b.userData.j !== undefined) { // 疊越高晃越大
    const { j, x, r } = b.userData, lean = P.sway * 0.05 + Math.sin(S.t * 2.6 - j * 0.35) * 0.0035 * Math.min(1, P.speed);
    b.position.x = x - lean * j * (j + 1) * 0.5; b.rotation.z = r + lean * j * 0.8;
  }
  bagGroup.rotation.x = Math.sin(me.phase) * 0.05 * Math.min(1, P.speed);

  // 體力
  let drain;
  const load = fx.cart > S.t ? 0 : Math.min(S.bags, 12);
  if (P.sitting) drain = -7;
  else if (moving) drain = 0.3 + 0.1 * load + (sprint ? 1.1 : 0);
  else drain = 0.12 + 0.04 * load;
  S.stamina = clamp(S.stamina - drain * (drain > 0 ? EASE : 1) * dt, 0, 100);

  // 畫面
  me.g.position.copy(P.pos); me.g.rotation.y = P.yaw;
  if (P.collapsed) {
    me.root.rotation.x = Math.min(Math.PI / 2, me.root.rotation.x + dt * 3); me.root.position.y = 0.3;
  } else if (P.sitting) {
    me.root.position.y = -0.34; me.legs.forEach(l => l.rotation.x = -1.4);
    me.arms[0].rotation.x = -0.4; me.arms[1].rotation.x = -1.1; phone.visible = true; me.head.rotation.x = 0.35;
  } else {
    phone.visible = false; me.head.rotation.x = S.stamina < 25 ? 0.25 : 0;
    animWalk(me, P.back && P.speed ? -walkV : walkV, dt);
    const hold = cart.visible ? -0.8 : S.bags > 0 ? -0.55 : 0;
    me.arms[0].rotation.x = hold - (hold ? 0 : me.legs[0].rotation.x);
    me.arms[1].rotation.x = hold - (hold ? 0 : me.legs[1].rotation.x);
    if (G.on) { me.arms.forEach((a, k) => { a.rotation.x = -1.15 + Math.sin(S.t * 9 + k * 2) * 0.08; }); me.head.rotation.x = 0.3; }
    else if (M.phone) { phone.visible = true; me.arms[1].rotation.x = -1.25; me.head.rotation.x = 0.4; }
    me.arms.forEach(a => { a.rotation.z = 0; });
    myCup.visible = !!(M.drink || order && order.got);
    if (myCup.visible) me.arms[0].rotation.x = -1.1;
    const up = ex && ex.shield; // 袋子舉到臉前面
    if (up) bagGroup.position.set(0, 2.06, 0.34); // 兩袋併攏擋在臉前
    bagGroup.scale.x = up ? 0.6 : 1;
    if (up) me.arms.forEach(a => { a.rotation.x = -2.1; });
    if (P.hiding) { me.root.position.y = -0.42; me.legs.forEach(l => { l.rotation.x = -1.35; }); me.head.rotation.x = 0.3; }
    if (M.hand) { me.arms[0].rotation.x = 0; me.arms[0].rotation.z = -0.22; me.arms[1].rotation.z = 0.22; }
  }
  myFace(dt);
}
// 假笑的臉：嘴巴咧開、眼睛沒在笑，撐久了嘴角開始抽，抽筋就歪掉
const grin = new THREE.Group(), cheeks = [];
{
  const W = 0.142, Hh = 0.062, Y = -0.07;
  const tex = canvasTex(512, 224, (g, w, h) => {
    const p = new Path2D('M22 42 Q256 92 490 42 Q440 206 256 206 Q72 206 22 42Z');
    g.fillStyle = '#fffdf6'; g.fill(p); g.save(); g.clip(p);
    g.strokeStyle = '#b9aca0'; g.lineWidth = 5; for (let x = 76; x < 500; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.beginPath(); g.moveTo(20, 118); g.quadraticCurveTo(256, 162, 492, 118); g.stroke(); g.restore();
    g.strokeStyle = '#8f4a44'; g.lineWidth = 13; g.lineJoin = 'round'; g.stroke(p);
  });
  const geo = new THREE.PlaneGeometry(W, Hh, 14, 4), a = geo.attributes.position;
  for (let k = 0; k < a.count; k++) a.setZ(k, 0.15 * Math.sqrt(Math.max(0, 1 - (a.getX(k) / 0.135) ** 2 - ((a.getY(k) + Y) / 0.17) ** 2)) + 0.004);
  grin.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })));
  grin.position.y = Y; me.head.add(grin);
  for (const e of [-1, 1]) { const c = mesh(capG, mat('#f0a08c', 0.7), e * 0.082, -0.028, 0.107, me.head, false); c.scale.set(0.026, 0.018, 0.016); cheeks.push(c); }
}
let grinK = 0;
const faceUp = () => S.started && !S.over && !P.collapsed && (M.smile || M.cramp > 2.2);
function myFace(dt) {
  const f = me.face, crampK = M.cramp > 0 && !P.collapsed && !S.over ? Math.min(1, M.cramp / 1.5) : 0, on = !S.over && !P.collapsed && (M.smile || crampK > 0);
  grinK += ((on ? 1 : 0) - grinK) * (1 - Math.exp(-(on ? 26 : 12) * dt)); // 一秒變臉
  const show = grinK > 0.06; grin.visible = show; f.mouth.visible = !show; cheeks.forEach(c => { c.visible = show; });
  // 嘴角一抽一抽：不是一直抖，隔一下抽一次，越撐抽得越密
  const hold = clamp((M.smileT - 1.8) / 4.2, 0, 1), beat = (S.t * (1.1 + hold * 2.6)) % 1;
  const tw = M.smile && hold > 0 && beat < 0.32 ? Math.sin(beat / 0.32 * Math.PI * 2) * (0.35 + 0.65 * hold) : 0;
  grin.scale.set((0.55 + 0.45 * grinK) * (1 + hold * 0.06 - crampK * 0.12), grinK * (1 - hold * 0.15), 1);
  grin.rotation.z = tw * 0.1 + crampK * 0.3; grin.position.x = tw * 0.004 + crampK * 0.01;
  cheeks[0].position.y = -0.028; cheeks[1].position.y = -0.028 + Math.abs(tw) * 0.012 + crampK * 0.014;
  f.brows.forEach((b, k) => { b.position.y = 0.058 + grinK * 0.012 + (k ? Math.abs(tw) * 0.01 + crampK * 0.012 : -crampK * 0.012); b.rotation.z = b.userData.e * (0.06 - grinK * 0.22); });
}
// 按住假笑時的正面特寫，貼在按鈕上方
const faceCam = new THREE.PerspectiveCamera(30, 1, 0.05, 6), FACE = 124;
function drawFace() {
  const el = $('faceBox'), on = faceUp(); el.classList.toggle('on', on);
  if (!on) return;
  const b = $('btns').getBoundingClientRect(), x = Math.max(8, Math.min(innerWidth - FACE - 10, b.right - FACE)), y = Math.max(60, b.top - FACE - 14);
  el.style.left = x + 'px'; el.style.top = y + 'px';
  me.g.updateMatrixWorld(true);
  faceCam.position.copy(me.head.localToWorld(V(0.03, 0.0, 0.86))); faceCam.lookAt(me.head.localToWorld(V(0, -0.005, 0)));
  const keep = [me.g, bagGroup, myCup, phone, cart, her.g, cone].map(o => [o, o.visible]); // 袋子不擋臉
  keep.forEach(([o]) => { o.visible = o === me.g; });
  const sh = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
  const vy = innerHeight - y - FACE, ex0 = renderer.toneMappingExposure; // WebGL 從下面往上算
  renderer.setScissorTest(true); renderer.setScissor(x + 4, vy + 4, FACE - 8, FACE - 8); renderer.setViewport(x, vy, FACE, FACE);
  renderer.toneMappingExposure = 2.1; // 臉背光，補亮
  renderer.render(scene, faceCam); renderer.toneMappingExposure = ex0;
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  renderer.shadowMap.autoUpdate = sh; keep.forEach(([o, v]) => { o.visible = v; });
}
function doActionStandAuto() { P.sitting = null; const f = V(Math.sin(P.yaw), 0, Math.cos(P.yaw)); P.pos.addScaledVector(f, 0.9); }

function dropBag(quiet) {
  S.bags--; renderBags(); P.sway *= 0.2; P.swayV = 0; S.stats.drops++; if (!quiet) S.stats.swing = (S.stats.swing || 0) + 1;
  const m = new THREE.Group();
  { const b = new THREE.Group(); paperBag(pick(BAG_COLORS), b); b.rotation.x = -1.45; b.position.y = 0.1; m.add(b); }
  const side = V(Math.cos(P.yaw), 0, -Math.sin(P.yaw)).multiplyScalar(quiet ? rand(0.6, 1.1) * (S.bags % 2 ? 1 : -1) : Math.sign(P.sway) * 1.2);
  m.position.copy(P.pos).add(side); collide(m.position, 0.3);
  scene.add(m);
  dropped.push({ mesh: m, pos: m.position, noticed: false });
  if (quiet) return;
  changeMood(-3, '袋子掉了');
  toast('轉太快，袋子甩出去了 → 回去撿', 'bad');
}

// ================= 她的行為 =================
const herHead = () => H.pos.clone().setY(2.15);
const distToHer = () => Math.hypot(P.pos.x - H.pos.x, P.pos.z - H.pos.z);
function faceToward(p) { return Math.atan2(p.x - H.pos.x, p.z - H.pos.z); }
function herWalkTo(points) {
  return new Promise(r => { H.path = points.map(p => p.clone()); H.pathDone = r; H.state = 'path'; });
}
// 她的表情跟著怒氣走；剛被惹到或被哄到會先有一下反應
const F = { v: 0.2, react: 0 };
const angrySkin = new THREE.Color('#e0533f');
const vein = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: canvasTex(128, 128, g => { g.font = '100px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('💢', 64, 70); }) }));
vein.scale.set(0.24, 0.24, 1); vein.position.set(0.17, 0.2, 0.02); vein.visible = false; her.head.add(vein);
function setFace(f, v) {
  const mad = clamp((v - 0.35) / 0.5, 0, 1);
  f.mouth.scale.y = clamp((v - 0.42) * 2.4, -1, 1);                 // 笑 → 一直線 → 嘴角往下
  f.mouth.scale.x = 1.15 - mad * 0.3;
  f.mouth.position.y = -0.076 - f.mouth.scale.y * 0.018;
  f.brows.forEach(b => { b.rotation.z = b.userData.e * (-0.12 + mad * 0.68); b.position.y = 0.064 - mad * 0.016; b.scale.y = 1 + mad * 0.7; });
  f.eyes.forEach(e => { e.scale.y = 0.017 - mad * 0.006; });        // 瞇眼
  f.skin.color.copy(f.base).lerp(angrySkin, clamp((v - 0.55) / 0.45, 0, 1) * 0.6);
}
function updateFace(dt) {
  F.react *= Math.max(0, 1 - dt * 0.9);
  const want = clamp((100 - S.mood) / 100 + F.react, 0, 1);
  F.v += (want - F.v) * Math.min(1, dt * 7);
  const v = F.v; setFace(her.face, v);
  vein.visible = v > 0.68;
  if (vein.visible) vein.scale.setScalar(0.24 + Math.sin(performance.now() / 90) * 0.03);
  $('herFace').textContent = v < 0.25 ? '😊' : v < 0.45 ? '🙂' : v < 0.6 ? '😒' : v < 0.8 ? '😠' : '🤬';
}

let lostT = 0, bumpCD = 0;

function updateHer(dt) {
  let moveSpeed = 0;
  const lookActive = H.look && !S.over;
  if (lookActive) {
    H.look.t += dt;
    if (H.look.phase === 'twitch') {
      her.body.rotation.z = Math.sin(S.t * 40) * 0.05;
      if (H.look.t > 0.9) { H.look.phase = 'look'; H.look.t = 0; her.body.rotation.z = 0; say(pick(['…', '你在幹嘛？', '嗯？'])); }
    } else if (H.look.phase === 'look') {
      const ty = faceToward(P.pos);
      H.yaw = wrap(H.yaw + clamp(wrap(ty - H.yaw), -10 * dt, 10 * dt));
      cone.visible = true; cone.position.set(H.pos.x, 0.04, H.pos.z); cone.rotation.y = H.yaw;
      if (H.look.t > 0.6 && !H.look.judged) {
        H.look.judged = true;
        if (P.sitting) { S.stats.caught++; changeMood(-12, '偷懶被抓'); say('你又坐下了？'); S.lastLine = '我只是坐一下'; }
        else if (M.phone) { S.stats.caught++; changeMood(-10, '滑手機被抓'); say('你在跟誰聊？'); S.lastLine = '我在看時間'; }
        else if (M.smile) { changeMood(4, '笑得很自然'); say('你今天心情很好耶'); }
        else { changeMood(-6, '沒有笑'); say(pick(['你臉很臭欸', '你是不是不想陪我', '笑一下會怎樣'])); S.lastLine = '我天生就長這樣'; }
        const lostBag = dropped.find(d => !d.noticed);
        if (lostBag) { lostBag.noticed = true; changeMood(-8, '她發現袋子不見'); say('我的袋子咧？'); }
      }
      if (H.look.t > 1.9) { H.look = null; cone.visible = false; $('warn').classList.remove('on'); }
    }
  } else if (H.state === 'walk') {
    moveSpeed = M.reach > 0 ? 1.3 : 2.3;
    H.pos.z += H.dir * moveSpeed * dt;
    H.pos.x += (0 - H.pos.x) * Math.min(1, dt * 1.5);
    const ty = H.dir < 0 ? Math.PI : 0;
    H.yaw = wrap(H.yaw + clamp(wrap(ty - H.yaw), -5 * dt, 5 * dt));
    // 走到底就回頭
    if ((H.dir < 0 && H.pos.z < CORR_END + 6) || (H.dir > 0 && H.pos.z > CORR_START - 6)) {
      H.dir *= -1; H.lastDoor = -1; say(H.dir > 0 ? '往回逛一下' : '那邊還沒逛');
    }
    // 剛離開飲料店又喊渴：停下來等，聽得懂的人會回頭去買
    const ds = !M.drink && !order && !M.hand && !(M.reach > 0) && !H.look && !asking && !ex && fx.call < S.t && shops.find(x => x.kind === 'drink' && x.visited && !x.thirst && Math.abs(Math.abs(H.pos.z - x.zc) - 14) < 3);
    if (ds) { ds.thirst = true; H.thirst = 1; H.state = 'window'; H.timer = 40; H.windowYaw = pick([-1, 1]) * Math.PI / 2; say('剛剛那杯一下就喝完了，好渴喔', 4); return; }
    // 經過店門
    const i = Math.round((-12 - H.pos.z) / SHOP_LEN);
    if (i >= 0 && i < SHOP_N && i !== H.lastDoor && Math.abs(H.pos.z - doorZ(i)) < 0.4) {
      H.lastDoor = i;
      decideAtDoor(i);
    }
  } else if (H.state === 'window') {
    H.timer -= dt;
    if (H.photo) H.windowYaw = faceToward(P.pos);
    H.yaw = wrap(H.yaw + clamp(wrap(H.windowYaw - H.yaw), -5 * dt, 5 * dt));
    if (H.timer <= 0) {
      H.state = 'walk';
      if (H.thirst) { if (H.thirst === 1) say('算了，走吧'); H.thirst = 0; }
      else if (H.photo) { H.photo = false; changeMood(-8, '沒幫她拍照'); say('叫你拍個照都不要'); setTask('跟著她'); }
      else if (Math.random() < 0.7) { say(pick(['這個我買了', '好啦就這一個', '你先幫我拿'])); addBags(1, '又一袋給你'); }
    }
  } else if (H.state === 'wait') {
    H.yaw = wrap(H.yaw + clamp(wrap(faceToward(P.pos) - H.yaw), -5 * dt, 5 * dt));
    if (distToHer() < 6) { H.state = 'walk'; say('走啦'); }
  } else if (H.state === 'path') {
    const tgt = H.path[0];
    const dx = tgt.x - H.pos.x, dz = tgt.z - H.pos.z, d = Math.hypot(dx, dz);
    moveSpeed = 2.4;
    if (d < 0.12) { H.path.shift(); if (!H.path.length) { H.state = 'event'; const r = H.pathDone; H.pathDone = null; r(); } }
    else {
      const st = Math.min(d, moveSpeed * dt);
      H.pos.x += dx / d * st; H.pos.z += dz / d * st;
      H.yaw = wrap(H.yaw + clamp(wrap(Math.atan2(dx, dz) - H.yaw), -8 * dt, 8 * dt));
    }
  } else if (H.state === 'event') {
    if (H.yawOverride !== null) H.yaw = wrap(H.yaw + clamp(wrap(H.yawOverride - H.yaw), -6 * dt, 6 * dt));
  }

  // 回頭檢查
  if (!H.look && !M.hand && !H.photo && !H.thirst && fx.call < S.t && (H.state === 'walk' || H.state === 'window') && !asking) {
    H.lookT -= dt;
    if (H.lookT <= 0) {
      H.lookT = rand(6, 11);
      H.look = { phase: 'twitch', t: 0 };
      $('warn').textContent = '她要回頭了，按住假笑！'; $('warn').classList.add('on');
    }
  }
  // 走廊上的問題
  if (H.state === 'walk' && !asking && !H.look && fx.call < S.t) {
    H.qT -= dt;
    if (H.qT <= 0) { H.qT = rand(20, 32); corridorQuestion(); }
  }

  // 跟丟／太近
  if (['walk', 'window', 'wait'].includes(H.state) && !S.over) {
    const d = distToHer();
    if (d > 13 && H.state !== 'wait' && !H.thirst) {
      lostT += dt;
      if (lostT > 1.5 && lostT - dt <= 1.5) say('欸你跟上啦');
      if (lostT > 5) {
        lostT = 0; S.stats.lost++; changeMood(-12, '跟丟了'); say('你人咧？', 3); H.state = 'wait';
      }
    } else lostT = Math.max(0, lostT - dt);
  }
  // 心情好的時候手會伸過來，幾秒內靠過去牽
  if (M.reach > 0) {
    M.reach -= dt;
    if (H.state !== 'walk' || H.look || asking) M.reach = 0;
    else if (M.reach <= 0) { M.handCD = 12; M.happy = 0; S.mood = Math.max(1, S.mood - 3); say(pick(['算了', '手伸半天你沒看到', '……沒事'])); }
  } else if (H.state === 'walk' && !M.hand && !H.look && !asking && !P.sitting && M.happy > S.t && M.handCD <= 0 && S.mood > 45 && S.bags <= 5 && fx.call < S.t && !ex && distToHer() < 7) {
    if ((M.reachT = (M.reachT || 0) + dt) > 1.5) { M.reachT = 0; M.reach = 4.5; if (H.lookT < 6) H.lookT = 6; }
  } else M.reachT = 0;
  bumpCD -= dt;
  if (!M.hand && !(M.reach > 0) && distToHer() < 0.95 && P.speed > 1 && bumpCD <= 0) {
    bumpCD = 3; changeMood(-3, '撞到她'); say(pick(['你踩到我了啦', '走路看路好不好', '幹嘛貼這麼近']));
    const away = V(P.pos.x - H.pos.x, 0, P.pos.z - H.pos.z).normalize();
    P.vx = away.x * 5; P.vz = away.z * 5;
  }

  // 停下來就把腳收好（坐著試鞋時不動）
  if (H.state === 'event' && !H.fit && her.root.position.y > -0.2) { her.root.position.y = 0; her.legs.forEach(l => { l.rotation.x *= Math.max(0, 1 - dt * 12); }); }
  her.g.position.copy(H.pos); her.g.rotation.y = H.yaw;
  const handZ = M.reach > 0 ? -0.95 + Math.sin(S.t * 7) * 0.12 : M.hand ? -0.22 : 0;
  her.arms[0].rotation.z += (handZ - her.arms[0].rotation.z) * Math.min(1, dt * 7);
  if (H.state !== 'event' || moveSpeed > 0) {
    animWalk(her, moveSpeed, dt);
    if (!lipsticks[0].visible) { her.arms[0].rotation.x = -her.legs[0].rotation.x; her.arms[1].rotation.x = -her.legs[1].rotation.x; her.arms[1].rotation.z = 0; if (fx.call > S.t) { her.arms[1].rotation.x = -2.6; her.arms[1].rotation.z = -0.25; } }
    if (M.reach > 0 || M.hand) her.arms[0].rotation.x = M.hand ? 0 : 0.25;
  }
}

function decideAtDoor(i) {
  const cl = [-1, 1].map(s => shopAt(s, i)).find(x => ['claw', 'food'].includes(x.kind) && !x.visited);
  if (cl) { cl.visited = true; runShop(cl); return; }
  const ds = [-1, 1].map(s => shopAt(s, i)).find(x => x.kind === 'drink' && !x.visited);
  if (ds) { drinkEvent(ds); return; }
  if ([-1, 1].some(s => shopAt(s, i).kind === 'tech' && !shopAt(s, i).visited)) { // 她在對面看櫥窗，讓你有機會溜進 3C 店
    const ts = shopAt(-1, i).kind === 'tech' ? -1 : 1;
    H.state = 'window'; H.timer = 5; H.windowYaw = ts > 0 ? -Math.PI / 2 : Math.PI / 2; say('欸這個好可愛'); return;
  }
  const cands = [-1, 1].map(s => shopAt(s, i)).filter(s => ENTERABLE.has(s.kind));
  H.sinceEnter++;
  const chance = H.sinceEnter >= 2 ? 0.85 : 0.4;
  if (cands.length && Math.random() < chance) { H.sinceEnter = 0; runShop(pick(cands)); return; }
  if (Math.random() < 0.55) {
    H.state = 'window'; H.timer = 9; H.photo = true; H.windowYaw = faceToward(P.pos);
    say('幫我拍一張', 3); setTask('幫她拍照，離她 2～5 步'); return;
  }
  if (Math.random() < 0.6) {
    const s = pick([-1, 1]);
    H.state = 'window'; H.timer = rand(2, 3.5); H.windowYaw = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    say(pick(['這個好可愛', '欸你看', '好想要喔']));
  }
}

async function waitPlayerNear(r, place, label) {
  let t = 0;
  setTask(label || `跟進「${place}」`);
  while (distToHer() > r) {
    t += 0.25;
    if (t === 2 || (t > 2 && t % 3 === 0)) say(pick(['你人咧？', '欸你在哪', '快點過來啦']));
    if (t > 3) S.mood = clamp(S.mood - 0.6, 0, 100);
    await wait(0.25);
  }
}

async function runShop(shop) {
  const s = shop.side, zc = shop.zc;
  const ix = d => s * (CORR_HALF + d);
  say(pick(['欸等我一下', '進去看一下', '我看一下就好']));
  setTask(`跟進「${shop.name}」`);
  H.state = 'event';
  const entry = [V(s * 2.5, 0, zc), V(ix(-0.8), 0, zc), V(ix(1.3), 0, zc)];
  if (shop.kind === 'beauty') { await herWalkTo([...entry, shop.spot]); await beautyEvent(shop); }
  else if (shop.kind === 'clothes') { await herWalkTo([...entry, shop.spot]); await clothesEvent(shop); }
  else if (shop.kind === 'shoes') { const seat = shop.herSeat.pos; await herWalkTo([...entry, V(ix(6.8), 0, seat.z)]); await shoesEvent(shop); }
  else if (shop.kind === 'claw') { await herWalkTo([...entry, V(ix(5.0), 0, zc + s * 1.55), V(ix(5.7), 0, zc + s * 1.5)]); await clawEvent(shop); }
  else if (shop.kind === 'food') { await herWalkTo([...entry, V(ix(3.4), 0, zc)]); await foodEvent(shop); }
  if (S.over) return;
  if (['beauty', 'clothes', 'shoes'].includes(shop.kind)) { await wait(1.6); if (S.over) return; say(pick(['等一下，這兩個也要', '結帳的時候又看到兩個', '這兩個打折不買可惜'])); addBags(2, '又多兩袋'); }
  H.yawOverride = null;
  setTask('跟著她');
  await herWalkTo([V(ix(1.3), 0, zc), V(ix(-0.8), 0, zc), V(0, 0, zc + H.dir * 1.2)]);
  H.lastDoor = shop.i; H.state = 'walk';
}

// ---------- 美妝：口紅 ----------
const LIP_PAIRS = [
  ['#9c1a34', '#cc3a56', '香奶奶・微醺', '香奶奶・小醺'],
  ['#b8685a', '#c4506e', '雅詩蘭呆・奶茶玫瑰', '蘭叩・玫瑰奶茶'],
  ['#cf1b22', '#8f1c2c', '迪奧特曼・變身紅', '迪奧特曼・怪獸紅'],
  ['#ea7a62', '#e8688c', '媚比您・蜜桃', '媚比他・水蜜桃'],
];
async function beautyEvent(shop) {
  H.yawOverride = faceToward(shop.counter);
  say('我看一下口紅');
  await wait(2.5);
  await waitPlayerNear(7, shop.name);
  await findLipTask(shop);
  if (S.over) return;
  // 換題目：先講一聲、等你走到旁邊，再把兩支舉起來
  say('等一下，還有兩支我在猶豫', 2.8); setTask('走到她旁邊');
  await wait(2.6); if (S.over) return;
  await waitPlayerNear(4.5, shop.name, '走到她旁邊'); if (S.over) return;
  H.yawOverride = faceToward(P.pos);
  const pair = pick(LIP_PAIRS);
  lipsticks[0].material = mat(pair[0]); lipsticks[1].material = mat(pair[1]);
  lipsticks.forEach(l => l.visible = true);
  her.arms.forEach(a => a.rotation.x = -2.05);
  camFocus = true; setTask('幫她選一支');
  say('這兩支你覺得哪支好看？', 3);
  await wait(1.8); if (S.over) return;
  const pref = Math.random() < 0.5 ? 0 : 1;
  // 依螢幕位置決定按鈕左右
  const sx = lipsticks.map(l => l.getWorldPosition(V()).project(camera).x);
  const order = sx[0] < sx[1] ? [0, 1] : [1, 0];
  // 她會偷瞄自己想要的那支（arms[0] 在她的右邊 x=-0.4）
  let turn = 0; const glanceAt = k => { turn = k < 0 ? 0 : (k === 0 ? -1 : 1) * 0.75; };
  const late = S.t > GAME_SECONDS * 0.55; let picking = true;
  (async () => { while (picking && !S.over) { her.head.rotation.y += (turn - her.head.rotation.y) * Math.min(1, lastDt * 9); await nextFrame(); } })();
  await wait(0.9); glanceAt(pref); await wait(1.1); glanceAt(-1); await wait(0.4);
  if (late) { glanceAt(1 - pref); await wait(0.35); glanceAt(-1); await wait(0.3); } // 後半場會假裝看另一支
  if (S.over) return;
  (async () => { await wait(1.4); while (asking && picking) { glanceAt(pref); await wait(0.7); glanceAt(-1); await wait(1.5); } })();
  const idx = await ask('哪支比較好看？', order.map(k => ({ label: pair[2 + k], color: pair[k] })), 6);
  picking = false;
  her.head.rotation.y = 0; camFocus = false;
  if (S.over) return;
  const chosen = idx < 0 ? -1 : order[idx];
  if (chosen === pref) { changeMood(8, '答對了'); say('我也覺得！'); S.stats.right++; S.lastLine = `${pair[2 + chosen]}比較好看`; await wait(1.2); addBags(1, '她買了，袋子給你'); }
  else {
    S.stats.lipWrong++; S.stats.wrong++;
    if (idx < 0) { changeMood(-12, '沒回答'); say('你根本沒在看。'); S.lastLine = '……'; }
    else { changeMood(-15, '選錯了'); say('喔……那兩支都買好了。'); S.lastLine = `${pair[2 + chosen]}比較好看`; }
    await wait(1.4); addBags(idx < 0 ? 1 : 2, idx < 0 ? '她買了，袋子給你' : '兩支都買了，兩袋給你');
  }
  lipsticks.forEach(l => l.visible = false);
  her.arms.forEach(a => a.rotation.x = 0);
  await wait(0.6);
}

let lastShade = '';
async function findLipTask(shop) {
  const items = shop.lipItems;
  const [name, , hint] = pick(fillLips(items).filter(x => x[0] !== lastShade));
  lastShade = name;
  H.yawOverride = faceToward(P.pos);
  say(`幫我拿一支口紅，色號叫「${name}」`, 4.5);
  setTask(`去旁邊試色區，拿口紅「${name}」`);
  const p = new Promise(r => { findTask = { items, resolve: r }; });
  const token = findTask;
  (async () => { await wait(10); if (findTask === token) say(`${hint}啊`, 3.5); })();
  (async () => { await wait(24); if (findTask === token) { findTask = null; token.resolve(null); } })();
  const res = await p;
  items.forEach(it => { it.mesh.position.y = 1.2; it.card.position.y = 1.2; it.card.scale.setScalar(1); });
  if (S.over) return;
  if (!res) { changeMood(-12, '太慢了'); say('算了我自己拿'); S.stats.wrong++; S.lastLine = '不是都一樣嗎'; }
  else if (res.shade[0] === name) { changeMood(8, '拿對了'); say('你居然知道', 2.5); S.stats.right++; S.lastLine = `這支是${name}`; }
  else { changeMood(-10, '拿錯了'); say(`這是「${res.shade[0]}」，哪裡像${name}？`, 3); S.stats.wrong++; S.stats.lipWrong++; S.lastLine = `這不就是${name}嗎`; await wait(1); }
  await wait(1.8);
}

// ---------- 服飾：接衣服 ----------
const ringGeo = new THREE.RingGeometry(0.55, 0.85, 20);
async function clothesEvent(shop) {
  H.yawOverride = shop.side > 0 ? Math.PI / 2 : -Math.PI / 2;
  say('我挑一下');
  await wait(2.2);
  await waitPlayerNear(9, shop.name);
  H.yawOverride = faceToward(P.pos);
  setTask('接住她丟過來的衣服');
  let caught = 0;
  const n = S.t > GAME_SECONDS * 0.5 ? 4 : 3;
  for (let k = 0; k < n && !S.over; k++) {
    H.yawOverride = faceToward(P.pos);
    say(['衣服幫我拿一下', '這件也幫我拿一下', '還有這件', '這件也要'][k], 2);
    her.arms[1].rotation.x = -2.2;
    await wait(1);
    if (S.over) return;
    const a = rand(0, Math.PI * 2), r = rand(1.4, 2.8);
    const target = V(P.pos.x + Math.cos(a) * r, 0, P.pos.z + Math.sin(a) * r);
    const xs = [shop.fx + shop.side * 1, shop.fx + shop.side * 9.2].sort((p, q) => p - q);
    target.x = clamp(target.x, xs[0], xs[1]); target.z = clamp(target.z, shop.z1 + 1.2, shop.z2 - 1.2);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ff3355', side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.copy(target).setY(0.05); scene.add(ring);
    const cloth = mesh(shirtGeo, mat(pick(CLOTH), 0.9), H.pos.x, 1.6, H.pos.z);
    const from = cloth.position.clone(), dur = 1.35;
    let t = 0;
    while (t < dur) {
      await nextFrame(); t += lastDt;
      const u = Math.min(1, t / dur);
      cloth.position.lerpVectors(from, target, u); cloth.position.y = from.y * (1 - u) + 1.0 * u + Math.sin(u * Math.PI) * 2.2;
      cloth.rotation.y += lastDt * 6; cloth.rotation.x = -u * Math.PI / 2;
      ring.scale.setScalar(1 + (1 - u) * 0.6);
    }
    her.arms[1].rotation.x = 0;
    scene.remove(ring);
    if (Math.hypot(P.pos.x - target.x, P.pos.z - target.z) < 1.15 && !P.sitting) {
      scene.remove(cloth); caught++; S.stats.catches++; addBags(1); toast('接住了', 'good'); say(pick(['謝啦', '拿好喔']), 1.2);
    } else {
      for (let v = 0; cloth.position.y > 0.06;) { await nextFrame(); v += 9 * lastDt; cloth.position.y = Math.max(0.05, cloth.position.y - v * lastDt); }
      changeMood(-7, '衣服掉了'); say('掉地上了啦！'); await wait(0.9);
      setTimeout(() => scene.remove(cloth), 6000);
    }
    await wait(0.7);
  }
  await wait(0.8);
  if (S.over) return;
  await fittingRoom(shop, caught);
}

const OUTFITS = [['#9b7fd1', '#2f2f3a'], ['#ffffff', '#7ec8e3'], ['#f4c430', '#3a5a8a'], ['#6dbb7a', '#fff1c9'], ['#e85d3f', '#222222'], ['#7ec8e3', '#ffffff'], ['#222222', '#e85d3f']];
const HER_LOOK = ['#ff8fab', '#fff1c9'];
function dressHer([top, bottom]) {
  her.body.material = mat(top); her.sleeves.forEach(m => m.material = mat(top)); her.skirt.material = mat(bottom);
}
async function shakeCurtain(c, sec) {
  let t = 0;
  while (t < sec) { await nextFrame(); t += lastDt; c.rotation.z = Math.sin(t * 30) * 0.06; c.position.y = 1.15 + Math.sin(t * 23) * 0.03; }
  c.rotation.z = 0; c.position.y = 1.15;
}
async function fittingRoom(shop, caught) {
  const b = shop.booth;
  say('我去試穿，包包先給你', 2.5);
  addBags(1, '她的包包也給你拿');
  await wait(1.2);
  await herWalkTo([b.out, b.in]);
  her.g.visible = false;
  setTask('在試衣間外面等');
  toast('累了可以坐男友休息區');
  const outfits = [...OUTFITS].sort(() => Math.random() - 0.5).slice(0, 3);
  const liked = Math.floor(Math.random() * 3);
  const near = () => Math.hypot(P.pos.x - b.out.x, P.pos.z - b.out.z) < 6.5;
  for (let r = 0; r < 3 && !S.over; r++) {
    await wait(rand(4, 6.5));
    $('warn').textContent = '簾子動了'; $('warn').classList.add('on');
    await shakeCurtain(b.curtain, 1.3);
    $('warn').classList.remove('on');
    if (S.over) return;
    dressHer(outfits[r]);
    H.pos.copy(b.out); her.g.visible = true;
    H.yawOverride = null; H.yaw = faceToward(P.pos);
    setTask('看她穿這套的反應');
    if (!near()) { changeMood(-10, '人不在'); say('你跑去哪了？', 2.5); S.stats.wrong++; }
    else if (P.sitting) { changeMood(-6, '在滑手機'); say('你有在看嗎？', 2.5); S.stats.caught++; }
    if (near() && !P.sitting) { camFocus = 'fit'; await wait(0.5); }
    // 她的反應：喜歡就轉一圈，不喜歡就低頭
    if (r === liked) {
      say(pick(['欸這件不錯', '喔喔喔', '好像可以']), 2);
      let t = 0; const y0 = H.yaw;
      while (t < 1.1) { await nextFrame(); t += lastDt; H.yaw = y0 + (t / 1.1) * Math.PI * 2; }
      H.yaw = y0;
    } else {
      say(pick(['嗯……', '好像怪怪的', '這個肩膀……']), 2);
      her.head.rotation.x = 0.55; her.arms[0].rotation.x = -0.6;
      await wait(1.2);
      her.head.rotation.x = 0; her.arms[0].rotation.x = 0;
    }
    if (S.over) return;
    H.yawOverride = faceToward(P.pos);
    const opts = [
      { label: '好看欸', ok: r === liked },
      { label: '好像有點怪', ok: r !== liked },
      { label: '都好看', ok: false, lazy: true },
    ].sort(() => Math.random() - 0.5);
    const idx = await ask('「這套呢？」', opts, 4, { jitter: S.stamina < 35 });
    camFocus = false;
    if (S.over) return;
    if (idx < 0) { changeMood(-10, '沒回答'); say('你幹嘛不講話'); S.stats.wrong++; S.lastLine = '……'; }
    else {
      const o = opts[idx]; S.lastLine = o.label;
      if (!near()) { changeMood(-8, '離太遠'); say('你那麼遠看得到喔'); S.stats.wrong++; }
      else if (o.ok) { changeMood(4); say(r === liked ? '對吧！' : '對吧，我也覺得'); S.stats.right++; }
      else if (o.lazy) { changeMood(-9, '敷衍'); say('你很敷衍欸'); S.stats.wrong++; }
      else { changeMood(-10, '說錯話'); say(r === liked ? '……你不喜歡喔' : '你真的覺得好看？'); S.stats.wrong++; }
    }
    await wait(1.4);
    if (r < 2) { await herWalkTo([b.in]); her.g.visible = false; H.state = 'event'; }
  }
  if (S.over) return;
  // 最後換回原本的衣服出來問
  await herWalkTo([b.in]); her.g.visible = false; await wait(2.5);
  dressHer(HER_LOOK); H.pos.copy(b.out); her.g.visible = true; H.yawOverride = faceToward(P.pos);
  say('所以哪套最好？', 4);
  const order = [0, 1, 2];
  const idx = await ask('「所以哪套最好？」', order.map(k => ({ label: `第 ${k + 1} 套`, color: outfits[k][0] })), 5);
  if (S.over) return;
  if (idx === liked) { changeMood(10, '你有記得'); say('你有在看耶！'); S.stats.right++; S.lastLine = `第 ${liked + 1} 套`; }
  else { changeMood(-15, '選錯'); say(idx < 0 ? '你根本沒在看' : '那套我穿起來很怪欸'); S.stats.wrong++; S.lastLine = idx < 0 ? '……' : `第 ${idx + 1} 套`; }
  await wait(1.8);
  if (Math.random() < 0.3) { say('……算了都不要好了', 2.5); await wait(2); }
  else { say(`買第 ${liked + 1} 套`, 2); await wait(1.2); addBags(1, '又一袋給你'); }
}

// ---------- 鞋店：她穿新鞋走給你看，看走路的樣子猜合不合腳 ----------
const SHOE_LIST = [['紅色', '#c8313f'], ['白色', '#f4f0e8'], ['黑色', '#232126'], ['藍色', '#3f6fae'], ['綠色', '#3f8a63'], ['黃色', '#e0a92e']];
const FITS = [{ k: 'small', label: '太小', yes: '對，腳趾好擠' }, { k: 'ok', label: '剛好', yes: '對吧，好好走' }, { k: 'big', label: '太大', yes: '對，後面一直掉' }];
// 鞋子以鞋尖為軸，太大的時候腳跟才掉得下來
const herShoes = her.legs.map(l => {
  const [, sole, top] = l.children, g = new THREE.Group(); g.position.set(0, -0.835, 0.17); l.add(g);
  for (const m of [sole, top]) { m.position.sub(g.position); g.add(m); }
  const foot = mesh(capG, her.face.skin, 0, -0.785, 0.035, l); foot.scale.set(0.042, 0.038, 0.105); foot.visible = false;
  return { g, top, foot, was: top.material };
});
function wearShoes(color, kind) {
  const z = kind === 'big' ? 1.35 : kind === 'small' ? 0.8 : 1;
  herShoes.forEach(s => { s.top.material = color ? mat(color, 0.5) : s.was; s.g.scale.set(kind === 'big' ? 1.18 : 1, 1, color ? z : 1); s.g.rotation.x = 0; s.foot.visible = !!color; });
}
function gait(kind, ph) { // 太大：拖著走、腳跟一直掉；太小：一拐一拐；剛好：正常走
  const a = Math.sin(ph), [l, r] = her.legs, amp = kind === 'big' ? 0.3 : 0.5;
  l.rotation.x = a * amp; r.rotation.x = -a * (kind === 'small' ? 0.16 : amp);
  const limp = kind === 'small' ? Math.max(0, Math.cos(ph)) : 0;
  her.root.rotation.z = limp * 0.26; her.root.rotation.x = kind === 'small' ? 0.1 : 0;
  her.root.position.y = kind === 'ok' ? Math.abs(a) * 0.05 : limp * 0.025;
  her.arms[0].rotation.x = -l.rotation.x; her.arms[1].rotation.x = -r.rotation.x; her.arms[1].rotation.z = limp * 0.7;
  herShoes.forEach((s, i) => { const up = kind === 'big' ? Math.max(0, Math.cos(ph) * (i ? 1 : -1)) : 0; s.g.rotation.x = -0.8 * up; her.legs[i].position.y = 0.85 + up * 0.21; }); // 腳抬起來，鞋跟掛在後面
}
function restPose() { her.root.rotation.set(0, 0, 0); her.root.position.y = 0; [...her.legs, ...her.arms].forEach(m => { m.rotation.x = 0; }); her.arms[1].rotation.z = 0; herShoes.forEach((s, i) => { s.g.rotation.x = 0; her.legs[i].position.y = 0.85; }); }
async function shoeWalk(kind, points, each) {
  const v = { ok: 1.7, big: 1.25, small: 1.2 }[kind]; let ph = 0, rest = 0, next = Math.PI * 4;
  for (const p of points) while (!S.over) {
    await nextFrame(); each && each();
    if (rest > 0) { rest -= lastDt; her.root.rotation.z *= 0.9; continue; }
    const dx = p.x - H.pos.x, dz = p.z - H.pos.z, d = Math.hypot(dx, dz); if (d < 0.05) break;
    H.yaw = wrap(H.yaw + clamp(wrap(Math.atan2(dx, dz) - H.yaw), -9 * lastDt, 9 * lastDt));
    const st = Math.min(d, v * lastDt); H.pos.x += dx / d * st; H.pos.z += dz / d * st;
    ph += lastDt * (kind === 'big' ? 5.5 : 6.5); gait(kind, ph);
    if (kind === 'small' && ph > next) { next += Math.PI * 4; rest = 0.45; } // 走兩步停一下
  }
}
async function shoesEvent(shop) {
  const s = shop.side, seat = shop.herSeat, x = s * (CORR_HALF + 6.7), from = V(x, 0, shop.zc + 6.6), to = V(x, 0, shop.zc + 3.4);
  const near = () => distToHer() < 7 && !P.sitting && !M.phone, watch = () => { camFocus = near() ? 'shoes' : false; };
  const sit = () => { H.pos.copy(seat.pos); H.yawOverride = seat.yaw; restPose(); her.root.position.y = -0.3; her.legs.forEach(l => { l.rotation.x = -1.4; }); };
  let kinds; do kinds = [0, 1, 2].map(() => pick(FITS).k); while (new Set(kinds).size < 2);
  const pairs = mix([...SHOE_LIST]).slice(0, 3), ids = mix([...shoeAsk]);
  await herWalkTo([seat.pos.clone()]); H.fit = true; sit(); say('我試幾雙，你幫我看', 2.5);
  let buy = -1;
  for (let k = 0; k < 3 && !S.over; k++) {
    const kind = kinds[k], [name, color] = pairs[k];
    setTask('她在換鞋（可以偷坐）'); await wait(rand(2.8, 4)); if (S.over) return;
    wearShoes(color, kind); say(`${name}這雙，${ids[k]}`, 3);
    await waitPlayerNear(6.5, shop.name, '走近一點，看她走路'); if (S.over) return;
    setTask('看她走路，鞋子合不合腳'); her.root.position.y = 0; H.yawOverride = null;
    await shoeWalk(kind, [from, to], watch); if (S.over) return;
    if (kind === 'ok') { const y0 = H.yaw; for (let t = 0; t < 0.8 && !S.over;) { await nextFrame(); t += lastDt; H.yaw = y0 + Math.min(1, t / 0.8) * Math.PI * 2; } }
    restPose(); H.yawOverride = faceToward(P.pos); watch();
    const idx = await ask('「這雙合腳嗎？」', FITS.map(f => ({ label: f.label })), 4);
    const seen = near(); camFocus = false; if (S.over) return;
    if (idx < 0) { changeMood(-10, '沒回答'); say('你根本沒在看'); S.stats.wrong++; S.lastLine = '……'; }
    else {
      S.lastLine = `${FITS[idx].label}吧`;
      if (!seen) { changeMood(-12, '離太遠'); say('你那麼遠看得到喔？'); S.stats.wrong++; }
      else if (FITS[idx].k === kind) { changeMood(6, '看對了'); say(FITS[idx].yes); S.stats.right++; }
      else { changeMood(-11, '看錯鞋子'); say('你根本沒在看我走路'); S.stats.wrong++; }
    }
    if (kind === 'ok') buy = k;
    await wait(1.4); if (S.over) return;
    H.yawOverride = null; await shoeWalk(kind, [seat.pos]); if (S.over) return; sit();
  }
  if (S.over) return;
  await wait(1.2); wearShoes(null); restPose(); H.fit = false;
  if (buy < 0) { say('都不合腳，算了', 2); await wait(1.5); }
  else { say(`買${pairs[buy][0]}那雙`, 2); await wait(1.2); addBags(1, '鞋盒給你'); }
}
const shoeAsk = ['你看我走一下', '你幫我看合不合腳', '你看後面'];

// ---------- 夾娃娃店：夾到她要的那隻，或是認輸 ----------
const C = { on: false, game: null, phase: '', t: 0, x: 0, z: 0, vx: 0, vz: 0, sx: 0, sz: 0, wx: 0, wz: 0, h: 0, open: 1, got: null, target: null, tries: 0, slip: 9, idle: 0, sim: 0, result: null };
const CLAW_H = 1.0, CLAW_MAX = 5; // 爪子平常的高度；夾滿幾次老闆直接給
const CLAW_LINES = ['差一點欸', '你剛剛要再過去一點啦', '隔壁那個人一次就夾到了', '你以前不是說你很會', '我朋友她男友都夾得到', '老闆在看你'];
function clawDrop() { if (!C.on || C.phase !== 'move') return; C.phase = 'down'; C.t = 0; C.tries++; C.idle = 0; S.stamina = Math.max(0, S.stamina - 6); setTask(`夾${C.target.name}（第 ${C.tries} 次）`); }
function clawPick() { // 爪子正下方那隻；疊在上面的先被夾到
  const x = C.x + C.sx, z = C.z + C.sz; let best = null, bs = 9;
  for (const t of C.game.toys) { if (t.gone || t.chute) continue; const d = Math.hypot(t.p.x - x, t.p.z - z), s = d - (t.p.y - CLAW.r) * 0.5; if (d < 0.19 && s < bs) { bs = s; best = t; best.d = d; } }
  return best;
}
function updateClaw(dt) {
  if (!C.on) return;
  const g = C.game, { hx, hz, r } = CLAW; C.t += dt;
  let ix = 0, iz = 0;
  if (C.phase === 'move') {
    ix = clamp((keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joy.x, -1, 1);
    iz = clamp((keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0) + joy.y, -1, 1);
    C.idle += dt;
    if (C.idle > 14) S.mood = clamp(S.mood - 1.2 * EASE * dt, 0, 100);
    if (C.idle > 14 && C.idle - dt <= 14) say('你要瞄多久？');
  }
  // 天車有慣性，爪子像鐘擺會晃，等它停再下比較準
  const ox = C.vx, oz = C.vz, k = 1 - Math.exp(-9 * dt);
  if (C.phase === 'carry') { const f = 1 - Math.exp(-4.5 * dt); C.x += (-0.6 - C.x) * f; C.z += (0.35 - C.z) * f; C.vx = C.vz = 0; }
  else {
    C.vx += (ix * 0.75 - C.vx) * k; C.vz += (iz * 0.75 - C.vz) * k;
    C.x = clamp(C.x + C.vx * dt, -hx + r, hx - r); C.z = clamp(C.z + C.vz * dt, -hz + r, hz - r);
  }
  const damp = C.phase === 'down' ? 5 : 1.5;
  for (const [s, w, a] of [['sx', 'wx', C.vx - ox], ['sz', 'wz', C.vz - oz]]) { C[w] += (-48 * C[s] - damp * C[w]) * dt - a * 0.75; C[s] = clamp(C[s] + C[w] * dt, -0.16, 0.16); }
  const under = clawPick(), floor = (under ? under.p.y : r) - 0.02;
  if (C.phase === 'down') {
    C.h = Math.max(floor, C.h - 1.15 * dt);
    if (C.h <= floor) {
      C.phase = 'close'; C.t = 0; C.got = under;
      const q = under ? 1 - under.d / 0.19 : 0; // 夾得越正越穩
      C.slip = !under ? 9 : Math.random() < (q > 0.62 ? 0.88 : q * 1.1) ? 9 : rand(0.5, 1.75);
    }
  } else if (C.phase === 'close') { C.open = Math.max(C.got ? 0.32 : 0, C.open - 3.4 * dt); if (C.t > 0.4) { C.phase = 'up'; C.t = 0; if (C.got) C.got.held = true; C.sim = 2; } }
  else if (C.phase === 'up') { C.h = Math.min(CLAW_H, C.h + 1.05 * dt); if (C.h >= CLAW_H) { C.phase = 'carry'; } }
  else if (C.phase === 'carry') { if (Math.hypot(C.x + 0.6, C.z - 0.35) < 0.03 && C.t > 1.2) { C.phase = 'open'; C.t = 0; if (C.got) C.last = C.got; clawRelease(); } }
  else if (C.phase === 'open') { C.open = Math.min(1, C.open + 4 * dt); if (C.t > 0.9) { C.phase = 'done'; C.result = g.toys.find(t => t.chute && !t.gone) || 'miss'; } }
  if ((C.phase === 'up' || C.phase === 'carry') && C.got && C.t > C.slip) { clawRelease(); C.open = 0.55; toast('鬆掉了', 'bad'); }
  if (C.got && C.got.held) { C.got.p.set(C.x + C.sx, C.h - 0.0, C.z + C.sz); C.got.m.position.copy(C.got.p); }
  if (C.sim > 0) { C.sim -= dt; stepToys(g, Math.min(dt, 1 / 40)); }
  // 畫面
  const bx = C.x + C.sx, bz = C.z + C.sz, topY = CLAW.top - 0.1, y = C.h;
  g.rail.position.z = C.z; g.car.position.set(C.x, CLAW.top - 0.07, C.z);
  g.claw.position.set(bx, y, bz); g.claw.rotation.set(C.sz * -1.2, 0, C.sx * 1.2);
  const a = V(C.x, topY, C.z), b = V(bx, y + 0.21, bz), len = a.distanceTo(b); g.cable.position.copy(a).add(b).multiplyScalar(0.5); g.cable.scale.y = len; g.cable.quaternion.setFromUnitVectors(V(0, 1, 0), a.sub(b).normalize());
  g.fingers.forEach(f => { f.rotation.x = -0.5 * C.open + 0.12; });
  g.ring.visible = C.phase === 'move' || C.phase === 'down'; g.ring.position.set(bx, under ? under.p.y + 0.1 : 0.02, bz);
  g.ring.material.color.set(under === C.target ? '#35e07a' : '#ff2d55');
  const tm = C.target; g.mark.visible = !tm.gone && !tm.held && !tm.chute; g.mark.position.set(tm.p.x, tm.p.y + 0.28 + Math.sin(S.t * 6) * 0.02, tm.p.z); g.mark.rotation.y = S.t * 2;
}
function clawRelease() { if (C.got) { C.got.held = false; C.got.vy = 0; C.got = null; } C.sim = 2; }
function clawQuit() { if (C.on && C.phase === 'move') { C.phase = 'quit'; C.result = 'quit'; } }
async function clawEvent(shop) {
  const s = shop.side, w = (lx, lz) => V(shop.clawAt.x - s * lz, 0, shop.clawAt.z + s * lx), face = () => Math.atan2(shop.clawAt.x - H.pos.x, shop.clawAt.z - H.pos.z);
  H.yawOverride = face(); say('欸我要夾娃娃', 2.4);
  await wait(0.8); await waitPlayerNear(5.5, shop.name); if (S.over) return;
  const g = shop.claw, reach = g.toys.filter(t => Math.abs(t.p.x) < 0.68 && Math.abs(t.p.z) < 0.47).sort((a, b) => a.p.z - b.p.z);
  P.sitting = null; P.pos.copy(w(-0.35, 1.25)); P.vx = P.vz = 0; P.yaw = s > 0 ? Math.PI / 2 : -Math.PI / 2;
  Object.assign(C, { on: true, game: g, phase: 'move', x: 0, z: 0.1, vx: 0, vz: 0, sx: 0, sz: 0, wx: 0, wz: 0, h: CLAW_H, open: 1, got: null, tries: 0, idle: 0, sim: 0, result: null });
  C.target = pick(reach.slice(0, 6)); // 她要的一定在最裡面那排
  camFocus = 'claw'; say(`我要那隻${C.target.name}`, 3.5); setTask(`夾${C.target.name}，每次體力 -6`);
  toast(matchMedia('(pointer: coarse)').matches ? '左邊拖曳移動爪子，等它不晃再下爪' : 'WASD 移動爪子，等它不晃再按 F');
  let line = Math.floor(rand(0, CLAW_LINES.length)), won = false;
  while (!S.over) {
    await nextFrame(); if (!C.result) continue;
    const res = C.result; C.result = null;
    if (res === 'quit') break;
    if (res !== 'miss') {
      res.gone = true; res.m.visible = false;
      if (res === C.target) { won = true; break; }
      addBags(1); changeMood(-4, `夾到${res.name}`); say('我又沒有要這隻……先拿著', 2.6);
    } else { say(CLAW_LINES[line++ % CLAW_LINES.length], 2.2); F.react = 0.25; }
    if (C.tries >= CLAW_MAX) break;
    C.phase = 'move'; C.t = 0; C.idle = 0;
  }
  if (S.over) return;
  g.ring.visible = g.mark.visible = false; C.phase = 'end';
  if (won) { if (C.tries === 1) S.stats.oneShot = true; S.stats.right++; S.lastLine = '這台我很熟'; changeMood(C.tries <= 2 ? 22 : 16, `夾到${C.target.name}`); say(C.tries <= 2 ? '欸你也太會！' : '終於！', 2.6); addBags(1); }
  else if (C.tries >= CLAW_MAX) { C.target.gone = true; C.target.m.visible = false; S.stats.clawPity = true; toast('老闆看不下去，打開櫃子拿給你', 'good'); { const b = staff.find(x => x.sh === shop); b.b.userData.say('這隻給你啦', 3); b.cd = 15; } S.lastLine = '再一次就夾到了'; addBags(1); say('……謝謝老闆', 2.6); }
  else { S.stats.wrong++; S.lastLine = '那台有問題'; changeMood(-14, '放棄了'); say(C.tries ? '算了，我自己來都比較快' : '你連試都不試喔', 2.8); }
  await wait(1.6); C.on = false; camFocus = false; if (S.over) return;
  await wait(0.6);
}

// ---------- 3C 店：換你想逛，她在門口等 ----------
let tech = null, techHint = false;
function nearTable() {
  return tech.tables.find(t => Math.hypot(P.pos.x - clamp(P.pos.x, t.x - 0.7, t.x + 0.7), P.pos.z - clamp(P.pos.z, t.z - 1.7, t.z + 1.7)) < 1.6);
}
// 展示機上的疊方塊：疊準回體力，疊歪重來，走開就關掉
const G = { on: false, rows: [], x: 0, w: 0, dir: 1, dead: 0, best: 0, flash: 0 };
const GW = 260, GH = 300, BH = 22;
function resetDemo() { G.rows = [{ x: 70, w: 120 }]; G.w = 120; G.x = 0; G.dir = 1; G.dead = 0; }
function openDemo() { G.on = true; resetDemo(); P.vx = P.vz = 0; $('demo').classList.remove('hide'); $('demoSay').innerHTML = ''; }
function closeDemo() { if (!G.on) return; G.on = false; $('demo').classList.add('hide'); }
function dropBlock() {
  if (!G.on || G.dead > 0) return;
  const top = G.rows[G.rows.length - 1], l = Math.max(G.x, top.x), rr = Math.min(G.x + G.w, top.x + top.w);
  if (rr - l < 4) { G.dead = 0.9; return; }
  const perfect = Math.abs(G.x - top.x) < 6;
  G.rows.push(perfect ? { x: top.x, w: top.w } : { x: l, w: rr - l });
  G.w = G.rows[G.rows.length - 1].w; G.flash = perfect ? 0.35 : 0;
  S.stamina = Math.min(100, S.stamina + (perfect ? 7 : 4));
  const n = G.rows.length - 1; G.best = Math.max(G.best, n);
  G.dir = n % 2 ? -1 : 1; G.x = G.dir > 0 ? 0 : GW - G.w;
}
function updateDemo(dt) {
  if (!G.on) return;
  const walk = joy.id !== null && Math.hypot(joy.x, joy.y) > 0.3 || ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some(k => keys[k]);
  if (!tech || walk || P.collapsed) return closeDemo();
  const n = G.rows.length - 1;
  if (G.dead > 0) { G.dead -= dt; if (G.dead <= 0) resetDemo(); }
  else {
    G.x += G.dir * Math.min(330, 130 + n * 14) * dt;
    if (G.x < 0) { G.x = 0; G.dir = 1; } else if (G.x > GW - G.w) { G.x = GW - G.w; G.dir = -1; }
  }
  G.flash -= dt;
  const g = $('demoCv').getContext('2d'), base = GH - 20 + Math.max(0, G.rows.length - 9) * BH;
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.fillStyle = '#14213d'; g.fillRect(0, 0, GW, GH);
  G.rows.forEach((b, k) => { g.fillStyle = k === n && G.flash > 0 ? '#fff' : `hsl(${190 + k * 17},75%,60%)`; g.fillRect(b.x, base - (k + 1) * BH, b.w, BH - 2); });
  if (G.dead <= 0) { g.fillStyle = `hsl(${190 + (n + 1) * 17},85%,68%)`; g.fillRect(G.x, base - (n + 2) * BH, G.w, BH - 2); }
  g.fillStyle = '#fff'; g.textAlign = 'left'; g.font = '700 16px sans-serif'; g.fillText(`${n} 層`, 12, 26);
  g.textAlign = 'right'; g.fillText(`最高 ${G.best}`, GW - 12, 26);
  g.textAlign = 'center';
  if (G.flash > 0) { g.font = '800 20px sans-serif'; g.fillText('完美　體力 +7', GW / 2, 56); }
  if (G.dead > 0) { g.font = '800 26px sans-serif'; g.fillText('倒了，再一次', GW / 2, 90); }
}
$('demoCv').addEventListener('pointerdown', e => { e.stopPropagation(); dropBlock(); });
function updateTech() {
  for (const sh of shops) if (sh.doorGlow) {
    sh.doorGlow.visible = sh.doorSign.visible = !sh.visited;
    sh.doorGlow.material.opacity = 0.32 + Math.sin(S.t * 4) * 0.16;
    sh.doorSign.rotation.y = camYaw + Math.PI;
    if (!techHint && !sh.visited && Math.abs(P.pos.z - sh.zc) < 9) { techHint = true; toast(`「${sh.name}」可以溜進去試玩回體力`, 'good'); }
  }
  if (tech || asking || H.look || !['walk', 'window', 'wait'].includes(H.state)) return;
  const sh = shopContaining(P.pos);
  if (sh && sh.kind === 'tech' && !sh.visited && Math.abs(P.pos.x - sh.fx) > 0.7) techEvent(sh);
}
const TECH_LINES = [[5, '好了沒'], [8, '欸'], [11, '你慢慢看啊'], [14, '這個家裡不是有嗎'], [17, '沒關係我自己逛'], [20, '你乾脆住這裡']];
function yell(line, from = '門口傳來') { // 她不在畫面裡時也要聽得到
  say(line, 3);
  if (G.on) { // 玩到一半，她的話直接蓋在螢幕上
    const d = document.createElement('div'); d.textContent = line;
    d.style.top = rand(12, 62) + '%'; d.style.transform = `rotate(${rand(-7, 7)}deg)`;
    $('demoSay').appendChild(d); setTimeout(() => d.remove(), 3500); return;
  }
  const p = herHead().project(camera);
  if (p.z > 1 || Math.abs(p.x) > 0.95) toast(`${from}：「${line}」`, 'bad');
}
async function techEvent(shop) {
  const s = shop.side, inside = () => (P.pos.x - shop.fx) * s > -0.3 && P.pos.z > shop.z1 && P.pos.z < shop.z2;
  tech = shop; shop.visited = true;
  if (H.photo) { H.photo = false; changeMood(-8, '沒幫她拍照'); }
  setTask('走到展示桌試玩，逛夠就走出去');
  yell('欸你去哪');
  let there = false;
  const walk = herWalkTo([V(shop.fx - s * 1.4, 0, shop.zc + 2.5)]).then(() => { there = true; H.yawOverride = faceToward(P.pos); if (inside()) yell('你要看多久？'); });
  let t = 0, total = 0, line = 0, fights = B.n;
  while (inside() && !S.over) {
    await nextFrame();
    if (B.n !== fights) { fights = B.n; t = 0; line = 0; } // 吵完一架，重新開始累積
    if (fx.call > S.t) continue;                           // 她在講電話，沒空氣你
    t += lastDt; total += lastDt;
    addSin('tech', (1 + t * 0.2) * lastDt); S.mood = clamp(S.mood - (1 + t * 0.2) * EASE * lastDt, 0, 100); // 待越久漲越快
    if (there) H.yawOverride = faceToward(P.pos);
    if (line < TECH_LINES.length && t > TECH_LINES[line][0]) { yell(TECH_LINES[line++][1]); F.react = 0.3; }
  }
  if (S.over) return;
  tech = null; closeDemo(); S.lastLine = '我只是看看';
  await walk;
  if (S.over) return;
  H.yawOverride = faceToward(P.pos);
  say(total < 6 ? '這麼快？' : total < 14 ? '看夠了喔' : '下次你自己來', 2.5);
  await wait(1);
  if (S.over) return;
  H.yawOverride = null; setTask('跟著她');
  await herWalkTo([V(0, 0, shop.zc + H.dir * 1.5)]);
  H.lastDoor = shop.i; H.state = 'walk';
}

// ---------- 飲料店：背超長名稱，菜單 8 選 1 ----------
let order = null, orderN = 0;
const DRINK_SLOTS = [ // 每一格都是長得很像的詞
  ['厚乳', '厚奶', '厚切'], ['雲朵', '雲頂', '雲霧'], ['芋泥', '芋圓', '芋頭'], ['波波', '啵啵', '波霸'],
  ['黑糖', '黑磚', '黑爵'], ['珍珠', '真珠', '珍豬'], ['鮮奶茶', '鮮奶綠', '奶蓋茶'], ['半糖', '微糖', '三分糖'], ['少冰', '微冰', '去冰'],
];
const drinkName = c => { let a = '', b = ''; c.forEach((v, k) => { if (v >= 0) k < 7 ? a += DRINK_SLOTS[k][v] : b += DRINK_SLOTS[k][v]; }); return b ? `${a}　${b}` : a; };
function tweak(c, n) { // 隨機換掉 n 個詞
  const o = [...c], ks = c.map((v, k) => k).filter(k => c[k] >= 0).sort(() => Math.random() - 0.5).slice(0, n);
  for (const k of ks) o[k] = (o[k] + (Math.random() < 0.5 ? 1 : 2)) % 3;
  return o;
}
function drinkMenu(want) { // 正確的一杯＋7 杯只差一兩個詞的
  const list = [want], seen = new Set([drinkName(want)]);
  while (list.length < 8) { const c = tweak(want, list.length < 5 ? 1 : 2), n = drinkName(c); if (!seen.has(n)) { seen.add(n); list.push(c); } }
  return list.sort(() => Math.random() - 0.5);
}
async function orderAtCounter() {
  const o = order; if (!o || o.got || asking) return;
  const list = drinkMenu(o.want);
  const idx = await ask('店員：「請問要哪一杯？」', list.map(c => ({ label: drinkName(c) })), 14, { menu: true });
  if (S.over || order !== o) return;
  o.got = idx < 0 ? list.find(c => c !== o.want) : list[idx];
  if (idx < 0) toast('後面的人在催，店員隨便做了一杯', 'bad'); else toast('拿到了，拿去給她', 'good');
  setTask('把飲料拿給她');
  if (Math.random() > 0.5) return;
  await wait(1); // 改單
  if (S.over || order !== o || o.given) return;
  const next = tweak(o.want, 1), k = next.findIndex((v, i) => v !== o.want[i]);
  const a = await ask(`她傳訊息：「${DRINK_SLOTS[k][o.want[k]]}可以改成${DRINK_SLOTS[k][next[k]]}嗎」`, [{ label: '重排一次（體力 -15）' }, { label: '直接拿這杯（怒氣 +15）' }], 6);
  if (S.over || order !== o) return;
  if (a === 0) { S.stamina = Math.max(1, S.stamina - 15); o.want = o.got = next; toast('重買了一杯　體力 -15'); }
  else { o.refused = true; changeMood(-12, '沒幫她改'); S.lastLine = '已經做好了啦'; }
}
const DRINK_NAG = ['旁邊那個人的芋圓好像也不錯', '不要買成黑磚那個喔', '你記得嗎？', '上次你買成厚切', '是不是很多人排', '欸你在種茶喔'];
async function drinkEvent(shop) {
  shop.visited = true; H.state = 'event'; H.yawOverride = faceToward(P.pos);
  say('我想喝飲料', 2); setTask('過去聽她要喝什麼');
  await waitPlayerNear(5, shop.name); if (S.over) return;
  setTask('背起來，她只講一次');
  await wait(1.2); if (S.over) return;
  H.yawOverride = faceToward(P.pos);
  const use = [[0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7, 8]][Math.min(1, orderN++)];
  const want = DRINK_SLOTS.map((_, k) => use.includes(k) ? Math.floor(Math.random() * 3) : -1);
  say(`我要${drinkName(want)}`, 2.2 + use.length * 0.3);
  await wait(2.4 + use.length * 0.3); if (S.over) return;
  const o = order = { shop, want, got: null, given: false, refused: false };
  setTask(`去「${shop.name}」櫃檯點她要的`);
  let t = 0, next = 3, nag = 0;
  while (!o.given && t < 60 && !S.over) {
    await nextFrame(); t += lastDt; H.yawOverride = faceToward(P.pos);
    if (!o.got && !asking && t > next && nag < DRINK_NAG.length) { yell(DRINK_NAG[nag++], '她在外面喊'); next = t + 5; }
    if (t > 36) { addSin('drink', 1.2 * lastDt); S.mood = clamp(S.mood - 1.2 * EASE * lastDt, 0, 100); }
  }
  if (S.over) return;
  order = null; if (asking) asking.finish(-1);
  setTask('跟著她');
  if (!o.given) { changeMood(-15, '買太久'); say('算了我不渴了', 2.5); S.stats.wrong++; }
  else if (!o.refused || drinkName(o.got) !== drinkName(o.want)) {
    const bad = o.got.map((v, k) => k).filter(k => o.got[k] !== o.want[k]);
    if (!bad.length) { changeMood(12, '一字不差'); say('你居然背得起來', 2.8); S.stats.right++; S.lastLine = S.stats.drink = drinkName(o.want); }
    else {
      changeMood(bad.length > 1 ? -16 : -10, '買錯了'); S.stats.wrong++; S.lastLine = '喝起來不是一樣嗎';
      say(`我說${DRINK_SLOTS[bad[0]][o.want[bad[0]]]}，這是${DRINK_SLOTS[bad[0]][o.got[bad[0]]]}`, 3.2);
    }
  } else say('喔。', 2);
  await wait(2); if (S.over) return;
  H.yawOverride = null; H.lastDoor = shop.i; H.state = 'walk';
}

// ---------- 遇到前女友：用動作選，每種賠的東西不同 ----------
let ex = null, exMet = false;
const exP = makePerson({ female: true, shirt: '#f2b632', pants: '#2b2b30', skin: '#f4d4b8', hair: '#8a5228' });
exP.g.visible = false;
{ const t = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture('前女友', '#7a1f35', '#ffffff', 384, 128), depthTest: false, toneMapped: false })); t.scale.set(1.05, 0.35, 1); t.position.y = 2.3; exP.g.add(t); }
function hideBehind(pl) {
  P.hiding = pl; P.pos.set(pl.x + 0.95, 0, pl.z); collide(P.pos, 0.3);
  P.yaw = -Math.PI / 2; S.stamina = Math.max(1, S.stamina - 20); toast('蹲著提袋子很累　體力 -20', 'bad');
  if (ex && ex.dist < 3.2) ex.saw = true; // 太晚躲，被看到了
}
function exSay(text, dur = 2.6) { $('bubble2').textContent = text; $('bubble2').style.display = 'block'; ex.talk = dur; }
let exAt = rand(60, 170); // 每局遇到前女友的時間不一樣
function updateEx(dt) {
  if (!ex) {
    if (exMet || S.t < exAt || H.state !== 'walk' || H.look || asking || M.hand || P.sitting || fx.call > S.t || distToHer() > 7 || Math.abs(P.pos.x) > 5) return;
    const pl = plants.find(p => { const a = (p.z - P.pos.z) * H.dir; return a > 2.5 && a < 8; });
    if (!pl) return;
    exMet = true; ex = { dir: H.dir, x: -1.8, z: P.pos.z + H.dir * 17, dist: 17, shield: false, done: null, talk: 0, t: 0, v: 1.7, saw: false };
    exP.g.visible = true;
    H.state = 'event'; H.yawOverride = -Math.PI / 2; say('欸這個包好好看', 3); // 她剛好在看櫥窗
    $('exTip').classList.remove('hide'); $('task').classList.add('hide');
    return;
  }
  ex.t += dt;
  const stop = ex.done && ex.talk > 0 && ex.done !== 'pass';
  if (!stop) {
    ex.z -= ex.dir * ex.v * dt;
    if (!ex.done && !P.hiding && ex.dist < 8) ex.x += clamp(clamp(P.pos.x, -4.5, 4.5) + 0.9 - ex.x, -1, 1) * dt; // 慢慢往你這邊靠
    const hx = ex.x - H.pos.x; // 從女友旁邊繞過去，不要穿過她
    if (her.g.visible && Math.abs(ex.z - H.pos.z) < 2 && Math.abs(hx) < 1.1) ex.x += (hx < 0 ? -1 : 1) * 2.2 * dt;
    animWalk(exP, ex.v, dt); exP.arms[0].rotation.x = -exP.legs[0].rotation.x; exP.arms[1].rotation.x = -exP.legs[1].rotation.x;
  } else { exP.legs.forEach(l => { l.rotation.x = 0; }); exP.arms[1].rotation.x = -2.6; exP.arms[1].rotation.z = Math.sin(ex.t * 12) * 0.3; }
  if (!stop) exP.arms[1].rotation.z = 0;
  const dx = P.pos.x - ex.x, dz = P.pos.z - ex.z; ex.dist = Math.hypot(dx, dz);
  exP.g.position.set(ex.x, 0, ex.z);
  exP.g.rotation.y = turnTo(exP.g.rotation.y, stop ? Math.atan2(dx, dz) : ex.dir > 0 ? Math.PI : 0, dt);
  if (ex.talk > 0) {
    ex.talk -= dt;
    const p = exP.g.position.clone().setY(2.7).project(camera), on = p.z < 1 && ex.talk > 0;
    $('bubble2').style.display = on ? 'block' : 'none';
    $('bubble2').style.left = clamp((p.x + 1) / 2 * innerWidth, 90, innerWidth - 90) + 'px'; $('bubble2').style.top = clamp((1 - p.y) / 2 * innerHeight, 150, innerHeight - 40) + 'px';
  }
  if (!ex.done) {
    $('exDist').textContent = `${Math.max(0, Math.round(ex.dist))} 公尺`;
    $('exBag').classList.toggle('off', S.bags < 2); $('exHide').classList.toggle('now', !!P.hiding); $('exBag').classList.toggle('now', ex.shield);
    const passed = (P.pos.z - ex.z) * ex.dir > 0.3;
    if (M.smile && ex.dist < 5) finishEx('hi');
    else if (ex.dist < 1.9 || passed) {
      if (ex.saw) finishEx('late');
      else if (P.hiding) finishEx('hide');
      else if (Math.abs(P.pos.x) > CORR_HALF) finishEx('shop');
      else if (ex.shield) finishEx('shield');
      else if (P.speed > 0.5) finishEx(Math.random() < 0.5 ? 'lucky' : 'called');
      else finishEx('stare');
    }
  } else if ((P.pos.z - ex.z) * ex.dir > 16) { ex = null; exP.g.visible = false; $('bubble2').style.display = 'none'; }
}
async function finishEx(how) {
  const e = ex; e.done = ['hi', 'late', 'called', 'stare'].includes(how) ? how : 'pass';
  $('exTip').classList.add('hide');
  const her = (line, d, why) => { H.yawOverride = faceToward(P.pos); say(line, 3); if (d) changeMood(d, why); };
  if (e.done !== 'pass') { S.stats.ex = true; S.exLine = { hi: '嗨', called: '我沒看到她', stare: '我在看出口', late: '我在綁鞋帶' }[how]; }
  if (how === 'hi') { exSay('欸，好久不見'); S.lastLine = '嗨'; await wait(1.6); her('她誰？', -20, '跟前女友打招呼'); }
  else if (how === 'called') { exSay('欸！是你喔！'); S.lastLine = '我沒看到她'; await wait(1.6); her('你剛剛是假裝沒看到？', -35, '裝沒看到被叫住'); }
  else if (how === 'stare') { exSay('……你看什麼'); S.lastLine = '我在看出口'; await wait(1.6); her('你看她看很久欸', -30, '愣在原地看她'); }
  else if (how === 'late') { exSay('你躲在那邊幹嘛'); S.lastLine = '我在綁鞋帶'; await wait(1.6); her('你在躲誰？', -35, '躲太慢被看到'); }
  else if (how === 'shield') { await wait(1); if (S.over) return; e.shield = false; const n = Math.min(2, S.bags); for (let k = 0; k < n; k++) dropBag(true); toast('手一滑，掉了 2 袋 → 趁她沒發現撿回來', 'bad'); S.lastLine = '我在看袋子的材質'; }
  else if (how === 'shop') { await wait(0.8); her('你突然跑進去幹嘛', -10, '莫名其妙跑進店裡'); }
  else if (how === 'hide') { S.stats.hid = true; await wait(1.4); toast('她走過去了', 'good'); P.hiding = null; S.lastLine = '我在看盆栽'; }
  else { await wait(1); toast('她沒認出你', 'good'); S.lastLine = '我什麼都沒看到'; }
  if (S.over) return;
  await wait(2); if (S.over) return;
  H.yawOverride = null; setTask('跟著她'); H.state = 'walk'; say('走吧', 1.5);
}

// ---------- 走廊問題 ----------
const QUESTIONS = [
  { q: '你會不會累？', opts: [['不會啊', 1, '那再逛一下'], ['有一點', 0, '喔，那你先回家啊'], ['腳快斷了', 0, '你很誇張欸']] },
  { q: '你是不是想回家了？', opts: [['沒有啊，再逛', 1, '好～'], ['現在幾點了', 0, '你一直看時間'], ['對', 0, '……']] },
  { q: '你剛剛在看誰？', opts: [['看妳啊', 1, '最好是'], ['沒有啊', 0, '那你幹嘛轉頭'], ['那個人好像我同學', 0, '男的女的？']] },
  { q: '我今天是不是很胖？', opts: [['哪有，剛好', 1, '真的嗎'], ['還好吧', 0, '「還好」是什麼意思'], ['跟平常一樣', 0, '所以平常就胖？']] },
  { q: '等一下吃什麼？', opts: [['妳上次說想吃那家', 1, '你記得喔！'], ['看妳', 0, '每次都我決定'], ['隨便', 0, '那就不要吃']] },
  { q: '你是不是在不爽？', opts: [['沒有啊', 1, '那你笑一下'], ['有一點累而已', 0, '所以就是不爽'], ['妳想太多', 0, '我想太多？']] },
];
let qBag = [];
async function corridorQuestion() {
  if (!qBag.length) qBag = [...QUESTIONS].sort(() => Math.random() - 0.5);
  const Q = qBag.pop();
  say(Q.q, 4.5);
  const opts = [...Q.opts].sort(() => Math.random() - 0.5);
  const tired = S.stamina < 35;
  const idx = await ask(Q.q + (tired ? '（你的手在抖）' : ''), opts.map(o => ({ label: o[0] })), 4, { jitter: tired });
  if (S.over) return;
  if (idx < 0) { changeMood(-10, '不講話'); say('你幹嘛不講話'); S.stats.wrong++; S.lastLine = '……'; return; }
  const o = opts[idx];
  S.lastLine = o[0];
  if (o[1]) { changeMood(3); say(o[2]); S.stats.right++; }
  else { changeMood(-10, '說錯話'); say(o[2]); S.stats.wrong++; }
}

// ================= 鏡頭 =================
let camFocus = false;
const camPos = V(0, 4.4, 6.5), camLook = V();
// ---------- 老闆與店員、寵物、各種路人 ----------
function speechSprite() { // 頭上的小對話框
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false })); m.scale.set(2.5, 0.625, 1); m.position.y = 2.4; m.visible = false; m.renderOrder = 7;
  m.userData.say = (text, dur = 2.6) => {
    const g = cv.getContext('2d'); g.clearRect(0, 0, 512, 128); g.font = '800 40px "PingFang TC","Noto Sans TC",sans-serif'; const w = Math.min(500, g.measureText(text).width + 48);
    g.fillStyle = '#fff'; g.strokeStyle = '#222'; g.lineWidth = 5; g.beginPath(); g.roundRect(256 - w / 2, 14, w, 78, 26); g.fill(); g.stroke(); g.beginPath(); g.moveTo(244, 90); g.lineTo(268, 90); g.lineTo(256, 112); g.fill();
    g.fillStyle = '#222'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 55, 470); tex.needsUpdate = true; m.visible = true; m.userData.t = dur;
  };
  return m;
}
const petBall = (g, c, x, y, z, sx, sy, sz) => { const b = mesh(capG, mat(c, 0.9), x, y, z, g); b.scale.set(sx, sy, sz); return b; };
const DOGS = { shiba: ['#d98d45', '#fff3e2'], corgi: ['#d9954f', '#ffffff'], poodle: ['#8a5a3c', '#8a5a3c'], husky: ['#6c737d', '#f4f5f7'] };
function makeDog(kind) { // 頭朝 +z
  const g = new THREE.Group(), [c, w] = DOGS[kind], low = kind === 'corgi' ? 0.09 : 0.19, y = low + 0.12, legs = []; scene.add(g);
  petBall(g, c, 0, y, 0, 0.12, 0.12, kind === 'corgi' ? 0.27 : 0.23); petBall(g, w, 0, y - 0.03, 0.13, 0.095, 0.1, 0.1);
  const h = new THREE.Group(); h.position.set(0, y + 0.19, 0.24); g.add(h);
  petBall(h, c, 0, 0, 0, 0.105, 0.1, 0.1); petBall(h, w, 0, -0.03, 0.09, 0.055, 0.045, 0.06); petBall(h, '#1c1614', 0, -0.015, 0.147, 0.017, 0.013, 0.012);
  for (const e of [-1, 1]) {
    petBall(h, '#1c1614', e * 0.042, 0.025, 0.09, 0.013, 0.015, 0.01);
    if (kind === 'poodle') petBall(h, c, e * 0.11, -0.01, -0.01, 0.04, 0.08, 0.05); else { const ear = mesh(new THREE.ConeGeometry(0.038, 0.09, 8), mat(c, 0.9), e * 0.06, 0.105, -0.01, h); ear.rotation.z = -e * 0.15; }
    for (const f of [-1, 1]) { const l = new THREE.Group(); l.position.set(e * 0.065, low + 0.05, f * 0.14); g.add(l); cyl(0.028, 0.024, low + 0.04, mat(kind === 'poodle' ? c : w, 0.9), 0, -(low + 0.04) / 2, 0, l, 8); legs.push(l); }
  }
  if (kind === 'poodle') { petBall(h, c, 0, 0.1, -0.01, 0.075, 0.06, 0.07); petBall(g, c, 0, y + 0.05, 0.12, 0.13, 0.12, 0.12); }
  const tail = new THREE.Group(); tail.position.set(0, y + 0.07, -0.22); g.add(tail); petBall(tail, c, 0, 0.07, -0.01, 0.035, 0.085, 0.035);
  return { g, head: h, legs, tail, walk(v, t) { legs.forEach((l, k) => { l.rotation.x = v > 0.05 ? Math.sin(t * 13 + (k % 3 ? 0 : Math.PI)) * 0.55 : 0; }); tail.rotation.z = Math.sin(t * 14) * 0.5; } };
}
function makeCat(c, x, y, z, yaw, parent) { // 趴著睡的店貓
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; parent.add(g);
  petBall(g, c, 0, 0.09, 0, 0.13, 0.095, 0.2); petBall(g, '#fff6ea', 0, 0.05, 0.14, 0.09, 0.045, 0.08); petBall(g, c, 0, 0.13, 0.19, 0.088, 0.078, 0.078);
  for (const e of [-1, 1]) { mesh(new THREE.ConeGeometry(0.03, 0.06, 6), mat(c, 0.9), e * 0.05, 0.215, 0.18, g); petBall(g, '#2a201c', e * 0.034, 0.138, 0.262, 0.018, 0.003, 0.004); }
  petBall(g, '#e98a94', 0, 0.115, 0.268, 0.009, 0.007, 0.006);
  const tail = new THREE.Group(); tail.position.set(0.09, 0.05, -0.15); g.add(tail); petBall(tail, c, 0.06, 0, 0.05, 0.03, 0.028, 0.13); return tail;
}
function backpack(p, c) { box(0.26, 0.34, 0.14, c, 0, 1.24, -0.19, p.root); box(0.2, 0.14, 0.05, c, 0, 1.17, -0.28, p.root); }
function apron(p, c, cap, fat = 1) { // 圍裙和帽子
  const b = mesh(new THREE.CylinderGeometry(0.2, 0.215, 0.5, 20, 1, true, -0.95, 1.9), new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, side: THREE.DoubleSide }), 0, 1.08, 0, p.root); b.scale.set(fat, 1, 0.72 * fat * 1.12);
  box(0.1, 0.035, 0.01, '#ffffff', 0.07, 1.36, 0.138 * fat, p.root);
  if (cap) { petBall(p.head, cap, 0, 0.12, -0.02, 0.155, 0.1, 0.16); box(0.2, 0.015, 0.12, cap, 0, 0.115, 0.17, p.head); }
}
// 每種店的店員：[深度, 前後, 衣服, 圍裙, 帽子, 女生, 進店時說的話]
const STAFF = {
  beauty: [[10.7, 0.8, '#2b2b30', null, null, 1, ['這支只剩最後一支', '這個顏色很顯白喔', '兩支有九折']]],
  shoes: [[9.5, -3, '#f2f2f2', '#c2452d', null, 0, ['穿久就會鬆了', '這雙我賣最好', '要不要拿大半號']]],
  clothes: [[8.9, 3, '#e8e4da', null, null, 1, ['這件我自己也有買', '可以試穿喔', '這是最後一件']]],
  tech: [[9.7, 0, '#2f5fd0', null, null, 0, ['學生有優惠喔', '這台昨天剛降價', '今天辦門號嗎']]],
  claw: [[8.4, 2.5, '#5a5f6b', '#ffcc33', '#e5383b', 0, ['差一點而已啦', '這台很好夾', '零錢這邊換']]],
  food: [[11.2, -5, '#ffffff', '#8c1d18', '#8c1d18', 0, ['內用要先找位子喔']], [11.2, 0, '#ffcf33', '#d52b1e', '#d52b1e', 1, ['要加大嗎']], [11.2, 5, '#ffffff', '#1f6b3a', '#1f6b3a', 0, ['這餐要等十五分鐘']]],
  book: [[9.6, 0, '#6b7f5a', '#3f4d38', null, 1, ['拆封就要買喔', '會員有打折']]],
  bed: [[9.6, 0, '#3d5a80', null, null, 0, ['可以躺躺看', '這張床墊有送枕頭']]],
};
const staff = [];
for (const sh of shops) {
  const list = STAFF[sh.kind]; if (!list) continue;
  const G2 = sh.staffG = new THREE.Group(); scene.add(G2);
  for (const [d, dz, shirt, ap, cap, fem, lines] of list) {
    const x = sh.side * (CORR_HALF + d), z = sh.zc + dz * (sh.kind === 'claw' ? sh.side : 1), old = sh.kind === 'claw';
    const p = makePerson({ female: !!fem, shirt, pants: '#2b2b30', skin: pick(['#f0c9a6', '#e3b48e', '#f4d4b8']), hair: old ? '#9a9a9a' : pick(['#241a16', '#3d2a20', '#5a3d2b', '#7a4a2a']) }); G2.add(p.g);
    if (ap) apron(p, ap, cap, old ? 1.3 : 1); if (old) p.body.scale.set(1.3, 1, 1.05);
    p.g.position.set(x, 0, z); p.g.rotation.y = -sh.side * Math.PI / 2; const b = speechSprite(); p.g.add(b);
    if (['shoes', 'clothes', 'claw'].includes(sh.kind)) addCollider(x - 0.25, x + 0.25, z - 0.25, z + 0.25, 0.3);
    staff.push({ sh, p, b, lines, seed: rand(0, 9), cd: rand(0, 3) });
  }
  if (sh.kind === 'book') sh.cat = makeCat('#e39a4b', sh.side * (CORR_HALF + 8.5), 1.11, sh.zc + 1.2, -sh.side * Math.PI / 2, G2);
  if (sh.kind === 'claw') sh.cat = makeCat('#4a4a50', sh.side * (CORR_HALF + 7.7), 0, sh.zc + sh.side * 2.9, -sh.side * Math.PI / 2, G2);
}
function updateStaff(dt) {
  for (const sh of shops) if (sh.staffG) { sh.staffG.visible = Math.abs(sh.zc - P.pos.z) < 34; if (sh.cat) sh.cat.rotation.y = Math.sin(S.t * 1.7) * 0.35; }
  const here = shopContaining(P.pos);
  for (const s of staff) {
    if (!s.sh.staffG.visible) continue;
    const g = s.p.g, dx = P.pos.x - g.position.x, dz = P.pos.z - g.position.z, near = here === s.sh && !S.over;
    const look = near ? clamp(wrap(Math.atan2(dx, dz) - g.rotation.y), -1, 1) : Math.sin(S.t * 0.4 + s.seed) * 0.35; // 你進店就看著你
    s.p.head.rotation.y += (look - s.p.head.rotation.y) * Math.min(1, dt * 4);
    s.p.root.position.y = Math.sin(S.t * 1.6 + s.seed) * 0.006; s.p.arms.forEach((a, k) => { a.rotation.x = -0.35 - Math.max(0, Math.sin(S.t * 0.9 + s.seed + k)) * 0.25; });
    if (s.b.visible && (s.b.userData.t -= dt) <= 0) s.b.visible = false;
    if (near && (s.cd -= dt) <= 0 && !asking) { s.b.userData.say(pick(s.lines)); s.cd = rand(14, 22); }
  }
}

// 路人：每一組長得不一樣，手機只放前 7 組
const crowd = [];
const folkLook = x => ({ female: false, shirt: pick(CLOTH), pants: pick(['#3a3d45', '#6b5a4c', '#8b8f98', '#4b5a6b']), skin: pick(['#f0c9a6', '#e3b48e', '#f4d4b8']), hair: pick(['#241a16', '#3d2a20', '#5a3d2b']), ...x });
const swing = p => { p.arms[0].rotation.x = -p.legs[0].rotation.x; p.arms[1].rotation.x = -p.legs[1].rotation.x; };
const member = (p, dx, dz, scale = 1, pose) => { p.g.scale.setScalar(scale); return { g: p.g, dx, dz, move(v, dt) { animWalk(p, v / scale, dt); swing(p); pose && pose(p); } }; };
const dogMember = (d, dx, dz) => ({ g: d.g, dx, dz, dog: true, move(v) { d.walk(v, S.t + dx * 9); } });
function leash(p, dx, dz) { const a = new THREE.Vector3(-0.24, 0.92, 0.15), b = new THREE.Vector3(dx, 0.42, dz + 0.15), m = cyl(0.006, 0.006, a.distanceTo(b), mat('#c2362e', 0.6), 0, 0, 0, p.g, 5); m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); }
const CROWD_KINDS = {
  dog(kind, female) { const p = makePerson(folkLook({ female })); leash(p, -0.45, 0.75); return { v: 1, list: [member(p, 0, 0, 1, q => { q.arms[0].rotation.x = -0.5; }), dogMember(makeDog(kind), -0.45, 0.75)] }; },
  stroller() { // 推車裡坐的是狗
    const p = makePerson(folkLook({ female: true, shirt: '#e8dfd2' })), c = new THREE.Group(), d = makeDog('poodle'); p.g.add(c); c.add(d.g); d.g.position.set(0, 0.5, 0.72); d.g.rotation.y = 0;
    box(0.46, 0.3, 0.62, '#5b6f8f', 0, 0.6, 0.72, c); for (const e of [-1, 1]) { const h = cyl(0.014, 0.014, 0.62, FRAME, e * 0.2, 0.85, 0.36, c, 8); h.rotation.x = -0.65; for (const f of [0.48, 0.96]) { const w = cyl(0.09, 0.09, 0.04, FRAME, e * 0.24, 0.09, f, c, 16); w.rotation.z = Math.PI / 2; cyl(0.012, 0.012, 0.4, FRAME, e * 0.2, 0.28, f, c, 6); } }
    d.g.position.y = 0.42; return { v: 0.85, dog: d, list: [member(p, 0, 0, 1, q => { q.arms.forEach(a => { a.rotation.x = -0.95; }); d.head.rotation.y = Math.sin(S.t * 1.3) * 0.5; })] };
  },
  momKid() { const a = makePerson(folkLook({ female: true, shirt: '#d9a441' })), k = makePerson(folkLook({ shirt: '#4aa3df', pants: '#c9543f' })); backpack(k, '#e85d3f'); return { v: 0.9, list: [member(a, 0, 0, 1, q => { q.arms[1].rotation.x = 0; q.arms[1].rotation.z = 0.12; }), member(k, 0.45, 0.05, 0.62)] }; },
  bagMan() { // 走在前面的女生，後面跟著一個跟你一樣的
    const a = makePerson(folkLook({ female: true, shirt: '#c04a6e', pants: '#2b2b30' })), b = makePerson(folkLook({ shirt: '#7c8a99' }));
    for (const e of [-1, 1]) for (let k = 0; k < 3; k++) { const q = new THREE.Group(); q.position.set(e * (0.3 + k * 0.06), 0.42 + k * 0.05, 0.12 - k * 0.12); q.scale.setScalar(0.85); b.root.add(q); paperBag(pick(BAG_COLORS), q); }
    return { v: 1.05, list: [member(a, 0, 0.7), member(b, 0.25, -0.7, 1, q => { q.root.rotation.x = 0.16; q.head.rotation.x = 0.25; q.arms.forEach(x => { x.rotation.x = -0.1; }); })] };
  },
  grandpa() { const p = makePerson(folkLook({ shirt: '#8c8468', pants: '#5b5348', hair: '#e8e6e2' })); const c = cyl(0.014, 0.014, 0.85, mat('#6b4226', 0.6), 0, -0.93, 0.02, p.arms[1], 8); c.rotation.x = 0.35; return { v: 0.5, list: [member(p, 0, 0, 0.95, q => { q.root.rotation.x = 0.17; q.arms[1].rotation.x = -0.35 + q.legs[0].rotation.x * 0.5; })] }; },
  guard() { const p = makePerson(folkLook({ shirt: '#25395e', pants: '#1c2538', hair: '#241a16' })); petBall(p.head, '#1c2a47', 0, 0.13, -0.01, 0.158, 0.075, 0.16); box(0.2, 0.015, 0.1, '#0f1626', 0, 0.115, 0.17, p.head); box(0.05, 0.06, 0.01, '#ffd23f', -0.08, 1.35, 0.14, p.root); box(0.38, 0.05, 0.28, '#11151f', 0, 0.98, 0, p.root); return { v: 0.75, list: [member(p, 0, 0, 1, q => { q.head.rotation.y = Math.sin(S.t * 0.8) * 0.6; })] }; },
  runKid() { const p = makePerson(folkLook({ shirt: '#ffd23f', pants: '#3a7bd5' })); return { v: 2.7, list: [member(p, 0, 0, 0.6, q => { q.arms.forEach(a => { a.rotation.x = -2.6; }); })] }; },
  student() { const p = makePerson(folkLook({ female: true, shirt: '#ffffff', pants: '#2c3e63' })); backpack(p, '#39424e'); return { v: 1.15, list: [member(p, 0, 0, 0.93, q => { q.arms[1].rotation.x = -1.2; q.head.rotation.x = 0.4; })] }; },
  bigGuy() { const p = makePerson(folkLook({ shirt: '#3b7d5c' })); p.body.scale.set(1.5, 1.05, 1.25); p.arms.forEach((a, k) => { a.position.x = (k ? 1 : -1) * 0.3; }); return { v: 0.8, list: [member(p, 0, 0, 1.03)] }; },
  grandma() { const p = makePerson(folkLook({ female: true, shirt: '#a0476b', pants: '#4a3b52', hair: '#cfcac6' })); const c = new THREE.Group(); p.g.add(c); box(0.34, 0.5, 0.26, '#c94f3d', 0.32, 0.42, -0.42, c); for (const e of [-1, 1]) { const w = cyl(0.07, 0.07, 0.03, FRAME, 0.32 + e * 0.17, 0.07, -0.42, c, 14); w.rotation.z = Math.PI / 2; } const h = cyl(0.012, 0.012, 0.6, CHROME(), 0.3, 0.86, -0.25, c, 6); h.rotation.x = 0.5; return { v: 0.6, list: [member(p, 0, 0, 0.9, q => { q.root.rotation.x = 0.1; q.arms[1].rotation.x = 0.3; })] }; },
};
const CROWD_LIST = [['dog', 'shiba', true], ['bagMan'], ['momKid'], ['grandpa'], ['stroller'], ['runKid'], ['guard'], ['dog', 'corgi', false], ['student'], ['bigGuy'], ['grandma'], ['dog', 'husky', true]];
CROWD_LIST.slice(0, isPhone ? 7 : 12).forEach(([k, ...a], n) => { const u = CROWD_KINDS[k](...a); crowd.push({ ...u, x: (n % 4 < 2 ? 1 : -1) * rand(2.1, 2.9), z: 4 - n * rand(9, 11), dir: n % 3 ? 1 : -1, side: 0 }); });
let petCD = 6;
function updatePets(dt) { // 她看到狗就會變開心
  petCD -= dt; if (petCD > 0 || !S.started || S.over || H.look || H.photo || asking || !['walk', 'window'].includes(H.state)) return;
  const c = crowd.find(c => (c.dog || c.list.some(m => m.dog)) && Math.hypot(c.x + c.side - H.pos.x, c.z - H.pos.z) < 3.4);
  if (c) { petCD = 45; S.stats.dogs = (S.stats.dogs || 0) + 1; say(pick(['欸狗狗！', '好可愛喔我也想養', '牠在看我耶', '牠比你乖']), 2.4); changeMood(3, '看到狗'); }
}

// ---------- 美食街：她去點餐，你去搶位子 ----------
let food = null;
const foodIcon = e => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true, toneMapped: false, map: canvasTex(128, 128, g => {
  g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 60, 52, 0, 7); g.fill(); g.beginPath(); g.moveTo(48, 100); g.lineTo(80, 100); g.lineTo(64, 126); g.fill();
  g.font = '66px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 64, 64);
}) })); m.scale.set(0.5, 0.5, 1); m.position.y = 2.3; m.visible = false; return m; };
const eaterLook = female => ({ female, shirt: pick(CLOTH), pants: pick(['#3a3d45', '#6b5a4c', '#4b5a6b']), skin: pick(['#f0c9a6', '#e3b48e', '#f4d4b8']), hair: pick(['#241a16', '#3d2a20', '#5a3d2b']) });
function sitDown(p, x, z, yaw) { p.g.position.set(x, 0, z); p.g.rotation.y = yaw; p.root.position.y = -0.34; p.legs.forEach(l => { l.rotation.x = -1.4; }); }
for (const sh of shops) if (sh.kind === 'food') {
  sh.folk = new THREE.Group(); scene.add(sh.folk);
  sh.tables.forEach((t, k) => { t.who = makePerson(eaterLook(k % 2 === 0)); sh.folk.add(t.who.g); t.icon = { wipe: foodIcon('🧻'), phone: foodIcon('📱'), tray: foodIcon('🍽️') }; Object.values(t.icon).forEach(i => t.who.g.add(i)); sitDown(t.who, t.x, t.z + 0.78, Math.PI); t.seed = rand(0, 9); });
  sh.rivals = ['#d8432f', '#e9b52c', '#7b4fb0', '#2f8f6b', '#e07aa0'].map((c, k) => { // 別人的男友，手上也有袋子
    const p = makePerson({ ...eaterLook(false), shirt: c }); sh.folk.add(p.g); const b = new THREE.Group(); b.position.set(0.28, 0.45, 0.05); p.root.add(b); paperBag(pick(BAG_COLORS), b);
    p.g.position.set(sh.side * (CORR_HALF + (k < 2 ? 5.1 : -0.6)), 0, sh.zc + [-3, 6, 0, 0, 0][k]); p.g.visible = k < 2;
    return { p, seated: false, goal: null, see: 0, table: null };
  });
}
const foodAisle = sh => sh.side * (CORR_HALF + 5.1);
const foodSpot = (sh, t) => V(t.x + sh.side * t.side * 0.85, 0, t.z + 0.6); // 站在桌邊靠走道那側
function setEater(t, st, dur) { t.st = st; t.t = dur; for (const k in t.icon) t.icon[k].visible = k === st; }
function walkTo(p, x, z, v, dt) { // 一步一步走過去，到了回傳 true
  const dx = x - p.g.position.x, dz = z - p.g.position.z, d = Math.hypot(dx, dz);
  if (d < 0.08) { animWalk(p, 0, dt); return true; }
  const st = Math.min(d, v * dt); p.g.position.x += dx / d * st; p.g.position.z += dz / d * st; p.g.rotation.y = turnTo(p.g.rotation.y, Math.atan2(dx, dz), dt); animWalk(p, v, dt); return false;
}
function updateFood(dt) {
  for (const sh of shops) if (sh.folk) {
    sh.folk.visible = Math.abs(sh.zc - P.pos.z) < 36; if (!sh.folk.visible) continue;
    const live = food && food.shop === sh && !food.won, ax = foodAisle(sh);
    if (live) { // 坐下的人變多，門口就再走進來一個
      food.t += dt; food.spawn -= dt; const roam = sh.rivals.filter(r => r.p.g.visible && !r.seated).length, nx = sh.rivals.find(r => !r.p.g.visible);
      if (nx && food.spawn <= 0 && roam < (food.t > 11 ? 3 : 2)) { nx.p.g.visible = true; food.spawn = 2.5; }
    }
    if (live) { // 每隔幾秒就有人有動靜，不一定是真的要走
      food.cue -= dt;
      if (food.cue <= 0) { const c = sh.tables.filter(t => t.st === 'eat' && !t.rival); if (c.length) { const t = pick(c); t.real = food.n >= 2 || food.n > 0 && Math.random() < 0.5; food.n = t.real ? 0 : food.n + 1; // 最多連續兩次假動作
        setEater(t, 'wipe', rand(1.5, 2.2)); } food.cue = rand(2.4, 3.8); }
    }
    for (const t of sh.tables) {
      const w = t.who; t.ring.visible = !!live && t.st === 'free';
      if (t.ring.visible) t.ring.scale.setScalar(1 + Math.sin(S.t * 8) * 0.05);
      if (!w) continue;
      const osc = Math.sin(S.t * 3 + t.seed); t.t -= dt;
      if (t.st === 'eat') { w.arms[0].rotation.x = -0.75; w.arms[1].rotation.x = -1.25 - Math.max(0, osc) * 0.75; w.head.rotation.x = 0.22 - Math.max(0, osc) * 0.12; }
      else if (t.st === 'wipe') { w.arms[1].rotation.x = -2.15 + Math.sin(S.t * 16) * 0.08; w.arms[0].rotation.x = -0.6; w.head.rotation.x = 0; if (t.t <= 0) t.real ? setEater(t, 'tray', 1.5) : setEater(t, 'phone', rand(3, 5)); }
      else if (t.st === 'phone') { w.arms.forEach(a => { a.rotation.x = -1.15; }); w.head.rotation.x = 0.45; if (t.t <= 0) setEater(t, 'eat', 0); }
      else if (t.st === 'tray') { w.arms.forEach(a => { a.rotation.x = -1.2; }); w.head.rotation.x = 0.3; t.tray.position.y = t.trayAt.y + (1 - Math.max(0, t.t) / 1.5) * 0.25;
        if (t.t <= 0) { setEater(t, 'free', 0); t.who = null; t.bag.visible = t.tray.visible = false; w.root.position.y = 0; w.g.position.copy(foodSpot(sh, t)); sh.leaving = sh.leaving || []; sh.leaving.push({ p: w, path: [V(ax, 0, t.z), V(ax, 0, sh.zc), V(sh.side * (CORR_HALF - 2.4), 0, sh.zc), V(sh.side * (CORR_HALF - 2.4), 0, sh.zc + 34)] }); } }
    }
    for (const l of sh.leaving || []) if (l.path.length) { if (walkTo(l.p, l.path[0].x, l.path[0].z, 1.7, dt)) l.path.shift(); l.p.arms.forEach(a => { a.rotation.x = l.path.length > 2 ? -1.1 : 0; }); if (!l.path.length) l.p.g.visible = false; }
    for (const r of sh.rivals) {
      if (!r.p.g.visible || r.seated) continue;
      const pos = r.p.g.position, far = t => Math.hypot(t.x - pos.x, t.z - pos.z), mine = t => Math.hypot(P.pos.x - t.x, P.pos.z - t.z);
      if (!live && r.table) { r.table = null; r.goal = null; } // 有人坐了，他再去別處晃
      if (live) {
        r.see -= dt;
        if (r.table && (!['wipe', 'tray', 'free'].includes(r.table.st) || r.table.rival && r.table.rival !== r)) { r.table = null; r.goal = null; }
        if (!r.table && r.see <= 0) { // 你已經站在旁邊等的，他就不好意思過來
          r.see = 0.35; const c = sh.tables.filter(t => !t.rival && (t.st === 'free' || t.st === 'tray' || t.st === 'wipe' && Math.random() < 0.12) && !(mine(t) < 1.9 && mine(t) < far(t)) && !sh.rivals.some(q => q !== r && q.table === t)).sort((a, b) => far(a) - far(b))[0];
          if (c) { r.table = c; r.goal = null; r.wait = rand(0.15, 0.5); }
        }
      }
      let to = null, v = 1.1;
      if (r.table) { r.wait -= dt; v = r.wait > 0 ? 0 : r.table.st === 'wipe' ? 2 : 3.3; to = foodSpot(sh, r.table); }
      else { if (!r.goal || r.idle <= 0) { r.goal = V(ax + rand(-0.7, 0.7), 0, sh.zc + rand(-7.5, 7.5)); r.idle = rand(4, 7); } r.idle -= dt; to = r.goal; }
      if (v <= 0) { animWalk(r.p, 0, dt); continue; }
      const aisle = Math.abs(pos.z - to.z) > 0.35, there = aisle && Math.abs(pos.x - ax) > 0.9 ? (walkTo(r.p, ax, pos.z, v, dt), false) : aisle ? (walkTo(r.p, clamp(pos.x, ax - 0.8, ax + 0.8), to.z, v, dt), false) : walkTo(r.p, to.x, to.z, v, dt);
      r.p.arms[0].rotation.x = -r.p.legs[0].rotation.x; r.p.arms[1].rotation.x = -0.3;
      if (there && r.table && r.table.st === 'free') {
        r.sit = (r.sit || 0) + dt;
        if (r.sit > 0.35) { r.seated = true; r.table.rival = r; setEater(r.table, 'taken', 0); sitDown(r.p, r.table.x, r.table.z + 0.78, Math.PI); r.p.arms.forEach(a => { a.rotation.x = -0.9; }); if (live && mine(r.table) < 6) { toast('被別人的男友搶走了', 'bad'); F.react = 0.25; } }
      } else r.sit = 0;
    }
  }
}
function grabSeat(t) { // 坐下就是你的
  const f = food; if (!f || f.won) return;
  f.won = t; t.st = 'mine'; t.ring.visible = false;
  M.hand = false; P.vx = P.vz = 0; P.sitting = { pos: V(t.x, 0, t.z + 0.78), yaw: Math.PI }; P.pos.copy(P.sitting.pos); P.yaw = Math.PI;
}
const FOOD_NAG = ['位子呢？', '湯要涼了', '你剛剛都在幹嘛', '那邊不是有一個嗎', '我手很痠欸'];
async function foodEvent(shop) {
  const s = shop.side, ix = d => s * (CORR_HALF + d), zc = shop.zc;
  H.yawOverride = faceToward(P.pos); say('我去點餐，你去找位子', 3);
  await waitPlayerNear(6, shop.name); if (S.over) return;
  const f = food = { shop, cue: 1.2, n: 0, t: 0, spawn: 4, won: null, eat: false };
  setTask('找位子：看誰快吃完，先過去等');
  toast('🧻 擦嘴不一定會走，🍽️ 收餐盤才是真的');
  let out = false, t = 0, late = 0, nag = 0, back = true;
  herWalkTo([V(ix(5.1), 0, zc), V(ix(9.3), 0, zc)]).then(() => { H.yawOverride = s > 0 ? Math.PI / 2 : -Math.PI / 2; });
  while (!f.won && late < 32 && !S.over) {
    await nextFrame(); t += lastDt;
    if (t > 16 && !out) { out = true; H.yawOverride = faceToward(P.pos); }
    if (!out) continue;
    H.yawOverride = faceToward(P.pos); her.arms.forEach(a => { a.rotation.x = -1.15; });
    late += lastDt; addSin('seat', 1.4 * lastDt); S.mood = clamp(S.mood - 1.4 * EASE * lastDt, 0, 100);
    if (late > nag * 6) yell(FOOD_NAG[nag++ % FOOD_NAG.length], '她端著餐盤');
  }
  if (S.over) return;
  if (!f.won) {
    food = null; S.stats.takeout = true; S.stats.wrong++; S.lastLine = '那我們站著吃'; changeMood(-12, '沒找到位子'); say('算了，外帶回家吃', 2.6); her.arms.forEach(a => { a.rotation.x = 0; }); addBags(1, '兩份外帶給你拿'); await wait(1.5); return;
  }
  const seat = f.won; f.eat = true; setTask('等她過來');
  if (!out) { S.stats.seat = true; S.stats.right++; changeMood(14, '餐還沒好就有位子'); } else changeMood(5, '總算有位子');
  while (!out && !S.over) { await nextFrame(); t += lastDt; if (t > 16 || t > 6 && back) { out = true; } back = false; }
  if (S.over) return;
  H.yawOverride = null; await herWalkTo([V(ix(5.1), 0, zc), V(ix(5.1), 0, seat.z), foodSpot(shop, seat).setZ(seat.z - 0.6)]); if (S.over) return;
  sitDown(her, seat.x, seat.z - 0.78, 0); H.pos.set(seat.x, 0, seat.z - 0.78); H.state = 'event'; H.yawOverride = 0; H.yaw = 0;
  seat.tray.position.copy(seat.trayAt); seat.tray.visible = true; setTask('吃飯，順便休息'); camFocus = 'food';
  say(out && late ? '……吃吧' : '你居然搶得到', 2.4); await wait(2.6); if (S.over) return;
  say('你那個看起來比較好吃', 2.2); await wait(2.4); if (S.over) return;
  say('我吃一口就好', 2); her.arms[1].rotation.x = -1.3; await wait(2.2); if (S.over) return;
  seat.tray.visible = false; toast('你的飯沒了', 'bad'); say('走吧，我吃飽了', 2.4); await wait(1.4); if (S.over) return;
  camFocus = false; her.root.position.y = 0; her.legs.forEach(l => { l.rotation.x = 0; }); her.arms.forEach(a => { a.rotation.x = 0; });
  H.pos.copy(foodSpot(shop, seat).setZ(seat.z - 0.6)); P.sitting = null; P.pos.copy(foodSpot(shop, seat)); S.lastLine = '我那碗才吃一口';
  food = null; H.yawOverride = null; setTask('跟著她');
  await herWalkTo([V(ix(5.1), 0, H.pos.z), V(ix(5.1), 0, zc)]);
}

// 飲料店：店員和排隊的人
for (const sh of shops) if (sh.kind === 'drink') {
  const at = d => sh.side * (CORR_HALF + d), face = sh.side * Math.PI / 2;
  const c = makePerson({ shirt: '#2f6b45', pants: '#2b2b30', skin: '#f0c9a6', hair: '#241a16' });
  box(0.3, 0.42, 0.03, '#f4f1ea', 0, 1.08, 0.135, c.root); box(0.32, 0.07, 0.3, '#2f6b45', 0, 1.88, 0.02, c.root);
  c.g.position.set(at(9.9), 0, sh.zc - 0.3); c.g.rotation.y = -face; sh.group.add(c.g); sh.clerk = c;
  sh.queue = [0, 1].map(k => {
    const p = makePerson({ female: k === 0, shirt: pick(CLOTH), pants: '#4b5a6b', skin: '#e3b48e', hair: '#3d2a20' });
    p.g.position.set(at(7.4 - k * 1.1), 0, sh.zc - 0.6); p.g.rotation.y = face; sh.group.add(p.g);
    return { p, path: [], leaving: false };
  });
  sh.qT = 0;
}
const queueLeft = sh => sh.queue.filter(q => !q.leaving).length;
function updateQueue(dt) {
  for (const sh of shops) if (sh.queue && sh.group.visible) {
    const at = d => sh.side * (CORR_HALF + d);
    sh.clerk.arms.forEach((a, k) => { a.rotation.x = -0.9 + Math.sin(S.t * 5 + k * 2) * 0.15; });
    if (order && order.shop === sh && queueLeft(sh) && shopContaining(P.pos) === sh) {
      sh.qT += dt;
      if (sh.qT > 3) { // 第一個拿到飲料走人，後面往前
        sh.qT = 0; const q = sh.queue.find(q => !q.leaving); q.leaving = true;
        q.path = [V(at(6.4), 0, sh.zc - 2.4), V(at(0.8), 0, sh.zc - 1.1), V(at(-1.5), 0, sh.zc - 1.1), V(at(-1.5), 0, sh.zc - 14)];
        sh.queue.filter(q => !q.leaving).forEach((q, k) => { q.path = [V(at(7.4 - k * 1.1), 0, sh.zc - 0.6)]; });
      }
    }
    for (const q of sh.queue) {
      if (!q.path.length) { q.p.legs.forEach(l => { l.rotation.x = 0; }); continue; }
      const g = q.p.g, t = q.path[0], dx = t.x - g.position.x, dz = t.z - g.position.z, d = Math.hypot(dx, dz), st = Math.min(d, 1.8 * dt);
      if (d < 0.05) { q.path.shift(); if (!q.path.length) { if (q.leaving) g.visible = false; else g.rotation.y = sh.side * Math.PI / 2; } continue; }
      g.position.x += dx / d * st; g.position.z += dz / d * st; g.rotation.y = turnTo(g.rotation.y, Math.atan2(dx, dz), dt); animWalk(q.p, 1.8, dt);
    }
  }
}
function updateWorld(dt) {
  updateQueue(dt); updateFood(dt); updateStaff(dt); updatePets(dt);
  sun.position.set(P.pos.x + 5, 17, P.pos.z + 7); sun.target.position.copy(P.pos);
  for (const s of shops) s.group.visible = Math.abs(s.zc - P.pos.z) < 62;
  for (const c of crowd) {
    c.z += c.dir * c.v * dt;
    if (c.z - P.pos.z > 24 || c.z > CORR_START - 2) c.z = Math.max(P.pos.z - 50, CORR_END + 3);
    else if (P.pos.z - c.z > 52 || c.z < CORR_END + 2) c.z = Math.min(P.pos.z + 20, CORR_START - 3);
    let push = 0; // 遇到你們會往旁邊讓
    for (const q of [P.pos, H.pos]) if (Math.abs(q.z - c.z) < 1.8 && Math.abs(q.x - c.x) < 1) push = (c.x >= q.x ? 1 : -1) * 0.9;
    c.side += (push - c.side) * Math.min(1, dt * 3);
    for (const m of c.list) {
      m.g.position.set(c.x + c.side + m.dx * c.dir, 0, c.z + m.dz * c.dir); m.g.rotation.y = c.dir > 0 ? 0 : Math.PI;
      m.g.visible = !camFocus; if (m.g.visible) m.move(c.v, dt);
    }
  }
}
let camReach = 1, camRate = 6; // 鏡頭距離、跟隨速度
function updateCamera(dt) {
  let wantPos, wantLook;
  if (camFocus === 'fit') { // 試衣間：拉近看她整身
    const toMe = V(P.pos.x - H.pos.x, 0, P.pos.z - H.pos.z).normalize();
    wantPos = H.pos.clone().addScaledVector(toMe, 3.4).setY(1.9);
    wantLook = H.pos.clone().setY(1.0);
  } else if (camFocus === 'food') { // 從走道側拍兩個人面對面吃飯
    const t = food.won, s = food.shop.side * t.side;
    wantPos = V(t.x + s * 2.5, 1.75, t.z + 0.5); wantLook = V(t.x, 1.0, t.z);
  } else if (camFocus === 'shoes') { // 從側面拍她走路，看得到腳跟
    const s = Math.sign(H.pos.x), far = camera.aspect < 1 ? 3.0 : 2.1;
    wantPos = V(H.pos.x - s * far, 0.6, H.pos.z); wantLook = V(H.pos.x, camera.aspect < 1 ? 0.6 : 0.52, H.pos.z);
  } else if (camFocus === 'claw') { // 站在機台前面，從玻璃往裡看
    const a = C.game.g.position, s = Math.sign(a.x), far = camera.aspect < 1 ? 3.3 : 2.3;
    wantPos = V(a.x - s * far, 2.5, a.z + s * C.x * 0.3); wantLook = V(a.x, 1.38, a.z + s * C.x * 0.15);
  } else if (camFocus) {
    const toHer = V(H.pos.x - P.pos.x, 0, H.pos.z - P.pos.z).normalize();
    wantPos = P.pos.clone().setY(1.7);
    wantPos.copy(H.pos).addScaledVector(toHer, -Math.min(1.7, distToHer())).setY(1.72);
    wantLook = herHead().setY(1.58);
  } else {
    const f = V(Math.sin(camYaw), 0, Math.cos(camYaw));
    const from = P.pos.clone().setY(1.6);
    wantPos = P.pos.clone().addScaledVector(f, -4.6).setY(2.6);
    let reach = cameraReach(from, wantPos);
    for (const o of [-0.6, -0.4, -0.2, 0.2, 0.4, 0.6]) { // 先探左右兩邊，快轉到牆就提早慢慢靠近，不會突然放大
      const side = cameraReach(from, V(P.pos.x - Math.sin(camYaw + o) * 4.6, 2.6, P.pos.z - Math.cos(camYaw + o) * 4.6));
      reach = Math.min(reach, side + (1 - side) * Math.abs(o) / 0.8);
    }
    camReach += (reach - camReach) * (1 - Math.exp(-(reach < camReach ? 7 : 3) * dt)); // 遇牆縮、離牆慢放
    const hard = cameraReach(from, wantPos); if (camReach > hard + 0.12) camReach = hard + 0.12; // 不能穿到牆後面
    wantPos.lerpVectors(from, wantPos.clone(), camReach);
    wantPos.y = 2.6 + (1 - camReach) * 1.5; // 後面沒位子就往上升，人不會變很大
    wantLook = P.pos.clone().addScaledVector(f, 2.5 * camReach).setY(1.15);
  }
  camRate = camFocus || !S.started ? 4 : Math.min(20, camRate + dt * 16); // 特寫切回來先慢後快
  const k = 1 - Math.exp(-camRate * dt);
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  me.g.visible = !camFocus || camFocus === 'food';
  camera.position.copy(camPos); camera.lookAt(camLook);
}

// ================= HUD =================
function clockText() {
  const m = Math.floor(S.t / GAME_SECONDS * 420);
  return `${14 + Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}
function updateHUD(dt) {
  $('stam').style.width = S.stamina + '%';
  $('stam').style.background = S.stamina < 25 ? '#ff5a36' : '#f4c430';
  const anger = 100 - S.mood; // 內部記心情，畫面顯示怒氣
  $('mood').style.width = anger + '%';
  $('mood').classList.toggle('hot', anger >= 70);
  $('clock').textContent = clockText();
  [actionKind, actionTarget] = findAction();
  if (findTask) {
    const nl = actionKind === 'takeLip' ? actionTarget : null;
    for (const it of findTask.items) {
      const on = it === nl;
      it.mesh.position.y += ((on ? 1.45 + Math.sin(S.t * 8) * 0.05 : 1.2) - it.mesh.position.y) * Math.min(1, dt * 12);
      it.card.scale.setScalar(on ? 1.6 : 1);
      it.card.position.y += ((on ? 2.45 : 1.2) - it.card.position.y) * Math.min(1, dt * 12);
    }
  }
  const label = findAction()[2];
  $('act').classList.toggle('hide', !actionKind);
  if (label) $('act').textContent = label;
  // 對話框跟著她的頭
  if (bubbleT > 0) {
    bubbleT -= dt;
    const p = herHead().setY(2.45).project(camera);
    if (p.z < 1) {
      const half = Math.max(70, $('bubble').offsetWidth / 2 + 8);
      const x = clamp((p.x + 1) / 2 * innerWidth, half, Math.max(half, innerWidth - half));
      const y = clamp((1 - p.y) / 2 * innerHeight, 140, innerHeight - 40);
      const fb = $('faceBox'); let bx = x; // 別蓋到假笑的臉
      if (fb.classList.contains('on')) { const q = fb.getBoundingClientRect(); if (y > q.top && y - 44 < q.bottom && x + half > q.left && x - half < q.right) bx = Math.max(half, q.left - half); }
      $('bubble').style.left = bx + 'px'; $('bubble').style.top = y + 'px';
      $('bubble').style.display = 'block';
    } else $('bubble').style.display = 'none';
    if (bubbleT <= 0) $('bubble').style.display = 'none';
  }
}

// ================= 結局 =================
function aliveText() {
  const m = Math.floor(S.t / GAME_SECONDS * 420);
  return `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
}
async function endGame(kind) {
  if (S.over) return;
  closeDemo(); C.on = false; document.body.classList.remove('playing'); restJoy(); endLook(); P.hiding = null; $('exTip').classList.add('hide'); $('bubble2').style.display = 'none'; S.over = true; camFocus = false; findTask = null; asking && asking.finish(-1); waits = [];
  cone.visible = false; $('warn').classList.remove('on');
  if (kind === 'dead') {
    P.collapsed = true; P.sitting = null;
    await sleep(900);
    H.yaw = faceToward(P.pos); say('欸你幹嘛……那你先幫我拿一下', 3);
  } else if (['hit', 'cry', 'out'].includes(kind)) {
    // 不演過場，直接出結局卡
  } else if (kind === 'mood') {
    say('你自己回家好了。', 3);
  } else {
    say('好啦，打烊了', 3);
  }
  if (!['hit', 'cry', 'out'].includes(kind)) await sleep(2600);
  showEnd(kind);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- 稱號與分享卡 ----------
const GAME_URL = 'https://17kuku.aiqkangber.com/shopping/'; // 換網址只改這裡
const lay = (p, i, x, z = 0) => p.arms[i].rotation.set(x, 0, z);
const stand = (p, x, z, ry, face = 0.2) => { p.g.position.set(x, 0, z); p.g.rotation.y = ry; setFace(p.face, face); };
const tired = p => { setFace(p.face, 0.1); const f = p.face; f.mouth.scale.set(0.95, 0.75, 1); f.mouth.position.y = -0.095; f.brows.forEach(b => { b.rotation.z = b.userData.e * -0.42; b.position.y = 0.066; }); f.eyes.forEach(e => { e.scale.y = 0.011; }); }; // 八字眉
const poseSit = p => { p.legs.forEach(l => { l.rotation.x = -1.45; }); p.root.position.y = -0.36; };
const bagAt = (g, k, x, y, z, rz = 0, s = 1) => { const b = new THREE.Group(); paperBag(BAG_COLORS[k % 8], b, k); b.position.set(x, y, z); b.rotation.z = rz; b.scale.setScalar(s); g.add(b); };
const emo = (g, e, x, y, s) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true, toneMapped: false, map: canvasTex(192, 192, c => { c.font = '150px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(e, 96, 104); }) })); m.scale.set(s, s, 1); m.position.set(x, y, 0.6); g.add(m); };
const benchAt = (g, x, z) => { box(1.5, 0.07, 0.42, '#9a6238', x, 0.42, z, g); box(1.5, 0.3, 0.05, '#9a6238', x, 0.78, z - 0.24, g); for (const e of [-1, 1]) box(0.06, 0.4, 0.38, '#2b2b30', x + e * 0.62, 0.2, z, g); };
// ok：達成條件　quip：卡片上那句　her：她頭上的對話框　pose：擺姿勢
const TITLES = [
  { k: 'win', n: '陪逛倖存者', c: '#ffcf3f', hint: '撐到 21:00 打烊', end: 'win', quip: () => '逛了 7 小時，撐到商場打烊', her: '下週六再來一次',
    pose(a, b, g) { stand(a, -0.42, 0, 0.15, 0.62); tired(a); a.head.rotation.set(0.25, 0, 0.18); lay(a, 0, 0.05, -0.12); lay(a, 1, 0.05, 0.12); bagAt(a.root, 0, -0.32, 0.62, 0.05); bagAt(a.root, 1, 0.32, 0.62, 0.05); stand(b, 0.46, 0.05, -0.2, 0); lay(b, 0, -2.7, -0.3); lay(b, 1, -2.7, 0.3); } },
  { k: 'dead', n: '陪逛陣亡', c: '#8d93a8', hint: '把體力走到歸零', end: 'dead', quip: () => `逛了 ${aliveText()}，倒在${S.place2}`, her: '那你先幫我拿一下',
    pose(a, b, g) { a.g.position.set(0.72, 0.19, 0.5); a.g.rotation.set(0, 0, Math.PI / 2); a.root.rotation.y = 0.35; tired(a); a.face.eyes.forEach(e => { e.scale.y = 0.004; }); lay(a, 0, -0.5, -0.5); lay(a, 1, 0.3, 0.7); stand(b, 0.4, -0.35, -0.25, 0.42); b.head.rotation.x = 0.3; lay(b, 0, -1.25, -0.1); lay(b, 1, 0, 0.35); bagAt(b.root, 2, -0.24, 1.18, 0.62); bagAt(g, 0, -0.72, 0.2, 0.05, 0.05); bagAt(g, 1, -0.4, 0.2, -0.15, -0.05); } },
  { k: 'lostbf', n: '走失男友', c: '#6fb7e8', hint: '讓她氣到自己走掉', end: 'mood', quip: () => '服務台廣播：請家屬來領回', her: '他自己會找路',
    pose(a, b, g) { stand(a, -0.42, 0.25, 0.25, 0.75); tired(a); a.head.rotation.x = 0.12; lay(a, 0, -0.95, 0.35); lay(a, 1, -0.95, -0.35); bagAt(a.root, 0, -0.13, 1.05, 0.5, 0.08); bagAt(a.root, 4, 0.15, 1.05, 0.52, -0.08); stand(b, 0.85, -2.6, 2.75, 0.8); b.legs[0].rotation.x = 0.45; b.legs[1].rotation.x = -0.45; lay(b, 0, -0.4); lay(b, 1, 0.4); } },
  { k: 'hit', n: '該冷靜的人', c: '#d8cfbe', hint: '吵架時選了不該選的', end: 'hit', quip: () => '動手就輸了，她不會回來了',
    pose(a, b, g) { b.g.visible = false; benchAt(g, 0, -0.1); stand(a, 0, 0.02, 0.2, 0.7); tired(a); poseSit(a); a.head.rotation.x = 0.4; a.root.rotation.x = 0.1; lay(a, 0, -0.75, 0.3); lay(a, 1, -0.75, -0.3); } },
  { k: 'ex', n: '前女友還記得他', c: '#f58a5b', hint: '被前女友認出來', ok: s => s.ex, quip: () => `他說：「${S.exLine || '我沒看到她'}」`, her: '她誰？',
    pose(a, b, g, x) { stand(a, 0, 0.1, -0.1, 0.55); tired(a); a.head.rotation.y = 0.5; lay(a, 0, 0, -0.15); lay(a, 1, -2.5, -0.55); bagAt(a.root, 0, -0.34, 0.62, 0.05); stand(b, 0.72, 0, -0.75, 1); lay(b, 0, -0.9, 0.55); lay(b, 1, -0.9, -0.55); x.g.visible = true; stand(x, -0.85, -0.25, 0.7, 0); lay(x, 0, -2.75, -0.3); lay(x, 1, 0, 0.1); } },
  { k: 'claw', n: '老闆看不下去', c: '#b48cf2', hint: '夾娃娃夾到老闆出手', ok: s => s.clawPity, quip: () => `夾了 ${CLAW_MAX} 次沒中，老闆直接拿給他`, her: '……謝謝老闆',
    pose(a, b, g) { const m = new THREE.Group(); clawCabinet(m, '#ff7fae', 1); m.position.set(-0.42, 0, -1.35); m.scale.setScalar(0.86); g.add(m); stand(a, -0.45, 0.35, 0.2, 0.1); lay(a, 0, -1.35, 0.35); lay(a, 1, -1.35, -0.35); const t = mesh(toyGeoOf(2, 0), toyMat, 0, 1.33, 0.56, a.root); t.scale.setScalar(1.9); stand(b, 0.62, 0.25, -0.4, 0.5); lay(b, 0, -0.9, 0.55); lay(b, 1, -0.9, -0.55); } },
  { k: 'drink', n: '人肉點餐機', c: '#7fd0a0', hint: '她要的飲料一個字都沒買錯', ok: s => s.drink, quip: () => `「${S.stats.drink || '大杯珍珠鮮奶茶半糖少冰'}」一字不差`, her: '你居然背得起來',
    pose(a, b, g) { const cup = p => { const c = new THREE.Group(); cyl(0.062, 0.047, 0.2, mat('#c69a6b', 0.25), 0, 0, 0, c); cyl(0.065, 0.065, 0.014, mat('#ffffff', 0.4), 0, 0.105, 0, c); cyl(0.009, 0.009, 0.16, mat('#e2574c', 0.5), 0, 0.18, 0, c, 8); c.scale.setScalar(1.7); p.add(c); return c; }; stand(a, -0.4, 0.1, 0.35, 0); lay(a, 0, 0, -0.1); lay(a, 1, -1.5, 0); cup(a.root).position.set(0.24, 1.55, 0.6); stand(b, 0.48, 0, -0.35, 0); lay(b, 0, -1.75, 0.28); lay(b, 1, -1.75, -0.28); } },
  { k: 'fight', n: '嘴砲冠軍', c: '#ff6b81', hint: '跟她吵架吵贏', ok: s => s.fightWon, quip: () => '跟女友吵架，吵贏了（暫時）', her: '好啦，不跟你吵了',
    pose(a, b, g) { stand(a, -0.45, 0.1, 0.45, 0); lay(a, 0, -2.95, -0.25); lay(a, 1, -2.95, 0.25); stand(b, 0.5, 0, 0.45, 0.85); b.head.rotation.y = 0.35; lay(b, 0, -0.9, 0.55); lay(b, 1, -0.9, -0.55); } },
  { k: 'hanger', n: '人形衣架', c: '#5fc9c4', hint: '同時拿 10 個袋子', ok: () => S.maxBags >= 10, quip: () => `身上 ${Math.max(10, S.maxBags)} 個袋子，她兩手空空`, her: '還有一間',
    pose(a, b, g) { stand(a, -0.35, 0.1, 0.1, 0.7); tired(a); lay(a, 0, 0, -1.42); lay(a, 1, 0, 1.42); [-0.72, -0.48, 0.48, 0.72].forEach((x, k) => bagAt(a.root, k, x, 1.13, 0.06, (k % 2 ? 1 : -1) * 0.05, 0.85)); bagAt(a.root, 4, 0, 1.05, 0.3); bagAt(a.root, 5, 0, 2.08, 0, 0.12, 0.9); bagAt(g, 6, -0.95, 0.2, 0.25, 0.05); bagAt(g, 7, 0.22, 0.2, 0.5, -0.05); stand(b, 0.78, -0.1, -0.35, 0.05); lay(b, 0, -2.3, -0.2); lay(b, 1, 0, 0.35); } },
  { k: 'lip', n: '色號盲', c: '#ff9ec4', hint: '口紅色號搞錯兩次', ok: s => s.lipWrong >= 2, quip: () => '他說這兩支顏色一樣', her: '哪裡一樣？',
    pose(a, b, g) { stand(a, -0.45, 0, 0.3, 0.5); tired(a); a.head.rotation.z = 0.2; lay(a, 0, -0.9, -0.75); lay(a, 1, -0.9, 0.75); stand(b, 0.45, 0.15, -0.15, 1); lay(b, 0, -1.55, -0.12); lay(b, 1, -1.55, 0.12); [['#c2183c', -0.25], ['#d0304a', 0.25]].forEach(([c, x]) => { cyl(0.05, 0.05, 0.2, GOLD(), x, 1.52, 0.58, b.root); cyl(0.036, 0.042, 0.16, mat(c, 0.4), x, 1.69, 0.58, b.root); }); } },
  { k: 'lazy', n: '偷懶慣犯', c: '#ffb35c', hint: '偷坐或滑手機被抓兩次', ok: s => s.caught >= 2, quip: () => `偷懶被抓 ${Math.max(2, S.stats.caught)} 次，還說在看時間`, her: '你又坐下了？',
    pose(a, b, g) { benchAt(g, -0.3, 0.1); stand(a, -0.4, 0.22, 0.25, 0.1); poseSit(a); a.head.rotation.x = 0.3; lay(a, 0, -1.0, 0.25); lay(a, 1, -1.0, -0.25); box(0.12, 0.21, 0.03, '#222', 0, 1.16, 0.48, a.root).rotation.x = -0.5; bagAt(g, 1, 0.22, 0.65, 0.12, -0.08); stand(b, 0.72, -0.3, -0.7, 1); lay(b, 0, -1.5, 0.1); lay(b, 1, 0, 0.6); b.root.rotation.x = 0.1; } },
  { k: 'smile', n: '假笑大師', c: '#ffe066', hint: '一整局沒說錯半句話', ok: s => s.wrong === 0 && s.right >= 3, quip: () => '一句話都沒說錯，臉已經僵了', her: '你今天很乖喔',
    pose(a, b, g) { stand(a, -0.36, 0.25, 0.1, 0); a.face.mouth.scale.set(1.75, -1.9, 1.2); a.face.eyes.forEach(e => { e.scale.y = 0.02; }); lay(a, 0, -2.1, -0.7); lay(a, 1, 0, 0.12); bagAt(a.root, 0, 0.32, 0.62, 0.05); stand(b, 0.45, 0, -0.35, 0.05); lay(b, 0, 0, -0.1); lay(b, 1, -0.3, 0.2); } },
  // ---- 新結局 ----
  { k: 'model', n: '模範男友', c: '#9fe0a0', hint: '撐到打烊，她的怒氣還在 20 以下', end: 'win', ok: () => S.mood >= 80, quip: () => '打烊了，她居然沒生氣', her: '我媽想見你',
    pose(a, b, g) { stand(a, -0.3, 0, 0.1, 0); lay(a, 0, 0, -0.12); lay(a, 1, 0, 0.16); bagAt(a.root, 0, -0.33, 0.62, 0.05); stand(b, 0.28, 0.02, -0.25, 0); b.head.rotation.z = 0.2; lay(b, 0, -0.75, 0.5); lay(b, 1, -0.75, -0.3); emo(g, '❤️', -0.85, 1.85, 0.34); emo(g, '❤️', 0.95, 1.35, 0.24); emo(g, '❤️', -0.95, 1.25, 0.2); } },
  { k: 'cold', n: '冷戰回家', c: '#a9bccf', hint: '撐到打烊，但她的怒氣超過 65', end: 'win', ok: () => S.mood <= 35, quip: () => '走到停車場，兩個人一句話都沒講', her: '沒事',
    pose(a, b, g) { stand(a, -0.42, 0, -0.75); tired(a); a.head.rotation.x = 0.2; lay(a, 0, 0.05, -0.12); lay(a, 1, 0.05, 0.12); bagAt(a.root, 0, -0.32, 0.62, 0.05); bagAt(a.root, 1, 0.32, 0.62, 0.05); stand(b, 0.5, 0, 0.7, 0.95); lay(b, 0, -0.9, 0.55); lay(b, 1, -0.9, -0.55); emo(g, '❄️', 0.02, 1.75, 0.34); emo(g, '❄️', -0.95, 1.5, 0.22); emo(g, '❄️', 1.0, 1.0, 0.22); } },
  { k: 'almost', n: '倒在打烊前', c: '#8fa0d8', hint: '撐過 20:00，才把體力走光', end: 'dead', ok: () => S.t >= GAME_SECONDS * 6 / 7, quip: () => '再撐一下就打烊了，他沒撐到', her: '就差一間欸',
    pose(a, b, g) { a.g.position.set(-0.45, 0, 0.3); a.g.rotation.y = 0.75; tired(a); a.root.position.y = -0.72; a.legs.forEach(l => { l.rotation.x = 1.5; }); a.head.rotation.x = -0.15; lay(a, 0, 0.1, -0.15); lay(a, 1, -2.2, 0.1); bagAt(g, 0, -0.95, 0.2, 0.35, 0.05); bagAt(g, 1, 0.02, 0.2, 0.55, -0.06); stand(b, 0.55, -0.15, -0.3, 0.1); lay(b, 0, 0, -0.25); lay(b, 1, -1.5, 0.75); } },
  { k: 'quick', n: '光速分手', c: '#ffab91', hint: '16:00 以前就把她氣走', end: 'mood', ok: () => S.t <= GAME_SECONDS * 2 / 7, quip: () => `逛了 ${aliveText()}，她就走了`, her: '我叫好車了',
    pose(a, b, g) { stand(a, -0.6, 0, 0.6); tired(a); lay(a, 0, 0, -0.12); lay(a, 1, -1.45, 0.1); stand(b, 0.35, 0.1, 0.5, 0.95); b.head.rotation.y = -0.3; lay(b, 0, -2.5, -0.3); lay(b, 1, -0.6, 0.3); emo(g, '🚕', 0.98, 0.42, 0.75); } },
  { k: 'cry', n: '吵贏了，女友沒了', c: '#9db8ff', hint: '吵架每一句都秒回，而且句句嘴到', end: 'cry', quip: () => '吵架全勝，她打給她媽了', her: '媽……他兇我',
    pose(a, b, g) { stand(a, -0.48, 0.1, 0.35, 0.3); a.face.mouth.scale.set(0.7, 0.35, 1); lay(a, 0, -2.6, -0.45); lay(a, 1, -2.6, 0.45); stand(b, 0.5, 0.05, 0.35); tired(b); b.head.rotation.set(0.22, 0.1, 0.12); lay(b, 0, -0.35, 0.1); lay(b, 1, -2.35, -0.12); emo(g, '💧', 0.42, 1.66, 0.13); emo(g, '💧', 0.6, 1.62, 0.13); emo(g, '💧', 0.43, 1.44, 0.1); } },
  { k: 'out', n: '被請出商場', c: '#8cc3d6', hint: `跟她吵滿 7 輪，還是沒分出勝負`, end: 'out', quip: () => '吵了 7 輪，圍觀的人比特賣還多', her: '兩位，去外面吵',
    pose(a, b, g) { const p = makeGuard(); g.add(p.g); stand(p, 0, 0.35, 0, 0.55); p.arms[0].rotation.set(-0.2, 0, -1.25); p.arms[1].rotation.set(-0.2, 0, 1.25); stand(a, -0.8, -0.1, -0.2, 0.8); a.head.rotation.y = 0.45; lay(a, 0, 0, -0.15); lay(a, 1, 0, 0.12); bagAt(a.root, 0, -0.34, 0.62, 0.05); stand(b, 0.8, -0.1, 0.2, 0.95); b.head.rotation.y = -0.45; lay(b, 0, 0, -0.12); lay(b, 1, -0.5, 0.45); return p; } },
  // ---- 新成就 ----
  { k: 'plant', n: '盆栽人', c: '#8bcf7a', hint: '躲在盆栽後面，沒被前女友發現', ok: s => s.hid, quip: () => '前女友走過去了，他還蹲著', her: '這盆栽剛剛在動？',
    pose(a, b, g, x) { b.g.visible = false; stand(a, -0.42, -0.15, 0.35, 0.15); a.root.position.y = -0.55; a.legs.forEach(l => { l.rotation.x = -1.2; }); a.head.rotation.y = 0.2; lay(a, 0, -0.6, 0.2); lay(a, 1, -0.6, -0.2); cyl(0.34, 0.26, 0.5, mat('#3b3a3c', 0.4), -0.42, 0.25, 0.5, g, 28); for (let k = 0; k < 9; k++) { const f = (k - 4) * 0.2, l = mesh(toyUnit, mat(k % 2 ? '#3f8f4a' : '#57ab5a', 0.8), -0.42 + Math.sin(f) * 0.42, 0.78 + Math.cos(f) * 0.16, 0.5 + (k % 2) * 0.08, g); l.scale.set(0.055, 0.3, 0.03); l.rotation.z = -f * 1.1; } x.g.visible = true; stand(x, 0.6, -0.1, -0.65, 0.42); lay(x, 0, -0.9, 0.5); lay(x, 1, 0, 0.12); return x; } },
  { k: 'oneshot', n: '一夾入魂', c: '#86c5ff', hint: '夾娃娃第一次就夾到她要的', ok: s => s.oneShot, quip: () => '一次就中，老闆的臉都綠了', her: '欸你也太會',
    pose(a, b, g) { const m = new THREE.Group(); clawCabinet(m, '#ffc93c', 3); m.position.set(-0.42, 0, -1.35); m.scale.setScalar(0.86); g.add(m); stand(a, -0.42, 0.35, 0.15, 0); lay(a, 0, -2.85, 0.1); lay(a, 1, -2.85, -0.1); const t = mesh(toyGeoOf(0, 1), toyMat, 0, 2.12, 0.18, a.root); t.scale.setScalar(1.9); stand(b, 0.6, 0.25, -0.35, 0); lay(b, 0, -1.75, 0.28); lay(b, 1, -1.75, -0.28); } },
  { k: 'seat', n: '美食街戰神', c: '#ff9f4a', hint: '餐還沒好就搶到位子', ok: s => s.seat, quip: () => '餐還沒好，位子已經搶到了', her: '你居然搶得到',
    pose(a, b, g) { stand(a, -0.4, -0.3, 0.2, 0); poseSit(a); lay(a, 0, -2.7, -0.35); lay(a, 1, -2.7, 0.35); box(0.42, 0.05, 0.4, '#e2703a', -0.4, 0.44, -0.32, g); cyl(0.42, 0.42, 0.05, mat('#f4efe6', 0.5), -0.4, 0.74, 0.3, g, 36); cyl(0.04, 0.04, 0.72, mat('#2b2b30'), -0.4, 0.37, 0.3, g); cyl(0.24, 0.24, 0.03, mat('#2b2b30'), -0.4, 0.02, 0.3, g); stand(b, 0.55, 0, -0.35, 0); lay(b, 0, -1.2, 0.05); lay(b, 1, -1.2, -0.05); box(0.56, 0.03, 0.36, '#d8432f', 0, 1.2, 0.62, b.root); for (const e of [-0.13, 0.13]) cyl(0.09, 0.06, 0.08, mat('#ffffff', 0.4), e, 1.26, 0.62, b.root); } },
  { k: 'takeout', n: '站著吃的人', c: '#d3bd98', hint: '美食街沒搶到位子', ok: s => s.takeout, quip: () => '找了半天沒位子，站在走廊吃', her: '湯都涼了',
    pose(a, b, g) { const bowl = p => { cyl(0.13, 0.08, 0.11, mat('#ffffff', 0.4), 0, 1.26, 0.46, p.root); cyl(0.115, 0.115, 0.01, mat('#d99a4e', 0.5), 0, 1.31, 0.46, p.root); lay(p, 0, -1.2, 0.35); lay(p, 1, -1.2, -0.35); }; stand(a, -0.42, 0.1, 0.25); tired(a); bowl(a); bagAt(g, 0, -0.92, 0.2, 0.25, 0.05); stand(b, 0.42, 0.05, -0.25, 0.8); bowl(b); } },
  { k: 'dog', n: '輸給一隻狗', c: '#ffe08a', hint: '讓她在路上看到 3 次狗', ok: s => s.dogs >= 3, quip: () => `她對狗笑了 ${Math.max(3, S.stats.dogs || 0)} 次，對他 0 次`, her: '欸狗狗！',
    pose(a, b, g) { stand(a, -0.68, -0.15, 0.55); tired(a); a.head.rotation.y = 0.25; lay(a, 0, 0, -0.12); lay(a, 1, 0, 0.12); bagAt(a.root, 0, -0.32, 0.62, 0.05); const d = makeDog('shiba'); g.add(d.g); d.g.position.set(0.02, 0, 0.45); d.g.rotation.y = 0.6; d.g.scale.setScalar(1.35); stand(b, 0.62, 0.1, -0.7, 0); b.root.position.y = -0.4; b.legs.forEach(l => { l.rotation.x = -1; }); lay(b, 0, -1.2, 0.05); lay(b, 1, -1.2, -0.05); emo(g, '❤️', 0.15, 1.05, 0.24); } },
  { k: 'sweat', n: '手汗王', c: '#8ee0e6', hint: '牽手牽到她自己放開', ok: s => s.sweat, quip: () => '難得牽手，牽到她受不了', her: '你手好多汗',
    pose(a, b, g) { stand(a, -0.38, 0, 0.1, 0); a.face.mouth.scale.y = -0.8; lay(a, 0, 0, -0.12); lay(a, 1, 0, 0.2); stand(b, 0.38, 0, -0.1, 0.6); lay(b, 0, 0, -0.2); lay(b, 1, -0.5, 0.5); emo(g, '💦', 0.0, 1.05, 0.34); emo(g, '💧', -0.12, 0.62, 0.16); emo(g, '💧', 0.12, 0.5, 0.14); } },
  { k: 'block', n: '試玩機之王', c: '#7aa9ff', hint: '在 3C 店把方塊疊到 10 層', ok: () => G.best >= 10, quip: () => `在 3C 店疊了 ${Math.max(10, G.best)} 層，忘了有女友`, her: '你乾脆住這裡',
    pose(a, b, g) { stand(a, -0.68, 0.1, 0.55, 0); lay(a, 0, -2.75, -0.2); lay(a, 1, -2.2, 0.1); for (let k = 0; k < 10; k++) box(0.42 - k * 0.018, 0.17, 0.42 - k * 0.018, '#' + new THREE.Color().setHSL(((200 + k * 30) % 360) / 360, 0.75, 0.6).getHexString(), -0.04 + Math.sin(k * 2.1) * 0.035, 0.09 + k * 0.176, 0.1, g); stand(b, 0.68, -0.1, -0.35, 0.95); lay(b, 0, -0.9, 0.55); lay(b, 1, -0.9, -0.55); } },
  { k: 'swing', n: '甩袋高手', c: '#f79a8a', hint: '走太快，把袋子甩掉兩次', ok: s => s.swing >= 2, quip: () => `袋子甩飛 ${Math.max(2, S.stats.swing || 0)} 次，裡面有她的香水`, her: '那是玻璃的！',
    pose(a, b, g) { stand(a, -0.42, 0.1, 0.8); tired(a); a.root.rotation.x = 0.2; a.legs[0].rotation.x = -0.75; a.legs[1].rotation.x = 0.7; lay(a, 0, 1.0, -0.2); lay(a, 1, -1.6, 0.4); bagAt(g, 0, -0.98, 1.5, 0.2, 0.7); bagAt(g, 1, -0.62, 2.02, -0.2, -0.5, 0.9); bagAt(g, 2, 0.12, 0.72, 0.4, -0.9); stand(b, 0.68, -0.1, -0.4, 0.75); b.face.mouth.scale.set(0.8, 1.3, 1); lay(b, 0, -2.5, 0.35); lay(b, 1, -2.5, -0.35); } },
];
const ENDINGS = ['win', 'model', 'cold', 'dead', 'almost', 'lostbf', 'quick', 'cry', 'out', 'hit'].map(k => TITLES.find(t => t.k === k));
const FEATS = TITLES.filter(t => !ENDINGS.includes(t));
const SAVE = 'pg-cards'; // { 卡片代號: 那一局的成績 }，之後在成就紀錄可以重畫
const loadCards = () => { try { return JSON.parse(localStorage.getItem(SAVE)) || {}; } catch { return {}; } };
const countText = () => { const g = loadCards(); return `${TITLES.filter(t => g[t.k]).length}/${TITLES.length}`; };
function cardInfo(t, kind) { // 這局的成績，存下來重畫卡片用
  const m = 14 * 60 + Math.min(420, Math.floor(S.t / GAME_SECONDS * 420)), clock = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  return { q: t.quip(), c: { win: '撐到打烊', dead: `${clock} 倒下`, mood: `${clock} 她先走了`, hit: `${clock} 結束`, cry: `${clock} 她回家了`, out: `${clock} 被請出去` }[kind],
    s: t.k === 'hit' ? '遊戲可以重來，現實不行。保護專線 113' : `最多提 ${S.maxBags} 袋・說錯話 ${S.stats.wrong} 次・偷懶被抓 ${S.stats.caught} 次` };
}
function settle(kind) { // 一局一張結局卡，成就可以好幾張
  const old = loadCards(), place = (shopContaining(P.pos) || {}).name; S.place2 = place ? `「${place}」` : '走廊上';
  const end = kind === 'hit' ? TITLES.find(t => t.k === 'hit') : ENDINGS.find(t => t.end === kind && t.ok && t.ok(S.stats)) || ENDINGS.find(t => t.end === kind);
  const list = [end, ...FEATS.filter(t => t.ok(S.stats))].map(t => ({ t, info: cardInfo(t, kind), isNew: !old[t.k] }));
  for (const x of list) old[x.t.k] = x.info;
  try { localStorage.setItem(SAVE, JSON.stringify(old)); } catch { /* 無痕模式存不了就算了 */ }
  return list;
}
function drawCard(t, info) { // 1080×1350：底色 → 3D 擺拍 → 字
  const W = 1080, Hh = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d'), fam = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
  // 3D
  const sc = new THREE.Scene(); sc.environment = scene.environment; sc.environmentIntensity = 0.5;
  const bg = sc.background = canvasTex(W, Hh, c => {
    c.fillStyle = t.c; c.fillRect(0, 0, W, Hh); c.fillStyle = '#fff'; c.globalAlpha = 0.2;
    for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; c.beginPath(); c.moveTo(W / 2, 760); c.lineTo(W / 2 + Math.cos(a) * 1600, 760 + Math.sin(a) * 1600); c.lineTo(W / 2 + Math.cos(a + 0.157) * 1600, 760 + Math.sin(a + 0.157) * 1600); c.fill(); }
  });
  const a = makePerson({ shirt: '#5b7fb5', pants: '#3a3f55', skin: '#f2c7a0', hair: '#222' }), b = makePerson({ shirt: '#ff8fab', pants: '#fff1c9', skin: '#f6d0b0', hair: '#4a2a1c', female: true });
  const x = makePerson({ female: true, shirt: '#f2b632', pants: '#2b2b30', skin: '#f4d4b8', hair: '#8a5228' }); x.g.visible = false;
  const grp = new THREE.Group(); sc.add(grp, a.g, b.g, x.g, new THREE.HemisphereLight('#ffffff', '#b8a08c', 0.9));
  const talker = t.pose(a, b, grp, x) || b; // 對話框在誰頭上
  const l = new THREE.DirectionalLight('#fff3e0', 2.2); l.position.set(-2.5, 5, 4); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); Object.assign(l.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 }); l.shadow.normalBias = 0.02; sc.add(l);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.25 })); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; sc.add(fl);
  const cam = new THREE.PerspectiveCamera(26, W / Hh, 0.1, 40); cam.position.set(0, 1.5, 9.1); cam.lookAt(0, 1.24, 0);
  const pr = renderer.getPixelRatio();
  renderer.setPixelRatio(1); renderer.setSize(W, Hh, false); renderer.render(sc, cam);
  g.drawImage(renderer.domElement, 0, 0, W, Hh);
  renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight); bg.dispose(); l.shadow.map && l.shadow.map.dispose(); grp.traverse(o => { if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } });
  // 字：太長就縮
  const text = (s, px, y, size, color, { max = 960, w = 900, line = 0, align = 'center' } = {}) => {
    do { g.font = `${w} ${size}px ${fam}`; } while (g.measureText(s).width > max && (size -= 2) > 20);
    g.textAlign = align; g.lineJoin = 'round';
    if (line) { g.strokeStyle = '#222'; g.lineWidth = line; g.strokeText(s, px, y); }
    g.fillStyle = color; g.fillText(s, px, y);
  };
  const pill = (px, py, w, h, r, fill, lw = 0) => { g.beginPath(); g.roundRect(px, py, w, h, r); g.fillStyle = fill; g.fill(); if (lw) { g.strokeStyle = '#222'; g.lineWidth = lw; g.stroke(); } };
  text('陪逛模擬器', 60, 98, 40, '#222', { align: 'left' });
  text(info.c, 1020, 98, 40, '#222', { align: 'right' });
  text(t.n, W / 2, 270, 170, '#fff', { max: 940, line: 30 });
  if (t.her) { // 她的對話框
    const w0 = talker; w0.g.updateMatrixWorld(true); cam.updateMatrixWorld(); const v = w0.head.localToWorld(new THREE.Vector3(0, 0.22, 0)).project(cam);
    g.font = `900 46px ${fam}`; const s = t.her, w = g.measureText(s).width + 64, cx = (v.x + 1) / 2 * W, cy = Math.max(395, (1 - v.y) / 2 * Hh - 84), px = Math.min(cx - w / 2, 1030 - w);
    pill(px, cy - 52, w, 88, 44, '#fff', 7);
    g.beginPath(); g.moveTo(cx - 24, cy + 33); g.lineTo(cx, cy + 66); g.lineTo(cx + 20, cy + 33); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 7; g.strokeStyle = '#222'; g.stroke(); g.fillRect(cx - 21, cy + 24, 38, 10);
    text(s, px + w / 2, cy + 9, 46, '#222');
  }
  // 下方成績
  pill(40, 1100, 1000, 215, 34, '#fff', 8);
  text(info.q, W / 2, 1172, 52, '#222', { max: 930 });
  text(info.s, W / 2, 1230, 34, '#c0395f', { max: 930, w: 800 });
  text(GAME_URL.replace(/^https:\/\/|\/$/g, ''), W / 2, 1286, 30, '#666', { w: 700 });
  return cv;
}
let shareFile = null, shareText = '', saveUrl = '', cardSeq = 0;
function shareMsg(s) { $('endMsg').textContent = s; }
async function doShare() { // 手機跳分享選單；電腦把圖複製起來
  if (!shareFile) return;
  if (isPhone && navigator.canShare && navigator.canShare({ files: [shareFile] })) {
    try { await navigator.share({ files: [shareFile], text: shareText }); } catch (e) { if (e.name !== 'AbortError') shareMsg('分享沒成功，長按圖片存起來再發'); }
    return;
  }
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': shareFile })]); shareMsg('圖片複製好了，去脆或 IG 貼上'); }
  catch { shareMsg(isPhone ? '長按圖片就能存起來' : '這個瀏覽器不能複製，按「存圖」'); }
}
async function showCard(t, info) { // 換大圖，順便把要分享的檔案備好
  const seq = ++cardSeq, cv = drawCard(t, info); shareFile = null;
  $('cardImg').src = cv.toDataURL('image/png'); $('cardImg').alt = `${t.n}：${info.q}`; shareMsg('');
  const blob = await new Promise(r => cv.toBlob(r, 'image/png')); if (seq !== cardSeq) return;
  shareFile = new File([blob], `陪逛模擬器-${t.n}.png`, { type: 'image/png' });
  shareText = `我在《陪逛模擬器》拿到「${t.n}」\n${GAME_URL}`;
  URL.revokeObjectURL(saveUrl); $('save').href = saveUrl = URL.createObjectURL(blob); $('save').download = shareFile.name;
}
function openCards(list, viewing) { // viewing：從成就紀錄點進來看的
  $('end').classList.toggle('viewing', !!viewing);
  $('endCount').textContent = viewing ? list[0].t.n : list.length > 1 ? `這局拿到 ${list.length} 張` : '這局的結局';
  $('endList').replaceChildren(...(viewing ? [] : list.map((x, i) => {
    const b = document.createElement('button'); b.style.background = x.t.c; b.className = i ? '' : 'now';
    b.innerHTML = `<i>${i ? '成就' : '結局'}</i>${x.t.n}${x.isNew ? '<em>新</em>' : ''}`;
    b.onclick = () => { [...$('endList').children].forEach(e => e.classList.toggle('now', e === b)); showCard(x.t, x.info); }; return b;
  })));
  $('toBook').textContent = viewing ? '返回' : `成就紀錄 ${countText()}`;
  $('end').classList.remove('hide'); return showCard(list[0].t, list[0].info);
}
const showEnd = kind => openCards(roundCards = settle(kind));
const thumbs = {};
let bookSeq = 0;
async function openBook() {
  const got = loadCards(), seq = ++bookSeq, todo = [];
  $('end').classList.add('hide'); $('book').classList.remove('hide');
  $('bookN').textContent = `${countText()} 張`;
  for (const [id, list, name] of [['bookEnd', ENDINGS, '結局'], ['bookFeat', FEATS, '成就']]) {
    $(id + 'T').textContent = `${name} ${list.filter(t => got[t.k]).length}/${list.length}`;
    $(id).replaceChildren(...list.map(t => {
      const b = document.createElement('button'), info = got[t.k];
      if (!info) { b.className = 'lock'; b.disabled = true; b.innerHTML = `<b>？</b><span>${t.hint}</span>`; return b; }
      b.style.background = t.c; b.setAttribute('aria-label', t.n); b.onclick = () => openCards([{ t, info }], true); todo.push([b, t, info]); return b;
    }));
  }
  for (const [b, t, info] of todo) { // 縮圖一張一張畫，不要卡住畫面
    const key = t.k + JSON.stringify(info);
    if (!thumbs[key]) { await new Promise(r => setTimeout(r, 30)); if (seq !== bookSeq) return; const c = thumbs[key] = document.createElement('canvas'); c.width = 324; c.height = 405; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(drawCard(t, info), 0, 0, 324, 405); }
    b.replaceChildren(thumbs[key]);
  }
}
function closeBook() { bookSeq++; $('book').classList.add('hide'); if (roundCards) openCards(roundCards); }
let roundCards = null; // 這局拿到的，看完成就紀錄要回得來
$('toBook').addEventListener('click', openBook);
$('bookBack').addEventListener('click', closeBook);

// ================= 主迴圈 =================
// ================= 嘴砲攻防戰 =================
// 每題三個回法：[文字, 等級(2 嘴到了／1 普通／0 踩雷), 她的反應]
const FIGHT = [
  ['你剛剛是不是在看別的女生', ['我在看出口', 2, '……出口在那邊'], ['哪有', 1, '你眼睛都轉過去了'], ['她先看我的', 0, '所以你有看']],
  ['你為什麼都不講話', ['我在等你講完', 2, '……我講完了'], ['有啊', 1, '「有啊」也算講話喔'], ['講了你又生氣', 0, '我現在就在生氣']],
  ['我沒有在生氣', ['那你笑一個', 2, '……哼'], ['好喔', 1, '好什麼好'], ['你明明就有', 0, '我說沒有就沒有']],
  ['算了，當我沒說', ['我聽到了，你說', 2, '……也沒什麼啦'], ['說什麼', 1, '你根本沒在聽'], ['好', 0, '你還真的當我沒說']],
  ['你自己想想你做錯什麼', ['全部', 2, '……知道就好'], ['走太慢？', 1, '不是這個'], ['給個提示', 0, '你當在猜謎喔']],
  ['你跟前女友也這樣逛嗎', ['誰？', 2, '……很會喔'], ['忘記了', 1, '忘記就是有'], ['她逛比較快', 0, '那你去找她啊']],
  ['你是不是覺得我很煩', ['煩的是停車費', 2, '……對欸幾點了'], ['不會啊', 1, '你停了一秒才講'], ['今天還好', 0, '今天？']],
  ['別人男友都會主動提', ['我手上這是什麼', 2, '……好啦有提'], ['我有提啊', 1, '我說「主動」'], ['那你跟他逛', 0, '好啊，我現在打給他']],
  ['你每次都這樣', ['每次都陪你啊', 2, '……這倒是真的'], ['哪樣', 1, '就是這樣'], ['你才每次', 0, '你再講一次']],
  ['你在笑什麼', ['你生氣很好笑', 2, '……不要逗我'], ['我沒有笑', 1, '嘴角有上去'], ['想到一個迷因', 0, '我在跟你講話欸']],
  ['我剛剛說了什麼', ['你說我最帥', 2, '……我才沒有'], ['買鞋的事', 1, '那是半小時前'], ['哪一句', 0, '每一句']],
  ['你選我還是選手機', ['手機沒你貴', 2, '……你什麼意思啦'], ['你啊', 1, '那你手機給我看'], ['剩 3% 了等一下', 0, '等一下？']],
  ['我變胖你怎麼不講', ['衣服縮水了', 2, '……我就說嘛'], ['沒有胖', 1, '你根本沒看'], ['我以為你知道', 0, '？？？']],
  ['這件跟家裡那件一樣嗎', ['家裡那件比較舊', 2, '……對，該買新的'], ['不一樣', 1, '哪裡不一樣'], ['你有八件一樣的', 0, '你有在數？']],
  ['你走路為什麼離那麼遠', ['後面風景比較好', 2, '……講什麼啦'], ['人很多', 1, '人哪裡多'], ['腳痠', 0, '我穿高跟鞋都沒喊']],
  ['我媽說的果然沒錯', ['她說我很帥那次？', 2, '……她是說有禮貌'], ['她說什麼', 1, '你不會想知道'], ['你媽又來了', 0, '你說我媽怎樣']],
];
const B = { on: false, t: 0, waits: [], n: 0, you: 100, her: 100, max: 100, ask: null, v: 0.9, lunge: [0, 0], shake: 0, talk: 0, deck: [] };
const bwait = sec => new Promise(r => B.waits.push({ t: B.t + sec, r }));
const vs = new THREE.Scene(); vs.environment = scene.environment; vs.environmentIntensity = scene.environmentIntensity;
vs.background = canvasTex(1024, 512, (g, w, h) => { // 斜切兩色＋放射線
  g.fillStyle = '#2f5fa8'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#d8325c'; g.beginPath(); g.moveTo(w * 0.57, 0); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(w * 0.43, h); g.fill();
  g.globalAlpha = 0.13; g.fillStyle = '#fff';
  for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2; g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.cos(a) * w, h / 2 + Math.sin(a) * w); g.lineTo(w / 2 + Math.cos(a + 0.1) * w, h / 2 + Math.sin(a + 0.1) * w); g.fill(); }
  g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.moveTo(w * 0.57, -5); g.lineTo(w * 0.43, h + 5); g.stroke();
});
const vsCam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
const vsMe = makePerson({ shirt: '#5b7fb5', pants: '#3a3f55', skin: '#f2c7a0', hair: '#222' });
const vsHer = makePerson({ shirt: '#ff8fab', pants: '#fff1c9', skin: '#f6d0b0', hair: '#4a2a1c', female: true });
vs.add(vsMe.g, vsHer.g, new THREE.HemisphereLight('#ffffff', '#c9b8b0', 1.1));
{ const l = new THREE.DirectionalLight('#fff', 1.6); l.position.set(0, 4, 5); vs.add(l); }
const vsVein = vein.clone(); vsVein.visible = true; vsHer.head.add(vsVein);

function vsBars() {
  $('vsYou').style.width = B.you + '%'; $('vsHer').style.width = B.her / B.max * 100 + '%';
}
function vsPop(text, side, cls) {
  const d = document.createElement('div'); d.className = `vsPop ${side} ${cls}`; d.textContent = text;
  $('vs').appendChild(d); setTimeout(() => d.remove(), 1100);
}
function vsHit(side, dmg, label) { // side：誰被打
  if (side === 'her') { B.her = Math.max(0, B.her - dmg); B.lunge[0] = 1; } else { B.you = Math.max(0, B.you - dmg); B.lunge[1] = 1; }
  B.shake = Math.min(1, dmg / 25); vsBars(); vsPop(`${label} -${dmg}`, side, side === 'her' ? 'good' : 'bad');
}
function vsAsk(opts, dur = 2, canHit = true, canBeg = false) { // 限時選一句，回傳 [選了哪個, 花了幾秒]
  return new Promise(res => {
    const w = $('vsOpts'); w.innerHTML = ''; const t0 = B.t;
    const done = i => { if (!B.ask) return; B.ask = null; [...w.children].forEach((b, k) => b.classList.add(k === (i === 'sorry' ? 4 : i) ? 'picked' : 'gone')); res([i, B.t - t0]); };
    opts.forEach((o, i) => {
      const b = document.createElement('button'); b.innerHTML = `<i>${i + 1}</i>${o[0]}`;
      b.onpointerdown = e => { e.stopPropagation(); done(i); }; w.appendChild(b);
    });
    const extra = (cls, html, val) => { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; b.onpointerdown = e => { e.stopPropagation(); done(val); }; w.appendChild(b); };
    if (canHit) extra('hit', '<i>4</i>扁她一頓', 3);
    if (canBeg) extra('beg', '<i>5</i>對不起，我錯了', 'sorry');
    B.ask = { t0, done, dur, n: opts.length + (canHit ? 1 : 0), beg: canBeg };
  });
}
// 選了動手：畫面直接切到影片。大愛「療癒果實」《超實用，不再為小事生氣｜證嚴上人》
const PREACH = '1IuDNUZ4YVE';
let preachFrame = null;
function loadPreach() { // 一開吵就先在背景載好，選了才能瞬間切過去
  const f = preachFrame = document.createElement('iframe');
  f.allow = 'autoplay; encrypted-media; fullscreen'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.src = `https://www.youtube-nocookie.com/embed/${PREACH}?enablejsapi=1&playsinline=1&rel=0&start=8&origin=${encodeURIComponent(location.origin)}`;
  $('preachBox').replaceChildren(f); $('preach').className = 'pre';
}
function dropPreach() { $('preach').className = 'hide'; $('preachBox').replaceChildren(); preachFrame = null; }
async function preach() {
  $('preach').className = '';
  let playing = false;
  const post = o => preachFrame.contentWindow.postMessage(JSON.stringify(o), '*');
  const onMsg = e => {
    if (e.source !== preachFrame.contentWindow) return;
    try { const m = JSON.parse(e.data); if (m.info && m.info.playerState === 1) playing = true; } catch { /* 不是播放器的訊息 */ }
  };
  addEventListener('message', onMsg);
  const play = () => { if (playing) return; post({ event: 'listening', id: 1, channel: 'widget' }); post({ event: 'command', func: 'playVideo', args: [] }); };
  play(); const timer = setInterval(play, 250);
  const b = $('calm'); b.disabled = true;
  for (let n = 8; n > 0; n--) { b.textContent = `先看完再說（${n}）`; await sleep(1000); }
  b.disabled = false; b.textContent = '我冷靜了';
  await new Promise(res => { b.onclick = res; });
  clearInterval(timer); removeEventListener('message', onMsg); dropPreach();
}
// 圍觀的人：後面一排剪影，顏色跟著背景走，越吵越多；警衛最後才出場
const vsCrowd = [1, -1, 2, -2, 3, -3, 4, -4].map((n, k) => {
  const p = makePerson({ female: k % 2 === 0, shirt: '#333', pants: '#333', skin: '#333', hair: '#333' });
  const m = new THREE.MeshBasicMaterial({ color: n > 0 ? '#a32148' : '#22477f', toneMapped: false, transparent: true, opacity: 0 });
  box(0.13, 0.22, 0.03, '#333', 0, -0.62, 0.08, p.arms[1]); p.arms[1].rotation.x = -2.1; if (k % 3 === 0) p.arms[0].rotation.x = -2.1;
  p.g.traverse(o => { if (o.isMesh) { o.material = m; o.castShadow = o.receiveShadow = false; } });
  p.g.position.set(n * 0.62, (k % 3) * 0.07, -3.4); p.g.visible = false; vs.add(p.g); return Object.assign(p, { m, n });
});
const vsFlash = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: canvasTex(128, 128, g => { const r = g.createRadialGradient(64, 64, 2, 64, 64, 62); r.addColorStop(0, '#fff'); r.addColorStop(0.25, 'rgba(255,255,255,.8)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }) })); vsFlash.visible = false; vs.add(vsFlash);
function makeGuard() {
  const p = makePerson({ shirt: '#26345e', pants: '#1d2440', skin: '#e3b48e', hair: '#241a16' });
  cyl(0.15, 0.16, 0.09, mat('#1d2440', 0.6), 0, 0.15, 0, p.head); box(0.2, 0.02, 0.1, '#111522', 0, 0.12, 0.16, p.head); box(0.06, 0.07, 0.01, '#ffd23f', 0.09, 1.3, 0.14, p.root); return p;
}
const vsGuard = makeGuard(); vsGuard.g.visible = false; vs.add(vsGuard.g);
const FIGHT_ROUNDS = 7; // 吵滿幾輪沒勝負，警衛來請人
function vsSay(text, cls, tag) { const e = $('vsLine'); e.textContent = text; if (tag) { const s = document.createElement('small'); s.textContent = tag; e.prepend(s); } e.className = cls; }
function closeFight() { $('vsBig').className = ''; $('vs').classList.add('hide'); document.body.classList.remove('fighting'); B.on = false; dropPreach(); }
async function vsSorry() { // 認錯：要說得出她最氣哪一件
  const real = topSins(), ans = real[0], rest = [...real.slice(1, 3), ...mix(Object.keys(GRUDGES).filter(k => !real.includes(k)))].slice(0, 2);
  vsSay('對不起，我錯了', 'you'); S.lastLine = '對不起，我錯了'; await bwait(1);
  vsSay('那你說，你錯在哪', 'her'); B.talk = 0.9; await bwait(0.9);
  const list = mix([ans, ...rest]), [i] = await vsAsk(list.map(k => [`我不該${GRUDGES[k].sorry}`]), 4, false);
  if (i >= 0) { S.lastLine = `我不該${GRUDGES[list[i]].sorry}`; vsSay(S.lastLine, 'you'); await bwait(0.9); }
  if (list[i] === ans) { sins[ans] = 0; B.v = 0.4; vsSay('……知道就好', 'her'); return true; }
  B.v = 1; B.talk = 1; vsHit('you', 45, '認錯人生');
  vsSay(i < 0 ? '你連錯在哪都不知道' : real.includes(list[i]) ? '那件我都忘了，現在更氣' : '等一下，你還做了這個？', 'her'); await bwait(1.7); return false;
}
async function startFight() {
  closeDemo(); loadPreach();
  B.on = true; B.t = 0; B.waits = []; B.n++; B.ask = null; B.cry = false;
  B.you = 100; B.max = B.her = 100 + (B.n - 1) * 25; B.v = 1;
  for (const k in keys) keys[k] = false; M.held.phone = M.held.smile = false;
  restJoy(); endLook();
  document.body.classList.add('fighting'); $('vs').classList.remove('hide');
  $('vsLine').className = ''; $('vsLine').textContent = ''; $('vsOpts').innerHTML = ''; $('vsBar').style.width = '0'; vsBars();
  B.crowd = 0; B.guard = 0; vsCrowd.forEach(p => { p.m.opacity = 0; p.g.visible = false; }); vsGuard.g.visible = false;
  $('vsBig').textContent = 'VS'; $('vsBig').className = 'slam';
  vsSay(B.n > 1 ? '她這次更難吵' : '先把她的火力扣光就贏', 'you');
  await bwait(B.n > 1 ? 1.4 : 2.2); $('vsBig').className = '';
  let round = 0, perfect = true, peace = false, begged = false;
  while (B.you > 0 && B.her > 0 && round < FIGHT_ROUNDS) {
    round++;
    B.crowd = [0, 0, 0, 2, 4, 6, 8, 8][round];
    if (round === FIGHT_ROUNDS - 1) vsPop('警衛走過來了', 'mid', 'bad');
    const old = topSins().find(k => !sinUsed.has(k)); let q, o; // 先翻舊帳，翻完才吵別的
    if (old) { sinUsed.add(old); q = GRUDGES[old].q; o = GRUDGES[old].o; }
    else { if (!B.deck.length) B.deck = mix([...FIGHT]); [q, ...o] = B.deck.pop(); }
    const opts = mix([...o]);
    $('vsOpts').innerHTML = ''; $('vsBar').style.width = '100%';
    vsSay(q, 'her', old && '翻舊帳'); B.talk = 1.1; B.v = Math.max(B.v, 0.75);
    await bwait(1.2); // 先聽她講完，再開始倒數
    const beg = !begged && B.you <= 50 && topSins().length > 0;
    const [i, sec] = await vsAsk(opts, 2, true, beg);
    if (i === 'sorry') { begged = true; perfect = false; if (await vsSorry()) { peace = true; break; } continue; }
    if (i < 0) { perfect = false; S.lastLine = '……'; vsHit('you', 18, '沒回話'); vsSay('你又不講話了', 'her'); B.talk = 0.8; await bwait(1.3); continue; }
    if (i === 3) { // 直接切影片，看完直接結束
      await preach(); closeFight(); S.lastLine = '我冷靜了'; return endGame('hit');
    }
    const [text, lv, back] = opts[i], quick = sec < 1.2; S.lastLine = text;
    if (lv < 2 || !quick) perfect = false;
    vsSay(text, 'you');
    await bwait(0.45);
    if (lv === 2) { vsHit('her', quick ? 36 : 26, quick ? '秒回' : '嘴到了'); B.v = 0.45; }
    else if (lv === 1) { vsHit('her', 8, '普通'); }
    else { vsHit('you', 25, '踩雷'); B.v = 1; }
    await bwait(0.5);
    vsSay(back, 'her'); B.talk = 0.8;
    if (lv === 1) vsHit('you', 7, '被回嗆');
    await bwait(1.2);
  }
  $('vsOpts').innerHTML = ''; $('vsBar').style.width = '0';
  const big = t => { $('vsBig').textContent = t; $('vsBig').className = 'slam word'; };
  if (peace) { // 認錯成功：不用分手，但她還有點氣
    big('和好了'); await bwait(1.8); closeFight(); S.stats.sorry = true;
    S.mood = 40; F.react = 0; say('下次再這樣你試試看', 2.8); toast('認錯成功　怒氣降到 60', 'good'); return;
  }
  if (B.you <= 0) { big('吵輸了'); vsSay('我自己逛', 'her'); B.v = 1; await bwait(2); closeFight(); return endGame('mood'); }
  if (B.her > 0) { B.guard = 0.01; vsSay('兩位，麻煩去外面吵', 'guard'); await bwait(3); closeFight(); return endGame('out'); }
  S.stats.fightWon = true; big('吵贏了');
  if (perfect) { B.cry = true; vsSay('…………', 'her'); await bwait(1.5); $('vsBig').className = ''; vsSay('媽……他兇我', 'her'); await bwait(2.4); closeFight(); return endGame('cry'); }
  vsSay('好啦，不跟你吵了', 'her'); B.v = 0.3; await bwait(2); closeFight();
  S.mood = 50; F.react = 0; say('走啦，繼續逛', 2.5); toast('吵贏了　怒氣降到 50', 'good');
}
function updateFight(dt) {
  B.t += dt;
  if (B.ask) {
    const p = (B.t - B.ask.t0) / B.ask.dur; $('vsBar').style.width = Math.max(0, 1 - p) * 100 + '%';
    if (p >= 1) B.ask.done(-1);
  }
  const ready = B.waits.filter(w => w.t <= B.t); B.waits = B.waits.filter(w => w.t > B.t); ready.forEach(w => w.r());
  B.talk -= dt; B.shake *= Math.max(0, 1 - dt * 6); B.lunge = B.lunge.map(v => v * Math.max(0, 1 - dt * 5));
  const asp = innerWidth / innerHeight, wide = asp > 1, x = wide ? 0.62 : 0.4, dist = Math.max(3.3, 0.85 / (0.268 * asp));
  vsCam.aspect = asp; vsCam.updateProjectionMatrix();
  vsCam.position.set((Math.random() - 0.5) * B.shake * 0.12, 1.45 + (Math.random() - 0.5) * B.shake * 0.12, dist);
  vsCam.lookAt(vsCam.position.x, wide ? 1.32 : 1.15, 0);
  const bob = Math.sin(B.t * 7) * 0.012;
  vsMe.g.position.set(-x + B.lunge[0] * 0.25 - B.lunge[1] * 0.12, bob, 0); vsMe.g.rotation.y = 0.75;
  vsHer.g.position.set(x - B.lunge[1] * 0.25 + B.lunge[0] * 0.12, -bob, 0); vsHer.g.rotation.y = -0.75;
  vsMe.root.rotation.x = B.lunge[0] * 0.2 - B.lunge[1] * 0.25; vsHer.root.rotation.x = B.lunge[1] * 0.2 - B.lunge[0] * 0.25;
  const point = B.talk > 0 ? -1.45 + Math.sin(B.t * 22) * 0.12 : -0.25; // 她講話時指著你
  vsHer.arms[0].rotation.x += (point - vsHer.arms[0].rotation.x) * Math.min(1, dt * 14);
  vsHer.arms[1].rotation.z = 0.5; vsHer.arms[1].rotation.x = 0.1;
  vsMe.arms.forEach((a, i) => { a.rotation.x = -0.5 - B.lunge[0] * 0.9; a.rotation.z = (i ? 1 : -1) * 0.35; });
  setFace(vsHer.face, B.vs = (B.vs ?? 1) + (B.v - (B.vs ?? 1)) * Math.min(1, dt * 6));
  if (B.cry) { tired(vsHer); vsHer.head.rotation.x = 0.25; vsHer.arms[1].rotation.x = -2.3; vsHer.arms[1].rotation.z = -0.1; } else vsHer.head.rotation.x = 0;
  vsCrowd.forEach((p, k) => { p.m.opacity = clamp(p.m.opacity + (k < B.crowd ? 1 : -1) * dt * 2.5, 0, 1); p.g.visible = p.m.opacity > 0; p.root.position.y = Math.max(0, Math.sin(B.t * 5 + k * 1.7)) * 0.03; });
  const fl = Math.floor(B.t / 0.9), ph = B.t / 0.9 - fl; // 有人在拍，閃一下
  vsFlash.visible = B.crowd > 0 && ph < 0.12; if (vsFlash.visible) { const p = vsCrowd[(fl * 5) % B.crowd]; vsFlash.position.set(p.g.position.x - 0.2, 1.78, -3.1); vsFlash.scale.setScalar(0.75 - ph * 3); }
  if (B.guard) { // 警衛從下面站上來，把兩個人往外推
    B.guard = Math.min(1, B.guard + dt * 2.6); const e = 1 - (1 - B.guard) ** 3, out = e * (wide ? 0.4 : 0.22);
    vsGuard.g.visible = true; vsGuard.g.position.set(0, (e - 1) * 2.2, 0.45); setFace(vsGuard.face, 0.55);
    vsGuard.arms.forEach((a, i) => { a.rotation.set(-0.25, 0, (i ? 1 : -1) * 1.3 * e); });
    vsMe.g.position.x -= out; vsHer.g.position.x += out; vsMe.g.rotation.y = 0.75 - e * 0.9; vsHer.g.rotation.y = -0.75 + e * 0.9; vsHer.arms[0].rotation.x = -0.2;
  }
  vsVein.visible = !B.cry && B.vs > 0.68; vsVein.scale.setScalar(0.24 + Math.sin(B.t * 11) * 0.03);
  vsMe.face.mouth.scale.y = clamp(0.9 - B.you / 70, -0.6, 1);
}
if (new URLSearchParams(location.search).get('jump') === 'fight') $('go').addEventListener('click', () => { addSin('lazy', 24); addSin('ex', 35); addSin('lip', 10); S.mood = 0; });

let lastDt = 0, prev = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now; lastDt = dt;
  if (S.paused) { requestAnimationFrame(loop); return; } // 停在原地，計時、體力、怒氣都不動
  if (B.on) { // 吵架時商場整個暫停
    updateFight(dt); renderer.render(vs, vsCam); requestAnimationFrame(loop); return;
  }
  if (S.started && !S.over) {
    S.t += dt;
    const ready = waits.filter(w => w.t <= S.t); waits = waits.filter(w => w.t > S.t); ready.forEach(w => w.r());
    updateMoves(dt); updateCards(dt); updatePlayer(dt); updateHer(dt); updateTech(); updateEx(dt); updateDemo(dt); updateClaw(dt); updateAsk(dt);
    if (!M.hand && fx.call < S.t) S.mood = Math.max(0, S.mood - 0.15 * EASE * dt); // 逛久了自己會煩，要一直哄
    if (S.stamina <= 0) endGame('dead');
    else if (S.mood <= 0) startFight();
    else if (S.t >= GAME_SECONDS) endGame('win');
  } else if (S.over) {
    updatePlayer(dt);
    her.g.position.copy(H.pos); her.g.rotation.y = H.yaw;
  } else {
    her.g.position.copy(H.pos); her.g.rotation.y = H.yaw;
    me.g.position.copy(P.pos); me.g.rotation.y = P.yaw;
    camYaw = Math.PI + Math.sin(now / 3000) * 0.3;
  }
  updateFace(dt);
  updateWorld(dt);
  updateCamera(dt);
  updateHUD(dt);
  renderer.render(scene, camera); drawFace();
  requestAnimationFrame(loop);
}
renderBags();
requestAnimationFrame(loop);

$('go').addEventListener('click', () => {
  $('start').classList.add('hide');
  S.started = true; camYaw = Math.PI; document.body.classList.add('playing');
  say('走吧，今天要逛到打烊喔', 3);
  // 試玩跳關：?jump=beauty / clothes / shoes / claw / food
  const jump = new URLSearchParams(location.search).get('jump');
  const sh = (ENTERABLE.has(jump) || ['claw', 'food'].includes(jump)) && shops.find(x => x.kind === jump);
  const tj = ['tech', 'drink'].includes(jump) && shops.find(x => x.kind === jump);
  if (tj) { H.pos.set(0, 0, tj.zc + 1.5); P.pos.set(0, 0, tj.zc + 6); S.stamina = 40; }
  if (jump === 'ex') { const pz = plants[1].z; H.lastDoor = Math.round((-12 - pz) / SHOP_LEN); H.pos.set(0, 0, pz + 3); P.pos.set(0, 0, pz + 6.5); S.t = 70; exAt = 0; addBags(3); }
  if (sh) {
    sh.visited = true;
    H.lastDoor = sh.i; H.pos.set(sh.side * 2, 0, sh.zc); P.pos.set(0, 0, sh.zc + 4);
    runShop(sh);
  }
});
$('again').addEventListener('click', () => { try { sessionStorage.setItem('pg-again', 1); } catch { /* 存不了就回選單 */ } location.reload(); });
$('home').addEventListener('click', () => location.reload());
// 右上角齒輪
function setPause(on) {
  if (on && (!S.started || S.over || !$('preach').className.match(/hide|pre/))) return;
  S.paused = on; $('pause').classList.toggle('hide', !on);
  if (on) { restJoy(); endLook(); for (const k in keys) keys[k] = false; M.held.phone = M.held.smile = false; }
}
$('gear').addEventListener('click', () => { $('gear').blur(); setPause(true); });
$('resume').addEventListener('click', () => { $('resume').blur(); setPause(false); });
$('pRestart').addEventListener('click', () => $('again').click());
$('pHelp').addEventListener('click', () => $('help').classList.remove('hide'));
$('pHome').addEventListener('click', () => location.reload());
document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); }); // 切出去自動暫停
$('share').addEventListener('click', doShare);
$('openBook').addEventListener('click', openBook);
$('openHelp').addEventListener('click', () => $('help').classList.remove('hide'));
$('helpBack').addEventListener('click', () => $('help').classList.add('hide'));
$('menuN').textContent = countText();
$('helpCards').innerHTML = Object.values(CARDS).map(c => `<li><em style="background:${c.color}">${c.icon}</em><div><b>${c.name}</b><p>${c.tip}</p></div></li>`).join('');
try { if (sessionStorage.getItem('pg-again')) { sessionStorage.removeItem('pg-again'); $('go').click(); } } catch { /* 無痕模式 */ }

// 測試用：?debug 可以在 console 操作
if (location.search.includes('debug')) window.DBG = { gait, wearShoes, THREE, scene, camera, me, setFace, get asking() { return asking; }, H0: () => dropped, addBags, vsSay, FIGHT, changeMood, SIN_OF, sins, GRUDGES, topSins, TITLES, ENDINGS, FEATS, drawCard, cardInfo, showEnd, LAYOUT, crowd, staff, get food() { return food; }, C, renderer, get tech() { return tech; }, get ex() { return ex; }, plants, doAction, get order() { return order && { ...order, name: drinkName(order.want) }; }, G, B, startFight, F, hand, fx, roadCards, useCard, M, her, takePhoto, toggleHand, S, P, H, shops, runShop, endGame, cam: v => { camYaw = v; } };
// ?debug&cards：全部的卡一次看完
if (window.DBG && location.search.includes('cards')) setTimeout(() => {
  const o = document.createElement('div'); o.style.cssText = 'position:fixed;inset:0;z-index:99;overflow:auto;background:#333;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px;padding:10px;align-content:start';
  S.t = 300; S.maxBags = 7; Object.assign(S.stats, { wrong: 4, caught: 2 }); S.place2 = '「優衣褲」';
  for (const t of [...ENDINGS, ...FEATS]) { const c = drawCard(t, cardInfo(t, t.end || 'win')); c.style.width = '100%'; o.append(c); }
  document.body.append(o);
}, 1500);
