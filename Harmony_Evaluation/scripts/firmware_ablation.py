"""Why does the firmware fall rule miss falls? One-change-at-a-time ablation.

Usage: python firmware_ablation.py <weda_50Hz_dir> <out_dir>
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fall_common as fc  # noqa: E402
import fall_methods as fm  # noqa: E402


def run(trials, p, adl_h):
    tp = fp = fa = 0
    nf = sum(t["is_fall"] for t in trials); nd = len(trials) - nf
    for t in trials:
        al = fm.firmware_v2(t, p)
        if t["is_fall"]:
            tp += bool(al)
        else:
            fp += bool(al); fa += len(al)
    return dict(sensitivity=tp / nf, specificity=1 - fp / nd, false_alarms_per_hour=fa / adl_h)


def main(root, out):
    trials = fc.load_weda(root)
    adl_h = sum(len(t["acc_g"]) / t["fs"] for t in trials if not t["is_fall"]) / 3600
    # 1. what the fall signals look like
    stats = dict(freefall=0, strict_still=0, mean_still=0, n=0)
    for t in trials:
        if not t["is_fall"]:
            continue
        a = fm.mag(t["acc_g"]); w = fm.mag(t["gyro_dps"]); fs = t["fs"]; i = int(np.argmax(a))
        pre = a[max(0, i - int(fs)):i]
        run_ = longest = 0
        for v in pre:
            run_ = run_ + 1 if v < 0.5 else 0; longest = max(longest, run_)
        stats["freefall"] += longest / fs >= 0.06
        s0, s1 = i + int(0.5 * fs), i + int(2.5 * fs)
        if s1 <= len(a):
            seg, segw = a[s0:s1], w[s0:s1]
            stats["strict_still"] += bool(np.all(np.abs(seg - 1) <= 0.3) and np.all(segw <= 40))
            stats["mean_still"] += bool(np.mean(np.abs(seg - 1)) <= 0.3 and np.mean(segw) <= 40)
        stats["n"] += 1
    rest = np.concatenate([fm.mag(t["gyro_dps"]) for t in trials if t["activity"] == "D04"])
    stats = {k: (v / stats["n"] if k != "n" else v) for k, v in stats.items()}
    stats["gyro_dps_median_D04_sitting"] = float(np.median(rest))
    # 2. ablation, one change at a time
    variants = {
        "firmware v2 as written": {},
        "no free-fall step (FREEFALL_G=1.01, MIN_MS=0)": dict(FREEFALL_G=1.01, FREEFALL_MIN_MS=0),
        "free fall < 0.7 g": dict(FREEFALL_G=0.7),
        "STILL_ACC_DEV_G 0.30 -> 0.60": dict(STILL_ACC_DEV_G=0.6),
        "STILL_GYRO_DPS 40 -> 120": dict(STILL_GYRO_DPS=120),
        "STILL_MS 2000 -> 1000": dict(STILL_MS=1000),
        "all three stillness changes": dict(STILL_ACC_DEV_G=0.6, STILL_GYRO_DPS=120, STILL_MS=1000),
        "no free fall + all stillness changes": dict(FREEFALL_G=1.01, FREEFALL_MIN_MS=0, STILL_ACC_DEV_G=0.6,
                                                     STILL_GYRO_DPS=120, STILL_MS=1000),
    }
    res = {}
    for name, ch in variants.items():
        p = dict(fm.FW); p.update(ch)
        res[name] = run(trials, p, adl_h)
        print(f"{name:45s} sens {res[name]['sensitivity']:.3f} spec {res[name]['specificity']:.3f} "
              f"FA/h {res[name]['false_alarms_per_hour']:.1f}")
    print(json.dumps(stats, indent=1))
    with open(os.path.join(out, "firmware_ablation.json"), "w") as f:
        json.dump(dict(signal_stats=stats, ablation=res), f, indent=1)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
