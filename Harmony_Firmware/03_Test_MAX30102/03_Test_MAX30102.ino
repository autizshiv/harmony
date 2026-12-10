// Step 3: heart rate from the MAX30102.
// Library: "SparkFun MAX3010x Pulse and Proximity Sensor Library"
#include <Wire.h>
#include "MAX30105.h"   // the SparkFun library uses this name for MAX30102 too
#include "heartRate.h"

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


MAX30105 sensor;
const byte RATE_SIZE = 4;
byte rates[RATE_SIZE];
byte rateSpot = 0;
long lastBeat = 0;
float bpm = 0;
int beatAvg = 0;

void setup() {
  Serial.begin(115200);
  delay(2000);
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  if (!sensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("MAX30102 not found. Run the I2C scanner and check wiring.");
    while (true) delay(100);
  }
  sensor.setup();                    // default settings
  sensor.setPulseAmplitudeRed(0x0A); // low red LED = "sensor is on"
  sensor.setPulseAmplitudeGreen(0);
  Serial.println("Place a fingertip on the sensor with steady, light pressure.");
}

void loop() {
  long ir = sensor.getIR();
  if (checkForBeat(ir)) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    bpm = 60.0 / (delta / 1000.0);
    if (bpm > 20 && bpm < 255) {
      rates[rateSpot++] = (byte)bpm;
      rateSpot %= RATE_SIZE;
      beatAvg = 0;
      for (byte i = 0; i < RATE_SIZE; i++) beatAvg += rates[i];
      beatAvg /= RATE_SIZE;
    }
  }
  static uint32_t lastPrint = 0;
  if (millis() - lastPrint > 500) {
    lastPrint = millis();
    Serial.printf("IR=%ld  BPM=%.1f  Avg=%d%s\n", ir, bpm, beatAvg,
                  ir < 50000 ? "  (no finger)" : "");
  }
}
