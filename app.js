{
const $ = id => document.getElementById(id), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const SL = [['back', 'middle', 'front'], ['left', 'middle', 'right']];
const S = { t: T.fresh(), build: true, hist: [], sel: null, view: 'risk', mode: 'safe', joint: null, busy: false, auto: false, fell: null, turn: 0, tilt: 0, wins: null, who: 0, slot: null };
const O = { mu: .4, sigma: 2, neat: 1.2 };
let R = {}; // everything derived from the current tower

// ---------- formatting ----------
const deg = v => v.toFixed(1) + '°';
const pct = p => p >= .995 ? 'Certain' : p >= .1 ? Math.round(p * 100) + '%' : p >= .01 ? (p * 100).toFixed(1) + '%' : p >= .0001 ? (p * 100).toFixed(2) + '%' : '<0.01%';
const name = m => `layer ${m.k + 1}, ${SL[S.t[m.k].o][m.s]} block`;
const mix = (a, b, u) => a.map((v, i) => Math.round(v + (b[i] - v) * u));
const C = { g: [23, 165, 144], m: [240, 180, 41], b: [226, 61, 61] };
const ramp = u => u < .5 ? mix(C.g, C.m, u * 2) : mix(C.m, C.b, Math.min(1, u * 2 - 1));
const css = c => `rgb(${c})`;
const riskU = p => Math.max(0, Math.min(1, Math.log10(Math.max(p, 1e-9) / .0015) / 2)); // 0.15% to 15%
const angU = a => Math.max(0, Math.min(1, (16 - a) / 13));

// ---------- derived state ----------
function solve() {
  const t = S.t; R.js = T.stand(t); R.weak = T.weakest(R.js);
  R.moves = T.moves(t, O); R.by = {};
  t.forEach((l, k) => l.b.forEach((v, s) => { if (v) R.by[k + '-' + s] = T.move(t, k, s, O, R.js); }));
  R.perfect = T.perfect(t); R.best = R.moves[0] || null; S.wins = null; job++;
  R.sim = null; simulate();
}
let job = 0;
// ---------- Monte Carlo: spread random versions of this tower over every CPU core ----------
const TOTAL = 2400, FIRST = 320, BATCH = 40;
let pool = [], sjob = 0, failed = false;
function simulate() {
  const id = ++sjob; clearTimeout(simulate.t); if (S.build || S.fell || failed) return;
  simulate.t = setTimeout(() => { // wait for sliders and quick taps to settle
    try { if (!pool.length) pool = Array.from({ length: Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) }, () => new Worker('sim.js')); } catch (e) { return noSim(); }
    const run = { id, acc: Sim.blank(S.t), sent: 0, shown: 0 }, t = T.clone(S.t), o = { ...O }; R.sim = run;
    if (!run.acc.moves.length) { R.sim = null; return; }
    const next = w => { if (id !== sjob || run.sent >= TOTAL) return; w.postMessage({ job: id, t, o, n: BATCH, seed: 1 + run.sent }); run.sent += BATCH; };
    pool.forEach(w => {
      w.onerror = noSim;
      w.onmessage = e => {
        if (e.data.job !== sjob) { next(w); return; }
        Sim.merge(run.acc, e.data.acc); next(w);
        const n = run.acc.n, done = n >= TOTAL; progress();
        if (done || (!run.shown && n >= FIRST)) { run.shown = n; adopt(run.acc); if (done && S.mode === 'win') runRace(); if (!S.busy) refresh(); }
      };
      next(w);
    }); progress();
  }, 120);
}
function noSim() { failed = true; sjob++; pool.forEach(w => w.terminate()); pool = []; R.sim = null; progress(); if (S.mode === 'win' && !S.build) runRace(); }
function adopt(acc) { // use the simulated odds, pull direction and landing slot in place of the quick estimate
  R.moves = Sim.summary(acc).map(x => { const m = T.move(S.t, x.k, x.s, O, R.js, { dir: x.dir, slot: x.slot }); m.exact = m.p; m.p = x.p; m.sim = x; R.by[x.k + '-' + x.s] = m; return m; });
  R.best = R.moves[0] || null;
}
function progress() {
  const r = R.sim, n = r ? r.acc.n : 0;
  $('simt').textContent = failed ? 'Quick estimate only: this browser blocked the full simulation.' : !r ? '' : n >= TOTAL ? `Tested on ${n.toLocaleString()} random versions of your tower` : `Simulating: ${n.toLocaleString()} of ${TOTAL.toLocaleString()} random towers`;
  $('simb').style.width = Math.min(100, n / TOTAL * 100) + '%';
}
// The selected move with the landing slot the player chose, if they chose one.
function chosen() {
  const m = cur(); if (!m || !m.next || S.slot === null || S.slot === m.slot) return m;
  const v = m.sim && m.sim.slots.find(x => x.s === S.slot), n = T.move(S.t, m.k, m.s, O, R.js, { dir: v ? v.dir : m.dir, slot: S.slot });
  n.exact = n.p; if (v) { n.p = v.p; n.sim = { ...m.sim, p: v.p, se: v.se }; } return n;
}
function runRace() {
  const id = ++job, list = R.moves.slice(0, 7).map(m => ({ m, g: T.race(m, O), win: null }));
  S.wins = list; let i = 0;
  (function step() {
    if (id !== job) return;
    const end = performance.now() + 14;
    while (i < list.length && performance.now() < end) { const r = list[i].g.next(); if (r.done) { list[i].win = r.value; i++; panel(); } }
    if (i < list.length) setTimeout(step, 4);
    else { list.sort((a, b) => b.win - a.win); R.best = list[0] ? list[0].m : null; if (!S.sel) refresh(); else panel(); }
  })();
}
const cur = () => { if (S.sel && !S.build) { const m = R.by[S.sel]; if (m) return m; } return S.who && !S.build ? null : R.best; };

// ---------- 3D ----------
let gl = null;
const stage = $('stage'), cv = $('gl');
try { gl = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); } catch (e) { $('state').textContent = '3D isn’t available in this browser, but the map and maths below still work.'; }
let scene, cam, board, tower, marks, blocks = {}, yaw = .52, pitch = .3, sim = null, anim = null, texL, texE, texG, geo;
const cm = v => v / 10, seed = n => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5; return x - Math.floor(x); };
function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; }
function build() {
  gl.setPixelRatio(Math.min(devicePixelRatio, 2)); gl.outputEncoding = THREE.sRGBEncoding; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
  scene = new THREE.Scene(); scene.background = new THREE.Color('#321352'); cam = new THREE.PerspectiveCamera(32, 1, 1, 400);
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x6a4a92, .78));
  const sun = new THREE.DirectionalLight(0xfff0d8, .72); sun.position.set(-16, 46, 26); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 36, bottom: -20, near: 5, far: 110 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; scene.add(sun);
  board = new THREE.Group(); scene.add(board); tower = new THREE.Group(); board.add(tower); marks = new THREE.Group(); board.add(marks);
  const weave = tex(64, 64, (g) => { g.fillStyle = '#17121c'; g.fillRect(0, 0, 64, 64); for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) { g.fillStyle = (x + y) % 2 ? '#b9b2c2' : '#8f8799'; g.fillRect(x * 32 + (y % 2) * 16 + 2, y * 16 + 5, 20, 5); } });
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(17, 13);
  const mat = new THREE.Mesh(new THREE.BoxGeometry(34, .4, 26), new THREE.MeshStandardMaterial({ map: weave, roughness: .85 })); mat.position.y = -.2; mat.receiveShadow = true; board.add(mat);
  texL = [0, 1, 2, 3].map(n => tex(256, 64, (g, w, h) => { g.fillStyle = ['#f3d9a8', '#efcf98', '#f5dfb5', '#edca90'][n]; g.fillRect(0, 0, w, h); for (let i = 0; i < 16; i++) { const y = seed(n * 40 + i) * h; g.strokeStyle = `rgba(178,116,48,${.06 + .2 * seed(n * 9 + i)})`; g.lineWidth = .6 + 2.4 * seed(i + n * 3); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + 5 * seed(i), 170, y - 5 * seed(i + 5), w, y + 3); g.stroke(); } }));
  texE = [0, 1, 2, 3].map(n => tex(128, 80, (g, w, h) => { g.fillStyle = '#e3c59c'; g.fillRect(0, 0, w, h); const cx = w * (n < 2 ? -.5 : 1.4), cy = h * (1.3 + seed(n)); for (let i = 0; i < 16; i++) { g.strokeStyle = `rgba(140,82,34,${.35 + .4 * seed(i + n * 11)})`; g.lineWidth = 2 + 4 * seed(i * 3 + n); g.beginPath(); g.arc(cx, cy, 40 + i * 15, 0, 7); g.stroke(); } }));
  texG = [0, 1, 2, 3].map(n => tex(256, 64, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) { const y = seed(n * 40 + i) * h; g.strokeStyle = `rgba(30,10,50,${.04 + .12 * seed(n * 9 + i)})`; g.lineWidth = 1 + 2 * seed(i + n * 3); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + 5, 170, y - 5, w, y + 3); g.stroke(); } }));
  geo = round(7.42, 1.49, 2.46, .22);
  addEventListener('resize', size); new ResizeObserver(size).observe(stage); size(); loop();
}
function round(w, h, d, r) { // box with softened edges, keeping BoxGeometry's per-face material groups
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, half = [w / 2, h / 2, d / 2], v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)], q = c.map((u, a) => Math.sign(u) * (Math.abs(u) > .4 ? half[a] : half[a] - r)), inn = q.map((u, a) => Math.max(-half[a] + r, Math.min(half[a] - r, u)));
    v.set(q[0] - inn[0], q[1] - inn[1], q[2] - inn[2]).normalize(); p.setXYZ(i, inn[0] + v.x * r, inn[1] + v.y * r, inn[2] + v.z * r); n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
function size() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !gl) return; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); aim();
}
let dist = 60;
function aim() {
  const H = S.t.length * 1.5, tan = Math.tan(cam.fov * Math.PI / 360), cap = stage.clientHeight < 520;
  dist = Math.max((H + (cap ? 11.5 : 11)) / 2 / tan, 9 / tan / cam.aspect) + 5; if (S.fell) dist *= 1.3;
  const y = S.fell ? H * .3 : H / 2 + (cap ? -1 : 1.6), x = cap && !S.fell ? -dist * tan * cam.aspect * .3 : 0; // phones: tower sits right of the caption
  const c = Math.cos(pitch), side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const at = new THREE.Vector3(0, y, 0).addScaledVector(side, x);
  cam.position.set(at.x + dist * c * Math.sin(yaw), y + dist * Math.sin(pitch), at.z + dist * c * Math.cos(yaw)); cam.lookAt(at);
}
const pos = (l, k, s) => new THREE.Vector3(l.o ? cm(T.P[s]) : 0, (k + .5) * 1.5, l.o ? 0 : cm(T.P[s]));
function mesh(l, k, s) {
  const n = Math.floor(seed(k * 3 + s + 1) * 4), a = new THREE.MeshStandardMaterial({ map: texL[n], roughness: .62 }), b = new THREE.MeshStandardMaterial({ map: texE[(n + k) % 4], roughness: .75 });
  const m = new THREE.Mesh(geo, [b, b, a, a, a, a]); m.castShadow = m.receiveShadow = true; m.position.copy(pos(l, k, s)); m.rotation.y = l.o ? Math.PI / 2 : 0; m.userData = { k, s, a, b, la: a.map, lb: b.map, g: texG[n] }; return m;
}
function sync() { // redraw every block from the current tower
  if (!gl) return; sim = null; anim = null;
  Object.values(blocks).forEach(m => { m.parent.remove(m); m.userData.a.dispose(); m.userData.b.dispose(); }); blocks = {};
  S.t.forEach((l, k) => l.b.forEach((v, s) => { if (v) { const m = mesh(l, k, s); tower.add(m); blocks[k + '-' + s] = m; } }));
  aim(); paint();
}
const white = new THREE.Color(1, 1, 1);
function tint(m, max) { // block colour in the chosen view, shared by the model and the set-up list
  if (S.view === 'risk') return !T.playable(S.t, m.k) ? null : m.locked ? [120, 104, 138] : ramp(riskU(m.p));
  if (S.view === 'load') return ramp(Math.sqrt(m.N / max));
  if (S.view === 'lean') return ramp(angU(Math.min(...R.js[m.k].a)));
  return null;
}
const HINT = { wood: 'Plain wood. Pick a view below to see what’s going on inside.', risk: 'Green is safe to pull, red is likely to bring it down. Purple is locked.', load: 'Red carries the most weight. Green is loose, so it slides out easily.', lean: 'Red layers tip over with the smallest lean. Green ones are steady.' };
function paint() {
  if (!gl) return; const max = Math.max(...Object.values(R.by).map(m => m.N), 1), m0 = cur();
  for (const id in blocks) {
    const b = blocks[id], m = R.by[id]; let c = null; if (!m) continue;
    c = tint(m, max);
    const col = c ? new THREE.Color(css(c)).convertSRGBToLinear() : white; b.userData.a.map = c ? b.userData.g : b.userData.la; b.userData.b.map = c ? b.userData.g : b.userData.lb;
    b.userData.a.color.copy(col); b.userData.b.color.copy(col);
  }
  while (marks.children.length) { const c = marks.children[0]; marks.remove(c); c.geometry && c.geometry.dispose(); }
  if (S.fell) return;
  const line = (g, c, o = 1) => { const l = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o })); marks.add(l); return l; };
  rowsOf().forEach((l, k) => l.b.forEach((v, s) => { if (v) return; const bg = new THREE.BoxGeometry(l.o ? 2.4 : 7.3, 1.4, l.o ? 7.3 : 2.4), g = line(bg, 0xd9b7ff, k < S.t.length ? .75 : .3); g.position.copy(pos(l, k, s));
    if (S.build) { const f = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: 0xd9b7ff, transparent: true, opacity: k < S.t.length ? .16 : .04, depthWrite: false })); f.position.copy(g.position); f.userData = { k, s, gap: 1 }; marks.add(f); } }));
  if (S.build && S.view === 'wood') return;
  if (m0) { const l = S.t[m0.k], g = line(new THREE.BoxGeometry(l.o ? 2.56 : 7.56, 1.56, l.o ? 7.56 : 2.56), 0xffffff); g.userData.hint = 1; g.position.copy(pos(l, m0.k, m0.s)); }
  // support area and plumb line at the weakest joint
  const j = R.js[jointK()], y = j.k * 1.5, top = { depthTest: false, transparent: true };
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(cm(j.x[1] - j.x[0]), cm(j.z[1] - j.z[0])), new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: .32, side: THREE.DoubleSide, ...top }));
  pl.rotation.x = -Math.PI / 2; pl.position.set(cm(j.x[0] + j.x[1]) / 2, y, cm(j.z[0] + j.z[1]) / 2); pl.renderOrder = 5; marks.add(pl);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.55, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, ...top, opacity: 1 })); ball.position.set(cm(j.cx), y + cm(j.h), cm(j.cz)); ball.renderOrder = 7; marks.add(ball);
  const ln = new THREE.Mesh(new THREE.CylinderGeometry(.09, .09, cm(j.h), 6), ball.material); ln.position.set(cm(j.cx), y + cm(j.h) / 2, cm(j.cz)); ln.renderOrder = 6; marks.add(ln);
}
const rowsOf = () => S.build && T.count(S.t[S.t.length - 1]) === 3 ? [...S.t, T.layer(1 - S.t[S.t.length - 1].o, [0, 0, 0])] : S.t; // set-up mode shows one empty row on top
const jointK = () => S.joint !== null && S.joint < S.t.length ? S.joint : R.weak.k;
const AX = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function lean() { const d = AX[R.weak.dir], a = S.tilt * Math.PI / 180; board.rotation.set(d[1] * a, 0, -d[0] * a); }

// Hand the blocks to a rigid-body engine once the balance test says they go.
function collapse(k, dir, done) {
  S.fell = { k, dir }; if (!gl) { done && done(); return; }
  paint(); aim(); const w = new CANNON.World(); w.gravity.set(0, -98.1 * 1.6, 0); w.solver.iterations = 9; w.broadphase = new CANNON.SAPBroadphase(w); w.defaultContactMaterial.friction = .35; w.defaultContactMaterial.restitution = .08; w.allowSleep = true;
  scene.updateMatrixWorld(true); const q = board.quaternion, fl = new CANNON.Body({ mass: 0 }); fl.addShape(new CANNON.Box(new CANNON.Vec3(60, 2, 60)));
  const o = new THREE.Vector3(0, -2, 0).applyQuaternion(q); fl.position.set(o.x, o.y, o.z); fl.quaternion.set(q.x, q.y, q.z, q.w); w.addBody(fl);
  const j = R.js[k] || R.js[0], a = AX[dir], pivot = new THREE.Vector3(a[0] ? cm(a[0] > 0 ? j.x[1] : j.x[0]) : 0, k * 1.5, a[1] ? cm(a[1] > 0 ? j.z[1] : j.z[0]) : 0).applyQuaternion(q);
  const om = new THREE.Vector3(a[1], 0, -a[0]).multiplyScalar(1.5), sh = new CANNON.Box(new CANNON.Vec3(3.69, .738, 1.215)), P = new THREE.Vector3(), Qn = new THREE.Quaternion(), Sc = new THREE.Vector3(), ps = [];
  for (const id in blocks) {
    const m = blocks[id]; m.matrixWorld.decompose(P, Qn, Sc); scene.attach(m);
    const up = m.userData.k >= k, b = new CANNON.Body({ mass: m.userData.k < k - 3 ? 0 : 1, linearDamping: .02, angularDamping: .04 }); b.addShape(sh); b.position.set(P.x, P.y, P.z); b.quaternion.set(Qn.x, Qn.y, Qn.z, Qn.w);
    if (up) { const v = om.clone().cross(P.clone().sub(pivot)); b.velocity.set(v.x, v.y, v.z); b.angularVelocity.set(om.x, om.y, om.z); }
    b.sleepSpeedLimit = .6; w.addBody(b); ps.push([m, b]);
  }
  sim = { w, ps, t: 0, done };
}
function stepSim(dt) {
  const s = sim; let n = Math.min(3, Math.max(1, Math.round(dt * 60))); while (n--) s.w.step(1 / 60); s.t += dt;
  s.ps.forEach(([m, b]) => { m.position.copy(b.position); m.quaternion.copy(b.quaternion); });
  if (s.t > 3.4) { sim = null; s.done && s.done(); }
}
const ease = u => u < .5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
function slide(m, fast) { // pull the block out, carry it up, set it down
  return new Promise(res => {
    const b = blocks[m.k + '-' + m.s]; if (!b || !gl || still) return res();
    const l = S.t[m.k], a = pos(l, m.k, m.s), d = m.dir === undefined ? (l.o ? 2 : 0) : m.dir, out = a.clone().add(new THREE.Vector3(AX[d][0] * 9, 0, AX[d][1] * 9));
    marks.children.forEach(c => c.visible = false); let end = null, rot = b.rotation.y;
    if (m.slot !== undefined) { const c = T.remove(S.t, m.k, m.s), n = T.place(c, m.slot), k = n.length - 1; end = pos(n[k], k, m.slot); end.rot = n[k].o ? Math.PI / 2 : 0; }
    anim = { t: 0, len: end ? (fast ? .75 : 1.7) : (fast ? .4 : .8), f(u) {
      if (!end) { b.position.lerpVectors(a, out, ease(u)); return; }
      if (u < .4) b.position.lerpVectors(a, out, ease(u / .4));
      else { const v = ease((u - .4) / .6), hi = Math.max(end.y + 3, out.y), w = v < .6 ? v / .6 : 1, z = v < .45 ? 0 : (v - .45) / .55; b.position.set(out.x + (end.x - out.x) * z, v < .6 ? out.y + (hi - out.y) * ease(w) : hi + (end.y - hi) * ease((v - .6) / .4), out.z + (end.z - out.z) * z); b.rotation.y = rot + (end.rot - rot) * z; }
    }, done: res };
  });
}
let last = 0, seen = true;
new IntersectionObserver(e => { seen = e[0].isIntersecting; }).observe(stage);
function loop(now = 0) {
  requestAnimationFrame(loop); const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; if (!seen && !anim && !sim) return;
  if (anim) { anim.t += dt; const u = Math.min(1, anim.t / anim.len); anim.f(u); if (u >= 1) { const d = anim.done; anim = null; d(); } }
  else if (sim) stepSim(dt);
  else if (!S.fell && !S.build) { // the suggested block nudges the way it should be pulled
    const m = cur(), b = m && blocks[m.k + '-' + m.s];
    if (b && m.dir !== undefined) { const l = S.t[m.k], h = still ? .9 : .9 * (.5 - .5 * Math.cos(now / 520)), p = pos(l, m.k, m.s); b.position.set(p.x + AX[m.dir][0] * h, p.y, p.z + AX[m.dir][1] * h); marks.children.forEach(c => { if (c.userData.hint) c.position.copy(b.position); }); }
  }
  gl.render(scene, cam);
}
// drag to turn, tap to inspect
let dn = null;
cv.addEventListener('pointerdown', e => { dn = { x: e.clientX, y: e.clientY, yaw, pitch, far: 0 }; });
addEventListener('pointermove', e => { if (!dn || !gl) return; const x = e.clientX - dn.x, y = e.clientY - dn.y; dn.far = Math.max(dn.far, Math.hypot(x, y)); if (dn.far < 6) return; yaw = dn.yaw - x * .009; if (e.pointerType === 'mouse') pitch = Math.max(.02, Math.min(1.2, dn.pitch + y * .006)); aim(); });
addEventListener('pointercancel', () => dn = null);
addEventListener('pointerup', e => {
  if (!dn) return; const tap = dn.far < 6; dn = null; if (!tap || S.busy || S.fell || !gl) return;
  const r = cv.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam);
  const h = ray.intersectObjects([...Object.values(blocks), ...marks.children.filter(c => c.userData.gap)])[0];
  if (S.build) { if (h) toggle(h.object.userData.k, h.object.userData.s); return; }
  pick(h ? h.object.userData.k + '-' + h.object.userData.s : null);
});
cv.addEventListener('keydown', e => { const d = { ArrowLeft: -.15, ArrowRight: .15 }[e.key]; if (d && gl) { yaw += d; aim(); e.preventDefault(); } });

// ---------- panels ----------
function pick(id) { S.sel = id; S.slot = null; S.joint = null; resetPos(); refresh(); }
function resetPos() { for (const id in blocks) { const { k, s } = blocks[id].userData; blocks[id].position.copy(pos(S.t[k], k, s)); } }
function reason(m) {
  const l = S.t[m.k], w = m.above ? Math.round((m.sim ? m.sim.N : m.N) / m.above * 100) : 0;
  if (!T.playable(S.t, m.k)) return 'Off limits for now. You can’t take from the unfinished top layer or the one just under it.';
  if (m.locked) return 'Locked. Without this block, the layer above rests on one edge and the tower falls. Pull it to watch.';
  if (m.hold < 1 && !m.sim) return `It carries ${w}% of the weight above, more than the rest of its layer. Friction would drag the tower along with it.`;
  const f = l.f[m.s], load = m.sim ? f === 1 ? 'You marked it loose, so it should slide out easily.' : f === 2 ? 'You marked it stuck. Forcing it can drag the tower along.' : `It was loose in ${Math.round(m.sim.loose * 100)}% of the simulated towers and wouldn’t budge in ${Math.round(m.sim.stuck * 100)}%. Push gently first, and mark it stuck if it doesn’t move.` : w < 12 ? 'Almost no weight sits on it, so it should slide out easily.' : `It carries ${w}% of the weight above it.`;
  if (m.next && m.angle <= 0) return `Pulling it brings the tower down: it goes over the ${T.DIRS[m.side]} edge under layer ${Math.min(m.joint + 1, S.t.length)}.`;
  return `${load} Afterwards the weak spot is under layer ${m.joint + 1}, towards the ${T.DIRS[m.side]}.`;
}
function layout() { // set-up mode shows the map beside the tower; play mode shows the answers
  document.body.classList.toggle('building', S.build); const box = $('mapbox'), home = S.build || S.who ? $('side') : $('maps');
  if (S.who && !S.build) document.querySelector('.pick').after(box); else if (box.parentNode !== home || S.build) home.prepend(box); if (S.build) $('side').prepend($('setup'));
}
function panel() {
  document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.view));
  layout(); const m = chosen(), t = S.t;
  if (S.build) { const n = t.reduce((q, l) => q + T.count(l), 0); $('hint').textContent = HINT[S.view]; $('state').textContent = S.tip || `${t.length} layers, ${n} blocks. Weakest lean: ${deg(R.weak.angle)} to the ${T.DIRS[R.weak.dir]}.`; $('bundo').disabled = !S.hist.length; $('less').disabled = t.length < 4; $('more').disabled = t.length >= 40; return; } document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === S.mode)); document.querySelectorAll('#who button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.w === S.who)); document.body.classList.toggle('theirs', !!S.who); $('play').textContent = S.who ? 'They pulled it' : 'I pulled it'; $('simbox').hidden = !!S.who;
  const w = R.weak; let st = R.js[w.k].held && w.angle <= 1.001 ? `Layer ${w.k + 1} is only just balanced on what’s below it` : `Weakest under layer ${w.k + 1}: tips to the ${T.DIRS[w.dir]} at ${deg(w.angle)}`;
  if (S.fell) st = S.auto === 'over' ? `Auto-play fell on turn ${S.turn}. Undo stands it back up.` : `It fell from the joint under layer ${S.fell.k + 1}. Undo stands it back up.`; else if (S.auto === true) st = `Auto-play, turn ${S.turn}`; if (gl) $('state').textContent = st; $('hint').textContent = S.fell ? '' : HINT[S.view];
  $('undo').disabled = S.busy || (!S.hist.length && !S.fell); $('auto').textContent = S.auto === true ? 'Stop' : 'Auto-play'; $('reset').disabled = $('edit').disabled = S.busy; $('auto').disabled = (S.busy && S.auto !== true) || !!S.fell; $('play').disabled = S.busy || !!S.fell || !m || !T.playable(t, m.k);
  $('landbox').hidden = !m || !m.next || S.busy; if (m && m.next) land(m);
  if (!m && S.who) { $('head').textContent = 'What did they pull?'; $('why').textContent = 'Tap the block they took, on the model or in the list below. Then choose where they put it.'; $('tapbox').hidden = true; }
  else if (!m) { $('head').textContent = 'No safe block left'; $('why').textContent = 'Every remaining layer is locked. Whoever has to move loses.'; ['nP', 'nF', 'nA'].forEach(i => $(i).textContent = '–'); $('tapbox').hidden = true; }
  else {
    const n = SL[t[m.k].o][m.s], best = R.best && m.k === R.best.k && m.s === R.best.s; $('head').textContent = `${S.who ? 'They took' : S.sel && !best ? 'Your pick' : 'Take'}: layer ${m.k + 1}, ${n} block`;
    let act = '';
    if (m.next) { const fullTop = T.count(t[t.length - 1]) === 3, so = m.next[m.next.length - 1].o; act = `Slide it out ${m.dir < 2 ? 'to the ' + T.DIRS[m.dir] : m.dir === 2 ? 'towards you' : 'away from you'}, then ${fullTop ? 'start a new layer with it, in the middle' : `set it in the ${SL[so][m.slot]} slot on top`}. `; }
    $('why').textContent = S.who ? (T.playable(t, m.k) ? 'Check where they put it, then confirm.' : reason(m)) : act + reason(m);
    const ok = m.next; $('nP').textContent = ok ? pct(m.p) + (m.sim && m.sim.se > .0005 && m.p < .995 ? ` ±${(m.sim.se * 196).toFixed(1)}` : '') : m.locked ? 'Certain' : '–'; $('nP').style.color = ''; $('nF').textContent = m.locked && !ok ? Math.round(m.F) + ' g' : ok ? m.sim ? m.sim.hi <= m.sim.lo ? `under ${Math.ceil(m.sim.hi + 12.5)} g` : `${Math.round(m.sim.lo / 5) * 5}–${Math.round(m.sim.hi / 5) * 5} g` : Math.round(m.F) + ' g' : '–'; $('nA').textContent = ok ? deg(Math.max(0, m.angle)) : m.locked ? '0°' : '–';
    $('tapbox').hidden = !!S.who || !T.playable(t, m.k); document.querySelectorAll('#tap button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.f === t[m.k].f[m.s]));
  }
  const row = (m, w, c, v) => `<button data-id="${m.k}-${m.s}"><span>${name(m)[0].toUpperCase() + name(m).slice(1)}</span><span class="bar"><i style="width:${w}%;background:${c}"></i></span><output>${v}</output></button>`;
  if (S.who) { $('race').innerHTML = ''; $('rankh').textContent = ''; }
  else if (S.mode === 'win' && S.wins) { $('rankh').textContent = 'Your chance of winning from here'; $('race').innerHTML = S.wins.map(x => row(x.m, x.win === null ? 0 : x.win * 100, 'var(--good)', x.win === null ? '…' : Math.round(x.win * 100) + '%')).join('') + '<p class="soft" style="font-size:14px;margin-top:6px">Among the seven safest blocks, if you both then keep taking your safest one. These swing a lot with the hand wobble setting.</p>'; }
  else { $('rankh').textContent = 'Safest first: chance it falls'; const l = R.moves.slice(0, 6), mx = l.length ? Math.max(l[l.length - 1].p, 1e-9) : 1; $('race').innerHTML = l.map(m => row(m, Math.max(3, m.p / mx * 100), css(ramp(riskU(m.p))), pct(m.p))).join(''); }
}
function land(m) { // which slot on top the block goes in, with the odds for each
  const c = T.remove(S.t, m.k, m.s), e = c[c.length - 1], o = T.count(e) === 3 ? 1 - e.o : e.o, open = T.slots(c).slice().sort();
  $('land').innerHTML = open.map(s => { const v = m.sim && m.sim.slots.find(x => x.s === s); return `<button data-s="${s}" aria-pressed="${s === m.slot}">${SL[o][s][0].toUpperCase() + SL[o][s].slice(1)}${v && !S.who ? ` <small>${pct(v.p).replace('<', '&lt;')}</small>` : ''}</button>`; }).join('');
}
function map() {
  const m0 = cur(), t = S.t, rows = rowsOf().map((l, k) => ({ l, k }));
  if (S.build) {
    const max = Math.max(...Object.values(R.by).map(m => m.N), 1), val = (m, k) => S.view === 'risk' ? (!T.playable(t, k) ? '' : m.locked ? 'locked' : pct(m.p)) : S.view === 'load' ? Math.round(m.N) + ' g' : S.view === 'lean' ? deg(Math.min(...R.js[k].a)) : '';
    const paintCell = m => { const c = m && tint(m, max); return c ? `style="background:${css(m.locked && S.view === 'risk' ? [163, 146, 181] : c)};color:#1b0f27"` : ''; };
    $('map').innerHTML = rows.reverse().map(({ l, k }) => `<div class="ly"><span>${k + 1}</span><div class="cells">${l.b.map((v, s) => `<button class="${v ? 'wood' : 'gone'}" ${v ? paintCell(R.by[k + '-' + s]) : ''} data-c="${k}-${s}" aria-pressed="${!!v}" aria-label="Layer ${k + 1} ${SL[l.o][s]}, ${v ? 'tap to remove' : 'tap to add'}">${v ? '' : '+ '}${SL[l.o][s]}${v && val(R.by[k + '-' + s], k) ? ' <b>' + val(R.by[k + '-' + s], k).replace('<', '&lt;') + '</b>' : ''}</button>`).join('')}</div></div>`).join(''); return;
  }
  $('map').innerHTML = rows.reverse().map(({ l, k }) => {
    const j = R.js[k], a = j ? Math.min(...j.a) : 0;
    const cells = l.b.map((v, s) => { const m = R.by[k + '-' + s], sel = m0 && m0.k === k && m0.s === s ? ' sel' : ''; const c = !v ? 'gone' : !T.playable(t, k) ? 'prot' : m.locked ? 'lock' : '', bg = v && !c ? `style="background:${css(ramp(riskU(m.p)))}"` : ''; const f = v ? ['', 'loose', 'stuck'][l.f[s]] : ''; return `<button class="${c}${sel}" ${bg} data-c="${k}-${s}" aria-label="Layer ${k + 1} ${SL[l.o][s]}, ${!v ? 'empty' : c === 'lock' ? 'locked' : c === 'prot' ? 'off limits' : 'fall chance ' + pct(m.p)}">${f}</button>`; }).join('');
    return `<div class="ly"><span>${k + 1}</span><div class="cells">${cells}</div>${j ? `<button class="tb" data-j="${k}" aria-label="Joint under layer ${k + 1} survives ${deg(a)}"><span class="bar"><i style="width:${Math.min(100, a / 40 * 100)}%;background:${css(ramp(angU(a)))}"></i></span>${a >= 40 ? '40°+' : deg(a)}</button>` : '<span></span>'}</div>`;
  }).join('');
}
const gauss = (() => { const o = []; for (let i = 0; i < 260; i++) { const r = Math.sqrt(-2 * Math.log(1 - (i + .5) / 260)), a = i * 2.39996; o.push([r * Math.cos(a), r * Math.sin(a)]); } return o; })();
function plan() {
  const c = $('plan'), W = c.clientWidth, H = c.clientHeight, r = Math.min(devicePixelRatio, 2); if (!W) return; c.width = W * r; c.height = H * r; const g = c.getContext('2d'); g.scale(r, r);
  const st = getComputedStyle(document.body), ink = st.color, probe = $('plant'), soft = getComputedStyle(probe).color, j = R.js[jointK()], k = j.k, s = Math.min(W / 118, H / 104), X = v => W / 2 + v * s, Z = v => H / 2 + v * s;
  const rect = (l, fill) => l.b.forEach((v, i) => { if (!v) return; g.fillStyle = fill; g.beginPath(); const p = T.P[i]; g.rect(X(l.o ? p - 12 : -37.5), Z(l.o ? -37.5 : p - 12), (l.o ? 24 : 75) * s, (l.o ? 75 : 24) * s); g.fill(); });
  if (k) rect(S.t[k - 1], 'rgba(222,170,96,.55)'); rect(S.t[k], 'rgba(222,170,96,.38)');
  g.lineWidth = 3; g.strokeStyle = ink; g.strokeRect(X(j.x[0]), Z(j.z[0]), (j.x[1] - j.x[0]) * s, (j.z[1] - j.z[0]) * s);
  let out = 0; const rad = Math.PI / 180;
  gauss.forEach(([a, b]) => { const ax = a * O.sigma, az = b * O.sigma, hx = j.hs[ax > 0 ? 0 : 1], hz = j.hs[az > 0 ? 2 : 3], x = j.cx + hx * Math.tan(ax * rad), z = j.cz + hz * Math.tan(az * rad), bad = ax > j.a[0] || -ax > j.a[1] || az > j.a[2] || -az > j.a[3]; if (bad) out++; g.fillStyle = bad ? '#e23d3d' : 'rgba(23,140,124,.8)'; g.beginPath(); g.arc(X(x), Z(z), bad ? 3.4 : 2.3, 0, 7); g.fill(); });
  g.fillStyle = ink; g.beginPath(); g.arc(X(j.cx), Z(j.cz), 7, 0, 7); g.fill(); g.strokeStyle = st.backgroundColor; g.lineWidth = 2.5; g.stroke();
  const i = j.a.indexOf(Math.min(...j.a)), ex = i < 2 ? j.x[1 - i] : j.cx, ez = i < 2 ? j.cz : j.z[3 - i]; g.strokeStyle = '#e23d3d'; g.lineWidth = 3; g.beginPath(); g.moveTo(X(j.cx) + (i < 2 ? (i ? -8 : 8) : 0), Z(j.cz) + (i < 2 ? 0 : i === 2 ? 8 : -8)); g.lineTo(X(ex), Z(ez)); g.stroke();
  g.fillStyle = soft; g.font = '500 14px Rubik,sans-serif'; g.textAlign = 'center'; g.fillText('back', W / 2, Z(-42)); g.fillText('front (you)', W / 2, Z(42) + 9); g.textAlign = 'right'; g.fillText('left', X(-41), H / 2 + 5); g.textAlign = 'left'; g.fillText('right', X(41), H / 2 + 5);
  $('planh').textContent = `Looking down on the joint under layer ${k + 1}`;
  $('plant').textContent = `The outline is the support. The big dot is the balance point above it, ${Math.max(0, j.d[i]).toFixed(0)} mm from the ${T.DIRS[i]} edge. Small dots are hand wobbles; red ones topple it. Tap a bar in the map to see another joint.`;
}
function maths() {
  const j = R.js[jointK()], i = j.a.indexOf(Math.min(...j.a)), m = cur(), f = (v, n = 1) => v.toFixed(n), n = Math.round(j.ms[i] / T.M), ax = i < 2 ? 'right of' : 'in front of', c = i < 2 ? j.cx : j.cz;
  $('e1').textContent = `Joint under layer ${j.k + 1}: ${Math.round(j.m / T.M)} blocks above it, balance point ${f(Math.abs(c))} mm ${c >= 0 ? ax : i < 2 ? 'left of' : 'behind'} centre and ${f(j.h, 0)} mm up.`;
  $('e2').textContent = j.held && j.d[i] <= 0 ? `Under layer ${j.k + 1} the balance point is already ${f(-j.d[i])} mm past the ${T.DIRS[i]} edge. You set this tower up as standing, so the joint is treated as just balanced, with 1° to spare.` : `Towards the ${T.DIRS[i]}: d = ${f(j.d[i])} mm, h = ${f(j.hs[i], 0)} mm, so θ = arctan(${f(j.d[i])} ÷ ${f(j.hs[i], 0)}) = ${deg(j.a[i])}.` + (n < Math.round(j.m / T.M) ? ' Blocks in that layer aren’t glued together, so only its edge block tips along.' : '');
  if (m) {
    const L = T.loads(S.t, m.k, R.js), o = S.t[m.k].o; $('e3').textContent = `Layer ${m.k + 1} holds ${Math.round(m.above)} g: ` + S.t[m.k].b.map((v, s) => v ? `${SL[o][s]} ${Math.round(L[s])} g` : `${SL[o][s]} gone`).join(', ') + '.';
    $('e4').textContent = `${name(m)[0].toUpperCase() + name(m).slice(1)}: F = ${O.mu.toFixed(2)} × ${Math.round(m.N)} + ${O.mu.toFixed(2)} × (${Math.round(m.N)} + 14) = ${Math.round(m.F)} g.` + (m.js1 && m.k > 0 ? ` At the table, that costs ${f(T.joints(T.remove(S.t, m.k, m.s))[0].d[m.dir] - m.js1[0].d[m.dir])} mm of margin.` : '');
    $('e5').textContent = m.a && m.next ? `With σ = ${deg(O.sigma)} and safe leans of ${deg(Math.max(0, m.a[0]))} right, ${deg(Math.max(0, m.a[1]))} left, ${deg(Math.max(0, m.a[2]))} front and ${deg(Math.max(0, m.a[3]))} back, P = ${((m.exact === undefined ? m.p : m.exact) * 100).toFixed(2)}% with perfect blocks.` + (m.sim ? ` Averaged over random real-life towers, it’s ${(m.p * 100).toFixed(2)}%.` : '') : 'This block has no safe lean, so P = 100%.';
  }
  const p = R.perfect, g = { middle: 'the middle of a full layer', side: 'a side of a full layer', second: 'the second side of a layer that already lost one' };
  $('e6').textContent = `Now x = ${p.x}, y = ${p.y}, z = ${p.z}. ` + (p.win ? `The player to move can force a win by taking ${p.good.map(q => g[q]).join(', or ')}.` : 'The player to move loses against perfect play. Take the safest block and hope they slip.');
  const dead = S.t.filter((l, k) => T.playable(S.t, k) && (T.count(l) === 1 || (T.count(l) === 2 && !l.b[1]))).length;
  $('tip').textContent = `This tower has ${p.x} full layers in play, ${p.y} with one side gone and ${dead} locked. ` + side();
}
function side() { // is one face hollowed out more than the others?
  const c = [0, 0, 0, 0]; S.t.forEach((l, k) => { if (!T.playable(S.t, k) || T.count(l) !== 2 || !l.b[1]) return; c[l.o ? (l.b[2] ? 1 : 0) : (l.b[2] ? 3 : 2)]++; }); const i = c.indexOf(Math.max(...c));
  return c[i] >= 2 ? `${c[i]} of the gaps are on the ${T.DIRS[i]}, so that is the way it wants to fall.` : 'The gaps are spread out, so no direction is much weaker than the others.';
}
function refresh() { panel(); map(); paint(); plan(); maths(); }
function changed() { S.tip = ''; S.slot = null; solve(); sync(); S.tilt = 0; $('tilt').value = 0; $('tiltv').textContent = '0°'; if (gl) lean(); refresh(); save(); }
function save() { try { localStorage.setItem('tower-lab-2', JSON.stringify({ t: S.t, h: S.hist.slice(-60), o: O, b: S.build, w: S.who })); } catch (e) {} }

// ---------- actions ----------
async function pull(m, fast) {
  const falls = m.locked || !m.next || m.angle <= 0; S.busy = true; S.hist.push(T.clone(S.t)); panel(); await slide(falls ? { ...m, slot: undefined } : m, fast);
  if (falls) {
    const cut = T.remove(S.t, m.k, m.s); let w = { k: m.k + 1, dir: 2 }; // an emptied layer simply drops what was on it
    if (T.count(cut[m.k])) { const js = m.locked ? T.joints(cut, null, R.js.cr) : m.js1; w = m.locked ? T.weakest(js) : { k: Math.min(m.joint, js.length - 1), dir: m.side }; R.js = js; }
    const b = blocks[m.k + '-' + m.s]; if (b) { b.visible = false; delete blocks[m.k + '-' + m.s]; tower.remove(b); }
    S.hist.pop(); await new Promise(r => collapse(w.k, w.dir, r)); S.busy = false; S.fell = S.fell || { k: w.k }; panel(); return false;
  }
  S.t = m.next; S.sel = null; S.joint = null; S.busy = false; if (S.auto !== true) S.who = 1 - S.who; changed(); return true;
}
const norm = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.28318 * Math.random());
async function theyPulled(m) { // it already happened and the tower stood, so record it whatever the maths says
  const cut = T.remove(S.t, m.k, m.s); if (!T.count(cut[m.k])) return;
  const slot = m.slot === undefined ? T.slots(cut)[0] : m.slot; S.hist.push(T.clone(S.t)); S.busy = true; panel(); await slide({ ...m, slot }, true);
  S.t = T.place(cut, slot); S.busy = false; S.sel = null; S.joint = null; S.who = 0; changed(); if (innerWidth < 761) scrollTo({ top: 0 });
}
async function autoplay() {
  if (S.auto === true) { S.auto = false; panel(); return; }
  S.who = 0;
  S.auto = true; S.turn = 0; S.sel = null;
  while (S.auto === true) {
    S.turn++; const m = R.moves[0]; if (!m) { S.auto = false; break; }
    const gx = norm() * O.sigma, gz = norm() * O.sigma, a = m.a, dir = m.angle <= 0 ? m.side : gx > a[0] ? 0 : -gx > a[1] ? 1 : gz > a[2] ? 2 : -gz > a[3] ? 3 : -1;
    R.best = m;
    if (dir >= 0) { S.busy = true; S.hist.push(T.clone(S.t)); panel(); await slide({ ...m, slot: undefined }, true); const b = blocks[m.k + '-' + m.s]; if (b) { tower.remove(b); delete blocks[m.k + '-' + m.s]; } R.js = m.js1; const at = T.weakest(m.js1).at[dir]; S.hist.pop(); await new Promise(r => collapse(at, dir, r)); S.busy = false; S.auto = 'over'; panel(); return; }
    await pull(m, true); await new Promise(r => setTimeout(r, still ? 30 : 120));
  }
  S.busy = false; panel();
}
$('play').onclick = () => { const m = chosen(); if (m && !S.busy) { S.auto = false; if (S.who) theyPulled(m); else pull(m); } };
$('who').onclick = e => { const w = e.target.dataset.w; if (w === undefined || S.busy) return; S.who = +w; S.sel = null; S.slot = null; resetPos(); refresh(); save(); };
$('land').onclick = e => { const b = e.target.closest('[data-s]'); if (!b || S.busy) return; const m = cur(); S.sel = m.k + '-' + m.s; S.slot = +b.dataset.s; refresh(); };
$('undo').onclick = $('bundo').onclick = () => { if (S.busy) return; S.auto = false; if (S.fell) S.fell = null; else if (S.hist.length) { S.t = S.hist.pop(); if (!S.build) S.who = 1 - S.who; } S.sel = null; S.joint = null; changed(); };
$('auto').onclick = autoplay;
$('mode').onclick = e => { const m = e.target.dataset.m; if (!m || S.busy) return; S.mode = m; S.sel = null; resetPos(); solve(); refresh(); };
$('views').onclick = e => { if (e.target.dataset.v) { S.view = e.target.dataset.v; panel(); paint(); if (S.build) map(); } };
$('tap').onclick = e => { const f = e.target.dataset.f, m = cur(); if (f === undefined || !m || S.busy) return; S.sel = +f === 2 ? null : m.k + '-' + m.s; S.t[m.k].f[m.s] = +f; if (+f === 2) resetPos(); solve(); refresh(); save(); };
$('race').onclick = e => { const b = e.target.closest('[data-id]'); if (b && !S.busy && !S.fell) pick(b.dataset.id); };
$('map').onclick = e => {
  if (S.busy || S.fell) return; const j = e.target.closest('[data-j]'), c = e.target.closest('[data-c]');
  if (j) { S.joint = +j.dataset.j; paint(); plan(); maths(); return; } if (!c) return; const [k, s] = c.dataset.c.split('-').map(Number);
  if (S.build) toggle(k, s); else if (S.t[k] && S.t[k].b[s]) pick(k + '-' + s);
};
function toggle(k, s) { // set-up mode: any shape is allowed, as long as no layer in the middle is empty
  const n = T.clone(S.t); if (k === n.length) n.push(T.layer(1 - n[k - 1].o, [0, 0, 0])); n[k].b[s] ^= 1; n[k].f[s] = 0;
  if (!T.count(n[k])) { if (k === n.length - 1 && k > 1) n.pop(); else { say('Each layer needs at least one block to hold up the ones above.'); return; } }
  const was = R.weak, added = n[k] && n[k].b[s]; say(''); swap(n);
  const w = R.weak, d = w.angle - was.angle, l = S.t[k], to = `to the ${T.DIRS[w.dir]}`;
  S.tip = `${added ? 'Added' : 'Took out'} layer ${k + 1}, ${SL[n[k] ? n[k].o : k % 2][s]}. ` + (R.js[w.k].held && w.angle <= 1.001 ? 'A real tower would be falling now.' : d < -.05 ? `Weaker: tips ${to} at ${deg(w.angle)}, was ${deg(was.angle)}.` : d > .05 ? `Steadier: tips ${to} at ${deg(w.angle)}, was ${deg(was.angle)}.` : `No change: still tips ${to} at ${deg(w.angle)}.`)
    + (!added && l && T.count(l) === 2 && !l.b[1] || !added && l && T.count(l) === 1 && k < S.t.length - 1 ? ' That layer is now locked.' : '');
  panel();
}
const say = x => { $('note').textContent = x; };
function swap(t, build = S.build) { if (S.busy) return; S.auto = false; S.hist.push(T.clone(S.t)); S.fell = null; S.t = t; S.build = build; S.sel = null; S.joint = null; changed(); }
$('more').onclick = () => { const n = T.clone(S.t), e = n[n.length - 1]; if (T.count(e) < 3) e.b = [1, 1, 1]; else n.push(T.layer(1 - e.o, [1, 1, 1])); say(''); swap(n); };
$('less').onclick = () => { if (S.t.length > 3) { say(''); swap(T.clone(S.t).slice(0, -1)); } };
$('photo').onclick = () => { say(''); swap(T.photo()); };
$('reset').onclick = () => { if (S.busy) return; say(''); swap(T.fresh(), true); };
$('start').onclick = () => { S.build = false; S.who = 0; S.sel = null; S.joint = null; changed(); if (innerWidth < 761) scrollTo({ top: 0 }); };
$('edit').onclick = () => { if (S.busy) return; S.auto = false; S.fell = null; S.build = true; S.sel = null; S.joint = null; changed(); if (innerWidth < 761) scrollTo({ top: 0 }); };
$('tilt').oninput = e => { if (S.busy || S.fell) return; S.tilt = +e.target.value; S.joint = null; $('tiltv').textContent = deg(S.tilt) + (S.tilt ? ` (it goes at ${deg(R.weak.angle)})` : ''); if (gl) lean(); if (S.tilt > R.weak.angle) { S.busy = true; resetPos(); collapse(R.weak.k, R.weak.dir, () => { S.busy = false; panel(); }); panel(); } };
const knobs = () => { $('sigv').textContent = deg(O.sigma); $('muv').textContent = O.mu.toFixed(2); $('neatv').textContent = O.neat < .8 ? 'very straight' : O.neat < 1.6 ? 'normal' : 'messy'; };
$('neat').oninput = e => { O.neat = +e.target.value; knobs(); if (!S.busy && !S.fell) { solve(); refresh(); save(); } };
$('sig').oninput = e => { O.sigma = +e.target.value; knobs(); if (!S.busy && !S.fell) { solve(); refresh(); save(); } };
$('mu').oninput = e => { O.mu = +e.target.value; knobs(); if (!S.busy && !S.fell) { solve(); refresh(); save(); } };

try { const d = JSON.parse(localStorage.getItem('tower-lab-2')); if (d && d.t && d.t.length > 1) { S.t = d.t; S.hist = d.h || []; S.build = d.b !== false; S.who = d.w ? 1 : 0; Object.assign(O, d.o); $('sig').value = O.sigma; $('mu').value = O.mu; $('neat').value = O.neat; } } catch (e) {}
knobs(); solve(); if (gl) { build(); sync(); } refresh();
new ResizeObserver(plan).observe($('plan')); new MutationObserver(plan).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
