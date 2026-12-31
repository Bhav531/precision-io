// 1v1 screens: invite a friend, find an opponent, the countdown, and picking a match back up after a reload.
import { openRoom, findRival, newCode, alias, cleanName, online } from './net.js';

export function makeDuel({ $, show, screen, store, sfx, unlock, home, play, live, publicUrl }) {
  const LINK = /^#1v1-([0-9a-v]{10})(?:-([A-Za-z0-9]{1,12}))?$/, KEY = 'pio.duel', TITLE = document.title;
  let room = null, seeker = null, clock = 0, stage = '', run = 0;      // `run` goes up whenever the player moves on, so late answers are dropped

  const invite = () => { const m = LINK.exec(location.hash); return m && { code: m[1], name: m[2] || 'Your friend' }; };
  const clearHash = () => { if (LINK.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); };
  const save = () => { if (room) try { sessionStorage.setItem(KEY, JSON.stringify({ code: room.code, stranger: room.stranger, started: room.started, foeId: room.foe?.id || '', foeName: room.foe?.name || '', wins: room.wins, when: Date.now(), ...room.me })); } catch { /* storage blocked */ } };
  const saved = () => { try { const d = JSON.parse(sessionStorage.getItem(KEY)); return d && Date.now() - d.when < 600000 ? d : null; } catch { return null; } };
  const forget = () => { try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ } };

  function leave() { run++; clearInterval(clock); seeker?.stop(); seeker = null; room?.leave(); room = null; stage = ''; document.title = TITLE; forget(); clearHash(); }
  function view(name, { head, text, status = '', go, alt = '', name: ask = false, link = '' }) {
    stage = name; clearInterval(clock); screen('duel'); $('duelhead').textContent = head; $('dueltext').textContent = text; show('dueltext', !!text);
    show('duelname', ask); if (ask) $('myname').value = store.get('name', '');
    show('linkbox', !!link); $('link').value = link; $('copylink').textContent = 'Copy link'; wait(status);
    show('duelgo', !!go); $('duelgo').textContent = go || ''; show('duelalt', !!alt); $('duelalt').textContent = alt; $('duelback').textContent = name === 'menu' ? 'Back' : 'Cancel';
  }
  const wait = t => { $('duelstate').textContent = t; show('duelstate', !!t); };
  const tapped = f => () => { unlock(); sfx.tap(); f(); };
  const keepName = () => { const n = cleanName($('myname').value); store.set('name', n); return n; };
  $('duelback').onclick = tapped(() => home());
  $('link').onfocus = () => $('link').select();
  $('copylink').onclick = async () => { unlock(); try { await navigator.clipboard.writeText($('link').value); $('copylink').textContent = 'Copied'; sfx.good(); } catch { $('link').focus(); $('link').select(); $('copylink').textContent = 'Copy it'; } };

  function menu() {
    leave(); view('menu', { head: '1v1 online', text: 'You both play the same ten stops at the same time. One try at each, and you see their score as it lands.', name: true, go: 'Challenge a friend', alt: 'Find an opponent' });
    $('duelgo').onclick = tapped(() => challenge(keepName())); $('duelalt').onclick = tapped(() => { keepName(); search(); });
  }
  async function enter(options) { const mine = ++run, r = await openRoom(options, () => { if (r && room === r) changed(); }); if (mine !== run) { r.leave(); return null; } room = r; r.wins = options.wins || [0, 0]; save(); changed(); return r; }

  // ---- a friend, by link
  async function challenge(name, code = newCode(), old = {}) {
    const url = `${publicUrl()}#1v1-${code}${name ? '-' + name : ''}`; history.replaceState(null, '', `#1v1-${code}${name ? '-' + name : ''}`);
    view('invite', { head: 'Send this to a friend', text: 'The match starts when they open it. Come back to this page after you send it.', link: url, status: 'Waiting for your friend', go: navigator.share ? 'Send link' : '' });
    $('duelgo').onclick = () => { unlock(); navigator.share({ text: 'Play me 1v1. Same ten challenges, highest score wins.', url }).catch(() => {}); };
    clock = setInterval(() => wait(online() ? 'Waiting for your friend' : 'Connecting'), 1000);
    await enter({ ...old, code, host: true, name });
  }
  function invited() {
    const from = invite(); view('invited', { head: `${from.name} wants a 1v1`, text: 'You both play the same ten stops at the same time. One try at each, and the higher score out of 100 wins.', name: true, go: 'I’m ready' });
    $('duelgo').onclick = tapped(() => answer(from, keepName()));
  }
  async function answer(from, name) {
    view('joining', { head: `${from.name} wants a 1v1`, text: '', status: `Connecting to ${from.name}` }); const began = Date.now();
    clock = setInterval(() => { if (Date.now() - began > 9000) wait(online() ? `${from.name} isn’t on the page right now. The match starts as soon as they’re back.` : 'Can’t get online. Check your connection; this keeps trying.'); }, 1000);
    await enter({ code: from.code, host: false, name });
  }
  function taken() { leave(); view('full', { head: 'Someone got there first', text: 'Two people are already playing that match. Send a link of your own to start another.', go: 'Challenge a friend' }); $('duelgo').onclick = tapped(() => challenge(cleanName(store.get('name', '')))); }

  // ---- whoever else is looking
  function search() {
    leave(); const began = Date.now(); const s = findRival(async (code, host) => { seeker = null; wait('Found someone'); const r = await enter({ code, host, id: s.id, stranger: true }); if (r) setTimeout(() => { if (room === r && !r.started) search(); }, 10000); }); seeker = s;
    view('search', { head: 'Finding an opponent', text: `They’ll see you as ${alias(s.id)}, not your real name.`, status: 'Connecting' });
    clock = setInterval(() => {
      if (!seeker) return; const t = Math.round((Date.now() - began) / 1000);
      wait(!online() ? (t > 12 ? 'Can’t get online. Check your connection; this keeps trying.' : 'Connecting') : t < 25 ? `Looking for ${t} second${t === 1 ? '' : 's'}` : 'Nobody else is looking right now. You can keep waiting, or send a friend a link.');
      if (t === 25) { show('duelgo'); $('duelgo').textContent = 'Challenge a friend'; $('duelgo').onclick = tapped(() => challenge(cleanName(store.get('name', '')))); }
    }, 1000);
  }

  // ---- both here
  function changed() {
    if (!room) return; save(); if (room.full && !room.started) return taken();
    if (!room.started) { if (room.paired) begin(); return; } live(room);
  }
  async function begin() {
    const r = room, mine = ++run; clearInterval(clock); r.started = true; clearHash(); save(); stage = 'vs'; if (document.hidden) document.title = `${r.foe.name} is here!`;
    screen('vs'); $('vsme').textContent = r.me.name && !r.stranger ? r.me.name : 'You'; $('vsfoe').textContent = r.foe.name; sfx.win();
    if (document.hidden) await new Promise(res => document.addEventListener('visibilitychange', res, { once: true })); document.title = TITLE;
    for (const n of [3, 2, 1]) { $('vscount').textContent = n; sfx.tick(1 - n / 4); await new Promise(res => setTimeout(res, 800)); if (mine !== run) return; }
    play(r);
  }
  function rematch() {                               // both sides have to ask before it starts
    const r = room; if (!r) return; if (r.me.ready <= r.me.game) r.set({ ready: r.me.game + 1 }); save(); meet();
  }
  function meet() { const r = room; if (r && r.foe && r.me.ready > r.me.game && (r.foe.ready > r.me.game || r.foe.game > r.me.game)) { r.set({ game: r.me.game + 1, scores: [], at: 0 }); save(); begin(); return true; } return false; }

  // After a reload: offer the match that was going, or the invitation in the address.
  function arrive() {
    const old = saved(), from = invite();
    if (old?.started && old.scores.length < 10 && (!from || from.code === old.code)) {
      view('resume', { head: `You’re in a 1v1 with ${old.foeName}`, text: `You’ve finished ${old.scores.length} of 10 stops.`, go: 'Carry on' }); $('duelback').textContent = 'Leave it';
      $('duelgo').onclick = tapped(async () => { const r = await enter(old); if (r) { r.started = true; r.old = { name: old.foeName }; play(r); } }); return true;
    }
    if (from && old?.code === from.code && old.host) { challenge(old.name, old.code, old); return true; }
    if (from) { invited(); return true; } return false;
  }
  return { menu, leave, arrive, rematch, meet, save, get room() { return room; }, get stage() { return stage; } };
}
