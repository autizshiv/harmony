# Harmony for macOS

The Harmony dashboard as a Mac app. It finds the XIAO ESP32-C3 on USB by itself
(no browser, no port picker), reconnects after an unplug or reset, and shows the
simulator while no board is attached.

## Open it
- Built app: `dist/mac-arm64/Harmony.app` (also copied to `/Applications`).
- To share: `../Harmony_Installers/` holds the Mac (Apple chip and Intel) DMGs and the Windows installer,
  with `How to install Harmony.md` for the person receiving it.
- The app is not signed with an Apple developer ID. The first time a downloaded copy is
  opened, macOS blocks it: Control-click Harmony in Applications, choose Open, then Open again.
  On newer macOS, if there is no Open button: System Settings > Privacy & Security >
  "Harmony was blocked" > Open Anyway. If macOS says the app is damaged, run
  `xattr -dr com.apple.quarantine /Applications/Harmony.app` once.

## How the USB part works
`main.js` lists serial ports every 1.5 s while the dashboard wants the board. It prefers
Espressif's USB ID (303a), then any `usbmodem`/`usbserial` port, opens it at 115200 and
forwards each line (sketch 09 JSON) to the page. A port that disappears is closed and the
search starts again; after 6 s without the board the page falls back to the simulator.
Choosing Simulator in the top bar releases the port so the Arduino IDE can use it.

## Rebuild after changing the dashboard
The page itself lives in `../Harmony_Dashboard` (still works in Chrome on its own).
```
npm install        # once
npm start          # copy the dashboard in and run the app
npm run dist:mac   # Harmony.app + DMG/zip for Apple chip and Intel Macs
npm run dist:win   # Windows installer (.exe), built on this Mac, no Windows needed
npm run dist       # both
```
`build/adhoc-sign.js` ad-hoc signs the app during the build so Apple Silicon accepts it.

## Family alerts inside the app
Telegram and ntfy alerts are posted by `main.js` (the `net:post` handler), not by the page, so browser
CORS rules never block them. Only `https://api.telegram.org` and `https://ntfy.sh` are allowed. The
bot token is never bundled; each computer stores its own in the app's local storage.

## Voice inside the app
The browser speech service that Chrome uses doesn't exist in an Electron app, so in the app the
mic records a short clip and `js/voice.js` sends it as WAV to Gemini with the person's own key to
be written down. No key is bundled; each computer stores its own in the app's local storage.
