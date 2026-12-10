// Step 5: 0.96" OLED (128x64, I2C 0x3C).
// Libraries: "Adafruit SSD1306" + "Adafruit GFX Library"
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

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


Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(115200);
  delay(2000);
  i2cBusRecover(D4, D5);
  Wire.begin(D4, D5);
  // The Adafruit library does not check that a screen answers, so probe the bus first.
  Wire.beginTransmission(0x3C);
  bool present = (Wire.endTransmission() == 0);
  if (!present || !display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED not found at 0x3C. Run the I2C scanner.");
    while (true) delay(100);
  }
  Serial.println("OLED OK");
}

void loop() {
  static uint32_t n = 0;
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(0, 0);
  display.println("HARMONY");
  display.setTextSize(1);
  display.println("OLED test OK");
  display.printf("Count: %lu\n", (unsigned long)n++);
  display.display();
  delay(1000);
}
