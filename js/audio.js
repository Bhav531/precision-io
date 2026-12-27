// All sound is synthesised, so there is nothing to download.
let ctx, master, music, noiseBuf, on = true, tune = 0;
try { on = localStorage.getItem('pio.sound') !== 'off'; } catch { /* storage blocked */ }

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = on ? .7 : 0;
  const comp = ctx.createDynamicsCompressor(); master.connect(comp).connect(ctx.destination);
  music = ctx.createGain(); music.gain.value = .16;
  const echo = ctx.createDelay(1), fb = ctx.createGain(); echo.delayTime.value = .33; fb.gain.value = .28;
  music.connect(master); music.connect(echo); echo.connect(fb).connect(echo); fb.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  next = ctx.currentTime + .1; setInterval(sequence, 90);
}
export const soundOn = () => on;
export function toggleSound() {
  on = !on; try { localStorage.setItem('pio.sound', on ? 'on' : 'off'); } catch { /* storage blocked */ }
  if (ctx) master.gain.setTargetAtTime(on ? .7 : 0, ctx.currentTime, .03);
  return on;
}

function tone(f, dur, { type = 'sine', vol = .3, to = f, delay = 0, attack = .004, out = master } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + .02);
}
function hiss(dur, { f = 1200, to = f, q = 1, vol = .3, delay = 0, type = 'bandpass', attack = .005 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true; b.type = type; b.Q.value = q;
  b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
  s.connect(b).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + dur + .02);
}
const vary = () => 1 + (Math.random() - .5) * .08;

export const sfx = {
  tap: () => tone(620 * vary(), .06, { type: 'triangle', vol: .18 }),
  tick: (k = 0) => { tone((900 + k * 700) * vary(), .025, { type: 'square', vol: .035 }); hiss(.02, { f: 4200, vol: .06 }); },
  whoosh: () => hiss(.5, { f: 300, to: 1500, q: .8, vol: .16, attack: .18 }),
  slice: () => { hiss(.16, { f: 5200, to: 900, q: 1.4, vol: .5 }); tone(1500, .12, { type: 'triangle', to: 300, vol: .12 }); hiss(.07, { f: 500, vol: .5, delay: .09 }); },
  thud: (v = 1) => { tone(150 * vary(), .18, { to: 48, vol: .5 * v }); hiss(.08, { f: 380, vol: .3 * v }); },
  clack: (v = 1) => { tone(420 * vary(), .07, { type: 'triangle', to: 190, vol: .3 * v }); hiss(.03, { f: 2400, vol: .25 * v }); },
  bounce: (v = 1) => { tone(125 * vary(), .16, { to: 62, vol: .55 * v }); hiss(.04, { f: 900, vol: .12 * v }); },
  rim: () => { tone(540 * vary(), .4, { type: 'triangle', vol: .16 }); tone(1130, .25, { type: 'triangle', vol: .07 }); },
  swish: () => hiss(.32, { f: 3600, to: 1300, q: .7, vol: .45, attack: .03 }),
  twang: () => { tone(240, .28, { type: 'sawtooth', to: 120, vol: .16 }); hiss(.2, { f: 1800, to: 700, vol: .2 }); },
  chime: (i = 0) => { const f = 523.25 * Math.pow(2, [0, 2, 4, 7, 9, 12, 14, 16, 19, 21][Math.min(9, i)] / 12); tone(f, .5, { type: 'triangle', vol: .24 }); tone(f * 2, .35, { vol: .08 }); },
  bell: () => { for (const [m, v] of [[1, .4], [2.01, .2], [2.76, .14], [5.4, .06]]) tone(196 * m, 2.2, { vol: v }); },
  quack: () => { tone(520, .1, { type: 'sawtooth', to: 340, vol: .16 }); tone(500, .12, { type: 'sawtooth', to: 300, vol: .16, delay: .13 }); },
  boom: () => { tone(110, .9, { to: 28, vol: .8 }); hiss(1, { f: 900, to: 90, q: .5, vol: .7, type: 'lowpass' }); },
  splash: () => hiss(.4, { f: 1500, to: 500, q: .6, vol: .3 }),
  win: () => [0, 4, 7, 12].forEach((n, i) => tone(523.25 * Math.pow(2, n / 12), .5, { type: 'triangle', vol: .22, delay: i * .075 })),
  good: () => [0, 7].forEach((n, i) => tone(523.25 * Math.pow(2, n / 12), .35, { type: 'triangle', vol: .2, delay: i * .08 })),
  bad: () => { tone(220, .28, { type: 'triangle', to: 150, vol: .24 }); tone(165, .4, { type: 'triangle', to: 105, vol: .22, delay: .16 }); },
  cheer: () => { for (let i = 0; i < 9; i++) tone(480 + Math.random() * 520, .22, { type: 'triangle', to: 700 + Math.random() * 500, vol: .035, delay: Math.random() * .35 }); hiss(.9, { f: 1500, to: 2100, q: .5, vol: .1, attack: .2 }); },
};

// A held sound whose pitch and level follow the action: pouring, engine, thruster, sand.
const running = new Set();
export function stopLoops() { for (const l of [...running]) l.stop(); }
export function loop(kind) {
  if (!ctx) return { set() {}, stop() {} };
  const g = ctx.createGain(); g.gain.value = 0; g.connect(master);
  let src, filt;
  if (kind === 'engine') {
    src = ctx.createOscillator(); src.type = 'sawtooth'; src.frequency.value = 55;
    filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420; src.connect(filt).connect(g);
  } else {
    src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    filt = ctx.createBiquadFilter(); filt.type = kind === 'thrust' ? 'lowpass' : 'bandpass'; filt.frequency.value = 600; src.connect(filt).connect(g);
  }
  src.start();
  const it = {
    set(vol, f) { const t = ctx.currentTime; g.gain.setTargetAtTime(vol, t, .04); if (f) (kind === 'engine' ? src : filt).frequency.setTargetAtTime(f, t, .05); },
    stop() { running.delete(it); g.gain.setTargetAtTime(0, ctx.currentTime, .05); try { src.stop(ctx.currentTime + .4); } catch { /* already stopped */ } },
  };
  running.add(it); return it;
}

// Music: a soft plucked pattern. The chords move from bright to dusky as the day passes.
const SETS = [
  [[0, 4, 7, 11], [5, 9, 12, 16], [9, 12, 16, 19], [7, 11, 14, 17]],
  [[0, 7, 9, 14], [-3, 4, 7, 12], [5, 9, 12, 14], [7, 9, 14, 17]],
  [[-3, 0, 4, 7], [-7, 0, 5, 9], [-5, 2, 7, 11], [-3, 4, 7, 12]],
];
const PAT = [0, 2, 1, 3, 2, 1, 3, 2];
let next = 0, beat = 0;
export const setMood = i => { tune = i; };
export const musicLevel = v => { if (ctx) music.gain.setTargetAtTime(v, ctx.currentTime, .4); };
function sequence() {
  if (!ctx || ctx.state !== 'running') return;
  if (next < ctx.currentTime - .5) next = ctx.currentTime + .05;
  while (next < ctx.currentTime + .25) {
    const chord = SETS[tune][(beat >> 3) % 4], n = chord[PAT[beat % 8]], d = next - ctx.currentTime;
    if (beat % 8 !== 5 || (beat >> 3) % 2) tone(261.63 * Math.pow(2, n / 12), .5, { type: 'triangle', vol: .5, delay: d, out: music });
    if (beat % 8 === 0) tone(65.4 * Math.pow(2, chord[0] / 12), 1.5, { vol: .9, delay: d, out: music, attack: .02 });
    next += .27; beat++;
  }
}
