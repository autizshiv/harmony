// Step 11: data-logging mode, for building the ML dataset (paper Table II).
// Prints one CSV row 25 times a second with a LABEL you choose, e.g. while the
// wearer rests you type "rest", while walking you type "walk", and so on.
//
// Easiest way to record: run  tools/harmony_logger.py  on your laptop. It saves
// everything to a .csv file and lets you type labels while it records.
// (You can also type labels in the Arduino Serial Monitor, set to "Newline".)
//
// Commands (type and press Enter):
//   any word, e.g. rest / walk / run / stairs / stress / fall / sos  -> sets the label
//   pause   -> stop printing rows        go -> start printing again
//
// CSV columns:
//   t_ms,label,ir,red,hr,ibi_ms,gsr,fsr,ax,ay,az,gx,gy,gz,acc_g
//   ibi_ms = time between the last two heartbeats, only on the row where a new
//   beat was found (0 otherwise). It lets you compute HRV later in Python.
//
// Libraries: SparkFun MAX3010x. MPU6050 read directly (clone chip, WHO_AM_I 0x70).
#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"

// Frees the I2C bus if a sensor is still holding SDA low after a reset.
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

const int FSR_PIN = D0;
const int GSR_PIN = D1;
const long FINGER_IR_MIN = 50000;
const uint32_t ROW_MS = 40;            // 25 rows per second

MAX30105 ppg;
const byte MPU = 0x68;
bool hasPPG = false, hasMPU = false;

// heart rate (same method as sketch 09 v2)
const uint32_t PPG_SAMPLE_MS = 10;     // 100 samples/s with the SparkFun default setup()
uint32_t ppgSampleCount = 0, lastBeatSample = 0;
long lastIR = 0, lastRed = 0;
int hrSlots[6]; byte hrFilled = 0, hrSpot = 0; int hrAvg = 0;
uint32_t newIbiMs = 0;                 // set when a beat is found, cleared after printing

String label = "none";
String inputLine = "";
bool logging = true;
uint32_t lastRow = 0;

void processPPGSample(long ir, long red) {
  ppgSampleCount++;
  lastIR = ir; lastRed = red;
  if (ir < FINGER_IR_MIN) { hrFilled = 0; hrSpot = 0; hrAvg = 0; lastBeatSample = 0; return; }
  if (!checkForBeat(ir)) return;
  if (lastBeatSample == 0) { lastBeatSample = ppgSampleCount; return; }
  uint32_t ibi = (ppgSampleCount - lastBeatSample) * PPG_SAMPLE_MS;
  lastBeatSample = ppgSampleCount;
  if (ibi < 300 || ibi > 1500) return;          // 40-200 BPM only
  newIbiMs = ibi;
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
  while (ppg.available()) {
    processPPGSample(ppg.getFIFOIR(), ppg.getFIFORed());
    ppg.nextSample();
  }
}

void mpuWrite(byte reg, byte val) {
  Wire.beginTransmission(MPU); Wire.write(reg); Wire.write(val); Wire.endTransmission();
}

bool mpuBegin() {
  Wire.beginTransmission(MPU); Wire.write(0x75);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, (uint8_t)1) != 1) return false;
  Wire.read();
  mpuWrite(0x6B, 0x00);   // wake up
  mpuWrite(0x1C, 0x18);   // accel +-16 g
  mpuWrite(0x1B, 0x08);   // gyro +-500 deg/s
  mpuWrite(0x1A, 0x03);   // ~44 Hz low-pass
  return true;
}

bool mpuRead(float a[3], float g[3]) {
  if (!hasMPU) return false;
  Wire.beginTransmission(MPU); Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, (uint8_t)14) != 14) return false;
  int16_t v[7];
  for (int i = 0; i < 7; i++) { int hi = Wire.read(); int lo = Wire.read(); v[i] = (int16_t)((hi << 8) | lo); }
  for (int i = 0; i < 3; i++) { a[i] = v[i] / 2048.0; g[i] = v[i + 4] / 65.5; }
  return true;
}

void handleSerialInput() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      inputLine.trim();
      if (inputLine.length()) {
        if (inputLine == "pause")   { logging = false; Serial.println("# paused"); }
        else if (inputLine == "go") { logging = true;  Serial.println("# logging"); }
        else {
          inputLine.replace(",", "_");          // keep the CSV valid
          label = inputLine;
          Serial.printf("# label=%s\n", label.c_str());
        }
      }
      inputLine = "";
    } else if (inputLine.length() < 30) {
      inputLine += c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  analogReadResolution(12);
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  hasMPU = mpuBegin();
  hasPPG = ppg.begin(Wire, I2C_SPEED_FAST);
  if (hasPPG) {
    ppg.setup();                    // 100 samples/s, red + IR LEDs on
    ppg.setPulseAmplitudeGreen(0);
  }
  Wire.setClock(400000);
  Serial.printf("# Harmony data logger: PPG=%d MPU=%d. Type a label and press Enter.\n", hasPPG, hasMPU);
  Serial.println("t_ms,label,ir,red,hr,ibi_ms,gsr,fsr,ax,ay,az,gx,gy,gz,acc_g");
}

void loop() {
  readPPG();
  handleSerialInput();

  uint32_t now = millis();
  if (now - lastRow >= ROW_MS) {
    lastRow = now;
    float a[3] = {0, 0, 0}, g[3] = {0, 0, 0};
    mpuRead(a, g);
    float acc = sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
    int gsr = analogRead(GSR_PIN);
    int fsr = analogRead(FSR_PIN);
    if (logging) {
      Serial.printf("%lu,%s,%ld,%ld,%d,%lu,%d,%d,%.3f,%.3f,%.3f,%.1f,%.1f,%.1f,%.3f\n",
                    (unsigned long)now, label.c_str(), lastIR, lastRed,
                    hrFilled >= 2 ? hrAvg : 0, (unsigned long)newIbiMs, gsr, fsr,
                    a[0], a[1], a[2], g[0], g[1], g[2], acc);
    }
    newIbiMs = 0;
  }
  delay(1);
}
