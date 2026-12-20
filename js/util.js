// ── 工具 ─────────────────────────────────────────────────────────
export const clamp = (v,a,b)=> v<a?a:v>b?b:v;
export const lerp  = (a,b,t)=> a+(b-a)*t;
export const dist  = (a,b)=> Math.hypot(a.x-b.x, a.y-b.y);
export const rnd   = (a=1,b=0)=> b+Math.random()*(a-b);
export const randInt = (a,b)=> Math.floor(a+Math.random()*(b-a+1));
export const pick  = a => a[Math.floor(Math.random()*a.length)];
export const chance= p => Math.random() < p;
export const fmt   = n => Math.floor(n).toLocaleString('en-US');
export const $  = (s,r=document)=> r.querySelector(s);
export const $$ = (s,r=document)=> [...r.querySelectorAll(s)];
export function el(tag, cls, html){ const n=document.createElement(tag); if(cls)n.className=cls; if(html!=null)n.innerHTML=html; return n; }

// 可复现随机
export function mulberry32(seed){
  let a = seed>>>0;
  return function(){
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a>>>15, 1|a);
    t = t + Math.imul(t ^ t>>>7, 61|t) ^ t;
    return ((t ^ t>>>14)>>>0)/4294967296;
  };
}

export function toast(msg, ms=2100){
  const box = document.getElementById('toast');
  if(!box) return;
  const n = el('div','toast',msg);
  box.appendChild(n);
  setTimeout(()=>n.remove(), ms);
}

export const store = {
  get(k, d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem(k); }catch(e){} },
};

export function haptic(ms = 12){
  try{
    if(!isTouch) return;
    if(navigator && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  }catch(e){}
}

export const isTouch = (typeof matchMedia !== 'undefined' ? matchMedia('(pointer:coarse)').matches : false)
  || (typeof window !== 'undefined' && 'ontouchstart' in window)
  || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0);
export function fmtTime(s){ const m=Math.floor(s/60), ss=Math.floor(s%60); return m+':'+String(ss).padStart(2,'0'); }
