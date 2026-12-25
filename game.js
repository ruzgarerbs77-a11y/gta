import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import * as CANNON from 'cannon-es';

/* ================= Sabitler ================= */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CHAR_URL = './char.glb';            // gerçek insan modeli (varsa kullanılır)
const CAR_URL = './car.glb';
const MODEL_YAW_OFFSET = Math.PI;         // karakter ters bakarsa 0 yap
const CAR_YAW_OFFSET = Math.PI;           // araç ters giderse 0 yap
const CAR_LEN = 4.3;
const WHEEL_NAME = /wheel|tyre|tire|tekerlek|rim/i;
const ROAD_Z = -72;
const LANE = {a: ROAD_Z - 2.6, b: ROAD_Z + 2.6, parked: ROAD_Z - 4.6};
const CAR_COLORS = [0xd9303a, 0x2c6fd1, 0xf2f2f0, 0x1f2a36, 0x7d8b99, 0x3c8f4e, 0xf0a020, 0x6d3f8c];
const TAXI_COLOR = 0xf2b705;
const POI = {
  packets: [new THREE.Vector3(-20, 0, -10), new THREE.Vector3(35, 0, 20), new THREE.Vector3(-55, 0, 40)],
  tower: new THREE.Vector3(60, 0, -60)
};
const OBJ = ['Hedef: 1. veri paketi (Karaköy sahili)', 'Hedef: 2. veri paketi (sokak boyunca)', 'Hedef: 3. veri paketi (sahil iskelesi)', 'Hedef: Galata Kulesi'];
const LINES = {
  intro: ['Akşamüstü Karaköy\u2019de uyandın. Cebinde şifreli bir not var.', '\u201CÜç veri paketi. Boğaz\u2019ın elektrik hattını bu gece kör edecekler. Önce paketleri bul.\u201D'],
  pick: ['Birinci paket bulundu. İçindeki kodlar bir vapur rotasına işaret ediyor.', 'İkinci paket: sahte bir kimlik kartı. Biri seni izliyor olabilir.', 'Üçüncü paket hazır. Son durak Galata Kulesi, kanal orada açılacak.'],
  win: 'Veriler teslim edildi. Boğaz bu gece karanlığa gömülmedi.',
  lose: 'Süre doldu. Paketler elden çıktı, şehir karanlıkta kaldı.'
};
const QUAL = {
  low: {dpr: 1, shadow: false, area: 0, bldg: 24, traffic: 3},
  mid: {dpr: 1.4, shadow: true, area: 30, bldg: 40, traffic: 5},
  high: {dpr: 1.75, shadow: true, area: 60, bldg: 60, traffic: 8}
};
const SUN_OFFSET = new THREE.Vector3(-70, 24, 46);

/* Kontroller: anahtar, etiket, mod, varsayılan konum (ekranın oranı) */
const CTL = [
  ['joy', 'Joystick', 'foot', [.03, .5]],
  ['bRun', 'Koş', 'foot', [.87, .42]],
  ['bJump', 'Zıpla', 'foot', [.93, .62]],
  ['bE', 'ETKİLEŞİM', 'foot', [.78, .82]],
  ['bLeft', '◀', 'car', [.03, .58]],
  ['bRight', '▶', 'car', [.17, .58]],
  ['bGas', 'GAZ', 'car', [.70, .18]],
  ['bBrake', 'FREN', 'car', [.84, .20]],
  ['bHand', 'EL FRENİ', 'car', [.84, .50]],
  ['bDrift', 'DRİFT', 'car', [.70, .60]],
  ['bHorn', 'KORNA', 'car', [.84, .72]],
  ['bExit', 'İNE', 'car', [.70, .84]]
];
const FOOT_K = new Set(CTL.filter(c => c[2] === 'foot').map(c => c[0]));
const CAR_K = new Set(CTL.filter(c => c[2] === 'car').map(c => c[0]));
const DEF = Object.fromEntries(CTL.map(c => [c[0], c[3]]));

/* Ayarlar (tarayıcıda saklanır) */
const st = {fov: 48, sens: 1, btn: 74, vol: .5, layout: {}, vis: {}};
try { Object.assign(st, JSON.parse(localStorage.getItem('bogaz_v3') || '{}')); } catch (e) { /* yoksay */ }
function saveSt() { try { localStorage.setItem('bogaz_v3', JSON.stringify(st)); } catch (e) { /* yoksay */ } }

const S = {started: false, stage: 0, time: 300, over: false};
const IN = {gas: false, brake: false, hand: false, drift: false, left: false, right: false, run: false,
  jumpReq: false, honkReq: false, interactReq: false};
const keys = {};
let t = 0, yaw = 0, pitch = .3, introT = 0;
let nearNow = false, paused = false, editMode = false;
let vy = 0, onGround = true, walkDist = 0, shake = 0, airBlend = 0;
let driving = false, drivenCar = null, carYaw = 0, driveYaw0 = 0, steerVis = 0, lastDriving = false;
const carVel = {x: 0, z: 0};
let audio = null, muted = false;
const cars = [], buildings = [], crates = [], packetObjs = [];
let carTemplate = null, carClips = [], parkedTaxi = null;
let model = null, mixer = null, acts = {}, curAct = null, human = null, bones = null;

/* ================= Renderer, sahne, gökyüzü ================= */
const renderer = new THREE.WebGLRenderer({canvas: $('c'), antialias: true, powerPreference: 'high-performance'});
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xe6c39a, .0022);
const camera = new THREE.PerspectiveCamera(st.fov, 1, .1, 700);

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: {
    top: {value: new THREE.Color(0x3d6fb3)}, mid: {value: new THREE.Color(0x9fc3e0)},
    hor: {value: new THREE.Color(0xffd6a0)}, sunDir: {value: SUN_OFFSET.clone().normalize()}
  },
  vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 top,mid,hor,sunDir; varying vec3 vP;
    void main(){
      float h = clamp(vP.y,0.0,1.0);
      vec3 c = mix(hor, mid, smoothstep(0.0,0.25,h));
      c = mix(c, top, smoothstep(0.2,0.9,h));
      float s = max(dot(normalize(vP), normalize(sunDir)), 0.0);
      c += vec3(1.0,.65,.35) * pow(s, 6.0) * .55 + vec3(1.0,.9,.7) * pow(s, 500.0);
      gl_FragColor = vec4(c, 1.0);
    }`
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat));
{
  const pm = new THREE.PMREMGenerator(renderer);
  const envS = new THREE.Scene();
  envS.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat));
  scene.environment = pm.fromScene(envS, 0, .1, 1000).texture;
}
scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x6b5040, .7));
const sun = new THREE.DirectionalLight(0xffb36b, 2.6);
sun.position.copy(SUN_OFFSET);
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.bias = -.0008;
scene.add(sun); scene.add(sun.target);
const player = new THREE.Group();
scene.add(player);

/* ================= Yardımcılar ================= */
function noiseTex(base, speck, rep) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = `rgba(${Math.random() < .5 ? 0 : 255},${Math.random() < .5 ? 0 : 255},${Math.random() < .5 ? 0 : 255},${speck})`;
    x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const tx = new THREE.CanvasTexture(cv);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(rep[0], rep[1]);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}
function windowsTex() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 12; j++) {
    x.fillStyle = Math.random() < .42 ? '#ffc977' : '#0a0a10';
    x.fillRect(i * 32 + 8, j * 21 + 6, 16, 11);
  }
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(2, 2);
  return tx;
}
const matOf = (c, r = .85) => new THREE.MeshStandardMaterial({color: c, roughness: r});
function mesh(geo, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
function clearOfPOI(x, z) {
  if (Math.hypot(x, z) < 10) return false;
  for (const p of [...POI.packets, POI.tower]) if (Math.hypot(x - p.x, z - p.z) < 12) return false;
  return true;
}
function getRoadSurfaceY(x, z) {
  return (z > -66 && z <= -62 && Math.abs(x) < 170) ? .15 : 0;
}

/* ================= Şehir ================= */
function buildWorld() {
  const ground = mesh(new THREE.PlaneGeometry(400, 200), new THREE.MeshStandardMaterial({map: noiseTex('#5a5a48', .05, [40, 20]), roughness: .95}), 0, 0, 20, false);
  ground.rotation.x = -Math.PI / 2; scene.add(ground);

  const water = mesh(new THREE.PlaneGeometry(600, 120, 90, 14), new THREE.MeshStandardMaterial({color: 0x1d4f6e, roughness: .12, metalness: .15}), 0, -.2, -140, false);
  water.rotation.x = -Math.PI / 2; scene.userData.water = water; scene.add(water);

  const road = mesh(new THREE.PlaneGeometry(340, 12), new THREE.MeshStandardMaterial({map: noiseTex('#2b2b30', .06, [30, 3]), roughness: .92}), 0, .01, ROAD_Z, false);
  road.rotation.x = -Math.PI / 2; scene.add(road);
  scene.add(mesh(new THREE.BoxGeometry(340, .15, 4), new THREE.MeshStandardMaterial({map: noiseTex('#8c8680', .05, [60, 1]), roughness: .9}), 0, .075, -64, false));
  scene.add(mesh(new THREE.BoxGeometry(340, .3, .6), matOf(0xb9b4aa, .8), 0, .15, -78.6, false));
  scene.add(mesh(new THREE.BoxGeometry(340, .08, .08), new THREE.MeshStandardMaterial({color: 0x444850, metalness: .6, roughness: .4}), 0, .9, -79.2, false));

  const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.5, .18), new THREE.MeshBasicMaterial({color: 0xf2efe4}), 110);
  const m4 = new THREE.Matrix4(), flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  for (let i = 0; i < 110; i++) { m4.copy(flat); m4.setPosition(-330 + i * 6, .03, ROAD_Z); dashes.setMatrixAt(i, m4); }
  scene.add(dashes);
  const zebraM = new THREE.MeshBasicMaterial({color: 0xe8e6dd});
  for (const cx of [-30, 55]) for (let i = 0; i < 8; i++) {
    const z = new THREE.Mesh(new THREE.PlaneGeometry(.7, 10), zebraM);
    z.rotation.x = -Math.PI / 2; z.position.set(cx + i * 1.4, .04, ROAD_Z); scene.add(z);
  }

  const winTex = windowsTex();
  const bMats = ['#9b8576', '#c7b49a', '#6f7681', '#d9cbb2', '#7a5f55', '#a98a6a'].map(c => new THREE.MeshStandardMaterial({map: noiseTex(c, .04, [2, 3]), emissiveMap: winTex, emissive: 0xffc27a, emissiveIntensity: .55, roughness: .8}));
  let placed = 0;
  while (placed < 60) {
    const x = (Math.random() * 2 - 1) * 130, z = -50 + Math.random() * 160;
    if (!clearOfPOI(x, z) || (Math.abs(x) < 4 && z > -62)) continue;
    placed++;
    const w = 4 + Math.random() * 5, d = 4 + Math.random() * 5, h = 6 + Math.random() * 16;
    const b = mesh(new THREE.BoxGeometry(1, 1, 1), bMats[placed % bMats.length], x, h / 2, z);
    b.scale.set(w, h, d); scene.add(b); buildings.push(b);
  }

  const silMat = new THREE.MeshStandardMaterial({color: 0x2e2a3d, roughness: 1, emissiveMap: winTex, emissive: 0xffc27a, emissiveIntensity: .25});
  const boxG = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 46; i++) {
    const w = 10 + Math.random() * 16, h = 18 + Math.random() * 70;
    const m = mesh(boxG, silMat, -320 + i * 14 + Math.random() * 6, h / 2, -232 - Math.random() * 8, false);
    m.scale.set(w, h, 4); scene.add(m);
  }
  const domeG = new THREE.SphereGeometry(7, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  for (const x of [-190, -55, 15, 95, 170]) {
    scene.add(mesh(domeG, silMat, x, 18, -215, false));
    const body = mesh(boxG, silMat, x, 9, -215, false); body.scale.set(14, 18, 14); scene.add(body);
    scene.add(mesh(new THREE.CylinderGeometry(.8, 1, 32, 8), silMat, x + 11, 16, -215, false));
    scene.add(mesh(new THREE.ConeGeometry(1.2, 4, 8), silMat, x + 11, 34, -215, false));
  }
  scene.add(mesh(new THREE.CylinderGeometry(4, 5, 50, 14), silMat, -120, 25, -215, false));
  scene.add(mesh(new THREE.ConeGeometry(5, 9, 14), silMat, -120, 54.5, -215, false));

  const bridgeM = new THREE.MeshStandardMaterial({color: 0x5a5a66, metalness: .5, roughness: .5});
  scene.add(mesh(new THREE.BoxGeometry(7, .7, 130), bridgeM, 150, 14, -140));
  for (const z of [-100, -180]) scene.add(mesh(new THREE.BoxGeometry(1.4, 30, 1.4), bridgeM, 150, 15, z));

  const poleG = new THREE.CylinderGeometry(.05, .05, 3.5, 6), globeG = new THREE.SphereGeometry(.22, 10, 8);
  const poleM = matOf(0x222222), globeM = new THREE.MeshBasicMaterial({color: 0xffd28a});
  for (let i = 0; i < 14; i++) {
    const lamp = new THREE.Group();
    lamp.add(mesh(poleG, poleM, 0, 1.75, 0, false), mesh(globeG, globeM, 0, 3.6, 0, false));
    lamp.position.set(-120 + i * 18, .15, -62.5); scene.add(lamp);
  }
  for (let i = 0; i < 16; i++) {
    const tr = new THREE.Group();
    tr.add(mesh(new THREE.CylinderGeometry(.12, .18, 2.2, 6), matOf(0x4a3524), 0, 1.1, 0));
    tr.add(mesh(new THREE.IcosahedronGeometry(1.3, 0), matOf(0x2f5a34, .9), 0, 2.9, 0));
    tr.position.set(-160 + i * 21 + Math.random() * 4, .15, -64.5); scene.add(tr);
  }

  const tower = new THREE.Group();
  tower.position.copy(POI.tower);
  tower.add(mesh(new THREE.CylinderGeometry(3.4, 4.2, 34, 16), matOf(0xd9c7a0, .7), 0, 17, 0));
  tower.add(mesh(new THREE.ConeGeometry(4.2, 8, 16), matOf(0x6a4a3a), 0, 38, 0));
  const tRing = mesh(new THREE.TorusGeometry(5.5, .08, 8, 36), new THREE.MeshBasicMaterial({color: 0xffb24a}), 0, .2, 0, false);
  tRing.rotation.x = Math.PI / 2; tower.add(tRing);
  scene.add(tower); scene.userData.tower = tower; scene.userData.towerRing = tRing;

  const ferry = new THREE.Group();
  ferry.add(mesh(new THREE.BoxGeometry(12, 1.6, 3.4), matOf(0x9c2f2f, .6), 0, .3, 0, false));
  ferry.add(mesh(new THREE.BoxGeometry(11, 1.4, 3), matOf(0xf2f0ea), 0, 1.5, 0, false));
  ferry.add(mesh(new THREE.BoxGeometry(6, 1.2, 2.6), new THREE.MeshStandardMaterial({color: 0x1c2a38, roughness: .2, metalness: .5}), 0, 2.9, 0, false));
  ferry.position.set(-150, 0, -110); scene.add(ferry); scene.userData.ferry = ferry;

  for (const p of POI.packets) {
    const g = new THREE.Group();
    const box = mesh(new THREE.BoxGeometry(.5, .5, .5), new THREE.MeshStandardMaterial({color: 0x39e6ff, emissive: 0x0a8fb0, emissiveIntensity: 1.4}), 0, .9, 0, false);
    const ring = mesh(new THREE.TorusGeometry(1.1, .06, 8, 28), new THREE.MeshBasicMaterial({color: 0xffb24a}), 0, .15, 0, false);
    ring.rotation.x = Math.PI / 2;
    g.add(box, ring); g.position.copy(p); scene.add(g);
    packetObjs.push({g, box, ring});
  }
}

/* ================= Fizik (cannon-es): kasalar ================= */
const world = new CANNON.World({gravity: new CANNON.Vec3(0, -9.82, 0)});
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
{
  const gb = new CANNON.Body({mass: 0, shape: new CANNON.Plane()});
  gb.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(gb);
}
function buildCrates() {
  for (let i = 0; i < 6; i++) {
    const s = .45 + (i % 2) * .15;
    const b = new CANNON.Body({mass: 8, shape: new CANNON.Box(new CANNON.Vec3(s, s, s))});
    b.position.set(-40 + i * 6, 1 + i * .1, -57);
    world.addBody(b);
    const m = mesh(new THREE.BoxGeometry(s * 2, s * 2, s * 2), matOf(0x8b5a2b, .9));
    scene.add(m); crates.push({b, m});
  }
}

/* ================= Araçlar ================= */
const tyreG = new THREE.CylinderGeometry(.34, .34, .24, 20), rimG = new THREE.CylinderGeometry(.2, .2, .26, 12);
const tyreM = matOf(0x111111, .9), rimM = new THREE.MeshStandardMaterial({color: 0xbfc4cc, metalness: .8, roughness: .3});
const brakeM = new THREE.MeshBasicMaterial({color: 0xff2a2a}), headM = new THREE.MeshBasicMaterial({color: 0xfff2c0});

/* car.glb'yi hazırlar: en uzun eksen boyunca ölçekler, yere oturtur, ön yönü ayarlar */
function prepareCarTemplate(gltf) {
  const root = gltf.scene;
  const wrap = new THREE.Group();
  wrap.add(root);
  root.rotation.y = CAR_YAW_OFFSET;
  root.updateMatrixWorld(true);
  let size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  if (size.x > size.z) {
    root.rotation.y += Math.PI / 2;
    root.updateMatrixWorld(true);
    size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  }
  const s = CAR_LEN / Math.max(size.z, .001);
  root.scale.setScalar(s);
  root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(root), c = b.getCenter(new THREE.Vector3());
  root.position.set(-c.x, -b.min.y, -c.z);
  wrap.userData.h = b.getSize(new THREE.Vector3()).y;
  carTemplate = wrap;
  carClips = gltf.animations || [];
}

/* Her araç kendi kopyası: gövde rengi ayrı, tekerlekler pivotlu (ön tekerlekler direksiyonla döner) */
function makeGlbCar(color, taxi) {
  const g = new THREE.Group();
  const inst = carTemplate.clone(true);
  g.add(inst);
  g.updateMatrixWorld(true);
  const meshes = [];
  inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; meshes.push(o); } });

  // Gövde: en büyük hacimli parça; rengi kopyalanır ve değiştirilir
  let body = null, bv = 0;
  for (const m of meshes) {
    const sz = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
    if (sz.x * sz.y * sz.z > bv) { bv = sz.x * sz.y * sz.z; body = m; }
  }
  if (body) {
    const paint = c => { const k = c.clone(); if (k.color) k.color.set(color); return k; };
    body.material = Array.isArray(body.material) ? body.material.map(paint) : paint(body.material);
  }

  // Tekerlekler: isimden ya da konumdan (yere yakın, silindir benzeri) bul
  const h = carTemplate.userData.h;
  const wheels = [];
  for (const m of meshes) {
    const sz = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
    const ctr = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
    const wheelShape = sz.y > .4 * h * .4 && sz.y < .6 * h && Math.abs(sz.y - sz.z) < sz.y * .35 && sz.x < sz.y * .7 && ctr.y < .4 * h;
    if (WHEEL_NAME.test(m.name) || wheelShape) wheels.push(m);
  }
  const spin = [], steer = [];
  for (const w of wheels) {
    const ctr = new THREE.Box3().setFromObject(w).getCenter(new THREE.Vector3());
    const local = inst.worldToLocal(ctr.clone());
    const steerG = new THREE.Group(); steerG.position.copy(local); inst.add(steerG);
    const spinG = new THREE.Group(); steerG.add(spinG);
    spinG.attach(w);
    spin.push(spinG);
    steer.push({g: steerG, z: local.z});
  }
  // Ön tekerlekler: z değeri büyük olanlar (araç ileri = +z)
  if (steer.length) {
    const zs = steer.map(s => s.z).sort((a, b) => a - b);
    const mid = zs[Math.floor(zs.length / 2)];
    g.userData.front = steer.filter(s => s.z >= mid).map(s => s.g);
  } else g.userData.front = [];
  g.userData.spin = spin;

  if (carClips.length) {
    g.userData.mixer = new THREE.AnimationMixer(inst);
    g.userData.mixer.clipAction(carClips[0]).play();
  }
  if (taxi) g.add(mesh(new THREE.BoxGeometry(.5, .2, .3), new THREE.MeshBasicMaterial({color: 0xffffff}), 0, h + .15, 0, false));
  return g;
}

/* Yedek araç: car.glb yoksa */
function makeProcCar(color, van, taxi) {
  const g = new THREE.Group(), L = van ? 4.6 : 4.2;
  const paint = new THREE.MeshPhysicalMaterial({color, roughness: .35, clearcoat: 1, clearcoatRoughness: .06, metalness: .2});
  const glass = new THREE.MeshPhysicalMaterial({color: 0x0c151d, roughness: .05, metalness: .1, clearcoat: 1});
  const black = matOf(0x111114, .6);
  g.add(mesh(new THREE.BoxGeometry(1.9, .55, L), paint, 0, .5, 0));
  g.add(mesh(new THREE.BoxGeometry(1.5, .5, L * .5), glass, 0, 1.0, van ? .5 : -.15));
  g.add(mesh(new THREE.BoxGeometry(1.96, .12, L * .98), black, 0, .24, 0));
  for (const sx of [-.6, .6]) {
    g.add(mesh(new THREE.BoxGeometry(.3, .1, .05), headM, sx, .65, L / 2 + .02, false));
    g.add(mesh(new THREE.BoxGeometry(.3, .1, .05), brakeM, sx, .65, -L / 2 - .02, false));
  }
  if (taxi) g.add(mesh(new THREE.BoxGeometry(.5, .2, .3), new THREE.MeshBasicMaterial({color: 0xffffff}), 0, 1.38, -.1, false));
  const spin = [], front = [];
  for (const [x, z, f] of [[-.9, -L * .32, false], [.9, -L * .32, false], [-.9, L * .32, true], [.9, L * .32, true]]) {
    const steerG = new THREE.Group(); steerG.position.set(x, .34, z);
    const wg = new THREE.Group();
    const tyre = new THREE.Mesh(tyreG, tyreM); tyre.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(rimG, rimM); rim.rotation.z = Math.PI / 2;
    wg.add(tyre, rim); steerG.add(wg); g.add(steerG);
    spin.push(wg); if (f) front.push(steerG);
  }
  g.userData.spin = spin; g.userData.front = front;
  return g;
}

function animCar(c, dt, vF, steer) {
  const d = vF * dt / .34;
  for (const w of c.userData.spin) w.rotation.x += d;
  for (const p of c.userData.front) p.rotation.y = -steer * .42;
  if (c.userData.mixer) {
    c.userData.mixer.timeScale = Math.max(.2, Math.abs(vF) / 10);
    c.userData.mixer.update(dt);
  }
}

function buildCars() {
  for (let i = 0; i < 8; i++) {
    const color = CAR_COLORS[i];
    const van = i % 3 === 2;
    const c = carTemplate ? makeGlbCar(color, false) : makeProcCar(color, van, false);
    const dir = i % 2 ? 1 : -1;
    c.userData.dir = dir; c.userData.speed = 7 + Math.random() * 5;
    c.position.set(-150 + i * 38, 0, dir > 0 ? LANE.a : LANE.b);
    c.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    scene.add(c); cars.push(c);
  }
  parkedTaxi = carTemplate ? makeGlbCar(TAXI_COLOR, true) : makeProcCar(TAXI_COLOR, false, true);
  parkedTaxi.position.set(-10, 0, LANE.parked);
  parkedTaxi.rotation.y = Math.PI / 2;
  scene.add(parkedTaxi);
}

function applyQuality() {
  const k = $('q').value, q = QUAL[k];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.dpr));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = q.shadow;
  sun.castShadow = q.shadow;
  if (q.shadow) {
    const a = q.area, sc = sun.shadow.camera;
    Object.assign(sc, {left: -a, right: a, top: a, bottom: -a, near: 1, far: 160});
    sc.updateProjectionMatrix();
    const ms = k === 'high' ? 2048 : 1024;
    sun.shadow.mapSize.set(ms, ms);
  }
  buildings.forEach((b, i) => b.visible = i < q.bldg);
  cars.forEach((c, i) => c.visible = i < q.traffic);
  $('badge').textContent = `dpr ${renderer.getPixelRatio().toFixed(2)} · araç ${Math.min(q.traffic, cars.length)} · gölge ${q.shadow ? 'açık' : 'kapalı'}`;
}
$('q').addEventListener('change', applyQuality);
window.addEventListener('resize', () => { applyQuality(); layoutAll(); });

/* ================= Karakter ================= */
function attachModel(gltf) {
  model = gltf.scene;
  model.rotation.y = MODEL_YAW_OFFSET;
  model.traverse(o => { if (o.isMesh) o.castShadow = true; });
  player.add(model);
  model.updateMatrixWorld(true);
  const h = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y;
  if (h > 0) { model.scale.setScalar(1.8 / h); model.updateMatrixWorld(true); }
  const b2 = new THREE.Box3().setFromObject(model);
  model.position.y -= (b2.min.y - player.position.y);
  mixer = new THREE.AnimationMixer(model);
  gltf.animations.forEach(c => acts[c.name] = mixer.clipAction(c));
}
function playAct(n, f = .25) {
  const a = acts[n];
  if (!a || a === curAct) return;
  a.reset().fadeIn(f).play(); if (curAct) curAct.fadeOut(f); curAct = a;
}

/* Kıyafetli, yüzlü, eklemli insan modeli (char.glb yoksa) */
function attachHuman() {
  const skin = matOf(0xe0b08c, .55), jacket = matOf(0x3a2f26, .8), shirt = matOf(0xd8d2c4, .8);
  const jeans = matOf(0x2c3e5c, .85), shoe = matOf(0x1a1410, .5), belt = matOf(0x1a1410, .6);
  const hair = matOf(0x2b1c12, .9), white = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .3});
  const iris = matOf(0x3a2a1a, .4), brow = matOf(0x2b1c12, .9), lip = matOf(0x9a5a50, .5);
  const P = (g, m, x, y, z) => mesh(g, m, x, y, z);
  const Hm = {};
  Hm.hips = new THREE.Group(); Hm.hips.position.y = .92; player.add(Hm.hips);
  Hm.hips.add(P(new THREE.BoxGeometry(.36, .18, .24), jeans, 0, 0, 0));
  Hm.torso = new THREE.Group(); Hm.torso.position.y = .1; Hm.hips.add(Hm.torso);
  Hm.torso.add(P(new THREE.BoxGeometry(.4, .5, .24), jacket, 0, .26, 0));
  Hm.torso.add(P(new THREE.BoxGeometry(.2, .3, .03), shirt, 0, .3, .125));
  Hm.torso.add(P(new THREE.BoxGeometry(.42, .05, .26), belt, 0, .02, 0));
  Hm.neck = new THREE.Group(); Hm.neck.position.y = .52; Hm.torso.add(Hm.neck);
  Hm.neck.add(P(new THREE.CylinderGeometry(.055, .065, .1, 12), skin, 0, .05, 0));
  Hm.head = new THREE.Group(); Hm.head.position.y = .14; Hm.neck.add(Hm.head);
  Hm.head.add(P(new THREE.SphereGeometry(.12, 20, 16), skin, 0, .13, 0));
  Hm.head.add(P(new THREE.SphereGeometry(.127, 20, 12, 0, Math.PI * 2, 0, Math.PI * .6), hair, 0, .15, -.012));
  for (const s of [-1, 1]) {
    Hm.head.add(P(new THREE.SphereGeometry(.025, 10, 8), skin, s * .12, .13, 0));
    Hm.head.add(P(new THREE.SphereGeometry(.024, 10, 8), white, s * .045, .155, .1));
    Hm.head.add(P(new THREE.SphereGeometry(.013, 8, 6), iris, s * .045, .155, .122));
    Hm.head.add(P(new THREE.BoxGeometry(.05, .012, .012), brow, s * .045, .19, .112));
  }
  const nose = P(new THREE.ConeGeometry(.018, .04, 8), skin, 0, .12, .125); nose.rotation.x = Math.PI / 2;
  Hm.head.add(nose);
  Hm.head.add(P(new THREE.BoxGeometry(.05, .01, .01), lip, 0, .08, .115));
  Hm.arms = [-1, 1].map(s => {
    const sh = new THREE.Group(); sh.position.set(s * .25, .43, 0); Hm.torso.add(sh);
    sh.add(P(new THREE.CapsuleGeometry(.065, .22, 4, 8), jacket, 0, -.2, 0));
    const el = new THREE.Group(); el.position.y = -.4; sh.add(el);
    el.add(P(new THREE.CapsuleGeometry(.055, .2, 4, 8), jacket, 0, -.18, 0));
    el.add(P(new THREE.SphereGeometry(.05, 10, 8), skin, 0, -.38, 0));
    return {sh, el};
  });
  Hm.legs = [-1, 1].map(s => {
    const hp = new THREE.Group(); hp.position.set(s * .1, 0, 0); Hm.hips.add(hp);
    hp.add(P(new THREE.CapsuleGeometry(.08, .28, 4, 8), jeans, 0, -.22, 0));
    const kn = new THREE.Group(); kn.position.y = -.44; hp.add(kn);
    kn.add(P(new THREE.CapsuleGeometry(.065, .3, 4, 8), jeans, 0, -.22, 0));
    kn.add(P(new THREE.BoxGeometry(.13, .08, .26), shoe, 0, -.42, .05));
    return {hp, kn};
  });
  Hm.phase = 0;
  human = Hm;
}
function animHuman(dt, sp, air) {
  const H = human;
  H.phase += dt * sp * 2.2;
  const a = Math.min(.9, sp * .28);
  H.legs.forEach((l, i) => {
    const sw = Math.sin(H.phase + i * Math.PI);
    l.hp.rotation.x = air ? -.5 : sw * a;
    l.kn.rotation.x = air ? .6 : Math.max(0, -sw) * a * 1.2;
  });
  H.arms.forEach((r, i) => { r.sh.rotation.x = air ? -2.6 : -Math.sin(H.phase + i * Math.PI) * a * .9; });
}
function findBones(root) {
  const f = re => { let found = null; root.traverse(o => { if (!found && o.isBone && re.test(o.name)) found = o; }); return found; };
  bones = {
    lArm: f(/left.?arm$/i), rArm: f(/right.?arm$/i),
    lThigh: f(/left.?up.?leg$/i), rThigh: f(/right.?up.?leg$/i),
    lShin: f(/left.?leg$/i), rShin: f(/right.?leg$/i)
  };
}
/* GLB karakterde havada zıplama pozu: kemiklere ek dönüş */
function applyAirPose(dt, air) {
  if (!mixer || !model) return;
  if (!bones) findBones(model);
  airBlend += ((air ? 1 : 0) - airBlend) * Math.min(1, dt * 12);
  const k = airBlend;
  if (k < .01) return;
  if (bones.lArm) bones.lArm.rotateX(-1.1 * k);
  if (bones.rArm) bones.rArm.rotateX(-1.1 * k);
  if (bones.lThigh) bones.lThigh.rotateX(-.5 * k);
  if (bones.rThigh) bones.rThigh.rotateX(-.5 * k);
  if (bones.lShin) bones.lShin.rotateX(.9 * k);
  if (bones.rShin) bones.rShin.rotateX(.9 * k);
}
function animateChar(dt, sp, air) {
  if (mixer) {
    playAct(sp < .3 ? 'Idle' : (IN.run ? 'Run' : 'Walk'));
    mixer.update(dt);
    applyAirPose(dt, air);
  } else if (human) animHuman(dt, sp, air);
}

/* ================= Ses (dosyasız, Web Audio) ================= */
function initAudio() {
  if (audio) return;
  const AC = new (window.AudioContext || window.webkitAudioContext)();
  const master = AC.createGain(); master.gain.value = muted ? 0 : st.vol; master.connect(AC.destination);
  const eng = AC.createOscillator(); eng.type = 'triangle'; eng.frequency.value = 38;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
  const eg = AC.createGain(); eg.gain.value = 0;
  eng.connect(lp).connect(eg).connect(master); eng.start();
  const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = nb.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ns = AC.createBufferSource(); ns.buffer = nb; ns.loop = true;
  const wlp = AC.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 300;
  const wg = AC.createGain(); wg.gain.value = .02;
  ns.connect(wlp).connect(wg).connect(master); ns.start();
  audio = {AC, master, eng, eg};
}
function beep(f, dur, type = 'sine', vol = .08) {
  if (!audio) return;
  const {AC, master} = audio;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(.001, AC.currentTime + dur);
  o.connect(g).connect(master); o.start(); o.stop(AC.currentTime + dur);
}
function updateEngine(speed) {
  if (!audio) return;
  const n = audio.AC.currentTime;
  audio.eng.frequency.setTargetAtTime(38 + speed * 3.2, n, .12);
  audio.eg.gain.setTargetAtTime(driving ? Math.min(.06, .02 + speed * .0015) : 0, n, .15);
}
function setVolume() { if (audio) audio.master.gain.value = muted ? 0 : st.vol; }
$('snd').addEventListener('click', () => { initAudio(); muted = !muted; setVolume(); $('snd').textContent = muted ? 'Ses kapalı' : 'Ses'; });

/* ================= Girdi ================= */
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space') { IN.jumpReq = true; e.preventDefault(); }
  if (e.code === 'KeyE') IN.interactReq = true;
  if (e.code === 'KeyH') IN.honkReq = true;
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

/* Basılı tutulan tuş: yalnızca kendi parmağı kalkınca bırakılır */
function hold(btn, key) {
  const off = () => { IN[key] = false; };
  btn.addEventListener('pointerdown', e => {
    if (editMode) return;
    e.preventDefault(); btn.setPointerCapture(e.pointerId); IN[key] = true;
  });
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('lostpointercapture', off);
}
function tap(btn, fn) {
  btn.addEventListener('pointerdown', e => { if (editMode) return; e.preventDefault(); fn(); });
}
hold($('bRun'), 'run'); hold($('bGas'), 'gas'); hold($('bBrake'), 'brake'); hold($('bHand'), 'hand');
hold($('bDrift'), 'drift'); hold($('bLeft'), 'left'); hold($('bRight'), 'right');
tap($('bJump'), () => IN.jumpReq = true);
tap($('bE'), () => IN.interactReq = true);
tap($('bExit'), () => IN.interactReq = true);
tap($('bHorn'), () => IN.honkReq = true);

/* Joystick: kendi elemanına bağlı, sürükleyince ortalanır */
const joyEl = $('joy'), knob = $('knob');
let joyId = null;
const joyV = {x: 0, y: 0};
function moveJoy(e) {
  const r = joyEl.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const R = r.width * .36, len = Math.hypot(dx, dy);
  if (len > R) { dx *= R / len; dy *= R / len; }
  joyV.x = dx / R; joyV.y = dy / R;
  knob.style.transform = `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px))`;
}
joyEl.addEventListener('pointerdown', e => {
  if (editMode) return;
  e.preventDefault(); joyId = e.pointerId; joyEl.setPointerCapture(e.pointerId); moveJoy(e);
});
joyEl.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
const endJoy = e => {
  if (e.pointerId !== joyId) return;
  joyId = null; joyV.x = 0; joyV.y = 0; knob.style.transform = 'translate(-50%,-50%)';
};
joyEl.addEventListener('pointerup', endJoy);
joyEl.addEventListener('pointercancel', endJoy);

/* Kamera: ekranın boş yerini sürükleme (kontrol, menü ve HUD hariç) */
let lookId = null, lx = 0, ly = 0;
window.addEventListener('pointerdown', e => {
  if (editMode || !S.started || paused) return;
  if (e.target.closest('.ctl,#menu,#editBar,#stats,#end,#load')) return;
  lookId = e.pointerId; lx = e.clientX; ly = e.clientY;
});
window.addEventListener('pointermove', e => {
  if (e.pointerId !== lookId) return;
  yaw -= (e.clientX - lx) * .007 * st.sens;
  pitch = clamp(pitch + (e.clientY - ly) * .004, .08, 1);
  lx = e.clientX; ly = e.clientY;
});
const endLook = e => { if (e.pointerId === lookId) lookId = null; };
window.addEventListener('pointerup', endLook);
window.addEventListener('pointercancel', endLook);

/* ================= Kontrol düzeni (sürükle, boyut, görünürlük) ================= */
function sizeOf(k) {
  const b = st.btn;
  if (k === 'joy') return [b * 1.6, b * 1.6];
  if (k === 'bGas') return [b, b * 1.35];
  if (k === 'bE' || k === 'bExit') return [b * 2.1, b * .7];
  return [b, b];
}
function placeCtl(el) {
  const k = el.dataset.k, [w, h] = sizeOf(k);
  const p = st.layout[k] || DEF[k];
  const x = clamp(p[0] * innerWidth, 0, innerWidth - w), y = clamp(p[1] * innerHeight, 0, innerHeight - h);
  Object.assign(el.style, {left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px'});
}
function layoutAll() {
  document.querySelectorAll('.ctl').forEach(el => {
    const k = el.dataset.k;
    placeCtl(el);
    const modeOK = driving ? CAR_K.has(k) : FOOT_K.has(k);
    const show = editMode || ((st.vis[k] !== false) && modeOK);
    el.classList.toggle('hide', !show);
    el.classList.toggle('editing', editMode);
    el.classList.toggle('dim', editMode && st.vis[k] === false);
  });
  $('eSize').value = st.btn;
}
let dragEl = null, dragOff = [0, 0];
document.addEventListener('pointerdown', e => {
  if (!editMode) return;
  const el = e.target.closest('.ctl');
  if (!el) return;
  dragEl = el;
  const r = el.getBoundingClientRect();
  dragOff = [e.clientX - r.left, e.clientY - r.top];
  el.setPointerCapture(e.pointerId);
  e.preventDefault();
});
document.addEventListener('pointermove', e => {
  if (!dragEl) return;
  const [w, h] = sizeOf(dragEl.dataset.k);
  dragEl.style.left = clamp(e.clientX - dragOff[0], 0, innerWidth - w) + 'px';
  dragEl.style.top = clamp(e.clientY - dragOff[1], 0, innerHeight - h) + 'px';
});
document.addEventListener('pointerup', () => {
  if (!dragEl) return;
  const r = dragEl.getBoundingClientRect();
  st.layout[dragEl.dataset.k] = [r.left / innerWidth, r.top / innerHeight];
  dragEl = null; saveSt();
});
function buildEditList() {
  const list = $('editList');
  list.innerHTML = '';
  for (const [k, label] of CTL.map(c => [c[0], c[1]])) {
    const lb = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = st.vis[k] !== false;
    cb.addEventListener('change', () => { st.vis[k] = cb.checked; saveSt(); layoutAll(); });
    lb.append(cb, document.createTextNode(' ' + label));
    list.appendChild(lb);
  }
}
function setEdit(on) {
  editMode = on; paused = on;
  $('editBar').classList.toggle('hide', !on);
  $('menu').classList.add('hide');
  if (on) buildEditList();
  layoutAll();
}
$('eSize').addEventListener('input', e => { st.btn = +e.target.value; saveSt(); layoutAll(); syncMenu(); });
$('eReset').addEventListener('click', () => { st.layout = {}; st.vis = {}; saveSt(); buildEditList(); layoutAll(); });
$('eDone').addEventListener('click', () => setEdit(false));

/* ================= Menü ================= */
function syncMenu() {
  $('sFov').value = st.fov; $('vFov').textContent = st.fov;
  $('sSens').value = st.sens; $('vSens').textContent = st.sens.toFixed(1);
  $('sBtn').value = st.btn; $('vBtn').textContent = st.btn;
  $('sVol').value = st.vol; $('vVol').textContent = Math.round(st.vol * 100) + '%';
}
function openMenu() { if (!S.started || S.over) return; paused = true; syncMenu(); $('menu').classList.remove('hide'); }
function closeMenu() { paused = false; $('menu').classList.add('hide'); }
$('menuBtn').addEventListener('click', openMenu);
$('mResume').addEventListener('click', closeMenu);
$('mLayout').addEventListener('click', () => setEdit(true));
$('mRestart').addEventListener('click', () => location.reload());
$('again').addEventListener('click', () => location.reload());
$('sFov').addEventListener('input', e => { st.fov = +e.target.value; camera.fov = st.fov; camera.updateProjectionMatrix(); saveSt(); syncMenu(); });
$('sSens').addEventListener('input', e => { st.sens = +e.target.value; saveSt(); syncMenu(); });
$('sBtn').addEventListener('input', e => { st.btn = +e.target.value; saveSt(); layoutAll(); syncMenu(); });
$('sVol').addEventListener('input', e => { st.vol = +e.target.value; saveSt(); setVolume(); syncMenu(); });

/* ================= Diyalog ================= */
const sayQ = []; let sayBusy = false;
function say(text, ms = 4000) { sayQ.push([text, ms]); if (!sayBusy) nextSay(); }
function nextSay() {
  if (!sayQ.length) { sayBusy = false; return; }
  sayBusy = true;
  const [text, ms] = sayQ.shift();
  $('say').textContent = text; $('say').classList.add('on');
  setTimeout(() => { $('say').classList.remove('on'); setTimeout(nextSay, 350); }, ms);
}

/* ================= Görev / etkileşim ================= */
function canRide() {
  if (!parkedTaxi || !S.started || S.over) return false;
  if (driving) return true;
  return Math.hypot(player.position.x - parkedTaxi.position.x, player.position.z - parkedTaxi.position.z) < 3.2;
}
function enterCar() {
  driving = true; drivenCar = parkedTaxi; carYaw = parkedTaxi.rotation.y; driveYaw0 = yaw;
  carVel.x = 0; carVel.z = 0; steerVis = 0;
  player.visible = false;
  say('Taksiye bindin. Yön tuşları ile sür; GAZ, FREN, EL FRENİ ve DRİFT tuşlarını kullan.', 4200);
}
function exitCar() {
  driving = false; player.visible = true;
  player.position.set(drivenCar.position.x, 0, drivenCar.position.z + 2.4);
  carVel.x = 0; carVel.z = 0;
  say('Araçtan indin.', 2200);
}
function interact() {
  if (canRide()) { driving ? exitCar() : enterCar(); return; }
  if (!S.started || S.over || !nearNow) return;
  if (S.stage < 3) { say(LINES.pick[S.stage], 4500); S.stage++; }
  else finish(true);
}
function finish(win) {
  S.over = true;
  const elapsed = 300 - S.time;
  let best = null;
  try {
    best = parseFloat(localStorage.getItem('bogaz_best'));
    if (win && (isNaN(best) || elapsed < best)) { best = elapsed; localStorage.setItem('bogaz_best', String(elapsed)); }
  } catch (e) { /* depolama yoksa oyun devam eder */ }
  $('etitle').textContent = win ? 'Veriler Teslim Edildi' : 'Süre Doldu';
  $('etext').textContent = win ? LINES.win : LINES.lose;
  $('ebest').textContent = (best != null && !isNaN(best))
    ? `En iyi süre: ${Math.floor(best / 60)}:${String(Math.floor(best % 60)).padStart(2, '0')}` : '';
  $('end').classList.remove('hide');
}

/* ================= Yürüyüş ================= */
function walkUpdate(dt) {
  let mx = joyV.x + ((keys.KeyD || keys.ArrowRight) ? 1 : 0) - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0);
  let mz = -joyV.y + ((keys.KeyW || keys.ArrowUp) ? 1 : 0) - ((keys.KeyS || keys.ArrowDown) ? 1 : 0);
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const run = IN.run || keys.ShiftLeft || keys.ShiftRight;
  const sp = run ? 7.5 : 3.8;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const dx = (fx * mz + rx * mx) * sp * dt, dz = (fz * mz + rz * mx) * sp * dt;
  player.position.x = clamp(player.position.x + dx, -140, 140);
  player.position.z = clamp(player.position.z + dz, -78, 115);
  const moving = ml > .1;
  if (moving) {
    let d = Math.atan2(dx, dz) - player.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    player.rotation.y += d * Math.min(1, dt * 10);
  }
  if (IN.jumpReq && onGround) { vy = 7.5; onGround = false; }
  IN.jumpReq = false;
  vy -= 24 * dt;
  player.position.y += vy * dt;
  const gy = getRoadSurfaceY(player.position.x, player.position.z);
  if (player.position.y <= gy) { player.position.y = gy; vy = 0; onGround = true; }

  for (const c of crates) {
    const ex = c.b.position.x - player.position.x, ez = c.b.position.z - player.position.z;
    if (Math.hypot(ex, ez) < 1.1 && moving) c.b.applyImpulse(new CANNON.Vec3(ex * 2, .5, ez * 2), c.b.position);
  }
  for (const c of cars) {
    if (!c.visible) continue;
    const ex = player.position.x - c.position.x, ez = player.position.z - c.position.z;
    if (Math.abs(ex) < 2.2 && Math.abs(ez) < 1.6) { player.position.x += c.userData.dir * 6 * dt; shake = Math.max(shake, .4); }
  }
  if (onGround && moving) {
    walkDist += sp * dt;
    if (walkDist > 2) { walkDist = 0; beep(120, .05, 'triangle', .05); }
  }
  animateChar(dt, moving ? sp : 0, !onGround);
}

/* ================= Araç sürüşü ================= */
function driveUpdate(dt) {
  const c = drivenCar;
  const fx = Math.sin(carYaw), fz = Math.cos(carYaw), rx = Math.cos(carYaw), rz = -Math.sin(carYaw);
  let vF = carVel.x * fx + carVel.z * fz;
  let vR = carVel.x * rx + carVel.z * rz;

  const gas = IN.gas || keys.KeyW || keys.ArrowUp;
  const brk = IN.brake || keys.KeyS || keys.ArrowDown;
  const hand = IN.hand || keys.Space;
  const drift = IN.drift || keys.ShiftLeft || keys.ShiftRight;
  const steer = ((IN.right || keys.KeyD || keys.ArrowRight) ? 1 : 0) - ((IN.left || keys.KeyA || keys.ArrowLeft) ? 1 : 0);
  steerVis += (steer - steerVis) * Math.min(1, dt * 8);

  if (gas) vF += 14 * dt;
  if (brk) vF += (vF > .5 ? -20 : -6) * dt;
  vF = clamp(vF, -8, 30);
  vF *= 1 - (.12 + (hand ? 1.8 : 0)) * dt;

  const grip = (hand || drift) ? 1.2 : 9;
  vR *= Math.exp(-grip * dt);

  const sp = Math.min(1, Math.abs(vF) / 9);
  const yawRate = -steer * sp * (drift ? 2.6 : 1.9) * (hand ? 1.2 : 1) * Math.sign(vF || 1);
  carYaw += yawRate * dt;

  const nfx = Math.sin(carYaw), nfz = Math.cos(carYaw), nrx = Math.cos(carYaw), nrz = -Math.sin(carYaw);
  carVel.x = nfx * vF + nrx * vR;
  carVel.z = nfz * vF + nrz * vR;
  c.position.x += carVel.x * dt;
  c.position.z += carVel.z * dt;
  if (c.position.x < -160 || c.position.x > 160) { carVel.x = 0; c.position.x = clamp(c.position.x, -160, 160); }
  if (c.position.z < -77 || c.position.z > 110) { carVel.z = 0; c.position.z = clamp(c.position.z, -77, 110); }
  c.rotation.y = carYaw;

  for (const o of cars) {
    if (!o.visible) continue;
    const dx = c.position.x - o.position.x, dz = c.position.z - o.position.z, d = Math.hypot(dx, dz);
    if (d < 2.4) {
      carVel.x *= -.3; carVel.z *= -.3; shake = .8; beep(90, .15, 'sine', .15);
      const k = (2.4 - d) / Math.max(d, .001);
      c.position.x += dx * k; c.position.z += dz * k;
    }
  }
  for (const k of crates) {
    const dx = k.b.position.x - c.position.x, dz = k.b.position.z - c.position.z;
    if (Math.hypot(dx, dz) < 1.6) k.b.applyImpulse(new CANNON.Vec3(carVel.x * .3, 1, carVel.z * .3), k.b.position);
  }
  if (IN.honkReq) { beep(440, .35, 'sine', .08); IN.honkReq = false; }

  animCar(c, dt, vF, steerVis);
  updateEngine(Math.abs(vF));
  player.position.set(c.position.x, 0, c.position.z);
  player.rotation.y = carYaw;
  $('spd').textContent = `${Math.round(Math.abs(vF) * 3.6)} km/s`;
}

/* ================= Dünya ================= */
function updateWorld(dt) {
  const wp = scene.userData.water.geometry.attributes.position;
  for (let i = 0; i < wp.count; i++) wp.setZ(i, Math.sin(t * 1.3 + wp.getX(i) * .08) * .12 + Math.cos(t * .9 + wp.getY(i) * .2) * .08);
  wp.needsUpdate = true;

  for (const c of cars) {
    if (!c.visible) continue;
    const u = c.userData;
    c.position.x += u.dir * u.speed * dt;
    if (c.position.x > 170) c.position.x = -170;
    if (c.position.x < -170) c.position.x = 170;
    animCar(c, dt, u.dir * u.speed, 0);
    for (const k of crates) {
      const dx = k.b.position.x - c.position.x, dz = k.b.position.z - c.position.z;
      if (Math.hypot(dx, dz) < 2) k.b.applyImpulse(new CANNON.Vec3(u.dir * 4, 1, 0), k.b.position);
    }
  }
  const ferry = scene.userData.ferry;
  ferry.position.x += 5 * dt;
  if (ferry.position.x > 170) ferry.position.x = -170;
  ferry.position.y = Math.sin(t * 1.1) * .08;

  packetObjs.forEach((k, i) => {
    k.g.visible = i >= S.stage;
    k.ring.visible = i === S.stage;
    k.box.rotation.y += dt * 1.5;
    k.box.position.y = .9 + Math.sin(t * 2 + i) * .12;
  });
  const ring = scene.userData.towerRing;
  ring.visible = S.stage === 3;
  ring.scale.setScalar(1 + Math.sin(t * 3) * .05);
}

/* ================= Kamera ================= */
const camPos = new THREE.Vector3();
function updateCam(dt) {
  if (S.started) introT += dt;
  const tx = player.position.x, ty = player.position.y + 1.4, tz = player.position.z;
  const dist = driving ? 6.2 + Math.min(3, Math.abs(carVel.x * Math.sin(carYaw) + carVel.z * Math.cos(carYaw)) * .12) : 3.4;
  const camYaw = driving ? carYaw + Math.PI + (yaw - driveYaw0) : yaw;
  let wx = tx + Math.sin(camYaw) * dist * Math.cos(pitch);
  let wy = ty + Math.sin(pitch) * dist + .35;
  let wz = tz + Math.cos(camYaw) * dist * Math.cos(pitch);
  if (introT < 3) {
    const k = 1 - Math.pow(1 - Math.min(introT / 3, 1), 3);
    wx = THREE.MathUtils.lerp(tx + 26, wx, k); wy = THREE.MathUtils.lerp(ty + 18, wy, k); wz = THREE.MathUtils.lerp(tz + 26, wz, k);
  }
  camera.position.lerp(camPos.set(wx, wy, wz), 1 - Math.exp(-dt * 12));
  if (shake > 0) {
    camera.position.x += (Math.random() - .5) * shake;
    camera.position.y += (Math.random() - .5) * shake * .5;
    shake = Math.max(0, shake - dt * 2.5);
  }
  camera.lookAt(tx, ty, tz);
}

/* ================= HUD ve radar ================= */
const radarCtx = $('radar').getContext('2d');
function drawRadar() {
  const c = 60, sc = .55;
  radarCtx.clearRect(0, 0, 120, 120);
  radarCtx.fillStyle = 'rgba(10,8,14,.78)'; radarCtx.beginPath(); radarCtx.arc(c, c, c, 0, Math.PI * 2); radarCtx.fill();
  const px = player.position.x, pz = player.position.z;
  const dot = (x, z, col, r) => {
    const dx = (x - px) * sc, dz = (z - pz) * sc;
    if (Math.hypot(dx, dz) > c - 6) return;
    radarCtx.fillStyle = col; radarCtx.beginPath(); radarCtx.arc(c + dx, c + dz, r, 0, Math.PI * 2); radarCtx.fill();
  };
  cars.forEach(k => { if (k.visible) dot(k.position.x, k.position.z, '#ffd24a', 2.5); });
  if (parkedTaxi) dot(parkedTaxi.position.x, parkedTaxi.position.z, '#f2b705', 2.5);
  POI.packets.forEach((p, i) => { if (i >= S.stage) dot(p.x, p.z, '#39e6ff', 3.5); });
  if (S.stage >= 3) dot(POI.tower.x, POI.tower.z, '#ffb24a', 4);
  radarCtx.save(); radarCtx.translate(c, c);
  radarCtx.rotate(-(driving ? carYaw : player.rotation.y));
  radarCtx.fillStyle = '#f6eee2';
  radarCtx.beginPath(); radarCtx.moveTo(0, 7); radarCtx.lineTo(-4, -4); radarCtx.lineTo(4, -4); radarCtx.closePath(); radarCtx.fill();
  radarCtx.restore();
}
function updateHUD() {
  const tg = S.stage < 3 ? POI.packets[S.stage] : POI.tower;
  const d = Math.hypot(player.position.x - tg.x, player.position.z - tg.z);
  nearNow = S.started && !S.over && !driving && d < (S.stage < 3 ? 2.2 : 5);
  $('obj').textContent = OBJ[S.stage];
  $('dist').textContent = Math.round(d) + ' m';
  if (!driving) $('spd').textContent = '';
  const m = Math.floor(S.time / 60), s = Math.floor(S.time % 60);
  $('tm').textContent = `${m}:${String(s).padStart(2, '0')}`;
  $('tm').classList.toggle('red', S.time < 60);

  if (driving !== lastDriving) { lastDriving = driving; layoutAll(); }
  const ride = canRide();
  const bE = $('bE');
  bE.textContent = driving ? 'İNE (E)' : (ride && !nearNow ? 'BİN (E)' : 'ETKİLEŞİM (E)');
  bE.classList.toggle('on', !driving && (nearNow || ride));
  if (IN.interactReq) { IN.interactReq = false; interact(); }
}

/* ================= Yükleme ================= */
function setProgress(p) { $('fill').style.width = Math.round(p * 100) + '%'; }
let badgeTimer = null;
function badge(msg, ms = 7000) {
  const e = $('err');
  e.textContent = msg; e.style.display = 'block';
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(() => { e.style.display = 'none'; }, ms);
}
window.addEventListener('error', e => badge('Hata: ' + String(e.message).slice(0, 120)));
function loadGltf(url, timeoutMs) {
  return new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('zaman aşımı')), timeoutMs);
    new GLTFLoader().load(url, g => { clearTimeout(to); res(g); },
      x => { if (x.total) setProgress(.1 + .6 * x.loaded / x.total); },
      e => { clearTimeout(to); rej(e); });
  });
}

buildWorld();
buildCrates();
layoutAll();
applyQuality();
syncMenu();
camera.fov = st.fov; camera.updateProjectionMatrix();
setVolume();

(async () => {
  setProgress(.05);
  try {
    prepareCarTemplate(await loadGltf(CAR_URL, 8000));
  } catch (e) {
    badge('car.glb bulunamadı (' + CAR_URL + '). Yedek araç kullanılıyor; dosyanın index.html ile aynı klasörde ve adının tam olarak car.glb olduğundan emin ol.', 12000);
  }
  buildCars();
  applyQuality();
  setProgress(.75);
  try {
    attachModel(await loadGltf(CHAR_URL, 4000));
  } catch (e) {
    attachHuman();
  }
  setProgress(1);
  $('lt').textContent = 'Hazır';
  $('go').classList.remove('hide');
})();

$('go').addEventListener('click', () => {
  $('load').classList.add('hide');
  S.started = true; initAudio(); setVolume();
  LINES.intro.forEach(l => say(l, 4200));
});

/* ================= Döngü ================= */
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), .05);
  t += dt;
  if (S.started && !S.over && !paused) {
    if (driving) driveUpdate(dt); else walkUpdate(dt);
    S.time = Math.max(0, S.time - dt);
    if (S.time === 0) finish(false);
  } else if (mixer) mixer.update(dt);
  world.step(1 / 60, dt, 3);
  for (const k of crates) { k.m.position.copy(k.b.position); k.m.quaternion.copy(k.b.quaternion); }
  sun.position.set(player.position.x + SUN_OFFSET.x, SUN_OFFSET.y, player.position.z + SUN_OFFSET.z);
  sun.target.position.copy(player.position);
  sun.target.updateMatrixWorld();
  updateWorld(dt);
  updateCam(dt);
  updateHUD();
  drawRadar();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
