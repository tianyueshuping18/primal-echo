// 最小 DOM / Canvas 桩，用于在 Node 里跑真实游戏代码做冒烟测试
export const drawStats = { fillRect:0, arc:0, fillText:0, stroke:0, fill:0 };
function makeCtx(){
  const noop = ()=>{};
  const ctx = {
    canvas:{}, fillStyle:'', strokeStyle:'', lineWidth:1, globalAlpha:1, font:'', textAlign:'left',
    shadowColor:'', shadowBlur:0, setTransform:noop, clearRect:noop, fillRect:(...a)=>{ drawStats.fillRect++; }, strokeRect:noop,
    beginPath:noop, closePath:noop, moveTo:noop, lineTo:noop,
    arc:(...a)=>{ drawStats.arc++; }, ellipse:noop, roundRect:noop,
    fill:(...a)=>{ drawStats.fill++; }, stroke:(...a)=>{ drawStats.stroke++; }, save:noop, restore:noop, translate:noop, rotate:noop, scale:noop,
    fillText:(...a)=>{ drawStats.fillText++; }, strokeText:noop, drawImage:noop, createLinearGradient:()=>({addColorStop:noop}),
    createRadialGradient:()=>({addColorStop:noop}), measureText:()=>({width:24}), putImageData:noop,
    getImageData:()=>({data:new Uint8ClampedArray(4)}), arcTo:noop, quadraticCurveTo:noop, bezierCurveTo:noop,
    clip:noop, rect:noop, setLineDash:noop,
  };
  return ctx;
}

class Style {
  constructor(){ this._p = {}; }
  setProperty(k,v){ this._p[k] = v; this[k] = v; }
  removeProperty(k){ delete this._p[k]; delete this[k]; }
  getPropertyValue(k){ return this._p[k] ?? ''; }
}
class El {
  constructor(tag='div', id=''){
    this.tagName = tag; this.id = id; this.style = new Style(); this.dataset = {}; this.children = [];
    this._html = ''; this._listeners = {}; this.value = ''; this.disabled = false; this.title='';
    this.classList = { _s:new Set(), add(c){this._s.add(c)}, remove(c){this._s.delete(c)},
      toggle(c,v){ if(v===undefined){ this._s.has(c)?this._s.delete(c):this._s.add(c); } else { v?this._s.add(c):this._s.delete(c); } },
      contains(c){ return this._s.has(c) } };
  }
  set innerHTML(v){ this._html = String(v); }
  get innerHTML(){ return this._html; }
  set textContent(v){ this._text = String(v); }
  get textContent(){ return this._text ?? ''; }
  appendChild(c){ this.children.push(c); return c; }
  append(...cs){ cs.forEach(c=>this.children.push(c)); }
  removeChild(c){ this.children = this.children.filter(x=>x!==c); }
  remove(){}
  querySelector(sel){ this._q ||= new Map(); if(!this._q.has(sel)) this._q.set(sel, new El('div', sel)); return this._q.get(sel); }
  querySelectorAll(){ return []; }
  addEventListener(t,f){ (this._listeners[t] ||= []).push(f); }
  removeEventListener(){}
  dispatch(t, ev={}){ (this._listeners[t]||[]).forEach(f=>f(Object.assign({ preventDefault(){}, target:this, currentTarget:this }, ev))); }
  getBoundingClientRect(){ return { left:0, top:0, right:100, bottom:100, width:100, height:100 }; }
  setPointerCapture(){}
  focus(){}
  getContext(){ return this._ctx ||= makeCtx(); }
  closest(){ return null; }
}

const registry = new Map();
const doc = {
  body: new El('body'),
  documentElement: new El('html'),
  hidden: false,
  _listeners: {},
  getElementById(id){
    if(!registry.has(id)){ const e = new El('div', id); e._ctx = makeCtx(); registry.set(id, e); }
    return registry.get(id);
  },
  querySelector(s){
    if(typeof s === 'string' && s.startsWith('#')) return this.getElementById(s.slice(1));
    return this.getElementById('sel:'+s);
  },
  querySelectorAll(){ return []; },
  createElement(tag){ const e = new El(tag); e._ctx = makeCtx(); return e; },
  addEventListener(t,f){ (doc._listeners[t] ||= []).push(f); },
  removeEventListener(){},
  dispatch(t, ev={}){ (doc._listeners[t]||[]).forEach(f=>f(Object.assign({ preventDefault(){}, target:null }, ev))); },
};

const store = new Map();
const localStorage = {
  getItem:k=> store.has(k)?store.get(k):null,
  setItem:(k,v)=> store.set(k, String(v)),
  removeItem:k=> store.delete(k),
};

let rafQ = [];
globalThis.window = globalThis;
globalThis.document = doc;
globalThis.localStorage = localStorage;
globalThis.matchMedia = ()=>({ matches:false, addEventListener(){}, addListener(){} });
globalThis.requestAnimationFrame = (cb)=>{ rafQ.push(cb); return rafQ.length; };
globalThis.cancelAnimationFrame = ()=>{};
globalThis.devicePixelRatio = 2;
globalThis.innerWidth = 420;
globalThis.innerHeight = 860;
globalThis.addEventListener = (t,f)=> doc.addEventListener(t,f);
globalThis.removeEventListener = ()=>{};
globalThis.performance = globalThis.performance || { now: ()=> Date.now() };
globalThis.confirm = ()=> false;

export function stepFrame(t){
  const q = rafQ; rafQ = [];
  for(const cb of q) cb(t);
}
export function key(code, type='keydown'){
  doc.dispatch(type, { code, key:code, repeat:false });
}
export function click(id){ doc.getElementById(id).dispatch('click', {}); }
export { doc, registry, store };
