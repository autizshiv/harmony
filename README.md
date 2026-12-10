# Harmony

**A confidence-gated, shared-context wearable for personalized safety monitoring and multilingual voice-based wellness support.**

Harmony is a wrist band built on a Seeed XIAO ESP32-C3 that watches heart rate, skin response (GSR), motion and falls, a pressure pad for SOS, and GPS. It streams its readings over USB and Bluetooth LE to a dashboard that runs in the browser, as a Mac/Windows app, and as an iPhone/Android app. The dashboard shows live readings and a Stress Index, checks in with the wearer before raising an alarm, alerts family over Telegram in an emergency, and includes a talking companion (English, Hindi, Marathi) with fixed safety rules in front of the AI.

## What's in this repository

| Folder | What it is |
| --- | --- |
| [`Harmony_Firmware/`](Harmony_Firmware) | Arduino sketches for the band. `01`–`10` test each sensor, `11`–`13` are the data logger, fall detection and "are you OK" check. **`14_BLE_Stream` is the final firmware** (USB + BLE, MAX30100/MAX30102 auto-detect). `tools/` has the serial logger and a laptop test for the heart-rate beat finder. |
| [`Harmony_Dashboard/`](Harmony_Dashboard) | The live dashboard: a static web page (`index.html`, `js/`, `css/`) with the simulator, risk engine, companion, family alerts and breathing coach. Tests in `tests/`, design notes in `docs/`. |
| [`Harmony_App/`](Harmony_App) | Electron wrapper for macOS and Windows. Finds the band over USB by itself. |
| [`Harmony_Phone/`](Harmony_Phone) | Capacitor app for iPhone and Android. Talks to the band over Bluetooth LE. |
| [`Harmony_Evaluation/`](Harmony_Evaluation) | Scripts and results for fall detection (WEDA-Fall, UMA-Fall), stress detection (WESAD) and confidence-gate calibration. See `RESULTS.md`. |
| [`Harmony_IEEE_Paper_v3_source/`](Harmony_IEEE_Paper_v3_source) | LaTeX source, figures and build scripts for the IEEE paper. The compiled paper is `Harmony_IEEE_Paper_v3.pdf` at the top level. |
| Top level | Project documents: the IEEE paper (PDF, Word, Markdown, LaTeX drafts), the mid-semester presentation, the blueprint and the full wiring diagram (`Harmony-every-wire.png`). |

## Quick start

**Try the dashboard with no hardware:** open `Harmony_Dashboard/index.html` in Chrome or Edge. It starts on a built-in simulator.

**Flash the band:** open `Harmony_Firmware/14_BLE_Stream/14_BLE_Stream.ino` in the Arduino IDE with the ESP32 core, board "XIAO_ESP32C3", and upload. Serial runs at 115200.

**Desktop app:**
```bash
cd Harmony_App
npm install
npm start          # run it
npm run dist:mac   # build DMGs (npm run dist:win for the Windows installer)
```

**Phone app:**
```bash
cd Harmony_Phone
npm install
npm run android    # debug APK (needs JDK 21 + Android SDK)
npm run ios        # opens Xcode
```

Each folder has its own README with details.

## Not in the repository

- **API keys.** Gemini, ElevenLabs and Telegram keys are typed into the app by each user and stay in that browser or device. None are stored in the code.
- **Public datasets.** `Harmony_Evaluation/data/` is left out. Download UMA-Fall, WEDA-Fall and WESAD from their original sources (see `Harmony_Evaluation/RESULTS.md`) to rerun the evaluation.
- **Installers and build outputs** (DMG, EXE, APK, `node_modules`, Android/iOS build folders). Build them with the commands above.
