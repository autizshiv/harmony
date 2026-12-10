'use strict';
// Escalation timing in the decision engine: ask, then a louder final countdown, then contacts.
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const base = o => Object.assign({ t: 0, hr: 72, finger: true, ir: 90000, gsr: 1750, fsr: 40, fsr_peak: 40, acc_g: 1.0, acc_peak_g: 1.02, gyro_dps: 3, impact: false, sos: false, gps_fix: true, lat: 18.4636, lng: 73.8682, sats: 7, ok: { ppg: true, mpu: true, oled: true } }, o || {});
function setup() {
  const H = load('engine.js');
  const e = new H.Engine();
  for (let i = 0; i < 25; i++) e.process(base());
  e.notes.length = 0;
  return { H, e };
}
const run = (e, n, o) => { for (let i = 0; i < n; i++) e.process(base(o)); };
const fall = e => { e.process(base({ acc_peak_g: 3.2, impact: true, gyro_dps: 80 })); run(e, 6, { gyro_dps: 2 }); };

test('fall: stage 1 check-in, then final countdown, then emergency', () => {
  const { H, e } = setup();
  fall(e);
  assert.strictEqual(e.checkin.variant, 'alert');
  assert.strictEqual(e.checkin.source, 'fall');
  run(e, H.config.alertTimeout, { gyro_dps: 2 });
  assert.strictEqual(e.checkin.variant, 'final', 'stage 2 after the first timeout');
  assert.ok(e.notes.some(n => n.type === 'open' && n.variant === 'final'));
  assert.ok(!e.notes.some(n => n.type === 'emergency'), 'nobody alerted yet');
  run(e, H.config.finalCountdown, { gyro_dps: 2 });
  run(e, 1, { gyro_dps: 2 });
  assert.strictEqual(e.checkin.variant, 'emergency');
  const em = e.notes.find(n => n.type === 'emergency');
  assert.ok(em, 'emergency note for the alert sender');
  assert.strictEqual(em.origin, 'fall');
  assert.match(em.reasons[0], /No reply to two check-ins/);
});

test("\"I'm okay\" during the final countdown stops it", () => {
  const { H, e } = setup();
  fall(e);
  run(e, H.config.alertTimeout, { gyro_dps: 2 });
  assert.strictEqual(e.checkin.variant, 'final');
  e.respond('ok');
  assert.strictEqual(e.checkin, null);
  run(e, H.config.finalCountdown + 5, { gyro_dps: 30 });
  assert.ok(!e.notes.some(n => n.type === 'emergency'));
});

test('SOS skips the countdown', () => {
  const { e } = setup();
  e.process(base({ sos: true, fsr: 3000 }));
  assert.strictEqual(e.checkin.variant, 'emergency');
  assert.strictEqual(e.notes.find(n => n.type === 'emergency').origin, 'sos');
});

test('cancelling an emergency leaves a note so family can be told', () => {
  const { e } = setup();
  e.process(base({ sos: true, fsr: 3000 }));
  e.respond('cancel');
  assert.ok(e.notes.some(n => n.type === 'cancelled'));
  assert.strictEqual(e.emergency, null);
});

test("\"I'm okay\" to a stress check-in does not hide a fall", () => {
  const { e } = setup();
  e.checkin = { variant: 'gentle', level: 1, source: 'stress', opened: e.sec, deadline: e.sec + 45, reasons: [] };
  e.risk = Object.assign({}, e.risk, { level: 1, source: 'stress' });
  e.respond('ok');
  assert.strictEqual(e.snooze.source, 'stress');
  fall(e);
  assert.ok(e.checkin && e.checkin.source === 'fall', 'fall still checks in');
});

test('breathing answers a stress check-in but not a fall', () => {
  const { e } = setup();
  e.checkin = { variant: 'gentle', level: 1, source: 'stress', opened: e.sec, deadline: e.sec + 45, reasons: [] };
  assert.strictEqual(e.respond('breathe', 60), true);
  assert.strictEqual(e.checkin, null);
  const f = setup().e; fall(f);
  assert.strictEqual(f.respond('breathe', 60), false);
  assert.strictEqual(f.checkin.source, 'fall');
});

test('last GPS fix is kept for alerts', () => {
  const { e } = setup();
  assert.strictEqual(e.lastFix.lat, 18.4636);
  assert.ok(e.lastFix.at > 0);
});

test('cancelling a false SOS does not hide a fall right after', () => {
  const { e } = setup();
  e.process(base({ sos: true, fsr: 3000 }));
  e.respond('cancel');
  run(e, 3);
  fall(e);
  assert.ok(e.checkin && e.checkin.source === 'fall');
});
