import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// --- SAHNE VE KAMERA ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.FogExp2(0x87ceeb, 0.0022);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 2000);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
document.getElementById('canvas-container').appendChild(renderer.domElement);

// --- IŞIKLAR ---
const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444455, 1.1);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff5e4, 1.8);
dirLight.position.set(80, 140, 60);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.near = 10;
dirLight.shadow.camera.far = 400;
const d = 120;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
scene.add(dirLight);

// --- FOV AYARI ---
const fovSlider = document.getElementById('fov-slider');
const fovVal = document.getElementById('fov-val');
fovSlider.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    camera.fov = v;
    camera.updateProjectionMatrix();
    fovVal.textContent = v + '°';
});

// --- MOTOR HİYERARŞİSİ ---
// bikeRoot: Dünya konumu ve sağ/sol dönüş (Y ekseni)
// bikeTiltGroup: Yatma (Z) ve Tek teker (X) açısı
const bikeRoot = new THREE.Group();
const bikeTiltGroup = new THREE.Group();
bikeRoot.add(bikeTiltGroup);
scene.add(bikeRoot);

const loader = new GLTFLoader();
const loadingEl = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');

let cityMeshes = [];
let bikeLoaded = false;
let cityLoaded = false;

const raycaster = new THREE.Raycaster();
const downVec = new THREE.Vector3(0, -1, 0);

function checkReady() {
    if (bikeLoaded && cityLoaded) {
        placeBikeOnGround(0, 0);
        loadingEl.style.opacity = '0';
        setTimeout(() => (loadingEl.style.display = 'none'), 400);
    }
}

// --- ŞEHİR YÜKLEME (city1.glb) ---
loader.load(
    './city1.glb',
    (gltf) => {
        const city = gltf.scene;
        city.traverse((child) => {
            if (child.isMesh) {
                child.receiveShadow = true;
                cityMeshes.push(child);
            }
        });
        scene.add(city);
        cityLoaded = true;
        checkReady();
    },
    (xhr) => {
        if (xhr.total) {
            loadingText.textContent = `Şehir yükleniyor... %${Math.round((xhr.loaded / xhr.total) * 100)}`;
        }
    },
    (err) => {
        console.error('city1.glb yüklenemedi:', err);
        loadingText.textContent = 'Hata: city1.glb bulunamadı! Aynı klasörde olduğundan emin ol.';
    }
);

// --- MOTOR YÜKLEME (mt25.glb) ---
loader.load(
    './mt25.glb',
    (gltf) => {
        const model = gltf.scene;

        // Modeli otomatik boyutlandır (~2.1 metre uzunluk) ve tabanını yere sıfırla
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z);
        const targetLength = 2.1;
        const scale = maxDim > 0 ? targetLength / maxDim : 1;
        model.scale.setScalar(scale);

        // Tekrar sınır kutusu hesapla ve pivotu hizala
        const scaledBox = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        scaledBox.getCenter(center);

        model.position.x -= center.x;
        model.position.z -= center.z;
        model.position.y -= scaledBox.min.y;

        // Motor ters gidiyorsa aşağıdaki Math.PI değerini 0 yap
        model.rotation.y = Math.PI;

        model.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });

        bikeTiltGroup.add(model);
        bikeLoaded = true;
        checkReady();
    },
    undefined,
    (err) => {
        console.error('mt25.glb yüklenemedi:', err);
        loadingText.textContent = 'Hata: mt25.glb bulunamadı! Aynı klasörde olduğundan emin ol.';
    }
);

function placeBikeOnGround(x, z) {
    raycaster.set(new THREE.Vector3(x, 120, z), downVec);
    const hits = raycaster.intersectObjects(cityMeshes, true);
    const groundY = hits.length > 0 ? hits[0].point.y : 0;
    bikeRoot.position.set(x, groundY, z);
}

// --- KONTROLLER (KLAVYE + DOKUNMATİK) ---
const keys = { gas: false, brake: false, left: false, right: false, wheelie: false };

window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'w' || e.key === 'ArrowUp') keys.gas = true;
    if (k === 's' || e.key === 'ArrowDown') keys.brake = true;
    if (k === 'a' || e.key === 'ArrowLeft') keys.left = true;
    if (k === 'd' || e.key === 'ArrowRight') keys.right = true;
    if (k === 'shift' || e.code === 'Space') keys.wheelie = true;
    if (k === 'r') {
        speed = 0;
        wheelieAngle = 0;
        leanAngle = 0;
        bikeRoot.rotation.set(0, 0, 0);
        placeBikeOnGround(0, 0);
    }
});

window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'w' || e.key === 'ArrowUp') keys.gas = false;
    if (k === 's' || e.key === 'ArrowDown') keys.brake = false;
    if (k === 'a' || e.key === 'ArrowLeft') keys.left = false;
    if (k === 'd' || e.key === 'ArrowRight') keys.right = false;
    if (k === 'shift' || e.code === 'Space') keys.wheelie = false;
});

function bindTouch(id, keyName) {
    const el = document.getElementById(id);
    const on = (e) => {
        e.preventDefault();
        keys[keyName] = true;
        el.classList.add('active');
    };
    const off = (e) => {
        e.preventDefault();
        keys[keyName] = false;
        el.classList.remove('active');
    };
    el.addEventListener('touchstart', on, { passive: false });
    el.addEventListener('touchend', off, { passive: false });
    el.addEventListener('mousedown', on);
    el.addEventListener('mouseup', off);
    el.addEventListener('mouseleave', off);
}

bindTouch('btn-gas', 'gas');
bindTouch('btn-brake', 'brake');
bindTouch('btn-left', 'left');
bindTouch('btn-right', 'right');
bindTouch('btn-wheelie', 'wheelie');

// --- FİZİK & DÖNGÜ ---
let speed = 0; // m/s
const maxSpeed = 48; // ~172 km/h
const maxReverse = -8;
let wheelieAngle = 0;
let leanAngle = 0;
let verticalVel = 0;

const speedBox = document.getElementById('speed-box');
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    // Hızlanma / Fren
    if (keys.gas) {
        speed += 22 * dt;
    } else if (keys.brake) {
        if (speed > 0.5) speed -= 32 * dt;
        else speed -= 10 * dt;
    } else {
        speed *= Math.pow(0.28, dt);
    }
    speed = Math.max(maxReverse, Math.min(maxSpeed, speed));
    if (Math.abs(speed) < 0.05 && !keys.gas && !keys.brake) speed = 0;

    // Yönlendirme (Dönüş + Yatma)
    const speedFactor = Math.min(Math.abs(speed) / 8, 1);
    const turnDir = speed >= 0 ? 1 : -1;
    let steer = 0;
    if (keys.left) steer = 1;
    if (keys.right) steer = -1;

    bikeRoot.rotation.y += steer * 1.9 * speedFactor * dt * turnDir;

    const targetLean = -steer * 0.42 * speedFactor;
    leanAngle += (targetLean - leanAngle) * Math.min(10 * dt, 1);

    // Tek Teker (Wheelie) Mekaniği
    const canWheelie = keys.wheelie && speed > 2;
    const targetWheelie = canWheelie ? -0.68 : 0;
    const wheelieSpeed = canWheelie ? 4.5 : 6.0;
    wheelieAngle += (targetWheelie - wheelieAngle) * Math.min(wheelieSpeed * dt, 1);

    bikeTiltGroup.rotation.x = wheelieAngle;
    bikeTiltGroup.rotation.z = leanAngle;

    // İlerleme (İleri yön -Z ekseni)
    const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        bikeRoot.rotation.y
    );
    bikeRoot.position.addScaledVector(forward, speed * dt);

    // Zemin Takibi
    if (cityMeshes.length > 0) {
        const origin = new THREE.Vector3(
            bikeRoot.position.x,
            bikeRoot.position.y + 4,
            bikeRoot.position.z
        );
        raycaster.set(origin, downVec);
        const hits = raycaster.intersectObjects(cityMeshes, true);
        if (hits.length > 0) {
            const targetY = hits[0].point.y;
            const diff = targetY - bikeRoot.position.y;
            if (diff > -0.6 && diff < 2.5) {
                bikeRoot.position.y += diff * Math.min(18 * dt, 1);
                verticalVel = 0;
            } else if (diff <= -0.6) {
                verticalVel -= 22 * dt;
                bikeRoot.position.y += verticalVel * dt;
                if (bikeRoot.position.y < targetY) {
                    bikeRoot.position.y = targetY;
                    verticalVel = 0;
                }
            }
        }
    }

    // Kamera Takibi
    const camOffset = new THREE.Vector3(0, 2.35, 5.2).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        bikeRoot.rotation.y
    );
    const targetCamPos = bikeRoot.position.clone().add(camOffset);
    camera.position.lerp(targetCamPos, Math.min(10 * dt, 1));

    const lookTarget = bikeRoot.position.clone().add(new THREE.Vector3(0, 1.15, 0));
    camera.lookAt(lookTarget);

    // Hız göstergesi
    speedBox.innerHTML = `${Math.abs(Math.round(speed * 3.6))}<span>KM/H</span>`;

    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();
