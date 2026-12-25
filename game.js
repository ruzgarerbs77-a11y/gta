import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ===================== AYARLAR =====================
const CAR_URL = 'dogan_slx.glb';                                  // araç dosyası (index.html ile aynı klasörde)
const CHAR_URL = 'https://threejs.org/examples/models/gltf/Soldier.glb'; // karakter (idle/walk/run içerir)
const CAR_LENGTH = 4.4;      // araç boyu (metre)
const CAR_FLIP = false;      // araba geriye bakıyorsa true yap
const CHAR_YAW_OFFSET = 0;   // karakter ters bakıyorsa Math.PI yap
const MAX_STEER = 0.55;      // radyan
const WHEELBASE = 2.6;
const WALK = 3.2, RUN = 6.5, JUMP_V = 7.5, GRAV = 22;

// ===================== YARDIMCILAR =====================
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
function isDescendant(n, m) {
  let p = n.parent;
  while (p) { if (p === m) return true; p = p.parent; }
  return false;
}

// ===================== RENDERER / SAHNE =====================
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const SKY = 0xa9d8f5;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 120, 500);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1000);

scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7a55, 1.2));
const sun = new THREE.DirectionalLight(0xfff4e0, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 300 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

// Zemin (asfalt dokusu)
function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#5b5f66';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(30,30,35,0.25)' : 'rgba(150,150,155,0.12)';
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(400, 400);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(4000, 4000),
  new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ===================== ARABA =====================
const carRoot = new THREE.Group();   // dünya konumu + yönü burada
scene.add(carRoot);
let carModel = new THREE.Group();    // ölçek / merkezleme burada
carRoot.add(carModel);
let rigs = [];                        // her tekerlek: { steer, spin, axis, sign, radius, front }
const wheelMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });

const car = { pos: new THREE.Vector3(4, 0, -4), yaw: 0, speed: 0, steer: 0 };
let lastThrottle = 0;

function resetCar() {
  carRoot.clear();
  carModel = new THREE.Group();
  carRoot.add(carModel);
  rigs = [];
}

// Basit tekerlek: steer (ön tekerlek direksiyonu) > spin (dönme) > disk
function addWheel(x, y, z, r) {
  const geo = new THREE.CylinderGeometry(r, r, 0.3, 20);
  geo.rotateZ(Math.PI / 2); // eksen X
  const m = new THREE.Mesh(geo, wheelMat);
  m.castShadow = true;
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  spin.add(m);
  carRoot.add(steer);
  rigs.push({ steer, spin, axis: 'x', sign: 1, radius: r, front: z > 0 });
}

// Yedek araba (glb yüklenemezse)
function buildFallbackCar() {
  resetCar();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.6, 4.2),
    new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.4 })
  );
  body.position.y = 0.6;
  body.castShadow = true;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.55, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x222831 })
  );
  cabin.position.set(0, 1.15, -0.2);
  cabin.castShadow = true;
  carModel.add(body, cabin);
  const r = 0.33;
  addWheel(-0.85, r, 1.4, r);
  addWheel(0.85, r, 1.4, r);
  addWheel(-0.85, r, -1.4, r);
  addWheel(0.85, r, -1.4, r);
}

// Yüklenen glb'yi kur
function setupLoadedCar(gltf) {
  resetCar();
  const model = gltf.scene;
  carModel.add(model);
  carRoot.updateMatrixWorld(true);

  // Uzun eksen -> Z (ileri), istenirse ters çevir
  let box = new THREE.Box3().setFromObject(model);
  let size = box.getSize(new THREE.Vector3());
  if (size.x > size.z) carModel.rotation.y = Math.PI / 2;
  if (CAR_FLIP) carModel.rotation.y += Math.PI;
  carModel.updateMatrixWorld(true);

  // Ölçekle ve zemine oturt, merkezle
  box = new THREE.Box3().setFromObject(model);
  size = box.getSize(new THREE.Vector3());
  carModel.scale.setScalar(CAR_LENGTH / size.z);
  carModel.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(carModel);
  const c = box.getCenter(new THREE.Vector3());
  carModel.position.set(-c.x, -box.min.y, -c.z);
  carModel.updateMatrixWorld(true);

  model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // Tekerlekleri isimlerinden bul
  const WHEEL_RE = /wheel|tire|tyre|tekerlek|lastik|jant|rim/i;
  const SKIP_RE = /arch|house|well|brake|disc/i;
  const found = [];
  model.traverse(o => { if (WHEEL_RE.test(o.name) && !SKIP_RE.test(o.name)) found.push(o); });
  const top = found.filter(n => !found.some(m => m !== n && isDescendant(n, m)));

  if (top.length >= 2) {
    for (const node of top) {
      const b = new THREE.Box3().setFromObject(node);
      const ctr = b.getCenter(new THREE.Vector3());
      const s = b.getSize(new THREE.Vector3());
      const axis = s.x <= s.z ? 'x' : 'z';
      const radius = Math.max(s.y, axis === 'x' ? s.z : s.x) / 2;
      const steer = new THREE.Group();
      steer.position.copy(ctr);
      carRoot.add(steer);
      const spin = new THREE.Group();
      steer.add(spin);
      spin.attach(node); // dünya dönüşümünü koruyarak taşı
      rigs.push({ steer, spin, axis, sign: axis === 'x' ? 1 : -1, radius, front: ctr.z > 0 });
    }
    console.log(`Tekerlek bulundu: ${top.length}`);
  } else {
    // Tekerlek ayrı değil: yedek tekerlekler ekle
    const b = new THREE.Box3().setFromObject(carModel);
    const s = b.getSize(new THREE.Vector3());
    const r = 0.33;
    addWheel(-(s.x / 2 - 0.12), r, s.z * 0.32, r);
    addWheel(s.x / 2 - 0.12, r, s.z * 0.32, r);
    addWheel(-(s.x / 2 - 0.12), r, -s.z * 0.32, r);
    addWheel(s.x / 2 - 0.12, r, -s.z * 0.32, r);
    flash('Araçta ayrı tekerlek bulunamadı, yedek tekerlekler kullanılıyor');
  }
}

// ===================== KARAKTER =====================
const player = new THREE.Group();
scene.add(player);
const playerModel = new THREE.Group();
player.add(playerModel);
let mixer = null, actions = {}, currentAction = null, fallbackMesh = null;

{
  // Yüklenene kadar / yüklenemezse kapsül
  fallbackMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.35, 0.9, 6, 12),
    new THREE.MeshStandardMaterial({ color: 0x2e6bd6 })
  );
  fallbackMesh.position.y = 0.8;
  fallbackMesh.castShadow = true;
  playerModel.add(fallbackMesh);
}

const pl = { pos: new THREE.Vector3(0, 0, 2), vel: new THREE.Vector3(), yaw: 0, speed: 0, onGround: true, stepDist: 0 };
let mode = 'foot';

function play(name) {
  const a = actions[name];
  if (!a || a === currentAction) return;
  a.reset().fadeIn(0.2).play();
  if (currentAction) currentAction.fadeOut(0.2);
  currentAction = a;
}

new GLTFLoader().load(
  CHAR_URL,
  gltf => {
    playerModel.clear();
    fallbackMesh = null;
    const m = gltf.scene;
    m.traverse(o => { if (o.isMesh) o.castShadow = true; });
    playerModel.add(m);
    mixer = new THREE.AnimationMixer(m);
    for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
    play('Idle');
  },
  undefined,
  err => console.warn('Karakter yüklenemedi, kapsül kullanılıyor', err)
);

// ===================== GİRDİ =====================
const keys = {};
let jumpQueued = false, touchX = 0, touchY = 0, touchHand = false;

addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyE') tryInteract();
  if (e.code === 'KeyH') honk();
  if (e.code === 'Space' && mode === 'foot') jumpQueued = true;
});
addEventListener('keyup', e => { keys[e.code] = false; });

function readInput() {
  const k = keys;
  const x = clamp(((k.KeyD || k.ArrowRight) ? 1 : 0) - ((k.KeyA || k.ArrowLeft) ? 1 : 0) + touchX, -1, 1);
  const y = clamp(((k.KeyW || k.ArrowUp) ? 1 : 0) - ((k.KeyS || k.ArrowDown) ? 1 : 0) + touchY, -1, 1);
  return { x, y };
}

// Dokunmatik joystick
const joy = document.getElementById('joy');
const knob = document.getElementById('knob');
let joyId = null;
const KNOB_R = 40;
function moveJoy(e) {
  const r = joy.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width / 2);
  const dy = e.clientY - (r.top + r.height / 2);
  const m = Math.min(1, Math.hypot(dx, dy) / (r.width / 2));
  const a = Math.atan2(dy, dx);
  touchX = Math.cos(a) * m;
  touchY = -Math.sin(a) * m;
  knob.style.transform = `translate(${Math.cos(a) * m * KNOB_R}px, ${Math.sin(a) * m * KNOB_R}px)`;
}
function endJoy() {
  joyId = null;
  touchX = 0; touchY = 0;
  knob.style.transform = 'translate(0px, 0px)';
}
joy.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); moveJoy(e); });
joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
joy.addEventListener('pointerup', endJoy);
joy.addEventListener('pointercancel', endJoy);

// Dokunmatik butonlar
const btnJump = document.getElementById('btnJump');
const btnEnter = document.getElementById('btnEnter');
const btnHorn = document.getElementById('btnHorn');
btnJump.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (mode === 'foot') jumpQueued = true; else touchHand = true;
});
btnJump.addEventListener('pointerup', () => { touchHand = false; });
btnJump.addEventListener('pointercancel', () => { touchHand = false; });
btnEnter.addEventListener('pointerdown', e => { e.preventDefault(); tryInteract(); });
btnHorn.addEventListener('pointerdown', e => { e.preventDefault(); honk(); });

// Kamera sürükleme (canvas üzerinde)
let dragging = false, lastX = 0, camAngle = 0, orbitTimer = 0;
canvas.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; });
addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  camAngle -= (e.clientX - lastX) * 0.006;
  lastX = e.clientX;
  orbitTimer = 1.5;
});

// ===================== ARAÇ / KARAKTER GEÇİŞİ =====================
const msgEl = document.getElementById('msg');
const speedEl = document.getElementById('speed');
const hintEl = document.getElementById('hint');
let msgT = 0;
function flash(text) {
  msgEl.textContent = text;
  msgEl.classList.add('show');
  msgT = 2.5;
}

function tryInteract() {
  if (mode === 'car') {
    if (Math.abs(car.speed) > 1.5) { flash('Önce dur!'); return; }
    mode = 'foot';
    const right = new THREE.Vector3(-Math.cos(car.yaw), 0, Math.sin(car.yaw));
    pl.pos.copy(car.pos).addScaledVector(right, 2.3);
    pl.pos.y = 0;
    pl.yaw = car.yaw;
    pl.speed = 0;
    player.visible = true;
  } else if (pl.pos.distanceTo(car.pos) < 4) {
    mode = 'car';
    jumpQueued = false;
    player.visible = false;
  }
}

// ===================== ARAÇ FİZİĞİ =====================
function updateCar(dt, inp) {
  const throttle = Math.max(0, inp.y);
  const brake = Math.max(0, -inp.y);
  const hb = keys.Space || touchHand;
  lastThrottle = throttle;

  let a = 0;
  if (throttle > 0) a += throttle * (car.speed < 0 ? 10 : 7) * Math.max(0.15, 1 - Math.max(0, car.speed) / 30);
  if (brake > 0) a -= brake * (car.speed > 0.5 ? 16 : 6);
  if (hb && Math.abs(car.speed) > 0.5) a -= Math.sign(car.speed) * 9;
  a += -car.speed * 0.35; // sürtünme
  car.speed = clamp(car.speed + a * dt, -10, 32);

  // Direksiyon (A = sol, D = sağ). Hızlandıkça yumuşar.
  const steerTarget = inp.x * MAX_STEER * (1 / (1 + Math.abs(car.speed) * 0.05)) * (hb ? 1.4 : 1);
  car.steer = THREE.MathUtils.lerp(car.steer, steerTarget, 1 - Math.exp(-dt * 8));
  car.yaw -= (car.speed * Math.tan(car.steer) / WHEELBASE) * dt;

  car.pos.x += Math.sin(car.yaw) * car.speed * dt;
  car.pos.z += Math.cos(car.yaw) * car.speed * dt;
  carRoot.position.copy(car.pos);
  carRoot.rotation.y = car.yaw;

  // Tekerlekler: ön tekerlekler döner, hepsi yuvarlanır
  for (const r of rigs) {
    if (r.front) r.steer.rotation.y = -car.steer;
    r.spin.rotation[r.axis] += (car.speed * dt / r.radius) * r.sign;
  }
}

// ===================== KARAKTER HAREKETİ =====================
function updatePlayer(dt, inp, running) {
  const a = camAngle;
  const fwd = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const dir = new THREE.Vector3().addScaledVector(fwd, inp.y).addScaledVector(right, inp.x);
  const mag = Math.min(1, dir.length());
  const target = mag * (running ? RUN : WALK);
  pl.speed = THREE.MathUtils.lerp(pl.speed, target, 1 - Math.exp(-dt * 10));

  if (mag > 0.05) {
    dir.normalize();
    pl.yaw = lerpAngle(pl.yaw, Math.atan2(dir.x, dir.z), 1 - Math.exp(-dt * 12));
    pl.pos.addScaledVector(dir, pl.speed * dt);
  }

  // Zıplama
  if (jumpQueued && pl.onGround) {
    pl.vel.y = JUMP_V;
    pl.onGround = false;
  }
  jumpQueued = false;
  if (!pl.onGround) {
    pl.vel.y -= GRAV * dt;
    pl.pos.y += pl.vel.y * dt;
    if (pl.pos.y <= 0) {
      pl.pos.y = 0;
      pl.vel.y = 0;
      pl.onGround = true;
    }
  }

  // Adım sesi
  if (pl.onGround && pl.speed > 0.5) {
    pl.stepDist += pl.speed * dt;
    if (pl.stepDist > (running ? 1.3 : 0.9)) { pl.stepDist = 0; click(); }
  }

  player.position.copy(pl.pos);
  player.rotation.y = pl.yaw;
  // Havadayken hafif geriye eğilme (ayrı zıplama animasyonu olmadığı için)
  const tilt = pl.onGround ? 0 : -0.3;
  playerModel.rotation.x = THREE.MathUtils.lerp(playerModel.rotation.x, tilt, 1 - Math.exp(-dt * 10));
  playerModel.rotation.y = CHAR_YAW_OFFSET;
}

function updateAnim(dt) {
  if (mixer) {
    if (pl.onGround && mode === 'foot') {
      const name = pl.speed < 0.4 ? 'Idle' : pl.speed < 4.5 ? 'Walk' : 'Run';
      play(name);
      if (currentAction) {
        currentAction.timeScale = name === 'Walk' ? Math.max(0.6, pl.speed / WALK)
          : name === 'Run' ? Math.max(0.7, pl.speed / RUN) : 1;
      }
    }
    mixer.update(dt);
  } else if (fallbackMesh) {
    // Yedek kapsül: yürürken zıplayarak hareket
    const bob = pl.speed > 0.4 ? Math.abs(Math.sin(performance.now() * 0.012 * pl.speed)) * 0.08 : 0;
    fallbackMesh.position.y = 0.8 + bob;
  }
}

// ===================== KAMERA =====================
const camPos = new THREE.Vector3(0, 4, -8);
function updateCamera(dt) {
  const inCar = mode === 'car';
  const tgt = inCar ? car.pos : pl.pos;
  const tYaw = inCar ? car.yaw : pl.yaw;
  const followK = inCar ? (Math.abs(car.speed) > 1 ? 1.2 : 0.2) : 0.8;

  if (orbitTimer > 0) orbitTimer -= dt;
  else camAngle = lerpAngle(camAngle, tYaw + Math.PI, 1 - Math.exp(-dt * followK));

  const dist = inCar ? 8 : 4.5;
  const h = inCar ? 2.8 : 2.2;
  const desired = new THREE.Vector3(
    tgt.x + Math.sin(camAngle) * dist,
    tgt.y + h,
    tgt.z + Math.cos(camAngle) * dist
  );
  camPos.lerp(desired, 1 - Math.exp(-dt * 8));
  camera.position.copy(camPos);
  camera.lookAt(tgt.x, tgt.y + 1.1, tgt.z);

  sun.position.set(tgt.x + 60, 100, tgt.z + 40);
  sun.target.position.copy(tgt);
  sun.target.updateMatrixWorld();
}

// ===================== SES (Web Audio, dosya gerektirmez) =====================
let ac = null, master, engOsc, engGain, skidGain, noiseBuf;

function initAudio() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain();
  master.gain.value = 0.7;
  master.connect(ac.destination);

  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  // Motor
  engOsc = ac.createOscillator();
  engOsc.type = 'sawtooth';
  engOsc.frequency.value = 40;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 700;
  engGain = ac.createGain();
  engGain.gain.value = 0;
  engOsc.connect(lp).connect(engGain).connect(master);
  engOsc.start();

  // Lastik kayması
  const ns = ac.createBufferSource();
  ns.buffer = noiseBuf;
  ns.loop = true;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1500;
  bp.Q.value = 0.8;
  skidGain = ac.createGain();
  skidGain.gain.value = 0;
  ns.connect(bp).connect(skidGain).connect(master);
  ns.start();
}

function updateAudio() {
  if (!ac) return;
  const t = ac.currentTime;
  if (mode === 'car') {
    const f = 40 + Math.abs(car.speed) * 9 + lastThrottle * 25;
    const g = 0.04 + lastThrottle * 0.05;
    const slide = Math.abs(car.steer) * Math.abs(car.speed);
    const s = clamp((slide - 5) * 0.02, 0, 0.12) + ((keys.Space || touchHand) && Math.abs(car.speed) > 5 ? 0.1 : 0);
    engOsc.frequency.setTargetAtTime(f, t, 0.05);
    engGain.gain.setTargetAtTime(g, t, 0.05);
    skidGain.gain.setTargetAtTime(s, t, 0.08);
  } else {
    engGain.gain.setTargetAtTime(0, t, 0.05);
    skidGain.gain.setTargetAtTime(0, t, 0.05);
  }
}

function click() {
  if (!ac) return;
  const t = ac.currentTime;
  const s = ac.createBufferSource();
  s.buffer = noiseBuf;
  const f = ac.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 1000;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 1.5, 0.1);
}

function honk() {
  if (!ac) return;
  const t = ac.currentTime;
  for (const fr of [392, 494]) {
    const o = ac.createOscillator();
    o.type = 'square';
    o.frequency.value = fr;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.setValueAtTime(0.08, t + 0.45);
    g.gain.linearRampToValueAtTime(0, t + 0.55);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.6);
  }
}

// ===================== HUD =====================
function updateHUD(dt) {
  if (mode === 'car') {
    speedEl.textContent = `${Math.round(Math.abs(car.speed) * 3.6)} km/h`;
    hintEl.textContent = 'E: İn';
  } else {
    speedEl.textContent = '';
    hintEl.textContent = pl.pos.distanceTo(car.pos) < 4 ? 'E: Arabaya bin' : '';
  }
  if (msgT > 0) {
    msgT -= dt;
    if (msgT <= 0) msgEl.classList.remove('show');
  }
}

// ===================== BAŞLAT =====================
document.getElementById('go').addEventListener('click', () => {
  initAudio();
  document.getElementById('start').classList.add('hidden');
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Önce yedek araba, sonra gerçek model
buildFallbackCar();
new GLTFLoader().load(
  CAR_URL,
  gltf => setupLoadedCar(gltf),
  undefined,
  err => {
    console.warn('Araç yüklenemedi', err);
    buildFallbackCar();
    flash('dogan_slx.glb bulunamadı, yedek araba kullanılıyor');
  }
);

// ===================== DÖNGÜ =====================
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const inp = readInput();
  const running = keys.ShiftLeft || keys.ShiftRight || Math.hypot(touchX, touchY) > 0.92;

  if (mode === 'car') {
    updateCar(dt, inp);
    player.visible = false;
  } else {
    updatePlayer(dt, inp, running);
  }
  updateAnim(dt);
  updateCamera(dt);
  updateAudio();
  updateHUD(dt);

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
