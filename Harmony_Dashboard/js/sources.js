/* Harmony data sources.
   Every source has the same shape:
     start(onSample, onStatus)  -> begins delivering samples (one object per second)
     stop()                     -> stops it
   A sample is exactly the JSON line printed by firmware sketch 09:
     {t, hr, finger, ir, gsr, fsr, fsr_peak, acc_g, acc_peak_g, gyro_dps,
      impact, sos, gps_fix, lat, lng, sats, ok:{ppg, mpu, oled}}
   To add a new transport (Bluetooth, MQTT, ...), write a class with start/stop
   that calls Harmony.handleLine(line, onSample, onStatus) for each text line. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

  // Turn whatever arrived into a clean, typed sample (missing fields get safe defaults).
  H.parseSample = function (o) {
    const n = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : (isFinite(+v) && v !== '' && v !== null ? +v : d));
    const b = v => v === true || v === 'true' || v === 1;
    const ok = o.ok || {};
    return {
      t: n(o.t), hr: n(o.hr), finger: b(o.finger), ir: n(o.ir),
      gsr: n(o.gsr), fsr: n(o.fsr), fsr_peak: n(o.fsr_peak, n(o.fsr)),
      acc_g: n(o.acc_g, 1), acc_peak_g: n(o.acc_peak_g), gyro_dps: n(o.gyro_dps),
      impact: b(o.impact), sos: b(o.sos),
      gps_fix: b(o.gps_fix), lat: n(o.lat), lng: n(o.lng), sats: n(o.sats),
      ok: { ppg: b(ok.ppg), mpu: b(ok.mpu), oled: b(ok.oled) },
      // firmware v2 extras (null when an older sketch is running)
      seq: o.seq == null ? null : n(o.seq), impact_count: o.impact_count == null ? null : n(o.impact_count), sos_count: o.sos_count == null ? null : n(o.sos_count),
      // firmware v3: which heart-rate chip the band found (MAX30100 or MAX30102)
      ppg_chip: typeof o.ppg_chip === 'string' && o.ppg_chip !== 'none' ? o.ppg_chip : null
    };
  };

  // One text line from the device: JSON samples start with "{", comments with "#".
  H.handleLine = function (line, onSample, onStatus) {
    line = line.trim();
    if (!line) return;
    if (line[0] === '{') {
      try { onSample(H.parseSample(JSON.parse(line)), line); }
      catch (e) { onStatus && onStatus({ info: 'Skipped a garbled line from the device' }); }
    } else {
      onStatus && onStatus({ info: line.replace(/^#\s*/, '') });
    }
  };

  /* ---------------- Simulator ---------------- */
  class SimulatorSource {
    constructor() {
      this.kind = 'sim'; this.name = 'Simulator';
      this.hw = { ppg: true, finger: true, gsr: true, fsr: true, mpu: true, oled: true, gps: true };
      this.t = 0; this.timer = null;
      this.scn = { id: 'rest', at: 0 };
      this.st = { hr: 72, gsr: 1750, gsrFloat: 1400, fsr: 40, sats: 0, lat: 18.463612, lng: 73.868245, head: 1.1, bump: 0 };
      this.pendingSOS = false;
    }
    start(onSample, onStatus) {
      this.onSample = onSample;
      onStatus && onStatus({ state: 'live', text: 'Simulator running' });
      this.timer = setInterval(() => this.tick(), 1000);
      this.tick();
    }
    stop() { clearInterval(this.timer); this.timer = null; }
    setScenario(id) {
      if (id === 'sos') { this.pendingSOS = true; return; }
      this.scn = { id, at: this.t };
    }
    tick() {
      this.t += 1000;
      const e = (this.t - this.scn.at) / 1000, st = this.st, hw = this.hw;
      let hrT = 72, gsrT = 1750, grip = 0, motion = 'still', impact = false;
      const ramp = (up, hold, down) => e < up ? e / up : e < up + hold ? 1 : Math.max(0, 1 - (e - up - hold) / down);
      switch (this.scn.id) {
        case 'walk': { const r = ramp(20, 70, 25); hrT += 38 * r; gsrT += 160 * r; motion = r > 0.15 ? 'walk' : 'still'; if (e > 115) this.scn = { id: 'rest', at: this.t }; break; }
        case 'stress': { const r = ramp(30, 80, 40); hrT += 22 * r; gsrT += 500 * r; grip = 600 * r; if (e > 150) this.scn = { id: 'rest', at: this.t }; break; }
        case 'borderline': { const r = ramp(25, 70, 30); hrT += 32 * r; gsrT += 150 * r; grip = 720 * r; /* pulse up, skin barely responds: sensors disagree */ if (e > 125) this.scn = { id: 'rest', at: this.t }; break; }
        case 'fall': { if (e <= 1) impact = true; motion = e <= 1 ? 'fall' : 'down'; hrT += Math.min(14, e * 1.5); gsrT += Math.min(250, e * 25); break; }
        case 'getup': { motion = e < 25 ? 'walk' : 'still'; hrT += e < 25 ? 10 : 0; if (e > 30) this.scn = { id: 'rest', at: this.t }; break; }
      }
      // heart rate follows its target with lag, as a 4-beat average would
      st.hr += (hrT - st.hr) * 0.18 + gauss() * 1.2;
      // skin response: slow drift plus occasional responses under stress
      if ((this.scn.id === 'stress' || this.scn.id === 'borderline') && Math.random() < 0.12) st.bump = 120 + Math.random() * 90;
      st.bump *= 0.75;
      st.gsr += (gsrT - st.gsr) * 0.1 + gauss() * 6;
      const noisyGsr = this.scn.id === 'borderline' ? gauss() * 120 : 0; // loose electrode in the borderline case
      st.gsrFloat = clamp(st.gsrFloat + gauss() * 260, 600, 2400);
      // pressure
      st.fsr = grip > 0 ? Math.max(0, grip + gauss() * 70) : Math.max(0, 40 + gauss() * 15);
      let fsr = Math.round(st.fsr), fsrPeak = Math.round(fsr + Math.abs(gauss()) * 40);
      if (!hw.fsr) { fsr = Math.round(1400 + gauss() * 230); fsrPeak = fsr + Math.round(Math.abs(gauss()) * 300); }
      let sos = false;
      if (this.pendingSOS) { this.pendingSOS = false; sos = true; fsr = Math.round(300 + Math.random() * 400); fsrPeak = Math.round(3500 + Math.random() * 400); }
      // motion
      let acc = 1 + gauss() * 0.012, peak = acc + Math.abs(gauss()) * 0.03, gyro = 2.5 + Math.abs(gauss()) * 1.5;
      if (motion === 'walk') { acc = 1 + gauss() * 0.1; peak = 1.3 + Math.abs(gauss()) * 0.2; gyro = 75 + gauss() * 18; }
      if (motion === 'fall') { acc = 1.7; peak = 4.1 + Math.random() * 0.8; gyro = 290 + Math.random() * 60; }
      if (motion === 'down') { acc = 1 + gauss() * 0.006; peak = acc + 0.01; gyro = 0.8 + Math.abs(gauss()) * 0.6; }
      // GPS: cold start, then a fix that wanders a little (and walks when walking)
      if (hw.gps) st.sats = Math.min(9, st.sats + (Math.random() < 0.25 ? 1 : 0)); else st.sats = 0;
      const fix = hw.gps && st.sats >= 4;
      if (fix) {
        const m = motion === 'walk' ? 1.3 : 0.15;
        st.head += gauss() * (motion === 'walk' ? 0.15 : 0.8);
        st.lat += (m * Math.cos(st.head)) / 111320; st.lng += (m * Math.sin(st.head)) / (111320 * Math.cos(st.lat * Math.PI / 180));
      }
      this.seq = (this.seq || 0) + 1; if (sos) this.sosCount = (this.sosCount || 0) + 1; if (hw.mpu && impact) this.impactCount = (this.impactCount || 0) + 1;
      const fingerOn = hw.ppg && hw.finger;
      const sample = {
        t: this.t + 2000,
        hr: fingerOn ? Math.round(st.hr) : 0,
        finger: fingerOn,
        ir: !hw.ppg ? 0 : fingerOn ? Math.round(104000 + Math.sin(this.t / 7000) * 1800 + gauss() * 700) : Math.round(6500 + gauss() * 900),
        gsr: hw.gsr ? Math.round(clamp(st.gsr + st.bump + noisyGsr, 0, 4095)) : Math.round(st.gsrFloat),
        fsr, fsr_peak: fsrPeak,
        acc_g: hw.mpu ? +acc.toFixed(2) : 1, acc_peak_g: hw.mpu ? +peak.toFixed(2) : 0, gyro_dps: hw.mpu ? +gyro.toFixed(1) : 0,
        impact: hw.mpu && impact, sos,
        gps_fix: fix, lat: fix ? +st.lat.toFixed(6) : 0, lng: fix ? +st.lng.toFixed(6) : 0, sats: st.sats,
        ok: { ppg: hw.ppg, mpu: hw.mpu, oled: hw.oled },
        seq: this.seq, impact_count: this.impactCount || 0, sos_count: this.sosCount || 0
      };
      const line = JSON.stringify(sample);
      this.onSample && this.onSample(H.parseSample(sample), line);
    }
  }

  /* ---------------- USB (Web Serial, Chrome / Edge) ---------------- */
  class SerialSource {
    constructor() { this.kind = 'usb'; this.name = 'USB device'; this.keep = false; }
    static supported() { return 'serial' in navigator; }
    async start(onSample, onStatus) {
      if (!('serial' in navigator)) throw new Error('This browser has no Web Serial. Open the dashboard file in Chrome or Edge on a laptop.');
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: 115200 });
      this.keep = true;
      onStatus({ state: 'live', text: 'USB connected, waiting for data' });
      this.loop(onSample, onStatus);
    }
    async loop(onSample, onStatus) {
      const dec = new TextDecoderStream();
      this.piped = this.port.readable.pipeTo(dec.writable).catch(() => {});
      this.reader = dec.readable.getReader();
      let buf = '';
      try {
        while (this.keep) {
          const { value, done } = await this.reader.read();
          if (done) break;
          buf += value;
          let i;
          while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); H.handleLine(line, onSample, onStatus); }
          if (buf.length > 4000) buf = '';
        }
      } catch (e) {
        onStatus({ state: 'error', text: 'USB connection lost: ' + e.message });
      } finally { try { this.reader.releaseLock(); } catch (e) {} }
      if (this.keep) onStatus({ state: 'error', text: 'Device unplugged or reset' });
    }
    async stop() {
      this.keep = false;
      try { await this.reader && this.reader.cancel(); } catch (e) {}
      try { await this.piped; } catch (e) {}
      try { await this.port && this.port.close(); } catch (e) {}
    }
  }

  /* ---------------- USB in the Mac app ----------------
     The app's main process finds, opens and reconnects the board (see Harmony_App/main.js);
     this source only listens to the lines it forwards. Stopping it does not close the port. */
  class AppSerialSource {
    constructor(status) { this.kind = 'usb'; this.port = (status && status.name) || ''; this.name = ((window.harmonyApp && window.harmonyApp.linkName) || 'USB') + (this.port ? ' · ' + this.port : ''); }
    static supported() { return !!(window.harmonyApp && window.harmonyApp.serial); }
    start(onSample, onStatus) {
      this.off = window.harmonyApp.serial.onLine(line => H.handleLine(line, onSample, onStatus));
      onStatus({ state: 'live', text: 'Connected, waiting for data' });
    }
    stop() { if (this.off) this.off(); this.off = null; }
  }

  /* ---------------- Wi-Fi (WebSocket, for the later firmware step) ----------------
     Expects the ESP32 to send the same JSON lines over a WebSocket, e.g. ws://harmony.local:81/ */
  class WifiSource {
    constructor(url) { this.kind = 'wifi'; this.name = 'Wi-Fi'; this.url = url; }
    start(onSample, onStatus) {
      return new Promise((resolve, reject) => {
        let ws;
        try { ws = new WebSocket(this.url); } catch (e) { reject(e); return; }
        this.ws = ws;
        ws.onopen = () => { onStatus({ state: 'live', text: 'Wi-Fi connected' }); resolve(); };
        ws.onerror = () => reject(new Error('Could not reach ' + this.url));
        ws.onclose = () => { if (!this.closing) onStatus({ state: 'error', text: 'Wi-Fi connection closed' }); };
        ws.onmessage = ev => String(ev.data).split('\n').forEach(l => H.handleLine(l, onSample, onStatus));
      });
    }
    stop() { this.closing = true; try { this.ws && this.ws.close(); } catch (e) {} }
  }

  H.SimulatorSource = SimulatorSource;
  H.SerialSource = SerialSource;
  H.AppSerialSource = AppSerialSource;
  H.WifiSource = WifiSource;
})(window.Harmony);
