'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { load, memStorage } = require('./load');

test('profile starts with defaults and merges saves', () => {
  const H = load('store.js');
  assert.equal(H.Store.profile().name, 'Bao');
  assert.equal(H.Store.profile().animal, 'panda');
  const p = H.Store.saveProfile({ name: 'Pip' });
  assert.equal(p.name, 'Pip'); assert.equal(p.animal, 'panda');
  assert.equal(H.Store.profile().name, 'Pip');
  assert.equal(H.Store.persistent, true);
});
test('settings survive a reload of the page', () => {
  const ls = memStorage();
  load({ window: { localStorage: ls } }, 'store.js').Store.saveProfile({ animal: 'cat', userName: 'Pritam' });
  const p = load({ window: { localStorage: ls } }, 'store.js').Store.profile();
  assert.equal(p.animal, 'cat'); assert.equal(p.userName, 'Pritam');
});
test('history keeps the newest 20 turns', () => {
  const H = load('store.js');
  for (let i = 0; i < 25; i++) H.Store.pushHistory(i % 2 ? 'model' : 'user', 'm' + i);
  const h = H.Store.history();
  assert.equal(h.length, 20); assert.equal(h[0].text, 'm5'); assert.equal(h[19].text, 'm24'); assert.equal(h[19].role, 'user');
  H.Store.clearHistory(); assert.equal(H.Store.history().length, 0);
});
test('key is trimmed and an empty key removes it', () => {
  const H = load('store.js');
  H.Store.setKey('  abc '); assert.equal(H.Store.key(), 'abc');
  H.Store.setKey(''); assert.equal(H.Store.key(), '');
});
test('corrupt saved data falls back to defaults', () => {
  const ls = memStorage(); ls.setItem('harmony.companion.profile', '{oops'); ls.setItem('harmony.companion.history', 'nope');
  const H = load({ window: { localStorage: ls } }, 'store.js');
  assert.equal(H.Store.profile().name, 'Bao'); assert.equal(H.Store.history().length, 0);
});
test('falls back when localStorage throws', () => {
  const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const H = load({ window: { localStorage: bad } }, 'store.js');
  assert.equal(H.Store.persistent, false);
  H.Store.saveProfile({ name: 'Zed' }); assert.equal(H.Store.profile().name, 'Zed');
  H.Store.setKey('k'); assert.equal(H.Store.key(), 'k');
});
test('localStorage getter itself throwing is handled', () => {
  const win = {}; Object.defineProperty(win, 'localStorage', { get() { throw new Error('denied'); }, enumerable: true });
  const H = load({ window: win }, 'store.js');
  assert.equal(H.Store.persistent, false); assert.equal(H.Store.profile().name, 'Bao');
});

test('an ElevenLabs key pasted in the Gemini box is moved to its own box', () => {
  const { load } = require('./load');
  const S = load('store.js').Store;
  S.setKey('sk_' + 'a1'.repeat(24));
  assert.equal(S.fixSwappedKey(), true);
  assert.equal(S.key(), ''); assert.equal(S.elevenKey(), 'sk_' + 'a1'.repeat(24));
  S.setKey('AIzaSyExample'); assert.equal(S.fixSwappedKey(), false); assert.equal(S.key(), 'AIzaSyExample');
  assert.equal(S.looksEleven('AIzaSyExample'), false);
});
