'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./load');
const H = load('avatar.js');
const A = H.Avatar;
const prof = o => Object.assign({ animal: 'panda', fur: 'classic', accessory: 'none' }, o);
const balanced = s => { const open = (s.match(/<g[\s>]/g) || []).length, close = (s.match(/<\/g>/g) || []).length; return open === close && /^<svg[\s\S]*<\/svg>$/.test(s); };

test('every animal and mood renders a well-formed svg', () => {
  assert.deepEqual([...A.ANIMALS], ['panda', 'cat', 'bunny', 'bear']);
  for (const animal of A.ANIMALS) for (const mood of ['happy', 'calm', 'concerned', 'listening', 'sleepy']) for (const talking of [false, true]) {
    const s = A.svg(prof({ animal }), mood, talking);
    assert.ok(balanced(s), animal + '/' + mood); assert.ok(s.includes('mood-' + mood));
  }
});
test('animals have their own features', () => {
  assert.ok(A.svg(prof({}), 'happy').includes('class="patch"'));
  assert.ok(!A.svg(prof({ animal: 'cat' }), 'happy').includes('class="patch"'));
  assert.ok(A.svg(prof({ animal: 'cat' }), 'happy').includes('class="ear pointy"'));
  assert.ok(A.svg(prof({ animal: 'bunny' }), 'happy').includes('class="ear long"'));
});
test('accessories and fur apply', () => {
  for (const acc of A.ACCESSORIES.filter(a => a !== 'none')) assert.ok(A.svg(prof({ accessory: acc }), 'happy').includes('class="acc ' + acc + '"'), acc);
  assert.ok(!A.svg(prof({}), 'happy').includes('class="acc'));
  assert.notEqual(A.svg(prof({ fur: 'rose' }), 'happy'), A.svg(prof({ fur: 'mint' }), 'happy'));
});
test('unknown values fall back safely', () => {
  const s = A.svg(prof({ animal: '<script>', fur: '"x', accessory: 'crown' }), 'weird');
  assert.ok(s.includes('class="patch"')); assert.ok(!s.includes('<script')); assert.ok(s.includes('mood-happy'));
});
test('talking adds the talking class', () => {
  assert.ok(A.svg(prof({}), 'happy', true).includes('talking'));
  assert.ok(!A.svg(prof({}), 'happy', false).includes('talking'));
});
