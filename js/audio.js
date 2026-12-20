// ── 程序化音效（WebAudio，无资源文件）───────────────────────────
// 分层结构：总线 → 限幅 → 输出；环境音 / 战技 / 爆发少量送混响。
// 无 AudioContext 的环境（Node 测试桩）全部静默降级，任何导出都不抛错。

const MASTER_SCALE = 0.28;                 // 沿用原有响度标定
const BUS_DEFAULT = { sfx: 1, ambient: 0.18 };

let ac = null, master = null, limiter = null, sfxBus = null, ambientBus = null;
let reverbIn = null, sfxSendBus = null, noiseBuf = null;
let enabled = true;
const busVol = Object.assign({}, BUS_DEFAULT);

let ambient = null, ambientTheme = '';      // 当前环境音图 + 最近章节主题
let shieldSeen = null;                      // 上一帧观察到的护盾量（用于分层）
let stepAt = 0, sprintAt = 0, rollAt = 0;
let shieldUpAt = 0, shieldBreakAt = 0, shieldAbsorbAt = 0, energyAt = 0;
let shieldWatch = null;

const clock = ()=> (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
const clamp01 = (v)=>{ const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0; };

function audioCtor(){
  const w = (typeof window !== 'undefined') ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
  if(!w) return null;
  return w.AudioContext || w.webkitAudioContext || null;
}

function ctx(){
  if(ac){
    if(ac.state === 'suspended' && typeof ac.resume === 'function'){ try{ ac.resume(); }catch(e){} }
    return ac;
  }
  const AC = audioCtor(); if(!AC) return null;
  try{ ac = new AC(); }catch(e){ ac = null; return null; }
  if(!ac || typeof ac.createGain !== 'function'){ ac = null; return null; }
  buildGraph();
  return ac;
}

// ── 总线 ───────────────────────────────────────
function buildGraph(){
  const a = ac;
  master = a.createGain();
  master.gain.value = enabled ? volume * MASTER_SCALE : 0;

  // 限幅：多音效叠加不爆音
  limiter = a.createDynamicsCompressor();
  limiter.threshold.value = -18; limiter.knee.value = 12; limiter.ratio.value = 4;
  limiter.attack.value = 0.004; limiter.release.value = 0.16;
  master.connect(limiter); limiter.connect(a.destination);

  sfxBus = a.createGain(); sfxBus.gain.value = busVol.sfx; sfxBus.connect(master);
  ambientBus = a.createGain(); ambientBus.gain.value = busVol.ambient; ambientBus.connect(master);

  // 程序化短脉冲响应混响：环境音与技能/爆发少量发送
  try{
    reverbIn = a.createGain(); reverbIn.gain.value = 1;
    const conv = a.createConvolver(); conv.normalize = false;
    conv.buffer = makeImpulse(a, 2.2, 3.0);
    const wet = a.createGain(); wet.gain.value = 0.85;
    reverbIn.connect(conv); conv.connect(wet); wet.connect(master);
    // 音效混响送量跟随“音效”总线百分比：音量 0 时湿声也归零
    sfxSendBus = a.createGain(); sfxSendBus.gain.value = busVol.sfx;
    sfxSendBus.connect(reverbIn);
  }catch(e){ reverbIn = null; sfxSendBus = null; }

  noiseBuf = makeNoise(a, 2);
  startShieldWatch();
}

// 2 秒白噪声，所有噪声声部复用同一 buffer（不再逐次生成）
function makeNoise(a, seconds){
  const sr = a.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * seconds));
  const buf = a.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for(let i=0;i<len;i++) d[i] = Math.random()*2 - 1;
  return buf;
}

// 衰减噪声 + 稀疏早期反射，做成“短而干”的房间感
function makeImpulse(a, seconds, decay){
  const sr = a.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * seconds));
  const buf = a.createBuffer(2, len, sr);
  for(let ch=0; ch<2; ch++){
    const d = buf.getChannelData(ch);
    for(let i=0;i<len;i++){
      const t = i / len;
      const env = Math.pow(1 - t, decay);
      d[i] = (Math.random()*2 - 1) * env * 0.5;
    }
    // 早期反射（每声道不同，形成宽度）
    for(let k=0;k<7;k++){
      const pos = Math.floor(sr * (0.011 + k * 0.009) * (ch ? 1.07 : 1));
      if(pos < len) d[pos] += (k % 2 ? -1 : 1) * (0.5 - k * 0.06);
    }
  }
  return buf;
}

export function unlockAudio(){
  ctx();
  if(ambientTheme && enabled && !ambient) setAmbient(ambientTheme, true);
}

export let volume = 0.28;

function applyVolume(){
  if(!master || !ac) return;
  const target = enabled ? volume * MASTER_SCALE : 0;
  try{
    const t = ac.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(target, t + (enabled ? 0.05 : 0.02));
  }catch(e){ master.gain.value = target; }
}

export function setAudio(on){
  enabled = !!on;
  applyVolume();
  if(!enabled){
    // 彻底静音：停掉环境音节点，保留主题以便恢复
    if(ambient){ disposeAmbient(ambient, 0.12); ambient = null; }
    return;
  }
  if(ambientTheme && !ambient) setAmbient(ambientTheme, true);
}

export function audioOn(){ return enabled; }

export function setVolume(v){
  volume = clamp01(v);
  enabled = volume > 0;
  applyVolume();
  if(!enabled && ambient){ disposeAmbient(ambient, 0.12); ambient = null; }
  else if(enabled && ambientTheme && !ambient) setAmbient(ambientTheme, true);
}
export function audioVolume(){ return volume; }

export function setBusVolume(bus, v){
  const val = clamp01(v);
  if(bus === 'sfx'){ busVol.sfx = val; if(sfxBus) sfxBus.gain.value = val; if(sfxSendBus) sfxSendBus.gain.value = val; }
  if(bus === 'ambient'){ busVol.ambient = val * 0.5; if(ambientBus) ambientBus.gain.value = busVol.ambient; }
  // 未建图时只记录，建图时套用
  if(!ac) ctx();
}

// ── 单发声音（每个声部结束即 disconnect，不在循环里 new 节点）──────
function killOnEnd(src, nodes){
  if(!src || typeof src !== 'object') return;
  src.onended = ()=>{
    for(const n of nodes){ if(n && typeof n.disconnect === 'function'){ try{ n.disconnect(); }catch(e){} } }
    try{ src.onended = null; }catch(e){}
  };
}

function tone(o = {}){
  if(!enabled) return;
  const a = ctx(); if(!a || typeof a.createOscillator !== 'function') return;
  const freq = Math.max(20, Number(o.freq) || 440);
  const dur = Math.max(0.03, Number(o.dur) || 0.12);
  const gain = Math.max(0.0002, Math.min(1, o.gain === undefined ? 0.3 : Number(o.gain)));
  const t0 = a.currentTime + Math.max(0, Number(o.delay) || 0);
  try{
    const osc = a.createOscillator(), g = a.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if(o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + Number(o.slide)), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.max(0.001, Number(o.attack) || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(sfxBus || master);
    const nodes = [osc, g];
    const send = Number(o.send) || 0;
    if(send > 0 && reverbIn){
      const s = a.createGain(); s.gain.value = Math.min(1, send);
      g.connect(s); s.connect(sfxSendBus || reverbIn); nodes.push(s);
    }
    osc.start(t0); osc.stop(t0 + dur + 0.04);
    killOnEnd(osc, nodes);
  }catch(e){}
}

function noise(o = {}){
  if(!enabled) return;
  const a = ctx(); if(!a || !noiseBuf || typeof a.createBufferSource !== 'function') return;
  const dur = Math.max(0.02, Number(o.dur) || 0.16);
  const gain = Math.max(0.0002, Math.min(1, o.gain === undefined ? 0.22 : Number(o.gain)));
  const f0 = Math.max(40, Number(o.filter) || 1200);
  const t0 = a.currentTime + Math.max(0, Number(o.delay) || 0);
  try{
    const src = a.createBufferSource(); src.buffer = noiseBuf;
    const bp = a.createBiquadFilter();
    bp.type = o.type || 'bandpass';
    bp.frequency.setValueAtTime(f0, t0);
    bp.Q.value = Number(o.q) || 1.1;
    if(o.sweep) bp.frequency.exponentialRampToValueAtTime(Math.max(40, f0 * Number(o.sweep)), t0 + dur);
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.max(0.002, Number(o.attack) || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp); bp.connect(g); g.connect(sfxBus || master);
    const nodes = [src, bp, g];
    const send = Number(o.send) || 0;
    if(send > 0 && reverbIn){
      const s = a.createGain(); s.gain.value = Math.min(1, send);
      g.connect(s); s.connect(sfxSendBus || reverbIn); nodes.push(s);
    }
    const span = Math.max(0, (noiseBuf.duration || 2) - dur - 0.02);
    src.start(t0, Math.random() * span);
    src.stop(t0 + dur + 0.03);
    killOnEnd(src, nodes);
  }catch(e){}
}

// ── 元素音色 ───────────────────────────────────
const ELEM_TONE = {
  pyro:{ f: 220, type:'sawtooth', slide: 120, noise: 900 },
  hydro:{ f: 330, type:'sine', slide: -80, noise: 2200 },
  electro:{ f: 520, type:'square', slide: 180, noise: 3200 },
  cryo:{ f: 660, type:'triangle', slide: 220, noise: 4200 },
  anemo:{ f: 440, type:'sine', slide: 260, noise: 2800 },
  geo:{ f: 140, type:'square', slide: -40, noise: 600 },
  dendro:{ f: 300, type:'triangle', slide: 90, noise: 1800 },
  none:{ f: 260, type:'triangle', slide: 60, noise: 1400 },
};

// ── 游戏状态探针（只读，用来做自动分层，不改任何游戏数据）────────
function gameRef(){
  try{
    const g = (typeof globalThis !== 'undefined') ? globalThis.__game : null;
    return (g && typeof g === 'object') ? g : null;
  }catch(e){ return null; }
}
function playerRef(){ const g = gameRef(); return (g && g.player) || null; }
function combatRef(){ const g = gameRef(); return (g && g.combat) || null; }
function readShield(){
  const c = combatRef(); if(!c) return null;
  const v = Number(c.playerShield);
  return Number.isFinite(v) ? v : 0;
}

const TILE = { WATER:0, SAND:1, GRASS:2, STONE:3, TREE:4, ROCK:5 };
const SURFACE_BY_THEME = {
  meadow:'grass', verdant:'grass', sky:'grass', aether:'stone', crag:'stone',
  frost:'stone', void:'stone', ember:'stone', storm:'sand', tide:'sand',
};
function surfaceNow(){
  const g = gameRef(), w = g && g.world, p = g && g.player;
  if(w && p && typeof w.tileAt === 'function' && w.ts){
    try{
      const t = w.tileAt(Math.floor(p.x / w.ts), Math.floor(p.y / w.ts));
      if(t === TILE.WATER) return 'water';
      if(t === TILE.SAND) return 'sand';
      if(t === TILE.STONE || t === TILE.ROCK) return 'stone';
      if(t === TILE.GRASS || t === TILE.TREE) return 'grass';
    }catch(e){}
  }
  return SURFACE_BY_THEME[ambientTheme] || 'grass';
}

// ── 分层音色块 ─────────────────────────────────
function windWhoosh({ dur=0.34, gain=0.1, f0=520, f1=1900, q=0.8, thud=0.05 } = {}){
  noise({ dur, gain, filter:f0, q, sweep: f1 / f0, attack:0.02, send:0.05 });
  noise({ dur: dur * 0.55, gain: gain * 0.5, filter:f1 * 0.7, q:1.2, sweep:0.45, delay: dur * 0.15 });
  if(thud > 0) tone({ freq:130, type:'sine', dur: dur * 0.5, gain: thud, slide:-45 });
}

// 护盾/能量都是“事件音”，给短冷却，避免自动监听与显式调用叠成双响
function shieldUpSound(){
  const t = clock(); if(t - shieldUpAt < 500) return; shieldUpAt = t;
  [660, 990, 1320].forEach((f,i)=> tone({ freq:f, type:'sine', dur:0.34, gain:0.09, delay:i*0.03, attack:0.02, send:0.14 }));
  noise({ dur:0.3, gain:0.05, filter:5200, q:0.8, sweep:0.6, send:0.1 });
  tone({ freq:110, type:'sine', dur:0.2, gain:0.05 });
}
function shieldBreakSound(){
  const t = clock(); if(t - shieldBreakAt < 420) return; shieldBreakAt = t;
  [2400, 3100, 1750].forEach((f,i)=> tone({ freq:f, type:'triangle', dur:0.28, gain:0.09, slide:-f*0.55, delay:i*0.02, send:0.18 }));
  noise({ dur:0.24, gain:0.16, filter:4200, q:1.2, sweep:0.32, send:0.12 });
  noise({ dur:0.12, gain:0.1, filter:1400, q:0.9, delay:0.01 });
  tone({ freq:150, type:'square', dur:0.16, gain:0.08, slide:-70 });
}
function shieldAbsorbSound(){
  const t = clock(); if(t - shieldAbsorbAt < 180) return; shieldAbsorbAt = t;
  tone({ freq:880, type:'sine', dur:0.12, gain:0.06, slide:220, send:0.08 });
  noise({ dur:0.1, gain:0.045, filter:3600, q:1.0 });
}
function energyFullSound(){
  const t = clock(); if(t - energyAt < 600) return; energyAt = t;
  [523, 659, 784, 1046].forEach((f,i)=> tone({ freq:f, type:'sine', dur:0.4, gain:0.1, delay:i*0.05, attack:0.01, send:0.12 }));
  tone({ freq:1568, type:'triangle', dur:0.5, gain:0.06, delay:0.18, send:0.2 });
  noise({ dur:0.4, gain:0.045, filter:6400, q:0.7, sweep:0.5, send:0.1 });
}

// 静音时也照样跟踪护盾，避免恢复音量时把旧值误判成“刚生成/刚破碎”
function startShieldWatch(){
  if(shieldWatch || typeof setInterval !== 'function') return;
  shieldWatch = setInterval(()=>{
    const sh = readShield();
    if(sh === null) return;
    if(!enabled){ shieldSeen = sh; return; }
    if(shieldSeen === null){ shieldSeen = sh; return; }
    if(sh > shieldSeen + 0.05) shieldUpSound();                 // 护盾生成 / 结晶拾取
    else if(shieldSeen > 0.02 && sh <= 0.001) shieldBreakSound(); // 破碎
    else if(sh < shieldSeen - 0.05) shieldAbsorbSound();         // 吸收一次伤害
    shieldSeen = sh;
  }, 140);
  if(shieldWatch && typeof shieldWatch.unref === 'function') shieldWatch.unref();
}

// ── 环境音：根音 + 五度 + 轻微失谐 + 慢 LFO ──────────────────────
// parts: [倍率, 波形, 增益]；detune: 各分音音分偏移；lfo: [速率Hz, 深度]
// air: [噪声中心频率, 增益, Q, (可选)滤波LFO速率, (可选)滤波LFO深度]
// sub: [速率Hz, 深度] 极低频脉冲；level: 该主题包络峰值；send: 混响送量
// 每个主题都含 1（根音）+ 1.5（五度）+ 分音轻微失谐 + 慢 LFO，只是比重与音区不同
const AMBIENT_LEVEL = 0.5;   // 总响度系数：环境音始终低于音效峰值约 10 dB
const AMBIENT_SPEC = {
  meadow:  { root:174.6, parts:[[1,'sine',0.50],[1.5,'triangle',0.16],[2,'sine',0.05]], detune:[0,3,-4], lfo:[0.05,0.10], air:[2400,0.045,0.6], level:0.34, send:0.18 },
  crag:    { root:146.8, parts:[[1,'sine',0.52],[1.5,'triangle',0.14],[0.5,'sine',0.12]], detune:[0,-5,4], lfo:[0.035,0.09], air:[320,0.09,0.8], level:0.36, send:0.20 },
  tide:    { root:130.8, parts:[[1,'sine',0.46],[1.5,'sine',0.16],[2,'triangle',0.05]], detune:[0,4,-3], lfo:[0.06,0.08], air:[900,0.10,0.9,0.085,520], level:0.34, send:0.24 },
  ember:   { root:110.0, parts:[[1,'sine',0.46],[0.5,'sine',0.30],[1.5,'triangle',0.10]], detune:[0,-6,5], lfo:[0.045,0.10], air:[130,0.15,0.7], level:0.38, send:0.16 },
  frost:   { root:196.0, parts:[[1,'sine',0.32],[1.5,'sine',0.08],[2,'triangle',0.14],[4,'sine',0.05]], detune:[0,4,-6,7], lfo:[0.03,0.08], air:[5200,0.06,1.4], level:0.32, send:0.26 },
  storm:   { root:138.6, parts:[[1,'sine',0.40],[1.5,'triangle',0.14],[0.5,'sine',0.22]], detune:[0,5,-4], lfo:[0.04,0.07], air:[700,0.09,0.9], sub:[0.42,0.26], level:0.36, send:0.20 },
  verdant: { root:164.8, parts:[[1,'sine',0.42],[1.5,'triangle',0.16],[2,'sine',0.05]], detune:[0,3,-3], lfo:[0.09,0.12], air:[1200,0.05,0.5], level:0.34, send:0.18 },
  sky:     { root:174.6, parts:[[1,'sine',0.32],[1.5,'triangle',0.10],[2,'sine',0.09],[3,'triangle',0.04]], detune:[0,5,-4,6], lfo:[0.04,0.09], air:[4000,0.06,0.7], level:0.32, send:0.26 },
  void:    { root:98.0,  parts:[[1,'sine',0.26],[0.5,'sine',0.14],[1.5,'sine',0.04]], detune:[0,-3,2], lfo:[0.02,0.05], air:[90,0.03,0.6], level:0.10, send:0.30 },
  aether:  { root:220.0, parts:[[1,'sine',0.32],[1.5,'triangle',0.12],[2,'triangle',0.14],[3,'sine',0.09],[4,'sine',0.05]], detune:[0,6,-5,9,-3], lfo:[0.07,0.10], air:[3200,0.05,0.6], level:0.40, send:0.42 },
};

function buildAmbient(theme){
  const a = ac, spec = AMBIENT_SPEC[theme] || AMBIENT_SPEC.meadow;
  const t0 = a.currentTime;
  const env = a.createGain(); env.gain.value = 0.0001;
  env.connect(ambientBus || master);
  const nodes = [env], sources = [];

  // 混响取自总线后级（post-fader）：环境音音量拉到 0 时湿声一起消失
  if(reverbIn){
    const tap = a.createGain(); tap.gain.value = spec.send || 0.2;
    (ambientBus || master).connect(tap); tap.connect(reverbIn); nodes.push(tap);
  }

  const parts = spec.parts || [[1,'sine',0.4]];
  parts.forEach(([ratio, type, amp], i)=>{
    const osc = a.createOscillator(); osc.type = type;
    osc.frequency.value = Math.max(20, spec.root * ratio);
    if(spec.detune && typeof osc.detune === 'object') osc.detune.value = spec.detune[i % spec.detune.length] || 0;
    const g = a.createGain(); g.gain.value = amp;
    osc.connect(g); g.connect(env);
    osc.start(t0); sources.push(osc); nodes.push(osc, g);
  });

  // 呼吸感（慢 LFO 轻微调制总包络）
  if(spec.lfo){
    const lfo = a.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = spec.lfo[0];
    const lg = a.createGain(); lg.gain.value = spec.lfo[1];
    lfo.connect(lg); lg.connect(env.gain);
    lfo.start(t0); sources.push(lfo); nodes.push(lfo, lg);
  }

  // 空气层（噪声 + 带通；可选慢速滤波摆动 = 浪/风）
  if(spec.air && noiseBuf){
    const src = a.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const bp = a.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = spec.air[0]; bp.Q.value = spec.air[2] || 0.8;
    const g = a.createGain(); g.gain.value = spec.air[1];
    src.connect(bp); bp.connect(g); g.connect(env);
    src.start(t0); sources.push(src); nodes.push(src, bp, g);
    if(spec.air[3]){
      const fl = a.createOscillator(); fl.type = 'sine'; fl.frequency.value = spec.air[3];
      const fg = a.createGain(); fg.gain.value = spec.air[4] || 300;
      fl.connect(fg); fg.connect(bp.frequency);
      fl.start(t0); sources.push(fl); nodes.push(fl, fg);
    }
  }

  // 极低频脉冲（雷泽的地鸣）
  if(spec.sub){
    const sub = a.createOscillator(); sub.type = 'sine';
    sub.frequency.value = Math.max(20, spec.root * 0.5);
    const sg = a.createGain(); sg.gain.value = 0.3;
    sub.connect(sg); sg.connect(env);
    sub.start(t0); sources.push(sub); nodes.push(sub, sg);
    const pl = a.createOscillator(); pl.type = 'square'; pl.frequency.value = spec.sub[0];
    const pg = a.createGain(); pg.gain.value = spec.sub[1];
    pl.connect(pg); pg.connect(sg.gain);
    pl.start(t0); sources.push(pl); nodes.push(pl, pg);
  }

  const level = Math.max(0.0002, (spec.level || 0.3) * AMBIENT_LEVEL);
  try{
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(level, t0 + 1.6);
  }catch(e){ env.gain.value = level; }

  return { theme, env, nodes, sources, disposed:false, timer:null };
}

function disposeAmbient(amb, fade = 1.1){
  if(!amb || amb.disposed) return;
  amb.disposed = true;
  const a = ac;
  if(!a){
    for(const n of amb.nodes){ if(n && typeof n.disconnect === 'function'){ try{ n.disconnect(); }catch(e){} } }
    amb.nodes.length = 0; amb.sources.length = 0;
    return;
  }
  const t = a.currentTime;
  const f = Math.max(0.05, fade);
  try{
    amb.env.gain.cancelScheduledValues(t);
    amb.env.gain.setValueAtTime(Math.max(0.0001, amb.env.gain.value || 0.0001), t);
    amb.env.gain.exponentialRampToValueAtTime(0.0001, t + f);
  }catch(e){}
  const stopAt = t + f + 0.08;
  for(const s of amb.sources){ try{ s.stop(stopAt); }catch(e){} }
  const wait = Math.max(0, (stopAt - a.currentTime) * 1000) + 160;
  amb.timer = setTimeout(()=>{
    for(const n of amb.nodes){ if(n && typeof n.disconnect === 'function'){ try{ n.disconnect(); }catch(e){} } }
    amb.nodes.length = 0; amb.sources.length = 0; amb.timer = null;
  }, wait);
}

export function setAmbient(theme, on = true){
  const want = (on !== false && theme) ? theme : '';
  if(want) ambientTheme = want; else if(on === false) ambientTheme = '';
  const a = ctx(); if(!a) return;          // 无 AudioContext：只记录主题，不出声
  if(!want){
    if(ambient){ disposeAmbient(ambient, 0.8); ambient = null; }
    return;
  }
  if(!enabled){
    if(ambient){ disposeAmbient(ambient, 0.2); ambient = null; }
    return;
  }
  if(ambient && ambient.theme === want && !ambient.disposed) return;
  if(ambient){ disposeAmbient(ambient, 1.1); ambient = null; }   // 交叉淡出，不硬切
  try{ ambient = buildAmbient(want); }catch(e){ ambient = null; }
}
export function stopAmbient(){ setAmbient('', false); }

// ── 对外音效表（名称/签名与旧版兼容，新增键只增不改）────────────
export const sfx = {
  hit(elem = 'none', crit = false){
    const t = ELEM_TONE[elem] || ELEM_TONE.none;
    const pv = 0.92 + Math.random()*0.16;     // 音高微扰，避免机关枪感
    const sh = readShield();
    // 护盾破碎时游戏会以 sfx.hit('geo') 通知：此时护盾刚归零
    if(elem === 'geo' && sh !== null && sh <= 0.001 && shieldSeen !== null && shieldSeen > 0.02) shieldBreakSound();
    if(sh !== null) shieldSeen = sh;
    noise({ dur: crit ? 0.12 : 0.08, gain: crit ? 0.28 : 0.18, filter: t.noise * pv });
    tone({ freq: (crit ? t.f*1.5 : t.f) * pv, type: t.type, dur: 0.07, gain: 0.14, slide: t.slide*0.4 });
    if(crit){ tone({ freq: t.f*2.4*pv, type:'sine', dur:0.12, gain:0.07, delay:0.01, send:0.08 }); }
  },

  skill(elem = 'none'){
    const t = ELEM_TONE[elem] || ELEM_TONE.none;
    tone({ freq: t.f*0.8, type: t.type, dur: 0.22, gain: 0.2, slide: t.slide, send: 0.16 });
    noise({ dur: 0.2, gain: 0.14, filter: t.noise, delay: 0.02, send: 0.1 });
  },

  burst(elem = 'none'){
    const t = ELEM_TONE[elem] || ELEM_TONE.none;
    tone({ freq: t.f*0.6, type:'sawtooth', dur: 0.5, gain: 0.26, slide: t.slide*1.6, send: 0.2 });
    tone({ freq: t.f*1.5, type:'triangle', dur: 0.42, gain: 0.16, slide: -t.slide*0.5, delay: 0.06, send: 0.18 });
    noise({ dur: 0.45, gain: 0.18, filter: t.noise*0.8, send: 0.12 });
    tone({ freq: Math.max(30, t.f*0.25), type:'sine', dur: 0.55, gain: 0.14, slide: -20 });
  },

  hurt(){
    tone({ freq: 160, type:'square', dur: 0.16, gain: 0.2, slide: -70 });
    noise({ dur: 0.12, gain: 0.16, filter: 700 });
  },

  bossHit(){
    tone({ freq: 110, type:'square', dur: 0.16, gain: 0.18, slide: -40 });
    noise({ dur: 0.14, gain: 0.16, filter: 420 });
    tone({ freq: 55, type:'sine', dur: 0.2, gain: 0.08, slide: -10 });
  },

  kill(){ tone({ freq: 420, type:'triangle', dur: 0.2, gain: 0.16, slide: 260 }); },

  // 木层（闷响 + 木腔）＋ 金属层（锁扣 + 泛音尾）＋ 光效和弦
  chest(){
    noise({ dur: 0.16, gain: 0.14, filter: 320, q: 0.9, sweep: 0.6 });
    tone({ freq: 120, type:'triangle', dur: 0.2, gain: 0.1, slide: -30 });
    noise({ dur: 0.09, gain: 0.1, filter: 4600, q: 1.6, delay: 0.02 });
    tone({ freq: 1320, type:'square', dur: 0.09, gain: 0.045, delay: 0.02, slide: 400, send: 0.1 });
    tone({ freq: 1980, type:'sine', dur: 0.5, gain: 0.05, delay: 0.05, send: 0.16 });
    [523, 659, 784, 1046].forEach((f,i)=> tone({ freq:f, type:'triangle', dur:0.22, gain:0.13, delay:0.10 + i*0.07, send:0.12 }));
  },

  wish(rarity = 3){
    if(rarity === 5){
      [523, 659, 784, 1046, 1318].forEach((f,i)=> tone({ freq:f, type:'sine', dur:0.5, gain:0.18, delay:i*0.09, send:0.2 }));
      // 金属泛音尾：高位分音错开衰减，带轻微失谐
      [2093, 2637, 3136, 4186].forEach((f,i)=> tone({
        freq: f * (0.998 + Math.random()*0.004), type:'sine',
        dur: 0.85 + i*0.22, gain: Math.max(0.02, 0.05 - i*0.008),
        delay: 0.3 + i*0.06, attack: 0.02, send: 0.3,
      }));
      noise({ dur: 0.5, gain: 0.07, filter: 6200, q: 0.7, sweep: 0.5, send: 0.2 });
      noise({ dur: 1.1, gain: 0.035, filter: 8800, q: 0.5, delay: 0.35, send: 0.3 });
      tone({ freq: 82, type:'sine', dur: 0.5, gain: 0.06 });
    } else if(rarity === 4){
      [440, 587, 740].forEach((f,i)=> tone({ freq:f, type:'triangle', dur:0.34, gain:0.16, delay:i*0.07, send:0.12 }));
      tone({ freq: 1760, type:'sine', dur: 0.5, gain: 0.04, delay: 0.2, send: 0.18 });
    } else {
      tone({ freq: 330, type:'sine', dur:0.2, gain:0.1 });
      tone({ freq: 1180, type:'triangle', dur:0.3, gain:0.035, delay:0.08, send:0.1 });
    }
  },

  ui(){ tone({ freq: 620, type:'sine', dur:0.06, gain:0.08 }); },
  switchChar(){ tone({ freq: 540, type:'sine', dur:0.1, gain:0.1, slide: 120 }); },
  levelup(){ [392,523,659].forEach((f,i)=> tone({ freq:f, type:'triangle', dur:0.26, gain:0.15, delay:i*0.08, send:0.1 })); },

  boss(){
    tone({ freq: 90, type:'sawtooth', dur: 0.9, gain: 0.24, slide: -30 });
    noise({ dur: 0.8, gain: 0.12, filter: 300 });
    tone({ freq: 45, type:'sine', dur: 1.1, gain: 0.1, slide: -8 });
  },

  reaction(name = ''){
    const n = String(name || '');
    const f = 500 + Math.random()*180;
    tone({ freq: f, type:'triangle', dur: 0.22, gain: 0.16, slide: 320 });
    tone({ freq: f*1.5, type:'sine', dur: 0.18, gain: 0.1, delay: 0.04 });
    if(/充能|能量/.test(n)) energyFullSound();
    else if(/闪避/.test(n)) windWhoosh({ dur:0.3, gain:0.09, f0:700, f1:2400, thud:0.04 });
    else {
      const tint = /冻结|霜|冰/.test(n) ? 'cryo' : /燃烧|火/.test(n) ? 'pyro' : /导电|雷/.test(n) ? 'electro'
        : /绽放|草|藤/.test(n) ? 'dendro' : /扩散|风/.test(n) ? 'anemo' : /岩|结晶/.test(n) ? 'geo'
        : /潮|水/.test(n) ? 'hydro' : '';
      if(tint){ const t = ELEM_TONE[tint]; noise({ dur:0.18, gain:0.08, filter: t.noise, delay:0.03 }); }
    }
  },

  stagger(){
    tone({ freq: 180, type:'square', dur: 0.35, gain: 0.2, slide: -60 });
    noise({ dur: 0.3, gain: 0.14, filter: 900 });
    tone({ freq: 70, type:'sine', dur: 0.4, gain: 0.09, slide: -20 });
  },

  // 脚步：kind 可传 'grass'|'stone'|'sand'|'water'；不传则按脚下地块/章节自动判定
  step(kind){
    const t = clock();
    if(t - stepAt < 48) return;                // 节流：不逐帧造节点
    stepAt = t;
    const p = playerRef();
    if(p && p.dashT > 0){ sfx.roll(); return; } // 冲刺/翻滚交给风声层
    const surf = kind || surfaceNow();
    const pv = 0.94 + Math.random()*0.14;
    if(surf === 'stone'){
      noise({ dur:0.05, gain:0.055, filter:1500*pv, q:1.4 });
      tone({ freq:190*pv, type:'triangle', dur:0.03, gain:0.035 });
    } else if(surf === 'sand'){
      noise({ dur:0.09, gain:0.05, filter:3200*pv, q:0.7, sweep:0.55 });
    } else if(surf === 'water'){
      noise({ dur:0.11, gain:0.06, filter:1000*pv, q:0.8, sweep:0.45 });
      tone({ freq:420*pv, type:'sine', dur:0.06, gain:0.03, slide:-120 });
    } else {
      noise({ dur:0.055, gain:0.045, filter:520*pv, q:1.0 });
      tone({ freq:95*pv, type:'sine', dur:0.04, gain:0.03 });
    }
  },

  // 冲刺/持续奔跑的风声
  sprint(){
    const t = clock();
    if(t - sprintAt < 220) return;
    sprintAt = t;
    windWhoosh({ dur:0.26, gain:0.075, f0:620, f1:1700, thud:0.02 });
  },

  // 翻滚/闪避：更重的风声 + 落地闷响
  roll(){
    const t = clock();
    if(t - rollAt < 130) return;
    rollAt = t;
    windWhoosh({ dur:0.36, gain:0.13, f0:420, f1:2200, q:0.7, thud:0.06 });
    noise({ dur:0.14, gain:0.05, filter:260, q:0.9, delay:0.16 });
  },

  // 护盾生成 / 破碎 / 吸收（也可由主循环显式调用）
  shield(){ shieldUpSound(); },
  shieldUp(){ shieldUpSound(); },
  shieldBreak(){ shieldBreakSound(); },
  shieldAbsorb(){ shieldAbsorbSound(); },

  // 能量充满提示
  energy(){ energyFullSound(); },
  energyFull(){ energyFullSound(); },
  charge(){ energyFullSound(); },
};

// 别名（语义更直白的写法）
sfx.dash = sfx.roll;
sfx.dodge = sfx.roll;
