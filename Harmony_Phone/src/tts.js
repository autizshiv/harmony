// The phone's own voice, standing in for the browser's speechSynthesis.
// Android's WebView has no speechSynthesis at all, so without this Bao's replies stayed text-only
// whenever the natural voice (ElevenLabs or Gemini) was not set up or failed. On iPhone the native
// voice also plays with the ring switch on silent. voice.js uses it through the normal browser API.

export function makeSynthesis(plugin) {
  let voices = [], speaking = false, current = null;
  const load = () => plugin.getSupportedVoices()
    .then(r => {
      voices = ((r && r.voices) || []).map((v, i) => ({
        name: v.name, lang: String(v.lang || '').replace('_', '-'), voiceURI: v.voiceURI || v.name,
        default: !!v.default, localService: v.localService !== false, _index: i
      }));
      if (typeof synth.onvoiceschanged === 'function') { try { synth.onvoiceschanged(); } catch (e) { /* ignore */ } }
    })
    .catch(() => {});

  class Utterance {
    constructor(text) { this.text = String(text || ''); this.lang = ''; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null; this.onend = null; this.onerror = null; this.onstart = null; }
  }

  const fire = (u, name, extra) => {
    if (name !== 'start') { if (u._done) return; u._done = true; } // each utterance ends once
    const f = u && u['on' + name]; if (typeof f === 'function') { try { f(Object.assign({ type: name, utterance: u }, extra || {})); } catch (e) { /* ignore */ } }
  };

  const synth = {
    onvoiceschanged: null,
    get speaking() { return speaking; },
    get pending() { return false; },
    get paused() { return false; },
    getVoices: () => voices.slice(),
    speak(u) {
      current = u; speaking = true;
      fire(u, 'start');
      const opts = {
        text: u.text,
        lang: u.voice ? u.voice.lang : (u.lang || 'en-IN'),
        rate: Math.min(2, Math.max(0.5, Number(u.rate) || 1)),
        pitch: Math.min(2, Math.max(0.5, Number(u.pitch) || 1)),
        volume: Math.min(1, Math.max(0, u.volume == null ? 1 : Number(u.volume))),
        voice: u.voice && Number.isInteger(u.voice._index) ? u.voice._index : -1,
        category: 'playback', // iPhone: heard even with the ring switch on silent
        queueStrategy: 0
      };
      plugin.speak(opts).then(
        () => { if (current === u) { speaking = false; current = null; } fire(u, 'end'); },
        err => { if (current === u) { speaking = false; current = null; } fire(u, 'error', { error: (err && err.message) || 'synthesis-failed' }); }
      );
    },
    cancel() {
      const u = current; current = null; speaking = false;
      plugin.stop().catch(() => {});
      if (u) fire(u, 'end');
    },
    pause() {}, resume() {},
    addEventListener(name, f) { if (name === 'voiceschanged') synth.onvoiceschanged = f; },
    removeEventListener() {}
  };
  load();
  return { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance, reload: load };
}
