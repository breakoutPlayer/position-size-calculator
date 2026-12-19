/* Shared: theme, storage, formatting, copy, PWA registration. */
'use strict';

const Store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('psc:' + key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, val) { try { localStorage.setItem('psc:' + key, JSON.stringify(val)); } catch {} },
};

// Apply theme early (script loaded in <head>) to avoid a flash.
(function applyTheme() {
  const root = document.documentElement;
  root.dataset.mode = Store.get('mode', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
})();

function initThemeControls() {
  const root = document.documentElement;
  const mode = document.getElementById('modeBtn');
  const sync = () => {
    const dark = root.dataset.mode === 'dark';
    const svg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    mode.innerHTML = svg + (dark
      ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
      : '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>') + '</svg>';
    mode.title = mode.ariaLabel = dark ? 'Switch to light mode' : 'Switch to dark mode';
  };
  mode.addEventListener('click', () => {
    root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
    Store.set('mode', root.dataset.mode); sync();
  });
  sync();
}

const num = (id) => { const v = parseFloat(document.getElementById(id).value); return Number.isFinite(v) ? v : NaN; };
const decimalsOf = (n) => { const [m, e = 0] = String(n).split('e'); return Math.min(100, Math.max(0, (m.split('.')[1] || '').length - e)); }; // handles 1e-7
const floorToStep = (v, step) => step > 0 ? +(Math.floor(v / step + 1e-9) * step).toFixed(decimalsOf(step)) : v;

function fmtUsd(v, d = 2) {
  if (!Number.isFinite(v)) return '—';
  return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtNum(v, d = 4) {
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { maximumFractionDigits: d });
}
// Sensible decimals for a price
function priceDp(p) { return p >= 1000 ? 2 : p >= 10 ? 3 : p >= 1 ? 4 : 6; }

// Save/restore all inputs with data-save inside a scope
function persistInputs(scope) {
  const saved = Store.get('inputs:' + scope, {});
  document.querySelectorAll('[data-save]').forEach(el => {
    if (saved[el.id] != null) el.value = saved[el.id];
    el.addEventListener('input', () => { saved[el.id] = el.value; Store.set('inputs:' + scope, saved); });
  });
}

// Created up front so screen readers already watch it when the first message arrives.
function toastEl() {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  return t;
}
document.addEventListener('DOMContentLoaded', toastEl);
function toast(msg) {
  const t = toastEl();
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), msg.length > 25 ? 4000 : 1600);
}

// Rewrites only on change, so the live region does not repeat itself on every keystroke.
function setAlerts(errors, warns) {
  const el = document.getElementById('alerts');
  const html = errors.map(e => `<div class="alert ${e.startsWith('Enter ') ? 'info' : 'err'}">${e}</div>`).join('') +
    (warns || []).map(w => `<div class="alert warn">${w}</div>`).join('');
  if (el._h !== html) el.innerHTML = el._h = html;
}

// { inputId: isBad } -> aria-invalid, tied to the alert text.
function markInvalid(rules) {
  Object.entries(rules).forEach(([id, bad]) => {
    const el = document.getElementById(id);
    if (bad) { el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', 'alerts'); }
    else { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); }
  });
}
const filledNotPositive = (id) => { const v = num(id); return Number.isFinite(v) && !(v > 0); };
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
    ta.select(); const ok = document.execCommand('copy'); ta.remove(); toast(ok ? 'Copied to clipboard' : 'Copy failed. Select the number and copy it.');
  }
}

// Price at pct % from entry; sign +1 = above entry, -1 = below. NaN if unusable.
const pctPrice = (entry, pct, sign) => entry > 0 && pct > 0 && (sign > 0 || pct < 100) ? entry * (1 + sign * pct / 100) : NaN;

// Commas are accepted only as thousands separators: "1,0850" is rejected, not read as 10850.
function parsePrice(text) {
  const t = text.replace(/[\s$]/g, '');
  if (t.includes(',') && !/^[1-9]\d{0,2}(,\d{3})+(?![\d,])/.test(t)) return NaN;
  return parseFloat(t.replace(/,/g, ''));
}

// Visual Entry / SL / TP ladder
function renderLadder(el, entry, sl, tp) {
  if (!(entry > 0 && sl > 0)) { el.innerHTML = ''; return; }
  const pts = [entry, sl]; if (tp > 0) pts.push(tp);
  const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
  const pos = (p) => 14 + (p - lo) / span * 72; // % with padding so edge labels fit
  const dp = priceDp(entry);
  const bar = (a, b, cls) => `<div class="bar ${cls}" style="left:${Math.min(pos(a), pos(b))}%;width:${Math.abs(pos(a) - pos(b))}%"></div>`;
  let html = bar(entry, sl, 'loss');
  if (tp > 0) html += bar(entry, tp, 'win');
  html += `<div class="tick down" style="left:${pos(sl)}%">SL ${sl.toFixed(dp)}</div>`;
  html += `<div class="tick" style="left:${pos(entry)}%">Entry</div>`;
  if (tp > 0) html += `<div class="tick up" style="left:${pos(tp)}%">TP ${tp.toFixed(dp)}</div>`;
  el.innerHTML = html;
}

document.addEventListener('DOMContentLoaded', initThemeControls);
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// Mobile bottom bar: mirrors main result; tap scrolls to results; hides when results are visible.
function initMobileBar(label, mainId, subIds) {
  const res = document.getElementById(mainId).closest('.card');
  const bar = document.createElement('button');
  bar.className = 'mbar'; bar.type = 'button';
  bar.innerHTML = `<div><div class="k">${label}</div><div class="v"></div></div><div class="v2"></div>`;
  document.body.appendChild(bar);
  const sync = () => {
    const main = document.getElementById(mainId).textContent;
    const empty = main === '—';
    bar.classList.toggle('empty', empty);
    bar.querySelector('.v').textContent = empty ? (res.querySelector('.alert')?.textContent || 'Check inputs above') : main;
    bar.querySelector('.v2').innerHTML = empty ? '' : subIds.map(([k, id]) => `${k} ${document.getElementById(id).textContent}`).join('<br>');
  };
  new MutationObserver(sync).observe(res, { subtree: true, childList: true, characterData: true });
  bar.addEventListener('click', () => res.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  new IntersectionObserver(([e]) => bar.classList.toggle('hide', e.isIntersecting), { threshold: 0.05 }).observe(res);
  sync();
}

// Risk $ is another way to type Risk %: only the % is saved and calculated.
document.addEventListener('DOMContentLoaded', () => {
  const [capital, risk, usd] = ['capital', 'risk', 'riskUsd'].map(id => document.getElementById(id));
  if (!usd) return;
  const show = () => { const v = num('capital') * num('risk') / 100; usd.value = Number.isFinite(v) ? +v.toFixed(2) : ''; };
  capital.addEventListener('input', show);
  risk.addEventListener('input', () => { if (document.activeElement !== usd) show(); });
  usd.addEventListener('input', () => {
    const pct = num('riskUsd') / num('capital') * 100;
    risk.value = Number.isFinite(pct) ? +pct.toFixed(8) : '';
    risk.dispatchEvent(new Event('input', { bubbles: true }));
  });
  show();
});

// Paste button inside the entry / SL / TP price inputs.
document.addEventListener('DOMContentLoaded', () => {
  ['entry', 'sl', 'tp'].forEach(id => {
    const input = document.getElementById(id);
    if (!input) return;
    const name = input.closest('label').textContent.trim();
    input.setAttribute('aria-label', name); // keeps the paste button out of the field's name
    const wrap = document.createElement('span');
    wrap.className = 'paste-wrap';
    input.replaceWith(wrap);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'paste-btn'; btn.title = btn.ariaLabel = 'Paste ' + name.toLowerCase();
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>';
    btn.addEventListener('click', async () => {
      try {
        const v = parsePrice(await navigator.clipboard.readText());
        if (!Number.isFinite(v)) return toast('No price found. Copy a number like 1.0850 (dot for decimals).');
        input.value = v; input.dispatchEvent(new Event('input', { bubbles: true }));
      } catch { toast('Clipboard blocked. Allow access or type the price.'); }
    });
    wrap.append(input, btn);
  });
});
