"""M1: Harmony fall-detection benchmark on public wrist data.

Usage:  python run_fall_benchmark.py <weda_50Hz_dir> <out_dir> [weda|uma]

Every method is scored with leave-one-subject-out (LOSO): anything that is
learned or tuned (method C thresholds, method D forest and its threshold) sees
only the other subjects. Fixed rules (A, B) need no training.
"""
import json
import os
import sys
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import GroupKFold

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fall_common as fc  # noqa: E402
import fall_methods as fm  # noqa: E402

COST_FN = 2.0   # a missed fall costs two false alarms (Aderinola et al. 2025)
COST_FP = 1.0
RNG = 0
RF_KW = dict(n_estimators=30, max_depth=8, min_samples_leaf=3, class_weight="balanced", random_state=RNG, n_jobs=-1)


def wilson(k, n, z=1.96):
    if n == 0:
        return (np.nan, np.nan)
    p = k / n; d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d; h = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (c - h, c + h)


def score(rows, adl_hours):
    """rows: list of dict(is_fall, n_alarms, delay_s)."""
    df = pd.DataFrame(rows)
    f, d = df[df.is_fall], df[~df.is_fall]
    tp = int((f.n_alarms > 0).sum()); fn = len(f) - tp
    fp_trials = int((d.n_alarms > 0).sum()); tn = len(d) - fp_trials
    sens, spec = tp / len(f), tn / len(d)
    prec = tp / (tp + fp_trials) if tp + fp_trials else 0.0
    f1 = 2 * prec * sens / (prec + sens) if prec + sens else 0.0
    fa_h = d.n_alarms.sum() / adl_hours
    delays = f.delay_s[(f.n_alarms > 0)].dropna()
    return dict(sensitivity=sens, sens_ci=wilson(tp, len(f)), specificity=spec, spec_ci=wilson(tn, len(d)),
                precision=prec, f1=f1, false_alarms_per_hour=fa_h, total_false_alarms=int(d.n_alarms.sum()),
                tp=tp, fn=fn, fp_trials=fp_trials, tn=tn,
                median_delay_s=float(delays.median()) if len(delays) else np.nan,
                cost=COST_FN * fn + COST_FP * fp_trials)


def peak_time(t):
    return float(np.argmax(fm.mag(t["acc_g"])) / t["fs"])


# --------------------------------------------- fast vectorised version of method C
def precompute_c(trials):
    """For every trial, impact_g and still_s: per-sample arrays used by the grid search."""
    out = []
    for t in trials:
        a = fm.mag(t["acc_g"]); w = fm.mag(t["gyro_dps"]); fs = t["fs"]; n = len(a)
        settle = int(fm.SETTLE_S * fs); pre = int(1.0 * fs)
        # min of |a| over the previous second (inclusive)
        premin = np.array([a[max(0, i - pre):i + 1].min() for i in range(n)])
        cs_dev = np.concatenate([[0], np.cumsum(np.abs(a - 1.0))]); cs_w = np.concatenate([[0], np.cumsum(w)])
        per = {}
        for still_s in fm.C_GRID["still_s"]:
            win = int(still_s * fs)
            idx = np.arange(n); s0 = idx + settle; s1 = s0 + win; ok = s1 <= n
            dev = np.full(n, np.inf); gy = np.full(n, np.inf)
            dev[ok] = (cs_dev[s1[ok]] - cs_dev[s0[ok]]) / win; gy[ok] = (cs_w[s1[ok]] - cs_w[s0[ok]]) / win
            per[still_s] = (dev, gy, s1 / fs)
        out.append(dict(a=a, premin=premin, per=per, fs=fs))
    return out


def run_c_fast(pc, p, refractory_s=5.0):
    dev, gy, tdec = pc["per"][p["still_s"]]
    hit = (pc["a"] > p["impact_g"]) & (dev < p["still_dev_g"]) & (gy < p["still_gyro_dps"])
    if p["ff_g"] <= 1.0:
        hit &= pc["premin"] < p["ff_g"]
    alarms, last_imp, i_list = [], -1e9, np.flatnonzero(hit)
    last_dec = -1e9
    for i in i_list:
        ti = i / pc["fs"]
        if ti - last_imp >= refractory_s and ti >= last_dec:
            alarms.append(float(tdec[i])); last_imp = ti; last_dec = tdec[i]
    return alarms


def main(root, out_dir, dataset="weda"):
    """dataset: weda | uma | both (root = "<weda_50Hz_dir>,<uma_dir>" for both)"""
    t0 = time.time()
    if dataset == "both":
        r1, r2 = root.split(",")
        trials = fc.load_weda(r1) + fc.load_uma(r2)
    else:
        trials = fc.load_weda(root) if dataset == "weda" else fc.load_uma(root)
    tag = "fall" if dataset == "weda" else f"fall_{dataset}"
    summ = fc.summary(trials)
    subjects = np.array([t["subject"] for t in trials])
    is_fall = np.array([t["is_fall"] for t in trials])
    adl_hours = summ[~summ.fall].dur_s.sum() / 3600.0
    print(f"loaded {len(trials)} trials, {is_fall.sum()} falls, {len(set(subjects))} subjects, "
          f"ADL time {adl_hours * 60:.1f} min, {time.time() - t0:.0f}s")
    peaks = [peak_time(t) for t in trials]
    results, per_trial = {}, {}

    def rows_from(alarm_lists):
        rows = []
        for t, al, pk in zip(trials, alarm_lists, peaks):
            rows.append(dict(is_fall=t["is_fall"], n_alarms=len(al), delay_s=(al[0] - pk) if al else np.nan))
        return rows

    # A. impact only
    al_a = [fm.impact_only_events(t) for t in trials]
    results["A_impact_only_2.5g"] = score(rows_from(al_a), adl_hours); per_trial["A"] = al_a
    # B. firmware v2 state machine
    al_b, why_b = [], []
    for t in trials:
        al, log, _ = fm.firmware_v2(t, return_log=True)
        al_b.append(al); why_b.append(log)
    results["B_firmware_v2"] = score(rows_from(al_b), adl_hours); per_trial["B"] = al_b
    # why did firmware miss falls?
    miss_reason = {"no_freefall_or_impact": 0, "impact_but_moving": 0, "freefall_no_impact": 0}
    for t, al, log in zip(trials, al_b, why_b):
        if t["is_fall"] and not al:
            if "impact_but_moving" in log:
                miss_reason["impact_but_moving"] += 1
            elif "freefall_no_impact" in log:
                miss_reason["freefall_no_impact"] += 1
            else:
                miss_reason["no_freefall_or_impact"] += 1
    results["B_firmware_v2"]["miss_reasons"] = miss_reason

    # C. improved rule, default (a-priori) parameters and LOSO-tuned parameters
    pcs = precompute_c(trials)
    # sanity: fast version == reference implementation for default params
    for k in range(0, len(trials), 50):
        assert len(run_c_fast(pcs[k], fm.C_DEFAULT)) == len(fm.impact_still(trials[k], fm.C_DEFAULT)), k
    al_c0 = [run_c_fast(pc, fm.C_DEFAULT) for pc in pcs]
    results["C_impact_still_default"] = score(rows_from(al_c0), adl_hours)
    grid = list(fm.grid_params())
    # matrix: trial x param -> alarm list length and first alarm
    n_al = np.zeros((len(trials), len(grid)), int); first = np.full((len(trials), len(grid)), np.nan)
    for j, p in enumerate(grid):
        for k, pc in enumerate(pcs):
            al = run_c_fast(pc, p); n_al[k, j] = len(al)
            if al:
                first[k, j] = al[0]
    al_c, chosen = [None] * len(trials), {}
    for s in sorted(set(subjects)):
        tr = subjects != s
        fn = ((n_al[tr & is_fall] == 0).sum(axis=0)); fp = ((n_al[tr & ~is_fall] > 0).sum(axis=0))
        j = int(np.argmin(COST_FN * fn + COST_FP * fp)); chosen[s] = grid[j]
        for k in np.flatnonzero(~tr):
            al_c[k] = run_c_fast(pcs[k], grid[j])
    results["C_impact_still_LOSO_tuned"] = score(rows_from(al_c), adl_hours); per_trial["C"] = al_c
    # most common chosen parameter set (what to put in the firmware)
    cnt = pd.Series([json.dumps(v, sort_keys=True) for v in chosen.values()]).value_counts()
    results["C_impact_still_LOSO_tuned"]["most_chosen_params"] = json.loads(cnt.index[0])
    results["C_impact_still_LOSO_tuned"]["chosen_in_folds"] = int(cnt.iloc[0])

    # D. trigger + Random Forest
    X, y, g, owner, cand_t = [], [], [], [], []
    for k, t in enumerate(trials):
        pk = int(np.argmax(fm.mag(t["acc_g"])))
        for i in fm.candidates(t):
            lab = 1 if (t["is_fall"] and abs(i - pk) <= t["fs"]) else 0
            if t["is_fall"] and lab == 0:
                lab = -1  # secondary bump inside a fall trial: not used for training
            X.append(fm.window_features(t, i)); y.append(lab); g.append(t["subject"]); owner.append(k)
            cand_t.append(i / t["fs"] + fm.POST_S)  # decision time = end of feature window
    X, y, g, owner, cand_t = map(np.array, (X, y, g, owner, cand_t))
    print(f"candidates: {len(y)}  (fall peaks {np.sum(y == 1)}, ADL {np.sum(y == 0)}, ignored {np.sum(y == -1)})")
    falls_without_candidate = int(sum(1 for k, t in enumerate(trials) if t["is_fall"] and not np.any(owner == k)))
    oof = np.full(len(y), np.nan); oof_votes = np.full(len(y), np.nan); thr_used = {}
    for s in sorted(set(g)):
        te = g == s; tr = (~te) & (y >= 0)
        # inner LOSO-style grouped CV on the training subjects to choose the threshold
        inner = np.full(len(y), np.nan); gk = GroupKFold(n_splits=5)
        idx_tr = np.flatnonzero(tr)
        for a_, b_ in gk.split(X[idx_tr], y[idx_tr], g[idx_tr]):
            m = RandomForestClassifier(**RF_KW).fit(X[idx_tr[a_]], y[idx_tr[a_]])
            inner[idx_tr[b_]] = m.predict_proba(X[idx_tr[b_]])[:, 1]
        best, best_c = 0.5, np.inf
        own_tr = owner[idx_tr]
        for th in np.round(np.arange(0.2, 0.91, 0.05), 2):
            pos = inner[idx_tr] >= th
            det = {k for k, p_ in zip(own_tr, pos) if p_}
            ks = set(own_tr)
            fn_ = sum(1 for k in set(np.flatnonzero((subjects != s) & is_fall)) if k not in det)
            fp_ = sum(1 for k in ks if not trials[k]["is_fall"] and k in det)
            c = COST_FN * fn_ + COST_FP * fp_
            if c < best_c:
                best, best_c = th, c
        thr_used[s] = best
        m = RandomForestClassifier(**RF_KW).fit(X[tr], y[tr])
        oof[te] = m.predict_proba(X[te])[:, 1]
        oof_votes[te] = np.mean([e.predict(X[te]) for e in m.estimators_], axis=0)  # what emlearn's C code outputs
    al_d = [[] for _ in trials]
    for k_, p_, s_, tt in zip(owner, oof, g, cand_t):
        if p_ >= thr_used[s_]:
            al_d[k_].append(float(tt))
    results["D_random_forest_LOSO"] = score(rows_from(al_d), adl_hours); per_trial["D"] = al_d
    results["D_random_forest_LOSO"]["median_threshold"] = float(np.median(list(thr_used.values())))
    results["D_random_forest_LOSO"]["falls_without_trigger"] = falls_without_candidate
    al_d5 = [[] for _ in trials]
    for k_, p_, tt in zip(owner, oof, cand_t):
        if p_ >= 0.5:
            al_d5[k_].append(float(tt))
    results["D_random_forest_LOSO_thr0.5"] = score(rows_from(al_d5), adl_hours)

    # final forest on all data (for emlearn export + feature importance)
    final = RandomForestClassifier(**RF_KW).fit(X[y >= 0], y[y >= 0])
    imp = sorted(zip(fm.FEATURES, final.feature_importances_), key=lambda z: -z[1])

    # per-group breakdown: specificity for young vs elderly ADLs, per ADL type
    groups = {}
    for name, al in [("A", al_a), ("B", al_b), ("C", al_c), ("D", al_d)]:
        rows = pd.DataFrame([dict(subject=t["subject"], act=t["activity"], fall=t["is_fall"], eld=t["elderly"],
                                  alarm=len(x) > 0) for t, x in zip(trials, al)])
        adl = rows[~rows.fall]
        groups[name] = dict(
            spec_young=float(1 - adl[~adl.eld].alarm.mean()), spec_elderly=float(1 - adl[adl.eld].alarm.mean()),
            fp_rate_by_adl={a: float(v) for a, v in adl.groupby("act").alarm.mean().items()},
            sens_by_fall={a: float(v) for a, v in rows[rows.fall].groupby("act").alarm.mean().items()})

    os.makedirs(out_dir, exist_ok=True)
    np.savez(os.path.join(out_dir, f"{tag}_rf_oof.npz"), X=X, y=y, groups=g, owner=owner, oof=oof, oof_votes=oof_votes,
             is_fall_trial=is_fall[owner], subjects=subjects, trial_is_fall=is_fall,
             thr=np.array([thr_used[s] for s in g]))
    meta = dict(dataset={"weda": "WEDA-Fall (wrist, Fitbit Sense, 50 Hz)", "uma": "UMA-Fall (wrist SensorTag, ~20 Hz)",
                         "both": "WEDA-Fall + UMA-Fall pooled"}[dataset], n_trials=len(trials), n_fall_trials=int(is_fall.sum()),
                n_adl_trials=int((~is_fall).sum()), n_subjects=len(set(subjects)),
                n_elderly_subjects=int(len({t['subject'] for t in trials if t['elderly']})),
                adl_minutes=adl_hours * 60, fall_minutes=summ[summ.fall].dur_s.sum() / 60,
                cost_rule="missed fall = 2 x false alarm", rf=RF_KW, feature_importance=imp)
    with open(os.path.join(out_dir, f"{tag}_results.json"), "w") as f:
        json.dump(dict(meta=meta, results=results, groups=groups), f, indent=1, default=float)
    import pickle
    with open(os.path.join(out_dir, f"{tag}_rf_final.pkl"), "wb") as f:
        pickle.dump(final, f)
    print(json.dumps(dict(meta=meta, results=results), indent=1, default=float))
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main(*sys.argv[1:4])
