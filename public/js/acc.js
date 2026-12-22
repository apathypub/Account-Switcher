'use strict';
/* Account Switcher — switch between Steam accounts saved on this PC. Desktop app only; no passwords. */
const ACC = (() => {
  const S = APP?.steam;
  if (!S || REMOTE) return { show() {} };
  let accounts = [], sel = null, busy = false, loaded = false, running = false, q = '';
  const MODES = [{ v: 'online', t: 'Online' }, { v: 'invisible', t: 'Invisible' }, { v: 'offline', t: 'Offline mode' }];
  const opt = (k, d) => store.get('acc.' + k, d);
  const setOpt = (k, v) => store.set('acc.' + k, v);

  const cMode = makeCombo($('cbAccMode'), MODES, (v) => cMode.set(v));
  const cDef = makeCombo($('cbAccDefMode'), MODES, (v) => { setOpt('mode', v); cDef.set(v); cMode.set(v); });
  cDef.set(opt('mode', 'online')); cMode.set(opt('mode', 'online'));
  $('accHide').checked = opt('hide', '0') === '1';
  $('accForce').checked = opt('force', '0') === '1';
  $('accConfirm').checked = opt('confirm', '1') === '1';
  $('accHide').onchange = (e) => setOpt('hide', e.target.checked ? '1' : '0');
  $('accForce').onchange = (e) => setOpt('force', e.target.checked ? '1' : '0');
  $('accConfirm').onchange = (e) => setOpt('confirm', e.target.checked ? '1' : '0');

  const AV0 = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#232323"/><circle cx="16" cy="12" r="6" fill="#4a4a4a"/><path d="M4 32c0-7 5-11 12-11s12 4 12 11z" fill="#4a4a4a"/></svg>');
  const cur = () => accounts.find((a) => a.steamid === sel);
  function ago(sec) {
    if (!sec) return 'never';
    const d = Date.now() / 1000 - sec;
    if (d < 3600) return Math.max(1, Math.round(d / 60)) + ' min ago';
    if (d < 86400) return Math.round(d / 3600) + ' h ago';
    if (d < 86400 * 30) return Math.round(d / 86400) + ' d ago';
    return fmtDate(sec).slice(0, 10);
  }

  // ---------- bans ----------
  function banInfo(b) {
    if (!b) return { text: 'not checked yet', cls: '', trade: '—', tcls: '' };
    const parts = [];
    if (b.vac) parts.push(`${b.vac}${b.vacMulti ? '+' : ''} VAC`);
    if (b.game) parts.push(`${b.game}${b.gameMulti ? '+' : ''} game`);
    if (b.community) parts.push('community');
    const days = parts.length && b.days != null ? ` (${b.days} d ago)` : '';
    const trade = b.trade === 'none' ? 'OK' : b.trade === 'probation' ? 'Probation' : 'Banned';
    return {
      text: parts.length ? parts.join(' · ') + days : 'Clean', cls: parts.length ? 'bad' : 'on',
      trade: trade + (b.limited ? ' · limited' : ''), tcls: b.trade === 'none' ? (b.limited ? 'warnc' : 'on') : b.trade === 'probation' ? 'warnc' : 'bad',
    };
  }
  async function load() {
    let r;
    try { r = await S.list(); } catch (e) { r = { ok: false, error: e.message, accounts: [] }; }
    $('accErr').hidden = r.ok; $('accErr').textContent = r.error || '';
    accounts = r.accounts || []; running = !!r.running; loaded = true;
    if (!accounts.some((a) => a.steamid === sel)) sel = (accounts.find((a) => a.current) || accounts[0])?.steamid || null;
    render();
  }
  function render() {
    const f = q.toLowerCase();
    const shown = accounts.filter((a) => !f || `${a.persona} ${a.login} ${a.tag} ${a.note}`.toLowerCase().includes(f));
    $('accTitle').textContent = `Accounts (${accounts.filter((a) => !a.pending).length})`;
    $('accList').innerHTML = shown.length ? shown.map((a) => `
      <li data-sid="${esc(a.steamid)}" class="${a.steamid === sel ? 'sel' : ''}${a.current ? ' on' : ''}${a.pending ? ' pending' : ''}">
        <img src="${esc(a.avatar || AV0)}" alt="">
        <div class="n"><b>${esc(a.persona)}</b><span>${a.pending ? 'not logged in yet' : esc(a.login)}${a.note ? ' · ' + esc(a.note) : ''}</span></div>
        ${a.bans?.vac ? '<i class="bn" title="VAC ban">VAC</i>' : ''}${a.bans?.game ? '<i class="bn" title="Game ban">BAN</i>' : ''}${a.bans && a.bans.trade !== 'none' ? '<i class="tb2" title="Trade ban / probation">TRADE</i>' : ''}
        ${a.ssfn ? '<i class="sf" title="SSFN stored — skips Steam Guard on this PC">SSFN</i>' : ''}
        ${a.hasGuard ? '<i class="g2" title="Steam Guard codes from maFile">2FA</i>' : ''}
        ${a.tag ? `<em class="tag">${esc(a.tag)}</em>` : ''}
        ${a.current ? '<i class="dot" title="Steam logs in to this account"></i>' : ''}
        ${a.remembered || a.pending ? '' : '<i class="lock" title="Needs password on next login">!</i>'}
      </li>`).join('') : `<li class="empty">${loaded ? (accounts.length ? 'No match.' : 'No saved accounts — use Add account.') : 'Loading…'}</li>`;
    $('accSteam').textContent = running ? 'Running' : 'Closed';
    $('accSteam').classList.toggle('on', running);
    const a = cur();
    $('gbAccSel').classList.toggle('off', !a);
    $('accAv').src = a?.avatar || AV0;
    $('accNick').textContent = a?.persona || '—';
    $('accLogin').textContent = a ? a.login : '';
    $('accSid').textContent = a?.steamid || '—';
    $('accLast').textContent = a ? (a.pending ? 'not in Steam yet' : ago(a.lastLogin)) : '—';
    $('accRem').textContent = a ? (a.remembered ? 'Yes' : a.pending ? 'After first login' : 'No — password needed') : '—';
    $('accRem').classList.toggle('on', !!a?.remembered);
    const bi = banInfo(a?.bans);
    $('accBans').textContent = a ? bi.text : '—'; $('accBans').className = a ? bi.cls : '';
    $('accTrade').textContent = a ? bi.trade : '—'; $('accTrade').className = a ? bi.tcls : '';
    $('accSwitch').textContent = a?.pending ? 'Log in with maFile' : a?.current && running ? 'Restart Steam on this account' : 'Switch to this account';
    $('guardOn').hidden = !a?.hasGuard; $('guardOff').hidden = !!a?.hasGuard;
    $('ssfnCount').textContent = a ? (a.ssfn ? `${a.ssfn} file${a.ssfn === 1 ? '' : 's'}` : 'none') : '—';
    $('ssfnCount').classList.toggle('on', !!a?.ssfn);
    $('ssfnDel').hidden = !a?.ssfn;
    if (a?.steamid !== guardSid) { guardSid = a?.steamid; $('guardCode').textContent = '-----'; $('guardLeft').textContent = ''; tickGuard(); }
    if (document.activeElement !== $('accTag')) $('accTag').value = a?.tag || '';
    if (document.activeElement !== $('accNote')) $('accNote').value = a?.note || '';
    for (const id of ['accSwitch', 'accProfile', 'accForget', 'accTag', 'accNote', 'guardAttach', 'guardCopy', 'guardDel', 'ssfnImport', 'ssfnGrab', 'ssfnDel']) $(id).disabled = !a || busy;
  }

  async function doSwitch(sid) {
    const a = accounts.find((x) => x.steamid === sid);
    if (!a || busy) return;
    if (a.pending) return loginWithMaFile(a);
    if (running && opt('confirm', '1') === '1' && !(await ask({ title: 'Switch account', text: `Steam is running. Close it and log in as ${a.persona}?`, ok: 'Switch' }))) return;
    busy = true; $('accSwitch').textContent = 'Switching…'; render();
    try {
      const r = await S.switchTo(sid, cMode.value || 'online', opt('force', '0') === '1');
      if (r.ok) toast('Switched', `Starting Steam as ${r.persona}${r.ssfn ? ' (SSFN)' : ''}`, 'account');
      else toast('Switch failed', r.error, 'error');
      if (r.ok && opt('hide', '0') === '1') APP.hide();
    } catch (e) { toast('Switch failed', e.message, 'error'); }
    busy = false;
    await load();
  }
  async function loginWithMaFile(a) {
    if (running && opt('confirm', '1') === '1' && !(await ask({ title: 'Log in', text: `Steam will close and open its login window for ${a.login || a.persona}.`, note: 'Enter the password there and check Remember me.', ok: 'Continue' }))) return;
    busy = true; render();
    try {
      const r = await S.add(opt('force', '0') === '1', a.steamid);
      if (!r.ok) toast('Login failed', r.error, 'error');
      else if (r.code) toast('Steam login', `Enter the password for ${a.login || a.persona}. Code copied:`, { type: 'guard', code: r.code, life: 15000 });
      else toast('Steam login', 'Log in in the Steam window.', 'steam');
    } catch (e) { toast('Login failed', e.message, 'error'); }
    busy = false; render();
  }
  async function importMaFile(forSid) {
    let r;
    try { r = await S.mafile(forSid || null); } catch (e) { r = { ok: false, error: e.message }; }
    if (r.canceled) return;
    if (!r.ok) { toast('maFile not added', r.error, 'error'); return; }
    sel = r.steamid;
    toast('maFile added', r.login || r.steamid, { type: 'guard', code: r.code });
    await load();
  }
  // live Steam Guard code for the selected account
  let guardSid = null, guardT = null;
  async function tickGuard() {
    clearTimeout(guardT);
    const a = cur();
    if (!a?.hasGuard || Nav.app !== 'acc') return;
    try {
      const r = await S.code(a.steamid, false);
      if (r?.ok && a.steamid === guardSid) {
        $('guardCode').textContent = r.code;
        $('guardLeft').textContent = r.left + ' s';
        $('guardFill').style.width = (r.left / 30 * 100) + '%';
        $('guardFill').parentElement.classList.toggle('low', r.left <= 5);
      }
    } catch {}
    guardT = setTimeout(tickGuard, 1000);
  }
  let metaT;
  function saveMeta() {
    const a = cur(); if (!a) return;
    a.tag = $('accTag').value.trim(); a.note = $('accNote').value.trim();
    clearTimeout(metaT);
    metaT = setTimeout(() => { S.meta(a.steamid, { tag: a.tag, note: a.note }); render(); }, 400);
  }

  $('accList').addEventListener('click', (e) => { const li = e.target.closest('li[data-sid]'); if (li) { sel = li.dataset.sid; render(); } });
  $('accList').addEventListener('dblclick', (e) => { const li = e.target.closest('li[data-sid]'); if (li) doSwitch(li.dataset.sid); });
  $('accSearch').oninput = (e) => { q = e.target.value.trim(); render(); };
  $('accSwitch').onclick = () => doSwitch(sel);
  // drag & drop reorder (pointer events, so it also works in the frameless window)
  let dnd = null;
  const list = $('accList');
  const clearMarks = () => { for (const li of list.querySelectorAll('li')) li.classList.remove('drop-before', 'drop-after', 'drag'); };
  list.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('li[data-sid]');
    if (!li || e.button !== 0 || q) return; // no reordering while the list is filtered
    dnd = { sid: li.dataset.sid, y: e.clientY, id: e.pointerId, on: false, target: null, after: false };
  });
  list.addEventListener('pointermove', (e) => {
    if (!dnd || e.pointerId !== dnd.id) return;
    if (!dnd.on) {
      if (Math.abs(e.clientY - dnd.y) < 5) return;
      dnd.on = true; list.setPointerCapture(dnd.id); list.classList.add('dragging');
    }
    clearMarks();
    list.querySelector(`li[data-sid="${dnd.sid}"]`)?.classList.add('drag');
    const items = [...list.querySelectorAll('li[data-sid]')];
    let over = items.find((li) => { const r = li.getBoundingClientRect(); return e.clientY < r.bottom; }) || items[items.length - 1];
    const r = over.getBoundingClientRect();
    dnd.target = over.dataset.sid; dnd.after = e.clientY > r.top + r.height / 2;
    over.classList.add(dnd.after ? 'drop-after' : 'drop-before');
    const lr = list.getBoundingClientRect(); // auto-scroll near the edges
    if (e.clientY < lr.top + 20) list.scrollTop -= 8; else if (e.clientY > lr.bottom - 20) list.scrollTop += 8;
  });
  const endDrag = async (e) => {
    if (!dnd || e.pointerId !== dnd.id) return;
    const d = dnd; dnd = null;
    list.classList.remove('dragging'); clearMarks();
    if (!d.on || !d.target || d.target === d.sid) return;
    const from = accounts.findIndex((a) => a.steamid === d.sid);
    const [moved] = accounts.splice(from, 1);
    let to = accounts.findIndex((a) => a.steamid === d.target);
    if (d.after) to++;
    accounts.splice(to, 0, moved);
    sel = moved.steamid;
    render();
    await S.order(accounts.map((a) => a.steamid));
  };
  list.addEventListener('pointerup', endDrag);
  list.addEventListener('pointercancel', endDrag);
  $('accProfile').onclick = () => sel && S.profile(sel);
  $('accTag').oninput = saveMeta;
  $('accNote').oninput = saveMeta;
  $('accRefresh').onclick = load;
  $('accMaFile').onclick = () => importMaFile(null);
  const ssfnResult = async (r) => {
    if (r?.canceled) return;
    if (r?.ok) toast('SSFN saved', r.added.join(', '), 'success');
    else toast('SSFN not saved', r?.error || 'Failed.', 'error');
    await load();
  };
  $('ssfnImport').onclick = async () => { if (sel) ssfnResult(await S.ssfnImport(sel)); };
  $('ssfnGrab').onclick = async () => {
    const a = cur(); if (!a) return;
    if (!(await ask({ title: 'Grab SSFN', text: `Copy the SSFN files from the Steam folder to ${a.persona}?`, note: 'Do this right after logging in on this account.', ok: 'Copy' }))) return;
    ssfnResult(await S.ssfnGrab(a.steamid));
  };
  $('ssfnDel').onclick = async () => {
    const a = cur(); if (!a) return;
    if (!(await ask({ title: 'Remove SSFN', text: `Remove the saved SSFN for ${a.persona}?`, note: 'Files already in the Steam folder stay there.', ok: 'Remove', danger: true }))) return;
    await S.ssfnRemove(a.steamid); await load();
  };
  $('guardAttach').onclick = () => sel && importMaFile(sel);
  const copyCode = async () => { if (!sel) return; const r = await S.code(sel, true); r.ok ? toast('Code copied', `Valid for ${r.left} s`, { type: 'guard', code: r.code, life: r.left * 1000 }) : toast('No code', r.error, 'error'); };
  $('guardCopy').onclick = copyCode;
  $('guardCode').onclick = copyCode;
  $('guardDel').onclick = async () => {
    const a = cur(); if (!a) return;
    if (!(await ask({ title: 'Remove maFile', text: `Remove the Steam Guard secret for ${a.persona}?`, note: 'Keep your own copy of the maFile. Without it you can lose access to the account.', ok: 'Remove', danger: true }))) return;
    await S.guardRemove(a.steamid);
    await load();
  };
  $('accForget').onclick = async () => {
    const a = cur(); if (!a) return;
    if (!(await ask({ title: 'Forget account', text: a.pending ? `Remove ${a.persona} and its maFile secret?` : `Remove ${a.persona} (${a.login}) from Steam's saved accounts${a.hasGuard ? ' and its maFile secret' : ''}?`, note: a.pending ? '' : 'You will need the password to add it again.', ok: 'Forget', danger: true }))) return;
    const r = await S.forget(a.steamid);
    if (!r.ok) toast('Could not remove', r.error, 'error');
    else toast('Removed', a.persona, 'warn');
    await load();
  };
  $('accAdd').onclick = async () => {
    if (busy) return;
    if (running && opt('confirm', '1') === '1' && !(await ask({ title: 'Add account', text: 'Steam will close and open its login window.', note: 'Check Remember me so you can switch to this account later.', ok: 'Continue' }))) return;
    busy = true; render();
    try {
      const r = await S.add(opt('force', '0') === '1');
      if (r.ok) toast('Add account', 'Log in in the Steam window with Remember me checked.', { type: 'steam', life: 9000 });
      else toast('Add account failed', r.error, 'error');
    } catch (e) { toast('Add account failed', e.message, 'error'); }
    busy = false; render();
  };

  // ---------- trade confirmations ----------
  const TR = { sid: store.get('acc.tradeSid', null), list: [], busy: false, info: null, timer: null };
  const cTrade = makeCombo($('cbTradeAcc'), [], (v) => { TR.sid = v; store.set('acc.tradeSid', v); cTrade.set(v); TR.list = []; trShow(); });
  const trAccounts = () => accounts.filter((a) => a.hasGuard);
  async function trShow() {
    const list = trAccounts();
    cTrade.setItems(list.map((a) => ({ v: a.steamid, t: `${a.persona}${a.login && a.login !== a.persona ? ' (' + a.login + ')' : ''}` })));
    if (!list.some((a) => a.steamid === TR.sid)) TR.sid = list[0]?.steamid || null;
    cTrade.set(TR.sid);
    $('cbTradeAcc').classList.toggle('off', !list.length);
    if (!TR.sid) { TR.info = null; trRender(list.length ? '' : 'Add a maFile to an account first (Accounts › Add with maFile).'); return; }
    try { TR.info = await S.tradeInfo(TR.sid); } catch { TR.info = null; }
    trRender();
    if (TR.info?.logged) trLoad();
  }
  function trRender(msg) {
    const i = TR.info, a = accounts.find((x) => x.steamid === TR.sid);
    $('trMa').textContent = !i ? '—' : !i.maFile ? 'none' : i.trades ? 'OK' : 'old import — no identity_secret';
    $('trMa').className = i?.trades ? 'on' : i?.maFile ? 'warnc' : '';
    $('trSess').textContent = !i ? '—' : i.logged ? `Logged in${i.until ? ' · until ' + fmtDate(i.until / 1000).slice(0, 10) : ''}` : 'Not logged in';
    $('trSess').className = i?.logged ? 'on' : '';
    $('trLoginBox').hidden = !(i?.trades && !i.logged);
    $('trReimport').hidden = !(i?.maFile && !i.trades);
    $('trLogout').hidden = !i?.logged;
    for (const id of ['trRefresh', 'trAcceptAll']) $(id).disabled = !i?.logged || TR.busy;
    $('trAcceptAll').disabled ||= !TR.list.length;
    $('trTitle').textContent = `Confirmations${a ? ' — ' + a.persona : ''}${TR.list.length ? ' (' + TR.list.length + ')' : ''}`;
    if (msg != null || !i?.logged) {
      $('trList').innerHTML = `<li class="empty">${esc(msg || (i?.trades ? 'Log in to see confirmations.' : i?.maFile ? 'Import the maFile again to enable confirmations.' : 'Pick an account with a maFile.'))}</li>`;
      return;
    }
    $('trList').innerHTML = TR.list.length ? TR.list.map((c) => `
      <li data-id="${esc(c.id)}">
        <div class="ch"><b>${esc(c.headline || c.typeName)}</b><span class="ct">${esc(c.typeName)} · ${esc(fmtDate(c.time).slice(5))}</span></div>
        ${c.summary.length ? `<div class="cs">${c.summary.map(esc).join('<br>')}</div>` : ''}
        ${c.warn ? `<div class="cw">${esc(c.warn)}</div>` : ''}
        <div class="cb2"><button class="ok" data-act="1"${TR.busy ? ' disabled' : ''}>Accept</button><button class="no" data-act="0"${TR.busy ? ' disabled' : ''}>Decline</button></div>
      </li>`).join('') : '<li class="empty">No confirmations waiting.</li>';
  }
  async function trLoad() {
    if (!TR.sid) return;
    const r = await S.confs(TR.sid).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) {
      if (r.needauth) { TR.info = await S.tradeInfo(TR.sid).catch(() => null); TR.list = []; trRender(r.error); return; }
      trRender(r.error); return;
    }
    TR.list = r.list; trRender();
  }
  async function trRespond(items, accept) {
    if (TR.busy || !items.length) return;
    TR.busy = true; trRender();
    const r = await S.respond(TR.sid, items.map((c) => ({ id: c.id, nonce: c.nonce })), accept).catch((e) => ({ ok: false, error: e.message, done: 0 }));
    TR.busy = false;
    if (r.ok) toast(accept ? (r.done === 1 ? 'Trade accepted' : `${r.done} confirmations accepted`) : (r.done === 1 ? 'Trade declined' : `${r.done} confirmations declined`), items.length === 1 ? (items[0].headline || items[0].typeName) : '', accept ? 'success' : 'warn');
    else toast('Confirmation failed', `${r.done || 0} done${r.failed ? ', ' + r.failed + ' failed' : ''}. ${r.error}`, 'error');
    await trLoad();
  }
  $('trList').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const c = TR.list.find((x) => x.id === b.closest('li').dataset.id); if (!c) return;
    const accept = b.dataset.act === '1';
    if (accept && !(await ask({ title: 'Accept confirmation', text: c.headline || c.typeName, list: c.summary, ok: 'Accept' }))) return;
    trRespond([c], accept);
  });
  $('trAcceptAll').onclick = async () => {
    if (!TR.list.length) return;
    if (!(await ask({ title: 'Accept all', text: `Accept all ${TR.list.length} confirmations?`, list: TR.list.map((c) => c.headline || c.typeName), ok: 'Accept all', danger: true }))) return;
    trRespond(TR.list.slice(), true);
  };
  $('trRefresh').onclick = trLoad;
  $('trLogin').onclick = async () => {
    const pwd = $('trPwd').value;
    if (!pwd || TR.busy) return;
    TR.busy = true; $('trLogin').textContent = 'Logging in…'; $('trLogin').disabled = true;
    const r = await S.tradeLogin(TR.sid, pwd).catch((e) => ({ ok: false, error: e.message }));
    $('trPwd').value = '';
    TR.busy = false; $('trLogin').textContent = 'Log in for confirmations'; $('trLogin').disabled = false;
    r.ok ? toast('Logged in', 'Confirmations enabled', 'trade') : toast('Login failed', r.error, 'error');
    trShow();
  };
  $('trPwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('trLogin').click(); });
  $('trLogout').onclick = async () => { if (!(await ask({ title: 'Log out', text: 'Forget the saved Steam login for confirmations?', ok: 'Log out' }))) return; await S.tradeLogout(TR.sid); TR.list = []; trShow(); };
  $('trReimport').onclick = async () => { const r = await S.mafile(TR.sid).catch((e) => ({ ok: false, error: e.message })); if (r.canceled) return; r.ok ? toast('maFile updated', r.trades ? 'Log in to use confirmations.' : 'No identity_secret / device_id in this file.', r.trades ? 'guard' : 'warn') : toast('maFile not added', r.error, 'error'); await load(); trShow(); };
  S.cfg().then((c) => { $('trNotify').checked = !!c?.notifyTrades; }).catch(() => {});
  $('trNotify').onchange = (e) => S.cfg({ notifyTrades: e.target.checked });

  // ---------- options: bans ----------
  $('banCheck').onclick = async () => {
    $('banCheck').disabled = true; $('banCheck').textContent = 'Checking…';
    const r = await S.bans(true).catch((e) => ({ ok: false, error: e.message }));
    $('banCheck').disabled = false; $('banCheck').textContent = 'Check all now';
    await load();
    const banned = accounts.filter((a) => a.bans && (a.bans.vac || a.bans.game || a.bans.trade !== 'none'));
    if (r.busy) toast('Bans', 'Already checking', 'info');
    else if (r.error && !r.checked) toast('Ban check failed', r.error, 'error');
    else toast('Bans checked', `${r.checked || 0} checked, ${banned.length ? banned.length + ' banned: ' + banned.map((a) => a.persona).join(', ') : 'all clean'}`, banned.length ? 'warn' : 'success');
  };

  let poll;
  return {
    show(sub) {
      load().then(() => {
        tickGuard();
        if (sub === 'trades') trShow();
        S.bans(false).then((r) => { if (r?.checked) load(); }).catch(() => {});
      });
      clearInterval(poll);
      poll = setInterval(() => {
        if (Nav.app !== 'acc' || busy) return;
        load();
        if (Nav.sub.acc === 'trades' && TR.info?.logged && !TR.busy) trLoad();
      }, 15000);
    },
  };
})();
