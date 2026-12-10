# How to install Harmony on your phone

## 1. Get the band talking Bluetooth (once)
1. Open `Harmony_Firmware/14_BLE_Stream/14_BLE_Stream.ino` in the Arduino IDE.
2. Board: **XIAO_ESP32C3**. Press **Upload**.
   If it says the sketch is too big: **Tools › Partition Scheme › Huge APP (3MB No OTA/1MB SPIFFS)**, then Upload again.
3. That's it. The band still prints the same lines on USB, so the laptop dashboard and the Mac app keep working.
   To go back to the old behaviour, upload `09_Harmony_AllSensors` again.

## 2. Android
1. Find **`Harmony_Installers/Harmony-phone-1.0.1-android.apk`** in the EDI folder on the Mac.
2. Get it onto the phone, any way you like: Google Drive, WhatsApp it to yourself, Quick Share, or a USB cable.
3. Tap the file on the phone. Android asks to allow installing from that app (Chrome, Files, Drive…):
   tap **Settings**, turn on **Allow from this source**, go back, tap **Install**.
   If Play Protect warns about an unknown developer, tap **More details › Install anyway** (it's your own app).
4. Open **Harmony**. Allow **Nearby devices** (Bluetooth), **Notifications** and, the first time you tap the mic, **Microphone**.
5. Switch the band on, tap **Band** at the top. It connects in a few seconds.

While the band is connected, Android shows a small "Harmony is watching your band" notification. That is what keeps
falls and SOS working with the screen off; it goes away when you choose Simulator.

## 3. iPhone (needs the Mac)
Apple only lets apps onto an iPhone through Xcode or the App Store, so this part is done on the Mac once.

1. Install **Xcode** from the Mac App Store (free, large download). Version 26 or newer.
   Open it once and let it install its extra parts. If it offers iOS support, accept.
2. Xcode › **Settings › Accounts › +** › Apple ID, and sign in with your normal Apple ID.
3. Open **Terminal** and paste:
   ```
   cd ~/Desktop/EDI/Harmony_Phone && npm install && npm run sync && npx cap open ios
   ```
   Xcode opens the Harmony project.
4. In Xcode, click **App** in the left column, then the **Signing & Capabilities** tab.
   Tick **Automatically manage signing** and set **Team** to your name (Personal Team).
   If it complains about the bundle identifier, change it to something only you would use,
   for example `edu.vit.harmony.yourname`.
5. Plug the iPhone into the Mac with a cable, unlock it and tap **Trust**.
   On the iPhone: **Settings › Privacy & Security › Developer Mode › On** (the phone restarts; confirm).
6. At the top of Xcode, pick your iPhone instead of a simulator, and press **▶ Run**.
7. The first time, the iPhone says "Untrusted Developer". On the iPhone:
   **Settings › General › VPN & Device Management ›** your Apple ID **› Trust**. Then open Harmony.
8. Allow **Bluetooth**, **Notifications**, and later **Microphone** and **Speech Recognition**. Tap **Band**.

**How long it lasts:** with a free Apple ID the app stops opening after **7 days**. Plug the iPhone in and press
▶ Run again (step 6); your settings and keys stay. With the paid Apple Developer Program ($99 a year) it lasts a year,
and you can share it with others through TestFlight.

**Background on iPhone:** iOS lets Harmony keep its Bluetooth link in the background, but it may pause the app after
a while. For a demo or anything important, keep Harmony open on screen.

## 4. Set it up like your laptop
Each phone keeps its own settings; nothing is copied from the laptop, and keys never leave the phone.
- Tap Bao's face › **Customise**: paste your Gemini key (and ElevenLabs key if you want the natural voice), press **Test**.
- **More › Family alerts**: paste your Telegram bot token, **Find family chats**, **Send test**.
  Harmony asks for location here; it is only used in an alert, when the band has no GPS fix.
- Talking to Bao works without a key (the phone understands speech itself); the key makes Bao's replies smart.
