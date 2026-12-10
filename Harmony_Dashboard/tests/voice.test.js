'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./load');
function synth() {
  const s = { spoken: [], speak(u) { s.spoken.push(u); setTimeout(() => u.onend && u.onend(), 0); }, cancel() {}, getVoices: () => [] };
  return s;
}
function Utter(text) { this.text = text; }
const env = extra => load({ window: Object.assign({ speechSynthesis: synth(), SpeechSynthesisUtterance: Utter }, extra || {}) }, 'voice.js').Voice;

test('pcm16ToFloat decodes little-endian 16-bit samples', () => {
  const V = env();
  const f = V.pcm16ToFloat(Buffer.from([0x00, 0x00, 0xff, 0x7f, 0x00, 0x80]).toString('base64'));
  assert.equal(f.length, 3); assert.equal(f[0], 0); assert.ok(Math.abs(f[1] - 32767 / 32768) < 1e-6); assert.equal(f[2], -1);
});
test('supportsListening follows the browser', () => {
  assert.equal(env().supportsListening(), false);
  assert.equal(env({ webkitSpeechRecognition: function () {} }).supportsListening(), true);
});
test('speak without a key uses the browser voice in the chosen language', async () => {
  const ss = synth(); const V = env({ speechSynthesis: ss });
  await V.speak('नमस्ते', { key: '', lang: 'hi' });
  assert.equal(ss.spoken.length, 1); assert.equal(ss.spoken[0].lang, 'hi-IN');
});
test('after a 429 from Gemini TTS the browser voice is used for a minute', async () => {
  const ss = synth(); let calls = 0;
  const fetch = async () => { calls++; return { ok: false, status: 429, json: async () => ({}) }; };
  const V = env({ speechSynthesis: ss, fetch });
  await V.speak('hello', { key: 'k', lang: 'en' });
  await V.speak('hello again', { key: 'k', lang: 'en' });
  assert.equal(calls, 1); assert.equal(ss.spoken.length, 2); assert.equal(ss.spoken[1].lang, 'en-IN');
});
test('long text is cut at a sentence end before 600 characters', () => {
  const V = env();
  const t = V.trimForSpeech('Hi there. ' + 'a'.repeat(590) + ' end. More.');
  assert.ok(t.length <= 600); assert.equal(t, 'Hi there.');
  assert.equal(V.trimForSpeech('Short one.'), 'Short one.');
});
test('Gemini voice is tried again a minute after a 429', async () => {
  let now = 1e12; const FakeDate = { now: () => now };
  const ss = synth(); let calls = 0;
  const fetch = async () => { calls++; return { ok: false, status: 429, json: async () => ({}) }; };
  const V = env({ speechSynthesis: ss, fetch, Date: FakeDate });
  await V.speak('one', { key: 'k', lang: 'en' });
  now += 30000; await V.speak('two', { key: 'k', lang: 'en' });
  assert.equal(calls, 1);
  now += 31000; await V.speak('three', { key: 'k', lang: 'en' });
  assert.equal(calls, 2);
});

// ---- listening: which way to hear the person, and falling back when the browser's service fails ----
const keyStore = k => ({ key: () => k });
function envWithKey(k, extra) { const H = load({ window: Object.assign({ speechSynthesis: synth(), SpeechSynthesisUtterance: Utter }, extra || {}) }, 'voice.js'); H.Store = keyStore(k); return H; }
const rec = { MediaRecorder: function () {}, navigator: { mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); } } } };
const states = () => { const s = []; return { s, onState: (st, why) => s.push(why ? st + ':' + why : st) }; };
const tick = () => new Promise(r => setTimeout(r, 5));

test('the Harmony app always records (Electron has no speech service)', () => {
  assert.equal(envWithKey('k', Object.assign({ harmonyApp: {} }, rec)).Voice.mode('k'), 'record');
});
test('Chrome and Edge use their own speech service; Brave and Safari record when a key is set', () => {
  const chrome = { webkitSpeechRecognition: function () {}, MediaRecorder: function () {}, navigator: { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, mediaDevices: { getUserMedia() {} } } };
  assert.equal(envWithKey('k', chrome).Voice.mode('k'), 'web');
  const brave = { webkitSpeechRecognition: function () {}, MediaRecorder: function () {}, navigator: { brave: {}, userAgentData: { brands: [{ brand: 'Brave' }] }, mediaDevices: { getUserMedia() {} } } };
  assert.equal(envWithKey('k', brave).Voice.mode('k'), 'record');
  const safari = { webkitSpeechRecognition: function () {}, MediaRecorder: function () {}, navigator: { mediaDevices: { getUserMedia() {} } } };
  assert.equal(envWithKey('k', safari).Voice.mode('k'), 'record');
  assert.equal(envWithKey('', safari).Voice.mode(''), 'web'); // no key: still try the browser's service
});
test('supportsListening is true when the mic can be recorded', () => {
  assert.equal(env(rec).supportsListening(), true);
});
test('states arrive after listen() returns, so the caller holds the handle first', async () => {
  const H = envWithKey('', Object.assign({ harmonyApp: {} }, rec)), o = states();
  const h = H.Voice.listen(o); assert.equal(o.s.length, 0); assert.equal(typeof h.stop, 'function');
  await tick(); assert.deepEqual(o.s, ['nokey']);
});
test('mic permission refused by macOS is reported as denied, before the mic is opened', async () => {
  let opened = false;
  const H = envWithKey('k', { harmonyApp: { mic: { ask: async () => 'denied' } }, MediaRecorder: function () {}, navigator: { mediaDevices: { getUserMedia: async () => { opened = true; } } } });
  const o = states(); H.Voice.listen(o); await tick();
  assert.deepEqual(o.s, ['denied']); assert.equal(opened, false);
});
test('no microphone and a busy microphone get their own reasons', async () => {
  for (const [name, why] of [['NotFoundError', 'nomic'], ['NotReadableError', 'busy']]) {
    const H = envWithKey('k', { harmonyApp: {}, MediaRecorder: function () {}, navigator: { mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error('x'), { name }); } } } });
    const o = states(); H.Voice.listen(o); await tick(); assert.deepEqual(o.s, ['error:' + why]);
  }
});
test('a browser speech service that fails ("network") switches to recording', async () => {
  let started = 0, recordAsked = 0;
  function R() { started++; const r = this; r.start = () => setTimeout(() => { r.onerror({ error: 'network' }); r.onend(); }, 0); r.stop = () => {}; }
  const H = envWithKey('k', { webkitSpeechRecognition: R, MediaRecorder: function () {}, navigator: { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, mediaDevices: { getUserMedia: async () => { recordAsked++; throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); } } } });
  const o = states(); H.Voice.listen(o); await tick(); await tick();
  assert.equal(started, 1); assert.equal(recordAsked, 1); assert.deepEqual(o.s, ['denied']);
  assert.equal(H.Voice.mode('k'), 'record'); // later taps record straight away
});
test('a failing browser speech service without a key asks for the key', async () => {
  function R() { const r = this; r.start = () => setTimeout(() => { r.onerror({ error: 'service-not-allowed' }); r.onend(); }, 0); r.stop = () => {}; }
  const H = envWithKey('', { webkitSpeechRecognition: R });
  const o = states(); H.Voice.listen(o); await tick(); await tick();
  assert.deepEqual(o.s, ['nokey:service']);
});

// ---- speaking: every reply should be heard ----
test('Hindi or Marathi text is read by a Devanagari voice even when the language is English', () => {
  const voices = [{ lang: 'en-IN', name: 'Rishi' }, { lang: 'hi-IN', name: 'Lekha' }, { lang: 'en-US', name: 'Samantha' }];
  const ss = Object.assign(synth(), { getVoices: () => voices });
  const V = env({ speechSynthesis: ss });
  assert.equal(V.pickVoice('\u0905\u0930\u0947, \u0915\u094d\u092f\u093e \u0939\u0941\u0906?', 'en').voice.name, 'Lekha');
  assert.equal(V.pickVoice('\u0915\u093e\u092f \u091d\u093e\u0932\u0902?', 'mr').voice.name, 'Lekha'); // no Marathi voice on this computer: Hindi reads it
  assert.equal(V.pickVoice('Hello there', 'en').voice.name, 'Rishi');
});
test('long replies are spoken in short pieces', () => {
  const V = env();
  const parts = V.chunks('One. Two! Three? ' + 'Four is a longer sentence that goes on and on. '.repeat(6));
  assert.ok(parts.length > 1); assert.ok(parts.every(p => p.length < 260)); assert.equal(parts[0].startsWith('One.'), true);
});
test('a Gemini voice that never answers falls back to the computer voice', async () => {
  const ss = synth();
  const fetch = (u, init) => new Promise((res, rej) => { init.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))); });
  let t = 0; const fastTimeout = (fn, ms) => setTimeout(fn, ms > 5000 ? 20 : ms);
  const V = env({ speechSynthesis: ss, fetch, AbortController, setTimeout: fastTimeout });
  await V.speak('hello', { key: 'k', lang: 'en' });
  assert.equal(ss.spoken.length, 1);
});
test('a used-up daily Gemini voice is not asked again for half an hour', async () => {
  let now = 1e12; const FakeDate = { now: () => now };
  const ss = synth(); let calls = 0;
  const fetch = async () => { calls++; return { ok: false, status: 429, text: async () => 'Quota exceeded for metric: generate_requests_per_model_per_day, limit: 15', json: async () => ({}) }; };
  const V = env({ speechSynthesis: ss, fetch, Date: FakeDate });
  await V.speak('one', { key: 'k', lang: 'en' });
  now += 5 * 60000; await V.speak('two', { key: 'k', lang: 'en' });
  assert.equal(calls, 1); assert.equal(ss.spoken.length, 2); assert.equal(V.lastIssue().code, 'daily_limit');
});
test('with an ElevenLabs key, ElevenLabs is asked first (through the app), and a bad key falls back', async () => {
  const ss = synth(); const asked = [];
  const harmonyApp = { net: { eleven: async req => { asked.push(req.path); return { status: 401, text: '{"detail":{"status":"invalid_api_key"}}' }; } } };
  let geminiCalls = 0; const fetch = async () => { geminiCalls++; return { ok: false, status: 500, text: async () => '', json: async () => ({}) }; };
  const V = env({ speechSynthesis: ss, fetch, harmonyApp });
  await V.speak('hello', { key: '', elevenKey: 'sk_x', elevenVoice: 'abc123def', lang: 'en' });
  assert.deepEqual(asked, ['/v1/text-to-speech/abc123def?output_format=mp3_44100_128']);
  assert.equal(V.lastIssue().code, 'el_bad_key'); assert.equal(ss.spoken.length, 1); assert.equal(geminiCalls, 0);
});
test('ElevenLabs tries the next model when the account cannot use the first', async () => {
  const models = [];
  const harmonyApp = { net: { eleven: async req => { models.push(req.json.model_id); return models.length === 1 ? { status: 400, text: '{"detail":{"status":"model_access_denied"}}' } : { status: 403, text: '{"detail":{"status":"missing_permissions"}}' }; } } };
  const V = env({ speechSynthesis: synth(), harmonyApp });
  await V.speak('hello', { elevenKey: 'sk_x', lang: 'en' });
  assert.deepEqual(models, ['eleven_v4_turbo', 'eleven_flash_v2_5']); assert.equal(V.lastIssue().code, 'el_permission');
});
test('elevenVoices lists the voices a key can use', async () => {
  const harmonyApp = { net: { eleven: async () => ({ status: 200, text: JSON.stringify({ voices: [{ voice_id: 'v1', name: 'Sarah', category: 'premade' }] }) }) } };
  const V = env({ harmonyApp });
  assert.equal(JSON.stringify(await V.elevenVoices('sk_x')), JSON.stringify({ ok: true, voices: [{ id: 'v1', name: 'Sarah', category: 'premade' }] }));
  const restricted = env({ harmonyApp: { net: { eleven: async () => ({ status: 401, text: '{"detail":{"status":"missing_permissions","message":"The API key you used is missing the permission voices_read"}}' }) } } });
  assert.equal((await restricted.elevenVoices('sk_x')).code, 'el_permission');
  const bad = env({ harmonyApp: { net: { eleven: async () => ({ status: 401, text: 'invalid_api_key' }) } } });
  assert.equal(JSON.stringify(await bad.elevenVoices('sk_x')), JSON.stringify({ ok: false, code: 'el_bad_key' }));
});
test('with only an ElevenLabs key the mic can still record', () => {
  const H = load({ window: Object.assign({ speechSynthesis: synth(), SpeechSynthesisUtterance: Utter, harmonyApp: {} }, rec) }, 'voice.js');
  H.Store = { key: () => '', elevenKey: () => 'sk_x' };
  assert.equal(H.Voice.mode('sk_x'), 'record');
});
