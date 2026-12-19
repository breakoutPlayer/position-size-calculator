/* Forex / CFD lot sizing. Account currency USD, no fees. */
'use strict';

const $ = (id) => document.getElementById(id);
let rates = Store.get('rates', null);
let mode = Store.get('fxMode', 'price');
let side = Store.get('fxSide', 'long');
let last = null;

const specOf = (s) => {
  const def = INSTRUMENTS.find(x => x.s === s) || INSTRUMENTS[0];
  return { ...def, ...Store.get('spec:' + def.s, {}) };
};

// Quote currency -> USD
function quoteToUsd(inst, entry, override) {
  if (inst.quote === 'USD') return { v: 1, src: 'USD-quoted' };
  if (override > 0) return { v: override, src: 'manual override' };
  if (inst.type === 'fx' && inst.base === 'USD' && entry > 0) return { v: 1 / entry, src: 'from entry price' };
  const v = toUsd(inst.quote, rates);
  return { v, src: Number.isFinite(v) ? `daily reference rate${rates && rates.date ? ' (' + rates.date + ')' : ''}` : 'unavailable' };
}

// Pure calculation
function calcFx(i, inst) {
  const errors = [], warns = [];
  if (!(i.capital > 0)) errors.push('Balance must be above zero.');
  if (!(i.risk > 0)) errors.push('Risk % must be above zero.');
  if (!(i.trades >= 1)) errors.push('Number of trades must be at least 1.');
  if (!(inst.cs > 0) || !(inst.pip > 0) || !(inst.step > 0)) errors.push('Contract size, pip size and lot step must be above zero.');

  let dir, dist, sl = i.sl, tp = i.tp;
  if (i.risk > 100) warns.push('Risk is above 100% of your balance.');
  if (i.mode === 'price') {
    if (i.entry <= 0 || i.sl <= 0) errors.push('Entry and stop-loss must be above zero.');
    else if (!(i.entry > 0 && i.sl > 0)) errors.push('Enter entry and stop-loss prices.');
    else if (i.entry === i.sl) errors.push('Entry and stop-loss are equal. Change the stop-loss price.');
    else {
      dir = i.sl < i.entry ? 'long' : 'short';
      dist = Math.abs(i.entry - i.sl);
      if (tp > 0 && (dir === 'long' ? tp <= i.entry : tp >= i.entry)) { warns.push(`Take-profit is on the wrong side of entry for a ${dir}. Move it ${dir === 'long' ? 'above' : 'below'} the entry price.`); tp = NaN; }
    }
  } else {
    dir = i.side;
    if (!(i.slPips > 0)) errors.push(`Enter stop-loss in ${inst.unit}.`);
    else {
      dist = i.slPips * inst.pip;
      if (i.entry > 0) {
        const sgn = dir === 'long' ? -1 : 1;
        sl = i.entry + sgn * dist;
        tp = i.tpPips > 0 ? i.entry - sgn * i.tpPips * inst.pip : NaN;
        if (sl <= 0 || tp <= 0) warns.push(`Stop-loss or take-profit distance would put the price at or below zero. Check the ${inst.unit} and entry price.`);
      }
    }
  }
  const q = quoteToUsd(inst, i.entry, i.rate);
  if (!errors.length && !Number.isFinite(q.v))
    errors.push(`No ${inst.quote}→USD rate. Open "Instrument settings & FX rate" and enter "1 ${inst.quote} in USD", or press Refresh exchange rates.${inst.type === 'fx' && inst.base === 'USD' ? ' You can also enter an entry price.' : ''}`);
  if (errors.length) return { errors, warns };

  if (q.src === 'manual override') warns.push(`Using your saved ${inst.quote}→USD rate ${q.v}, not the daily reference rate. Clear the field in "Instrument settings & FX rate" to use the reference rate.`);

  const riskUsd = i.capital * i.risk / 100 / i.trades;
  const lossPerLot = dist * inst.cs * q.v;
  const rawLots = riskUsd / lossPerLot;
  const lots = floorToStep(rawLots, inst.step);
  if (lots <= 0) warns.push(`Calculated size ${fmtNum(rawLots, 4)} lots is below the lot step ${inst.step}. Increase risk % or use a tighter stop-loss.`);
  const loss = lots * lossPerLot;
  const tpDist = i.mode === 'price' ? (tp > 0 ? Math.abs(tp - i.entry) : NaN) : (i.tpPips > 0 ? i.tpPips * inst.pip : NaN);
  const profit = lots * tpDist * inst.cs * q.v;
  const rr = tpDist / dist;
  return { errors, warns, dir, dist, sl, tp, riskUsd, rawLots, lots, loss, profit, rr, q };
}

/* ---------- UI ---------- */
function fillSymbols() {
  const groups = {};
  INSTRUMENTS.forEach(x => (groups[x.group] = groups[x.group] || []).push(x));
  $('sym').innerHTML = Object.entries(groups).map(([g, list]) =>
    `<optgroup label="${g}">${list.map(x => `<option value="${x.s}">${x.s}${x.label ? ' — ' + x.label : ''}</option>`).join('')}</optgroup>`).join('');
}

function loadSpecFields() {
  const inst = specOf($('sym').value);
  $('cs').value = inst.cs; $('pip').value = inst.pip; $('step').value = inst.step;
  $('qccy').textContent = inst.quote;
  $('rate').value = Store.get('rate:' + inst.quote, '');
  $('rate').disabled = inst.quote === 'USD';
  document.querySelectorAll('.unit').forEach(el => {
    const u = inst.unit; el.textContent = el.closest('dt') ? (u === 'pips' ? 'Pip' : 'Point') : u;
  });
}

function saveSpec() {
  const s = $('sym').value;
  Store.set('spec:' + s, { cs: num('cs'), pip: num('pip'), step: num('step') });
  render();
}

function syncMode() {
  document.querySelectorAll('#modeSeg button').forEach(b => { b.classList.toggle('on', b.dataset.m === mode); b.setAttribute('aria-pressed', b.dataset.m === mode); });
  document.querySelectorAll('#dirSeg button').forEach(b => { b.classList.toggle('on', b.dataset.d === side); b.setAttribute('aria-pressed', b.dataset.d === side); });
  $('dirSeg').hidden = mode === 'price';
  document.querySelectorAll('.pm-price').forEach(el => el.hidden = mode !== 'price');
  document.querySelectorAll('.pm-pips').forEach(el => el.hidden = mode !== 'pips');
  document.querySelectorAll('.pm-pct').forEach(el => el.hidden = mode !== 'pct');
  $('modeHint').textContent = mode === 'pct' ? 'Pick long or short, then enter the entry price and stop-loss % from entry.' : mode === 'price'
    ? 'Long or short is detected from where your stop-loss sits.'
    : 'Entry price is optional in this mode.';
}

function render() {
  const inst = specOf($('sym').value);
  const i = { capital: num('capital'), risk: num('risk'), trades: num('trades'),
    entry: num('entry'), sl: num('sl'), tp: num('tp'), slPips: num('slPips'), tpPips: num('tpPips'),
    rate: num('rate'), mode, side };
  if (mode === 'pct') {
    // Derive SL and TP prices from entry and % distance, then size as in price mode.
    const pct = num('slPct');
    const sgn = side === 'long' ? 1 : -1;
    i.sl = pct < 100 ? pctPrice(i.entry, pct, -sgn) : NaN;
    i.tp = pctPrice(i.entry, num('tpPct'), sgn);
    i.mode = 'price';
    $('modeHint').textContent = Number.isFinite(i.sl)
      ? `Stop-loss price: ${+i.sl.toFixed(priceDp(i.entry) + 2)}` + (i.tp > 0 ? ` · Take-profit price: ${+i.tp.toFixed(priceDp(i.entry) + 2)}` : '')
      : 'Pick long or short, then enter the entry price and stop-loss % from entry.';
  }
  const r = calcFx(i, inst);
  if (mode === 'pct') r.errors = r.errors.map(e => e === 'Enter entry and stop-loss prices.' ? 'Enter an entry price and a stop-loss % above 0 and below 100.' : e);
  markInvalid({ capital: !(i.capital > 0), risk: !(i.risk > 0), trades: !(i.trades >= 1),
    entry: filledNotPositive('entry'), sl: filledNotPositive('sl'), slPips: filledNotPositive('slPips'),
    slPct: filledNotPositive('slPct') || num('slPct') >= 100 });
  last = { i, r, inst };
  setAlerts(r.errors, r.warns);
  document.querySelectorAll('.copy-chip').forEach(b => b.disabled = r.errors.length > 0);
  const q = quoteToUsd(inst, i.entry, i.rate);
  $('rateInfo').textContent = inst.quote === 'USD' ? 'USD-quoted: no conversion needed.'
    : `1 ${inst.quote} = ${Number.isFinite(q.v) ? fmtNum(q.v, 6) : '?'} USD — ${q.src}`;
  $('rate').placeholder = Number.isFinite(q.v) && !(i.rate > 0) ? 'auto ' + fmtNum(q.v, 6) : 'auto';

  const keys = ['lots', 'loss', 'profit'];
  if (r.errors.length) {
    keys.forEach(k => $(k).textContent = '—');
    ['lotsSub', 'lossSub', 'rr'].forEach(k => $(k).textContent = '');
    $('dir').innerHTML = '';
    return;
  }
  $('dir').innerHTML = `<span class="badge ${r.dir}">${r.dir.toUpperCase()}</span>`;
  $('lots').textContent = fmtNum(r.lots, decimalsOf(inst.step));
  $('lotsSub').textContent = `SL ${fmtNum(r.dist / inst.pip, 1)} ${inst.unit}`;
  $('loss').textContent = '-' + fmtUsd(r.loss);
  $('lossSub').textContent = `${fmtNum(r.loss / i.capital * 100, 2)}% of balance`;
  $('profit').textContent = Number.isFinite(r.profit) ? '+' + fmtUsd(r.profit) : '—';
  $('rr').textContent = Number.isFinite(r.rr) ? `R:R 1 : ${fmtNum(r.rr, 2)}` : 'Enter a valid take-profit for R:R';
}

$('copyLots').addEventListener('click', () => {
  if (!last || last.r.errors.length || !(last.r.lots > 0)) return toast('Nothing to copy yet');
  copyText(String(last.r.lots));
});

fillSymbols();
persistInputs('forex');
if (!INSTRUMENTS.some(x => x.s === $('sym').value)) $('sym').value = 'EURUSD';
loadSpecFields(); syncMode();

['capital', 'risk', 'trades', 'entry', 'sl', 'tp', 'slPct', 'tpPct', 'slPips', 'tpPips'].forEach(k => $(k).addEventListener('input', render));
['cs', 'pip', 'step'].forEach(k => $(k).addEventListener('input', saveSpec));
$('rate').addEventListener('input', () => { Store.set('rate:' + specOf($('sym').value).quote, $('rate').value); render(); });
$('sym').addEventListener('change', () => {
  // Prices belong to the old instrument; keeping them would size a nonsense trade.
  ['entry', 'sl', 'tp', 'slPips', 'tpPips'].forEach(k => { $(k).value = ''; $(k).dispatchEvent(new Event('input')); });
  loadSpecFields(); render();
});
$('resetSpec').addEventListener('click', () => { localStorage.removeItem('psc:spec:' + $('sym').value); loadSpecFields(); render(); toast('Contract, pip and lot settings reset'); });
$('refreshRates').addEventListener('click', async () => {
  const before = rates && rates.fetched;
  rates = await loadRates(true); render();
  toast(!rates ? 'Rates unavailable. Check your connection and try again.' : rates.fetched !== before ? 'Rates updated' : `Could not refresh, using rates from ${rates.date}`);
});
document.querySelectorAll('#modeSeg button').forEach(b => b.addEventListener('click', () => { mode = b.dataset.m; Store.set('fxMode', mode); syncMode(); render(); }));
document.querySelectorAll('#dirSeg button').forEach(b => b.addEventListener('click', () => { side = b.dataset.d; Store.set('fxSide', side); syncMode(); render(); }));

render();
loadRates().then(r => { if (r) { rates = r; render(); } });
initMobileBar('Lot size', 'lots', [['Loss', 'loss'], ['Profit', 'profit']]);
