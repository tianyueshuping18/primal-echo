// ── 地图：生成 / 渲染 / 交互点 ────────────────────────────────────
import { MAP, CHEST_TABLE } from './data.js';
import { mulberry32, clamp, randInt, dist } from './util.js';
import { CHAPTERS } from './chapters.js';

export const T = { WATER:0, SAND:1, GRASS:2, STONE:3, TREE:4, ROCK:5 };

export const THEMES = {
  meadow: { name:'风起之野', water:'#15335a', sand:'#d8c79b',
    grass:['#3d7649','#407a4c','#3b7247','#427e4e'], stone:['#5b6879','#647082','#556171'],
    tree:'#2f6b3f', tree2:'#3d8a50', fog:'rgba(10,22,36,.0)', waterHi:0.86 },
  ember: { name:'熔风谷', water:'#3a2018', sand:'#8a6a4a',
    grass:['#5a4030','#63482f','#4e3628','#6a4d34'], stone:['#5b4640','#66504a','#503c36'],
    tree:'#4a3524', tree2:'#5c442c', fog:'rgba(60,20,10,.10)', waterHi:0.8 },
  frost: { name:'霜鸣高原', water:'#20415c', sand:'#cdd8de',
    grass:['#7d96a3','#879fab','#728a97','#93aab5'], stone:['#6d7f8c','#788997','#61727e'],
    tree:'#5d7a72', tree2:'#6f8f86', fog:'rgba(190,225,240,.14)', waterHi:0.78 },
  storm: { name:'雷泽', water:'#182a44', sand:'#7f7d92',
    grass:['#3d4a5c','#455266','#364252','#4c5a70'], stone:['#4a4a63','#55556f','#40405a'],
    tree:'#3b3f5c', tree2:'#4b4f6e', fog:'rgba(90,70,150,.10)', waterHi:0.82 },
  verdant: { name:'藤海', water:'#1d4a3e', sand:'#9aa06a',
    grass:['#2f6b45','#35744c','#2a5f3d','#3d8055'], stone:['#4f6152','#596b5a','#465748'],
    tree:'#2a6238', tree2:'#357444', fog:'rgba(30,80,40,.10)', waterHi:0.8 },
  sky: { name:'浮岩群岛', water:'#2a4a6e', sand:'#b8b2a0',
    grass:['#5f7b63','#6a8670','#54705a','#748f79'], stone:['#7c8794','#87929f','#6f7a86'],
    tree:'#4e6b56', tree2:'#5c7b63', fog:'rgba(200,220,255,.12)', waterHi:0.8 },
  void: { name:'无光回廊', water:'#131322', sand:'#3a3a44',
    grass:['#242430','#2b2b38','#1e1e29','#33333f'], stone:['#33333f','#3c3c4a','#2a2a35'],
    tree:'#282836', tree2:'#333344', fog:'rgba(20,20,40,.16)', waterHi:0.84 },
  aether: { name:'回响之环', water:'#3c5f7a', sand:'#d9cf9f',
    grass:['#6f8f7a','#7a9a84','#647f6d','#87a690'], stone:['#8a97a6','#94a1b0','#7d8a98'],
    tree:'#6a8f7d', tree2:'#7aa38f', fog:'rgba(255,235,180,.10)', waterHi:0.8 },
  tide: { name:'墟海', water:'#123049', sand:'#a9a48c',
    grass:['#3a5a52','#41645a','#365249','#4a6f63'], stone:['#4f5f6b','#596a76','#465563'],
    tree:'#2f5a4c', tree2:'#3d7262', fog:'rgba(10,30,40,.08)', waterHi:0.78 },
  crag: { name:'苍岩台地', water:'#1d2a38', sand:'#bfae8c',
    grass:['#4a5a3c','#525f42','#445338','#5b6a47'], stone:['#6d6f78','#787a84','#61636c'],
    tree:'#3d4a34', tree2:'#4c5a3f', fog:'rgba(30,20,10,.06)', waterHi:0.9 },
};

const COLORS = {
  [T.WATER]:['#15335a','#183a66','#122c50'],
  [T.SAND] :['#d8c79b','#cfbc8e','#e0d1a8'],
  [T.GRASS]:['#3c7448','#417c4d','#376b43','#45814f'],
  [T.STONE]:['#5b6879','#647082','#556171'],
  [T.TREE] :['#2b5a39','#2f623d'],
  [T.ROCK] :['#6c7889','#76828f'],
};

export const CHAPTER_MAP = Object.fromEntries(Object.entries(CHAPTERS).map(([id, c]) => {
  const npcList = Object.entries(c.npcs || {}).slice(0, 3).map(([nid, n], i) => ({
    npc: nid, name: n.name, dx: [2, -3, 0][i] ?? 0, dy: [-1, 1, 3][i] ?? 0,
  }));
  return [id, { theme: c.theme, seed: c.seed, name: c.name, boss: c.boss.name, npcs: npcList }];
}));

export const WEATHER = {
  meadow: { kind:'firefly', color:'#ffe9b8', count:22, speed:14 },
  crag:   { kind:'dust',    color:'#d8c79b', count:18, speed:22 },
  tide:   { kind:'bubble',  color:'#9fd8ff', count:20, speed:-18 },
  ember:  { kind:'ember',   color:'#ff9a5c', count:30, speed:-34 },
  frost:  { kind:'snow',    color:'#eaf6ff', count:40, speed:26 },
  storm:  { kind:'rain',    color:'#a9c8ff', count:46, speed:340 },
  verdant:{ kind:'leaf',    color:'#b6e87a', count:22, speed:20 },
  sky:    { kind:'mote',    color:'#dfe9ff', count:26, speed:10 },
  void:   { kind:'void',    color:'#8a6ad8', count:20, speed:-8 },
  aether: { kind:'spark',   color:'#ffe0a3', count:30, speed:-16 },
};

// 每主题的杂兵构成
const MOB_POOL = {
  meadow: [['slime_pyro','slime_hydro','wanderer'], ['archer','wanderer','slime_dendro'], ['shaman','slime_hydro'], ['wanderer','wanderer','archer']],
  crag:   [['golem','wanderer'], ['golem','archer','slime_dendro'], ['shaman','golem'], ['wanderer','archer','wanderer']],
  tide:   [['slime_hydro','hound'], ['slime_hydro','shaman','hound'], ['archer','slime_hydro'], ['wanderer','hound','slime_hydro']],
  ember:  [['slime_pyro','golem'], ['slime_pyro','shaman'], ['wanderer','slime_pyro','archer'], ['golem','slime_pyro']],
  frost:  [['archer','wanderer'], ['shaman','archer','hound'], ['wanderer','wanderer','archer'], ['slime_hydro','archer']],
  storm:  [['shaman','shaman'], ['hound','archer','shaman'], ['wanderer','shaman'], ['slime_hydro','wanderer','archer']],
  verdant:[['slime_dendro','wanderer'], ['slime_dendro','shaman'], ['archer','slime_dendro','hound'], ['golem','slime_dendro']],
  sky:    [['golem','archer'], ['golem','golem'], ['wanderer','archer','golem'], ['shaman','golem']],
  void:   [['shaman','hound','shaman'], ['hound','hound','archer'], ['golem','shaman'], ['wanderer','shaman','hound']],
  aether: [['golem','shaman','archer'], ['hound','wanderer','slime_hydro'], ['shaman','golem','slime_pyro'], ['archer','hound','golem']],
};

export class World {
  constructor(seed = MAP.seedDefault, theme = 'meadow', chapter = 1){
    this.chapter = chapter;
    this.cfg = CHAPTER_MAP[chapter] || CHAPTER_MAP[1];
    this.theme = THEMES[theme] ? theme : 'meadow';
    this.pal = THEMES[this.theme];
    this.seed = seed;
    this.w = MAP.w; this.h = MAP.h; this.ts = MAP.tile;
    this.rng = mulberry32(seed);
    this.tiles = new Uint8Array(this.w * this.h);
    this.pois = [];
    this.spawns = [];
    this.generate();
  }
  get pxW(){ return this.w * this.ts; }
  get pxH(){ return this.h * this.ts; }
  idx(tx,ty){ return ty*this.w + tx; }
  inside(tx,ty){ return tx>=0 && ty>=0 && tx<this.w && ty<this.h; }
  tileAt(tx,ty){ return this.inside(tx,ty) ? this.tiles[this.idx(tx,ty)] : T.WATER; }

  // 值噪声
  noise(scale){
    const r = mulberry32(this.seed ^ (scale*7919|0));
    const gw = Math.ceil(this.w/scale)+2, gh = Math.ceil(this.h/scale)+2;
    const g = new Float32Array(gw*gh);
    for(let i=0;i<g.length;i++) g[i] = r();
    const sample = (x,y)=>{
      const fx = x/scale, fy = y/scale;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx-x0, ty = fy-y0;
      const s = (t)=>t*t*(3-2*t);
      const a = g[y0*gw+x0], b = g[y0*gw+x0+1], c = g[(y0+1)*gw+x0], d = g[(y0+1)*gw+x0+1];
      return (a*(1-s(tx))+b*s(tx))*(1-s(ty)) + (c*(1-s(tx))+d*s(tx))*s(ty);
    };
    return sample;
  }

  generate(){
    const {w,h} = this;
    const n1 = this.noise(16), n2 = this.noise(7);
    const cx = w/2, cy = h/2;
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const nx = (x-cx)/(w*0.52), ny = (y-cy)/(h*0.52);
      const radial = 1 - clamp(Math.hypot(nx,ny)*0.92, 0, 1.4);
      let e = n1(x,y)*0.62 + n2(x,y)*0.38;
      e = e*0.75 + radial*0.62 - 0.16;
      let t;
      const wLine = this.theme === 'crag' ? 0.22 : this.theme === 'tide' ? 0.34 : 0.26;
      if(e < wLine) t = T.WATER;
      else if(e < wLine + 0.08) t = T.SAND;
      else if(e < 0.60) t = T.GRASS;
      else if(e < 0.72) t = T.GRASS;
      else t = T.STONE;
      this.tiles[this.idx(x,y)] = t;
    }
    // 装饰：树与岩
    const r = mulberry32(this.seed ^ 0x9e37);
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){
      const t = this.tileAt(x,y);
      if(t !== T.GRASS && t !== T.STONE) continue;
      const v = r();
      const nearWater = [this.tileAt(x+1,y),this.tileAt(x-1,y),this.tileAt(x,y+1),this.tileAt(x,y-1)].includes(T.WATER);
      if(nearWater) continue;
      const treeAt = this.theme === 'crag' ? 0.94 : 0.88;
      const rockAt = this.theme === 'crag' ? 0.74 : 0.84;
      if(t === T.GRASS && v > treeAt) this.tiles[this.idx(x,y)] = T.TREE;
      else if(t === T.STONE && v > rockAt) this.tiles[this.idx(x,y)] = T.ROCK;
    }
    // 中央营地清场
    const midX = Math.floor(w/2), midY = Math.floor(h/2)+6;
    for(let y=midY-5;y<=midY+5;y++) for(let x=midX-6;x<=midX+6;x++){
      if(!this.inside(x,y)) continue;
      const dx = (x-midX)/5.4, dy = (y-midY)/4.7;
      if(dx*dx + dy*dy <= 1) this.tiles[this.idx(x,y)] = T.SAND;
    }
    this.placePois(midX, midY);
  }

  freeSpot(tx,ty,rad=1){
    for(let y=ty-rad;y<=ty+rad;y++) for(let x=tx-rad;x<=tx+rad;x++){
      const t = this.tileAt(x,y);
      if(t===T.WATER||t===T.TREE||t===T.ROCK) return false;
    }
    return true;
  }
  findSpot(fromX, fromY, minD, maxD, tries=400){
    for(let i=0;i<tries;i++){
      const a = this.rng()*Math.PI*2, r = minD + this.rng()*(maxD-minD);
      const x = Math.round(fromX + Math.cos(a)*r), y = Math.round(fromY + Math.sin(a)*r);
      if(this.inside(x,y) && this.freeSpot(x,y,1)) return { x, y };
    }
    return { x: fromX, y: fromY };
  }

  placePois(midX, midY){
    const P = this.pois, S = this.spawns;
    // 营地（起点）
    P.push({ type:'camp', tx:midX, ty:midY, name:'风起营地' });
    P.push({ type:'waypoint', tx:midX, ty:midY+2, name:'营地传送锚点', id:'wp0' });
    // 三座方碑
    const totemAngles = [-2.4, -0.7, 1.1];
    let i=0;
    for(const a of totemAngles){
      const x = Math.round(midX + Math.cos(a)*17), y = Math.round(midY + Math.sin(a)*17);
      const s = this.freeSpot(x,y,2) ? {x,y} : this.findSpot(midX,midY,13,20);
      P.push({ type:'totem', tx:s.x, ty:s.y, name:'元素方碑', id:'t'+(i++), lit:false });
    }
    // 宝箱
    const kinds = ['common','common','common','precious','precious','luxurious'];
    kinds.forEach((k,n)=>{
      const s = this.findSpot(midX, midY, 8, 30);
      P.push({ type:'chest', tx:s.x, ty:s.y, kind:k, name:CHEST_TABLE[k].name, id:'c'+n });
    });
    // NPC
    for(const n of (this.cfg.npcs || [])){
      P.push({ type:'npc', npc:n.npc, tx:midX+n.dx, ty:midY+n.dy, name:n.name, id:'npc_'+n.npc });
    }
    // 北境传送点 + Boss
    const bossY = Math.max(4, Math.round(midY - 26));
    P.push({ type:'waypoint', tx:midX, ty:bossY+7, name:'北境锚点', id:'wp1' });
    P.push({ type:'boss', tx:midX, ty:bossY, name:this.cfg.boss, id:'boss' });
    P.push({ type:'npc', npc:'mo', tx:midX+3, ty:bossY+2, name:'墨', id:'npc_mo' });
    // 机关石 + 关闭的秘境门
    for(let n=0;n<3;n++){
      const a = -Math.PI/2 + (n-1)*0.9;
      const x = Math.round(midX + Math.cos(a)*9), y = Math.round(midY + Math.sin(a)*9);
      const sp = this.freeSpot(x,y,1) ? {x,y} : this.findSpot(midX, midY, 6, 13);
      P.push({ type:'plate', id:'pl'+n, tx:sp.x, ty:sp.y, active:false });
    }
    P.push({ type:'gate', id:'gate', tx: midX, ty: midY-6, open:false });

    // 可破坏物（木箱 / 矿脉）
    for(let n=0;n<12;n++){
      const s2 = this.findSpot(midX, midY, 6, 26);
      P.push({ type:'prop', tx:s2.x, ty:s2.y, kind: n % 3 === 0 ? 'ore' : 'crate', id:'prop'+n, hp: n % 3 === 0 ? 120 : 70 });
    }
    // 敌人营地
    const kindsMob = MOB_POOL[this.theme] || MOB_POOL.meadow;
    kindsMob.forEach((group,n)=>{
      const s = this.findSpot(midX, midY, 10, 29);
      S.push({ id:'g'+n, tx:s.x, ty:s.y, group, alive:true, respawnAt:0 });
    });
  }

  weather(){ return WEATHER[this.theme] || WEATHER.meadow; }

  paletteFor(tt){
    const p = this.pal;
    switch(tt){
      case T.WATER: return [p.water];
      case T.SAND: return [p.sand, p.sand];
      case T.GRASS: return p.grass;
      case T.STONE: return p.stone;
      case T.TREE: return p.grass;
      case T.ROCK: return p.stone;
      default: return p.grass;
    }
  }

  blockedTile(tx,ty){
    const t = this.tileAt(tx,ty);
    return t===T.WATER || t===T.TREE || t===T.ROCK;
  }
  blockedPx(x,y){
    const ts = this.ts;
    return this.blockedTile(Math.floor(x/ts), Math.floor(y/ts));
  }
  // 圆与阻挡的滑动解算
  moveCircle(x, y, r, dx, dy){
    const nx = x + dx;
    if(!this.blockedPx(nx + Math.sign(dx)*r, y) && !this.blockedPx(nx, y - r*0.6) && !this.blockedPx(nx, y + r*0.6)) x = nx;
    const ny = y + dy;
    if(!this.blockedPx(x, ny + Math.sign(dy)*r) && !this.blockedPx(x - r*0.6, ny) && !this.blockedPx(x + r*0.6, ny)) y = ny;
    return { x: clamp(x, r, this.pxW - r), y: clamp(y, r, this.pxH - r) };
  }

  // ── 渲染 ─────────────────────────────────────────
  // 相机空间绘制：原点 = 屏幕中心（由 main 施加旋转/平移）
  noisePattern(ctx){
    if(this._pat) return this._pat;
    try{
      if(typeof document === 'undefined') return null;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      const img = g.createImageData(64, 64);
      for(let i=0;i<img.data.length;i+=4){
        const v = Math.random() < 0.5 ? 0 : 255;
        img.data[i] = img.data[i+1] = img.data[i+2] = v;
        img.data[i+3] = Math.random() < 0.35 ? 26 : 0;
      }
      g.putImageData(img, 0, 0);
      this._pat = ctx.createPattern(c, 'repeat');
    }catch(e){ this._pat = null; }
    return this._pat;
  }

  draw(ctx, cam, span, t){
    const ts = this.ts;
    const vw = span, vh = span;
    const x0 = Math.max(0, Math.floor((cam.x - vw/2)/ts)), x1 = Math.min(this.w-1, Math.ceil((cam.x + vw/2)/ts));
    const y0 = Math.max(0, Math.floor((cam.y - vh/2)/ts)), y1 = Math.min(this.h-1, Math.ceil((cam.y + vh/2)/ts));
    for(let ty=y0; ty<=y1; ty++){
      for(let tx=x0; tx<=x1; tx++){
        const tt = this.tiles[this.idx(tx,ty)];
        const pal = this.paletteFor(tt);
        const hsh = ((tx*73856093) ^ (ty*19349663)) >>> 0;
        const sx = tx*ts - cam.x, sy = ty*ts - cam.y;
        if(tt === T.WATER){
          const w = Math.sin(t*1.1 + tx*0.7 + ty*0.9)*0.5+0.5;
          ctx.fillStyle = w > 0.66 ? this.pal.water : pal[0];
          ctx.fillRect(sx, sy, ts+1, ts+1);
          if(w > this.pal.waterHi){ ctx.fillStyle='rgba(190,230,255,.16)'; ctx.fillRect(sx+6, sy+ts*0.45, ts-12, 2); }
          continue;
        }
        ctx.fillStyle = pal[hsh % pal.length];
        ctx.fillRect(sx, sy, ts+1, ts+1);
        // 地表细节（确定性哈希，不闪）
        const r1 = (hsh % 997) / 997, r2 = ((hsh >> 9) % 997) / 997;
        if(tt === T.GRASS){
          ctx.fillStyle = 'rgba(210,255,200,.10)';
          ctx.fillRect(sx + 6 + r1*22, sy + 8 + r2*20, 2, 6);
          if(hsh % 7 === 0){ ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(sx + 20 + r1*10, sy + 16, 2, 5); }
          if(hsh % 23 === 0){
            ctx.fillStyle = hsh % 2 ? 'rgba(255,224,150,.75)' : 'rgba(200,240,255,.7)';
            ctx.beginPath(); ctx.arc(sx + 10 + r1*20, sy + 12 + r2*16, 1.9, 0, 7); ctx.fill();
          }
        } else if(tt === T.SAND){
          if(hsh % 5 === 0){ ctx.fillStyle = 'rgba(0,0,0,.05)'; ctx.fillRect(sx + 8 + r1*18, sy + 10 + r2*18, 3, 2); }
          if(hsh % 19 === 0){ ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(sx + 14 + r1*10, sy + 20 + r2*8, 2, 2); }
        } else if(tt === T.STONE){
          ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(sx + r1*30, sy + r2*30); ctx.lineTo(sx + r1*30 + 9, sy + r2*30 + 5); ctx.stroke();
        }
        // 岸边浪花
        if(tt === T.SAND || tt === T.GRASS){
          const nearW = (dx2,dy2)=> this.tileAt(tx+dx2, ty+dy2) === T.WATER;
          ctx.strokeStyle = 'rgba(210,240,255,.35)'; ctx.lineWidth = 2;
          if(nearW(0,-1)){ ctx.beginPath(); ctx.moveTo(sx, sy+1); ctx.lineTo(sx+ts, sy+1); ctx.stroke(); }
          if(nearW(0,1)){ ctx.beginPath(); ctx.moveTo(sx, sy+ts-1); ctx.lineTo(sx+ts, sy+ts-1); ctx.stroke(); }
          if(nearW(-1,0)){ ctx.beginPath(); ctx.moveTo(sx+1, sy); ctx.lineTo(sx+1, sy+ts); ctx.stroke(); }
          if(nearW(1,0)){ ctx.beginPath(); ctx.moveTo(sx+ts-1, sy); ctx.lineTo(sx+ts-1, sy+ts); ctx.stroke(); }
        }
        if(tt === T.TREE){
          ctx.fillStyle='rgba(0,0,0,.22)';
          ctx.beginPath(); ctx.ellipse(sx+ts/2, sy+ts*0.86, ts*0.34, ts*0.14, 0, 0, 7); ctx.fill();
          ctx.fillStyle='#3a2a1d'; ctx.fillRect(sx+ts*0.44, sy+ts*0.52, ts*0.12, ts*0.3);
          const r2 = ts*0.50;
          ctx.fillStyle=this.pal.tree; ctx.beginPath(); ctx.arc(sx+ts/2, sy+ts*0.42, r2, 0, 7); ctx.fill();
          ctx.fillStyle=this.pal.tree2; ctx.beginPath(); ctx.arc(sx+ts*0.42, sy+ts*0.34, r2*0.62, 0, 7); ctx.fill();
          ctx.fillStyle='rgba(160,240,180,.22)'; ctx.beginPath(); ctx.arc(sx+ts*0.58, sy+ts*0.30, r2*0.36, 0, 7); ctx.fill();
          ctx.fillStyle='rgba(20,60,35,.28)'; ctx.beginPath(); ctx.arc(sx+ts*0.34, sy+ts*0.56, r2*0.42, 0, 7); ctx.fill();
        }
        if(tt === T.ROCK){
          ctx.fillStyle='#3d4653'; ctx.beginPath(); ctx.ellipse(sx+ts/2, sy+ts*0.62, ts*0.36, ts*0.30, 0, 0, 7); ctx.fill();
          ctx.fillStyle='#77839a'; ctx.beginPath(); ctx.ellipse(sx+ts/2, sy+ts*0.54, ts*0.32, ts*0.26, 0, 0, 7); ctx.fill();
        }
      }
    }
    // 灌木 / 花丛
    for(let ty=y0; ty<=y1; ty++){
      for(let tx=x0; tx<=x1; tx++){
        const tt = this.tiles[this.idx(tx,ty)];
        const h3 = ((tx*2654435761) ^ (ty*2246822519)) >>> 0;
        if(tt === T.GRASS && h3 % 37 === 0){
          const sx3 = tx*ts + (h3 % 20) - cam.x, sy3 = ty*ts + ((h3 >> 5) % 20) - cam.y;
          ctx.fillStyle = 'rgba(38,92,54,.85)';
          ctx.beginPath(); ctx.arc(sx3, sy3, 7, 0, 7); ctx.fill();
          ctx.fillStyle = 'rgba(74,140,86,.9)';
          ctx.beginPath(); ctx.arc(sx3-2, sy3-2, 5, 0, 7); ctx.fill();
        } else if(tt === T.GRASS && h3 % 53 === 0){
          const sx3 = tx*ts + (h3 % 28) - cam.x, sy3 = ty*ts + ((h3 >> 7) % 28) - cam.y;
          for(let k=0;k<3;k++){
            ctx.fillStyle = ['rgba(255,236,150,.85)','rgba(255,180,190,.8)','rgba(200,230,255,.85)'][k];
            ctx.beginPath(); ctx.arc(sx3 + (k-1)*4, sy3 + (k%2)*3, 1.8, 0, 7); ctx.fill();
          }
        }
      }
    }

    // 营地柔化：在瓦片之上盖一层软边沙地，压掉方格感
    const campPoi = this.pois.find(p=>p.type==='camp');
    if(campPoi){
      const ccx = campPoi.tx*ts + ts/2 - cam.x, ccy = campPoi.ty*ts + ts/2 - cam.y;
      const rad = ts * 7.2;
      const grd = ctx.createRadialGradient(ccx, ccy, rad*0.45, ccx, ccy, rad);
      grd.addColorStop(0, 'rgba(216,199,155,0.0)');
      grd.addColorStop(0.55, 'rgba(216,199,155,0.55)');
      grd.addColorStop(1, 'rgba(216,199,155,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(ccx, ccy, rad, 0, 7); ctx.fill();
    }

    // 细噪声叠加，压掉纯色块感
    const pat = this.noisePattern(ctx);
    if(pat){
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = pat;
      ctx.fillRect(-vw/2 - 10, -vh/2 - 10, vw + 20, vh + 20);
      ctx.restore();
    }

    // 足迹小径：营地 → 方碑 / 首领
    const camp = this.pois.find(p=>p.type==='camp');
    if(camp){
      const cx0 = camp.tx*ts + ts/2 - cam.x, cy0 = camp.ty*ts + ts/2 - cam.y;
      for(const p of this.pois){
        if(p.type !== 'totem' && p.type !== 'boss') continue;
        const px0 = p.tx*ts + ts/2 - cam.x, py0 = p.ty*ts + ts/2 - cam.y;
        ctx.strokeStyle = this.theme === 'void' ? 'rgba(160,150,220,.18)' : 'rgba(255,240,200,.16)';
        ctx.lineWidth = 6; ctx.setLineDash([10, 12]);
        ctx.beginPath(); ctx.moveTo(cx0, cy0); ctx.lineTo(px0, py0); ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 交互点
    for(const p of this.pois){
      const sx = p.tx*ts + ts/2 - cam.x, sy = p.ty*ts + ts/2 - cam.y;
      if(sx < -vw/2-80 || sy < -vh/2-80 || sx > vw/2+80 || sy > vh/2+80) continue;
      this.drawPoi(ctx, p, sx, sy, t);
    }
  }

  drawPoi(ctx, p, sx, sy, t){
    const s = Math.min(this.ts, 40);
    const glow = (c, r, a=0.35)=>{
      const g = ctx.createRadialGradient(sx,sy,2,sx,sy,r);
      g.addColorStop(0, c); g.addColorStop(1,'rgba(0,0,0,0)');
      ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx,sy,r,0,7); ctx.fill(); ctx.globalAlpha=1;
    };
    if(p.type === 'camp'){
      ctx.fillStyle='#8a6a3f'; ctx.beginPath(); ctx.moveTo(sx-16,sy+8); ctx.lineTo(sx,sy-20); ctx.lineTo(sx+16,sy+8); ctx.closePath(); ctx.fill();
      ctx.fillStyle='#c8a56a'; ctx.beginPath(); ctx.moveTo(sx-10,sy+8); ctx.lineTo(sx,sy-14); ctx.lineTo(sx+10,sy+8); ctx.closePath(); ctx.fill();
      ctx.fillStyle='rgba(255,190,90,.8)'; ctx.beginPath(); ctx.arc(sx+18, sy+8, 3+Math.sin(t*4)*1.2, 0, 7); ctx.fill();
    } else if(p.type === 'waypoint'){
      glow('rgba(120,200,255,.7)', 40, .5);
      ctx.fillStyle='#bfe7ff'; ctx.beginPath();
      ctx.moveTo(sx, sy-18-Math.sin(t*2)*2); ctx.lineTo(sx+9, sy); ctx.lineTo(sx, sy+18); ctx.lineTo(sx-9, sy); ctx.closePath(); ctx.fill();
      ctx.strokeStyle='rgba(180,230,255,.9)'; ctx.lineWidth=1.4; ctx.stroke();
    } else if(p.type === 'totem'){
      const lit = p.lit;
      glow(lit?'rgba(255,215,130,.85)':'rgba(120,160,220,.45)', 46, lit?.7:.4);
      ctx.fillStyle = lit ? '#ffe0a3' : '#7c8ea8';
      ctx.fillRect(sx-6, sy-26, 12, 34);
      ctx.fillStyle = lit ? '#fff3cd' : '#9aa9bd';
      ctx.beginPath(); ctx.moveTo(sx, sy-38); ctx.lineTo(sx+8, sy-26); ctx.lineTo(sx-8, sy-26); ctx.closePath(); ctx.fill();
      if(lit){ ctx.strokeStyle='rgba(255,230,170,.8)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(sx, sy-10, 20+Math.sin(t*3)*2, 0, 7); ctx.stroke(); }
    } else if(p.type === 'plate'){
      const on = p.active;
      ctx.strokeStyle = on ? '#ffe9b8' : 'rgba(160,190,230,.5)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(sx, sy, 15, 0, 7); ctx.stroke();
      ctx.fillStyle = on ? 'rgba(255,233,184,.28)' : 'rgba(120,150,200,.12)';
      ctx.beginPath(); ctx.arc(sx, sy, 15, 0, 7); ctx.fill();
      if(on){
        ctx.fillStyle = '#ffe9b8';
        ctx.beginPath(); ctx.arc(sx, sy, 4, 0, 7); ctx.fill();
      }
    } else if(p.type === 'gate'){
      const open = p.open;
      ctx.fillStyle = open ? 'rgba(120,200,255,.22)' : '#3a4657';
      ctx.fillRect(sx-22, sy-40, 44, 52);
      ctx.strokeStyle = open ? '#8fd8ff' : '#7c8ea8';
      ctx.lineWidth = 3;
      ctx.strokeRect(sx-22, sy-40, 44, 52);
      if(open){
        ctx.fillStyle = 'rgba(160,220,255,.55)';
        ctx.beginPath(); ctx.ellipse(sx, sy-14, 14, 22, 0, 0, 7); ctx.fill();
      }
    } else if(p.type === 'prop'){
      if(p.broken) return;
      const isOre = p.kind === 'ore';
      ctx.fillStyle = isOre ? '#4a5568' : '#7a5326';
      ctx.fillRect(sx-9, sy-12, 18, 22);
      ctx.fillStyle = isOre ? '#9fd8ff' : '#c89a52';
      if(isOre){ ctx.fillRect(sx-5, sy-8, 4, 8); ctx.fillRect(sx+2, sy-4, 3, 7); }
      else { ctx.fillRect(sx-9, sy-16, 18, 5); ctx.fillRect(sx-2, sy-4, 4, 10); }
    } else if(p.type === 'chest'){
      if(p.opened) return;
      glow('rgba(255,210,120,.8)', 42, .35 + Math.sin(t*3)*0.08);
      ctx.fillStyle='#7a5326'; ctx.fillRect(sx-14, sy-8, 28, 16);
      ctx.fillStyle='#c89a52'; ctx.fillRect(sx-14, sy-12, 28, 6);
      ctx.fillStyle='#ffe1a0'; ctx.fillRect(sx-3, sy-4, 6, 8);
    } else if(p.type === 'npc'){
      const npcCol = p.npc === 'mo' ? '#a98bff' : '#66e0b0';
      glow(p.npc === 'mo' ? 'rgba(169,139,255,.5)' : 'rgba(102,224,176,.45)', 40, .35);
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      ctx.beginPath(); ctx.ellipse(sx, sy+12, 12, 4, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#22303f';
      ctx.beginPath(); ctx.roundRect(sx-6, sy-4, 12, 17, 4); ctx.fill();
      ctx.fillStyle = npcCol;
      ctx.beginPath(); ctx.moveTo(sx-7, sy+2); ctx.lineTo(sx, sy+14); ctx.lineTo(sx+7, sy+2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f3e2c8';
      ctx.beginPath(); ctx.arc(sx, sy-11, 6, 0, 7); ctx.fill();
      ctx.fillStyle = npcCol;
      ctx.beginPath(); ctx.arc(sx, sy-12.5, 6, Math.PI, 0); ctx.fill();
      if(p.marker){
        ctx.fillStyle = '#ffe08a'; ctx.font = '700 13px system-ui'; ctx.textAlign='center';
        ctx.fillText('!', sx, sy-26 - Math.sin(t*3)*1.5); ctx.textAlign='left';
      }
    } else if(p.type === 'boss'){
      const dead = p.dead;
      const r = 30 + Math.sin(t*2)*3;
      if(!dead){
        glow('rgba(140,90,255,.85)', 90, .55);
        ctx.fillStyle='#2a1e4a'; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
        ctx.strokeStyle='#a98bff'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.stroke();
        ctx.fillStyle='#d9c7ff'; ctx.beginPath(); ctx.ellipse(sx, sy, r*0.34, r*0.56, 0, 0, 7); ctx.fill();
        ctx.fillStyle='#1a1030'; ctx.beginPath(); ctx.ellipse(sx, sy, r*0.13, r*0.34, 0, 0, 7); ctx.fill();
      }
    }
  }

  buildMiniCache(size){
    if(this._miniCache && this._miniSize === size) return this._miniCache;
    const c = (typeof OffscreenCanvas !== 'undefined')
      ? new OffscreenCanvas(size, size)
      : Object.assign(document.createElement('canvas'), { width:size, height:size });
    const g = c.getContext('2d');
    const s = size / this.w;
    const base = { [T.WATER]:'#12304f', [T.SAND]:'#8f8059', [T.GRASS]:'#315d3b', [T.STONE]:'#4a5665', [T.TREE]:'#24472e', [T.ROCK]:'#5b6675' };
    const mini = this.theme === 'tide'
      ? { [T.WATER]:'#0e2438', [T.SAND]:'#77816f', [T.GRASS]:'#2c4a44', [T.STONE]:'#3c4b57', [T.TREE]:'#234238', [T.ROCK]:'#4a5a66' }
      : this.theme === 'crag'
      ? { [T.WATER]:'#16222e', [T.SAND]:'#7d6f52', [T.GRASS]:'#3b4a33', [T.STONE]:'#52555e', [T.TREE]:'#2b3327', [T.ROCK]:'#63656d' }
      : base;
    for(let y=0;y<this.h;y++) for(let x=0;x<this.w;x++){
      g.fillStyle = mini[this.tiles[this.idx(x,y)]] || '#315d3b';
      g.fillRect(x*s, y*s, s+0.6, s+0.6);
    }
    this._miniCache = c; this._miniSize = size;
    return c;
  }

  drawMinimap(ctx, player, size){
    const s = size / this.w;
    const cache = this.buildMiniCache(size);
    if(ctx.drawImage) ctx.drawImage(cache, 0, 0);
    ctx.clearRect(0,0,size,size);
    for(const p of this.pois){
      if(p.type==='chest' && p.opened) continue;
      let c = '#e8c887';
      if(p.type==='waypoint') c = '#7fd0ff';
      if(p.type==='totem') c = p.lit ? '#ffe6a8' : '#93a6bd';
      if(p.type==='boss') c = p.dead ? '#5a5a72' : '#b28bff';
      if(p.type==='camp') c = '#ffb765';
      if(p.type==='npc') c = p.npc === 'mo' ? '#a98bff' : '#8fe8c8';
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc((p.tx+0.5)*s, (p.ty+0.5)*s, 3, 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.strokeStyle='#0a1220'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(player.x/this.ts*s, player.y/this.ts*s, 3.6, 0, 7); ctx.fill(); ctx.stroke();
  }

  inWater(x,y){ return this.tileAt(Math.floor(x/this.ts), Math.floor(y/this.ts)) === T.WATER; }
}
