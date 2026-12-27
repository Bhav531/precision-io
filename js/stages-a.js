// Challenges 1-5: apple, juice, basketball, parking, tower.
// Each `play(c)` runs one attempt and returns { score: 0-1000, note }.
import * as THREE from 'three';
import { V, tween, ease, wait, onUpdate, shake, hitStop, kick, clamp, lerp, damp, smooth, curve, setFrame, flyTo, rayAt, camera, input, size } from './core.js';
import { mk, mats, geo, solid, burst, puff } from './world.js';
import { sfx, loop } from './audio.js';
import { slice } from './slice.js';

export const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
const pct = x => (x * 100).toFixed(1) + '%';

// ---------------------------------------------------------------- 1. halve the apple
const slicer = {
  id: 'slice', place: 'kitchen', day: 0, az: .75, name: 'Fair shares', task: 'Cut the apple exactly in half', how: 'Swipe across it', icon: 'swipe',
  frame: { at: [-1.55, 1.98, .25], dir: [0, .36, 1], w: 3.3, h: 2.7, pad: .2, span: 9 },
  async play(c) {
    const scores = [], want = c.r.pick([25, 30, 35, 40]), notes = [];
    for (let round = 0; round < 2; round++) {
      const target = round ? want / 100 : .5;
      if (round) c.task(`Now cut off exactly ${want}% of the pear`);
      const g = geo(round ? 'pear' : 'apple').clone(), p = g.attributes.position = g.attributes.position.clone();
      // Lopsided on purpose: the stem is not the middle.
      const fat = c.r.range(1.08, 1.22), thin = c.r.range(.86, .95), flip = c.r.sign(), sag = c.r.range(-.12, .12);
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) * flip, y = p.getY(i); p.setX(i, (x * (x > 0 ? fat : thin) + sag * y * y) * flip); }
      g.computeBoundingBox(); const base = 1.4 - g.boundingBox.min.y;
      const fruit = new THREE.Group(), body = new THREE.Mesh(g, mats.shiny), stalk = mk('stem');
      body.castShadow = body.receiveShadow = true; stalk.position.set(sag * .3 * flip, round ? .8 : .33, 0); fruit.add(body, stalk); fruit.position.set(-1.55, base + 2.4, .25); c.add(fruit);
      await tween(.45, k => { fruit.position.y = lerp(base + 2.4, base, k); }, ease.in);
      sfx.thud(.6); c.squash(fruit, .84); puff(c.world(V(-1.55, 1.42, .25)), { n: 5, color: '#ffe9c4', size: .14, speed: .9 });

      const knife = mk('knife'); knife.scale.setScalar(.95); knife.visible = false; c.add(knife);
      const cut = await new Promise(done => {
        let a = null;
        const aim = q => { const h = c.hit(q, V(0, 0, 1), V(0, 0, 1.05)); if (h) knife.position.copy(h); };
        input.on({
          keys: false,
          down: q => { a = q; knife.visible = true; knife.rotation.set(0, 0, 0); aim(q); sfx.tap(); },
          move: (q, held) => { if (!held || !a) return; aim(q); c.line(a, q); const dx = (q.x - a.x) * size.aspect, dy = q.y - a.y; if (Math.hypot(dx, dy) > .03) knife.rotation.z = Math.atan2(dy, dx) + Math.PI / 2; },
          up: q => {
            const from = a; a = null; c.line(null); knife.visible = false;
            if (!from || Math.hypot((q.x - from.x) * size.aspect, q.y - from.y) < .12) return c.tip('Swipe right across the fruit');
            const inv = c.S.group.matrixWorld.clone().invert(), r1 = rayAt(from).applyMatrix4(inv), r2 = rayAt(q).applyMatrix4(inv);
            const n = r1.direction.clone().cross(r2.direction).normalize(), pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, r1.origin.clone().sub(fruit.position));
            const parts = slice(g, pl);
            if (Math.min(parts[0].share, parts[1].share) < .03) return c.tip('You missed. Swipe through the middle');
            input.off(); done({ parts, from, q });
          },
        });
      });
      // The cut lands: freeze, then the halves open up towards you.
      sfx.slice(); hitStop(70); shake(.35); kick(-3);
      const flesh = solid(round ? '#fbf6d2' : '#fff3cf', .75), core = solid(round ? '#eee3a4' : '#f3dca0', .8), seed = solid('#4a2c17', .5);
      fruit.remove(body);
      const cam = c.S.group.worldToLocal(camera.position.clone()), halves = cut.parts.map(part => {
        const grp = new THREE.Group(), skin = new THREE.Mesh(part.skin, mats.shiny), face = new THREE.Mesh(part.cap, flesh);
        skin.castShadow = face.castShadow = face.receiveShadow = true; grp.add(skin, face);
        const inner = new THREE.Mesh(part.cap, core); inner.scale.setScalar(.42); inner.position.copy(part.centre).multiplyScalar(.58).addScaledVector(part.normal, .004); grp.add(inner);
        for (const s of [-1, 1]) { const pip = new THREE.Mesh(new THREE.SphereGeometry(.035, 8, 6), seed); pip.scale.set(1, 1.6, .5); pip.position.copy(part.centre).addScaledVector(part.ax, s * .075).addScaledVector(part.normal, .008); pip.quaternion.setFromUnitVectors(V(0, 0, 1), part.normal); grp.add(pip); }
        grp.position.copy(fruit.position); c.add(grp); return { grp, part };
      });
      for (const h of halves) burst(c.world(h.part.centre.clone().add(fruit.position)), { n: 7, colors: ['#fff3cf', '#ffe08a'], speed: 1.6, up: 1.6, size: .05, life: .7 });
      const toCam = cam.sub(fruit.position).normalize(), leftFirst = halves[0].part.normal.x > 0 ? 0 : 1;
      stalk.removeFromParent(); const half = halves[leftFirst]; half.grp.add(stalk);
      await Promise.all(halves.map(({ grp, part }, i) => {
        const dx = i === leftFirst ? -.78 : .78, q1 = faceTo(part.normal, toCam.clone().add(V(-dx * .35, .1, 0)).normalize());
        return tween(.75, k => { grp.quaternion.slerpQuaternions(new THREE.Quaternion(), q1, k); grp.position.set(fruit.position.x + dx * k, fruit.position.y + Math.sin(Math.PI * k) * .3, fruit.position.z + .1 * k); }, ease.out);
      }));
      const shares = halves.map(h => h.part.share), off = Math.min(...shares.map(s => Math.abs(s - target))), s = curve(off * 100, 6);
      halves.forEach(({ grp, part }) => c.pop(grp.position.clone().add(V(0, .85, 0)), pct(part.share), Math.abs(part.share - target) === off ? s : null, 2.2));
      scores.push(s); notes.push(round ? `${pct(shares[Math.abs(shares[0] - target) === off ? 0 : 1])} of the pear, ${want}% wanted` : `Apple ${pct(shares[leftFirst])} and ${pct(shares[1 - leftFirst])}`);
      c.mark(scores, 2, s); await wait(1.7);
      if (!round) await Promise.all(halves.map(({ grp }, i) => { const x = grp.position.x; return tween(.4, k => { grp.position.x = x + (i === leftFirst ? -1 : 1) * 3.5 * k; }, ease.in); }));
      if (!round) for (const h of halves) c.remove(h.grp);
    }
    return { score: avg(scores), note: notes.join('. ') };
  },
};

// Turns a cut face towards the player while the stem stays on top.
function faceTo(n, t) {
  const basis = d => { const u = V(0, 1, 0).addScaledVector(d, -d.y); if (u.lengthSq() < .03) u.set(0, 0, -1).addScaledVector(d, d.z); u.normalize(); return new THREE.Matrix4().makeBasis(u.clone().cross(d), u, d); };
  return new THREE.Quaternion().setFromRotationMatrix(basis(t).multiply(basis(n).transpose()));
}

// ---------------------------------------------------------------- 2. pour to the line
const GLASS = [
  { H: 1.3, r: y => .24 + .2 * Math.sin(clamp(y / 1.3) * 2.5 + .25), rate: .2 },
  { H: 1.4, r: y => .46 - .3 * smooth(.25, 1.25, y) + .1 * smooth(1.2, 1.4, y), rate: .22 },
];
const pour = {
  id: 'pour', place: 'kitchen', day: .3, az: .75, name: 'Last drop', task: 'Pour up to the red line', how: 'Hold to pour, let go to stop', icon: 'hold',
  frame: { at: [1.95, 2.35, .25], dir: [0, .16, 1], w: 3.1, h: 2.9, pad: .24, span: 9 },
  async play(c) {
    const scores = [], notes = [], juice = new THREE.MeshStandardMaterial({ color: '#ff9417', roughness: .25, emissive: '#ff7a00', emissiveIntensity: .12, side: THREE.DoubleSide });
    for (let round = 0; round < 2; round++) {
      const G = GLASS[round], goal = c.r.range(.55, .8) * G.H, at = V(1.55, 1.31, .25), prof = [];
      for (let i = 0; i <= 26; i++) { const y = i / 26 * G.H; prof.push(new THREE.Vector2(G.r(y), y)); }
      const glass = new THREE.Group(), shell = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0, .0), ...prof], 40), new THREE.MeshStandardMaterial({ color: '#e8fbff', transparent: true, opacity: .17, roughness: .04, side: THREE.DoubleSide, depthWrite: false }));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(G.r(G.H), .016, 8, 40).rotateX(Math.PI / 2), solid('#f2fdff', .1)); rim.position.y = G.H;
      const mark = new THREE.Mesh(new THREE.TorusGeometry(G.r(goal) + .016, .014, 8, 48).rotateX(Math.PI / 2), solid('#e5262b', .5, { emissive: '#e5262b', emissiveIntensity: .35 })); mark.position.y = goal;
      const arrows = [-1, 1].map(s => { const m = new THREE.Mesh(new THREE.ConeGeometry(.055, .13, 3), mark.material); m.rotation.z = s * Math.PI / 2; m.position.set(s * (G.r(goal) + .13), goal, 0); return m; });
      shell.renderOrder = 2; glass.add(shell, rim, mark, ...arrows); glass.position.copy(at); c.add(glass);
      const liquid = new THREE.Mesh(new THREE.BufferGeometry(), juice); liquid.position.copy(at); c.add(liquid);
      const jug = mk('jug', mats.shiny), home = V(at.x + 1.3, at.y + G.H + .28, .25); jug.scale.setScalar(.92); jug.position.copy(home); c.add(jug);
      const fill = new THREE.Mesh(new THREE.CircleGeometry(.36, 24).rotateX(-Math.PI / 2), juice); fill.position.y = .92; jug.add(fill);
      const stream = new THREE.Mesh(new THREE.CylinderGeometry(1, .8, 1, 10), juice); stream.visible = false; c.add(stream);
      let level = .015, tilt = 0, held = false, begun = false, ended = false, wob = 0; const snd = loop('pour');
      const draw = () => {
        const pts = [new THREE.Vector2(0, .012)], n = 16; for (let i = 0; i <= n; i++) { const y = .012 + (level - .012) * i / n; pts.push(new THREE.Vector2(Math.max(.01, G.r(y) - .022), y)); } pts.push(new THREE.Vector2(0, level));
        liquid.geometry.dispose(); liquid.geometry = new THREE.LatheGeometry(pts, 32);
      };
      draw(); glass.scale.setScalar(.01); tween(.4, k => glass.scale.setScalar(k), ease.back); sfx.clack(.6);
      input.on({ down: () => { if (!ended) { held = true; begun = true; } }, up: () => { if (held) { held = false; ended = true; } } });
      await new Promise(done => {
        const stop = onUpdate((dt, t) => {
          tilt = damp(tilt, held ? 1.32 : 0, held ? 3.4 : 5.2, dt); jug.rotation.z = tilt; jug.position.set(home.x - tilt * .16, home.y + tilt * .06, home.z);
          const flow = smooth(.62, 1.25, tilt) * G.rate * (1 + .05 * Math.sin(t * 9));
          if (flow > .002) {
            const R = G.r(level) - .02; level = Math.min(G.H * 1.0, level + flow * dt / (Math.PI * R * R)); wob = Math.min(1, wob + dt * 4); draw();
            const spout = c.S.group.worldToLocal(jug.localToWorld(V(-.56, 1.12, 0))), len = Math.max(.05, spout.y - (at.y + level)), w = .02 + flow * .17;
            stream.visible = true; stream.scale.set(w, len, w); stream.position.set(lerp(spout.x, at.x, .35), spout.y - len / 2, .25);
            if (Math.random() < .35) puff(c.world(V(at.x, at.y + level + .02, .25)), { n: 1, color: '#ffc37a', size: .06, speed: .3, up: .35, life: .35 });
            snd.set(.16 * Math.min(1, flow / G.rate), 500 + 1500 * level / G.H);
          } else { stream.visible = false; wob = Math.max(0, wob - dt * 2.5); snd.set(0); }
          liquid.rotation.z = Math.sin(t * 13) * .02 * wob;
          const spill = level >= G.H * .995;
          if (spill) { ended = true; held = false; sfx.splash(); shake(.4); burst(c.world(V(at.x, at.y + G.H, .25)), { n: 26, colors: ['#ff9417', '#ffb347'], speed: 1.8, up: 1.8, size: .08, floor: c.S.y + 1.33 }); }
          if (spill || (begun && ended && flow < .002)) { stop(); done(); }
        });
      });
      input.off(); snd.stop(); stream.visible = false; tween(.4, k => { jug.rotation.z = tilt * (1 - k); });
      const off = (level - goal) / G.H, s = level >= G.H * .99 ? 0 : curve(off * 100, 7), mm = Math.round(Math.abs(off) * 150);
      const say = level >= G.H * .99 ? 'spilled everywhere' : mm === 0 ? 'dead on the line' : `${mm} mm ${off > 0 ? 'over' : 'short'}`;
      c.pop(at.clone().add(V(0, goal + .32, .3)), say, s, 1.8); scores.push(s); notes.push(`Glass ${round + 1}: ${say}`); c.mark(scores, 2, s);
      await wait(1.5);
      if (!round) { await tween(.4, k => { for (const m of [glass, liquid]) m.position.x = at.x - 4.4 * k; jug.position.y = home.y + 2.4 * k; }, ease.in); for (const m of [glass, liquid, jug]) c.remove(m); }
    }
    return { score: avg(scores), note: notes.join('. ') };
  },
};

// ---------------------------------------------------------------- 3. basketball
const RIM = { R: .47, y: 3.42, z: -3.9 }, BALL = .25;
const SHOTS = [ // sweep = seconds for the marker to cross the bar, box = width of the green, drift = how far the green slides
  { sweep: 1.15, box: .17, drift: 0, task: 'Stop the bar in the green' },
  { sweep: .9, box: .13, drift: 0, task: 'Faster bar, smaller green' },
  { sweep: 1.0, box: .14, drift: .17, task: 'Last shot: the green moves' },
];
const hoops = {
  id: 'hoops', place: 'court', day: .9, az: .7, name: 'Nothing but net', task: SHOTS[0].task, how: 'Tap to shoot', icon: 'tap',
  frame: { at: [0, .9, -.6], dir: [0, .1, 1], w: 4.9, h: 8.6, pad: .13, span: 13 },
  async play(c) {
    const spots = [[0, 3.6], [c.r.range(1.9, 2.7) * c.r.sign(), 3.0], [c.r.range(-1, 1), 4.0]], scores = [], notes = [];
    const hoop = mk('hoop'); hoop.position.set(0, RIM.y, RIM.z); c.add(hoop); let sway = 0;
    const netGeo = new THREE.BufferGeometry(), rows = 5, cols = 12, netPos = new Float32Array(rows * cols * 4 * 3); netGeo.setAttribute('position', new THREE.BufferAttribute(netPos, 3));
    const net = new THREE.LineSegments(netGeo, new THREE.LineBasicMaterial({ color: '#ffffff' })); net.frustumCulled = false; hoop.add(net);
    const knot = (r, k, t) => { const y = -r / (rows) * .62, a = (k + (r % 2) * .5) / cols * 6.283, R = lerp(.46, .24, Math.pow(r / rows, .7)) * (1 + sway * .5 * Math.sin(r * 1.3 - t * 14)); return [Math.cos(a) * R, y * (1 - sway * .35 * Math.sin(t * 16)), Math.sin(a) * R]; };
    const stopNet = onUpdate((dt, t) => {
      sway *= Math.exp(-dt * 3.2);
      let o = 0; for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { const a = knot(r, k, t); for (const b of [knot(r + 1, k, t), knot(r + 1, k + (r % 2 ? 1 : -1), t)]) { netPos.set(a, o); netPos.set(b, o + 3); o += 6; } }
      netGeo.attributes.position.needsUpdate = true;
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL, 28, 20), ballSkin()); ball.castShadow = true; c.add(ball);
    for (let round = 0; round < 3; round++) {
      const S = SHOTS[round], [sx, sz] = spots[round], from = V(sx, 1.35, sz), home = c.r.range(.38, .8 - S.drift * .6), ph = c.r() * 6.28; if (round) c.task(S.task);
      c.meter({ at: 0, box: home, width: S.box });
      if (round) flyTo(c.view({ at: [sx * .45, .9, -.6], dir: [sx * .13, .1, 1] }), .7, 0);
      const back = ball.position.clone(); await tween(round ? .5 : .01, k => ball.position.lerpVectors(back, from, k));
      // The marker runs up and down the bar while you dribble. One tap shoots.
      let t = 0, at = 0, dir = 1, box = home, low = false;
      const slide = onUpdate(dt => {
        t += dt; const p = t / S.sweep % 2; at = p < 1 ? p : 2 - p; dir = p < 1 ? 1 : -1; box = home + Math.sin(t * 1.7 + ph) * S.drift * Math.min(1, t * 2);
        c.meter({ at, box, width: S.box }); const y = Math.abs(Math.cos(t * Math.PI / .62)); ball.position.y = lerp(.18 + BALL, from.y, y); ball.rotation.x -= dt * 2; if (y < .2 && !low) { low = true; sfx.bounce(.22); } else if (y > .5) low = false;
      });
      await new Promise(done => input.on({ down: () => { input.off(); done(); } })); slide();
      const gap = Math.abs(at - box), half = S.box / 2, edge = half + .012, green = gap <= edge, out = Math.max(0, gap - edge)      /* touching the box counts */, early = (box - at) * dir > 0, ms = Math.max(1, Math.round(out * S.sweep * 1000));
      c.meter({ at, box, width: S.box, end: green ? 'hit' : 'miss' }); sfx.tap(); const low0 = ball.position.y; await tween(.1, k => { ball.position.y = lerp(low0, from.y, k); });
      sfx.whoosh();
      const vel = aimShot(from, green, green ? gap / half : out, early);
      const res = await flight(ball, vel, { rim: s => { sfx.rim(); shake(.12 * s); }, floor: s => { sfx.bounce(s); }, net: clean => { sway = 1; sfx.swish(); if (clean) { hitStop(60, .15); kick(-3); } } });
      const s = green ? Math.round(1000 - 130 * Math.pow(Math.min(1, gap / half), 1.5)) : Math.round(480 * Math.exp(-out / .13)), say = green ? (gap < half * .3 ? 'Perfect swish!' : 'Swish!') : `${ms} ms too ${early ? 'early' : 'late'}`;
      if (res.made) burst(c.world(V(0, RIM.y - .5, RIM.z)), { n: 22, speed: 2.4, up: 2, size: .09 });
      c.pop(V(0, RIM.y + 1.5, RIM.z), say, s, 1.5); scores.push(s); notes.push(green ? 'swish' : say); c.mark(scores, 3, s);
      await wait(.95);
    }
    c.meter(); stopNet(); return { score: avg(scores), note: notes.join(', ').replace(/^./, x => x.toUpperCase()) };
  },
};
let ballMat;
function ballSkin() {
  if (ballMat) return ballMat;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const x = cv.getContext('2d'); x.fillStyle = '#f0802a'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#2b1a12'; x.lineWidth = 4;
  for (const u of [0, 64, 128, 192, 256]) { x.beginPath(); x.moveTo(u, 0); x.lineTo(u, 128); x.stroke(); } x.beginPath(); x.moveTo(0, 64); x.lineTo(256, 64); x.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return ballMat = new THREE.MeshStandardMaterial({ map: t, roughness: .6 });
}
// Ball physics in fixed steps, so a shot can be tried out in advance and then plays back exactly the same.
const STEP = 1 / 360;
const thrown = (from, vel) => ({ p: from.clone(), v: vel.clone(), t: 0, d: null, made: false, touch: false, hits: 0 });
function stepBall(b, on) {
  const { p, v } = b, h = STEP; b.t += h; const py = p.y; v.y -= 9.8 * h; p.addScaledVector(v, h); const dx = p.x, dz = p.z - RIM.z, r = Math.hypot(dx, dz) || 1e-5;
  const nx = dx / r * (r - RIM.R), ny = p.y - RIM.y, nz = dz / r * (r - RIM.R), q = Math.hypot(nx, ny, nz);        // nearest point of the ring
  if (q < BALL + .035) { const k = 1 / q, vn = (v.x * nx + v.y * ny + v.z * nz) * k; if (vn < 0) { const j = -1.55 * vn; v.x += nx * k * j; v.y += ny * k * j; v.z += nz * k * j; b.touch = true; if (-vn > .6) on?.rim(Math.min(1, -vn / 5)); } const push = BALL + .035 - q; p.x += nx * k * push; p.y += ny * k * push; p.z += nz * k * push; }
  const bz = RIM.z - .56; if (p.z < bz + BALL && p.z > bz - .3 && Math.abs(dx) < 1.05 + BALL * .6 && p.y > RIM.y - .12 - BALL * .5 && p.y < RIM.y + 1.3 && v.z < 0) { p.z = bz + BALL; v.z *= -.62; b.touch = true; on?.rim(.6); }
  if (!b.made && py > RIM.y && p.y <= RIM.y) { b.d = Math.min(b.d ?? 99, r); if (r < RIM.R - .04) { b.made = true; on?.net(!b.touch); v.x *= .25; v.z *= .25; v.y *= .55; } }
  if (p.y < .18 + BALL) { p.y = .18 + BALL; if (Math.abs(v.y) > .8) on?.floor(Math.min(1, Math.abs(v.y) / 8)); v.y = Math.abs(v.y) * .66; v.x *= .85; v.z *= .85; b.hits++; }
  if (p.z < -6.1 && v.z < 0) v.z *= -.4;
}
const over = b => b.hits > 1 || b.t > 4.5;
function wouldScore(from, vel) { const b = thrown(from, vel); while (!b.made && !over(b)) stepBall(b); return b.made; }
// Green drops it through the hoop. A miss comes up short (early) or long (late), and is tried in advance to be sure it stays out.
function aimShot(from, green, amount, early) {
  const way = V(-from.x, 0, RIM.z - from.z).normalize(), el = 1, rise = RIM.y - from.y;
  const to = off => { const D = Math.hypot(from.x, RIM.z - from.z) + off, v = Math.sqrt(9.8 * D * D / (2 * Math.cos(el) ** 2 * (D * Math.tan(el) - rise))); return way.clone().multiplyScalar(v * Math.cos(el)).setY(v * Math.sin(el)); };
  if (green) { for (let k = Math.min(1, amount); k > .1; k -= .15) { const v = to((early ? -.08 : .1) * k); if (wouldScore(from, v)) return v; } return to(0); }
  const side = early ? -1 : 1; for (let off = lerp(.5, 1.7, clamp(amount / .5)); off < 3; off += .06) { const v = to(side * off); if (!wouldScore(from, v)) return v; }
  return to(-1.4);
}
export const _shot = { aimShot, wouldScore };
function flight(ball, vel, on) {
  return new Promise(done => {
    const b = thrown(ball.position, vel); let left = 0, rested = 0;
    const stop = onUpdate(dt => {
      for (left += dt; left >= STEP; left -= STEP) stepBall(b, on);
      ball.position.copy(b.p); ball.rotation.x += b.v.z * dt * 3; ball.rotation.z -= b.v.x * dt * 3; if (b.made) rested += dt;
      if (rested > .75 || over(b)) { stop(); onUpdateFor(1.2, dt2 => { b.v.y -= 9.8 * dt2; b.p.addScaledVector(b.v, dt2); if (b.p.y < .18 + BALL) { b.p.y = .18 + BALL; b.v.y = Math.abs(b.v.y) * .6; } ball.position.copy(b.p); }); done(b); }
    });
  });
}
function onUpdateFor(sec, fn) { let t = 0; const stop = onUpdate(dt => { t += dt; if (t > sec) return stop(); fn(dt); }); }

// ---------------------------------------------------------------- 4. park on the line
const park = {
  id: 'park', place: 'street', day: 1.2, az: .6, name: 'Mind the ducks', task: 'Stop with your bumper on the line', how: 'Hold to drive, let go to brake', icon: 'hold',
  frame: { at: [-7.4, 1.1, .2], dir: [.12, .5, 1], w: 11, h: 6, pad: .14, span: 17 },
  async play(c) {
    const scores = [], notes = [], car = new THREE.Group(), body = mk('car', mats.shiny); car.add(body);
    const wheels = [[-.92, .72], [.95, .72], [-.92, -.72], [.95, -.72]].map(([x, z]) => { const w = mk('wheel', mats.shiny); w.position.set(x, .31, z); car.add(w); return w; }); c.add(car);
    const ducks = [0, 1, 2, 3].map(i => { const d = mk('duck'); d.scale.setScalar(i ? .8 : 1.25); c.add(d); return { d, x: 0, z: 0, fly: 0 }; });
    const line = new THREE.Mesh(new THREE.BoxGeometry(.16, .02, 3.3), solid('#ffffff', .7, { emissive: '#ffffff', emissiveIntensity: .15 })); line.receiveShadow = true; c.add(line);
    const zebra = Array.from({ length: 6 }, (_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, .015, .42), solid('#f4f1e8', .8)); m.receiveShadow = true; c.add(m); return m; });
    const wet = new THREE.Mesh(new THREE.PlaneGeometry(40, 5.2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4f7fae', roughness: .05, transparent: true, opacity: 0 })); wet.position.y = .088; c.add(wet);
    const marks = []; let L = 0;
    for (let round = 0; round < 2; round++) {
      L = c.r.range(3.2, 6.8); line.position.set(L, .09, .85); zebra.forEach((m, i) => m.position.set(L + 1.65, .088, -2.2 + i * .86));
      ducks.forEach((q, i) => { q.fly = 0; q.x = L + 1.6 + (i % 2) * .3; q.o = i * .75; });
      marks.forEach(m => c.remove(m)); marks.length = 0;
      if (round) { c.task('Now it has rained. Longer to stop!'); sfx.splash(); tween(.8, k => { wet.material.opacity = .42 * k; }); }
      let x = -12.5, v = 0, held = false, phase = 0, scared = false; const acc = 7.5, dec = round ? 5.2 : 10.5, top = round ? 10.5 : 12.5, snd = loop('engine'), skid = loop('skid');
      input.on({ down: () => { if (!phase) { held = true; phase = 1; sfx.clack(.5); } }, up: () => { if (phase === 1) { held = false; phase = 2; } } });
      let lean = 0, view = -9.6;
      await new Promise(done => {
        const stop = onUpdate((dt, t) => {
          if (phase === 1) v = Math.min(top, v + acc * dt); else if (phase === 2) v = Math.max(0, v - dec * dt);
          if (phase === 1 && x > L + 5) { phase = 2; held = false; }
          x += v * dt; lean = damp(lean, phase === 1 ? .045 : phase === 2 && v > 0 ? -.06 : 0, 8, dt);
          car.position.set(x, .085, .85); body.rotation.z = lean; body.position.y = Math.sin(t * 32) * .008 * (v > 0 ? 1 : .5); wheels.forEach(w => { if (phase === 1 || v < 5 || !round) w.rotation.z -= v * dt / .31 * (phase === 2 ? .35 : 1); });
          view = damp(view, x + 3.2, 5, dt); setFrame(c.view({ at: [view, 1.1, .2] }));
          snd.set(phase === 1 ? .11 : v > 0 ? .05 : .03, 48 + v * 9); skid.set(phase === 2 && v > .6 ? (round ? .1 : .16) : 0, round ? 900 : 2300);
          if (phase === 2 && v > .8) { for (const z of [.13, 1.57]) { const m = new THREE.Mesh(MARK, MARKM); m.position.set(x - .95, .092, z); m.scale.x = Math.max(.1, v * dt * 1.2); c.add(m); marks.push(m); } if (Math.random() < .5) puff(c.world(V(x - 1.1, .2, .85 + (Math.random() - .5) * 1.4)), { n: 1, color: round ? '#cfe8f7' : '#e9e6df', size: .28, speed: .5, up: .7 }); }
          if (!scared && x + 1.5 > L + .75) { scared = true; sfx.quack(); shake(.35); ducks.forEach(q => { q.vy = 4 + Math.random() * 2; q.fly = .01; }); }
          ducks.forEach((q, i) => { if (q.fly) { q.fly += dt; q.vy -= 5 * dt; q.d.position.y = Math.max(.09, q.d.position.y + q.vy * dt); q.d.position.x += 2.2 * dt; q.d.rotation.z = Math.sin(t * 26 + i) * .35; } else { const s = Math.sin(t * .55 - q.o * .42), f = Math.cos(t * .55 - q.o * .42); q.d.position.set(q.x, .09 + Math.abs(Math.sin(t * 9 + i)) * .05, .1 + s * 2); q.d.rotation.set(Math.sin(t * 9 + i) * .1, f > 0 ? -Math.PI / 2 : Math.PI / 2, 0); } });
          if (phase === 2 && v <= 0) { stop(); done(); }
        });
      });
      input.off(); snd.stop(); skid.stop(); sfx.clack(); tween(.35, k => { body.rotation.z = Math.sin(k * Math.PI * 2) * .035 * (1 - k); });
      const off = x + 1.5 - L, s = curve(off, off > 0 ? .55 : .8), cm = Math.round(Math.abs(off) * 100), say = cm === 0 ? 'On the line!' : cm < 100 ? `${cm} cm ${off > 0 ? 'over' : 'short'}` : `${(cm / 100).toFixed(1)} m ${off > 0 ? 'over' : 'short'}`;
      c.pop(V(x + .6, 2.5, .85), say, s, 1.7); scores.push(s); notes.push(`${round ? 'Wet' : 'Dry'}: ${say.toLowerCase().replace('!', '')}`); c.mark(scores, 2, s); await wait(1.5);
    }
    return { score: avg(scores), note: notes.join('. ') };
  },
};
const MARK = new THREE.BoxGeometry(1, .004, .2), MARKM = new THREE.MeshStandardMaterial({ color: '#23252c', roughness: 1 });

// ---------------------------------------------------------------- 5. stack the tower
let winTex;
function floorMesh(w, h, d, color) {
  if (!winTex) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#e9edf0'; x.fillRect(0, 0, 128, 14); x.fillStyle = '#d4dade'; x.fillRect(0, 118, 128, 10);
    x.fillStyle = '#ffffff'; x.fillRect(28, 28, 72, 76); x.fillStyle = '#4d7f9f'; x.fillRect(34, 34, 60, 64); x.fillStyle = '#8fc4dc'; x.beginPath(); x.moveTo(34, 76); x.lineTo(76, 34); x.lineTo(94, 34); x.lineTo(34, 94); x.fill(); x.fillStyle = '#fff'; x.fillRect(61, 34, 6, 64);
    winTex = new THREE.CanvasTexture(cv); winTex.colorSpace = THREE.SRGBColorSpace; winTex.wrapS = THREE.RepeatWrapping; winTex.anisotropy = 4;
  }
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv; // faces: +x -x +y -y +z -z, four corners each
  for (let i = 0; i < 24; i++) { const f = i >> 2; if (f < 2) uv.setX(i, (uv.getX(i) - .5) * d); else if (f > 3) uv.setX(i, (uv.getX(i) - .5) * w); else uv.setXY(i, .02, .5); }
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: winTex, color, roughness: .7 })); m.castShadow = m.receiveShadow = true; return m;
}
const stack = {
  id: 'stack', place: 'site', day: 1.7, az: 1.0, name: 'Tower of seven', task: 'Drop each floor dead straight', how: 'Tap to drop', icon: 'tap',
  frame: { at: [0, 1.6, 0], dir: [.72, .5, 1], w: 7.6, h: 6.6, pad: .16, span: 13 },
  async play(c) {
    const N = 7, H = .92, cols = ['#ff9d76', '#ffd166', '#7bdcb5', '#7cc4ff', '#c7a6ff', '#ff9ec4', '#ffe08a'], scores = [];
    let top = { x: 0, z: 0, w: 3, d: 3 }, y = .41, run = 0, viewY = 1.6;
    const hook = mk('hook'), rope = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1, 6), solid('#3a3d44')); c.add(hook); c.add(rope);
    const follow = onUpdate(dt => { viewY = damp(viewY, y + 1.2, 3, dt); setFrame(c.view({ at: [0, viewY, 0] })); });
    for (let i = 0; i < N; i++) {
      const ax = i % 2 ? 'z' : 'x', m = floorMesh(top.w, H, top.d, cols[i]), amp = 3.7, w = (1.75 + i * .2), ph = c.r() * 6.28; let live = true, s0 = 0; c.add(m);
      const hy = y + 1.5; m.position.set(top.x, hy, top.z);
      const swing = onUpdate(dt => {
        if (!live) return; s0 += dt; const k = Math.sin(s0 * w + ph) * amp * Math.min(1, s0 * 3); m.position[ax] = top[ax] + k; m.position.y = hy; m.rotation[ax === 'x' ? 'z' : 'x'] = Math.cos(s0 * w + ph) * .03;
        hook.position.set(m.position.x, hy + H / 2, m.position.z); rope.position.set(m.position.x, hy + H / 2 + 7.3, m.position.z); rope.scale.y = 13;
      });
      await new Promise(done => input.on({ down: () => { input.off(); done(); } }));
      live = false; swing(); sfx.clack(); m.rotation.set(0, 0, 0);
      const from = m.position.y, land = y + H / 2; tween(.35, k => { hook.position.y = from + H / 2 + k * 2; });
      await tween(.17, k => { m.position.y = lerp(from, land, k); }, ease.in);
      const off = m.position[ax] - top[ax], span = ax === 'x' ? top.w : top.d, miss = Math.abs(off) >= span - .1; let s = miss ? 0 : curve(off, .62), say;
      if (miss) {
        say = 'Missed!'; run = 0; sfx.bad(); fall(c, m, ax, Math.sign(off), y);
      } else if (Math.abs(off) < .075) {
        s = 1000; run++; say = run > 1 ? `Perfect ×${run}` : 'Perfect'; m.position[ax] = top[ax]; y += H; sfx.thud(.8); sfx.chime(run + 1); hitStop(50); kick(-2);
        const ring = new THREE.Mesh(new THREE.RingGeometry(.96, 1, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true })); ring.position.set(top.x, y + .02, top.z); c.add(ring); tween(.55, k => { ring.scale.set(top.w * .72 * (1 + k * .5), 1, top.d * .72 * (1 + k * .5)); ring.material.opacity = 1 - k; });
      } else {
        run = 0; say = `${Math.round(Math.abs(off) * 100)} cm out`; const keep = span - Math.abs(off), mid = top[ax] + off / 2, cutAt = top[ax] + Math.sign(off) * (span / 2 + Math.abs(off) / 2);
        c.remove(m); const size2 = (len, at) => { const q = floorMesh(ax === 'x' ? len : top.w, H, ax === 'z' ? len : top.d, cols[i]); q.position.set(top.x, land, top.z); q.position[ax] = at; c.add(q); return q; };
        size2(keep, mid); fall(c, size2(Math.abs(off), cutAt), ax, Math.sign(off), y); top = { ...top, [ax]: mid, [ax === 'x' ? 'w' : 'd']: keep }; y += H; sfx.thud(); shake(.25);
      }
      if (!miss) puff(c.world(V(top.x, y - H, top.z)), { n: 8, color: '#efe3cc', size: .5, speed: 2.4, up: .2, spread: 1.2 });
      c.pop(V(top.x, y + .9, top.z), say, s, .9); scores.push(s); c.mark(scores, N, s); await wait(i === N - 1 ? .2 : .32);
    }
    hook.visible = rope.visible = false; const flag = mk('flag'); flag.position.set(top.x, y, top.z); c.add(flag); tween(.5, k => flag.scale.setScalar(Math.max(.01, k)), ease.back); sfx.good(); follow(); await flyTo(c.view({ at: [0, y * .5 + .5, 0], w: 9, h: y + 3.4 }), 1, 0); await wait(.8);
    const perfect = scores.filter(s => s === 1000).length; return { score: avg(scores), note: perfect ? `${perfect} of ${N} floors perfectly straight` : `Top floor is ${Math.round(top.w * top.d / 9 * 100)}% of full size` };
  },
};
function fall(c, m, ax, dir, y0) {
  let vy = 0, t = 0, hit = false; const stop = onUpdate(dt => { t += dt; vy -= 13 * dt; m.position.y += vy * dt; m.position[ax] += dir * 1.7 * dt; m.rotation[ax === 'x' ? 'z' : 'x'] += (ax === 'x' ? -dir : dir) * 2.4 * dt; if (!hit && m.position.y < .5) { hit = true; sfx.thud(.7); shake(.2); puff(c.world(V(m.position.x, .3, m.position.z)), { n: 8, color: '#e8d2a8', size: .6, speed: 1.8 }); m.visible = false; } if (t > 3) { stop(); c.remove(m); } });
}

export const setA = [slicer, pour, hoops, park, stack];
