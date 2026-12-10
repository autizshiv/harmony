/* Harmony breathing coach: paced breathing at six breaths a minute (4 s in, 6 s out),
   with heart rate, skin response and Stress Index compared before and after.
   HRV-biofeedback and vibration-paced breathing studies use about 6 breaths/min.
   This is a wellness exercise, not a treatment. Pure functions, no DOM. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const PACE = Object.freeze({ inhale: 4, exhale: 6 });
  const CYCLE = PACE.inhale + PACE.exhale;

  // Where in the breath we are, t seconds after the start.
  function phaseAt(t) {
    t = Math.max(0, t);
    const breath = Math.floor(t / CYCLE), r = t - breath * CYCLE, inhale = r < PACE.inhale;
    const len = inhale ? PACE.inhale : PACE.exhale, into = inhale ? r : r - PACE.inhale;
    return { phase: inhale ? 'in' : 'out', p: into / len, left: Math.ceil(len - into), breath: breath + 1 };
  }

  // Average readings over the last `secs` seconds of the engine's history (estimates and gaps left out).
  function snapshot(engine, secs) {
    const from = engine.sec - (secs || 15);
    const avg = a => a.length ? a.reduce((p, c) => p + c, 0) / a.length : null;
    const h = engine.hist.filter(x => x.sec > from);
    return {
      hr: avg(h.filter(x => x.hr != null && !x.hrEst).map(x => x.hr)),
      gsr: avg(h.filter(x => x.gsr != null && !x.gsrPoor).map(x => x.gsr)),
      stress: avg(engine.stressHist.filter(x => x.sec > from).map(x => x.v))
    };
  }

  const L = {
    en: { hr: 'Heart rate {a} → {b} bpm', stress: 'Stress Index {a} → {b}', none: 'No readings to compare this time.', sep: ' · ' },
    hi: { hr: 'धड़कन {a} → {b} bpm', stress: 'Stress Index {a} → {b}', none: 'इस बार तुलना के लिए रीडिंग नहीं मिली।', sep: ' · ' },
    mr: { hr: 'हृदयाचे ठोके {a} → {b} bpm', stress: 'Stress Index {a} → {b}', none: 'या वेळी तुलना करण्यासाठी रीडिंग मिळाले नाही.', sep: ' · ' }
  };
  const r = v => (v == null ? null : Math.round(v));
  // One session record, ready to store and to read out.
  function summarize(before, after, secs, at) {
    const d = (a, b) => (a == null || b == null ? null : Math.round((b - a) * 10) / 10);
    return { at: at || Date.now(), secs, hr: [r(before.hr), r(after.hr)], stress: [r(before.stress), r(after.stress)], gsr: [r(before.gsr), r(after.gsr)], dHr: d(before.hr, after.hr), dStress: d(before.stress, after.stress) };
  }
  function resultText(s, lang) {
    const l = L[lang] || L.en, out = [];
    if (s.hr[0] != null && s.hr[1] != null) out.push(l.hr.replace('{a}', s.hr[0]).replace('{b}', s.hr[1]));
    if (s.stress[0] != null && s.stress[1] != null) out.push(l.stress.replace('{a}', s.stress[0]).replace('{b}', s.stress[1]));
    return out.length ? out.join(l.sep) : l.none;
  }
  function csv(list) {
    const head = 'time,seconds,hr_before,hr_after,stress_before,stress_after,gsr_before,gsr_after';
    return head + '\n' + list.map(s => [new Date(s.at).toLocaleString(), s.secs, s.hr[0], s.hr[1], s.stress[0], s.stress[1], s.gsr[0], s.gsr[1]].map(v => (v == null ? '' : /[",]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(',')).join('\n');
  }

  H.Coach = { PACE, CYCLE, phaseAt, snapshot, summarize, resultText, csv };
})(window.Harmony);
