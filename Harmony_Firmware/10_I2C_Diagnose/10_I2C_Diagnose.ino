// Step 10: I2C diagnosis. Tests each sensor three different ways, to tell a
// wiring problem apart from a library/core problem.
#include <Wire.h>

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


int probeWrite(byte a) {             // classic scanner method (0-byte write)
  Wire.beginTransmission(a);
  return Wire.endTransmission();     // 0 = device answered
}

int probeRead(byte a) {              // alternative: try to read 1 byte
  int n = Wire.requestFrom((uint8_t)a, (uint8_t)1);
  while (Wire.available()) Wire.read();
  return n;                          // 1 = device answered
}

int readReg(byte a, byte reg, bool stop) {
  Wire.beginTransmission(a);
  Wire.write(reg);
  int e = Wire.endTransmission(stop);
  if (e) return -100 - e;            // -10x = write failed with error x
  if (Wire.requestFrom((uint8_t)a, (uint8_t)1) != 1) return -1;
  return Wire.read();
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  bool wasStuck = i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  Serial.println(wasStuck ? "I2C bus was stuck (SDA low) - freed it" : "I2C bus was free");
  Wire.setClock(100000);
}

void loop() {
  Serial.printf("\n=== core %d.%d.%d ===\n", ESP_ARDUINO_VERSION_MAJOR,
                ESP_ARDUINO_VERSION_MINOR, ESP_ARDUINO_VERSION_PATCH);
  const byte addrs[] = {0x3C, 0x57, 0x68, 0x69};
  const char* names[] = {"OLED", "MAX30102", "MPU6050", "MPU6050(alt)"};
  for (int i = 0; i < 4; i++) {
    Serial.printf("%-13s 0x%02X  writeProbe=%d  readProbe=%d\n",
                  names[i], addrs[i], probeWrite(addrs[i]), probeRead(addrs[i]));
  }
  Serial.printf("MAX30102 part ID (expect 0x15): repStart=%d  stop=%d\n",
                readReg(0x57, 0xFF, false), readReg(0x57, 0xFF, true));
  Serial.printf("MPU6050 WHO_AM_I (expect 0x68=104): repStart=%d  stop=%d\n",
                readReg(0x68, 0x75, false), readReg(0x68, 0x75, true));
  Serial.print("Read-probe scan:");
  for (byte a = 1; a < 127; a++) if (probeRead(a) == 1) Serial.printf(" 0x%02X", a);
  Serial.println();
  delay(4000);
}
