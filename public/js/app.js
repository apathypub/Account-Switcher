'use strict';
/* apathy switcher — navigation (apps on the left, category tabs on top) and settings. */
const Nav = { app: null, sub: {} };
const SUBS = {
  acc: [{ id: 'accounts', t: 'Accounts', icon: 'accounts' }, { id: 'trades', t: 'Trades', icon: 'trades' }, { id: 'options', t: 'Options', icon: 'config' }],
  set: [{ id: 'application', t: 'Application', icon: 'application' }],
};
function renderRow(app) {
  const page = $('app-' + app), cur = Nav.sub[app];
  page.querySelector('.cat .row').innerHTML = SUBS[app].map((s) => `<button class="sub${s.id === cur ? ' on' : ''}" data-sub="${esc(s.id)}" title="${esc(s.t)}" aria-label="${esc(s.t)}">${icon(s.icon)}</button>`).join('');
  page.querySelector('.cat .crumb').textContent = '› ' + (SUBS[app].find((s) => s.id === cur)?.t || '');
}
function go(app, sub) {
  Nav.app = app;
  if (sub && SUBS[app].some((s) => s.id === sub)) Nav.sub[app] = sub;
  for (const t of document.querySelectorAll('#apps .tab')) t.classList.toggle('on', t.dataset.app === app);
  for (const p of document.querySelectorAll('.app-page')) p.classList.toggle('on', p.id === 'app-' + app);
  for (const el of $('app-' + app).querySelectorAll('.subpage')) el.classList.toggle('on', el.dataset.sub === Nav.sub[app]);
  closeCombos();
  renderRow(app);
  if (app === 'acc') ACC.show(Nav.sub.acc);
  store.set('lastTab', JSON.stringify({ app, sub: Nav.sub[app] }));
}
document.querySelector('#apps').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) go(t.dataset.app); });
document.querySelector('.pages').addEventListener('click', (e) => { const b = e.target.closest('.cat .sub'); if (b) go(b.closest('.app-page').id.slice(4), b.dataset.sub); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCombos(); });

// settings
(() => {
  const DEF = '#9ac527';
  function accent(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) hex = DEF;
    const n = parseInt(hex.slice(1), 16), d = (x) => Math.round(x * 0.6).toString(16).padStart(2, '0');
    document.documentElement.style.setProperty('--ac', hex);
    document.documentElement.style.setProperty('--ac2', `#${d(n >> 16)}${d((n >> 8) & 255)}${d(n & 255)}`);
    $('accent').value = hex;
  }
  accent(store.get('accent', DEF));
  $('accent').oninput = (e) => { accent(e.target.value); store.set('accent', e.target.value); };
  $('accentReset').onclick = () => { accent(DEF); store.set('accent', DEF); };
  if (!APP) return;
  document.body.classList.add('app');
  $('appHide').onclick = () => APP.hide();
  $('appQuit').onclick = () => APP.quit();
  $('openData').onclick = () => APP.openPath('data');
  $('wipeData').onclick = async () => {
    if (!(await ask({ title: 'Delete all data', text: 'Delete all apathy switcher data on this PC?', list: ['notes, tags and order', 'maFile secrets and SSFN copies', 'trade logins and API key', 'settings'], note: 'Steam and your accounts in Steam are not touched. The app restarts empty.', ok: 'Delete', danger: true }))) return;
    APP.wipeData();
  };
  $('appShortcut').onclick = () => APP.createShortcut().then((r) => toast(r.ok ? 'Shortcut created' : 'Shortcut failed', r.ok ? 'Added to desktop' : r.error, r.ok ? 'success' : 'error'));
  const show = (s) => {
    $('setAutoStart').checked = s.autoStart;
    $('setStartHidden').checked = s.startHidden;
    $('setStartHidden').disabled = !s.autoStart;
    $('setCloseToTray').checked = s.closeToTray;
    $('aboutVer').textContent = s.version;
  };
  APP.getSettings().then(show);
  for (const [id, key] of [['setAutoStart', 'autoStart'], ['setStartHidden', 'startHidden'], ['setCloseToTray', 'closeToTray']]) {
    $(id).onchange = (e) => APP.setSettings({ [key]: e.target.checked }).then(show);
  }
})();

for (const app of Object.keys(SUBS)) Nav.sub[app] = SUBS[app][0].id;
const last = store.json('lastTab', null);
go(last && SUBS[last.app] ? last.app : 'acc', last?.sub);
APP?.onToast?.((d) => toast(d.title, d.msg, d.opts));
APP?.onNav?.((d) => go(d.app, d.sub));
TOAST_ACTIONS['open-trades'] = () => go('acc', 'trades');
