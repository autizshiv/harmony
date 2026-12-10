// The Harmony band over Bluetooth LE, shaped like the Mac app's USB link (window.harmonyApp.serial), so the
// dashboard treats both the same way: want(true) finds and holds the band, onStatus reports
// off | none | connecting | open | lost | error, and onLine gives each JSON line (sketch 14_BLE_Stream).
import { LineJoiner } from './lines.js';

// Nordic UART Service: the band notifies on TX and accepts short commands on RX.
export const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // band -> phone (notify)
export const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // phone -> band (write)
const SAVED = 'harmony.band.id';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const withTimeout = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(what + ' timed out'); })]);

export class BandLink {
  // ble: the BleClient of @capacitor-community/bluetooth-le (or a test double)
  constructor(ble, opts = {}) {
    this.ble = ble;
    this.store = opts.store || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.platform = opts.platform || 'android';
    this.scanMs = opts.scanMs || 6000;
    this.statusCbs = new Set(); this.lineCbs = new Set();
    this.status = { state: 'off' };
    this.wanted = false; this.gen = 0; this.device = null; this.inited = false; this.enableAsked = false;
    this.joiner = new LineJoiner(line => this.lineCbs.forEach(f => { try { f(line); } catch (e) { /* listener error */ } }));
  }
  onStatus(cb) { this.statusCbs.add(cb); return () => this.statusCbs.delete(cb); }
  onLine(cb) { this.lineCbs.add(cb); return () => this.lineCbs.delete(cb); }
  send(st) { this.status = st; this.statusCbs.forEach(f => { try { f(st); } catch (e) { /* listener error */ } }); }

  want(on) {
    if (on === this.wanted) return;
    this.wanted = on; const my = ++this.gen;
    if (on) this.run(my);
    else this.release();
  }
  async release() {
    try { await this.ble.stopLEScan(); } catch (e) { /* not scanning */ }
    const d = this.device; this.device = null;
    if (this.wake) { const w = this.wake; this.wake = null; w(); } // let the old search loop end
    if (d) { try { await this.ble.disconnect(d.deviceId); } catch (e) { /* already gone */ } }
    this.send({ state: 'off' });
  }
  alive(my) { return this.wanted && my === this.gen; }

  async init() {
    if (this.inited) return true;
    try { await this.ble.initialize({ androidNeverForLocation: true }); this.inited = true; return true; }
    catch (e) {
      const m = String((e && e.message) || e);
      this.send({ state: 'error', message: m, hint: /permission|denied|not authorized|unauthori[sz]ed/i.test(m)
        ? 'Harmony needs Bluetooth permission to reach the band. Allow "Nearby devices" (Android) or Bluetooth (iPhone) for Harmony in Settings, then tap Band again.'
        : 'This phone\'s Bluetooth could not start: ' + m });
      return false;
    }
  }

  // Keeps looking for the band, and reconnects after it drops, for as long as it is wanted.
  async run(my) {
    if (!(await this.init())) { this.wanted = false; return; }
    let misses = 0;
    while (this.alive(my)) {
      let on = true;
      try { on = await this.ble.isEnabled(); } catch (e) { /* assume on */ }
      if (!on) {
        if (this.platform === 'android' && !this.enableAsked) { this.enableAsked = true; try { await this.ble.requestEnable(); continue; } catch (e) { /* said no */ } }
        if (this.status.hint !== 'bt-off') this.send({ state: 'none', hint: 'Bluetooth is off. Turn it on and Harmony finds the band by itself.', reason: 'bt-off' });
        await sleep(3000); continue;
      }
      this.send({ state: 'connecting' });
      const dev = (await this.findSaved(my)) || (await this.scan(my));
      if (!this.alive(my)) break;
      if (!dev) {
        misses++;
        if (this.status.state !== 'none' || this.status.reason) this.send({ state: 'none' });
        await sleep(misses < 4 ? 3000 : 10000); // look less often after a while, to save battery
        continue;
      }
      misses = 0;
      const ok = await this.connect(dev, my);
      if (!ok) { await sleep(2000); continue; }
      // stay here until the band drops or is released
      await new Promise(res => { this.wake = res; });
      if (this.alive(my)) await sleep(800);
    }
  }

  async findSaved(my) {
    const id = this.store && this.store.getItem(SAVED);
    if (!id) return null;
    try {
      const known = await this.ble.getConnectedDevices([NUS]);
      const hit = (known || []).find(d => d.deviceId === id);
      if (hit) return hit;
      // Android connects to a saved address directly; iOS must look it up first.
      if (this.platform === 'ios') { const got = await this.ble.getDevices([id]); return (got && got[0]) || null; }
      // Only reuse it on Android when a short scan agrees it is nearby (connecting blind can hang for 30 s).
      return null;
    } catch (e) { return null; }
  }

  async scan(my) {
    let found = null, done;
    const seen = new Promise(r => { done = r; });
    try {
      await this.ble.requestLEScan({ services: [NUS] }, res => { if (!found && res && res.device) { found = res.device; done(); } });
    } catch (e) {
      this.send({ state: 'error', message: String((e && e.message) || e), hint: 'Bluetooth scan failed: ' + ((e && e.message) || e) + '. Check Bluetooth and Nearby devices permission for Harmony.' });
      return null;
    }
    await Promise.race([seen, sleep(this.scanMs)]);
    try { await this.ble.stopLEScan(); } catch (e) { /* stopped */ }
    return this.alive(my) ? found : null;
  }

  async connect(dev, my) {
    const id = dev.deviceId;
    try {
      await withTimeout(this.ble.connect(id, () => this.dropped(id)), 12000, 'connect');
      if (!this.alive(my)) { try { await this.ble.disconnect(id); } catch (e) { /* ignore */ } return false; }
      this.joiner.reset();
      await this.ble.startNotifications(id, NUS, NUS_TX, v => this.joiner.push(v));
    } catch (e) {
      try { await this.ble.disconnect(id); } catch (x) { /* ignore */ }
      if (this.store) this.store.removeItem(SAVED); // a stale saved band: scan next time
      return false;
    }
    this.device = dev;
    if (this.store) this.store.setItem(SAVED, id);
    this.send({ state: 'open', path: id, name: dev.name || 'Harmony band' });
    return true;
  }

  dropped(id) {
    if (!this.device || this.device.deviceId !== id) return;
    this.device = null;
    if (this.wanted) this.send({ state: 'lost', path: id });
    if (this.wake) { const w = this.wake; this.wake = null; w(); }
  }

  // Short text command to the band, e.g. "buzz:400". Returns false when no band is connected.
  async write(text) {
    const d = this.device; if (!d) return false;
    const bytes = new TextEncoder().encode(String(text).slice(0, 60) + '\n');
    try { await this.ble.write(d.deviceId, NUS, NUS_RX, new DataView(bytes.buffer)); return true; } catch (e) { return false; }
  }
}
