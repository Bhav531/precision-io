// The island: models, terrain, sea, sky, time of day, spectators, particles.
import * as THREE from 'three';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { scene, renderer, onAlways, V, rng, lerp, clamp, smooth, clock, damp, reduced } from './core.js';

// ---------------------------------------------------------------- models from Blender
const geos = {};
export async function loadModels(progress) {
  const res = await fetch('./models.json');
  if (!res.ok) throw new Error('models ' + res.status);
  const total = 2_100_000, rd = res.body?.getReader();
  let text;
  if (rd) {
    const parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; progress(Math.min(.96, got / total)); }
    text = await new Blob(parts).text();
  } else text = await res.text();
  const bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; };
  const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); });
  for (const [name, m] of Object.entries(JSON.parse(text))) {
    const q = new Uint16Array(bytes(m.p)), p = new Float32Array(q.length), c8 = new Uint8Array(bytes(m.c)), c = new Float32Array(c8.length);
    for (let i = 0; i < q.length; i++) p[i] = m.lo[i % 3] + q[i] / 65535 * m.span;
    for (let i = 0; i < c8.length; i++) c[i] = i % 4 === 3 ? c8[i] / 255 : lin[c8[i]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes(m.nr)), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(c, 4));
    g.setIndex(new THREE.BufferAttribute(m.w === 16 ? new Uint16Array(bytes(m.i)) : new Uint32Array(bytes(m.i)), 1));
    g.computeBoundingSphere(); geos[name] = g;
  }
  progress(1);
}
export const geo = name => geos[name];

const night = { value: 0 };
function toyMaterial(opts) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, ...opts });
  m.onBeforeCompile = sh => {
    sh.uniforms.uNight = night;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * vColor.a * (uNight * 1.5 + .06);');
  };
  return m;
}
export const mats = { toy: toyMaterial({ roughness: .72 }), shiny: toyMaterial({ roughness: .26 }) };
export function mk(name, mat = mats.toy, cast = true) {
  const m = new THREE.Mesh(geos[name], mat); m.castShadow = cast; m.receiveShadow = true; return m;
}
export const solid = (color, rough = .6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });

// ---------------------------------------------------------------- stations
// Local +z points out to sea, which is where most cameras stand.
export const stations = {
  kitchen: { x: 0, z: 44, y: .8, hx: 6, hz: 5 },
  court: { x: 31, z: 33, y: .5, hx: 10.5, hz: 8 },
  street: { x: 46, z: 0, y: .5, hx: 21, hz: 8 },
  site: { x: 33, z: -31, y: .8, hx: 8.5, hz: 8 },
  archery: { x: 3, z: -40, y: 1.1, hx: 8, hz: 14 },
  zen: { x: -28, z: -34, y: .7, hx: 9, hz: 9 },
  golf: { x: -46, z: -3, y: 1.2, hx: 9, hz: 9 },
  clock: { x: 0, z: 0, y: 5, hx: 8, hz: 7, yaw: 0 },
  pad: { x: -37, z: 35, y: .3, hx: 9, hz: 8 },
};
for (const s of Object.values(stations)) {
  s.yaw ??= Math.atan2(s.x, s.z);
  s.group = new THREE.Group(); s.group.position.set(s.x, s.y, s.z); s.group.rotation.y = s.yaw; s.group.updateMatrixWorld(true);
}
const toLocal = (s, x, z) => { const dx = x - s.x, dz = z - s.z, c = Math.cos(s.yaw), n = Math.sin(s.yaw); return [dx * c - dz * n, dx * n + dz * c]; };
function boxDist(s, x, z) {
  const [lx, lz] = toLocal(s, x, z), a = Math.abs(lx) - s.hx, b = Math.abs(lz) - s.hz;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0);
}

// ---------------------------------------------------------------- terrain
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), u = x - xi, v = z - zi, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return lerp(lerp(hash(xi, zi), hash(xi + 1, zi), a), lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), a), b);
}
export function height(x, z) {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  let h = 1 + 2.6 * vnoise(x * .07 + 9, z * .07 + 4) * smooth(8, 26, r) + 4 * Math.exp(-((r / 17) ** 2));
  const edge = 60 + 3.5 * Math.sin(a * 3 + 1) + 2.5 * Math.sin(a * 7);
  h = lerp(h, -4.5, smooth(edge - 9, edge + 8, r));
  for (const s of Object.values(stations)) { const d = boxDist(s, x, z); if (d < 6) h = lerp(s.y - .06, h, smooth(0, 6, d)); }
  return h;
}
const SEA = -.75, SPAN = 180;
const PATH = [[0, 37], [16, 40], [24, 27], [37, 14], [36, -12], [26, -22], [12, -23], [-8, -23], [-19, -27], [-36, -20], [-36, 8], [-30, 24], [-18, 38]];

function buildGround() {
  const n = 150, g = new THREE.PlaneGeometry(SPAN, SPAN, n, n).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  // Paint: grass, beach and paths in one picture.
  const S = 1024, k = 256, small = document.createElement('canvas'); small.width = small.height = k;
  const sx = small.getContext('2d'), img = sx.createImageData(k, k);
  const deep = new Uint8Array(k * k * 4), mix = (a, b, t) => [0, 1, 2].map(i => lerp(a[i], b[i], t));
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
    const x = (i + .5) / k * SPAN - SPAN / 2, z = (j + .5) / k * SPAN - SPAN / 2, h = height(x, z), o = (j * k + i) * 4;
    let c = mix([104, 184, 74], [139, 208, 92], smooth(.3, .7, vnoise(x * .16, z * .16)));
    c = mix(c, [84, 163, 70], .5 * smooth(.55, .8, vnoise(x * .06 + 40, z * .06)));
    c = mix([246, 221, 160], c, smooth(.12, .75, h + (vnoise(x * .5, z * .5) - .5) * .35));
    c = mix([214, 186, 128], c, smooth(-1.4, -.5, h));
    img.data.set([c[0], c[1], c[2], 255], o);
    deep[o] = clamp((h + 5) / 10) * 255; deep[o + 3] = 255;
  }
  sx.putImageData(img, 0, 0);
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  c.imageSmoothingQuality = 'high'; c.drawImage(small, 0, 0, S, S);
  const px = v => (v / SPAN + .5) * S, curveTo = new THREE.CatmullRomCurve3(PATH.map(([x, z]) => V(x, 0, z)), true, 'catmullrom', .6);
  const ring = curveTo.getSpacedPoints(220), spokes = [[[0, 37], [2, 24], [0, 8]], [[-18, 38], [-26, 36], [-31, 34]], [[24, 27], [27, 31]]];
  const trace = pts => { c.beginPath(); pts.forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](px(q.x), px(q.z))); };
  const lines = [ring, ...spokes.map(s => new THREE.CatmullRomCurve3(s.map(([x, z]) => V(x, 0, z))).getSpacedPoints(40))];
  c.lineCap = c.lineJoin = 'round';
  for (const [w, col] of [[3.1, 'rgba(92,150,58,.55)'], [2.5, '#d9bd84'], [1.9, '#efd9a8']]) for (const l of lines) { trace(l); c.lineWidth = w / SPAN * S; c.strokeStyle = col; c.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: .95 })); ground.receiveShadow = true;
  scene.add(ground);
  const dt = new THREE.DataTexture(deep, k, k); dt.magFilter = dt.minFilter = THREE.LinearFilter; dt.needsUpdate = true;
  return { depth: dt, path: lines.flat() };
}

// ---------------------------------------------------------------- sea and sky
const U = {
  uT: { value: 0 }, uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
  uSun: { value: V(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uShal: { value: new THREE.Color() },
  uStars: { value: 0 }, uDepth: { value: null }, uFoam: { value: 1 },
};
function buildSky() {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: U,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 d; uniform vec3 uTop,uMid,uHor,uSun,uSunCol; uniform float uStars,uT;
      float h3(vec3 p){ return fract(sin(dot(p,vec3(17.1,61.7,113.5)))*43758.5453); }
      void main(){ vec3 n = normalize(d); float y = max(n.y,0.);
        vec3 c = mix(uHor,uMid,smoothstep(0.,.22,y)); c = mix(c,uTop,smoothstep(.16,.75,y));
        float s = max(dot(n,uSun),0.); c += uSunCol*(pow(s,900.)*3.+pow(s,40.)*.22+pow(s,6.)*.10);
        if(uStars>0.){ vec3 q=n*90.; vec3 id=floor(q); float r=h3(id); vec3 f=fract(q)-.5; float st=smoothstep(.985,1.,r)*smoothstep(.32,.0,length(f)); c += st*uStars*(.6+.4*sin(uT*2.+r*900.))*smoothstep(.02,.25,y); }
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
}
function buildSea(depth) {
  U.uDepth.value = depth;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: U, transparent: true,
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }',
    fragmentShader: `varying vec3 w; uniform float uT,uFoam; uniform vec3 uDeep,uShal,uHor,uSun,uSunCol; uniform sampler2D uDepth;
      vec2 h2(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
      float cell(vec2 p){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),o=h2(i+g); o=.5+.38*sin(uT*.7+6.283*o); float d=length(g+o-f); if(d<a){b=a;a=d;}else if(d<b)b=d; } return b-a; }
      void main(){ vec2 uv = w.xz/${SPAN.toFixed(1)}+.5; float inside = step(max(abs(uv.x-.5),abs(uv.y-.5)),.495);
        float h = mix(-5., texture2D(uDepth,uv).r*10.-5., inside), dep = ${SEA.toFixed(2)}-h;
        float near = 1.-smoothstep(0.,3.4,dep); vec3 c = mix(uDeep,uShal,near*.9);
        float dist = distance(w.xz,cameraPosition.xz), fade = 1.-smoothstep(50.,190.,dist);
        float line = 1.-smoothstep(.02,.09,cell(w.xz*.32)); c = mix(c, uShal*1.12, line*.38*fade);
        float wave = sin(dep*5.2-uT*1.5+sin(w.x*.4)+cos(w.z*.36)); float foam = smoothstep(.42,.0,dep)+smoothstep(.72,.95,wave)*smoothstep(1.9,.25,dep)*.75;
        c = mix(c, vec3(1.), clamp(foam,0.,1.)*uFoam);
        vec3 v = normalize(cameraPosition-w), n = normalize(vec3(sin(w.x*.8+uT)*.05+sin(w.z*2.1-uT*1.3)*.04,1.,cos(w.z*.7+uT*.8)*.05+cos(w.x*1.9+uT)*.04));
        c += uSunCol*pow(max(dot(reflect(-uSun,n),v),0.),90.)*.8;
        c = mix(c,uHor,smoothstep(170.,470.,dist));
        gl_FragColor = vec4(c, mix(.55,1.,smoothstep(0.,1.1,dep)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sea.position.y = SEA; scene.add(sea);
}

// ---------------------------------------------------------------- one day, morning to night
const C = h => new THREE.Color(h);
const DAY = [ // top, middle, horizon, sun colour, sun power, sun height, ground bounce, fill, stars, deep sea, shallow sea, lamps
  ['#4FA9EA', '#A6DBF5', '#FBEBD3', '#FFE2B8', 3.1, 40, '#D9AE86', 1.15, 0, '#2B9CC4', '#7FE3DA', 0],
  ['#2E8FE6', '#7CC8F6', '#DDF2FB', '#FFF4DE', 3.5, 58, '#DDB78F', 1.25, 0, '#1C8FC6', '#76E4DD', 0],
  ['#3B8FDB', '#97CDEB', '#FFE6BF', '#FFDDA6', 3.3, 38, '#DDB085', 1.15, 0, '#2389B8', '#83DCCB', 0],
  ['#4668B8', '#EE9C86', '#FFC27A', '#FFB46B', 2.9, 20, '#B97F72', 1.0, .12, '#2D6C9C', '#F0B392', .45],
  ['#0B1236', '#1F2F6B', '#4A5C9E', '#AFC4FF', 1.25, 44, '#3A3F63', .85, 1, '#122C5C', '#3C79A6', 1],
].map(r => ({ top: C(r[0]), mid: C(r[1]), hor: C(r[2]), sun: C(r[3]), pow: r[4], el: r[5], bounce: C(r[6]), fill: r[7], stars: r[8], deep: C(r[9]), shal: C(r[10]), lamps: r[11] }));
const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1), sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536); sun.shadow.bias = -.0006; sun.shadow.normalBias = .035;
Object.assign(sun.shadow.camera, { near: 1, far: 120 });
export const glow = new THREE.PointLight(0xffa24d, 0, 26, 1.6);
scene.add(hemi, sun, sun.target, glow); scene.fog = new THREE.Fog(0xffffff, 90, 330);
const env = { day: 0, az: 2.4, x: 0, z: 0, y: 0, span: 60 };
export function setSky({ day = env.day, az = env.az, at, span = env.span }) {
  Object.assign(env, { day, az, span }); if (at) { env.x = at.x; env.y = at.y; env.z = at.z; }
  const i = Math.min(DAY.length - 2, Math.floor(day)), t = day - i, a = DAY[i], b = DAY[i + 1], m = (k, o) => o.lerpColors(a[k], b[k], t), n = k => lerp(a[k], b[k], t);
  m('top', U.uTop.value); m('mid', U.uMid.value); m('hor', U.uHor.value); m('deep', U.uDeep.value); m('shal', U.uShal.value);
  m('sun', sun.color); U.uSunCol.value.copy(sun.color); sun.intensity = n('pow'); U.uStars.value = n('stars'); night.value = n('lamps'); U.uFoam.value = lerp(1, .55, night.value);
  hemi.color.lerpColors(U.uMid.value, C('#ffffff'), .82); m('bounce', hemi.groundColor); hemi.intensity = n('fill');
  scene.fog.color.copy(U.uHor.value); scene.environmentIntensity = lerp(.32, .12, night.value);
  const el = THREE.MathUtils.degToRad(n('el')), d = V(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
  U.uSun.value.copy(d); sun.target.position.set(env.x, env.y, env.z); sun.position.copy(sun.target.position).addScaledVector(d, 60);
  const c = sun.shadow.camera; if (c.right !== span) { c.left = c.bottom = -span; c.right = c.top = span; c.updateProjectionMatrix(); }
}
export const sky = env;

// ---------------------------------------------------------------- scattered nature
const dummy = new THREE.Object3D();
function scatter(name, spots, cast = true, tint) {
  if (!spots.length) return;
  const m = new THREE.InstancedMesh(geos[name], mats.toy, spots.length); m.castShadow = cast; m.receiveShadow = true;
  spots.forEach((s, i) => { dummy.position.set(s.x, s.y, s.z); dummy.rotation.set(0, s.r, 0); dummy.scale.setScalar(s.s); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); if (tint) m.setColorAt(i, C(tint(i))); });
  m.computeBoundingSphere(); scene.add(m); return m;
}
function plant(path) {
  const r = rng(77), near = (x, z, d) => path.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < d * d);
  const put = (count, { min = .7, max = 9, clear = 2, tall = false, gap = 0, s0 = .8, s1 = 1.25, way = 2.2 }) => {
    const out = [];
    for (let t = 0; t < count * 14 && out.length < count; t++) {
      const x = r.range(-64, 64), z = r.range(-64, 64), h = height(x, z);
      if (h < min || h > max || near(x, z, way)) continue;
      let ok = true;
      for (const s of Object.values(stations)) {
        const [lx, lz] = toLocal(s, x, z);
        if (boxDist(s, x, z) < clear || (tall && lz > 0 && lz < 34 && Math.abs(lx) < s.hx + 2 + lz * .35)) { ok = false; break; }
      }
      if (!ok || (gap && out.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < gap * gap))) continue;
      out.push({ x, y: h - .05, z, r: r() * 6.28, s: r.range(s0, s1) });
    }
    return out;
  };
  scatter('tree1', put(80, { tall: true, gap: 2.4, s0: .9, s1: 1.45 }));
  scatter('tree2', put(46, { tall: true, gap: 2.2, min: 1.4, s0: .9, s1: 1.6 }));
  scatter('cherry', put(12, { tall: true, gap: 5 }));
  scatter('palm', put(30, { tall: true, min: -.1, max: .75, gap: 2.6, s0: .9, s1: 1.3 }));
  scatter('bush', put(60, { clear: 1 }));
  scatter('stone', put(34, { min: -.7, clear: 1.5, s0: .5, s1: 1.5 }));
  scatter('grass', put(420, { clear: .4, s0: .8, s1: 1.7 }), false);
  scatter('flower', put(170, { clear: .4, s0: .9, s1: 1.5 }), false, i => ['#ffffff', '#ffd3e2', '#fff0a8', '#d9d2ff'][i % 4]);
  const homes = [[14, 18, 1, 2.4], [-14, 17, 2, -2.2], [19, 9, 3, 1.4], [-20, 4, 1, -1.5], [16, -12, 2, .7], [-15, -13, 3, -.6]];
  for (const [x, z, k, a] of homes) { const h = mk('house' + k); h.position.set(x, height(x, z) - .25, z); h.rotation.y = a; h.scale.setScalar(1.15); scene.add(h); }
}
const movers = [];
function buildLife() {
  const lh = mk('lighthouse'); lh.position.set(-66, -.6, 60); lh.scale.setScalar(1.5); scene.add(lh);
  for (const [r, a, s] of [[78, .3, .012], [92, 2.4, -.009], [84, 4.3, .011]]) { const b = mk('boat', mats.toy, false); b.scale.setScalar(1.6); scene.add(b); movers.push(t => { const q = a + t * s; b.position.set(Math.cos(q) * r, SEA + .15 + Math.sin(t * 1.3 + a) * .12, Math.sin(q) * r); b.rotation.set(Math.sin(t + a) * .05, -q - Math.PI / 2 * Math.sign(s), Math.sin(t * .8 + a) * .04); }); }
  for (const [r, y, a, s] of [[40, 27, 1, .02], [62, 34, 3.6, .015]]) { const b = mk('balloon', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide }), false); b.scale.setScalar(1.7); scene.add(b); movers.push(t => { const q = a + t * s; b.position.set(Math.cos(q) * r, y + Math.sin(t * .5 + a) * 1.2, Math.sin(q) * r); b.rotation.y = t * .1; }); }
  const cm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: 0xffffff, emissiveIntensity: .3 }), r = rng(5);
  for (let i = 0; i < 14; i++) { const c = new THREE.Mesh(geos['cloud' + (1 + i % 2)], cm), R = r.range(70, 170), y = r.range(30, 58), a = r() * 6.28; c.scale.setScalar(r.range(2, 4.4)); c.rotation.y = r() * 6; scene.add(c); movers.push(t => { const q = a + t * .0045; c.position.set(Math.cos(q) * R, y, Math.sin(q) * R); }); }
  movers.push(() => { cm.emissiveIntensity = lerp(.38, .03, night.value); });
  const bl = mk('blade'); const w = V(-6.6, 3.1, -6.2); bl.position.copy(w).add(V(Math.sin(.489) * 1.32, 0, Math.cos(.489) * 1.32)); bl.rotation.y = .489; stations.golf.group.add(bl); movers.push(t => { bl.rotation.z = t * .7; });
}

// ---------------------------------------------------------------- spectators
const SHIRTS = ['#ff8a5c', '#ffd23f', '#5cc8ff', '#a98bff', '#ff7fa8', '#6fdc8c', '#fff3dc'];
const SEATS = {
  kitchen: [[-4.1, .19, .4, .6], [4.1, .19, .3, -.6], [3.9, .19, -1.1, -.4], [-4.1, .19, -1.0, .4]],
  court: [-3.4, -2.2, -1, .3, 1.5].flatMap((z, i) => [[-8.1 - (i % 3) * .75, .58 + (i % 3) * .42, z, 1.4], [8.1 + ((i + 1) % 3) * .75, .58 + ((i + 1) % 3) * .42, z, -1.4]]),
  street: [-11, -7.6, -5.4, -1.6, .2, 5.6, 7.6, 8.7, 11.2, 13].map((x, i) => [x, .2, -3.5 - (i % 2) * .35, 0]),
  site: [[-3.4, .1, -5.6, .1], [-1.8, .1, -5.9, 0], [.2, .1, -5.6, 0], [2.0, .1, -5.8, -.1], [3.6, .1, -5.4, -.2], [5.4, .1, 1.7, -.8]],
  archery: [[-4.9, 0, -9, .7], [-4.9, 0, -7.4, .8], [4.9, 0, -9.4, -.7], [4.9, 0, -7.6, -.8], [4.9, 0, -3, -.9], [-4.9, 0, -2.4, .9]],
  zen: [[-6.6, .14, -4.1, .8], [-6.6, .14, -2.6, .9], [6.9, 0, -5.4, -.6], [-1.0, 0, -6.6, 0], [1.0, 0, -6.6, 0]],
  golf: [[-3.6, 0, -6.9, .3], [-1.9, 0, -7.3, .1], [0, 0, -7.2, 0], [1.7, 0, -7.3, -.1], [3.4, 0, -6.8, -.3], [6.6, 0, -.6, -1.2]],
  clock: [[-1.3, 6.3, 2.2, 0], [1.3, 6.3, 2.2, 0], [-2.2, 6.3, 2.2, .1], [2.2, 6.3, 2.2, -.1]],
  pad: [[-7.6, 0, 6.2, 1.0], [-6.6, 0, 6.8, .9], [-8.4, 0, 5.4, 1.1], [-7.4, 1.5, 3.8, 1.0]],
};
let crowd; const fans = [];
function buildCrowd() {
  const r = rng(12);
  for (const [k, list] of Object.entries(SEATS)) for (const [x, y, z, a] of list) { const s = stations[k], p = V(x, y, z); s.group.localToWorld(p); fans.push({ k, p, a: s.yaw + a, s: r.range(1.15, 1.45), o: r() * 6.28, up: 0, vy: 0 }); }
  crowd = new THREE.InstancedMesh(geos.bean, mats.toy, fans.length); crowd.castShadow = crowd.receiveShadow = true; crowd.frustumCulled = false;
  fans.forEach((f, i) => crowd.setColorAt(i, C(SHIRTS[i % SHIRTS.length]))); scene.add(crowd);
}
const mood = { k: '', level: 0, until: 0 };
export function react(k, level, sec = 2.6) { Object.assign(mood, { k, level, until: clock.t + sec }); }
function crowdStep(dt, t) {
  const on = t < mood.until;
  fans.forEach((f, i) => {
    const hot = on && (mood.k === f.k || mood.k === '*');
    if (hot && mood.level > 0 && f.up <= 0) f.vy = (2.2 + 1.7 * mood.level) * (.8 + .4 * Math.sin(f.o * 7 + t));
    if (f.vy || f.up > 0) { f.vy -= 14 * dt; f.up += f.vy * dt; if (f.up <= 0) { f.up = 0; f.vy = 0; } }
    const sad = hot && mood.level < 0 ? 1 : 0, br = Math.sin(t * 2.4 + f.o) * .025, st = clamp(f.vy * .05, -.12, .2);
    dummy.position.set(f.p.x, f.p.y + f.up, f.p.z);
    dummy.rotation.set(sad * .32, f.a + (sad ? Math.sin(t * 9 + f.o) * .22 : 0), hot && mood.level > 0 ? Math.sin(t * 11 + f.o) * .13 : 0);
    dummy.scale.set(f.s * (1 - st * .5), f.s * (1 + br + st - sad * .1), f.s * (1 - st * .5)); dummy.updateMatrix(); crowd.setMatrixAt(i, dummy.matrix);
  });
  crowd.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- particles
class Pool {
  constructor(g, n, mat) { this.m = new THREE.InstancedMesh(g, mat, n); this.m.frustumCulled = false; this.m.castShadow = false; this.n = n; this.i = 0; this.p = Array.from({ length: n }, () => ({ t: 1, life: 0 })); const c = C('#fff'); dummy.scale.setScalar(0); dummy.updateMatrix(); for (let i = 0; i < n; i++) { this.m.setMatrixAt(i, dummy.matrix); this.m.setColorAt(i, c); } scene.add(this.m); }
  add(o) { const i = this.i = (this.i + 1) % this.n; this.p[i] = { t: 0, ...o }; this.m.setColorAt(i, C(o.color)); this.m.instanceColor.needsUpdate = true; this.live = true; }
  step(dt) {
    if (!this.live) return; let any = false;
    this.p.forEach((q, i) => {
      if (!q.life) return;
      q.t += dt; const k = q.t / q.life;
      if (k >= 1) { q.life = 0; dummy.scale.setScalar(0); } else {
        any = true; q.vel.y -= q.g * dt; q.vel.multiplyScalar(Math.exp(-(q.drag || 0) * dt)); q.pos.addScaledVector(q.vel, dt);
        if (q.floor !== undefined && q.pos.y < q.floor) { q.pos.y = q.floor; q.vel.set(0, 0, 0); q.spin = 0; }
        dummy.position.copy(q.pos); dummy.rotation.set(q.a + q.t * q.spin, q.a * 2 + q.t * q.spin * .7, q.a * 3); const s = q.size * (q.grow ? lerp(.4, q.grow, ease1(k)) * (1 - k * k) : Math.min(1, (1 - k) * 4)); dummy.scale.set(s, s, s);
      }
      dummy.updateMatrix(); this.m.setMatrixAt(i, dummy.matrix);
    });
    this.m.instanceMatrix.needsUpdate = true; this.live = any;
  }
}
const ease1 = k => 1 - (1 - k) * (1 - k);
let bits, puffs;
const PARTY = ['#ffcb1f', '#e5422f', '#2f7fe0', '#1fa79b', '#f58ca8', '#ffffff'];
const sph = () => { const u = Math.random() * 2 - 1, a = Math.random() * 6.28, s = Math.sqrt(1 - u * u); return V(s * Math.cos(a), u, s * Math.sin(a)); };
export function burst(pos, { n = 24, colors = PARTY, speed = 4, up = 3, size = .11, life = 1.6, g = 9, drag = 1.2, floor, spread = .1 } = {}) {
  if (reduced) n = Math.ceil(n / 3);
  for (let i = 0; i < n; i++) bits.add({ pos: pos.clone().addScaledVector(sph(), spread), vel: sph().multiplyScalar(speed * (.4 + Math.random() * .8)).add(V(0, up, 0)), g, drag, size: size * (.6 + Math.random() * .8), life: life * (.6 + Math.random() * .6), spin: 6 + Math.random() * 8, a: Math.random() * 6, color: colors[i % colors.length], floor });
}
export function puff(pos, { n = 6, color = '#ffffff', speed = 1, up = .5, size = .4, life = .8, grow = 1.3, g = 0, drag = 2, spread = .1, dir } = {}) {
  for (let i = 0; i < n; i++) puffs.add({ pos: pos.clone().addScaledVector(sph(), spread), vel: sph().multiplyScalar(speed * (.5 + Math.random() * .7)).add(dir || V(0, up, 0)), g, drag, size: size * (.7 + Math.random() * .6), grow, life: life * (.7 + Math.random() * .6), spin: 1, a: Math.random() * 6, color });
}

// ---------------------------------------------------------------- assembly
export function buildWorld() {
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; pm.dispose();
  buildSky(); const { depth, path } = buildGround(); buildSea(depth);
  const place = { kitchen: 'kitchen', court: 'court', street: 'street', site: 'site', archery: 'archery', zen: 'zen', golf: 'golf', clock: 'clocktower', pad: 'pad' };
  for (const [k, name] of Object.entries(place)) { stations[k].group.add(mk(name)); scene.add(stations[k].group); }
  plant(path); buildLife(); buildCrowd();
  bits = new Pool(new THREE.BoxGeometry(1, 1, .18), 280, new THREE.MeshStandardMaterial({ roughness: .6, emissive: 0xffffff, emissiveIntensity: .04 }));
  puffs = new Pool(new THREE.IcosahedronGeometry(.5, 1), 180, new THREE.MeshStandardMaterial({ roughness: 1, emissive: 0xffffff, emissiveIntensity: .1 }));
  setSky({ day: .4, az: 2.4, at: V(0, 0, 0), span: 62 });
  onAlways((dt, t) => { U.uT.value = t; for (const m of movers) m(t); crowdStep(dt, t); bits.step(dt); puffs.step(dt); });
}
export { damp };
