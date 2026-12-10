# Harmony firmware v2: what changed and how to test it

The old sketch 09 is saved in `_backup_before_v2/` (rename it back to `.ino` if you ever need it).

## Sketch 09 (all sensors), updated
- Heart rate reads **every** PPG sample, ignores beats outside 40–200 BPM and sudden jumps, and no longer starts too low.
- Motion is read 50×/s with a ±16 g range (was 10×/s, ±8 g).
- New JSON fields: `seq` (message number), `impact_count`, `sos_count`. These only go up, so a lost message can't hide an SOS. All old fields are unchanged.
- FSR press counts once: press above 2500, release below 2000.
- Sensors are re-checked every 10 s; a watchdog restarts the board if it freezes for 8 s.

**Test:** upload it and open Serial Monitor at 115200. Put your finger on the sensor. HR should settle in about 5–10 s and stay close to a phone/oximeter reading. Then press the FSR 3 times quickly: `sos_count` goes up by 1.

## Sketch 11: data logger (for the ML dataset)
Prints 25 CSV rows per second with a label you choose.
1. `pip install pyserial`
2. Close the Serial Monitor, then run `python tools/harmony_logger.py COM5` (use your port).
3. Type `rest` and Enter, sit still for 2 min; type `walk`, walk for 2 min; and so on.
4. Type `quit`. You get a file like `harmony_2026-12-04_17-30-00.csv`.

Suggested labels: `rest`, `walk`, `stairs`, `exercise`, `stress` (e.g. mental arithmetic task), `fall` (on a mattress), `sos`, `grip` (tense gripping).

## Sketch 12: fall detection (MPU6050 + motor only)
A fall = free fall, then a hard hit within 1 s, then lying still for 2 s. Only tested on a mattress!
**Test for the paper:** 20 "falls" onto a mattress and 20 normal moves (clap, jump, sit down hard, wave). Count `FALL` events in each group, which gives you a confusion matrix.

## Sketch 13: "Are you OK?" check (confidence-gated escalation)
Risk score 0–1 every second. 0.8 or more = alert right away. 0.5–0.8 = vibrate and ask "Are you OK?", one FSR press = OK, no press in 15 s = alert. Three quick presses = SOS alert.
It learns your resting HR and GSR during the first ~60 calm seconds.
**Test without sensors:** type `sim 0.65` (check-in), `sim 0.9` (direct alert), `stats` (counts).
The `event` lines count check-ins, "I'm OK" answers, and alerts. Those numbers go in the paper's confidence-gating section.

Tuning numbers are at the top of every sketch, under "tuning".
