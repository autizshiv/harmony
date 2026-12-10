# Installing Harmony (version 1.3.2)

Pick the file for the computer:

| Computer | File |
|---|---|
| Mac with Apple chip (M1, M2, M3, M4…) | `Harmony-1.3.2-mac-arm64.dmg` |
| Older Mac with Intel chip | `Harmony-1.3.2-mac-x64.dmg` |
| Windows 10 or 11 laptop | `Harmony-1.3.2-win-x64.exe` |

Not sure which Mac? Apple menu › About This Mac: "Chip: Apple…" means Apple chip, "Processor: Intel…" means Intel.

Copy the file over any way you like: AirDrop, a USB stick, Google Drive.

## Mac
1. Open the .dmg and drag **Harmony** onto **Applications**.
2. Open Harmony from Applications. The first time, macOS says it can't verify the app. Click **Done** (not Move to Trash).
3. Open **System Settings › Privacy & Security**, scroll down to "Harmony was blocked…", click **Open Anyway** and enter the Mac's password. From then on Harmony opens normally.
   - On macOS 14 or older you can instead Control-click Harmony › **Open** › **Open**.
   - If macOS says Harmony "is damaged", open Terminal and run `xattr -cr /Applications/Harmony.app` once, then open it again.
4. The first time you tap the mic, allow Harmony to use the microphone.

## Windows
1. Run `Harmony-1.3.2-win-x64.exe`. Windows SmartScreen shows "Windows protected your PC". Click **More info › Run anyway**.
2. Follow the installer (no administrator password needed). It adds Harmony to the Start menu and the desktop.
3. If Windows asks whether Harmony may use the microphone, allow it (or later: Settings › Privacy & security › Microphone).

## Why the warnings
Harmony isn't signed with a paid Apple Developer ID ($99/year) or a Windows code-signing certificate, so both systems ask once before trusting it. The app is the same either way.

## Every computer
- **Board:** flash sketch 09 once, close the Arduino Serial Monitor, plug in the XIAO ESP32-C3 with a data USB cable. Harmony finds it by itself (on Windows it shows up as a COM port; Windows 10 and 11 need no extra driver).
- **Bao's AI brain:** no Gemini key comes with the app. Tap Bao's face › Customise, paste your own free key from https://aistudio.google.com/apikey and press Test. The key stays on that computer only.
- **Talking:** inside the app, the mic records you and Gemini (with your key) writes down what you said, so voice needs the key and an internet connection. Typing always works.
- Harmony is a student research prototype, not a medical device.
