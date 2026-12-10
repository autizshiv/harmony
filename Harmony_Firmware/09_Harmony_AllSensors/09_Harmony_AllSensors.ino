// Step 9: Harmony, all sensors together (version 2).
// Prints ONE JSON line per second on Serial. The website step will send this
// same JSON over Wi-Fi. Each missing sensor is skipped, so the sketch still runs.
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
#include "heartRate.h"
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <TinyGPSPlus.h>
#include <esp_task_wdt.h>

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
const int   FSR_PRESS_LEVEL     = 2500;  // raw ADC above this = pressed (an unconnected pin floats ~1400)
const int   FSR_RELEASE_LEVEL   = 2000;  // must drop below this before the next press counts
const int   SOS_PRESSES         = 3;     // manual SOS = 3 presses...
const uint32_t SOS_WINDOW_MS    = 2000;  // ...within 2 seconds
const float IMPACT_G            = 2.5;   // acceleration spike that counts as impact-like
const long  FINGER_IR_MIN       = 50000; // IR below this = no finger on the PPG sensor
const int   HR_MIN = 40, HR_MAX = 200;   // beats outside this range are ignored
const float HR_MAX_JUMP         = 0.30;  // ignore a beat more than 30% away from the average
const uint32_t RECHECK_MS       = 10000; // how often missing/failed sensors are re-checked
const int   WATCHDOG_S          = 8;     // restart if loop() is stuck this long

// ---------- devices ----------
MAX30105 ppg;
const byte MPU = 0x68;
Adafruit_SSD1306 display(128, 64, &Wire, -1);
TinyGPSPlus gps;
HardwareSerial GPSSerial(1);
bool hasPPG = false, hasMPU = false, hasOLED = false;

// ---------- heart-rate state ----------
// The SparkFun setup() default is 400 samples/s averaged by 4 = 100 samples/s,
// so each sample is 10 ms apart. Counting samples gives exact beat timing even
// when several samples are read at once.
const uint32_t PPG_SAMPLE_MS = 10;
uint32_t ppgSampleCount = 0;
uint32_t lastBeatSample = 0;
const byte HR_SLOTS = 6;
int   hrSlots[HR_SLOTS];
byte  hrFilled = 0, hrSpot = 0;
int   hrAvg = 0;
byte  hrRejectRun = 0;                   // beats rejected in a row
long  lastIR = 0;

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
void resetHeartRate() {
  hrFilled = 0; hrSpot = 0; hrAvg = 0; hrRejectRun = 0; lastBeatSample = 0;
}

void addBeat(int bpm) {
  hrSlots[hrSpot] = bpm;
  hrSpot = (hrSpot + 1) % HR_SLOTS;
  if (hrFilled < HR_SLOTS) hrFilled++;
  long sum = 0;
  for (byte i = 0; i < hrFilled; i++) sum += hrSlots[i];   // average only the filled slots
  hrAvg = sum / hrFilled;
}

void processPPGSample(long ir) {
  ppgSampleCount++;
  lastIR = ir;
  if (ir < FINGER_IR_MIN) {                 // no finger: forget old beats
    if (hrFilled || lastBeatSample) resetHeartRate();
    return;
  }
  if (!checkForBeat(ir)) return;

  if (lastBeatSample == 0) { lastBeatSample = ppgSampleCount; return; }   // first beat: no interval yet
  uint32_t ibiMs = (ppgSampleCount - lastBeatSample) * PPG_SAMPLE_MS;
  lastBeatSample = ppgSampleCount;
  if (ibiMs == 0) return;
  int bpm = 60000 / ibiMs;
  if (bpm < HR_MIN || bpm > HR_MAX) return;

  if (hrFilled >= 3 && abs(bpm - hrAvg) > hrAvg * HR_MAX_JUMP) {
    // Probably a missed or extra beat. But if this keeps happening, the real
    // heart rate has changed, so start the average again.
    if (++hrRejectRun >= 4) { resetHeartRate(); lastBeatSample = ppgSampleCount; addBeat(bpm); }
    return;
  }
  hrRejectRun = 0;
  addBeat(bpm);
}

void readPPG() {
  if (!hasPPG) return;
  ppg.check();                              // pull every new sample out of the sensor's memory
  while (ppg.available()) {
    processPPGSample(ppg.getFIFOIR());
    ppg.nextSample();
  }
}

bool ppgBegin() {
  if (!ppg.begin(Wire, I2C_SPEED_FAST)) return false;
  ppg.setup();                              // 100 samples/s after averaging
  ppg.setPulseAmplitudeRed(0x0A);
  ppg.setPulseAmplitudeGreen(0);
  resetHeartRate();
  return true;
}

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
    if (ppg.readPartID() != 0x15) { hasPPG = false; resetHeartRate(); lastIR = 0; }
  } else {
    hasPPG = ppgBegin();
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

// ---------- once a second ----------
void report() {
  bool finger = hasPPG && lastIR > FINGER_IR_MIN;
  int hr = (finger && hrFilled >= 2) ? hrAvg : 0;   // need at least 2 good beats
  int gsrAvg = gsrCount ? gsrSum / gsrCount : 0;
  bool fix = gps.location.isValid();

  Serial.printf("{\"t\":%lu,\"seq\":%lu,\"hr\":%d,\"finger\":%s,\"ir\":%ld,"
                "\"gsr\":%d,\"fsr\":%d,\"fsr_peak\":%d,"
                "\"acc_g\":%.2f,\"acc_peak_g\":%.2f,\"gyro_dps\":%.1f,"
                "\"impact\":%s,\"impact_count\":%lu,\"sos\":%s,\"sos_count\":%lu,"
                "\"gps_fix\":%s,\"lat\":%.6f,\"lng\":%.6f,\"sats\":%d,"
                "\"ok\":{\"ppg\":%s,\"mpu\":%s,\"oled\":%s}}\n",
                (unsigned long)millis(), (unsigned long)seq++, hr, finger ? "true" : "false", lastIR,
                gsrAvg, fsrNow, fsrPeak,
                accNow, accPeak, gyroNow,
                impactFlag ? "true" : "false", (unsigned long)impactCount,
                sosFlag ? "true" : "false", (unsigned long)sosCount,
                fix ? "true" : "false", fix ? gps.location.lat() : 0.0,
                fix ? gps.location.lng() : 0.0, (int)gps.satellites.value(),
                hasPPG ? "true" : "false", hasMPU ? "true" : "false", hasOLED ? "true" : "false");

  if (hasOLED) {
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.println(sosFlag ? "!! SOS !!" : (impactFlag ? "IMPACT?" : "HARMONY  ok"));
    display.setTextSize(2);
    if (hr) display.printf("HR %d\n", hr); else display.println("HR --");
    display.setTextSize(1);
    display.printf("GSR %d  FSR %d\n", gsrAvg, fsrNow);
    display.printf("ACC %.2fg\n", accNow);
    display.printf("GPS %s sats %d\n", fix ? "fix" : "no fix", (int)gps.satellites.value());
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
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  GPSSerial.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);

  hasOLED = oledBegin();
  hasMPU  = mpuBegin();
  hasPPG  = ppgBegin();
  Wire.setClock(400000);
  Serial.printf("# Harmony v2 start: PPG=%d MPU=%d OLED=%d\n", hasPPG, hasMPU, hasOLED);
  watchdogBegin();
  buzzFor(200);  // short buzz = booted
}

void loop() {
  esp_task_wdt_reset();                              // "I'm still alive" for the watchdog
  readPPG();                                         // as often as possible
  while (GPSSerial.available()) gps.encode(GPSSerial.read());

  uint32_t now = millis();
  if (now - lastFast    >= 50)         { lastFast = now;    readAnalog(); }
  if (now - lastMotion  >= 20)         { lastMotion = now;  readMotion(); }
  if (now - lastReport  >= 1000)       { lastReport = now;  report(); }
  if (now - lastRecheck >= RECHECK_MS) { lastRecheck = now; recheckSensors(); }
  motorUpdate();
  delay(1);                                          // PPG makes a new sample only every 10 ms
}
