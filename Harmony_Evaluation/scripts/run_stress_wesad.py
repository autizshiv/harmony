"""M2: HRV + skin-conductance stress model on WESAD wrist data, leave-one-subject-out.

Usage: python run_stress_wesad.py <dir with SX_wrist.npz> <out_dir>

Task: stress vs non-stress (baseline + amusement), the usual WESAD binary task.
Windows: 60 s, moved by 15 s. Only windows whose 60 s all carry one label are used.

Sensors are mapped to Harmony's:
  E4 BVP (PPG)  -> MAX30102     : HR and time-domain HRV (mean IBI, SDNN, RMSSD, pNN50)
  E4 EDA        -> Grove GSR    : level, slope, spread, number of quick peaks (SCRs)
  E4 ACC        -> MPU6050      : movement level (so exercise is not read as stress)
  E4 TEMP       -> (none on Harmony) : used only in one comparison row
"""
import json
import os
import pickle
import sys
import glob

import numpy as np
from scipy.signal import butter, filtfilt, find_peaks
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, f1_score, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

WIN_S, STEP_S = 60, 15
CALIB_S = 300  # first 5 min of the baseline condition = personal calibration
RF_KW = dict(n_estimators=30, max_depth=8, min_samples_leaf=5, class_weight="balanced", random_state=0, n_jobs=-1)

HRV = ["hr_mean", "ibi_mean", "sdnn", "rmssd", "pnn50", "ibi_cv", "beat_quality"]
EDA = ["scl_mean", "scl_std", "scl_slope", "scl_range", "scr_count", "scr_amp_mean"]
ACC = ["acc_mean", "acc_std"]
TMP = ["temp_mean", "temp_slope"]
ALL = HRV + EDA + ACC + TMP


def bandpass(x, fs, lo, hi, order=3):
    b, a = butter(order, [lo / (fs / 2), hi / (fs / 2)], btype="band")
    return filtfilt(b, a, x)


def lowpass(x, fs, hi, order=3):
    b, a = butter(order, hi / (fs / 2), btype="low")
    return filtfilt(b, a, x)


def hrv_features(bvp, fs=64):
    """Beat-to-beat intervals from the pulse wave, the same way a MAX30102 sketch would do it."""
    x = bandpass(bvp, fs, 0.7, 3.5)
    peaks, _ = find_peaks(x, distance=int(0.33 * fs), prominence=np.std(x) * 0.3)
    ibi = np.diff(peaks) / fs
    n_raw = len(ibi)
    ok = (ibi > 0.33) & (ibi < 1.5)
    if ok.sum() >= 3:
        med = np.median(ibi[ok]); ok &= np.abs(ibi - med) < 0.25 * med  # drop missed / extra beats
    ibi = ibi[ok]
    if len(ibi) < 10:
        return [np.nan] * len(HRV)
    d = np.diff(ibi)
    return [60 / ibi.mean(), ibi.mean(), ibi.std(), np.sqrt(np.mean(d ** 2)), np.mean(np.abs(d) > 0.05),
            ibi.std() / ibi.mean(), len(ibi) / max(1, n_raw)]


def eda_features(eda, fs=4):
    x = lowpass(eda, fs, 1.0) if len(eda) > 20 else eda
    t = np.arange(len(x)) / fs
    slope = np.polyfit(t, x, 1)[0]
    peaks, prop = find_peaks(x, prominence=0.01, distance=fs)  # quick rises of >= 0.01 uS
    amp = prop["prominences"].mean() if len(peaks) else 0.0
    return [x.mean(), x.std(), slope, x.max() - x.min(), len(peaks) / (len(x) / fs / 60), amp]


def window_table(path):
    d = np.load(path, allow_pickle=False)
    subj = str(d["subject"]); lab = d["label_4hz"]
    bvp, eda, temp, acc = d["bvp"], d["eda"], d["temp"], d["acc"]
    acc_mag = np.linalg.norm(acc, axis=1) / 64.0  # E4 units are 1/64 g
    rows, y, t0s = [], [], []
    n_win = (len(lab) - WIN_S * 4) // (STEP_S * 4) + 1
    for k in range(n_win):
        s4 = k * STEP_S * 4; e4 = s4 + WIN_S * 4
        L = lab[s4:e4]
        if L.min() != L.max() or L[0] not in (1, 2, 3):
            continue
        b = bvp[s4 * 16:e4 * 16]; a = acc_mag[s4 * 8:e4 * 8]
        f = hrv_features(b) + eda_features(eda[s4:e4]) + [a.mean(), a.std()]
        tt = np.arange(e4 - s4) / 4; f += [temp[s4:e4].mean(), np.polyfit(tt, temp[s4:e4], 1)[0]]
        rows.append(f); y.append(int(L[0])); t0s.append(s4 / 4)
    X = np.array(rows, float); y = np.array(y); t0s = np.array(t0s)
    # calibration period: the first CALIB_S seconds of the baseline condition
    base_t = t0s[y == 1]
    calib = (y == 1) & (t0s + WIN_S <= base_t.min() + CALIB_S) if len(base_t) else np.zeros(len(y), bool)
    return subj, X, y, t0s, calib


def personalise(X, calib):
    """Subtract the person's own calm level (what sketch 13 learns as its baseline)."""
    mu = np.nanmean(X[calib], axis=0) if calib.any() else np.nanmean(X, axis=0)
    return X - mu


def hand_rule(Xs_raw, calib, names):
    """Harmony's current hand-set score, without FSR/impact: 0.4*HR rise + 0.3*GSR rise."""
    hr = Xs_raw[:, names.index("hr_mean")]; eda = Xs_raw[:, names.index("scl_mean")]
    hr0 = np.nanmean(hr[calib]); eda0 = np.nanmean(eda[calib])
    return 0.4 * np.clip((hr - hr0) / 30, 0, 1) + 0.3 * np.clip((eda - eda0) / max(eda0, 1e-3), 0, 1)


def evaluate(subjects, Xs, ys, evals, feats, personal, model="rf"):
    cols = [ALL.index(f) for f in feats]
    per, oof_p, oof_votes, oof_y, oof_g = [], [], [], [], []
    for i, s in enumerate(subjects):
        tr = [j for j in range(len(subjects)) if j != i]
        Xtr = np.vstack([(personalise(Xs[j], evals[j][1]) if personal else Xs[j])[:, cols] for j in tr])
        ytr = np.concatenate([(ys[j] == 2).astype(int) for j in tr])
        keep_tr = np.concatenate([~evals[j][1] for j in tr])  # calibration windows are not training data either
        Xte = (personalise(Xs[i], evals[i][1]) if personal else Xs[i])[:, cols]
        te = ~evals[i][1]; Xte, yte = Xte[te], (ys[i][te] == 2).astype(int)
        med = np.nanmedian(Xtr, axis=0)
        Xtr = np.where(np.isnan(Xtr), med, Xtr); Xte = np.where(np.isnan(Xte), med, Xte)
        if model == "rf":
            m = RandomForestClassifier(**RF_KW).fit(Xtr[keep_tr], ytr[keep_tr])
            votes = np.mean([e.predict(Xte) for e in m.estimators_], axis=0)
        else:
            m = make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000, class_weight="balanced")).fit(Xtr[keep_tr], ytr[keep_tr])
            votes = None
        p = m.predict_proba(Xte)[:, 1]
        per.append(dict(subject=s, ba=balanced_accuracy_score(yte, p >= 0.5),
                        f1=f1_score(yte, p >= 0.5, average="macro"), auroc=roc_auc_score(yte, p)))
        oof_p.append(p); oof_y.append(yte); oof_g.append(np.full(len(yte), s))
        oof_votes.append(votes if votes is not None else p)
    P, Y = np.concatenate(oof_p), np.concatenate(oof_y)
    summ = {k: (float(np.mean([r[k] for r in per])), float(np.std([r[k] for r in per]))) for k in ("ba", "f1", "auroc")}
    summ["pooled_auroc"] = float(roc_auc_score(Y, P))
    return summ, per, dict(oof=P, oof_votes=np.concatenate(oof_votes), y=Y, groups=np.concatenate(oof_g))


def main(src, out):
    files = sorted(glob.glob(os.path.join(src, "S*_wrist.npz")), key=lambda p: int(os.path.basename(p)[1:].split("_")[0]))
    subjects, Xs, ys, evals = [], [], [], []
    for f in files:
        s, X, y, t0, calib = window_table(f)
        subjects.append(s); Xs.append(X); ys.append(y); evals.append((t0, calib))
        print(s, X.shape, {c: int((y == c).sum()) for c in (1, 2, 3)}, "calib", int(calib.sum()),
              "HRV missing", int(np.isnan(X[:, 0]).sum()))
    res = dict(n_subjects=len(subjects), windows=int(sum(len(y) for y in ys)),
               stress_windows=int(sum((y == 2).sum() for y in ys)), win_s=WIN_S, step_s=STEP_S, calib_s=CALIB_S, rf=RF_KW)
    # hand-set rule (needs no training): AUROC + balanced accuracy at its own 0.5 alert level
    hr_per = []
    for s, X, y, (t0, calib) in zip(subjects, Xs, ys, evals):
        sc = hand_rule(X, calib, ALL); te = ~calib; yt = (y[te] == 2).astype(int); sc = np.nan_to_num(sc[te])
        hr_per.append(dict(subject=s, ba=balanced_accuracy_score(yt, sc >= 0.5) if len(set(yt)) > 1 else np.nan,
                           f1=f1_score(yt, sc >= 0.5, average="macro"), auroc=roc_auc_score(yt, sc)))
    res["hand_rule_0.4HR_0.3GSR"] = {k: (float(np.nanmean([r[k] for r in hr_per])), float(np.nanstd([r[k] for r in hr_per])))
                                     for k in ("ba", "f1", "auroc")}
    # same rule, but its alert level chosen on the other subjects (fairer to the rule)
    scs, yts = [], []
    for s, X, y, (t0, calib) in zip(subjects, Xs, ys, evals):
        te = ~calib; scs.append(np.nan_to_num(hand_rule(X, calib, ALL)[te])); yts.append((y[te] == 2).astype(int))
    tuned = []
    for i in range(len(subjects)):
        sc_tr = np.concatenate([scs[j] for j in range(len(scs)) if j != i]); y_tr = np.concatenate([yts[j] for j in range(len(yts)) if j != i])
        ths = np.round(np.arange(0.02, 0.71, 0.02), 2)
        th = ths[int(np.argmax([balanced_accuracy_score(y_tr, sc_tr >= t) for t in ths]))]
        tuned.append(dict(ba=balanced_accuracy_score(yts[i], scs[i] >= th), f1=f1_score(yts[i], scs[i] >= th, average="macro"), th=th))
    res["hand_rule_threshold_tuned_LOSO"] = {k: (float(np.mean([r[k] for r in tuned])), float(np.std([r[k] for r in tuned])))
                                             for k in ("ba", "f1", "th")}
    res["hand_rule_pooled_auroc"] = float(roc_auc_score(np.concatenate(yts), np.concatenate(scs)))
    print("hand rule", res["hand_rule_0.4HR_0.3GSR"], res["hand_rule_threshold_tuned_LOSO"], res["hand_rule_pooled_auroc"])
    variants = {
        "HRV only (PPG)": (HRV, False),
        "EDA only (GSR)": (EDA, False),
        "HRV + EDA": (HRV + EDA, False),
        "HRV + EDA + ACC": (HRV + EDA + ACC, False),
        "HRV + EDA + ACC, personal baseline": (HRV + EDA + ACC, True),
        "HRV only, personal baseline": (HRV, True),
        "EDA only, personal baseline": (EDA, True),
        "HRV + EDA + ACC + TEMP (E4 reference, not on Harmony)": (ALL, False),
    }
    res["models"] = {}
    for name, (feats, pers) in variants.items():
        summ, per, oof = evaluate(subjects, Xs, ys, evals, feats, pers)
        res["models"][name] = dict(summary=summ, per_subject=per, features=feats, personal=pers)
        print(f"{name:55s} BA {summ['ba'][0]:.3f}±{summ['ba'][1]:.3f}  F1 {summ['f1'][0]:.3f}  AUROC {summ['auroc'][0]:.3f}")
        if name == "HRV + EDA + ACC, personal baseline":
            np.savez(os.path.join(out, "stress_rf_oof.npz"), **oof)
    summ, per, _ = evaluate(subjects, Xs, ys, evals, HRV + EDA + ACC, True, model="lr")
    res["models"]["Logistic regression, HRV + EDA + ACC, personal baseline"] = dict(summary=summ, per_subject=per)
    print("LR", summ)
    # final model on everyone, for the ESP32-C3
    feats = HRV + EDA + ACC; cols = [ALL.index(f) for f in feats]
    Xall = np.vstack([personalise(X, c)[:, cols][~c] for X, (t, c) in zip(Xs, evals)])
    yall = np.concatenate([(y[~c] == 2).astype(int) for y, (t, c) in zip(ys, evals)])
    med = np.nanmedian(Xall, axis=0); Xall = np.where(np.isnan(Xall), med, Xall)
    final = RandomForestClassifier(**RF_KW).fit(Xall, yall)
    res["final_model"] = dict(features=feats, nan_fill=med.tolist(),
                              importance=sorted(zip(feats, final.feature_importances_.tolist()), key=lambda z: -z[1]))
    with open(os.path.join(out, "stress_rf_final.pkl"), "wb") as f:
        pickle.dump(final, f)
    np.savez(os.path.join(out, "stress_features_all.npz"), X=Xall.astype(np.float32), y=yall)
    neg_hours = float(sum(((y[~c] != 2).sum()) for y, (t, c) in zip(ys, evals)) * STEP_S / 3600)
    res["non_stress_hours_counted_by_step"] = neg_hours
    with open(os.path.join(out, "stress_results.json"), "w") as f:
        json.dump(res, f, indent=1, default=float)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
