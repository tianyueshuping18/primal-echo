// ── 3D 渲染层（Three.js）────────────────────────────────────────
// 玩法逻辑仍然是 2D 平面坐标；这里把 (x,y) 映射到 (X,0,Z)，只是换了个镜头。
// 性能约定：几何体全场共享（靠 scale 变形），材质随实例创建、随实例释放，
// 特效/危险圈/敌人全部走池或 Map，render 内不新建几何与材质。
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
const ELEM_HEX = {
  pyro:0xff7a4d, hydro:0x4dbcff, electro:0xc08bff, cryo:0x9fe8ff,
  anemo:0x66e0b0, geo:0xffcf5c, dendro:0x9be05a, none:0xd8e6f8,
};
// 发色与 2D 端 LOOK 表保持一致，避免两套渲染打架
const HAIR_HEX = {
  lin:0xff8a5c, lan:0x7fd0ff, sun:0xc9a6ff, yan:0xffcf5c, ji:0xbfeeff, you:0x8ef0c8,
  zhi:0xb6e87a, ying:0xffb37a, chi:0xff6a4a, mu:0xa8dcff, jing:0xd0a8ff, tai:0xc8f09a,
};
const DARK = new THREE.Color(0x141c2a);
const DARK_CLOTH = new THREE.Color(0x0b1420);
// 特效池容量：同时活着的数量上限，池满就丢新特效（宁掉特效不掉帧）
const FX_CAP = { ring: 14, slash: 12, spark: 28, haz: 12 };

// 释放整棵对象树；keep 里的共享几何/材质留给 dispose() 统一处理
function freeObject(root, keep){
  if(!root) return;
  root.traverse(o=>{
    const g = o.geometry;
    if(g && !(keep && keep.has(g))) g.dispose();
    if(!o.material) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for(const m of list) if(m && !(keep && keep.has(m))) m.dispose();
  });
}

// 颜色字符串 → 十六进制，带缓存，避免每帧 new Color
const _hexCache = new Map();
function hexOf(v, fallback = 0xffffff){
  if(typeof v === 'number') return v;
  if(typeof v !== 'string' || !v) return fallback;
  let h = _hexCache.get(v);
  if(h === undefined){
    try{ h = new THREE.Color(v).getHex(); }catch(e){ h = fallback; }
    _hexCache.set(v, h);
  }
  return h;
}

// 敌人外观分类：决定了用哪套模型
function enemyKind(e){
  if(e.boss) return 'boss';
  if(e.prop) return 'prop';
  const t = e.type || '';
  if(t.indexOf('slime') === 0) return 'slime';
  if(t === 'hound') return 'hound';
  if(t === 'golem') return 'golem';
  return 'humanoid';
}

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
    this.hazardMap = new Map();
    this.effectMeshes = [];
    this.poiMeshes = [];
    this.poiParticles = [];
    this.seen = new Set();
    this.groundY = 0;
    this.tmp = new THREE.Vector3();
    this.tmpB = new THREE.Vector3();
    this._disposed = false;

    // 共享几何 + 共享阴影材质：全场一套
    this.keep = new Set();
    this.buildGeoKit();
    this.matShadow = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false });
    this.matShadow.userData.shared = true;
    this.keep.add(this.matShadow);

    this.buildWorld();
    this.applyTheme();
    this.buildPlayer();
    this.initFxPools();
    this.buildWeather();
    this.resize();
  }

  // 地图 → 3D
  toX(x){ return (x - this.world.pxW/2) / this.ts; }
  toZ(y){ return (y - this.world.pxH/2) / this.ts; }

  // 共享几何库：所有单位尺寸，用 scale 变出实际大小
  buildGeoKit(){
    const keep = this.keep;
    const g = (geo)=>{ geo.userData.shared = true; keep.add(geo); return geo; };
    this.geo = {
      sphere:   g(new THREE.SphereGeometry(1, 14, 10)),
      lowSphere:g(new THREE.SphereGeometry(1, 10, 8)),
      capsule:  g(new THREE.CapsuleGeometry(0.5, 1, 4, 10)),
      box:      g(new THREE.BoxGeometry(1, 1, 1)),
      cone:     g(new THREE.ConeGeometry(0.5, 1, 7)),
      cone4:    g(new THREE.ConeGeometry(0.5, 1, 4)),
      cyl:      g(new THREE.CylinderGeometry(0.5, 0.5, 1, 10)),
      cyl6:     g(new THREE.CylinderGeometry(0.5, 0.5, 1, 6)),
      octa:     g(new THREE.OctahedronGeometry(1, 0)),
      rock:     g(new THREE.DodecahedronGeometry(1, 0)),
      torus:    g(new THREE.TorusGeometry(1, 0.06, 5, 22)),
      bowArc:   g(new THREE.TorusGeometry(0.5, 0.05, 5, 14, Math.PI * 1.15)),
      disc:     g(new THREE.CircleGeometry(1, 18)),
      plane:    g(new THREE.PlaneGeometry(1, 1)),
      hairCap:  g(new THREE.SphereGeometry(1, 12, 8, 0, Math.PI*2, 0, Math.PI*0.62)),
      cape:     g(new THREE.ConeGeometry(0.5, 1, 6, 1, true)),
    };
  }

  // 小工具：造一个部件并挂到父节点
  addPart(parent, geo, mat, x, y, z, sx = 1, sy = sx, sz = sx){
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    parent.add(m);
    return m;
  }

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
    this.scene.add(this.ground);

    this.buildWater();

    // 树林：树干 + 两层树冠；岩石单层
    const trees = [], rocks = [];
    for(let ty=0; ty<h; ty++) for(let tx=0; tx<w; tx++){
      const t = this.world.tileAt(tx, ty);
      if(t === T.TREE) trees.push([tx, ty]);
      else if(t === T.ROCK) rocks.push([tx, ty]);
    }
    this.addInstanced(trees, this.geo.cyl6, 0x4a3524, 0.3, 0.1, 0.2, 0.6);
    this.addInstanced(trees, this.geo.cone, 0x36794a, 0.85, 0.55, 0.92, 1.5);
    this.addInstanced(trees, this.geo.cone, 0x4f9a5f, 1.68, 0.3, 0.58, 0.95);
    this.addInstanced(rocks, this.geo.rock, 0x8b95a3, 0.35, 0.2, 0.42, 0.34);

    this.buildPois();
  }

  // 水面：顶点位移 + 第二层半透明波光
  buildWater(){
    const w = this.world.w, h = this.world.h;
    this.waterGeo = new THREE.PlaneGeometry(w*1.4, h*1.4, 30, 30);
    this.waterGeo.rotateX(-Math.PI/2);
    this.water = new THREE.Mesh(this.waterGeo, new THREE.MeshPhongMaterial({
      color: 0x2c6ea8, transparent: true, opacity: 0.42, shininess: 90, specular: 0x88bbff,
    }));
    this.water.position.y = -0.42;
    this.scene.add(this.water);

    const shim = new THREE.PlaneGeometry(w*1.35, h*1.35, 1, 1);
    shim.rotateX(-Math.PI/2);
    this.waterShimmer = new THREE.Mesh(shim, new THREE.MeshBasicMaterial({
      color: 0x9fd8ff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.waterShimmer.position.y = -0.39;
    this.scene.add(this.waterShimmer);
  }

  // 实例化批量摆放（几何体共用，实例只改矩阵）
  addInstanced(list, geometry, color, yBase, jitter, sxz = 1, sy = 1){
    if(!list.length) return;
    const mat = new THREE.MeshLambertMaterial({ color });
    const mesh = new THREE.InstancedMesh(geometry, mat, list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const axis = new THREE.Vector3(0, 1, 0);
    const s = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    list.forEach(([tx, ty], i)=>{
      const r = ((tx*92837111 ^ ty*689287499) >>> 0) % 1000 / 1000;
      const k = 0.8 + r*jitter;
      p.set(tx - this.world.w/2 + 0.5 + (r-0.5)*0.4, yBase, ty - this.world.h/2 + 0.5 + (r-0.5)*0.4);
      q.setFromAxisAngle(axis, r*Math.PI*2);
      s.set(sxz*k, sy*k, sxz*k);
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
      g.position.set(p.tx - this.world.w/2 + 0.5, 0, p.ty - this.world.h/2 + 0.5);
      if(p.type === 'camp') this.buildCampPoi(g);
      else if(p.type === 'waypoint') this.buildWaypointPoi(g);
      else if(p.type === 'totem') this.buildTotemPoi(g, p);
      else if(p.type === 'plate') this.buildPlatePoi(g, p);
      else if(p.type === 'gate') this.buildGatePoi(g, p);
      else if(p.type === 'chest'){ if(p.opened) continue; this.buildChestPoi(g); }
      else if(p.type === 'npc') this.buildNpcPoi(g, p);
      else if(p.type === 'boss'){ if(p.dead) continue; this.buildBossPoi(g, p); }
      else if(p.type === 'prop') this.buildPropPoi(g, p);
      g.userData.poi = p;
      this.scene.add(g);
      this.poiMeshes.push(g);
    }
  }

  buildCampPoi(g){
    const tentMat = new THREE.MeshLambertMaterial({ color: 0xc8a56a });
    this.addPart(g, this.geo.cone4, tentMat, 0, 0.7, 0, 1.6, 1.1, 1.6);
    const fireMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    this.fireMesh = this.addPart(g, this.geo.sphere, fireMat, 0.9, 0.25, 0.5, 0.16, 0.16, 0.16);
  }

  buildWaypointPoi(g){
    const pillarMat = new THREE.MeshPhongMaterial({ color: 0x9fd8ff, emissive: 0x2a6f9e, shininess: 80, transparent: true, opacity: 0.9 });
    this.addPart(g, this.geo.cyl6, pillarMat, 0, 0.95, 0, 0.4, 1.9, 0.4);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x8fd8ff });
    const ring = this.addPart(g, this.geo.torus, ringMat, 0, 0.06, 0, 0.55, 0.55, 0.55);
    ring.rotation.x = Math.PI/2;
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.06, 7, 10, 1, true), beamMat);
    beam.position.y = 3.4; g.add(beam);
    const lamp = new THREE.PointLight(0x8fd8ff, 0.9, 7);
    lamp.position.y = 1.4; g.add(lamp);
    this.addPoiParticles(g, 28, 0x9fd8ff, 0.5, 2.2);
  }

  buildTotemPoi(g, p){
    const stoneMat = new THREE.MeshLambertMaterial({ color: p.lit ? 0xd9b877 : 0x6f7f95 });
    this.addPart(g, this.geo.box, stoneMat, 0, 0.75, 0, 0.42, 1.5, 0.42);
    const crysMat = new THREE.MeshBasicMaterial({ color: p.lit ? 0xffe6a8 : 0x8fa3bb });
    this.addPart(g, this.geo.octa, crysMat, 0, 1.75, 0, 0.22, 0.22, 0.22);
    if(p.lit){
      const light = new THREE.PointLight(0xffd98a, 1.4, 6);
      light.position.y = 1.7; g.add(light);
      this.addPoiParticles(g, 24, 0xffe6a8, 0.55, 1.8);
    }
  }

  buildPlatePoi(g, p){
    const mat = new THREE.MeshBasicMaterial({ color: p.active ? 0xffe9b8 : 0x6f7f95, transparent: true, opacity: p.active ? 0.85 : 0.5 });
    this.addPart(g, this.geo.cyl, mat, 0, 0.05, 0, 1.0, 0.06, 1.0);
    if(!p.active) return;
    const l = new THREE.PointLight(0xffe9b8, 0.8, 4);
    l.position.y = 0.4; g.add(l);
  }

  buildGatePoi(g, p){
    const mat = new THREE.MeshLambertMaterial({ color: p.open ? 0x5a7f9e : 0x3a4657 });
    [-0.9, 0.9].forEach(dx => this.addPart(g, this.geo.box, mat, dx, 1.1, 0, 0.32, 2.2, 0.32));
    this.addPart(g, this.geo.box, mat, 0, 2.25, 0, 2.1, 0.28, 0.34);
    if(!p.open) return;
    const portalMat = new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide });
    this.addPart(g, this.geo.plane, portalMat, 0, 1.05, 0, 1.5, 1.9, 1);
    const l = new THREE.PointLight(0x8fd8ff, 1.1, 6);
    l.position.y = 1.4; g.add(l);
  }

  buildChestPoi(g){
    const boxMat = new THREE.MeshLambertMaterial({ color: 0xb8873f });
    this.addPart(g, this.geo.box, boxMat, 0, 0.22, 0, 0.52, 0.36, 0.4);
    const lidMat = new THREE.MeshPhongMaterial({ color: 0xffd88f, emissive: 0x6b4a12 });
    this.addPart(g, this.geo.box, lidMat, 0, 0.44, 0, 0.56, 0.12, 0.44);
    const glow = new THREE.PointLight(0xffcf8a, 0.7, 4);
    glow.position.y = 0.5; g.add(glow);
  }

  buildNpcPoi(g, p){
    const col = p.npc === 'mo' ? ELEM_HEX.electro : 0x8fe8c8;
    const bodyMat = new THREE.MeshLambertMaterial({ color: col });
    this.addPart(g, this.geo.capsule, bodyMat, 0, 0.62, 0, 0.44, 0.32, 0.44);
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xf3e2c8 });
    this.addPart(g, this.geo.sphere, skinMat, 0, 1.18, 0, 0.2, 0.2, 0.2);
    g.userData.npc = p.npc;
  }

  buildBossPoi(g, p){
    for(let i=0;i<4;i++){
      const a = i*Math.PI/2 + Math.PI/4;
      const col2 = new THREE.MeshLambertMaterial({ color: 0x4a4458 });
      this.addPart(g, this.geo.cyl6, col2, Math.cos(a)*3.4, 1.2, Math.sin(a)*3.4, 0.28, 2.4, 0.28);
      const lamp2 = new THREE.PointLight(0x9a7bff, 0.8, 6);
      lamp2.position.set(Math.cos(a)*3.4, 2.6, Math.sin(a)*3.4);
      g.add(lamp2);
    }
    const eyeMat = new THREE.MeshPhongMaterial({ color: 0x2a1e4a, emissive: 0x3a2a66, shininess: 40 });
    this.bossMesh = this.addPart(g, this.geo.sphere, eyeMat, 0, 1.5, 0, 1.15, 1.15, 1.15);
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0xc9a6ff });
    this.addPart(g, this.geo.sphere, pupilMat, 0, 1.5, 0.95, 0.45, 0.45, 0.32);
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xa98bff, transparent: true, opacity: 0.7 });
    const halo = this.addPart(g, this.geo.torus, haloMat, 0, 1.5, 0, 1.4, 1.4, 1.4);
    halo.rotation.x = Math.PI/2;
  }

  buildPropPoi(g, p){
    const mat = new THREE.MeshLambertMaterial({ color: p.kind === 'ore' ? 0x5a6b82 : 0xa8763e });
    this.addPart(g, this.geo.box, mat, 0, 0.3, 0, 0.5, 0.6, 0.5);
    if(p.kind !== 'ore') return;
    const crys = new THREE.MeshBasicMaterial({ color: 0x9fd8ff });
    this.addPart(g, this.geo.octa, crys, 0.16, 0.62, 0, 0.12, 0.18, 0.12);
    this.addPart(g, this.geo.octa, crys, -0.14, 0.58, 0.1, 0.1, 0.15, 0.1);
  }

  // 方碑 / 锚点的漂浮光点（Points，数量 ≤40）
  addPoiParticles(g, count, color, radius, height){
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for(let i=0;i<count;i++){
      const a = Math.random()*Math.PI*2, r = radius*(0.4 + Math.random()*0.9);
      pos[i*3] = Math.cos(a)*r;
      pos[i*3+1] = Math.random()*height;
      pos[i*3+2] = Math.sin(a)*r;
      seed[i] = 0.5 + Math.random()*0.9;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color, size: 0.1, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    g.add(pts);
    this.poiParticles.push({ geo, pts, height, seed });
  }

  refreshPois(){
    for(const g of this.poiMeshes || []){
      this.scene.remove(g);
      freeObject(g, this.keep);
    }
    this.poiMeshes = [];
    this.poiParticles = [];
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
    if(this.weather){
      this.scene.remove(this.weather);
      this.weather.geometry.dispose();
      this.weather.material.dispose();
      this.weather = null;
    }
    const info = (this.world.weather && this.world.weather()) || { kind:'mote', color:'#dfe9ff' };
    const kind = info.kind || 'mote';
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
    const mat = new THREE.PointsMaterial({
      color: hexOf(info.color, 0xdfe9ff),
      size: kind === 'rain' ? 0.08 : 0.12,
      transparent: true, opacity: kind === 'rain' ? 0.5 : 0.75, depthWrite: false,
    });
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

  // ── 玩家 ─────────────────────────────────────────
  buildPlayer(){
    this.matBody = new THREE.MeshLambertMaterial({ color: 0x33496b });
    this.matHair = new THREE.MeshLambertMaterial({ color: 0xffd9a8 });
    this.matSkin = new THREE.MeshLambertMaterial({ color: 0xf7e6cd });
    this.matCape = new THREE.MeshLambertMaterial({ color: 0x243b5a, side: THREE.DoubleSide });
    this.matLeg = new THREE.MeshLambertMaterial({ color: 0x1a2436 });
    this.matGlow = new THREE.MeshBasicMaterial({
      color: 0x66e0b0, transparent: true, opacity: 0.22, side: THREE.BackSide,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });

    const g = new THREE.Group();
    // 地面阴影
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });
    const shadow = new THREE.Mesh(this.geo.disc, shadowMat);
    shadow.rotation.x = -Math.PI/2; shadow.position.y = 0.02; shadow.scale.setScalar(0.34);
    g.add(shadow);

    // 两段式腿：大腿 + 小腿，走路时摆
    this.parts = {};
    for(const side of [-1, 1]){
      const hip = new THREE.Group();
      hip.position.set(side*0.12, 0.5, 0);
      this.addPart(hip, this.geo.box, this.matLeg, 0, -0.13, 0, 0.14, 0.26, 0.15);
      const knee = new THREE.Group();
      knee.position.y = -0.26;
      this.addPart(knee, this.geo.box, this.matLeg, 0, -0.12, 0, 0.12, 0.24, 0.13);
      hip.add(knee);
      g.add(hip);
      if(side < 0){ this.parts.legL = hip; this.parts.kneeL = knee; }
      else { this.parts.legR = hip; this.parts.kneeR = knee; }
    }

    // 躯干 / 发光描边
    this.addPart(g, this.geo.capsule, this.matBody, 0, 0.86, 0, 0.44, 0.36, 0.44);
    this.glowShell = this.addPart(g, this.geo.capsule, this.matGlow, 0, 0.86, 0, 0.5, 0.39, 0.5);
    // 头 / 头发色块
    this.addPart(g, this.geo.sphere, this.matSkin, 0, 1.3, 0, 0.23, 0.23, 0.23);
    this.addPart(g, this.geo.hairCap, this.matHair, 0, 1.32, 0, 0.25, 0.25, 0.25);
    this.addPart(g, this.geo.box, this.matHair, 0, 1.16, -0.16, 0.34, 0.32, 0.14);
    this.parts.hairL = this.addPart(g, this.geo.box, this.matHair, -0.2, 1.11, -0.04, 0.1, 0.34, 0.09);
    this.parts.hairR = this.addPart(g, this.geo.box, this.matHair, 0.2, 1.11, -0.04, 0.1, 0.34, 0.09);
    this.parts.hairL.rotation.z = 0.12;
    this.parts.hairR.rotation.z = -0.12;
    // 披风
    this.parts.cape = this.addPart(g, this.geo.cape, this.matCape, 0, 0.82, -0.18, 0.72, 0.86, 0.72);
    this.parts.cape.rotation.x = 0.12;
    // 元素环 / 护盾
    this.elemRing = this.addPart(g, this.geo.torus, new THREE.MeshBasicMaterial({
      color: 0x66e0b0, transparent: true, opacity: 0.55,
    }), 0, 0.05, 0, 0.42, 0.42, 0.42);
    this.elemRing.rotation.x = Math.PI/2;
    this.shieldMesh = this.addPart(g, this.geo.sphere, new THREE.MeshBasicMaterial({
      color: 0xffd166, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false,
    }), 0, 0.8, 0, 0.62, 0.62, 0.62);
    this.shieldMesh.visible = false;

    this.weaponPivots = Object.create(null);
    this.buildWeapons(g);

    this.playerRoot = g;
    this.scene.add(g);
  }

  // 五种武器：各建一次，切换只改 visible
  buildWeapons(parent){
    const steel = ()=> new THREE.MeshPhongMaterial({ color: 0xdfe8f5, shininess: 92 });
    const wood = ()=> new THREE.MeshLambertMaterial({ color: 0x8a6a46 });
    const trim = ()=> new THREE.MeshLambertMaterial({ color: 0x9fb4cd });

    // 单手剑：细长，单手握
    let p = new THREE.Group();
    this.addPart(p, this.geo.box, steel(), 0, 0.5, 0, 0.055, 0.95, 0.11);
    this.addPart(p, this.geo.box, trim(), 0, 0.06, 0, 0.06, 0.08, 0.26);
    this.addPart(p, this.geo.cyl6, wood(), 0, -0.07, 0, 0.07, 0.24, 0.07);
    this.placeWeapon('单手剑', p, parent, 0.3, 0.9, 0.02, 0, -0.35);

    // 双手剑：更宽更长，斜扛
    p = new THREE.Group();
    this.addPart(p, this.geo.box, steel(), 0, 0.7, 0, 0.11, 1.3, 0.22);
    this.addPart(p, this.geo.box, trim(), 0, 0.08, 0, 0.14, 0.1, 0.4);
    this.addPart(p, this.geo.cyl6, wood(), 0, -0.08, 0, 0.08, 0.3, 0.08);
    this.placeWeapon('双手剑', p, parent, 0.24, 0.86, 0.02, 0.18, -0.52);

    // 长柄：两米杆 + 枪尖
    p = new THREE.Group();
    this.addPart(p, this.geo.cyl6, wood(), 0, 0.42, 0, 0.07, 2.0, 0.07);
    this.addPart(p, this.geo.cone, steel(), 0, 1.52, 0, 0.14, 0.3, 0.14);
    this.placeWeapon('长柄', p, parent, 0.3, 0.66, 0.02, 0, 0.28);

    // 弓：弧形 + 弦
    p = new THREE.Group();
    const bow = this.addPart(p, this.geo.bowArc, wood(), 0, 0, 0, 0.62, 0.62, 0.62);
    bow.rotation.z = -Math.PI/2;
    this.addPart(p, this.geo.box, trim(), 0.0, 0, 0, 0.02, 0.52, 0.02);
    this.placeWeapon('弓', p, parent, 0.3, 0.95, 0.02, 0, -0.2);

    // 法器：悬浮晶体 + 光环
    p = new THREE.Group();
    const orbMat = new THREE.MeshBasicMaterial({ color: 0xcfe8ff });
    this.weaponOrb = this.addPart(p, this.geo.octa, orbMat, 0, 0.12, 0, 0.18, 0.24, 0.18);
    const halo = this.addPart(p, this.geo.torus, new THREE.MeshBasicMaterial({
      color: 0xcfe8ff, transparent: true, opacity: 0.5, depthWrite: false,
    }), 0, 0.12, 0, 0.26, 0.26, 0.26);
    halo.rotation.x = Math.PI/2;
    this.placeWeapon('法器', p, parent, 0.4, 1.05, 0.06, 0, 0);

    this.showWeapon('单手剑');
  }

  placeWeapon(name, group, parent, x, y, z, rx, rz){
    group.position.set(x, y, z);
    group.rotation.set(rx, 0, rz);
    group.userData.base = { rx, rz };
    group.visible = false;
    parent.add(group);
    this.weaponPivots[name] = group;
  }

  showWeapon(name){
    const key = this.weaponPivots[name] ? name : '单手剑';
    for(const k in this.weaponPivots) this.weaponPivots[k].visible = (k === key);
    this.weaponMesh = this.weaponPivots[key];
    this._weaponName = key;
  }

  setCharacter(def){
    if(!def) return;
    const key = def.id + '|' + def.weapon + '|' + def.elem;
    if(this._lookKey === key) return;
    this._lookKey = key;
    const elem = ELEM_HEX[def.elem] ?? 0xd8e6f8;
    this.matBody.color.setHex(elem).lerp(DARK, 0.55);
    this.matHair.color.setHex(HAIR_HEX[def.id] ?? 0xe8c887);
    this.matCape.color.setHex(elem).lerp(DARK_CLOTH, 0.6);
    this.matGlow.color.setHex(elem);
    this.elemRing.material.color.setHex(elem);
    if(this.weaponOrb) this.weaponOrb.material.color.setHex(elem);
    this.showWeapon(def.weapon);
  }

  // 走路摆腿 + 披风/头发摆动 + 法器浮动
  animatePlayer(t, player, moving){
    const p = this.parts;
    if(!p) return;
    const swing = moving ? Math.sin(player.anim || 0) : Math.sin(t*2) * 0.25;
    p.legL.rotation.x = swing * 0.55;
    p.legR.rotation.x = -swing * 0.55;
    p.kneeL.rotation.x = Math.max(0, -swing) * 0.7;
    p.kneeR.rotation.x = Math.max(0, swing) * 0.7;
    p.hairL.rotation.x = -0.05 + swing * 0.06;
    p.hairR.rotation.x = -0.05 - swing * 0.06;
    p.cape.rotation.x = 0.12 + (moving ? 0.22 : 0.04) + Math.sin(t*3)*0.04;
    if(this.weaponOrb && this._weaponName === '法器'){
      this.weaponOrb.position.y = 0.12 + Math.sin(t*2.6)*0.06;
    }
  }

  // ── 敌人模型 ─────────────────────────────────────
  buildEnemyMesh(e){
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const kind = enemyKind(e);
    const col = hexOf(e.color, 0xcccccc);
    const size = Math.max(0.75, Math.min(1.9, (e.r || 16) / 18));
    const parts = {};
    let shadowR = 0.42 * size;
    if(kind === 'slime') shadowR = this.buildSlime(body, parts, col, size);
    else if(kind === 'hound') shadowR = this.buildHound(body, parts, col, size);
    else if(kind === 'golem') shadowR = this.buildGolem(body, parts, col, size);
    else if(kind === 'boss') shadowR = this.buildBoss(body, parts, col);
    else if(kind === 'prop') shadowR = this.buildProp(body, col);
    else shadowR = this.buildHumanoid(body, parts, e, col, size);

    const shadow = new THREE.Mesh(this.geo.disc, this.matShadow);
    shadow.rotation.x = -Math.PI/2;
    shadow.position.y = 0.02;
    shadow.scale.setScalar(shadowR);
    shadow.userData.noFlash = true;
    root.add(shadow);

    root.userData = {
      enemy: e, kind, body, parts, shadow,
      mats: this.collectMats(body), flash: false,
      sx: 1, sy: 1, sz: 1,
    };
    return root;
  }

  buildSlime(body, parts, col, size){
    const r = 0.4 + size * 0.3;
    const blobMat = new THREE.MeshPhongMaterial({ color: col, shininess: 70, transparent: true, opacity: 0.92 });
    parts.blob = this.addPart(body, this.geo.sphere, blobMat, 0, r*0.78, 0, r, r*0.82, r);
    const hiMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 });
    this.addPart(body, this.geo.lowSphere, hiMat, -r*0.3, r*1.06, r*0.52, r*0.2, r*0.14, r*0.1);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x16202e });
    this.addPart(body, this.geo.lowSphere, eyeMat, -r*0.32, r*0.86, r*0.8, r*0.1, r*0.12, r*0.08);
    this.addPart(body, this.geo.lowSphere, eyeMat, r*0.32, r*0.86, r*0.8, r*0.1, r*0.12, r*0.08);
    return r * 1.15;
  }

  buildHumanoid(body, parts, e, col, size){
    const s = size;
    const robeMat = new THREE.MeshLambertMaterial({ color: 0x2b3645 });
    const headMat = new THREE.MeshLambertMaterial({ color: col });
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xf6e9d0 });
    const armMat = new THREE.MeshLambertMaterial({ color: 0x333d4c });
    // 腿
    this.addPart(body, this.geo.box, robeMat, -0.11*s, 0.2*s, 0, 0.14*s, 0.4*s, 0.16*s);
    this.addPart(body, this.geo.box, robeMat, 0.11*s, 0.2*s, 0, 0.14*s, 0.4*s, 0.16*s);
    // 身体 + 肩部
    this.addPart(body, this.geo.capsule, robeMat, 0, 0.72*s, 0, 0.48*s, 0.42*s, 0.48*s);
    this.addPart(body, this.geo.box, headMat, 0, 0.98*s, 0, 0.52*s, 0.12*s, 0.4*s);
    // 头（元素色兜帽 + 肤色脸）
    this.addPart(body, this.geo.sphere, headMat, 0, 1.2*s, 0, 0.22*s, 0.23*s, 0.22*s);
    this.addPart(body, this.geo.sphere, skinMat, 0, 1.18*s, 0.06*s, 0.16*s, 0.17*s, 0.16*s);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x241a12 });
    this.addPart(body, this.geo.lowSphere, eyeMat, -0.06*s, 1.2*s, 0.19*s, 0.03*s, 0.03*s, 0.02*s);
    this.addPart(body, this.geo.lowSphere, eyeMat, 0.06*s, 1.2*s, 0.19*s, 0.03*s, 0.03*s, 0.02*s);
    // 手臂（可摆动）
    const arm = new THREE.Group();
    arm.position.set(0.26*s, 0.88*s, 0);
    this.addPart(arm, this.geo.box, armMat, 0, -0.22*s, 0, 0.12*s, 0.44*s, 0.13*s);
    body.add(arm);
    parts.arm = arm;
    // 武器：弓手 / 祭司 / 近战
    if(e.type === 'archer'){
      const bowMat = new THREE.MeshLambertMaterial({ color: 0x8b6b48 });
      const bow = this.addPart(body, this.geo.bowArc, bowMat, 0.42*s, 0.75*s, 0, 0.7*s, 0.7*s, 0.7*s);
      bow.rotation.y = Math.PI/2;
    } else if(e.type === 'shaman'){
      const staffMat = new THREE.MeshLambertMaterial({ color: 0x6a5a8a });
      this.addPart(body, this.geo.cyl6, staffMat, 0.42*s, 0.7*s, 0, 0.07*s, 1.5*s, 0.07*s);
      const orbMat = new THREE.MeshBasicMaterial({ color: col });
      this.addPart(body, this.geo.octa, orbMat, 0.42*s, 1.46*s, 0, 0.14*s, 0.18*s, 0.14*s);
    } else {
      const clubMat = new THREE.MeshLambertMaterial({ color: 0x6b5238 });
      this.addPart(body, this.geo.box, clubMat, 0.4*s, 0.62*s, 0, 0.12*s, 0.9*s, 0.16*s);
    }
    return 0.44 * s;
  }

  buildHound(body, parts, col, size){
    const s = size;
    const furMat = new THREE.MeshLambertMaterial({ color: 0x3a2f5a });
    const glowMat = new THREE.MeshLambertMaterial({ color: col });
    const torso = this.addPart(body, this.geo.capsule, furMat, 0, 0.44*s, -0.05, 0.4*s, 0.52*s, 0.4*s);
    torso.rotation.x = Math.PI/2;          // 长轴放平，成低矮兽形
    for(const dx of [-0.2, 0.2]) for(const dz of [-0.32, 0.3]){
      this.addPart(body, this.geo.box, furMat, dx*s, 0.2*s, dz*s, 0.11*s, 0.4*s, 0.12*s);
    }
    parts.head = new THREE.Group();
    parts.head.position.set(0, 0.5*s, 0.52*s);
    this.addPart(parts.head, this.geo.sphere, glowMat, 0, 0, 0, 0.2*s, 0.19*s, 0.22*s);
    const snout = this.addPart(parts.head, this.geo.cone4, furMat, 0, -0.02*s, 0.2*s, 0.14*s, 0.24*s, 0.14*s);
    snout.rotation.x = Math.PI/2;
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    this.addPart(parts.head, this.geo.lowSphere, eyeMat, -0.09*s, 0.07*s, 0.12*s, 0.035*s, 0.03*s, 0.02*s);
    this.addPart(parts.head, this.geo.lowSphere, eyeMat, 0.09*s, 0.07*s, 0.12*s, 0.035*s, 0.03*s, 0.02*s);
    body.add(parts.head);
    // 尾巴
    parts.tail = new THREE.Group();
    parts.tail.position.set(0, 0.46*s, -0.55*s);
    const tail = this.addPart(parts.tail, this.geo.cone, glowMat, 0, 0.18*s, -0.12*s, 0.1*s, 0.46*s, 0.1*s);
    tail.rotation.x = -0.7;
    body.add(parts.tail);
    return 0.55 * s;
  }

  buildGolem(body, parts, col, size){
    const s = Math.max(1, size);
    const stoneMat = new THREE.MeshLambertMaterial({ color: col });
    const armorMat = new THREE.MeshLambertMaterial({ color: 0x5a5f6a });
    this.addPart(body, this.geo.rock, stoneMat, 0, 1.0*s, 0, 0.66*s, 0.78*s, 0.56*s);
    this.addPart(body, this.geo.box, armorMat, 0, 1.62*s, 0, 0.44*s, 0.36*s, 0.4*s);
    this.addPart(body, this.geo.rock, stoneMat, 0, 1.12*s, 0.42*s, 0.3*s, 0.34*s, 0.2*s);
    // 双臂
    for(const side of [-1, 1]){
      const arm = new THREE.Group();
      arm.position.set(side*0.6*s, 1.35*s, 0);
      this.addPart(arm, this.geo.box, armorMat, 0, -0.36*s, 0, 0.28*s, 0.72*s, 0.3*s);
      body.add(arm);
      if(side < 0) parts.armL = arm; else parts.armR = arm;
    }
    // 腿
    this.addPart(body, this.geo.box, armorMat, -0.24*s, 0.28*s, 0, 0.28*s, 0.56*s, 0.3*s);
    this.addPart(body, this.geo.box, armorMat, 0.24*s, 0.28*s, 0, 0.28*s, 0.56*s, 0.3*s);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffcf5c });
    parts.core = this.addPart(body, this.geo.octa, coreMat, 0, 1.14*s, 0.45*s, 0.12*s, 0.16*s, 0.1*s);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0 });
    this.addPart(body, this.geo.lowSphere, eyeMat, -0.1*s, 1.66*s, 0.2*s, 0.04*s, 0.03*s, 0.02*s);
    this.addPart(body, this.geo.lowSphere, eyeMat, 0.1*s, 1.66*s, 0.2*s, 0.04*s, 0.03*s, 0.02*s);
    return 0.85 * s;
  }

  buildBoss(body, parts, col){
    const eyeMat = new THREE.MeshPhongMaterial({ color: 0x2a1e4a, emissive: 0x3a2a66, shininess: 40 });
    parts.eye = this.addPart(body, this.geo.sphere, eyeMat, 0, 1.5, 0, 1.15, 1.15, 1.15);
    const pupilMat = new THREE.MeshBasicMaterial({ color: col });
    this.addPart(body, this.geo.sphere, pupilMat, 0, 1.5, 0.95, 0.42, 0.42, 0.3);
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xa98bff, transparent: true, opacity: 0.65 });
    parts.halo = this.addPart(body, this.geo.torus, haloMat, 0, 1.5, 0, 1.45, 1.45, 1.45);
    parts.halo.rotation.x = Math.PI/2;
    // 环绕符文环
    const runes = new THREE.Group();
    const runeMat = new THREE.MeshBasicMaterial({ color: 0xc9a6ff, transparent: true, opacity: 0.85 });
    for(let i=0;i<8;i++){
      const a = i/8 * Math.PI*2;
      const r = this.addPart(runes, this.geo.octa, runeMat, Math.cos(a)*1.9, Math.sin(a*2)*0.18, Math.sin(a)*1.9, 0.1, 0.18, 0.1);
      r.rotation.y = -a;
    }
    body.add(runes);
    parts.runes = runes;
    return 1.6;
  }

  buildProp(body, col){
    const mat = new THREE.MeshLambertMaterial({ color: col });
    this.addPart(body, this.geo.box, mat, 0, 0.28, 0, 0.55, 0.56, 0.55);
    const lidMat = new THREE.MeshLambertMaterial({ color: 0x5a3c22 });
    this.addPart(body, this.geo.box, lidMat, 0, 0.54, 0, 0.57, 0.06, 0.57);
    return 0.42;
  }

  // 收集可闪白的材质（阴影与共享材质跳过）
  collectMats(root){
    const mats = [];
    const seen = new Set();
    root.traverse(o=>{
      if(!o.material || o.userData.noFlash) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for(const m of list){
        if(seen.has(m) || m === this.matShadow || this.keep.has(m)) continue;
        seen.add(m);
        mats.push({
          mat: m,
          color: m.color ? m.color.getHex() : 0xffffff,
          emissive: m.emissive ? m.emissive.getHex() : null,
        });
      }
    });
    return mats;
  }

  syncEnemies(combat, dt = 0.016){
    const live = this.seen;
    live.clear();
    const t = performance.now() / 1000;
    const px = this.playerRoot.position.x, pz = this.playerRoot.position.z;
    const crit = combat.critPunch || 0;
    for(const e of combat.enemies){
      if(e.dead) continue;
      const kind = enemyKind(e);
      let root = this.enemyMeshes.get(e.id);
      // 同类 id 复用时换个类型 → 重建模型
      if(root && root.userData.kind !== kind){
        this.scene.remove(root);
        freeObject(root, this.keep);
        this.enemyMeshes.delete(e.id);
        root = null;
      }
      if(!root){
        root = this.buildEnemyMesh(e);
        this.scene.add(root);
        this.enemyMeshes.set(e.id, root);
      }
      live.add(e.id);
      const x = e.x / this.ts - this.world.pxW/this.ts/2;
      const z = e.y / this.ts - this.world.pxH/this.ts/2;
      root.position.set(x, 0, z);
      const ud = root.userData;
      ud.enemy = e;
      if(kind === 'humanoid' || kind === 'hound' || kind === 'golem'){
        root.rotation.y = Math.atan2(px - x, pz - z);
      }
      this.animateEnemy(ud, e, kind, t, dt);
      const hurt = e.hitFlash > 0;
      if(ud.flash !== hurt) this.setEnemyFlash(ud, hurt);
      // 受击轻鼓 + 暴击再放大一点，对齐 2D 手感
      const pulse = 1 + (hurt ? 0.06 : 0) + (hurt && crit > 0.02 ? crit * 0.45 : 0);
      ud.body.scale.set(ud.sx * pulse, ud.sy * pulse, ud.sz * pulse);
    }
    for(const [id, root] of this.enemyMeshes){
      if(live.has(id)) continue;
      this.scene.remove(root);
      freeObject(root, this.keep);
      this.enemyMeshes.delete(id);
    }
  }

  animateEnemy(ud, e, kind, t, dt){
    const wobble = e.wobble || 0;
    let sx = 1, sy = 1, sz = 1;
    if(kind === 'slime'){
      const w = Math.sin(t*3.4 + wobble);
      sx = sz = 1 + w * 0.08;
      sy = 0.86 - w * 0.12;
    } else if(kind === 'hound'){
      sy = 1 + Math.sin(t*6 + wobble) * 0.03;
      if(ud.parts.tail) ud.parts.tail.rotation.y = Math.sin(t*7 + wobble) * 0.55;
      if(ud.parts.head) ud.parts.head.rotation.x = Math.sin(t*2.2 + wobble) * 0.08;
    } else if(kind === 'golem'){
      const a = Math.sin(t*1.6 + wobble) * 0.14;
      if(ud.parts.armL) ud.parts.armL.rotation.x = a;
      if(ud.parts.armR) ud.parts.armR.rotation.x = -a;
    } else if(kind === 'humanoid'){
      if(ud.parts.arm) ud.parts.arm.rotation.x = Math.sin(t*2.4 + wobble) * 0.12;
    } else if(kind === 'boss'){
      if(ud.parts.runes) ud.parts.runes.rotation.y += dt * 0.7;
      if(ud.parts.halo) ud.parts.halo.rotation.z += dt * 0.5;
      if(ud.parts.eye) ud.parts.eye.scale.y = 1.15 + Math.sin(t*1.4) * 0.04;
    }
    ud.sx = sx; ud.sy = sy; ud.sz = sz;
  }

  setEnemyFlash(ud, on){
    ud.flash = on;
    for(const it of ud.mats){
      const m = it.mat;
      if(!m.color) continue;
      m.color.setHex(on ? 0xffffff : it.color);
      if(m.emissive) m.emissive.setHex(on ? 0xffffff : (it.emissive ?? 0x000000));
    }
  }

  // ── 特效池 ───────────────────────────────────────
  initFxPools(){
    this.fxPool = Object.create(null);
    const make = (kind, geo, cap)=>{
      const slots = [];
      for(let i=0;i<cap;i++){
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          transparent: true, opacity: 0, depthWrite: false,
        }));
        mesh.visible = false;
        mesh.rotation.x = Math.PI/2;
        this.scene.add(mesh);
        slots.push({ mesh, busy: false });
      }
      this.fxPool[kind] = { slots, cur: 0 };
    };
    const unit = (1);
    make('ring', new THREE.TorusGeometry(unit, 0.045, 5, 22), FX_CAP.ring);
    make('slash', new THREE.TorusGeometry(unit, 0.05, 5, 12, 1.8), FX_CAP.slash);
    make('spark', new THREE.SphereGeometry(0.07, 6, 5), FX_CAP.spark);
    make('haz', new THREE.TorusGeometry(unit, 0.05, 5, 24), FX_CAP.haz);
  }

  takeFx(kind){
    const pool = this.fxPool[kind];
    if(!pool) return null;
    const n = pool.slots.length;
    for(let i=0;i<n;i++){
      const slot = pool.slots[(pool.cur + i) % n];
      if(slot.busy) continue;
      pool.cur = (pool.cur + i + 1) % n;
      slot.busy = true;
      slot.mesh.visible = true;
      return slot;
    }
    return null;
  }

  releaseFx(slot){
    if(!slot) return;
    slot.busy = false;
    slot.mesh.visible = false;
    slot.mesh.material.opacity = 0;
  }

  pushFx(kind, x, y, z, base, opts){
    const slot = this.takeFx(kind);
    if(!slot) return;
    const mesh = slot.mesh;
    mesh.position.set(x, y, z);
    mesh.rotation.set(opts.flat === false ? 0 : Math.PI/2, 0, opts.rot || 0);
    mesh.scale.setScalar(base);
    mesh.material.color.setHex(opts.color);
    mesh.material.opacity = opts.opacity;
    this.effectMeshes.push({
      slot, mesh, life: opts.life, max: opts.max || opts.life, base, grow: opts.grow, opacity: opts.opacity,
    });
  }

  spawnEffects(combat){
    const list = combat.effects || [];
    for(const fx of list){
      if(fx._3d) continue;
      fx._3d = true;
      const col = hexOf(fx.color, 0xffe9b0);
      const x = fx.x/this.ts - this.world.pxW/this.ts/2;
      const z = fx.y/this.ts - this.world.pxH/this.ts/2;
      if(fx.kind === 'ring' || fx.kind === 'burst'){
        this.pushFx('ring', x, 0.18, z, (fx.r || 60)/40, { color: col, opacity: 0.8, life: fx.life, max: fx.max, grow: 1.6 });
      } else if(fx.kind === 'slash'){
        this.pushFx('slash', x, 0.5, z, (fx.r || 60)/40, { color: col, opacity: 0.95, life: fx.life, max: fx.max, grow: 1.1, rot: -(fx.ang || 0) });
      } else if(fx.kind === 'spark'){
        this.pushFx('spark', x, 0.5 + Math.random()*0.6, z, 1, { color: col, opacity: 0.9, life: 0.28, grow: 0.4, flat: false });
      }
    }
  }

  updateEffects(dt){
    for(let i=this.effectMeshes.length-1;i>=0;i--){
      const fx = this.effectMeshes[i];
      fx.life -= dt;
      const k = Math.max(0, fx.life / fx.max);
      fx.mesh.material.opacity = k * fx.opacity;
      fx.mesh.scale.setScalar(fx.base * (1 + (1-k) * fx.grow));
      if(fx.life > 0) continue;
      this.releaseFx(fx.slot);
      this.effectMeshes.splice(i, 1);
    }
  }

  syncHazards(combat){
    const live = this.seen2 || (this.seen2 = new Set());
    live.clear();
    for(const h of combat.hazards || []){
      if(!h._key) h._key = 'h' + Math.random().toString(36).slice(2, 8);
      live.add(h._key);
      let entry = this.hazardMap.get(h._key);
      if(!entry){
        const slot = this.takeFx('haz');
        if(!slot) continue;
        entry = { slot, mesh: slot.mesh };
        this.hazardMap.set(h._key, entry);
      }
      const mesh = entry.mesh;
      mesh.position.set(h.x/this.ts - this.world.pxW/this.ts/2, 0.12, h.y/this.ts - this.world.pxH/this.ts/2);
      mesh.rotation.set(Math.PI/2, 0, 0);
      mesh.scale.setScalar(Math.max(0.2, h.r / this.ts));
      const k = Math.max(0, h.t / h.max);
      mesh.material.color.setHex(hexOf(ELEM_HEX[h.elem], 0xff8a8a));
      mesh.material.opacity = 0.35 + (1-k) * 0.45;
    }
    for(const [key, entry] of this.hazardMap){
      if(live.has(key)) continue;
      this.releaseFx(entry.slot);
      this.hazardMap.delete(key);
    }
  }

  // ── HUD（DOM 叠层）───────────────────────────────
  syncNpcLabels(){
    if(!this.npcLayer) return;
    const ids = this.seen || (this.seen = new Set());
    ids.clear();
    const v = this.tmpB;
    for(const g of this.poiMeshes){
      const p = g.userData.poi;
      if(!p || p.type !== 'npc') continue;
      ids.add(p.id);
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
      if(ids.has(id)) continue;
      el.remove();
      this.npcLabels.delete(id);
    }
  }

  syncEnemyBars(combat){
    if(!this.ehpLayer) return;
    const seen = this.seen3 || (this.seen3 = new Set());
    seen.clear();
    const v = this.tmpB;
    const px = this.playerRoot.position.x * this.ts + this.world.pxW/2;
    const pz = this.playerRoot.position.z * this.ts + this.world.pxH/2;
    for(const e of combat.enemies){
      if(e.dead) continue;
      const d = Math.hypot(e.x - px, e.y - pz);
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
      box.firstChild.style.width = Math.max(0, Math.min(100, e.hp / e.maxHp * 100)).toFixed(1) + '%';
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
      if(seen.has(id)) continue;
      box.remove();
      this.ehpMap.delete(id);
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

  // ── 镜头 ─────────────────────────────────────────
  updateCamera(dt, player, camYaw, moving, camPitch = 0.42){
    const px = player.x / this.ts - this.world.pxW/this.ts/2;
    const pz = player.y / this.ts - this.world.pxH/this.ts/2;
    this.playerRoot.position.set(px, 0, pz);
    this.playerRoot.rotation.y = Math.PI/2 - player.face;
    let height = 2.2 + camPitch * 5.2;
    const camTileX = Math.floor((this.camera.position.x + this.world.w/2));
    const camTileZ = Math.floor((this.camera.position.z + this.world.h/2));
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
        this.shieldMesh.scale.setScalar(0.62 * s2);
      }
    }
    if(this.elemRing){
      const t = performance.now()/1000;
      this.elemRing.scale.setScalar(0.42 * (1 + Math.sin(t*2.4)*0.06));
      this.elemRing.material.opacity = 0.42 + Math.sin(t*2.4)*0.12;
    }
    // 走动时轻微上下起伏
    this.playerRoot.position.y = moving ? Math.abs(Math.sin(player.anim || 0)) * 0.06 : 0;
  }

  isHealthy(){
    try{ return !!this.renderer && !this.renderer.getContext().isContextLost(); }catch(e){ return false; }
  }

  resize(){
    if(!this.renderer) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ── 环境动画：水波 / 光点 / 天色 ─────────────────
  animateEnvironment(t, dt = 0.016){
    this.animateWater(t);
    this.animatePoiParticles(t, dt);
    if(this.waterShimmer){
      this.waterShimmer.position.y = -0.39 + Math.sin(t*1.1)*0.01;
      this.waterShimmer.material.opacity = 0.05 + (Math.sin(t*0.9)*0.5+0.5)*0.05;
    }
    if(this.scene.background){
      this.scene.background.copy(this.skyTop).lerp(this.skyBot, Math.sin(t*0.05)*0.5+0.5);
      this.scene.fog.color.copy(this.scene.background);
    }
  }

  // 水面顶点缓慢起伏（顶点数固定，只改 Y）
  animateWater(t){
    const pos = this.waterGeo && this.waterGeo.attributes.position;
    if(!pos) return;
    const arr = pos.array;
    for(let i=0;i<arr.length;i+=3){
      const x = arr[i], z = arr[i+2];
      arr[i+1] = Math.sin(x*0.55 + t*0.7) * 0.045 + Math.sin(z*0.8 - t*0.9) * 0.035;
    }
    pos.needsUpdate = true;
  }

  animatePoiParticles(t, dt){
    for(const item of this.poiParticles){
      const arr = item.geo.attributes.position.array;
      for(let i=0;i<item.seed.length;i++){
        const j = i*3;
        arr[j+1] += dt * (0.25 + item.seed[i] * 0.35);
        if(arr[j+1] > item.height) arr[j+1] = 0;
        arr[j] += Math.sin(t * 1.3 + item.seed[i] * 6.28) * dt * 0.04;
        arr[j+2] += Math.cos(t * 1.1 + item.seed[i] * 6.28) * dt * 0.04;
      }
      item.geo.attributes.position.needsUpdate = true;
    }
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
    if(this._disposed) return;
    const step = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.adaptQuality(step);
    this._shield = (combat && combat.playerShield) || 0;
    const energyFrac = (combat && combat.energy && def ? combat.energy[def.id] || 0 : 0) / (def?.burst?.cost || 60);
    if(this.elemRing){
      const full = energyFrac >= 1;
      this.elemRing.material.color.setHex(full ? 0xffe9b8 : (ELEM_HEX[def?.elem] ?? 0x66e0b0));
      this.elemRing.material.opacity = full ? 0.85 : 0.5;
    }
    // 挥砍：只改旋转，不重建模型
    if(combat && combat.attackAt && this.weaponMesh){
      const k = Math.max(0, 1 - (performance.now() - combat.attackAt) / 240);
      const base = this.weaponMesh.userData.base || { rx: 0, rz: 0 };
      this.weaponMesh.rotation.z = base.rz - k * 1.5;
      this.weaponMesh.rotation.x = base.rx + k * 0.6;
    }
    const t = performance.now() / 1000;
    this.setCharacter(def);
    this.updateCamera(step, player, camYaw, moving, camPitch);
    this.animatePlayer(t, player, moving);
    this.animateEnvironment(t, step);
    this.syncEnemies(combat, step);
    this.spawnEffects(combat);
    this.updateEffects(step);
    this.syncDamageNumbers(combat);
    this.syncEnemyBars(combat);
    this.syncNpcLabels();
    this.syncHazards(combat);
    this.updateWeather3D(step);
    this.renderer.render(this.scene, this.camera);
  }

  // 彻底释放：几何/材质/池/渲染器/DOM 叠层
  dispose(){
    if(this._disposed) return;
    this._disposed = true;
    try{
      if(this.scene){
        freeObject(this.scene, this.keep);
        const kept = this.keep;
        for(const g of kept) if(g && g.dispose) g.dispose();
        kept.clear();
      }
      this.renderer.dispose();
      this.renderer.forceContextLoss?.();
      this.scene?.clear?.();
    }catch(e){}
    this.fxPool = null;
    this.hazardMap.clear();
    this.enemyMeshes.clear();
    this.ehpMap.clear();
    this.npcLabels.clear();
    this.effectMeshes.length = 0;
    this.poiMeshes.length = 0;
    this.poiParticles.length = 0;
    if(this.dmgLayer) this.dmgLayer.innerHTML = '';
    if(this.ehpLayer) this.ehpLayer.innerHTML = '';
    if(this.npcLayer) this.npcLayer.innerHTML = '';
  }
}
