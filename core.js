// Physics and strategy for a tower of 3-block layers. Lengths in mm, mass in grams, angles in degrees.
// A layer is {o, b:[back/left, middle, front/right], f:[...]}:
//   o=0 blocks run left-right (slots go back to front), o=1 blocks run front-back (slots go left to right).
//   f is the tap-test result per slot: 0 untested, 1 loose, 2 stuck.
const T = (() => {
  const L = 75, W = 25, H = 15, M = 14, G = 9.81, P = [-W, 0, W], DEG = 180 / Math.PI;
  const DIRS = ['right', 'left', 'front', 'back'];
  const layer = (o, b) => ({ o, b: b.slice(), f: [0, 0, 0] });
  const clone = t => t.map(l => ({ o: l.o, b: l.b.slice(), f: l.f.slice() }));
  const count = l => l.b[0] + l.b[1] + l.b[2];
  const key = l => l.b.join('');
  const holds = l => l.b[1] || (l.b[0] && l.b[2]);

  // The tower in the photo, bottom layer first.
  const photo = () => ['111', '111', '110', '111', '110', '111', '110', '111', '101', '011', '110',
    '111', '111', '111', '111', '111', '111', '111', '101'].map((s, i) => layer(i % 2, [...s].map(Number)));
  const fresh = (n = 18) => Array.from({ length: n }, (_, i) => layer(i % 2, [1, 1, 1]));

  const span = l => { let a = 9, b = -9; l.b.forEach((v, i) => { if (v) { a = Math.min(a, i); b = Math.max(b, i); } }); return [P[a] - W / 2, P[b] + W / 2]; };

  // For every joint k (underside of layer k): weight above, its centre of mass, the support
  // rectangle, the distance d from centre of mass to each edge, and the tipping angle atan(d/h).
  function joints(t, pull, cr) {
    const out = []; let m = 0, sx = 0, sz = 0, sy = 0;
    for (let k = t.length - 1; k >= 0; k--) {
      const l = t[k];
      l.b.forEach((v, i) => { if (v) { m += M; sy += M * (k + .5) * H; if (l.o) sx += M * P[i]; else sz += M * P[i]; } });
      const full = [-L / 2, L / 2], below = k ? t[k - 1] : null;
      const x = l.o ? span(l) : below ? span(below) : full;
      const z = l.o ? (below ? span(below) : full) : span(l);
      const cx = sx / m, cz = sz / m, h = sy / m - k * H;
      const d = [x[1] - cx, cx - x[0], z[1] - cz, cz - z[0]], hs = [h, h, h, h], ms = [m, m, m, m];
      // Blocks side by side in layer k are not glued: when the tower tips over an edge, only the
      // edge block goes with it. So towards a slot side, count the layers above plus that one block.
      const have = [0, 1, 2].filter(i => l.b[i]), n = have.length;
      [[l.o ? 0 : 2, have[n - 1], 1], [l.o ? 1 : 3, have[0], -1]].forEach(([dir, i, sg]) => {
        const s0 = (l.o ? sx : sz) - M * have.reduce((q, v) => q + P[v], 0), m1 = m - M * (n - 1);
        const c = (s0 + M * P[i]) / m1; hs[dir] = (sy - M * (n - 1) * (k + .5) * H) / m1 - k * H; ms[dir] = m1;
        d[dir] = sg > 0 ? (l.o ? x : z)[1] - c : c - (l.o ? x : z)[0];
      });
      if (pull && k <= pull.k) // friction of the block being dragged out, as a sideways shift of the load
        d[pull.dir] -= (pull.top * (pull.k + 1 - k) * H + pull.bot * (pull.k - k) * H) / ms[pull.dir];
      out[k] = { k, m, cx, cz, h, x, z, d, hs, ms, a: d.map((v, i) => { const a = Math.atan2(v, hs[i]) * DEG, c = cr && cr[k] ? cr[k][i] : 0; return c ? Math.min(a + c, Math.max(a, 1)) : a; }), held: !!(cr && cr[k] && Math.max(...cr[k]) > 0) };
    }
    return out;
  }
  // The tower on the table is taken to be standing. Where the maths says a joint is already past its
  // edge, credit it back to 1 degree of balance, so only a pull that makes it worse brings it down.
  function stand(t) {
    const raw = joints(t), cr = raw.map(j => j.a.map(v => v <= 0 ? 1 - v : 0)), js = cr.some(c => Math.max(...c) > 0) ? joints(t, null, cr) : raw;
    js.cr = cr; return js;
  }
  function weakest(js) { // smallest angle in each direction, and which joint sets it
    const a = [99, 99, 99, 99], at = [0, 0, 0, 0];
    js.forEach(j => j.a.forEach((v, i) => { if (v < a[i]) { a[i] = v; at[i] = j.k; } }));
    const i = a.indexOf(Math.min(...a));
    return { a, at, dir: i, angle: a[i], k: at[i] };
  }

  // Upper-tail normal probability (Numerical Recipes erfc, good to 1e-7 relative).
  function Q(z) {
    const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + x / 2);
    const c = [-1.26551223, 1.00002368, .37409196, .09678418, -.18628806, .27886807, -1.13520398, 1.48851587, -.82215223, .17087277];
    const e = t * Math.exp(-x * x + c.reduceRight((s, v) => s * t + v, 0));
    return z >= 0 ? e / 2 : 1 - e / 2;
  }
  // Chance that a two-axis normal wobble of size sigma leaves the box of safe tilts.
  function fall(a, sigma) {
    if (Math.min(...a) <= 0) return 1;
    const A = Q(a[0] / sigma) + Q(a[1] / sigma), B = Q(a[2] / sigma) + Q(a[3] / sigma);
    return Math.min(1, A + B - A * B);
  }

  // How the weight above layer k is shared: blocks as three springs under a rigid lid.
  // Tap-test results change a block's effective thickness (loose = thinner, stuck = thicker).
  function loads(t, k, js) {
    const l = t[k], up = js[k + 1]; if (!up) return [0, 0, 0];
    const w = up.m, c = l.o ? up.cx : up.cz, gap = l.f.map(f => f === 1 ? -1 : f === 2 ? 1 : 0);
    const have = [0, 1, 2].filter(i => l.b[i]);
    let best = null;
    for (let mask = 1; mask < 8; mask++) {
      const s = have.filter(i => mask >> i & 1); if (s.length < 2 || s.length !== [0, 1, 2].filter(i => mask >> i & 1).length) continue;
      const n = s.length, S1 = s.reduce((q, i) => q + P[i], 0), S2 = s.reduce((q, i) => q + P[i] ** 2, 0), D = n * S2 - S1 * S1;
      const K = 1.5 * w, r0 = w - K * s.reduce((q, i) => q + gap[i], 0), r1 = w * c - K * s.reduce((q, i) => q + gap[i] * P[i], 0);
      const u = (S2 * r0 - S1 * r1) / D, v = (n * r1 - S1 * r0) / D, N = [0, 0, 0];
      s.forEach(i => N[i] = u + v * P[i] + K * gap[i]);
      if (s.some(i => N[i] < -1e-6)) continue;
      const pen = have.filter(i => !s.includes(i)).reduce((q, i) => q + Math.max(0, u + v * P[i] + K * gap[i]), 0);
      if (!best || pen < best.pen - 1e-6 || (Math.abs(pen - best.pen) < 1e-6 && n > best.n)) best = { pen, n, N };
    }
    if (best && best.pen < 1e-3) return best.N;
    const N = [0, 0, 0]; // everything balances on one block
    const i = have.reduce((a, b) => Math.abs(P[b] - c) < Math.abs(P[a] - c) ? b : a); N[i] = w; return N;
  }

  const top = t => count(t[t.length - 1]) < 3 ? t.length - 2 : t.length - 1; // top completed layer
  const playable = (t, k) => k < top(t);
  function remove(t, k, s) { const n = clone(t); n[k].b[s] = 0; n[k].f = [0, 0, 0]; return n; }
  function place(t, s) {
    const n = clone(t), e = n[n.length - 1];
    if (count(e) < 3) e.b[s] = 1; else { const l = layer(1 - e.o, [0, 0, 0]); l.b[s] = 1; n.push(l); }
    return n;
  }
  const slots = t => { const e = t[t.length - 1]; return count(e) < 3 ? [0, 1, 2].filter(i => !e.b[i]) : [1, 0, 2]; };

  function move(t, k, s, o, js = stand(t), force) { // force = {dir, slot} fixes the pull direction and landing slot
    const l = t[k], r = { k, s, ok: playable(t, k) && !!l.b[s], N: 0, F: 0, p: 1, a: [0, 0, 0, 0] };
    const N = loads(t, k, js)[s]; r.N = N; r.above = js[k + 1] ? js[k + 1].m : 0;
    r.top = o.mu * N; r.bot = o.mu * (N + M); r.F = r.top + r.bot;
    r.hold = N > 1e-6 ? (r.above - N) / N : 99;
    const cut = remove(t, k, s);
    if (!count(cut[k]) || !holds(cut[k])) { r.locked = true; return r; }
    if (!r.ok) return r;
    let ps = null;
    for (const q of force ? [force.slot] : slots(cut)) { const n = place(cut, q), w = weakest(joints(n, null, js.cr)); const p = fall(w.a, o.sigma); if (!ps || p < ps.p - 1e-12) ps = { p, q, w, n }; }
    for (const dir of force ? [force.dir] : l.o ? [2, 3] : [0, 1]) {
      const js1 = joints(cut, { k, dir, top: r.top, bot: r.bot }, js.cr), w = weakest(js1);
      let a = w.a.map((v, i) => Math.min(v, ps.w.a[i]));
      if (r.hold < 1) a = a.map(v => v * r.hold);
      const p = fall(a, o.sigma);
      if (r.dir === undefined || p < r.p - 1e-12) {
        const i = a.indexOf(Math.min(...a));
        Object.assign(r, { p, a, dir, side: i, angle: a[i], joint: w.a[i] <= ps.w.a[i] ? w.at[i] : ps.w.at[i], js1 });
      }
    }
    r.slot = ps.q; r.next = ps.n; return r;
  }
  function moves(t, o) {
    const js = stand(t), out = [];
    for (let k = 0; k < top(t); k++) for (let s = 0; s < 3; s++) if (t[k].b[s]) { const m = move(t, k, s, o, js); if (!m.locked) out.push(m); }
    return out.sort((a, b) => a.p - b.p || a.F - b.F);
  }
  // Win chance after a move if both players then keep choosing their safest block. Yields between turns.
  function* race(m, o) {
    let live = 1 - m.p, win = 0, u = m.next, opp = true;
    for (let i = 0; i < 80 && live > .004; i++) {
      const r = moves(u, o)[0], p = r ? r.p : 1;
      if (opp) win += live * p;
      live *= 1 - p; opp = !opp; if (!r) break; u = r.next; yield win;
    }
    return win + live / 2;
  }

  // The hands-never-shake version: x full layers, y two-in-a-row layers, z blocks on the unfinished top.
  const memo = new Map();
  function wins(x, y, z) {
    const id = x * 10000 + y * 10 + z; if (memo.has(id)) return memo.get(id);
    const add = (a, b) => z === 2 ? [a + 1, b, 0] : [a, b, z + 1];
    const w = (x > 0 && (!wins(...add(x - 1, y)) || !wins(...add(x - 1, y + 1)))) || (y > 0 && !wins(...add(x, y - 1)));
    memo.set(id, w); return w;
  }
  function perfect(t) {
    const n = count(t[t.length - 1]) % 3; let x = 0, y = 0;
    for (let k = 0; k < top(t); k++) { const c = count(t[k]); if (c === 3) x++; else if (c === 2 && t[k].b[1]) y++; }
    const add = (a, b) => n === 2 ? [a + 1, b, 0] : [a, b, n + 1], good = [];
    if (x && !wins(...add(x - 1, y))) good.push('middle');
    if (x && !wins(...add(x - 1, y + 1))) good.push('side');
    if (y && !wins(...add(x, y - 1))) good.push('second');
    return { x, y, z: n, win: good.length > 0, good };
  }
  return { L, W, H, M, G, P, DIRS, layer, clone, count, key, holds, photo, fresh, joints, stand, weakest, Q, fall, loads, top, playable, remove, place, slots, move, moves, race, wins, perfect };
})();
if (typeof module !== 'undefined') module.exports = T;
