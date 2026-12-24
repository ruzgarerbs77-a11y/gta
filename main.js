import * as THREE from 'three';
import { World } from './world.js';
import { Player } from './character.js';
import { Combat } from './combat.js';
import { SoundBank } from './audio.js';
import { UI } from './ui.js';

const QUALITY = {
  low:  { pr: 1,   shadow: false, draw: 120 },
  mid:  { pr: 1.5, shadow: true,  draw: 220 },
  high: { pr: Math.min(devicePixelRatio, 2.5), shadow: true, draw: 380 },
};

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();

const ui = new UI();
const sound = new SoundBank();
const world = new World(scene);
const player = new Player(scene, world, ui, sound);
const combat = new Combat(scene, world, player, ui, sound);

ui.setHp(100);
ui.setAmmo(null);

const qualitySel = document.getElementById('quality');
function applyQuality(q) {
  const s = QUALITY[q];
  renderer.setPixelRatio(s.pr);
  renderer.shadowMap.enabled = s.shadow;
  world.setQuality(s);
  player.camera.far = s.draw;
  player.camera.updateProjectionMatrix();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  player.camera.aspect = innerWidth / innerHeight;
  player.camera.updateProjectionMatrix();
}
qualitySel.addEventListener('change', () => applyQuality(qualitySel.value));
applyQuality(qualitySel.value);
addEventListener('resize', resize);
resize();

// Tam ekran: iOS Safari'de API yoksa sessizce atlanır (viewport-fit=cover ile 100vh kullanılır)
function goFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;
  try { const r = req.call(el); r?.catch?.(() => {}); } catch (_) {}
}

let started = false;
document.getElementById('startBtn').addEventListener('click', () => {
  sound.init();
  sound.loadShot('./assets/audio/glockses.mp3');
  goFullscreen();
  document.getElementById('intro').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');

  // Uyanış geçişi: siyahtan açıl
  const fade = document.getElementById('fade');
  fade.style.transition = 'none';
  fade.style.opacity = '1';
  void fade.offsetWidth;
  fade.style.transition = 'opacity 2.5s ease';
  fade.style.opacity = '0';

  setTimeout(() => {
    started = true;
    ui.msg('Sokaktasın. Kasa meydanda — yaklaş ve ETKİLEŞİM.', 4000);
  }, 2500);
});

function interact() {
  const near = world.interactables.find(it => it.pos.distanceTo(player.pos) < it.r);
  if (!near) { ui.msg('Etkileşilecek bir şey yok'); return; }
  if (near.id === 'safe') {
    if (player.hasGlock) { ui.msg('Kasa boş. Glock zaten sende.'); return; }
    ui.openKeypad('1903', () => {
      player.giveWeapon();
      ui.msg('Kasa açıldı — Glock alındı. Çekmek için ÇEK / KILIF.', 3500);
    });
  }
}

const STEP = 1 / 60;
let acc = 0;
let last = performance.now();

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (ui.takePulse('use') && started && !ui.keypadOpen) interact();

  if (started && !ui.keypadOpen) {
    acc += dt;
    while (acc >= STEP) {
      player.update(STEP);
      combat.update(STEP);
      acc -= STEP;
    }
  } else {
    acc = 0;
  }

  ui.el.cross.classList.toggle('ads', player.ads > 0.5);
  renderer.render(scene, player.camera);
  ui.setFps(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
