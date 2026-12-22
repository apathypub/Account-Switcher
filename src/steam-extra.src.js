'use strict';
// apathy — Steam extras: trade confirmations (mobile confirmations API) and ban status.
// Bundled with esbuild into electron/steam-extra.js. No passwords are stored anywhere.
const crypto = require('crypto');
const { LoginSession, EAuthTokenPlatformType, EResult } = require('steam-session');

const UA = 'Mozilla/5.0 (Linux; Android 9; Valve Steam App Version/3) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/89.0.4389.72 Mobile Safari/537.36';
const ABC = '23456789BCDFGHJKMNPQRTVWXY';

function timeBuf(t, extra = '') {
  const b = Buffer.alloc(8 + Buffer.byteLength(extra));
  b.writeUInt32BE(Math.floor(t / 4294967296), 0);
  b.writeUInt32BE(t >>> 0, 4);
  if (extra) b.write(extra, 8);
  return b;
}
function totp(sharedSecret, t = Math.floor(Date.now() / 1000)) {
  const h = crypto.createHmac('sha1', Buffer.from(sharedSecret, 'base64')).update(timeBuf(Math.floor(t / 30))).digest();
  let c = h.readUInt32BE(h[19] & 15) & 0x7fffffff, out = '';
  for (let i = 0; i < 5; i++) { out += ABC[c % 26]; c = Math.floor(c / 26); }
  return out;
}
function confKey(identitySecret, t, tag) {
  return crypto.createHmac('sha1', Buffer.from(identitySecret, 'base64')).update(timeBuf(t, tag)).digest('base64');
}
function jwtExp(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()).exp * 1000; } catch { return 0; }
}
function niceError(e) {
  const r = e?.eresult;
  if (r === EResult.InvalidPassword) return 'Wrong password.';
  if (r === EResult.RateLimitExceeded || r === EResult.AccountLoginDeniedThrottle) return 'Too many login attempts — wait a while and try again.';
  if (r === EResult.TwoFactorCodeMismatch || r === EResult.InvalidLoginAuthCode) return 'Steam rejected the Steam Guard code — make sure the Windows clock is synced and the maFile belongs to this account.';
  if (r === EResult.AccessDenied || r === EResult.Expired) return 'The saved Steam login expired — log in again.';
  return e?.message || 'Steam login failed.';
}

// --- login (password goes straight to Steam; we keep only the refresh token, encrypted by the caller)
async function login({ accountName, password, sharedSecret }) {
  const s = new LoginSession(EAuthTokenPlatformType.MobileApp);
  s.loginTimeout = 60000;
  const done = new Promise((res, rej) => {
    s.once('authenticated', res);
    s.once('error', rej);
    s.once('timeout', () => rej(new Error('Steam login timed out.')));
  });
  let r;
  try { r = await s.startWithCredentials({ accountName, password, steamGuardCode: totp(sharedSecret) }); }
  catch (e) { throw new Error(niceError(e)); }
  if (r.actionRequired) {
    s.cancelLoginAttempt();
    throw new Error('Steam asked for an extra confirmation (' + (r.validActions || []).map((a) => a.type).join(', ') + '). Check that the maFile belongs to this account.');
  }
  try { await done; } catch (e) { throw new Error(niceError(e)); }
  return { steamid: s.steamID.getSteamID64(), refreshToken: s.refreshToken, accessToken: s.accessToken };
}
async function refresh(refreshToken) {
  const s = new LoginSession(EAuthTokenPlatformType.MobileApp);
  s.refreshToken = refreshToken;
  try { await s.refreshAccessToken(); } catch (e) { throw Object.assign(new Error(niceError(e)), { needauth: true }); }
  return s.accessToken;
}

// --- mobile confirmations
function cookie(steamid, access) {
  return [
    `steamLoginSecure=${steamid}%7C%7C${access}`,
    `sessionid=${crypto.randomBytes(12).toString('hex')}`,
    'mobileClient=android', 'mobileClientVersion=777777 3.6.4', 'Steam_Language=english',
  ].join('; ');
}
async function confRequest(op, ctx, tag, extra = {}) {
  const t = Math.floor(Date.now() / 1000);
  const q = new URLSearchParams({ p: ctx.deviceId, a: ctx.steamid, k: confKey(ctx.identitySecret, t, tag), t: String(t), m: 'react', tag, ...extra });
  let r;
  try {
    r = await fetch(`https://steamcommunity.com/mobileconf/${op}?${q}`, { headers: { Cookie: cookie(ctx.steamid, ctx.access), 'User-Agent': UA, Accept: 'application/json' }, redirect: 'manual' });
  } catch { throw new Error('Could not reach steamcommunity.com.'); }
  if (r.status >= 300 && r.status < 400) throw Object.assign(new Error('Steam session expired — log in again.'), { needauth: true });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('Steam session expired — log in again.'), { needauth: true });
  if (!r.ok) throw new Error(`Steam returned HTTP ${r.status}. Try again in a moment.`);
  const j = await r.json().catch(() => null);
  if (!j) throw new Error('Steam sent an unreadable answer.');
  if (j.needauth) throw Object.assign(new Error('Steam session expired — log in again.'), { needauth: true });
  return j;
}
async function getConfirmations(ctx) {
  const j = await confRequest('getlist', ctx, 'list');
  if (!j.success) throw new Error(j.message || j.detail || 'Steam refused to list confirmations.');
  return (j.conf || []).map((c) => ({
    id: String(c.id), nonce: String(c.nonce), type: Number(c.type), typeName: String(c.type_name || 'Confirmation'),
    headline: String(c.headline || ''), summary: Array.isArray(c.summary) ? c.summary.map(String) : [],
    time: Number(c.creation_time) || 0, offerId: c.type === 2 ? String(c.creator_id || '') : '', warn: c.warn ? String(c.warn) : '',
  }));
}
async function respond(ctx, id, nonce, accept) {
  const j = await confRequest('ajaxop', ctx, accept ? 'accept' : 'reject', { op: accept ? 'allow' : 'cancel', cid: String(id), ck: String(nonce) });
  if (!j.success) throw new Error(j.message || 'Steam refused this confirmation (it may already be handled).');
  return true;
}

// --- bans, read from the public Steam profile (no API key needed)
// The profile page shows "N VAC ban(s) on record", "N game ban(s) on record", "N day(s) since last ban"
// and "Currently trade banned". The profile XML adds trade probation and the limited-account flag.
function parseBanHtml(html) {
  const i = html.indexOf('profile_ban_status');
  let txt = '';
  if (i >= 0) {
    const chunk = html.slice(i, i + 4000);
    const end = chunk.search(/<div class="profile_(?!ban)/);
    txt = (end > 0 ? chunk.slice(0, end) : chunk).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  }
  const count = (re) => {
    const m = txt.match(re);
    if (!m) return { n: 0, multi: false };
    return /multiple/i.test(m[1]) ? { n: 2, multi: true } : { n: parseInt(m[1], 10) || 1, multi: false };
  };
  const vac = count(/(\d+|Multiple)\s+VAC\s+bans?\s+on\s+record/i);
  const game = count(/(\d+|Multiple)\s+game\s+bans?\s+on\s+record/i);
  const d = txt.match(/(\d+)\s+day\(s\)\s+since\s+last\s+ban/i);
  return { vac: vac.n, vacMulti: vac.multi, game: game.n, gameMulti: game.multi, days: d ? Number(d[1]) : null, tradeBanned: /currently\s+trade\s+banned/i.test(txt) };
}
async function getText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Cookie: 'Steam_Language=english', 'Accept-Language': 'en' } });
  if (r.status === 429) throw Object.assign(new Error('Steam is limiting requests. Try again in a few minutes.'), { rate: true });
  if (!r.ok) throw new Error(`Steam profile returned HTTP ${r.status}.`);
  return r.text();
}
async function bansProfile(id) {
  const x = await getText(`https://steamcommunity.com/profiles/${id}/?xml=1&l=english`);
  const tag = (n) => (x.match(new RegExp(`<${n}>(?:<!\\[CDATA\\[)?([^<\\]]*)`)) || [])[1];
  if (tag('error')) throw new Error(tag('error'));
  let h = null;
  try { h = parseBanHtml(await getText(`https://steamcommunity.com/profiles/${id}/?l=english`)); } catch (e) { if (e.rate) throw e; }
  const xmlVac = tag('vacBanned') === '1';
  const tb = String(tag('tradeBanState') || 'None').toLowerCase();
  const trade = tb.includes('prob') ? 'probation' : tb !== 'none' || h?.tradeBanned ? 'banned' : 'none';
  return {
    vac: Math.max(h?.vac || 0, xmlVac ? 1 : 0), vacMulti: !!h?.vacMulti,
    game: h ? h.game : null, gameMulti: !!h?.gameMulti,
    days: h ? h.days : null, community: false, trade,
    limited: tag('isLimitedAccount') === '1', source: h ? 'profile' : 'xml', at: Date.now(),
  };
}

module.exports = { totp, confKey, jwtExp, login, refresh, getConfirmations, respond, bansProfile, parseBanHtml };
