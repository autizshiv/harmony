'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./load');
const H0 = load('store.js', 'brain.js');
const B = H0.Brain;
const okBody = t => ({ candidates: [{ content: { parts: [{ text: t }] } }] });
function fakeFetch(responses) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (r instanceof Error) throw r;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body, text: async () => JSON.stringify(r.body) };
  };
  f.calls = calls; return f;
}
const withFetch = f => load({ window: { fetch: f } }, 'store.js', 'brain.js').Brain;
const hist = [{ role: 'user', text: 'aaj mood off hai' }];

test('sensorSummary describes live readings', () => {
  assert.equal(B.sensorSummary(null), 'No live readings yet.');
  const s = B.sensorSummary({ stress: 62, stressLevel: 'HIGH', trend: { label: 'rising' }, hr: 96, risk: { level: 1 }, checkin: { variant: 'gentle' } });
  for (const w of ['62', 'HIGH', 'rising', '96', 'Elevated', 'gentle']) assert.ok(s.includes(w), w + ' in ' + s);
});
test('systemPrompt carries persona, user name, language and protocol', () => {
  const p = B.systemPrompt({ profile: Object.assign({}, H0.Store.DEFAULTS, { name: 'Pip', animal: 'cat', userName: 'Pritam' }), lang: 'hi', snap: null });
  for (const w of ['Pip', 'cat', 'Pritam', 'Hindi', '[[mood:', 'doctor', 'No live readings yet.']) assert.ok(p.includes(w), w);
});
test('parseReply strips tags into mood and breathe', () => {
  assert.deepEqual({ ...B.parseReply(okBody('[[mood:calm]] Hey there. [[breathe]]')) }, { text: 'Hey there.', mood: 'calm', breathe: true, crisis: false });
  assert.deepEqual({ ...B.parseReply(okBody('Just text')) }, { text: 'Just text', mood: null, breathe: false, crisis: false });
  assert.equal(B.parseReply(okBody('[[mood:weird]] hi')).mood, null);
  assert.throws(() => B.parseReply({ promptFeedback: { blockReason: 'SAFETY' } }), e => e.code === 'blocked');
  assert.throws(() => B.parseReply({ candidates: [] }), e => e.code === 'blocked');
  assert.throws(() => B.parseReply(okBody('[[mood:happy]]')), e => e.code === 'blocked');
});
test('ask maps HTTP errors to codes', async () => {
  let f = fakeFetch([{ status: 200, body: okBody('x') }]);
  await assert.rejects(withFetch(f).ask({ key: '', history: hist, system: 's' }), e => e.code === 'no_key'); assert.equal(f.calls.length, 0);
  f = fakeFetch([{ status: 400, body: { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid', details: [{ reason: 'API_KEY_INVALID' }] } } }]);
  await assert.rejects(withFetch(f).ask({ key: 'k', history: hist, system: 's' }), e => e.code === 'bad_key');
  f = fakeFetch([{ status: 403, body: {} }]);
  await assert.rejects(withFetch(f).ask({ key: 'k', history: hist, system: 's' }), e => e.code === 'bad_key');
  f = fakeFetch([{ status: 429, body: {} }]);
  await assert.rejects(withFetch(f).ask({ key: 'k', history: hist, system: 's' }), e => e.code === 'rate_limited'); assert.equal(f.calls.length, 2);
  f = fakeFetch([{ status: 503, body: {} }, { status: 200, body: okBody('[[mood:happy]] hi') }]);
  const r = await withFetch(f).ask({ key: 'k', history: hist, system: 's' });
  assert.equal(r.model, 'gemini-flash-latest'); assert.equal(r.text, 'hi');
  f = fakeFetch([new TypeError('Failed to fetch')]);
  await assert.rejects(withFetch(f).ask({ key: 'k', history: hist, system: 's' }), e => e.code === 'offline');
  f = fakeFetch([{ status: 500, body: {} }]);
  await assert.rejects(withFetch(f).ask({ key: 'k', history: hist, system: 's' }), e => e.code === 'failed');
});
test('ask sends key header, system, history and a short output limit', async () => {
  const f = fakeFetch([{ status: 200, body: okBody('[[mood:happy]] yo') }]);
  await withFetch(f).ask({ key: 'k1', history: [{ role: 'user', text: 'a' }, { role: 'model', text: 'b' }, { role: 'user', text: 'c' }], system: 'SYS' });
  const { url, init } = f.calls[0], body = JSON.parse(init.body);
  assert.ok(url.includes('gemini-flash-lite-latest:generateContent'));
  assert.equal(init.headers['x-goog-api-key'], 'k1');
  assert.ok(!url.includes('k1'));
  assert.equal(body.systemInstruction.parts[0].text, 'SYS');
  assert.deepEqual(body.contents.map(c => c.role + ':' + c.parts[0].text), ['user:a', 'model:b', 'user:c']);
  assert.ok(body.generationConfig.maxOutputTokens <= 1024);
});
test('parseReply joins text parts, skips thoughts, strips mid-text mood tags', () => {
  const r = B.parseReply({ candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: '[[mood:concerned]] Arey' }, { text: ' dost. [[mood:calm]] Saans lo.' }] } }] });
  assert.equal(r.text, 'Arey dost. Saans lo.'); assert.equal(r.mood, 'concerned');
});

test('review: sensorSummary uses hr, not the hrEst flag', () => {
  const s = B.sensorSummary({ stress: 40, stressLevel: 'MODERATE', trend: { label: 'steady' }, hr: 96, hrEst: true, risk: { level: 0, reasons: [] }, checkin: null });
  assert.ok(s.includes('96'), s); assert.ok(!/about 1 bpm/.test(s), s);
});
test('review: ask times out a stalled request', async () => {
  const hang = (url, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const Bt = load({ window: { fetch: hang, AbortController } }, 'store.js', 'brain.js').Brain;
  await assert.rejects(Bt.ask({ key: 'k', history: hist, system: 's', timeoutMs: 50 }), e => e.code === 'timeout');
});

test('crisis tag from the model is a second safety net and is stripped', () => {
  const r = B.parseReply({ candidates: [{ content: { parts: [{ text: '[[mood:concerned]] I am right here with you. [[crisis]]' }] } }] });
  assert.equal(r.crisis, true);
  assert.equal(r.text, 'I am right here with you.');
  assert.equal(B.parseReply({ candidates: [{ content: { parts: [{ text: '[[mood:happy]] yay' }] } }] }).crisis, false);
  assert.match(B.systemPrompt({ profile: {}, lang: 'en', snap: null }), /\[\[crisis\]\]/);
});
