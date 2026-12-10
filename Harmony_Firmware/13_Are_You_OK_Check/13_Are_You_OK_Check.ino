// Step 13: "Are you OK?" check before alerting (Harmony's confidence-gated escalation).
//
// Idea from the paper: don't send an alert every time a reading looks a bit odd.
//  - Every second the watch computes a RISK SCORE from 0 to 1.
//  - Score 0.8 or more (very sure)      -> ALERT straight away.
//  - Score 0.5 to 0.8 (not sure)        -> ask first: vibrate + "Are you OK?"
//        press the FSR once = "I'm OK"  -> cancelled, nothing sent
//        no press within 15 s           -> ALERT
//  - 3 quick FSR presses (SOS)          -> ALERT straight away, always.
// An alert can also be cancelled with one press (for a mistake).
//
// How the score is made (simple, explainable, tune the numbers below):
//   score = 0.4 x (heart rate above YOUR resting rate)
//         + 0.3 x (GSR above YOUR resting level)
//         + 0.6 if there was an impact in the last 5 s
// "Your resting level" is learned slowly while things are calm (a personal
// baseline). If you are moving a lot (walking, exercise), the heart-rate part
// counts less, because a high heart rate is normal then.
//
// Testing without all sensors: type  sim 0.65  in the Serial Monitor to fake a
// score of 0.65 for 5 seconds (try 0.3, 0.65 and 0.9). Type  stats  for counts.
//
// Every decision is printed as one JSON line ("event":...). Counting them over
// your test sessions gives the numbers for the paper's confidence-gating section
// (how many check-ins, how many the user cancelled, how many became alerts).
//
// The real alert (Wi-Fi / Telegram with GPS) comes in a later step; here the
// alert is shown on the OLED, buzzed, and printed.
//
// Wiring: FSR D0, GSR D1, motor D10, I2C D4/D5 (MAX30102, MPU6050, OLED). Any of the
// I2C sensors may be missing; the sketch skips them.
#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

bool i2cBusRecover(int sda, int scl) {
  pinMode(sda, INPUT_PULLUP);
  pinMode(scl, OUTPUT_OPEN_DRAIN);
  digitalWrite(scl, HIGH);
  delayMicroseconds(10);
  bool stuck = (digitalRead(sda) == LOW);
  for (int i = 0; i < 18 && digitalRead(sda) == LOW; i++) {
    digitalWrite(scl, LOW);  delayMicroseconds(10);
    digitalWrite(scl, HIGH); delayMicroseconds(10);
  }
  pinMode(sda, OUTPUT_OPEN_DRAIN);
  digitalWrite(sda, LOW);  delayMicroseconds(10);
  digitalWrite(scl, HIGH); delayMicroseconds(10);
  digitalWrite(sda, HIGH); delayMicroseconds(10);
  pinMode(sda, INPUT);
  pinMode(scl, INPUT);
  return stuck;
}

// ---------- pins ----------
const int FSR_PIN = D0, GSR_PIN = D1, MOTOR_PIN = D10;

// ---------- tuning ----------
const float    ALERT_SCORE       = 0.80;  // at or above: alert without asking
const float    CHECKIN_SCORE     = 0.50;  // at or above: ask "Are you OK?"
const int      CHECKIN_SECONDS   = 2;     // score must stay high this many seconds (impact: immediate)
const uint32_t RESPONSE_MS       = 15000; // time the user has to answer
const uint32_t COOLDOWN_MS       = 60000; // after "I'm OK", don't ask again for this long
const float    HR_RISE_FULL      = 30;    // BPM above resting that counts as "fully high"
const float    GSR_RISE_FULL     = 400;   // GSR ADC counts above resting that counts as "fully high"
const float    MOVING_G          = 0.15;  // average |acc - 1 g| above this = moving
const float    IMPACT_G          = 2.5;
const uint32_t IMPACT_MEMORY_MS  = 5000;
const uint32_t BASELINE_WARMUP_S = 60;    // seconds of calm data before the baseline is trusted
const float    BASELINE_ALPHA    = 0.02;  // how fast the baseline follows (small = slow)
const int FSR_PRESS_LEVEL = 2500, FSR_RELEASE_LEVEL = 2000;
const long FINGER_IR_MIN = 50000;

// ---------- devices ----------
MAX30105 ppg;
const byte MPU = 0x68;
Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool hasPPG = false, hasMPU = false, hasOLED = false;

// ---------- heart rate (same method as sketch 09 v2) ----------
uint32_t ppgSampleCount = 0, lastBeatSample = 0;
long lastIR = 0;
int hrSlots[6]; byte hrFilled = 0, hrSpot = 0; int hrAvg = 0;

void processPPGSample(long ir) {
  ppgSampleCount++;
  lastIR = ir;
  if (ir < FINGER_IR_MIN) { hrFilled = 0; hrSpot = 0; hrAvg = 0; lastBeatSample = 0; return; }
  if (!checkForBeat(ir)) return;
  if (lastBeatSample == 0) { lastBeatSample = ppgSampleCount; return; }
  uint32_t ibi = (ppgSampleCount - lastBeatSample) * 10;   // 100 samples/s
  lastBeatSample = ppgSampleCount;
  if (ibi < 300 || ibi > 1500) return;                     // 40-200 BPM
  hrSlots[hrSpot] = 60000 / ibi;
  hrSpot = (hrSpot + 1) % 6;
  if (hrFilled < 6) hrFilled++;
  long sum = 0;
  for (byte i = 0; i < hrFilled; i++) sum += hrSlots[i];
  hrAvg = sum / hrFilled;
}

void readPPG() {
  if (!hasPPG) return;
  ppg.check();
  while (ppg.available()) { processPPGSample(ppg.getFIFOIR()); ppg.nextSample(); }
}

// ---------- motion ----------
void mpuWrite(byte reg, byte val) {
  Wire.beginTransmission(MPU); Wire.write(reg); Wire.write(val); Wire.endTransmission();
}

bool mpuBegin() {
  Wire.beginTransmission(MPU); Wire.write(0x75);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, (uint8_t)1) != 1) return false;
  Wire.read();
  mpuWrite(0x6B, 0x00); mpuWrite(0x1C, 0x18); mpuWrite(0x1B, 0x08); mpuWrite(0x1A, 0x03);
  return true;
}

float accNow = 1.0, moveSum = 0; int moveCount = 0;
uint32_t lastImpactAt = 0; bool impactSeen = false;

void readMotion() {             // every 20 ms
  if (!hasMPU) return;
  Wire.beginTransmission(MPU); Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return;
  if (Wire.requestFrom(MPU, (uint8_t)6) != 6) return;
  int16_t v[3];
  for (int i = 0; i < 3; i++) { int hi = Wire.read(); int lo = Wire.read(); v[i] = (int16_t)((hi << 8) | lo); }
  float ax = v[0] / 2048.0, ay = v[1] / 2048.0, az = v[2] / 2048.0;
  accNow = sqrt(ax * ax + ay * ay + az * az);
  moveSum += fabs(accNow - 1.0); moveCount++;
  if (accNow > IMPACT_G) { lastImpactAt = millis(); impactSeen = true; }
}

// ---------- FSR presses ----------
bool fsrPressed = false;
bool newPress = false;                 // one press happened (consumed by the state machine)
uint32_t pressTimes[3] = {0}; byte pressIdx = 0;
bool sosNow = false;
int gsrSum = 0, gsrCount = 0;

void readAnalog() {             // every 50 ms
  int fsr = analogRead(FSR_PIN);
  gsrSum += analogRead(GSR_PIN); gsrCount++;
  if (!fsrPressed && fsr > FSR_PRESS_LEVEL) {
    fsrPressed = true;
    newPress = true;
    pressTimes[pressIdx] = millis();
    pressIdx = (pressIdx + 1) % 3;
    uint32_t oldest = pressTimes[pressIdx];
    if (oldest != 0 && millis() - oldest <= 2000) { sosNow = true; memset(pressTimes, 0, sizeof(pressTimes)); }
  } else if (fsrPressed && fsr < FSR_RELEASE_LEVEL) {
    fsrPressed = false;
  }
}

// ---------- motor patterns (non-blocking) ----------
uint32_t motorOffAt = 0; bool motorOn = false;
void buzz(uint32_t ms) { digitalWrite(MOTOR_PIN, HIGH); motorOn = true; motorOffAt = millis() + ms; }
void motorUpdate() { if (motorOn && (int32_t)(millis() - motorOffAt) >= 0) { digitalWrite(MOTOR_PIN, LOW); motorOn = false; } }

// ---------- personal baseline + score ----------
float hrBase = 0, gsrBase = 0;
uint32_t calmSeconds = 0;
float score = 0, hrPart = 0, gsrPart = 0;
bool moving = false;
float simScore = -1; uint32_t simUntil = 0;
int gsrAvg = 0;

float clamp01(float x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

void computeScore() {           // once a second
  gsrAvg = gsrCount ? gsrSum / gsrCount : 0;
  gsrSum = 0; gsrCount = 0;
  float moveAvg = moveCount ? moveSum / moveCount : 0;
  moveSum = 0; moveCount = 0;
  moving = moveAvg > MOVING_G;
  int hr = (hasPPG && lastIR > FINGER_IR_MIN && hrFilled >= 2) ? hrAvg : 0;

  bool baselineReady = calmSeconds >= BASELINE_WARMUP_S;
  hrPart  = (baselineReady && hr && hrBase > 0) ? clamp01((hr - hrBase) / HR_RISE_FULL) : 0;
  gsrPart = (baselineReady && gsrBase > 0)      ? clamp01((gsrAvg - gsrBase) / GSR_RISE_FULL) : 0;
  if (moving) hrPart *= 0.3;                       // exercise explains a high heart rate
  bool impactRecent = impactSeen && (millis() - lastImpactAt < IMPACT_MEMORY_MS);
  score = clamp01(0.4 * hrPart + 0.3 * gsrPart + (impactRecent ? 0.6 : 0));

  if (simScore >= 0) {
    if ((int32_t)(millis() - simUntil) < 0) score = simScore; else simScore = -1;
  }

  // Learn the personal baseline only while calm, so a stressful event
  // does not become the new "normal".
  if (score < 0.3 && !moving) {
    if (hr)          hrBase  = (hrBase  == 0) ? hr     : hrBase  + BASELINE_ALPHA * (hr - hrBase);
    if (gsrAvg > 0)  gsrBase = (gsrBase == 0) ? gsrAvg : gsrBase + BASELINE_ALPHA * (gsrAvg - gsrBase);
    if (calmSeconds < BASELINE_WARMUP_S) calmSeconds++;
  }
}

// ---------- the decision ladder ----------
enum State { NORMAL, CHECK_IN, ALERT, COOLDOWN };
void goTo(State s);   // declared here so the Arduino IDE doesn't put it above 'State' (compile error)
const char* stateName[] = {"normal", "check_in", "alert", "cooldown"};
State state = NORMAL;
uint32_t stateStart = 0;
int highSeconds = 0;
String alertReason = "";
uint32_t nCheckins = 0, nUserOk = 0, nNoResponse = 0, nDirect = 0, nSos = 0, nCancelled = 0;

void event(const char* name, const char* reason) {
  Serial.printf("{\"t\":%lu,\"event\":\"%s\",\"reason\":\"%s\",\"score\":%.2f,"
                "\"hr_part\":%.2f,\"gsr_part\":%.2f,\"moving\":%s,"
                "\"checkins\":%lu,\"user_ok\":%lu,\"no_response\":%lu,\"direct\":%lu,\"sos\":%lu,\"cancelled\":%lu}\n",
                (unsigned long)millis(), name, reason, score, hrPart, gsrPart, moving ? "true" : "false",
                (unsigned long)nCheckins, (unsigned long)nUserOk, (unsigned long)nNoResponse,
                (unsigned long)nDirect, (unsigned long)nSos, (unsigned long)nCancelled);
}

void goTo(State s) { state = s; stateStart = millis(); }

void startAlert(const char* reason) {
  alertReason = reason;
  goTo(ALERT);
  buzz(1500);
  event("alert", reason);
}

void decide() {                 // once a second, after computeScore()
  uint32_t inState = millis() - stateStart;
  bool impactRecent = impactSeen && (millis() - lastImpactAt < IMPACT_MEMORY_MS);
  highSeconds = (score >= CHECKIN_SCORE) ? highSeconds + 1 : 0;

  switch (state) {
    case NORMAL:
      if (score >= ALERT_SCORE) { nDirect++; startAlert("high_confidence"); }
      else if (score >= CHECKIN_SCORE && (highSeconds >= CHECKIN_SECONDS || impactRecent)) {
        nCheckins++; goTo(CHECK_IN); newPress = false;
        event("check_in", impactRecent ? "impact" : "borderline");
      }
      break;
    case CHECK_IN:
      if (inState >= RESPONSE_MS) { nNoResponse++; startAlert("no_response"); }
      else if (inState % 3000 < 1000) buzz(300);   // reminder buzz every 3 s
      break;
    case ALERT:
      if (inState % 5000 < 1000) buzz(800);       // keep buzzing every 5 s
      break;
    case COOLDOWN:
      if (inState >= COOLDOWN_MS) { goTo(NORMAL); highSeconds = 0; }
      else if (score >= ALERT_SCORE) { nDirect++; startAlert("high_confidence"); }   // still alert if very sure
      break;
  }
}

void handlePresses() {          // runs every loop, so a press is answered at once
  if (sosNow) {
    sosNow = false; newPress = false;
    if (state != ALERT) { nSos++; startAlert("sos"); }
    return;
  }
  if (!newPress) return;
  newPress = false;
  if (state == CHECK_IN) { nUserOk++; event("user_ok", "pressed"); impactSeen = false; goTo(COOLDOWN); buzz(100); }
  else if (state == ALERT && millis() - stateStart > 2000) {    // ignore the presses of the SOS itself
    nCancelled++; event("alert_cancelled", alertReason.c_str()); impactSeen = false; goTo(COOLDOWN); buzz(100);
  }
}

void drawScreen() {
  if (!hasOLED) return;
  uint32_t inState = millis() - stateStart;
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.setTextSize(1);
  if (state == CHECK_IN) {
    display.setTextSize(2); display.println("Are you");  display.println("OK?");
    display.setTextSize(1); display.println("Press once if OK");
    display.printf("Alert in %lus\n", (unsigned long)((RESPONSE_MS - min(inState, RESPONSE_MS)) / 1000));
  } else if (state == ALERT) {
    display.setTextSize(2); display.println("ALERT");
    display.setTextSize(1); display.printf("reason: %s\n", alertReason.c_str());
    display.println("Press once to cancel");
  } else {
    display.printf("HARMONY  %s\n", stateName[state]);
    display.setTextSize(2); display.printf("risk %.2f\n", score);
    display.setTextSize(1);
    display.printf("HR %d base %.0f\n", hrFilled >= 2 ? hrAvg : 0, hrBase);
    display.printf("GSR %d base %.0f\n", gsrAvg, gsrBase);
    display.printf(calmSeconds < BASELINE_WARMUP_S ? "learning you %lus\n" : "baseline ready\n",
                   (unsigned long)calmSeconds);
  }
  display.display();
}

String inputLine = "";
void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c != '\n' && c != '\r') { if (inputLine.length() < 30) inputLine += c; continue; }
    inputLine.trim();
    if (inputLine.startsWith("sim ")) {
      simScore = clamp01(inputLine.substring(4).toFloat());
      simUntil = millis() + 5000;
      Serial.printf("# simulating score %.2f for 5 s\n", simScore);
    } else if (inputLine == "stats") {
      event("stats", "requested");
    }
    inputLine = "";
  }
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  pinMode(MOTOR_PIN, OUTPUT); digitalWrite(MOTOR_PIN, LOW);
  analogReadResolution(12);
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  Wire.beginTransmission(0x3C);
  hasOLED = (Wire.endTransmission() == 0) && display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  hasMPU = mpuBegin();
  hasPPG = ppg.begin(Wire, I2C_SPEED_FAST);
  if (hasPPG) { ppg.setup(); ppg.setPulseAmplitudeRed(0x0A); ppg.setPulseAmplitudeGreen(0); }
  Wire.setClock(400000);
  Serial.printf("# Are-you-OK check: PPG=%d MPU=%d OLED=%d. Try: sim 0.65\n", hasPPG, hasMPU, hasOLED);
  buzz(200);
}

void loop() {
  static uint32_t lastFast = 0, lastMotion = 0, lastSecond = 0;
  readPPG();
  handleSerial();
  uint32_t now = millis();
  if (now - lastFast   >= 50)   { lastFast = now;   readAnalog(); }
  if (now - lastMotion >= 20)   { lastMotion = now; readMotion(); }
  handlePresses();
  if (now - lastSecond >= 1000) {
    lastSecond = now;
    computeScore();
    decide();
    drawScreen();
    Serial.printf("{\"t\":%lu,\"state\":\"%s\",\"score\":%.2f,\"hr\":%d,\"hr_base\":%.0f,\"gsr\":%d,\"gsr_base\":%.0f,\"moving\":%s}\n",
                  (unsigned long)now, stateName[state], score, hrFilled >= 2 ? hrAvg : 0, hrBase,
                  gsrAvg, gsrBase, moving ? "true" : "false");
  }
  motorUpdate();
  delay(1);
}
