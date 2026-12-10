"""Fall detectors compared in the benchmark.

A  impact_only      : alarm when |a| > 2.5 g (the impact rule used in sketches 09/13)
B  firmware_v2      : exact port of 12_Fall_Detection.ino (free fall -> impact -> still)
C  impact_still     : improved rule, no free-fall step, stillness judged on window
                      averages; thresholds tuned on training subjects only
D  random_forest    : impact trigger (> 2 g) + small Random Forest on 20 window features
"""
import itertools

import numpy as np


def mag(x):
    return np.linalg.norm(x, axis=1)


# ---------------------------------------------------------------- A
def impact_only(trial, impact_g=2.5):
    a = mag(trial["acc_g"])
    idx = np.flatnonzero(a > impact_g)
    return [i / trial["fs"] for i in idx[:1]]  # first alarm time (s); one alarm per trial is enough here


def impact_only_events(trial, impact_g=2.5, refractory_s=5.0):
    """All alarms with a refractory period (for false alarms per hour)."""
    a = mag(trial["acc_g"]); fs = trial["fs"]
    out, last = [], -1e9
    for i in np.flatnonzero(a > impact_g):
        if i / fs - last >= refractory_s:
            out.append(i / fs); last = i / fs
    return out


# ---------------------------------------------------------------- B
FW = dict(FREEFALL_G=0.5, FREEFALL_MIN_MS=60, IMPACT_G=2.5, IMPACT_WINDOW_MS=1000,
          SETTLE_MS=500, STILL_MS=2000, STILL_ACC_DEV_G=0.30, STILL_GYRO_DPS=40.0)


def firmware_v2(trial, p=FW, return_log=False):
    """Line-by-line port of the state machine in 12_Fall_Detection.ino.

    The firmware reads the sensor every 10 ms; here every sample (20 ms at 50 Hz)
    is one loop() call, and millis() is the sample time.
    """
    a = mag(trial["acc_g"]); w = mag(trial["gyro_dps"]); fs = trial["fs"]
    WATCHING, FREE_FALL, WAIT_IMPACT, SETTLING, CHECK_STILL = range(5)
    state, start = WATCHING, 0.0
    alarms, log = [], []
    for i in range(len(a)):
        now = 1000.0 * i / fs
        acc, gyro = a[i], w[i]
        in_state = now - start
        if state == WATCHING:
            if acc < p["FREEFALL_G"]:
                state, start = FREE_FALL, now
        elif state == FREE_FALL:
            if acc >= p["FREEFALL_G"]:
                if in_state >= p["FREEFALL_MIN_MS"]:
                    state, start = WAIT_IMPACT, now
                else:
                    state, start = WATCHING, now
        elif state == WAIT_IMPACT:
            if acc > p["IMPACT_G"]:
                state, start = SETTLING, now
            elif in_state > p["IMPACT_WINDOW_MS"]:
                log.append("freefall_no_impact"); state, start = WATCHING, now
        elif state == SETTLING:
            if in_state >= p["SETTLE_MS"]:
                state, start = CHECK_STILL, now
        elif state == CHECK_STILL:
            if abs(acc - 1.0) > p["STILL_ACC_DEV_G"] or gyro > p["STILL_GYRO_DPS"]:
                log.append("impact_but_moving"); state, start = WATCHING, now
            elif in_state >= p["STILL_MS"]:
                alarms.append(now / 1000.0); log.append("FALL"); state, start = WATCHING, now
    if return_log:
        return alarms, log, state
    return alarms


# ---------------------------------------------------------------- C
C_GRID = dict(impact_g=[2.0, 2.5, 3.0, 3.5],
              still_dev_g=[0.15, 0.25, 0.35, 0.5],
              still_gyro_dps=[30, 60, 100],
              still_s=[1.0, 1.5],
              ff_g=[1.01, 0.8, 0.6])  # 1.01 = no free-fall requirement
C_DEFAULT = dict(impact_g=2.5, still_dev_g=0.25, still_gyro_dps=60, still_s=1.5, ff_g=1.01)
SETTLE_S = 0.5


def impact_still(trial, p=C_DEFAULT, refractory_s=5.0):
    """Impact, then the AVERAGE movement over a short window must be small.

    The firmware's rule aborts on a single noisy sample; averaging is more robust
    to small arm twitches while lying on the floor.
    """
    a = mag(trial["acc_g"]); w = mag(trial["gyro_dps"]); fs = trial["fs"]
    n = len(a); settle = int(SETTLE_S * fs); win = int(p["still_s"] * fs); pre = int(1.0 * fs)
    alarms, last = [], -1e9
    i = 0
    while i < n:
        if a[i] > p["impact_g"] and i / fs - last >= refractory_s:
            # optional free fall: minimum |a| in the second before the impact
            lo = max(0, i - pre)
            ff_ok = a[lo:i + 1].min() < p["ff_g"] if p["ff_g"] <= 1.0 else True
            s0, s1 = i + settle, i + settle + win
            if ff_ok and s1 <= n:
                dev = np.mean(np.abs(a[s0:s1] - 1.0)); gy = np.mean(w[s0:s1])
                if dev < p["still_dev_g"] and gy < p["still_gyro_dps"]:
                    alarms.append(s1 / fs); last = i / fs
                    i = s1; continue
        i += 1
    return alarms


def grid_params():
    keys = list(C_GRID)
    for vals in itertools.product(*[C_GRID[k] for k in keys]):
        yield dict(zip(keys, vals))


# ---------------------------------------------------------------- D
TRIGGER_G = 2.0
PRE_S, POST_S = 2.0, 3.0
FEATURES = ["peak_g", "pre_min_g", "freefall_s", "pre_mean_g", "pre_std_g", "pre_gyro_mean",
            "impact_gyro_max", "impact_width_s", "jerk_max", "energy_1s",
            "post_dev_mean", "post_std_g", "post_max_g", "post_min_g", "post_gyro_mean",
            "post_gyro_max", "orient_change_deg", "late_dev_mean", "late_gyro_mean", "n_peaks_2g"]


def _seg(x, i0, i1):
    i0 = max(0, i0); i1 = min(len(x), i1)
    return x[i0:i1] if i1 > i0 else x[max(0, min(len(x) - 1, i0)):max(0, min(len(x) - 1, i0)) + 1]


def candidates(trial, trigger_g=TRIGGER_G, refractory_s=2.0):
    """Peak index of each impact above trigger_g (local maximum within +-0.5 s)."""
    a = mag(trial["acc_g"]); fs = trial["fs"]; h = int(0.5 * fs)
    out, last = [], -10 ** 9
    for i in np.flatnonzero(a > trigger_g):
        if i - last < refractory_s * fs:
            continue
        j = i + int(np.argmax(a[i:i + h]))
        out.append(j); last = j
    return out


def window_features(trial, i):
    A = trial["acc_g"]; a = mag(A); w = mag(trial["gyro_dps"]); fs = trial["fs"]
    s = lambda t: int(round(t * fs))
    pre = _seg(a, i - s(1.0), i)
    ff = (pre < 0.6).sum() / fs
    pre_rest = _seg(a, i - s(2.0), i - s(0.5))
    post = _seg(a, i + s(0.5), i + s(POST_S))
    postw = _seg(w, i + s(0.5), i + s(POST_S))
    late = _seg(a, i + s(1.5), i + s(POST_S))
    latew = _seg(w, i + s(1.5), i + s(POST_S))
    around = _seg(a, i - s(0.5), i + s(0.5))
    v0 = _seg(A, i - s(2.0), i - s(1.0)).mean(axis=0)
    v1 = _seg(A, i + s(1.5), i + s(POST_S)).mean(axis=0)
    cosang = np.dot(v0, v1) / (np.linalg.norm(v0) * np.linalg.norm(v1) + 1e-9)
    return np.array([
        a[i], pre.min(), ff, pre_rest.mean(), pre_rest.std(), _seg(w, i - s(2.0), i - s(0.5)).mean(),
        _seg(w, i - s(1.0), i + s(0.5)).max(), (around > 2.0).sum() / fs,
        np.abs(np.diff(around)).max() * fs if len(around) > 1 else 0.0,
        np.sum((_seg(a, i - s(1.0), i + s(1.0)) - 1.0) ** 2) / fs,
        np.mean(np.abs(post - 1.0)), post.std(), post.max(), post.min(), postw.mean(), postw.max(),
        np.degrees(np.arccos(np.clip(cosang, -1, 1))), np.mean(np.abs(late - 1.0)), latew.mean(),
        float(len([1 for k in range(1, len(around) - 1) if around[k] > 2 and around[k] >= around[k - 1] and around[k] > around[k + 1]])),
    ], dtype=float)
