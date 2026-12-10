'use strict';
// Breathing coach pacing and the explained stress check-in.
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const H = load('engine.js', 'explain.js', 'coach.js');

const snap = o => Object.assign({ stress: 47, hr: 96, gsr: 2275, act: 0.05, trend: { label: 'rising', slope: 8 }, risk: { level: 0 }, checkin: null,
  base: { hr: 78, hrN: 20, gsr: 1750, gsrN: 20 }, calib: { hr: 20, gsr: 20, need: 20 } }, o || {});

test('pacing is six breaths a minute: 4 s in, 6 s out', () => {
  assert.strictEqual(60 / H.Coach.CYCLE, 6);
  assert.strictEqual(H.Coach.phaseAt(0).phase, 'in');
  assert.strictEqual(H.Coach.phaseAt(3.9).phase, 'in');
  assert.strictEqual(H.Coach.phaseAt(4).phase, 'out');
  assert.strictEqual(H.Coach.phaseAt(9.9).phase, 'out');
  const p = H.Coach.phaseAt(12); assert.strictEqual(p.phase, 'in'); assert.strictEqual(p.breath, 2); assert.ok(Math.abs(p.p - 0.5) < 1e-9);
});

test('before/after summary and its text in three languages', () => {
  const s = H.Coach.summarize({ hr: 92.4, stress: 61.2, gsr: 2200 }, { hr: 85.1, stress: 49.6, gsr: 2010 }, 60, 1);
  assert.deepStrictEqual([...s.hr], [92, 85]);
  assert.strictEqual(s.dHr, -7.3);
  assert.strictEqual(H.Coach.resultText(s, 'en'), 'Heart rate 92 → 85 bpm · Stress Index 61 → 50');
  assert.match(H.Coach.resultText(s, 'hi'), /^धड़कन 92 → 85 bpm/);
  assert.match(H.Coach.resultText(s, 'mr'), /^हृदयाचे ठोके 92 → 85 bpm/);
  assert.match(H.Coach.resultText(H.Coach.summarize({}, {}, 60), 'en'), /No readings/);
  assert.match(H.Coach.csv([s]), /^time,seconds,hr_before/);
});

test('snapshot averages clean readings only', () => {
  const e = { sec: 30, hist: [{ sec: 10, hr: 200 }, { sec: 20, hr: 80 }, { sec: 25, hr: 90 }, { sec: 26, hr: 150, hrEst: true }], stressHist: [{ sec: 21, v: 40 }, { sec: 29, v: 50 }] };
  const s = H.Coach.snapshot(e, 15);
  assert.strictEqual(s.hr, 85); assert.strictEqual(s.stress, 45); assert.strictEqual(s.gsr, null);
});

test('explanation names the readings that moved', () => {
  const x = snap();
  assert.strictEqual(H.Explain.text('nudge', x, 'en'), "I noticed your stress going up: heart rate 96 bpm, 18 above your usual, and skin response up 30%. You're sitting still, so it's probably not exercise. I could be wrong. Want to take a one-minute breather with me?");
  assert.match(H.Explain.text('nudge', x, 'hi'), /धड़कन 96 bpm, आपके सामान्य से 18 ज़्यादा, और त्वचा की प्रतिक्रिया 30% ऊपर/);
  assert.match(H.Explain.text('nudge', x, 'mr'), /हृदयाचे ठोके 96 bpm, नेहमीपेक्षा 18 जास्त, आणि त्वचेचा प्रतिसाद 30% जास्त/);
  assert.strictEqual(H.Explain.text('gentle', snap({ hr: 80, act: 0.5 }), 'en'), 'Your readings look a bit elevated: skin response up 30%. How are you feeling right now?');
  assert.match(H.Explain.text('gentle', snap({ hr: 80, gsr: 1760 }), 'en'), /Stress Index 47 and rising/);
});

test('nudge fires only when rising, still, below the check-in level, and not too often', () => {
  const now = 10 * 3600e3;
  assert.ok(H.Explain.shouldNudge(snap(), {}, now));
  assert.strictEqual(H.Explain.shouldNudge(snap({ act: 0.5 }), {}, now), null, 'moving');
  assert.strictEqual(H.Explain.shouldNudge(snap({ trend: { label: 'steady' } }), {}, now), null, 'not rising');
  assert.strictEqual(H.Explain.shouldNudge(snap({ stress: 30 }), {}, now), null, 'too low');
  assert.strictEqual(H.Explain.shouldNudge(snap({ stress: 60 }), {}, now), null, 'engine check-in territory');
  assert.strictEqual(H.Explain.shouldNudge(snap({ checkin: {} }), {}, now), null, 'check-in open');
  assert.strictEqual(H.Explain.shouldNudge(snap(), { history: [now - 5 * 60e3] }, now), null, '10 min gap');
  assert.strictEqual(H.Explain.shouldNudge(snap(), { history: [now - 50 * 60e3, now - 35 * 60e3, now - 20 * 60e3] }, now), null, '3 per hour');
  assert.strictEqual(H.Explain.shouldNudge(snap(), { lastBreath: now - 60e3 }, now), null, 'just breathed');
  assert.strictEqual(H.Explain.shouldNudge(snap({ calib: { hr: 3, gsr: 3, need: 20 } }), {}, now), null, 'still calibrating');
  assert.strictEqual(H.Explain.shouldNudge(snap(), { busy: true }, now), null, 'busy');
});
