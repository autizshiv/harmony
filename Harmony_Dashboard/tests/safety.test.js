'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./load');
const H = load('safety.js');
const c = (t, ci = null) => H.Safety.classify(t, ci);

test('clear help requests start the help flow', () => {
  for (const t of ['I need help', 'please help me', 'emergency!', 'मुझे मदद चाहिए', 'बचाओ', 'मला मदत करा', 'someone help', 'I feel unsafe'])
    assert.equal(c(t).kind, 'help', t);
});
test('everyday words that look like danger go to chat', () => {
  for (const t of ['can you help me sleep better?', 'my knee hurts', 'this exam is killing me', 'help me with my homework pls'])
    assert.equal(c(t).kind, 'chat', t);
});
test('self-harm phrases are flagged without starting the help flow', () => {
  for (const t of ['I want to die', 'i wanna kill myself', 'there is no point living', 'मैं मरना चाहता हूँ', 'मला जगायचं नाही', "I don't want to live anymore"]) {
    assert.equal(c(t).selfHarm, true, t); assert.notEqual(c(t).kind, 'help', t);
  }
  assert.equal(c('I need help, I want to die').kind, 'help');
  assert.equal(c('I need help, I want to die').selfHarm, true);
  assert.equal(c('i could die laughing').selfHarm, false);
  assert.equal(c('hello').selfHarm, false);
});
test('during a check-in, ok and breathing words work and negation blocks ok', () => {
  const g = { variant: 'gentle' }, a = { variant: 'alert' }, e = { variant: 'emergency' };
  assert.equal(c("I'm fine yaar", a).kind, 'ok');
  assert.equal(c('theek hoon', g).kind, 'ok');
  assert.equal(c('ठीक हूँ', a).kind, 'ok');
  assert.equal(c("I'm okay", e).kind, 'ok');
  assert.equal(c("I'm not fine", g).kind, 'chat');
  assert.equal(c("I'm not okay", a).kind, 'hold');
  assert.equal(c('nahi theek nahi hoon', a).kind, 'hold');
  assert.equal(c('मी ठीक नाही', g).kind, 'chat');
  assert.equal(c('feeling anxious', g).kind, 'breathe');
  assert.equal(c('what?', a).kind, 'hold');
  assert.equal(c('what?', e).kind, 'hold');
  assert.equal(c('what?', g).kind, 'chat');
});
test('with no check-in open, ok and breathing words go to chat', () => {
  assert.equal(c("I'm fine", null).kind, 'chat');
  assert.equal(c('feeling anxious', null).kind, 'chat');
});

// ---- final review fixes ----
test('review: bare and Hinglish help requests start the help flow', () => {
  for (const t of ['help', 'Help', 'help!', 'HELP!!', 'help please', 'pls help', 'mujhe help chahiye', 'help karo', 'मदद', 'मुझे मदद की ज़रूरत है', 'मदत', 'help me'])
    assert.equal(c(t).kind, 'help', t);
});
test('review: falls and medical red flags start the help flow', () => {
  for (const t of ['I fell', 'I fell down and cant get up', 'chest pain', "I can't breathe", 'मैं गिर गया', 'सीने में दर्द हो रहा है'])
    assert.equal(c(t).kind, 'help', t);
  assert.equal(c("I can't breathe", { variant: 'alert' }).kind, 'help');
  for (const t of ['I fell asleep in class', 'I fell in love lol']) assert.equal(c(t).kind, 'chat', t);
});
test('review: questions and topics that mention help go to chat', () => {
  for (const t of ['can you help me?', 'please help me sleep', 'help me breathe better', 'I need help with my essay', 'what is the emergency number?', "I'm scared to go out"])
    assert.equal(c(t).kind, 'chat', t);
});
test('review: negated or symptom answers never close a check-in', () => {
  const a = { variant: 'alert' };
  for (const t of ['मला बरं वाटत नाही', 'bara vatat nahi', 'मैं ठीक महसूस नहीं कर रहा', "I don't think I'm okay", 'I don’t feel ok', "I'm far from fine", 'good morning', 'ok but my chest hurts a lot'])
    assert.notEqual(c(t, a).kind, 'ok', t);
  for (const t of ["I'm fine yaar", 'yes I am okay', 'theek hoon', 'ठीक हूँ', 'मी बरा आहे', 'all good', 'ok']) assert.equal(c(t, a).kind, 'ok', t);
});
test('review: accidental injuries are not self-harm', () => {
  for (const t of ['I fell and hurt myself', 'I hurt myself playing football', 'I cut myself while cooking']) assert.equal(c(t).selfHarm, false, t);
  assert.equal(c('I hurt myself on purpose').selfHarm, true);
  assert.equal(c('so stressed I want to die', { variant: 'gentle' }).selfHarm, true);
});
test('review: fallbackIntent keeps the old scripted handling without a key', () => {
  const f = H.Safety.fallbackIntent;
  assert.equal(f("I'm fine", null), 'glad');
  assert.equal(f('feeling anxious', null), 'breathe');
  assert.equal(f('yes', 'breathe'), 'breathe');
  assert.equal(f('haan', 'breathe'), 'breathe');
  assert.equal(f('yes', null), 'other');
  assert.equal(f('tell me a joke', null), 'other');
});
