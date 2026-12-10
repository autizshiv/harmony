// Unit tests for the phone bridge: line joining, the Bluetooth link, the speech stand-in, network rules, haptics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LineJoiner } from '../src/lines.js';
import { BandLink, NUS, NUS_TX, NUS_RX } from '../src/band.js';
import { makeSpeechClass } from '../src/speech.js';
import { makeNet, b64ToBytes } from '../src/net.js';
import { vibratePattern } from '../src/haptics.js';
import { makeSynthesis } from '../src/tts.js';

const enc = s => new TextEncoder().encode(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };

test('lines split across notifications are joined, CRs and blanks dropped', () => {
  const got = []; const j = new LineJoiner(l => got.push(l));
  j.push(enc('{"hr":7')); j.push(enc('2}\r\n{"hr"')); j.push(enc(':73}\n\n'));
  assert.deepEqual(got, ['{"hr":72}', '{"hr":73}']);
});
test('a multi-byte character split between two pieces survives', () => {
  const got = []; const j = new LineJoiner(l => got.push(l)); const b = enc('# नमस्ते\n');
  j.push(b.slice(0, 4)); j.push(b.slice(4));
  assert.deepEqual(got, ['# नमस्ते']);
});
test('garbage without line ends is dropped instead of growing forever', () => {
  const got = []; const j = new LineJoiner(l => got.push(l), 100);
  j.push(enc('x'.repeat(150))); j.push(enc('{"ok":1}\n'));
  assert.deepEqual(got, ['{"ok":1}']);
});

function fakeBle(opts = {}) {
  const calls = [];
  const ble = {
    calls, notify: null, onDisc: null, enabled: opts.enabled !== false,
    initialize: async o => { calls.push(['init', o]); if (opts.initFail) throw new Error(opts.initFail); },
    isEnabled: async () => ble.enabled,
    requestEnable: async () => { calls.push(['requestEnable']); throw new Error('user said no'); },
    getConnectedDevices: async () => [],
    getDevices: async ids => ids.map(deviceId => ({ deviceId })),
    requestLEScan: async (o, cb) => { calls.push(['scan', o]); if (opts.found !== false) setTimeout(() => cb({ device: { deviceId: 'AA:BB', name: 'Harmony' } }), 5); },
    stopLEScan: async () => calls.push(['stopScan']),
    connect: async (id, onDisc) => { calls.push(['connect', id]); ble.onDisc = onDisc; if (opts.connectFail) throw new Error('nope'); },
    startNotifications: async (id, s, c, cb) => { calls.push(['notify', s, c]); ble.notify = cb; },
    disconnect: async id => calls.push(['disconnect', id]),
    write: async (id, s, c, v) => calls.push(['write', s, c, new TextDecoder().decode(v)])
  };
  return ble;
}

test('band: finds, connects, reports open, forwards whole lines, saves the band', async () => {
  const ble = fakeBle(), store = mem(), link = new BandLink(ble, { store, scanMs: 200 });
  const states = [], lines = [];
  link.onStatus(s => states.push(s.state)); link.onLine(l => lines.push(l));
  link.want(true); await sleep(60);
  assert.deepEqual(states.slice(0, 2), ['connecting', 'open']);
  assert.deepEqual(ble.calls.find(c => c[0] === 'init')[1], { androidNeverForLocation: true });
  assert.deepEqual(ble.calls.find(c => c[0] === 'scan')[1], { services: [NUS] });
  assert.deepEqual(ble.calls.find(c => c[0] === 'notify').slice(1), [NUS, NUS_TX]);
  ble.notify(new DataView(enc('{"seq":1}\n{"se').buffer)); ble.notify(new DataView(enc('q":2}\n').buffer));
  assert.deepEqual(lines, ['{"seq":1}', '{"seq":2}']);
  assert.equal(store.getItem('harmony.band.id'), 'AA:BB');
  assert.equal(await link.write('buzz:400'), true);
  assert.deepEqual(ble.calls.find(c => c[0] === 'write').slice(1), [NUS, NUS_RX, 'buzz:400\n']);
  link.want(false); await sleep(20);
});
test('band: a drop reports lost and reconnects by itself', async () => {
  const ble = fakeBle(), link = new BandLink(ble, { store: mem(), scanMs: 200 });
  const states = []; link.onStatus(s => states.push(s.state));
  link.want(true); await sleep(60);
  ble.onDisc('AA:BB'); await sleep(950);
  assert.deepEqual(states, ['connecting', 'open', 'lost', 'connecting', 'open']);
  link.want(false); await sleep(20);
  assert.equal(states.at(-1), 'off');
  assert.ok(ble.calls.some(c => c[0] === 'disconnect'));
});
test('band: nothing nearby reports none and keeps looking; release stops it', async () => {
  const ble = fakeBle({ found: false }), link = new BandLink(ble, { store: mem(), scanMs: 30 });
  const states = []; link.onStatus(s => states.push(s.state));
  link.want(true); await sleep(80);
  assert.ok(states.includes('none'));
  link.want(false); await sleep(3100);
  const scans = ble.calls.filter(c => c[0] === 'scan').length;
  await sleep(200);
  assert.equal(ble.calls.filter(c => c[0] === 'scan').length, scans, 'no scanning after release');
});
test('band: Bluetooth off gives a plain hint; permission refused gives a settings hint', async () => {
  const off = fakeBle({ enabled: false }), a = new BandLink(off, { store: mem(), platform: 'ios' }); let st = null;
  a.onStatus(s => { st = s; }); a.want(true); await sleep(30);
  assert.equal(st.state, 'none'); assert.match(st.hint, /Bluetooth is off/); a.want(false);
  const denied = fakeBle({ initFail: 'Permission denied' }), b = new BandLink(denied, { store: mem() }); let st2 = null;
  b.onStatus(s => { st2 = s; }); b.want(true); await sleep(30);
  assert.equal(st2.state, 'error'); assert.match(st2.hint, /permission/i);
});
test('band: a saved band on iPhone is reconnected without scanning', async () => {
  const ble = fakeBle(), store = mem(); store.setItem('harmony.band.id', 'UUID-1');
  const link = new BandLink(ble, { store, platform: 'ios', scanMs: 200 }); link.want(true); await sleep(40);
  assert.ok(!ble.calls.some(c => c[0] === 'scan'));
  assert.deepEqual(ble.calls.find(c => c[0] === 'connect'), ['connect', 'UUID-1']);
  link.want(false); await sleep(20);
});

function fakeSpeech(script) {
  const ls = {}; const p = {
    started: null, stopped: 0,
    available: async () => ({ available: script.available !== false }),
    checkPermissions: async () => ({ speechRecognition: script.perm || 'granted' }),
    requestPermissions: async () => ({ speechRecognition: script.perm || 'granted' }),
    addListener: async (n, f) => { ls[n] = f; return { remove() { delete ls[n]; } }; },
    start: async o => { p.started = o; if (script.startFail) throw new Error(script.startFail); (script.events || []).forEach(([ms, n, d]) => setTimeout(() => ls[n] && ls[n](d), ms)); },
    stop: async () => { p.stopped++; if (ls.listeningState) ls.listeningState({ status: 'stopped' }); }
  }; return p;
}
const fast = { quietMs: 60, firstMs: 120, maxMs: 1000, settleMs: 10 };
function run(R, lang) {
  return new Promise(res => {
    const r = new R(); r.lang = lang || 'hi-IN'; const ev = { partial: [], final: '', error: null, started: false };
    r.onstart = () => { ev.started = true; };
    r.onresult = e => { const x = e.results[e.resultIndex]; if (x.isFinal) ev.final += x[0].transcript; else ev.partial.push(x[0].transcript); };
    r.onerror = e => { ev.error = e.error; };
    r.onend = () => res(ev);
    r.start();
  });
}
test('speech: partial words show, then the whole sentence arrives once as final', async () => {
  const p = fakeSpeech({ events: [[5, 'partialResults', { matches: ['main'] }], [20, 'partialResults', { matches: ['main theek hoon'] }]] });
  const ev = await run(makeSpeechClass(p, fast));
  assert.equal(p.started.language, 'hi-IN'); assert.equal(p.started.partialResults, true); assert.equal(p.started.popup, false);
  assert.ok(ev.started); assert.deepEqual(ev.partial, ['main', 'main theek hoon']); assert.equal(ev.final, 'main theek hoon'); assert.equal(ev.error, null);
  assert.ok(p.stopped >= 1, 'stops after a short quiet');
});
test('speech: silence ends as no-speech; refusal as not-allowed; no service as service-not-allowed', async () => {
  assert.equal((await run(makeSpeechClass(fakeSpeech({}), fast))).error, 'no-speech');
  assert.equal((await run(makeSpeechClass(fakeSpeech({ perm: 'denied' }), fast))).error, 'not-allowed');
  assert.equal((await run(makeSpeechClass(fakeSpeech({ available: false }), fast))).error, 'service-not-allowed');
  assert.equal((await run(makeSpeechClass(fakeSpeech({ startFail: 'Language not supported' }), fast))).error, 'language-not-supported');
});

test('net: alerts only go to Telegram and ntfy over HTTPS', async () => {
  const reqs = []; const http = { request: async o => { reqs.push(o); return { status: 200, data: '{"ok":true}', headers: {} }; } };
  const net = makeNet(http, null);
  assert.deepEqual(await net.post('https://evil.example/x', 'a', 'text/plain'), { status: 0, text: 'host not allowed' });
  assert.deepEqual(await net.post('http://ntfy.sh/x', 'a', 'text/plain'), { status: 0, text: 'host not allowed' });
  const r = await net.post('https://api.telegram.org/botX/sendMessage', 'chat_id=1', 'application/x-www-form-urlencoded');
  assert.equal(r.status, 200); assert.equal(reqs.length, 1); assert.equal(reqs[0].method, 'POST'); assert.equal(reqs[0].data, 'chat_id=1');
});
test('net: ElevenLabs audio comes back as bytes, errors as text, other paths refused', async () => {
  const mp3 = Buffer.from('ID3fakeaudio-bytes').toString('base64');
  let next = { status: 200, data: mp3, headers: { 'Content-Type': 'audio/mpeg' } };
  const http = { request: async o => { assert.equal(o.headers['xi-api-key'], 'sk_test'); return next; } };
  const net = makeNet(http, null);
  const ok = await net.eleven({ path: '/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM?output_format=mp3_44100_128', key: 'sk_test', method: 'POST', json: { text: 'hi' } });
  assert.equal(ok.status, 200); assert.equal(new TextDecoder().decode(ok.bytes), 'ID3fakeaudio-bytes');
  next = { status: 401, data: { detail: { status: 'invalid_api_key' } }, headers: { 'content-type': 'application/json' } };
  const bad = await net.eleven({ path: '/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM', key: 'sk_test', method: 'POST', json: { text: 'hi' } });
  assert.equal(bad.status, 401); assert.match(bad.text, /invalid_api_key/);
  assert.equal((await net.eleven({ path: '/v1/user', key: 'sk_test' })).text, 'path not allowed');
  assert.deepEqual([...b64ToBytes('AAEC')], [0, 1, 2]);
});

test('haptics: vibrate patterns become taps and vibrations with the right gaps', async () => {
  const log = []; const h = { impact: async o => log.push('tap'), vibrate: async o => log.push('buzz' + o.duration) };
  await vibratePattern(h, [30, 100, 300], async ms => log.push('wait' + ms));
  assert.deepEqual(log, ['tap', 'wait30', 'wait100', 'buzz300', 'wait300']);
});

function fakeTts(fail) {
  const calls = []; let stops = 0;
  return { calls, stops: () => stops,
    getSupportedVoices: async () => ({ voices: [{ name: 'Lekha', lang: 'hi_IN' }, { name: 'Rishi', lang: 'en-IN', default: true }] }),
    speak: o => { calls.push(o); return fail ? Promise.reject(new Error('no engine')) : new Promise(r => setTimeout(r, 20)); },
    stop: async () => { stops++; } };
}
test('phone voice: speaks through the plugin and reports the end, Hindi voice is found', async () => {
  const p = fakeTts(); const { speechSynthesis: ss, SpeechSynthesisUtterance: U } = makeSynthesis(p);
  await sleep(5);
  const hi = ss.getVoices().find(v => v.lang === 'hi-IN'); assert.ok(hi);
  const u = new U('नमस्ते'); u.voice = hi; u.rate = 1.02; u.pitch = 1.15;
  const ended = new Promise(r => { u.onend = r; });
  ss.speak(u); assert.equal(ss.speaking, true);
  await ended; assert.equal(ss.speaking, false);
  assert.equal(p.calls[0].voice, 0); assert.equal(p.calls[0].lang, 'hi-IN'); assert.equal(p.calls[0].category, 'playback');
});
test('phone voice: an engine error and a cancel both end the utterance', async () => {
  const bad = makeSynthesis(fakeTts(true)); const u = new bad.SpeechSynthesisUtterance('hi');
  const err = new Promise(r => { u.onerror = r; }); bad.speechSynthesis.speak(u); await err;
  const p = fakeTts(); const ok = makeSynthesis(p); const v = new ok.SpeechSynthesisUtterance('a long reply');
  let ends = 0; v.onend = () => ends++;
  ok.speechSynthesis.speak(v); ok.speechSynthesis.cancel(); await sleep(40);
  assert.equal(ends, 1); assert.equal(p.stops(), 1); assert.equal(ok.speechSynthesis.speaking, false);
});
