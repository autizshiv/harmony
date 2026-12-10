// Step 14: Harmony final firmware (v3): USB + Bluetooth LE, for the Mac app, the dashboard and the phone app.
//
// v3 (2026-12-10), for the soldered band (XIAO ESP32-C3):
//  * Heart-rate sensor is found by its part ID: MAX30100 (0x11, what this band has) or MAX30102 (0x15).
//    The MAX30100 is driven directly (registers below); the MAX30102 still uses the SparkFun library.
//    Beats are found by harmony_hr.h (tested on the laptop: tools/hr_test.cpp), the same for both chips.
//  * MAX30100 LED current adjusts itself (finger too bright or too dim) so the signal never saturates.
//  * GSR (D1) gets the chip's internal pull-down, so an unsoldered GSR reads 0 ("not connected")
//    instead of a floating ~1400. GPS reports whether it is sending anything at all.
//  * FSR has a 10k pull-down now (idles at 0): press above 700, release below 300. SOS = 3 presses in 3 s.
//  * New JSON fields (old ones unchanged): "ppg_chip", "ok":{"gsr","gps"}, "ble".
//  * Missing parts (GSR, GPS, motor, even the heart sensor) are skipped; everything else keeps working.
//
// This is sketch 09 (all sensors, version 2) with one addition: every JSON line it prints on USB is
// also sent over Bluetooth, so the phone app can read the band without a cable. Sketch 09 is unchanged;
// flash this one instead when you want to use the phone. The laptop dashboard and the Mac app still
// work over USB with this sketch, exactly as with 09.
//
// Bluetooth details (the phone app knows these, nothing to set up):
//   name "Harmony", Nordic UART Service 6E400001-B5A3-F393-E0A9-E50E24DCCA9E
//   TX 6E400003-... notify: the same JSON line as on USB, cut into pieces that fit the link, ending in '\n'
//   RX 6E400002-... write:  "buzz:<ms>" vibrates the band's motor (the app uses it during check-ins),
//                           "ping" answers "# pong" on both USB and Bluetooth
// After a disconnect it advertises again by itself. One phone at a time.
//
// Libraries: SparkFun MAX3010x (only used for a MAX30102), Adafruit SSD1306, Adafruit GFX, TinyGPSPlus.
// Bluetooth uses the BLE library that comes with the ESP32 board package (nothing to install);
// it compiles with board package 4.x (new Bluetooth library) and with 2.x / 3.x (old one).
// If the IDE says the sketch is too big: Tools > Partition Scheme > "Huge APP (3MB No OTA/1MB SPIFFS)".
//
// ----- what sketch 09 says about itself (still true here) -----
// Prints ONE JSON line per second. Each missing sensor is skipped, so the sketch still runs.
//
// What changed in version 2 (the old file is in _backup_before_v2):
//  1. Heart rate: every PPG sample is processed (not only the newest one), beats
//     outside 40-200 BPM or far from the running average are ignored, and the
//     average no longer starts out filled with zeros.
//  2. Motion: read 50 times a second (was 10) with a +-16 g range, so short hits
//     are not missed.
//  3. SOS / impact counters ("sos_count", "impact_count") only go up, so the
//     dashboard can notice an event even if one message gets lost.
//  4. FSR press uses two levels (press above 2500, release below 2000), so one
//     shaky press is not counted twice.
//  5. Sensors are re-checked every 10 s (a loose wire recovers without a reset),
//     and a watchdog restarts the board if the code ever freezes.
// All the old JSON fields are still there; new fields were only added.
//
// Libraries: SparkFun MAX3010x, Adafruit SSD1306, Adafruit GFX, TinyGPSPlus
// The MPU6050 is read directly (no library) because this board has a clone chip (WHO_AM_I 0x70).
#include <Wire.h>
#include "MAX30105.h"
#include "harmony_hr.h"
#include <driver/gpio.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <TinyGPSPlus.h>
#include <esp_task_wdt.h>
#include <esp_arduino_version.h>
// The ESP32 board package rewrote its Bluetooth library in version 4.0. This sketch works with both:
// version 4.x uses the new library (#include <BLE.h>), versions 2.x and 3.x the old one (BLEDevice.h).
#if ESP_ARDUINO_VERSION_MAJOR >= 4
  #include <BLE.h>
  #define HARMONY_NEW_BLE 1
#else
  #include <BLEDevice.h>
  #include <BLEServer.h>
  #include <BLEUtils.h>
  #include <BLE2902.h>
  #define HARMONY_NEW_BLE 0
#endif

// Frees the I2C bus if a sensor is still holding SDA low after a reset
// (happens when the board resets in the middle of a sensor transaction).
// Returns true if the bus was stuck.
bool i2cBusRecover(int sda, int scl) {
  pinMode(sda, INPUT_PULLUP);
  pinMode(scl, OUTPUT_OPEN_DRAIN);
  digitalWrite(scl, HIGH);
  delayMicroseconds(10);
  bool stuck = (digitalRead(sda) == LOW);
  for (int i = 0; i < 18 && digitalRead(sda) == LOW; i++) {   // clock it out
    digitalWrite(scl, LOW);  delayMicroseconds(10);
    digitalWrite(scl, HIGH); delayMicroseconds(10);
  }
  pinMode(sda, OUTPUT_OPEN_DRAIN);                              // send a STOP
  digitalWrite(sda, LOW);  delayMicroseconds(10);
  digitalWrite(scl, HIGH); delayMicroseconds(10);
  digitalWrite(sda, HIGH); delayMicroseconds(10);
  pinMode(sda, INPUT);
  pinMode(scl, INPUT);
  return stuck;
}


// ---------- pins (from the Harmony wiring diagram) ----------
const int FSR_PIN   = D0;
const int GSR_PIN   = D1;
const int MOTOR_PIN = D10;
const int GPS_RX    = D7;   // GPS TX wire goes here
const int GPS_TX    = D6;   // GPS RX wire goes here

// ---------- tuning (adjust after watching your own readings) ----------
const int   FSR_PRESS_LEVEL     = 700;   // raw ADC above this = pressed (10k pull-down: idles at 0; a firm thumb press reads ~1100)
const int   FSR_RELEASE_LEVEL   = 300;   // must drop below this before the next press counts
const int   SOS_PRESSES         = 3;     // manual SOS = 3 presses...
const uint32_t SOS_WINDOW_MS    = 3000;  // ...within 3 seconds
const float IMPACT_G            = 2.5;   // acceleration spike that counts as impact-like
const long  FINGER_IR_MIN_30102 = 50000; // IR below this = no finger (MAX30102, 18-bit samples)
const long  FINGER_IR_MIN_30100 = 7000;  // IR below this = no finger (MAX30100, 16-bit samples)
const float PULSE_MIN_30102     = 50;    // smallest pulse (counts) trusted as a heartbeat
const float PULSE_MIN_30100     = 12;
const bool  GSR_PULLDOWN        = true;  // internal pull-down on D1: no GSR = reads 0, not a floating value
const uint32_t RECHECK_MS       = 10000; // how often missing/failed sensors are re-checked
const int   WATCHDOG_S          = 8;     // restart if loop() is stuck this long

// ---------- devices ----------
MAX30105 ppg;                    // library, used only when the chip is a MAX30102
const byte PPG_ADDR = 0x57;
const byte MPU = 0x68;
Adafruit_SSD1306 display(128, 64, &Wire, -1);
TinyGPSPlus gps;
HardwareSerial GPSSerial(1);
bool hasPPG = false, hasMPU = false, hasOLED = false;
byte ppgPart = 0;                // 0x11 = MAX30100, 0x15 = MAX30102, 0 = none

// ---------- heart-rate state ----------
// Both chips are run at 100 samples/s, so each sample is 10 ms apart. Counting samples gives exact
// beat timing even when several samples are read at once.
const uint32_t PPG_SAMPLE_MS = 10;
BeatDetector beats;
HeartRate heart;
long  lastIR = 0;
long  fingerMin = FINGER_IR_MIN_30102;
bool  fingerWas = false;
byte  ppgFailRun = 0;
float irLevel = 0;               // slow average of IR, for the MAX30100 LED adjustment
byte  ledIR = 0x8;               // MAX30100 IR LED current step (0x8 = 27.1 mA)

// ---------- other state ----------
uint32_t gsrSum = 0, gsrCount = 0;
int   fsrNow = 0, fsrPeak = 0;
bool  fsrPressed = false;
uint32_t pressTimes[SOS_PRESSES] = {0};
byte  pressIdx = 0;
bool  sosFlag = false;
uint32_t sosCount = 0;

float accNow = 1.0, accPeak = 0, gyroNow = 0;
bool  impactFlag = false, impactActive = false;
uint32_t impactCount = 0;
byte  mpuFailRun = 0;

uint32_t seq = 0;
uint32_t lastGpsByte = 0;
bool     gsrSeen = false;
bool     motorOn = false;
uint32_t motorStart = 0, motorDuration = 0;
uint32_t lastFast = 0, lastMotion = 0, lastReport = 0, lastRecheck = 0;

void buzzFor(uint32_t ms) {
  motorStart = millis();
  motorDuration = ms;
  motorOn = true;
  digitalWrite(MOTOR_PIN, HIGH);
}

void motorUpdate() {             // works even when millis() wraps around after 49 days
  if (motorOn && millis() - motorStart >= motorDuration) {
    digitalWrite(MOTOR_PIN, LOW);
    motorOn = false;
  }
}

// ---------- PPG / heart rate ----------
void resetHeartRate() { beats.reset(); heart.reset(); }

void processPPGSample(long ir) {
  lastIR = ir;
  irLevel += (ir - irLevel) * 0.01f;
  bool finger = ir > fingerMin;
  if (finger != fingerWas) { fingerWas = finger; resetHeartRate(); }   // finger on or off: start fresh
  if (!finger) return;
  uint32_t gap = beats.update((float)ir);
  if (gap) heart.beat(gap * PPG_SAMPLE_MS);
}

byte ppgReg(byte reg) {                 // returns 0 if the chip does not answer
  Wire.beginTransmission(PPG_ADDR); Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return 0;
  if (Wire.requestFrom(PPG_ADDR, (uint8_t)1) != 1) return 0;
  return Wire.read();
}
void ppgWrite(byte reg, byte val) {
  Wire.beginTransmission(PPG_ADDR); Wire.write(reg); Wire.write(val); Wire.endTransmission();
}

// MAX30100: registers from its datasheet. 0x06 mode, 0x07 SpO2 config, 0x09 LED currents,
// 0x02/0x03/0x04 FIFO write pointer / overflow / read pointer, 0x05 FIFO data (4 bytes a sample: IR, red).
bool max30100Begin() {
  ppgWrite(0x06, 0x40);                        // reset
  for (int i = 0; i < 20 && (ppgReg(0x06) & 0x40); i++) delay(2);
  ppgWrite(0x01, 0x00);                        // no interrupts
  ppgWrite(0x07, 0x47);                        // high resolution, 100 samples/s, 1600 us pulses (16-bit)
  ledIR = 0x8;
  ppgWrite(0x09, (0x8 << 4) | ledIR);          // red and IR LED 27.1 mA
  ppgWrite(0x02, 0); ppgWrite(0x03, 0); ppgWrite(0x04, 0);   // empty the FIFO
  ppgWrite(0x06, 0x03);                        // SpO2 mode: IR and red
  return ppgReg(0x07) == 0x47;                 // read back: the chip really took the settings
}

bool max30100Read() {
  Wire.beginTransmission(PPG_ADDR); Wire.write(0x02);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(PPG_ADDR, (uint8_t)3) != 3) return false;
  byte wr = Wire.read(), ovf = Wire.read(), rd = Wire.read();
  int n = ovf ? 16 : ((wr - rd) & 0x0F);
  if (n == 0) return true;
  Wire.beginTransmission(PPG_ADDR); Wire.write(0x05);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(PPG_ADDR, (uint8_t)(n * 4)) != n * 4) return false;
  for (int i = 0; i < n; i++) {
    uint16_t ir = (Wire.read() << 8); ir |= Wire.read();
    Wire.read(); Wire.read();                  // red: not used for heart rate
    processPPGSample(ir);
  }
  return true;
}

// Once a second: if the finger reflects so much light the 16-bit sample is nearly full, or so little
// the pulse is tiny, step the IR LED current down or up (the beat finder restarts after a change).
void max30100AdjustLED() {
  if (ppgPart != 0x11 || !fingerWas) return;
  byte old = ledIR;
  if (irLevel > 60000 && ledIR > 0x3) ledIR--;
  else if (irLevel < 15000 && ledIR < 0xF) ledIR++;
  if (ledIR != old) { ppgWrite(0x09, (0x8 << 4) | ledIR); resetHeartRate(); irLevel = fingerMin + 1; }
}

void readPPG() {
  if (!hasPPG) return;
  bool ok = true;
  if (ppgPart == 0x11) {
    ok = max30100Read();
  } else {
    ppg.check();                               // pull every new sample out of the sensor's memory
    while (ppg.available()) { processPPGSample(ppg.getFIFOIR()); ppg.nextSample(); }
  }
  if (ok) ppgFailRun = 0;
  else if (++ppgFailRun >= 20) { hasPPG = false; ppgPart = 0; lastIR = 0; fingerWas = false; resetHeartRate(); }
}

// Finds which heart-rate chip is fitted (if any) and starts it.
bool ppgBegin() {
  byte part = ppgReg(0xFF);
  bool ok = false;
  if (part == 0x11) {
    ok = max30100Begin();
    fingerMin = FINGER_IR_MIN_30100; beats.minAmp = PULSE_MIN_30100;
  } else if (part == 0x15) {
    ok = ppg.begin(Wire, I2C_SPEED_FAST);
    if (ok) { ppg.setup(); ppg.setPulseAmplitudeRed(0x0A); ppg.setPulseAmplitudeGreen(0); }  // 100 samples/s
    fingerMin = FINGER_IR_MIN_30102; beats.minAmp = PULSE_MIN_30102;
  }
  ppgPart = ok ? part : 0;
  ppgFailRun = 0; lastIR = 0; fingerWas = false; irLevel = 0;
  resetHeartRate();
  return ok;
}

const char *ppgName() { return ppgPart == 0x11 ? "MAX30100" : ppgPart == 0x15 ? "MAX30102" : "none"; }

// ---------- FSR + GSR ----------
void readAnalog() {             // every 50 ms
  fsrNow = analogRead(FSR_PIN);
  if (fsrNow > fsrPeak) fsrPeak = fsrNow;
  gsrSum += analogRead(GSR_PIN);
  gsrCount++;

  if (!fsrPressed && fsrNow > FSR_PRESS_LEVEL) {         // a new press started
    fsrPressed = true;
    pressTimes[pressIdx] = millis();
    pressIdx = (pressIdx + 1) % SOS_PRESSES;
    uint32_t oldest = pressTimes[pressIdx];              // oldest of the last N presses
    if (oldest != 0 && millis() - oldest <= SOS_WINDOW_MS) {
      sosFlag = true;
      sosCount++;
      buzzFor(1500);
      memset(pressTimes, 0, sizeof(pressTimes));
    }
  } else if (fsrPressed && fsrNow < FSR_RELEASE_LEVEL) { // fully released
    fsrPressed = false;
  }
}

// ---------- MPU6050 ----------
void mpuWrite(byte reg, byte val) {
  Wire.beginTransmission(MPU); Wire.write(reg); Wire.write(val); Wire.endTransmission();
}

bool mpuBegin() {
  Wire.beginTransmission(MPU); Wire.write(0x75);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, (uint8_t)1) != 1) return false;
  Wire.read();                 // 0x68 genuine, 0x70/0x71/0x98 compatible clones
  mpuWrite(0x6B, 0x00);        // wake up
  mpuWrite(0x1C, 0x18);        // accel +-16 g (a wrist hit can go past 8 g)
  mpuWrite(0x1B, 0x08);        // gyro +-500 deg/s
  mpuWrite(0x1A, 0x03);        // ~44 Hz low-pass (lets short spikes through)
  mpuFailRun = 0;
  return true;
}

void readMotion() {             // every 20 ms (50 times a second)
  if (!hasMPU) return;
  Wire.beginTransmission(MPU); Wire.write(0x3B);
  bool ok = (Wire.endTransmission(false) == 0) && (Wire.requestFrom(MPU, (uint8_t)14) == 14);
  if (!ok) {
    if (++mpuFailRun >= 10) hasMPU = false;   // 10 failures in a row: treat as unplugged
    return;
  }
  mpuFailRun = 0;
  int16_t v[7];
  for (int i = 0; i < 7; i++) { int hi = Wire.read(); int lo = Wire.read(); v[i] = (int16_t)((hi << 8) | lo); }
  float ax = v[0] / 2048.0, ay = v[1] / 2048.0, az = v[2] / 2048.0;   // +-16 g range
  float gx = v[4] / 65.5,  gy = v[5] / 65.5,  gz = v[6] / 65.5;       // +-500 deg/s range
  accNow = sqrt(ax * ax + ay * ay + az * az);
  gyroNow = sqrt(gx * gx + gy * gy + gz * gz);
  if (accNow > accPeak) accPeak = accNow;

  // Count each impact once: it must drop back below the level before the next one counts.
  if (accNow > IMPACT_G) {
    impactFlag = true;
    if (!impactActive) { impactActive = true; impactCount++; }
  } else if (accNow < IMPACT_G - 0.5) {
    impactActive = false;
  }
}

// ---------- OLED ----------
bool oledBegin() {
  Wire.beginTransmission(0x3C);   // the SSD1306 library does not check that a screen answers
  return (Wire.endTransmission() == 0) && display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
}

// ---------- re-check sensors every 10 s ----------
void recheckSensors() {
  if (hasPPG) {
    if (ppgReg(0xFF) != ppgPart) { hasPPG = false; ppgPart = 0; resetHeartRate(); lastIR = 0; fingerWas = false; }
  } else {
    hasPPG = ppgBegin();
    if (hasPPG) Serial.printf("# Heart-rate sensor found: %s\n", ppgName());
  }
  if (!hasMPU) hasMPU = mpuBegin();
  Wire.beginTransmission(0x3C);
  bool oledThere = (Wire.endTransmission() == 0);
  if (oledThere && !hasOLED) hasOLED = oledBegin();
  else if (!oledThere) hasOLED = false;
}

// ---------- watchdog ----------
void watchdogBegin() {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  esp_task_wdt_config_t cfg = {};
  cfg.timeout_ms = WATCHDOG_S * 1000;
  cfg.idle_core_mask = 0;
  cfg.trigger_panic = true;
  if (esp_task_wdt_reconfigure(&cfg) != ESP_OK) esp_task_wdt_init(&cfg);
#else
  esp_task_wdt_init(WATCHDOG_S, true);
#endif
  esp_task_wdt_add(NULL);       // watch the loop() task
}

// ---------- Bluetooth LE (Nordic UART Service) ----------
#define NUS_SERVICE "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_TX      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"
volatile bool bleConnected = false, bleWasConnected = false;
volatile uint16_t bleConnId = 0;
char bleCmd[64];                      // last command written by the phone (handled in loop, not in the BLE task)
volatile bool bleCmdReady = false;

// Keeps a command from the phone for loop() (the Bluetooth task must not drive the motor itself).
void bleTakeCommand(const uint8_t *v, size_t len) {
  if (bleCmdReady || !v) return;      // the previous command is still waiting
  size_t n = len < sizeof(bleCmd) - 1 ? len : sizeof(bleCmd) - 1;
  for (size_t i = 0; i < n; i++) bleCmd[i] = (char)v[i];
  bleCmd[n] = 0;
  bleCmdReady = true;
}

#if HARMONY_NEW_BLE
// ----- board package 4.x -----
BLEServer *bleServer = nullptr;       // the library's objects are handles; keep copies for loop()
BLECharacteristic *bleTx = nullptr;

void bleBegin() {
  BLE.begin("Harmony");
  BLE.setMTU(247);                       // lets the phone ask for big pieces (fewer packets per line)
  bleServer = new BLEServer(BLE.createServer());
  bleServer->onConnect([](BLEServer &srv, const BLEConnInfo &conn) { bleConnId = conn.getHandle(); bleConnected = true; });
  bleServer->onDisconnect([](BLEServer &srv, const BLEConnInfo &conn, uint8_t reason) { bleConnected = false; });
  bleServer->advertiseOnDisconnect(true);  // findable again as soon as the phone leaves
  BLEService svc = bleServer->createService(BLEUUID(NUS_SERVICE));
  bleTx = new BLECharacteristic(svc.createCharacteristic(BLEUUID(NUS_TX), BLEProperty::Notify, BLEPermission::None));
  BLECharacteristic rx = svc.createCharacteristic(BLEUUID(NUS_RX), BLEProperty::Write | BLEProperty::WriteNR, BLEPermission::WriteOpen);
  rx.onWrite([](BLECharacteristic &c, const BLEConnInfo &conn) {
    size_t n = 0;
    const uint8_t *v = c.getValue(&n);
    bleTakeCommand(v, n);
  });
  bleServer->start();
  BLEAdvertising adv = BLE.getAdvertising();
  adv.setName("Harmony");
  adv.addServiceUUID(BLEUUID(NUS_SERVICE));       // the app looks for this service
  adv.setScanResponse(true);             // the name goes in the scan response
  adv.start();
}

void bleNotify(const uint8_t *data, size_t n) { bleTx->setValue(data, n); bleTx->notify(); }
void bleAdvertiseAgain() { /* advertiseOnDisconnect(true) does it */ }

#else
// ----- board package 2.x / 3.x -----
BLEServer *bleServer = nullptr;
BLECharacteristic *bleTx = nullptr;

class HarmonyServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *s, esp_ble_gatts_cb_param_t *param) override {
    bleConnId = param->connect.conn_id;
    bleConnected = true;
  }
  void onDisconnect(BLEServer *s) override { bleConnected = false; }
};

class HarmonyRxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    auto v = c->getValue();              // std::string (2.x) or String (3.x): both have length() and []
    uint8_t buf[64];
    size_t n = v.length() < sizeof(buf) ? v.length() : sizeof(buf);
    for (size_t i = 0; i < n; i++) buf[i] = (uint8_t)v[i];
    bleTakeCommand(buf, n);
  }
};

void bleBegin() {
  BLEDevice::init("Harmony");
  BLEDevice::setMTU(247);
  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(new HarmonyServerCallbacks());
  BLEService *svc = bleServer->createService(NUS_SERVICE);
  bleTx = svc->createCharacteristic(NUS_TX, BLECharacteristic::PROPERTY_NOTIFY);
  bleTx->addDescriptor(new BLE2902());
  BLECharacteristic *rx = svc->createCharacteristic(NUS_RX, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new HarmonyRxCallbacks());
  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(NUS_SERVICE);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);            // helps iPhones connect quickly
  adv->setMaxPreferred(0x12);
  BLEDevice::startAdvertising();
}

void bleNotify(const uint8_t *data, size_t n) { bleTx->setValue((uint8_t *)data, n); bleTx->notify(); }
void bleAdvertiseAgain() { delay(200); BLEDevice::startAdvertising(); }
#endif

// Sends one text line to the phone, in pieces as big as the link allows (the phone joins them at '\n').
void bleSend(const char *line, size_t len) {
  if (!bleConnected || !bleTx) return;
  uint16_t mtu = bleServer->getPeerMTU(bleConnId);
  size_t piece = (mtu > 23 ? mtu : 23) - 3;
  if (piece > 180) piece = 180;
  for (size_t i = 0; i < len && bleConnected; i += piece) {
    size_t n = len - i < piece ? len - i : piece;
    bleNotify((const uint8_t *)(line + i), n);
    delay(3);                            // give the Bluetooth stack room between pieces
  }
}

void blePrint(const char *text) { Serial.print(text); bleSend(text, strlen(text)); }

// Commands from the phone, and advertising again after it leaves.
void bleUpdate() {
  if (bleCmdReady) {
    if (strncmp(bleCmd, "buzz:", 5) == 0) {
      long ms = atol(bleCmd + 5);
      if (ms > 0) buzzFor(ms > 3000 ? 3000 : ms);
    } else if (strncmp(bleCmd, "ping", 4) == 0) {
      blePrint("# pong\n");
    }
    bleCmdReady = false;
  }
  if (!bleConnected && bleWasConnected) {      // the phone left: be findable again
    bleAdvertiseAgain();
    Serial.println("# Bluetooth: phone disconnected, advertising again");
  }
  if (bleConnected && !bleWasConnected) Serial.println("# Bluetooth: phone connected");
  bleWasConnected = bleConnected;
}

// ---------- once a second ----------
void report() {
  bool finger = hasPPG && lastIR > fingerMin;
  int hr = finger ? heart.value() : 0;              // need at least 2 good beats
  int gsrAvg = gsrCount ? gsrSum / gsrCount : 0;
  gsrSeen = gsrAvg >= 30;                           // same "not connected" level the dashboard uses
  bool gpsOk = lastGpsByte && millis() - lastGpsByte < 3000;
  bool fix = gps.location.isValid();
  max30100AdjustLED();

  static char line[520];
  int len = snprintf(line, sizeof(line), "{\"t\":%lu,\"seq\":%lu,\"hr\":%d,\"finger\":%s,\"ir\":%ld,"
                "\"gsr\":%d,\"fsr\":%d,\"fsr_peak\":%d,"
                "\"acc_g\":%.2f,\"acc_peak_g\":%.2f,\"gyro_dps\":%.1f,"
                "\"impact\":%s,\"impact_count\":%lu,\"sos\":%s,\"sos_count\":%lu,"
                "\"gps_fix\":%s,\"lat\":%.6f,\"lng\":%.6f,\"sats\":%d,"
                "\"ppg_chip\":\"%s\",\"ble\":%s,"
                "\"ok\":{\"ppg\":%s,\"mpu\":%s,\"oled\":%s,\"gsr\":%s,\"gps\":%s}}\n",
                (unsigned long)millis(), (unsigned long)seq++, hr, finger ? "true" : "false", lastIR,
                gsrAvg, fsrNow, fsrPeak,
                accNow, accPeak, gyroNow,
                impactFlag ? "true" : "false", (unsigned long)impactCount,
                sosFlag ? "true" : "false", (unsigned long)sosCount,
                fix ? "true" : "false", fix ? gps.location.lat() : 0.0,
                fix ? gps.location.lng() : 0.0, (int)gps.satellites.value(),
                ppgName(), bleConnected ? "true" : "false",
                hasPPG ? "true" : "false", hasMPU ? "true" : "false", hasOLED ? "true" : "false",
                gsrSeen ? "true" : "false", gpsOk ? "true" : "false");
  if (len > 0 && len < (int)sizeof(line)) {
    Serial.print(line);                  // USB: same as sketch 09
    bleSend(line, len);                  // Bluetooth: the same line for the phone app
  }

  if (hasOLED) {
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.printf("%-12s%s\n", sosFlag ? "!! SOS !!" : (impactFlag ? "IMPACT?" : "HARMONY"), bleConnected ? "BT" : "");
    display.setTextSize(2);
    if (hr) display.printf("HR %d\n", hr); else display.println(finger ? "HR ..." : "HR --");
    display.setTextSize(1);
    if (!hasPPG) display.println("no heart sensor");
    else if (!finger) display.println("finger on sensor");
    else display.printf("%s ok\n", ppgName());
    if (gsrSeen) display.printf("GSR %d  FSR %d\n", gsrAvg, fsrNow); else display.printf("FSR %d\n", fsrNow);
    display.printf("ACC %.2fg\n", accNow);
    if (gpsOk) display.printf("GPS %s sats %d\n", fix ? "fix" : "no fix", (int)gps.satellites.value());
    display.display();
  }

  // reset per-second values (the *_count values are never reset)
  gsrSum = 0; gsrCount = 0; fsrPeak = 0; accPeak = 0;
  impactFlag = false; sosFlag = false;
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  pinMode(MOTOR_PIN, OUTPUT);
  digitalWrite(MOTOR_PIN, LOW);
  analogReadResolution(12);
  analogRead(FSR_PIN);
  analogRead(GSR_PIN);                           // sets the pin up for the ADC first...
  if (GSR_PULLDOWN) { gpio_pullup_dis((gpio_num_t)GSR_PIN); gpio_pulldown_en((gpio_num_t)GSR_PIN); }  // ...then the pull-down
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  GPSSerial.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);

  hasOLED = oledBegin();
  hasMPU  = mpuBegin();
  hasPPG  = ppgBegin();
  Wire.setClock(400000);
  bleBegin();
  Serial.printf("# Harmony v3 start: heart=%s motion=%d screen=%d, Bluetooth on as \"Harmony\"\n", ppgName(), hasMPU, hasOLED);
  watchdogBegin();
  buzzFor(200);  // short buzz = booted
}

void loop() {
  esp_task_wdt_reset();                              // "I'm still alive" for the watchdog
  while (GPSSerial.available()) gps.encode(GPSSerial.read());
  static uint32_t gpsGood = 0;                       // GPS counts as there once it sends valid sentences
  if (gps.passedChecksum() != gpsGood) { gpsGood = gps.passedChecksum(); lastGpsByte = millis(); }

  uint32_t now = millis();
  static uint32_t lastPPG = 0;
  if (now - lastPPG     >= PPG_SAMPLE_MS) { lastPPG = now; readPPG(); }   // FIFO holds 16+ samples, plenty
  if (now - lastFast    >= 50)         { lastFast = now;    readAnalog(); }
  if (now - lastMotion  >= 20)         { lastMotion = now;  readMotion(); }
  if (now - lastReport  >= 1000)       { lastReport = now;  report(); }
  if (now - lastRecheck >= RECHECK_MS) { lastRecheck = now; recheckSensors(); }
  motorUpdate();
  bleUpdate();                                       // phone commands, advertise again after a disconnect
  delay(1);
}
