import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Oyun dünyası: ışıklar, zemin, prosedürel şehir, kasa ve (varsa) city-scene.glb.
export class World {
  constructor(scene) {
    this.scene = scene;
    this.colliders = [];     // Box3 — oyuncu çarpışması
    this.solids = [];        // Mesh — mermi raycast'i
    this.interactables = []; // { id, pos, r }
    this.procGroup = new THREE.Group();
    scene.add(this.procGroup);

    scene.background = new THREE.Color(0x8fa3b8);
    scene.fog = new THREE.Fog(0x8fa3b8, 80, 260);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3b342b, 1.1));

    this.sun = new THREE.DirectionalLight(0xffe2b8, 1.8);
    this.sun.position.set(90, 130, 60);
    this.sun.target.position.set(0, 0, 0);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.far = 400;
    sc.updateProjectionMatrix();
    scene.add(this.sun, this.sun.target);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(700, 700),
      new THREE.MeshStandardMaterial({ color: 0x4a4d48, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    this.buildCity();
    this.addSafe();
    this.loadCityGLB();
  }

  addBox(x, y, z, w, h, d, mat, parent = this.procGroup) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    this.solids.push(m);
    this.colliders.push(new THREE.Box3(
      new THREE.Vector3(x - w / 2, 0, z - d / 2),
      new THREE.Vector3(x + w / 2, h, z + d / 2)
    ));
    return m;
  }

  buildCity() {
    const palette = [0x8c7f70, 0xa39482, 0x6e6a64, 0xb7ab96, 0x5f6974, 0x7d5e4f];
    const mats = palette.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92 }));

    for (let gx = -4; gx <= 4; gx++) {
      for (let gz = -4; gz <= 4; gz++) {
        if (Math.abs(gx) <= 1 && Math.abs(gz) <= 1) continue; // açık meydan / spawn
        const w = 14 + Math.random() * 8, d = 14 + Math.random() * 8;
        const far = Math.abs(gx) + Math.abs(gz) > 4;
        const h = 10 + Math.random() * (far ? 14 : 30);
        const x = gx * 36 + (Math.random() - 0.5) * 6;
        const z = gz * 36 + (Math.random() - 0.5) * 6;
        this.addBox(x, h / 2, z, w, h, d, mats[(Math.random() * mats.length) | 0]);
      }
    }
    // Sokak siperleri
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 10;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.hypot(x - 4, z + 8) < 3) continue;
      this.addBox(x, 0.6, z, 2.4, 1.2, 0.6, mats[0]);
    }
  }

  addSafe() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2e33, metalness: 0.6, roughness: 0.4 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.8), mat);
    m.position.set(4, 0.5, -8);
    m.castShadow = true;
    m.userData.keep = true;   // GLB yüklense de kalsın
    this.scene.add(m);
    this.solids.push(m);

    const box = new THREE.Box3(new THREE.Vector3(3.5, 0, -8.4), new THREE.Vector3(4.5, 1, -7.6));
    box.isSafe = true;
    this.colliders.push(box);

    this.interactables.push({ id: 'safe', pos: new THREE.Vector3(4, 0, -8), r: 2.2 });
  }

  loadCityGLB() {
    new GLTFLoader().load('./assets/models/city-scene.glb', gltf => {
      const root = gltf.scene;
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const c = box.getCenter(new THREE.Vector3());
      // Model birimi bilinmiyor: yaklaşık 300 m'ye ölçekle, tabanı y=0'a oturt
      const s = 300 / Math.max(size.x, size.z, 0.001);
      root.scale.setScalar(s);
      root.position.set(-c.x * s, -box.min.y * s, -c.z * s);
      root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(root);

      // Prosedürel binalar kaldırılır; GLB'nin kendisi için çarpışma yok (bkz. README)
      this.procGroup.visible = false;
      this.colliders = this.colliders.filter(b => b.isSafe);
      this.solids = this.solids.filter(m => m.userData.keep);
      root.traverse(o => { if (o.isMesh) this.solids.push(o); });
      console.log('city-scene.glb yüklendi');
    }, undefined, err => {
      console.warn('city-scene.glb yüklenemedi, prosedürel şehir kullanılıyor:', err?.message || err);
    });
  }

  setQuality(s) {
    this.sun.castShadow = s.shadow;
    const size = s.draw >= 380 ? 2048 : s.draw >= 220 ? 1024 : 512;
    this.sun.shadow.mapSize.set(size, size);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.scene.fog.far = s.draw;
  }
}
