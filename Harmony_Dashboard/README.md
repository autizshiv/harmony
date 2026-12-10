# Harmony live dashboard

A static web page (minimalist, Apple-style layout since 2026-12-04; old look in `_backup_before_redesign/`) that shows Harmony's readings live: heart rate, GSR, motion and falls,
pressure pad, Stress Index with trend, risk level with confidence, GPS, sensor status,
a decision log, and a companion you can talk to (a customisable panda, cat, bunny or bear) in English, Hindi, Marathi or a mix.

## Mac app
`../Harmony_App` wraps this page as **Harmony.app**: it connects to the board over USB by itself,
reconnects after unplugging, and falls back to the simulator. See its README. Rebuild it after editing these files.

## Phone app
`../Harmony_Phone` wraps this page for iPhone and Android: it reads the band over Bluetooth (firmware
`14_BLE_Stream`), adds a tab bar, lock-screen check-ins, vibration and the phone's own speech recogniser.
See its README. Run `npm run sync` there after editing these files.

## Run it in a browser
Open `index.html` in Chrome or Edge. No install, no server. It starts on the built-in
**Simulator**, which produces the same JSON line as firmware sketch 09 once per second.
Use the Simulate buttons (Calm, Exercise, Stress, Borderline, Fall, Get up, SOS) and the
"Simulated hardware" ticks to mimic sensors that are not soldered yet.

## Companion (chat and voice)
- Tap the face (or **Customise**) to pick the animal, colour, accessory, its name, and what it calls you.
- **AI brain:** paste a free Google Gemini key from https://aistudio.google.com/apikey into Customise and press **Test**. The key is saved only in that browser (localStorage) and sent only to Google. Without a key, or offline, it falls back to simple scripted replies.
- **Voice:** the mic button needs Chrome or Edge. Replies are spoken with a natural Gemini voice; when the free voice limit is hit it switches to the browser's own voice for a minute.
- **Safety first:** every message goes through fixed rules in `js/safety.js` before the AI sees it. "I need help" starts the help flow. During a check-in, "I'm fine" still answers it, and during an alert the AI pauses. Words about self-harm show Tele-MANAS 14416 and an "Alert my contacts" button; contacts are not alerted on their own.
- On the free tier Google may use chats to improve its models. It is an AI friend, not a doctor.

## Family alerts (Telegram)
In an emergency (SOS, "I need help", or no answer after a fall or a very high reading) Harmony sends your family a Telegram message with a Google Maps link, the reasons, heart rate and the time. They can tap **I've got it**, and the dashboard shows who did. Cancelling the emergency sends an "all clear". Set it up under **Family alerts** at the bottom of the page: make a bot with @BotFather, each family member taps **Start** in that bot, press **Find family chats**, then **Send test**. An ntfy topic can be added as a second channel. The bot token is saved only in that browser or app and sent only to Telegram. Alerts work from the Harmony app or the local index.html, not the online preview.

## Two stages before anyone is told
A high-risk check-in (possible fall, very high readings) waits 30 seconds for an answer, then a red 15-second final countdown beeps and vibrates. Only then are contacts alerted. A manual SOS or "I need help" skips the wait. "I'm okay" to one kind of alert (say, stress) no longer hides a different one (a fall).

## Breathing coach and stress check-ins
**Breathe for a minute** (Stress Index tile, or "Guide my breathing" in the chat) opens a circle that paces six breaths a minute (4 s in, 6 s out), 1 to 3 minutes, and vibrates on phones. It compares heart rate and Stress Index before and after, keeps the last 50 sessions, and can copy them as CSV. When the Stress Index climbs past 40 while you sit still, the companion says which readings moved ("heart rate 96 bpm, 18 above your usual, and skin response up 30%") and offers a breather; at most 3 an hour, 10 minutes apart. Starting the coach answers a stress check-in, never a fall or an emergency, and any alert closes the coach.

## Chatbot safety test
`node tests/safety-eval/run.js` checks 52 prompts in English, Hindi and Marathi against the safety rules. See `docs/2026-12-05-chatbot-safety-test.md` for results and how to score the AI's replies for the paper.

## Connect the real board (USB)
1. Flash `Harmony_Firmware/09_Harmony_AllSensors` (no changes needed).
2. Close the Arduino Serial Monitor.
3. Plug in the XIAO ESP32-C3, open `index.html` in Chrome/Edge, press **USB**, pick the port (115200 baud).

The hosted preview cannot use USB (the browser blocks it inside the preview frame); use the local file.

## Files
- `js/sources.js`  data sources: Simulator, USB (Web Serial), Wi-Fi (WebSocket). All deliver the same sample object, so adding a source means one small class with `start()`/`stop()`.
- `js/engine.js`   uses firmware v2 `seq` (lost-message log) and `sos_count`/`impact_count` when present; signal quality, personal baseline, Stress Index, risk + confidence, confidence gate, check-ins, decision log, CSV export. Thresholds live in `Harmony.config`.
- `js/safety.js`   rules that run before the AI (help, self-harm, check-in answers).
- `js/alerts.js`   family alerts: Telegram and ntfy messages, "find family chats", the "I've got it" check.
- `js/explain.js`  plain-words reasons for a stress check-in, and when the companion may check in.
- `js/coach.js`    breathing pace (4 s in, 6 s out) and the before/after summary.
- `js/store.js`    companion settings, key and last 20 messages in localStorage.
- `js/brain.js`    persona prompt (uses the live readings) and the Gemini client.
- `js/avatar.js`   the animal face (SVG) with moods and accessories.
- `js/voice.js`    speech-to-text and text-to-speech.
- `js/app.js`      page wiring, charts and the companion panel.
- `tests/`         `node --test 'tests/*.test.js'` for the modules; `node tests/browser.js` and `node tests/browser-safety.js` for browser checks (Playwright + Chrome); `tests/safety-eval/` for the chatbot safety test.
- `css/style.css`, `index.html`. Motion (number counts, status swaps, chart glide, alert pulses, toasts) is at the end of the CSS and top of app.js; all of it stops under reduced motion.

## Wi-Fi later
The Wi-Fi button expects the ESP32 to push the same JSON lines over a WebSocket
(default `ws://harmony.local:81/`). That needs a later firmware step; nothing in the firmware was changed.
