# apathy switcher

Open-source Steam account switcher for Windows.

- Switch between Steam accounts saved with "Remember me" — one click, double-click or from the tray
- Start Steam as Online, Invisible or in Offline mode
- Steam Guard codes from a maFile (Steam Desktop Authenticator)
- SSFN files per account, so the account skips the Steam Guard prompt on this PC
- Trade and market confirmations (accept / decline), with notifications
- VAC, game and trade ban status for every account, read from the public profile (no API key)
- Tags, notes and drag-to-reorder
- Notifications in the bottom-right corner of the screen (switched, logged in, account added, trades...)

**No passwords are stored. No data goes to the author.** The app talks only to Valve's Steam servers — see [Privacy](#privacy).

## Screenshots

| Accounts | Trade confirmations |
|---|---|
| ![Accounts](docs/screenshots/accounts.png) | ![Trade confirmations](docs/screenshots/trades.png) |

| Options | Settings and privacy |
|---|---|
| ![Options](docs/screenshots/options.png) | ![Settings](docs/screenshots/settings.png) |

| Confirmation dialog | Notifications (bottom-right corner of the screen) |
|---|---|
| ![Dialog](docs/screenshots/dialog.png) | ![Notifications](docs/screenshots/notifications.png) |

Screenshots use sample accounts.

> Not affiliated with Valve. Steam is a trademark of Valve Corporation.

---

## Privacy

### Network — only Steam, enforced in code

At the top of `main.js` there is a **privacy guard**. It replaces Node's `fetch`, `https.request`/`get` and `http.request`/`get` and lets through only these hosts:

| Host | Used for |
|---|---|
| `steamcommunity.com` | trade/market confirmations (`/mobileconf/...`), public profile page and `?xml=1` for ban status (no API key needed) |
| `api.steampowered.com` | logging in for confirmations (Steam's own login API, via the open-source `steam-session` library) |
| `login.steampowered.com` | Steam login tokens |

Anything else throws `Blocked by privacy guard`. On top of that:

- the window loads only local files, and **every web request from the window is cancelled** (`webRequest.onBeforeRequest`) and blocked by its Content-Security-Policy (`connect-src 'none'`);
- Chromium's background traffic is switched off: no spellcheck dictionary downloads (otherwise Electron fetches one from Google), no component updates, no pings;
- there is **no telemetry, no analytics, no crash reporting, no update check and no server of the author**.

"Open profile" opens `steamcommunity.com/profiles/<id>` in **your** browser, only when you click it.

### What is stored, and where

Everything stays on your PC. Secrets are encrypted with your Windows account (Electron `safeStorage` → Windows DPAPI), so copying the files to another PC or user does not reveal them.

`%APPDATA%\apathy switcher\`

| File | Contents |
|---|---|
| `app-settings.json` | window size/position, start with Windows, tray options |
| `data\accounts.json` | per account: tag, note, order, last ban check. **Encrypted:** maFile `shared_secret` and `identity_secret`, Steam login token for confirmations. Plain: maFile `device_id`, account name |
| `data\switcher.json` | notification setting |
| `data\ssfn\<SteamID64>\*.enc` | **encrypted** copies of SSFN files you attached |
| `Local Storage\` | interface preferences (accent color, last tab, switcher options) |

Never stored: your Steam **password** (it goes straight to Steam when you log in for confirmations), the whole maFile (only the fields above), revocation codes.

What the app changes outside its folder, only when you switch accounts:

- `Steam\config\loginusers.vdf` — marks which account logs in next (a one-time backup is kept as `loginusers.vdf.apathy.bak`)
- registry `HKCU\Software\Valve\Steam` → `AutoLoginUser`, `RememberPassword`
- `Steam\ssfn…` — the stored SSFN of the account you switch to is written back here

### Delete everything

Settings › **Delete all data** removes everything the app saved (`data\`, `app-settings.json`, interface preferences in Local Storage), turns off start with Windows and restarts the app empty. Only Chromium's own cache folders remain; they hold no account data. Steam and your accounts in Steam are not touched.

---

## Verify it yourself

1. **Read the code.** It is small: `main.js` (main process, Steam logic, privacy guard), `preload.js` (the only bridge the window can use), `public/` (interface), `src/steam-extra.src.js` (login, confirmations, bans).
2. **Build it yourself** (below) instead of using a downloaded build.
3. **Check a downloaded build.** The build is reproducible: `npm install` + `npm run dist` with the pinned versions in `package.json` gives byte-identical `apathy switcher.exe` and `resources\app.asar`. Compare your hashes with the ones below.
   - `apathy switcher.exe` is the official **Electron v33.4.11** runtime (`electron.exe`); @electron/packager only renames it, sets its version info and embeds the integrity hash of `app.asar` — so the exe hash changes with every code change.
   - The app code is in `resources\app.asar`. Unpack it with `npx asar extract app.asar out` and compare with this source. `steam-extra.js` there is `src/steam-extra.src.js` bundled with `steam-session` by esbuild (`npm run bundle`).

SHA-256 of release 1.0.6:

```
apathy-switcher-win-x64.zip   b6b426206e7f6bc066cda9cc218a57eefa1c60029b26c3dfb0ebb87f1f95591f
apathy switcher.exe           9d9d9b83ccb26f7ddf24706e6c7376d1a661417197535f29ce97e2f84bf5f96c
resources\app.asar            093aa34ab622219bd41aeef81b8bf88dbc2eb1e5ca18e3b62313f42e0ef5af52
```

On Windows: `certutil -hashfile "apathy switcher.exe" SHA256`

---

## Build

Requires Node.js 20+.

```bash
npm install
npm start        # run from source
npm run dist     # Windows x64 build in dist/
```

`npm run bundle` creates `steam-extra.js` from `src/steam-extra.src.js` (it is not committed — always built from source).

## Notes

- Only accounts saved with Steam's "Remember me" switch without a password.
- maFile and SSFN files work like keys to your account. Keep your own backup, never share them, and only use builds you trust — or build it yourself.
- Steam Guard codes need a correct Windows clock.
- Encrypted SDA maFiles are not supported — disable encryption in SDA (Manage encryption) before importing.

---

## PL — w skrócie

Otwarty (MIT) switcher kont Steam. **Nie wysyła żadnych danych do twórcy** — łączy się wyłącznie z serwerami Steama (`steamcommunity.com`, `api.steampowered.com`, `login.steampowered.com`), a każdy inny adres jest blokowany w kodzie (początek `main.js`). Bany czyta z publicznego profilu Steam, bez klucza API. Brak telemetrii, statystyk i sprawdzania aktualizacji. Hasła nie są zapisywane. maFile, SSFN i tokeny są szyfrowane Twoim kontem Windows i zostają tylko na Twoim PC (`%APPDATA%\apathy switcher`). Ustawienia › **Delete all data** usuwa wszystko. Możesz sam zbudować aplikację z kodu (`npm install`, `npm run dist`) albo sprawdzić sumy SHA-256 powyżej.

## License

MIT — see [LICENSE](LICENSE).
