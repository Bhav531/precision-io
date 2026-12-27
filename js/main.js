// Game flow: home, the tour, results, friend challenges.
import * as THREE from 'three';
import * as core from './core.js';
import { V, tween, ease, wait, onUpdate, onAlways, clearStage, rig, setFrame, flyTo, toScreen, rayPlane, input, lerp, clamp, rng, size } from './core.js';
import * as W from './world.js';
import { stations, setSky, sky, react, burst } from './world.js';
import { sfx, unlock, toggleSound, soundOn, setMood, musicLevel, stopLoops } from './audio.js';
import { setA } from './stages-a.js';
import { setB } from './stages-b.js';

export const STOPS = [...setA, ...setB];
const PUBLIC_URL = 'https://bhav531.github.io/precision-io/';      // challenge links point here when the game is embedded in another page
const $ = id => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
// Stops are scored 0-1000 inside, always in steps of 10, and shown out of 10: 860 is 8.6. A tour's score is the average.
const tenth = s => Math.round(s / 10) * 10;
const out = s => { const t = tenth(s); return t >= 1000 ? '10' : (t / 100).toFixed(1); };
const avgOf = a => (a.length ? sum(a) / a.length : 0);
const gapOf = d => (Math.abs(d) < 5 ? 'a hair' : out(Math.abs(d)));
const grade = s => (s >= 850 ? 'good' : s >= 600 ? 'ok' : 'bad');
const word = s => (s >= 950 ? 'Flawless' : s >= 850 ? 'Sharp' : s >= 700 ? 'Close' : s >= 450 ? 'Rough' : 'Way off');
const RANKS = [[950, 'Human laser'], [900, 'Watchmaker'], [830, 'Surgeon'], [740, 'Steady hand'], [620, 'Good eye'], [480, 'Eyeballer'], [320, 'Wobbly'], [0, 'Butterfingers']];
const rankOf = a => RANKS.find(r => tenth(a) >= r[0]);
const COLORS = ['#e5262b', '#1f74d8', '#0a8a5f', '#8a4fd0'];

// ---------------------------------------------------------------- saved on this device only
const mem = {};                                    // keeps things for this visit when storage is blocked
const store = {
  get(k, d) { if (k in mem) return mem[k] ?? d; try { return JSON.parse(localStorage.getItem('pio.' + k)) ?? d; } catch { return d; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem('pio.' + k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
const today = (d = new Date()) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

// ---------------------------------------------------------------- challenge links: #vs-<seed>-<scores>-<name>
const B32 = '0123456789abcdefghijklmnopqrstuv';
const pack = a => a.map(s => B32[s >> 5] + B32[s & 31]).join('');
export function readDare(hash) {
  const m = /^#vs-([0-9a-z]{1,7})-([0-9a-v]{20})(?:-([A-Za-z0-9]{1,12}))?$/.exec(hash || ''); if (!m) return null;
  const scores = m[2].match(/../g).map(p => tenth(B32.indexOf(p[0]) * 32 + B32.indexOf(p[1])));
  return scores.some(s => s > 1000) ? null : { seed: parseInt(m[1], 36), scores, avg: scores.reduce((a, b) => a + b, 0) / 10, name: m[3] || 'Your friend' };
}
const cleanName = s => s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
let dare = readDare(location.hash);
addEventListener('hashchange', () => { dare = readDare(location.hash); if (document.body.dataset.screen === 'home') home(); });

// ---------------------------------------------------------------- small interface pieces
let gestureOn = false;
function gesture(kind) { gestureOn = !!kind; $('gesture').className = kind || ''; show('gesture', !!kind); }
core.canvas.addEventListener('pointerdown', () => { if (gestureOn) gesture(null); unlock(); });
addEventListener('keydown', () => { if (gestureOn) gesture(null); unlock(); });
let tipTimer; function tip(t) { $('tip').textContent = t; show('tip'); clearTimeout(tipTimer); tipTimer = setTimeout(() => show('tip', false), 2200); }
const pops = new Set();
function pop(at, text, score, life = 1.6) {
  const el = document.createElement('div'); el.className = 'pop' + (score === null || score === undefined ? '' : ' ' + grade(score)); el.textContent = text; $('pops').append(el); pops.add({ el, at, life, t: 0 });
}
onAlways(dt => {
  for (const p of pops) {
    p.t += dt; if (p.t > p.life) { p.el.remove(); pops.delete(p); continue; }
    const q = toScreen(p.at), k = ease.back(clamp(p.t / .28)), out = clamp((p.life - p.t) / .2), w = p.el.offsetWidth / 2, x = clamp(q.x, w + 8, size.w - w - 8), y = clamp(q.y, 150, size.h - 40);
    p.el.style.transform = `translate(${x}px,${y - (1 - out) * 14}px) translate(-50%,-100%) scale(${Math.max(.01, k)})`; p.el.style.opacity = q.ok ? out : 0;
  }
});
function mark(list, n, last) { $('pips').replaceChildren(...Array.from({ length: n }, (_, i) => { const d = document.createElement('i'); if (i < list.length) d.className = grade(list[i]); return d; })); if (last >= 950) sfx.win(); else if (last >= 850) sfx.good(); else if (last < 350) sfx.bad(); }
function note(text, dir, n) {
  const el = $('note'); show('note', !!text); el.className = dir || ''; if (!text) return; const t = document.createElement('span'); t.textContent = text; el.replaceChildren(t);
  if (dir) { const s = document.createElement('span'); s.innerHTML = '<svg viewBox="0 0 22 18"><path d="M0 5.500h11V0l11 9-11 9v-5.500H0z"/></svg>'.repeat(n); s.style.display = 'flex'; el.append(s); el.setAttribute('aria-label', `${text}, blowing ${dir}`); }
}
function gauge(name, v) { show('gauge', !!name); if (!name) return; $('gauge').querySelector('b').textContent = name; $('gauge').querySelector('u').style.transform = `scaleX(${v})`; $('gauge').classList.toggle('low', v < .25); }
function meter(m) {                                  // sliding timing bar: `at` and `box` run 0 to 1 along it
  show('meter', !!m); if (!m) return; const el = $('meter'), [box, pin] = el.children;
  box.style.width = m.width * 100 + '%'; box.style.left = (m.box - m.width / 2) * 100 + '%'; pin.style.left = m.at * 100 + '%'; el.className = m.end || '';
}
function cutLine(a, b) { const l = $('cut'); l.style.visibility = a ? 'visible' : 'hidden'; if (a) for (const [k, v] of Object.entries({ x1: (a.x + 1) / 2 * size.w, y1: (1 - a.y) / 2 * size.h, x2: (b.x + 1) / 2 * size.w, y2: (1 - b.y) / 2 * size.h })) l.setAttribute(k, v); }
function setTask(text, how) { $('task').textContent = text; if (how) $('how').textContent = how; const c = $('card'); c.classList.remove('in'); void c.offsetWidth; c.classList.add('in'); }
function reel(scores) { $('total').textContent = scores.length ? out(avgOf(scores)) : '–'; $('reel').style.width = scores.length * 10 + '%'; $('reel').replaceChildren(...scores.map(s => { const e = document.createElement('span'); e.textContent = out(s); if (s >= 950) e.className = 'top'; return e; })); }
const click = (...ids) => new Promise(res => { for (const id of ids) $(id).onclick = () => { sfx.tap(); res(id); }; });
function soundIcon() { const on = soundOn(); $('sound').innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/>' + (on ? '<path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/>' : '<path d="M16 9.500l5 5M21 9.500l-5 5"/>') + '</svg>'; $('sound').setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on'); }
$('sound').onclick = () => { unlock(); toggleSound(); soundIcon(); }; soundIcon();

function screen(name) {
  document.body.dataset.screen = name;
  core.setLift(0); for (const id of ['loading', 'home', 'players', 'stops', 'hud', 'pass', 'result', 'final', 'gesture', 'tip', 'note', 'gauge', 'meter']) show(id, id === name);
  show('tools', name === 'home' || name === 'hud'); show('quit', name === 'hud'); cutLine(null);
}

// ---------------------------------------------------------------- one attempt at one stop
let root = null, cleanup = null; const shared = new Set();
function strip() {
  cleanup?.(); cleanup = null; stopLoops(); if (!root) return;
  root.traverse(o => { if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose(); }); root.removeFromParent(); root = null;
  for (const p of pops) p.el.remove(); pops.clear();
}
const angle = (a, b, k) => { let d = (b - a) % 6.28319; if (d > Math.PI) d -= 6.28319; if (d < -Math.PI) d += 6.28319; return a + d * k; };
async function travel(st, dur) {
  const s = stations[st.place], from = { ...sky }, az = s.yaw + st.az, span = st.frame.span || 14;
  setMood(st.day < 1.5 ? 0 : st.day < 2.9 ? 1 : 2); if (dur > 1) sfx.whoosh();
  await Promise.all([flyTo({ ...st.frame, group: s.group }, dur), tween(dur, k => setSky({ day: lerp(from.day, st.day, k), az: angle(from.az, az, k), at: { x: lerp(from.x, s.x, k), y: lerp(from.y, s.y, k), z: lerp(from.z, s.z, k) }, span: k > .8 ? span : Math.max(span, 40) }), ease.io)]);
}
function context(st, seed) {
  const S = stations[st.place]; root = new THREE.Group(); S.group.add(root); const inv = new THREE.Matrix4();
  const c = {
    S, r: rng(seed), add: o => (root?.add(o), o), remove: o => o.removeFromParent(), world: v => S.group.localToWorld(v.clone()),
    view: o => ({ ...st.frame, ...o, group: S.group }), task: t => setTask(t), tip, note, gauge, meter, line: cutLine, clean: f => { cleanup = f; },
    hit(p, n, at) { const nw = n.clone().transformDirection(S.group.matrixWorld), h = rayPlane(p, nw, S.group.localToWorld(at.clone())); return h && h.applyMatrix4(inv.copy(S.group.matrixWorld).invert()); },
    pop: (at, text, s, life) => { pop(S.group.localToWorld(at.clone()), text, s, life); if (s >= 850) react(st.place, .5, 1); else if (s !== null && s < 350) react(st.place, -1, 1); },
    mark, squash: (o, k) => { const b = o.scale.clone(); tween(.32, e => { const y = lerp(k, 1, e), x = 1 / Math.sqrt(y); o.scale.set(b.x * x, b.y * y, b.z * x); }, ease.back); },
  };
  return c;
}
async function attempt(i, seed) {
  strip(); const st = STOPS[i]; show('result', false); note(''); gauge(); meter(); mark([], 0); setTask(st.task, st.how); gesture(st.icon);
  const res = await st.play(context(st, seed * 31 + i * 7919)); input.off(); gesture(null); note(''); gauge(); meter(); return { score: tenth(clamp(res.score, 0, 1000)), note: res.note };
}

// ---------------------------------------------------------------- result of a stop
async function reveal(score, text, { rival, versus, again, next }) {
  $('word').textContent = word(score); $('detail').textContent = text; $('points').textContent = '0.0'; show('versus', !!versus); $('versus').textContent = versus || '';
  $('again').textContent = again || 'Do-over'; show('again', !!again); $('next').textContent = next;
  const sc = $('scale'); sc.replaceChildren(...Array.from({ length: 11 }, (_, k) => { const b = document.createElement('b'); b.textContent = k; b.style.left = k * 220 + 'px'; return b; }));
  if (rival) { const e = document.createElement('em'); e.textContent = rival.name; e.style.left = rival.score * 2.2 + 'px'; sc.append(e); }
  show('result'); core.setLift($('result').offsetHeight * (size.aspect < 1 ? .4 : .3)); $('again').onclick = $('next').onclick = null;
  const choice = wait(.35).then(() => click('again', 'next')).then(id => { core.setLift(0); return id; });      // the wait stops accidental taps
  $('next').focus({ preventScroll: true });
  let n = 0; tween(.5 + score / 1000, k => { const v = score * k; $('points').textContent = out(v); sc.style.transform = `translateX(${-v * 2.2}px)`; const q = Math.floor(v / 40); if (q !== n) { n = q; sfx.tick(v / 1000); } }, ease.io).then(() => {
    if (score >= 850) { sfx.win(); sfx.cheer(); react('*', score >= 950 ? 1 : .6, 2.6); const f = rig.look.clone(); for (const s of [-1, 1]) burst(f.clone().add(V(s * 1.5, 1.6, 0)), { n: score >= 950 ? 40 : 18, speed: 3, up: 3.4, size: .09 }); } else if (score < 450) react('*', -1, 2);
  });
  return choice;
}

// ---------------------------------------------------------------- the tour
async function tour({ players, seed, rival = null, from = 0, daily = true }) {
  const solo = players.length === 1; let spare = players.map(p => p.spare ?? 1); const best = [...store.get('stops', [])];
  screen('hud'); musicLevel(.12); $('card').hidden = false;
  for (let i = from; i < STOPS.length; i++) {
    const st = STOPS[i]; strip(); setTask(st.task, st.how); show('card'); mark([], 0); show('result', false); reel(players[0].scores); await travel(st, i === from ? 2.9 : st.place === STOPS[i - 1].place ? 1 : 2.3);
    for (let p = 0; p < players.length; p++) {
      const pl = players[p]; $('total').style.background = pl.color || ''; reel(pl.scores);
      if (!solo) { strip(); show('card', false); $('passname').textContent = `${pl.name}, you’re up`; $('passtext').textContent = i || p ? `Pass the phone over. ${standings(players)}` : 'You go first. Everyone gets the same challenge.'; show('pass'); await click('passgo'); show('pass', false); show('card'); setFrame({ ...st.frame, group: stations[st.place].group }); }
      for (;;) {
        const r = await attempt(i, seed), rs = rival?.scores[i], old = solo ? best[i] : undefined; let versus = '';
        if (rs !== undefined) { const lead = avgOf([...pl.scores, r.score]) - avgOf(rival.scores.slice(0, i + 1)); versus = `${rival.name} got ${out(rs)} here. ${lead === 0 ? 'You are level overall.' : `You ${lead > 0 ? 'lead' : 'trail'} by ${gapOf(lead)} overall.`}`; }
        else if (solo && old && r.score > old) versus = `New best here. Your old one was ${out(old)}.`; else if (solo && old) versus = `Your best here is ${out(old)}.`;
        if (r.score >= 950 && spare[p] < 2) { spare[p]++; versus = (versus + ' Flawless earns you a do-over.').trim(); }
        if (solo && (!old || r.score > old)) { best[i] = r.score; store.set('stops', Array.from(best, v => v || 0)); }
        const last = i === STOPS.length - 1 && p === players.length - 1, mate = rs !== undefined ? { name: rival.name, score: rs } : solo && old ? { name: 'Best', score: old } : null;
        const pick = await reveal(r.score, r.note, { rival: mate, versus, again: spare[p] > 0 && r.score < 1000 ? `Do-over (${spare[p]} left)` : '', next: last ? 'See the final score' : solo ? 'Next stop' : 'Next player' });
        if (pick === 'again') { spare[p]--; show('result', false); if (st.follow !== false) flyTo({ ...st.frame, group: stations[st.place].group }, .5, 0); await wait(.5); continue; }
        pl.scores.push(r.score); pl.notes.push(r.note); break;
      }
      show('result', false); reel(pl.scores);
      if (solo && daily) store.set('run', { seed, scores: pl.scores, notes: pl.notes, spare: spare[p], dare: rival ? location.hash : '' });
    }
  }
  finish({ players, seed, rival, daily });
}
const sum = a => a.reduce((x, y) => x + y, 0);
const standings = pls => { const o = pls.map(p => ({ n: p.name, t: avgOf(p.scores) })).sort((a, b) => b.t - a.t); return o[0].t === 0 ? '' : o[0].t === o[1].t ? `${o[0].n} and ${o[1].n} are level on ${out(o[0].t)}.` : `${o[0].n} leads with ${out(o[0].t)} out of 10.`; };

// ---------------------------------------------------------------- final score
async function finish({ players, seed, rival, daily }) {
  const solo = players.length === 1, order = [...players].sort((a, b) => sum(b.scores) - sum(a.scores)), top = order[0], total = avgOf(top.scores), prev = store.get('top', 0); store.set('run', null);
  if (solo) { if (total > prev) store.set('top', total); if (daily) { const d = store.get('days', { last: 0, run: 0 }), y = new Date(); y.setDate(y.getDate() - 1); if (d.last !== today()) store.set('days', { last: today(), run: d.last === today(y) ? d.run + 1 : 1 }); } }
  strip(); show('result', false); screen('final'); show('tools', false); react('*', 1, 6); sfx.win(); sfx.cheer(); $('total').style.background = '';
  // Pull back over the island at night.
  let a = Math.atan2(rig.pos.x, rig.pos.z); const p0 = rig.pos.clone(), l0 = rig.look.clone(); rig.frame = null; let k = 0; onUpdate(dt => { k = Math.min(1, k + dt / 5); a += dt * .05; const e = ease.io(k), R = Math.max(88, 88 / Math.min(1, size.aspect * 1.1)); rig.pos.lerpVectors(p0, V(Math.sin(a) * R, R * .46, Math.cos(a) * R), e); rig.look.lerpVectors(l0, V(0, 6, 0), e); rig.fov = 40; }); setSky({ span: 62 });
  let salvos = 0; const sparks = onUpdate(dt => { if (Math.random() < dt * 1.6 && salvos++ < 14) burst(V((Math.random() - .5) * 60, 26 + Math.random() * 14, (Math.random() - .5) * 60), { n: 30, speed: 13, up: 2, size: .5, life: 1.8, g: 6, drag: 1.4 }); if (salvos >= 14) sparks(); });
  const lead = order.length > 1 ? total - avgOf(order[1].scores) : 0; $('finalwho').textContent = solo ? '' : lead ? `${top.name} wins by ${gapOf(lead)}` : `${top.name} and ${order[1].name} tie`; $('rank').textContent = rankOf(total)[1];
  const up = RANKS[RANKS.indexOf(rankOf(total)) - 1], say = [];
  if (rival) { const d = total - rival.avg; say.push(d > 0 ? `You beat ${rival.name} by ${gapOf(d)}.` : d < 0 ? `${rival.name} is still ahead by ${gapOf(d)}.` : `Exactly level with ${rival.name}.`); }
  if (solo && prev && total > prev) say.push(`New personal best, up ${gapOf(total - prev)}.`); else if (solo && prev) say.push(`Your best is ${out(prev)}.`);
  if (solo && up) say.push(`${out(up[0] - tenth(total))} more makes you a ${up[1].toLowerCase()}.`); $('finalnote').textContent = say.join(' ');
  $('lines').replaceChildren(...(solo ? STOPS.map((s, i) => line(s.name, top.scores[i], 1000, rival?.scores[i])) : order.map(p => line(p.name, avgOf(p.scores), 1000))));
  tween(1.6, q => { $('finaltotal').textContent = out(total * q); }, ease.out);
  show('sharebox', solo); show('sharetext', false); $('nick').value = store.get('name', ''); $('nick').oninput = () => store.set('name', $('nick').value); $('share').textContent = 'Copy challenge'; $('final').scrollTop = 0;
  $('share').onclick = async () => {
    const nick = cleanName($('nick').value); const base = window.parent !== window ? PUBLIC_URL : location.origin + location.pathname, url = `${base}#vs-${seed.toString(36)}-${pack(top.scores)}${nick ? '-' + nick : ''}`;
    const text = `precision.io: I scored ${out(total)} out of 10 (${rankOf(total)[1]})\n${top.scores.map(s => (s >= 850 ? '🟩' : s >= 600 ? '🟨' : '🟥')).join('')}\nSame ten challenges. Beat me: ${url}`;
    $('sharetext').value = text; try { await navigator.clipboard.writeText(text); $('share').textContent = 'Copied. Now paste it'; sfx.good(); } catch { show('sharetext'); $('sharetext').focus(); $('sharetext').select(); $('share').textContent = 'Copy the text below'; }
  };
  $('replay').onclick = () => { clearStage(); tour({ players: players.map(fresh), seed, rival, daily }); }; $('tohome').onclick = () => home();
}
function line(name, v, max, ghost) { const li = document.createElement('li'), n = document.createElement('span'), i = document.createElement('i'), u = document.createElement('u'), b = document.createElement('b'); n.textContent = name; u.style.width = v / max * 100 + '%'; if (max === 1000) u.className = grade(v); i.append(u); if (ghost !== undefined) { const s = document.createElement('s'); s.style.left = `calc(${ghost / 10}% - 1px)`; i.append(s); } b.textContent = out(v); li.append(n, i, b); return li; }
const fresh = p => ({ name: p.name, color: p.color, scores: [], notes: [], spare: 1 });
const me = () => ({ name: 'You', scores: [], notes: [], spare: 1 });

// ---------------------------------------------------------------- home
function home() {
  clearStage(); strip(); show('result', false); screen('home'); $('total').style.background = ''; react('', 0, 0); musicLevel(.16); setMood(0); gesture(null);
  let a = .25; rig.frame = null; setSky({ day: .9, az: 2.2, at: V(0, 0, 0), span: 62 });
  onUpdate((dt, t) => { a += dt * .035; const wide = size.aspect > 1, R = wide ? 84 : 84 / Math.max(.52, size.aspect) * .82, off = wide ? 17 : 0; rig.pos.set(Math.sin(a) * R, R * .5, Math.cos(a) * R); rig.look.set(-Math.cos(a) * off, wide ? 3 : 2, Math.sin(a) * off); rig.fov = 40; setSky({ az: a + .95, day: .9 + Math.sin(t * .05) * .25 }); });
  const best = store.get('top', 0), days = store.get('days', { last: 0, run: 0 }), run = store.get('run', null), live = run && run.scores?.length && run.scores.length < STOPS.length && (run.seed === today() || run.dare), y = new Date(); y.setDate(y.getDate() - 1); const streak = days.last === today() || days.last === today(y) ? days.run : 0;
  $('record').textContent = [best ? `Your best: ${out(best)} out of 10` : '', streak > 1 ? `${streak} days in a row` : ''].filter(Boolean).join(', ');
  show('dare', !!dare); $('dare').textContent = dare ? `${dare.name} scored ${out(dare.avg)} out of 10 and dares you to beat it. Same ten challenges.` : '';
  const resume = live && (!dare || run.dare === location.hash); $('go').textContent = resume ? `Carry on at stop ${run.scores.length + 1}` : dare ? `Take on ${dare.name}` : days.last === today() ? 'Play today’s tour again' : 'Start today’s tour';
  $('go').onclick = () => { unlock(); sfx.tap(); clearStage(); const rival = resume && run.dare ? readDare(run.dare) : dare; tour(resume ? { players: [{ name: 'You', scores: run.scores, notes: run.notes, spare: run.spare }], seed: run.seed, rival, from: run.scores.length } : { players: [me()], seed: rival ? rival.seed : today(), rival }); };
  $('party').onclick = () => { unlock(); sfx.tap(); partySetup(); }; $('practice').onclick = () => { unlock(); sfx.tap(); practice(); };
}
function partySetup() {
  screen('players'); let list = [...store.get('party', ['', ''])];
  const draw = () => { $('names').replaceChildren(...list.map((n, i) => { const d = document.createElement('div'), dot = document.createElement('i'), f = document.createElement('input'); d.className = 'who'; dot.style.background = COLORS[i]; f.id = 'p' + i; f.maxLength = 12; f.placeholder = `Player ${i + 1}`; f.setAttribute('aria-label', `Player ${i + 1} name`); f.value = n; f.oninput = () => { list[i] = f.value; store.set('party', list); }; d.append(dot, f); return d; })); show('addplayer', list.length < 4); };
  draw(); $('addplayer').onclick = () => { list.push(''); draw(); $('p' + (list.length - 1)).focus(); }; $('partyback').onclick = home;
  $('partygo').onclick = () => { store.set('party', list); sfx.tap(); clearStage(); tour({ players: list.map((n, i) => ({ name: n.trim() || `Player ${i + 1}`, color: COLORS[i], scores: [], notes: [], spare: 1 })), seed: Math.floor(Math.random() * 1e8), daily: false }); };
}
function practice() {
  screen('stops'); const best = store.get('stops', []);
  $('stoplist').replaceChildren(...STOPS.map((s, i) => { const b = document.createElement('button'), n = document.createElement('span'), v = document.createElement('b'); b.className = 'stop'; n.textContent = s.name; v.textContent = best[i] ? out(best[i]) : 'New'; if (!best[i]) v.className = 'none'; b.append(n, v); b.onclick = () => { sfx.tap(); clearStage(); drill(i); }; return b; })); $('stopsback').onclick = home;
}
async function drill(i) {
  screen('hud'); musicLevel(.12); const st = STOPS[i]; $('total').textContent = 'Practice'; $('reel').style.width = '0'; $('reel').replaceChildren(); setTask(st.task, st.how); show('card'); await travel(st, 2.3);
  for (;;) {
    const r = await attempt(i, Math.floor(Math.random() * 1e8)), best = store.get('stops', []), old = best[i] || 0; if (r.score > old) { best[i] = r.score; store.set('stops', Array.from({ length: 10 }, (_, k) => best[k] || 0)); }
    const pick = await reveal(r.score, r.note, { rival: old ? { name: 'Best', score: old } : null, versus: old && r.score > old ? `New best. Your old one was ${out(old)}.` : old ? `Your best here is ${out(old)}.` : '', again: 'Other stops', next: 'Go again' }); show('result', false);
    if (pick === 'again') { clearStage(); strip(); home(); return practice(); } flyTo({ ...st.frame, group: stations[st.place].group }, .5, 0); await wait(.5);
  }
}
// Scores saved before the switch to out of 10.
function convertOld() {
  const total = store.get('best', 0), stops = store.get('stops', []), run = store.get('run', null);
  if (total && !store.get('top', 0)) store.set('top', tenth(total / 10)); if (stops.length) store.set('stops', Array.from(stops, s => tenth(s || 0)));
  if (run?.scores) store.set('run', { ...run, scores: run.scores.map(tenth) });
}
$('quit').onclick = () => { sfx.tap(); home(); }; $('reload').onclick = () => location.reload();

// ---------------------------------------------------------------- boot
function broken(e) { console.error(e); show('loading', false); show('broken'); $('why').textContent = /webgl|context/i.test(String(e)) ? 'This browser has 3D graphics turned off. Try Chrome, Edge, Firefox or Safari with hardware acceleration on.' : 'The game files didn’t finish loading. Check your connection and try again.'; }
try {
  await W.loadModels(p => $('loading').style.setProperty('--p', 12 + p * 88 + '%'));
  await new Promise(r => setTimeout(r, 30)); W.buildWorld(); for (const n of ['apple', 'pear', 'stem', 'knife', 'jug', 'hoop', 'car', 'wheel', 'duck', 'hook', 'target', 'bow', 'arrow', 'rock', 'rake', 'minute', 'hour', 'rocket', 'flag']) shared.add(W.geo(n));
  convertOld(); core.start(); home();
} catch (e) { broken(e); }
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.pio = { core, W, THREE, STOPS, tour, finish, home, drill, attempt, travel, store, readDare, screen, get root() { return root; } };
