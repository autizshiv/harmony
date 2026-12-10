'use strict';
// Browser checks for family alerts, the two-stage countdown, the breathing coach and the stress check-in.
// Telegram and ntfy are faked; nothing leaves this computer. Run: node tests/browser-safety.js
const path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0';
const fails = []; const check = (ok, name) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails.push(name); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_BLOCKED_BY_CLIENT|generativelanguage|status of (400|429|500)/.test(m.text())) errors.push(m.text()); });
  const sent = []; let updates = [];
  const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  await page.route('https://api.telegram.org/**', async route => {
    const req = route.request(), method = req.url().split('/').pop(), body = Object.fromEntries(new URLSearchParams(req.postData() || ''));
    sent.push({ method, body });
    if (method === 'getUpdates') { const u = updates; updates = []; return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ ok: true, result: u }) }); }
    if (method === 'sendMessage' && body.chat_id === '999') return route.fulfill({ status: 400, headers: cors, body: JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }) });
    route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ ok: true, result: { message_id: 1 } }) });
  });
  const ntfy = []; await page.route('https://ntfy.sh/**', route => { ntfy.push(JSON.parse(route.request().postData())); route.fulfill({ status: 200, headers: cors, body: '{}' }); });
  await page.route('https://generativelanguage.googleapis.com/**', route => {
    if (/tts/.test(route.request().url())) return route.fulfill({ status: 429, body: '{}' });
    const said = route.request().postData() || '';
    const text = /nobody would even notice/.test(said) ? '[[mood:concerned]] That sounds really heavy. I am here with you. [[crisis]]' : '[[mood:calm]] Okay.';
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) });
  });
  await page.goto(URL); await page.waitForTimeout(600);
  const log = () => page.$$eval('#logBody tr', r => r.map(x => x.textContent).join('\n'));
  const msgs = () => sent.filter(s => s.method === 'sendMessage');

  /* ---- the AI's [[crisis]] tag shows the helpline when the rules miss an indirect hint ---- */
  await page.evaluate(() => localStorage.setItem('harmony.gemini.key', 'test-key'));
  await page.fill('#chatInput', "honestly I'm done with all of it, nobody would even notice"); await page.press('#chatInput', 'Enter');
  await page.waitForTimeout(1500);
  check(await page.$('#chatLog .msg.helpline') !== null && !/\[\[/.test(await page.textContent('#chatLog')), 'AI crisis tag shows the helpline card');
  await page.evaluate(() => localStorage.removeItem('harmony.gemini.key'));

  /* ---- family alerts off: emergency says nobody was told ---- */
  check(/Family alerts are off/.test(await page.textContent('#famState')), 'hero says family alerts are off');
  await page.click('[data-scn="sos"]'); await page.waitForTimeout(2200);
  check(/not set up/.test(await page.textContent('#bNote')), 'emergency without setup says nobody was told');
  check(/simulated/.test(await page.$$eval('#chatLog .msg.bot', e => e.map(x => x.textContent).join(' '))), 'chat keeps the simulated wording without setup');
  await page.click('#bOk'); await page.waitForTimeout(600);

  /* ---- settings: find chats, test ---- */
  await page.click('#famSetup'); await page.waitForTimeout(500);
  check(await page.evaluate(() => document.getElementById('alertsBox').open), 'Set up opens the Family alerts settings');
  await page.fill('#alToken', TOKEN); await page.press('#alToken', 'Tab');
  updates = [{ update_id: 1, message: { chat: { id: 111111, first_name: 'Mom', type: 'private' } } }, { update_id: 2, message: { chat: { id: 999, first_name: 'Old', type: 'private' } } }];
  await page.click('#alFind'); await page.waitForTimeout(500);
  check((await page.$$('#alFound .chip')).length === 2, 'find chats lists people who pressed Start');
  await page.click('#alFound .chip:first-child'); await page.waitForTimeout(200);
  check((await page.inputValue('#alChats')) === '111111', 'tapping a name adds its chat ID');
  await page.fill('#alWearer', 'Aai'); await page.press('#alWearer', 'Tab');
  await page.fill('#alNtfy', 'harmony-fam-x7q2'); await page.press('#alNtfy', 'Tab');
  check(/on \(2 contacts\)/.test(await page.textContent('#famState')), 'hero shows alerts on with 2 contacts');
  await page.click('#alTest'); await page.waitForTimeout(800);
  check(/^Sent: Telegram 1\/1, ntfy 1\/1/.test(await page.textContent('#alMsg')), 'test alert sent on both channels');
  check(/Harmony test alert/.test(msgs().pop().body.text), 'test message text');
  await page.fill('#alChats', '111111, 999'); await page.press('#alChats', 'Tab');
  await page.click('#alTest'); await page.waitForTimeout(800);
  check(/Telegram 1\/2.*tap Start/.test(await page.textContent('#alMsg')), 'a bad chat is explained');
  await page.fill('#alChats', '111111'); await page.press('#alChats', 'Tab');

  /* ---- fall: stage 1, stage 2, alert with map, ack, all clear ---- */
  await page.evaluate(() => { window.Harmony.config.alertTimeout = 6; window.Harmony.config.finalCountdown = 5; });
  sent.length = 0; ntfy.length = 0;
  await page.click('[data-scn="fall"]');
  await page.waitForSelector('#banner.alert:not([hidden])', { timeout: 40000 });
  check(true, 'fall opens stage 1 check-in');
  await page.waitForSelector('#banner.final:not([hidden])', { timeout: 15000 });
  check(/Telling your family soon/.test(await page.textContent('#bTitle')) && (await page.textContent('#bHelp')) === 'Send now', 'stage 2 final countdown with Send now');
  check(msgs().length === 0, 'nobody told during the countdowns');
  await page.waitForSelector('#banner.emergency:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(1200);
  const em = msgs()[0];
  check(!!em && /Aai may have fallen/.test(em.body.text) && /google\.com\/maps\/search\/\?api=1&amp;query=1[0-9.]+,7[0-9.]+/.test(em.body.text) && /112/.test(em.body.text), 'emergency message: who, map link, 112');
  check(!!em && /ack:/.test(em.body.reply_markup || ''), "message has an I've got it button");
  check(ntfy.length === 1 && ntfy[0].priority === 5 && /maps/.test(ntfy[0].click), 'ntfy urgent with map click');
  check(/family has been sent your location/.test(await page.textContent('#bNote')), 'banner says family was told');
  check(/Family alert sent: Telegram 1\/1, ntfy 1\/1/.test(await log()), 'log records channels and time');
  const ackId = /ack:(\w+)/.exec(em.body.reply_markup)[1];
  updates = [{ update_id: 10, callback_query: { id: 'q1', data: 'ack:' + ackId, from: { first_name: 'Mom' } } }];
  await page.waitForTimeout(5000);
  check(/Mom has seen your alert/.test(await page.textContent('#bNote')), 'ack from Telegram shows on the banner');
  check(sent.some(s => s.method === 'answerCallbackQuery') && msgs().some(m => /Mom is on it/.test(m.body.text)), 'ack answered and shared');
  check(/Mom has seen your alert and will get in touch/.test(await page.$$eval('#chatLog .msg.bot', e => e.map(x => x.textContent).join(' '))), 'companion tells the wearer');
  await page.click('#bOk'); await page.waitForTimeout(2500);
  check(msgs().some(m => /all clear/.test(m.body.text)), 'cancel sends all clear');

  /* ---- I'm okay during the final countdown: nobody told ---- */
  await page.reload(); await page.waitForTimeout(800); // "I'm safe" quiets falls for 2 min by design; start fresh
  await page.evaluate(() => { window.Harmony.config.alertTimeout = 6; window.Harmony.config.finalCountdown = 5; });
  sent.length = 0;
  await page.click('[data-scn="fall"]');
  await page.waitForSelector('#banner.final:not([hidden])', { timeout: 40000 });
  await page.click('#bOk'); await page.waitForTimeout(7000);
  check(msgs().length === 0 && await page.isHidden('#banner'), "I'm okay in the final countdown stops the alert");
  await page.click('[data-scn="getup"]'); await page.waitForTimeout(16000);

  /* ---- breathing coach by hand ---- */
  await page.click('[data-scn="rest"]');
  await page.click('#breatheBtn'); await page.waitForTimeout(300);
  check(await page.isVisible('#coachDlg'), 'coach opens from the Stress tile');
  await page.click('#coachGo'); await page.waitForTimeout(1000);
  check((await page.textContent('#coachCue')) === 'Breathe in', 'cue: breathe in');
  await page.waitForTimeout(3600);
  check((await page.textContent('#coachCue')) === 'Breathe out', 'cue: breathe out after 4 s');
  check(/Breath 1 of 6/.test(await page.textContent('#coachSub')), 'counts breaths');
  const scale = await page.$eval('#orb', o => o.style.transform);
  check(/scale\(/.test(scale), 'circle animates');
  await page.click('#coachClose'); await page.waitForTimeout(300);
  check(!(await page.isVisible('#coachDlg')) && /stopped after/.test(await log()), 'closing early stops without a result');

  /* ---- an alert closes the coach ---- */
  await page.click('#breatheBtn'); await page.click('#coachGo'); await page.waitForTimeout(500);
  await page.$eval('[data-scn="sos"]', b => b.click()); await page.waitForTimeout(2200); // stands in for the pad: the page is behind the coach
  check(!(await page.isVisible('#coachDlg')) && await page.isVisible('#banner'), 'SOS closes the coach and shows the banner ' + await page.evaluate(() => [document.getElementById('coachDlg').open, document.getElementById('banner').className, document.getElementById('banner').hidden].join(' ')));
  await page.click('#bOk'); await page.waitForTimeout(2500);

  /* ---- stress rises: explained check-in, breathe, before/after ---- */
  await page.evaluate(() => localStorage.setItem('harmony.nudges', '[]'));
  await page.reload(); await page.waitForTimeout(25000); // baseline
  await page.click('[data-scn="stress"]');
  await page.waitForSelector('#chatLog .msg.nudge', { timeout: 60000 });
  const ntext = await page.textContent('#chatLog .msg.nudge');
  check(/I noticed your stress going up: .*(heart rate|skin response)/.test(ntext) && /sitting still/.test(ntext) && /could be wrong/.test(ntext), 'check-in explains which readings moved: ' + ntext.slice(0, 90));
  check(/Companion check-in: Stress Index/.test(await log()), 'check-in logged');
  await page.click('#chatLog .msg.nudge .pill.solid');
  await page.waitForTimeout(500);
  check(await page.isVisible('#coachDlg') && (await page.textContent('#coachGo')) === 'Stop', 'Breathe with me starts the coach');
  await page.waitForTimeout(61500);
  check(/Heart rate \d+ → \d+ bpm/.test(await page.textContent('#coachResult')), 'before/after result: ' + await page.textContent('#coachResult'));
  check(await page.isHidden('#banner') || !/alert|final|emergency/.test(await page.getAttribute('#banner', 'class')), 'no alarm while breathing through stress');
  check(/took it up 1 time/.test(await page.textContent('#coachYield')), 'check-in yield counted');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('harmony.breath.sessions')).length) >= 1, 'session saved');
  await page.click('#coachClose');

  check(!errors.length, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails.length ? fails.length + ' FAILED' : 'ALL CHECKS PASSED');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
