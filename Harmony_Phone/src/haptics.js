// navigator.vibrate(pattern) on top of the Haptics plugin: [on, off, on, ...] in milliseconds.
// Short pulses (under 60 ms) become a crisp tap; longer ones a real vibration of that length.
export function vibratePattern(haptics, pattern, sleep = ms => new Promise(r => setTimeout(r, ms))) {
  const p = Array.isArray(pattern) ? pattern.slice(0, 20) : [Number(pattern) || 0];
  return (async () => {
    for (let i = 0; i < p.length; i++) {
      const ms = Math.max(0, Math.min(5000, Number(p[i]) || 0));
      if (i % 2 === 0 && ms > 0) {
        try { if (ms < 60) await haptics.impact({ style: 'MEDIUM' }); else await haptics.vibrate({ duration: ms }); } catch (e) { /* no motor */ }
      }
      if (ms > 0) await sleep(ms);
    }
  })();
}
