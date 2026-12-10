# Harmony: results on public datasets (M1 falls, M2 stress, M3 confidence gate)

Generated 5 Dec 2026 by the scripts in `scripts/`. Every number below comes from
`results/*.json` and can be regenerated with the commands at the end. Nothing is
estimated or copied from other papers.

---

## 1. Data and protocol (for the Experimental Setup section)

**Fall data (wrist only).**
- **WEDA-Fall** [Marques & Moreno, 2023]: Fitbit Sense smartwatch. 25 people: 14 adults
  aged 20–46 performed 8 fall types onto a mattress plus 11 daily activities; 11
  adults aged 77–95 performed only safe daily activities. 969 recordings (350 falls,
  619 daily activities; 134.7 min of daily activity).
- **UMA-Fall** [Casilari et al., 2017], corrected version: TI SensorTag (MPU-9250) on the
  wrist, about 20 Hz. 19 people, 3 fall types and 12 daily activities. 746 recordings
  (208 falls, 538 daily activities; 132.8 min of daily activity).
- Together: **44 people, 1,715 recordings, 558 falls, 267.5 min of daily activity.**

Preprocessing: all signals were resampled to 50 Hz. The Fitbit delivers samples in
bursts (about 4 every 100 ms), so its timestamps are delivery times; its samples were
treated as evenly spaced over each recording (about 40 Hz). Gyroscopes in deg/s. The
Fitbit saturates near ±4 g per axis; UMA-Fall's 20 Hz rate blurs short impact peaks.
Harmony's MPU6050 (±16 g, 100 Hz) is better than both, so the results are a
conservative estimate of what the same algorithms can do on Harmony.

**Stress data.** **WESAD** [Schmidt et al., 2018], Empatica E4 wrist signals only:
pulse (BVP, 64 Hz, stands in for the MAX30102), skin conductance (EDA, 4 Hz, stands
in for the GSR sensor), acceleration (32 Hz, stands in for the MPU6050) and skin
temperature (not on Harmony; one comparison row only). 13 of the 15 participants
were used: the files for S2 and S3 were damaged in our copy of the archive. Task:
stress (Trier Social Stress Test) vs non-stress (baseline + amusement). 60 s windows
moved by 15 s; 1,770 windows, 531 of them stress.

**Evaluation.** Leave-one-subject-out (LOSO) throughout: for each person, everything
that is learned or tuned (thresholds, forest, probability calibration, gate
thresholds) is fitted on the other people only, then tested on that person. 95%
confidence intervals are Wilson intervals. For stress, metrics are averaged over
people (mean ± SD).

**Personal baseline (stress).** The first 5 minutes of each person's baseline (rest)
condition are used as a calibration period, the way sketch 13 learns a resting
level. Features are expressed as differences from that person's calm level. These
calibration windows are never used for testing.

**Cost rules.** Fall method tuning (M1): a missed fall counts as 2 false alarms
(as in Aderinola et al., 2025). Gate (M3): a missed event counts as 5 false alerts,
a needless "Are you OK?" check-in as 0.25, and a check-in for a real event (15 s
extra delay) as 0.2. A sensitivity analysis is given.

**Caveat for "false alarms per hour".** The daily activities in both datasets are
short scripted clips chosen to look like falls (jogging, hopping, clapping, hitting
a table, collapsing into a chair), done back to back. False alarms per hour of this
data are a stress test and are much higher than in ordinary daily wear. Real-wear
false-alarm rates must come from the pilot (M4).

---

## 2. Fall detection (M1)

Methods compared:
- **A.** Impact only, \|a\| > 2.5 g (the impact rule used in sketches 09 and 13)
- **B.** Free fall (< 0.5 g, ≥ 60 ms) → impact (> 2.5 g within 1 s) → still for 2 s
  (sketch 12, exactly as written)
- **C.** Impact → *average* stillness over 1.5 s, starting 0.5 s after impact; thresholds
  tuned on the training people
- **D.** Impact trigger (> 2 g) + Random Forest (30 trees, depth 8) on 20 features from
  2 s before to 3 s after the impact

A recording counts as detected if the method raised at least one alarm in it.
Delay = time from peak impact to the alarm.

### Table 2a. Both datasets pooled (44 people, LOSO)

| Method | Sensitivity % (95% CI) | Specificity % (95% CI) | Precision % | F1 | False alarms / h of fall-like activity | Delay (s) |
|---|---|---|---|---|---|---|
| A. Impact only (sketches 09/13) | 98.9 (97.7–99.5) | 53.8 (50.9–56.6) | 50.8 | 0.671 | 183.7 | 0.0 |
| B. Free fall → impact → still (sketch 12) | 3.4 (2.2–5.3) | 99.1 (98.4–99.5) | 65.5 | 0.065 | 2.2 | 3.1 |
| C. Impact → average stillness (tuned) | 85.1 (81.9–87.8) | 87.4 (85.3–89.2) | 76.5 | 0.806 | 33.4 | 2.0 |
| **D. Impact trigger + Random Forest** | **92.8 (90.4–94.7)** | **94.1 (92.6–95.3)** | **88.4** | **0.906** | **15.2** | 3.0 |

Counts (TP/FN/FP/TN recordings): B 19/539/10/1147, C 475/83/146/1011, D 518/40/68/1089.

### Table 2b. Each dataset on its own (LOSO within the dataset)

| Method | WEDA-Fall Sens / Spec % | WEDA-Fall F1 | UMA-Fall Sens / Spec % | UMA-Fall F1 |
|---|---|---|---|---|
| A. Impact only | 99.7 / 42.2 | 0.660 | 97.6 / 67.1 | 0.690 |
| B. Sketch 12 rule | 2.0 / 98.4 | 0.038 | 5.8 / 100.0 | 0.109 |
| C. Average stillness (tuned) | 88.3 / 84.5 | 0.819 | 87.5 / 89.4 | 0.814 |
| D. Random Forest | 90.3 / 93.5 | 0.895 | 94.7 / 96.7 | 0.931 |

WEDA-Fall false alarms per hour: A 220.9, B 4.5, C 43.2, D 17.8. UMA-Fall: A 145.9,
B 0.0, C 26.2, D 8.1. 95% CIs for WEDA-Fall D: sensitivity 86.7–93.0, specificity
91.3–95.2; UMA-Fall D: 90.8–97.0 and 94.8–97.9.

Older adults (WEDA-Fall, 77–95 years, daily activities only, specificity): A 50.3%,
B 98.7%, C 84.1%, D 98.1%.

### Table 2c. Cross-dataset test (train/tune on one dataset, test on the other)

This is the hardest and most honest test: different people, different watch,
different sampling rate.

| Trained on → tested on | Method | Sensitivity % | Specificity % | F1 | False alarms / h |
|---|---|---|---|---|---|
| WEDA-Fall → UMA-Fall | B. Sketch 12 rule (no training) | 5.8 | 100.0 | 0.109 | 0.0 |
| | C. Average stillness | 79.8 | 92.8 | 0.804 | 18.1 |
| | D. Random Forest | 85.1 | 98.0 | 0.894 | 5.4 |
| UMA-Fall → WEDA-Fall | B. Sketch 12 rule (no training) | 2.0 | 98.4 | 0.038 | 4.5 |
| | C. Average stillness | 92.0 | 76.1 | 0.785 | 69.5 |
| | D. Random Forest | 91.4 | 81.1 | 0.813 | 52.6 |

The forest loses most of its specificity when moved to WEDA-Fall, whose daily
activities include harder cases (hitting a table, jogging, collapsing into a chair).
Training on several datasets, and later on Harmony's own data, is what fixes this;
the device model below is trained on both.

### Why the sketch-12 rule misses falls (WEDA-Fall, one change at a time)

| Change to sketch 12 | Sensitivity % | Specificity % | False alarms / h |
|---|---|---|---|
| As written | 2.0 | 98.4 | 4.5 |
| No free-fall step | 11.1 | 97.3 | 7.6 |
| Free fall below 0.7 g instead of 0.5 g | 6.0 | 97.6 | 6.7 |
| Stillness band 0.30 → 0.60 g | 2.0 | 98.4 | 4.5 |
| Stillness rotation 40 → 120 °/s | 10.3 | 97.9 | 5.8 |
| Stillness time 2.0 → 1.0 s | 2.6 | 97.1 | 8.0 |
| All three stillness changes | 16.3 | 94.8 | 14.7 |
| No free fall + all three stillness changes | 38.6 | 88.7 | 32.1 |

Measured on the 350 WEDA-Fall falls: a free fall below 0.5 g for ≥ 60 ms appeared in
the second before impact in only 30% of falls. The "every sample still for 2 s" test
passed in only 0.9% of falls, while the same limits applied to the 2-second
*average* passed in 39%. After landing, the arm keeps making small movements, so a
sample-by-sample test almost always fails.

Most important forest features (pooled model): rotation 1.5–3 s after impact (0.25),
movement 1.5–3 s after impact (0.12), change of wrist orientation (0.10), peak
acceleration (0.08), impact energy (0.07). Tuned rule C (chosen in 42 of 44 folds):
impact > 3.5 g, no free-fall step, mean \|\|a\| − 1 g\| < 0.35 g and mean rotation
< 100 °/s over 1.5 s.

**Suggested text:** "A three-stage threshold rule (free fall, impact, stillness)
detected only 3.4% of 558 wrist falls from two public datasets, because the wrist
rarely shows a clean free-fall phase and almost never stays still sample-by-sample
after landing. An impact trigger followed by a 30-tree Random Forest reached 92.8%
sensitivity and 94.1% specificity (F1 = 0.906) in leave-one-subject-out evaluation
over 44 people, and 85.1% sensitivity at 98.0% specificity when trained on WEDA-Fall
and tested on the unseen UMA-Fall dataset."

---

## 3. Stress detection (M2, WESAD wrist, 13 people, LOSO)

| Model (features) | Balanced accuracy | Macro-F1 | AUROC |
|---|---|---|---|
| Harmony's current formula, 0.4 × HR rise + 0.3 × GSR rise, alert at 0.5 | 0.657 ± 0.183 | 0.616 ± 0.217 | 0.992 ± 0.020 |
| Same formula, alert level chosen on other people (≈ 0.22) | 0.949 ± 0.078 | 0.943 ± 0.083 | (same ranking) |
| RF: HRV only (PPG) | 0.885 ± 0.111 | 0.873 ± 0.123 | 0.959 ± 0.068 |
| RF: EDA only (GSR) | 0.817 ± 0.127 | 0.791 ± 0.164 | 0.922 ± 0.110 |
| RF: HRV + EDA | 0.843 ± 0.160 | 0.814 ± 0.219 | 0.983 ± 0.032 |
| RF: HRV + EDA + motion | 0.841 ± 0.154 | 0.815 ± 0.213 | 0.978 ± 0.057 |
| RF: HRV only, personal baseline | 0.876 ± 0.092 | 0.867 ± 0.094 | 0.948 ± 0.059 |
| RF: EDA only, personal baseline | 0.892 ± 0.129 | 0.880 ± 0.138 | 0.959 ± 0.104 |
| **RF: HRV + EDA + motion, personal baseline (Harmony model)** | **0.972 ± 0.037** | **0.971 ± 0.043** | **0.997 ± 0.008** |
| Logistic regression: HRV + EDA + motion, personal baseline | 0.952 ± 0.042 | 0.951 ± 0.038 | 0.993 ± 0.010 |
| RF: HRV + EDA + motion + skin temperature (E4 only, not on Harmony) | 0.858 ± 0.170 | 0.826 ± 0.230 | 0.983 ± 0.042 |

HRV features: mean heart rate, mean beat interval, SDNN, RMSSD, pNN50, interval
variation, share of clean beats. EDA features: level, spread, slope, range, quick
peaks per minute, mean peak size. Motion: mean and spread of acceleration.

Findings to state:
- The **personal baseline** is the single biggest improvement: balanced accuracy
  rose from 0.841 to 0.972 for the same features (Wilcoxon signed-rank over the 13
  people, p = 0.005), and the spread between people fell from ±0.154 to ±0.037.
- Harmony's hand-set formula already ranks stress well within a person (AUROC
  0.992) but its 0.5 alert level is too high: it reached only 0.657 balanced
  accuracy. Lowered to about 0.22 from data, it reached 0.949. The forest adds about
  2 points and halves the between-person spread.
- Without a personal baseline, adding EDA to HRV did not help (0.843 vs 0.885),
  because skin-conductance levels differ a lot between people; with the baseline it
  did (0.972).
- Most important features: EDA range (0.19), EDA peaks per minute (0.18), mean beat
  interval (0.14), EDA level (0.14), EDA spread (0.11), heart rate (0.10). Time-domain
  HRV (SDNN, RMSSD, pNN50) contributed little in 60 s windows.

For comparison only (different setups, not re-run here): published wrist-only WESAD
baselines without personal calibration are about 88% for a Random Forest on EDA,
pulse and temperature, and about 91.5–94.5% with better preprocessing [Ninh et al., 2022].

Limitations: WESAD stress is one lab protocol (public speaking + mental arithmetic)
in 13 young adults; E4 sensors differ from the MAX30102 and Grove GSR; the
personal-baseline result assumes a calm 5-minute calibration at setup. A model
trained on E4 data must be re-checked on Harmony's own pilot data (M4).

**Suggested text:** "On WESAD wrist signals with leave-one-subject-out evaluation,
a 30-tree Random Forest on HRV, skin-conductance and motion features, expressed
relative to a 5-minute personal resting baseline, reached a balanced accuracy of
0.972 ± 0.037 and an AUROC of 0.997, compared with 0.841 without the personal
baseline and 0.657 for the original hand-weighted formula at its default threshold."

---

## 4. Confidence calibration and the gate (M3)

### Table 4a. Calibration (LOSO, Platt and isotonic maps fitted on the other people)

| Model | Score | ECE | Brier |
|---|---|---|---|
| Fall forest (44 people, 2,204 impacts, 545 falls) | Raw tree votes | 0.038 | 0.035 |
| | **Platt scaling** | **0.010** | **0.031** |
| | Isotonic | 0.013 | 0.032 |
| Stress forest (13 people, 1,549 windows, 531 stress) | Raw tree votes | 0.049 | 0.029 |
| | **Platt scaling** | **0.025** | **0.026** |
| | Isotonic | 0.033 | 0.026 |

The score is the share of the 30 trees that vote yes, which is exactly what the
exported C code returns. Firmware constants (fitted on all data), with v clipped to
[0.0001, 0.9999]:
- Fall: `p = 1 / (1 + exp(-(1.416 * ln(v/(1-v)) - 0.636)))`
- Stress: `p = 1 / (1 + exp(-(1.993 * ln(v/(1-v)) + 0.092)))`

Figures: `results/fig_gate_fall_both.png` and `results/fig_gate_stress.png`
((a) reliability diagram before/after, (b) risk–coverage curve).

### Table 4b. Fall gate vs fixed thresholds (44 people, LOSO, each impact is one decision)

"Caught" = led to an alert directly or after an unanswered 15 s check-in.

| Gate on calibrated p | Falls caught % | Falls alerted directly % | Falls missed | False emergency alerts / h | Needless check-ins / h |
|---|---|---|---|---|---|
| Alert if p ≥ 0.5, no check-in | 89.5 | 89.5 | 57 | 7.2 | 0 |
| Alert if p ≥ 0.70, no check-in | 82.9 | 82.9 | 93 | 4.7 | 0 |
| Ask 0.50–0.80, alert ≥ 0.80 (sketch 13 values) | 89.5 | 77.4 | 57 | 2.9 | 4.3 |
| Ask 0.20–0.70, alert ≥ 0.70 | 95.8 | 82.9 | 23 | 4.7 | 15.9 |
| **Thresholds chosen on the other people (median ask ≥ 0.05, alert ≥ 0.75)** | **99.3** | **81.3** | **4** | **5.6** | **59.2** |

Cost sensitivity (thresholds chosen on all data):

| Missed fall cost | Check-in cost | Ask from | Alert from | Falls caught % | False alerts / h | Check-ins / h |
|---|---|---|---|---|---|---|
| 2 | 0.25 | 0.20 | 0.75 | 95.8 | 3.4 | 17.3 |
| 2 | 0.50 | 0.25 | 0.65 | 94.9 | 5.2 | 10.5 |
| 5 | 0.25 (default) | 0.05 | 0.75 | 99.3 | 3.4 | 61.5 |
| 5 | 0.50 | 0.15 | 0.65 | 96.5 | 5.2 | 23.1 |
| 10 | 0.50 | 0.05 | 0.65 | 99.3 | 5.2 | 59.7 |

Across all costs tried, the alert line stays between **0.65 and 0.75**, so the
paper's 0.70 sits in the data-supported range. The ask line depends mostly on how
much a needless check-in is assumed to annoy the user (0.05–0.25), which the pilot
should measure.

**Suggested text:** "Compared with a single 0.5 threshold, the calibrated
three-way gate raised the share of falls that reached an alert from 89.5% to 99.3%
and lowered direct false emergency alerts from 7.2 to 5.6 per hour of fall-like
activity, by routing uncertain events to a check-in. Across a range of cost
assumptions the data placed the alert threshold between 0.65 and 0.75."

### Table 4c. Stress gate (13 people, LOSO; % of 1,549 windows)

| Gate on calibrated p | Stress windows caught % | Alerted directly % | False alerts (% of non-stress windows) | Check-ins (% of non-stress windows) |
|---|---|---|---|---|
| Alert if p ≥ 0.5 | 96.2 | 96.2 | 2.6 | 0 |
| Alert if p ≥ 0.70 | 92.8 | 92.8 | 2.3 | 0 |
| Ask 0.50–0.80, alert ≥ 0.80 | 96.2 | 89.3 | 2.2 | 0.4 |
| Ask 0.20–0.70, alert ≥ 0.70 | 98.7 | 92.8 | 2.3 | 2.7 |
| Chosen on other people (median ask ≥ 0.05, alert ≥ 0.60) | 99.2 | 94.4 | 2.8 | 6.8 |

For stress, an "alert" means a wellness prompt from the companion, not an emergency
call, so these costs are less critical than for falls.

What this does not yet show: how many check-ins real users cancel and how long they
take. That needs the pilot (M4). The tables assume that a user who cannot answer is
escalated after 15 s, as sketch 13 does.

---

## 5. On-device models (emlearn 0.23 → plain C, no dynamic memory)

| Item | Fall model | Stress model |
|---|---|---|
| Trained on | WEDA-Fall + UMA-Fall (44 people) | WESAD wrist (13 people) |
| Trees / max depth / nodes | 30 / 8 / 3,300 | 30 / 8 / 1,224 |
| Features | 20 (5 s of accel + gyro around an impact) | 15 (60 s of PPG, GSR, accel, minus personal baseline) |
| File | `results/harmony_fall_model.h` | `results/harmony_stress_model.h` |
| Compiled size (gcc -Os, x86-64 host) | 26.6 KB | 9.7 KB |
| C output vs Python (majority vote) | 100% identical | 100% identical |
| Flash, RAM, µs per prediction on the ESP32-C3 | **measure on the board** | **measure on the board** |

The C code uses majority voting; scikit-learn averages tree probabilities, which
differs on 0.5% (fall) and 0.1% (stress) of inputs. All gate numbers above use the
vote share, as on the device.

---

## 6. Limitations to state

- Falls are simulated by young adults onto mattresses; older adults did not fall.
- Both fall datasets' sensors are weaker than Harmony's (±4 g Fitbit, 20 Hz SensorTag).
  Thresholds and the forest should be re-checked on Harmony's own recordings.
- Daily activities are short scripted clips, so false alarms per hour are far above
  what normal wear would give; measure real-wear rates in the pilot.
- Cross-dataset specificity drops (to 81% on WEDA-Fall), as reported by others
  (Fula & Moreno, 2024).
- Stress: one lab protocol, 13 people, E4 sensors, and 2 of 15 WESAD participants
  missing in this run.

## Reproduce

```
python scripts/run_fall_benchmark.py <weda>/dataset/50Hz results weda
python scripts/run_fall_benchmark.py <uma_dir> results uma
python scripts/run_fall_benchmark.py <weda>/dataset/50Hz,<uma_dir> results both
python scripts/run_fall_cross_dataset.py <weda>/dataset/50Hz <uma_dir> results
python scripts/firmware_ablation.py <weda>/dataset/50Hz results
python3 scripts/wesad_extract.py WESAD.zip data/wesad_wrist tmp      # numpy only
python scripts/run_stress_wesad.py data/wesad_wrist results
python scripts/run_gate_calibration.py results/fall_both_rf_oof.npz fall_both 4.4583 results
python scripts/run_gate_calibration.py results/stress_rf_oof.npz stress 4.2417 results
python scripts/export_emlearn.py results/fall_both_rf_final.pkl results/fall_both_rf_oof.npz harmony_fall results
python scripts/export_emlearn.py results/stress_rf_final.pkl results/stress_features_all.npz harmony_stress results
python scripts/make_figures.py results fall_both
python scripts/make_figures.py results stress
```
Python 3.13, scikit-learn 1.9.1, numpy, scipy, pandas, matplotlib, emlearn 0.23.2.
Datasets: WEDA-Fall (github.com/joaojtmarques/WEDA-FALL), UMA-Fall (figshare 4214283),
WESAD (Uni Siegen). None needs registration.
