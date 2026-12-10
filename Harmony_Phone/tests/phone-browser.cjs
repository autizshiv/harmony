'use strict';
// The phone build in a phone-sized Chrome, with a pretend Harmony band on "Bluetooth".
// Run: npm run web && node tests/phone-browser.cjs   (needs Playwright + Chrome, like the dashboard's browser tests)
const path = require('path'), fs = require('fs');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const URL = 'file://' + path.join(__dirname, '..', 'www', 'index.html');
const SHOTS = process.env.SHOTS; // folder for screenshots, optional
const fails = []; const check = (ok, name) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails.push(name); };

// Runs inside the page before anything else: a band that sends sketch-09 style lines in 20-byte pieces.
function fakeBand() {
  const w = window; w.__band = { calls: [], hr: 81, sos: 0, impact: 0, connected: false };
  const B = w.__band; let notify = null, onDisc = null, seq = 0, timer = 0;
  const line = () => JSON.stringify({ t: Date.now() % 1e7, seq: seq++, hr: B.hr, finger: true, ir: 90000, gsr: 1650, fsr: 40, fsr_peak: 60,
    acc_g: 1.0, acc_peak_g: 1.05, gyro_dps: 3.2, impact: false, impact_count: B.impact, sos: B.sosNow || false, sos_count: B.sos,
    gps_fix: false, lat: 0, lng: 0, sats: 0, ok: { ppg: true, mpu: true, oled: true } }) + '\n';
  const send = () => { if (!notify) return; const b = new TextEncoder().encode(line()); for (let i = 0; i < b.length; i += 20) notify(new DataView(b.slice(i, i + 20).buffer)); B.sosNow = false; };
  w.__harmonyTestBle = {
    initialize: async o => { B.calls.push('init'); }, isEnabled: async () => true, requestEnable: async () => {},
    getConnectedDevices: async () => [], getDevices: async () => [],
    requestLEScan: async (o, cb) => { B.calls.push('scan'); setTimeout(() => cb({ device: { deviceId: 'AA:BB:CC', name: 'Harmony' } }), 300); },
    stopLEScan: async () => {},
    connect: async (id, d) => { B.calls.push('connect'); onDisc = d; B.connected = true; },
    startNotifications: async (id, s, c, cb) => { notify = cb; clearInterval(timer); timer = setInterval(send, 1000); },
    disconnect: async () => { B.calls.push('disconnect'); B.connected = false; notify = null; clearInterval(timer); },
    write: async (id, s, c, v) => { B.calls.push('write:' + new TextDecoder().decode(v).trim()); }
  };
  B.drop = () => { notify = null; clearInterval(timer); B.connected = false; onDisc && onDisc('AA:BB:CC'); };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(fakeBand);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|status of 4\d\d/.test(m.text())) errors.push(m.text()); });
  const shot = async n => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
  const visible = sel => page.$eval(sel, el => !!(el.offsetWidth || el.offsetHeight)).catch(() => false);
  const tap = sel => page.tap(sel);
  await page.goto(URL);

  check(await page.$$eval('.tabbar button', b => b.map(x => x.textContent.trim()).join(',')) === 'Home,Readings,Bao,More', 'tab bar: Home, Readings, Bao, More');
  check(await page.$eval('html', h => h.classList.contains('phone') && h.dataset.tab === 'home'), 'opens on Home');
  check(await visible('#riskCard') && !(await visible('.readings')) && !(await visible('.talk')), 'Home shows the status only');
  check((await page.textContent('#srcUsb')).trim() === 'Band', 'source button says Band, not USB');

  await page.waitForFunction(() => /Band/.test(document.querySelector('.seg.on').textContent), null, { timeout: 8000 }).catch(() => {});
  check(await page.$eval('.seg.on', e => e.id) === 'srcUsb', 'connects to the band by itself');
  await page.waitForTimeout(2500);
  check(/Harmony band connected/.test(await page.textContent('#toast').catch(() => '')) || await page.evaluate(() => window.__band.calls.includes('connect')), 'connect toast / connect call');
  await shot('1-home-band');

  await tap('.tabbar [data-go=readings]');
  check(await visible('.readings') && await visible('.devsec') && !(await visible('#riskCard')), 'Readings tab shows tiles and the device list');
  check((await page.textContent('#hrVal')).trim() === '81', 'heart rate from the band shows (81)');
  await shot('2-readings');

  await page.evaluate(() => window.__band.drop());
  await page.waitForTimeout(400);
  check(/out of reach|Reconnecting/i.test(await page.textContent('body')), 'a drop says the band is out of reach');
  await page.waitForTimeout(2500);
  check(await page.evaluate(() => window.__band.connected && window.__band.calls.filter(c => c === 'connect').length >= 2), 'reconnects after a drop');

  await page.evaluate(() => { window.__band.sos++; window.__band.sosNow = true; });
  await page.waitForSelector('#banner:not([hidden])', { timeout: 6000 }).catch(() => {});
  check(await visible('#banner'), 'SOS from the band shows the banner');
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(300);
  const bTop = await page.$eval('#banner', b => b.getBoundingClientRect().top), navH = await page.$eval('.nav', n => n.offsetHeight);
  check(Math.abs(bTop - navH) < 3, 'banner stays under the top bar while scrolling (' + Math.round(bTop) + ' vs ' + navH + ')');
  await page.waitForTimeout(600);
  check(await page.evaluate(() => window.__band.calls.some(c => /^write:buzz:/.test(c))), 'band is told to buzz during an alert');
  await shot('3-sos-banner');
  await tap('#bOk'); await page.waitForTimeout(400);

  await tap('.tabbar [data-go=bao]');
  check(await visible('.talk') && await visible('#chatLog'), 'Bao tab shows the companion');
  const h = await page.$eval('#chatLog', e => e.getBoundingClientRect().height);
  const formBottom = await page.$eval('#chatForm', e => e.getBoundingClientRect().bottom), barTop = await page.$eval('.tabbar', e => e.getBoundingClientRect().top);
  check(h >= 200, 'chat is tall on a phone (' + Math.round(h) + ' px)');
  check(formBottom <= barTop + 1, 'message box sits above the tab bar');
  await shot('4-bao');

  await tap('.tabbar [data-go=home]');
  await page.click('#famSetup'); await page.waitForTimeout(700);
  check(await page.$eval('html', h => h.dataset.tab) === 'more' && await page.$eval('#alertsBox', d => d.open), '"Set up" family alerts opens the More tab');
  await shot('5-more');

  await tap('.tabbar [data-go=home]'); await tap('#srcSim'); await page.waitForTimeout(500);
  check(await page.evaluate(() => window.__band.calls.includes('disconnect')), 'choosing Simulator lets go of the band');
  check(await page.$eval('.seg.on', e => e.id) === 'srcSim', 'simulator runs again');
  check((await page.$$eval('.tabbar button', b => b.map(x => x.getBoundingClientRect().height))).every(x => x >= 44), 'tab buttons are at least 44 px tall');

  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails.length ? fails.length + ' CHECK(S) FAILED' : 'ALL CHECKS PASSED');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
