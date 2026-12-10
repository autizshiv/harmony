'use strict';
// Family alerts: message content and sending, with Telegram and ntfy faked.
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { Alerts } = load('alerts.js');
const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0';

function fakePost(handler) {
  const calls = [];
  const post = async (url, params, type) => { calls.push({ url, params, type }); return handler(url, params, type); };
  return { calls, post };
}
const same = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b)); // values come from another vm realm
const okTg = result => ({ status: 200, json: { ok: true, result: result || {} } });

test('settings checks', () => {
  assert.ok(Alerts.tokenOk(TOKEN));
  assert.ok(!Alerts.tokenOk('hello'));
  same(Alerts.chatList('123456789, 987654321;123456789 junk -1001234'), ['123456789', '987654321', '-1001234']);
  same(Alerts.ntfyTarget('harmony-x7q2'), { server: 'https://ntfy.sh/', topic: 'harmony-x7q2' });
  same(Alerts.ntfyTarget('https://ntfy.sh/fam'), { server: 'https://ntfy.sh/', topic: 'fam' });
  assert.strictEqual(Alerts.ntfyTarget('https://ntfy.example.org/fam'), null);
  assert.strictEqual(Alerts.ntfyTarget('bad topic!'), null);
  assert.ok(!Alerts.configured({ token: TOKEN, chats: '' }));
  assert.ok(Alerts.configured({ token: TOKEN, chats: '123456' }));
  assert.ok(Alerts.configured({ token: '', chats: '', ntfy: 'abc' }));
});

test('emergency message has who, why, map link with fix age, time and 112', () => {
  const now = Date.UTC(2026, 11, 5, 14, 0, 0);
  const m = Alerts.compose({ kind: 'emergency', origin: 'fall', wearer: 'Aai', reasons: ['No reply to two check-ins (45 s)', 'Impact 3.2 g'], hr: 97.4, fix: { lat: 18.463612, lng: 73.868245, at: now - 4000 }, now, ackId: 'a1' });
  assert.match(m.title, /Aai may have fallen/);
  assert.match(m.html, /Why: No reply to two check-ins \(45 s\) · Impact 3\.2 g/);
  assert.match(m.html, /Heart rate: 97 bpm/);
  assert.match(m.html, /<a href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=18\.463612,73\.868245">Open in Google Maps<\/a> \(GPS fix 4 s old\)/);
  assert.match(m.plain, /query=18\.463612,73\.868245/);
  assert.match(m.html, /call 112/);
  assert.strictEqual(m.ackId, 'a1');
});

test('no GPS fix is said plainly, and text is escaped', () => {
  const m = Alerts.compose({ kind: 'emergency', origin: 'sos', wearer: '<b>x</b>', reasons: [], fix: null });
  assert.match(m.html, /no GPS fix yet/);
  assert.ok(!m.html.includes('<b>x</b>'));
  assert.strictEqual(m.map, null);
});

test('send goes to every chat and ntfy, with the ack button on emergencies', async () => {
  const f = fakePost(url => url.includes('ntfy') ? { status: 200, json: {} } : okTg());
  let t = 0; const clock = () => (t += 100);
  const msg = Alerts.compose({ kind: 'emergency', origin: 'sos', wearer: 'Aai', fix: { lat: 18.4, lng: 73.8, at: 0 }, ackId: 'z9' });
  const res = await Alerts.send({ token: TOKEN, chats: '111111, 222222', ntfy: 'fam-topic' }, msg, { post: f.post, clock });
  assert.strictEqual(res.length, 3);
  assert.ok(res.every(r => r.ok));
  const tg = f.calls.filter(c => c.url.includes('api.telegram.org'));
  assert.strictEqual(tg.length, 2);
  assert.ok(tg[0].url.endsWith('/bot' + TOKEN + '/sendMessage'));
  assert.strictEqual(tg[0].params.parse_mode, 'HTML');
  assert.match(tg[0].params.reply_markup, /ack:z9/);
  const n = f.calls.find(c => c.url === 'https://ntfy.sh/');
  assert.strictEqual(n.type, 'json');
  assert.strictEqual(n.params.priority, 5);
  assert.strictEqual(n.params.click, msg.map);
  const s = Alerts.summary(res);
  assert.ok(s.ok && s.all);
  assert.match(s.text, /^Telegram 2\/2, ntfy 1\/1 in \d\.\d s$/);
});

test('errors are explained, and one bad chat does not stop the others', async () => {
  const f = fakePost((url, p) => p.chat_id === '222222' ? { status: 400, json: { ok: false, description: 'Bad Request: chat not found' } } : okTg());
  const res = await Alerts.send({ token: TOKEN, chats: '111111 222222' }, Alerts.compose({ kind: 'test' }), { post: f.post });
  const s = Alerts.summary(res);
  assert.ok(s.ok && !s.all);
  assert.match(s.text, /Telegram 1\/2/);
  assert.match(s.text, /must open your bot and tap Start/);
  const off = await Alerts.send({ token: TOKEN, chats: '111111' }, Alerts.compose({ kind: 'test' }), { post: async () => { throw Object.assign(new Error('x'), { code: 'offline' }); } });
  assert.strictEqual(off[0].error, 'no connection');
  const bad = await Alerts.send({ token: TOKEN, chats: '111111' }, Alerts.compose({ kind: 'test' }), { post: async () => ({ status: 401, json: { ok: false } }) });
  assert.match(bad[0].error, /token is wrong/);
});

test('find chats lists people who pressed Start', async () => {
  const f = fakePost(() => okTg([
    { update_id: 1, message: { chat: { id: 111111, first_name: 'Mom', type: 'private' } } },
    { update_id: 2, message: { chat: { id: 111111, first_name: 'Mom', type: 'private' } } },
    { update_id: 3, my_chat_member: { chat: { id: -100555, title: 'Family', type: 'group' } } }
  ]));
  const chats = await Alerts.findChats(TOKEN, { post: f.post });
  same(chats.map(c => c.id + ':' + c.name), ['111111:Mom', '-100555:Family']);
  await assert.rejects(Alerts.findChats('nope', { post: f.post }), /bot token/);
});

test('ack: a tap on "I\'ve got it" is found and answered', async () => {
  const f = fakePost((url, p) => url.endsWith('getUpdates') ? okTg([
    { update_id: 7, callback_query: { id: 'q1', data: 'ack:old', from: { first_name: 'Dad' } } },
    { update_id: 8, callback_query: { id: 'q2', data: 'ack:a1', from: { first_name: 'Mom' } } }
  ]) : okTg(true));
  const state = {};
  assert.strictEqual(await Alerts.checkAck(TOKEN, 'a1', state, { post: f.post }), 'Mom');
  assert.strictEqual(state.offset, 9);
  assert.strictEqual(f.calls.filter(c => c.url.endsWith('answerCallbackQuery')).length, 2);
});

test('in the desktop app, alerts go through the main process', async () => {
  const calls = [];
  const H2 = load({ window: { URLSearchParams, harmonyApp: { net: { post: async (url, body, ctype) => { calls.push({ url, body, ctype }); return { status: 200, text: '{"ok":true,"result":{}}' }; } } } } }, 'alerts.js');
  const res = await H2.Alerts.send({ token: TOKEN, chats: '111111' }, H2.Alerts.compose({ kind: 'test' }));
  assert.ok(res[0].ok);
  assert.match(calls[0].url, /^https:\/\/api\.telegram\.org\/bot/);
  assert.match(calls[0].ctype, /x-www-form-urlencoded/);
  assert.match(calls[0].body, /chat_id=111111/);
  const H3 = load({ window: { URLSearchParams, harmonyApp: { net: { post: async () => { throw new Error('offline'); } } } } }, 'alerts.js');
  const off = await H3.Alerts.send({ token: TOKEN, chats: '111111' }, H3.Alerts.compose({ kind: 'test' }));
  assert.strictEqual(off[0].error, 'no connection');
});
