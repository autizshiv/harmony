/* Harmony companion voice: speech-to-text (browser speech service, or a recorded clip written down by
   Gemini) and text-to-speech (Gemini natural voice when a key is set, browser voice otherwise). */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const TTS_MODEL = 'gemini-2.5-flash-preview-tts';
  const URL = 'https://generativelanguage.googleapis.com/v1beta/models/' + TTS_MODEL + ':generateContent';
  const VOICES = ['Leda', 'Puck', 'Kore', 'Aoede', 'Zephyr'];
  const LOCALE = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
  const listeners = [];
  let ttsOffUntil = 0, ctx = null, source = null, gen = 0, speaking = false;

  const setSpeaking = on => { if (on !== speaking) { speaking = on; listeners.forEach(f => { try { f(on); } catch (e) { /* ignore */ } }); } };
  const onSpeaking = cb => listeners.push(cb);
  // Two ways to hear the person:
  //  'web'    the browser's own speech service. Only Google Chrome and Edge have a working one: Safari needs
  //           Siri turned on, and Brave and other Chromium browsers expose it but it always fails ("network").
  //  'record' record a short clip and let Gemini, with the person's own key, write down what was said.
  //           Used in the Harmony app (Electron has no speech service), in other browsers when a key is set,
  //           and whenever the browser's service fails.
  const inApp = () => !!window.harmonyApp;
  const nav = () => window.navigator || {};
  const canRecord = () => { const n = nav(); return !!(window.MediaRecorder && n.mediaDevices && n.mediaDevices.getUserMedia); };
  const WebSpeech = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  const webSpeechReliable = () => {
    const n = nav(), brands = ((n.userAgentData && n.userAgentData.brands) || []).map(b => b.brand).join(' ');
    return /Google Chrome|Microsoft Edge/.test(brands) && !n.brave;
  };
  let webSpeechBroken = false; // set once the browser's service fails; later taps go straight to recording
  // The phone app supplies the phone's own recogniser as SpeechRecognition (no key needed).
  const nativeSpeech = () => !!(window.harmonyApp && window.harmonyApp.nativeSpeech && WebSpeech());
  const supportsListening = () => canRecord() || ((!inApp() || nativeSpeech()) && !!WebSpeech());
  function mode(key) {
    if (inApp()) return nativeSpeech() && !webSpeechBroken ? 'web' : canRecord() ? 'record' : 'none';
    if (!WebSpeech() || webSpeechBroken) return canRecord() ? 'record' : 'none';
    if (key && canRecord() && !webSpeechReliable()) return 'record';
    return 'web';
  }

  function pcm16ToFloat(b64) {
    const bin = window.atob(b64), n = bin.length >> 1, out = new Float32Array(n);
    for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 0x8000) v -= 0x10000; out[i] = v / 32768; }
    return out;
  }

  function trimForSpeech(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= 600) return t;
    const cut = t.slice(0, 600), i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('। '));
    return i > 0 ? cut.slice(0, i + 1) : cut;
  }

  function stop() {
    gen++;
    if (source) { try { source.stop(); } catch (e) { /* already stopped */ } source = null; }
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
    setSpeaking(false);
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const DEVANAGARI = /[\u0900-\u097F]/;
  // Which browser voice can read this text. A Hindi or Marathi reply needs a voice that reads Devanagari:
  // an English voice stays silent on it, which is why some replies used to be shown but not spoken.
  function pickVoice(text, lang) {
    const ss = window.speechSynthesis;
    let voices = []; try { voices = (ss && ss.getVoices()) || []; } catch (e) { /* none yet */ }
    const wants = DEVANAGARI.test(text) ? (lang === 'mr' ? ['mr-IN', 'hi-IN'] : ['hi-IN', 'mr-IN']) : [LOCALE[lang] || 'en-IN', 'en-IN', 'en-GB', 'en-US'];
    for (const loc of wants) {
      const v = voices.find(x => x.lang && x.lang.replace('_', '-') === loc) || voices.find(x => x.lang && x.lang.slice(0, 2) === loc.slice(0, 2) && loc.slice(0, 2) !== 'en');
      if (v) return { loc: v.lang.replace('_', '-'), voice: v };
    }
    return { loc: wants[0], voice: null };
  }
  // Chrome cuts off long utterances (about 15 s), so speak sentence by sentence.
  function chunks(text) {
    const parts = String(text).match(/[^.!?\u0964]+[.!?\u0964]*\s*/g) || [text], out = [];
    for (const p of parts) { if (out.length && (out[out.length - 1] + p).length < 180) out[out.length - 1] += p; else out.push(p); }
    return out.map(x => x.trim()).filter(Boolean);
  }
  let utter = null; // a reference, so Chrome doesn't garbage-collect the utterance and lose its end event
  async function browserSpeak(text, lang, my) {
    const ss = window.speechSynthesis, U = window.SpeechSynthesisUtterance;
    if (!ss || !U || my !== gen) return;
    await sleep(60); // Chrome sometimes drops a speak() that comes right after cancel()
    try { if (ss.paused) ss.resume(); } catch (e) { /* ignore */ }
    const pick = pickVoice(text, lang);
    setSpeaking(true);
    for (const part of chunks(text)) {
      if (my !== gen) return;
      await new Promise(resolve => {
        const u = new U(part); utter = u;
        u.lang = pick.loc; u.rate = 1.02; u.pitch = 1.15; if (pick.voice) u.voice = pick.voice;
        // If the end event never comes (a known Chrome bug), move on anyway.
        const guard = setTimeout(done, 4000 + part.length * 110);
        function done() { clearTimeout(guard); u.onend = u.onerror = null; resolve(); }
        u.onend = u.onerror = done;
        try { ss.speak(u); } catch (e) { done(); }
      });
    }
    if (my === gen) setSpeaking(false);
  }

  // A fetch that gives up after ms, so a slow voice service never leaves a reply unspoken.
  async function timedFetch(url, init, ms) {
    const ctl = window.AbortController ? new window.AbortController() : null;
    const t = setTimeout(() => ctl && ctl.abort(), ms);
    try { return await window.fetch(url, Object.assign({}, init, ctl ? { signal: ctl.signal } : {})); }
    catch (e) { throw Object.assign(new Error('offline'), { code: e && e.name === 'AbortError' ? 'timeout' : 'offline' }); }
    finally { clearTimeout(t); }
  }

  // Why the last natural voice failed, so the app can say it once (null when it worked).
  let lastIssue = null;
  const issue = (who, code) => { lastIssue = { who, code, at: Date.now() }; };

  async function geminiAudio(text, key, voice) {
    const res = await timedFetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Say this warmly and naturally, like a kind, caring friend talking softly: ' + text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICES.includes(voice) ? voice : VOICES[0] } } } } }) }, 12000);
    if (res.status === 429) {
      let body = ''; try { body = await res.text(); } catch (e) { /* no body */ }
      // The free voice has a small daily allowance; once it's used up, don't keep asking.
      ttsOffUntil = Date.now() + (/per[ _]?day|daily/i.test(body) ? 30 * 60000 : 60000);
      throw Object.assign(new Error('rate_limited'), { code: /per[ _]?day|daily/i.test(body) ? 'daily_limit' : 'rate_limited' });
    }
    if (!res.ok) throw Object.assign(new Error('tts ' + res.status), { code: 'google_' + res.status });
    const j = await res.json(), part = j.candidates && j.candidates[0] && j.candidates[0].content && (j.candidates[0].content.parts || []).find(p => p.inlineData && p.inlineData.data);
    if (!part) throw Object.assign(new Error('no audio'), { code: 'no_audio' });
    const m = /rate=(\d+)/.exec(part.inlineData.mimeType || '');
    return { pcm: pcm16ToFloat(part.inlineData.data), rate: m ? +m[1] : 24000 };
  }

  /* ---------- ElevenLabs (optional, the person's own key) ---------- */
  const EL = 'https://api.elevenlabs.io';
  const EL_DEFAULT_VOICE = '21m00Tcm4TlvDq8ikWAM'; // a long-standing premade voice; used until the person picks one
  let elOffUntil = 0, elModel = null;
  // One request to ElevenLabs. In the Harmony app it goes through the app itself (no browser CORS rules);
  // in a browser it is a normal fetch. Returns { status, ok, bytes (Uint8Array), text }.
  async function elRequest(path, key, init, ms) {
    const app = window.harmonyApp;
    if (app && app.net && app.net.eleven) {
      const r = await Promise.race([app.net.eleven({ path, key, method: init.method || 'GET', json: init.json, wav: init.wav, fields: init.fields }),
        sleep(ms).then(() => { throw Object.assign(new Error('timeout'), { code: 'timeout' }); })]);
      if (!r.status) throw Object.assign(new Error(r.text || 'offline'), { code: r.text === 'timeout' ? 'timeout' : 'offline' });
      return { status: r.status, ok: r.status >= 200 && r.status < 300, bytes: r.bytes ? new Uint8Array(r.bytes) : null, text: r.text || '' };
    }
    const headers = { 'xi-api-key': key };
    let body;
    if (init.json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.json); }
    if (init.wav) { body = new window.FormData(); Object.keys(init.fields || {}).forEach(k => body.append(k, init.fields[k])); body.append('file', new Blob([init.wav], { type: 'audio/wav' }), 'speech.wav'); }
    const res = await timedFetch(EL + path, { method: init.method || 'GET', headers, body }, ms);
    const ct = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    if (res.ok && !/json|text/.test(ct)) return { status: res.status, ok: true, bytes: new Uint8Array(await res.arrayBuffer()), text: '' };
    return { status: res.status, ok: res.ok, bytes: null, text: await res.text() };
  }
  function elError(r) {
    const t = r.text || '';
    // A key with restricted permissions also gets 401, so look at the reason before calling the key invalid.
    if (/missing_permissions|permission/i.test(t)) return 'el_permission';
    if (r.status === 401 && /quota|credits/i.test(t)) return 'el_quota';
    if (r.status === 401) return 'el_bad_key';
    if (r.status === 402 || /quota_exceeded|insufficient|credits/i.test(t)) return 'el_quota';
    if (r.status === 403 || /missing_permissions|permission/i.test(t)) return 'el_permission';
    if (r.status === 429) return 'el_busy';
    if (r.status === 404 || /voice_not_found|voice.*not.*(found|available)/i.test(t)) return 'el_voice';
    return 'el_' + r.status;
  }
  // Fast models that read English, Hindi and Marathi first; the older Flash model if the account can't use them.
  const EL_MODELS = ['eleven_v4_turbo', 'eleven_flash_v2_5', 'eleven_multilingual_v2'];
  async function elevenAudio(text, key, voiceId, lang) {
    const models = elModel ? [elModel] : EL_MODELS;
    let last = null;
    for (const model of models) {
      const json = { text, model_id: model, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.3 } };
      const r = await elRequest('/v1/text-to-speech/' + encodeURIComponent(voiceId || EL_DEFAULT_VOICE) + '?output_format=mp3_44100_128', key, { method: 'POST', json }, 15000);
      if (r.ok && r.bytes && r.bytes.length > 100) { elModel = model; return r.bytes; }
      last = Object.assign(new Error('eleven ' + r.status), { code: r.ok ? 'no_audio' : elError(r) });
      // Only a model the account can't use is worth trying the next one for.
      if (!(r.status === 400 || r.status === 422 || /model/i.test(r.text || ''))) break;
    }
    if (last && (last.code === 'el_busy')) elOffUntil = Date.now() + 60000;
    if (last && (last.code === 'el_quota' || last.code === 'el_bad_key')) elOffUntil = Date.now() + 30 * 60000;
    throw last || new Error('eleven failed');
  }
  // The voices this ElevenLabs key can use, for the Customise list. Also tells whether the key works.
  async function elevenVoices(key) {
    let r;
    try { r = await elRequest('/v1/voices', key, { method: 'GET' }, 12000); } catch (e) { return { ok: false, code: e.code || 'offline' }; }
    if (!r.ok) {
      const code = elError(r);
      if (code === 'el_permission') { // a key without "read voices": check it by saying one word instead
        try { await elevenAudio('Hi!', key, '', 'en'); return { ok: true, voices: [] }; } catch (e) { return { ok: false, code: e.code || 'el_error' }; }
      }
      return { ok: false, code };
    }
    let list = []; try { list = (JSON.parse(r.text).voices || []).map(v => ({ id: v.voice_id, name: v.name, category: v.category || '' })); } catch (e) { /* none */ }
    elOffUntil = 0;
    return { ok: true, voices: list };
  }

  function play(pcm, rate, my) {
    return new Promise(resolve => {
      if (my !== gen) return resolve();
      const buf = ctx.createBuffer(1, pcm.length, rate); buf.getChannelData(0).set(pcm);
      playBuffer(buf, my, resolve);
    });
  }
  function playBuffer(buf, my, resolve) {
    const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination);
    let ended = false;
    const end = () => { if (ended) return; ended = true; clearTimeout(guard); if (source === s) source = null; if (my === gen) setSpeaking(false); resolve(); };
    const guard = setTimeout(end, buf.duration * 1000 + 1500); // never stay "talking" if the end event is lost
    s.onended = end;
    source = s; setSpeaking(true); s.start();
  }
  // Audio can only play once the output is running (it pauses after sleep or when headphones change).
  async function ready() {
    if (!ctx) unlock();
    if (!ctx) return false;
    if (ctx.state !== 'running') { try { await Promise.race([ctx.resume(), sleep(600)]); } catch (e) { /* ignore */ } }
    return ctx.state === 'running';
  }

  // Call once from a click so audio is allowed to play later.
  function unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!ctx && AC) { try { ctx = new AC(); } catch (e) { ctx = null; } }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  // Speak a reply: ElevenLabs if its key is set, else Gemini's voice, else the computer's own voice.
  // Whatever fails or takes too long, the next one takes over, so every reply is heard.
  async function speak(text, opts) {
    const o = opts || {}, t = trimForSpeech(text);
    stop(); const my = gen;
    if (!t) return;
    if (o.elevenKey && Date.now() >= elOffUntil) {
      try {
        setSpeaking(true);
        const bytes = await elevenAudio(t, o.elevenKey, o.elevenVoice, o.lang);
        if (my !== gen) return;
        if (await ready()) {
          const buf = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
          if (my !== gen) return;
          lastIssue = null;
          return await new Promise(resolve => playBuffer(buf, my, resolve));
        }
        issue('audio', 'output');
      } catch (e) { if (my !== gen) return; issue('eleven', (e && e.code) || 'error'); }
    }
    if (o.key && Date.now() >= ttsOffUntil) {
      try {
        setSpeaking(true);
        const a = await geminiAudio(t, o.key, o.voice);
        if (my !== gen) return;
        if (await ready()) { if (!o.elevenKey) lastIssue = null; return await play(a.pcm, a.rate, my); }
        issue('audio', 'output');
      } catch (e) { if (my !== gen) return; if (!o.elevenKey) issue('gemini', (e && e.code) || 'error'); }
    }
    return browserSpeak(t, o.lang, my);
  }

  // Recorded audio -> 16 kHz mono WAV (a format Gemini accepts; MediaRecorder's webm is not).
  async function toWav(blob) {
    const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
    let decoded;
    try { decoded = await ac.decodeAudioData(await blob.arrayBuffer()); } finally { ac.close().catch(() => {}); }
    const rate = 16000, len = Math.max(1, Math.ceil(decoded.duration * rate));
    const off = new OfflineAudioContext(1, len, rate), src = off.createBufferSource();
    src.buffer = decoded; src.connect(off.destination); src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const str = (o, t) => { for (let i = 0; i < t.length; i++) out.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, rate, true);
    out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) { const v = Math.max(-1, Math.min(1, pcm[i])); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
    return new Uint8Array(out.buffer);
  }
  function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return window.btoa(s); }

  const STT_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  async function transcribe(wav, key, lang) {
    const hint = { en: 'English', hi: 'Hindi', mr: 'Marathi' }[lang] || 'English';
    const body = JSON.stringify({
      contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: b64(wav) } },
        { text: 'Write down exactly what the speaker says. They usually speak ' + hint + ', and may mix English, Hindi and Marathi; write Hindi and Marathi words in Devanagari. Reply with the spoken words only, no notes. If nobody speaks, reply with nothing.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 400 }
    });
    let last = null;
    for (const model of ['gemini-flash-lite-latest', 'gemini-flash-latest']) {
      let res;
      try { res = await window.fetch(STT_BASE + model + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body }); }
      catch (e) { throw Object.assign(new Error('offline'), { code: 'offline' }); }
      if (res.ok) { const j = await res.json(); return (((j.candidates || [])[0] || {}).content || { parts: [] }).parts.map(p => p.text || '').join('').trim(); }
      let txt = ''; try { txt = await res.text(); } catch (e) { /* no body */ }
      const code = res.status === 429 ? 'rate_limited' : res.status === 401 || res.status === 403 || /API[ _]?KEY/i.test(txt) ? 'bad_key' : 'google_' + res.status;
      last = Object.assign(new Error('stt ' + res.status), { code });
      if (!(res.status === 429 || res.status === 404 || res.status >= 500)) break;
    }
    throw last || new Error('stt failed');
  }

  // Why the mic could not start, from a getUserMedia error.
  const micError = e => {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return ['denied'];
    if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError') return ['error', 'nomic'];
    if (n === 'NotReadableError' || n === 'AbortError' || n === 'TrackStartError') return ['error', 'busy'];
    return ['error', 'mic'];
  };

  // ElevenLabs Scribe writes down speech too: used when there is no Gemini key, or Gemini can't do it right now.
  async function elevenTranscribe(wav, key) {
    let last = null;
    for (const model of ['scribe_v2', 'scribe_v1']) {
      const r = await elRequest('/v1/speech-to-text', key, { method: 'POST', wav, fields: { model_id: model, tag_audio_events: 'false' } }, 20000);
      if (r.ok) { try { return String(JSON.parse(r.text).text || '').trim(); } catch (e) { return ''; } }
      last = Object.assign(new Error('scribe ' + r.status), { code: elError(r) });
      if (!(r.status === 400 || r.status === 422)) break;
    }
    throw last;
  }
  async function writeDown(wav, keys, lang) {
    if (keys.gemini) {
      try { return await transcribe(wav, keys.gemini, lang); }
      catch (e) { if (!keys.eleven) throw e; }
    }
    return elevenTranscribe(wav, keys.eleven);
  }
  const sttKeys = () => ({ gemini: H.Store ? H.Store.key() : '', eleven: H.Store && H.Store.elevenKey ? H.Store.elevenKey() : '' });

  function listenRecorded(o) {
    const keys = sttKeys();
    const state = (st, why) => { if (o.onState) o.onState(st, why); };
    if (!keys.gemini && !keys.eleven) { state('nokey'); return { stop() {} }; }
    let rec = null, stream = null, actx = null, stopped = false, timer = 0, raf = 0;
    const finish = () => {
      if (stopped) return; stopped = true; clearTimeout(timer); cancelAnimationFrame(raf);
      if (rec && rec.state !== 'inactive') rec.stop();
    };
    (async () => {
      // In the Mac app, ask macOS first: without this the system prompt may never appear and the mic stays silent.
      const app = window.harmonyApp;
      if (app && app.mic && app.mic.ask) {
        let st = 'granted';
        try { st = await app.mic.ask(); } catch (e) { /* older app: let getUserMedia decide */ }
        if (st === 'denied' || st === 'restricted') { state('denied'); return; }
      }
      try { stream = await nav().mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
      catch (e) { state.apply(null, micError(e)); return; }
      if (stopped) { stream.getTracks().forEach(t => t.stop()); state('idle'); return; }
      const chunks = [];
      try { rec = new window.MediaRecorder(stream); }
      catch (e) { stream.getTracks().forEach(t => t.stop()); state('error', 'mic'); return; }
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        if (actx) actx.close().catch(() => {});
        try {
          const wav = await toWav(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
          if (wav.length < 44 + 16000 * 2 * 0.3) { state('unheard'); return; } // under 0.3 s: nothing said
          if (o.onPartial) o.onPartial('…');
          const t = await writeDown(wav, keys, o.lang);
          if (o.onPartial) o.onPartial('');
          if (t && o.onFinal) o.onFinal(t);
          state(t ? 'idle' : 'unheard');
        } catch (e) { if (o.onPartial) o.onPartial(''); state('error', (e && e.code) || 'stt'); }
      };
      rec.start(250); state('listening');
      // Stop by itself after 1.4 s of quiet once speech started, after 8 s of silence, or at 15 s.
      timer = setTimeout(finish, 15000);
      try {
        actx = new (window.AudioContext || window.webkitAudioContext)();
        if (actx.state === 'suspended') actx.resume().catch(() => {});
        const an = actx.createAnalyser(); an.fftSize = 1024; actx.createMediaStreamSource(stream).connect(an);
        const buf = new Float32Array(an.fftSize), t0 = performance.now();
        let heard = false, quietSince = t0;
        const tick = () => {
          if (stopped) return;
          an.getFloatTimeDomainData(buf);
          let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const now = performance.now();
          if (Math.sqrt(sum / buf.length) > 0.012) { heard = true; quietSince = now; }
          if ((heard && now - quietSince > 1400) || (!heard && now - t0 > 8000)) { finish(); return; }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) { /* no level meter: the 15 s limit or a second tap stops it */ }
    })();
    return { stop: finish };
  }

  // The browser's own speech service. If it turns out not to work here, switch to recording.
  function listenWeb(o, handle) {
    const R = WebSpeech();
    const r = new R(); let finalText = '', done = false, started = false;
    const st = (s, why) => o.onState && o.onState(s, why);
    const fallBack = why => {
      webSpeechBroken = true;
      const k = sttKeys();
      if ((k.gemini || k.eleven) && canRecord()) { handle.inner = listenRecorded(o); return; }
      st('nokey', why);
    };
    r.lang = LOCALE[o.lang] || 'en-IN'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    r.onstart = () => { started = true; st('listening'); };
    r.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) finalText += x[0].transcript; else interim += x[0].transcript; }
      if (interim && o.onPartial) o.onPartial(finalText + interim);
    };
    r.onerror = e => {
      done = true;
      const er = e && e.error;
      if (er === 'network' || er === 'service-not-allowed' || er === 'language-not-supported' || er === 'bad-grammar') return fallBack('service');
      if (er === 'not-allowed') return st('denied');
      if (er === 'audio-capture') return st('error', 'nomic');
      if (er === 'no-speech') return st('unheard');
      st(er === 'aborted' ? 'idle' : 'error', er || 'service');
    };
    r.onend = () => { const t = finalText.trim(); if (t && o.onFinal) o.onFinal(t); if (!done) st('idle'); };
    try { r.start(); } catch (e) { if (!started) fallBack('service'); }
    return { stop() { try { r.stop(); } catch (e) { /* ignore */ } } };
  }

  // onState(state, why): 'listening' | 'idle' | 'unheard' (nothing was said) | 'denied' (mic permission)
  //   | 'nokey' (recording needs the Gemini key) | 'error' with why: nomic, busy, mic, offline, bad_key, rate_limited, google_NNN, service
  // States are always reported after listen() has returned, so the caller already holds the handle.
  function listen(opts) {
    const o = Object.assign({}, opts, { onState: (s, why) => setTimeout(() => { if (opts.onState) opts.onState(s, why); }, 0) });
    const handle = { inner: null, stop() { if (this.inner) this.inner.stop(); } };
    const k = sttKeys(), m = mode(k.gemini || k.eleven);
    if (m === 'none') { o.onState('error', 'unsupported'); return handle; }
    if (m === 'record') handle.inner = listenRecorded(o);
    else { const w = listenWeb(o, handle); if (!handle.inner) handle.inner = w; }
    return handle;
  }

  H.Voice = { VOICES, supportsListening, listen, mode, elevenVoices, lastIssue: () => lastIssue, pickVoice, chunks, speak, stop, unlock, onSpeaking, pcm16ToFloat, trimForSpeech, isSpeaking: () => speaking };
})(window.Harmony);
