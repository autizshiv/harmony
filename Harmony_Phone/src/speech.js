// The phone's own speech recogniser (Google on Android, Apple on iPhone) dressed up as the browser's
// SpeechRecognition, so the companion's existing 'web' listening code works unchanged and needs no API key.
// Events match what voice.js uses: onstart, onresult (resultIndex + results[i].isFinal / [0].transcript),
// onerror({error}), onend. Errors that mean "this phone can't do it" are reported as 'service', which makes
// voice.js fall back to recording + Gemini/ElevenLabs if a key is set.
export function makeSpeechClass(plugin, opts = {}) {
  const QUIET_MS = opts.quietMs || 1500, FIRST_MS = opts.firstMs || 8000, MAX_MS = opts.maxMs || 15000, SETTLE_MS = opts.settleMs || 700;
  let busy = null; // only one recogniser at a time

  return class NativeSpeechRecognition {
    constructor() {
      this.lang = 'en-IN'; this.interimResults = true; this.continuous = false; this.maxAlternatives = 1;
      this.onstart = null; this.onresult = null; this.onerror = null; this.onend = null;
      this._text = ''; this._ended = false; this._timers = []; this._subs = [];
    }
    _emitResult(text, final) {
      if (!this.onresult) return;
      const alt = { transcript: text, confidence: 1 };
      const res = Object.assign([alt], { isFinal: final, length: 1 });
      this.onresult({ resultIndex: 0, results: Object.assign([res], { length: 1 }) });
    }
    _clear() { this._timers.forEach(clearTimeout); this._timers = []; }
    _arm() {
      this._clear();
      this._timers.push(setTimeout(() => this.stop(), this._text ? QUIET_MS : FIRST_MS));
      this._timers.push(setTimeout(() => this.stop(), Math.max(0, MAX_MS - (Date.now() - this._t0))));
    }
    async _finish(error) {
      if (this._ended) return; this._ended = true; this._clear();
      this._subs.forEach(s => { try { s.remove(); } catch (e) { /* gone */ } }); this._subs = [];
      if (busy === this) busy = null;
      const t = this._text.trim();
      if (error) { if (this.onerror) this.onerror({ error }); }
      else if (t) this._emitResult(t, true);
      else if (this.onerror) this.onerror({ error: 'no-speech' });
      if (this.onend) this.onend();
    }
    async start() {
      if (busy) throw new Error('InvalidStateError');
      busy = this; this._t0 = Date.now();
      try {
        const av = await plugin.available();
        if (!av || !av.available) return this._finish('service-not-allowed');
        let p = await plugin.checkPermissions();
        if (p.speechRecognition !== 'granted') p = await plugin.requestPermissions();
        if (p.speechRecognition !== 'granted') return this._finish('not-allowed');
        this._subs.push(await plugin.addListener('partialResults', d => {
          const m = d && d.matches && d.matches[0];
          if (m && !this._ended) { this._text = m; this._emitResult(m, false); this._arm(); }
        }));
        this._subs.push(await plugin.addListener('listeningState', d => {
          // Android stops by itself at the end of speech; the last words arrive just after.
          if (d && d.status === 'stopped' && !this._ended) setTimeout(() => this._finish(), SETTLE_MS);
        }));
        await plugin.start({ language: this.lang, maxResults: 1, partialResults: true, popup: false });
        if (this.onstart) this.onstart();
        this._arm();
      } catch (e) {
        const m = String((e && e.message) || e);
        this._finish(/permission|denied|not authori/i.test(m) ? 'not-allowed' : /no match|didn.t understand|no speech/i.test(m) ? 'no-speech'
          : /microphone|audio/i.test(m) ? 'audio-capture' : 'language-not-supported');
      }
    }
    async stop() {
      if (this._ended) return;
      this._clear();
      try { await plugin.stop(); } catch (e) { /* already stopped */ }
      setTimeout(() => this._finish(), SETTLE_MS);
    }
    abort() { try { plugin.stop(); } catch (e) { /* ignore */ } this._finish('aborted'); }
  };
}
