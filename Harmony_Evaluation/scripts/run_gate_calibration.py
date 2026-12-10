"""M3: calibrate Harmony's confidence gate and choose its thresholds from data.

Usage: python run_gate_calibration.py <oof.npz> <name> <negative_hours> <out_dir>

Input: out-of-fold (leave-one-subject-out) probabilities `oof`, labels `y`
(1 = event, 0 = not, -1 = ignore) and subject `groups`.

Gate (as in sketch 13 and the paper):
    p >= T_hi            -> ALERT straight away
    T_lo <= p < T_hi     -> ask "Are you OK?" (alerts anyway if no answer in 15 s)
    p < T_lo             -> do nothing

Everything below is leave-one-subject-out: the calibration map and the chosen
thresholds for subject s are fitted on the other subjects only.
"""
import json
import os
import sys

import numpy as np
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression

# cost of each outcome, in units of "one false emergency alert"
COSTS = dict(missed_event=5.0, false_alert=1.0, checkin_no_event=0.25, checkin_event=0.2)


def ece(p, y, bins=10):
    edges = np.linspace(0, 1, bins + 1); e = 0.0; rows = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (p >= lo) & ((p < hi) if hi < 1 else (p <= hi))
        if m.sum():
            e += m.mean() * abs(p[m].mean() - y[m].mean())
            rows.append(dict(bin=f"{lo:.1f}-{hi:.1f}", n=int(m.sum()), mean_conf=float(p[m].mean()), frac_pos=float(y[m].mean())))
    return float(e), rows


def brier(p, y):
    return float(np.mean((p - y) ** 2))


def platt(p_tr, y_tr):
    z = np.log(np.clip(p_tr, 1e-4, 1 - 1e-4) / (1 - np.clip(p_tr, 1e-4, 1 - 1e-4)))
    m = LogisticRegression(C=1e6).fit(z[:, None], y_tr)
    return lambda q: m.predict_proba(np.log(np.clip(q, 1e-4, 1 - 1e-4) / (1 - np.clip(q, 1e-4, 1 - 1e-4)))[:, None])[:, 1]


def isotonic(p_tr, y_tr):
    m = IsotonicRegression(out_of_bounds="clip", y_min=0, y_max=1).fit(p_tr, y_tr)
    return m.predict


def loso_calibrate(p, y, g, method):
    out = np.full(len(p), np.nan)
    for s in np.unique(g):
        te = g == s
        f = method(p[~te], y[~te])
        out[te] = f(p[te])
    return out


def gate_outcomes(p, y, lo, hi):
    alert = p >= hi; ask = (p >= lo) & ~alert; ignore = p < lo
    return dict(
        events=int(y.sum()), non_events=int((1 - y).sum()),
        event_alert=int((alert & (y == 1)).sum()), event_checkin=int((ask & (y == 1)).sum()),
        event_missed=int((ignore & (y == 1)).sum()),
        false_alert=int((alert & (y == 0)).sum()), checkin_no_event=int((ask & (y == 0)).sum()))


def cost(o):
    return (COSTS["missed_event"] * o["event_missed"] + COSTS["false_alert"] * o["false_alert"]
            + COSTS["checkin_no_event"] * o["checkin_no_event"] + COSTS["checkin_event"] * o["event_checkin"])


GRID = np.round(np.arange(0.05, 1.0, 0.05), 2)


def choose(p, y, costs=None):
    global COSTS
    saved = COSTS
    if costs:
        COSTS = costs
    best = None
    for lo in GRID:
        for hi in GRID:
            if hi < lo:
                continue
            c = cost(gate_outcomes(p, y, lo, hi))
            if best is None or c < best[0] - 1e-9:
                best = (c, lo, hi)
    COSTS = saved
    return best[1], best[2]


def summarise(o, neg_hours):
    return dict(o, event_caught=(o["event_alert"] + o["event_checkin"]) / max(1, o["events"]),
                event_direct=o["event_alert"] / max(1, o["events"]),
                false_alerts_per_hour=o["false_alert"] / neg_hours,
                checkins_per_hour=o["checkin_no_event"] / neg_hours,
                false_alerts_avoided_vs_single_threshold=None)


def main(npz, name, neg_hours, out, key="oof_votes"):
    d = np.load(npz, allow_pickle=True)
    keep = d["y"] >= 0
    p, y, g = d[key][keep].astype(float), d["y"][keep].astype(int), d["groups"][keep]
    res = dict(name=name, score_key=key, n=int(len(y)), positives=int(y.sum()), negative_hours=neg_hours, costs=COSTS)
    cal = {"raw": p, "platt": loso_calibrate(p, y, g, platt), "isotonic": loso_calibrate(p, y, g, isotonic)}
    res["calibration"] = {}
    for k, q in cal.items():
        e, rows = ece(q, y)
        res["calibration"][k] = dict(ece=e, brier=brier(q, y), reliability=rows)
    best_cal = min(["platt", "isotonic"], key=lambda k: res["calibration"][k]["ece"])
    q = cal[best_cal]; res["calibrator_used"] = best_cal

    # risk-coverage: single symmetric band  [1-t, t) is "ask", outside is decided automatically
    rc = []
    for t in np.round(np.arange(0.5, 0.96, 0.05), 2):
        auto = (q >= t) | (q < 1 - t)
        pred = q >= 0.5
        risk = float(np.mean(pred[auto] != y[auto])) if auto.any() else np.nan
        rc.append(dict(t=float(t), coverage=float(auto.mean()), selective_risk=risk,
                       asks_per_hour=float(((~auto) & (y == 0)).sum() / neg_hours)))
    res["risk_coverage"] = rc

    # fixed gates people have proposed, scored on calibrated probabilities
    fixed = {"single threshold 0.5 (no gate)": (0.5, 0.5),
             "paper: alert >= 0.70, no check-in": (0.70, 0.70),
             "sketch 13: ask 0.50-0.80, alert >= 0.80": (0.50, 0.80),
             "ask 0.20-0.70, alert >= 0.70 (Hermes-style)": (0.20, 0.70)}
    res["fixed_gates"] = {k: summarise(gate_outcomes(q, y, lo, hi), neg_hours) | dict(lo=lo, hi=hi)
                          for k, (lo, hi) in fixed.items()}

    # data-chosen gate, LOSO: thresholds picked on the other subjects
    agg = None; picks = []
    for s in np.unique(g):
        te = g == s
        lo, hi = choose(q[~te], y[~te]); picks.append((lo, hi))
        o = gate_outcomes(q[te], y[te], lo, hi)
        agg = o if agg is None else {k: agg[k] + o[k] for k in agg}
    lo_m, hi_m = float(np.median([a for a, _ in picks])), float(np.median([b for _, b in picks]))
    res["chosen_gate_LOSO"] = summarise(agg, neg_hours) | dict(median_lo=lo_m, median_hi=hi_m)
    res["chosen_gate_all_data"] = dict(zip(("lo", "hi"), choose(q, y)))
    # Platt constants for the firmware: p_cal = 1 / (1 + exp(-(A * logit(p_raw) + B)))
    pc = np.clip(p, 1e-4, 1 - 1e-4); z = np.log(pc / (1 - pc))
    lr = LogisticRegression(C=1e6).fit(z[:, None], y)
    res["platt_constants_all_data"] = dict(A=float(lr.coef_[0, 0]), B=float(lr.intercept_[0]), clip=1e-4)

    # sensitivity analysis: how the chosen thresholds move with the cost of a missed event
    sa = []
    for miss, ask in [(m, a) for m in (2, 5, 10) for a in (0.1, 0.25, 0.5)]:
        c = dict(COSTS, missed_event=float(miss), checkin_no_event=float(ask))
        lo, hi = choose(q, y, c)
        o = summarise(gate_outcomes(q, y, lo, hi), neg_hours)
        sa.append(dict(missed_event_cost=miss, checkin_cost=ask, lo=float(lo), hi=float(hi), event_caught=o["event_caught"],
                       event_direct=o["event_direct"], false_alerts_per_hour=o["false_alerts_per_hour"],
                       checkins_per_hour=o["checkins_per_hour"]))
    res["cost_sensitivity"] = sa
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, f"gate_{name}.json"), "w") as f:
        json.dump(res, f, indent=1, default=float)
    np.savez(os.path.join(out, f"gate_{name}_probs.npz"), raw=p, cal=q, y=y, g=g)
    print(json.dumps({k: v for k, v in res.items() if k not in ("risk_coverage",)}, indent=1, default=float)[:6000])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4], *sys.argv[5:6])
