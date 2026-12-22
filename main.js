'use strict';
// apathy switcher — standalone Steam account switcher (no passwords stored; maFile secrets encrypted with safeStorage)
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, dialog, shell, safeStorage, screen } = require('electron');
const path = require('path');
const fs = require('fs');

// ---------- privacy guard ----------
// The app may talk ONLY to Valve's Steam servers. Every other host is blocked here, in code anyone can read.
// There is no telemetry, no analytics, no update check and no server of the author.
const ALLOWED_HOSTS = ['steamcommunity.com', 'api.steampowered.com', 'login.steampowered.com'];
const hostAllowed = (h) => ALLOWED_HOSTS.includes(String(h || '').toLowerCase());
const blocked = (h) => new Error(`Blocked by privacy guard: ${h} is not a Steam server.`);
{
  const nodeFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const u = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    return hostAllowed(u.hostname) ? nodeFetch(input, init) : Promise.reject(blocked(u.hostname));
  };
  for (const mod of [require('https'), require('http')]) {
    for (const fn of ['request', 'get']) {
      const orig = mod[fn];
      mod[fn] = function (...args) {
        const a = args[0];
        const host = typeof a === 'string' || a instanceof URL ? new URL(String(a)).hostname : (a && (a.hostname || a.host || '')).split(':')[0];
        if (!hostAllowed(host)) throw blocked(host);
        return orig.apply(this, args);
      };
    }
  }
}

app.setName('apathy switcher');
app.setAppUserModelId('pl.apathy.switcher');
// no background Chromium traffic: no spellcheck dictionary downloads, no component updates, no pings
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('no-pings');
app.on('session-created', (s) => {
  try { s.setSpellCheckerEnabled(false); s.setSpellCheckerLanguages([]); s.setSpellCheckerDictionaryDownloadURL('https://127.0.0.1/'); } catch {}
});
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const DATA_DIR = path.join(app.getPath('userData'), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const SETTINGS_PATH = path.join(app.getPath('userData'), 'app-settings.json');
const DEFAULTS = { autoStart: false, startHidden: true, closeToTray: true, trayHintShown: false, bounds: null };
const MIN_W = 640, MIN_H = 480;
let settings = { ...DEFAULTS };
try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) }; } catch {}
const saveSettings = () => { try { fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2)); } catch {} };
const ICON = path.join(__dirname, 'build', 'icon.png');
const TRAY_ICON = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'tray.png');
let win = null, tray = null, quitting = false;

function savedBounds() {
  const b = settings.bounds;
  if (!b || !(b.width >= MIN_W && b.height >= MIN_H)) return {};
  const onScreen = screen.getAllDisplays().some((d) => { const a = d.workArea; return b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y >= a.y - 10 && b.y < a.y + a.height - 40; });
  return onScreen ? b : { width: b.width, height: b.height };
}
function createWindow(show) {
  win = new BrowserWindow({
    width: 880, height: 700, ...savedBounds(), minWidth: MIN_W, minHeight: MIN_H,
    frame: false, show: false, backgroundColor: '#000000', title: 'apathy switcher', icon: ICON,
    roundedCorners: false, hasShadow: false, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, 'public', 'index.html'));
  win.once('ready-to-show', () => { if (show) win.show(); });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => {
    if (quitting || !settings.closeToTray) return;
    e.preventDefault();
    win.hide();
    if (!settings.trayHintShown && tray) {
      notify('Running in tray', 'Right-click the tray icon to exit.', { type: 'info', life: 6000 });
      settings.trayHintShown = true; saveSettings();
    }
  });
  win.on('closed', () => { win = null; });
}
function showWindow() {
  if (!win) createWindow(true);
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
let op = null;
function onWinOp(kind, e, phase) {
  if (!win || e.sender !== win.webContents) return;
  if (phase === 'start') { op = { kind, m: screen.getCursorScreenPoint(), b: win.getBounds() }; return; }
  if (phase === 'end') { op = null; settings.bounds = win.getBounds(); saveSettings(); return; }
  if (!op || op.kind !== kind) return;
  const c = screen.getCursorScreenPoint(), dx = c.x - op.m.x, dy = c.y - op.m.y, b = op.b;
  if (kind === 'drag') win.setBounds({ x: b.x + dx, y: b.y + dy, width: b.width, height: b.height });
  else { const width = Math.max(MIN_W, b.width - dx), height = Math.max(MIN_H, b.height + dy); win.setBounds({ x: b.x + b.width - width, y: b.y, width, height }); }
}
ipcMain.on('win:drag', (e, phase) => onWinOp('drag', e, phase));
ipcMain.on('win:resize', (e, phase) => onWinOp('resize', e, phase));

// ---------- notifications ----------
// Every notification is shown in a small always-on-top window in the bottom-right corner of the screen
// (public/toast.html). It never takes focus, so it does not interrupt games.
const TOAST_W = 360;
let toastWin = null, toastReady = false;
const toastQueue = [];
function toastWindow() {
  if (toastWin && !toastWin.isDestroyed()) return toastWin;
  toastReady = false;
  toastWin = new BrowserWindow({
    width: TOAST_W, height: 10, show: false, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false,
    backgroundColor: '#00000000', roundedCorners: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  toastWin.setAlwaysOnTop(true, 'screen-saver');
  toastWin.loadFile(path.join(__dirname, 'public', 'toast.html'));
  toastWin.webContents.on('will-navigate', (e) => e.preventDefault());
  toastWin.on('closed', () => { toastWin = null; toastReady = false; });
  return toastWin;
}
function notify(title, msg, opts = {}) {
  const t = { title: String(title), msg: String(msg || ''), opts: opts && typeof opts === 'object' ? opts : { type: String(opts || 'info') } };
  const w = toastWindow();
  if (toastReady) w.webContents.send('toast', t); else toastQueue.push(t);
}
const fromToast = (e) => !!toastWin && e.sender === toastWin.webContents;
ipcMain.on('toast:ready', (e) => {
  if (!fromToast(e)) return;
  toastReady = true;
  for (const t of toastQueue.splice(0)) toastWin.webContents.send('toast', t);
});
ipcMain.on('toast:size', (e, h) => {
  if (!fromToast(e)) return;
  h = Math.max(0, Math.min(700, Math.ceil(Number(h) || 0)));
  if (!h) { toastWin.hide(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  toastWin.setBounds({ x: wa.x + wa.width - TOAST_W - 6, y: wa.y + wa.height - h - 6, width: TOAST_W, height: h });
  if (!toastWin.isVisible()) toastWin.showInactive();
});
ipcMain.on('app:notify', (e, title, msg, opts) => {
  if (!win || e.sender !== win.webContents) return;
  const o = opts && typeof opts === 'object' ? opts : {};
  notify(String(title || '').slice(0, 80), String(msg || '').slice(0, 300), {
    type: String(o.type || 'info').slice(0, 12),
    code: o.code ? String(o.code).slice(0, 16) : undefined,
    life: Number(o.life) || undefined,
    actions: Array.isArray(o.actions) ? o.actions.slice(0, 2).map((a) => ({ t: String(a.t).slice(0, 20), id: String(a.id).slice(0, 20) })) : undefined,
  });
});
ipcMain.on('toast:action', (e, id) => {
  if (!fromToast(e)) return;
  if (id === 'open' || id === 'open-trades') {
    showWindow();
    if (id === 'open-trades') win?.webContents.send('nav', { app: 'acc', sub: 'trades' });
  }
});
ipcMain.handle('app:copy', (e, text) => {
  if (!((win && e.sender === win.webContents) || fromToast(e))) return;
  require('electron').clipboard.writeText(String(text || '').slice(0, 64));
});
function buildTray() {
  const img = nativeImage.createFromPath(TRAY_ICON);
  tray = new Tray(process.platform === 'win32' ? img : img.resize({ width: 16, height: 16 }));
  tray.setToolTip('apathy switcher');
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
  refreshTray();
}
function refreshTray() {
  if (!tray) return;
  const list = STEAM.tray();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'apathy switcher', enabled: false },
    { type: 'separator' },
    ...(list.length ? list.map((a) => ({ label: a.persona + (a.login && a.login !== a.persona ? ` (${a.login})` : ''), type: 'radio', checked: a.current, click: () => STEAM.switchTo(a.steamid, 'online', false).then((r) => {
      notify(r.ok ? 'Switched' : 'Switch failed', r.ok ? `Starting Steam as ${r.persona}` : r.error, r.ok ? 'account' : 'error');
      STEAM.list().then(refreshTray).catch(() => {});
    }) })) : [{ label: 'No accounts', enabled: false }]),
    { type: 'separator' },
    { label: 'Open', click: showWindow },
    { label: 'Exit', click: () => { quitting = true; app.quit(); } },
  ]));
}
function applyAutoStart() {
  if (process.platform !== 'win32') return;
  app.setLoginItemSettings({ openAtLogin: settings.autoStart, args: ['--autostart'] });
}
const appInfo = () => ({ ...settings, version: app.getVersion(), platform: process.platform });
ipcMain.handle('win:hide', () => win?.hide());
ipcMain.handle('app:quit', () => { quitting = true; app.quit(); });
ipcMain.handle('app:get-settings', () => appInfo());
ipcMain.handle('app:set-settings', (_e, patch) => {
  for (const k of ['autoStart', 'startHidden', 'closeToTray']) if (typeof patch?.[k] === 'boolean') settings[k] = patch[k];
  saveSettings(); applyAutoStart();
  return appInfo();
});
// "Delete all data": removes everything this app stored on the PC, then restarts it empty
ipcMain.handle('app:wipe', async (e) => {
  if (!win || e.sender !== win.webContents) return;
  try { await win.webContents.session.clearStorageData(); } catch {}
  for (const p of [DATA_DIR, SETTINGS_PATH]) { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} }
  try { app.setLoginItemSettings({ openAtLogin: false }); } catch {}
  quitting = true;
  app.relaunch();
  app.exit(0);
});
ipcMain.handle('app:open-path', async (_e, which) => { if (which === 'data') await shell.openPath(DATA_DIR); return null; });
ipcMain.handle('app:shortcut', () => {
  if (process.platform !== 'win32') return { ok: false, error: 'Only on Windows.' };
  const ok = shell.writeShortcutLink(path.join(app.getPath('desktop'), 'apathy switcher.lnk'), 'create', { target: process.execPath, icon: process.execPath, iconIndex: 0, description: 'apathy switcher', appUserModelId: 'pl.apathy.switcher' });
  return ok ? { ok: true } : { ok: false, error: 'Could not create the shortcut.' };
});

// ---------- Account Switcher: Steam accounts remembered on this PC (no passwords stored) ----------
const cp = require("child_process");
const STEAM = (() => {
  const KEY = "HKCU\\Software\\Valve\\Steam";
  const META_PATH = path.join(DATA_DIR, "accounts.json");
  let cache = [];
  const run = (file, args) => new Promise((res) => cp.execFile(file, args, { windowsHide: true }, (err, out) => res({ err, out: String(out || "") })));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function regGet(name) {
    const r = await run("reg", ["query", KEY, "/v", name]);
    const m = r.out.match(new RegExp(name + "\\s+REG_\\w+\\s*(.*)", "i"));
    return m ? m[1].trim() : null;
  }
  const regSet = (name, type, val) => run("reg", ["add", KEY, "/v", name, "/t", type, "/d", String(val), "/f"]);
  async function steamDir() {
    const p = await regGet("SteamPath");
    return p ? path.normalize(p) : "C:\\Program Files (x86)\\Steam";
  }
  const vdfFile = (dir) => path.join(dir, "config", "loginusers.vdf");
  function parseVdf(txt) {
    const re = /"((?:\\.|[^"\\])*)"|([{}])/g;
    const stack = [{}];
    let key = null, m;
    while (m = re.exec(txt)) {
      if (m[2] === "{") { const o = {}; stack[stack.length - 1][key] = o; stack.push(o); key = null; }
      else if (m[2] === "}") { if (stack.length > 1) stack.pop(); key = null; }
      else { const s = m[1].replace(/\\(.)/g, "$1"); if (key === null) key = s; else { stack[stack.length - 1][key] = s; key = null; } }
    }
    return stack[0];
  }
  function writeVdf(obj, ind = "") {
    const q = (x) => '"' + String(x).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
    let s = "";
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === "object") s += `${ind}${q(k)}\n${ind}{\n${writeVdf(v, ind + "\t")}${ind}}\n`;
      else s += `${ind}${q(k)}\t\t${q(v)}\n`;
    }
    return s;
  }
  function readUsers(dir) {
    try { const root = parseVdf(fs.readFileSync(vdfFile(dir), "utf8")); return { root, users: root.users || {} }; } catch { return { root: { users: {} }, users: {} }; }
  }
  function saveUsers(dir, root) {
    const f = vdfFile(dir), bak = f + ".apathy.bak";
    if (!fs.existsSync(bak) && fs.existsSync(f)) fs.copyFileSync(f, bak); // one-time backup of Steam's original file
    fs.writeFileSync(f, writeVdf(root));
  }
  const readMeta = () => { try { return JSON.parse(fs.readFileSync(META_PATH, "utf8")); } catch { return {}; } };
  const saveMeta = (m) => { try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(META_PATH, JSON.stringify(m, null, 2)); } catch {} };
  // Steam Guard (maFile shared_secret) — kept encrypted with the Windows account via safeStorage
  const GUARD_ABC = "23456789BCDFGHJKMNPQRTVWXY";
  function guardCode(secretB64, t = Date.now() / 1e3) {
    const ct = Math.floor(t / 30), buf = Buffer.alloc(8);
    buf.writeUInt32BE(Math.floor(ct / 4294967296), 0);
    buf.writeUInt32BE(ct >>> 0, 4);
    const h = require("crypto").createHmac("sha1", Buffer.from(secretB64, "base64")).update(buf).digest();
    let c = h.readUInt32BE(h[19] & 15) & 2147483647, out = "";
    for (let i = 0; i < 5; i++) { out += GUARD_ABC[c % 26]; c = Math.floor(c / 26); }
    return out;
  }
  function getSecret(sid) {
    const m = readMeta()[sid];
    if (!m?.guard) return null;
    try { return safeStorage.decryptString(Buffer.from(m.guard, "base64")); } catch { return null; }
  }
  async function importMaFile(forSid) {
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: "Windows encryption is not available, the secret can't be stored safely." };
    const r = await dialog.showOpenDialog(win, { title: "Pick a maFile", properties: ["openFile"], filters: [{ name: "Steam Desktop Authenticator", extensions: ["maFile", "json"] }, { name: "All files", extensions: ["*"] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    let j;
    try { j = JSON.parse(fs.readFileSync(r.filePaths[0], "utf8").replace(/^\uFEFF/, "")); } catch { return { ok: false, error: "This maFile is encrypted or not valid JSON. Turn off encryption in SDA (Manage encryption) and export again." }; }
    const secret = String(j.shared_secret || "");
    const login = String(j.account_name || "");
    const sid = String(j.Session?.SteamID || j.steamid || j.steam_id || "");
    if (!/^[A-Za-z0-9+/]{20,}={0,2}$/.test(secret) || Buffer.from(secret, "base64").length < 10) return { ok: false, error: "No valid shared_secret in this file." };
    if (!/^\d{17}$/.test(sid)) return { ok: false, error: "The maFile has no SteamID64 (Session.SteamID)." };
    if (forSid && forSid !== sid) return { ok: false, error: `This maFile belongs to ${login || sid}, not to the selected account.` };
    const meta = readMeta(), m = meta[sid] || {};
    m.guard = safeStorage.encryptString(secret).toString("base64");
    m.guardLogin = login;
    const idSecret = String(j.identity_secret || ""), deviceId = String(j.device_id || "");
    if (/^[A-Za-z0-9+/]{20,}={0,2}$/.test(idSecret) && deviceId) { m.identity = safeStorage.encryptString(idSecret).toString("base64"); m.deviceId = deviceId.slice(0, 64); }
    meta[sid] = m; saveMeta(meta);
    return { ok: true, steamid: sid, login, code: guardCode(secret), trades: !!m.identity };
  }
  function codeFor(sid, copy) {
    const s = getSecret(sid);
    if (!s) return { ok: false, error: "No maFile for this account." };
    const code = guardCode(s), left = 30 - Math.floor(Date.now() / 1e3) % 30;
    if (copy) require("electron").clipboard.writeText(code);
    return { ok: true, code, left };
  }
  function removeGuard(sid) {
    const meta = readMeta(), m = meta[sid];
    if (m) { delete m.guard; delete m.guardLogin; delete m.identity; delete m.deviceId; delete m.refresh; delete access[sid]; saveMeta(meta); }
    return { ok: true };
  }
  // SSFN — Steam machine-auth files (ssfn<digits> in the Steam folder). With the right one in place
  // this PC counts as already authorized, so the account skips the Steam Guard prompt.
  // Copies are kept encrypted with the Windows account (safeStorage), like maFile secrets.
  const SSFN_DIR = path.join(DATA_DIR, "ssfn");
  const isSsfnName = (n) => /^ssfn\d+$/i.test(n);
  const ssfnInSteam = (dir) => { try { return fs.readdirSync(dir).filter(isSsfnName); } catch { return []; } };
  function storedSsfn(sid) {
    try { return fs.readdirSync(path.join(SSFN_DIR, sid)).filter((f) => f.endsWith(".enc")).map((f) => f.slice(0, -4)); } catch { return []; }
  }
  function storeSsfn(sid, name, buf) {
    const d = path.join(SSFN_DIR, sid);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, name + ".enc"), safeStorage.encryptString(buf.toString("base64")));
  }
  function readStored(sid, name) {
    return Buffer.from(safeStorage.decryptString(fs.readFileSync(path.join(SSFN_DIR, sid, name + ".enc"))), "base64");
  }
  async function importSsfn(sid) {
    if (!/^\d{17}$/.test(String(sid))) return { ok: false, error: "Pick an account first." };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: "Windows encryption is not available, SSFN can't be stored safely." };
    const r = await dialog.showOpenDialog(win, { title: "Pick ssfn file(s)", properties: ["openFile", "multiSelections"], filters: [{ name: "All files", extensions: ["*"] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const added = [];
    for (const f of r.filePaths) {
      const name = path.basename(f);
      if (!isSsfnName(name)) return { ok: false, error: `"${name}" is not an SSFN file. Its name must look like ssfn1234567890 (keep the original name).` };
      const buf = fs.readFileSync(f);
      if (!buf.length) return { ok: false, error: `"${name}" is empty.` };
      storeSsfn(sid, name, buf); added.push(name);
    }
    return { ok: true, added };
  }
  async function grabSsfn(sid) {
    if (!/^\d{17}$/.test(String(sid))) return { ok: false, error: "Pick an account first." };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: "Windows encryption is not available, SSFN can't be stored safely." };
    const dir = await steamDir();
    const names = ssfnInSteam(dir);
    if (!names.length) return { ok: false, error: "No SSFN files in the Steam folder. Log in on this account once (with Steam Guard) and try again." };
    for (const n of names) storeSsfn(sid, n, fs.readFileSync(path.join(dir, n)));
    return { ok: true, added: names };
  }
  function removeSsfn(sid) {
    try { fs.rmSync(path.join(SSFN_DIR, String(sid)), { recursive: true, force: true }); } catch {}
    return { ok: true };
  }
  // put this account's stored SSFN back into the Steam folder before Steam starts
  function placeSsfn(dir, sid) {
    let n = 0;
    for (const name of storedSsfn(sid)) {
      try { fs.writeFileSync(path.join(dir, name), readStored(sid, name)); n++; } catch {}
    }
    return n;
  }
  // ---------- trade confirmations (needs maFile identity_secret + device_id and a Steam login token) ----------
  let X = null;
  const extra = () => X || (X = require(path.join(__dirname, "steam-extra.js")));
  const enc = (v) => safeStorage.encryptString(v).toString("base64");
  const dec = (b) => safeStorage.decryptString(Buffer.from(b, "base64"));
  const access = {}; // steamid -> { token, exp } (memory only)
  const CFG_PATH = path.join(DATA_DIR, "switcher.json");
  const readCfg = () => { try { return { notifyTrades: true, ...JSON.parse(fs.readFileSync(CFG_PATH, "utf8")) }; } catch { return { notifyTrades: true }; } };
  const saveCfg = (c) => { try { fs.writeFileSync(CFG_PATH, JSON.stringify(c, null, 2)); } catch {} };
  let notifier = () => {};
  async function tradeLogin(sid, password) {
    const meta = readMeta(), m = meta[sid];
    if (!m?.guard || !m.identity || !m.deviceId) return { ok: false, error: "This account needs a maFile with identity_secret and device_id — import it again." };
    if (!password) return { ok: false, error: "Type the Steam password." };
    let accountName = m.guardLogin;
    if (!accountName) { const { users } = readUsers(await steamDir()); accountName = users[sid]?.AccountName; }
    if (!accountName) return { ok: false, error: "Unknown login name for this account." };
    try {
      const r = await extra().login({ accountName, password: String(password), sharedSecret: dec(m.guard) });
      if (r.steamid !== sid) return { ok: false, error: "That login belongs to a different account than the maFile." };
      m.refresh = enc(r.refreshToken); meta[sid] = m; saveMeta(meta);
      access[sid] = { token: r.accessToken, exp: extra().jwtExp(r.accessToken) };
      return { ok: true, until: extra().jwtExp(r.refreshToken) };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  function tradeLogout(sid) {
    const meta = readMeta(); if (meta[sid]) { delete meta[sid].refresh; saveMeta(meta); }
    delete access[sid];
    return { ok: true };
  }
  async function tradeCtx(sid) {
    const m = readMeta()[sid];
    if (!m?.refresh || !m.identity || !m.deviceId) throw Object.assign(new Error("Not logged in for confirmations."), { needauth: true });
    let a = access[sid];
    if (!a || a.exp - Date.now() < 120e3) { const t = await extra().refresh(dec(m.refresh)); a = access[sid] = { token: t, exp: extra().jwtExp(t) }; }
    return { steamid: sid, access: a.token, identitySecret: dec(m.identity), deviceId: m.deviceId };
  }
  function tradeInfo(sid) {
    const m = readMeta()[sid];
    let until = 0;
    try { if (m?.refresh) until = extra().jwtExp(dec(m.refresh)); } catch {}
    return { ok: true, maFile: !!m?.guard, trades: !!(m?.identity && m?.deviceId), logged: !!m?.refresh, until };
  }
  async function confirmations(sid) {
    try { return { ok: true, list: await extra().getConfirmations(await tradeCtx(sid)) }; }
    catch (e) { if (e.needauth) delete access[sid]; return { ok: false, needauth: !!e.needauth, error: e.message }; }
  }
  async function respond(sid, items, accept) {
    if (!Array.isArray(items) || !items.length) return { ok: false, error: "Nothing selected." };
    let done = 0, failed = 0, lastErr = "";
    try {
      const ctx = await tradeCtx(sid);
      for (const it of items.slice(0, 100)) {
        try { await extra().respond(ctx, String(it.id), String(it.nonce), !!accept); done++; }
        catch (e) { failed++; lastErr = e.message; if (e.needauth) throw e; }
      }
    } catch (e) { if (e.needauth) delete access[sid]; return { ok: false, needauth: !!e.needauth, error: e.message, done }; }
    return { ok: failed === 0, done, failed, error: lastErr };
  }
  // background check for new confirmations on every logged-in account
  const seen = {};
  async function pollTrades() {
    if (!readCfg().notifyTrades || !safeStorage.isEncryptionAvailable()) return;
    for (const [sid, m] of Object.entries(readMeta())) {
      if (!m.refresh || !m.identity) continue;
      const r = await confirmations(sid);
      if (!r.ok) continue;
      const ids = new Set(r.list.map((c) => c.id));
      const fresh = r.list.filter((c) => seen[sid] && !seen[sid].has(c.id));
      if (fresh.length) notifier(fresh.length === 1 ? "Trade confirmation" : `${fresh.length} confirmations`, `${m.guardLogin || sid}: ${fresh[0].headline || fresh[0].typeName}`, { type: "trade", actions: [{ t: "Open", id: "open-trades" }] });
      seen[sid] = ids;
    }
  }
  setTimeout(() => { pollTrades().catch(() => {}); setInterval(() => pollTrades().catch(() => {}), 60e3); }, 20e3);

  // ---------- VAC / game / trade bans ----------
  function getCfg() { const c = readCfg(); return { ok: true, notifyTrades: c.notifyTrades !== false }; }
  function setCfg(patch) { const c = readCfg(); if (typeof patch?.notifyTrades === "boolean") c.notifyTrades = patch.notifyTrades; saveCfg(c); return getCfg(); }
  let bansBusy = false;
  async function checkBans(force) {
    if (bansBusy) return { ok: true, busy: true };
    bansBusy = true;
    try {
      const meta = readMeta(), { users } = readUsers(await steamDir());
      const ids = [...new Set([...Object.keys(users), ...Object.keys(meta).filter((k) => /^\d{17}$/.test(k) && meta[k].guard)])];
      const stale = ids.filter((id) => force || !meta[id]?.bans || Date.now() - meta[id].bans.at > 6 * 3600e3);
      if (!stale.length) return { ok: true, checked: 0 };
      const c = readCfg();
      if (c.apiKey) { delete c.apiKey; saveCfg(c); } // keys from older versions are no longer used
      const res = {};
      let error = "";
      for (const id of stale) {
        try { res[id] = await extra().bansProfile(id); }
        catch (e) { error = error || e.message; if (e.rate) break; }
        await new Promise((r) => setTimeout(r, 700));
      }
      const m2 = readMeta();
      for (const [id, b] of Object.entries(res)) m2[id] = { ...m2[id] || {}, bans: b };
      saveMeta(m2);
      return { ok: true, checked: Object.keys(res).length, error };
    } finally { bansBusy = false; }
  }
  async function isRunning() {
    const r = await run("tasklist", ["/FI", "IMAGENAME eq steam.exe", "/NH"]);
    return /steam\.exe/i.test(r.out);
  }
  async function stopSteam(dir, force) {
    if (!await isRunning()) return;
    if (!force) {
      cp.spawn(path.join(dir, "steam.exe"), ["-shutdown"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
      for (let i = 0; i < 24; i++) { await sleep(500); if (!await isRunning()) return; }
    }
    await run("taskkill", ["/F", "/IM", "steam.exe"]);
    await run("taskkill", ["/F", "/IM", "steamwebhelper.exe"]);
    for (let i = 0; i < 10 && await isRunning(); i++) await sleep(300);
  }
  function startSteam(dir, args = []) {
    cp.spawn(path.join(dir, "steam.exe"), args, { detached: true, stdio: "ignore" }).unref();
  }
  async function list() {
    if (process.platform !== "win32") return { ok: false, error: "Account Switcher works only on Windows.", accounts: [] };
    const dir = await steamDir();
    const { users } = readUsers(dir);
    const meta = readMeta();
    const cur = (await regGet("AutoLoginUser") || "").toLowerCase();
    const running = await isRunning();
    const accounts = Object.entries(users).map(([sid, u]) => {
      let avatar = null;
      try { avatar = "data:image/png;base64," + fs.readFileSync(path.join(dir, "config", "avatarcache", sid + ".png")).toString("base64"); } catch {}
      const m = meta[sid] || {};
      return {
        steamid: sid, login: u.AccountName || "", persona: u.PersonaName || u.AccountName || sid,
        remembered: u.RememberPassword === "1" || u.AllowAutoLogin === "1",
        lastLogin: Number(u.Timestamp) || 0, offline: u.WantsOfflineMode === "1", avatar,
        note: m.note || "", tag: m.tag || "", order: typeof m.order === "number" ? m.order : 1e3,
        current: !!cur && cur === String(u.AccountName || "").toLowerCase(), hasGuard: !!m.guard, ssfn: storedSsfn(sid).length,
        trades: !!(m.identity && m.deviceId), tradeLogged: !!m.refresh, bans: m.bans || null
      };
    });
    for (const [sid, m] of Object.entries(meta)) {
      if (!m.guard || users[sid]) continue;
      accounts.push({ steamid: sid, login: m.guardLogin || "", persona: m.guardLogin || sid, remembered: false, lastLogin: 0, offline: false, avatar: null, note: m.note || "", tag: m.tag || "", order: typeof m.order === "number" ? m.order : 2e3, current: false, hasGuard: true, pending: true, ssfn: storedSsfn(sid).length, trades: !!(m.identity && m.deviceId), tradeLogged: !!m.refresh, bans: m.bans || null });
    }
    accounts.sort((a, b) => a.order - b.order || b.lastLogin - a.lastLogin);
    cache = accounts.filter((a) => !a.pending).map((a) => ({ steamid: a.steamid, persona: a.persona, login: a.login, current: a.current, avatar: a.avatar }));
    return { ok: true, steamDir: dir, running, accounts };
  }
  // After a switch or "Add account": wait until Steam really logs in, then say which account it is
  let watchTimer = null;
  async function activeUser() {
    const r = await run("reg", ["query", KEY + "\\ActiveProcess", "/v", "ActiveUser"]);
    const m = r.out.match(/ActiveUser\s+REG_DWORD\s+0x([0-9a-f]+)/i);
    return m ? parseInt(m[1], 16) : 0;
  }
  async function watchLogin(expected) {
    clearInterval(watchTimer);
    const known = new Set(Object.keys(readUsers(await steamDir()).users));
    const first = await activeUser();
    const started = Date.now();
    let busyTick = false;
    watchTimer = setInterval(async () => {
      if (busyTick) return; busyTick = true;
      try {
        if (Date.now() - started > 180e3) { clearInterval(watchTimer); return; }
        const id = await activeUser();
        if (!id || (id === first && Date.now() - started < 20e3)) return;
        clearInterval(watchTimer);
        const sid = (76561197960265728n + BigInt(id)).toString();
        const u = readUsers(await steamDir()).users[sid];
        const name = u?.PersonaName || u?.AccountName || sid;
        const label = name + (u?.AccountName && u.AccountName !== name ? ` (${u.AccountName})` : "");
        if (!known.has(sid)) notifier("Account added", label, { type: "account" });
        else if (expected && sid !== expected) notifier("Logged in", `${label}, not the selected account`, { type: "warn" });
        else notifier("Logged in", label, { type: "account" });
        list().then(() => { try { refreshTray(); } catch {} }).catch(() => {});
      } finally { busyTick = false; }
    }, 2000);
  }
  async function switchTo(steamid, mode, force) {
    if (process.platform !== "win32") return { ok: false, error: "Only on Windows." };
    const dir = await steamDir();
    const { root, users } = readUsers(dir);
    const u = users[steamid];
    if (!u) return { ok: false, error: "This account is no longer in Steam's list." };
    await stopSteam(dir, force);
    for (const [sid, x] of Object.entries(users)) x.MostRecent = sid === steamid ? "1" : "0";
    u.RememberPassword = "1";
    u.AllowAutoLogin = "1";
    u.WantsOfflineMode = mode === "offline" ? "1" : "0";
    if (mode === "offline") u.SkipOfflineModeWarning = "1";
    u.Timestamp = String(Math.floor(Date.now() / 1e3));
    try { saveUsers(dir, root); } catch (e) { return { ok: false, error: "Could not write loginusers.vdf: " + e.message }; }
    await regSet("AutoLoginUser", "REG_SZ", u.AccountName);
    await regSet("RememberPassword", "REG_DWORD", 1);
    const ssfn = placeSsfn(dir, steamid);
    startSteam(dir);
    watchLogin(steamid).catch(() => {});
    if (mode === "invisible") setTimeout(() => startSteam(dir, ["steam://friends/status/invisible"]), 15e3);
    return { ok: true, persona: u.PersonaName || u.AccountName, ssfn };
  }
  async function addNew(force, sid) {
    if (process.platform !== "win32") return { ok: false, error: "Only on Windows." };
    const dir = await steamDir();
    const m = sid ? readMeta()[sid] : null;
    await stopSteam(dir, force);
    await regSet("AutoLoginUser", "REG_SZ", "");
    if (sid) placeSsfn(dir, sid);
    startSteam(dir, m?.guardLogin ? ["-login", m.guardLogin] : []);
    watchLogin(sid || null).catch(() => {});
    if (sid) {
      const c = codeFor(sid, true);
      return { ok: true, code: c.code || null };
    }
    return { ok: true };
  }
  async function forget(steamid) {
    const dir = await steamDir();
    const { root, users } = readUsers(dir);
    if (!users[steamid]) { const mm = readMeta(); delete mm[steamid]; saveMeta(mm); return { ok: true }; }
    if (await isRunning()) return { ok: false, error: "Close Steam first, otherwise it puts the account back." };
    delete users[steamid];
    try { saveUsers(dir, root); } catch (e) { return { ok: false, error: e.message }; }
    const meta = readMeta(); delete meta[steamid]; saveMeta(meta);
    removeSsfn(steamid);
    return { ok: true };
  }
  function setMeta(steamid, patch) {
    if (!/^\d{17}$/.test(String(steamid))) return { ok: false };
    const meta = readMeta(), m = meta[steamid] || {};
    if (typeof patch?.note === "string") m.note = patch.note.slice(0, 200);
    if (typeof patch?.tag === "string") m.tag = patch.tag.slice(0, 24);
    meta[steamid] = m; saveMeta(meta);
    return { ok: true };
  }
  function setOrder(ids) {
    if (!Array.isArray(ids)) return { ok: false };
    const meta = readMeta();
    ids.forEach((sid, i) => { if (/^\d{17}$/.test(String(sid))) meta[sid] = { ...meta[sid] || {}, order: i }; });
    saveMeta(meta);
    return { ok: true };
  }
  return { list, switchTo, addNew, forget, setMeta, setOrder, importMaFile, codeFor, removeGuard, importSsfn, grabSsfn, removeSsfn,
    tradeLogin, tradeLogout, tradeInfo, confirmations, respond, checkBans, getCfg, setCfg,
    setNotifier: (fn) => { notifier = fn; }, tray: () => cache };
})();
const fromWin = (e) => !!win && e.sender === win.webContents;
ipcMain.handle("steam:list", (e) => fromWin(e) ? STEAM.list() : null);
ipcMain.handle("steam:switch", async (e, sid, mode, force) => {
  if (!fromWin(e)) return null;
  const r = await STEAM.switchTo(String(sid), String(mode || "online"), !!force);
  refreshTray();
  return r;
});
ipcMain.handle("steam:add", (e, force, sid) => fromWin(e) ? STEAM.addNew(!!force, /^\d{17}$/.test(String(sid)) ? String(sid) : null) : null);
ipcMain.handle("steam:mafile", (e, sid) => fromWin(e) ? STEAM.importMaFile(/^\d{17}$/.test(String(sid)) ? String(sid) : null) : null);
ipcMain.handle("steam:code", (e, sid, copy) => fromWin(e) ? STEAM.codeFor(String(sid), !!copy) : null);
ipcMain.handle("steam:guard-remove", (e, sid) => fromWin(e) ? STEAM.removeGuard(String(sid)) : null);
ipcMain.handle("steam:ssfn-import", (e, sid) => fromWin(e) ? STEAM.importSsfn(String(sid)) : null);
ipcMain.handle("steam:ssfn-grab", (e, sid) => fromWin(e) ? STEAM.grabSsfn(String(sid)) : null);
ipcMain.handle("steam:ssfn-remove", (e, sid) => fromWin(e) ? STEAM.removeSsfn(String(sid)) : null);
const okSid = (sid) => /^\d{17}$/.test(String(sid));
ipcMain.handle("steam:trade-login", (e, sid, pwd) => fromWin(e) && okSid(sid) ? STEAM.tradeLogin(String(sid), String(pwd || "")) : null);
ipcMain.handle("steam:trade-logout", (e, sid) => fromWin(e) && okSid(sid) ? STEAM.tradeLogout(String(sid)) : null);
ipcMain.handle("steam:trade-info", (e, sid) => fromWin(e) && okSid(sid) ? STEAM.tradeInfo(String(sid)) : null);
ipcMain.handle("steam:confs", (e, sid) => fromWin(e) && okSid(sid) ? STEAM.confirmations(String(sid)) : null);
ipcMain.handle("steam:respond", (e, sid, items, accept) => fromWin(e) && okSid(sid) ? STEAM.respond(String(sid), items, !!accept) : null);
ipcMain.handle("steam:bans", (e, force) => fromWin(e) ? STEAM.checkBans(!!force) : null);
ipcMain.handle("steam:cfg", (e, patch) => fromWin(e) ? (patch ? STEAM.setCfg(patch) : STEAM.getCfg()) : null);
ipcMain.handle("steam:forget", (e, sid) => fromWin(e) ? STEAM.forget(String(sid)) : null);
ipcMain.handle("steam:meta", (e, sid, patch) => fromWin(e) ? STEAM.setMeta(String(sid), patch) : null);
ipcMain.handle("steam:order", (e, ids) => fromWin(e) ? STEAM.setOrder(ids) : null);
ipcMain.handle("steam:profile", (e, sid) => {
  if (fromWin(e) && /^\d{17}$/.test(String(sid))) shell.openExternal("https://steamcommunity.com/profiles/" + sid);
});
STEAM.setNotifier(notify);

app.on('second-instance', showWindow);
app.on('window-all-closed', () => {});
app.on('before-quit', () => { quitting = true; });
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  // the window loads only local files; any web request from it is blocked, and no spellcheck dictionaries are downloaded
  const { session } = require('electron');
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|devtools|data|blob):/i.test(d.url) }));
  applyAutoStart();
  buildTray();
  if (process.platform === 'win32') STEAM.list().then(refreshTray).catch(() => {});
  createWindow(!(process.argv.includes('--autostart') && settings.startHidden));
});
