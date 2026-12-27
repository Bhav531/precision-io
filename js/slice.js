// Cut a closed mesh with a plane and measure both pieces.
import * as THREE from 'three';

// Returns [front, back]; each has the outer surface, the cut face, and its share of the volume.
export function slice(geometry, plane) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const P = g.attributes.position, N = g.attributes.normal, K = g.attributes.color, cs = K.itemSize;
  const o = plane.coplanarPoint(new THREE.Vector3());      // volumes measured from a point on the cut, so the cut face adds nothing
  const side = () => ({ pos: [], nor: [], col: [], vol: 0 }), out = [side(), side()], segs = [];
  const vert = i => ({ p: new THREE.Vector3().fromBufferAttribute(P, i), n: new THREE.Vector3().fromBufferAttribute(N, i), c: Array.from({ length: cs }, (_, k) => K.array[i * cs + k]) });
  const mid = (a, b, t) => ({ p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), c: a.c.map((v, k) => v + (b.c[k] - v) * t) });
  const u = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3();
  const tri = (s, a, b, c) => {
    for (const q of [a, b, c]) { s.pos.push(q.p.x, q.p.y, q.p.z); s.nor.push(q.n.x, q.n.y, q.n.z); s.col.push(...q.c); }
    s.vol += u.subVectors(a.p, o).dot(v.subVectors(b.p, o).cross(w.subVectors(c.p, o))) / 6;
  };
  for (let i = 0; i < P.count; i += 3) {
    const t = [vert(i), vert(i + 1), vert(i + 2)], d = t.map(q => { const x = plane.distanceToPoint(q.p); return Math.abs(x) < 1e-7 ? 1e-7 : x; });
    const pos = d.filter(x => x > 0).length;
    if (pos === 3) { tri(out[0], ...t); continue; }
    if (pos === 0) { tri(out[1], ...t); continue; }
    const k = [0, 1, 2].find(j => (d[j] > 0) === (pos === 1));   // the corner alone on its side
    const a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3], da = d[k], db = d[(k + 1) % 3], dc = d[(k + 2) % 3];
    const ab = mid(a, b, da / (da - db)), ac = mid(a, c, da / (da - dc)), one = out[pos === 1 ? 0 : 1], two = out[pos === 1 ? 1 : 0];
    tri(one, a, ab, ac); tri(two, ab, b, c); tri(two, ab, c, ac);
    segs.push([ab.p, ac.p]);
  }
  const loops = chain(segs), total = Math.abs(out[0].vol) + Math.abs(out[1].vol);
  return out.map((s, i) => {
    const n = plane.normal.clone().multiplyScalar(i ? 1 : -1), sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
    sg.setAttribute('normal', new THREE.Float32BufferAttribute(s.nor, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(s.col, cs));
    return { skin: sg, ...cap(loops, n), normal: n, share: Math.abs(s.vol) / (total || 1) };
  });
}

function chain(segs) {
  const key = p => `${Math.round(p.x * 2e4)},${Math.round(p.y * 2e4)},${Math.round(p.z * 2e4)}`, map = new Map();
  segs.forEach((s, i) => s.forEach((p, e) => { const k = key(p); if (!map.has(k)) map.set(k, []); map.get(k).push([i, e]); }));
  const used = new Set(), loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used.has(i)) continue;
    used.add(i); const loop = [segs[i][0]]; let end = segs[i][1];
    for (;;) {
      const next = (map.get(key(end)) || []).find(([j]) => !used.has(j));
      if (!next) break;
      loop.push(end); used.add(next[0]); end = segs[next[0]][1 - next[1]];
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops.sort((a, b) => b.length - a.length);
}

function cap(loops, n) {
  const ax = new THREE.Vector3(Math.abs(n.y) < .9 ? 0 : 1, Math.abs(n.y) < .9 ? 1 : 0, 0).cross(n).normalize(), ay = n.clone().cross(ax);
  const pos = [], nor = [], centre = new THREE.Vector3(); let count = 0;
  for (const l of loops) {
    let flat = l.map(p => new THREE.Vector2(p.dot(ax), p.dot(ay))), pts = l;
    if (THREE.ShapeUtils.isClockWise(flat)) { flat = flat.reverse(); pts = l.slice().reverse(); }
    for (const t of THREE.ShapeUtils.triangulateShape(flat, [])) for (const i of t) { pos.push(pts[i].x, pts[i].y, pts[i].z); nor.push(n.x, n.y, n.z); }
    for (const p of pts) { centre.add(p); count++; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return { cap: g, rim: loops[0] || [], centre: centre.divideScalar(count || 1), ax, ay };
}
