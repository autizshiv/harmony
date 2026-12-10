// Step 4: motion from the MPU6050, using direct register reads (no library).
// Why no library: this board's chip reports WHO_AM_I = 0x70 (a clone / MPU6500-type),
// and the Adafruit library refuses anything that is not 0x68. The registers are the same.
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


const byte MPU = 0x68;   // 0x69 if the AD0 pin is pulled high

void mpuWrite(byte reg, byte val) {
  Wire.beginTransmission(MPU); Wire.write(reg); Wire.write(val); Wire.endTransmission();
}

int mpuWhoAmI() {
  Wire.beginTransmission(MPU); Wire.write(0x75);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(MPU, (uint8_t)1) != 1) return -1;
  return Wire.read();
}

bool mpuRead(float &accG, float &gyroDps, float &tempC) {
  Wire.beginTransmission(MPU); Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, (uint8_t)14) != 14) return false;
  int16_t v[7];
  for (int i = 0; i < 7; i++) v[i] = (Wire.read() << 8) | Wire.read();
  float ax = v[0] / 4096.0, ay = v[1] / 4096.0, az = v[2] / 4096.0;   // +-8 g range
  float gx = v[4] / 65.5,  gy = v[5] / 65.5,  gz = v[6] / 65.5;       // +-500 deg/s range
  accG = sqrt(ax * ax + ay * ay + az * az);
  gyroDps = sqrt(gx * gx + gy * gy + gz * gz);
  tempC = v[3] / 340.0 + 36.53;   // exact formula differs slightly on clone chips
  return true;
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  int id = mpuWhoAmI();
  if (id < 0) {
    Serial.println("MPU6050 not answering at 0x68. Check SDA/SCL/3V3/GND solder joints.");
    while (true) delay(100);
  }
  Serial.printf("MPU found, WHO_AM_I = 0x%02X (0x68 genuine, 0x70/0x71/0x98 = compatible clone)\n", id);
  mpuWrite(0x6B, 0x00);  // wake up
  mpuWrite(0x1C, 0x10);  // accel +-8 g
  mpuWrite(0x1B, 0x08);  // gyro +-500 deg/s
  mpuWrite(0x1A, 0x04);  // ~21 Hz low-pass filter
  delay(100);
  Serial.println("Shake it: acc_g should jump above 1.0");
}

void loop() {
  float accG, gyroDps, tempC;
  if (mpuRead(accG, gyroDps, tempC)) {
    Serial.printf("acc_g:%.2f gyro_dps:%.1f temp_c:%.1f\n", accG, gyroDps, tempC);
  } else {
    Serial.println("read failed (loose connection?)");
  }
  delay(100);
}
