/* Harmony decision engine (runs in the browser).
   Per sample: signal quality -> estimates -> personal baseline -> Stress Index
   -> risk candidates with confidence -> confidence gate -> check-in / alert -> decision log.
   This is a transparent rule-based stand-in for the paper's ML model: swap
   riskCandidates() for model output (label + predict_proba) later. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const LEVELS = ['Normal', 'Elevated', 'High', 'Critical'];
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const mean = a => a.reduce((p, c) => p + c, 0) / (a.length || 1);
  const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
  const pct = x => Math.round(x * 100) + '%';
  const NAMES = { ppg: 'Heart-rate sensor (MAX30102)', mpu: 'Motion sensor (MPU6050)', oled: 'OLED display' };

  const config = H.config = {
    gate: 0.70,              // confidence needed to alert without asking first
    calibration: 20,         // good seconds needed for a personal baseline
    holdSeconds: 8,          // a level stays at least this long before dropping
    gentleTimeout: 45,       // seconds to answer a gentle check-in
    alertTimeout: 30,        // stage 1: seconds to answer an alert before the final countdown
    finalCountdown: 15,      // stage 2: louder countdown before contacts are notified
    snoozeSeconds: 120,      // quiet time after "I'm okay"
    gsrRisesWithArousal: true, // flip if your GSR module reads lower when sweating
    impactG: 2.5,            // same as IMPACT_G in sketch 09
    weights: { hr: 0.4, gsr: 0.4, fsr: 0.2 }
  };

  function stressLevel(v) { return v == null ? '' : v < 30 ? 'LOW' : v < 55 ? 'MODERATE' : v < 80 ? 'HIGH' : 'CRITICAL'; }

  function actionFor(r) {
    if (r.level === 0) return 'Keep monitoring';
    if (r.level === 3) return 'Emergency: SOS vibration, send GPS location to contacts (simulated)';
    if (r.level === 2) return r.gated ? 'Check in first, no alarm yet (confidence below gate)' : 'Alert: ask first, then a ' + config.finalCountdown + ' s final countdown, then contacts (' + (config.alertTimeout + config.finalCountdown) + ' s unless answered)';
    return r.gated ? 'Gentle check-in only (low confidence)' : 'Wellness check-in with a gentle vibration';
  }

  class Engine {
    constructor() { this.reset(); }
    reset() {
      this.sec = 0; this.hist = []; this.samples = []; this.prev = null; this.lastWall = 0;
      this.base = { hr: 0, hrN: 0, gsr: 0, gsrN: 0 };
      this.good = { hr: null, hrAt: -99, gsr: null, gsrAt: -99 };
      this.act = 0; this.stress = null; this.stressHist = []; this.elevSecs = 0; this.highSecs = 0;
      this.impact = null; this.sos = null; this.forced = null; this.snooze = null; this.checkin = null; this.emergency = null;
      this.risk = { level: 0, conf: 0.5, reasons: ['Waiting for data'], source: 'none', action: 'Keep monitoring', gated: false };
      this.levelSince = 0; this.gsrBadAt = -99; this.track = []; this.lastFix = null; this.log = []; this.logVer = 0; this.notes = []; this.gaps = 0; this.fsrPresses = 0;
    }
    addLog(kind, text, r) {
      this.log.unshift({ time: new Date(), kind, text, level: r ? r.level : null, conf: r ? r.conf : null, action: r ? r.action : '' });
      if (this.log.length > 500) this.log.pop();
      this.logVer++;
    }
    note(type, data) { this.notes.push(Object.assign({ type }, data || {})); }

    quality(s) {
      const last = this.hist.slice(-4);
      const gsrWin = last.map(h => h.gsrRaw).concat(s.gsr);
      const fsrWin = last.map(h => h.fsrRaw).concat(s.fsr);
      let hr = 'good';
      if (!s.ok.ppg) hr = 'missing';
      else if (!s.finger || s.hr < 35 || s.hr > 200) hr = 'poor';
      else if (this.good.hr != null && this.sec - this.good.hrAt < 5 && Math.abs(s.hr - this.good.hr) > 25) hr = 'poor';
      else if (s.gyro_dps > 150) hr = 'fair';
      let gsr = 'good';
      if (s.gsr < 30) gsr = 'missing';
      else if (s.gsr > 4050) gsr = 'poor';
      else if (gsrWin.length >= 3 && (sd(gsrWin) > 170 || gsrWin.some((v, i) => i && Math.abs(v - gsrWin[i - 1]) > 220))) gsr = 'poor'; // real skin response never jumps like a loose wire
      if (gsr === 'poor') this.gsrBadAt = this.sec;
      else if (gsr === 'good' && this.sec - (this.gsrBadAt ?? -99) < 8) gsr = 'poor'; // needs 8 clean seconds before it is trusted again
      let fsr = 'good';
      const fm = mean(fsrWin);
      if (fsrWin.length >= 3 && !s.sos && fm > 1000 && fm < 1800 && sd(fsrWin) > 120) fsr = 'poor';
      return { hr, gsr, fsr, mpu: s.ok.mpu ? 'good' : 'missing', gps: s.gps_fix ? 'good' : s.sats > 0 ? 'searching' : 'none' };
    }

    process(s, line) {
      const now = Date.now();
      if (this.lastWall && now - this.lastWall > 2500) { this.gaps++; this.addLog('system', 'No data for ' + ((now - this.lastWall) / 1000).toFixed(1) + ' s'); }
      this.lastWall = now;
      this.sec++;
      const sec = this.sec, p = this.prev;
      if (!p) this.addLog('system', 'First sample. PPG ' + (s.ok.ppg ? 'ok' : 'missing') + ', motion ' + (s.ok.mpu ? 'ok' : 'missing') + ', OLED ' + (s.ok.oled ? 'ok' : 'missing'));
      else {
        for (const k of ['ppg', 'mpu', 'oled']) if (p.ok[k] !== s.ok[k]) this.addLog('event', NAMES[k] + (s.ok[k] ? ' detected' : ' not responding'));
        if (p.gps_fix !== s.gps_fix) this.addLog('event', s.gps_fix ? 'GPS fix acquired (' + s.sats + ' satellites)' : 'GPS fix lost');
        if (p.finger !== s.finger && s.ok.ppg) this.addLog('event', s.finger ? 'Finger on heart-rate sensor' : 'Heart-rate sensor lost skin contact');
      }
      // firmware v2: counters catch SOS/impact even if the one-second message carrying the flag was lost
      if (p && s.seq != null && p.seq != null && s.seq > p.seq + 1) { this.gaps++; this.addLog('system', (s.seq - p.seq - 1) + ' message(s) lost (seq ' + p.seq + ' to ' + s.seq + ')'); }
      if (p && s.sos_count != null && p.sos_count != null && s.sos_count > p.sos_count) s.sos = true;
      if (p && s.impact_count != null && p.impact_count != null && s.impact_count > p.impact_count) s.impact = true;
      const q = this.quality(s);

      // estimates: last good value is reused for up to 15 s and marked as an estimate
      let hr = null, hrEst = false, gsr = null, gsrEst = false;
      if (q.hr === 'good' || q.hr === 'fair') { hr = s.hr; this.good.hr = s.hr; this.good.hrAt = sec; }
      else if (this.good.hr != null && sec - this.good.hrAt <= 15) { hr = this.good.hr; hrEst = true; }
      if (q.gsr === 'good') { gsr = s.gsr; this.good.gsr = s.gsr; this.good.gsrAt = sec; }
      else if (q.gsr === 'poor' && this.good.gsr != null && sec - this.good.gsrAt <= 15) { gsr = this.good.gsr; gsrEst = true; }

      // activity 0..1 (used to discount exertion)
      let raw = 0;
      if (q.mpu === 'good' && !s.impact) raw = clamp(Math.max((s.gyro_dps - 10) / 120, (s.acc_peak_g - 1.08) / 0.7));
      this.act = this.act * 0.7 + raw * 0.3;

      // personal baseline: first N calm, clean seconds, then a slow EMA only while all is normal
      const N = config.calibration, calm = this.act < 0.2 && !this.impact && this.risk.level === 0;
      const learn = (key, v, alpha) => {
        const nKey = key + 'N';
        if (this.base[nKey] < N) {
          this.base[nKey]++; this.base[key] += (v - this.base[key]) / this.base[nKey];
          if (this.base[nKey] === N) this.addLog('system', (key === 'hr' ? 'Heart-rate baseline set: ' + Math.round(this.base.hr) + ' bpm' : 'GSR baseline set: ' + Math.round(this.base.gsr)));
        } else if ((this.stress ?? 0) < 30) this.base[key] += (v - this.base[key]) * alpha;
      };
      if (calm && q.hr === 'good') learn('hr', s.hr, 0.01);
      if (calm && q.gsr === 'good') learn('gsr', s.gsr, 0.01);

      // Stress Index S = sum(w_i * d_i) over the modalities that are available
      const parts = [];
      if (hr != null && this.base.hrN >= N) parts.push({ k: 'hr', d: clamp((hr - this.base.hr - 45 * this.act) / 30), est: hrEst, q: q.hr });
      if (gsr != null && this.base.gsrN >= N) {
        let rel = (gsr - this.base.gsr) / (this.base.gsr * 0.35);
        if (!config.gsrRisesWithArousal) rel = -rel;
        parts.push({ k: 'gsr', d: clamp(rel), est: gsrEst, q: q.gsr });
      }
      if (parts.length && q.fsr === 'good' && !s.sos) parts.push({ k: 'fsr', d: clamp((s.fsr - 250) / 900), est: false, q: 'good' });
      if (parts.length) {
        const wsum = parts.reduce((a, x) => a + config.weights[x.k], 0);
        const val = 100 * parts.reduce((a, x) => a + config.weights[x.k] * x.d, 0) / wsum;
        this.stress = this.stress == null ? val : this.stress * 0.75 + val * 0.25;
      } else if (hr == null && gsr == null) this.stress = null;
      if (this.stress != null) this.stressHist.push({ sec, v: this.stress });
      if (this.stressHist.length > 900) this.stressHist.shift();
      this.elevSecs = this.stress == null ? 0 : this.stress >= 55 ? this.elevSecs + 1 : (this.stress >= 45 && this.elevSecs >= 10) ? this.elevSecs : 0; // hysteresis
      this.highSecs = this.stress != null && this.stress >= 80 ? this.highSecs + 1 : 0;

      // impact / fall: spike, then watch for stillness vs. movement
      if (s.ok.mpu && (s.impact || s.acc_peak_g > config.impactG)) {
        if (s.acc_peak_g < 1.5) s.acc_peak_g = config.impactG; // flag came from the counter after a lost message
        this.impact = { at: sec, g: s.acc_peak_g, still: 0, state: 'watch', hr0: this.good.hr };
        this.addLog('event', 'Impact-like spike ' + s.acc_peak_g.toFixed(1) + ' g');
      } else if (this.impact) {
        const im = this.impact, still = s.gyro_dps < 12 && Math.abs(s.acc_g - 1) < 0.1, moving = s.gyro_dps > 40;
        if (im.state === 'watch') {
          if (still) im.still++;
          if (im.still >= 5) { im.state = 'fall'; this.addLog('event', 'No movement for 5 s after impact: possible fall'); }
          else if (moving || sec - im.at > 12) { im.state = 'moving'; im.movedAt = sec; this.addLog('event', 'Wearer moving after impact'); }
        } else if (im.state === 'fall' && moving) { im.state = 'moving'; im.movedAt = sec; this.addLog('event', 'Wearer moving again after possible fall'); }
        else if (im.state === 'moving' && sec - im.movedAt > 15) this.impact = null;
      }
      if (s.sos) { this.sos = { at: sec }; this.fsrPresses++; this.addLog('event', 'Pressure pad: 3 presses within 3 s (manual SOS)'); }
      if (s.gps_fix) { this.lastFix = { lat: s.lat, lng: s.lng, at: now, sats: s.sats }; this.track.push([s.lat, s.lng]); if (this.track.length > 180) this.track.shift(); }

      // ---- risk candidates ----
      const qOk = ['hr', 'gsr', 'mpu'].filter(k => q[k] === 'good').length / 3;
      const cands = [{ level: 0, conf: clamp(0.55 + 0.4 * qOk, 0.05, 0.97), source: 'none', reasons: [] }];
      if (this.sos) cands.push({ level: 3, conf: 0.97, source: 'sos', bypass: true, reasons: ['Manual SOS: 3 presses within 3 s'] });
      if (this.impact) {
        const im = this.impact, rs = ['Impact ' + im.g.toFixed(1) + ' g'];
        if (im.state === 'fall') {
          const hrUp = hr != null && im.hr0 != null && hr - im.hr0 > 10;
          rs.push('No movement for ' + (sec - im.at) + ' s'); if (hrUp) rs.push('Heart rate up ' + Math.round(hr - im.hr0) + ' bpm');
          cands.push({ level: 2, conf: clamp(0.6 + (im.g >= 3.5 ? 0.15 : 0.05) + (q.mpu === 'good' ? 0.1 : 0) + (hrUp ? 0.1 : 0), 0, 0.96), source: 'fall', reasons: rs });
        } else if (im.state === 'watch') cands.push({ level: 1, conf: 0.5, source: 'fall', reasons: rs.concat('Checking for movement') });
        else cands.push({ level: 1, conf: 0.42, source: 'fall', reasons: rs.concat('Moving afterwards, probably a bump') });
      }
      if (this.stress != null && (this.highSecs >= 5 || this.elevSecs >= 10)) {
        const level = this.highSecs >= 5 ? 2 : 1, thr = level === 2 ? 80 : 55;
        const agree = parts.filter(x => x.k !== 'fsr' && x.d > 0.5).length / Math.max(1, parts.filter(x => x.k !== 'fsr').length);
        const phys = parts.filter(x => x.k !== 'fsr'), clean = phys.filter(x => !x.est && x.q === 'good').length / Math.max(1, phys.length);
        const rs = [];
        if (hr != null) rs.push('HR ' + Math.round(hr) + ' bpm, ' + (hr - this.base.hr >= 0 ? '+' : '') + Math.round(hr - this.base.hr) + ' vs baseline' + (hrEst ? ' (estimate)' : ''));
        if (gsr != null && this.base.gsrN >= N) rs.push('GSR ' + (gsr >= this.base.gsr ? '+' : '') + pct((gsr - this.base.gsr) / this.base.gsr) + ' vs baseline' + (gsrEst ? ' (estimate)' : ''));
        if (q.fsr === 'good' && s.fsr > 400) rs.push('Tight grip on the pad');
        if (this.act > 0.25) rs.push('Moving, so exertion is discounted');
        cands.push({ level, conf: clamp(0.22 + 0.25 * clamp((this.stress - thr) / 30) + 0.25 * agree + 0.2 * clean - 0.3 * this.act, 0.05, 0.96), source: 'stress', reasons: rs });
      }
      if (this.forced) cands.push(this.forced);
      if (this.snooze && sec < this.snooze.until) {
        for (const c of cands) if (c.level > 0 && !c.bypass && c.level <= this.snooze.level && (!this.snooze.source || c.source === this.snooze.source)) { c.level = 0; c.conf = 0.6; c.reasons = ['Wearer said they are okay; watching quietly']; }
      } else this.snooze = null;
      let best = cands.reduce((a, c) => (c.level > a.level || (c.level === a.level && c.conf > a.conf) ? c : a));
      best = Object.assign({}, best);
      if (best.level === 0 && !best.reasons.length) {
        if (q.hr !== 'good' && q.hr !== 'fair') best.reasons.push(q.hr === 'missing' ? 'No heart-rate sensor' : 'Heart-rate signal poor');
        if (q.gsr !== 'good') best.reasons.push(q.gsr === 'missing' ? 'GSR not connected' : 'GSR signal noisy');
        if (q.mpu !== 'good') best.reasons.push('No motion sensor, falls cannot be detected');
        if (!best.reasons.length) best.reasons.push('All readings near your baseline');
      }
      // hold a raised level briefly so it doesn't flicker
      if (best.level < this.risk.level && sec - this.levelSince < config.holdSeconds) best = Object.assign({}, this.risk, { held: true });
      // smooth confidence while the same situation continues, so the gate doesn't flicker
      if (!best.held && best.level === this.risk.level && best.source === this.risk.source && best.level > 0) best.conf = this.risk.conf * 0.8 + best.conf * 0.2;
      best.gated = best.level > 0 && !best.bypass && best.conf < config.gate;
      best.action = actionFor(best);
      if (best.level !== this.risk.level || best.action !== this.risk.action) {
        if (best.level !== this.risk.level) this.levelSince = sec;
        if (this.prev) this.addLog(best.level >= 2 ? 'alert' : 'decision', LEVELS[best.level] + ': ' + (best.reasons.join(', ') || 'back to normal'), best);
      }
      this.risk = best;
      this.manageCheckin(sec);

      // keep history for charts and export
      this.hist.push({ sec, hr, hrEst, gsr: q.gsr === 'missing' ? null : s.gsr, gsrPoor: q.gsr !== 'good', gsrRaw: s.gsr, fsrRaw: s.fsr, acc: s.ok.mpu ? Math.max(s.acc_peak_g, s.acc_g) : null, impact: s.impact || s.acc_peak_g > config.impactG, sos: s.sos, level: best.level });
      if (this.hist.length > 600) this.hist.shift();
      this.samples.push({ wall: new Date(), s, stress: this.stress, level: best.level, conf: best.conf });
      if (this.samples.length > 7200) this.samples.shift();
      this.prev = s;
      return this.snapshot(s, q, hr, hrEst, gsr, gsrEst, line);
    }

    manageCheckin(sec) {
      const r = this.risk, c = this.checkin;
      if (c) {
        if (c.variant === 'gentle' && r.level === 0) { this.addLog('decision', 'Readings back to normal, check-in closed'); this.checkin = null; this.note('closed', { text: 'Your readings have settled. I am still here if you want to talk.' }); return; }
        if (r.level > c.level) { this.checkin = null; }
        else if (c.deadline && sec >= c.deadline) {
          const waited = c.deadline - c.opened;
          if (c.variant === 'alert') { // stage 1 ran out: a second, louder stage before anyone is told
            this.checkin = { variant: 'final', level: c.level, source: c.source, origin: c.origin || c.source, gated: false, conf: c.conf, opened: sec, started: c.opened, deadline: sec + config.finalCountdown, reasons: c.reasons };
            this.addLog('alert', 'No reply in ' + waited + ' s: final countdown, contacts alerted in ' + config.finalCountdown + ' s unless cancelled', { level: c.level, conf: c.conf, action: '' });
            this.note('open', { variant: 'final', source: c.source, level: c.level });
            return;
          }
          const to = c.variant === 'final' ? 3 : c.gated ? c.level : Math.min(3, c.level + 1);
          const why = c.variant === 'final' ? 'No reply to two check-ins (' + (sec - (c.started || c.opened)) + ' s)' : 'No reply to check-in within ' + waited + ' s';
          this.forced = { level: to, conf: 0.9, source: 'noreply', origin: c.origin || c.source, bypass: true, reasons: [why].concat((c.reasons || []).slice(0, 2)) };
          this.addLog('alert', why + ', escalating to ' + LEVELS[to], { level: to, conf: 0.9, action: '' });
          this.checkin = null; return;
        } else return;
      }
      if (r.level >= 1 && !this.checkin) {
        const variant = r.level === 3 ? 'emergency' : r.level === 2 && !r.gated ? 'alert' : 'gentle';
        const t = variant === 'emergency' ? null : variant === 'alert' ? config.alertTimeout : config.gentleTimeout;
        this.checkin = { variant, level: r.level, source: r.source, origin: r.origin || r.source, gated: r.gated, conf: r.conf, opened: sec, deadline: t ? sec + t : null, reasons: r.reasons.slice() };
        const why = variant === 'emergency' ? 'emergency workflow started' : r.gated ? 'confidence ' + pct(r.conf) + ' is below the ' + pct(config.gate) + ' gate, so asking before alerting' : variant === 'alert' ? 'high risk at ' + pct(r.conf) + ' confidence' : 'elevated reading, wellness check-in';
        this.addLog('decision', 'Check-in opened: ' + why, r);
        this.note('open', { variant, source: r.source, origin: r.origin || r.source, level: r.level, reasons: r.reasons.slice() });
        if (variant === 'emergency') { this.emergency = { at: sec, origin: r.origin || r.source, reasons: r.reasons.slice() }; this.note('emergency', this.emergency); }
      }
    }

    respond(answer, secs) {
      const sec = this.sec, lvl = Math.max(this.risk.level, this.checkin ? this.checkin.level : 0);
      if (answer === 'help') {
        this.addLog('user', 'Wearer: "I need help"');
        this.forced = { level: 3, conf: 0.95, source: 'user', bypass: true, reasons: ['Wearer asked for help'] };
        this.checkin = null; this.levelSince = -99; return true;
      }
      const c = this.checkin, src = c ? (c.source === 'noreply' ? c.origin : c.source) : this.risk.source;
      if (answer === 'breathe') {
        // starting the breathing coach answers a stress check-in; anything else still needs "I'm okay"
        this.addLog('user', 'Wearer started a breathing session');
        if (c && c.source !== 'stress') return false;
        this.snooze = { level: Math.min(2, Math.max(1, lvl)), source: 'stress', until: sec + (secs || 60) + 60 };
        if (c) { this.checkin = null; this.levelSince = -99; this.addLog('decision', 'Stress check-in answered with breathing. Stress alerts quiet until the session ends'); }
        return true;
      }
      this.addLog('user', answer === 'cancel' ? 'Wearer cancelled the emergency (false alarm)' : 'Wearer: "I\'m okay"');
      if (this.emergency) { this.note('cancelled', { after: sec - this.emergency.at }); this.emergency = null; }
      this.snooze = { level: Math.min(2, Math.max(1, lvl)), source: !src || src === 'none' ? null : src, /* a cancelled SOS quiets nothing else */ until: sec + config.snoozeSeconds };
      if (this.impact && this.impact.state !== 'moving') this.impact = null;
      this.forced = null; this.sos = null; this.checkin = null; this.levelSince = -99;
      this.addLog('decision', 'De-escalated. Quiet for ' + config.snoozeSeconds / 60 + ' min unless things get worse or SOS is pressed');
      return true;
    }

    stressTrend() {
      const w = this.stressHist.slice(-60);
      if (w.length < 10) return { slope: 0, label: 'collecting' };
      const xm = mean(w.map(p => p.sec)), ym = mean(w.map(p => p.v));
      let num = 0, den = 0; for (const p of w) { num += (p.sec - xm) * (p.v - ym); den += (p.sec - xm) ** 2; }
      const slope = den ? num / den * 60 : 0; // points per minute
      return { slope, label: slope > 3 ? 'rising' : slope < -3 ? 'falling' : 'steady' };
    }

    snapshot(s, q, hr, hrEst, gsr, gsrEst, line) {
      return { s, q, hr, hrEst, gsr, gsrEst, line, act: this.act, stress: this.stress, stressLevel: stressLevel(this.stress), trend: this.stressTrend(),
        calib: { hr: this.base.hrN, gsr: this.base.gsrN, need: config.calibration }, base: this.base, risk: this.risk, checkin: this.checkin, impact: this.impact, sec: this.sec };
    }

    csv() {
      const head = ['time', 't_ms', 'hr', 'finger', 'ir', 'gsr', 'fsr', 'fsr_peak', 'acc_g', 'acc_peak_g', 'gyro_dps', 'impact', 'sos', 'gps_fix', 'lat', 'lng', 'sats', 'ok_ppg', 'ok_mpu', 'ok_oled', 'seq', 'impact_count', 'sos_count', 'stress_index', 'risk', 'confidence'];
      const rows = this.samples.map(x => { const s = x.s; return [x.wall.toLocaleString(), s.t, s.hr, s.finger, s.ir, s.gsr, s.fsr, s.fsr_peak, s.acc_g, s.acc_peak_g, s.gyro_dps, s.impact, s.sos, s.gps_fix, s.lat, s.lng, s.sats, s.ok.ppg, s.ok.mpu, s.ok.oled, s.seq ?? '', s.impact_count ?? '', s.sos_count ?? '', x.stress == null ? '' : x.stress.toFixed(1), LEVELS[x.level], x.conf.toFixed(2)].map(v => /[",]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(','); });
      return head.join(',') + '\n' + rows.join('\n');
    }
  }
  H.LEVELS = LEVELS; H.Engine = Engine; H.stressLevel = stressLevel;
})(window.Harmony);
