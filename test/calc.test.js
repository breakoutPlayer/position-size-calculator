// Run: node test/calc.test.js
const assert = require('assert'), fs = require('fs'), vm = require('vm'), path = require('path');

// The page scripts touch the DOM on load, so give them an element that accepts anything.
const el = () => new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'value' || k === 'textContent' ? '' : k === 'forEach' ? () => {} : el(),
  apply: () => el(), construct: () => el(),
});
function load(...files) {
  const ctx = vm.createContext({
    document: el(), window: el(), navigator: {}, location: {}, localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: false }), MutationObserver: el(), IntersectionObserver: el(), fetch: async () => ({ ok: false }),
  });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
  return (code) => vm.runInContext(code, ctx);
}

const crypto = load('common.js', 'crypto.js');
const c = crypto('calcCrypto({ capital: 1000, risk: 2, trades: 1, entry: 100, sl: 99, tp: 102, fee: 0, qstep: 0.001 })');
assert.strictEqual(c.qty, 20);
assert.strictEqual(c.loss, 20);
assert.strictEqual(c.profit, 40);
assert.strictEqual(c.minLev, 2);
assert.strictEqual(c.levs[c.levs.length - 1].lev, 200);

assert.strictEqual(crypto('floorToStep(0.0159, 0.001)'), 0.015);
assert.strictEqual(crypto('parsePrice("$65,000.5")'), 65000.5);
assert.strictEqual(crypto('parsePrice("1.0850")'), 1.085);
assert(Number.isNaN(crypto('parsePrice("1,0850")')));
assert(Number.isNaN(crypto('parsePrice("0,085")')));

const fx = load('common.js', 'instruments.js', 'rates.js', 'forex.js');
const r = fx(`calcFx({ capital: 10000, risk: 1, trades: 1, entry: 1.1, sl: 1.095, mode: 'price' }, INSTRUMENTS[0])`);
assert.strictEqual(r.lots, 0.2);
assert(Math.abs(r.loss - 100) < 1e-6);
const o = fx(`calcFx({ capital: 10000, risk: 1, trades: 1, entry: 150, sl: 149, rate: 0.007, mode: 'price' }, INSTRUMENTS[2])`);
assert(o.warns.some(w => w.includes('saved JPY')));

const bad = crypto('calcCrypto({ capital: 1000, risk: 500, trades: 1, entry: 100, sl: -5, fee: -1, qstep: 0.001 })');
assert(bad.errors.includes('Entry and stop-loss must be above zero.'));
assert(bad.errors.includes('Taker fee cannot be negative.'));
assert(bad.warns.some(w => w.includes('above 100%')));

console.log('ok');
