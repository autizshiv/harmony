// Step 7: GY-NEO6MV2 GPS on UART (GPS TX -> D7, GPS RX -> D6, 9600 baud).
// Library: "TinyGPSPlus" by Mikal Hart. Test near a window or outdoors:
// the first fix can take 1-5 minutes, and it rarely works deep indoors.
#include <TinyGPSPlus.h>

TinyGPSPlus gps;
HardwareSerial GPSSerial(1);

void setup() {
  Serial.begin(115200);
  delay(2000);
  GPSSerial.begin(9600, SERIAL_8N1, D7 /*RX*/, D6 /*TX*/);
  Serial.println("Waiting for GPS data...");
}

void loop() {
  while (GPSSerial.available()) gps.encode(GPSSerial.read());

  static uint32_t lastPrint = 0;
  if (millis() - lastPrint > 2000) {
    lastPrint = millis();
    if (gps.charsProcessed() < 10) {
      Serial.println("No data from GPS yet: check GPS TX -> D7 and power");
    } else if (gps.location.isValid()) {
      Serial.printf("FIX  lat=%.6f lng=%.6f sats=%d\n",
                    gps.location.lat(), gps.location.lng(), gps.satellites.value());
    } else {
      Serial.printf("Data OK, no fix yet (sats=%d, chars=%lu, good sentences=%lu, bad=%lu)\n",
                    gps.satellites.value(), (unsigned long)gps.charsProcessed(),
                    (unsigned long)gps.passedChecksum(), (unsigned long)gps.failedChecksum());
    }
  }
}
