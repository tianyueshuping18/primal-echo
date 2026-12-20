// ── 战斗：敌人 / 元素反应 / 技能 / 特效 ───────────────────────────
import { ENEMIES, ELEMENTS, REACTIONS, CHAR_BY_ID } from './data.js';
import { clamp, dist, randInt, pick, chance, rnd, toast, fmt, haptic } from './util.js';
import { state, statsOf, activeId, activeDef, hpOf, setHp, noteProgress, grant, awardText, partyIds, resonanceBonus, talentMult, addAffinity, consBonus, save } from './state.js';
import { sfx } from './audio.js';

const ENEMY_RES = 0.1;

export class Combat {
  constructor(world){
    this.world = world;
    this.enemies = [];
    this.projectiles = [];
    this.effects = [];
    this.numbers = [];
    this.fields = [];
    this.hazards = [];
    this.energy = {};          // charId -> 能量
    this.cd = {};              // charId+"_skill" -> 剩余秒
    this.groupState = {};      // groupId -> { killedAt }
    this.invuln = 0;
    this.hitFlash = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.combo = 0;
    this.comboT = 0;
    this.combatLog = [];
  }

  reset(){
    this.enemies.length = 0; this.projectiles.length = 0; this.hazards.length = 0; this.effects.length = 0;
    this.numbers.length = 0; this.fields.length = 0;
  }

  // ── 生成 ─────────────────────────────────────────
  spawnGroup(g){
    const now = performance.now()/1000;
    const st = this.groupState[g.id];
    if(st && st.alive && this.enemies.some(e=>e.group===g.id)) return;
    if(st && st.respawnAt && now < st.respawnAt) return;
    const cx = (g.tx + 0.5) * this.world.ts, cy = (g.ty + 0.5) * this.world.ts;
    g.group.forEach((type, i)=>{
      const a = (i/Math.max(1,g.group.length))*Math.PI*2 + rnd(0.7);
      const d = 26 + rnd(34);
      this.spawnEnemy(type, cx + Math.cos(a)*d, cy + Math.sin(a)*d, g.id);
    });
    this.groupState[g.id] = { alive:true, respawnAt:0 };
  }

  teamLevel(){
    let mx = 1;
    for(const id of partyIds()){ const cs = state.chars[id]; if(cs && cs.owned) mx = Math.max(mx, cs.level); }
    return mx;
  }

  spawnEnemy(type, x, y, group=null){
    const d = ENEMIES[type];
    if(!d) return null;
    const ngMul = 1 + 0.25 * (state.ng || 0);
    const newbie = (this.world.chapter === 1 && !(state.ng || 0)) ? 0.85 : 1;   // 序章保护
    const scale = (1 + 0.05 * Math.max(0, this.teamLevel() - 20)) * ngMul * newbie;
    const hp = Math.round(d.hp * scale), atk = Math.round(d.atk * scale);
    const e = {
      id: 'e'+(this.enemies.length+1)+'_'+type,
      type, group, name:d.name, elem:d.elem,
      x, y, r:d.r, hp, maxHp:hp,
      atk, speed:d.speed, melee:!!d.melee, ranged:!!d.ranged, boss:!!d.boss,
      color:d.color, aura:null, auraT:0, atkCd: rnd(1.2, 0.2), hitFlash:0,
      windup:0, vx:0, vy:0, dead:false, wobble: rnd(6.28),
      dot: 0, dotT: 0, slow: 0, res: ENEMY_RES,
    };
    this.enemies.push(e);
    return e;
  }

  spawnDummy(elem, x, y){
    const e = this.spawnEnemy('wanderer', x, y);
    if(!e) return null;
    e.name = (ELEMENTS[elem]?.name || '') + '木桩';
    e.elem = elem;
    e.color = ELEMENTS[elem]?.color || '#c8a37a';
    e.maxHp = 5000; e.hp = 5000; e.atk = 0; e.atkCd = 999; e.dummy = true;
    return e;
  }

  spawnProp(p){
    const e = {
      id: 'prop_'+p.id, type:'prop', prop:true, name: p.kind === 'ore' ? '矿脉' : '木箱',
      x: (p.tx+0.5)*this.world.ts, y: (p.ty+0.5)*this.world.ts, r: 16,
      hp: p.hp || 70, maxHp: p.hp || 70, atk: 0, speed: 0, color: p.kind === 'ore' ? '#5a6b82' : '#a8763e',
      aura:null, auraT:0, atkCd:99, hitFlash:0, dead:false, wobble:0, dot:0, dotT:0, slow:0, res: 0.35,
      kind: p.kind, poiId: p.id,
    };
    this.enemies.push(e);
    return e;
  }

  spawnBoss(at, cfg = null, chapterOverride = null){
    const cx = (at.tx + 0.5) * this.world.ts, cy = (at.ty + 0.5) * this.world.ts;
    const b = this.spawnEnemy('boss', cx, cy);
    if(b){
      b.pattern = 0; b.patternT = 1.4; b.charging = 0;
      if(cfg){
        if(cfg.name) b.name = cfg.name + ((state.ng || 0) > 0 ? ' · 回响' : '');
        if(cfg.elem) b.elem = cfg.elem;
        if(ELEMENTS[cfg.elem]) b.color = ELEMENTS[cfg.elem].color;
        const ch = chapterOverride || this.world.chapter || 1;
        const hpMul = 1 + 0.38 * (ch - 1), atkMul = 1 + 0.26 * (ch - 1);
        // 低等级时首领血量按队伍等级折算，避免 1 级打两万血的木桩
        const lvl = this.teamLevel();
        const lowLv = Math.min(1, 0.5 + 0.025 * lvl);
        b.maxHp = Math.round(b.maxHp * hpMul * lowLv); b.hp = b.maxHp;
        b.atk = Math.round(b.atk * atkMul);
      }
    }
    return b;
  }

  // ── 元素反应 ─────────────────────────────────────
  reaction(aura, elem){
    if(!aura || aura === elem) return null;
    if(elem === 'anemo') return { name:'扩散', mult:1.15, color:'#a5f5d8', swirl:true };
    if(elem === 'geo')   return { name:'结晶', mult:1.0,  color:'#ffcf5c', crystal:true };
    return REACTIONS.find(r => (r.a===aura && r.b===elem)) || null;
  }

  hitEnemy(e, { atk, mult=1, elem='none', crit=0.15, critMult=1.8, src='attack', amp=0 }){
    if(!e || e.dead) return 0;
    const rx = this.reaction(e.aura, elem);
    let m = mult, label = null, color = ELEMENTS[elem]?.color || '#fff';
    if(rx){
      m *= rx.mult; label = rx.name; color = rx.color;
      if(rx.aoe){ this.explode(e.x, e.y, rx.aoe, elem === 'none' ? 'pyro' : elem, atk*0.6, 0.9); }
      if(rx.dot){ e.dot = rx.dot; e.dotT = 6; }
      if(rx.resDown){ e.res = Math.max(-0.1, e.res - rx.resDown); }
      if(rx.swirl){ this.swirl(e, e.aura, atk); }
      if(rx.crystal){ this.crystal(e); }
      if(rx.bloom){ this.explode(e.x, e.y, 58, 'dendro', atk*0.8, 0.8); }
      if(label){
        for(let i=0;i<8;i++){
          const a = Math.random()*Math.PI*2, sp = 80 + Math.random()*120;
          this.effects.push({ kind:'spark', x:e.x, y:e.y, vx:Math.cos(a)*sp, vy:Math.sin(a)*sp, life:0.36, max:0.36, color: rx.color });
        }
        this.pushNumber(e.x, e.y - e.r - 12, label, color, false, 0.85); sfx.reaction(label);
        if(!state.reactionsSeen[label]){
          state.reactionsSeen[label] = Date.now();
          grant({ primogems: 20 });
          toast(`首次触发「${label}」　💎20`, 2400);
          save();
        }
        state.stats.reactions = (state.stats.reactions || 0) + 1;
        this.ring(e.x, e.y, e.r + 26, color, 0.32);
        // 连锁反应：同一目标 2.5 秒内再次触发反应
        const now = performance.now()/1000;
        if(e.lastRx && now - e.lastRx < 2.5){
          e.rxChain = (e.rxChain || 1) + 1;
          if(e.rxChain >= 3){
            m *= 1.25;
            this.pushNumber(e.x, e.y - e.r - 30, '连锁 ×' + e.rxChain, '#ffe9b8', true, 1.05);
            this.shake = Math.max(this.shake, 6);
            e.rxChain = 0;
          }
        } else e.rxChain = 1;
        e.lastRx = now;
      }
      this.shake = Math.max(this.shake, 3.4);
      e.aura = null; e.auraT = 0;
    } else if(elem !== 'none' && elem !== 'anemo' && elem !== 'geo'){
      e.aura = elem; e.auraT = 8;
    }
    const isCrit = Math.random() < crit + amp + resonanceBonus().crit;
    const rb = resonanceBonus();
    if(rx) m *= (1 + rb.reaction);
    let dmg = atk * m * (1 - e.res) * (isCrit ? critMult : 1);
    dmg *= rnd(0.94, 1.06);
    dmg = Math.max(1, Math.round(dmg));
    e.hp -= dmg; e.hitFlash = 0.16;
    const kb = (isCrit ? 90 : 46) / (e.boss ? 6 : 1);
    e.kx = (e.kx || 0) + Math.cos(Math.atan2(e.y - (this.playerRef?.y ?? e.y), e.x - (this.playerRef?.x ?? e.x))) * kb;
    e.ky = (e.ky || 0) + Math.sin(Math.atan2(e.y - (this.playerRef?.y ?? e.y), e.x - (this.playerRef?.x ?? e.x))) * kb;
    e.stunT = Math.max(e.stunT || 0, isCrit ? 0.16 : 0.09);
    this.hitstop = Math.max(this.hitstop, isCrit ? 0.055 : 0.032);
    // 命中火花：从受击点朝外迸出
    const ang = Math.atan2(e.y - (this.playerRef?.y ?? e.y), e.x - (this.playerRef?.x ?? e.x));
    for(let i=0;i<(isCrit?7:4);i++){
      const a = ang + (Math.random()-0.5)*1.5;
      const sp = 120 + Math.random()*160;
      this.effects.push({ kind:'spark', x:e.x, y:e.y, vx:Math.cos(a)*sp, vy:Math.sin(a)*sp, life:0.28, max:0.28, color });
    }
    this.shake = Math.max(this.shake, isCrit ? 5 : 2.6);
    if(isCrit) this.critPunch = 0.22;
    if(e.boss) sfx.bossHit(); else sfx.hit(elem, isCrit);
    this.pushNumber(e.x + rnd(16,-16), e.y - e.r - 6, String(dmg), isCrit ? '#ffd166' : '#ffffff', isCrit);
    if(e.hp <= 0) this.killEnemy(e);
    else if(e.boss && !e.phase2 && e.hp < e.maxHp * 0.5) this.bossPhase2(e);
    return dmg;
  }

  swirl(enemy, auraElem, atk){
    if(!auraElem) return;
    for(const o of this.enemies){
      if(o === enemy || o.dead) continue;
      if(dist(o, enemy) < 110){
        const d = Math.round(atk * 0.5 * (1 - o.res));
        o.hp -= d;
        this.pushNumber(o.x, o.y - o.r, String(d), ELEMENTS[auraElem].color, false, 0.8);
        if(o.hp <= 0) this.killEnemy(o);
      }
    }
    this.ring(enemy.x, enemy.y, 110, ELEMENTS[auraElem].color, 0.4);
  }
  crystal(enemy){
    this.shieldSource = 'crystal';
    this.ring(enemy.x, enemy.y, 46, '#ffcf5c', 0.5);
    this.shieldAdd = Math.min(0.6, (this.shieldAdd||0) + 0.12);
    this.playerShield = Math.min(0.5, (this.playerShield||0) + 0.07);
  }
  explode(x, y, r, elem, atk, life=0.5){
    this.ring(x, y, r, ELEMENTS[elem]?.color || '#fff', life);
    for(const o of this.enemies){
      if(o.dead) continue;
      if(dist(o, {x,y}) < r + o.r){
        const d = Math.round(atk * (1 - o.res));
        o.hp -= d;
        this.pushNumber(o.x, o.y - o.r, String(d), '#ffcf8b', false, 0.9);
        if(o.hp <= 0) this.killEnemy(o);
      }
    }
  }

  killEnemy(e){
    if(e.dead) return;
    e.dead = true;
    if(e.prop){
      const mora = e.kind === 'ore' ? 120 : 60;
      const books = e.kind === 'ore' ? 1 : 0;
      grant({ mora, books });
      if(e.poiId){ const poi = this.world.pois.find(p=>p.id===e.poiId); if(poi) poi.broken = true; }
      this.pushNumber(e.x, e.y - 20, e.kind === 'ore' ? '+矿' : '+木', '#ffe9b8', false, 1);
      for(let i=0;i<6;i++) this.effects.push({ kind:'spark', x:e.x, y:e.y, vx:rnd(120,-120), vy:rnd(-30,-120), life:0.6, max:0.6, color: e.color });
      sfx.hit('geo', false);
      return;
    }
    sfx.kill();
    this.slowmo = 0.22;
    const d = ENEMIES[e.type];
    if(e.boss || e.elite) this.pushNumber(e.x, e.y - e.r - 20, '击败', '#b8f3c9', false, 1.1);
    for(let i=0;i<8;i++) this.effects.push({ kind:'spark', x:e.x, y:e.y, vx:rnd(140,-140), vy:rnd(-40,-160), life:0.7, max:0.7, color:d.color });
    const ngBonus = 1 + 0.5 * (state.ng || 0);
    grant({ mora: Math.round(d.mora * ngBonus), books: e.boss ? 6 : (chance(0.22) ? 1 : 0) });
    if(e.boss) state.materials.crystal = (state.materials.crystal || 0) + 5 + 2 * (state.ng || 0);
    else if(chance(0.08)) state.materials.crystal = (state.materials.crystal || 0) + 1;
    state.stats.kills++;
    addAffinity(activeId(), 1);
    const cb = consBonus(activeId());
    if(cb.onKillEnergy) this.gainEnergy(activeId(), cb.onKillEnergy);
    const pr = noteProgress('kill');
    if(pr?.done) toast(`任务完成：${pr.quest.title}　${awardText(pr.reward)}`, 3000);
    if(e.boss){
      if(this.recallMode){
        this.recallMode = false;
        grant({ primogems: 80, mora: 600 });
        this.pushNumber(e.x, e.y - 40, '+80💎', '#ffe9b8', true, 1.1);
        this.onBossDead?.();
      } else {
      state.world.bossDead = true;
      this.onBossDead?.();
      const bp = this.world.pois.find(p=>p.type==='boss'); if(bp) bp.dead = true;
      const r = noteProgress('boss');
      if(r?.done) toast(`任务完成：${r.quest.title}　${awardText(r.reward)}`, 3200);
      this.ring(e.x, e.y, 220, '#c9a6ff', 1.4);
      }
    }
  }

  pushNumber(x, y, text, color, crit=false, scale=1){
    if(this.numbers.length > 46) this.numbers.shift();
    const jx = (Math.random()-0.5) * 26;
    const jy = (Math.random()-0.5) * 10 - this.numbers.length % 5 * 4;
    this.numbers.push({ x: x + jx, y: y + jy, text, color, crit, scale, life: crit?0.95:0.75, max: crit?0.95:0.75, vy: crit?-46:-34 });
  }
  ring(x, y, r, color, life=0.45){ this.effects.push({ kind:'ring', x, y, r, color, life, max:life }); }
  slash(x, y, ang, color, r=60){ this.effects.push({ kind:'slash', x, y, ang, color, r, life:0.22, max:0.22 }); }

  // ── 玩家动作 ─────────────────────────────────────
  // 索敌评分：越近越优先，残血与精英加权（参考 MOBA 自动索敌规则）
  // 索敌评分（BGI 规则：距离 0.5 / 残血 0.25 / 威胁 0.15 / 朝向 0.1），带滞回避免抖动
  scoreTarget(e, x, y, range, face){
    const d = dist({x,y}, e) - e.r;
    const distScore = 1 - Math.min(1, d / range);
    const hpScore = 1 - Math.max(0, Math.min(1, e.hp / e.maxHp));
    const threat = e.boss ? 1 : (e.elite ? 0.7 : (e.ranged ? 0.55 : 0.3));
    const ang = Math.atan2(e.y - y, e.x - x);
    let diff = Math.abs(((ang - face + Math.PI) % (Math.PI*2) + Math.PI*2) % (Math.PI*2) - Math.PI);
    const faceScore = 1 - Math.min(1, diff / Math.PI);
    const cone30 = Math.max(0, 1 - diff / (Math.PI/3));
    const threatScore = e.boss ? 1.0 : (e.elite ? 0.6 : (e.ranged ? 0.5 : 0.35));
    let score = distScore * 0.50 + hpScore * 0.20 + cone30 * 0.15 + threatScore * 0.15;
    if(e.boss) score += 0.12;
    return score;
  }

  pickTarget(x, y, range){
    let best = null, bestScore = -Infinity, fallback = null, fbd = range;
    const face = this.playerRef?.face ?? 0;
    const cur = (this.lockTarget && !this.lockTarget.dead && dist({x,y}, this.lockTarget) <= range * 1.6) ? this.lockTarget : null;
    for(const e of this.enemies){
      if(e.dead) continue;
      const d = dist({x,y}, e) - e.r;
      if(e.prop){ if(d < fbd){ fbd = d; fallback = e; } continue; }
      if(d > range) continue;
      const score = this.scoreTarget(e, x, y, range, face);
      if(score > bestScore){ bestScore = score; best = e; }
    }
    // 保持制（NKG 建议）：旧目标只要还活着且在 1.6 倍射程内，就继续打
    if(cur && cur !== best) return cur;
    return best || fallback;
  }

  targetNear(x, y, range){
    return this.pickTarget(x, y, range);
  }

  normalAttack(player){
    const id = activeId(), def = CHAR_BY_ID[id], st = statsOf(id);
    this.comboT = 1.15;
    this.attackAt = performance.now();
    // 自动索敌：附近有敌人时先转向，太远就朝它突进一小段
    const ranged0 = def.weapon === '弓' || def.weapon === '法器';
    const seekR = ranged0 ? 360 : 260;
    const pre = this.targetNear(player.x, player.y, seekR);
    if(pre){
      const angA = Math.atan2(pre.y - player.y, pre.x - player.x);
      player.face = angA;
      const gap = dist(pre, player) - pre.r;
      if(!ranged0 && gap > 90){
        player.dashT = 0.12;
        player.dashX = Math.cos(angA) * 520;
        player.dashY = Math.sin(angA) * 520;
        this.effects.push({ kind:'bolt', x:player.x, y:player.y, x2:player.x + Math.cos(angA)*70, y2:player.y + Math.sin(angA)*70,
          color: ELEMENTS[def.elem].color, life:0.14, max:0.14 });
      }
    }
    this.combo = (this.combo % 3) + 1;
    const finisher = this.combo === 3;
    const ranged = def.weapon === '弓' || def.weapon === '法器';
    const range = ranged ? 340 : 96;
    const t = this.targetNear(player.x, player.y, range);
    const ang = t ? Math.atan2(t.y-player.y, t.x-player.x) : player.face;
    this.slash(player.x + Math.cos(ang)*30, player.y + Math.sin(ang)*30, ang, ELEMENTS[def.elem].color, ranged?44:(finisher?86:62));
    if(finisher) this.shake = Math.max(this.shake, 3.2);
    if(!t){ return null; }
    this.lockTarget = t; this.lockT = 2.5;
    this.lockT = 2.5;
    const mult = (ranged ? 0.88 : 0.92) * (finisher ? 1.75 : 1);
    const dmg = this.hitEnemy(t, { atk: st.atk, mult, elem: def.elem === 'geo' || def.elem === 'anemo' ? def.elem : def.elem, src:'attack' });
    this.gainEnergy(id, 1.2);
    if(finisher && t) this.addStagger(t, 0.3);
    this.effects.push({ kind:'bolt', x:player.x, y:player.y, x2:t.x, y2:t.y, color: ELEMENTS[def.elem].color, life:0.16, max:0.16 });
    return dmg;
  }

  heavyAttack(player){
    const id = activeId(), def = CHAR_BY_ID[id], st = statsOf(id);
    if((this.heavyCd || 0) > 0) return false;
    this.heavyCd = 1.15;
    this.attackAt = performance.now();
    const heavyTarget = this.targetNear(player.x, player.y, 260);
    if(heavyTarget){ this.lockTarget = heavyTarget; this.lockT = 2.5; player.face = Math.atan2(heavyTarget.y - player.y, heavyTarget.x - player.x); }
    const ang = player.face;
    this.slash(player.x + Math.cos(ang)*34, player.y + Math.sin(ang)*34, ang, ELEMENTS[def.elem].color, 96);
    this.ring(player.x, player.y, 96, ELEMENTS[def.elem].color, 0.36);
    this.shake = Math.max(this.shake, 5.5);
    this.hitstop = Math.max(this.hitstop, 0.05);
    sfx.skill(def.elem);
    let hit = 0;
    for(const e of this.enemies){
      if(e.dead) continue;
      if(dist(e, player) < 100 + e.r){
        this.hitEnemy(e, { atk: st.atk, mult: 2.25, elem: def.elem, crit: 0.20 });
        this.addStagger(e, 0.35);
        hit++;
      }
    }
    this.gainEnergy(id, 4);
    return hit;
  }

  useSkill(player){
    const id = activeId(), def = activeDef(), st = statsOf(id);
    const key = id+'_skill';
    if((this.cd[key]||0) > 0) return false;
    const cbon = consBonus(id);
    const sk = Object.assign({}, def.skill, {
      mult: def.skill.mult * talentMult(id, 'skill') * (1 + cbon.skillMul),
      cd: def.skill.cd * (1 - cbon.cdMul),
    });
    for(const e of this.enemies){ if(!e.dead && dist(e, player) < (sk.radius||90)+e.r) this.addStagger(e, 0.22); }
    this.cd[key] = sk.cd;
    this.gainEnergy(id, sk.gain);
    sfx.skill(def.elem);
    this.skillVfx(player, def, sk);
    const hitAll = (radius, mult, elem, extra={})=>{
      let n = 0;
      for(const e of this.enemies){
        if(e.dead) continue;
        if(dist(e, player) < radius + e.r){ this.hitEnemy(e, Object.assign({ atk: st.atk, mult, elem }, extra)); n++; }
      }
      return n;
    };
    switch(sk.type){
      case 'aoe':   hitAll(sk.radius, sk.mult, def.elem); break;
      case 'cone':  hitAll(sk.radius*0.9, sk.mult, def.elem); break;
      case 'dash': {
        const ang = player.face;
        player.dashX = Math.cos(ang)*150; player.dashY = Math.sin(ang)*150; player.dashT = 0.18;
        const t = this.targetNear(player.x, player.y, 220);
        if(t) this.hitEnemy(t, { atk: st.atk, mult: sk.mult, elem: def.elem });
        hitAll(90, sk.mult*0.6, def.elem);
        break;
      }
      case 'shot': {
        const t = this.targetNear(player.x, player.y, sk.radius);
        if(t){
          this.effects.push({ kind:'bolt', x:player.x, y:player.y, x2:t.x, y2:t.y, color: ELEMENTS[def.elem].color, life:0.2, max:0.2 });
          this.hitEnemy(t, { atk: st.atk, mult: sk.mult, elem: def.elem });
        }
        break;
      }
      case 'shield':
        this.shieldSource = 'geo';
        this.playerShield = Math.min(0.6, (this.playerShield||0) + sk.shield);
        hitAll(sk.radius, sk.mult, def.elem);
        break;
      case 'heal':
        hitAll(sk.radius, sk.mult, def.elem);
        this.healParty(sk.heal);
        break;
    }
    return true;
  }

  useBurst(player){
    const id = activeId(), def = activeDef(), st = statsOf(id);
    const need = Math.max(20, def.burst.cost + (consBonus(id).energy || 0));
    if((this.energy[id]||0) < need) { toast(`元素能量不足（${Math.floor(this.energy[id]||0)}/${need}）`); return false; }
    this.energy[id] = 0;
    const cbonB = consBonus(id);
    const b = Object.assign({}, def.burst, {
      mult: def.burst.mult * talentMult(id, 'burst') * (1 + cbonB.burstMul),
      cost: Math.max(20, def.burst.cost + (cbonB.energy || 0)),
    });
    this.invuln = 0.9;
    sfx.burst(def.elem);
    haptic(36);
    this.shake = Math.max(this.shake, 7);
    this.hitstop = 0.09;
    this.ring(player.x, player.y, (b.radius||110)+30, ELEMENTS[def.elem].color, 0.9);
    this.effects.push({ kind:'burst', x:player.x, y:player.y, r:(b.radius||110), color: ELEMENTS[def.elem].color, life:1.0, max:1.0 });
    const strike = (mult)=>{
      for(const e of this.enemies){
        if(e.dead) continue;
        if(dist(e, player) < (b.radius||120) + e.r) this.hitEnemy(e, { atk: st.atk, mult, elem: def.elem, crit:0.25 });
      }
    };
    if(b.type === 'field'){
      strike(b.mult*0.6);
      this.fields.push({ x:player.x, y:player.y, r:b.radius, elem:def.elem, life:b.dur, max:b.dur, tick:b.tick, timer:0, atk:st.atk*0.6, heal: b.heal ? b.heal/5 : 0 });
    } else if(b.type === 'heal'){
      strike(b.mult);
      this.healParty(b.heal);
    } else if(b.type === 'multi'){
      let n = 0;
      const iv = setInterval(()=>{
        strike(b.mult/b.hits);
        this.ring(player.x, player.y, b.radius, ELEMENTS[def.elem].color, 0.3);
        if(++n >= (b.hits||3)) clearInterval(iv);
      }, 110);
    } else {
      strike(b.mult);
    }
    toast(`✦ ${def.name} · ${b.name}`);
    return true;
  }

  healParty(frac){
    for(const cid of Object.keys(state.chars)){
      if(!state.chars[cid].owned) continue;
      setHp(cid, Math.min(1, hpOf(cid) + frac));
    }
    this.pushNumber(this.playerRef?.x ?? 0, (this.playerRef?.y ?? 0)-40, '治疗', '#9df5b8', false, 1);
  }

  addStagger(e, amount){
    if(!e || e.dead || (!e.boss && e.type !== 'golem' && e.type !== 'shaman')) return;
    if(e.staggerLock > 0) return;
    e.stagger = Math.min(1, (e.stagger||0) + amount);
    if(e.stagger >= 1){
      e.stagger = 0; e.staggerLock = 1; e.stunT = 2.4; e.res = -0.15;
      this.ring(e.x, e.y, e.r + 34, '#ffe9b0', 0.7);
      this.pushNumber(e.x, e.y - e.r - 26, '失衡！', '#ffe9b0', true, 1.1);
      this.hitstop = Math.max(this.hitstop, 0.09);
      this.shake = Math.max(this.shake, 7);
      sfx.stagger();
      setTimeout(()=>{ e.staggerLock = 0; e.res = ENEMY_RES; }, 2600);
    }
  }

  gainEnergy(id, n){
    const rb = resonanceBonus();
    const def = CHAR_BY_ID[id];
    const before = this.energy[id] || 0;
    this.energy[id] = Math.min(120, before + n * (1 + rb.energy));
    if(def && before < def.burst.cost && this.energy[id] >= def.burst.cost){
      this.energyReady = this.energyReady || {};
      if(!this.energyReady[id]){ this.energyReady[id] = true; sfx.reaction('充能'); }
    }
    if(this.energy[id] < (def?.burst.cost || 60)) this.energyReady = Object.assign(this.energyReady || {}, { [id]: false });
  }

  skillVfx(player, def, sk){
    const col = ELEMENTS[def.elem].color;
    this.ring(player.x, player.y, (sk.radius||90)*0.7, col, 0.4);
    this.effects.push({ kind:'burst', x:player.x, y:player.y, r:(sk.radius||90)*0.6, color:col, life:0.5, max:0.5 });
    if(sk.type==='shot') this.effects.push({ kind:'bolt', x:player.x, y:player.y, x2:player.x+Math.cos(player.face)*240, y2:player.y+Math.sin(player.face)*240, color:col, life:0.18, max:0.18 });
  }

  // ── 更新 ─────────────────────────────────────────
  update(dt, player, hooks={}){
    this.playerRef = player;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.shake = Math.max(0, this.shake - dt*22);
    if(this.lockT > 0){ this.lockT -= dt; if(this.lockT <= 0 || (this.lockTarget && this.lockTarget.dead)) this.lockTarget = null; }
    if(this.critPunch > 0) this.critPunch = Math.max(0, this.critPunch - dt*1.5);
    this.hitstop = Math.max(0, this.hitstop - dt);
    if(this.comboT > 0){ this.comboT -= dt; if(this.comboT <= 0) this.combo = 0; }
    for(const k in this.cd) if(this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k]-dt);
    if(this.heavyCd > 0) this.heavyCd = Math.max(0, this.heavyCd - dt);

    // 敌人 AI
    for(const e of this.enemies){
      if(e.dead) continue;
      if(e.prop){ e.wobble += dt*2; e.hitFlash = Math.max(0, e.hitFlash-dt); continue; }
      e.auraT -= dt; if(e.auraT <= 0) e.aura = null;
      e.hitFlash = Math.max(0, e.hitFlash-dt);
      if(e.dotT > 0){ e.dotT -= dt; e.hp -= e.dot*dt; if(e.hp <= 0){ this.killEnemy(e); continue; } }
      e.wobble += dt*3;
    if(e.kx || e.ky){
      const nx = e.x + (e.kx||0)*dt, ny = e.y + (e.ky||0)*dt;
      if(!this.world.blockedPx(nx, e.y)) e.x = nx;
      if(!this.world.blockedPx(e.x, ny)) e.y = ny;
      e.kx = (e.kx||0) * Math.pow(0.0015, dt);
      e.ky = (e.ky||0) * Math.pow(0.0015, dt);
      if(Math.abs(e.kx) < 1) e.kx = 0;
      if(Math.abs(e.ky) < 1) e.ky = 0;
    }
    if(e.stunT > 0){ e.stunT -= dt; continue; }
      const d = dist(e, player);
      const aggro = e.boss ? 700 : 420;
      if(d > aggro){ continue; }
      const ang = Math.atan2(player.y-e.y, player.x-e.x);
      if(e.boss){ this.bossAI(e, dt, player, d, ang); }
      else if(e.ranged){
        const want = d < 150 ? -1 : (d > 300 ? 1 : 0);
        e.x += Math.cos(ang)*e.speed*want*dt;
        e.y += Math.sin(ang)*e.speed*want*dt;
        e.atkCd -= dt;
        if(e.atkCd <= 0 && d < 420){
          e.atkCd = rnd(2.4, 1.6);
          this.spawnProjectile(e, player, e.elem === 'none' ? 'none' : e.elem);
        }
      } else if(e.type === 'hound'){
        e.dashCd = (e.dashCd || rnd(3.2, 1.6)) - dt;
        if(e.dashCd <= 0 && d > 90 && d < 330){
          e.dashCd = rnd(4.2, 2.6);
          e.dashT = 0.32; e.dashAng = ang;
          this.effects.push({ kind:'bolt', x:e.x, y:e.y, x2:e.x+Math.cos(ang)*90, y2:e.y+Math.sin(ang)*90, color:'#7a5cff', life:0.2, max:0.2 });
        }
        if(e.dashT > 0){
          e.dashT -= dt;
          e.x += Math.cos(e.dashAng) * 420 * dt;
          e.y += Math.sin(e.dashAng) * 420 * dt;
          if(dist(e, player) < e.r + 26) { this.hurtPlayer(e.atk * 1.1, e.elem); e.dashT = 0; }
        } else if(d > e.r + 30){
          e.x += Math.cos(ang)*e.speed*dt;
          e.y += Math.sin(ang)*e.speed*dt;
        }
        e.atkCd -= dt;
        if(e.atkCd <= 0 && d < e.r + 46 && !e.tele){
          e.atkCd = rnd(1.7, 1.1);
          e.tele = 0.42;
        }
        if(e.tele){
          e.tele -= dt;
          if(e.tele <= 0){
            e.tele = 0;
            this.ring(e.x, e.y, e.r + 42, '#ff8a8a', 0.26);
            if(dist(e, player) < e.r + 60) this.hurtPlayer(e.atk, e.elem);
          }
        }
      } else {
        if(d > e.r + 30){
          e.x += Math.cos(ang)*e.speed*dt;
          e.y += Math.sin(ang)*e.speed*dt;
        }
        e.atkCd -= dt;
        if(e.atkCd <= 0 && d < e.r + 46 && !e.tele){
          e.atkCd = rnd(1.7, 1.1);
          e.tele = 0.42;
        }
        if(e.tele){
          e.tele -= dt;
          if(e.tele <= 0){
            e.tele = 0;
            this.ring(e.x, e.y, e.r + 42, '#ff8a8a', 0.26);
            if(dist(e, player) < e.r + 60) this.hurtPlayer(e.atk, e.elem);
          }
        }
      }
    }
    this.enemies = this.enemies.filter(e => !e.dead);

    // 投射物
    for(const p of this.projectiles){
      p.x += p.vx*dt; p.y += p.vy*dt; p.life -= dt;
      if(dist(p, player) < 18 + (player.r||12)){
        this.hurtPlayer(p.atk, p.elem); p.life = 0;
      }
      if(this.world.blockedPx(p.x, p.y)) p.life = 0;
    }
    this.projectiles = this.projectiles.filter(p=>p.life>0);

    // 危险区域
    for(const h of this.hazards){
      h.t -= dt;
      if(h.t <= 0){
        this.ring(h.x, h.y, h.r, ELEMENTS[h.elem]?.color || '#ff8a8a', 0.35);
        if(Math.hypot(player.x - h.x, player.y - h.y) < h.r + (player.r||12)) this.hurtPlayer(h.dmg, h.elem);
        h.dead = true;
      }
    }
    this.hazards = this.hazards.filter(h=>!h.dead);

    // 领域
    for(const f of this.fields){
      f.life -= dt; f.timer -= dt;
      if(f.timer <= 0){
        f.timer = f.tick;
        for(const e of this.enemies){
          if(e.dead) continue;
          if(dist(e, f) < f.r + e.r) this.hitEnemy(e, { atk: f.atk, mult: 1, elem: f.elem });
        }
        if(f.heal) this.healParty(f.heal);
        this.ring(f.x, f.y, f.r*0.9, ELEMENTS[f.elem].color, 0.3);
      }
    }
    this.fields = this.fields.filter(f=>f.life>0);

    // 特效 & 数字
    for(const fx of this.effects){ fx.life -= dt; if(fx.kind==='spark'){ fx.x += fx.vx*dt; fx.y += fx.vy*dt; fx.vy += 420*dt; } }
    this.effects = this.effects.filter(f=>f.life>0);
    for(const n of this.numbers){ n.life -= dt; n.y += n.vy*dt; n.vy *= 0.92; }
    this.numbers = this.numbers.filter(n=>n.life>0);

    // 后台角色自动支援攻击
    this.offTimers = this.offTimers || {};
    if(this.enemies.length){
      const aid = activeId();
      for(const cid of partyIds()){
        if(cid === aid || hpOf(cid) <= 0) continue;
        this.offTimers[cid] = (this.offTimers[cid] || 0) - dt;
        if(this.offTimers[cid] > 0) continue;
        const cd2 = CHAR_BY_ID[cid], st2 = statsOf(cid);
        const tg = this.targetNear(player.x, player.y, 300);
        if(!tg) continue;
        this.offTimers[cid] = 2.4;
        this.effects.push({ kind:'bolt', x:player.x + rnd(24,-24), y:player.y + rnd(18,-18), x2:tg.x, y2:tg.y, color: ELEMENTS[cd2.elem].color, life:0.16, max:0.16 });
        this.hitEnemy(tg, { atk: st2.atk, mult: 0.55, elem: cd2.elem, crit: 0.12 });
      }
    }

    // 脱战回血
    const inCombat = this.enemies.some(e=>!e.dead && dist(e, player) < 320);
    if(!inCombat){
      for(const cid of Object.keys(state.chars)){
        if(state.chars[cid].owned && hpOf(cid) < 1) setHp(cid, Math.min(1, hpOf(cid) + 0.022*dt));
      }
    }
    // 护盾衰减
    if(this.playerShield > 0) this.playerShield = Math.max(0, this.playerShield - dt*0.06);

    // 敌人营地刷新
    const now = performance.now()/1000;
    for(const g of this.world.spawns){
      const gx = (g.tx+0.5)*this.world.ts, gy = (g.ty+0.5)*this.world.ts;
      const dd = Math.hypot(gx-player.x, gy-player.y);
      const st = this.groupState[g.id];
      const alive = this.enemies.some(e=>e.group===g.id && !e.dead);
      if(alive){ if(st) st.alive = true; continue; }
      if(st && st.alive && !st.respawnAt){ st.alive = false; st.respawnAt = now + 75; continue; }
      if(dd < 620 && (!st || !st.respawnAt || now > st.respawnAt)){
        this.spawnGroup(g);
        this.groupState[g.id] = { alive:true, respawnAt:0 };
      }
    }
  }

  // 地面预警 → 延迟爆炸
  hazard(x, y, r, delay, dmg, elem='none'){
    this.hazards.push({ x, y, r, t: delay, max: delay, dmg, elem });
  }

  bossPhase2(b){
    if(!b || b.dead || b.phase2) return;
    b.phase2 = true; b.speed *= 1.35; b.atk *= 1.15; b.stunT = 0.5;
    this.ring(b.x, b.y, 240, '#c9a6ff', 1.2);
    this.shake = Math.max(this.shake, 10);
    this.hitstop = Math.max(this.hitstop, 0.08);
    sfx.boss();
    this.pushNumber(b.x, b.y - b.r - 30, '第二阶段', '#c9a6ff', true, 1.2);
    this.onPhase2?.(b);
    this.spawnEnemy('hound', b.x + 80, b.y + 60, b.group);
    this.spawnEnemy('hound', b.x - 80, b.y + 60, b.group);
  }

  bossStyle(elem){ return elem || 'none'; }

  bossAI(b, dt, player, d, ang){
    if(!b.phase2 && b.hp < b.maxHp * 0.5) this.bossPhase2(b);
    b.patternT -= dt;
    if(b.charging > 0){
      b.charging -= dt;
      b.x += Math.cos(b.chargeAng)*520*dt;
      b.y += Math.sin(b.chargeAng)*520*dt;
      if(dist(b, player) < b.r + 24) this.hurtPlayer(b.atk*1.25, 'electro');
      if(b.charging <= 0) b.atkCd = 0.9;
      return;
    }
    if(d > b.r + 40){
      b.x += Math.cos(ang)*b.speed*dt;
      b.y += Math.sin(ang)*b.speed*dt;
    }
    if(b.patternT <= 0){
      const style = this.bossStyle(b.elem);
      b.pattern = (b.pattern + 1) % 4;
      b.patternT = b.phase2 ? 1.6 : 2.4;
      const px = player.x, py = player.y;
      if(style === 'pyro'){
        // 熔岩喷发：三处地面预警
        for(let i=0;i<3;i++){
          const a = Math.random()*Math.PI*2, r = 60 + Math.random()*90;
          this.hazard(px + Math.cos(a)*r, py + Math.sin(a)*r, 52, 0.9, b.atk*0.8, 'pyro');
        }
        if(b.pattern % 2 === 0) this.spawnProjectile(b, player, 'pyro');
      } else if(style === 'hydro'){
        // 漩涡：持续拉近 + 水弹
        b.vx = (px - b.x) * 0.6; b.vy = (py - b.y) * 0.6;
        for(let i=0;i<5;i++){
          const a = ang + (i-2)*0.32;
          this.projectiles.push({ x:b.x, y:b.y, vx:Math.cos(a)*220, vy:Math.sin(a)*220, life:2.4, atk:b.atk*0.7, elem:'hydro', color:'#4dbcff' });
        }
        this.hazard(px, py, 40, 1.2, b.atk*0.6, 'hydro');
      } else if(style === 'electro' || style === 'none'){
        // 连锁雷击：围绕玩家落雷
        for(let i=0;i<4;i++){
          const a = i*Math.PI/2 + Math.random()*0.5;
          this.hazard(px + Math.cos(a)*40, py + Math.sin(a)*40, 34, 0.55 + i*0.12, b.atk*0.55, 'electro');
        }
        if(b.pattern === 3){ this.spawnEnemy('archer', b.x + rnd(70,-70), b.y + rnd(70,-70), b.group); }
      } else if(style === 'cryo'){
        // 冰环 + 冰锥
        this.ring(b.x, b.y, 170, '#9fe8ff', 0.9);
        this.hazard(b.x, b.y, 170, 1.0, b.atk*0.75, 'cryo');
        for(let i=0;i<3;i++){
          const a = ang + (i-1)*0.4;
          this.projectiles.push({ x:b.x, y:b.y, vx:Math.cos(a)*300, vy:Math.sin(a)*300, life:1.6, atk:b.atk*0.6, elem:'cryo', color:'#9fe8ff' });
        }
      } else if(style === 'geo'){
        // 震地：大范围预警 + 击退
        this.hazard(b.x, b.y, 200, 1.1, b.atk*0.9, 'geo');
        this.hazard(px, py, 70, 0.7, b.atk*0.7, 'geo');
      } else if(style === 'dendro'){
        // 藤蔓：脚下生根 + 召唤
        this.hazard(px, py, 60, 0.8, b.atk*0.5, 'dendro');
        if(b.pattern % 2 === 1) this.spawnEnemy('slime_dendro', b.x + rnd(60,-60), b.y + rnd(60,-60), b.group);
      } else if(style === 'anemo'){
        // 旋风：拉拽 + 突进
        const pull = 0.35;
        player.x += (b.x - player.x) * pull * 0.2;
        player.y += (b.y - player.y) * pull * 0.2;
        this.charging = 0;
        b.charging = 0.45; b.chargeAng = ang;
        this.ring(b.x, b.y, 120, '#66e0b0', 0.5);
      }
      // 二周目：额外「回响」招式——环形落雷 + 召唤
      if((state.ng || 0) > 0 && b.pattern === 0){
        for(let i=0;i<6;i++){
          const a2 = i * Math.PI / 3;
          this.hazard(b.x + Math.cos(a2)*110, b.y + Math.sin(a2)*110, 38, 0.8, b.atk*0.5, b.elem);
        }
        if(Math.random() < 0.5) this.spawnEnemy('hound', b.x + rnd(70,-70), b.y + rnd(70,-70), b.group);
      }
      if(b.phase2 && Math.random() < 0.35) this.hazard(px, py, 46, 0.8, b.atk*0.5, b.elem);
    }
  }

  spawnProjectile(from, to, elem){
    const ang = Math.atan2(to.y-from.y, to.x-from.x);
    const sp = 240;
    this.projectiles.push({ x:from.x, y:from.y, vx:Math.cos(ang)*sp, vy:Math.sin(ang)*sp, life:2.2, atk:from.atk, elem, color: ELEMENTS[elem]?.color || '#fff' });
  }

  hurtPlayer(amount, elem){
    if(this.invuln > 0){
      // 无敌帧内被打到 = 完美闪避，回能量 + 短暂慢动作
      this.perfectDodge = (this.perfectDodge || 0) + 1;
      this.gainEnergy(activeId(), 6);
      this.slowmo = Math.max(this.slowmo || 0, 0.16);
      this.pushNumber(this.playerRef?.x ?? 0, (this.playerRef?.y ?? 0) - 44, '闪避', '#a5f5d8', true, 1.0);
      if(this.perfectDodge % 5 === 0) sfx.reaction('完美闪避');
      return;
    }
    const id = activeId();
    const st = statsOf(id);
    let dmg = amount * (1 - st.def/(st.def+520));
    if(this.playerShield > 0){
      const before = this.playerShield;
      this.playerShield = Math.max(0, this.playerShield - 0.12);
      dmg *= 0.45;
      if(before > 0 && this.playerShield <= 0.001){
        this.ring(this.playerRef?.x ?? 0, this.playerRef?.y ?? 0, 70, '#ffd166', 0.45);
        this.pushNumber(this.playerRef?.x ?? 0, (this.playerRef?.y ?? 0) - 50, '护盾破碎', '#ffd166', false, 1);
        this.shake = Math.max(this.shake, 4);
        sfx.hit('geo', false);
        haptic(20);
      }
    }
    const frac = dmg / st.hp;
    const cur = hpOf(id);
    setHp(id, Math.max(0, cur - frac));
    this.hitFlash = 0.35;
    sfx.hurt();
    haptic(24);
    this.shake = Math.max(this.shake, 6);
    this.pushNumber((this.playerRef?.x??0), (this.playerRef?.y??0)-30, '-'+Math.round(dmg), '#ff8a8a', false, 1.05);
    if(hpOf(id) <= 0){
      const anyAlive = state.party.some((cid,i)=> cid && hpOf(cid) > 0);
      if(anyAlive){
        const next = state.party.findIndex((cid,i)=> cid && hpOf(cid) > 0 && i !== state.active);
        if(next >= 0){ state.active = next; toast('角色倒下，自动切换'); }
      } else {
        this.partyWipe();
      }
    }
  }

  partyWipe(){
    state.stats.deaths++;
    // 有复苏料理就自动用掉，不让玩家白跑一趟
    if((state.materials.revive || 0) > 0){
      const before = state.materials.revive;
      this.reviveUsed = true;
      state.materials.revive--;
      for(const cid of Object.keys(state.chars)) if(state.chars[cid].owned) setHp(cid, 0.5);
      this.projectiles.length = 0; this.hazards = [];
      this.invuln = Math.max(this.invuln, 2.2);
      // 敌人不清空：首领战继续，只把杂兵推开一点
      for(const e of this.enemies){
        if(e.boss) continue;
        const ang = Math.atan2(e.y - (this.playerRef?.y ?? e.y), e.x - (this.playerRef?.x ?? e.x));
        e.x += Math.cos(ang) * 90; e.y += Math.sin(ang) * 90; e.stunT = 1.2;
      }
      toast('自动使用复苏料理，全队复活', 2800);
      this.onPartyWipe?.();
      save();
      return;
    }
    for(const cid of Object.keys(state.chars)) setHp(cid, 0.6);
    this.enemies.length = 0; this.projectiles.length = 0; this.hazards.length = 0;
    this.playerRef.x = this.spawnPoint?.x ?? this.playerRef.x;
    this.playerRef.y = this.spawnPoint?.y ?? this.playerRef.y;
    toast('队伍击溃，已回到营地复苏', 2600);
    this.onPartyWipe?.();
  }

  // 屏幕空间伤害数字：不受相机旋转影响，始终正着读
  drawNumbers(ctx, cam, yaw, W, H){
    const ca = Math.cos(-yaw), sa = Math.sin(-yaw);
    for(const n of this.numbers){
      const k = clamp(n.life/n.max, 0, 1);
      const dx = n.x - cam.x, dy = n.y - cam.y;
      const sx = W/2 + dx*ca - dy*sa;
      const sy = H/2 + dx*sa + dy*ca;
      ctx.globalAlpha = k; ctx.fillStyle = n.color;
      ctx.font = `${n.crit?700:600} ${Math.round((n.crit?20:15)*n.scale)}px system-ui`;
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 4;
      ctx.fillText(n.text, sx, sy);
      ctx.shadowBlur = 0; ctx.textAlign = 'left'; ctx.globalAlpha = 1;
    }
  }

  // ── 渲染 ─────────────────────────────────────────
  // 相机空间：原点 = 屏幕中心
  draw(ctx, cam, span, t){
    const vw = span, vh = span;
    const sx = (e)=> e.x - cam.x;
    const sy = (e)=> e.y - cam.y;

    // 危险区域预警
    for(const h of this.hazards){
      const k = 1 - Math.max(0, h.t) / h.max;
      const col = ELEMENTS[h.elem]?.color || '#ff8a8a';
      ctx.globalAlpha = 0.18 + k*0.22;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(sx(h), sy(h), h.r, 0, 7); ctx.fill();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx(h), sy(h), h.r * (0.25 + k*0.75), 0, 7); ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 领域
    for(const f of this.fields){
      const a = clamp(f.life/f.max, 0, 1) * 0.22;
      ctx.globalAlpha = a;
      ctx.fillStyle = ELEMENTS[f.elem].color;
      ctx.beginPath(); ctx.arc(sx(f), sy(f), f.r, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 锁定圈：提示当前自动索敌目标
    if(this.lockTarget && !this.lockTarget.dead){
      const lt = this.lockTarget;
      const lx = sx(lt), ly = sy(lt);
      const pulse = 1 + Math.sin(performance.now()/180) * 0.06;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,225,150,.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.arc(lx, ly, (lt.r + 12) * pulse, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 敌人（按 y 排序，近处覆盖远处）
    const order = this.enemies.filter(e=>!e.dead).sort((a,b)=> a.y - b.y);
    for(const e of order){
      if(e.dead) continue;
      const x = sx(e), y = sy(e);
      if(x < -vw/2-60 || y < -vh/2-60 || x > vw/2+60 || y > vh/2+60) continue;
      const bump = Math.sin(e.wobble)*1.6;
      ctx.save();
      ctx.translate(x, y);
      // 受击挤压：横向鼓、纵向压
      const sq = e.hitFlash > 0 ? 1 + e.hitFlash * 0.9 : 1;
      ctx.scale(sq, 2 - sq);
      // 影子
      ctx.fillStyle = 'rgba(0,0,0,.28)';
      ctx.beginPath(); ctx.ellipse(0, e.r*0.78, e.r*0.92, e.r*0.34, 0, 0, 7); ctx.fill();
      const col = e.hitFlash > 0 ? '#ffffff' : e.color;
      if(e.boss){
        const r = e.r;
        ctx.fillStyle = '#221640'; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
        ctx.strokeStyle = '#a98bff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 0, r*0.36, r*0.6, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#120a24'; ctx.beginPath(); ctx.ellipse(0, 0, r*0.15, r*0.38, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(200,170,255,.9)'; ctx.beginPath(); ctx.arc(r*0.5, -r*0.45, 4, 0, 7); ctx.fill();
      } else if(e.prop){
        ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
        ctx.fillRect(-9, -14, 18, 26);
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-9, -14, 18, 4);
        if(e.kind === 'ore'){
          ctx.fillStyle = '#9fd8ff'; ctx.fillRect(-5, -8, 4, 8); ctx.fillRect(2, -4, 3, 7);
        } else {
          ctx.fillStyle = '#d8b273'; ctx.fillRect(-9, -4, 18, 3);
        }
      } else if(e.type.startsWith('slime')){
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.ellipse(0, bump, e.r, e.r*0.86, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.45)';
        ctx.beginPath(); ctx.ellipse(-e.r*0.3, -e.r*0.3+bump, e.r*0.28, e.r*0.2, -0.5, 0, 7); ctx.fill();
        ctx.fillStyle = '#16202e';
        ctx.beginPath(); ctx.arc(-4, bump, 1.8, 0, 7); ctx.arc(5, bump, 1.8, 0, 7); ctx.fill();
      } else {
        // 人形
        ctx.fillStyle = '#20303f';
        ctx.beginPath(); ctx.roundRect(-e.r*0.5, -e.r*0.2, e.r, e.r*1.2, 4); ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(0, -e.r*0.6, e.r*0.62, 0, 7); ctx.fill();
        ctx.fillStyle = '#f6e9d0';
        ctx.beginPath(); ctx.arc(0, -e.r*0.62, e.r*0.42, 0, 7); ctx.fill();
        ctx.fillStyle = '#2a1d12';
        ctx.beginPath(); ctx.arc(-e.r*0.16, -e.r*0.66, 2, 0, 7); ctx.arc(e.r*0.16, -e.r*0.66, 2, 0, 7); ctx.fill();
        if(e.ranged){
          ctx.strokeStyle = '#8b6b48'; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(e.r*0.7, bump, e.r*0.7, -1.2, 1.2); ctx.stroke();
        }
      }
      // 元素附着
      if(e.aura){
        ctx.strokeStyle = ELEMENTS[e.aura].color; ctx.lineWidth = 2;
        ctx.globalAlpha = .85; ctx.beginPath(); ctx.arc(0, 0, e.r+6, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
        const ax = 0, ay = -e.r - 16;
        ctx.fillStyle = 'rgba(6,12,22,.75)';
        ctx.beginPath(); ctx.arc(ax, ay, 7, 0, 7); ctx.fill();
        ctx.fillStyle = ELEMENTS[e.aura].color;
        ctx.font = '700 9px system-ui'; ctx.textAlign='center';
        ctx.fillText(ELEMENTS[e.aura].name, ax, ay+3); ctx.textAlign='left';
      }
      ctx.restore();
      if(e.tele > 0){
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = '#ff8a8a'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, e.r + 34, -1.1, 1.1); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // 血条
      if((e.hp < e.maxHp && !e.prop) || e.boss){
        const w = e.boss ? 120 : Math.max(30, e.r*2.4);
        const bx = x - w/2, by = y - e.r - (e.boss? 44 : 20);
        ctx.fillStyle='rgba(4,10,18,.72)'; ctx.fillRect(bx-1, by-1, w+2, e.boss?7:5);
        ctx.fillStyle = e.boss ? '#a173ff' : '#ff6b6b';
        ctx.fillRect(bx, by, w*clamp(e.hp/e.maxHp,0,1), e.boss?5:3);
        if(e.boss || e.stagger > 0){
          const sw = w, sy2 = by + (e.boss?7:6);
          ctx.fillStyle='rgba(4,10,18,.72)'; ctx.fillRect(bx-1, sy2-1, sw+2, 4);
          ctx.fillStyle='#ffd97a'; ctx.fillRect(bx, sy2, sw*(e.stagger||0), 2);
        }
        if(e.boss){
          ctx.fillStyle='#e8d8ff'; ctx.font='600 11px system-ui'; ctx.textAlign='center';
          ctx.fillText(e.name, x, by-6); ctx.textAlign='left';
        }
      }
    }

    // 投射物
    for(const p of this.projectiles){
      ctx.fillStyle = p.color; ctx.globalAlpha = .9;
      ctx.beginPath(); ctx.arc(sx(p), sy(p), 5, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = p.color; ctx.globalAlpha=.35; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(sx(p), sy(p)); ctx.lineTo(sx(p)-p.vx*0.04, sy(p)-p.vy*0.04); ctx.stroke(); ctx.globalAlpha=1;
    }

    // 特效
    for(const fx of this.effects){
      const k = clamp(fx.life/fx.max, 0, 1);
      if(fx.kind === 'ring'){
        ctx.globalAlpha = k*0.8; ctx.strokeStyle = fx.color; ctx.lineWidth = 3*k+1;
        ctx.beginPath(); ctx.arc(sx(fx), sy(fx), fx.r*(1.15-k*0.35), 0, 7); ctx.stroke(); ctx.globalAlpha=1;
      } else if(fx.kind === 'slash'){
        ctx.globalAlpha = k; ctx.strokeStyle = fx.color; ctx.lineWidth = 5*k;
        ctx.beginPath(); ctx.arc(sx(fx), sy(fx), fx.r, fx.ang-0.9, fx.ang+0.9); ctx.stroke(); ctx.globalAlpha=1;
      } else if(fx.kind === 'bolt'){
        ctx.globalAlpha = k; ctx.strokeStyle = fx.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(sx({x:fx.x}), sy({y:fx.y})); ctx.lineTo(sx({x:fx.x2}), sy({y:fx.y2})); ctx.stroke(); ctx.globalAlpha=1;
      } else if(fx.kind === 'burst'){
        const g = ctx.createRadialGradient(sx(fx),sy(fx),2,sx(fx),sy(fx),fx.r*(1.4-k*0.4));
        g.addColorStop(0, fx.color); g.addColorStop(1,'rgba(0,0,0,0)');
        ctx.globalAlpha = k*0.55; ctx.fillStyle=g;
        ctx.beginPath(); ctx.arc(sx(fx), sy(fx), fx.r*(1.4-k*0.4),0,7); ctx.fill(); ctx.globalAlpha=1;
      } else if(fx.kind === 'beam'){
        const h = 180 * k;
        const gx = ctx.createLinearGradient(sx(fx), sy(fx), sx(fx), sy(fx) - h);
        gx.addColorStop(0, 'rgba(255,233,176,.85)'); gx.addColorStop(1, 'rgba(255,233,176,0)');
        ctx.globalAlpha = k; ctx.fillStyle = gx;
        ctx.fillRect(sx(fx) - 12*k, sy(fx) - h, 24*k, h);
        ctx.globalAlpha = 1;
      } else if(fx.kind === 'spark'){
        ctx.globalAlpha = k; ctx.fillStyle = fx.color;
        ctx.beginPath(); ctx.arc(fx.x - cam.x, fx.y - cam.y, 2.4*k+1, 0, 7); ctx.fill(); ctx.globalAlpha=1;
      }
    }


  }
}
