import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import * as CANNON from 'cannon-es';

/* ================= Sabitler ================= */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SOLDIER_URL = 'https://threejs.org/examples/models/gltf/Soldier.glb';
const CHAR_URL = './char.glb';   // gerçekçi insan modeli (kıyafet/yüz), aynı klasöre koy
const CAR_URL = './car.glb';              // index.html ile aynı klasöre koy
const MODEL_YAW_OFFSET = Math.PI;               // karakter ters bakarsa Math.PI yap
const CAR_YAW_OFFSET = 0;                 // car.glb ters bakarsa Math.PI yap
const CAR_LEN = 4.3;                      // car.glb'nin uzunluğu (metre)
const WHEEL_NAME = /wheel|tyre|tire|tekerlek|rim/i;
const ROAD_Z = -72;
const LANE = {a: ROAD_Z - 2.6, b: ROAD_Z + 2.6, parked: ROAD_Z - 4.6};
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

const S = {started: false, stage: 0, time: 300, over: false};
const IN = {gas: false, brake: false, hand: false, drift: false, left: false, right: false, run: false,
  jumpReq: false, honkReq: false, interactReq: false};
const keys = {};
let t = 0, yaw = 0, pitch = .3, introT = 0;
let nearNow = false, nearRide = false;
let vy = 0, onGround = true, walkDist = 0, shake = 0;
let driving = false, drivenCar = null, carYaw = 0, steerVis = 0;
let driveYaw0 = 0, airBlend = 0, paused = false, bones = null;
const carVel = {x: 0, z: 0};
let audio = null, muted = false;
const cars = [], buildings = [], crates = [], packetObjs = [];
let carTemplate = null, carClips = [];
let model = null, mixer = null, acts = {}, curAct = null, human = null;
let H = null;

/* ================= Renderer, sahne, gökyüzü ================= */
const renderer = new THREE.WebGLRenderer({canvas: $('c'), antialias: true, powerPreference: 'high-performance'});
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xe6c39a, .0022);
const camera = new THREE.PerspectiveCamera(42, 1, .1, 700);   // dar FOV: karakter büyük görünür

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
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(2, 2);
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

/* ================= Şehir ================= */
function buildWorld() {
  const grassTex = noiseTex('#5a5a48', .05, [40, 20]);
  const ground = mesh(new THREE.PlaneGeometry(400, 200), new THREE.MeshStandardMaterial({map: grassTex, roughness: .95}), 0, 0, 20, false);
  ground.rotation.x = -Math.PI / 2; scene.add(ground);

  const water = mesh(new THREE.PlaneGeometry(600, 120, 90, 14), new THREE.MeshStandardMaterial({color: 0x1d4f6e, roughness: .12, metalness: .15}), 0, -.2, -140, false);
  water.rotation.x = -Math.PI / 2; water.userData.wave = true; scene.add(water);
  scene.userData.water = water;

  const asphalt = noiseTex('#2b2b30', .06, [30, 3]);
  const road = mesh(new THREE.PlaneGeometry(340, 12), new THREE.MeshStandardMaterial({map: asphalt, roughness: .92}), 0, .01, ROAD_Z, false);
  road.rotation.x = -Math.PI / 2; scene.add(road);
  const stone = noiseTex('#8c8680', .05, [60, 1]);
  scene.add(mesh(new THREE.BoxGeometry(340, .15, 4), new THREE.MeshStandardMaterial({map: stone, roughness: .9}), 0, .075, -64, false));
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

  const facades = ['#9b8576', '#c7b49a', '#6f7681', '#d9cbb2', '#7a5f55', '#a98a6a'].map(c => noiseTex(c, .04, [2, 3]));
  const winTex = windowsTex();
  const bMats = facades.map(map => new THREE.MeshStandardMaterial({map, emissiveMap: winTex, emissive: 0xffc27a, emissiveIntensity: .55, roughness: .8}));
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

  const towerStone = new THREE.MeshStandardMaterial({color: 0xd9c7a0, roughness: .7});
  const tower = new THREE.Group();
  tower.position.copy(POI.tower);
  tower.add(mesh(new THREE.CylinderGeometry(3.4, 4.2, 34, 16), towerStone, 0, 17, 0));
  tower.add(mesh(new THREE.ConeGeometry(4.2, 8, 16), matOf(0x6a4a3a), 0, 38, 0));
  tower.userData.ring = mesh(new THREE.TorusGeometry(5.5, .08, 8, 36), new THREE.MeshBasicMaterial({color: 0xffb24a}), 0, .2, 0, false);
  tower.userData.ring.rotation.x = Math.PI / 2; tower.add(tower.userData.ring);
  scene.add(tower); scene.userData.tower = tower;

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

/* ================= Fizik: kasalar (cannon-es) ================= */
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

/* ================= Araçlar: car.glb veya yedek model ================= */
const tyreG = new THREE.CylinderGeometry(.34, .34, .24, 20), rimG = new THREE.CylinderGeometry(.2, .2, .26, 12);
const tyreM = matOf(0x111111, .9), rimM = new THREE.MeshStandardMaterial({color: 0xbfc4cc, metalness: .8, roughness: .3});
const brakeM = new THREE.MeshBasicMaterial({color: 0xff2a2a}), headM = new THREE.MeshBasicMaterial({color: 0xfff2c0});

function prepareCarTemplate(gltf) {
  const root = gltf.scene;
  const wrap = new THREE.Group();
  wrap.add(root);
  root.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  const s = CAR_LEN / Math.max(size.z, 0.001);
  root.scale.setScalar(s);
  root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(root), c = b.getCenter(new THREE.Vector3());
  root.position.set(-c.x, -b.min.y, -c.z);
  root.rotation.y = CAR_YAW_OFFSET;
  carTemplate = wrap;
  carClips = gltf.animations || [];
}

function makeGlbCar(taxi) {
  const g = new THREE.Group(), spin = [];
  const inst = carTemplate.clone(true);
  inst.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true;
      if (WHEEL_NAME.test(o.name)) spin.push(o);
    }
  });
  g.add(inst);
  g.userData.spin = spin; g.userData.front = [];
  if (carClips.length) {
    g.userData.mixer = new THREE.AnimationMixer(inst);
    g.userData.mixer.clipAction(carClips[0]).play();
  }
  if (taxi) g.add(mesh(new THREE.BoxGeometry(.5, .2, .3), new THREE.MeshBasicMaterial({color: 0xffffff}), 0, 1.45, 0, false));
  return g;
}

function makeProcCar(color, van, taxi) {
  const g = new THREE.Group(), L = van ? 4.6 : 4.2;
  const paint = new THREE.MeshPhysicalMaterial({color, roughness: .35, clearcoat: 1, clearcoatRoughness: .06, metalness: .2});
  const glass = new THREE.MeshPhysicalMaterial({color: 0x0c151d, roughness: .05, metalness: .1, clearcoat: 1});
  const black = matOf(0x111114, .6);
  g.add(mesh(new THREE.BoxGeometry(1.9, .55, L), paint, 0, .5, 0));
  g.add(mesh(new THREE.BoxGeometry(1.5, .5, L * .5), glass, 0, 1.0, van ? .5 : -.15));
  g.add(mesh(new THREE.BoxGeometry(1.96, .12, L * .98), black, 0, .24, 0));
  g.add(mesh(new THREE.BoxGeometry(1.8, .14, .25), black, 0, .32, L / 2 + .05));
  g.add(mesh(new THREE.BoxGeometry(1.8, .14, .25), black, 0, .32, -L / 2 - .05));
  for (const sx of [-.6, .6]) {
    g.add(mesh(new THREE.BoxGeometry(.3, .1, .05), headM, sx, .65, L / 2 + .02, false));
    g.add(mesh(new THREE.BoxGeometry(.3, .1, .05), brakeM, sx, .65, -L / 2 - .02, false));
  }
  if (taxi) g.add(mesh(new THREE.BoxGeometry(.5, .2, .3), new THREE.MeshBasicMaterial({color: 0xffffff}), 0, 1.38, -.1, false));
  const spin = [], front = [];
  for (const [x, z, f] of [[-.9, -L * .32, false], [.9, -L * .32, false], [-.9, L * .32, true], [.9, L * .32, true]]) {
    const piv = new THREE.Group(); piv.position.set(x, .34, z);
    const wg = new THREE.Group();
    const tyre = new THREE.Mesh(tyreG, tyreM); tyre.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(rimG, rimM); rim.rotation.z = Math.PI / 2;
    wg.add(tyre, rim); piv.add(wg); g.add(piv);
    spin.push(wg); if (f) front.push(piv);
  }
  g.userData.spin = spin; g.userData.front = front;
  return g;
}

function makeCar(color, van, taxi) {
  return carTemplate ? makeGlbCar(taxi) : makeProcCar(color, van, taxi);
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

const COLORS = [0xf2b705, 0xeeeeee, 0x9b2226, 0x1d3557, 0xf2b705, 0x6d6875, 0xeeeeee, 0x2a9d8f];
function buildCars() {
  for (let i = 0; i < 8; i++) {
    const c = makeCar(COLORS[i], i % 3 === 2, false);
    const dir = i % 2 ? 1 : -1;
    c.userData.dir = dir; c.userData.speed = 7 + Math.random() * 5;
    c.position.set(-150 + i * 38, 0, dir > 0 ? LANE.a : LANE.b);
    c.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    scene.add(c); cars.push(c);
  }
  parkedTaxi = makeCar(0xf2b705, false, true);
  parkedTaxi.position.set(-10, 0, LANE.parked);
  parkedTaxi.rotation.y = Math.PI / 2;
  scene.add(parkedTaxi);
}
let parkedTaxi = null;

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
    sun.shadow.mapSize.set(k === 'high' ? 2048 : 1024, k === 'high' ? 2048 : 1024);
  }
  buildings.forEach((b, i) => b.visible = i < q.bldg);
  cars.forEach((c, i) => c.visible = i < q.traffic);
  $('badge').textContent = `dpr ${renderer.getPixelRatio().toFixed(2)} · araç ${Math.min(q.traffic, cars.length)} · gölge ${q.shadow ? 'açık' : 'kapalı'}`;
}
$('q').addEventListener('change', applyQuality);
window.addEventListener('resize', applyQuality);

/* ================= Karakter ================= */
function getRoadSurfaceY(x, z) {
  return (z > -66 && z <= -62 && Math.abs(x) < 170) ? .15 : 0;
}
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
function attachHuman() {
  const skin = matOf(0xd9a77f, .6), cloth = matOf(0x2f4a6b, .8), pants = matOf(0x2a2a30, .9);
  const shoe = matOf(0x151515, .5), hair = matOf(0x2a1d14, .9);
  const P = (geo, m, x, y, z) => mesh(geo, m, x, y, z);
  const Hm = {};
  Hm.hips = new THREE.Group(); Hm.hips.position.y = .9; player.add(Hm.hips);
  Hm.hips.add(P(new THREE.BoxGeometry(.4, .2, .25), pants, 0, 0, 0));
  Hm.torso = new THREE.Group(); Hm.torso.position.y = .12; Hm.hips.add(Hm.torso);
  Hm.torso.add(P(new THREE.BoxGeometry(.44, .5, .26), cloth, 0, .25, 0));
  Hm.neck = new THREE.Group(); Hm.neck.position.y = .5; Hm.torso.add(Hm.neck);
  Hm.neck.add(P(new THREE.CylinderGeometry(.06, .07, .1, 10), skin, 0, .05, 0));
  Hm.head = new THREE.Group(); Hm.head.position.y = .12; Hm.neck.add(Hm.head);
  Hm.head.add(P(new THREE.SphereGeometry(.16, 16, 12), skin, 0, .14, 0));
  Hm.head.add(P(new THREE.SphereGeometry(.165, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, .17, -.01));
  Hm.arms = [-1, 1].map(s => {
    const sh = new THREE.Group(); sh.position.set(s * .27, .44, 0); Hm.torso.add(sh);
    sh.add(P(new THREE.CapsuleGeometry(.07, .34, 4, 8), cloth, 0, -.22, 0));
    const el = new THREE.Group(); el.position.y = -.4; sh.add(el);
    el.add(P(new THREE.CapsuleGeometry(.06, .3, 4, 8), skin, 0, -.19, 0));
    return {sh, el};
  });
  Hm.legs = [-1, 1].map(s => {
    const hp = new THREE.Group(); hp.position.set(s * .11, 0, 0); Hm.hips.add(hp);
    hp.add(P(new THREE.CapsuleGeometry(.09, .36, 4, 8), pants, 0, -.22, 0));
    const kn = new THREE.Group(); kn.position.y = -.42; hp.add(kn);
    kn.add(P(new THREE.CapsuleGeometry(.07, .36, 4, 8), pants, 0, -.2, 0));
    kn.add(P(new THREE.BoxGeometry(.13, .08, .26), shoe, 0, -.44, .05));
    return {hp, kn};
  });
  Hm.phase = 0;
  human = Hm;
}
function animHuman(dt, sp, air) {
  H = human;
  H.phase += dt * sp * 2.2;
  const a = Math.min(.9, sp * .28);
  H.legs.forEach((l, i) => {
    const sw = Math.sin(H.phase + i * Math.PI);
    l.hp.rotation.x = air ? -.5 : sw * a;
    l.kn.rotation.x = air ? .6 : Math.max(0, -sw) * a * 1.2;
  });
  H.arms.forEach((r, i) => { r.sh.rotation.x = air ? -2.6 : -Math.sin(H.phase + i * Math.PI) * a * .9; });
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
  const master = AC.createGain(); master.gain.value = .5; master.connect(AC.destination);
  const eng = AC.createOscillator(); eng.type = 'sawtooth';
  const eg = AC.createGain(); eg.gain.value = 0;
  eng.connect(eg).connect(master); eng.start();
  const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = nb.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ns = AC.createBufferSource(); ns.buffer = nb; ns.loop = true;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
  const wg = AC.createGain(); wg.gain.value = .06;
  ns.connect(lp).connect(wg).connect(master); ns.start();
  audio = {AC, master, eng, eg};
}
function beep(f, dur, type = 'square', vol = .15) {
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
  audio.eng.frequency.value = 40 + speed * 6;
  audio.eg.gain.value = driving ? .05 + Math.min(.12, speed * .006) : 0;
}
$('snd').addEventListener('click', () => {
  initAudio();
  muted = !muted;
  audio.master.gain.value = muted ? 0 : .5;
  $('snd').textContent = 'Ses: ' + (muted ? 'kapalı' : 'açık');
});

/* ================= Girdi ================= */
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space') { IN.jumpReq = true; e.preventDefault(); }
  if (e.code === 'KeyE') IN.interactReq = true;
  if (e.code === 'KeyH') IN.honkReq = true;
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
function hold(btn, key) {
  btn.addEventListener('pointerdown', e => { e.preventDefault(); IN[key] = true; });
}
hold($('bRun'), 'run');
hold($('bGas'), 'gas');
hold($('bBrake'), 'brake');
hold($('bHand'), 'hand');
hold($('bDrift'), 'drift');
hold($('bLeft'), 'left');
hold($('bRight'), 'right');
$('bJump').addEventListener('pointerdown', () => IN.jumpReq = true);
$('bE').addEventListener('pointerdown', e => { e.preventDefault(); IN.interactReq = true; });
$('bExit').addEventListener('pointerdown', e => { e.preventDefault(); IN.interactReq = true; });
$('bHorn').addEventListener('pointerdown', () => IN.honkReq = true);
function releaseHolds() {
  IN.run = IN.gas = IN.brake = IN.hand = IN.drift = IN.left = IN.right = false;
}
window.addEventListener('pointerup', releaseHolds);
window.addEventListener('pointercancel', releaseHolds);

const joyEl = $('joy'), knob = $('knob');
let joyId = null, lookId = null, lx = 0, ly = 0;
const joyV = {x: 0, y: 0};
window.addEventListener('pointerdown', e => {
  if (e.target.closest('button,select,input') || !S.started) return;
  if (!driving && e.clientX < window.innerWidth * .5) joyId = e.pointerId;
  else { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; }
});
window.addEventListener('pointermove', e => {
  if (e.pointerId === joyId) {
    const r = joyEl.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy), R = 55;
    if (len > R) { dx *= R / len; dy *= R / len; }
    joyV.x = dx / R; joyV.y = dy / R;
    knob.style.transform = `translate(${dx}px,${dy}px)`;
  }
  if (e.pointerId === lookId) {
    yaw -= (e.clientX - lx) * .007 * settings.sens;
    pitch = clamp(pitch + (e.clientY - ly) * .004, .08, 1.0);
    lx = e.clientX; ly = e.clientY;
  }
});
function endPointer(e) {
  if (e.pointerId === joyId) { joyId = null; joyV.x = 0; joyV.y = 0; knob.style.transform = ''; }
  if (e.pointerId === lookId) lookId = null;
}
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);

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
  if (!parkedTaxi) return false;
  if (driving) return true;
  return S.started && !S.over && Math.hypot(player.position.x - parkedTaxi.position.x, player.position.z - parkedTaxi.position.z) < 3.2;
}
function enterCar() {
  driving = true; drivenCar = parkedTaxi; carYaw = parkedTaxi.rotation.y; driveYaw0 = yaw;
  carVel.x = 0; carVel.z = 0;
  player.visible = false;
  joyEl.classList.add('hide');
  $('footBtns').classList.add('hide');
  $('carLeft').classList.remove('hide'); $('carRight').classList.remove('hide');
  say('Taksiye bindin. Yön tuşlarıyla sür; GAZ, FREN, EL FRENİ ve DRİFT tuşlarını kullan.', 4200);
}
function exitCar() {
  driving = false; player.visible = true;
  player.position.set(drivenCar.position.x, 0, drivenCar.position.z + 2.4);
  carVel.x = 0; carVel.z = 0;
  joyEl.classList.remove('hide');
  $('footBtns').classList.remove('hide');
  $('carLeft').classList.add('hide'); $('carRight').classList.add('hide');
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
    if (walkDist > 2) { walkDist = 0; beep(120, .05, 'triangle', .08); }
  }
  animateChar(dt, moving ? sp : 0, !onGround);
}

/* ================= Araç sürüşü: yön, gaz, fren, el freni, drift ================= */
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

  if (gas) vF += 11 * dt;
  if (brk) vF += (vF > .5 ? -20 : -6) * dt;
  vF = clamp(vF, -8, 26);
  vF *= 1 - (.15 + (hand ? 1.8 : 0)) * dt;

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
      carVel.x *= -.3; carVel.z *= -.3; shake = .8; beep(90, .15, 'sine', .3);
      const k = (2.4 - d) / Math.max(d, .001);
      c.position.x += dx * k; c.position.z += dz * k;
    }
  }
  for (const k of crates) {
    const dx = k.b.position.x - c.position.x, dz = k.b.position.z - c.position.z;
    if (Math.hypot(dx, dz) < 1.6) k.b.applyImpulse(new CANNON.Vec3(carVel.x * .3, 1, carVel.z * .3), k.b.position);
  }
  if (IN.honkReq) { beep(520, .4, 'square', .2); IN.honkReq = false; }

  animCar(c, dt, vF, steerVis);
  updateEngine(Math.abs(vF));
  player.position.set(c.position.x, 0, c.position.z);
  player.rotation.y = carYaw;
  $('spd').textContent = `${Math.round(Math.abs(vF) * 3.6)} km/s`;
}

/* ================= Dünya güncellemesi ================= */
function updateWorld(dt) {
  const water = scene.userData.water;
  const wp = water.geometry.attributes.position;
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
  const tower = scene.userData.tower;
  tower.userData.ring.visible = S.stage === 3;
  tower.userData.ring.scale.setScalar(1 + Math.sin(t * 3) * .05);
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

  const ride = canRide();
  const bE = $('bE');
  if (driving) bE.textContent = 'İNE (E)';
  else if (ride && !nearNow) bE.textContent = 'BİN (E)';
  else bE.textContent = 'ETKİLEŞİM (E)';
  bE.classList.toggle('on', !driving && (nearNow || ride));
  const interactTap = (IN.interactReq) ? true : false;
  if (interactTap) { IN.interactReq = false; interact(); }
}

/* ================= Yükleme ================= */
let loaded = false;
function setProgress(p) { $('fill').style.width = Math.round(p * 100) + '%'; }
function badge(msg) { const e = $('err'); e.textContent = msg; e.style.display = 'block'; }
function finishLoad() {
  loaded = true; setProgress(1);
  $('lt').textContent = 'Hazır';
  $('go').classList.remove('hide');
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
applyQuality();

(async () => {
  setProgress(.05);
  try {
    prepareCarTemplate(await loadGltf(CAR_URL, 6000));
  } catch (e) {
    badge('car.glb yüklenemedi, yedek araç kullanılıyor. Dosyayı game.js ile aynı klasöre koy.');
  }
  buildCars();
  applyQuality();
  setProgress(.75);
  try {
    attachModel(await loadGltf(CHAR_URL, 4000));
  } catch (e) {
    try {
      attachModel(await loadGltf(SOLDIER_URL, 5000));
    } catch (e2) {
      badge('Karakter yüklenemedi, yedek model kullanılıyor.');
      attachHuman();
    }
  }
  finishLoad();
})();

$('go').addEventListener('click', () => {
  $('load').classList.add('hide');
  S.started = true; initAudio();
  LINES.intro.forEach(l => say(l, 4200));
});
$('again').addEventListener('click', () => location.reload());

/* ================= Zıplama pozu (bone üstüne ek dönüş) ================= */
function findBones(root) {
  const f = re => { let found = null; root.traverse(o => { if (!found && o.isBone && re.test(o.name)) found = o; }); return found; };
  bones = {
    lArm: f(/left.?arm$/i), rArm: f(/right.?arm$/i),
    lThigh: f(/left.?up.?leg$/i), rThigh: f(/right.?up.?leg$/i),
    lShin: f(/left.?leg$/i), rShin: f(/right.?leg$/i)
  };
}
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

/* ================= Ayarlar ================= */
const settings = {fov: 48, btn: 74, sens: 1, lefty: false};
try { Object.assign(settings, JSON.parse(localStorage.getItem('bogaz_settings') || '{}')); } catch (e) { /* yoksay */ }
function saveSettings() { try { localStorage.setItem('bogaz_settings', JSON.stringify(settings)); } catch (e) { /* yoksay */ } }
function applySettings() {
  camera.fov = settings.fov; camera.updateProjectionMatrix();
  document.documentElement.style.setProperty('--bs', settings.btn + 'px');
  document.body.classList.toggle('lefty', !!settings.lefty);
  $('sFov').value = settings.fov; $('sFovV').textContent = settings.fov;
  $('sBtn').value = settings.btn; $('sBtnV').textContent = settings.btn;
  $('sSens').value = settings.sens; $('sSensV').textContent = settings.sens.toFixed(1);
  $('sLefty').checked = !!settings.lefty;
}
$('sFov').addEventListener('input', e => { settings.fov = +e.target.value; applySettings(); saveSettings(); });
$('sBtn').addEventListener('input', e => { settings.btn = +e.target.value; applySettings(); saveSettings(); });
$('sSens').addEventListener('input', e => { settings.sens = +e.target.value; applySettings(); saveSettings(); });
$('sLefty').addEventListener('change', e => { settings.lefty = e.target.checked; applySettings(); saveSettings(); });
$('gear').addEventListener('click', () => { paused = true; $('settings').classList.remove('hide'); });
$('sClose').addEventListener('click', () => { paused = false; $('settings').classList.add('hide'); saveSettings(); });
applySettings();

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
