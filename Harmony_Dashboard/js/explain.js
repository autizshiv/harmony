/* Harmony explanations and the companion's stress check-in ("nudge").
   Research on smartwatch-triggered chatbots found generic "take a deep breath" prompts frustrate people,
   and experts asked for check-ins that say WHY they fire, use careful wording, and are capped.
   So: say which readings moved, check the wearer is still (not exercising), cap how often, and
   offer the breathing coach as one choice. Pure functions, no DOM. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const L = {
    en: { hr: 'heart rate {v} bpm, {d} above your usual', gsr: 'skin response up {p}%', idx: 'Stress Index {s} and rising', and: ', and ', sep: ', ', end: '.',
      still: "You're sitting still, so it's probably not exercise.",
      nudge: 'I noticed your stress going up: {why}{end} {still}I could be wrong. Want to take a one-minute breather with me?',
      gentle: 'Your readings look a bit elevated: {why}{end} How are you feeling right now?' },
    hi: { hr: 'धड़कन {v} bpm, आपके सामान्य से {d} ज़्यादा', gsr: 'त्वचा की प्रतिक्रिया {p}% ऊपर', idx: 'Stress Index {s} और बढ़ रहा है', and: ', और ', sep: ', ', end: '।',
      still: 'आप एक जगह बैठे हैं, तो यह शायद कसरत की वजह से नहीं है।',
      nudge: 'मुझे लगा आपका तनाव बढ़ रहा है: {why}{end} {still}हो सकता है मैं गलत हूँ। मेरे साथ एक मिनट साँस का अभ्यास करें?',
      gentle: 'आपकी रीडिंग थोड़ी बढ़ी हुई है: {why}{end} अभी आप कैसा महसूस कर रहे हैं?' },
    mr: { hr: 'हृदयाचे ठोके {v} bpm, नेहमीपेक्षा {d} जास्त', gsr: 'त्वचेचा प्रतिसाद {p}% जास्त', idx: 'Stress Index {s} आणि वाढतोय', and: ', आणि ', sep: ', ', end: '.',
      still: 'तुम्ही एका जागी आहात, म्हणून हे बहुधा व्यायामामुळे नाही.',
      nudge: 'तुमचा ताण वाढतोय असं दिसतंय: {why}{end} {still}माझं चुकतही असेल. माझ्यासोबत एक मिनिट श्वासाचा व्यायाम करूया का?',
      gentle: 'तुमचे रीडिंग थोडे वाढलेले आहे: {why}{end} आत्ता तुम्हाला कसे वाटत आहे?' }
  };
  const fill = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
  const join = (parts, l) => parts.length < 2 ? parts.join('') : parts.slice(0, -1).join(l.sep) + l.and + parts[parts.length - 1];

  // Which readings moved, in plain words. x is an engine snapshot.
  function reasons(x, lang) {
    const l = L[lang] || L.en, out = [], need = (x.calib && x.calib.need) || 20, b = x.base || {};
    const gsrUp = !(H.config && H.config.gsrRisesWithArousal === false);
    if (x.hr != null && b.hrN >= need) { const d = Math.round(x.hr - b.hr); if (d >= 8) out.push(fill(l.hr, { v: Math.round(x.hr), d })); }
    if (x.gsr != null && b.gsrN >= need && b.gsr > 0) { const p = Math.round(100 * (x.gsr - b.gsr) / b.gsr) * (gsrUp ? 1 : -1); if (p >= 15) out.push(fill(l.gsr, { p })); }
    if (!out.length && x.stress != null) out.push(fill(l.idx, { s: Math.round(x.stress) }));
    return out;
  }
  const still = x => x.act != null && x.act < 0.2;

  function text(kind, x, lang) {
    const l = L[lang] || L.en, why = reasons(x, lang);
    return fill(l[kind], { why: join(why, l), end: l.end, still: kind === 'nudge' && still(x) ? l.still + ' ' : '' });
  }

  // Should the companion check in now? st: { history: [ms...], lastBreath: ms, busy: bool }
  const NUDGE = { min: 40, max: 55, gapMs: 10 * 60e3, perHour: 3, afterBreathMs: 10 * 60e3 };
  function shouldNudge(x, st, now) {
    if (!x || x.stress == null || !x.risk || x.risk.level > 0 || x.checkin || (st && st.busy)) return null;
    const need = (x.calib && x.calib.need) || 20;
    if (!x.calib || (x.calib.hr < need && x.calib.gsr < need)) return null;
    if (x.stress < NUDGE.min || x.stress >= NUDGE.max) return null; // above this the engine's own check-in takes over
    if (!x.trend || x.trend.label !== 'rising') return null;
    if (!still(x)) return null; // JITAI receptivity: don't interrupt someone who is walking or exercising
    const h = (st && st.history) || [];
    if (h.length && now - h[h.length - 1] < NUDGE.gapMs) return null;
    if (h.filter(t => now - t < 3600e3).length >= NUDGE.perHour) return null;
    if (st && st.lastBreath && now - st.lastBreath < NUDGE.afterBreathMs) return null;
    return { stress: Math.round(x.stress), reasons: reasons(x, 'en') };
  }

  H.Explain = { reasons, text, shouldNudge, NUDGE };
})(window.Harmony);
