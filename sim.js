// Monte Carlo engine. Runs in a Web Worker (browser) or as a module (tests).
//
// A real tower is not made of perfect blocks. Each trial builds one "possible tower" that matches what
// you see on the table, with random block thickness, placement and friction, then:
//   1. solves every block as a rigid body on one-sided contact springs (3 unknowns per block: height and
//      two tilts) to find which blocks actually carry weight and which are loose;
//   2. tries every legal pull in both directions with every place to put the block back;
//   3. turns the remaining balance margin into a chance of falling for a hand wobble of size sigma.
// All moves are tried on the same random towers, so their ranking settles much faster than their odds.
if (typeof importScripts === 'function') importScripts('core.js');
const Sim = (() => {
  const C = typeof T !== 'undefined' ? T : require('./core.js');
  const { W, H, L, M, G, P } = C, DEG = 180 / Math.PI;
  const KC = 60;        // contact stiffness per patch corner, N/mm
  const WT = M * G / 1000; // block weight, N
  const LOOSE = 5;      // a block carrying under 5 g feels loose
  const THICK = .06;    // spread of block thickness, mm

  function rng(seed) { // mulberry32 + Box-Muller
    let a = seed >>> 0, spare = null;
    const u = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const n = () => { if (spare !== null) { const s = spare; spare = null; return s; } const r = Math.sqrt(-2 * Math.log(1 - u())), q = 2 * Math.PI * u(); spare = r * Math.sin(q); return r * Math.cos(q); };
    return { u, n };
  }

  // One possible tower: a = offset across the slots, b = offset along the block, d = extra thickness (mm).
  function world(t, o, r) {
    const a = [], b = [], d = [];
    t.forEach((l, k) => {
      a[k] = [0, 0, 0]; b[k] = [0, 0, 0]; d[k] = [0, 0, 0];
      l.b.forEach((v, i) => {
        if (!v) return;
        a[k][i] = Math.max(-4, Math.min(4, r.n() * o.neat)); b[k][i] = Math.max(-8, Math.min(8, r.n() * o.neat * 1.5));
        const f = l.f[i], z = r.n(); // a tap test says which side of average the block is on
        d[k][i] = THICK * (f === 1 ? -Math.abs(z) - 1 : f === 2 ? Math.abs(z) + 1 : z);
      });
    });
    return { a, b, d, mu: Math.max(.1, o.mu * (1 + .15 * r.n())) };
  }

  // Same balance test as core.js joints(), but blocks sit where this world put them.
  // Writes the smallest safe lean in each direction (right, left, front, back) to out.
  // cut = "k,s" taken out; put = {k, o, s, a} block added on top; pull = {k, dir, top, bot}.
  function margins(t, w, cr, out, cutK, cutS, put, pull) {
    out[0] = out[1] = out[2] = out[3] = 90;
    let m = 0, sx = 0, sz = 0, sy = 0; const top = put && put.k === t.length ? put.k : t.length - 1;
    const c = [0, 0, 0], e = [0, 0, 0], has = [0, 0, 0], c2 = [0, 0, 0], e2 = [0, 0, 0], has2 = [0, 0, 0];
    const read = (k, c, e, h) => { const l = t[k];
      for (let i = 0; i < 3; i++) { h[i] = l && l.b[i] && !(k === cutK && i === cutS) ? 1 : 0; c[i] = P[i] + (h[i] ? w.a[k][i] : 0); e[i] = h[i] ? w.b[k][i] : 0; }
      if (put && put.k === k) { h[put.s] = 1; c[put.s] = P[put.s] + put.a; e[put.s] = put.b; }
      return l ? l.o : put.o; };
    let o = read(top, c, e, has), o2 = 0;
    for (let k = top; k >= 0; k--) {
      let n = 0, sc = 0, se = 0, lo = -1, hi = -1;
      for (let i = 0; i < 3; i++) if (has[i]) { n++; sc += c[i]; se += e[i]; if (lo < 0) lo = i; hi = i; }
      const y = (k + .5) * H, mx0 = sx, mz0 = sz, my0 = sy, m0 = m; // load above this layer
      m += n * M; sy += n * M * y; if (o) { sx += M * sc; sz += M * se; } else { sz += M * sc; sx += M * se; }
      // extents across the slots (A) and along the blocks (B)
      let A0 = c[lo] - W / 2, A1 = c[hi] + W / 2, B0 = 1e9, B1 = -1e9;
      for (let i = 0; i < 3; i++) if (has[i]) { B0 = Math.min(B0, e[i] - L / 2); B1 = Math.max(B1, e[i] + L / 2); }
      if (k) {
        o2 = read(k - 1, c2, e2, has2); let q0 = 1e9, q1 = -1e9, r0 = 1e9, r1 = -1e9;
        for (let i = 0; i < 3; i++) if (has2[i]) { q0 = Math.min(q0, c2[i] - W / 2); q1 = Math.max(q1, c2[i] + W / 2); r0 = Math.min(r0, e2[i] - L / 2); r1 = Math.max(r1, e2[i] + L / 2); }
        A0 = Math.max(A0, r0); A1 = Math.min(A1, r1); B0 = Math.max(B0, q0); B1 = Math.min(B1, q1);
      }
      const base = k * H, h = sy / m - base;
      // along the blocks the whole layer tips together
      const cb = (o ? sz : sx) / m, dB1 = B1 - cb, dB0 = cb - B0;
      // across the slots only the edge block goes with the tower
      const m1 = m0 + M, h1 = (my0 + M * y) / m1 - base, s0 = o ? mx0 : mz0, dA1 = A1 - (s0 + M * c[hi]) / m1, dA0 = (s0 + M * c[lo]) / m1 - A0;
      for (let q = 0; q < 4; q++) {
        const slot = o ? q < 2 : q > 1; let d = slot ? (q & 1 ? dA0 : dA1) : (q & 1 ? dB0 : dB1); const hh = slot ? h1 : h, mm = slot ? m1 : m;
        if (pull && k <= pull.k && pull.dir === q) d -= (pull.top * (pull.k + 1 - k) * H + pull.bot * (pull.k - k) * H) / mm;
        let a = Math.atan2(d, hh) * DEG; const x = cr ? cr[k * 4 + q] : 0;
        if (out.raw) out.raw[k * 4 + q] = a;
        if (x) a = Math.min(a + x, Math.max(a, 1));
        if (a < out[q]) out[q] = a;
      }
      for (let i = 0; i < 3; i++) { c[i] = c2[i]; e[i] = e2[i]; has[i] = has2[i]; } o = o2;
    }
    return out;
  }

  // Weight on top of every block, in grams. Rigid blocks on one-sided springs: minimise
  // elastic + gravity energy with a semismooth Newton method and an exact line search, using a
  // banded Cholesky solve (only neighbouring layers touch, so the matrix is narrow).
  function contact(t, w) {
    const id = [], bx = [], bz = []; let n = 0;
    t.forEach((l, k) => { id[k] = [-1, -1, -1]; l.b.forEach((v, i) => { if (v) { id[k][i] = n++; bx.push(l.o ? P[i] + w.a[k][i] : w.b[k][i]); bz.push(l.o ? w.b[k][i] : P[i] + w.a[k][i]); } }); });
    const N = n * 3, S = 25, B = 18; // rotations are scaled by S mm so every unknown is a length
    const ci = [], cj = [], xi = [], zi = [], xj = [], zj = [], gap = [], owner = [];
    const add = (i, j, x, z, g) => { ci.push(i); cj.push(j); xi.push((x - bx[i]) / S); zi.push((z - bz[i]) / S); xj.push(j < 0 ? 0 : (x - bx[j]) / S); zj.push(j < 0 ? 0 : (z - bz[j]) / S); gap.push(g); owner.push(j); };
    const half = (l, q) => l.o ? (q ? L / 2 : W / 2) : (q ? W / 2 : L / 2);
    t.forEach((l, k) => l.b.forEach((v, i) => {
      if (!v) return; const p = id[k][i], hx = half(l, 0), hz = half(l, 1);
      if (!k) { for (const x of [-hx, hx]) for (const z of [-hz, hz]) add(p, -1, bx[p] + x, bz[p] + z, w.d[0][i] / 2); return; }
      const u = t[k - 1];
      u.b.forEach((v2, j) => {
        if (!v2) return; const q = id[k - 1][j], ux = half(u, 0), uz = half(u, 1);
        const x0 = Math.max(bx[p] - hx, bx[q] - ux), x1 = Math.min(bx[p] + hx, bx[q] + ux), z0 = Math.max(bz[p] - hz, bz[q] - uz), z1 = Math.min(bz[p] + hz, bz[q] + uz);
        if (x1 <= x0 || z1 <= z0) return;
        for (const x of [x0, x1]) for (const z of [z0, z1]) add(p, q, x, z, (w.d[k][i] + w.d[k - 1][j]) / 2);
      });
    }));
    const m = ci.length, u = new Float64Array(N), g = new Float64Array(N), du = new Float64Array(N), A = new Float64Array(N * B), pen = new Float64Array(m), dp = new Float64Array(m);
    const EPS = 1e-8 * KC; // keeps the matrix solvable when a block has no contact yet
    // overlap of each spring: s = gap + (motion of the lower block) - (motion of the upper block)
    const sep = (v, k) => { const i = ci[k] * 3, j = cj[k] * 3; return (j < 0 ? 0 : v[j] + v[j + 1] * xj[k] + v[j + 2] * zj[k]) - v[i] - v[i + 1] * xi[k] - v[i + 2] * zi[k]; };
    for (let k = 0; k < m; k++) pen[k] = gap[k];
    const ix = new Int32Array(6), jv = new Float64Array(6); let it = 0, ok = false;
    for (; it < 60; it++) {
      A.fill(0); for (let i = 0; i < N; i++) { g[i] = EPS * u[i]; A[i * B] = EPS; } for (let i = 0; i < n; i++) g[i * 3] += WT;
      for (let k = 0; k < m; k++) {
        if (pen[k] <= 0) continue; const i = ci[k] * 3, j = cj[k] * 3; let c = 0;
        if (j >= 0) { ix[0] = j; ix[1] = j + 1; ix[2] = j + 2; jv[0] = 1; jv[1] = xj[k]; jv[2] = zj[k]; c = 3; }
        ix[c] = i; ix[c + 1] = i + 1; ix[c + 2] = i + 2; jv[c] = -1; jv[c + 1] = -xi[k]; jv[c + 2] = -zi[k]; c += 3;
        for (let p = 0; p < c; p++) { g[ix[p]] += KC * pen[k] * jv[p]; for (let q = 0; q <= p; q++) A[ix[p] * B + ix[p] - ix[q]] += KC * jv[p] * jv[q]; }
      }
      let r = 0; for (let i = 0; i < N; i++) r = Math.max(r, Math.abs(g[i])); if (r < 1e-5) { ok = true; break; }
      for (let i = 0; i < N; i++) { // banded Cholesky, A[i*B + (i-j)] holds L(i,j)
        const lo = Math.max(0, i - B + 1);
        for (let j = lo; j <= i; j++) {
          let s = A[i * B + i - j]; for (let q = Math.max(lo, j - B + 1); q < j; q++) s -= A[i * B + i - q] * A[j * B + j - q];
          A[i * B + i - j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / A[j * B];
        }
      }
      for (let i = 0; i < N; i++) { let s = -g[i]; for (let q = Math.max(0, i - B + 1); q < i; q++) s -= A[i * B + i - q] * du[q]; du[i] = s / A[i * B]; }
      for (let i = N - 1; i >= 0; i--) { let s = du[i]; for (let q = i + 1; q < Math.min(N, i + B); q++) s -= A[q * B + q - i] * du[q]; du[i] = s / A[i * B]; }
      // exact line search: the slope of the energy along du only ever rises, so bisect for its zero
      let c0 = 0, c1 = 0; for (let i = 0; i < N; i++) { c0 += EPS * u[i] * du[i]; c1 += EPS * du[i] * du[i]; } for (let i = 0; i < n; i++) c0 += WT * du[i * 3];
      for (let k = 0; k < m; k++) dp[k] = sep(du, k);
      const slope = s => { let q = c0 + s * c1; for (let k = 0; k < m; k++) { const v = pen[k] + s * dp[k]; if (v > 0) q += KC * v * dp[k]; } return q; };
      let s = 1; const s1 = slope(1);
      if (Math.abs(s1) > 1e-12) { let a = 0, b = 1; if (s1 < 0) { while (b < 4096 && slope(b) < 0) { a = b; b *= 2; } } for (let q = 0; q < 26; q++) { s = (a + b) / 2; if (slope(s) > 0) b = s; else a = s; } }
      for (let i = 0; i < N; i++) u[i] += s * du[i]; for (let k = 0; k < m; k++) pen[k] = gap[k] + sep(u, k);
    }
    const load = new Float64Array(n); for (let k = 0; k < m; k++) if (owner[k] >= 0 && pen[k] > 0) load[owner[k]] += KC * pen[k] / G * 1000;
    return { ok, it, load, id };
  }

  // Every move worth trying, with both pull directions and every open slot on top.
  function plan(t) {
    const out = [];
    for (let k = 0; k < C.top(t); k++) for (let s = 0; s < 3; s++) if (t[k].b[s]) {
      const cut = C.remove(t, k, s); if (!C.count(cut[k]) || !C.holds(cut[k])) continue;
      out.push({ k, s, dirs: t[k].o ? [2, 3] : [0, 1], slots: C.slots(cut).slice() });
    }
    return out;
  }
  const BINS = 40, BIN = 25; // histogram of pull force: 40 bins of 25 g
  const blank = t => ({ n: 0, bad: 0, held: 0, moves: plan(t).map(m => ({ k: m.k, s: m.s, dirs: m.dirs, slots: m.slots, p: new Array(6).fill(0), pp: new Array(6).fill(0), free: 0, N: 0, F: 0, loose: 0, hist: new Array(BINS).fill(0) })) });

  // Run `n` possible towers and return sums, so results from several workers can simply be added.
  function batch(t, o, n, seed) {
    const r = rng(seed), acc = blank(t), out = [0, 0, 0, 0], a = [[0, 0, 0, 0], [0, 0, 0, 0]], put = { k: 0, o: 0, s: 0, a: 0, b: 0 }, pull = { k: 0, dir: 0, top: 0, bot: 0 };
    const e = t[t.length - 1], fresh = C.count(e) === 3; put.k = fresh ? t.length : t.length - 1; put.o = fresh ? 1 - e.o : e.o;
    for (let q = 0; q < n; q++) {
      // the tower on the table is standing, so towers that would already have fallen are redrawn
      let w, cr = null, tries = 0;
      do { w = world(t, o, r); margins(t, w, null, out); } while (Math.min(...out) <= 0 && ++tries < 12);
      if (Math.min(...out) <= 0) { const raw = out.raw = []; margins(t, w, null, out); out.raw = null; cr = raw.map(v => v <= 0 ? 1 - v : 0); acc.held++; }
      const c = contact(t, w); if (!c.ok) acc.bad++;
      put.a = r.n() * o.neat; put.b = r.n() * o.neat * 1.5; acc.n++;
      for (const m of acc.moves) {
        const N = c.load[c.id[m.k][m.s]]; let ab = 0; for (let i = 0; i < 3; i++) if (c.id[m.k][i] >= 0) ab += c.load[c.id[m.k][i]];
        const F = w.mu * (2 * N + M), grip = N > 1e-6 ? Math.min(1, (ab - N) / N) : 1; // grip < 1: the pull drags the tower along
        m.N += N; if (N < LOOSE) m.loose++;
        // A block gripping harder than the rest of its layer won't slide out. A player feels that and stops,
        // so that world doesn't count towards the odds, unless they already marked it stuck and pull anyway.
        if (grip < 1 && t[m.k].f[m.s] !== 2) continue;
        m.free++; m.F += F; m.hist[Math.min(BINS - 1, Math.floor(F / BIN))]++;
        pull.k = m.k; pull.top = w.mu * N; pull.bot = w.mu * (N + M);
        for (let i = 0; i < 2; i++) { pull.dir = m.dirs[i]; margins(t, w, cr, a[i], m.k, m.s, null, pull); }
        for (let j = 0; j < m.slots.length; j++) {
          put.s = m.slots[j]; margins(t, w, cr, out, m.k, m.s, put, null);
          for (let i = 0; i < 2; i++) {
            const p = C.fall([0, 1, 2, 3].map(v => Math.min(a[i][v], out[v]) * grip), o.sigma); m.p[i * 3 + j] += p; m.pp[i * 3 + j] += p * p;
          }
        }
      }
    }
    return acc;
  }
  function merge(x, y) {
    x.n += y.n; x.bad += y.bad; x.held += y.held;
    x.moves.forEach((m, i) => { const v = y.moves[i]; m.N += v.N; m.free += v.free; m.F += v.F; m.loose += v.loose; for (let q = 0; q < 6; q++) { m.p[q] += v.p[q]; m.pp[q] += v.pp[q]; } v.hist.forEach((h, q) => m.hist[q] += h); });
    return x;
  }
  // Sums to answers: for each move the best direction and slot, its odds with a standard error,
  // the odds for every slot, the typical pull force and the chance it feels loose.
  function summary(acc) {
    const n = acc.n || 1;
    return acc.moves.map(m => {
      const f = m.free; if (!f) return { k: m.k, s: m.s, p: 1, se: 0, dir: m.dirs[0], slot: m.slots[0], slots: m.slots.map(s => ({ s, dir: m.dirs[0], p: 1, se: 0 })), N: m.N / n, F: 0, lo: 0, hi: 0, loose: m.loose / n, stuck: 1 };
      const slots = m.slots.map((s, j) => { const i = m.p[j] <= m.p[3 + j] ? 0 : 1, q = i * 3 + j, p = m.p[q] / f; return { s, dir: m.dirs[i], p, se: Math.sqrt(Math.max(0, m.pp[q] / f - p * p) / f) }; });
      const best = slots.reduce((a, b) => b.p < a.p ? b : a), at = f => { let c = 0; for (let i = 0; i < BINS; i++) { c += m.hist[i]; if (c >= f * m.free) return (i + .5) * BIN; } return BINS * BIN; };
      return { k: m.k, s: m.s, p: best.p, se: best.se, dir: best.dir, slot: best.s, slots, N: m.N / n, F: m.F / f, lo: at(.1), hi: at(.9), loose: m.loose / n, stuck: 1 - f / n };
    }).sort((a, b) => a.p - b.p || a.F - b.F);
  }
  return { rng, world, margins, contact, plan, blank, batch, merge, summary };
})();
if (typeof module !== 'undefined') module.exports = Sim;
if (typeof importScripts === 'function') onmessage = e => { const { job, t, o, n, seed } = e.data; postMessage({ job, acc: Sim.batch(t, o, n, seed) }); };
