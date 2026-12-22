'use strict';
/* Notifications. Used in the main window and in the corner window (toast.html) shown while the app is in the tray. */
const TOAST_TYPES = {
  success: { color: 'var(--ac)', life: 4500 },
  info: { color: 'var(--ac)', life: 5000 },
  account: { color: 'var(--ac)', life: 5000 },
  steam: { color: 'var(--ac)', life: 7000 },
  guard: { color: 'var(--ac)', life: 8000 },
  trade: { color: 'var(--ac)', life: 12000 },
  warn: { color: '#e0b24a', life: 7000 },
  error: { color: 'var(--error)', life: 8000 },
};
const TOAST_MAX = 4;

// opts: type, code, actions [{ t, id }], life, onAction(id), onCopy(code), onOpen()
function renderToast(box, title, msg, opts = {}) {
  const o = typeof opts === 'string' ? { type: opts } : { ...opts };
  const k = TOAST_TYPES[o.type] || TOAST_TYPES.info;
  const life = Math.max(1500, Number(o.life) || k.life);
  const t = document.createElement('div');
  t.className = 'toast t-' + (TOAST_TYPES[o.type] ? o.type : 'info');
  t.style.setProperty('--tc', k.color);
  t.style.setProperty('--life', life + 'ms');
  t.innerHTML = `
    <div class="t-head"><b>${esc(title)}</b><button class="t-x" type="button" aria-label="Close" title="Close">\u00d7</button></div>
    ${msg ? `<p>${esc(msg)}</p>` : ''}
    ${o.code ? `<button class="t-code" type="button" title="Click to copy"><span>${esc(o.code)}</span><em>copy</em></button>` : ''}
    ${Array.isArray(o.actions) && o.actions.length ? `<div class="t-act">${o.actions.slice(0, 2).map((a, i) => `<button type="button" data-i="${i}">${esc(a.t)}</button>`).join('')}</div>` : ''}
    <div class="t-bar"><i></i></div>`;
  let gone = false;
  const close = () => {
    if (gone) return; gone = true;
    t.classList.add('out');
    setTimeout(() => t.remove(), 260);
  };
  t.querySelector('.t-bar i').addEventListener('animationend', close);
  t.querySelector('.t-x').onclick = (e) => { e.stopPropagation(); close(); };
  const code = t.querySelector('.t-code');
  if (code) code.onclick = (e) => {
    e.stopPropagation();
    o.onCopy?.(o.code);
    code.classList.add('done'); code.querySelector('em').textContent = 'copied';
  };
  for (const b of t.querySelectorAll('.t-act button')) b.onclick = (e) => { e.stopPropagation(); o.onAction?.(o.actions[b.dataset.i].id); close(); };
  if (o.onOpen) { t.classList.add('click'); t.onclick = () => { o.onOpen(); close(); }; }
  box.prepend(t);
  const live = [...box.children].filter((x) => !x.classList.contains('out'));
  for (const x of live.slice(TOAST_MAX)) x.remove();
  return t;
}
