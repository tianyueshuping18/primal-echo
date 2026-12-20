// ── 地图：生成 / 渲染 / 交互点 ────────────────────────────────────
import { MAP, CHEST_TABLE } from './data.js';
import { mulberry32, clamp, randInt, dist } from './util.js';

export const T = { WATER:0, SAND:1, GRASS:2, STONE:3, TREE:4, ROCK:5 };

const COLORS = {
  [T.WATER]:['#15335a','#183a66','#122c50'],
  [T.SAND] :['#d8c79b','#cfbc8e','#e0d1a8'],
  [T.GRASS]:['#3c7448','#417c4d','#376b43','#45814f'],
  [T.STONE]:['#5b6879','#647082','#556171'],
  [T.TREE] :['#2b5a39','#2f623d'],
  [T.ROCK] :['#6c7889','#76828f'],
};

export class World {
  constructor(seed = MAP.seedDefault){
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
      if(e < 0.26) t = T.WATER;
      else if(e < 0.34) t = T.SAND;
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
      if(t === T.GRASS && v > 0.88) this.tiles[this.idx(x,y)] = T.TREE;
      else if(t === T.STONE && v > 0.84) this.tiles[this.idx(x,y)] = T.ROCK;
    }
    // 中央营地清场
    const midX = Math.floor(w/2), midY = Math.floor(h/2)+6;
    for(let y=midY-4;y<=midY+4;y++) for(let x=midX-5;x<=midX+5;x++){
      if(!this.inside(x,y)) continue;
      this.tiles[this.idx(x,y)] = T.SAND;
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
    P.push({ type:'npc', npc:'lan', tx:midX+2, ty:midY-1, name:'岚', id:'npc_lan' });
    // 北境传送点 + Boss
    const bossY = Math.max(4, Math.round(midY - 26));
    P.push({ type:'waypoint', tx:midX, ty:bossY+7, name:'北境锚点', id:'wp1' });
    P.push({ type:'boss', tx:midX, ty:bossY, name:'深渊之眼', id:'boss' });
    P.push({ type:'npc', npc:'mo', tx:midX+3, ty:bossY+2, name:'墨', id:'npc_mo' });
    // 敌人营地
    const kindsMob = [
      ['slime_pyro','slime_pyro','wanderer'],
      ['slime_hydro','archer','slime_hydro'],
      ['slime_dendro','wanderer','wanderer'],
      ['archer','shaman'],
      ['slime_pyro','slime_hydro','slime_dendro','shaman'],
      ['wanderer','wanderer','archer'],
      ['slime_hydro','shaman','slime_hydro'],
      ['slime_dendro','archer','wanderer'],
    ];
    kindsMob.forEach((group,n)=>{
      const s = this.findSpot(midX, midY, 10, 29);
      S.push({ id:'g'+n, tx:s.x, ty:s.y, group, alive:true, respawnAt:0 });
    });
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
  draw(ctx, cam, vw, vh, t){
    const ts = this.ts;
    const x0 = Math.max(0, Math.floor((cam.x - vw/2)/ts)), x1 = Math.min(this.w-1, Math.ceil((cam.x + vw/2)/ts));
    const y0 = Math.max(0, Math.floor((cam.y - vh/2)/ts)), y1 = Math.min(this.h-1, Math.ceil((cam.y + vh/2)/ts));
    for(let ty=y0; ty<=y1; ty++){
      for(let tx=x0; tx<=x1; tx++){
        const tt = this.tiles[this.idx(tx,ty)];
        const pal = COLORS[tt] || COLORS[T.GRASS];
        const hsh = ((tx*73856093) ^ (ty*19349663)) >>> 0;
        const sx = tx*ts - cam.x + vw/2, sy = ty*ts - cam.y + vh/2;
        if(tt === T.WATER){
          const w = Math.sin(t*1.1 + tx*0.7 + ty*0.9)*0.5+0.5;
          ctx.fillStyle = pal[Math.floor(w*pal.length)%pal.length];
          ctx.fillRect(sx, sy, ts+1, ts+1);
          if(w > 0.86){ ctx.fillStyle='rgba(190,230,255,.16)'; ctx.fillRect(sx+6, sy+ts*0.45, ts-12, 2); }
          continue;
        }
        ctx.fillStyle = pal[hsh % pal.length];
        ctx.fillRect(sx, sy, ts+1, ts+1);
        if(tt === T.GRASS && hsh%11===0){
          ctx.fillStyle='rgba(255,255,255,.05)';
          ctx.fillRect(sx+8, sy+10, 3, 7); ctx.fillRect(sx+18, sy+18, 3, 6);
        }
        if(tt === T.TREE){
          ctx.fillStyle='rgba(0,0,0,.22)';
          ctx.beginPath(); ctx.ellipse(sx+ts/2, sy+ts*0.86, ts*0.34, ts*0.14, 0, 0, 7); ctx.fill();
          ctx.fillStyle='#4a3524'; ctx.fillRect(sx+ts*0.44, sy+ts*0.52, ts*0.12, ts*0.3);
          const r2 = ts*0.42;
          ctx.fillStyle='#2f6b3f'; ctx.beginPath(); ctx.arc(sx+ts/2, sy+ts*0.42, r2, 0, 7); ctx.fill();
          ctx.fillStyle='#3d8a50'; ctx.beginPath(); ctx.arc(sx+ts*0.42, sy+ts*0.34, r2*0.62, 0, 7); ctx.fill();
          ctx.fillStyle='rgba(160,240,180,.22)'; ctx.beginPath(); ctx.arc(sx+ts*0.58, sy+ts*0.30, r2*0.36, 0, 7); ctx.fill();
        }
        if(tt === T.ROCK){
          ctx.fillStyle='#3d4653'; ctx.beginPath(); ctx.ellipse(sx+ts/2, sy+ts*0.62, ts*0.36, ts*0.30, 0, 0, 7); ctx.fill();
          ctx.fillStyle='#77839a'; ctx.beginPath(); ctx.ellipse(sx+ts/2, sy+ts*0.54, ts*0.32, ts*0.26, 0, 0, 7); ctx.fill();
        }
      }
    }
    // 交互点
    for(const p of this.pois){
      const sx = p.tx*ts + ts/2 - cam.x + vw/2, sy = p.ty*ts + ts/2 - cam.y + vh/2;
      if(sx < -80 || sy < -80 || sx > vw+80 || sy > vh+80) continue;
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

  drawMinimap(ctx, player, size){
    const s = size / this.w;
    ctx.clearRect(0,0,size,size);
    const mini = { [T.WATER]:'#12304f', [T.SAND]:'#8f8059', [T.GRASS]:'#315d3b', [T.STONE]:'#4a5665', [T.TREE]:'#24472e', [T.ROCK]:'#5b6675' };
    for(let y=0;y<this.h;y+=1) for(let x=0;x<this.w;x+=1){
      ctx.fillStyle = mini[this.tiles[this.idx(x,y)]] || '#315d3b';
      ctx.fillRect(x*s, y*s, s+0.6, s+0.6);
    }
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
