import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// --- SAHNE VE RENDERER KURULUMU ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.FogExp2(0x87ceeb, 0.0022);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 800);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
document.body.appendChild(renderer.domElement);

// --- IŞIKLANDIRMA ---
const hemiLight = new THREE.HemisphereLight(0xffffff, 0x333333, 1.1);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
dirLight.position.set(60, 120, 60);
dirLight.castShadow = true;
scene.add(dirLight);

// Ön Far (Gece Modu İçin)
const headlight = new THREE.SpotLight(0xffffff, 0, 90, Math.PI / 4, 0.4, 1);
headlight.position.set(0, 0.95, -0.6);
headlight.target.position.set(0, 0.4, -15);

// --- MOTOSİKLET GRUPLARI ---
const bikeRoot = new THREE.Group();     // Konum & Yön (Yaw)
const bikePitch = new THREE.Group();    // Tek Teker (Wheelie)
const bikeRoll = new THREE.Group();     // Viraj Yatışı (Lean)
const handlebarGroup = new THREE.Group(); // Gidon + Sürücü Kolları

bikeRoot.add(bikePitch);
bikePitch.add(bikeRoll);
bikeRoll.add(handlebarGroup);
bikeRoll.add(camera);
bikeRoll.add(headlight);
bikeRoll.add(headlight.target);
scene.add(bikeRoot);

// FPS Kask Kamera Konumu (MT-25 Kokpit Hizası)
camera.position.set(0, 1.28, 0.18);
camera.rotation.set(-0.14, 0, 0);

// --- 3D SÜRÜCÜ KOLLARI VE ELDİVENLER ---
function createRiderArms() {
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.65, metalness: 0.1 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x0d0e11, roughness: 0.4, metalness: 0.3 });
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x00a8ff, roughness: 0.3, metalness: 0.6 });

  const sides = [-1, 1]; // -1 Sol, +1 Sağ
  const arms = {};

  sides.forEach((side) => {
    const armGroup = new THREE.Group();

    // Ön Kol (Deri Ceket Kolu)
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.36, 12), jacketMat);
    forearm.rotation.x = Math.PI / 2.6;
    forearm.rotation.z = side * 0.18;
    forearm.position.set(side * 0.25, 0.96, -0.14);
    armGroup.add(forearm);

    // Eldiven Bilek & Avuç
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.045, 0.09), gloveMat);
    hand.position.set(side * 0.31, 1.03, -0.31);
    hand.rotation.y = -side * 0.15;
    armGroup.add(hand);

    // Parmaklar (Elciği Kavrayan)
    const fingers = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.075, 10), gloveMat);
    fingers.rotation.z = Math.PI / 2;
    fingers.position.set(side * 0.31, 1.02, -0.34);
    armGroup.add(fingers);

    // Eldiven Üstü Mavi Koruma
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.015, 0.03), armorMat);
    knuckle.position.set(side * 0.31, 1.055, -0.31);
    armGroup.add(knuckle);

    handlebarGroup.add(armGroup);
    arms[side === -1 ? 'left' : 'right'] = { hand, fingers };
  });

  return arms;
}
const riderArms = createRiderArms();

// --- MODEL YÜKLEME ---
const manager = new THREE.LoadingManager();
const progressBar = document.getElementById('progress-bar');
const loadingText = document.getElementById('loading-text');
const startBtn = document.getElementById('start-btn');

manager.onProgress = (url, loaded, total) => {
  const pct = Math.round((loaded / total) * 100);
  progressBar.style.width = `${pct}%`;
  loadingText.textContent = `Modeller yükleniyor... %${pct}`;
};

manager.onLoad = () => {
  loadingText.textContent = 'MT-25 Hazır! Kaskını tak ve başla.';
  startBtn.disabled = false;
};

const loader = new GLTFLoader(manager);
let trackBounds = new THREE.Box3();

// 1. Yarış Pisti Yükleme
loader.load('./race_track_south_loop.glb', (gltf) => {
  const track = gltf.scene;
  track.traverse((child) => {
    if (child.isMesh) {
      child.receiveShadow = true;
    }
  });
  scene.add(track);
  trackBounds.setFromObject(track);

  // Başlangıç konumunu pistin merkezine yakın güvenli asfalta yerleştir
  const center = trackBounds.getCenter(new THREE.Vector3());
  bikeRoot.position.set(center.x, 0.02, center.z);
});

// 2. Yamaha MT-25 Yükleme & Siyah Boyama
loader.load('./mt25.glb', (gltf) => {
  const bike = gltf.scene;

  // Boyutları hesapla ve gerçek MT-25 uzunluğuna (2.09m) ölçekle
  const box = new THREE.Box3().setFromObject(bike);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const targetLength = 2.09;
  const scale = targetLength / maxDim;
  bike.scale.setScalar(scale);

  // Eğer model X ekseninde yan duruyorsa önünü -Z yönüne çevir
  if (size.x > size.z) {
    bike.rotation.y = Math.PI / 2;
  }

  // Tekerlekleri tam Y = 0 zeminine oturt ve merkezle
  const scaledBox = new THREE.Box3().setFromObject(bike);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
  bike.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);

  // Mat & Metalik Siyah Kaplama
  const blackMat = new THREE.MeshStandardMaterial({
    color: 0x121316,
    metalness: 0.78,
    roughness: 0.28,
  });

  bike.traverse((child) => {
    if (child.isMesh) {
      child.material = blackMat;
      child.castShadow = true;
    }
  });

  bikeRoll.add(bike);
});

// --- WEB AUDIO API: ÇİFT SİLİNDİR MT-25 SESİ & KESİCİ ---
let audioCtx, osc1, osc2, gainNode, filterNode;
let isAudioReady = false;

function initAudio() {
  if (isAudioReady) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContext();

  osc1 = audioCtx.createOscillator();
  osc2 = audioCtx.createOscillator();
  filterNode = audioCtx.createBiquadFilter();
  gainNode = audioCtx.createGain();

  osc1.type = 'sawtooth';
  osc2.type = 'triangle';
  filterNode.type = 'lowpass';
  filterNode.frequency.value = 320;
  gainNode.gain.value = 0.08;

  osc1.connect(filterNode);
  osc2.connect(filterNode);
  filterNode.connect(gainNode);
  gainNode.connect(audioCtx.destination);

  osc1.start();
  osc2.start();
  isAudioReady = true;
}

function updateEngineSound(rpm, isLimiter) {
  if (!isAudioReady) return;
  const baseFreq = 32 + (rpm / 12500) * 145;
  osc1.frequency.setTargetAtTime(baseFreq, audioCtx.currentTime, 0.03);
  osc2.frequency.setTargetAtTime(baseFreq * 1.5, audioCtx.currentTime, 0.03);
  filterNode.frequency.setTargetAtTime(220 + (rpm / 12500) * 950, audioCtx.currentTime, 0.03);

  // Devir kesici (rat-tat-tat) efekti
  if (isLimiter) {
    const cut = Math.sin(performance.now() * 0.06) > 0 ? 0.14 : 0.01;
    gainNode.gain.setTargetAtTime(cut, audioCtx.currentTime, 0.01);
  } else {
    gainNode.gain.setTargetAtTime(0.06 + (rpm / 12500) * 0.07, audioCtx.currentTime, 0.03);
  }
}

// --- OYUN DURUMU VE FİZİK DEĞİŞKENLERİ ---
const state = {
  speed: 0,           // m/s
  rpm: 1500,          // 1500 - 12500
  gear: 1,            // 1 - 6
  autoGear: true,
  steer: 0,           // -1 .. 1
  rollAngle: 0,
  wheelieAngle: 0,
  wheelieScore: 0,
  isNight: false,
  inputs: {
    gas: false,
    brake: false,
    left: false,
    right: false,
    clutch: false,
    wheelie: false
  }
};

const gearMaxSpeeds = [0, 52, 84, 115, 142, 165, 185]; // km/h

// --- ÇOKLU DOKUNMATİK VE KLAVYE KONTROLLERİ ---
function bindHoldButton(id, inputKey) {
  const el = document.getElementById(id);
  const start = (e) => {
    e.preventDefault();
    state.inputs[inputKey] = true;
    el.classList.add('pressed');
  };
  const end = (e) => {
    e.preventDefault();
    state.inputs[inputKey] = false;
    el.classList.remove('pressed');
  };
  el.addEventListener('touchstart', start, { passive: false });
  el.addEventListener('touchend', end, { passive: false });
  el.addEventListener('touchcancel', end, { passive: false });
  el.addEventListener('mousedown', start);
  el.addEventListener('mouseup', end);
  el.addEventListener('mouseleave', end);
}

bindHoldButton('btn-gas', 'gas');
bindHoldButton('btn-brake', 'brake');
bindHoldButton('btn-left', 'left');
bindHoldButton('btn-right', 'right');
bindHoldButton('btn-clutch', 'clutch');
bindHoldButton('btn-wheelie', 'wheelie');

// Vites ve Üst Menü Butonları
document.getElementById('btn-gear-up').addEventListener('click', () => {
  if (state.gear < 6) state.gear++;
});
document.getElementById('btn-gear-down').addEventListener('click', () => {
  if (state.gear > 1) state.gear--;
});

const gearModeBtn = document.getElementById('gear-mode-btn');
gearModeBtn.addEventListener('click', () => {
  state.autoGear = !state.autoGear;
  gearModeBtn.textContent = state.autoGear ? 'VİTES: OTO' : 'VİTES: MANUEL';
});

const nightBtn = document.getElementById('night-btn');
nightBtn.addEventListener('click', () => {
  state.isNight = !state.isNight;
  if (state.isNight) {
    scene.background = new THREE.Color(0x070a12);
    scene.fog.color.setHex(0x070a12);
    hemiLight.intensity = 0.25;
    dirLight.intensity = 0.15;
    headlight.intensity = 18;
    nightBtn.textContent = '☀️ GÜNDÜZ';
  } else {
    scene.background = new THREE.Color(0x87ceeb);
    scene.fog.color.setHex(0x87ceeb);
    hemiLight.intensity = 1.1;
    dirLight.intensity = 1.4;
    headlight.intensity = 0;
    nightBtn.textContent = '🌙 GECE';
  }
});

document.getElementById('reset-btn').addEventListener('click', () => {
  const center = trackBounds.getCenter(new THREE.Vector3());
  bikeRoot.position.set(center.x || 0, 0.02, center.z || 0);
  bikeRoot.rotation.set(0, 0, 0);
  state.speed = 0;
  state.wheelieAngle = 0;
});

// Klavye Desteği (Bilgisayardan test edilirse diye)
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') state.inputs.gas = true;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') state.inputs.brake = true;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') state.inputs.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') state.inputs.right = true;
  if (e.code === 'KeyC') state.inputs.clutch = true;
  if (e.code === 'ShiftLeft') state.inputs.wheelie = true;
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') state.inputs.gas = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') state.inputs.brake = false;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') state.inputs.left = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') state.inputs.right = false;
  if (e.code === 'KeyC') state.inputs.clutch = false;
  if (e.code === 'ShiftLeft') state.inputs.wheelie = false;
});

// Başlat Butonu
startBtn.addEventListener('click', () => {
  initAudio();
  document.getElementById('start-screen').style.display = 'none';
  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
});

// --- HUD ELEMENTLERİ ---
const speedValEl = document.getElementById('speed-val');
const rpmValEl = document.getElementById('rpm-val');
const gearValEl = document.getElementById('gear-val');
const rpmBarEl = document.getElementById('rpm-bar');
const shiftLightEl = document.getElementById('shift-light');
const clutchBadgeEl = document.getElementById('clutch-badge');
const wheelieScoreEl = document.getElementById('wheelie-score');
const wheelieAlertEl = document.getElementById('wheelie-alert');

// --- ANA OYUN DÖNGÜSÜ ---
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  const kmh = state.speed * 3.6;
  const maxGearKmh = gearMaxSpeeds[state.gear];

  // Otomatik Vites Geçişi
  if (state.autoGear && !state.inputs.clutch) {
    if (kmh > maxGearKmh * 0.92 && state.gear < 6) state.gear++;
    if (kmh < gearMaxSpeeds[state.gear - 1] * 0.75 && state.gear > 1) state.gear--;
  }

  // Debriyaj ve Gaz Fiziği
  if (state.inputs.clutch) {
    clutchBadgeEl.classList.add('active');
    if (state.inputs.gas) {
      state.rpm += 14000 * dt;
    } else {
      state.rpm -= 9000 * dt;
    }
    state.speed = Math.max(0, state.speed - 2.5 * dt);
  } else {
    clutchBadgeEl.classList.remove('active');
    if (state.inputs.gas) {
      // Yüksek devirden debriyaj bırakılırsa ekstra tork
      const torqueBoost = state.rpm > 9000 && kmh < 50 ? 1.5 : 1.0;
      const accel = (26 - state.gear * 2.4) * torqueBoost;
      if (kmh < maxGearKmh) {
        state.speed += accel * dt;
      }
    } else {
      state.speed = Math.max(0, state.speed - 5.5 * dt);
    }

    if (state.inputs.brake) {
      state.speed = Math.max(0, state.speed - 34 * dt);
    }

    const targetRpm = 1500 + (kmh / maxGearKmh) * 11000;
    state.rpm += (targetRpm - state.rpm) * 8 * dt;
  }

  state.rpm = THREE.MathUtils.clamp(state.rpm, 1500, 12500);
  const isLimiter = state.rpm >= 12350;
  updateEngineSound(state.rpm, isLimiter);

  // Yönlendirme ve Viraj Yatışı (Roll/Lean)
  const targetSteer = (state.inputs.left ? 1 : 0) - (state.inputs.right ? 1 : 0);
  state.steer += (targetSteer - state.steer) * 8 * dt;

  if (state.speed > 0.5) {
    const turnRate = 1.65 * (1 - Math.min(kmh / 240, 0.55));
    bikeRoot.rotation.y += state.steer * turnRate * dt;
  }

  const targetRoll = state.steer * Math.min(kmh / 45, 1) * 0.38; // ~22 derece yatış
  state.rollAngle += (targetRoll - state.rollAngle) * 7 * dt;
  bikeRoll.rotation.z = state.rollAngle;

  // Gidon ve Sürücü Kolları Animasyonu
  handlebarGroup.rotation.y = state.steer * 0.16;
  riderArms.right.hand.rotation.x = state.inputs.gas ? -0.25 : 0;
  riderArms.left.fingers.position.z = state.inputs.clutch ? -0.325 : -0.34;

  // Tek Teker (Wheelie) Mekaniği
  if (state.inputs.wheelie && kmh > 18) {
    state.wheelieAngle += 0.75 * dt;
  } else {
    state.wheelieAngle -= 0.95 * dt;
  }
  state.wheelieAngle = THREE.MathUtils.clamp(state.wheelieAngle, 0, 0.62);
  bikePitch.rotation.x = state.wheelieAngle;

  if (state.wheelieAngle > 0.12) {
    state.wheelieScore += Math.round(kmh * dt * 2);
    wheelieScoreEl.textContent = state.wheelieScore;
  }
  wheelieAlertEl.style.display = state.wheelieAngle > 0.52 ? 'block' : 'none';

  // İleri Hareket ve Pist Sınır Kontrolü
  const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), bikeRoot.rotation.y);
  bikeRoot.position.addScaledVector(forward, state.speed * dt);

  if (!trackBounds.isEmpty()) {
    const pad = 4;
    if (
      bikeRoot.position.x < trackBounds.min.x + pad ||
      bikeRoot.position.x > trackBounds.max.x - pad ||
      bikeRoot.position.z < trackBounds.min.z + pad ||
      bikeRoot.position.z > trackBounds.max.z - pad
    ) {
      bikeRoot.position.x = THREE.MathUtils.clamp(bikeRoot.position.x, trackBounds.min.x + pad, trackBounds.max.x - pad);
      bikeRoot.position.z = THREE.MathUtils.clamp(bikeRoot.position.z, trackBounds.min.z + pad, trackBounds.max.z - pad);
      state.speed *= 0.6;
    }
  }

  // Hıza Göre Dinamik FOV (75 -> 96) ve Hafif Titreşim
  const targetFov = 75 + (kmh / 185) * 21;
  camera.fov += (targetFov - camera.fov) * 6 * dt;
  camera.updateProjectionMatrix();

  const shake = (kmh / 185) * 0.004;
  camera.position.y = 1.28 + (Math.random() - 0.5) * shake;

  // HUD Güncelleme
  speedValEl.textContent = Math.round(kmh);
  rpmValEl.textContent = Math.round(state.rpm);
  gearValEl.textContent = state.gear;
  rpmBarEl.style.width = `${(state.rpm / 12500) * 100}%`;
  shiftLightEl.style.display = state.rpm > 10500 ? 'block' : 'none';

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();
