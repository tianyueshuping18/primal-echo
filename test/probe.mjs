import './harness.mjs';
try {
  await import('../js/main.js');
  console.log('boot ok');
} catch(e){ console.log('BOOT ERR:', e.message); console.log((e.stack||'').split('\n').slice(0,8).join('\n')); }
