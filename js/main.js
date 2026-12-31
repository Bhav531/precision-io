// Game flow: home, the tour, results, friend challenges.
import * as THREE from 'three';
import * as core from './core.js';
import { V, tween, ease, wait, onUpdate, onAlways, clearStage, rig, setFrame, flyTo, toScreen, rayPlane, input, lerp, clamp, rng, size } from './core.js';
import * as W from './world.js';
import { stations, setSky, sky, react, burst } from './world.js';
import { sfx, unlock, toggleSound, soundOn, setMood, musicLevel, stopLoops } from './audio.js';
import { setA } from './stages-a.js';
import { setB } from './stages-b.js';
import { makeDuel } from './duel.js';
import { seedOf, cleanName, online } from './net.js';

export const STOPS = [...setA, ...setB];
const PUBLIC_URL = 'https://bhav531.github.io/precision-io/';      // challenge links point here when the game is embedded in another page
const $ = id => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
// Stops are scored 0-1000 inside, always in steps of 10, and shown out of 10: 860 is 8.6. A tour adds them up, out of 100.
const tenth = s => Math.round(s / 10) * 10;
const out = s => { const t = tenth(s); return t >= 1000 ? '10' : (t / 100).toFixed(1); };
const sum = a => a.reduce((x, y) => x + y, 0);
const pts = t => (t >= 10000 ? '100' : (t / 100).toFixed(1));      // a total of several stops
const gapOf = d => pts(Math.abs(d));
const grade = s => (s >= 850 ? 'good' : s >= 600 ? 'ok' : 'bad');
const word = s => (s >= 950 ? 'Flawless' : s >= 850 ? 'Sharp' : s >= 700 ? 'Close' : s >= 450 ? 'Rough' : 'Way off');
const RANKS = [[9500, 'Human laser'], [9000, 'Watchmaker'], [8300, 'Surgeon'], [7400, 'Steady hand'], [6200, 'Good eye'], [4800, 'Eyeballer'], [3200, 'Wobbly'], [0, 'Butterfingers']];
const rankOf = t => RANKS.find(r => t >= r[0]);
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
  return scores.some(s => s > 1000) ? null : { seed: parseInt(m[1], 36), scores, total: sum(scores), name: m[3] || 'Your friend' };
}
let dare = readDare(location.hash);
addEventListener('hashchange', () => { dare = readDare(location.hash); if (document.body.dataset.screen === 'home' && !duel.arrive()) home(); });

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
// The tape pulls out by exactly what you've scored: the whole track is 100.
const outOf = (el, total, n) => { const small = document.createElement('small'); small.textContent = '/' + n * 10; el.replaceChildren(pts(total), small); };
function reel(scores) {
  if (scores.length) outOf($('total'), sum(scores), scores.length); else $('total').textContent = '–'; $('reel').style.width = sum(scores) / 100 + '%';
  $('reel').replaceChildren(...scores.map(s => { const e = document.createElement('span'); e.style.flexGrow = Math.max(1, s); if (s >= 200) e.textContent = out(s); if (s >= 950) e.className = 'top'; return e; }));
}
function foeTape(name, scores, status = '') {        // the other player's tape, under yours
  show('foe', !!name); if (!name) return; $('foename').textContent = name; if (scores.length) outOf($('foetotal'), sum(scores), scores.length); else $('foetotal').textContent = '–'; $('foereel').style.width = sum(scores) / 100 + '%'; $('foestate').textContent = status;
}
const click = (...ids) => new Promise(res => { for (const id of ids) $(id).onclick = () => { sfx.tap(); res(id); }; });
function soundIcon() { const on = soundOn(); $('sound').innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/>' + (on ? '<path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/>' : '<path d="M16 9.500l5 5M21 9.500l-5 5"/>') + '</svg>'; $('sound').setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on'); }
$('sound').onclick = () => { unlock(); toggleSound(); soundIcon(); }; soundIcon();

function screen(name) {
  document.body.dataset.screen = name;
  core.setLift(0); for (const id of ['loading', 'home', 'players', 'stops', 'duel', 'vs', 'foe', 'hud', 'pass', 'result', 'final', 'gesture', 'tip', 'note', 'gauge', 'meter']) show(id, id === name);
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
let compare = null;                                  // refreshes the comparison while a result is open (1v1)
async function reveal(score, text, { extra, sofar, again, next }) {
  $('word').textContent = word(score); $('detail').textContent = text; $('points').textContent = '0.0';
  $('again').textContent = again || 'Do-over'; show('again', !!again); $('next').textContent = next; compare = null;
  const sc = $('scale'); sc.replaceChildren(...Array.from({ length: 11 }, (_, k) => { const b = document.createElement('b'); b.textContent = k; b.style.left = k * 220 + 'px'; return b; }));
  compare = () => {                                  // extra() gives a line of text and a marker for the ruler
    const { versus = '', mark: m, stop } = extra?.() || {}; if (stop) { $('again').textContent = stop; show('again'); } show('versus', !!versus); $('versus').textContent = versus; sc.querySelector('em')?.remove();
    if (m) { const e = document.createElement('em'); e.textContent = m.name; e.style.left = m.score * 2.2 + 'px'; sc.append(e); }
  };
  compare(); const before = sofar ? sum(sofar.scores) - score : 0; show('sofar', !!sofar); if (sofar) outOf($('sofartotal'), before, sofar.scores.length);
  show('result'); core.setLift($('result').offsetHeight * (size.aspect < 1 ? .4 : .3)); $('again').onclick = $('next').onclick = null;
  const choice = wait(.35).then(() => click('again', 'next')).then(id => { core.setLift(0); compare = null; return id; });      // the wait stops accidental taps
  $('next').focus({ preventScroll: true });
  let n = 0; tween(.5 + score / 1000, k => { const v = score * k; $('points').textContent = out(v); sc.style.transform = `translateX(${-v * 2.2}px)`; const q = Math.floor(v / 40); if (q !== n) { n = q; sfx.tick(v / 1000); } }, ease.io).then(() => {
    if (sofar) { reel(sofar.scores); tween(.45, k => outOf($('sofartotal'), tenth(before + score * k), sofar.scores.length)); }
    if (score >= 850) { sfx.win(); sfx.cheer(); react('*', score >= 950 ? 1 : .6, 2.6); const f = rig.look.clone(); for (const s of [-1, 1]) burst(f.clone().add(V(s * 1.5, 1.6, 0)), { n: score >= 950 ? 40 : 18, speed: 3, up: 3.4, size: .09 }); } else if (score < 450) react('*', -1, 2);
  });
  return choice;
}

// ---------------------------------------------------------------- the tour
async function tour({ players, seed, rival = null, from = 0, daily = true, match = null }) {
  const solo = players.length === 1; let spare = players.map(p => (match ? 0 : p.spare ?? 1)); const best = [...store.get('stops', [])];
  screen('hud'); musicLevel(.12); $('card').hidden = false; if (match) paintFoe(match);
  for (let i = from; i < STOPS.length; i++) {
    const st = STOPS[i]; strip(); setTask(st.task, st.how); show('card'); mark([], 0); show('result', false); reel(players[0].scores); if (rival && !match) foeTape(rival.name, rival.scores.slice(0, i)); match?.set({ at: i });
    await travel(st, i === from ? 2.9 : st.place === STOPS[i - 1].place ? 1 : 2.3);
    for (let p = 0; p < players.length; p++) {
      const pl = players[p]; $('total').style.background = pl.color || ''; reel(pl.scores);
      if (!solo) { strip(); show('card', false); $('passname').textContent = `${pl.name}, you’re up`; $('passtext').textContent = handover(players, i, p); board(players, i); show('pass'); await click('passgo'); show('pass', false); show('card'); setFrame({ ...st.frame, group: stations[st.place].group }); }
      for (;;) {
        const r = await attempt(i, seed), old = solo ? best[i] : undefined, now = [...pl.scores, r.score]; let bonus = '';
        if (rival) foeTape(rival.name, rival.scores.slice(0, i + 1));
        if (match) { match.set({ scores: now }); duel.save(); }                                                  // one try each: it counts the moment you finish
        if (!match && r.score >= 950 && spare[p] < 2) { spare[p]++; bonus = ' Flawless earns you a do-over.'; }
        if (solo && (!old || r.score > old)) { best[i] = r.score; store.set('stops', Array.from(best, v => v || 0)); }
        const extra = () => {
          const stop = match?.status === 'gone' && i < STOPS.length - 1 ? 'End here' : '', rs = (match ? match.foeScores : rival?.scores)?.[i], name = match ? match.foe?.name || match.old?.name : rival?.name;
          if (rs !== undefined) { const lead = sum(now) - sum((match ? match.foeScores : rival.scores).slice(0, i + 1)); return { mark: { name, score: rs }, versus: `${name} got ${out(rs)} here. ${lead === 0 ? 'You’re level.' : `You’re ${gapOf(lead)} ${lead > 0 ? 'ahead' : 'behind'}.`}${stop ? ` ${name} has left, so you win.` : bonus}`, stop }; }
          if (match) return { versus: match.status === 'gone' ? `${name} has left, so you win.` : `${name} hasn’t finished this one yet.`, stop };
          if (solo && old) return { mark: { name: 'Best', score: old }, versus: (r.score > old ? `New best here. Your old one was ${out(old)}.` : `Your best here is ${out(old)}.`) + bonus };
          return { versus: bonus.trim() };
        };
        const last = i === STOPS.length - 1 && p === players.length - 1;
        const pick = await reveal(r.score, r.note, { extra, sofar: { scores: now }, again: spare[p] > 0 && r.score < 1000 ? `Do-over (${spare[p]} left)` : '', next: last ? 'See the final score' : solo ? 'Next stop' : 'Next player' });
        if (match && pick === 'again') { pl.scores.push(r.score); return finish({ players, seed, rival, daily, match }); }
        if (pick === 'again') { spare[p]--; show('result', false); reel(pl.scores); if (st.follow !== false) flyTo({ ...st.frame, group: stations[st.place].group }, .5, 0); await wait(.5); continue; }
        pl.scores.push(r.score); pl.notes.push(r.note); break;
      }
      show('result', false); reel(pl.scores);
      if (solo && daily) store.set('run', { seed, scores: pl.scores, notes: pl.notes, spare: spare[p], dare: rival ? location.hash : '' });
    }
  }
  finish({ players, seed, rival, daily, match });
}
// Pass and play: totals are only compared once everyone has played the same stops.
const ranked = (pls, n) => pls.map(p => ({ name: p.name, color: p.color, total: sum(p.scores.slice(0, n)) })).sort((a, b) => b.total - a.total);
function handover(pls, i, p) {
  if (!i && !p) return 'You go first. Everyone gets the same challenge.'; const o = ranked(pls, i), here = pls.slice(0, p).map(q => ({ name: q.name, s: q.scores[i] })).sort((a, b) => b.s - a.s)[0];
  return [here ? `${here.name} got ${out(here.s)} on this one.` : 'Pass the phone over.', i ? (o[0].total === o[1].total ? `${o[0].name} and ${o[1].name} are level on ${pts(o[0].total)} out of ${i * 10}.` : `${o[0].name} leads with ${pts(o[0].total)} out of ${i * 10}.`) : ''].filter(Boolean).join(' ');
}
function board(pls, n) { show('board', n > 0); if (n) $('board').replaceChildren(...ranked(pls, n).map(p => { const li = document.createElement('li'), dot = document.createElement('i'), name = document.createElement('span'), t = document.createElement('b'); dot.style.background = p.color; name.textContent = p.name; outOf(t, p.total, n); li.append(dot, name, t); return li; })); }

// ---------------------------------------------------------------- 1v1
const duel = makeDuel({ $, show, screen, store, sfx, unlock, home: () => home(), publicUrl: () => base(), live: m => { paintFoe(m); compare?.(); settle?.(); },
  play: m => { clearStage(); tour({ players: [{ ...me(), scores: [...m.me.scores] }], seed: seedOf(m.code, m.me.game), from: m.me.scores.length, daily: false, match: m }); } });
let settle = null;                                   // refreshes the final screen of a 1v1
const STATUS = { gone: 'Left', offline: 'You’re offline', away: 'Away' };
function paintFoe(m) { const f = m.foe, s = m.foeScores; if (document.body.dataset.screen === 'hud') foeTape(f?.name || m.old?.name || 'Your friend', s, !f ? 'Connecting' : STATUS[m.status] || (f.game < m.me.game ? 'Getting ready' : s.length === 10 ? 'Finished' : `Stop ${f.at + 1}`)); }
const base = () => (window.parent !== window ? PUBLIC_URL : location.origin + location.pathname);

// ---------------------------------------------------------------- final score
async function finish({ players, seed, rival, daily, match }) {
  const solo = players.length === 1, order = [...players].sort((a, b) => sum(b.scores) - sum(a.scores)), top = order[0], total = sum(top.scores), prev = store.get('sum', 0); if (!match) store.set('run', null);
  if (solo && top.scores.length === STOPS.length) { if (total > prev) store.set('sum', total); if (daily) { const d = store.get('days', { last: 0, run: 0 }), y = new Date(); y.setDate(y.getDate() - 1); if (d.last !== today()) store.set('days', { last: today(), run: d.last === today(y) ? d.run + 1 : 1 }); } }
  strip(); show('result', false); screen('final'); show('tools', false); react('*', 1, 6); sfx.win(); sfx.cheer(); $('total').style.background = '';
  // Pull back over the island at night.
  let a = Math.atan2(rig.pos.x, rig.pos.z); const p0 = rig.pos.clone(), l0 = rig.look.clone(); rig.frame = null; let k = 0; onUpdate(dt => { k = Math.min(1, k + dt / 5); a += dt * .05; const e = ease.io(k), R = Math.max(88, 88 / Math.min(1, size.aspect * 1.1)); rig.pos.lerpVectors(p0, V(Math.sin(a) * R, R * .46, Math.cos(a) * R), e); rig.look.lerpVectors(l0, V(0, 6, 0), e); rig.fov = 40; }); setSky({ span: 62 });
  let salvos = 0; const sparks = onUpdate(dt => { if (Math.random() < dt * 1.6 && salvos++ < 14) burst(V((Math.random() - .5) * 60, 26 + Math.random() * 14, (Math.random() - .5) * 60), { n: 30, speed: 13, up: 2, size: .5, life: 1.8, g: 6, drag: 1.4 }); if (salvos >= 14) sparks(); });
  const lead = order.length > 1 ? total - sum(order[1].scores) : 0; $('finalwho').textContent = solo ? '' : lead ? `${top.name} wins by ${gapOf(lead)}` : `${top.name} and ${order[1].name} tie`; $('rank').textContent = rankOf(total)[1];
  const up = RANKS[RANKS.indexOf(rankOf(total)) - 1], say = [];
  if (rival) { const d = total - rival.total; say.push(d > 0 ? `You beat ${rival.name} by ${gapOf(d)}.` : d < 0 ? `${rival.name} is still ahead by ${gapOf(d)}.` : `Exactly level with ${rival.name}.`); }
  if (top.scores.length < STOPS.length) say.length = 0; else if (solo && prev && total > prev) say.push(`New personal best, up ${gapOf(total - prev)}.`); else if (solo && prev) say.push(`Your best is ${pts(prev)}.`);
  if (solo && up && top.scores.length === STOPS.length) say.push(`${pts(up[0] - total)} more makes you a ${up[1].toLowerCase()}.`); $('finalnote').textContent = say.join(' ');
  const rows = (who, theirs) => { show('sides', !!who); $('sidefoe').textContent = who || ''; $('lines').classList.toggle('two', !!who); $('lines').replaceChildren(...(solo ? STOPS.slice(0, top.scores.length).map((s, i) => line(s.name, top.scores[i], 1000, theirs?.[i], !!who)) : order.map(p => { const li = line(p.name, sum(p.scores), 10000); li.querySelector('u').style.background = p.color; return li; }))); };
  rows(rival?.name, rival?.scores); tween(1.6, q => { $('finaltotal').textContent = pts(tenth(total * q)); }, ease.out); $('finalmax').textContent = '/' + (solo ? top.scores.length * 10 : 100);
  show('sharebox', solo && !match); show('sharetext', false); $('nick').value = store.get('name', ''); $('nick').oninput = () => store.set('name', $('nick').value); $('share').textContent = 'Copy challenge'; $('final').scrollTop = 0;
  $('share').onclick = async () => {
    const nick = cleanName($('nick').value), url = `${base()}#vs-${seed.toString(36)}-${pack(top.scores)}${nick ? '-' + nick : ''}`;
    const text = `precision.io: I scored ${pts(total)} out of 100 (${rankOf(total)[1]})\n${top.scores.map(s => (s >= 850 ? '🟩' : s >= 600 ? '🟨' : '🟥')).join('')}\nSame ten challenges. Beat me: ${url}`;
    $('sharetext').value = text; try { await navigator.clipboard.writeText(text); $('share').textContent = 'Copied. Now paste it'; sfx.good(); } catch { show('sharetext'); $('sharetext').focus(); $('sharetext').select(); $('share').textContent = 'Copy it below'; }
  };
  $('replay').textContent = 'Play again'; $('replay').disabled = false; $('replay').className = 'btn'; settle = null;
  $('replay').onclick = () => { clearStage(); tour({ players: players.map(fresh), seed, rival, daily }); }; $('tohome').onclick = () => home();
  if (match) versusFinal(match, total, rows);
}
// The end of a 1v1. It stays live: the other player may still be playing, or may ask for a rematch.
function versusFinal(m, total, rows) {
  const name = () => m.foe?.name || m.old?.name || 'Your friend', note = $('finalnote').textContent; let done = false;
  $('replay').className = 'btn main'; $('replay').onclick = () => { sfx.tap(); if (m.status === 'gone') return duel.menu(); duel.rematch(); settle?.(); };
  settle = () => {
    if (document.body.dataset.screen !== 'final') return; const s = m.foeScores, gone = m.status === 'gone', left = gone && s.length < 10, n = name();
    if (!done) {
      rows(n, s); const d = total - sum(s);
      if (s.length === 10 || left) {
        done = true; const won = left || d > 0; if (won) m.wins[0]++; else if (d < 0) m.wins[1]++; duel.save(); $('rank').textContent = left ? 'You win' : d > 0 ? `You win by ${gapOf(d)}` : d < 0 ? `${n} wins by ${gapOf(d)}` : 'It’s a tie';
        $('finalnote').textContent = left ? s.length ? `${n} left after ${s.length} stop${s.length === 1 ? '' : 's'}.` : `${n} left before finishing a stop.` : `${n} scored ${pts(sum(s))}. ${note}`; if (won) { sfx.win(); sfx.cheer(); react('*', 1, 5); } else if (d < 0) sfx.bad();
      } else { $('rank').textContent = `${n} is still playing`; $('finalnote').textContent = m.status === 'here' ? `On stop ${m.foe.at + 1}, with ${pts(sum(s))} so far. The winner shows up here.` : 'The connection dropped. Waiting for it to come back.'; }
    }
    $('finalwho').textContent = sum(m.wins) > 1 ? `You ${m.wins[0]}, ${n} ${m.wins[1]}` : `1v1 against ${n}`;
    const asked = m.me.ready > m.me.game, wanted = m.foe && m.foe.ready > m.me.game; $('replay').disabled = !done || asked && !gone;
    $('replay').textContent = gone ? 'New 1v1' : !done ? 'Rematch' : asked ? `Waiting for ${n}` : wanted ? 'Accept rematch' : 'Rematch'; if (asked) duel.meet();
  }; settle();
}
function line(name, v, max, ghost, two) { const li = document.createElement('li'), n = document.createElement('span'), i = document.createElement('i'), u = document.createElement('u'), b = document.createElement('b'); n.textContent = name; u.style.width = v / max * 100 + '%'; if (max === 1000) u.className = grade(v); i.append(u); if (ghost !== undefined) { const s = document.createElement('s'); s.style.left = `calc(${ghost / 10}% - 1px)`; i.append(s); } b.textContent = max === 1000 ? out(v) : pts(v); li.append(n, i, b); if (two) { const f = document.createElement('b'); f.className = 'foe'; f.textContent = ghost === undefined ? '–' : out(ghost); li.append(f); } return li; }
const fresh = p => ({ name: p.name, color: p.color, scores: [], notes: [], spare: 1 });
const me = () => ({ name: 'You', scores: [], notes: [], spare: 1 });

// ---------------------------------------------------------------- home
function home(boot) {
  if (boot !== true) duel.leave(); settle = null; clearStage(); strip(); show('result', false); screen('home'); $('total').style.background = ''; react('', 0, 0); musicLevel(.16); setMood(0); gesture(null);
  let a = .25; rig.frame = null; setSky({ day: .9, az: 2.2, at: V(0, 0, 0), span: 62 });
  onUpdate((dt, t) => { a += dt * .035; const wide = size.aspect > 1, R = wide ? 84 : 84 / Math.max(.52, size.aspect) * .82, off = wide ? 17 : 0; rig.pos.set(Math.sin(a) * R, R * .5, Math.cos(a) * R); rig.look.set(-Math.cos(a) * off, wide ? 3 : 2, Math.sin(a) * off); rig.fov = 40; setSky({ az: a + .95, day: .9 + Math.sin(t * .05) * .25 }); });
  const best = store.get('sum', 0), days = store.get('days', { last: 0, run: 0 }), run = store.get('run', null), live = run && run.scores?.length && run.scores.length < STOPS.length && (run.seed === today() || run.dare), y = new Date(); y.setDate(y.getDate() - 1); const streak = days.last === today() || days.last === today(y) ? days.run : 0;
  $('record').textContent = [best ? `Your best: ${pts(best)} out of 100` : '', streak > 1 ? `${streak} days in a row` : ''].filter(Boolean).join(', ');
  show('dare', !!dare); $('dare').textContent = dare ? `${dare.name} scored ${pts(dare.total)} out of 100 and dares you to beat it. Same ten challenges.` : '';
  const resume = live && (!dare || run.dare === location.hash); $('go').textContent = resume ? `Carry on at stop ${run.scores.length + 1}` : dare ? `Take on ${dare.name}` : days.last === today() ? 'Play today’s tour again' : 'Start today’s tour';
  $('go').onclick = () => { unlock(); sfx.tap(); clearStage(); const rival = resume && run.dare ? readDare(run.dare) : dare; tour(resume ? { players: [{ name: 'You', scores: run.scores, notes: run.notes, spare: run.spare }], seed: run.seed, rival, from: run.scores.length } : { players: [me()], seed: rival ? rival.seed : today(), rival }); };
  $('party').onclick = () => { unlock(); sfx.tap(); partySetup(); }; $('practice').onclick = () => { unlock(); sfx.tap(); practice(); }; $('versusgo').onclick = () => { unlock(); sfx.tap(); duel.menu(); };
}
function partySetup() {
  screen('players'); let list = [...store.get('party', ['', ''])];
  const draw = () => { $('names').replaceChildren(...list.map((n, i) => { const d = document.createElement('div'), dot = document.createElement('i'), f = document.createElement('input'); d.className = 'who'; dot.style.background = COLORS[i]; f.id = 'p' + i; f.maxLength = 12; f.placeholder = `Player ${i + 1}`; f.setAttribute('aria-label', `Player ${i + 1} name`); f.value = n; f.oninput = () => { list[i] = f.value; store.set('party', list); }; d.append(dot, f);
    if (list.length > 2) { const x = document.createElement('button'); x.className = 'drop'; x.setAttribute('aria-label', `Remove ${n.trim() || `player ${i + 1}`}`); x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.onclick = () => { sfx.tap(); list.splice(i, 1); store.set('party', list); draw(); $('p' + Math.min(i, list.length - 1)).focus({ preventScroll: true }); }; d.append(x); } return d; })); show('addplayer', list.length < 4); };
  draw(); $('addplayer').onclick = () => { list.push(''); store.set('party', list); draw(); $('p' + (list.length - 1)).focus(); }; $('partyback').onclick = home;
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
    const pick = await reveal(r.score, r.note, { extra: () => (old ? { mark: { name: 'Best', score: old }, versus: r.score > old ? `New best. Your old one was ${out(old)}.` : `Your best here is ${out(old)}.` } : {}), again: 'Other stops', next: 'Go again' }); show('result', false);
    if (pick === 'again') { clearStage(); strip(); home(); return practice(); } flyTo({ ...st.frame, group: stations[st.place].group }, .5, 0); await wait(.5);
  }
}
// Scores saved by earlier versions: `best` was out of 10,000 and `top` was an average.
function convertOld() {
  const total = store.get('best', 0), stops = store.get('stops', []), run = store.get('run', null);
  if (total && !store.get('top', 0)) store.set('top', tenth(total / 10)); if (store.get('top', 0) && !store.get('sum', 0)) store.set('sum', Math.min(10000, tenth(store.get('top', 0) * 10))); if (stops.length) store.set('stops', Array.from(stops, s => tenth(s || 0)));
  if (run?.scores) store.set('run', { ...run, scores: run.scores.map(tenth) });
}
let leaving = 0; $('quit').onclick = () => { sfx.tap(); if (duel.room && Date.now() - leaving > 3000) { leaving = Date.now(); return tip('Leaving ends the match. Tap again to leave.'); } home(); }; $('reload').onclick = () => location.reload();

// ---------------------------------------------------------------- boot
function broken(e) { console.error(e); show('loading', false); show('broken'); $('why').textContent = /webgl|context/i.test(String(e)) ? 'This browser has 3D graphics turned off. Try Chrome, Edge, Firefox or Safari with hardware acceleration on.' : 'The game files didn’t finish loading. Check your connection and try again.'; }
try {
  await W.loadModels(p => $('loading').style.setProperty('--p', 12 + p * 88 + '%'));
  await new Promise(r => setTimeout(r, 30)); W.buildWorld(); for (const n of ['apple', 'pear', 'stem', 'knife', 'jug', 'hoop', 'car', 'wheel', 'duck', 'hook', 'target', 'bow', 'arrow', 'rock', 'rake', 'minute', 'hour', 'rocket', 'flag']) shared.add(W.geo(n));
  convertOld(); core.start(); home(true); duel.arrive();
} catch (e) { broken(e); }
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.pio = { duel, core, W, THREE, STOPS, tour, finish, home, drill, attempt, travel, store, readDare, screen, get root() { return root; } };
