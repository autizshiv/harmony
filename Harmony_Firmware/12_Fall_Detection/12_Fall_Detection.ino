// Step 12: fall detection in 3 steps (needs only the MPU6050 + vibration motor).
//
// One "acceleration above 2.5 g" rule fires every time you clap or jump off a
// step. A real fall usually has three parts in a row, so we look for all three:
//   1. FREE FALL  - for a moment the body drops and the sensor feels almost 0 g
//   2. IMPACT     - within 1 s, a hard hit (more than 2.5 g)
//   3. STILLNESS  - after the hit, the person lies still for about 2 s
// Only when all three happen do we call it a FALL. Steps 1+2 without 3 is
// reported as "impact, but moving after" (the person probably got up).
//
// Every step is printed on Serial, so you can see why something was or wasn't
// counted, and tune the numbers below. Test ONLY on a mattress or padded mat.
//
// Wiring: MPU6050 on I2C (SDA D4, SCL D5), motor on D10 (via 2N2222).
#include <Wire.h>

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

const int MOTOR_PIN = D10;
const byte MPU = 0x68;

// ---------- tuning ----------
const float    FREEFALL_G        = 0.5;   // below this = falling
const uint32_t FREEFALL_MIN_MS   = 60;    // must last at least this long
const float    IMPACT_G          = 2.5;   // hit must be above this...
const uint32_t IMPACT_WINDOW_MS  = 1000;  // ...within this time after the free fall
const uint32_t SETTLE_MS         = 500;   // ignore bouncing right after the hit
const uint32_t STILL_MS          = 2000;  // then must stay still this long
const float    STILL_ACC_DEV_G   = 0.30;  // "still" = acceleration within 1 g +- this
const float    STILL_GYRO_DPS    = 40.0;  // ...and rotating slower than this
const uint32_t SAMPLE_MS         = 10;    // read the sensor 100 times a second

enum State { WATCHING, FREE_FALL, WAIT_IMPACT, SETTLING, CHECK_STILL };
void goTo(State s);   // declared here so the Arduino IDE doesn't put it above 'State' (compile error)
State state = WATCHING;
uint32_t stateStart = 0;
float peakG = 0;
uint32_t falls = 0, impactsWithoutFall = 0, freeFallsWithoutImpact = 0;

void mpuWrite(byte reg, byte val) {
  Wire.beginTransmission(MPU); Wire.write(reg); Wire.write(val); Wire.endTransmission();
}

bool mpuBegin() {
  Wire.beginTransmission(MPU); Wire.write(0x75);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, (uint8_t)1) != 1) return false;
  Wire.read();
  mpuWrite(0x6B, 0x00);   // wake up
  mpuWrite(0x1C, 0x18);   // accel +-16 g (falls can go past 8 g at the wrist)
  mpuWrite(0x1B, 0x08);   // gyro +-500 deg/s
  mpuWrite(0x1A, 0x02);   // ~94 Hz low-pass: keeps short impact spikes
  return true;
}

bool mpuRead(float &accG, float &gyroDps) {
  Wire.beginTransmission(MPU); Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, (uint8_t)14) != 14) return false;
  int16_t v[7];
  for (int i = 0; i < 7; i++) { int hi = Wire.read(); int lo = Wire.read(); v[i] = (int16_t)((hi << 8) | lo); }
  float ax = v[0] / 2048.0, ay = v[1] / 2048.0, az = v[2] / 2048.0;
  float gx = v[4] / 65.5,  gy = v[5] / 65.5,  gz = v[6] / 65.5;
  accG = sqrt(ax * ax + ay * ay + az * az);
  gyroDps = sqrt(gx * gx + gy * gy + gz * gz);
  return true;
}

void buzzPattern(int times, int onMs) {   // short blocking buzz, fine for this test sketch
  for (int i = 0; i < times; i++) {
    digitalWrite(MOTOR_PIN, HIGH); delay(onMs);
    digitalWrite(MOTOR_PIN, LOW);  delay(150);
  }
}

void goTo(State s) { state = s; stateStart = millis(); }

void printEvent(const char* what) {
  Serial.printf("{\"t\":%lu,\"event\":\"%s\",\"peak_g\":%.2f,\"falls\":%lu,"
                "\"impact_no_fall\":%lu,\"freefall_no_impact\":%lu}\n",
                (unsigned long)millis(), what, peakG, (unsigned long)falls,
                (unsigned long)impactsWithoutFall, (unsigned long)freeFallsWithoutImpact);
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  pinMode(MOTOR_PIN, OUTPUT);
  digitalWrite(MOTOR_PIN, LOW);
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  Wire.setClock(400000);
  if (!mpuBegin()) {
    Serial.println("MPU6050 not answering at 0x68. Check wiring (run sketch 04).");
    while (true) delay(100);
  }
  Serial.println("# Fall detection ready. Drop the wrist onto a mattress to test.");
  buzzPattern(1, 150);
}

void loop() {
  static uint32_t lastSample = 0;
  uint32_t now = millis();
  if (now - lastSample < SAMPLE_MS) return;
  lastSample = now;

  float acc, gyro;
  if (!mpuRead(acc, gyro)) return;
  uint32_t inState = now - stateStart;

  switch (state) {
    case WATCHING:
      if (acc < FREEFALL_G) goTo(FREE_FALL);
      break;

    case FREE_FALL:                      // step 1: is the free fall long enough?
      if (acc >= FREEFALL_G) {
        if (inState >= FREEFALL_MIN_MS) { peakG = 0; goTo(WAIT_IMPACT); Serial.printf("# free fall %lu ms\n", (unsigned long)inState); }
        else goTo(WATCHING);            // too short: just noise
      }
      break;

    case WAIT_IMPACT:                    // step 2: hard hit soon after?
      if (acc > peakG) peakG = acc;
      if (acc > IMPACT_G) {
        Serial.printf("# impact %.2f g\n", acc);
        goTo(SETTLING);
      } else if (inState > IMPACT_WINDOW_MS) {
        freeFallsWithoutImpact++;
        printEvent("freefall_no_impact");
        goTo(WATCHING);
      }
      break;

    case SETTLING:                       // ignore the bounce right after the hit
      if (acc > peakG) peakG = acc;
      if (inState >= SETTLE_MS) goTo(CHECK_STILL);
      break;

    case CHECK_STILL:                    // step 3: lying still?
      if (fabs(acc - 1.0) > STILL_ACC_DEV_G || gyro > STILL_GYRO_DPS) {
        impactsWithoutFall++;
        printEvent("impact_but_moving");  // the person moved: probably fine
        goTo(WATCHING);
      } else if (inState >= STILL_MS) {
        falls++;
        printEvent("FALL");
        buzzPattern(3, 400);
        goTo(WATCHING);
      }
      break;
  }
}
