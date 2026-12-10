"""Cross-dataset test: tune/train on one wrist dataset, test on the other people AND device.

Usage: python run_fall_cross_dataset.py <weda_50Hz_dir> <uma_dir> <out_dir>
"""
import json
import os
import sys

import numpy as np
from sklearn.ensemble import RandomForestClassifier

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fall_common as fc  # noqa: E402
import fall_methods as fm  # noqa: E402
from run_fall_benchmark import RF_KW, COST_FN, COST_FP, precompute_c, run_c_fast, score, peak_time  # noqa: E402


def feats(trials):
    X, y, owner, tdec = [], [], [], []
    for k, t in enumerate(trials):
        pk = int(np.argmax(fm.mag(t["acc_g"])))
        for i in fm.candidates(t):
            lab = 1 if (t["is_fall"] and abs(i - pk) <= t["fs"]) else (-1 if t["is_fall"] else 0)
            X.append(fm.window_features(t, i)); y.append(lab); owner.append(k); tdec.append(i / t["fs"] + fm.POST_S)
    return np.array(X), np.array(y), np.array(owner), np.array(tdec)


def rows(trials, alarm_lists):
    return [dict(is_fall=t["is_fall"], n_alarms=len(al), delay_s=(al[0] - peak_time(t)) if al else np.nan)
            for t, al in zip(trials, alarm_lists)]


def main(weda_root, uma_root, out):
    data = {"WEDA-Fall": fc.load_weda(weda_root), "UMA-Fall": fc.load_uma(uma_root)}
    hours = {k: sum(len(t["acc_g"]) / t["fs"] for t in v if not t["is_fall"]) / 3600 for k, v in data.items()}
    res = {}
    for src, dst in (("WEDA-Fall", "UMA-Fall"), ("UMA-Fall", "WEDA-Fall")):
        S, T = data[src], data[dst]
        # rule C: pick thresholds on the source, apply to the target
        pcs_s, pcs_t = precompute_c(S), precompute_c(T)
        best = None
        for p in fm.grid_params():
            fn = sum(1 for t, pc in zip(S, pcs_s) if t["is_fall"] and not run_c_fast(pc, p))
            fp = sum(1 for t, pc in zip(S, pcs_s) if not t["is_fall"] and run_c_fast(pc, p))
            c = COST_FN * fn + COST_FP * fp
            if best is None or c < best[0]:
                best = (c, p)
        al_c = [run_c_fast(pc, best[1]) for pc in pcs_t]
        # forest: train on the source, test on the target, 0.5 vote threshold
        Xs, ys, _, _ = feats(S); Xt, yt, ot, tdt = feats(T)
        m = RandomForestClassifier(**RF_KW).fit(Xs[ys >= 0], ys[ys >= 0])
        pt = m.predict_proba(Xt)[:, 1]
        al_d = [[] for _ in T]
        for k, p_, tt in zip(ot, pt, tdt):
            if p_ >= 0.5:
                al_d[k].append(float(tt))
        al_b = [fm.firmware_v2(t) for t in T]
        res[f"{src} -> {dst}"] = {
            "B_firmware_v2": score(rows(T, al_b), hours[dst]),
            "C_impact_still (source-tuned)": score(rows(T, al_c), hours[dst]) | {"params": best[1]},
            "D_random_forest (source-trained)": score(rows(T, al_d), hours[dst]),
        }
        for k, v in res[f"{src} -> {dst}"].items():
            print(f"{src}->{dst} {k:35s} sens {v['sensitivity']:.3f} spec {v['specificity']:.3f} F1 {v['f1']:.3f} FA/h {v['false_alarms_per_hour']:.1f}")
    with open(os.path.join(out, "fall_cross_dataset.json"), "w") as f:
        json.dump(res, f, indent=1, default=float)


if __name__ == "__main__":
    main(*sys.argv[1:4])
