"""Figures for the paper: reliability diagram and the gate's risk-coverage curve.

Usage: python make_figures.py <results_dir> <name>   (reads gate_<name>.json / gate_<name>_probs.npz)
"""
import json
import os
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

BLUE, ORANGE, GREY, INK = "#257de0", "#f47230", "#9c9c9c", "#333333"
plt.rcParams.update({"font.size": 9, "axes.edgecolor": GREY, "axes.labelcolor": INK, "xtick.color": INK,
                     "ytick.color": INK, "axes.spines.top": False, "axes.spines.right": False,
                     "font.family": "DejaVu Sans"})


def reliability(ax, p, y, color, label, bins=10):
    edges = np.linspace(0, 1, bins + 1); xs, ys = [], []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (p >= lo) & ((p < hi) if hi < 1 else (p <= hi))
        if m.sum() >= 5:
            xs.append(p[m].mean()); ys.append(y[m].mean())
    ax.plot(xs, ys, "-o", color=color, lw=2, ms=5, label=label)


def main(d, name):
    r = json.load(open(os.path.join(d, f"gate_{name}.json")))
    z = np.load(os.path.join(d, f"gate_{name}_probs.npz"))
    fig, axs = plt.subplots(1, 2, figsize=(7.0, 3.0), dpi=200)
    ax = axs[0]
    ax.plot([0, 1], [0, 1], "--", color=GREY, lw=1)
    reliability(ax, z["raw"], z["y"], ORANGE, f"Raw forest votes (ECE {r['calibration']['raw']['ece']:.3f})")
    reliability(ax, z["cal"], z["y"], BLUE, f"After {r['calibrator_used'].capitalize()} scaling (ECE {r['calibration'][r['calibrator_used']]['ece']:.3f})")
    ax.set_xlabel("Stated confidence"); ax.set_ylabel("Observed fraction of real events")
    ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.legend(frameon=False, fontsize=7, loc="lower right")
    ax.set_title("(a) Reliability, leave-one-subject-out", fontsize=9, color=INK, loc="left")
    ax = axs[1]
    rc = r["risk_coverage"]
    cov = [x["coverage"] for x in rc]; risk = [100 * x["selective_risk"] for x in rc]
    ax.plot(cov, risk, "-o", color=BLUE, lw=2, ms=5)
    for x in rc:
        if x["t"] in (0.5, 0.7, 0.9):
            ax.annotate(f"gate {x['t']:.2f}", (x["coverage"], 100 * x["selective_risk"]), textcoords="offset points",
                        xytext=(6, 4), fontsize=7, color=INK)
    ax.set_xlabel("Coverage (share decided without asking)"); ax.set_ylabel("Error rate on decided cases (%)")
    ax.invert_xaxis(); ax.set_ylim(0, None)
    ax.set_title("(b) Risk-coverage of the confidence gate", fontsize=9, color=INK, loc="left")
    fig.tight_layout()
    out = os.path.join(d, f"fig_gate_{name}.png"); fig.savefig(out); print(out)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
