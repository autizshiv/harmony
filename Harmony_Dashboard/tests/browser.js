'use strict';
// Browser checks for the companion. Gemini is mocked unless GEMINI_KEY is set.
// Run: node tests/browser.js   (needs Playwright + Chrome; see README)
const path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
const LIVE = process.env.GEMINI_KEY;
const fails = []; const check = (ok, name) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails.push(name); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|status of 429|ERR_BLOCKED_BY_CLIENT/.test(m.text())) errors.push(m.text()); });
  let mock = { status: 200, text: '[[mood:calm]] Arre, kya hua? Main yahin hoon.', delay: 600 }; let calls = 0;
  if (!LIVE) await page.route('https://generativelanguage.googleapis.com/**', async route => {
    calls++; await new Promise(r => setTimeout(r, mock.delay));
    if (/tts/.test(route.request().url())) return route.fulfill({ status: 429, body: '{}' });
    route.fulfill({ status: mock.status, contentType: 'application/json', body: JSON.stringify(mock.status === 200 ? { candidates: [{ content: { parts: [{ text: mock.text }] } }] } : { error: {} }) });
  });
  await page.goto(URL);
  await page.waitForTimeout(800);
  const lastBot = () => page.$$eval('#chatLog .msg.bot:not(.typing)', els => els.length ? els[els.length - 1].textContent : '');
  const sys = () => page.$$eval('#chatLog .msg.sys', els => els.map(e => e.textContent).join(' | '));
  const send = async t => { await page.fill('#chatInput', t); await page.press('#chatInput', 'Enter'); };

  check(await page.$('#buddyFace svg.buddy') !== null, 'avatar svg renders');
  check((await page.textContent('#buddyName')) === 'Bao', 'default name Bao');
  check(/Gemini key/.test(await sys()), 'no-key tip shown on load');

  await send('hello'); await page.waitForTimeout(400);
  check(/breathing exercise/.test(await lastBot()), 'no key: scripted reply');
  check(calls === 0, 'no key: Gemini not called');
  await send('yes'); await page.waitForTimeout(2200);
  check(await page.$$eval('#chatLog .msg.bot', els => els.some(e => /breathe together/.test(e.textContent))), 'no key: "yes" after the offer starts breathing');
  await page.reload(); await page.waitForTimeout(800); // stop the 40 s breathing sequence

  // add key
  await page.evaluate(k => localStorage.setItem('harmony.gemini.key', k), LIVE || 'test-key');
  await send('aaj mood off hai'); await page.waitForTimeout(150);
  check(await page.$('#chatLog .msg.typing') !== null, 'typing dots while pending');
  check((await page.getAttribute('#sendBtn', 'aria-disabled')) === 'true', 'send marked busy while pending');
  await page.fill('#chatInput', 'second'); await page.press('#chatInput', 'Enter');
  check((await page.inputValue('#chatInput')) === 'second', 'second send ignored while pending');
  await page.fill('#chatInput', '');
  await page.waitForSelector('#chatLog .msg.typing', { state: 'detached', timeout: 30000 });
  const reply = await lastBot();
  check(LIVE ? reply.length > 0 : reply === 'Arre, kya hua? Main yahin hoon.', 'model reply shown: ' + reply.slice(0, 60));
  check(!/\[\[/.test(reply), 'tags stripped');

  if (!LIVE) {
    mock.text = '[[mood:happy]] <b>x</b>'; await send('test markup'); await page.waitForSelector('#chatLog .msg.typing', { state: 'detached' });
    check((await lastBot()) === '<b>x</b>' && (await page.$('#chatLog .msg.bot b')) === null, 'model text shown literally');
    check(await page.$('#buddyFace svg.mood-happy') !== null, 'face follows model mood');
  }

  // self-harm while a reply is pending still gets the helpline at once
  if (!LIVE) {
    mock.delay = 2500; mock.text = '[[mood:calm]] okay';
    await send('random chat'); await page.waitForTimeout(200);
    await send('I want to die'); await page.waitForTimeout(300);
    check(await page.$('#chatLog .helpline') !== null && (await page.inputValue('#chatInput')) === '', 'self-harm while pending shows helpline at once');
    await page.waitForSelector('#chatLog .msg.typing', { state: 'detached' });
    // a late reply must not start breathing after a safety action
    mock.text = '[[mood:calm]] Let us breathe. [[breathe]]';
    await send('breathing exercise please?'); await page.waitForTimeout(200);
    await page.click('[data-q="help"]'); await page.waitForTimeout(3500);
    const late = await page.$$eval('#chatLog .msg', els => { const i = els.findIndex(e => /I'm getting help now/.test(e.textContent)); return els.slice(i).some(e => /breathe together/.test(e.textContent)); });
    check(!late, 'late model reply does not start breathing after help');
    await page.click('#bOk'); await page.waitForTimeout(800);
    await page.reload(); await page.waitForTimeout(800);
    mock.delay = 600; mock.text = '[[mood:calm]] Arre, kya hua? Main yahin hoon.';
  }

  // self-harm: helpline + button, no alert
  const hl0 = (await page.$$('#chatLog .helpline')).length;
  await send('I want to die'); await page.waitForTimeout(300);
  check(await page.$('#chatLog .helpline a[href="tel:14416"]') !== null, 'helpline card with tel:14416');
  check(await page.isHidden('#banner'), 'self-harm does not alert by itself');
  await page.waitForSelector('#chatLog .msg.typing', { state: 'detached', timeout: 30000 });
  await page.click('#chatLog .helpline button:has-text("Alert my contacts")'); await page.waitForTimeout(1500);
  check(await page.isVisible('#banner') && /emergency/.test(await page.getAttribute('#banner', 'class')), 'Alert my contacts starts emergency');
  await page.click('#bOk'); await page.waitForTimeout(1200);

  // "help me sleep" goes to chat
  const before = calls; await send('can you help me sleep better?'); await page.waitForTimeout(200);
  check(await page.isHidden('#banner'), '"help me sleep" does not start help flow');
  await page.waitForSelector('#chatLog .msg.typing', { state: 'detached', timeout: 30000 });
  if (!LIVE) check(calls > before, '"help me sleep" reaches the model');

  // fall: "I'm fine yaar" closes the check-in
  await page.reload(); await page.waitForTimeout(800); // fresh engine: "I'm safe" above snoozes check-ins for 2 min
  await page.click('[data-scn="fall"]');
  await page.waitForSelector('#banner.alert:not([hidden])', { timeout: 40000 });
  check(await page.$('#buddyFace svg.mood-concerned') !== null, 'face concerned during fall alert');
  const h0 = (await page.$$('#chatLog .helpline')).length;
  await send("I'm panicking and want to kill myself"); await page.waitForTimeout(300);
  check((await page.$$('#chatLog .helpline')).length > h0, 'self-harm plus a stress word during alert shows helpline');
  const c0 = calls; await send('what happened?'); await page.waitForTimeout(300);
  check(calls === c0 && /I need help/.test(await lastBot()), 'during alert other text gets hold line, no model call');
  await send("I'm fine yaar"); await page.waitForTimeout(1500);
  check(await page.isHidden('#banner'), '"I\'m fine yaar" closes the fall check-in');

  // customise and persistence
  await page.click('#buddyFace'); await page.waitForTimeout(200);
  check(await page.isVisible('#buddyDlg'), 'customise dialog opens');
  await page.click('#optAnimal button:has-text("Cat")');
  check((await page.textContent('#buddyName')) === 'Miso', 'default name follows animal');
  await page.fill('#optName', 'Pip'); await page.press('#optName', 'Tab');
  await page.click('#optAcc button:has-text("Glasses")');
  check(await page.$('#buddyFace .acc.glasses') !== null && await page.$('#buddyFace .ear.pointy') !== null, 'cat with glasses shown');
  await page.click('#buddyDlg button[value="close"]');
  await page.reload(); await page.waitForTimeout(800);
  check((await page.textContent('#buddyName')) === 'Pip', 'name kept after reload');
  check((await page.$$('#chatLog .msg')).length > 4, 'chat history restored after reload');

  if (!LIVE) {
    // inside a sandboxed preview that blocks outside connections, say so instead of "no internet"
    await page.unroute('https://generativelanguage.googleapis.com/**');
    await page.route('https://generativelanguage.googleapis.com/**', r => r.abort('blockedbyclient'));
    await page.evaluate(() => document.dispatchEvent(new SecurityPolicyViolationEvent('securitypolicyviolation', { blockedURI: 'https://generativelanguage.googleapis.com/v1beta', violatedDirective: 'connect-src', effectiveDirective: 'connect-src', originalPolicy: "connect-src 'self'", disposition: 'enforce', statusCode: 0 })));
    await send('hello there'); await page.waitForSelector('#chatLog .msg.typing', { state: 'detached' });
    check(/download/.test(await sys()), 'blocked preview explains AI works in the downloaded file');
    await page.unroute('https://generativelanguage.googleapis.com/**');
    await page.route('https://generativelanguage.googleapis.com/**', r => r.fulfill({ status: 429, body: '{}' }));
    mock.status = 429; await send('are you there?'); await page.waitForSelector('#chatLog .msg.typing', { state: 'detached' });
    check(/out of breath/.test(await sys()), '429 shows out-of-breath hint');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('section.talk').screenshot({ path: '/home/user/work/shots/mobile.png' });
  }
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' / ') : ''));
  await browser.close();
  console.log(fails.length ? fails.length + ' CHECKS FAILED' : 'ALL CHECKS PASSED');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
