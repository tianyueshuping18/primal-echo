// ── 3D 渲染层（Three.js）────────────────────────────────────────
// 玩法逻辑仍然是 2D 平面坐标；这里把 (x,y) 映射到 (X,0,Z)，只是换了个镜头。
import * as THREE from '../vendor/three.module.min.js';

const T = { WATER:0, SAND:1, GRASS:2, STONE:3, TREE:4, ROCK:5 };
const TILE_COLORS = {
  [T.WATER]: 0x14375c, [T.SAND]: 0xcbb98c, [T.GRASS]: 0x3f7a4a,
  [T.STONE]: 0x6a7484, [T.TREE]: 0x2f6b3f, [T.ROCK]: 0x7b8794,
};
const THEME_LIGHT = {
  meadow:  { sky:0x0b1626, fog:0x0d1c30, dir:0xffe7bd, dirI:1.5, hemi:0xcfe3ff, hemiI:1.15 },
  crag:    { sky:0x1a1712, fog:0x221d16, dir:0xffe0b0, dirI:1.35, hemi:0xe6d8c0, hemiI:1.0 },
  tide:    { sky:0x0a1c2c, fog:0x0d2436, dir:0xbfe0ff, dirI:1.25, hemi:0xa8d6ff, hemiI:1.05 },
  ember:   { sky:0x2a0f08, fog:0x3a1509, dir:0xffb070, dirI:1.7, hemi:0xffb08a, hemiI:0.95 },
  frost:   { sky:0x16283a, fog:0x20384c, dir:0xeaf6ff, dirI:1.4, hemi:0xd8f0ff, hemiI:1.25 },
  storm:   { sky:0x141026, fog:0x1c1638, dir:0xc0a8ff, dirI:1.25, hemi:0xb0a8ff, hemiI:1.0 },
  verdant: { sky:0x0a2418, fog:0x0e3020, dir:0xd8ffb0, dirI:1.35, hemi:0xc0ffd8, hemiI:1.1 },
  sky:     { sky:0x122a44, fog:0x1a3a5a, dir:0xeef4ff, dirI:1.45, hemi:0xd8e8ff, hemiI:1.2 },
  void:    { sky:0x07060e, fog:0x0a0816, dir:0x9a8ad8, dirI:0.9,  hemi:0x6a5aa0, hemiI:0.8 },
  aether:  { sky:0x1a2438, fog:0x243450, dir:0xffe6b0, dirI:1.5, hemi:0xffe9c0, hemiI:1.2 },
};

function ELEMENTS_HEX(e){ return ELEM_HEX[e]; }
const ELEM_HEX = {
  pyro:0xff7a4d, hydro:0x4dbcff, electro:0xc08bff, cryo:0x9fe8ff,
  anemo:0x66e0b0, geo:0xffcf5c, dendro:0x9be05a, none:0xd8e6f8,
};

export class ThreeView {
  static available(){
    try{
      if(typeof window === 'undefined') return false;
      if(typeof window.WebGLRenderingContext === 'undefined') return false;
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      return !!gl && typeof gl.getParameter === 'function';
    }catch(e){ return false; }
  }

  constructor(canvas, world, opts = {}){
    this.canvas = canvas;
    this.world = world;
    this.ts = world.ts;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.scene = new THREE.Scene();
    this.skyTop = new THREE.Color(0x0a1424);
    this.skyBot = new THREE.Color(0x16324f);
    this.scene.background = this.skyTop.clone();
    this.scene.fog = new THREE.Fog(0x0d1c30, 18, 52);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth/window.innerHeight, 0.1, 200);
    this.camera.position.set(0, 6, 10);

    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x24331f, 1.15);
    this.scene.add(this.hemi);
    this.dir = new THREE.DirectionalLight(0xffe7bd, 1.5);
    this.dir.position.set(14, 22, 10);
    this.dir.castShadow = false;
    this.scene.add(this.dir);
    const rim = new THREE.DirectionalLight(0x88aaff, 0.5);
    rim.position.set(-12, 8, -10);
    this.scene.add(rim);

    this.enemyMeshes = new Map();
    this.dmgLayer = document.getElementById('dmgLayer');
    this.ehpLayer = document.getElementById('ehpLayer');
    this.npcLayer = document.getElementById('npcLayer');
    this.npcLabels = new Map();
    this.ehpMap = new Map();
    this.effectMeshes = [];
    this.groundY = 0;
    this.tmp = new THREE.Vector3();

    this.buildWorld();
    this.applyTheme();
    this.buildPlayer();
    this.buildWeather();
    this.resize();
  }

  // 地图 → 3D
  toX(x){ return (x - this.world.pxW/2) / this.ts; }
  toZ(y){ return (y - this.world.pxH/2) / this.ts; }

  buildWorld(){
    const w = this.world.w, h = this.world.h;
    const geo = new THREE.PlaneGeometry(w, h, w, h);
    geo.rotateX(-Math.PI/2);
    const pos = geo.attributes.position;
    const colors = [];
    const c = new THREE.Color();
    for(let i=0;i<pos.count;i++){
      const gx = pos.getX(i), gz = pos.getZ(i);
      const tx = Math.min(w-1, Math.max(0, Math.floor(gx + w/2)));
      const tz = Math.min(h-1, Math.max(0, Math.floor(gz + h/2)));
      const t = this.world.tileAt(tx, tz);
      let y = 0;
      if(t === T.WATER) y = -0.55;
      else if(t === T.SAND) y = -0.12;
      else if(t === T.STONE) y = 0.28;
      else if(t === T.ROCK) y = 0.12;
      else if(t === T.TREE) y = 0.05;
      pos.setY(i, y);
      c.setHex(TILE_COLORS[t] ?? 0x3f7a4a);
      const shade = 0.86 + ((tx*73856093 ^ tz*19349663) >>> 0) % 100 / 100 * 0.28;
      c.multiplyScalar(shade);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.position.set(0, 0, 0);
    this.scene.add(this.ground);

    // 水面
    const waterGeo = new THREE.PlaneGeometry(w*1.4, h*1.4, 1, 1);
    waterGeo.rotateX(-Math.PI/2);
    this.water = new THREE.Mesh(waterGeo, new THREE.MeshPhongMaterial({
      color: 0x2c6ea8, transparent: true, opacity: 0.42, shininess: 90, specular: 0x88bbff,
    }));
    this.water.position.y = -0.42;
    this.scene.add(this.water);
    this.waterShimmer = new THREE.Mesh(waterGeo.clone(), new THREE.MeshBasicMaterial({
      color: 0x9fd8ff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.waterShimmer.position.y = -0.4;
    this.scene.add(this.waterShimmer);

    // 树 / 岩石（实例化）
    const trees = [], rocks = [];
    for(let ty=0; ty<h; ty++) for(let tx=0; tx<w; tx++){
      const t = this.world.tileAt(tx, ty);
      if(t === T.TREE) trees.push([tx, ty]);
      else if(t === T.ROCK) rocks.push([tx, ty]);
    }
    this.addInstanced(trees, new THREE.ConeGeometry(0.46, 1.5, 7), 0x36794a, 0.85, 0.55);
    this.addInstanced(trees, new THREE.CylinderGeometry(0.1, 0.13, 0.6, 5), 0x4a3524, 0.2, 0);
    this.addInstanced(rocks, new THREE.DodecahedronGeometry(0.42, 0), 0x8b95a3, 0.35, 0.2);

    this.buildPois();
  }

  addInstanced(list, geometry, color, yBase, jitter){
    if(!list.length) return;
    const mat = new THREE.MeshLambertMaterial({ color });
    const mesh = new THREE.InstancedMesh(geometry, mat, list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1,1,1);
    const p = new THREE.Vector3();
    list.forEach(([tx, ty], i)=>{
      const r = ((tx*92837111 ^ ty*689287499) >>> 0) % 1000 / 1000;
      p.set(tx - this.world.w/2 + 0.5 + (r-0.5)*0.4, yBase, ty - this.world.h/2 + 0.5 + (r-0.5)*0.4);
      q.setFromAxisAngle(new THREE.Vector3(0,1,0), r*Math.PI*2);
      s.setScalar(0.8 + r*jitter);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(mesh);
  }

  buildPois(){
    this.poiMeshes = [];
    for(const p of this.world.pois){
      const g = new THREE.Group();
      const X = p.tx - this.world.w/2 + 0.5, Z = p.ty - this.world.h/2 + 0.5;
      g.position.set(X, 0, Z);
      if(p.type === 'camp'){
        const tent = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.1, 4), new THREE.MeshLambertMaterial({ color: 0xc8a56a }));
        tent.position.y = 0.55; g.add(tent);
        const fire = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
        fire.position.set(0.9, 0.25, 0.5); g.add(fire);
        this.fireMesh = fire;
      } else if(p.type === 'waypoint'){
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 1.9, 6),
          new THREE.MeshPhongMaterial({ color: 0x9fd8ff, emissive: 0x2a6f9e, shininess: 80, transparent: true, opacity: 0.9 }));
        pillar.position.y = 0.95; g.add(pillar);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 18),
          new THREE.MeshBasicMaterial({ color: 0x8fd8ff }));
        ring.rotation.x = Math.PI/2; ring.position.y = 0.06; g.add(ring);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.06, 7, 10, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
        beam.position.y = 3.4; g.add(beam);
        const lamp = new THREE.PointLight(0x8fd8ff, 0.9, 7);
        lamp.position.y = 1.4; g.add(lamp);
      } else if(p.type === 'totem'){
        const stone = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.5, 0.42),
          new THREE.MeshLambertMaterial({ color: p.lit ? 0xd9b877 : 0x6f7f95 }));
        stone.position.y = 0.75; g.add(stone);
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0),
          new THREE.MeshBasicMaterial({ color: p.lit ? 0xffe6a8 : 0x8fa3bb }));
        crystal.position.y = 1.75; g.add(crystal);
        if(p.lit){
          const light = new THREE.PointLight(0xffd98a, 1.4, 6);
          light.position.y = 1.7; g.add(light);
        }
      } else if(p.type === 'plate'){
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 18),
          new THREE.MeshBasicMaterial({ color: p.active ? 0xffe9b8 : 0x6f7f95, transparent: true, opacity: p.active ? 0.85 : 0.5 }));
        disc.position.y = 0.05; g.add(disc);
        if(p.active){ const l = new THREE.PointLight(0xffe9b8, 0.8, 4); l.position.y = 0.4; g.add(l); }
      } else if(p.type === 'gate'){
        const mat = new THREE.MeshLambertMaterial({ color: p.open ? 0x5a7f9e : 0x3a4657 });
        [-0.9, 0.9].forEach(dx => {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.2, 0.32), mat);
          pillar.position.set(dx, 1.1, 0); g.add(pillar);
        });
        const beam = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.28, 0.34), mat);
        beam.position.y = 2.25; g.add(beam);
        if(p.open){
          const portal = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.9),
            new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide }));
          portal.position.y = 1.05; g.add(portal);
          const l = new THREE.PointLight(0x8fd8ff, 1.1, 6); l.position.y = 1.4; g.add(l);
        }
      } else if(p.type === 'chest'){
        if(p.opened){ continue; }
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.36, 0.4),
          new THREE.MeshLambertMaterial({ color: 0xb8873f }));
        box.position.y = 0.22; g.add(box);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.44),
          new THREE.MeshPhongMaterial({ color: 0xffd88f, emissive: 0x6b4a12 }));
        lid.position.y = 0.44; g.add(lid);
        const glow = new THREE.PointLight(0xffcf8a, 0.7, 4);
        glow.position.y = 0.5; g.add(glow);
      } else if(p.type === 'npc'){
        const col = p.npc === 'mo' ? ELEM_HEX.electro : 0x8fe8c8;
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.6, 4, 8),
          new THREE.MeshLambertMaterial({ color: col }));
        body.position.y = 0.62; g.add(body);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8),
          new THREE.MeshLambertMaterial({ color: 0xf3e2c8 }));
        head.position.y = 1.18; g.add(head);
        g.userData.npc = p.npc;
      } else if(p.type === 'boss'){
        if(p.dead) continue;
        for(let i=0;i<4;i++){
          const a = i*Math.PI/2 + Math.PI/4;
          const col2 = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 2.4, 6),
            new THREE.MeshLambertMaterial({ color: 0x4a4458 }));
          col2.position.set(Math.cos(a)*3.4, 1.2, Math.sin(a)*3.4);
          const lamp2 = new THREE.PointLight(0x9a7bff, 0.8, 6);
          lamp2.position.set(Math.cos(a)*3.4, 2.6, Math.sin(a)*3.4);
          g.add(col2); g.add(lamp2);
        }
        const eye = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12),
          new THREE.MeshPhongMaterial({ color: 0x2a1e4a, emissive: 0x3a2a66, shininess: 40 }));
        eye.position.y = 1.5; g.add(eye);
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10),
          new THREE.MeshBasicMaterial({ color: 0xc9a6ff }));
        pupil.position.set(0, 1.5, 0.95); g.add(pupil);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.05, 6, 24),
          new THREE.MeshBasicMaterial({ color: 0xa98bff, transparent: true, opacity: 0.7 }));
        halo.rotation.x = Math.PI/2; halo.position.y = 1.5; g.add(halo);
        this.bossMesh = eye;
      }
      g.userData.poi = p;
      this.scene.add(g);
      this.poiMeshes.push(g);
    }
  }

  refreshPois(){
    for(const g of this.poiMeshes || []) this.scene.remove(g);
    this.poiMeshes = [];
    this.buildPois();
  }

  applyTheme(){
    const th = THEME_LIGHT[this.world.theme] || THEME_LIGHT.meadow;
    this.skyTop.setHex(th.sky);
    this.skyBot.setHex(th.fog);
    this.scene.background.setHex(th.sky);
    this.scene.fog.color.setHex(th.fog);
    if(this.hemi){ this.hemi.color.setHex(th.hemi); this.hemi.intensity = th.hemiI; }
    if(this.dir){ this.dir.color.setHex(th.dir); this.dir.intensity = th.dirI; }
  }

  buildWeather(){
    if(this.weather) { this.scene.remove(this.weather); }
    const kind = (this.world.weather && this.world.weather().kind) || 'mote';
    const count = 260;
    const pos = new Float32Array(count * 3);
    this.weatherVel = new Float32Array(count);
    for(let i=0;i<count;i++){
      pos[i*3] = (Math.random()-0.5) * 60;
      pos[i*3+1] = Math.random() * 18;
      pos[i*3+2] = (Math.random()-0.5) * 60;
      this.weatherVel[i] = 0.5 + Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const col = new THREE.Color((this.world.weather && this.world.weather().color) || '#dfe9ff');
    const mat = new THREE.PointsMaterial({ color: col, size: kind === 'rain' ? 0.08 : 0.12, transparent: true, opacity: kind === 'rain' ? 0.5 : 0.75 });
    this.weather = new THREE.Points(geo, mat);
    this.weatherKind = kind;
    this.scene.add(this.weather);
  }

  updateWeather3D(dt){
    if(!this.weather) return;
    const pos = this.weather.geometry.attributes.position;
    const arr = pos.array;
    const kind = this.weatherKind;
    const down = kind === 'rain' ? 16 : kind === 'snow' ? 1.6 : kind === 'leaf' ? 1.2 : -1.4;
    for(let i=0;i<arr.length;i+=3){
      arr[i+1] += down * dt * this.weatherVel[i/3|0];
      if(kind === 'rain' || kind === 'snow' || kind === 'leaf') arr[i] += 0.6 * dt;
      if(arr[i+1] < 0){ arr[i+1] = 16; arr[i] = (Math.random()-0.5)*60; arr[i+2] = (Math.random()-0.5)*60; }
      if(arr[i+1] > 20){ arr[i+1] = 0.2; arr[i] = (Math.random()-0.5)*60; arr[i+2] = (Math.random()-0.5)*60; }
    }
    pos.needsUpdate = true;
  }

  dispose(){
    try{
      if(this.weather){ this.scene.remove(this.weather); this.weather.geometry.dispose(); this.weather.material.dispose(); }
      this.scene.traverse(o=>{ if(o.geometry) o.geometry.dispose?.(); if(o.material) (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose?.()); });
      this.renderer.dispose();
      if(this.ehpMap) for(const [,b] of this.ehpMap) b.remove();
      for(const n of [] ) {}
    }catch(e){}
    this.enemyMeshes && this.enemyMeshes.clear();
    this.ehpMap && this.ehpMap.clear();
    if(this.dmgLayer) this.dmgLayer.innerHTML = '';
    if(this.ehpLayer) this.ehpLayer.innerHTML = '';
    if(this.npcLayer) this.npcLayer.innerHTML = '';
    this.npcLabels && this.npcLabels.clear();
  }

  buildPlayer(){
    const g = new THREE.Group();
    this.bodyMat = new THREE.MeshLambertMaterial({ color: 0x33496b });
    this.hairMat = new THREE.MeshLambertMaterial({ color: 0xffd9a8 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.62, 4, 10), this.bodyMat);
    body.position.y = 0.66; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), new THREE.MeshLambertMaterial({ color: 0xf7e6cd }));
    head.position.y = 1.22; g.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 12, 0, Math.PI*2, 0, Math.PI*0.62), this.hairMat);
    hair.position.y = 1.26; g.add(hair);
    const cape = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.8, 6, 1, true),
      new THREE.MeshLambertMaterial({ color: 0x243b5a, side: THREE.DoubleSide }));
    cape.position.set(0, 0.72, -0.18); cape.rotation.x = 0.12; g.add(cape);
    this.weaponMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.16),
      new THREE.MeshPhongMaterial({ color: 0xdfe8f5, shininess: 90 }));
    this.weaponMesh.position.set(0.3, 0.8, 0.1);
    this.weaponMesh.rotation.z = -0.3; g.add(this.weaponMesh);
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.18, side: THREE.DoubleSide }));
    this.shieldMesh.position.y = 0.7; this.shieldMesh.visible = false; g.add(this.shieldMesh);
    this.elemRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.035, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x66e0b0, transparent: true, opacity: 0.55 }));
    this.elemRing.rotation.x = Math.PI/2; this.elemRing.position.y = 0.05; g.add(this.elemRing);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.34, 18),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }));
    shadow.rotation.x = -Math.PI/2; shadow.position.y = 0.02; g.add(shadow);
    this.playerRoot = g;
    this.scene.add(g);
  }

  setCharacter(def){
    if(!def) return;
    const c = ELEM_HEX[def.elem] ?? 0xffffff;
    if(this._defId === def.id) return;
    this._defId = def.id;
    this.bodyMat.color.setHex(c).lerp(new THREE.Color(0x141c2a), 0.55);
    const hairCol = def.id === 'lin' ? 0xff8a5c : def.id === 'lan' ? 0x7fd0ff :
      def.id === 'ji' ? 0xbfeeff : def.id === 'chi' ? 0xff6a4a : 0xffd9a8;
    this.hairMat.color.setHex(hairCol);
    if(this.elemRing) this.elemRing.material.color.setHex(c);
    const w = def.weapon;
    this.weaponMesh.geometry.dispose();
    this.weaponMesh.geometry = w === '双手剑' ? new THREE.BoxGeometry(0.1, 1.35, 0.26)
      : w === '长柄' ? new THREE.CylinderGeometry(0.03, 0.03, 2.0, 6)
      : w === '弓' ? new THREE.TorusGeometry(0.34, 0.03, 5, 14, Math.PI*1.2)
      : w === '法器' ? new THREE.OctahedronGeometry(0.2, 0)
      : new THREE.BoxGeometry(0.07, 1.05, 0.14);
  }

  syncEnemies(combat){
    const live = new Set();
    for(const e of combat.enemies){
      if(e.dead) continue;
      live.add(e.id);
      let mesh = this.enemyMeshes.get(e.id);
      if(!mesh){
        const col = ELEM_HEX[e.elem] ?? 0xcccccc;
        if(e.boss){
          mesh = new THREE.Mesh(new THREE.SphereGeometry(1.15, 18, 14),
            new THREE.MeshPhongMaterial({ color: col, emissive: 0x2a1a4a, shininess: 50 }));
          mesh.position.y = 1.5;
        } else if(e.type.startsWith('slime')){
          mesh = new THREE.Mesh(new THREE.SphereGeometry(e.r/40 + 0.18, 12, 10),
            new THREE.MeshPhongMaterial({ color: col, shininess: 70, transparent: true, opacity: 0.92 }));
          mesh.scale.y = 0.8; mesh.position.y = 0.3;
        } else {
          const grp = new THREE.Group();
          const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 4, 8),
            new THREE.MeshLambertMaterial({ color: 0x3a4657 }));
          body.position.y = 0.6; grp.add(body);
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8),
            new THREE.MeshLambertMaterial({ color: col }));
          head.position.y = 1.1; grp.add(head);
          mesh = grp;
        }
        mesh.userData.enemy = e;
        const sh = new THREE.Mesh(new THREE.CircleGeometry(e.boss ? 1.2 : 0.32, 16),
          new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
        sh.rotation.x = -Math.PI/2; sh.position.y = 0.02;
        (mesh.isGroup ? mesh : mesh.parent || mesh).add?.(sh);
        if(!mesh.isGroup) mesh.add(sh);
        this.scene.add(mesh);
        this.enemyMeshes.set(e.id, mesh);
      }
      mesh.position.x = e.x / this.ts - this.world.pxW/this.ts/2;
      mesh.position.z = e.y / this.ts - this.world.pxH/this.ts/2;
      const hurt = e.hitFlash > 0;
      mesh.traverse?.(o=>{ if(o.material && o.material.emissive) o.material.emissive.setHex(hurt ? 0xffffff : 0x000000); });
      const s = e.boss ? 1 : 1;
      mesh.scale.setScalar(hurt ? s*1.08 : s);
    }
    for(const [id, mesh] of this.enemyMeshes){
      if(!live.has(id)){ this.scene.remove(mesh); this.enemyMeshes.delete(id); }
    }
  }

  spawnEffects(combat){
    for(const fx of combat.effects){
      if(fx._3d) continue;
      fx._3d = true;
      const col = fx.color ? new THREE.Color(fx.color).getHex() : 0xffe9b0;
      if(fx.kind === 'ring' || fx.kind === 'burst'){
        const geo = new THREE.TorusGeometry((fx.r || 60)/40, 0.06, 5, 20);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8 }));
        m.rotation.x = Math.PI/2;
        m.position.set(fx.x/this.ts - this.world.pxW/this.ts/2, 0.2, fx.y/this.ts - this.world.pxH/this.ts/2);
        this.scene.add(m);
        this.effectMeshes.push({ mesh: m, life: fx.life, max: fx.max, grow: 1.6 });
      } else if(fx.kind === 'spark'){
        if(this.effectMeshes.length > 90) continue;
        const geo = new THREE.SphereGeometry(0.07, 6, 5);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 }));
        m.position.set(fx.x/this.ts - this.world.pxW/this.ts/2, 0.5 + Math.random()*0.6, fx.y/this.ts - this.world.pxH/this.ts/2);
        this.scene.add(m);
        this.effectMeshes.push({ mesh: m, life: 0.28, max: 0.28, grow: 0.4 });
      } else if(fx.kind === 'slash'){
        const geo = new THREE.TorusGeometry((fx.r||60)/40, 0.07, 5, 12, 1.8);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95 }));
        m.rotation.x = Math.PI/2; m.rotation.z = -(fx.ang || 0);
        m.position.set(fx.x/this.ts - this.world.pxW/this.ts/2, 0.5, fx.y/this.ts - this.world.pxH/this.ts/2);
        this.scene.add(m);
        this.effectMeshes.push({ mesh: m, life: fx.life, max: fx.max, grow: 1.1 });
      }
    }
  }

  syncNpcLabels(){
    if(!this.npcLayer) return;
    const v = new THREE.Vector3();
    for(const g of this.poiMeshes || []){
      const p = g.userData.poi;
      if(!p || p.type !== 'npc') continue;
      let el = this.npcLabels.get(p.id);
      if(!el){
        el = document.createElement('div');
        el.className = 'nlabel' + (p.marker ? ' want' : '');
        el.textContent = p.name || 'NPC';
        this.npcLayer.appendChild(el);
        this.npcLabels.set(p.id, el);
      }
      if(p.marker) el.classList.add('want'); else el.classList.remove('want');
      v.set(g.position.x, 1.75, g.position.z).project(this.camera);
      const sx = (v.x*0.5+0.5)*window.innerWidth, sy = (-v.y*0.5+0.5)*window.innerHeight;
      el.style.transform = `translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
      el.style.opacity = v.z > 1 ? '0' : '1';
    }
    for(const [id, el] of this.npcLabels){
      if(!(this.poiMeshes || []).some(g=> g.userData.poi && g.userData.poi.id === id)){ el.remove(); this.npcLabels.delete(id); }
    }
  }

  syncHazards(combat){
    if(!this.hazardMeshes) this.hazardMeshes = new Map();
    const live = new Set();
    for(const h of combat.hazards || []){
      if(!h._key) h._key = 'h' + Math.random().toString(36).slice(2, 8);
      live.add(h._key);
      let m = this.hazardMeshes.get(h._key);
      if(!m){
        const geo = new THREE.TorusGeometry(h.r / this.ts, 0.06, 5, 24);
        m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          color: new THREE.Color(ELEMENTS_HEX(h.elem) ?? 0xff8a8a), transparent: true, opacity: 0.7,
        }));
        m.rotation.x = Math.PI/2;
        this.scene.add(m);
        this.hazardMeshes.set(h._key, m);
      }
      m.position.set(h.x/this.ts - this.world.pxW/this.ts/2, 0.12, h.y/this.ts - this.world.pxH/this.ts/2);
      const k = Math.max(0, h.t / h.max);
      m.scale.setScalar(0.35 + (1-k)*0.65);
      m.material.opacity = 0.35 + (1-k)*0.45;
    }
    for(const [k, m] of this.hazardMeshes){
      if(!live.has(k)){ this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); this.hazardMeshes.delete(k); }
    }
  }

  syncEnemyBars(combat){
    if(!this.ehpLayer) return;
    const seen = new Set();
    const v = new THREE.Vector3();
    for(const e of combat.enemies){
      if(e.dead) continue;
      const d = Math.hypot(e.x - (this.playerRoot.position.x * this.ts + this.world.pxW/2),
                           e.y - (this.playerRoot.position.z * this.ts + this.world.pxH/2));
      if(d > 26 * this.ts) continue;
      seen.add(e.id);
      let box = this.ehpMap.get(e.id);
      if(!box){
        box = document.createElement('div');
        box.className = 'ehp' + (e.boss ? ' boss' : '');
        box.innerHTML = '<i style="width:100%"></i><span class="aura"></span>';
        this.ehpLayer.appendChild(box);
        this.ehpMap.set(e.id, box);
      }
      const fill = box.firstChild;
      fill.style.width = Math.max(0, Math.min(100, e.hp / e.maxHp * 100)).toFixed(1) + '%';
      const aura = box.lastChild;
      if(e.aura){
        aura.style.background = '#' + (ELEM_HEX[e.aura] ?? 0xffffff).toString(16).padStart(6, '0');
        aura.style.display = 'block';
      } else aura.style.display = 'none';
      v.set(e.x / this.ts - this.world.pxW/this.ts/2, e.boss ? 2.9 : 1.55, e.y / this.ts - this.world.pxH/this.ts/2);
      v.project(this.camera);
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
      box.style.transform = `translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
      box.classList.add('on');
      box.style.opacity = v.z > 1 ? '0' : '1';
    }
    for(const [id, box] of this.ehpMap){
      if(!seen.has(id)){ box.remove(); this.ehpMap.delete(id); }
    }
  }

  syncDamageNumbers(combat){
    if(!this.dmgLayer) return;
    for(const n of combat.numbers){
      if(!n._dom){
        const el = document.createElement('div');
        el.className = 'dmg' + (n.crit ? ' crit' : '');
        el.textContent = n.text;
        el.style.color = n.color || '#fff';
        this.dmgLayer.appendChild(el);
        n._dom = el;
      }
      const k = Math.max(0, n.life / n.max);
      const v = this.tmp.set(n.x / this.ts - this.world.pxW/this.ts/2, 1.0, n.y / this.ts - this.world.pxH/this.ts/2);
      v.project(this.camera);
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
      n._dom.style.transform = `translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(${(0.85 + k*0.35).toFixed(2)})`;
      n._dom.style.opacity = String(Math.min(1, k*1.6));
      if(n.life <= 0){ n._dom.remove(); n._dom = null; }
    }
  }

  updateEffects(dt){
    for(let i=this.effectMeshes.length-1;i>=0;i--){
      const e = this.effectMeshes[i];
      e.life -= dt;
      const k = Math.max(0, e.life / e.max);
      e.mesh.material.opacity = k * 0.85;
      e.mesh.scale.setScalar(1 + (1-k) * e.grow);
      if(e.life <= 0){ this.scene.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh.material.dispose(); this.effectMeshes.splice(i,1); }
    }
  }

  updateCamera(dt, player, camYaw, moving, camPitch = 0.42){
    const px = player.x / this.ts - this.world.pxW/this.ts/2;
    const pz = player.y / this.ts - this.world.pxH/this.ts/2;
    this.playerRoot.position.set(px, 0, pz);
    // 面朝方向：2D 角度 → 3D 前向 (cos, 0, sin)
    this.playerRoot.rotation.y = Math.PI/2 - player.face;
    let height = 2.2 + camPitch * 5.2;
    const camTileX = Math.floor((this.camera.position.x + this.world.w/2) );
    const camTileZ = Math.floor((this.camera.position.z + this.world.h/2) );
    const ct = this.world.tileAt(camTileX, camTileZ);
    if(ct === 3 || ct === 5) height += 0.9;      // 石头/岩地：镜头抬高
    const dist = 7.4 + (0.6 - camPitch) * 3.0;
    const cx = px + Math.sin(camYaw) * dist;
    const cz = pz + Math.cos(camYaw) * dist;
    const target = this.tmp.set(cx, height, cz);
    const smooth = 1 - Math.exp(-9 * dt);
    this.camera.position.lerp(target, smooth);
    this.camera.lookAt(px, 1.15, pz);
    if(this.shieldMesh){
      const sh = this._shield || 0;
      this.shieldMesh.visible = sh > 0.01;
      if(sh > 0.01){
        this.shieldMesh.material.opacity = 0.10 + sh * 0.6;
        const s2 = 1 + Math.sin(performance.now()/300) * 0.03;
        this.shieldMesh.scale.setScalar(s2);
      }
    }
    if(this.elemRing){
      const t = performance.now()/1000;
      this.elemRing.scale.setScalar(1 + Math.sin(t*2.4)*0.06);
      this.elemRing.material.opacity = 0.42 + Math.sin(t*2.4)*0.12;
    }
    // 走动时轻微上下起伏
    if(moving) this.playerRoot.position.y = Math.abs(Math.sin(player.anim)) * 0.06;
  }

  isHealthy(){
    try{ return !this.renderer.getContext().isContextLost(); }catch(e){ return false; }
  }

  resize(){
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  animateEnvironment(t){
    if(this.water){
      this.water.position.y = -0.42 + Math.sin(t*0.8)*0.012;
      this.water.material.opacity = 0.4 + Math.sin(t*0.6)*0.03;
    }
    if(this.waterShimmer){
      this.waterShimmer.position.y = -0.39 + Math.sin(t*1.1)*0.01;
      this.waterShimmer.material.opacity = 0.05 + (Math.sin(t*0.9)*0.5+0.5)*0.05;
    }
    this.scene.background.copy(this.skyTop).lerp(this.skyBot, Math.sin(t*0.05)*0.5+0.5);
    this.scene.fog.color.copy(this.scene.background);
  }

  adaptQuality(dt){
    this._fps = (this._fps || 60) * 0.94 + (1 / Math.max(dt, 0.001)) * 0.06;
    this._qT = (this._qT || 0) + dt;
    if(this._qT < 5) return;
    this._qT = 0;
    const cur = this.renderer.getPixelRatio();
    if(this._fps < 32 && cur > 1.01){ this.renderer.setPixelRatio(1); this._qStep = 2; }
    else if(this._fps < 46 && cur > 1.4){ this.renderer.setPixelRatio(Math.max(1, cur - 0.4)); this._qStep = 1; }
  }

  render(dt, { player, combat, camYaw, camPitch, moving, def }){
    this.adaptQuality(dt);
    this._shield = combat.playerShield || 0;
    const energyFrac = (combat.energy?.[def?.id] || 0) / (def?.burst?.cost || 60);
    if(this.elemRing){
      const full = energyFrac >= 1;
      this.elemRing.material.color.setHex(full ? 0xffe9b8 : ELEM_HEX[def?.elem] ?? 0x66e0b0);
      this.elemRing.material.opacity = full ? 0.85 : 0.5;
    }
    if(combat.attackAt && this.weaponMesh){
      const k = Math.max(0, 1 - (performance.now() - combat.attackAt) / 240);
      this.weaponMesh.rotation.z = -0.3 - k * 1.5;
      this.weaponMesh.rotation.x = k * 0.6;
    }
    const t = performance.now()/1000;
    this.animateEnvironment(t);
    this.setCharacter(def);
    this.updateCamera(dt, player, camYaw, moving, camPitch);
    this.syncEnemies(combat);
    this.spawnEffects(combat);
    this.updateEffects(dt);
    this.syncDamageNumbers(combat);
    this.syncEnemyBars(combat);
    this.syncNpcLabels();
    this.syncHazards(combat);
    this.updateWeather3D(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
