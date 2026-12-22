'use strict';
/* Shared UI helpers: DOM, storage, toasts, Sk controls (combo, slider), API, icons. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  json(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
};
const APP = window.apathy && window.apathy.isApp ? window.apathy : null;
const REMOTE = false; // standalone desktop app
const fmtH = (min) => (min / 60).toFixed(1) + ' h';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function fmtClock(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function fmtMin(m) { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`; }
function fmtDate(sec) { if (!sec) return 'N/A'; const d = new Date(sec * 1000), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }

// ---------- toasts (custom design in js/toast.js) ----------
// toast(title, msg, type | { type, avatar, code, actions:[{t,id}] }) — types: success, error, warn, info, account, guard, trade, steam
const TOAST_ACTIONS = {};
function toast(title, msg = '', opts = {}) {
  const o = typeof opts === 'string' ? { type: opts } : { ...opts };
  // desktop app: always in the bottom-right corner of the screen
  if (APP?.notify) { APP.notify(String(title), String(msg || ''), { type: o.type, code: o.code, life: o.life, actions: o.actions }); return; }
  return renderToast($('toasts'), String(title), String(msg || ''), {
    ...o,
    onCopy: (c) => (APP?.copy ? APP.copy(c) : navigator.clipboard?.writeText(c)),
    onAction: (id) => TOAST_ACTIONS[id]?.(),
  });
}

// ---------- dialogs (replace the system confirm()) ----------
// ask({ title, text, list: [lines], ok, cancel, danger }) -> Promise<boolean>
function ask(o) {
  return new Promise((done) => {
    document.querySelector('.modal-bg')?.remove();
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `
      <fieldset class="gb modal${o.danger ? ' danger' : ''}" role="dialog" aria-modal="true">
        <legend>${esc(o.title || 'apathy switcher')}</legend>
        ${o.text ? `<p class="m-text">${esc(o.text)}</p>` : ''}
        ${o.list?.length ? `<ul class="m-list">${o.list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
        ${o.note ? `<p class="m-note">${esc(o.note)}</p>` : ''}
        <div class="m-btns"><button class="btn m-ok" type="button">${esc(o.ok || 'OK')}</button><button class="btn m-no" type="button">${esc(o.cancel || 'Cancel')}</button></div>
      </fieldset>`;
    const end = (v) => { document.removeEventListener('keydown', key, true); bg.classList.add('out'); setTimeout(() => bg.remove(), 120); done(v); };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); }
      else if (e.key === 'Enter' && document.activeElement?.tagName !== 'TEXTAREA') { e.preventDefault(); e.stopPropagation(); end(!document.activeElement?.classList.contains('m-no')); }
    };
    bg.querySelector('.m-ok').onclick = () => end(true);
    bg.querySelector('.m-no').onclick = () => end(false);
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) end(false); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(bg);
    bg.querySelector(o.danger ? '.m-no' : '.m-ok').focus();
  });
}

// ---------- API ----------
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'idler' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

// ---------- combo (SkComboBox) ----------
const combos = [];
function closeCombos(except) { for (const c of combos) if (c.el !== except) c.el.classList.remove('open'); }
document.addEventListener('click', () => closeCombos());
function makeCombo(el, items, onPick) {
  const c = { el, items: [], value: null };
  const pop = el.querySelector('.pop');
  el.querySelector('.cbx').onclick = (e) => { e.stopPropagation(); closeCombos(el); el.classList.toggle('open'); };
  pop.onclick = (e) => { e.stopPropagation(); const li = e.target.closest('li'); if (!li) return; el.classList.remove('open'); if (li.dataset.v !== c.value) onPick(li.dataset.v); };
  c.setItems = (list) => { c.items = list; pop.innerHTML = list.map((i) => `<li data-v="${esc(i.v)}">${esc(i.t)}</li>`).join(''); c.set(c.value); };
  c.set = (v) => {
    c.value = v;
    el.querySelector('.cbx span').textContent = c.items.find((i) => i.v === v)?.t ?? '-';
    for (const li of pop.children) li.classList.toggle('on', li.dataset.v === v);
  };
  c.setItems(items);
  combos.push(c);
  return c;
}

// ---------- slider (SkSlider) ----------
function makeSlider(el, { min, max, step, fmt, onCommit, onInput }) {
  const bar = el.querySelector('.bar'), fill = el.querySelector('.fill'), val = el.querySelector('.val');
  const s = { value: min, dragging: false };
  const draw = () => { const p = (s.value - min) / (max - min) * 100; fill.style.width = p + '%'; val.style.left = p + '%'; val.textContent = fmt(s.value); };
  const fromX = (x) => { const r = bar.getBoundingClientRect(); const p = Math.min(1, Math.max(0, (x - r.left) / r.width)); s.value = Math.round((min + p * (max - min)) / step) * step; draw(); onInput?.(s.value); };
  bar.addEventListener('pointerdown', (e) => { s.dragging = true; bar.setPointerCapture(e.pointerId); fromX(e.clientX); });
  bar.addEventListener('pointermove', (e) => { if (s.dragging) fromX(e.clientX); });
  bar.addEventListener('pointerup', () => { if (!s.dragging) return; s.dragging = false; onCommit(s.value); });
  s.set = (v) => { if (s.dragging) return; s.value = v; draw(); };
  return s;
}

// ---------- checkbox list of app IDs etc ----------
function checkList(container, items, checked, onChange, empty) {
  if (!items.length) { container.innerHTML = `<p class="lbl mut">${esc(empty)}</p>`; return; }
  container.innerHTML = items.map((v) => `<label class="cb"><input type="checkbox" value="${esc(v)}" ${checked.includes(v) ? 'checked' : ''}><i></i>${esc(v)}</label>`).join('');
  container.onchange = () => onChange([...container.querySelectorAll('input:checked')].map((i) => i.value));
}
function download(name, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function readJsonFile(input) {
  return new Promise((resolve, reject) => {
    input.value = '';
    input.onchange = () => {
      const f = input.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => { try { resolve(JSON.parse(String(r.result).replace(/^﻿/, ''))); } catch { reject(new Error('That file is not valid JSON.')); } };
      r.readAsText(f);
    };
    input.click();
  });
}

// ---------- icons for category tabs (stroke style, like Segoe MDL2) ----------
const ICONS = {
  dashboard: '<circle cx="16" cy="16" r="12"/><path class="f" d="M13 10.5l8.5 5.5-8.5 5.5z"/>',
  library: '<path d="M5 5h9v9H5zM18 5h9v9h-9zM5 18h9v9H5zM18 18h9v9h-9z"/>',
  auto: '<path d="M26 13A10.5 10.5 0 0 0 7.2 9M6 19a10.5 10.5 0 0 0 18.8 4M7 3.5V9h5.5M25 28.5V23h-5.5"/>',
  console: '<path d="M3 6h26v20H3zM8 12l4 4-4 4M15 20.5h8"/>',
  account: '<circle cx="16" cy="11" r="5.5"/><path d="M5.5 28c0-5.5 4.5-8.5 10.5-8.5s10.5 3 10.5 8.5"/>',
  ban: '<circle cx="16" cy="16" r="12"/><path d="M7.8 7.8l16.4 16.4"/>',
  unban: '<path d="M10.5 7.5L5 13l5.5 5.5M5 13h15a7 7 0 0 1 0 14h-7"/>',
  status: '<path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7zM11 15.5l4 4 7-7.5"/>',
  history: '<circle cx="16" cy="16" r="12"/><path d="M16 9v7.5l5 3"/>',
  reports: '<path d="M7 29V3.5M7 5h17l-4 5.5 4 5.5H7"/>',
  config: '<circle cx="10.5" cy="21.5" r="5.5"/><path d="M14.5 17.5L27 5M22.5 9.5l3.5 3.5M19 13l2.5 2.5"/>',
  search: '<circle cx="13.5" cy="13.5" r="8.5"/><path d="M20 20l8 8"/>',
  essentials: '<path d="M16 4l3.6 7.6 8.4 1-6.2 5.8 1.6 8.3L16 22.6l-7.4 4.1 1.6-8.3L4 12.6l8.4-1z"/>',
  drivers: '<path d="M9 9h14v14H9zM13 4v5M19 4v5M13 23v5M19 23v5M4 13h5M4 19h5M23 13h5M23 19h5"/>',
  apps: '<path d="M4 6h24v20H4zM4 11.5h24"/>',
  games: '<path d="M9.5 10h13a6 6 0 0 1 6 6v3.5a4.5 4.5 0 0 1-8.2 2.5L19 20h-6l-1.3 2a4.5 4.5 0 0 1-8.2-2.5V16a6 6 0 0 1 6-6zM10.5 14v5M8 16.5h5"/><circle class="f" cx="21" cy="15" r="1.6"/><circle class="f" cx="24" cy="18" r="1.6"/>',
  coding: '<path d="M11 9l-7 7 7 7M21 9l7 7-7 7M18.5 6l-5 20"/>',
  system: '<path d="M4 9h24M4 16h24M4 23h24"/><path class="f" d="M9 6.5h4v5H9zM18 13.5h4v5h-4zM11 20.5h4v5h-4z"/>',
  os: '<circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="3"/>',
  install: '<path d="M16 4v16M9 13l7 7 7-7M5 27h22"/>',
  menu: '<path d="M4 9h24M4 16h24M4 23h24"/><path class="f" d="M19 6.5h4v5h-4zM9 13.5h4v5H9zM16 20.5h4v5h-4z"/>',
  application: '<path d="M4 6h24v20H4zM4 11.5h24"/><path class="f" d="M7 8h2v2H7zM10.5 8h2v2h-2z"/>',
  modules: '<path d="M5 5h9v9H5zM18 18h9v9h-9z"/><path class="f" d="M18 5h9v9h-9zM5 18h9v9H5z"/>',
  about: '<circle cx="16" cy="16" r="12"/><path d="M16 14v9M16 9v1.5"/>',
  trades: '<path d="M4 11h21l-5-5M28 21H7l5 5"/>',
  accounts: '<circle cx="11" cy="10" r="4.5"/><path d="M3 26c0-5 3.5-8 8-8s8 3 8 8M19 6.5a4.5 4.5 0 0 1 0 8M22 18.5c4 .8 7 3.6 7 7.5"/>',
  generic: '<path d="M6 6h20v20H6z"/>',
};
const icon = (name) => `<svg class="si" viewBox="0 0 32 32">${ICONS[name] || ICONS.generic}</svg>`;
