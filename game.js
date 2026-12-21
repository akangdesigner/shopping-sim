import * as THREE from 'three';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ================= 基本設定 =================
const GAME_SECONDS = 360;          // 14:00 → 21:00
const CORR_HALF = 6;               // 走廊半寬
const SHOP_DEPTH = 12;             // 店深
const SHOP_LEN = 20;               // 每間店長度
const SHOP_N = 11;                 // 一邊幾間
const WALL_H = 2.6;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f6d9e4');
scene.fog = new THREE.Fog('#f6d9e4', 28, 70);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 200);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

scene.add(new THREE.HemisphereLight('#ffffff', '#caa6b8', 1.7));
const sun = new THREE.DirectionalLight('#fff1dc', 1.3);
sun.position.set(6, 14, 4);
scene.add(sun);

const matCache = {};
const mat = c => matCache[c] || (matCache[c] = new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
function box(w, h, d, color, x = 0, y = 0, z = 0, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// ================= 碰撞 =================
const colliders = [];
function addCollider(x1, x2, z1, z2) {
  colliders.push({ minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minZ: Math.min(z1, z2), maxZ: Math.max(z1, z2) });
}
function solid(w, h, d, color, x, y, z) { // 會擋人的方塊
  const m = box(w, h, d, color, x, y, z);
  addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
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

// ================= 場景 =================
function tileTexture(c1, c2, n = 2) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const s = 128 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = (i + j) % 2 ? c1 : c2; g.fillRect(i * s, j * s, s, s); }
  g.strokeStyle = 'rgba(0,0,0,.06)'; g.lineWidth = 2;
  for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, 128); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(128, i * s); g.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function textTexture(text, bg, fg = '#222', w = 512, h = 160) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#222'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  g.fillStyle = fg; g.font = `900 ${h * 0.5}px "PingFang TC","Noto Sans TC",sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const CORR_START = 2, CORR_END = -(SHOP_N * SHOP_LEN) - 2;
{
  const len = CORR_START - CORR_END;
  const tex = tileTexture('#fbefe6', '#f3d7d9', 2); tex.repeat.set(CORR_HALF, len / 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(CORR_HALF * 2, len), new THREE.MeshLambertMaterial({ map: tex }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, (CORR_START + CORR_END) / 2);
  scene.add(floor);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 400), mat('#e9c9d6'));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.02, -110); scene.add(ground);
  // 走廊兩頭
  solid(CORR_HALF * 2, WALL_H, 0.4, '#e7d3c6', 0, WALL_H / 2, CORR_START);
  solid(CORR_HALF * 2, WALL_H, 0.4, '#e7d3c6', 0, WALL_H / 2, CORR_END);
  const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.1), new THREE.MeshBasicMaterial({ map: textTexture('電扶梯', '#7ec8e3') }));
  exitSign.position.set(0, 1.8, CORR_END + 0.25); scene.add(exitSign);
  // 中間的盆栽島
  for (let z = -22; z > CORR_END + 10; z -= 40) {
    solid(1.2, 0.7, 1.2, '#c98b6b', 3.6, 0.35, z);
    const tree = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 0), mat('#6dbb7a'));
    tree.position.set(3.6, 1.3, z); scene.add(tree);
  }
}

const SHOP_INFO = {
  beauty: { name: '美妝', color: '#f9c9d6', floor: ['#fff3f6', '#fbe2ea'] },
  shoes: { name: '鞋店', color: '#fbe1b6', floor: ['#fff6e6', '#f5e2c3'] },
  clothes: { name: '服飾', color: '#cfe0f5', floor: ['#f2f7fd', '#dde8f4'] },
  drink: { name: '手搖飲', color: '#d9f0d3', floor: ['#f3fbf0', '#e0f0da'] },
  tech: { name: '3C', color: '#d6d6e6', floor: ['#f4f4f8', '#e2e2ec'] },
  book: { name: '書店', color: '#eadbc8', floor: ['#f8f1e8', '#eadcc9'] },
  glass: { name: '眼鏡', color: '#e0e0e0', floor: ['#f6f6f6', '#e6e6e6'] },
  bed: { name: '寢具', color: '#e7d7f2', floor: ['#f8f2fc', '#ebdef4'] },
};
const LAYOUT = {
  '-1': ['beauty', 'drink', 'shoes', 'book', 'clothes', 'tech', 'beauty', 'bed', 'shoes', 'glass', 'clothes'],
  '1': ['clothes', 'glass', 'beauty', 'shoes', 'drink', 'clothes', 'book', 'shoes', 'tech', 'beauty', 'bed'],
};
const ENTERABLE = new Set(['beauty', 'shoes', 'clothes']);
const shops = [];
const benches = [];
const doorZ = i => -12 - i * SHOP_LEN;

function makeBench(x, z, yaw) { // 椅子面向 yaw
  const g = new THREE.Group();
  box(2.2, 0.12, 0.7, '#a86b45', 0, 0.48, 0, g);
  box(2.2, 0.5, 0.12, '#a86b45', 0, 0.8, -0.3, g);
  for (const sx of [-0.9, 0.9]) box(0.12, 0.45, 0.5, '#5c3b28', sx, 0.22, 0, g);
  g.position.set(x, 0, z); g.rotation.y = yaw;
  scene.add(g);
  benches.push({ pos: V(x, 0, z), yaw });
}

function buildShop(side, i, kind) {
  const s = side, zc = doorZ(i), info = SHOP_INFO[kind];
  const fx = s * CORR_HALF, bx = s * (CORR_HALF + SHOP_DEPTH), mx = (fx + bx) / 2;
  const z1 = zc - SHOP_LEN / 2, z2 = zc + SHOP_LEN / 2;
  // 地板
  const tex = tileTexture(info.floor[0], info.floor[1], 2); tex.repeat.set(SHOP_DEPTH / 2, SHOP_LEN / 2);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(SHOP_DEPTH, SHOP_LEN), new THREE.MeshLambertMaterial({ map: tex }));
  fl.rotation.x = -Math.PI / 2; fl.position.set(mx, 0.01, zc); scene.add(fl);
  // 前牆（中間留門）
  const segLen = SHOP_LEN / 2 - 1.7;
  solid(0.3, WALL_H, segLen, info.color, fx, WALL_H / 2, z1 + segLen / 2);
  solid(0.3, WALL_H, segLen, info.color, fx, WALL_H / 2, z2 - segLen / 2);
  // 門框上緣
  box(0.3, 0.4, 3.4, info.color, fx, WALL_H - 0.2, zc);
  // 櫥窗玻璃
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(segLen - 1.2, 1.5), new THREE.MeshLambertMaterial({ color: '#bfe6f5', transparent: true, opacity: 0.85 }));
  glass.position.set(fx - s * 0.17, 1.3, z2 - segLen / 2); glass.rotation.y = -s * Math.PI / 2; scene.add(glass);
  // 招牌
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(segLen - 1.2, 1.2), new THREE.MeshBasicMaterial({ map: textTexture(info.name, info.color) }));
  sign.position.set(fx - s * 0.17, 1.5, z1 + segLen / 2); sign.rotation.y = -s * Math.PI / 2; scene.add(sign);
  // 後牆、側牆
  solid(0.3, WALL_H, SHOP_LEN, '#f2e6dc', bx, WALL_H / 2, zc);
  if (i === 0) solid(SHOP_DEPTH, WALL_H, 0.3, '#f2e6dc', mx, WALL_H / 2, z2);
  solid(SHOP_DEPTH, WALL_H, 0.3, '#f2e6dc', mx, WALL_H / 2, z1);

  const shop = { side: s, i, zc, kind, name: info.name, fx, bx, z1, z2 };
  // 店內擺設
  const ix = d => s * (CORR_HALF + d); // 從前牆往內 d 公尺
  if (kind === 'beauty') {
    solid(1.2, 1.0, 5, '#ffffff', ix(9.5), 0.5, zc);
    box(1.25, 0.08, 5.05, '#ff9ab8', ix(9.5), 1.02, zc);
    const cols = ['#b8233f', '#c4455a', '#e06b7d', '#a8323c', '#f19aa7', '#8d1d33'];
    for (let k = 0; k < 9; k++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 6), mat(cols[k % cols.length]));
      l.position.set(ix(9.5), 1.18, zc - 2 + k * 0.5); scene.add(l);
    }
    for (const dz of [-6, 6]) { solid(1.2, 2.0, 3, '#fde3ea', ix(11.2), 1.0, zc + dz); for (let k = 0; k < 5; k++) box(0.3, 0.3, 0.3, pick(cols), ix(10.5), 0.5 + (k % 3) * 0.6, zc + dz - 1 + (k % 2)); }
    shop.spot = V(ix(8.4), 0, zc);
    shop.counter = V(ix(9.5), 0, zc);
    // 試色桌：一整排差不多的紅
    const tz = zc + 8.6;
    solid(8.4, 1.0, 0.8, '#ffffff', ix(6), 0.5, tz);
    box(8.45, 0.06, 0.85, '#ff9ab8', ix(6), 1.02, tz);
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture('試色區', '#ffd6e2', '#222', 384, 128) }));
    sign.scale.set(1.8, 0.6, 1); sign.position.set(ix(6), 2.3, tz + 0.2); scene.add(sign);
    shop.lipItems = [];
    for (let k = 0; k < 12; k++) {
      const x = ix(2.4 + k * 0.65);
      const lm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 8), mat('#b8233f'));
      lm.position.set(x, 1.2, tz + 0.15); scene.add(lm);
      const card = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.3), new THREE.MeshBasicMaterial({ color: '#fff' }));
      card.position.set(x, 1.2, tz - 0.43); card.rotation.y = Math.PI; card.rotation.x = 0; scene.add(card);
      shop.lipItems.push({ mesh: lm, card, pos: V(x, 0, tz), num: 0 });
    }
  } else if (kind === 'shoes') {
    for (const dz of [-6, 0, 6]) {
      solid(0.8, 2.2, 4, '#e8c99a', ix(11.4), 1.1, zc + dz);
      for (let k = 0; k < 6; k++) box(0.35, 0.2, 0.5, pick(['#ff7aa2', '#222', '#ffffff', '#c8956b', '#7ec8e3']), ix(10.9), 0.4 + Math.floor(k / 2) * 0.7, zc + dz - 1 + (k % 2) * 1.5);
    }
    makeBench(ix(8.6), zc + 5, -s * Math.PI / 2); // 她坐的
    shop.herSeat = benches[benches.length - 1];
    makeBench(ix(3.2), zc - 7.2, 0);       // 你可以偷坐的
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2), new THREE.MeshLambertMaterial({ color: '#dff4ff' }));
    mirror.position.set(fx + s * 0.17, 1.2, zc + 6); mirror.rotation.y = s * Math.PI / 2; scene.add(mirror);
  } else if (kind === 'clothes') {
    for (const dz of [-5, 5]) {
      solid(0.2, 1.8, 4, '#888', ix(10.8), 0.9, zc + dz);
      for (let k = 0; k < 7; k++) box(0.6, 0.9, 0.12, pick(['#ff7aa2', '#7ec8e3', '#f4c430', '#ffffff', '#9b7fd1', '#6dbb7a']), ix(10.3), 1.2, zc + dz - 1.6 + k * 0.5);
    }
    solid(1.6, 0.9, 1.6, '#ffffff', ix(6), 0.45, zc - 6.5);
    for (let k = 0; k < 4; k++) box(0.7, 0.12, 0.5, pick(['#ff7aa2', '#7ec8e3', '#f4c430', '#9b7fd1']), ix(6), 0.96 + k * 0.12, zc - 6.5);
    shop.spot = V(ix(7.6), 0, zc);
    // 試衣間（靠後牆中間）
    for (const dz of [-1.25, 1.25]) solid(2.1, 2.3, 0.15, '#f1e4f0', ix(10.85), 1.15, zc + dz);
    box(0.15, 0.25, 2.65, '#f1e4f0', ix(9.8), 2.2, zc);
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 2.0), new THREE.MeshLambertMaterial({ color: '#c0395f', side: THREE.DoubleSide }));
    curtain.position.set(ix(9.8), 1.05, zc); curtain.rotation.y = Math.PI / 2; scene.add(curtain);
    addCollider(ix(9.75), ix(9.85), zc - 1.2, zc + 1.2);
    const fsign = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture('試衣間', '#fff', '#c0395f', 384, 128) }));
    fsign.scale.set(1.5, 0.5, 1); fsign.position.set(ix(9.6), 2.75, zc); scene.add(fsign);
    makeBench(ix(6.3), zc - 3, s > 0 ? Math.PI / 2 : -Math.PI / 2);
    const bsign = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture('男友休息區', '#fff1c9', '#222', 512, 128) }));
    bsign.scale.set(2, 0.5, 1); bsign.position.set(ix(6.3), 1.9, zc - 3); scene.add(bsign);
    shop.booth = { curtain, in: V(ix(10.9), 0, zc), out: V(ix(8.7), 0, zc) };
  } else {
    solid(1.2, 1.1, 4, '#ffffff', ix(9), 0.55, zc);
    for (const dz of [-6, 6]) solid(1, 2.1, 3, info.color, ix(11.3), 1.05, zc + dz);
  }
  shops.push(shop);
}
for (const side of [-1, 1]) LAYOUT[side].forEach((k, i) => buildShop(side, i, k));
// 走廊上的椅子（兩間店中間）
for (let i = 0; i < SHOP_N - 1; i++) { const x = i % 2 ? 4.9 : -4.9; makeBench(x, doorZ(i) - SHOP_LEN / 2, x > 0 ? -Math.PI / 2 : Math.PI / 2); }

function setLip(it, num, color) {
  it.num = num;
  if (it.card.material.map) it.card.material.map.dispose();
  it.card.material.map = textTexture('#' + num, '#ffffff', '#222', 256, 140); it.card.material.needsUpdate = true;
  if (color) it.mesh.material = mat(color);
}
const LIP_REDS = ['#b8233f', '#bb2541', '#b52a40', '#c0263f', '#b3203b', '#bd2c45', '#b92640', '#c12a44'];
for (const sh of shops) if (sh.lipItems) sh.lipItems.forEach(it => setLip(it, 400 + Math.floor(rand(1, 60)), pick(LIP_REDS)));

const shopAt = (side, i) => shops.find(s => s.side === side && s.i === i);
function shopContaining(p) {
  return shops.find(s => p.z > s.z1 && p.z < s.z2 && (s.side > 0 ? p.x > s.fx : p.x < s.fx));
}

// ================= 角色 =================
function makePerson(o) {
  const g = new THREE.Group();
  const root = new THREE.Group(); g.add(root);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 12), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.18 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02; g.add(shadow);

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.5, 2, 8), mat(o.shirt));
  body.position.y = 1.15; root.add(body);
  const head = new THREE.Group(); head.position.y = 1.78; root.add(head);
  head.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.27, 1), mat(o.skin)));
  for (const ex of [-0.09, 0.09]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), mat('#222')); e.position.set(ex, 0.02, 0.25); head.add(e); }
  let skirt = null;
  if (o.female) {
    const hair = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), mat(o.hair)); hair.position.set(0, 0.05, -0.05); hair.scale.set(1.05, 1.05, 1); head.add(hair);
    const back = box(0.5, 0.65, 0.18, o.hair, 0, -0.25, -0.18, head);
    const bang = box(0.46, 0.12, 0.12, o.hair, 0, 0.2, 0.2, head);
    skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 0.45, 8), mat(o.pants)); skirt.position.y = 0.78; root.add(skirt);
  } else {
    const hair = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), mat(o.hair)); hair.position.set(0, 0.09, -0.03); hair.scale.set(1.02, 0.75, 1.02); head.add(hair);
  }
  const legs = [], arms = [], sleeves = [];
  for (const sx of [-1, 1]) {
    const lp = new THREE.Group(); lp.position.set(sx * 0.13, 0.8, 0); root.add(lp);
    box(0.17, 0.78, 0.19, o.female ? o.skin : o.pants, 0, -0.39, 0, lp);
    box(0.2, 0.1, 0.3, '#333', 0, -0.76, 0.05, lp);
    legs.push(lp);
    const ap = new THREE.Group(); ap.position.set(sx * 0.4, 1.45, 0); root.add(ap);
    sleeves.push(box(0.13, 0.58, 0.15, o.shirt, 0, -0.27, 0, ap));
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4), mat(o.skin)); hand.position.y = -0.6; ap.add(hand);
    arms.push(ap);
  }
  scene.add(g);
  return { g, root, head, legs, arms, body, skirt, sleeves, phase: 0 };
}
function animWalk(p, speed, dt) {
  p.phase += speed * dt * 3.2;
  const a = Math.min(1, speed / 2) * 0.6;
  p.legs[0].rotation.x = Math.sin(p.phase) * a;
  p.legs[1].rotation.x = -Math.sin(p.phase) * a;
  p.root.position.y = Math.abs(Math.sin(p.phase)) * 0.05 * Math.min(1, speed);
  return Math.sin(p.phase) * a;
}

// 玩家
const me = makePerson({ shirt: '#5b7fb5', pants: '#3a3f55', skin: '#f2c7a0', hair: '#222' });
const P = { pos: V(0, 0, 0), yaw: Math.PI, speed: 0, sitting: null, sway: 0, swayV: 0, lastYaw: Math.PI, collapsed: false };
const bagGroup = new THREE.Group(); bagGroup.position.set(0, 0.95, 0.38); me.root.add(bagGroup);
const phone = box(0.12, 0.2, 0.03, '#222', 0, -0.62, 0.12, me.arms[1]); phone.visible = false;
const BAG_COLORS = ['#ff7aa2', '#f4c430', '#ffffff', '#7ec8e3', '#e85d3f', '#9b7fd1', '#c8956b', '#6dbb7a'];
function renderBags() {
  while (bagGroup.children.length) bagGroup.remove(bagGroup.children[0]);
  for (let k = 0; k < S.bags; k++) {
    const b = new THREE.Group();
    box(0.42, 0.42, 0.18, BAG_COLORS[k % BAG_COLORS.length], 0, 0, 0, b);
    box(0.24, 0.14, 0.04, '#333', 0, 0.26, 0, b);
    if (k < 2) b.position.set(k ? 0.42 : -0.42, -0.25, -0.2);
    else { const j = k - 2; b.position.set((j % 2 ? 0.12 : -0.12), 0.05 + j * 0.34, 0.05); b.rotation.z = (j % 2 ? -0.15 : 0.15); }
    bagGroup.add(b);
  }
  $('bags').textContent = `提袋 ${S.bags}`;
}

// 她
const her = makePerson({ shirt: '#ff8fab', pants: '#fff1c9', skin: '#f6d0b0', hair: '#4a2a1c', female: true });
const H = { pos: V(0, 0, -5), yaw: Math.PI, dir: -1, speed: 0, state: 'walk', timer: 0, path: null, pathDone: null, lastDoor: -1, sinceEnter: 1, look: null, lookT: rand(9, 14), qT: rand(22, 30), yawOverride: null, waitFor: 0 };
const lipsticks = [];
for (const k of [0, 1]) {
  const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.28, 8), mat('#b8233f'));
  l.position.set(0, -0.72, 0.05); l.visible = false; her.arms[k].add(l); lipsticks.push(l);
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
const S = { started: false, over: false, t: 0, stamina: 100, mood: 100, bags: 0, maxBags: 0, lastLine: '都好看啊', place: '2F 走廊',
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
  $('toasts').appendChild(d); setTimeout(() => d.remove(), 1800);
}
function setTask(t) { $('task').textContent = t; }
function changeMood(d, why) {
  S.mood = clamp(S.mood + d, 0, 100);
  if (why) toast(`${why}　心情 ${d > 0 ? '+' : ''}${d}`, d > 0 ? 'good' : 'bad');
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
    const box = $('ask'); box.classList.remove('hide');
    $('askQ').textContent = q;
    const wrapEl = $('askOpts'); wrapEl.innerHTML = '';
    const btns = opts.map((o, idx) => {
      const b = document.createElement('button');
      b.innerHTML = (o.color ? `<span class="sw" style="background:${o.color}"></span>` : '') + o.label;
      b.onpointerdown = e => { e.stopPropagation(); finish(idx); };
      wrapEl.appendChild(b);
      return b;
    });
    const a = { t0: S.t, time, jitter: cfg.jitter, jt: 0, btns, finish: null };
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
  keys[e.code] = true;
  if (e.code === 'KeyE' || e.code === 'Space') { e.preventDefault(); doAction(); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let runHeld = false;
renderer.domElement.addEventListener('pointerdown', e => {
  if (joy.id !== null || !S.started) return;
  joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
  const j = $('joy'); j.style.display = 'block'; j.style.left = e.clientX + 'px'; j.style.top = e.clientY + 'px';
  $('knob').style.transform = '';
});
addEventListener('pointermove', e => {
  if (e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const d = Math.hypot(dx, dy), m = 50;
  if (d > m) { dx = dx / d * m; dy = dy / d * m; }
  joy.x = dx / m; joy.y = dy / m;
  $('knob').style.transform = `translate(${dx}px,${dy}px)`;
});
const endJoy = e => { if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; $('joy').style.display = 'none'; } };
addEventListener('pointerup', endJoy); addEventListener('pointercancel', endJoy);
$('run').addEventListener('pointerdown', e => { e.stopPropagation(); runHeld = true; $('run').classList.add('on'); });
const runOff = () => { runHeld = false; $('run').classList.remove('on'); };
$('run').addEventListener('pointerup', runOff); $('run').addEventListener('pointerleave', runOff);
$('act').addEventListener('pointerdown', e => { e.stopPropagation(); doAction(); });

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
  if (findTask && !P.sitting) { const it = nearestLip(); if (it) return ['takeLip', it, `拿 #${it.num}`]; }
  if (P.sitting) return ['stand', null, '站起來'];
  for (const d of dropped) if (d.pos.distanceTo(P.pos) < 1.6) return ['pickup', d, '撿袋子'];
  for (const b of benches) if (b.pos.distanceTo(P.pos) < 1.8) return ['sit', b, '坐下'];
  return [null];
}
function doAction() {
  if (!S.started || S.over) return;
  if (actionKind === 'takeLip') { const f = findTask; findTask = null; f.resolve(actionTarget); return; }
  if (actionKind === 'sit') { P.sitting = actionTarget; P.pos.copy(actionTarget.pos); P.yaw = actionTarget.yaw; toast('坐下滑手機…'); }
  else if (actionKind === 'stand') { P.sitting = null; const f = V(Math.sin(P.yaw), 0, Math.cos(P.yaw)); P.pos.addScaledVector(f, 0.9); }
  else if (actionKind === 'pickup') {
    scene.remove(actionTarget.mesh); dropped.splice(dropped.indexOf(actionTarget), 1);
    addBags(1, '撿回來了');
  }
}

// ================= 玩家更新 =================
let camYaw = Math.PI;
function updatePlayer(dt) {
  let ix = 0, iy = 0;
  if (keys.KeyW || keys.ArrowUp) iy += 1;
  if (keys.KeyS || keys.ArrowDown) iy -= 1;
  if (keys.KeyA || keys.ArrowLeft) ix -= 1;
  if (keys.KeyD || keys.ArrowRight) ix += 1;
  ix += joy.x; iy -= joy.y;
  const mag = Math.min(1, Math.hypot(ix, iy));
  const sprint = (keys.ShiftLeft || keys.ShiftRight || runHeld) && S.stamina > 5;
  let moving = false;

  if (P.collapsed) { P.speed = 0; }
  else if (P.sitting) {
    P.speed = 0;
    if (mag > 0.5) { doActionStandAuto(); }
  } else if (mag > 0.12) {
    const f = V(Math.sin(camYaw), 0, Math.cos(camYaw)), r = V(-Math.cos(camYaw), 0, Math.sin(camYaw));
    const mv = f.multiplyScalar(iy).add(r.multiplyScalar(ix));
    const target = Math.atan2(mv.x, mv.z);
    const diff = wrap(target - P.yaw);
    const turn = clamp(diff, -7 * dt, 7 * dt);
    P.yaw = wrap(P.yaw + turn);
    const tired = S.stamina < 20 ? 0.7 : 1;
    P.speed = (sprint ? 5.6 : 3.3) * mag * tired;
    P.pos.x += Math.sin(P.yaw) * P.speed * dt;
    P.pos.z += Math.cos(P.yaw) * P.speed * dt;
    collide(P.pos, 0.42);
    moving = true;
    if (Math.abs(wrap(P.yaw - camYaw)) < 2.3) camYaw = wrap(camYaw + wrap(P.yaw - camYaw) * Math.min(1, dt * 2.2));
  } else P.speed = 0;

  // 提袋晃動
  const angVel = wrap(P.yaw - P.lastYaw) / Math.max(dt, 1e-4); P.lastYaw = P.yaw;
  const target = clamp(angVel * 0.05 * (1 + S.bags * 0.3) * (P.speed / 3.3), -1.6, 1.6);
  P.swayV += ((target - P.sway) * 30 - P.swayV * 6) * dt;
  P.sway += P.swayV * dt;
  if (Math.abs(P.sway) > 0.78 && S.bags >= 2 && !S.over) dropBag();
  bagGroup.rotation.z = P.sway * 0.7;
  bagGroup.rotation.x = Math.sin(me.phase) * 0.05 * Math.min(1, P.speed);

  // 體力
  let drain;
  if (P.sitting) drain = -7;
  else if (moving) drain = 0.3 + 0.12 * S.bags + (sprint ? 1.1 : 0);
  else drain = 0.12 + 0.05 * S.bags;
  S.stamina = clamp(S.stamina - drain * dt, 0, 100);

  // 畫面
  me.g.position.copy(P.pos); me.g.rotation.y = P.yaw;
  if (P.collapsed) {
    me.root.rotation.x = Math.min(Math.PI / 2, me.root.rotation.x + dt * 3); me.root.position.y = 0.3;
  } else if (P.sitting) {
    me.root.position.y = -0.3; me.legs.forEach(l => l.rotation.x = -1.4);
    me.arms[0].rotation.x = -0.4; me.arms[1].rotation.x = -1.1; phone.visible = true; me.head.rotation.x = 0.35;
  } else {
    phone.visible = false; me.head.rotation.x = S.stamina < 25 ? 0.25 : 0;
    animWalk(me, P.speed, dt);
    const hold = S.bags > 0 ? -0.55 : 0;
    me.arms[0].rotation.x = hold - (S.bags ? 0 : me.legs[0].rotation.x);
    me.arms[1].rotation.x = hold - (S.bags ? 0 : me.legs[1].rotation.x);
  }
}
function doActionStandAuto() { P.sitting = null; const f = V(Math.sin(P.yaw), 0, Math.cos(P.yaw)); P.pos.addScaledVector(f, 0.9); }

function dropBag() {
  S.bags--; renderBags(); P.sway *= 0.2; P.swayV = 0; S.stats.drops++;
  const m = new THREE.Group();
  box(0.42, 0.42, 0.18, pick(BAG_COLORS), 0, 0.12, 0, m).rotation.x = -1.3;
  const side = V(Math.cos(P.yaw), 0, -Math.sin(P.yaw)).multiplyScalar(Math.sign(P.sway) * 1.2);
  m.position.copy(P.pos).add(side); collide(m.position, 0.3);
  scene.add(m);
  dropped.push({ mesh: m, pos: m.position, noticed: false });
  changeMood(-6, '袋子掉了');
  toast('轉太快，袋子甩出去了 → 回去撿', 'bad');
}

// ================= 她的行為 =================
const herHead = () => H.pos.clone().setY(2.15);
const distToHer = () => Math.hypot(P.pos.x - H.pos.x, P.pos.z - H.pos.z);
function faceToward(p) { return Math.atan2(p.x - H.pos.x, p.z - H.pos.z); }
function herWalkTo(points) {
  return new Promise(r => { H.path = points.map(p => p.clone()); H.pathDone = r; H.state = 'path'; });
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
      if (H.look.t > 0.25 && !H.look.judged) {
        H.look.judged = true;
        if (P.sitting) { S.stats.caught++; changeMood(-12, '偷懶被抓'); say('你又坐下了？'); S.lastLine = '我只是坐一下'; }
        const lostBag = dropped.find(d => !d.noticed);
        if (lostBag) { lostBag.noticed = true; changeMood(-8, '她發現袋子不見'); say('我的袋子咧？'); }
      }
      if (H.look.t > 1.6) { H.look = null; cone.visible = false; $('warn').classList.remove('on'); }
    }
  } else if (H.state === 'walk') {
    moveSpeed = 2.3;
    H.pos.z += H.dir * moveSpeed * dt;
    H.pos.x += (0 - H.pos.x) * Math.min(1, dt * 1.5);
    const ty = H.dir < 0 ? Math.PI : 0;
    H.yaw = wrap(H.yaw + clamp(wrap(ty - H.yaw), -5 * dt, 5 * dt));
    // 走到底就回頭
    if ((H.dir < 0 && H.pos.z < CORR_END + 6) || (H.dir > 0 && H.pos.z > CORR_START - 6)) {
      H.dir *= -1; H.lastDoor = -1; say(H.dir > 0 ? '往回逛一下' : '那邊還沒逛');
    }
    // 經過店門
    const i = Math.round((-12 - H.pos.z) / SHOP_LEN);
    if (i >= 0 && i < SHOP_N && i !== H.lastDoor && Math.abs(H.pos.z - doorZ(i)) < 0.4) {
      H.lastDoor = i;
      decideAtDoor(i);
    }
  } else if (H.state === 'window') {
    H.timer -= dt;
    H.yaw = wrap(H.yaw + clamp(wrap(H.windowYaw - H.yaw), -5 * dt, 5 * dt));
    if (H.timer <= 0) H.state = 'walk';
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
  if (!H.look && (H.state === 'walk' || H.state === 'window') && !asking) {
    H.lookT -= dt;
    if (H.lookT <= 0) {
      H.lookT = rand(8, 15);
      H.look = { phase: 'twitch', t: 0 };
      $('warn').textContent = '她好像要回頭了'; $('warn').classList.add('on');
    }
  }
  // 走廊上的問題
  if (H.state === 'walk' && !asking && !H.look) {
    H.qT -= dt;
    if (H.qT <= 0) { H.qT = rand(26, 40); corridorQuestion(); }
  }

  // 跟丟／太近
  if (['walk', 'window', 'wait'].includes(H.state) && !S.over) {
    const d = distToHer();
    if (d > 13 && H.state !== 'wait') {
      lostT += dt;
      if (lostT > 1.5 && lostT - dt <= 1.5) say('欸你跟上啦');
      if (lostT > 5) {
        lostT = 0; S.stats.lost++; changeMood(-12, '跟丟了'); say('你人咧？', 3); H.state = 'wait';
      }
    } else lostT = Math.max(0, lostT - dt);
  }
  bumpCD -= dt;
  if (distToHer() < 0.95 && P.speed > 1 && bumpCD <= 0) {
    bumpCD = 3; changeMood(-3, '撞到她'); say(pick(['你踩到我了啦', '走路看路好不好', '幹嘛貼這麼近']));
    const away = V(P.pos.x - H.pos.x, 0, P.pos.z - H.pos.z).normalize();
    P.pos.addScaledVector(away, 0.6);
  }

  her.g.position.copy(H.pos); her.g.rotation.y = H.yaw;
  if (H.state !== 'event' || moveSpeed > 0) {
    animWalk(her, moveSpeed, dt);
    if (!lipsticks[0].visible) { her.arms[0].rotation.x = -her.legs[0].rotation.x; her.arms[1].rotation.x = -her.legs[1].rotation.x; }
  }
}

function decideAtDoor(i) {
  const cands = [-1, 1].map(s => shopAt(s, i)).filter(s => ENTERABLE.has(s.kind));
  H.sinceEnter++;
  const chance = H.sinceEnter >= 2 ? 0.85 : 0.4;
  if (cands.length && Math.random() < chance) { H.sinceEnter = 0; runShop(pick(cands)); return; }
  if (Math.random() < 0.35) {
    const s = pick([-1, 1]);
    H.state = 'window'; H.timer = rand(2, 3.5); H.windowYaw = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    say(pick(['這個好可愛', '欸你看', '好想要喔']));
  }
}

async function waitPlayerNear(r, place) {
  let t = 0;
  setTask(`跟進「${place}」`);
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
  if (S.over) return;
  H.yawOverride = null;
  setTask('跟著她');
  await herWalkTo([V(ix(1.3), 0, zc), V(ix(-0.8), 0, zc), V(0, 0, zc + H.dir * 1.2)]);
  H.lastDoor = shop.i; H.state = 'walk';
}

// ---------- 美妝：口紅 ----------
const LIP_PAIRS = [
  ['#b8233f', '#bb2541', '#405 微醺', '#406 小醺'],
  ['#c4455a', '#c2475b', '#12 奶茶玫瑰', '#13 玫瑰奶茶'],
  ['#a8323c', '#aa3540', '#88 楓葉', '#89 秋楓'],
  ['#d0566a', '#cf596b', '#7 蜜桃', '#8 水蜜桃'],
];
async function beautyEvent(shop) {
  H.yawOverride = faceToward(shop.counter);
  say('我看一下口紅');
  await wait(2.5);
  await waitPlayerNear(7, shop.name);
  await findLipTask(shop);
  if (S.over) return;
  await waitPlayerNear(6, shop.name);
  setTask('看她手上的口紅');
  H.yawOverride = faceToward(P.pos);
  const pair = pick(LIP_PAIRS);
  lipsticks[0].material = mat(pair[0]); lipsticks[1].material = mat(pair[1]);
  lipsticks.forEach(l => l.visible = true);
  her.arms.forEach(a => a.rotation.x = -1.35);
  camFocus = true;
  await wait(0.8);
  const pref = Math.random() < 0.5 ? 0 : 1;
  // 依螢幕位置決定按鈕左右
  const sx = lipsticks.map(l => l.getWorldPosition(V()).project(camera).x);
  const order = sx[0] < sx[1] ? [0, 1] : [1, 0];
  say('你覺得哪支比較好看？', 4);
  // 她會偷瞄自己想要的那支（arms[0] 在她的右邊 x=-0.4）
  const glanceAt = k => { her.head.rotation.y = (k === 0 ? -1 : 1) * 0.65; };
  const late = S.t > GAME_SECONDS * 0.55;
  (async () => {
    await wait(0.6); if (!asking) return; glanceAt(pref);
    await wait(0.5); her.head.rotation.y = 0;
    await wait(1.0); if (!asking) return; glanceAt(pref);
    await wait(0.35); her.head.rotation.y = 0;
    if (late) { await wait(0.5); if (!asking) return; glanceAt(1 - pref); await wait(0.25); her.head.rotation.y = 0; }
  })();
  const idx = await ask('哪支比較好看？（看她的眼睛）', order.map(k => ({ label: pair[2 + k], color: pair[k] })), 4.5);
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

async function findLipTask(shop) {
  const items = shop.lipItems;
  const t = 400 + Math.floor(rand(2, 58));
  const tStr = String(t), rev = Number(tStr[0] === '4' ? tStr.split('').reverse().join('') : t + 100);
  const pool = new Set([t]);
  for (const n of [t - 1, t + 1, t + 10, t - 10, rev, Number(tStr[0] + tStr[2] + tStr[1])]) if (n >= 100 && n <= 999) pool.add(n);
  while (pool.size < items.length) pool.add(400 + Math.floor(rand(1, 99)));
  const nums = [...pool].slice(0, items.length).sort(() => Math.random() - 0.5);
  items.forEach((it, k) => setLip(it, nums[k], pick(LIP_REDS)));
  H.yawOverride = faceToward(P.pos);
  say(`幫我去試色區拿 #${t}`, 3.5);
  setTask(`去「試色區」拿 #${t}`);
  toast(`她要 #${t}，走到口紅前面按「拿」`);
  let res;
  const p = new Promise(r => { findTask = { items, resolve: r }; });
  const token = findTask;
  (async () => { await wait(11); if (findTask === token) say(`#${t} 啦，快點`, 2.5); })();
  (async () => { await wait(22); if (findTask === token) { findTask = null; token.resolve(null); } })();
  res = await p;
  items.forEach(it => { it.mesh.position.y = 1.2; it.card.position.y = 1.2; it.card.scale.setScalar(1); });
  if (S.over) return;
  if (!res) { changeMood(-12, '太慢了'); say('算了我自己拿'); S.stats.wrong++; S.lastLine = '我找不到'; }
  else if (res.num === t) { changeMood(6, '拿對了'); say('對，就這支'); S.stats.right++; S.lastLine = `是 #${t} 吧`; }
  else { changeMood(-10, '拿錯了'); say(`這是 #${res.num} 啦`, 2.5); S.stats.wrong++; S.stats.lipWrong++; S.lastLine = `是 #${res.num} 吧`; }
  await wait(1.6);
}

// ---------- 服飾：接衣服 ----------
const ringGeo = new THREE.RingGeometry(0.55, 0.85, 20);
async function clothesEvent(shop) {
  H.yawOverride = shop.side > 0 ? Math.PI / 2 : -Math.PI / 2;
  say('我挑一下');
  await wait(2.2);
  await waitPlayerNear(9, shop.name);
  H.yawOverride = faceToward(P.pos);
  say('這些先幫我拿著', 2);
  setTask('接住她丟過來的衣服');
  await wait(1);
  let caught = 0;
  const n = S.t > GAME_SECONDS * 0.5 ? 4 : 3;
  for (let k = 0; k < n && !S.over; k++) {
    H.yawOverride = faceToward(P.pos);
    her.arms[1].rotation.x = -2.2;
    const a = rand(0, Math.PI * 2), r = rand(1.4, 2.8);
    const target = V(P.pos.x + Math.cos(a) * r, 0, P.pos.z + Math.sin(a) * r);
    const xs = [shop.fx + shop.side * 1, shop.fx + shop.side * 9.2].sort((p, q) => p - q);
    target.x = clamp(target.x, xs[0], xs[1]); target.z = clamp(target.z, shop.z1 + 1.2, shop.z2 - 1.2);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ff3355', side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.copy(target).setY(0.05); scene.add(ring);
    const cloth = box(0.6, 0.12, 0.5, pick(['#ff7aa2', '#7ec8e3', '#f4c430', '#9b7fd1', '#ffffff']), H.pos.x, 1.6, H.pos.z);
    const from = cloth.position.clone(), dur = 1.35;
    let t = 0;
    while (t < dur) {
      await nextFrame(); t += lastDt;
      const u = Math.min(1, t / dur);
      cloth.position.lerpVectors(from, target, u); cloth.position.y = from.y * (1 - u) + 1.0 * u + Math.sin(u * Math.PI) * 2.2;
      cloth.rotation.y += lastDt * 8;
      ring.scale.setScalar(1 + (1 - u) * 0.6);
    }
    her.arms[1].rotation.x = 0;
    scene.remove(ring);
    if (Math.hypot(P.pos.x - target.x, P.pos.z - target.z) < 1.15 && !P.sitting) {
      scene.remove(cloth); caught++; S.stats.catches++; addBags(1); toast('接住了', 'good');
    } else {
      cloth.position.y = 0.08; changeMood(-7, '掉地上'); say('掉地上了啦！');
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
  while (t < sec) { await nextFrame(); t += lastDt; c.rotation.z = Math.sin(t * 30) * 0.06; c.position.y = 1.05 + Math.sin(t * 23) * 0.03; }
  c.rotation.z = 0; c.position.y = 1.05;
}
async function fittingRoom(shop, caught) {
  const b = shop.booth;
  say('我去試穿，包包先給你', 2.5);
  addBags(1 - caught, caught ? '衣服還她試穿，換你拿她的包包' : '她的包包也給你拿');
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

// ---------- 鞋店：坐著等她試鞋 ----------
async function shoesEvent(shop) {
  const seat = shop.herSeat;
  await herWalkTo([seat.pos.clone()]);
  H.yawOverride = seat.yaw;
  her.root.position.y = -0.3; her.legs.forEach(l => l.rotation.x = -1.4);
  say('我試穿一下，你等我', 2.5);
  setTask('等她試鞋（可以偷坐）');
  const rounds = 3;
  for (let k = 0; k < rounds && !S.over; k++) {
    await wait(rand(5, 7.5));
    say('這雙呢？', 3);
    setTask('過去看她的鞋');
    const near = () => distToHer() < 4.5 && !P.sitting;
    const opts = [
      { label: '好看', ok: true, line: '對吧！' },
      { label: '跟剛剛那雙一樣啊', ok: false, line: '哪裡一樣？？' },
      { label: '妳穿都好看', ok: false, line: '你很敷衍欸' },
    ].sort(() => Math.random() - 0.5);
    const idx = await ask('「這雙呢？」（要走到她旁邊看）', opts, 4.5, { jitter: S.stamina < 35 });
    if (S.over) return;
    if (idx < 0) { changeMood(-10, '沒回答'); say('你根本沒在看'); S.stats.wrong++; S.lastLine = '……'; }
    else if (!near()) { changeMood(-12, '離太遠'); say('你坐那麼遠看得到喔？'); S.stats.wrong++; S.lastLine = opts[idx].label; }
    else if (opts[idx].ok) { changeMood(4); say(opts[idx].line); S.stats.right++; S.lastLine = opts[idx].label; }
    else { changeMood(-9, '答錯'); say(opts[idx].line); S.stats.wrong++; S.lastLine = opts[idx].label; }
    setTask('等她試鞋（可以偷坐）');
  }
  await wait(1.5);
  her.root.position.y = 0; her.legs.forEach(l => l.rotation.x = 0);
  if (Math.random() < 0.5) { say('還是不買好了', 2); await wait(1.5); }
  else { say('買剛剛第一雙', 2); await wait(1.2); addBags(1, '鞋盒給你'); }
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
function updateCamera(dt) {
  let wantPos, wantLook;
  if (camFocus === 'fit') { // 試衣間：拉近看她整身
    const toMe = V(P.pos.x - H.pos.x, 0, P.pos.z - H.pos.z).normalize();
    wantPos = H.pos.clone().addScaledVector(toMe, 3.4).setY(1.9);
    wantLook = H.pos.clone().setY(1.0);
  } else if (camFocus) {
    const toHer = V(H.pos.x - P.pos.x, 0, H.pos.z - P.pos.z).normalize();
    wantPos = P.pos.clone().addScaledVector(toHer, 0.25).setY(1.85);
    wantLook = herHead().setY(1.55);
  } else {
    const f = V(Math.sin(camYaw), 0, Math.cos(camYaw));
    wantPos = P.pos.clone().addScaledVector(f, -6.2).setY(4.6);
    wantLook = P.pos.clone().addScaledVector(f, 2.5).setY(1.0);
  }
  const k = Math.min(1, dt * (camFocus ? 4 : 6));
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  me.g.visible = !camFocus;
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
  $('mood').style.width = S.mood + '%';
  $('clock').textContent = clockText();
  const sh = shopContaining(P.pos);
  $('place').textContent = sh ? sh.name : '2F 走廊';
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
      const x = clamp((p.x + 1) / 2 * innerWidth, 70, innerWidth - 70);
      const y = clamp((1 - p.y) / 2 * innerHeight, 140, innerHeight - 40);
      $('bubble').style.left = x + 'px'; $('bubble').style.top = y + 'px';
      $('bubble').style.display = 'block';
    } else $('bubble').style.display = 'none';
    if (bubbleT <= 0) $('bubble').style.display = 'none';
  }
}

// ================= 結局 =================
function title() {
  const st = S.stats;
  if (st.lipWrong >= 2) return '色號盲';
  if (st.caught >= 2) return '偷懶慣犯';
  if (st.lost >= 2) return '跟丟大師';
  if (S.maxBags >= 6) return '人形衣架';
  if (st.drops >= 2) return '甩袋高手';
  if (st.wrong === 0 && st.right >= 3) return '假笑大師';
  return '下次自己來';
}
function aliveText() {
  const m = Math.floor(S.t / GAME_SECONDS * 420);
  return `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
}
async function endGame(kind) {
  if (S.over) return;
  S.over = true; camFocus = false; findTask = null; asking && asking.finish(-1); waits = [];
  cone.visible = false; $('warn').classList.remove('on');
  if (kind === 'dead') {
    P.collapsed = true; P.sitting = null;
    await sleep(900);
    H.yaw = faceToward(P.pos); say('欸你幹嘛……那你先幫我拿一下', 3);
  } else if (kind === 'mood') {
    say('你自己回家好了。', 3);
  } else {
    say('好啦，打烊了', 3);
  }
  await sleep(2600);
  const url = drawCard(kind);
  $('cardImg').src = url; $('save').href = url;
  $('end').classList.remove('hide');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function drawCard(kind) {
  const W = 1080, Hh = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d');
  const font = (w, s) => `${w} ${s}px "PingFang TC","Noto Sans TC",sans-serif`;
  const center = (t, y, f, c) => { g.font = f; g.fillStyle = c; g.textAlign = 'center'; g.fillText(t, W / 2, y); };
  const st = S.stats;
  const place = (shopContaining(P.pos) || {}).name || '2F 走廊';
  if (kind === 'dead') {
    g.fillStyle = '#2d2a33'; g.fillRect(0, 0, W, Hh);
    g.fillStyle = '#3b3644'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * W, Math.random() * Hh, 3, 3);
    // 墓碑
    g.fillStyle = '#9a96a3'; g.beginPath();
    g.moveTo(170, 1180); g.lineTo(170, 420); g.arc(540, 420, 370, Math.PI, 0); g.lineTo(910, 1180); g.closePath(); g.fill();
    g.fillStyle = '#7e7a88'; g.fillRect(120, 1160, 840, 70);
    center('R.I.P.', 300, font(900, 80), '#4a4652');
    center('這裡躺著一位男子', 420, font(900, 56), '#2d2a33');
    center(`享年 ${aliveText()}`, 510, font(800, 46), '#2d2a33');
    center(`遺物：提袋 ${S.bags} 個`, 590, font(700, 40), '#3b3644');
    center(`死因：陪逛`, 650, font(700, 40), '#3b3644');
    center('最後一句話', 760, font(700, 36), '#4a4652');
    center(`「${S.lastLine}」`, 830, font(900, 50), '#2d2a33');
    center(`被抓偷懶 ${st.caught} 次・說錯話 ${st.wrong} 次・跟丟 ${st.lost} 次`, 960, font(700, 30), '#3b3644');
    center(`稱號：${title()}`, 1060, font(900, 48), '#7a1f35');
    center('她的最後一句話：「那你先幫我拿一下」', 1300, font(700, 30), '#bdb8c8');
  } else if (kind === 'mood') {
    g.fillStyle = '#ffe3ea'; g.fillRect(0, 0, W, Hh);
    center('她先走了', 300, font(900, 110), '#7a1f35');
    center(`你被留在「${place}」`, 430, font(800, 48), '#3b2b33');
    center(`手上還有她的 ${S.bags} 個袋子`, 510, font(800, 48), '#3b2b33');
    center(`撐了 ${aliveText()}`, 640, font(700, 40), '#6b5560');
    center('你說的最後一句話', 760, font(700, 36), '#6b5560');
    center(`「${S.lastLine}」`, 840, font(900, 54), '#3b2b33');
    center(`被抓偷懶 ${st.caught} 次・說錯話 ${st.wrong} 次・跟丟 ${st.lost} 次`, 970, font(700, 30), '#6b5560');
    center(`稱號：${title()}`, 1080, font(900, 52), '#c0395f');
    center('她的訊息：「你自己回家好了。」', 1280, font(700, 32), '#a07a88');
  } else {
    g.fillStyle = '#fff6df'; g.fillRect(0, 0, W, Hh);
    g.strokeStyle = '#c99a2e'; g.lineWidth = 16; g.strokeRect(50, 50, W - 100, Hh - 100);
    center('陪逛倖存證明', 250, font(900, 90), '#7a5a12');
    center('21:00 商場打烊，你還站著', 380, font(800, 46), '#3b2f12');
    center(`最多同時拿 ${S.maxBags} 個袋子`, 500, font(700, 42), '#3b2f12');
    center(`說錯話 ${st.wrong} 次・偷懶被抓 ${st.caught} 次`, 570, font(700, 42), '#3b2f12');
    center(`剩餘體力 ${Math.round(S.stamina)}%・她的心情 ${Math.round(S.mood)}%`, 640, font(700, 42), '#3b2f12');
    center('你說的最後一句話', 780, font(700, 36), '#7a6a40');
    center(`「${S.lastLine}」`, 860, font(900, 54), '#3b2f12');
    center(`稱號：${title()}`, 1000, font(900, 54), '#c0395f');
    center('她說：「下週六再來一次。」', 1190, font(800, 40), '#7a5a12');
  }
  center('陪逛模擬器', Hh - 40 - (kind === 'win' ? 30 : 0), font(700, 26), kind === 'dead' ? '#6e6a78' : '#b09a9a');
  return cv.toDataURL('image/png');
}

// ================= 主迴圈 =================
let lastDt = 0, prev = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now; lastDt = dt;
  if (S.started && !S.over) {
    S.t += dt;
    const ready = waits.filter(w => w.t <= S.t); waits = waits.filter(w => w.t > S.t); ready.forEach(w => w.r());
    updatePlayer(dt); updateHer(dt); updateAsk(dt);
    if (S.stamina <= 0) endGame('dead');
    else if (S.mood <= 0) endGame('mood');
    else if (S.t >= GAME_SECONDS) endGame('win');
  } else if (S.over) {
    updatePlayer(dt);
    her.g.position.copy(H.pos); her.g.rotation.y = H.yaw;
  } else {
    her.g.position.copy(H.pos); her.g.rotation.y = H.yaw;
    me.g.position.copy(P.pos); me.g.rotation.y = P.yaw;
    camYaw = Math.PI + Math.sin(now / 3000) * 0.3;
  }
  updateCamera(dt);
  updateHUD(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
renderBags();
requestAnimationFrame(loop);

$('go').addEventListener('click', () => {
  $('start').classList.add('hide');
  S.started = true; camYaw = Math.PI;
  say('走吧，今天要逛到打烊喔', 3);
  // 試玩跳關：?jump=beauty / clothes / shoes
  const jump = new URLSearchParams(location.search).get('jump');
  const sh = ENTERABLE.has(jump) && shops.find(x => x.kind === jump);
  if (sh) {
    H.lastDoor = sh.i; H.pos.set(sh.side * 2, 0, sh.zc); P.pos.set(0, 0, sh.zc + 4);
    runShop(sh);
  }
});
$('again').addEventListener('click', () => location.reload());

// 測試用：?debug 可以在 console 操作
if (location.search.includes('debug')) window.DBG = { S, P, H, shops, runShop, endGame, cam: v => { camYaw = v; } };
