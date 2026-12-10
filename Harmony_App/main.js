/* Harmony for macOS: a window around the dashboard that finds the ESP32 on USB by itself.
   The serial port lives here, in the main process (node "serialport", prebuilt, nothing to compile).
   While the dashboard wants the board, this looks for it every 1.5 s, opens it at 115200,
   forwards each line to the page, and starts looking again when it is unplugged or reset. */
const { app, BrowserWindow, ipcMain, shell, nativeTheme, powerSaveBlocker, systemPreferences } = require('electron');
const path = require('path');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

const BAUD = 115200;
const POLL_MS = 1500;
const ESPRESSIF = '303a'; // XIAO ESP32-C3 native USB (Windows reports it as 303A)
const MAC = process.platform === 'darwin';

let win = null;

/* ---------------- serial ---------------- */
// How likely a port is to be Harmony. 0 means never (Bluetooth, debug consoles).
function score(p) {
  const vid = String(p.vendorId || '').toLowerCase();
  if (vid === ESPRESSIF) return 3;
  if (/usbmodem|usbserial|wchusbserial|SLAB_USBtoUART/i.test(p.path)) return 2;
  if (/^COM\d+$/i.test(p.path) && /^USB\\/i.test(p.pnpId || '')) return 2; // Windows: a USB COM port (Bluetooth ones say BTHENUM)
  if (vid) return 1;
  return 0;
}
// macOS lists /dev/tty.*; the call-out device /dev/cu.* opens without waiting for carrier detect.
const calloutPath = p => p.replace(/^\/dev\/tty\./, '/dev/cu.');

const serial = {
  want: false, port: null, timer: null, busy: false,
  status: { state: 'off' },

  send(status) {
    this.status = status;
    if (win && !win.isDestroyed()) win.webContents.send('serial:status', status);
  },

  setWant(on) {
    this.want = on;
    if (on) { this.poll(); return; }
    clearTimeout(this.timer);
    if (this.port) { const p = this.port; this.port = null; p.removeAllListeners('close'); p.close(() => {}); }
    this.send({ state: 'off' });
  },

  schedule() {
    clearTimeout(this.timer);
    if (!this.want) return;
    this.timer = setTimeout(() => (this.port ? this.watch() : this.poll()), POLL_MS);
  },

  // Belt and braces for unplugging: if the open port's device is gone from the list, close it.
  async watch() {
    const port = this.port;
    if (!port) return this.schedule();
    try {
      const paths = (await SerialPort.list()).map(p => calloutPath(p.path));
      if (this.port === port && !paths.includes(port.path)) { port.close(() => {}); return; } // 'close' handler reports 'lost'
    } catch (e) {}
    this.schedule();
  },

  async poll() {
    if (!this.want || this.port || this.busy) return;
    this.busy = true;
    try {
      const list = (await SerialPort.list()).map(p => ({ ...p, s: score(p) })).filter(p => p.s > 0).sort((a, b) => b.s - a.s);
      if (!list.length) { if (this.status.state !== 'none') this.send({ state: 'none' }); return; }
      const info = list[0], pth = calloutPath(info.path);
      await this.open(pth, info);
    } catch (e) {
      // listing itself failed; try again on the next round
    } finally {
      this.busy = false;
      this.schedule();
    }
  },

  open(pth, info) {
    return new Promise(resolve => {
      if (this.status.state !== 'busy' || this.status.path !== pth) this.send({ state: 'connecting', path: pth });
      const port = new SerialPort({ path: pth, baudRate: BAUD, autoOpen: false });
      port.open(err => {
        if (err) {
          const inUse = /busy|lock|denied|in use/i.test(err.message);
          this.send({ state: inUse ? 'busy' : 'error', path: pth, message: err.message });
          resolve(false); return;
        }
        if (!this.want) { port.close(() => {}); resolve(false); return; }
        this.port = port;
        const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));
        parser.on('data', line => {
          if (line.length > 4000) return;
          if (win && !win.isDestroyed()) win.webContents.send('serial:line', line);
        });
        port.on('error', () => {});
        port.on('close', () => {
          if (this.port !== port) return;
          this.port = null;
          this.send({ state: 'lost', path: pth });
          this.schedule();
        });
        this.send({ state: 'open', path: pth, name: pth.replace('/dev/cu.', ''), vendorId: info.vendorId || '', productId: info.productId || '' });
        resolve(true);
        this.schedule();
      });
    });
  }
};

/* ---------------- family alerts ---------------- */
// The page asks for one POST to Telegram or ntfy. Only those HTTPS hosts are allowed, the body is
// small text, and the answer comes back as {status, text}. The bot token is in the URL path and goes only to Telegram.
const ALERT_HOSTS = new Set(['api.telegram.org', 'ntfy.sh']);
ipcMain.handle('net:post', async (e, req) => {
  let u; try { u = new URL(String(req && req.url)); } catch (err) { return { status: 0, text: 'bad url' }; }
  if (u.protocol !== 'https:' || !ALERT_HOSTS.has(u.hostname)) return { status: 0, text: 'host not allowed' };
  const body = String((req && req.body) || '').slice(0, 20000);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(u, { method: 'POST', body, headers: { 'Content-Type': String((req && req.contentType) || 'text/plain') }, signal: ctl.signal });
    return { status: r.status, text: (await r.text()).slice(0, 200000) };
  } catch (err) {
    throw Object.assign(new Error('offline'), { code: 'offline' });
  } finally { clearTimeout(t); }
});

/* ---------------- ElevenLabs (optional natural voice) ---------------- */
// The page's ElevenLabs calls go out from here, so browser CORS rules never block them. Only the speech,
// voices and speech-to-text endpoints of api.elevenlabs.io are allowed; the key goes only there.
const EL_PATH = /^\/v[12]\/(text-to-speech\/[A-Za-z0-9]{6,40}(\?output_format=[a-z0-9_]{3,20})?|voices|speech-to-text)$/;
ipcMain.handle('net:eleven', async (e, req) => {
  const p = String((req && req.path) || ''), method = req && req.method === 'POST' ? 'POST' : 'GET';
  if (!EL_PATH.test(p)) return { status: 0, text: 'path not allowed' };
  const headers = { 'xi-api-key': String((req && req.key) || '').slice(0, 200) };
  let body;
  if (req.json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(req.json).slice(0, 50000); }
  else if (req.wav) {
    body = new FormData();
    for (const [k, v] of Object.entries(req.fields || {})) body.append(String(k), String(v));
    body.append('file', new Blob([req.wav], { type: 'audio/wav' }), 'speech.wav');
  }
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch('https://api.elevenlabs.io' + p, { method, headers, body, signal: ctl.signal });
    const ct = r.headers.get('content-type') || '';
    if (r.ok && !/json|text/.test(ct)) return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
    return { status: r.status, text: (await r.text()).slice(0, 200000) };
  } catch (err) {
    return { status: 0, text: ctl.signal.aborted ? 'timeout' : 'offline' };
  } finally { clearTimeout(t); }
});

/* ---------------- microphone ---------------- */
// macOS only shows its "Harmony would like to access the microphone" prompt when the app asks for it
// itself. The page calls this before recording; 'denied' means the switch in System Settings is off.
ipcMain.handle('mic:ask', async () => {
  if (!MAC && process.platform !== 'win32') return 'granted';
  let st = 'granted';
  try { st = systemPreferences.getMediaAccessStatus('microphone'); } catch (e) { return 'granted'; }
  if (MAC && st === 'not-determined') {
    try { st = (await systemPreferences.askForMediaAccess('microphone')) ? 'granted' : 'denied'; } catch (e) { st = 'granted'; }
  }
  return st === 'unknown' ? 'granted' : st;
});
ipcMain.handle('mic:settings', () => shell.openExternal(MAC
  ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
  : 'ms-settings:privacy-microphone'));

ipcMain.on('serial:want', (e, on) => serial.setWant(!!on));
ipcMain.handle('serial:status', () => serial.status);

/* ---------------- window ---------------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 880, minWidth: 420, minHeight: 560,
    title: 'Harmony',
    // Mac: the page's top bar doubles as the title bar. Windows: a normal frame, menu on Alt.
    ...(MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 19 } } : { autoHideMenuBar: true }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#ffffff',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false // keep processing the board's readings while the window is behind others
    }
  });

  // The page may use the microphone (talking to the companion) and the clipboard; nothing else.
  const ses = win.webContents.session;
  const allowed = (permission, details) =>
    permission === 'clipboard-sanitized-write' || permission === 'clipboard-read' || permission === 'fullscreen' ||
    (permission === 'media' && !(details && details.mediaTypes || []).includes('video'));
  ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(allowed(permission, details)));
  ses.setPermissionCheckHandler((wc, permission, origin, details) => allowed(permission, details) || permission === 'media');

  // Links (Google Maps) open in the default browser; the window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });
  // A reload (Cmd+R) starts the page fresh; it asks for the board again itself.
  win.webContents.on('did-start-loading', () => { if (serial.want) serial.setWant(false); });

  win.loadFile(path.join(__dirname, 'web', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; serial.setWant(false); });
}

if (!app.requestSingleInstanceLock()) {
  app.quit(); // a second copy could not open the same serial port anyway
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    powerSaveBlocker.start('prevent-app-suspension'); // App Nap would pause monitoring
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  // One window, one job: closing it quits, which also releases the serial port.
  app.on('window-all-closed', () => app.quit());
}
