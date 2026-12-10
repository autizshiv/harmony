// Step 8: vibration motor on D10 through the 2N2222 transistor (1k base resistor).
const int MOTOR_PIN = D10;

void buzz(int ms) {
  digitalWrite(MOTOR_PIN, HIGH);
  delay(ms);
  digitalWrite(MOTOR_PIN, LOW);
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  pinMode(MOTOR_PIN, OUTPUT);
  digitalWrite(MOTOR_PIN, LOW);
  Serial.println("Motor: 1 short, 2 short, 1 long, repeating");
}

void loop() {
  buzz(150); delay(800);                         // level 1 style
  buzz(150); delay(150); buzz(150); delay(800);  // level 2 style
  buzz(800); delay(1500);                        // level 3 style
}
