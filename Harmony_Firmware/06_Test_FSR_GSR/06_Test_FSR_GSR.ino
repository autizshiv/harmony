// Step 6: FSR on D0 and GSR on D1 (each through a 10k divider to GND).
// Open Tools > Serial Plotter to see both lines live.
const int FSR_PIN = D0;
const int GSR_PIN = D1;

void setup() {
  Serial.begin(115200);
  delay(2000);
  analogReadResolution(12);  // 0..4095
  Serial.println("Press the FSR and touch the GSR electrodes");
}

void loop() {
  int fsr = analogRead(FSR_PIN);
  int gsr = analogRead(GSR_PIN);
  uint32_t fsrMv = analogReadMilliVolts(FSR_PIN);
  uint32_t gsrMv = analogReadMilliVolts(GSR_PIN);
  Serial.printf("fsr:%d gsr:%d fsr_mv:%lu gsr_mv:%lu\n",
                fsr, gsr, (unsigned long)fsrMv, (unsigned long)gsrMv);
  delay(100);
}
