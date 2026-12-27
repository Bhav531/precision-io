// Engine basics: renderer, loop, tweens, camera rig, shake, hit-stop, pointer input.
import * as THREE from 'three';

export const canvas = document.getElementById('view');
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 700);

// ---------------------------------------------------------------- maths
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export function rng(seed) {
  let s = seed >>> 0;
  const f = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (a, b) => a + (b - a) * f();
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  f.sign = () => (f() < .5 ? -1 : 1);
  return f;
}

// Error to points: 0 error = 1000, one `scale` of error = about 370.
export const curve = (err, scale, power = 1.15) => Math.round(1000 * Math.exp(-Math.pow(Math.abs(err) / scale, power)));

// ---------------------------------------------------------------- tweens (real time)
export const ease = {
  linear: t => t,
  in: t => t * t * t,
  out: t => 1 - Math.pow(1 - t, 3),
  io: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  bounce: t => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375;
    return n * (t -= 2.625 / d) * t + .984375;
  },
};
let tweens = [];
export function tween(dur, fn, e = ease.out) {
  return new Promise(res => { fn(e(0), 0); tweens.push({ t: 0, dur, fn, e, res }); });
}
export const wait = s => tween(s, () => {}, ease.linear);
let updaters = new Set();
export function onUpdate(fn) { updaters.add(fn); return () => updaters.delete(fn); }
const always = [];
export const onAlways = fn => always.push(fn);
// Dropping the tweens leaves their promises unresolved, which ends any stage script waiting on them.
export function clearStage() { tweens = []; updaters = new Set(); handlers = {}; timeScale = 1; stop = 0; }

// ---------------------------------------------------------------- feel
let trauma = 0, stop = 0, timeScale = 1, fovKick = 0;
export function shake(a) { trauma = Math.min(1, trauma + a * (reduced ? .15 : 1)); }
export function hitStop(ms, scale = .05) { stop = Math.max(stop, ms / 1000); timeScale = Math.min(timeScale, scale); }
export function kick(deg) { if (!reduced) fovKick = Math.min(9, fovKick + deg); }

// ---------------------------------------------------------------- camera rig
// A frame says what must stay visible: a box `w` by `h` around `at`, seen from `dir`.
export const rig = { pos: V(0, 60, 120), look: V(0, 0, 0), fov: 40, frame: null };
const size = { w: 1, h: 1, aspect: 1 };
export { size };
export function solveFrame(f) {
  const half = Math.tan(THREE.MathUtils.degToRad((f.fov || 40) / 2));
  const top = f.pad ?? .16;                       // share of the screen kept free for the task card
  const dist = Math.max(f.h / 2 / half / (1 - top), f.w / 2 / (half * size.aspect));
  const dir = V(...f.dir).normalize();
  const look = V(...f.at), pos = look.clone().addScaledVector(dir, dist);
  const up = V(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
  if (!Number.isFinite(up.x) || up.lengthSq() < .5) up.set(0, 0, -1);
  const lift = Math.tan(THREE.MathUtils.degToRad((f.fov || 40) / 2)) * dist * top * .5;
  look.addScaledVector(up, lift); pos.addScaledVector(up, lift);
  if (f.group) { f.group.localToWorld(look); f.group.localToWorld(pos); }
  return { pos, look, fov: f.fov || 40 };
}
export function setFrame(f) { rig.frame = f; Object.assign(rig, solveFrame(f)); }
export async function flyTo(f, dur = 2.2, arc = .28) {
  const a = { pos: rig.pos.clone(), look: rig.look.clone(), fov: rig.fov }, b = solveFrame(f);
  const far = a.pos.distanceTo(b.pos), lift = Math.min(26, far * arc);
  rig.frame = null;
  await tween(reduced ? .01 : dur, k => {
    rig.pos.lerpVectors(a.pos, b.pos, k); rig.pos.y += Math.sin(Math.PI * k) * lift;
    rig.look.lerpVectors(a.look, b.look, ease.io(clamp(k * 1.15)));
    rig.fov = lerp(a.fov, b.fov, k);
  }, ease.io);
  rig.frame = f; Object.assign(rig, solveFrame(f));
}

// ---------------------------------------------------------------- pointer
let handlers = {};
export const input = { on(h) { handlers = h; }, off() { handlers = {}; }, down: false, x: 0, y: 0 };
const ndc = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * 2 - 1, y: 1 - (e.clientY - r.top) / r.height * 2, px: e.clientX - r.left, py: e.clientY - r.top }; };
let pid = null;
canvas.addEventListener('pointerdown', e => {
  if ((pid !== null && !e.isPrimary) || e.button > 0) return;      // a new first finger means the old one was lost
  pid = e.pointerId; try { canvas.setPointerCapture(pid); } catch { /* synthetic events */ }
  const p = ndc(e); input.down = true; input.x = p.x; input.y = p.y; handlers.down?.(p); e.preventDefault();
});
canvas.addEventListener('pointermove', e => {
  if (pid !== null && e.pointerId !== pid) return;
  const p = ndc(e); input.x = p.x; input.y = p.y; handlers.move?.(p, input.down);
});
const lift = e => { if (e.pointerId !== pid) return; pid = null; input.down = false; const p = ndc(e); handlers.up?.(p); };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
addEventListener('blur', () => { if (input.down) { pid = null; input.down = false; handlers.up?.({ x: input.x, y: input.y, px: 0, py: 0 }); } keyDown = false; });
let keyDown = false;
const isKey = e => (e.code === 'Space' || e.code === 'Enter') && !/^(BUTTON|INPUT|A)$/.test(document.activeElement?.tagName || '');
addEventListener('keydown', e => { if (!isKey(e)) return; e.preventDefault(); if (e.repeat || keyDown) return; keyDown = true; if (handlers.keys !== false) handlers.down?.({ x: input.x, y: input.y, key: true }); });
addEventListener('keyup', e => { if ((e.code !== 'Space' && e.code !== 'Enter') || !keyDown) return; keyDown = false; if (handlers.keys !== false) handlers.up?.({ x: input.x, y: input.y, key: true }); });
canvas.addEventListener('contextmenu', e => e.preventDefault());

const caster = new THREE.Raycaster();
export function rayAt(p) { camera.updateMatrixWorld(); caster.setFromCamera(p, camera); return caster.ray.clone(); }
export function rayPlane(p, normal, point) {       // world space
  const r = rayAt(p), pl = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point);
  return r.intersectPlane(pl, V());
}
export function toScreen(v) {
  const q = v.clone().project(camera);
  return { x: (q.x + 1) / 2 * size.w, y: (1 - q.y) / 2 * size.h, ok: q.z < 1 };
}

// ---------------------------------------------------------------- sizing and quality
let dpr = Math.min(devicePixelRatio || 1, 1.5);
export function resize() {
  size.w = innerWidth || 1; size.h = innerHeight || 1; size.aspect = size.w / size.h;
  renderer.setPixelRatio(dpr); renderer.setSize(size.w, size.h, false);
  camera.aspect = size.aspect; if (camera.view?.enabled) camera.setViewOffset(size.w, size.h, 0, slide, size.w, size.h); camera.updateProjectionMatrix();
  if (rig.frame) Object.assign(rig, solveFrame(rig.frame));
}
addEventListener('resize', resize);
// Slow machine: lower the resolution one step. If that does not speed it up, the limit is elsewhere, so undo it.
let slow = 0, seen = 0, trial = null, settled = false;
function watchSpeed(dt) {
  if (settled || document.hidden || dt > .4) return;
  seen++; slow = seen === 1 ? dt : lerp(slow, dt, .04); if (seen < 100) return;
  if (trial) { if (slow > trial.slow * .9) { dpr = trial.dpr; settled = true; return resize(); } trial = null; }
  if (slow > 1 / 45 && dpr > .75) { trial = { slow, dpr }; dpr = dpr > 1 ? 1 : .75; seen = 0; resize(); }
}

// ---------------------------------------------------------------- loop
export const clock = { t: 0 };
const noise = (t, s) => { const x = Math.sin(t * 12.9898 + s * 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
export function step(dt) {
  if (stop > 0) { stop -= dt; if (stop <= 0) timeScale = 1; }
  const gdt = dt * timeScale;
  clock.t += dt;
  for (const u of [...updaters]) u(gdt, clock.t);
  const live = tweens; tweens = [];
  for (const w of live) { w.t += dt; const k = Math.min(1, w.t / w.dur); w.fn(w.e(k), k); if (k < 1) tweens.push(w); else w.res(); }
  for (const a of always) a(dt, clock.t);
  camera.position.copy(rig.pos); camera.up.set(0, 1, 0);
  if (Math.abs(rig.pos.x - rig.look.x) + Math.abs(rig.pos.z - rig.look.z) < .02) camera.up.set(0, 0, -1);
  camera.lookAt(rig.look);
  if (trauma > 0) {
    trauma = Math.max(0, trauma - 1.5 * dt); const s = trauma * trauma, f = clock.t * 30;
    camera.position.x += .4 * s * noise(f, 1); camera.position.y += .4 * s * noise(f, 2); camera.rotateZ(.05 * s * noise(f, 3));
  }
  fovKick *= Math.exp(-dt / .18);
  const fov = rig.fov + fovKick;
  if (Math.abs(camera.fov - fov) > .005) { camera.fov = fov; camera.updateProjectionMatrix(); }
}
// Slides the picture up so a panel at the bottom does not cover the action.
let slide = 0, slideTo = 0;
export function setLift(px) { slideTo = px; }
onAlways(dt => {
  if (Math.abs(slide - slideTo) < .4 && slide === slideTo) return;
  slide = Math.abs(slide - slideTo) < .4 ? slideTo : damp(slide, slideTo, 9, dt);
  if (slide) camera.setViewOffset(size.w, size.h, 0, slide, size.w, size.h); else camera.clearViewOffset();
});
let last = 0, manual = false;
export function start() {
  resize();
  renderer.setAnimationLoop(now => {
    const raw = (now - last) / 1000; last = now;
    if (manual) return;
    watchSpeed(raw);
    step(clamp(raw, 0, .05)); renderer.render(scene, camera);
  });
}
// Test hook: run the game faster than real time through the same code path.
export async function advance(sec, dt = 1 / 60) {
  manual = true;
  for (let t = 0; t < sec; t += dt) { step(dt); await null; await null; await null; await null; }
  renderer.render(scene, camera); manual = false;
}
