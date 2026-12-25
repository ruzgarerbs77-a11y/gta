import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ============================ AYARLAR ============================ */
const CITY_URL = './low_poly_city_v2.glb';
const BIKE_URL = './mt25-v2.glb';
const BIKE_LENGTH = 2.1;        // metre: motosiklet uzunluğu
const BIKE_FLIP = false;        // model ön tarafı +Z'ye bakıyorsa true yap
const IDLE_RPM = 1300;
const MAX_RPM = 12500;          // devir kesici (limiter)
const GEAR_TOP_KMH = [1, 45, 72, 98, 122, 146, 168];   // index 0 = N, kullanılmaz
const GEAR_ACCEL = [0, 8.2, 6.0, 4.5, 3.5, 2.8, 2.3];  // m/s²
const MAX_KMH = 190;
const CAR_RADIUS = 0.55;
const SHIFT_TIME = 0.18;

const HANDLE_C = new THREE.Vector3(0, -0.4, -0.9);     // gidon merkezi (kafa uzayında)
const HEAD_POS = new THREE.Vector3(0, 1.2, -0.45);     // sürücü gözü (motor uzayında)
const SHOULDER = {
  L: new THREE.Vector3(-0.2, -0.5, -0.05),
  R: new THREE.Vector3(0.2, -0.5, -0.05),
};
const ELBOW = {
  L: new THREE.Vector3(-0.3, -0.62, -0.4),
  R: new THREE.Vector3(0.3, -0.62, -0.4),
};

const DAY = { bg: 0x9fcdf0, fog: 0.0055, sun: 2.4, hemi: 1.1, head: 0 };
const NIGHT = { bg: 0x060911, fog: 0.012, sun: 0.05, hemi: 0.3, head: 90 };

const KEY_MAP = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'throttle', KeyW: 'throttle',
  ArrowDown: 'brake', KeyS: 'brake',
  Space: 'clutch', KeyC: 'clutch',
  KeyE: 'wheelie',
  KeyQ: 'gup', KeyZ: 'gdown',
  KeyM: 'mode', KeyN: 'day', KeyR: 'reset',
};
const HOLD_ACTIONS = new Set(['left', 'right', 'throttle', 'brake', 'clutch', 'wheelie']);
const TAP_ACTIONS = new Set(['gup', 'gdown', 'mode', 'day', 'reset']);

/* ============================ YARDIMCILAR ============================ */
const V3 = THREE.Vector3;
const AX_Y = new V3(0, 1, 0);
const UP = new V3(0, 1, 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const approach = (v, t, m) => v + clamp(t - v, -m, m);
const $ = (id) => document.getElementById(id);

const dom = {
  rotate: $('rotate-warning'),
  loading: $('loading'), loadFill: $('load-fill'), loadPct: $('load-percent'), loadNote: $('load-note'),
  start: $('start'), startBtn: $('start-btn'), startNote: $('start-note'),
  hud: $('hud'), controls: $('controls'),
  speed: $('speed'), gear: $('gear'), rpmFill: $('rpm-fill'), rpmText: $('rpm-text'),
  shift: $('shift-light'), wScore: $('wheelie-score'), wTime: $('wheelie-time'),
  mode: $('mode-btn'), day: $('day-btn'), toast: $('toast'), warn: $('warn'), flash: $('flash'),
};

/* ============================ DURUM ============================ */
const s = {
  started: false,
  auto: true,
  night: false,
  gear: 1,                       // 0 = N
  speed: 0,                      // m/s
  heading: 0,                    // yaw (rad)
  pos: new THREE.Vector2(0, 0),  // (x, z)
  spawn: new THREE.Vector2(0, 0),
  steer: 0,                      // -1 sol ... +1 sağ (yumuşatılmış)
  lean: 0,                       // + sağa yatış
  pitch: 0,                      // + burun yukarı (tek teker)
  throttle: 0,
  clutch: 0,
  rpm: IDLE_RPM,
  shiftTimer: 0,
  accel: 0,
  limiter: false,
  limTimer: 0,
  prevClutchOn: false,
  warnTimer: 0,
  wheelieTime: 0,
  wheelieScore: 0,
  fov: 75,
};

/* ============================ RENDERER / SAHNE ============================ */
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;   // mobilde hafif gölge
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(DAY.bg);
scene.fog = new THREE.FogExp2(DAY.bg, DAY.fog);   // atmosferik sis

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 1500);

const hemi = new THREE.HemisphereLight(0xffffff, 0x445060, DAY.hemi);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffffff, DAY.sun);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -9;
sun.shadow.camera.right = 9;
sun.shadow.camera.top = 9;
sun.shadow.camera.bottom = -9;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 220;
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(4000, 4000),
  new THREE.MeshStandardMaterial({ color: 0x2c2f34, roughness: 0.95 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.05;
ground.receiveShadow = true;
scene.add(ground);

/* ---------- Motosiklet hiyerarşisi ----------
   bikeRoot  : dünyadaki konum + yön (heading)
   leanGroup : yatış (z) ve tek teker (x), dönme noktası arka aks/yer
   modelGroup: GLB motosiklet
   head      : sürücü kafası (kamera + kokpit) */
const bikeRoot = new THREE.Group();
scene.add(bikeRoot);
const leanGroup = new THREE.Group();
bikeRoot.add(leanGroup);
const modelGroup = new THREE.Group();
leanGroup.add(modelGroup);
const head = new THREE.Group();
head.position.copy(HEAD_POS);
leanGroup.add(head);
head.add(camera);

// Far (gece sürüşünde asfaltı aydınlatan SpotLight)
const headlight = new THREE.SpotLight(0xfff1d6, 0, 140, Math.PI / 5.5, 0.45, 1.1);
headlight.position.set(0, 0.8, -2.05);
const headTarget = new THREE.Object3D();
headTarget.position.set(0, 0.2, -30);
leanGroup.add(headlight, headTarget);
headlight.target = headTarget;

// Egzoz alevi + ışık
const flame = new THREE.Mesh(
  new THREE.ConeGeometry(0.1, 0.6, 8),
  new THREE.MeshBasicMaterial({
    color: 0xff7a1a, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false,
  })
);
flame.rotation.x = Math.PI / 2;
flame.position.set(0.16, 0.35, 0.4);
flame.visible = false;
leanGroup.add(flame);

const exhaustLight = new THREE.PointLight(0xff7a1a, 0, 6, 2);
exhaustLight.position.set(0.16, 0.35, 0.2);
leanGroup.add(exhaustLight);

/* ---------- Malzemeler ---------- */
const bikeMat = new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0.75, roughness: 0.28 });
const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6 });
const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.5, metalness: 0.1 });
const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 });

/* ---------- Kollar ve eldivenler (birinci şahıs) ----------
   Kol uzunlukları CapsuleGeometry(r, 1, ...) ile çizilip scale.y ile uzatılır. */
const limbGeo = new THREE.CapsuleGeometry(0.05, 1, 6, 10);
const handGeo = new THREE.SphereGeometry(0.06, 14, 10);
const _d = new V3();

function placeLimb(mesh, a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length();
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, _d.normalize());
  mesh.scale.set(1, Math.max(len - 2 * r, 0.001), 1);
}

const mkLimb = (mat) => { const m = new THREE.Mesh(limbGeo, mat); head.add(m); return m; };
const mkHand = () => { const m = new THREE.Mesh(handGeo, gloveMat); m.scale.set(1, 0.8, 1.3); head.add(m); return m; };

const upperL = mkLimb(sleeveMat);
const upperR = mkLimb(sleeveMat);
const foreL = mkLimb(sleeveMat);
const foreR = mkLimb(sleeveMat);
const handL = mkHand();
const handR = mkHand();
placeLimb(upperL, SHOULDER.L, ELBOW.L, 0.05);
placeLimb(upperR, SHOULDER.R, ELBOW.R, 0.05);

// Kask siperliği (üst kenar)
const visor = new THREE.Mesh(
  new THREE.PlaneGeometry(1.2, 0.1),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false })
);
visor.position.set(0, 0.2, -0.3);
head.add(visor);

/* ============================ MODEL KURULUMU ============================ */
function bbox(o) {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o);
}

// GLB motosikleti: uzun ekseni Z'ye hizala, 2.1 m'ye ölçekle, tekerleri y=0'a oturt,
// arka ucu (max z) orijine al.
function fitBike(obj) {
  const wrap = new THREE.Group();
  wrap.add(obj);

  let box = bbox(wrap);
  let sz = box.getSize(new V3());
  if (sz.x > sz.z) wrap.rotation.y = Math.PI / 2;
  if (BIKE_FLIP) wrap.rotation.y += Math.PI;

  box = bbox(wrap);
  sz = box.getSize(new V3());
  wrap.scale.setScalar(BIKE_LENGTH / Math.max(sz.z, 0.001));

  box = bbox(wrap);
  wrap.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -box.max.z);
  return wrap;
}

// Model yoksa aynı pipeline'dan geçecek geçici motosiklet
function buildFallbackBike() {
  const g = new THREE.Group();
  const tire = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 });

  const wheel = (z) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.14, 16), tire);
    m.rotation.z = Math.PI / 2;
    m.position.set(0, 0.3, z);
    m.castShadow = true;
    g.add(m);
  };
  const part = (w, h, d, x, y, z, mat = bikeMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
  };

  wheel(-0.2);
  wheel(-1.55);
  part(0.3, 0.3, 0.8, 0, 0.75, -0.8);      // depo
  part(0.25, 0.1, 0.5, 0, 0.92, -0.35);    // koltuk
  part(0.14, 0.2, 0.7, 0, 0.55, -1.0);     // motor bloğu
  part(0.7, 0.04, 0.04, 0, 1.02, -1.35);   // gidon
  part(0.06, 0.6, 0.06, 0, 0.8, -1.5);     // ön çatal
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), lightMat);
  lamp.position.set(0, 0.85, -1.9);
  g.add(lamp);
  return g;
}

// GLB'deki parçaları siyah metalik boyar; far/ışık isimli parçalara emissive verir
function paintBike(obj) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = false;
    const n = `${o.name || ''} ${(o.material && o.material.name) || ''}`;
    o.material = /(far|headlight|head_light|lamp|light)/i.test(n) ? lightMat : bikeMat;
  });
}

// Şehir yapılarının çarpışma kutuları (yerden yüksek, dev olmayan mesh'ler)
const colliders = [];
let cityBounds = new THREE.Box3(new V3(-1e4, -1e4, -1e4), new V3(1e4, 1e4, 1e4));

function buildColliders(root) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const b = new THREE.Box3().setFromObject(o);
    const sz = b.getSize(new V3());
    if (sz.y < 2.5) return;                       // yol, kaldırım, zemin
    if (sz.x > 150 || sz.z > 150) return;         // dev zemin parçaları
    colliders.push(b);
  });
}

// Model yoksa geçici şehir (ızgara bloklar + yollar)
function buildFallbackCity() {
  const g = new THREE.Group();
  const P = 54;   // blok aralığı (bina + yol)
  const B = 40;   // blok boyutu
  const palette = [0x6b6f78, 0x7d7a70, 0x575d66, 0x8a8478, 0x4f5c6b]
    .map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  for (let i = -5; i <= 5; i++) {
    for (let j = -5; j <= 5; j++) {
      const h = 6 + Math.random() * 34;
      const w = B * (0.55 + Math.random() * 0.35);
      const d = B * (0.55 + Math.random() * 0.35);
      const m = new THREE.Mesh(boxGeo, palette[(Math.random() * palette.length) | 0]);
      m.scale.set(w, h, d);
      m.position.set(i * P, h / 2, j * P);
      m.receiveShadow = true;
      g.add(m);
    }
  }
  return g;
}

/* ============================ ÇARPIŞMA ============================ */
const hitInfo = { nx: 0, nz: 0, pen: 0 };

// Daire (x,z, r) ile kutu arasında çakışma. Çakışma varsa hitInfo doldurulur.
function collideCircle(x, z, r) {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (x < b.min.x - r || x > b.max.x + r || z < b.min.z - r || z > b.max.z + r) continue;

    const cx = clamp(x, b.min.x, b.max.x);
    const cz = clamp(z, b.min.z, b.max.z);
    const dx = x - cx;
    const dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 > r * r) continue;

    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      hitInfo.nx = dx / d;
      hitInfo.nz = dz / d;
      hitInfo.pen = r - d;
    } else {
      // Merkez kutunun içinde: en yakın yüzeyden dışarı it
      const l = x - b.min.x, rr = b.max.x - x, bk = z - b.min.z, fr = b.max.z - z;
      const m = Math.min(l, rr, bk, fr);
      if (m === l) { hitInfo.nx = -1; hitInfo.nz = 0; hitInfo.pen = l + r; }
      else if (m === rr) { hitInfo.nx = 1; hitInfo.nz = 0; hitInfo.pen = rr + r; }
      else if (m === bk) { hitInfo.nx = 0; hitInfo.nz = -1; hitInfo.pen = bk + r; }
      else { hitInfo.nx = 0; hitInfo.nz = 1; hitInfo.pen = fr + r; }
    }
    return hitInfo;
  }
  return null;
}

function resolveWorld() {
  let impact = null;
  for (let it = 0; it < 3; it++) {
    const h = collideCircle(s.pos.x, s.pos.y, CAR_RADIUS);
    if (!h) break;
    s.pos.x += h.nx * h.pen;
    s.pos.y += h.nz * h.pen;
    impact = { nx: h.nx, nz: h.nz };
  }

  if (impact) {
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    const into = fx * impact.nx + fz * impact.nz;  // negatif = duvara doğru
    if (into < -0.25 && s.speed > 1) {
      if (s.speed > 8) toast('ÇARPMA!');
      s.speed *= 0.3;
    } else {
      s.speed *= 0.98;
    }
  }

  // Harita sınırı
  const cx = clamp(s.pos.x, cityBounds.min.x + 2, cityBounds.max.x - 2);
  const cz = clamp(s.pos.y, cityBounds.min.z + 2, cityBounds.max.z - 2);
  if (cx !== s.pos.x || cz !== s.pos.y) {
    s.speed *= 0.5;
    s.pos.set(cx, cz);
  }
}

function findSpawn() {
  const c = cityBounds.getCenter(new V3());
  for (let ring = 0; ring < 60; ring++) {
    const steps = ring === 0 ? 1 : 24;
    for (let a = 0; a < steps; a++) {
      const ang = (a / steps) * Math.PI * 2;
      const x = c.x + Math.cos(ang) * ring * 6;
      const z = c.z + Math.sin(ang) * ring * 6;
      if (!collideCircle(x, z, CAR_RADIUS + 1)) return new THREE.Vector2(x, z);
    }
  }
  return new THREE.Vector2(c.x, c.z);
}

/* ============================ FİZİK ============================ */
function shift(d) {
  const g = s.gear + d;
  if (g < 0 || g > 6) return;
  s.gear = g;
  s.shiftTimer = SHIFT_TIME;
}

function fall() {
  s.speed *= 0.25;
  s.pitch = 0;
  s.warnTimer = 0;
  s.wheelieTime = 0;
  toast('DÜŞTÜN! Motor dengeye alındı');
}

function update(dt) {
  const act = activeActions();
  const has = (a) => act.has(a);
  const k = (r) => Math.min(1, dt * r);

  // Girdi yumuşatma
  s.throttle += ((has('throttle') ? 1 : 0) - s.throttle) * k(10);
  s.clutch += ((has('clutch') ? 1 : 0) - s.clutch) * k(14);
  const steerIn = (has('right') ? 1 : 0) - (has('left') ? 1 : 0);
  s.steer += (steerIn - s.steer) * k(7);

  // Boştan kalkış (otomatik)
  if (s.auto && s.gear === 0 && s.clutch < 0.3 && s.throttle > 0.1) s.gear = 1;
  const clutchOn = s.clutch > 0.5 || s.gear === 0;

  // Debriyajı bırakma: ani tork ile fırlama
  if (s.prevClutchOn && !clutchOn && s.throttle > 0.5) {
    s.speed += (s.rpm / MAX_RPM) * (s.gear <= 2 ? 4.5 : 2.2);
  }
  s.prevClutchOn = clutchOn;

  const kmh = s.speed * 3.6;

  // Otomatik vites
  if (s.auto && !clutchOn && s.shiftTimer <= 0) {
    if (s.rpm > 10800 && s.gear < 6 && s.throttle > 0.3) shift(1);
    else if (s.rpm < 3800 && s.gear > 1) shift(-1);
  }

  // Motor devri
  let driven = false;
  let rawRpm = IDLE_RPM;
  if (clutchOn) {
    // Debriyaj: motor boşta, gaza göre serbest devir
    const target = IDLE_RPM + s.throttle * (MAX_RPM + 400 - IDLE_RPM);
    s.rpm += (target - s.rpm) * k(5);
  } else {
    // Tekerlek hızı ile motor bağlı
    driven = true;
    rawRpm = IDLE_RPM + (kmh / GEAR_TOP_KMH[s.gear]) * (MAX_RPM - IDLE_RPM);
    s.rpm = rawRpm;
  }
  const limiterCut = driven ? rawRpm >= MAX_RPM : s.rpm >= MAX_RPM - 5;
  s.rpm = clamp(s.rpm, IDLE_RPM, MAX_RPM);
  s.limiter = limiterCut && s.throttle > 0.4;

  // İvme / yavaşlama
  let a = 0;
  if (driven && s.shiftTimer <= 0) {
    if (!limiterCut && s.throttle > 0.02) {
      a += GEAR_ACCEL[s.gear] * s.throttle * Math.max(0, 1 - (kmh / MAX_KMH) ** 2);
    } else if (s.throttle <= 0.02) {
      a -= 1.2;   // motor freni
    }
  }
  a -= 0.1 + 0.0008 * s.speed * s.speed;   // yuvarlanma + hava direnci
  if (has('brake')) a -= 13;
  s.speed = clamp(s.speed + a * dt, 0, MAX_KMH / 3.6);
  s.accel = a;
  s.shiftTimer = Math.max(0, s.shiftTimer - dt);

  // Tek teker (wheelie): buton veya yüksek tork
  const torque = driven && s.gear === 1 && s.throttle > 0.9 && kmh > 4 && kmh < 40;
  let pt = 0;
  if (has('wheelie') && kmh > 2) pt = 0.3;
  else if (torque) pt = 0.24;
  if (pt > 0 && s.gear <= 2) pt += s.throttle * 0.22;
  if (s.pitch > 0.45) pt = Math.min(pt, 0.5);    // otomatik denge sınırı
  if (kmh < 2) pt = 0;
  const rate = pt > s.pitch ? 2.2 : (s.pitch > 0.45 ? 4.5 : 2.8);
  s.pitch = approach(s.pitch, pt, rate * dt);

  // Düşme uyarısı: uzun süre aşırı açıda kalırsa düşer
  if (s.pitch > 0.45) {
    s.warnTimer += dt;
    if (s.warnTimer > 1.2) fall();
  } else {
    s.warnTimer = Math.max(0, s.warnTimer - dt * 0.5);
  }

  // Tek teker süresi ve puanı
  if (s.pitch > 0.12 && kmh > 3) {
    s.wheelieTime += dt;
    s.wheelieScore += dt * kmh * (s.pitch / 0.3);
  } else {
    s.wheelieTime = 0;
  }

  // Viraj: yatış ve yön
  const leanT = s.steer * Math.min(kmh / 45, 1) * 0.6 * (s.pitch > 0.12 ? 0.3 : 1);
  s.lean += (leanT - s.lean) * k(5);
  const turnRate = 1.7 * Math.min(1, kmh / 12) * (1 - 0.45 * Math.min(kmh / 130, 1));
  s.heading -= s.steer * turnRate * dt;

  // Hareket
  s.pos.x += -Math.sin(s.heading) * s.speed * dt;
  s.pos.y += -Math.cos(s.heading) * s.speed * dt;
  resolveWorld();
}

/* ============================ GÖRSEL GÜNCELLEME ============================ */
const _grip = new V3();
const _gripR = new V3();

function updateVisuals(dt) {
  bikeRoot.position.set(s.pos.x, 0, s.pos.y);
  bikeRoot.rotation.y = s.heading;
  leanGroup.rotation.set(s.pitch, 0, -s.lean);   // pitch x, lean z (sağa yatış = negatif z)

  // Gidon açısı: sağa dönüşte gidon sağa döner
  const ang = -s.steer * 0.5;
  const gL = _grip.set(-0.34, 0, 0).applyAxisAngle(AX_Y, ang).add(HANDLE_C);
  const gR = _gripR.set(0.34, 0, 0).applyAxisAngle(AX_Y, ang).add(HANDLE_C);

  placeLimb(foreL, ELBOW.L, gL, 0.045);
  placeLimb(foreR, ELBOW.R, gR, 0.045);

  handL.position.copy(gL);
  handL.rotation.set(0, ang, 0);
  handL.scale.set(1, 0.8, 1.3 - 0.25 * s.clutch);   // debriyajda parmaklar sıkışır

  handR.position.copy(gR);
  handR.rotation.set(s.throttle * 0.5, ang, 0);     // gazda sağ bilek döner

  // Hız: FOV 75 → 95
  const kmh = s.speed * 3.6;
  const targetFov = 75 + 20 * Math.min(kmh / 150, 1);
  s.fov += (targetFov - s.fov) * Math.min(1, dt * 3);
  if (Math.abs(camera.fov - s.fov) > 0.01) {
    camera.fov = s.fov;
    camera.updateProjectionMatrix();
  }

  // Güneş gölgesi motosikletin etrafında
  sun.position.set(s.pos.x + 40, 80, s.pos.y + 30);
  sun.target.position.set(s.pos.x, 0, s.pos.y);

  // Egzoz alevi (devir kesicide)
  const flameOn = s.limiter && Math.random() > 0.15;
  flame.visible = flameOn;
  exhaustLight.intensity = flameOn ? 6 : 0;
  if (flameOn) flame.scale.set(1, 0.7 + Math.random() * 0.7, 1);
  dom.flash.classList.toggle('on', s.limiter && Math.random() > 0.3);
}

/* ============================ HUD ============================ */
function updateHUD() {
  const kmh = s.speed * 3.6;
  dom.speed.textContent = Math.round(kmh);
  dom.gear.textContent = s.gear === 0 ? 'N' : String(s.gear);
  dom.rpmFill.style.width = ((s.rpm / MAX_RPM) * 100).toFixed(1) + '%';
  dom.rpmFill.classList.toggle('hot', s.rpm >= 10000);
  dom.rpmText.textContent = Math.round(s.rpm) + ' RPM';
  dom.shift.classList.toggle('on', s.rpm >= 10000);
  dom.wScore.textContent = Math.round(s.wheelieScore);
  dom.wTime.textContent = s.wheelieTime.toFixed(1);
  dom.warn.classList.toggle('hidden', s.pitch <= 0.45);
}

let toastTimer = 0;
function toast(msg, ms = 1500) {
  dom.toast.textContent = msg;
  dom.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('show'), ms);
}

function applyTime() {
  const T = s.night ? NIGHT : DAY;
  scene.background.setHex(T.bg);
  scene.fog.color.setHex(T.bg);
  scene.fog.density = T.fog;
  sun.intensity = T.sun;
  hemi.intensity = T.hemi;
  headlight.intensity = T.head;
  dom.day.textContent = s.night ? 'GÜNDÜZ' : 'GECE';
}

function toggleMode() {
  s.auto = !s.auto;
  dom.mode.textContent = s.auto ? 'OTO' : 'MAN';
  toast(s.auto ? 'Otomatik vites' : 'Manuel vites');
}

function resetBike() {
  s.pos.copy(s.spawn);
  s.heading = 0;
  s.speed = 0;
  s.pitch = 0;
  s.lean = 0;
  s.steer = 0;
  s.gear = 1;
  s.rpm = IDLE_RPM;
  s.shiftTimer = 0;
  s.warnTimer = 0;
  s.wheelieTime = 0;
  s.wheelieScore = 0;
  toast('Sıfırlandı');
}

/* ============================ GİRDİ ============================ */
const holds = new Map();   // dokunma kimliği / fare -> aksiyon
const keyHeld = new Set();

function doTap(a) {
  if (a === 'gup') shift(1);
  else if (a === 'gdown') shift(-1);
  else if (a === 'mode') toggleMode();
  else if (a === 'day') { s.night = !s.night; applyTime(); }
  else if (a === 'reset') resetBike();
}

function fire(a) {
  if (TAP_ACTIONS.has(a)) doTap(a);
}

function actionAt(x, y) {
  const el = document.elementFromPoint(x, y);
  const btn = el && el.closest ? el.closest('[data-action]') : null;
  return btn && dom.controls.contains(btn) ? btn.dataset.action : null;
}

function activeActions() {
  const set = new Set();
  for (const a of holds.values()) set.add(a);
  for (const c of keyHeld) {
    const a = KEY_MAP[c];
    if (a && HOLD_ACTIONS.has(a)) set.add(a);
  }
  return set;
}

function refreshButtons() {
  const act = activeActions();
  document.querySelectorAll('[data-action]').forEach((b) => {
    b.classList.toggle('pressed', act.has(b.dataset.action));
  });
}

// Çoklu dokunmatik: her parmak kendi aksiyonunu taşır
dom.controls.addEventListener('touchstart', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    const a = actionAt(t.clientX, t.clientY);
    if (a) {
      holds.set('t' + t.identifier, a);
      fire(a);
    }
  }
  refreshButtons();
}, { passive: false });

dom.controls.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    const key = 't' + t.identifier;
    const a = actionAt(t.clientX, t.clientY);
    if (a) {
      if (holds.get(key) !== a) {
        holds.set(key, a);
        fire(a);
      }
    } else {
      holds.delete(key);
    }
  }
  refreshButtons();
}, { passive: false });

const endTouch = (e) => {
  for (const t of e.changedTouches) holds.delete('t' + t.identifier);
  refreshButtons();
};
dom.controls.addEventListener('touchend', endTouch);
dom.controls.addEventListener('touchcancel', endTouch);

// Masaüstü test için fare
dom.controls.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse') return;
  const btn = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!btn) return;
  holds.set('m', btn.dataset.action);
  fire(btn.dataset.action);
  refreshButtons();
});
window.addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'mouse') return;
  holds.delete('m');
  refreshButtons();
});

// Klavye
window.addEventListener('keydown', (e) => {
  const a = KEY_MAP[e.code];
  if (!a) return;
  e.preventDefault();
  if (TAP_ACTIONS.has(a)) {
    if (!e.repeat) fire(a);
  } else {
    keyHeld.add(e.code);
  }
  refreshButtons();
});
window.addEventListener('keyup', (e) => {
  keyHeld.delete(e.code);
  refreshButtons();
});

// Mobil tarayıcı yakınlaştırma / kaydırma engelleme
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEnd < 300) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

/* ============================ SES (Web Audio) ============================ */
const audio = { ctx: null, master: null, filter: null, eng: null, osc1: null, osc2: null, noise: null };

function initAudio() {
  if (!audio.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();

    const master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 3;

    const eng = ctx.createGain();
    eng.gain.value = 0;
    filter.connect(eng);
    eng.connect(master);

    // Çift silindir: iki hafif detune'lu osilatör (vuruntulu ikiz ses)
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 22;
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 22;
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    osc1.connect(filter);
    osc2.connect(g2);
    g2.connect(filter);
    osc1.start();
    osc2.start();

    // Devir kesici "rat-tat" için kısa gürültü
    const len = Math.floor(ctx.sampleRate * 0.05);
    const noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    Object.assign(audio, { ctx, master, filter, eng, osc1, osc2, noise });
  }
  if (audio.ctx.state === 'suspended') audio.ctx.resume();
}

function burst() {
  const ctx = audio.ctx;
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = audio.noise;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.8, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
  src.connect(g);
  g.connect(audio.master);
  src.start(now);
  src.stop(now + 0.035);
}

function updateAudio(dt) {
  if (audio.ctx) {
    const t = audio.ctx.currentTime;
    const f = s.rpm / 60;   // ikiz silindir ateşleme frekansı (yaklaşık)
    audio.osc1.frequency.setTargetAtTime(f, t, 0.02);
    audio.osc2.frequency.setTargetAtTime(f * 1.02, t, 0.02);
    audio.filter.frequency.setTargetAtTime(350 + (s.rpm / MAX_RPM) * 2400, t, 0.03);
    const vol = s.started ? 0.1 + 0.25 * s.throttle + 0.1 * (s.rpm / MAX_RPM) : 0;
    audio.eng.gain.setTargetAtTime(vol, t, 0.05);
  }

  if (s.limiter && audio.ctx) {
    s.limTimer -= dt;
    if (s.limTimer <= 0) {
      burst();
      s.limTimer = 0.055;
    }
  } else {
    s.limTimer = 0;
  }
}

/* ============================ YÜKLEME ============================ */
function setLoading(p) {
  const v = Math.round(clamp(p, 0, 1) * 100);
  dom.loadFill.style.width = v + '%';
  dom.loadPct.textContent = '%' + v;
}

function loadGLB(loader, url, onProgress) {
  return new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => resolve(gltf.scene),
      (ev) => { if (ev.lengthComputable) onProgress(ev.loaded / ev.total); },
      (err) => { console.warn('GLB yüklenemedi:', url, err); resolve(null); }
    );
  });
}

async function boot() {
  const loader = new GLTFLoader();
  const prog = { city: 0, bike: 0 };
  const refresh = () => setLoading(prog.city * 0.65 + prog.bike * 0.35);

  const [cityRaw, bikeRaw] = await Promise.all([
    loadGLB(loader, CITY_URL, (p) => { prog.city = p; refresh(); }).then((r) => { prog.city = 1; refresh(); return r; }),
    loadGLB(loader, BIKE_URL, (p) => { prog.bike = p; refresh(); }).then((r) => { prog.bike = 1; refresh(); return r; }),
  ]);

  const notes = [];

  // Şehir
  let city;
  if (cityRaw) {
    city = cityRaw;
  } else {
    notes.push('low_poly_city_v2.glb bulunamadı; geçici şehir kullanılıyor.');
    city = buildFallbackCity();
  }
  scene.add(city);
  city.updateMatrixWorld(true);
  const cb = bbox(city);
  city.position.y = -cb.min.y;     // yol seviyesini y=0'a getir
  cityBounds = bbox(city);
  city.traverse((o) => { if (o.isMesh) { o.castShadow = false; } });
  buildColliders(city);

  // Motosiklet
  let bikeWrap;
  if (bikeRaw) {
    paintBike(bikeRaw);
    bikeWrap = fitBike(bikeRaw);
  } else {
    notes.push('mt25-v2.glb bulunamadı; geçici motosiklet kullanılıyor.');
    bikeWrap = fitBike(buildFallbackBike());
  }
  modelGroup.add(bikeWrap);

  // Başlangıç konumu
  s.spawn.copy(findSpawn());
  s.pos.copy(s.spawn);

  applyTime();
  dom.startNote.textContent = notes.join(' ');
  dom.loading.classList.add('hidden');
  dom.start.classList.remove('hidden');
  setLoading(1);
}

dom.startBtn.addEventListener('click', () => {
  initAudio();
  try {
    const fs = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
    if (fs && fs.catch) fs.catch(() => {});
  } catch (_) { /* tam ekran reddedilebilir */ }
  try {
    const lock = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape');
    if (lock && lock.catch) lock.catch(() => {});
  } catch (_) { /* kilit desteklenmeyebilir */ }

  dom.start.classList.add('hidden');
  dom.hud.classList.remove('hidden');
  dom.controls.classList.remove('hidden');
  s.started = true;
});

/* ============================ DÖNGÜ ============================ */
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const portrait = window.innerHeight > window.innerWidth;
  dom.rotate.classList.toggle('hidden', !portrait);

  if (s.started && !portrait) update(dt);
  updateVisuals(dt);
  updateAudio(dt);
  updateHUD();
  renderer.render(scene, camera);
});

boot().catch((err) => {
  console.error(err);
  dom.loadNote.textContent = 'Yükleme hatası: ' + (err && err.message ? err.message : err);
});
