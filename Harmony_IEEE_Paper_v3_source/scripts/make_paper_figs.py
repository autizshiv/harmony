"""Clean, consistent figures for the Harmony IEEE paper.

All measured values are read from Harmony_Evaluation/results/*.json.
Diagrams are drawn with matplotlib so every figure shares one type face and palette.
Usage: python make_paper_figs.py <results_dir> <out_dir>
"""
import json
import os
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch  # noqa: E402
from matplotlib import font_manager  # noqa: E402

for f in ["/usr/share/texmf/fonts/opentype/public/tex-gyre/texgyretermes-regular.otf",
          "/usr/share/texmf/fonts/opentype/public/tex-gyre/texgyretermes-bold.otf",
          "/usr/share/texmf/fonts/opentype/public/tex-gyre/texgyretermes-italic.otf",
          "/usr/share/texmf/fonts/opentype/public/tex-gyre/texgyretermes-bolditalic.otf"]:
    if os.path.exists(f):
        font_manager.fontManager.addfont(f)

INK = "#1f2933"
GREY = "#8a949e"
NAVY = "#1f4e79"
BLUE = "#2f6db5"
ORANGE = "#d9692a"
# soft fills
F_SENS = "#e6eef7"   # sensing / input
F_CORE = "#fbefd9"   # shared context / decision
F_OK = "#e5f2e5"     # wellness / companion
F_ALERT = "#f8e1df"  # alerts
F_NEUT = "#f1f2f4"

plt.rcParams.update({
    "font.family": "Liberation Serif", "mathtext.fontset": "stix", "font.size": 8,
    "axes.edgecolor": GREY, "axes.labelcolor": INK, "xtick.color": INK, "ytick.color": INK,
    "axes.spines.top": False, "axes.spines.right": False, "axes.linewidth": 0.6,
    "xtick.major.width": 0.6, "ytick.major.width": 0.6, "legend.frameon": False,
    "savefig.bbox": "tight", "savefig.pad_inches": 0.02, "pdf.fonttype": 42,
})


def save(fig, out, name):
    fig.savefig(os.path.join(out, name + ".pdf"))
    fig.savefig(os.path.join(out, name + ".png"), dpi=400)
    plt.close(fig)


def box(ax, x, y, w, h, text, fc, bold=False, fs=7.2, ec=INK, lw=0.7, style="round,pad=0.012,rounding_size=0.018"):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle=style, fc=fc, ec=ec, lw=lw))
    ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=fs, color=INK,
            fontweight="bold" if bold else "normal", linespacing=1.15)


def arrow(ax, p, q, text=None, dashed=False, color=GREY, rad=0.0, fs=6.2, toff=(0, 0)):
    a = FancyArrowPatch(p, q, arrowstyle="-|>", mutation_scale=7, lw=0.8, color=color,
                        linestyle=(0, (3, 2)) if dashed else "-", connectionstyle=f"arc3,rad={rad}",
                        shrinkA=1, shrinkB=1)
    ax.add_patch(a)
    if text:
        ax.text((p[0] + q[0]) / 2 + toff[0], (p[1] + q[1]) / 2 + toff[1], text, fontsize=fs, color="#4a5560",
                ha="center", va="center", style="italic")


def canvas(w, h):
    fig = plt.figure(figsize=(w, h))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, w); ax.set_ylim(0, h); ax.axis("off")
    return fig, ax


# ---------------------------------------------------------------- Fig. 1 architecture (full width)
def poly(ax, pts, color, dashed=False, lw=0.8):
    xs, ys = zip(*pts)
    ax.plot(xs[:-1] + (xs[-1],), ys[:-1] + (ys[-1],), color=color, lw=0.0)
    ax.plot(xs[:-1], ys[:-1], color=color, lw=lw, linestyle=(0, (3, 2)) if dashed else "-", solid_capstyle="butt")
    ax.add_patch(FancyArrowPatch(pts[-2], pts[-1], arrowstyle="-|>", mutation_scale=7, lw=lw, color=color,
                                 linestyle=(0, (3, 2)) if dashed else "-", shrinkA=0, shrinkB=1))


def fig_architecture(out):
    W, H = 7.16, 2.62
    fig, ax = canvas(W, H)
    fs = 6.7
    sens = ["PPG (MAX30102)", "GSR (skin response)", "IMU (MPU6050)", "FSR (pressure pad)"]
    for i, s in enumerate(sens):
        y = 1.85 - i * 0.47
        box(ax, 0.04, y, 1.0, 0.34, s, F_SENS, fs=fs)
        arrow(ax, (1.04, y + 0.17), (1.25, 1.60 + 0.17 * (3 - i) / 1.5))
    box(ax, 1.25, 1.40, 1.10, 0.85, "On-device processing\nquality checks, filtering,\nfeatures, 1 Hz JSON\nwith seq counters", F_SENS, fs=fs)
    box(ax, 1.25, 0.40, 1.10, 0.75, "Local safety layer\nimpact trigger, 3-press\nSOS, risk score\n+ gate, OLED, haptic", F_ALERT, fs=fs)
    arrow(ax, (1.80, 1.40), (1.80, 1.15))
    box(ax, 2.55, 0.90, 1.10, 1.35, "SHARED\nCONTEXT\n\npersonal baseline\n$\\mu_t,\\ \\sigma_t$; deviations $d_t$;\nquality $q_t$; trend;\nlast user answer", F_CORE, fs=fs)
    arrow(ax, (2.35, 1.85), (2.55, 1.85))
    ax.text(2.45, 1.95, "USB", fontsize=5.8, color="#4a5560", style="italic", ha="center")
    box(ax, 3.85, 1.45, 0.90, 0.65, "Calibrated risk\nmodels\n(fall, stress RF)", F_CORE, fs=fs)
    box(ax, 3.85, 0.70, 0.90, 0.60, "Stress Index\n$SI_t$ (wellness)", F_OK, fs=fs)
    arrow(ax, (3.65, 1.78), (3.85, 1.78)); arrow(ax, (3.65, 1.00), (3.85, 1.00))
    box(ax, 4.95, 0.55, 0.92, 1.70, "CONFIDENCE-\nGATED\nDECISION\nMANAGER\n\n$p \\geq \\tau_{hi}$: act\n$\\tau_{lo} \\leq p < \\tau_{hi}$: ask\n$p < \\tau_{lo}$: log only", F_CORE, fs=fs)
    arrow(ax, (4.75, 1.78), (4.95, 1.78)); arrow(ax, (4.75, 1.00), (4.95, 1.00))
    box(ax, 6.07, 1.75, 0.90, 0.50, "Companion check-in\n\u201cAre you OK?\u201d\nEN / HI / MR", F_OK, fs=6.3)
    box(ax, 6.07, 1.05, 0.90, 0.50, "Wellness support\nexplained nudge,\nbreathing coach", F_OK, fs=6.3)
    box(ax, 6.07, 0.35, 0.90, 0.50, "Emergency\ntwo-stage countdown,\nTelegram/ntfy + GPS", F_ALERT, fs=6.3)
    arrow(ax, (5.87, 2.00), (6.07, 2.00)); arrow(ax, (5.87, 1.30), (6.07, 1.30)); arrow(ax, (5.87, 0.60), (6.07, 0.60))
    # 'help' or timeout -> emergency (right edge)
    poly(ax, [(6.97, 1.92), (7.08, 1.92), (7.08, 0.62), (6.97, 0.62)], ORANGE)
    ax.text(7.13, 1.27, "\u201chelp\u201d or no answer", fontsize=5.6, color=ORANGE, style="italic", rotation=90,
            ha="center", va="center")
    # user answer feeds the shared context (top lane)
    poly(ax, [(6.52, 2.25), (6.52, 2.47), (3.10, 2.47), (3.10, 2.25)], BLUE, dashed=True)
    ax.text(4.81, 2.53, "the wearer\u2019s answer updates the shared context", fontsize=5.8, color=BLUE,
            style="italic", ha="center")
    # manual SOS bypass (bottom lane)
    poly(ax, [(1.80, 0.40), (1.80, 0.16), (6.52, 0.16), (6.52, 0.35)], ORANGE)
    ax.text(4.16, 0.05, "manual SOS and very confident falls skip the check-in", fontsize=5.8, color=ORANGE,
            style="italic", ha="center")
    save(fig, out, "fig1_architecture")


# ---------------------------------------------------------------- Fig. 2 cost-based gating
def fig_cost(out):
    import numpy as np
    cfp, cq = 10.0, 1.0
    c = np.linspace(0.2, 1.0, 200)
    fig, ax = plt.subplots(figsize=(3.45, 2.0))
    ax.plot(c, (1 - c) * cfp, "--", color=INK, lw=1.1, label=r"direct alert: $(1-c)\,C_{FP}$")
    for cd, col, lab in [(2, BLUE, "ELEVATED"), (6, ORANGE, "HIGH")]:
        ax.plot(c, cq + c * cd, color=col, lw=1.3, label=rf"check-in, {lab} ($C_D={cd}$)")
        t = (cfp - cq) / (cfp + cd)
        ax.plot([t], [cq + t * cd], "o", color=col, ms=3.5)
        ax.annotate(rf"$\tau^*={t:.2f}$", (t, cq + t * cd), xytext=(0.86, 4.3) if cd == 2 else (0.40, 7.2),
                    textcoords="data", fontsize=7, color=col, ha="center",
                    arrowprops=dict(arrowstyle="-", color=col, lw=0.5, shrinkA=1, shrinkB=3))
    ax.set_xlabel("Calibrated confidence $c$"); ax.set_ylabel("Expected cost (a.u.)")
    ax.set_xlim(0.2, 1.0); ax.set_ylim(0, 10)
    ax.legend(fontsize=6.5, loc="upper right", handlelength=2.2)
    ax.text(0.215, 0.35, r"illustrative: $C_{FP}=10,\ C_Q=1$", fontsize=6.5, color="#4a5560")
    ax.grid(alpha=0.25, lw=0.4)
    save(fig, out, "fig2_cost")


# ---------------------------------------------------------------- Fig. 3 hardware
def fig_hardware(out):
    W, H = 3.45, 2.30
    fig, ax = canvas(W, H)
    ys = [1.86, 1.40, 0.94, 0.48]
    ins = [("MAX30102 (PPG)", "I$^2$C D4/D5"), ("MPU6050 (IMU)", "I$^2$C D4/D5"), ("GSR sensor", "ADC D1"),
           ("FSR divider", "ADC D0")]
    outs = [("0.96-in OLED", "I$^2$C D4/D5"), ("Vibration motor", "D10, 2N2222"), ("NEO-6M GPS", "UART D6/D7"),
            ("Dashboard / app", "USB 115200")]
    box(ax, 1.42, 0.40, 0.62, 1.86, "Seeed\nXIAO\nESP32-C3\n\nsampling\nfeatures\nrisk + gate\nwatchdog", F_CORE, fs=6.6)
    for y, (n, pin) in zip(ys, ins):
        box(ax, 0.03, y, 0.90, 0.32, n, F_SENS, fs=6.6)
        arrow(ax, (0.93, y + 0.16), (1.42, y + 0.16))
        ax.text(1.175, y + 0.21, pin, fontsize=5.3, color="#4a5560", ha="center")
    for i, (y, (n, pin)) in enumerate(zip(ys, outs)):
        box(ax, 2.53, y, 0.90, 0.32, n, F_OK if i < 2 else F_NEUT, fs=6.6)
        if i == 3:
            arrow(ax, (2.53, y + 0.16), (2.04, y + 0.16)); arrow(ax, (2.04, y + 0.12), (2.53, y + 0.12))
        else:
            arrow(ax, (2.04, y + 0.16), (2.53, y + 0.16))
        ax.text(2.285, y + 0.21, pin, fontsize=5.3, color="#4a5560", ha="center")
    box(ax, 1.43, 0.02, 0.60, 0.24, "3.7 V LiPo", F_NEUT, fs=6.4)
    arrow(ax, (1.73, 0.26), (1.73, 0.40))
    save(fig, out, "fig3_hardware")


# ---------------------------------------------------------------- Fig. 4 companion pipeline
def fig_companion(out):
    W, H = 3.45, 2.95
    fig, ax = canvas(W, H)
    box(ax, 0.03, 2.62, 1.72, 0.28, "Message, typed or spoken", F_SENS, fs=6.7)
    box(ax, 0.03, 1.28, 1.72, 1.12, "Deterministic safety rules\n(run first, work offline)\n\n1) help request   2) self-harm phrase\n3) check-in answer   4) alert open", F_ALERT, fs=6.4)
    arrow(ax, (0.89, 2.62), (0.89, 2.40))
    rights = [(2.04, "Help flow: two-stage\nalert to family"), (1.59, "Caring reply, Tele-MANAS\n14416, \u201cAlert my contacts\u201d"),
              (1.14, "Resolve the check-in,\nor pause the AI")]
    for y, t in rights:
        box(ax, 2.00, y, 1.42, 0.38, t, F_ALERT if y > 1.5 else F_NEUT, fs=6.1)
        yy = max(y + 0.19, 1.36)
        arrow(ax, (1.75, yy), (2.00, y + 0.19 if y > 1.5 else y + 0.22))
    box(ax, 0.03, 0.52, 1.72, 0.50, "Gemini flash-lite (flash fallback)\npersona + live readings\n+ last 20 turns", F_OK, fs=6.4)
    arrow(ax, (0.89, 1.28), (0.89, 1.02))
    ax.text(0.93, 1.15, "no rule matched", fontsize=5.6, color="#4a5560", style="italic", ha="left", va="center")
    box(ax, 2.00, 0.58, 1.42, 0.38, "[[crisis]] tag in reply\n\u2192 helpline card", F_ALERT, fs=6.1)
    arrow(ax, (1.75, 0.77), (2.00, 0.77))
    box(ax, 0.03, 0.02, 1.72, 0.32, "Reply shown and spoken\n(Gemini TTS, browser voice fallback)", F_OK, fs=6.1)
    arrow(ax, (0.89, 0.52), (0.89, 0.34))
    save(fig, out, "fig4_companion")


# ---------------------------------------------------------------- Fig. 5 calibration and risk-coverage
def fig_gate(res, out):
    fig, axs = plt.subplots(1, 4, figsize=(7.16, 1.95))
    for k, (name, title) in enumerate([("fall_both", "Fall"), ("stress", "Stress")]):
        r = json.load(open(os.path.join(res, f"gate_{name}.json")))
        ax = axs[2 * k]
        ax.plot([0, 1], [0, 1], "--", color=GREY, lw=0.8)
        for key, col, lab in [("raw", ORANGE, "raw"), ("platt", BLUE, "Platt")]:
            rel = [b for b in r["calibration"][key]["reliability"] if b["n"] >= 5]
            ax.plot([b["mean_conf"] for b in rel], [b["frac_pos"] for b in rel], "-o", color=col, lw=1.2, ms=2.8,
                    label=f"{lab}, ECE {r['calibration'][key]['ece']:.3f}")
        ax.set_xlim(0, 1); ax.set_ylim(0, 1)
        ax.set_xlabel("Stated confidence"); ax.set_ylabel("Observed event rate")
        ax.legend(fontsize=6, loc="upper left" if k == 0 else "lower right", handlelength=1.2, borderaxespad=0.1)
        ax.set_title(f"({'ac'[k]}) {title.split(' (')[0]}: reliability", fontsize=7.5, loc="left", color=INK)
        ax = axs[2 * k + 1]
        rc = r["risk_coverage"]
        ax.plot([x["coverage"] for x in rc], [100 * x["selective_risk"] for x in rc], "-o", color=BLUE, lw=1.2, ms=2.8)
        for x in rc:
            if x["t"] in (0.5, 0.7, 0.9):
                ax.annotate(f"{x['t']:.1f}", (x["coverage"], 100 * x["selective_risk"]), textcoords="offset points",
                            xytext=(3, 3), fontsize=6, color=INK)
        ax.invert_xaxis(); ax.set_ylim(0, 1.15 * max(100 * x["selective_risk"] for x in rc))
        ax.set_xlabel("Coverage (decided without asking)"); ax.set_ylabel("Error on decided (%)")
        ax.set_title(f"({'bd'[k]}) {title.split(' (')[0]}: risk–coverage", fontsize=7.5, loc="left", color=INK)
        ax.grid(alpha=0.25, lw=0.4)
    fig.tight_layout(w_pad=0.9)
    save(fig, out, "fig5_gate")


if __name__ == "__main__":
    res, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    fig_architecture(out); fig_cost(out); fig_hardware(out); fig_companion(out); fig_gate(res, out)
    print("ok")
