// Heart-rate maths for Harmony, kept free of Arduino code so it can be tested on a laptop
// (tools/hr_test.cpp). Works the same for the MAX30100 (16-bit samples) and the MAX30102 (18-bit):
// only the smallest pulse size it trusts (minAmp) differs.
//
// How a beat is found, once per sample (100 samples a second):
//   1. remove the slow "DC" level (skin, ambient light) with a 0.5 s running average,
//   2. smooth what is left a little (removes sample noise),
//   3. follow the size of the pulse and of its steepest rise (envelopes that slowly shrink),
//   4. a beat = the signal rises at least half as steeply as the steepest recent rise, at least
//      300 ms after the last beat, after having turned down in between.
#pragma once
#include <stdint.h>
#include <stdlib.h>

struct BeatDetector {
  float minAmp = 15;        // pulses smaller than this are treated as noise
  float dc = 0, lp = 0, env = 0, slopeEnv = 0;
  float hist[4] = {0};      // last few smoothed values, for the slope
  bool started = false, armed = false;
  uint32_t n = 0, lastBeat = 0;
  static const uint32_t REFRACTORY = 30;   // samples (300 ms at 100/s): at most 200 BPM
  static const uint32_t SETTLE = 100;      // samples ignored after a reset while the DC level settles

  void reset() { started = false; armed = false; env = 0; slopeEnv = 0; lp = 0; n = 0; lastBeat = 0; for (float &h : hist) h = 0; }

  // Returns the time since the previous beat in samples when this sample is a beat, else 0.
  uint32_t update(float x) {
    if (!started) { dc = x; lp = 0; started = true; }
    n++;
    dc += (x - dc) * 0.02f;               // ~0.5 s time constant
    float ac = dc - x;                     // blood in = less light back, so flip it: pulse goes up
    lp += (ac - lp) * 0.3f;                // light smoothing
    float slope = lp - hist[n % 4];        // rise over the last 4 samples (40 ms)
    hist[n % 4] = lp;
    if (n < SETTLE) { env = 0; slopeEnv = 0; return 0; }
    float mag = lp > 0 ? lp : -lp;
    if (mag > env) env = mag; else env *= 0.995f;            // pulse size, ~2 s memory
    if (slope > slopeEnv) slopeEnv = slope; else slopeEnv *= 0.995f;
    if (slope < 0) armed = true;           // the pulse has turned down: ready for the next one
    // A beat = the steep rise at the start of each pulse. Breathing drifts the level but rises slowly,
    // and the small second bump of each pulse rises less than half as steeply, so neither counts.
    if (!armed || env < minAmp || slope < slopeEnv * 0.5f) return 0;
    if (lastBeat && n - lastBeat < REFRACTORY) return 0;
    armed = false;
    uint32_t gap = lastBeat ? n - lastBeat : 0;
    lastBeat = n;
    return gap;
  }
};

// Running average of the last few accepted beats, with the outlier rules from firmware v2.
struct HeartRate {
  static const uint8_t SLOTS = 6;
  int slots[SLOTS] = {0};
  uint8_t filled = 0, spot = 0, rejectRun = 0;
  int avg = 0;
  int minBpm = 40, maxBpm = 200;
  float maxJump = 0.30f;

  void reset() { filled = 0; spot = 0; avg = 0; rejectRun = 0; }

  void add(int bpm) {
    slots[spot] = bpm;
    spot = (spot + 1) % SLOTS;
    if (filled < SLOTS) filled++;
    long sum = 0;
    for (uint8_t i = 0; i < filled; i++) sum += slots[i];
    avg = (int)(sum / filled);
  }

  // gapMs: time between two beats. Returns true if the beat was used.
  bool beat(uint32_t gapMs) {
    if (gapMs == 0) return false;
    int bpm = (int)(60000UL / gapMs);
    if (bpm < minBpm || bpm > maxBpm) return false;
    if (filled >= 3 && abs(bpm - avg) > avg * maxJump) {
      // Probably a missed or extra beat; if it keeps happening the real rate changed, so start again.
      if (++rejectRun >= 4) { reset(); add(bpm); }
      return false;
    }
    rejectRun = 0;
    add(bpm);
    return true;
  }

  int value() const { return filled >= 2 ? avg : 0; }   // need at least 2 good beats
};
