// Step 2: finds everything on the shared I2C bus (SDA = D4, SCL = D5).
// Expected: 0x3C OLED, 0x57 MAX30102, 0x68 MPU6050 (0x69 if its AD0 pin is high).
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


const char* nameFor(byte addr) {
  switch (addr) {
    case 0x3C: case 0x3D: return "OLED SSD1306";
    case 0x57: return "MAX30102";
    case 0x68: case 0x69: return "MPU6050";
    default:   return "unknown";
  }
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  bool wasStuck = i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  Serial.println(wasStuck ? "I2C bus was stuck (SDA low) - freed it" : "I2C bus was free");
  Serial.println("I2C scanner ready");
}

void loop() {
  int found = 0;
  Serial.println("Scanning...");
  for (byte addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("  found 0x%02X  (%s)\n", addr, nameFor(addr));
      found++;
    }
  }
  if (found == 0) Serial.println("  nothing found: check 3V3, GND, SDA->D4, SCL->D5");
  Serial.printf("Done, %d device(s)\n\n", found);
  delay(3000);
}
