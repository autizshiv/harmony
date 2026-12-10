// Step 1: proves the XIAO ESP32-C3 uploads and prints to Serial Monitor.
// Tools > Board: XIAO_ESP32C3 | Tools > USB CDC On Boot: Enabled | Serial Monitor: 115200 baud
void setup() {
  Serial.begin(115200);
  delay(2000);  // give the USB serial time to connect
  Serial.println("Harmony: XIAO ESP32-C3 is alive");
  Serial.printf("Chip: %s rev %d, CPU %d MHz, flash %u MB\n",
                ESP.getChipModel(), ESP.getChipRevision(),
                ESP.getCpuFreqMHz(), ESP.getFlashChipSize() / (1024 * 1024));
}

void loop() {
  static uint32_t n = 0;
  Serial.printf("tick %lu\n", (unsigned long)n++);
  delay(1000);
}
