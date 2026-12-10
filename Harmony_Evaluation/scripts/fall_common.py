"""Shared code for the Harmony fall-detection benchmark.

Loads wrist fall datasets into one format: a list of trials, each with
  subject (str), activity code (str), is_fall (bool), fs (Hz),
  acc_g  (N x 3, in g), gyro_dps (N x 3, deg/s) on a uniform time grid.
"""
import glob
import os
import re

import numpy as np
import pandas as pd

FS = 50.0  # common sampling rate for all methods (Hz)
G = 9.80665


def _uniform(t, x, fs, batched=False):
    """Resample samples onto a uniform grid.

    batched=True: the timestamps are delivery times, not sample times (the Fitbit
    sends ~4 samples every ~100 ms). Then the samples are taken as evenly spaced
    over the recording, which is what the sensor actually did.
    """
    t = np.asarray(t, float)
    if batched:
        t = np.linspace(t.min(), t.max(), len(t))
    order = np.argsort(t, kind="stable")
    t, x = t[order], np.asarray(x, float)[order]
    keep = np.concatenate([[True], np.diff(t) > 0])
    t, x = t[keep], x[keep]
    grid = np.arange(t[0], t[-1], 1.0 / fs)
    return grid, np.column_stack([np.interp(grid, t, x[:, k]) for k in range(x.shape[1])])


def load_weda(root, fs=FS):
    """WEDA-FALL (Marques & Moreno 2023), Fitbit Sense on the wrist.

    root = .../weda-fall/dataset/50Hz. Accelerometer in m/s^2, gyroscope in rad/s.
    """
    trials = []
    for acc_path in sorted(glob.glob(os.path.join(root, "*", "U*_R*_accel.csv"))):
        act = os.path.basename(os.path.dirname(acc_path))
        m = re.match(r"(U\d+)_(R\d+)_accel\.csv$", os.path.basename(acc_path))
        if m is None:  # skip *_vertical_accel.csv
            continue
        subj, rep = m.group(1), m.group(2)
        gyr_path = acc_path.replace("_accel.csv", "_gyro.csv")
        a = pd.read_csv(acc_path).values
        g = pd.read_csv(gyr_path).values
        if len(a) < 20 or len(g) < 20:
            continue
        ta, A = _uniform(a[:, 0], a[:, 1:4] / G, fs, batched=True)
        tg, W = _uniform(g[:, 0], np.degrees(g[:, 1:4]), fs, batched=True)
        # put the gyro on the accelerometer's grid
        W = np.column_stack([np.interp(ta, tg, W[:, k]) for k in range(3)])
        trials.append(dict(dataset="WEDA-Fall", subject=subj, rep=rep, activity=act,
                           is_fall=act.startswith("F"), fs=fs, acc_g=A, gyro_dps=W,
                           elderly=int(subj[1:]) >= 21))
    return trials


def summary(trials):
    df = pd.DataFrame([dict(subject=t["subject"], activity=t["activity"], fall=t["is_fall"],
                            elderly=t.get("elderly", False),
                            dur_s=len(t["acc_g"]) / t["fs"]) for t in trials])
    return df


def load_uma(root, fs=FS):
    """UMA-Fall (Casilari et al. 2017), SensorTag on the wrist (about 20 Hz).

    The wrist sensor's ID differs between files, so it is read from each header.
    Accelerometer in g, gyroscope in deg/s. Timestamps in ms.
    """
    trials = []
    for path in sorted(glob.glob(os.path.join(root, "**", "UMAFall_Subject_*.csv"), recursive=True)):
        m = re.match(r"UMAFall_Subject_(\d+)_(ADL|Fall)_([A-Za-z_]+?)_(\d+)_\d{4}-", os.path.basename(path))
        if m is None:
            continue
        subj, kind, act = "UMA" + m.group(1), m.group(2), m.group(3)
        wrist_id, rows = None, []
        with open(path, encoding="latin-1") as f:
            for line in f:
                s = line.strip()
                if s.startswith("%"):
                    parts = [p.strip() for p in s.lstrip("%").split(";")]
                    if len(parts) >= 3 and parts[2].upper() == "WRIST":
                        wrist_id = int(parts[1])
                    continue
                if not s:
                    continue
                p = s.split(";")
                if len(p) >= 7 and wrist_id is not None and p[6].strip() == str(wrist_id):
                    rows.append((float(p[0]), float(p[2]), float(p[3]), float(p[4]), int(p[5])))
        if wrist_id is None or not rows:
            continue
        r = np.array(rows)
        acc, gyr = r[r[:, 4] == 0], r[r[:, 4] == 1]
        if len(acc) < 20 or len(gyr) < 20:
            continue
        ta, A = _uniform(acc[:, 0] / 1000.0, acc[:, 1:4], fs)
        tg, W = _uniform(gyr[:, 0] / 1000.0, gyr[:, 1:4], fs)
        W = np.column_stack([np.interp(ta, tg, W[:, k]) for k in range(3)])
        trials.append(dict(dataset="UMA-Fall", subject=subj, rep=m.group(4), activity=act,
                           is_fall=(kind == "Fall"), fs=fs, acc_g=A, gyro_dps=W, elderly=False))
    return trials
