import * as THREE from 'three';

// NPC arketipleri: kıyafet paleti, hız, can, rol ve replik
const ARCHETYPES = [
  { name: 'Mahalle Esnafı',     shirt: 0x7a5a3a, pants: 0x2d3a4e, skin: 0xd8a47f, speed: 1.4, hp: 90,  role: 'civil',  voice: 'Yapma, yapma!' },
  { name: 'Güvenlik Görevlisi', shirt: 0x1d2b46, pants: 0x161b22, skin: 0xc68b63, speed: 2.2, hp: 120, role: 'guard',  voice: 'Dur! Silahını bırak!' },
  { name: 'Silahlı Tetikçi',    shirt: 0x2a2a2e, pants: 0x1a1a1d, skin: 0xe0b08e, speed: 2.8, hp: 130, role: 'gunman', voice: 'Seni buldum!' },
  { name: 'Tanık',              shirt: 0x8d939c, pants: 0x4b525c, skin: 0xe7bb98, speed: 2.6, hp: 70,  role: 'flee',   voice: 'Polis! Polis!' },
  { name: 'Kurye',              shirt: 0xb83b2e, pants: 0x233040, skin: 0xa8714f, speed: 3.4, hp: 70,  role: 'flee',   voice: 'Ben sadece kuryeyim!' },
];

// Bölgesel hasar
const DAMAGE = { head: 150, torso: 40, arm: 18, leg: 22 };
const MAX_DECALS = 60;

export class Combat {
  constructor(scene, world, player, ui, sound) {
    this.scene = scene; this.world = world; this.player = player; this.ui = ui; this.sound = sound;
    this.npcs = []; this.parts = []; this.particles = []; this.decals = [];
    this.fireCd = 0;
    this.ray = new THREE.Raycaster();

    this.particleGeo = new THREE.SphereGeometry(0.04, 4, 3);
    this.bloodMat = new THREE.MeshBasicMaterial({ color: 0x7a0c0c });
    this.dustMat = new THREE.MeshBasicMaterial({ color: 0xb8b2a6 });
    this.decalGeo = new THREE.CircleGeometry(0.3, 10);
    this.decalMat = new THREE.MeshBasicMaterial({ color: 0x3e0606, transparent: true, opacity: 0.85, depthWrite: false });

    for (let i = 0; i < 9; i++) this.spawnNpc();
  }

  // ---------- NPC kurulum ----------
  blocked(x, z) {
    for (const b of this.world.colliders) {
      if (x > b.min.x - 0.5 && x < b.max.x + 0.5 && z > b.min.z - 0.5 && z < b.max.z + 0.5) return true;
    }
    return false;
  }

  randomSpot() {
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, r = 22 + Math.random() * 60;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.blocked(x, z)) return { x, z };
    }
    return { x: 30, z: 30 };
  }

  spawnNpc() {
    const arch = ARCHETYPES[Math.floor(Math.random() * ARCHETYPES.length)];
    const npc = {
      arch, hp: arch.hp, state: 'walk', timer: 0, cd: 0, crawlT: 0, deadT: 0,
      targetRot: 0, targetY: 0, parts: [], wander: new THREE.Vector2(1, 0),
    };
    npc.group = this.buildHuman(arch, npc);
    this.scene.add(npc.group);
    this.npcs.push(npc);
    this.parts.push(...npc.parts);
    this.respawn(npc);
  }

  respawn(n) {
    const s = this.randomSpot();
    n.group.position.set(s.x, 0, s.z);
    n.group.rotation.y = Math.random() * Math.PI * 2;
    n.hp = n.arch.hp; n.state = 'walk';
    n.targetRot = 0; n.targetY = 0;
    n.cd = 0; n.timer = 0; n.deadT = 0; n.crawlT = 0;
  }

  // Prosedürel insan: her parça bir hit-region taşır (head/torso/arm/leg)
  buildHuman(arch, npc) {
    const g = new THREE.Group();
    const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
    const add = (geo, color, x, y, z, region) => {
      const m = new THREE.Mesh(geo, mat(color));
      m.position.set(x, y, z);
      m.castShadow = true;
      if (region) { m.userData = { npc, region }; npc.parts.push(m); }
      g.add(m);
    };
    const legG = new THREE.BoxGeometry(0.22, 0.8, 0.24);
    const torsoG = new THREE.BoxGeometry(0.5, 0.7, 0.28);
    const armG = new THREE.BoxGeometry(0.16, 0.66, 0.16);
    const headG = new THREE.SphereGeometry(0.16, 12, 10);
    add(legG, arch.pants, -0.13, 0.4, 0, 'leg');
    add(legG, arch.pants, 0.13, 0.4, 0, 'leg');
    add(torsoG, arch.shirt, 0, 1.15, 0, 'torso');
    add(armG, arch.shirt, -0.34, 1.12, 0, 'arm');
    add(armG, arch.shirt, 0.34, 1.12, 0, 'arm');
    add(headG, arch.skin, 0, 1.75, 0, 'head');
    return g;
  }

  // ---------- Ateş ----------
  update(dt) {
    this.fireCd = Math.max(0, this.fireCd - dt);
    if (this.ui.input.fire) this.fire();
    for (const n of this.npcs) this.updateNpc(n, dt);
    this.updateFx(dt);
  }

  fire() {
    const p = this.player;
    if (!p.drawn || !p.hasGlock || p.reloadTimer > 0 || this.fireCd > 0) return;
    if (p.ammo <= 0) {
      this.fireCd = 0.4;
      this.ui.msg('Şarjör boş — ŞARJÖR tuşuna bas', 1500);
      this.sound.dry();
      return;
    }
    this.fireCd = 0.11;
    p.fired();
    this.ui.setAmmo(p.ammo, p.reserve);
    this.sound.playShot();

    p.camera.updateMatrixWorld();
    const spread = (p.ads > 0.5 ? 0.004 : 0.016) * (p.crouch ? 0.7 : 1) * (p.moving ? 1.4 : 1);
    this.ray.setFromCamera(
      new THREE.Vector2((Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2),
      p.camera
    );
    const h = this.ray.intersectObjects(this.parts, false)[0];
    const w = this.ray.intersectObjects(this.world.solids, false)[0];
    if (h && (!w || h.distance < w.distance)) this.onHit(h);
    else if (w) this.spawnFx(w.point, this.dustMat, 6, 0.6, null);
  }

  onHit(hit) {
    const { npc, region } = hit.object.userData;
    npc.hp -= DAMAGE[region];
    const normal = hit.face
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      : new THREE.Vector3(0, 1, 0);
    this.spawnFx(hit.point, this.bloodMat, region === 'head' ? 26 : 12, 2.2, normal);
    this.addDecal(npc.group.position.x + (Math.random() - 0.5) * 0.4, npc.group.position.z + (Math.random() - 0.5) * 0.4);
    this.ui.hit();

    if (npc.state === 'dead') return;
    if (npc.hp <= 0 || region === 'head') {
      this.kill(npc);
    } else if (region === 'leg') {
      npc.state = 'crawl'; npc.crawlT = 0;
      npc.targetRot = -1.3; npc.targetY = 0.15;
      this.ui.msg(`${npc.arch.name} bacağından vuruldu`, 1600);
    } else if (npc.state !== 'crawl') {
      npc.state = 'stagger'; npc.timer = 0.35;
    }
    if (Math.random() < 0.6) {
      this.ui.msg(`${npc.arch.name}: "${npc.arch.voice}"`, 2000);
      this.sound.speak(npc.arch.voice);
    }
  }

  kill(npc) {
    npc.state = 'dead';
    npc.targetRot = -Math.PI / 2; npc.targetY = 0.12;
    npc.deadT = 0;
    this.ui.msg(`${npc.arch.name} yere serildi`, 1600);
  }

  // ---------- NPC davranışı ----------
  updateNpc(n, dt) {
    const g = n.group, p = this.player;

    if (n.state === 'dead') {
      n.deadT += dt;
      if (n.deadT > 20) this.respawn(n);
      this.poseLerp(n, dt);
      return;
    }

    const dx = p.pos.x - g.position.x, dz = p.pos.z - g.position.z;
    const dist = Math.hypot(dx, dz);
    n.cd -= dt;

    if (n.state === 'crawl') {
      // Yaralı sürünme: yavaşça uzaklaşır
      n.crawlT += dt;
      this.walk(n, -dx, -dz, 0.45, dt);
      if (n.crawlT > 25) this.kill(n);
    } else if (n.state === 'stagger') {
      n.timer -= dt;
      g.rotation.z = Math.sin(n.timer * 25) * 0.12;
      if (n.timer <= 0) { n.state = 'walk'; g.rotation.z = 0; }
    } else {
      n.targetRot = 0; n.targetY = 0;
      const role = n.arch.role;
      const alert = p.time - p.lastShot < 3;
      if (role === 'flee' && (alert || dist < 4)) {
        this.walk(n, -dx, -dz, n.arch.speed * 1.5, dt);
      } else if (role === 'guard' || role === 'gunman') {
        g.rotation.y = Math.atan2(dx, dz);
        if (dist > 9) this.walk(n, dx, dz, n.arch.speed * 0.7, dt);
        if (dist < 48 && n.cd <= 0) {
          n.cd = 1.2 + Math.random() * 1.3;
          this.npcShoot(n, dist);
        }
      } else {
        n.timer -= dt;
        if (n.timer <= 0) {
          const a = Math.random() * Math.PI * 2;
          n.wander.set(Math.cos(a), Math.sin(a));
          n.timer = 2 + Math.random() * 3;
        }
        this.walk(n, n.wander.x, n.wander.y, n.arch.speed * 0.5, dt);
      }
    }
    this.poseLerp(n, dt);
  }

  walk(n, dx, dz, speed, dt) {
    const l = Math.hypot(dx, dz) || 1;
    const ux = dx / l, uz = dz / l;
    const g = n.group;
    const nx = g.position.x + ux * speed * dt;
    const nz = g.position.z + uz * speed * dt;
    if (!this.blocked(nx, nz)) {
      g.position.x = nx; g.position.z = nz;
    } else {
      n.wander.set(-ux, -uz);
      n.timer = 1.5;
    }
    g.rotation.y = Math.atan2(ux, uz);
  }

  npcShoot(n, dist) {
    this.sound.playShot(0.35);
    this.ui.msg('Ateş ediliyor!', 800);
    const chance = Math.max(0.12, 0.5 - dist / 110);
    if (Math.random() < chance) this.player.damage(6 + Math.random() * 6);
  }

  poseLerp(n, dt) {
    const k = Math.min(1, dt * 6), g = n.group;
    g.rotation.x += (n.targetRot - g.rotation.x) * k;
    g.position.y += (n.targetY - g.position.y) * k;
  }

  // ---------- Efektler ----------
  spawnFx(point, mat, count, speed, normal) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat);
      m.position.copy(point);
      const v = new THREE.Vector3((Math.random() - 0.5) * speed * 2, Math.random() * speed, (Math.random() - 0.5) * speed * 2);
      if (normal) v.addScaledVector(normal, speed);
      this.scene.add(m);
      this.particles.push({ m, v, life: 0.8 + Math.random() * 0.8 });
    }
  }

  updateFx(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.v.y -= 9.8 * dt;
      q.m.position.addScaledVector(q.v, dt);
      if (q.m.position.y < 0.02) { q.m.position.y = 0.02; q.v.set(0, 0, 0); }
      q.life -= dt;
      if (q.life <= 0) { this.scene.remove(q.m); this.particles.splice(i, 1); }
    }
  }

  addDecal(x, z) {
    const d = new THREE.Mesh(this.decalGeo, this.decalMat);
    d.rotation.x = -Math.PI / 2;
    d.position.set(x, 0.02, z);
    d.scale.setScalar(0.5 + Math.random() * 0.8);
    this.scene.add(d);
    this.decals.push(d);
    if (this.decals.length > MAX_DECALS) this.scene.remove(this.decals.shift());
  }
}
