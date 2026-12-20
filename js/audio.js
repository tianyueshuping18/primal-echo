// ── 程序化音效（WebAudio，无资源文件）───────────────────────────
let ac = null, master = null, sfxBus = null, ambientBus = null, enabled = true;

function ctx(){
  if(!ac){
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = volume;
    // 限幅器：多音效叠加时不爆音
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4;
    comp.attack.value = 0.004; comp.release.value = 0.16;
    master.connect(comp);
    comp.connect(ac.destination);
    sfxBus = ac.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
    ambientBus = ac.createGain(); ambientBus.gain.value = 0.18; ambientBus.connect(master);
  }
  if(ac.state === 'suspended') ac.resume();
  return ac;
}

export function unlockAudio(){ ctx(); }
export let volume = 0.28;
export function setAudio(on){ enabled = on; applyVolume(); }
export function setBusVolume(bus, v){
  const a = ctx(); if(!a) return;
  v = Math.max(0, Math.min(1, v));
  if(bus === 'sfx' && sfxBus) sfxBus.gain.value = v;
  if(bus === 'ambient' && ambientBus) ambientBus.gain.value = v * 0.5;
}
export function setVolume(v){ volume = Math.max(0, Math.min(1, v)); enabled = volume > 0; applyVolume(); }
export function audioVolume(){ return volume; }
function applyVolume(){ if(master) master.gain.value = enabled ? volume * 0.28 / 0.28 * 0.28 : 0; if(master && !enabled) master.gain.value = 0; }

export function audioOn(){ return enabled; }

function tone({ freq=440, type='sine', dur=0.12, gain=0.3, slide=0, delay=0, attack=0.005 }={}){
  if(!enabled) return;
  const a = ctx(); if(!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  const t0 = a.currentTime + delay;
  o.frequency.setValueAtTime(freq, t0);
  if(slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq+slide), t0+dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0+attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0+dur);
  o.connect(g); g.connect(sfxBus || master);
  o.start(t0); o.stop(t0+dur+0.02);
}

function noise({ dur=0.16, gain=0.22, filter=1200, delay=0 }={}){
  if(!enabled) return;
  const a = ctx(); if(!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for(let i=0;i<len;i++) d[i] = (Math.random()*2-1) * (1 - i/len);
  const src = a.createBufferSource(); src.buffer = buf;
  const bp = a.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value = filter; bp.Q.value = 1.1;
  const g = a.createGain(); g.gain.value = gain;
  src.connect(bp); bp.connect(g); g.connect(sfxBus || master);
  src.start(a.currentTime + delay);
}

// 各元素音色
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

// ── 环境垫底音（分章）─────────────────────────────
let ambient = null;
const AMBIENT_ROOTS = {
  meadow: 174.6, crag: 146.8, tide: 130.8, ember: 110.0, frost: 196.0,
  storm: 138.6, verdant: 164.8, sky: 174.6, void: 98.0, aether: 220.0,
};
export function setAmbient(theme, on=true){
  const a = ctx(); if(!a){ return; }
  if(ambient){ try{ ambient.forEach(o=>o.stop()); }catch(e){} ambient = null; }
  if(!on || !enabled) return;
  const root = AMBIENT_ROOTS[theme] || 174.6;
  const g = a.createGain();
  g.gain.value = 0.0;
  g.connect(ambientBus || master);
  g.gain.linearRampToValueAtTime(0.045, a.currentTime + 4);
  const oscs = [];
  [1, 1.5, 2.0].forEach((mul, i)=>{
    const o = a.createOscillator();
    o.type = i === 0 ? 'sine' : 'triangle';
    o.frequency.value = root * mul;
    const og = a.createGain();
    og.gain.value = i === 0 ? 0.6 : 0.22;
    o.connect(og); og.connect(g);
    o.start();
    oscs.push(o);
  });
  // 缓慢的呼吸感
  const lfo = a.createOscillator(); lfo.frequency.value = 0.07;
  const lg = a.createGain(); lg.gain.value = 0.02;
  lfo.connect(lg); lg.connect(g.gain); lfo.start();
  oscs.push(lfo);
  ambient = oscs;
}
export function stopAmbient(){ setAmbient('', false); }

export const sfx = {
  hit(elem='none', crit=false){
    const t = ELEM_TONE[elem] || ELEM_TONE.none;
    const pv = 0.92 + Math.random()*0.16;     // 音高微扰，避免机关枪感
    noise({ dur: crit ? 0.12 : 0.08, gain: crit ? 0.28 : 0.18, filter: t.noise * pv });
    tone({ freq: (crit? t.f*1.5 : t.f) * pv, type: t.type, dur: 0.07, gain: 0.14, slide: t.slide*0.4 });
  },
  skill(elem='none'){
    const t = ELEM_TONE[elem] || ELEM_TONE.none;
    tone({ freq: t.f*0.8, type: t.type, dur: 0.22, gain: 0.2, slide: t.slide });
    noise({ dur: 0.2, gain: 0.14, filter: t.noise, delay: 0.02 });
  },
  burst(elem='none'){
    const t = ELEM_TONE[elem] || ELEM_TONE.none;
    tone({ freq: t.f*0.6, type:'sawtooth', dur: 0.5, gain: 0.26, slide: t.slide*1.6 });
    tone({ freq: t.f*1.5, type:'triangle', dur: 0.42, gain: 0.16, slide: -t.slide*0.5, delay: 0.06 });
    noise({ dur: 0.45, gain: 0.18, filter: t.noise*0.8 });
  },
  hurt(){ tone({ freq: 160, type:'square', dur: 0.16, gain: 0.2, slide: -70 }); noise({ dur: 0.12, gain: 0.16, filter: 700 }); },
  bossHit(){
    tone({ freq: 110, type:'square', dur: 0.16, gain: 0.18, slide: -40 });
    noise({ dur: 0.14, gain: 0.16, filter: 420 });
  },
  kill(){ tone({ freq: 420, type:'triangle', dur: 0.2, gain: 0.16, slide: 260 }); },
  chest(){
    [523, 659, 784, 1046].forEach((f,i)=> tone({ freq:f, type:'triangle', dur:0.22, gain:0.16, delay:i*0.07 }));
  },
  wish(rarity=3){
    if(rarity === 5){
      [523,659,784,1046,1318].forEach((f,i)=> tone({ freq:f, type:'sine', dur:0.5, gain:0.2, delay:i*0.09 }));
      noise({ dur: 0.5, gain: 0.1, filter: 5000 });
    } else if(rarity === 4){
      [440,587,740].forEach((f,i)=> tone({ freq:f, type:'triangle', dur:0.34, gain:0.16, delay:i*0.07 }));
    } else {
      tone({ freq: 330, type:'sine', dur:0.2, gain:0.1 });
    }
  },
  ui(){ tone({ freq: 620, type:'sine', dur:0.06, gain:0.08 }); },
  switchChar(){ tone({ freq: 540, type:'sine', dur:0.1, gain:0.1, slide: 120 }); },
  levelup(){ [392,523,659].forEach((f,i)=> tone({ freq:f, type:'triangle', dur:0.26, gain:0.15, delay:i*0.08 })); },
  boss(){ tone({ freq: 90, type:'sawtooth', dur: 0.9, gain: 0.24, slide: -30 }); noise({ dur: 0.8, gain: 0.12, filter: 300 }); },
  reaction(name=''){
    const f = 500 + Math.random()*180;
    tone({ freq: f, type:'triangle', dur: 0.22, gain: 0.16, slide: 320 });
    tone({ freq: f*1.5, type:'sine', dur: 0.18, gain: 0.1, delay: 0.04 });
  },
  stagger(){
    tone({ freq: 180, type:'square', dur: 0.35, gain: 0.2, slide: -60 });
    noise({ dur: 0.3, gain: 0.14, filter: 900 });
  },
  step(){ if(Math.random()<0.5) noise({ dur: 0.05, gain: 0.05, filter: 380 }); },
};
