// 1v1 link-up. The two players never connect to each other: both talk to public message relays (MQTT over WebSocket)
// and swap tiny "this is where I am" notes. Every note holds the sender's whole state, so a lost, late or doubled one does no harm.
const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];      // used together; one is enough
const ROOT = 'playprecision/1/';
const BEAT = 2500, AWAY = 10000, GONE = 60000;                                                // milliseconds

// ---------------------------------------------------------------- just enough MQTT 3.1.1
const te = new TextEncoder(), td = new TextDecoder();
const str = s => { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, body) { const len = []; let n = body.length; do { let d = n & 127; n >>= 7; if (n) d |= 128; len.push(d); } while (n); return new Uint8Array([type, ...len, ...body]); }
const subs = new Map();                              // topic -> { got(bytes), up() }
const links = RELAYS.map(url => ({ url, ws: null, up: false, delay: 1000, timer: 0, seen: 0, buf: new Uint8Array(0) }));
const put = (l, type, body) => { if (l.ws?.readyState === 1) l.ws.send(packet(type, body)); };
const subscribe = (l, topic) => put(l, 0x82, [0, 1, ...str(topic), 0]);

function dial(l) {
  clearTimeout(l.timer); if (l.ws || !subs.size) return;
  let ws; try { ws = new WebSocket(l.url, 'mqtt'); } catch { return; }
  l.ws = ws; l.buf = new Uint8Array(0); ws.binaryType = 'arraybuffer'; const slow = setTimeout(() => drop(l, ws), 12000);
  ws.onopen = () => put(l, 0x10, [...str('MQTT'), 4, 2, 0, 60, ...str('pp' + newCode() + newCode())]);
  ws.onmessage = e => { if (l.ws !== ws) return; l.seen = Date.now(); feed(l, new Uint8Array(e.data), () => { clearTimeout(slow); l.up = true; l.delay = 1000; for (const [t, s] of subs) { subscribe(l, t); setTimeout(() => s.up(), 250); } }); };
  ws.onclose = ws.onerror = () => { clearTimeout(slow); drop(l, ws); };
}
function drop(l, ws) {
  if (l.ws !== ws) return; l.ws = null; l.up = false; try { ws.close(); } catch { /* already closed */ }
  if (subs.size) { l.timer = setTimeout(dial, l.delay, l); l.delay = Math.min(online() ? 300000 : 15000, l.delay * (online() ? 6 : 2)); }
}
function feed(l, chunk, ready) {
  const b = new Uint8Array(l.buf.length + chunk.length); b.set(l.buf); b.set(chunk, l.buf.length); let p = 0;
  while (p + 2 <= b.length) {
    let n = 0, k = 0, d; do { d = b[p + 1 + k]; if (d === undefined) break; n |= (d & 127) << (7 * k++); } while (d & 128 && k < 4);
    const at = p + 1 + k; if (d === undefined || at + n > b.length) break;
    if (b[p] === 0x20) { if (b[at + 1] === 0) ready(); } else if (b[p] >> 4 === 3 && n < 4000) {
      const len = b[at] << 8 | b[at + 1], topic = td.decode(b.subarray(at + 2, at + 2 + len)); subs.get(topic)?.got(b.slice(at + 2 + len + (b[p] & 6 ? 2 : 0), at + n));
    }
    p = at + n;
  }
  l.buf = b.slice(p);
}
const publish = (topic, bytes) => { for (const l of links) if (l.up) put(l, 0x30, [...str(topic), ...bytes]); };
function join(topic, got, up) {
  subs.set(topic, { got, up }); for (const l of links) if (l.up) subscribe(l, topic); else { l.delay = 1000; dial(l); } if (online()) setTimeout(up, 250);
  return () => { subs.delete(topic); for (const l of links) { put(l, 0xa2, [0, 2, ...str(topic)]); if (!subs.size && l.ws) { const w = l.ws; l.ws = null; l.up = false; clearTimeout(l.timer); w.close(); } } };
}
export const online = () => links.some(l => l.up);
// Phones cut connections while another app is in front, often without saying so. Check on the way back.
function check() { if (!subs.size || document.hidden) return; for (const l of links) { if (!l.ws) { if (!online()) { l.delay = 1000; dial(l); } continue; } const ws = l.ws, asked = Date.now(); put(l, 0xc0, []); setTimeout(() => { if (l.ws === ws && l.up && l.seen < asked) { l.delay = 500; drop(l, ws); } }, 5000); } }
document.addEventListener('visibilitychange', check); addEventListener('online', check); setInterval(check, 20000);

// ---------------------------------------------------------------- codes, names and seeds
const B32 = '0123456789abcdefghijklmnopqrstuv', CODE = /^[0-9a-v]{10}$/;
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => B32[b & 31]).join('');
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
export const seedOf = (code, game) => hash(`${code}:${game}`) % 1e8;
// Strangers never see a typed name. Each side works one out from the other's random id, so nobody can send a rude one either.
const FIRST = ['Swift', 'Brave', 'Calm', 'Clever', 'Lucky', 'Quiet', 'Sunny', 'Nimble', 'Bold', 'Jolly', 'Sharp', 'Steady', 'Mighty', 'Breezy', 'Cosmic', 'Golden'], LAST = ['Otter', 'Falcon', 'Panda', 'Gecko', 'Badger', 'Heron', 'Lynx', 'Puffin', 'Koala', 'Tiger', 'Moose', 'Beaver', 'Raven', 'Dolphin', 'Hedgehog', 'Penguin'];
export const alias = id => { const h = hash(id); return `${FIRST[h & 15]} ${LAST[h >> 8 & 15]}`; };
export const cleanName = s => String(s ?? '').normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);

// ---------------------------------------------------------------- a match between two players
const whole = (v, max) => (Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0);
function read(m, stranger) {                         // nothing a relay hands over is trusted
  if (!m || typeof m !== 'object' || !CODE.test(m.i) || !Number.isFinite(m.t)) return null;
  return { id: m.i, t: m.t, host: !!m.h, with: CODE.test(m.w) ? m.w : '', name: stranger ? alias(m.i) : cleanName(m.n) || 'Your friend', game: whole(m.g, 9999), ready: whole(m.r, 9999), at: whole(m.a, 9), scores: Array.isArray(m.s) ? m.s.slice(0, 10).map(s => Math.round(whole(s, 1000) / 10) * 10) : [], gone: !!m.b };
}
export async function openRoom({ code, id = newCode(), host, name = '', stranger = false, game = 0, scores = [], ready = 0, foeId = '' }, onChange) {
  const digest = s => crypto.subtle.digest('SHA-256', te.encode(s + code));
  // Notes are locked with a key made from the code in the link, so only people holding the link can read or send them.
  const key = await crypto.subtle.importKey('raw', await digest('key '), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const topic = ROOT + [...new Uint8Array(await digest('topic '))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  const me = { id, host, name, game, scores, ready, at: Math.min(9, scores.length) };
  let sent = 0, last = '', shut = false, leave = () => {};
  const room = {
    code, me, stranger, foe: null, full: false, started: false,
    get paired() { return !!room.foe && room.foe.with === me.id; },
    get foeScores() { return room.foe && room.foe.game === me.game ? room.foe.scores : []; },
    get status() { const f = room.foe; return !f ? '' : f.gone ? 'gone' : !online() ? 'offline' : Date.now() - f.seen > GONE ? 'gone' : Date.now() - f.seen > AWAY ? 'away' : 'here'; },
    set(patch) { Object.assign(me, patch); return send(); },
    async leave() { if (shut) return; shut = true; clearInterval(tick); await send(true); leave(); },
  };
  async function send(bye) {
    sent = Date.now(); const note = { i: me.id, t: sent, h: me.host ? 1 : 0, w: room.foe?.id || '', n: stranger ? '' : me.name, g: me.game, r: me.ready, a: me.at, s: me.scores, b: bye ? 1 : 0 };
    const iv = crypto.getRandomValues(new Uint8Array(12)), box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(note)))); publish(topic, [...iv, ...box]);
  }
  async function got(bytes) {
    let m; try { m = read(JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)))), stranger); } catch { return; }
    if (shut || !m || m.id === me.id || m.host === me.host) return;
    const f = room.foe, mine = !m.with || m.with === me.id;
    if (f ? f.id !== m.id : foeId && foeId !== m.id) return;                                                     // a third person, once there are two
    if (!mine) { if (!room.started && !me.host) { room.foe = null; if (!room.full) { room.full = true; onChange(); } } return; }
    if (f && m.t <= f.t) return;
    if (m.gone && !room.started) { if (f) { room.foe = null; onChange(); } return; }
    const fresh = !f || !f.with && m.with; room.full = false; m.seen = Date.now(); room.foe = m; if (fresh) send(); changed();
  }
  function changed() { const f = room.foe, now = f ? [f.id, f.with, f.game, f.ready, f.at, f.scores, room.status].join('|') : ''; if (now !== last) { last = now; onChange(); } }
  const tick = setInterval(() => { if (Date.now() - sent >= BEAT) send(); changed(); }, 500);
  leave = join(topic, got, () => { if (!shut) send(); }); return room;
}

// ---------------------------------------------------------------- the waiting room for "find an opponent"
// Everyone says "here" every couple of seconds. The lower id asks, the other says yes, and both move to a private match.
export function findRival(onFound) {
  const id = newCode(), skip = new Map(), topic = ROOT + 'lobby'; let asked = null, done = false;
  const say = o => publish(topic, te.encode(JSON.stringify({ i: id, ...o })));
  const end = (code, host) => { if (done) return; stop(); onFound(code, host); };
  const leave = join(topic, bytes => {
    let m; try { m = JSON.parse(td.decode(bytes)); } catch { return; } if (done || !m || !CODE.test(m.i) || m.i === id) return; const now = Date.now();
    if (m.k === 'here') { if (!asked && id < m.i && !(skip.get(m.i) > now)) { asked = { to: m.i, code: newCode(), till: now + 4000 }; say({ k: 'ask', to: m.i, c: asked.code }); } }
    else if (m.to !== id || !CODE.test(m.c)) return;
    else if (m.k === 'ask') { if (!asked) { say({ k: 'yes', to: m.i, c: m.c }); setTimeout(end, 60, m.c, false); asked = { to: m.i, till: now + 9000 }; } }
    else if (m.k === 'yes' && asked?.to === m.i && asked.code === m.c) end(m.c, true);
  }, () => { if (!done && !asked) say({ k: 'here' }); });
  const tick = setInterval(() => { if (asked && Date.now() > asked.till) { skip.set(asked.to, Date.now() + 8000); asked = null; } if (!asked) say({ k: 'here' }); }, 1700 + Math.random() * 700);
  function stop() { if (done) return; done = true; clearInterval(tick); setTimeout(leave, 400); }      // the short wait lets the next room reuse the connection
  return { id, stop };
}
