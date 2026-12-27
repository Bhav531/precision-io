// Challenges 6-10: archery, sand circle, putting, clock, rocket.
import * as THREE from 'three';
import { V, tween, ease, wait, onUpdate, shake, hitStop, kick, clamp, lerp, damp, smooth, curve, setFrame, flyTo, input, camera, size, clock as time } from './core.js';
import { mk, mats, solid, burst, puff, glow, react } from './world.js';
import { sfx, loop } from './audio.js';
import { avg } from './stages-a.js';

// ---------------------------------------------------------------- 6. archery in the wind
const archer = {
  id: 'bow', place: 'archery', day: 2.05, az: .8, name: 'Read the wind', task: 'Hit the gold', how: 'Hold and drag to aim, let go to shoot', icon: 'aim',
  frame: { at: [0, 1.75, -11], dir: [0, .035, 1], w: 4.4, h: 4.1, fov: 20, pad: .2, span: 15 },
  async play(c) {
    const T = V(0, 1.95, -11), R = 1.25, scores = [], notes = [], tgt = mk('target'); tgt.position.copy(T); c.add(tgt);
    const bow = mk('bow', mats.toy, false), nocked = mk('arrow', mats.toy, false), string = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(), V(), V()]), new THREE.LineBasicMaterial({ color: '#ffffff' })), held = new THREE.Group();
    held.add(bow, nocked, string); c.add(held); string.frustumCulled = false;
    const ringM = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }), ring = new THREE.Mesh(new THREE.TorusGeometry(1, .045, 8, 40), ringM), dot = new THREE.Mesh(new THREE.CircleGeometry(.032, 14), new THREE.MeshBasicMaterial({ color: '#e5262b', depthTest: false, transparent: true }));
    ring.renderOrder = dot.renderOrder = 9; c.add(ring); c.add(dot);
    const flagPole = mk('flag'); flagPole.position.set(2.05, 0, -11.4); flagPole.scale.setScalar(1.25); c.add(flagPole);
    let wind = 0; const gusts = onUpdate((dt, t) => { flagPole.rotation.y = wind >= 0 ? Math.sin(t * 7) * .12 : Math.PI + Math.sin(t * 7) * .12; flagPole.scale.x = .35 + Math.abs(wind) * .22; if (Math.random() < Math.abs(wind) * dt * 1.6) puff(c.world(V(-Math.sign(wind) * 3 + Math.random() * 2, .5 + Math.random() * 3, -10 + Math.random() * 3)), { n: 1, color: '#ffffff', size: .07, speed: .1, up: 0, life: 1.1, grow: 1, drag: 0, dir: V(wind * Math.cos(c.S.yaw) * 1.4, 0, -wind * Math.sin(c.S.yaw) * 1.4) }); });
    for (let round = 0; round < 3; round++) {
      wind = Math.round(c.r.range(1.2, 2.6 + round) * 10) / 10 * c.r.sign(); c.note(`Wind ${Math.abs(wind).toFixed(1)}`, wind > 0 ? 'right' : 'left', Math.min(3, Math.ceil(Math.abs(wind) / 1.3)));
      const aim = V(c.r.range(.7, 1.3) * c.r.sign(), c.r.range(-.5, .9), 0), at = aim.clone(); let pull = 0, drawn = false, age = 0, grab = null; ring.visible = dot.visible = nocked.visible = true;
      const upd = onUpdate((dt, t) => {
        age = drawn ? age + dt : 0; pull = damp(pull, drawn ? 1 : 0, 6, dt);
        const amp = drawn ? .34 * Math.exp(-age * 1.7) + .035 + Math.max(0, age - 3.2) * .07 : .05;      // settles, then your arm tires
        at.set(aim.x + Math.sin(t * 2.3) * amp + Math.sin(t * 5.1) * amp * .3, aim.y + Math.cos(t * 1.9) * amp + Math.sin(t * 4.3) * amp * .3, 0);
        ring.position.set(T.x + at.x, T.y + at.y, T.z + .4); dot.position.copy(ring.position); const s = .14 + amp * 1.1; ring.scale.set(s, s, 1); ringM.color.set(drawn && amp < .06 ? '#ffe14a' : '#ffffff');
        const eye = c.S.group.worldToLocal(camera.position.clone()), to = V(T.x + at.x, T.y + at.y, T.z).sub(eye).normalize(); held.position.copy(eye).addScaledVector(to, 5.4).add(V(Math.min(.7, .66 * size.aspect), -.74, 0)); held.lookAt(c.world(V(T.x + at.x, T.y + at.y, T.z)).multiplyScalar(-1).addScaledVector(c.world(held.position.clone()), 2)); held.rotateZ(.42); held.scale.setScalar(.62);
        nocked.position.set(0, 0, -1.05 + pull * .5); const p = string.geometry.attributes.position; p.setXYZ(0, 0, 1.03, .02); p.setXYZ(1, 0, 0, .02 + pull * .5); p.setXYZ(2, 0, -1.03, .02); p.needsUpdate = true;
      });
      await new Promise(done => input.on({
        down: q => { drawn = true; grab = { q, a: aim.clone() }; sfx.tick(.2); },
        move: (q, down) => { if (!down || !grab) return; const h = Math.tan(camera.fov * Math.PI / 360) * camera.position.distanceTo(c.world(T)); aim.set(clamp(grab.a.x + (q.x - grab.q.x) * h * size.aspect, -2.4, 2.4), clamp(grab.a.y + (q.y - grab.q.y) * h, -1.7, 2.1), 0); },
        up: () => { if (!drawn) return; if (age < .25) { drawn = false; return c.tip('Hold to draw the bow, then let go'); } input.off(); done(); },
      }));
      const shot = at.clone(), land = shot.clone().add(V(wind * .16, -.02, 0)); drawn = false; ring.visible = dot.visible = false; nocked.visible = false; sfx.twang(); kick(3);
      const arrow = mk('arrow'), from = held.position.clone(), to = T.clone().add(land), d = Math.hypot(land.x, land.y), hit = d < R + .05; if (!hit) to.z -= 1.4; c.add(arrow); arrow.scale.setScalar(.85); let last = from.clone();
      await tween(.42, k => { const p = from.clone().lerp(T.clone().add(shot), k); p.x += wind * .16 * k * k; p.y += Math.sin(Math.PI * k) * .25 - .02 * k; p.z = lerp(from.z, to.z, k); arrow.position.copy(p); const dir = p.clone().sub(last); if (dir.lengthSq() > 1e-6) arrow.quaternion.setFromUnitVectors(V(0, 0, -1), dir.normalize()); last = p; }, ease.linear);
      upd();
      if (hit) { sfx.thud(.9); shake(.3); hitStop(60); arrow.position.copy(to); arrow.position.z += .02; tween(.5, (k, q) => { arrow.rotation.y = Math.sin(q * 40) * .06 * (1 - q); }); tween(.3, k => { tgt.position.z = T.z - .1 * Math.sin(Math.PI * k); }); puff(c.world(to), { n: 5, color: '#ffe9b0', size: .12, speed: 1 }); } else { sfx.bad(); arrow.position.y = Math.max(.1, arrow.position.y); }
      const s = hit ? Math.round(clamp(curve(Math.max(0, d - .04), .58), 0, 1000)) : 0, say = !hit ? 'Missed' : d < .1 ? 'Dead centre!' : d < .25 ? 'Gold!' : `${Math.round(d * 40)} cm out`;
      if (d < .25) burst(c.world(to), { n: 18, speed: 1.8, up: 1.4, size: .06, life: 1 });
      c.pop(T.clone().add(V(0, R + .3, 0)), say, s, 1.2); scores.push(s); notes.push(say.toLowerCase().replace('!', '')); c.mark(scores, 3, s); await wait(1.05);
      const settle = tween(.01, () => {}); held.position.y -= 50; await settle;
    }
    gusts(); c.note(''); return { score: avg(scores), note: notes.join(', ').replace(/^./, x => x.toUpperCase()) };
  },
};

// ---------------------------------------------------------------- 7. rake a perfect circle
const zen = {
  id: 'circle', place: 'zen', day: 2.45, az: .9, name: 'Zen circle', task: 'Rake one perfect circle', how: 'Draw around the rock without lifting', icon: 'circle',
  frame: { at: [0, .1, 0], dir: [0, 1, .3], w: 11.6, h: 11.4, pad: .14, span: 11 },
  async play(c) {
    const S = 1024, W = 11, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d'), px = v => (v / W + .5) * S;
    x.fillStyle = '#efdcb2'; x.fillRect(0, 0, S, S); for (let i = 0; i < 9000; i++) { x.fillStyle = Math.random() < .5 ? 'rgba(160,120,70,.10)' : 'rgba(255,255,255,.18)'; x.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
    for (let y = 10; y < S; y += 17) { x.strokeStyle = 'rgba(150,112,66,.17)'; x.lineWidth = 4; x.beginPath(); x.moveTo(0, y); x.lineTo(S, y); x.stroke(); x.strokeStyle = 'rgba(255,250,232,.42)'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(0, y + 4); x.lineTo(S, y + 4); x.stroke(); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(W, W).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 })); sand.position.y = .06; sand.receiveShadow = true; c.add(sand);
    const stone = mk('rock'); stone.position.set(0, .02, 0); c.add(stone);
    const rake = mk('rake'); rake.visible = false; c.add(rake); let head = 0;
    let pts = [], fit;
    for (;;) {
      pts = await new Promise(done => {
        let list = null, snd = null; const at = q => c.hit(q, V(0, 1, 0), V(0, .07, 0));
        const groove = (a, b) => {
          const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L; x.lineCap = 'butt';
          x.strokeStyle = '#efdcb2'; x.lineWidth = .86 / W * S; x.beginPath(); x.moveTo(px(a.x), px(a.z)); x.lineTo(px(b.x), px(b.z)); x.stroke(); x.lineCap = 'round';
          for (let i = -2; i <= 2; i++) for (const [o, w, col] of [[0, 8, 'rgba(146,104,56,.62)'], [.055, 4, 'rgba(255,252,238,.85)']]) { const k = i * .175 + o; x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(px(a.x + nx * k), px(a.z + nz * k)); x.lineTo(px(b.x + nx * k), px(b.z + nz * k)); x.stroke(); }
          tex.needsUpdate = true;
        };
        input.on({
          keys: false, down: q => { const h = at(q); if (!h) return; list = [h]; rake.visible = true; rake.position.set(h.x, .07, h.z); snd = loop('sand'); },
          move: (q, down) => {
            if (!down || !list) return; const h = at(q); if (!h) return; h.x = clamp(h.x, -5.3, 5.3); h.z = clamp(h.z, -5.3, 5.3); const l = list[list.length - 1], dx = h.x - l.x, dz = h.z - l.z, L = Math.hypot(dx, dz); if (L < .07) return;
            groove(l, h); list.push(h); rake.position.set(h.x, .07, h.z); let a = Math.atan2(-dx, -dz); while (a - head > Math.PI) a -= 6.2832; while (a - head < -Math.PI) a += 6.2832; head = lerp(head, a, .35); rake.rotation.y = head; snd.set(clamp(L * .9, .05, .2), 1500 + L * 900);
            if (Math.random() < .3) puff(c.world(V(h.x, .15, h.z)), { n: 1, color: '#f3e4c0', size: .16, speed: .5, up: .4 });
          },
          up: () => { if (!list) return; snd.stop(); input.off(); const l = list; list = null; done(l); },
        });
      });
      fit = fitCircle(pts); if (fit && fit.turn > 4.4 && fit.r > .75) break;
      c.tip('Go all the way round the rock'); x.fillStyle = '#efdcb2'; x.fillRect(0, 0, S, S); tex.needsUpdate = true; rake.visible = false;
    }
    rake.visible = false;
    // Show the circle you were aiming for.
    const ideal = new THREE.Mesh(new THREE.TorusGeometry(fit.r, .035, 8, 90).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e5262b' })); ideal.position.set(fit.x, .13, fit.z); ideal.geometry.setDrawRange(0, 0); c.add(ideal);
    const total = ideal.geometry.index.count; let n = -1; await tween(1, k => { ideal.geometry.setDrawRange(0, Math.floor(total * k / 3) * 3); if (Math.floor(k * 16) !== n) { n = Math.floor(k * 16); sfx.tick(k); } }, ease.io);
    const gap = clamp((6.2832 - fit.turn) / 6.2832), round = clamp(1 - fit.rms * 1.9 - gap * .6 - Math.max(0, fit.join - .12) * .22), s = Math.round(curve((1 - round) * 100, 11, 1.25));
    c.pop(V(fit.x, .4, fit.z), `${(round * 100).toFixed(1)}% round`, s, 2.2); c.mark([s], 1, s); await wait(1.7);
    return { score: s, note: `Your circle was ${(round * 100).toFixed(1)}% round` };
  },
};
export function fitCircle(p) {                      // least squares (Kåsa)
  if (p.length < 12) return null;
  let sx = 0, sz = 0; for (const q of p) { sx += q.x; sz += q.z; } const mx = sx / p.length, mz = sz / p.length; let a = 0, b = 0, d = 0, e = 0, f = 0;
  for (const q of p) { const u = q.x - mx, v = q.z - mz, w = u * u + v * v; a += u * u; b += u * v; d += v * v; e += u * w; f += v * w; }
  const det = a * d - b * b; if (Math.abs(det) < 1e-6) return null;
  const x = (e * d - f * b) / det / 2, z = (f * a - e * b) / det / 2, cx = x + mx, cz = z + mz, r = Math.sqrt(x * x + z * z + (a + d) / p.length); let dev = 0, turn = 0, last = null;
  for (const q of p) { const k = Math.hypot(q.x - cx, q.z - cz) / r - 1; dev += k * k; const t = Math.atan2(q.z - cz, q.x - cx); if (last !== null) { let g = t - last; if (g > Math.PI) g -= 6.2832; if (g < -Math.PI) g += 6.2832; turn += g; } last = t; }
  const A = p[0], B = p[p.length - 1], over = Math.abs(turn) > 6.2832;
  return { x: cx, z: cz, r, rms: Math.sqrt(dev / p.length), turn: Math.min(6.2832, Math.abs(turn)), join: Math.abs(Math.hypot(A.x - cx, A.z - cz) - Math.hypot(B.x - cx, B.z - cz)) / r * (over ? .7 : 1) };
}

// ---------------------------------------------------------------- 8. putt across a slope
const ROLL = 3.4;      // the arrow shows where the ball would stop on flat ground: metres of roll per metre of pull
const putt = {
  id: 'putt', place: 'golf', day: 2.75, az: .95, name: 'Read the green', task: 'Putt it in. The green is not flat', how: 'Pull back. The arrow ends where it would stop on flat grass', icon: 'pull',
  frame: { at: [0, .4, .4], dir: [0, .72, 1], w: 8.6, h: 11, pad: .14, span: 13 },
  async play(c) {
    const R = 6.4, scores = [], notes = [];
    for (let round = 0; round < 2; round++) {
      const a = c.r.range(-.5, .5) + (c.r() < .5 ? 0 : Math.PI), k = c.r.range(.022, .034) + round * .008, gx = Math.cos(a) * k, gz = Math.sin(a) * k * .6, bump = { x: c.r.range(-1.4, 1.4), z: c.r.range(-1, 1), h: c.r.range(.07, .12) * (round ? 1 : 0) };
      const base = Math.hypot(gx, gz) * R + .07, G = (x, z) => base + gx * x + gz * z + bump.h * Math.exp(-((x - bump.x) ** 2 + (z - bump.z) ** 2) / 1.6), hole = V(c.r.range(-1.6, 1.6), 0, -3.2 - round * .4), start = V(c.r.range(-1.3, 1.3), 0, 4.2);
      const g = new THREE.CircleGeometry(R, 72).rotateX(-Math.PI / 2), green = new THREE.Group();
      const geo = new THREE.RingGeometry(.001, R, 72, 26).rotateX(-Math.PI / 2), p = geo.attributes.position, col = []; g.dispose();
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), rr = Math.hypot(x, z), h = G(x, z); p.setY(i, rr > R - .02 ? 0 : h); const t = clamp((h - .05) / (base * 1.7)), stripe = Math.floor((x + 20) / 1.05) % 2 ? .035 : 0; const q = new THREE.Color().setRGB(lerp(.19, .62, t) + stripe, lerp(.5, .86, t) + stripe, lerp(.24, .36, t), THREE.SRGBColorSpace); if (rr > R - .5) q.multiplyScalar(.72); col.push(q.r, q.g, q.b); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
      const turf = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 })); turf.receiveShadow = true; green.add(turf);
      const cup = new THREE.Mesh(new THREE.CircleGeometry(.23, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#14251a' })), lip = new THREE.Mesh(new THREE.RingGeometry(.23, .27, 28).rotateX(-Math.PI / 2), solid('#ffffff')); const hy = G(hole.x, hole.z); cup.position.set(hole.x, hy + .02, hole.z); lip.position.set(hole.x, hy + .024, hole.z);
      const up = V(-gx, 1, -gz).normalize(); for (const m of [cup, lip]) m.quaternion.setFromUnitVectors(V(0, 1, 0), up);
      const pin = mk('flag'); pin.position.set(hole.x, hy, hole.z); green.add(cup, lip, pin); c.add(green);
      // Drops running downhill show which way it breaks.
      const flow = new THREE.InstancedMesh(new THREE.SphereGeometry(.05, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .6 }), 46), seeds = Array.from({ length: 46 }, () => ({ x: 0, z: 0, t: Math.random() * 2 })), mm = new THREE.Matrix4(); green.add(flow);
      const place = s => { const u = Math.sqrt(Math.random()) * (R - .8), w = Math.random() * 6.283; s.x = Math.cos(w) * u; s.z = Math.sin(w) * u; s.t = 0; }; seeds.forEach(place); seeds.forEach(s => { s.t = Math.random() * 2; });
      const grad = (x, z) => { const e = .02; return [(G(x + e, z) - G(x - e, z)) / (2 * e), (G(x, z + e) - G(x, z - e)) / (2 * e)]; };
      const drops = onUpdate(dt => { seeds.forEach((s, i) => { s.t += dt; const [a1, b1] = grad(s.x, s.z); s.x -= a1 * dt * 11; s.z -= b1 * dt * 11; if (s.t > 2 || Math.hypot(s.x, s.z) > R - .6) place(s); const q = Math.sin(Math.PI * s.t / 2); mm.makeScale(q, q * .4, q).setPosition(s.x, G(s.x, s.z) + .03, s.z); flow.setMatrixAt(i, mm); }); flow.instanceMatrix.needsUpdate = true; });
      const ball = new THREE.Mesh(new THREE.SphereGeometry(.14, 20, 14), solid('#ffffff', .3)); ball.castShadow = true; c.add(ball); const set = (x, z) => ball.position.set(x, G(x, z) + .14, z); set(start.x, start.z);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(.09, .02, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .9 })), tip = new THREE.Mesh(new THREE.ConeGeometry(.17, .34, 3).rotateX(-Math.PI / 2), bar.material); bar.visible = tip.visible = false; c.add(bar); c.add(tip);
      const vel = await new Promise(done => {
        let a0 = null; const at = q => c.hit(q, V(0, 1, 0), V(0, base, 0));
        const calc = q => { const h = at(q); if (!h || !a0) return null; const dx = a0.x - h.x, dz = a0.z - h.z, L = Math.min(3.3, Math.hypot(dx, dz)); return L < .15 ? null : { L, x: dx / Math.hypot(dx, dz), z: dz / Math.hypot(dx, dz) }; };
        input.on({
          keys: false, down: q => { a0 = at(q); sfx.tap(); },
          move: (q, down) => { if (!down) return; const s = calc(q); bar.visible = tip.visible = !!s; if (!s) return; const len = s.L * ROLL, y = G(start.x, start.z) + .13; bar.scale.z = len; bar.position.set(start.x + s.x * len / 2, y + .1, start.z + s.z * len / 2); bar.rotation.y = tip.rotation.y = Math.atan2(-s.x, -s.z); tip.position.set(start.x + s.x * (len - .1), y + .1, start.z + s.z * (len - .1)); if (Math.floor(s.L * 5) !== a0.n) { a0.n = Math.floor(s.L * 5); sfx.tick(s.L / 3.4); } },
          up: q => { const s = calc(q); bar.visible = tip.visible = false; if (!s) return c.tip('Pull back from the ball, then let go'); input.off(); const v = Math.sqrt(2 * 1.45 * s.L * ROLL); done({ x: s.x * v, z: s.z * v }); },
        });
      });
      sfx.clack(); let near = 99;
      const holed = await new Promise(done => {
        let t = 0; const stop = onUpdate(dt => {
          t += dt; const n = 4, h = dt / n;
          for (let i = 0; i < n; i++) {
            const b = ball.position, [a1, b1] = grad(b.x, b.z), sp = Math.hypot(vel.x, vel.z), out = Math.hypot(b.x, b.z) > R - .5, mu = out ? 7 : 1.45; vel.x -= 9.8 * a1 * h * (out ? .3 : 1); vel.z -= 9.8 * b1 * h * (out ? .3 : 1); const s2 = Math.hypot(vel.x, vel.z), f = Math.max(0, s2 - mu * h) / (s2 || 1); vel.x *= f; vel.z *= f; set(b.x + vel.x * h, b.z + vel.z * h);
            const d = Math.hypot(b.x - hole.x, b.z - hole.z); near = Math.min(near, d); if (d < .21 && sp < 3.4) { stop(); return done(true); } if (d < .25 && sp >= 3.4 && !vel.lip) { vel.lip = true; sfx.rim(); vel.x *= .75; vel.z *= .75; }
            if (Math.hypot(b.x, b.z) > R + 1.2) { stop(); return done(false); }
          }
          ball.rotation.x += vel.z * dt * 6; ball.rotation.z -= vel.x * dt * 6; const s3 = Math.hypot(vel.x, vel.z), [a2, b2] = grad(ball.position.x, ball.position.z); if ((s3 < .05 && Math.hypot(a2, b2) * 9.8 < 1.45) || t > 9) { stop(); done(false); }
        });
      });
      const d = Math.hypot(ball.position.x - hole.x, ball.position.z - hole.z), s = holed ? 1000 : Math.min(930, curve(Math.max(0, d - .2), 1.4)), say = holed ? 'In the hole!' : `${Math.round(d * 100)} cm away`;
      if (holed) { const b = ball.position.clone(); sfx.clack(); await tween(.22, k => { ball.position.set(lerp(b.x, hole.x, k), lerp(b.y, hy - .3, k * k), lerp(b.z, hole.z, k)); }); sfx.chime(5); burst(c.world(V(hole.x, hy + .2, hole.z)), { n: 26, speed: 2, up: 3.6, size: .09 }); tween(.7, (k, q) => { pin.rotation.z = Math.sin(q * 24) * .13 * (1 - q); }); }
      c.pop(V(hole.x, hy + 2.1, hole.z), say, s, 1.4); scores.push(s); notes.push(say.toLowerCase().replace('!', '')); c.mark(scores, 2, s); await wait(1.25); drops(); if (!round) { c.remove(green); c.remove(ball); c.remove(bar); c.remove(tip); }
    }
    return { score: avg(scores), note: `First putt ${notes[0]}, second ${notes[1]}` };
  },
};

// ---------------------------------------------------------------- 9. stop the clock
const clockwork = {
  id: 'clock', place: 'clock', day: 3, az: .75, name: 'Stroke of twelve', task: 'Stop the hand on the red mark', how: 'Tap to stop', icon: 'tap',
  frame: { at: [0, 9, 2.2], dir: [.16, .05, 1], w: 6.1, h: 6.3, pad: .27, span: 9 },
  async play(c) {
    const Z = 2.33, minute = mk('minute'), hour = mk('hour'), scores = [], notes = []; minute.position.set(0, 9, Z + .1); hour.position.set(0, 9, Z); c.add(hour); c.add(minute);
    const pip = new THREE.Mesh(new THREE.ConeGeometry(.17, .34, 3), solid('#e5262b', .5, { emissive: '#e5262b', emissiveIntensity: .6 })); c.add(pip);
    const arc = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#e5262b', transparent: true, opacity: .55, side: THREE.DoubleSide })); arc.position.set(0, 9, Z + .02); c.add(arc);
    const skin = minute.material = solid('#1b1d24', .5).clone(); skin.transparent = true; let last = -1, a = c.r() * 6.283;
    for (let round = 0; round < 3; round++) {
      let hr = 12; if (round) { do hr = 1 + Math.floor(c.r() * 11); while (hr === last); } last = hr; const goal = hr % 12 * Math.PI / 6, period = [2.7, 2.05, 2.4][round], w = 6.2832 / period; arc.visible = false;
      if (round === 2) c.task('Last one: the hand vanishes. Feel the beat');
      const h0 = hour.rotation.z, pa = { v: pip.userData.a ?? goal }; tween(.4, k => { hour.rotation.z = lerp(h0, -goal, k); const q = lerp(pa.v, goal, k); pip.position.set(Math.sin(q) * 2.42, 9 + Math.cos(q) * 2.42, Z + .12); pip.rotation.z = Math.PI - q; }); pip.userData.a = goal;
      let sec = -1, seen = 0; const spin = onUpdate((dt, t) => {
        a += w * dt; seen += dt; minute.rotation.z = -a; const n = Math.floor(a / 6.2832 * 12); if (n !== sec) { sec = n; sfx.tick(((n % 12) + 12) % 12 === hr % 12 ? 1 : .1); }
        const e = Math.sin(t * 6) * .04 + 1; pip.scale.setScalar(e); skin.opacity = round === 2 ? damp(skin.opacity, seen > period * 1.1 ? 0 : 1, 7, dt) : 1;
      });
      await new Promise(done => input.on({ down: () => { input.off(); done(); } })); spin(); skin.opacity = 1; sfx.thud(.7); sfx.clack(); shake(.22); hitStop(50);
      let off = (a - goal) % 6.2832; if (off > Math.PI) off -= 6.2832; if (off < -Math.PI) off += 6.2832; const deg = Math.abs(off) * 180 / Math.PI, s = curve(Math.max(0, deg - .35), 15), ms = Math.round(Math.abs(off) / w * 1000);
      arc.geometry.dispose(); arc.geometry = new THREE.RingGeometry(.25, 1.95, 40, 1, Math.PI / 2 - goal - (off > 0 ? off : 0), Math.abs(off)); arc.visible = deg > .5;
      const say = deg < .8 ? 'Bang on!' : `${deg.toFixed(1)}° ${off > 0 ? 'late' : 'early'}`; tween(.4, (k, q) => { minute.rotation.z = -a + Math.sin(q * 26) * .035 * (1 - q); });
      if (s > 900) { sfx.bell(); burst(c.world(V(0, 12.6, 1.6)), { n: 16, speed: 2.4, up: 2.4, size: .1 }); }
      c.pop(V(0, 10.1, Z + .3), say, s, 1.2); scores.push(s); notes.push(`${ms} ms`); c.mark(scores, 3, s); await wait(1.2);
    }
    return { score: avg(scores), note: `Off by ${notes[0]}, ${notes[1]}, then ${notes[2]} blind` };
  },
};

// ---------------------------------------------------------------- 10. land the rocket
const lander = {
  id: 'rocket', place: 'pad', day: 4, az: .8, name: 'Soft landing', task: 'Land softly on the bullseye', how: 'Hold left or right side to fire and lean', icon: 'rocket',
  frame: { at: [0, 5.6, 0], dir: [.06, .13, 1], w: 9.5, h: 13.5, pad: .12, span: 16 },
  async play(c) {
    const DECK = 1.22, ship = new THREE.Group(), hull = mk('rocket', mats.shiny); ship.add(hull); c.add(ship);
    const flameM = new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: .92 }), coreM = new THREE.MeshBasicMaterial({ color: '#fff6cf' }), flame = new THREE.Group(), f1 = new THREE.Mesh(new THREE.ConeGeometry(.32, 1.7, 14).rotateX(Math.PI).translate(0, -.75, 0), flameM), f2 = new THREE.Mesh(new THREE.ConeGeometry(.17, 1.0, 12).rotateX(Math.PI).translate(0, -.42, 0), coreM); flame.add(f1, f2); flame.position.y = .42; ship.add(flame);
    const side = c.r.sign(), wind = c.r.range(.12, .3) * c.r.sign(); let x = side * c.r.range(2.6, 3.6), y = 15.5, vx = -side * .35, vy = -1.2, tilt = 0, burn = 0, fuel = 1, held = false; const snd = loop('thrust');
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1, 6), new THREE.MeshBasicMaterial({ color: '#ff5a4a', transparent: true, opacity: .5 })), spot = new THREE.Mesh(new THREE.RingGeometry(.3, .38, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff5a4a', transparent: true, opacity: .9 })); c.add(beam); c.add(spot);
    input.on({ down: () => { held = true; }, up: () => { held = false; } }); const keys = { l: false, r: false };
    const kd = e => { const on = e.type === 'keydown'; if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.l = on; else if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.r = on; else return; e.preventDefault(); }; addEventListener('keydown', kd); addEventListener('keyup', kd); c.clean(() => { removeEventListener('keydown', kd); removeEventListener('keyup', kd); snd.stop(); glow.intensity = 0; });
    let fy = 7.4, fuelShown = -1;
    const end = await new Promise(done => {
      const stop = onUpdate((dt, t) => {
        const steer = keys.l || keys.r ? (keys.r ? .75 : 0) - (keys.l ? .75 : 0) : clamp(input.x * Math.max(.8, size.aspect) * 1.1, -1, 1), on = (held || keys.l || keys.r) && fuel > 0; burn = damp(burn, on ? 1 : 0, 12, dt); fuel = Math.max(0, fuel - (on ? dt / 9.5 : 0));
        tilt = damp(tilt, on ? -steer * .36 : 0, 4.5, dt); const F = 6.8 * burn; vx += (-Math.sin(tilt) * F * 1.15 + wind) * dt; vx *= Math.exp(-.25 * dt); vy += (Math.cos(tilt) * F - 3) * dt; x += vx * dt; y += vy * dt; if (y > 17) { y = 17; vy = Math.min(0, vy); } x = clamp(x, -7, 7);
        ship.position.set(x, y, 0); ship.rotation.z = tilt; hull.position.x = Math.sin(t * 60) * .012 * burn; const fl = burn * (.8 + .25 * Math.sin(t * 47) + .1 * Math.sin(t * 91)); flame.scale.set(.6 + .4 * burn, Math.max(.001, fl), .6 + .4 * burn); flame.visible = burn > .03;
        glow.position.copy(c.world(V(x, y - .6, .6))); glow.intensity = burn * 42; snd.set(burn * .34, 260 + burn * 420);
        const floor = Math.abs(x) < 4.95 ? DECK : -1, alt = Math.max(.01, y - floor); beam.position.set(x, floor + alt / 2, 0); beam.scale.y = alt; spot.position.set(x, floor + .04, 0); spot.scale.setScalar(1 + alt * .09); const safe = vy > -1.7; beam.material.color.set(safe ? '#7dffb0' : '#ff5a4a'); spot.material.color.copy(beam.material.color);
        if (burn > .4 && alt < 4 && Math.random() < burn * .7) { const k = Math.random() * 6.28; puff(c.world(V(x, floor + .15, 0)), { n: 1, color: '#d9dbe8', size: .7, speed: .3, up: .15, life: .9, dir: V(Math.cos(k) * 3.2, .3, Math.sin(k) * 3.2) }); }
        else if (burn > .4 && Math.random() < .4) puff(c.world(V(x + Math.sin(tilt) * 1.3, y - 1, 0)), { n: 1, color: '#ffcf87', size: .3, speed: .3, life: .4, dir: V(0, -3, 0) });
        const f = Math.ceil(fuel * 20); if (f !== fuelShown) { fuelShown = f; c.gauge('Fuel', fuel); }
        fy = damp(fy, clamp(y * .52 + 1.3, 4.1, 9), 3, dt); setFrame(c.view({ at: [x * .25, fy, 0], h: clamp(y + 5, 9, 15) }));
        if (y <= floor) { y = floor; stop(); done({ x, v: -vy, tilt: Math.abs(tilt), deck: floor === DECK }); }
      });
    });
    input.off(); snd.stop(); glow.intensity = 0; beam.visible = spot.visible = false; flame.visible = false; c.gauge();
    const crash = !end.deck || end.v > 4.6 || end.tilt > .5, d = Math.abs(end.x), soft = curve(Math.max(0, end.v - .55), 1.9), mid = curve(Math.max(0, d - .06), 1.35); let s = Math.round((soft + mid) / 2); if (!end.deck) s = 0; else if (crash) s = Math.round(mid * .3);
    const at = V(end.x, end.deck ? DECK : -.4, 0);
    if (crash) { ship.visible = false; sfx.boom(); shake(1); hitStop(90); kick(8); puff(c.world(at.clone().add(V(0, 1, 0))), { n: 26, color: '#ff9b3d', size: 1.3, speed: 5, up: 2, life: 1 }); puff(c.world(at.clone().add(V(0, 1, 0))), { n: 16, color: '#565b6b', size: 1.6, speed: 3, up: 2.5, life: 1.7 }); burst(c.world(at.clone().add(V(0, 1.2, 0))), { n: 30, colors: ['#ffffff', '#e5422f', '#aeb7c0'], speed: 6, up: 5, size: .2, life: 2.2 }); }
    else { sfx.thud(1); shake(.18 + end.v * .12); c.squash(ship, 1 - Math.min(.22, end.v * .09)); tween(.3, k => { ship.rotation.z = lerp(tilt, 0, k); }); for (let i = 0; i < 14; i++) { const k = i / 14 * 6.283; puff(c.world(at.clone().add(V(0, .15, 0))), { n: 1, color: '#e6e8f2', size: .8, speed: .2, life: 1.1, dir: V(Math.cos(k) * 4, .2, Math.sin(k) * 4) }); } }
    const say = !end.deck ? 'Missed the pad' : crash ? 'Too fast!' : `${Math.round(d * 100)} cm off, ${end.v.toFixed(1)} m/s`; c.pop(V(end.x, (crash ? 3 : 5.4), 0), say, s, 2.2); c.mark([s], 1, s); await wait(.9);
    if (s >= 600) await fireworks(c, 5); else await wait(.8);
    return { score: s, note: !end.deck ? 'The pad was that way' : crash ? `Hit the pad at ${end.v.toFixed(1)} m/s` : `Touched down ${Math.round(d * 100)} cm from centre at ${end.v.toFixed(1)} m/s` };
  },
};
export async function fireworks(c, n) {
  for (let i = 0; i < n; i++) { const p = c.world(V((Math.random() - .5) * 13, 8 + Math.random() * 5, -6 - Math.random() * 5)); burst(p, { n: 34, speed: 7, up: 1, size: .17, life: 1.5, g: 4, drag: 1.9, colors: [['#ffcb1f', '#fff3b0'], ['#ff6b8b', '#ffd0da'], ['#5cc8ff', '#d9f3ff'], ['#7dffb0', '#e4ffef']][i % 4] }); sfx.boom(); if (i < 3) react('pad', 1, 2); await wait(.32); }
}

export const setB = [archer, zen, putt, clockwork, lander];
export { time, smooth, flyTo };
