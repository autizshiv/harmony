// Harmony on iPhone and Android. Loaded before the dashboard scripts: it gives the page the same
// window.harmonyApp bridge the Mac app has (band link, mic, network), then adds phone touches:
// a tab bar, haptics, lock-screen notifications with answer buttons, the phone's own speech
// recogniser, the phone's location for family alerts, and (Android) a keep-running notification.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { Haptics } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { App } from '@capacitor/app';
import { Geolocation } from '@capacitor/geolocation';
import { BandLink } from './band.js';
import { makeSpeechClass } from './speech.js';
import { makeSynthesis } from './tts.js';
import { makeNet } from './net.js';
import { installTabs } from './tabs.js';
import { vibratePattern } from './haptics.js';

const native = Capacitor.isNativePlatform();
const platform = Capacitor.getPlatform(); // 'ios' | 'android' | 'web'
const ForegroundService = registerPlugin('ForegroundService');

/* ---------------- the band, over Bluetooth ---------------- */
// (tests/phone-browser.js swaps in a pretend band through window.__harmonyTestBle)
const band = new BandLink(window.__harmonyTestBle || BleClient, { platform });
const net = makeNet(CapacitorHttp, (...a) => window.fetch(...a));

/* ---------------- the phone's location, for family alerts when the band has no GPS fix ---------------- */
let phoneFix = null, watching = false;
function watchLocation() {
  if (watching) return;
  watching = true;
  const got = p => { if (p && p.coords) phoneFix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now(), phone: true }; };
  if (!native) {
    if (navigator.geolocation) navigator.geolocation.watchPosition(got, () => { watching = false; }, { enableHighAccuracy: false, maximumAge: 60000, timeout: 30000 });
    return;
  }
  Geolocation.watchPosition({ enableHighAccuracy: false, maximumAge: 60000, timeout: 30000 }, (p, err) => { if (err) watching = false; else got(p); })
    .catch(() => { watching = false; });
}
const alertsOn = () => { try { const a = JSON.parse(localStorage.getItem('harmony.alerts') || 'null'); return !!(a && (a.token || a.ntfy)); } catch (e) { return false; } };

window.harmonyApp = {
  isApp: true,
  phone: true,
  platform,
  link: 'ble',
  linkName: 'Band',
  serial: {
    want: on => band.want(!!on),
    status: async () => band.status,
    onStatus: cb => band.onStatus(cb),
    onLine: cb => band.onLine(cb),
    write: text => band.write(text)
  },
  mic: {
    // The WebView asks for the mic itself on first use (Android: runtime prompt; iPhone: system prompt).
    ask: async () => 'granted',
    openSettings: () => { BleClient.openAppSettings().catch(() => {}); }
  },
  net,
  // speech-to-text by the phone itself, no key needed (see voice.js)
  nativeSpeech: native,
  // the phone's last known position, used when the band has no GPS fix (the alert says how old it is)
  lastFix: () => { watchLocation(); return phoneFix && Date.now() - phoneFix.at < 6 * 3600e3 ? phoneFix : null; },
  // words the dashboard shows about the link (the Mac app talks about USB)
  words: {
    seg: 'Band',
    connected: 'Harmony band connected',
    lost: 'Band out of reach. Reconnecting…',
    away: 'Showing the simulator until the band is back in reach',
    none: 'No band found. Switch Harmony on and keep it close; the phone connects by itself.',
    released: 'Band released. Choose Band to connect again.',
    looking: 'Looking for your Harmony band',
    how: '<ol><li>Flash <code>14_BLE_Stream</code> once from the Arduino IDE (it also prints the same lines on USB).</li>' +
      '<li>Turn on Bluetooth on this phone and keep the band within a few metres.</li>' +
      '<li>Tap <b>Band</b> at the top. Allow Bluetooth ("Nearby devices" on Android) when asked.</li></ol>' +
      '<p>The phone finds the band in a few seconds, reconnects when it comes back in reach, and shows the simulator while the band is away. Choosing <b>Simulator</b> lets go of the band.</p>'
  }
};

if (native) {
  // The phone recogniser stands in for the browser's (voice.js uses it when harmonyApp.nativeSpeech is set).
  window.SpeechRecognition = window.webkitSpeechRecognition = makeSpeechClass(SpeechRecognition);
  // The phone's own voice for Bao when the natural voice isn't set up or fails (Android's WebView has none).
  const tts = makeSynthesis(TextToSpeech);
  for (const [k, v] of [['speechSynthesis', tts.speechSynthesis], ['SpeechSynthesisUtterance', tts.SpeechSynthesisUtterance]]) {
    try { Object.defineProperty(window, k, { value: v, configurable: true, writable: true }); } catch (e) { try { window[k] = v; } catch (e2) { /* keep the browser's */ } }
  }
  // iPhone: let the natural voice (Web Audio) play even with the ring switch on silent.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older iOS */ }
  // navigator.vibrate does nothing on iPhone; route every vibration through the Haptics engine.
  navigator.vibrate = pattern => { vibratePattern(Haptics, pattern); return true; };
}
if (alertsOn()) watchLocation();

/* ---------------- after the page is built ---------------- */
function afterLoad() {
  document.documentElement.classList.add('phone', 'os-' + platform);
  installTabs(document);
  // setting up family alerts is the moment to ask for location (used only in an alert)
  const ab = document.getElementById('alertsBox');
  if (ab) ab.addEventListener('toggle', () => { if (ab.open) watchLocation(); });
  watchBanner();
  if (!native) return;
  App.addListener('appStateChange', s => { foreground = s.isActive; if (s.isActive) LocalNotifications.removeAllDeliveredNotifications().catch(() => {}); });
  band.onStatus(st => keepRunning(st.state === 'open'));
}
let foreground = true;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afterLoad); else afterLoad();

/* ---------------- check-ins on the lock screen, the band buzzing along ---------------- */
let notifReady = null;
function setupNotifications() {
  if (notifReady) return notifReady;
  notifReady = (async () => {
    let p = await LocalNotifications.checkPermissions();
    if (p.display !== 'granted') p = await LocalNotifications.requestPermissions();
    if (p.display !== 'granted') return false;
    if (platform === 'android') {
      await LocalNotifications.createChannel({ id: 'harmony-alerts', name: 'Safety check-ins', description: 'Falls, SOS and high readings', importance: 5, visibility: 1, vibration: true });
      await LocalNotifications.createChannel({ id: 'harmony-band', name: 'Band connection', description: 'Shown while Harmony watches the band', importance: 2, visibility: 1, vibration: false });
    }
    await LocalNotifications.registerActionTypes({ types: [
      { id: 'checkin', actions: [{ id: 'ok', title: "I'm okay" }, { id: 'help', title: 'I need help', destructive: true }] },
      { id: 'emergency', actions: [{ id: 'cancel', title: "I'm safe, cancel" }] }
    ] });
    LocalNotifications.addListener('localNotificationActionPerformed', a => {
      const id = a && a.actionId, btn = id === 'help' ? 'bHelp' : (id === 'ok' || id === 'cancel') ? 'bOk' : null;
      if (btn) setTimeout(() => { const b = document.getElementById(btn); if (b && !b.hidden) b.click(); }, 300);
    });
    return true;
  })().catch(() => false);
  return notifReady;
}
function watchBanner() {
  const b = document.getElementById('banner'); if (!b) return;
  let last = '';
  // ask early (first launch), so the permission prompt doesn't appear in the middle of an emergency
  if (native) setTimeout(setupNotifications, 4000);
  new MutationObserver(() => {
    const variant = b.hidden ? '' : (b.className.match(/\b(gentle|alert|final|emergency)\b/) || [])[1] || '';
    if (variant === last) return;
    last = variant;
    if (!variant) { if (native) LocalNotifications.cancel({ notifications: [{ id: 7001 }] }).catch(() => {}); return; }
    // the band buzzes too, so a check-in is felt on the wrist
    if (variant === 'alert' || variant === 'final' || variant === 'emergency') band.write(variant === 'final' ? 'buzz:800' : 'buzz:400');
    if (!native || (foreground && !document.hidden)) return; // the banner on screen is enough
    const title = (document.getElementById('bTitle') || {}).textContent || 'Harmony';
    const body = (document.getElementById('bText') || {}).textContent || 'Are you okay?';
    setupNotifications().then(ok => ok && LocalNotifications.schedule({ notifications: [{
      id: 7001, title, body, channelId: 'harmony-alerts', actionTypeId: variant === 'emergency' ? 'emergency' : 'checkin',
      autoCancel: true, ongoing: false, schedule: { at: new Date(Date.now() + 200), allowWhileIdle: true }
    }] })).catch(() => {});
  }).observe(b, { attributes: true, attributeFilter: ['hidden', 'class'] });
}

/* ---------------- Android: keep watching the band with the screen off ---------------- */
// Android stops a background app after a while; a small "Harmony is watching your band" notification keeps
// it running while the band is connected, so falls and SOS still reach your family. iPhone keeps a Bluetooth
// link alive in the background by itself (bluetooth-central background mode).
let running = false;
async function keepRunning(on) {
  if (platform !== 'android' || on === running) return;
  running = on;
  try {
    if (on) {
      await setupNotifications();
      await ForegroundService.startForegroundService({ id: 7002, title: 'Harmony is watching your band', body: 'Falls, SOS and high readings still reach your family with the screen off.',
        smallIcon: 'ic_stat_harmony', serviceType: 16 /* connectedDevice */, silent: true, notificationChannelId: 'harmony-band' });
    } else await ForegroundService.stopForegroundService();
  } catch (e) { running = false; }
}
