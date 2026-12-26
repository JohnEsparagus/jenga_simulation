const test = require('node:test'), assert = require('node:assert');
const T = require('../core.js'), S = require('../sim.js');
const O = { mu: .4, sigma: 2, neat: 1.2 }, zero = t => { const z = () => t.map(() => [0, 0, 0]); return { a: z(), b: z(), d: z(), mu: .4 }; };

// A random standing tower reached by legal moves.
function random(seed, n) {
  const r = S.rng(seed); let t = T.fresh();
  for (let i = 0; i < n; i++) { const m = T.moves(t, O).filter(x => x.p < .5); if (!m.length) break; t = m[Math.floor(r.u() * Math.min(12, m.length))].next; }
  return t;
}
const towers = [T.fresh(), T.photo(), ...[4, 9, 15, 22].map((n, i) => random(i + 1, n))];

test('with perfect blocks, margins match the closed-form joint model', () => {
  for (const t of towers) {
    const a = T.weakest(T.joints(t)).a, b = S.margins(t, zero(t), null, [0, 0, 0, 0]);
    a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${v} vs ${b[i]}`));
    for (const m of S.plan(t)) for (const s of m.slots) {
      const cut = T.remove(t, m.k, m.s), e = t[t.length - 1], full = T.count(e) === 3, x = T.weakest(T.joints(T.place(cut, s))).a;
      const y = S.margins(t, zero(t), null, [0, 0, 0, 0], m.k, m.s, { k: full ? t.length : t.length - 1, o: full ? 1 - e.o : e.o, s, a: 0, b: 0 });
      x.forEach((v, i) => assert.ok(Math.abs(v - y[i]) < 1e-9));
    }
  }
});

test('contact solve converges and every layer carries exactly the weight above it', () => {
  const r = S.rng(7);
  for (const t of towers) for (let q = 0; q < 40; q++) {
    let w; do w = S.world(t, O, r); while (Math.min(...S.margins(t, w, null, [0, 0, 0, 0])) <= 0);
    const c = S.contact(t, w); assert.ok(c.ok, 'did not converge');
    let above = 0;
    for (let k = t.length - 1; k >= 0; k--) { const got = c.id[k].reduce((s, i) => s + (i < 0 ? 0 : c.load[i]), 0); assert.ok(Math.abs(got - above) < .1, `layer ${k}: ${got} vs ${above}`); above += T.count(t[k]) * T.M; }
  }
});

test('a block that taps loose carries less, one that taps stuck carries more', () => {
  const run = f => { const t = T.fresh(); t[6].f[0] = f; return S.summary(S.batch(t, O, 300, 3)).find(m => m.k === 6 && m.s === 0); };
  const [n, l, s] = [0, 1, 2].map(run); assert.ok(l.N < n.N && n.N < s.N); assert.ok(l.loose > n.loose && n.loose > s.loose);
});

test('odds rise with hand wobble and are repeatable for a seed', () => {
  const t = towers[4], p = sigma => S.summary(S.batch(t, { ...O, sigma }, 200, 5))[0].p;
  assert.ok(p(1) < p(2) && p(2) < p(4)); assert.strictEqual(p(2), p(2));
});

test('merging batches equals adding their trials', () => {
  const t = towers[2], a = S.merge(S.merge(S.blank(t), S.batch(t, O, 50, 1)), S.batch(t, O, 50, 2)); assert.strictEqual(a.n, 100);
  S.summary(a).forEach(m => assert.ok(m.p >= 0 && m.p <= 1 && m.F > 0));
});

test('locked blocks are never offered', () => {
  for (const m of S.plan(T.photo())) assert.ok(T.holds(T.remove(T.photo(), m.k, m.s)[m.k]));
});
