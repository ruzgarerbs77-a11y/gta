import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const EYE = 1.65, CROUCH_EYE = 1.0, RADIUS = 0.35, LIMIT = 330, MAG = 17;
const GUN_LEN = 0.26;                                   // silahın hedef uzunluğu (m)
const HIP = new THREE.Vector3(0.24, -0.22, -0.42);      // kamera uzayında kalça konumu
const ADS_POS = new THREE.Vector3(0, -0.14, -0.32);     // nişan konumu
const HOLSTER = new THREE.Vector3(0.32, -0.95, -0.25);  // kılıf (ekran dışı)

export class Player {
  constructor(scene, world, ui, sound) {
    this.world = world; this.ui = ui; this.sound = sound;
    this.spawn = new THREE.Vector3(0, 0, 0);
    this.pos = this.spawn.clone();
    this.yaw = 0; this.pitch = 0; this.vy = 0; this.onGround = true;
    this.eye = EYE; this.crouch = false; this.moving = false; this.time = 0;
    this.hp = 100; this.hasGlock = false; this.drawn = false; this.drawT = 0;
    this.ads = 0; this.recoil = 0; this.muzzleT = 0; this.lastShot = -99;
    this.ammo = 0; this.reserve = 0; this.reloadTimer = 0;

    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 300);
    this.camera.rotation.order = 'YXZ';
    scene.add(this.camera);

    this.weaponRoot = new THREE.Group();
    this.weaponRoot.visible = false;
    this.camera.add(this.weaponRoot);

    // Namlu ucu soketi (silah yerel uzayında -Z ucu)
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.012, -GUN_LEN / 2);
    this.weaponRoot.add(this.muzzle);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc977 }));
    this.flash.visible = false;
    this.muzzle.add(this.flash);
    this.light = new THREE.PointLight(0xffb060, 0, 5);
    this.muzzle.add(this.light);

    this.gunWrap = null;
    this.setWeaponModel(this.buildFallbackGun());
    new GLTFLoader().load('./assets/models/glock.glb',
      g => { this.setWeaponModel(g.scene); console.log('glock.glb yüklendi'); },
      undefined,
      e => console.warn('glock.glb yüklenemedi, yedek model kullanılıyor:', e?.message || e));
  }

  buildFallbackGun() {
    const g = new THREE.Group();
    const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.4 });
    const add = (w, h, d, c, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
      m.position.set(x, y, z);
      g.add(m);
    };
    add(0.035, 0.05, 0.2, 0x2b2f35, 0, 0, 0);          // gövde / kayar
    add(0.032, 0.08, 0.05, 0x1d2024, 0, -0.06, 0.05);  // kabza
    add(0.012, 0.012, 0.04, 0x111111, 0, 0, -0.12);    // namlu
    return g;
  }

  // Modeli bounding box ile normalize eder: merkez orijin, uzunluk GUN_LEN, namlu -Z'ye.
  // Yön tahmini: en uzun eksen namlu kabul edilir — gerçek modelde kontrol edilmeli.
  setWeaponModel(obj) {
    if (this.gunWrap) this.weaponRoot.remove(this.gunWrap);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const L = Math.max(size.x, size.y, size.z) || 1;
    obj.position.sub(center);
    const inner = new THREE.Group();
    inner.add(obj);
    inner.scale.setScalar(GUN_LEN / L);
    if (size.x === L) inner.rotation.y = Math.PI / 2;
    else if (size.y === L) inner.rotation.x = -Math.PI / 2;
    const wrap = new THREE.Group();
    wrap.add(inner);
    this.gunWrap = wrap;
    this.weaponRoot.add(wrap);
  }

  giveWeapon() {
    this.hasGlock = true;
    this.ammo = MAG;
    this.reserve = 51;
    this.ui.setAmmo(this.ammo, this.reserve);
  }

  fired() {
    this.ammo--;
    this.recoil = 1;
    this.muzzleT = 1;
    this.lastShot = this.time;
  }

  damage(n) {
    this.hp = Math.max(0, this.hp - n);
    this.ui.setHp(this.hp);
    this.ui.hurt();
    if (this.hp <= 0) {
      this.ui.msg('Yere yığıldın... Yeniden doğdun.', 3000);
      this.hp = 100;
      this.ui.setHp(this.hp);
      this.pos.copy(this.spawn);
      this.drawn = false;
    }
  }

  update(dt) {
    this.time += dt;
    const look = this.ui.takeLook();
    const sens = 0.0028 * (1 - 0.5 * this.ads);
    this.yaw -= look.x * sens;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - look.y * sens));

    // Hareket (kamera yönüne göre)
    const mv = this.ui.moveVector();
    const len = Math.hypot(mv.x, mv.y);
    if (len > 1) { mv.x /= len; mv.y /= len; }
    this.moving = len > 0.05;
    const speed = (this.crouch ? 1.8 : 4.0) * (1 - 0.4 * this.ads);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const dx = (c * mv.x - s * mv.y) * speed * dt;
    const dz = (-s * mv.x - c * mv.y) * speed * dt;
    this.moveAxis(dx, dz);

    // Zıplama / yerçekimi
    if (this.ui.takePulse('jump') && this.onGround) { this.vy = 4.8; this.onGround = false; }
    this.vy -= 14 * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= 0) { this.pos.y = 0; this.vy = 0; this.onGround = true; }

    // Eğilme
    this.crouch = this.ui.input.crouch;
    const targetEye = this.crouch ? CROUCH_EYE : EYE;
    this.eye += (targetEye - this.eye) * Math.min(1, dt * 10);

    // Çek / kılıf
    if (this.ui.takePulse('draw')) {
      if (this.hasGlock) { this.drawn = !this.drawn; this.ui.msg(this.drawn ? 'Silah çekildi' : 'Silah kılıfa girdi', 1200); }
      else this.ui.msg('Holsterda silah yok');
    }

    // Şarjör
    if (this.ui.takePulse('reload') && this.drawn && this.reloadTimer <= 0 && this.ammo < MAG && this.reserve > 0) {
      this.reloadTimer = 1.4;
    }
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const take = Math.min(MAG - this.ammo, this.reserve);
        this.ammo += take; this.reserve -= take;
        this.ui.setAmmo(this.ammo, this.reserve);
        this.ui.msg('Şarjör değiştirildi', 1200);
      }
    }

    // Nişan
    const adsTarget = (this.ui.input.ads && this.drawn) ? 1 : 0;
    this.ads += (adsTarget - this.ads) * Math.min(1, dt * 12);

    this.camera.position.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    this.updateWeapon(dt);
  }

  updateWeapon(dt) {
    this.drawT += ((this.drawn ? 1 : 0) - this.drawT) * Math.min(1, dt * 7);
    this.weaponRoot.visible = this.drawT > 0.03;
    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.muzzleT = Math.max(0, this.muzzleT - dt * 30);

    const base = new THREE.Vector3().copy(HIP).lerp(ADS_POS, this.ads).lerp(HOLSTER, 1 - this.drawT);
    const t = performance.now() / 1000;
    const bob = this.moving ? 1 : 0.3;
    const adsDamp = 1 - this.ads * 0.9;
    base.x += Math.sin(t * 2.1) * 0.004 * bob * adsDamp;
    base.y += Math.abs(Math.sin(t * 4.2)) * 0.004 * bob * adsDamp;
    if (this.reloadTimer > 0) base.y -= Math.sin(this.reloadTimer / 1.4 * Math.PI) * 0.12;
    base.z += this.recoil * 0.035;
    this.weaponRoot.position.copy(base);
    this.weaponRoot.rotation.x = this.recoil * 0.1;

    this.flash.visible = this.muzzleT > 0;
    this.flash.scale.setScalar(0.6 + Math.random() * 0.6);
    this.light.intensity = this.muzzleT * 2.5;
  }

  moveAxis(dx, dz) {
    this.pos.x += dx; this.resolve();
    this.pos.z += dz; this.resolve();
  }

  resolve() {
    for (const b of this.world.colliders) {
      if (this.pos.y > b.max.y) continue;
      const minX = b.min.x - RADIUS, maxX = b.max.x + RADIUS;
      const minZ = b.min.z - RADIUS, maxZ = b.max.z + RADIUS;
      if (this.pos.x > minX && this.pos.x < maxX && this.pos.z > minZ && this.pos.z < maxZ) {
        const pl = this.pos.x - minX, pr = maxX - this.pos.x;
        const pb = this.pos.z - minZ, pf = maxZ - this.pos.z;
        const m = Math.min(pl, pr, pb, pf);
        if (m === pl) this.pos.x = minX;
        else if (m === pr) this.pos.x = maxX;
        else if (m === pb) this.pos.z = minZ;
        else this.pos.z = maxZ;
      }
    }
    this.pos.x = Math.max(-LIMIT, Math.min(LIMIT, this.pos.x));
    this.pos.z = Math.max(-LIMIT, Math.min(LIMIT, this.pos.z));
  }
}
