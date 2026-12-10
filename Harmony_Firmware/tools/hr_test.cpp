// Laptop test for 14_BLE_Stream/harmony_hr.h. Builds a fake PPG signal (pulse with a second bump,
// breathing drift, noise) at a known heart rate and checks the detector reports that rate.
//   c++ -std=c++17 -O2 -I ../14_BLE_Stream hr_test.cpp -o /tmp/hr_test && /tmp/hr_test
#include "harmony_hr.h"
#include <cmath>
#include <cstdio>
#include <random>

static int fails = 0;

// One PPG sample at time t (s): DC level minus a pulse (blood absorbs light).
static float ppg(double t, double bpm, double dc, double amp, double noise, std::mt19937 &rng) {
  double period = 60.0 / bpm, ph = fmod(t, period) / period;
  double systolic = exp(-pow((ph - 0.15) / 0.06, 2));
  double dicrotic = 0.35 * exp(-pow((ph - 0.45) / 0.07, 2));
  double breathing = 0.6 * amp * sin(2 * M_PI * 0.25 * t);
  std::normal_distribution<double> nd(0, noise);
  return (float)(dc - amp * (systolic + dicrotic) + breathing + nd(rng));
}

static int run(double bpm, double dc, double amp, double noise, float minAmp, double secs = 20) {
  std::mt19937 rng(42);
  BeatDetector d; d.minAmp = minAmp;
  HeartRate hr;
  for (int i = 0; i < secs * 100; i++) {
    uint32_t gap = d.update(ppg(i / 100.0, bpm, dc, amp, noise, rng));
    if (gap) hr.beat(gap * 10);
  }
  return hr.value();
}

static void expect(const char *name, int got, int want, int tol) {
  bool ok = got >= want - tol && got <= want + tol;
  if (!ok) fails++;
  printf("%s %-46s got %3d want %3d\n", ok ? "PASS" : "FAIL", name, got, want);
}

int main() {
  // MAX30100-like: 16-bit, DC ~30000, pulse a few hundred counts
  expect("MAX30100 60 bpm", run(60, 30000, 300, 8, 15), 60, 3);
  expect("MAX30100 75 bpm", run(75, 30000, 300, 8, 15), 75, 3);
  expect("MAX30100 100 bpm", run(100, 30000, 200, 8, 15), 100, 4);
  expect("MAX30100 140 bpm", run(140, 30000, 150, 6, 15), 140, 6);
  expect("MAX30100 small pulse 72 bpm", run(72, 20000, 60, 5, 15), 72, 3);
  // MAX30102-like: 18-bit, DC ~120000, bigger pulse
  expect("MAX30102 70 bpm", run(70, 120000, 1200, 30, 50), 70, 3);
  expect("MAX30102 170 bpm", run(170, 120000, 800, 25, 50), 170, 8);
  // flat signal (no pulse): must report nothing
  expect("no pulse, just noise", run(70, 30000, 0, 4, 15), 0, 0);
  // finger just placed: big DC step at t=0 must not give a wild value after it settles
  {
    std::mt19937 rng(7); BeatDetector d; HeartRate hr; d.minAmp = 15;
    for (int i = 0; i < 2000; i++) {
      float x = i < 300 ? 500 : ppg(i / 100.0, 80, 30000, 300, 8, rng);
      if (i == 300) { d.reset(); hr.reset(); }      // firmware resets when the finger appears
      uint32_t gap = d.update(x); if (gap) hr.beat(gap * 10);
    }
    expect("finger placed after 3 s, 80 bpm", hr.value(), 80, 3);
  }
  printf(fails ? "\n%d FAILED\n" : "\nall passed\n", fails);
  return fails ? 1 : 0;
}
