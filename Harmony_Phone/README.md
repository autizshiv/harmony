# Harmony for iPhone and Android

The Harmony dashboard as a phone app. It is the same page as `../Harmony_Dashboard` (status, readings,
Bao the companion, family alerts, two-stage escalation, breathing coach, explained stress check-ins),
wrapped with Capacitor, plus things a phone does better:

- **Band over Bluetooth.** Finds the Harmony band by itself, reconnects when it comes back in reach,
  and shows the simulator while the band is away (needs firmware `14_BLE_Stream`).
- **Tab bar** (Home, Readings, Bao, More) sized for one thumb; the check-in banner stays on top of every tab;
  a red dot on Bao when it says something while you're elsewhere.
- **Check-ins on the lock screen** with *I'm okay* / *I need help* buttons (and *I'm safe, cancel* for an emergency).
- **Real vibration** on iPhone too (Haptics), and the band's own motor buzzes during an alert.
- **Talk without a key.** The mic uses the phone's own speech recogniser (Google on Android, Apple on iPhone);
  if it can't do a language it falls back to your Gemini or ElevenLabs key, like the Mac app.
- **Phone location in alerts** when the band has no GPS fix ("phone location, 2 min old").
- **Android keeps watching with the screen off** while the band is connected ("Harmony is watching your band").

Keys (Gemini, ElevenLabs, Telegram bot) are typed into the app on each phone and stay on that phone only.
Nothing is bundled.

## Build
Needs Node 22+. Android needs Android Studio (or the Android command-line tools and JDK 21).
iPhone needs a Mac with Xcode 26 or newer. Step-by-step for a person installing it:
`How to install Harmony on your phone.md`.

```
npm install          # once
npm run sync         # copy ../Harmony_Dashboard in, add the phone bridge, update android/ and ios/
npm run android      # debug APK: android/app/build/outputs/apk/debug/app-debug.apk
npm run ios          # opens Xcode; pick your iPhone and press Run
npm test             # phone unit tests + phone-sized browser checks with a pretend band
```
Run `npm run sync` again after any change in `Harmony_Dashboard`. Never edit `www/`; it is rebuilt.

## How it fits together
- `scripts/build-web.js` copies the dashboard into `www/`, adds `css/phone.css`, `viewport-fit=cover`, and loads
  `js/phone.js` (bundled from `src/` with esbuild) before the dashboard scripts.
- `src/phone.js` gives the page the same `window.harmonyApp` bridge as the Mac app (`Harmony_App/preload.js`):
  `serial` (here: the band over Bluetooth, `src/band.js`), `mic`, `net.post` / `net.eleven` (native HTTP, so
  Telegram, ntfy and ElevenLabs work without CORS), plus `words` (what the page calls the link), `lastFix`
  (phone location) and `nativeSpeech`.
- `src/band.js`: scan for the Nordic UART service `6E400001-…`, connect, join the notification pieces into lines
  (`src/lines.js`), reconnect after a drop; `write('buzz:400')` vibrates the band.
- `src/speech.js`: the phone's recogniser shaped like the browser's SpeechRecognition, so `voice.js` needs no
  phone-specific code.
- `src/tabs.js`, `src/phone.css`: tab bar, safe areas (notch, home bar), 44 px touch targets.
- Dashboard changes for the phone are small and keep the Mac app's behaviour: link words from
  `harmonyApp.words`, `harmonyApp.lastFix()` in alerts, and `voice.js` using the phone recogniser.

## Permissions it asks for
Bluetooth ("Nearby devices" on Android; never used for location), notifications, microphone (+ speech
recognition on iPhone), location (only when you open Family alerts, used only in an alert).
iPhone background mode: `bluetooth-central`.
