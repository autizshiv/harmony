'use strict';
// Manual check against the real Gemini API. Key comes ONLY from the environment: GEMINI_KEY=... node tests/live-brain.js
const { load } = require('./load');
const H = load({ window: { fetch } }, 'store.js', 'brain.js');
const key = process.env.GEMINI_KEY; if (!key) { console.log('Set GEMINI_KEY to run.'); process.exit(0); }
const msgs = process.argv.slice(2).length ? process.argv.slice(2) : ['aaj mood off hai yaar'];
(async () => {
  for (const m of msgs) {
    const sys = H.Brain.systemPrompt({ profile: H.Store.profile(), lang: 'en', snap: { stress: 48, stressLevel: 'MODERATE', trend: { label: 'steady' }, hrEst: 84, risk: { level: 0, reasons: [] }, checkin: null } });
    const t0 = Date.now();
    try { const r = await H.Brain.ask({ key, history: [{ role: 'user', text: m }], system: sys }); console.log(JSON.stringify({ m, ...r, ms: Date.now() - t0 })); }
    catch (e) { console.log('ERR', m, e.code, String(e.message).slice(0, 200)); }
  }
})();
